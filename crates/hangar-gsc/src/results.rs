//! Results for the SEO checks in the data folder.

use chrono::NaiveDate;
use hangar_core::model::parse_date;
use hangar_core::store::Workspace;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::api::Source;
use crate::measure::{Outcome, Site};
use crate::Result;

/// Google allows 2000 inspections a day per property, and the state changes slowly.
const INSPECT_EVERY_DAYS: i64 = 3;

#[derive(Debug, Clone, Serialize)]
pub struct CheckResult {
    pub site: String,
    pub date: String,
    pub what: String,
    pub outcomes: Vec<Outcome>,
    /// Why there is no result, for example a property missing from the archive.
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Results {
    /// The newest day in the archive.
    pub newest: Option<String>,
    pub checks: Vec<CheckResult>,
}

pub fn newest(db: &Connection) -> Result<Option<String>> {
    Ok(db.query_row("SELECT max(last) FROM fetched", [], |r| r.get(0))?)
}

/// The Search Console property on a project's card.
pub fn property<'a>(ws: &'a Workspace, site: &str) -> Option<&'a str> {
    ws.sites
        .get(site)?
        .extra
        .get("analytics")?
        .get("gsc")?
        .as_str()
}

/// Open checks that have a `measure`: due ones, or all of them. With `only`, the
/// checks of one project.
pub fn results(
    db: &Connection,
    ws: &Workspace,
    today: NaiveDate,
    only: Option<&str>,
    all: bool,
) -> Result<Results> {
    let mut checks = Vec::new();
    for (id, seo) in &ws.seo {
        if only.is_some_and(|o| o != id) {
            continue;
        }
        let mut open: Vec<_> = seo
            .checks
            .iter()
            .filter(|c| !c.done && !c.measure.is_empty())
            .filter(|c| all || parse_date(&c.date).is_some_and(|d| d <= today))
            .collect();
        if open.is_empty() {
            continue;
        }
        open.sort_by(|a, b| a.date.cmp(&b.date));
        let site = Site::open(db, id, property(ws, id));
        for c in open {
            let outcomes = match &site {
                Ok(s) => c
                    .measure
                    .iter()
                    .map(|m| s.evaluate(m))
                    .collect::<Result<Vec<_>>>(),
                Err(e) => Err(e.clone()),
            };
            let (outcomes, error) = match outcomes {
                Ok(o) => (o, None),
                Err(e) => (vec![], Some(e.0)),
            };
            checks.push(CheckResult {
                site: id.clone(),
                date: c.date.clone(),
                what: c.what.clone(),
                outcomes,
                error,
            });
        }
    }
    Ok(Results {
        newest: newest(db)?,
        checks,
    })
}

/// Asks Google about the pages that due checks want to see in the index.
/// Returns how many it asked about, and what went wrong.
pub fn inspect(
    db: &Connection,
    source: &dyn Source,
    ws: &Workspace,
    today: NaiveDate,
) -> Result<(usize, Vec<String>)> {
    let (mut asked, mut errors) = (0, Vec::new());
    for (id, seo) in &ws.seo {
        let pages: Vec<&String> = seo
            .checks
            .iter()
            .filter(|c| !c.done && parse_date(&c.date).is_some_and(|d| d <= today))
            .flat_map(|c| &c.measure)
            .filter(|m| m.index)
            .flat_map(|m| &m.pages)
            .filter(|p| !p.ends_with('*'))
            .collect();
        if pages.is_empty() {
            continue;
        }
        let site = match Site::open(db, id, property(ws, id)) {
            Ok(s) => s,
            Err(e) => {
                errors.push(e.0);
                continue;
            }
        };
        for page in pages {
            let url = site.url_of(page);
            let checked: Option<String> = db
                .query_row(
                    "SELECT checked FROM inspection WHERE site = ? AND url = ?",
                    params![site.id, url],
                    |r| r.get(0),
                )
                .optional()?;
            let fresh = checked
                .as_deref()
                .and_then(parse_date)
                .is_some_and(|d| (today - d).num_days() < INSPECT_EVERY_DAYS);
            if fresh {
                continue;
            }
            match source.inspect(&site.property, &url) {
                Ok(i) => {
                    db.execute(
                        "INSERT OR REPLACE INTO inspection VALUES (?, ?, ?, ?, ?)",
                        params![site.id, url, i.state, i.last_crawl, today.to_string()],
                    )?;
                    asked += 1;
                }
                Err(e) => errors.push(format!("{url}: {e}")),
            }
        }
    }
    Ok((asked, errors))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::{Inspection, Row};
    use crate::measure::tests::Case;
    use crate::measure::Verdict;
    use crate::Error;

    struct Index;
    impl Source for Index {
        fn properties(&self) -> Result<Vec<String>> {
            unreachable!()
        }
        fn rows(&self, _: &str, _: &str, _: &str, _: &str, _: &[&str]) -> Result<Vec<Row>> {
            unreachable!()
        }
        fn inspect(&self, property: &str, url: &str) -> Result<Inspection> {
            assert_eq!(
                (property, url),
                ("sc-domain:example.com", "https://example.com/a/")
            );
            Ok(Inspection {
                state: "Submitted and indexed".into(),
                last_crawl: Some("2026-12-20".into()),
            })
        }
    }

    #[test]
    fn answers_due_checks_and_explains_missing_ones() {
        let dir = tempfile::tempdir().unwrap();
        let write = |path: &str, text: &str| {
            let path = dir.path().join("data").join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        };
        for site in ["example.com", "other.com"] {
            write(
                &format!("sites/{site}.json"),
                &format!(r#"{{"name": "{site}", "cadence": 4}}"#),
            );
        }
        write(
            "seo/example.com.json",
            r#"{"site": "example.com", "checks": [
            {"date": "2026-12-20", "what": "title", "measure": [{"since": "2026-11-01", "pages": ["/a"], "index": true}]},
            {"date": "2027-02-01", "what": "later", "measure": [{"since": "2026-11-01"}]},
            {"date": "2026-12-01", "what": "by hand"},
            {"date": "2026-12-01", "what": "closed", "done": true, "measure": [{}]}]}"#,
        );
        write(
            "seo/other.com.json",
            r#"{"site": "other.com", "checks": [{"date": "2026-12-20", "what": "x", "measure": [{}]}]}"#,
        );
        let ws = hangar_core::load(dir.path()).unwrap();
        assert!(ws.problems.is_empty(), "{:?}", ws.problems);
        let db = Case {
            a: (20.0, 30.0),
            ..Case::default()
        }
        .db();
        let today = parse_date("2026-12-27").unwrap();

        let (asked, errors) = inspect(&db, &Index, &ws, today).unwrap();
        assert_eq!((asked, errors.len()), (1, 0));
        assert_eq!(inspect(&db, &Index, &ws, today).unwrap().0, 0);

        let r = results(&db, &ws, today, None, false).unwrap();
        assert_eq!(r.checks.len(), 2);
        assert_eq!(r.checks[0].outcomes[0].verdict, Verdict::Helped);
        assert_eq!(
            r.checks[0].outcomes[0].index[0].state.as_deref(),
            Some("Submitted and indexed")
        );
        assert_eq!(
            r.checks[1].error,
            Some(Error("other.com is not in the Search Console archive".into()).0)
        );
        assert_eq!(
            results(&db, &ws, today, Some("example.com"), true)
                .unwrap()
                .checks
                .len(),
            2
        );
    }
}

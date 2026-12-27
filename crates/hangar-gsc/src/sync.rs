//! One download from start to end, the same for the CLI, the app and the daily job,
//! and what there is to know about the setup.

use chrono::{Local, NaiveDate};
use hangar_core::store::Workspace;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::api::{Google, Source};
use crate::{config, db, fetch, results, Config, Error, Result};

/// How a download went. The last one is kept in the archive, so a daily job that
/// fails does not go unnoticed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Run {
    /// Local time, "2026-12-27 10:15".
    pub at: String,
    pub properties: usize,
    pub batches: usize,
    pub inspected: usize,
    pub errors: Vec<String>,
}

pub fn google(config: &Config) -> Result<Google> {
    let key = config.key.as_ref().ok_or_else(|| {
        let file = config::path().map_or_else(String::new, |p| p.display().to_string());
        Error(format!("no Google key, set \"key\" in {file}"))
    })?;
    Google::new(key)
}

/// Downloads what is missing. `progress` gets the batches done and how many there are.
pub fn sync(
    config: &Config,
    ws: Option<&Workspace>,
    today: NaiveDate,
    only: Option<&str>,
    progress: &mut dyn FnMut(usize, usize),
) -> Result<Run> {
    let mut db = db::create(&config.database)?;
    let run = google(config).and_then(|source| from(&mut db, &source, ws, today, only, progress));
    let kept = match &run {
        Ok(run) => run.clone(),
        Err(e) => Run {
            errors: vec![e.0.clone()],
            ..empty()
        },
    };
    record(&db, &kept)?;
    run
}

fn empty() -> Run {
    Run {
        at: Local::now().format("%Y-%m-%d %H:%M").to_string(),
        properties: 0,
        batches: 0,
        inspected: 0,
        errors: vec![],
    }
}

fn from(
    db: &mut Connection,
    source: &dyn Source,
    ws: Option<&Workspace>,
    today: NaiveDate,
    only: Option<&str>,
    progress: &mut dyn FnMut(usize, usize),
) -> Result<Run> {
    let only = only.map(|o| ws.and_then(|ws| results::property(ws, o)).unwrap_or(o));
    let report = fetch::run(db, source, today, only, progress)?;
    let (inspected, more) = match ws {
        Some(ws) => results::inspect(db, source, ws, today)?,
        None => (0, vec![]),
    };
    Ok(Run {
        properties: report.properties,
        batches: report.batches,
        inspected,
        errors: report.errors.into_iter().chain(more).collect(),
        ..empty()
    })
}

fn record(db: &Connection, run: &Run) -> Result<()> {
    db.execute("DELETE FROM run", [])?;
    db.execute(
        "INSERT INTO run VALUES (?, ?, ?, ?, ?)",
        params![
            run.at,
            run.properties as i64,
            run.batches as i64,
            run.inspected as i64,
            run.errors.join("\n")
        ],
    )?;
    Ok(())
}

pub fn last_run(db: &Connection) -> Result<Option<Run>> {
    Ok(db
        .query_row(
            "SELECT at, properties, batches, inspected, errors FROM run",
            [],
            |r| {
                let number = |i| r.get::<_, i64>(i).map(|n| n as usize);
                Ok(Run {
                    at: r.get(0)?,
                    properties: number(1)?,
                    batches: number(2)?,
                    inspected: number(3)?,
                    errors: r.get::<_, String>(4)?.lines().map(String::from).collect(),
                })
            },
        )
        .optional()?)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Access {
    Ready,
    /// The card names a property that the key cannot read.
    Denied,
    /// The card names none, and none that the key can read has this domain.
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SiteAccess {
    pub site: String,
    pub property: Option<String>,
    pub access: Access,
}

/// Which websites the key can read. Apps and tools have no property, so they are left out.
pub fn access(source: &dyn Source, ws: &Workspace) -> Result<Vec<SiteAccess>> {
    let readable = source.properties()?;
    Ok(ws
        .sites
        .iter()
        .filter(|(_, s)| s.str_field("kind").is_none_or(|k| k == "site"))
        .map(|(id, _)| {
            let card = results::property(ws, id)
                .map(str::trim)
                .filter(|p| !p.is_empty());
            let (property, access) = match card {
                Some(p) if readable.iter().any(|r| r == p) => (Some(p.to_string()), Access::Ready),
                Some(p) => (Some(p.to_string()), Access::Denied),
                None => match readable.iter().find(|r| db::domain(r) == *id) {
                    Some(r) => (Some(r.clone()), Access::Ready),
                    None => (None, Access::Unknown),
                },
            };
            SiteAccess {
                site: id.clone(),
                property,
                access,
            }
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::{Inspection, Row};

    struct Two;
    impl Source for Two {
        fn properties(&self) -> Result<Vec<String>> {
            Ok(vec!["sc-domain:a.com".into(), "https://www.b.com/".into()])
        }
        fn rows(&self, _: &str, _: &str, _: &str, _: &str, _: &[&str]) -> Result<Vec<Row>> {
            Ok(vec![])
        }
        fn inspect(&self, _: &str, _: &str) -> Result<Inspection> {
            unreachable!()
        }
    }

    #[test]
    fn says_which_sites_the_key_can_read() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("sites")).unwrap();
        for (id, more) in [
            ("a.com", r#", "analytics": {"gsc": "sc-domain:a.com"}"#),
            ("b.com", ""),
            ("c.com", r#", "analytics": {"gsc": "sc-domain:c.com"}"#),
            ("d.com", r#", "kind": "site""#),
            ("some-app", r#", "kind": "app""#),
        ] {
            let text = format!(r#"{{"name": "{id}", "cadence": 0{more}}}"#);
            std::fs::write(dir.path().join(format!("sites/{id}.json")), text).unwrap();
        }
        let ws = hangar_core::load(dir.path()).unwrap();
        let got: Vec<_> = access(&Two, &ws)
            .unwrap()
            .into_iter()
            .map(|a| a.access)
            .collect();
        assert_eq!(
            got,
            [
                Access::Ready,
                Access::Ready,
                Access::Denied,
                Access::Unknown
            ]
        );
    }

    #[test]
    fn keeps_the_last_run_also_a_failed_one() {
        let dir = tempfile::tempdir().unwrap();
        let config = Config {
            key: None,
            database: dir.path().join("a.sqlite"),
        };
        let today = NaiveDate::from_ymd_opt(2026, 12, 27).unwrap();
        assert!(sync(&config, None, today, None, &mut |_, _| {}).is_err());
        let db = db::open(&config.database).unwrap().unwrap();
        assert!(last_run(&db).unwrap().unwrap().errors[0].starts_with("no Google key"));

        let mut db = Connection::open_in_memory().unwrap();
        db::schema(&db).unwrap();
        assert_eq!(last_run(&db).unwrap(), None);
        let run = from(&mut db, &Two, None, today, None, &mut |_, _| {}).unwrap();
        record(&db, &run).unwrap();
        assert_eq!(last_run(&db).unwrap(), Some(run));
    }
}

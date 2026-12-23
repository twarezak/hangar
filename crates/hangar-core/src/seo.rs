//! Changes to `seo/<id>.json`: closing, reopening and moving dated checks,
//! and recording an audit. The file is always read from disk right before the
//! change, so work an agent just did is not lost.

use std::path::PathBuf;

use chrono::{Months, NaiveDate};
use serde_json::{Map, Value};

use crate::model::{parse_date, Seo, SeoCheck};
use crate::store::{relative_file, Collection, Workspace};
use crate::write::{read_doc, write_doc, WriteError};

/// Months between audits when no date is given.
pub const AUDIT_EVERY_MONTHS: u32 = 6;

pub fn default_next_audit(audit: NaiveDate) -> NaiveDate {
    audit
        .checked_add_months(Months::new(AUDIT_EVERY_MONTHS))
        .unwrap_or(audit)
}

/// Checks have no id: the date and the text identify one within a project.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CheckRef {
    pub date: String,
    pub what: String,
}

impl From<&SeoCheck> for CheckRef {
    fn from(c: &SeoCheck) -> Self {
        CheckRef {
            date: c.date.clone(),
            what: c.what.clone(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CheckChange {
    /// Mark an open check done on this day.
    Done(NaiveDate),
    /// Open a done check again.
    Reopen,
    /// Give an open check a new date.
    Move(NaiveDate),
}

/// Checks (open or done) whose "date text" contains `query`, ignoring case. A
/// check whose whole text or date equals the query wins over partial matches.
pub fn find_checks<'a>(seo: &'a Seo, query: &str, done: bool) -> Vec<&'a SeoCheck> {
    let q = query.trim().to_lowercase();
    let pool = || seo.checks.iter().filter(|c| c.done == done);
    let exact: Vec<_> = pool()
        .filter(|c| c.what.to_lowercase() == q || c.date == q)
        .collect();
    if !exact.is_empty() {
        return exact;
    }
    pool()
        .filter(|c| format!("{} {}", c.date, c.what).to_lowercase().contains(&q))
        .collect()
}

/// Applies `change` to one check and returns the path of the written file.
pub fn change_check(
    ws: &Workspace,
    site: &str,
    check: &CheckRef,
    change: CheckChange,
) -> Result<PathBuf, WriteError> {
    let mut doc = open(ws, site)?;
    let want_done = change == CheckChange::Reopen;
    let missing = || WriteError::NoSuchCheck {
        file: relative_file(Collection::Seo, site),
        what: check.what.clone(),
        done: want_done,
    };
    let found = checks_mut(&mut doc, site)?
        .iter_mut()
        .filter_map(Value::as_object_mut)
        .find(|c| {
            let text = |key: &str| c.get(key).and_then(Value::as_str);
            let done = c.get("done").and_then(Value::as_bool).unwrap_or(false);
            text("date") == Some(&check.date)
                && text("what") == Some(&check.what)
                && done == want_done
        })
        .ok_or_else(missing)?;
    match change {
        CheckChange::Done(day) => {
            found.insert("done".into(), Value::from(true));
            found.insert("doneAt".into(), day_value(day));
        }
        CheckChange::Reopen => {
            found.insert("done".into(), Value::from(false));
            found.remove("doneAt");
        }
        CheckChange::Move(day) => {
            found.insert("date".into(), day_value(day));
        }
    }
    save(ws, site, doc)
}

/// Records an audit: its date, the date of the next one and, when given, the
/// path of the report. Creates the SEO file when the project has none.
pub fn record_audit(
    ws: &Workspace,
    site: &str,
    date: NaiveDate,
    next: NaiveDate,
    audit_doc: Option<&str>,
) -> Result<PathBuf, WriteError> {
    if next <= date {
        return Err(WriteError::AuditOrder { date, next });
    }
    let mut doc = open(ws, site)?;
    // Logging an older audit late must not hide a newer one.
    if let Some(last) = doc
        .get("lastAudit")
        .and_then(Value::as_str)
        .and_then(parse_date)
        .filter(|last| *last > date)
    {
        return Err(WriteError::OlderAudit { date, last });
    }
    doc.insert("lastAudit".into(), day_value(date));
    doc.insert("nextAudit".into(), day_value(next));
    if let Some(path) = audit_doc.map(str::trim).filter(|p| !p.is_empty()) {
        doc.insert("auditDoc".into(), Value::from(path));
    }
    save(ws, site, doc)
}

fn day_value(day: NaiveDate) -> Value {
    Value::from(day.format("%Y-%m-%d").to_string())
}

/// The project's SEO document, or a new empty one.
fn open(ws: &Workspace, site: &str) -> Result<Map<String, Value>, WriteError> {
    if !ws.sites.contains_key(site) {
        return Err(WriteError::UnknownProject(site.to_string()));
    }
    Ok(
        read_doc(&ws.root, Collection::Seo, site)?.unwrap_or_else(|| {
            let mut doc = Map::new();
            doc.insert("site".into(), Value::from(site));
            doc.insert("checks".into(), Value::Array(Vec::new()));
            doc
        }),
    )
}

fn checks_mut<'a>(
    doc: &'a mut Map<String, Value>,
    site: &str,
) -> Result<&'a mut Vec<Value>, WriteError> {
    doc.entry("checks")
        .or_insert_with(|| Value::Array(Vec::new()))
        .as_array_mut()
        .ok_or_else(|| {
            WriteError::Corrupt(
                relative_file(Collection::Seo, site),
                "\"checks\" is not a list".into(),
            )
        })
}

fn save(ws: &Workspace, site: &str, doc: Map<String, Value>) -> Result<PathBuf, WriteError> {
    write_doc(&ws.root, Collection::Seo, site, &Value::Object(doc))
        .map_err(|e| WriteError::Io(ws.root.join(relative_file(Collection::Seo, site)), e))
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;
    use crate::store::load;

    const SITE: &str = r#"{"name":"example.com","cadence":4}"#;
    const SEO: &str = r#"{"site":"example.com","lastAudit":"2026-06-01","nextAudit":"2026-12-01","owner":"me",
        "checks":[
          {"date":"2026-12-10","what":"Check Żółw page","source":"docs/a.md","priority":2},
          {"date":"2026-12-12","what":"Check titles"},
          {"date":"2026-11-01","what":"Check titles","done":true,"doneAt":"2026-11-02"}]}"#;

    fn ws_with(seo: Option<&str>) -> (tempfile::TempDir, Workspace) {
        let tmp = tempfile::tempdir().unwrap();
        for (rel, body) in [("sites", Some(SITE)), ("seo", seo)] {
            let dir = tmp.path().join(rel);
            fs::create_dir_all(&dir).unwrap();
            if let Some(body) = body {
                fs::write(dir.join("example.com.json"), body).unwrap();
            }
        }
        let ws = load(tmp.path()).unwrap();
        (tmp, ws)
    }

    fn day(s: &str) -> NaiveDate {
        parse_date(s).unwrap()
    }

    fn check(date: &str, what: &str) -> CheckRef {
        CheckRef {
            date: date.into(),
            what: what.into(),
        }
    }

    fn on_disk(tmp: &tempfile::TempDir) -> Value {
        let text = fs::read_to_string(tmp.path().join("seo").join("example.com.json")).unwrap();
        serde_json::from_str(&text).unwrap()
    }

    #[test]
    fn done_marks_one_check_and_keeps_unknown_fields() {
        let (tmp, ws) = ws_with(Some(SEO));
        let c = check("2026-12-10", "Check Żółw page");
        change_check(&ws, "example.com", &c, CheckChange::Done(day("2026-12-23"))).unwrap();
        let doc = on_disk(&tmp);
        assert_eq!(doc["owner"], "me");
        assert_eq!(
            doc["checks"][0],
            serde_json::json!({"date":"2026-12-10","what":"Check Żółw page","source":"docs/a.md",
                "priority":2,"done":true,"doneAt":"2026-12-23"})
        );
        assert_eq!(doc["checks"][1].get("done"), None);
        assert!(load(tmp.path()).unwrap().problems.is_empty());
    }

    #[test]
    fn reopen_and_move_pick_the_right_check() {
        let (tmp, ws) = ws_with(Some(SEO));
        let done = check("2026-11-01", "Check titles");
        // A done check cannot be moved or closed again.
        assert!(matches!(
            change_check(
                &ws,
                "example.com",
                &done,
                CheckChange::Move(day("2027-01-01"))
            ),
            Err(WriteError::NoSuchCheck { .. })
        ));
        change_check(&ws, "example.com", &done, CheckChange::Reopen).unwrap();
        change_check(
            &ws,
            "example.com",
            &check("2026-12-12", "Check titles"),
            CheckChange::Move(day("2027-01-15")),
        )
        .unwrap();
        let doc = on_disk(&tmp);
        assert_eq!(doc["checks"][1]["date"], "2027-01-15");
        assert_eq!(doc["checks"][2]["done"], false);
        assert_eq!(doc["checks"][2].get("doneAt"), None);
    }

    #[test]
    fn audit_updates_or_creates_the_file() {
        let (tmp, ws) = ws_with(Some(SEO));
        let audit = day("2026-12-23");
        record_audit(
            &ws,
            "example.com",
            audit,
            default_next_audit(audit),
            Some("docs/new.md"),
        )
        .unwrap();
        let doc = on_disk(&tmp);
        assert_eq!(doc["lastAudit"], "2026-12-23");
        assert_eq!(doc["nextAudit"], "2027-06-23");
        assert_eq!(doc["auditDoc"], "docs/new.md");
        assert_eq!(doc["checks"].as_array().unwrap().len(), 3);

        let (tmp, ws) = ws_with(None);
        record_audit(&ws, "example.com", audit, day("2027-03-01"), None).unwrap();
        assert_eq!(on_disk(&tmp)["site"], "example.com");
        assert!(load(tmp.path()).unwrap().problems.is_empty());
    }

    #[test]
    fn refuses_dates_out_of_order() {
        let (_tmp, ws) = ws_with(Some(SEO));
        let run = |date, next| record_audit(&ws, "example.com", day(date), day(next), None);
        assert!(matches!(
            run("2026-12-23", "2026-12-23"),
            Err(WriteError::AuditOrder { .. })
        ));
        assert!(matches!(
            run("2026-05-01", "2027-01-01"),
            Err(WriteError::OlderAudit { .. })
        ));
    }

    #[test]
    fn never_overwrites_a_broken_file() {
        let (tmp, ws) = ws_with(Some("{ not json"));
        let err = record_audit(
            &ws,
            "example.com",
            day("2026-12-23"),
            day("2027-06-23"),
            None,
        )
        .unwrap_err();
        assert!(err.to_string().contains("seo/example.com.json"), "{err}");
        let text = fs::read_to_string(tmp.path().join("seo").join("example.com.json")).unwrap();
        assert_eq!(text, "{ not json");
    }

    #[test]
    fn finds_checks_by_part_of_text_or_date() {
        let (_tmp, ws) = ws_with(Some(SEO));
        let seo = &ws.seo["example.com"];
        assert_eq!(find_checks(seo, "żółw", false).len(), 1);
        assert_eq!(find_checks(seo, "check", false).len(), 2);
        assert_eq!(find_checks(seo, "Check titles", false).len(), 1);
        assert_eq!(find_checks(seo, "2026-12-12", false).len(), 1);
        assert_eq!(find_checks(seo, "titles", true).len(), 1);
        assert!(find_checks(seo, "nothing", false).is_empty());
    }
}

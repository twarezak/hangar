//! Changes to existing Shiplog entries: edit, move to another day, merge and
//! delete. Creating entries is `write::log_entry`.

use std::fs;

use chrono::NaiveDate;
use serde::Deserialize;
use serde_json::{Map, Value};

use crate::model::{Counts, Entry};
use crate::store::{relative_file, Collection, Workspace};
use crate::write::{join_notes, read_doc, write_doc, WriteError};

type Doc = Map<String, Value>;

/// New values for one entry. `None` leaves a field as it is; an empty note
/// removes it.
#[derive(Debug, Clone, Default)]
pub struct EntryEdit {
    pub date: Option<NaiveDate>,
    pub new: Option<u32>,
    pub fix: Option<u32>,
    pub tech: Option<u32>,
    pub sponsored: Option<u32>,
    pub note: Option<String>,
}

/// What the person saw when they started editing. The change is refused when
/// the file says something else by now.
#[derive(Debug, Clone, Deserialize)]
pub struct Seen {
    pub date: String,
    #[serde(flatten)]
    pub counts: Counts,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Merged {
    /// The entry that holds everything now.
    pub kept: String,
    pub removed: Vec<String>,
}

/// Edits one entry. Moving it to a day that already has an entry is an error,
/// unless `merge` is set: then the two become one.
pub fn edit_entry(
    ws: &Workspace,
    id: &str,
    edit: &EntryEdit,
    seen: Option<&Seen>,
    merge: bool,
) -> Result<Merged, WriteError> {
    let entry = find(ws, id, seen)?;
    let mut doc = open(ws, id)?;
    for (key, value) in [
        ("new", edit.new),
        ("fix", edit.fix),
        ("tech", edit.tech),
        ("sponsored", edit.sponsored),
    ] {
        match value {
            Some(0) => {
                doc.remove(key);
            }
            Some(n) => {
                doc.insert(key.into(), Value::from(n));
            }
            None => {}
        }
    }
    match edit.note.as_deref().map(str::trim) {
        Some("") => {
            doc.remove("note");
        }
        Some(note) => {
            doc.insert("note".into(), Value::from(note));
        }
        None => {}
    }
    if is_empty(&doc) {
        return Err(WriteError::NothingToLog);
    }

    let mut others = Vec::new();
    if let Some(date) = edit.date {
        let date = date.format("%Y-%m-%d").to_string();
        // Editing one of two entries on the same day must stay possible.
        if date != entry.date {
            others = on_day(ws, &entry.site, &date);
            if let (false, Some(other)) = (merge, others.first()) {
                return Err(WriteError::DayTaken {
                    site: entry.site.clone(),
                    date,
                    file: relative_file(Collection::Entries, other),
                });
            }
        }
        doc.insert("date".into(), Value::from(date));
    }

    let mut docs = vec![(id.to_string(), doc)];
    for other in others {
        let doc = open(ws, &other)?;
        docs.push((other, doc));
    }
    combine(ws, docs)
}

/// Turns all entries of a project on one day into one: counts are added and
/// notes joined.
pub fn merge_day(ws: &Workspace, site: &str, date: NaiveDate) -> Result<Merged, WriteError> {
    if !ws.sites.contains_key(site) {
        return Err(WriteError::UnknownProject(site.to_string()));
    }
    let date = date.format("%Y-%m-%d").to_string();
    let ids = on_day(ws, site, &date);
    if ids.len() < 2 {
        return Err(WriteError::NothingToMerge {
            site: site.to_string(),
            date,
        });
    }
    let docs = ids
        .into_iter()
        .map(|id| open(ws, &id).map(|doc| (id, doc)))
        .collect::<Result<_, _>>()?;
    combine(ws, docs)
}

pub fn delete_entry(ws: &Workspace, id: &str, seen: Option<&Seen>) -> Result<(), WriteError> {
    find(ws, id, seen)?;
    remove(ws, id)
}

fn find<'a>(ws: &'a Workspace, id: &str, seen: Option<&Seen>) -> Result<&'a Entry, WriteError> {
    let entry = ws
        .entries
        .get(id)
        .ok_or_else(|| WriteError::NoSuchEntry(relative_file(Collection::Entries, id)))?;
    if let Some(s) = seen {
        let note = |n: &Option<String>| n.clone().unwrap_or_default();
        if s.date != entry.date || s.counts != entry.counts || note(&s.note) != note(&entry.note) {
            return Err(WriteError::ChangedOnDisk(relative_file(
                Collection::Entries,
                id,
            )));
        }
    }
    Ok(entry)
}

fn open(ws: &Workspace, id: &str) -> Result<Doc, WriteError> {
    read_doc(&ws.root, Collection::Entries, id)?
        .ok_or_else(|| WriteError::NoSuchEntry(relative_file(Collection::Entries, id)))
}

fn on_day(ws: &Workspace, site: &str, date: &str) -> Vec<String> {
    ws.entries
        .iter()
        .filter(|(_, e)| e.site == site && e.date == date)
        .map(|(id, _)| id.clone())
        .collect()
}

fn is_empty(doc: &Doc) -> bool {
    let count = |key: &str| doc.get(key).and_then(Value::as_u64).unwrap_or(0);
    ["new", "fix", "tech", "sponsored"]
        .iter()
        .all(|k| count(k) == 0)
        && doc
            .get("note")
            .and_then(Value::as_str)
            .is_none_or(|n| n.trim().is_empty())
}

/// Folds the documents into one, writes it, then removes the other files. If
/// it stops half way, the work is there twice but never lost.
fn combine(ws: &Workspace, mut docs: Vec<(String, Doc)>) -> Result<Merged, WriteError> {
    // Ids from a publishing schedule (anything but `c-…`) are referred to from
    // outside, so such an entry keeps its file. Then the oldest one does.
    docs.sort_by_key(|(id, doc)| {
        let created = doc.get("createdAt").and_then(Value::as_i64);
        (
            id.starts_with("c-"),
            created.unwrap_or(i64::MAX),
            id.clone(),
        )
    });
    let mut docs = docs.into_iter();
    let (kept, mut doc) = docs.next().expect("at least one entry to write");
    let mut removed = Vec::new();
    for (id, other) in docs {
        for (key, value) in other {
            merge_field(&mut doc, &key, value).map_err(|field| WriteError::CannotMerge {
                files: [&kept, &id].map(|i| relative_file(Collection::Entries, i)),
                field,
            })?;
        }
        removed.push(id);
    }
    write_doc(&ws.root, Collection::Entries, &kept, &Value::Object(doc))
        .map_err(|e| WriteError::Io(ws.root.join(relative_file(Collection::Entries, &kept)), e))?;
    for id in &removed {
        remove(ws, id)?;
    }
    Ok(Merged { kept, removed })
}

/// Adds one field of another entry. Fails with the field name when both have
/// a different value and neither can be dropped.
fn merge_field(doc: &mut Doc, key: &str, value: Value) -> Result<(), String> {
    let Some(mine) = doc.get_mut(key) else {
        doc.insert(key.into(), value);
        return Ok(());
    };
    match (key, &mut *mine, value) {
        // Who logged it and when: the kept entry's own.
        ("source" | "createdAt", _, _) => {}
        ("new" | "fix" | "tech" | "sponsored", mine, value) => {
            let sum = mine.as_u64().unwrap_or(0) + value.as_u64().unwrap_or(0);
            *mine = Value::from(sum);
        }
        ("note", Value::String(mine), Value::String(value)) => *mine = join_notes(mine, &value),
        (_, Value::Array(mine), Value::Array(value)) => {
            for v in value {
                if !mine.contains(&v) {
                    mine.push(v);
                }
            }
        }
        (_, mine, value) if *mine != value => return Err(key.to_string()),
        _ => {}
    }
    Ok(())
}

fn remove(ws: &Workspace, id: &str) -> Result<(), WriteError> {
    let path = ws
        .root
        .join(Collection::Entries.dir_name())
        .join(format!("{id}.json"));
    fs::remove_file(&path).map_err(|e| WriteError::Io(path, e))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::parse_date;
    use crate::store::load;

    const PLAN: &str = r#"{"site":"example.com","date":"2026-12-12","new":1,"note":"Guide (from the schedule)","source":"claude","createdAt":5,"links":["a"]}"#;
    const WORK: &str = r#"{"site":"example.com","date":"2026-12-12","tech":2,"note":"New server log.","source":"manual","createdAt":1,"links":["a","b"],"owner":"me"}"#;
    const LATER: &str =
        r#"{"site":"example.com","date":"2026-12-20","fix":1,"kind":"release","version":"1.0"}"#;

    fn ws() -> (tempfile::TempDir, Workspace) {
        let tmp = tempfile::tempdir().unwrap();
        for (rel, body) in [
            ("sites/example.com", r#"{"name":"example.com","cadence":4}"#),
            ("entries/plan-ex-01", PLAN),
            ("entries/c-20261212-example.com-log", WORK),
            ("entries/c-20261220-example.com-log", LATER),
        ] {
            let p = tmp.path().join(format!("{rel}.json"));
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, body).unwrap();
        }
        let ws = load(tmp.path()).unwrap();
        (tmp, ws)
    }

    fn day(s: &str) -> Option<NaiveDate> {
        Some(parse_date(s).unwrap())
    }

    fn on_disk(tmp: &tempfile::TempDir, id: &str) -> Value {
        let p = tmp.path().join("entries").join(format!("{id}.json"));
        serde_json::from_str(&fs::read_to_string(p).unwrap()).unwrap()
    }

    #[test]
    fn edit_changes_only_given_fields() {
        let (tmp, ws) = ws();
        let edit = EntryEdit {
            tech: Some(0),
            fix: Some(3),
            date: day("2026-12-12"),
            ..EntryEdit::default()
        };
        // The day already has two entries; that must not block an edit.
        let id = "c-20261212-example.com-log";
        edit_entry(&ws, id, &edit, None, false).unwrap();
        assert_eq!(
            on_disk(&tmp, id),
            serde_json::json!({"site":"example.com","date":"2026-12-12","fix":3,"note":"New server log.",
                "source":"manual","createdAt":1,"links":["a","b"],"owner":"me"})
        );
    }

    #[test]
    fn moving_to_a_taken_day_needs_merge() {
        let (tmp, ws) = ws();
        let edit = EntryEdit {
            date: day("2026-12-20"),
            ..EntryEdit::default()
        };
        assert!(matches!(
            edit_entry(&ws, "plan-ex-01", &edit, None, false),
            Err(WriteError::DayTaken { .. })
        ));
        let out = edit_entry(&ws, "plan-ex-01", &edit, None, true).unwrap();
        assert_eq!(out.kept, "plan-ex-01");
        let doc = on_disk(&tmp, "plan-ex-01");
        assert_eq!(doc["date"], "2026-12-20");
        assert_eq!((&doc["new"], &doc["fix"]), (&1.into(), &1.into()));
        assert_eq!(doc["version"], "1.0");
        assert_eq!(load(tmp.path()).unwrap().entries.len(), 2);
    }

    #[test]
    fn merge_day_keeps_the_scheduled_file_and_every_field() {
        let (tmp, ws) = ws();
        let out = merge_day(&ws, "example.com", day("2026-12-12").unwrap()).unwrap();
        assert_eq!(out.kept, "plan-ex-01");
        assert_eq!(out.removed, ["c-20261212-example.com-log"]);
        assert_eq!(
            on_disk(&tmp, "plan-ex-01"),
            serde_json::json!({"site":"example.com","date":"2026-12-12","new":1,"tech":2,
                "note":"Guide (from the schedule); New server log.","source":"claude","createdAt":5,
                "links":["a","b"],"owner":"me"})
        );
        assert!(load(tmp.path()).unwrap().problems.is_empty());
        assert!(matches!(
            merge_day(&ws, "example.com", day("2026-12-20").unwrap()),
            Err(WriteError::NothingToMerge { .. })
        ));
    }

    #[test]
    fn merge_refuses_to_drop_a_value() {
        let (tmp, _) = ws();
        let other = tmp.path().join("entries/c-20261220-example.com-two.json");
        fs::write(&other, LATER.replace("1.0", "2.0")).unwrap();
        let ws = load(tmp.path()).unwrap();
        let err = merge_day(&ws, "example.com", day("2026-12-20").unwrap()).unwrap_err();
        assert!(err.to_string().contains("version"), "{err}");
        assert!(other.exists());
        assert_eq!(on_disk(&tmp, "c-20261220-example.com-log")["fix"], 1);
    }

    #[test]
    fn refuses_empty_unknown_and_stale() {
        let (tmp, ws) = ws();
        let id = "c-20261220-example.com-log";
        let empty = EntryEdit {
            fix: Some(0),
            ..EntryEdit::default()
        };
        assert!(matches!(
            edit_entry(&ws, id, &empty, None, false),
            Err(WriteError::NothingToLog)
        ));
        assert!(matches!(
            delete_entry(&ws, "../sites/example.com", None),
            Err(WriteError::NoSuchEntry(_))
        ));
        let mut seen: Seen = serde_json::from_str(r#"{"date":"2026-12-20","fix":2}"#).unwrap();
        assert!(matches!(
            delete_entry(&ws, id, Some(&seen)),
            Err(WriteError::ChangedOnDisk(_))
        ));
        seen.counts.fix = 1;
        delete_entry(&ws, id, Some(&seen)).unwrap();
        assert_eq!(load(tmp.path()).unwrap().entries.len(), 2);
    }
}

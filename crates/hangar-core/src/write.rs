//! Writing documents the same way agents do: sorted keys, 2-space indent,
//! a trailing newline, atomic replace, and every unknown field kept.

use std::fmt;
use std::fs;
use std::io::{self, Write as _};
use std::path::{Path, PathBuf};

use chrono::NaiveDate;
use serde_json::{Map, Value};

use crate::model::Counts;
use crate::store::{relative_file, Collection, Workspace};

/// Recursively sorts object keys so output never depends on map order.
pub fn canonical(value: &Value) -> Value {
    match value {
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let mut out = Map::new();
            for k in keys {
                out.insert(k.clone(), canonical(&map[k]));
            }
            Value::Object(out)
        }
        Value::Array(items) => Value::Array(items.iter().map(canonical).collect()),
        other => other.clone(),
    }
}

pub fn to_canonical_string(value: &Value) -> String {
    let mut text =
        serde_json::to_string_pretty(&canonical(value)).expect("a JSON value always serializes");
    text.push('\n');
    text
}

/// Writes through a temporary file in the same folder and renames it over the
/// target, so readers (the app, git, agents) never see half a file.
pub fn write_atomic(path: &Path, contents: &str) -> io::Result<()> {
    let dir = path
        .parent()
        .ok_or_else(|| io::Error::other("path has no parent folder"))?;
    fs::create_dir_all(dir)?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let tmp = dir.join(format!(".{name}.tmp-{}", std::process::id()));
    {
        let mut file = fs::File::create(&tmp)?;
        file.write_all(contents.as_bytes())?;
        file.sync_all()?;
    }
    fs::rename(&tmp, path).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })
}

pub fn write_doc(
    root: &Path,
    collection: Collection,
    id: &str,
    doc: &Value,
) -> io::Result<PathBuf> {
    let path = root.join(collection.dir_name()).join(format!("{id}.json"));
    write_atomic(&path, &to_canonical_string(doc))?;
    Ok(path)
}

/// Reads one document for editing. `None` when the file does not exist; a file
/// that is not a JSON object is an error, so it is never overwritten.
pub fn read_doc(
    root: &Path,
    collection: Collection,
    id: &str,
) -> Result<Option<Map<String, Value>>, WriteError> {
    let path = root.join(collection.dir_name()).join(format!("{id}.json"));
    let text = match fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(WriteError::Io(path, e)),
    };
    let corrupt = |why: String| WriteError::Corrupt(relative_file(collection, id), why);
    match serde_json::from_str(&text) {
        Ok(Value::Object(doc)) => Ok(Some(doc)),
        Ok(_) => Err(corrupt("the file is not a JSON object".into())),
        Err(e) => Err(corrupt(e.to_string())),
    }
}

#[derive(Debug)]
pub enum WriteError {
    UnknownProject(String),
    ProjectExists(String),
    BadProjectId(String),
    InvalidCard(String),
    NothingToLog,
    /// `done` tells whether a done or an open check was looked for.
    NoSuchCheck {
        file: String,
        what: String,
        done: bool,
    },
    EmptyIdea,
    /// An open idea with this text is already there.
    SameIdea {
        file: String,
        text: String,
    },
    NoSuchIdea {
        file: String,
        text: String,
        done: bool,
    },
    AuditOrder {
        date: NaiveDate,
        next: NaiveDate,
    },
    OlderAudit {
        date: NaiveDate,
        last: NaiveDate,
    },
    NoSuchEntry(String),
    ChangedOnDisk(String),
    UnknownKind(String),
    /// Why `settings.json` was not written.
    Settings(String),
    /// Another entry already covers that day.
    DayTaken {
        site: String,
        date: String,
        file: String,
    },
    NothingToMerge {
        site: String,
        date: String,
    },
    CannotMerge {
        files: [String; 2],
        field: String,
    },
    Io(PathBuf, io::Error),
    Corrupt(String, String),
}

impl fmt::Display for WriteError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            WriteError::UnknownProject(site) => write!(
                f,
                "no project \"{site}\": add {} first",
                relative_file(Collection::Sites, site)
            ),
            WriteError::ProjectExists(file) => {
                write!(f, "{file} already exists; pick another id")
            }
            WriteError::BadProjectId(id) => write!(
                f,
                "\"{id}\" can't be a project id: use lowercase letters a-z, digits, dots and hyphens, for example example.com"
            ),
            WriteError::InvalidCard(why) => write!(f, "nothing was saved: {why}"),
            WriteError::NothingToLog => {
                write!(f, "nothing to log: give at least one count or a note")
            }
            WriteError::NoSuchCheck { file, what, done } => write!(
                f,
                "{file}: no {} check \"{what}\"; it may have changed on disk",
                if *done { "done" } else { "open" }
            ),
            WriteError::EmptyIdea => write!(f, "write the idea down first"),
            WriteError::SameIdea { file, text } => {
                write!(f, "{file} already has an open idea \"{text}\"")
            }
            WriteError::NoSuchIdea { file, text, done } => write!(
                f,
                "{file}: no {} idea \"{text}\"; it may have changed on disk",
                if *done { "done" } else { "open" }
            ),
            WriteError::AuditOrder { date, next } => write!(
                f,
                "the next audit ({next}) must be later than this one ({date})"
            ),
            WriteError::OlderAudit { date, last } => write!(
                f,
                "a newer audit is already recorded ({last}); {date} would replace it"
            ),
            WriteError::UnknownKind(id) => write!(
                f,
                "no work type \"{id}\"; the types are listed by `hangar settings`"
            ),
            WriteError::Settings(why) => write!(f, "settings not saved: {why}"),
            WriteError::NoSuchEntry(file) => write!(f, "no entry {file}"),
            WriteError::ChangedOnDisk(_) => write!(
                f,
                "this was changed elsewhere since you opened it; press Esc and open the form again, your changes are kept"
            ),
            WriteError::DayTaken { site, date, file } => write!(
                f,
                "{site} already has an entry on {date} ({file}); pick another day or merge them"
            ),
            WriteError::NothingToMerge { site, date } => {
                write!(f, "{site} has fewer than two entries on {date}")
            }
            WriteError::CannotMerge {
                files: [a, b],
                field,
            } => write!(
                f,
                "{a} and {b} have a different \"{field}\"; edit one of them before merging"
            ),
            WriteError::Io(path, e) => write!(f, "cannot read or write {}: {e}", path.display()),
            WriteError::Corrupt(file, why) => {
                write!(f, "{file}: {why}; fix it first")
            }
        }
    }
}

impl std::error::Error for WriteError {}

#[derive(Debug, Clone)]
pub struct LogRequest {
    pub site: String,
    pub date: NaiveDate,
    pub counts: Counts,
    pub note: Option<String>,
    pub source: String,
    pub now_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LogOutcome {
    Created(String),
    Updated(String),
}

impl LogOutcome {
    pub fn id(&self) -> &str {
        match self {
            LogOutcome::Created(id) | LogOutcome::Updated(id) => id,
        }
    }
}

/// Creates the entry for `site` on `date`, or adds to it when one exists:
/// counts are added and the note is appended. This keeps the rule of one
/// entry per project per day.
pub fn log_entry(ws: &Workspace, req: &LogRequest) -> Result<LogOutcome, WriteError> {
    if !ws.sites.contains_key(&req.site) {
        return Err(WriteError::UnknownProject(req.site.clone()));
    }
    if let Some((id, _)) = req.counts.iter().find(|(id, _)| !ws.settings.knows(id)) {
        return Err(WriteError::UnknownKind(id.to_string()));
    }
    let note = req.note.as_deref().map(str::trim).filter(|n| !n.is_empty());
    if req.counts.is_empty() && note.is_none() {
        return Err(WriteError::NothingToLog);
    }
    let date = req.date.format("%Y-%m-%d").to_string();
    let existing = ws
        .entries
        .iter()
        .find(|(_, e)| e.site == req.site && e.date == date)
        .map(|(id, _)| id.clone());

    let (id, mut doc, outcome) = match existing {
        Some(id) => {
            let doc = read_doc(&ws.root, Collection::Entries, &id)?.ok_or_else(|| {
                WriteError::Io(
                    ws.root.join(relative_file(Collection::Entries, &id)),
                    io::ErrorKind::NotFound.into(),
                )
            })?;
            (id.clone(), doc, LogOutcome::Updated(id))
        }
        None => {
            let id = new_entry_id(ws, &req.site, req.date, note);
            let mut doc = Map::new();
            doc.insert("site".into(), Value::from(req.site.clone()));
            doc.insert("date".into(), Value::from(date.clone()));
            doc.insert("source".into(), Value::from(req.source.clone()));
            doc.insert("createdAt".into(), Value::from(req.now_ms));
            (id.clone(), doc, LogOutcome::Created(id))
        }
    };

    for (key, add) in req.counts.iter() {
        let current = doc.get(key).and_then(Value::as_u64).unwrap_or(0);
        doc.insert(key.into(), Value::from(current + u64::from(add)));
    }
    if let Some(note) = note {
        let merged = match doc.get("note").and_then(Value::as_str).map(str::trim) {
            Some(old) if !old.is_empty() => join_notes(old, note),
            _ => note.to_string(),
        };
        doc.insert("note".into(), Value::from(merged));
    }

    write_doc(&ws.root, Collection::Entries, &id, &Value::Object(doc))
        .map_err(|e| WriteError::Io(ws.root.join(relative_file(Collection::Entries, &id)), e))?;
    Ok(outcome)
}

/// Appends `more` to a note, unless the note already says it.
pub(crate) fn join_notes(note: &str, more: &str) -> String {
    let (note, more) = (note.trim(), more.trim());
    if note.contains(more) {
        note.to_string()
    } else if more.contains(note) {
        more.to_string()
    } else if note.ends_with(['.', '!', '?']) {
        format!("{note} {more}")
    } else {
        format!("{note}; {more}")
    }
}

/// `c-YYYYMMDD-<site>-<short-description>`, as the work log README defines it.
fn new_entry_id(ws: &Workspace, site: &str, date: NaiveDate, note: Option<&str>) -> String {
    let words: Vec<String> = note
        .map(|n| {
            slug(n)
                .split('-')
                .filter(|w| w.len() > 2)
                .take(3)
                .map(String::from)
                .collect()
        })
        .unwrap_or_default();
    let tail = if words.is_empty() {
        "log".to_string()
    } else {
        words.join("-")
    };
    let base = format!("c-{}-{}-{}", date.format("%Y%m%d"), slug(site), tail);
    let mut id = base.clone();
    let mut n = 2;
    while ws.entries.contains_key(&id)
        || ws
            .root
            .join(relative_file(Collection::Entries, &id))
            .exists()
    {
        id = format!("{base}-{n}");
        n += 1;
    }
    id
}

fn slug(text: &str) -> String {
    let mut out = String::new();
    for ch in text.chars().flat_map(char::to_lowercase) {
        let ch = match ch {
            'ą' => 'a',
            'ć' => 'c',
            'ę' => 'e',
            'ł' => 'l',
            'ń' => 'n',
            'ó' => 'o',
            'ś' => 's',
            'ź' | 'ż' => 'z',
            c => c,
        };
        if ch.is_ascii_alphanumeric() || ch == '.' {
            out.push(ch);
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    out.trim_matches('-').to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::load;

    fn ws_with(files: &[(&str, &str)]) -> (tempfile::TempDir, Workspace) {
        let tmp = tempfile::tempdir().unwrap();
        for (rel, body) in files {
            let p = tmp.path().join(rel);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, body).unwrap();
        }
        let ws = load(tmp.path()).unwrap();
        (tmp, ws)
    }

    fn req(note: &str, counts: Counts) -> LogRequest {
        LogRequest {
            site: "example.com".into(),
            date: NaiveDate::from_ymd_opt(2026, 12, 19).unwrap(),
            counts,
            note: Some(note.into()),
            source: "claude".into(),
            now_ms: 1_797_000_000_000,
        }
    }

    #[test]
    fn canonical_output_is_sorted_and_indented() {
        let v: Value =
            serde_json::from_str(r#"{"tier":"core","name":"x","cadence":4,"a":{"z":1,"b":2}}"#)
                .unwrap();
        assert_eq!(
            to_canonical_string(&v),
            "{\n  \"a\": {\n    \"b\": 2,\n    \"z\": 1\n  },\n  \"cadence\": 4,\n  \"name\": \"x\",\n  \"tier\": \"core\"\n}\n"
        );
    }

    #[test]
    fn creates_entry_with_readme_id() {
        let (tmp, ws) = ws_with(&[(
            "sites/example.com.json",
            r#"{"name":"example.com","cadence":4}"#,
        )]);
        let out = log_entry(
            &ws,
            &req(
                "Nowy artykuł o żółwiach",
                [("new", 1)].into_iter().collect(),
            ),
        )
        .unwrap();
        assert_eq!(
            out,
            LogOutcome::Created("c-20261219-example.com-nowy-artykul-zolwiach".into())
        );
        let text = fs::read_to_string(
            tmp.path()
                .join("entries")
                .join(format!("{}.json", out.id())),
        )
        .unwrap();
        assert_eq!(
            text,
            "{\n  \"createdAt\": 1797000000000,\n  \"date\": \"2026-12-19\",\n  \"new\": 1,\n  \"note\": \"Nowy artykuł o żółwiach\",\n  \"site\": \"example.com\",\n  \"source\": \"claude\"\n}\n"
        );
    }

    #[test]
    fn updates_same_day_entry_and_keeps_unknown_fields() {
        let (tmp, ws) = ws_with(&[
            (
                "sites/example.com.json",
                r#"{"name":"example.com","cadence":4}"#,
            ),
            (
                "entries/c-20261219-example.com-first.json",
                r#"{"site":"example.com","date":"2026-12-19","new":1,"note":"First page","links":["https://example.com/a"],"source":"manual"}"#,
            ),
        ]);
        let out = log_entry(
            &ws,
            &req(
                "Fixed titles",
                [("new", 1), ("fix", 2)].into_iter().collect(),
            ),
        )
        .unwrap();
        assert_eq!(
            out,
            LogOutcome::Updated("c-20261219-example.com-first".into())
        );
        let text = fs::read_to_string(tmp.path().join("entries/c-20261219-example.com-first.json"))
            .unwrap();
        let v: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(v["new"], 2);
        assert_eq!(v["fix"], 2);
        assert_eq!(v["note"], "First page; Fixed titles");
        assert_eq!(v["links"][0], "https://example.com/a");
        assert_eq!(v["source"], "manual");
        assert!(fs::read_dir(tmp.path().join("entries")).unwrap().all(|e| !e
            .unwrap()
            .file_name()
            .to_string_lossy()
            .contains(".tmp-")));
    }

    #[test]
    fn refuses_unknown_project_and_empty_log() {
        let (_tmp, ws) = ws_with(&[(
            "sites/example.com.json",
            r#"{"name":"example.com","cadence":4}"#,
        )]);
        let mut r = req("x", Counts::default());
        r.site = "nope.test".into();
        assert!(matches!(
            log_entry(&ws, &r),
            Err(WriteError::UnknownProject(_))
        ));
        let mut r = req("", Counts::default());
        r.note = None;
        assert!(matches!(log_entry(&ws, &r), Err(WriteError::NothingToLog)));
    }
}

//! Settings kept with the data, `settings.json`: the work types and the
//! limits for judging a project. The file is optional, and what it leaves out
//! keeps its default.

use std::collections::BTreeSet;
use std::fs;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::model::Counts;
use crate::schema;
use crate::store::{Problem, Severity, Workspace};
use crate::write::{to_canonical_string, write_atomic, WriteError};

pub const FILE: &str = "settings.json";

/// Types every folder has. Entries, agents and older tools rely on them, so
/// they can be hidden but not removed.
const BUILT_IN: [(&str, &str, &str); 4] = [
    ("new", "New content", "amber"),
    ("fix", "Fix", "green"),
    ("tech", "Technical", "blue"),
    ("sponsored", "Sponsored", "violet"),
];

/// Fields of an entry or a history week that a type cannot be named after.
const RESERVED: [&str; 14] = [
    "site",
    "date",
    "note",
    "source",
    "createdat",
    "kind",
    "version",
    "links",
    "raw",
    "weeks",
    "merge",
    "seen",
    "next",
    "id",
];

/// A type of work the Shiplog counts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Kind {
    /// The field with its count in entries.
    pub id: String,
    pub name: String,
    /// A lamp of the app's palette, see `schemas/settings.schema.json`.
    pub color: String,
    /// Counts as new content, which is what a cadence is about.
    #[serde(default)]
    pub cadence: bool,
    #[serde(default)]
    pub hidden: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Limits {
    /// Weeks without work after which a project with no cadence is quiet.
    pub quiet_weeks: u32,
    /// Days ahead that count as due soon.
    pub due_soon_days: u32,
    /// A project is over-invested at this many times its expected share...
    pub heavy_ratio: f64,
    /// ...and only with at least this many units of work in the window.
    pub heavy_min_units: u32,
    /// A core or growth project gets too little at this part of its share.
    pub light_ratio: f64,
}

impl Default for Limits {
    fn default() -> Self {
        Limits {
            quiet_weeks: 8,
            due_soon_days: 7,
            heavy_ratio: 2.0,
            heavy_min_units: 3,
            light_ratio: 0.25,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Settings {
    #[serde(default = "built_in")]
    pub kinds: Vec<Kind>,
    #[serde(default)]
    pub limits: Limits,
}

fn built_in() -> Vec<Kind> {
    BUILT_IN
        .iter()
        .map(|(id, name, color)| Kind {
            id: id.to_string(),
            name: name.to_string(),
            color: color.to_string(),
            cadence: *id == "new",
            hidden: false,
        })
        .collect()
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            kinds: built_in(),
            limits: Limits::default(),
        }
    }
}

impl Settings {
    pub fn knows(&self, id: &str) -> bool {
        self.kinds.iter().any(|k| k.id == id)
    }

    /// Whether this work counts as new content.
    pub fn has_new(&self, counts: &Counts) -> bool {
        self.kinds
            .iter()
            .any(|k| k.cadence && counts.get(&k.id) > 0)
    }

    /// Problems a schema cannot describe.
    fn faults(&self) -> Vec<String> {
        let mut out = Vec::new();
        let mut ids = BTreeSet::new();
        let mut names = BTreeSet::new();
        for k in &self.kinds {
            if RESERVED.contains(&k.id.as_str()) {
                out.push(format!("\"{}\" is a field of its own in entries, so a work type cannot use it as its id", k.id));
            }
            if !ids.insert(&k.id) {
                out.push(format!("two work types have the id \"{}\"", k.id));
            }
            if !names.insert(k.name.trim().to_lowercase()) {
                out.push(format!("two work types are called \"{}\"", k.name.trim()));
            }
        }
        out
    }

    fn with_built_in(mut self) -> Self {
        for mut k in built_in() {
            if !self.knows(&k.id) {
                k.hidden = true;
                k.cadence = false;
                self.kinds.push(k);
            }
        }
        self
    }
}

fn parse(doc: Value) -> Result<Settings, Vec<String>> {
    let broken = schema::validate_settings(&doc);
    if !broken.is_empty() {
        return Err(broken);
    }
    let settings: Settings = serde_json::from_value(doc).map_err(|e| vec![e.to_string()])?;
    let faults = settings.faults();
    if faults.is_empty() {
        Ok(settings.with_built_in())
    } else {
        Err(faults)
    }
}

fn read(root: &Path) -> Result<Option<Value>, String> {
    match fs::read_to_string(root.join(FILE)) {
        Ok(text) => serde_json::from_str(&text)
            .map(Some)
            .map_err(|e| format!("invalid JSON ({e})")),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("cannot read the file ({e})")),
    }
}

/// Reads the settings. A broken file gives the defaults and says why.
pub(crate) fn load(root: &Path) -> (Settings, Vec<Problem>) {
    let found = match read(root) {
        Ok(None) => return (Settings::default(), Vec::new()),
        Ok(Some(doc)) => parse(doc),
        Err(e) => Err(vec![e]),
    };
    match found {
        Ok(settings) => {
            let mut problems = Vec::new();
            if !settings.kinds.iter().any(|k| k.cadence) {
                problems.push(problem(
                    "no work type counts as new content, so no project can keep its cadence".into(),
                    Severity::Warning,
                ));
            }
            (settings, problems)
        }
        Err(messages) => (
            Settings::default(),
            messages
                .into_iter()
                .map(|m| {
                    problem(
                        format!("{m}; the default settings are used"),
                        Severity::Error,
                    )
                })
                .collect(),
        ),
    }
}

fn problem(message: String, severity: Severity) -> Problem {
    Problem {
        file: FILE.into(),
        message,
        severity,
    }
}

/// Where a type is still counted, as the files that would lose it.
fn uses(ws: &Workspace, id: &str) -> usize {
    let entries = ws.entries.values().filter(|e| e.counts.get(id) > 0).count();
    let weeks = ws
        .history
        .values()
        .flat_map(|h| h.weeks.values())
        .filter(|w| w.counts.get(id) > 0)
        .count();
    entries + weeks
}

/// Writes new settings. `seen` is what the form showed: the write is refused
/// when the file says something else by now. Unknown fields are kept.
pub fn save(ws: &Workspace, next: &Settings, seen: &Settings) -> Result<(), WriteError> {
    if *seen != ws.settings {
        return Err(WriteError::ChangedOnDisk(FILE.into()));
    }
    if ws
        .problems
        .iter()
        .any(|p| p.file == FILE && p.severity == Severity::Error)
    {
        return Err(WriteError::Settings(
            "the file has errors; correct it first, so that nothing in it is lost".into(),
        ));
    }
    let mut doc = match read(&ws.root).map_err(WriteError::Settings)? {
        Some(Value::Object(doc)) => doc,
        None => Map::new(),
        Some(_) => return Err(WriteError::Settings("it is not a JSON object".into())),
    };
    for k in &ws.settings.kinds {
        if next.knows(&k.id) {
            continue;
        }
        if BUILT_IN.iter().any(|(id, _, _)| *id == k.id) {
            return Err(WriteError::Settings(format!(
                "\"{}\" is built in; hide it instead of removing it",
                k.name
            )));
        }
        let n = uses(ws, &k.id);
        if n > 0 {
            return Err(WriteError::Settings(format!(
                "\"{}\" is used in {n} place(s); hide it instead of removing it",
                k.name
            )));
        }
    }

    let old: Vec<Value> = doc
        .get("kinds")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let kinds = next
        .kinds
        .iter()
        .map(|k| {
            let mut item = old
                .iter()
                .find(|o| o.get("id").and_then(Value::as_str) == Some(&k.id))
                .and_then(Value::as_object)
                .cloned()
                .unwrap_or_default();
            item.insert("id".into(), Value::from(k.id.clone()));
            item.insert("name".into(), Value::from(k.name.trim()));
            item.insert("color".into(), Value::from(k.color.clone()));
            for (key, on) in [("cadence", k.cadence), ("hidden", k.hidden)] {
                if on {
                    item.insert(key.into(), Value::from(true));
                } else {
                    item.remove(key);
                }
            }
            Value::Object(item)
        })
        .collect();
    doc.insert("kinds".into(), Value::Array(kinds));

    let mut limits = doc
        .get("limits")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    if let Ok(Value::Object(new)) = serde_json::to_value(&next.limits) {
        for (key, value) in new {
            // 2.0 is written as 2, the way a person would.
            let whole = value.as_f64().filter(|n| n.fract() == 0.0);
            limits.insert(key, whole.map_or(value, |n| Value::from(n as i64)));
        }
    }
    doc.insert("limits".into(), Value::Object(limits));

    let doc = Value::Object(doc);
    parse(doc.clone()).map_err(|m| WriteError::Settings(m.join("; ")))?;
    let path = ws.root.join(FILE);
    write_atomic(&path, &to_canonical_string(&doc)).map_err(|e| WriteError::Io(path, e))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::attention;
    use crate::model::parse_date;
    use crate::store::load as load_ws;

    fn folder(files: &[(&str, &str)]) -> tempfile::TempDir {
        let tmp = tempfile::tempdir().unwrap();
        for (rel, body) in files {
            let path = tmp.path().join(rel);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, body).unwrap();
        }
        tmp
    }

    const SITE: (&str, &str) = (
        "sites/example.com.json",
        r#"{"name":"example.com","cadence":4}"#,
    );
    const RESEARCH: (&str, &str) = (
        "settings.json",
        r#"{"owner":"me","kinds":[{"id":"research","name":"Research","color":"teal","cadence":true,"icon":"x"},{"id":"new","name":"Article","color":"pink","cadence":true}]}"#,
    );
    const ENTRY: (&str, &str) = (
        "entries/a.json",
        r#"{"site":"example.com","date":"2026-12-10","research":2,"priority":3}"#,
    );

    #[test]
    fn no_file_means_the_four_types_and_default_limits() {
        let tmp = folder(&[SITE]);
        let ws = load_ws(tmp.path()).unwrap();
        assert_eq!(ws.settings, Settings::default());
        assert!(ws.problems.is_empty());
        let ids: Vec<_> = ws.settings.kinds.iter().map(|k| k.id.as_str()).collect();
        assert_eq!(ids, ["new", "fix", "tech", "sponsored"]);
    }

    #[test]
    fn own_types_are_counted_and_other_numbers_are_not() {
        let tmp = folder(&[SITE, RESEARCH, ENTRY]);
        let ws = load_ws(tmp.path()).unwrap();
        assert!(ws.problems.is_empty(), "{:?}", ws.problems);
        let e = &ws.entries["a"];
        assert_eq!((e.counts.get("research"), e.counts.total()), (2, 2));
        assert!(e.extra.contains_key("priority") && !e.extra.contains_key("research"));
        // It counts as new content, so it sets the due date.
        let map = attention::build(&ws, parse_date("2026-12-19").unwrap(), 4, 4);
        assert_eq!(map.tracks[0].last_new.as_deref(), Some("2026-12-10"));
        // Types left out of the file stay known, but hidden.
        assert!(ws.settings.kinds.iter().any(|k| k.id == "fix" && k.hidden));
    }

    #[test]
    fn a_broken_file_gives_defaults_and_a_problem() {
        for body in [
            "{",
            r#"{"kinds":[{"id":"note","name":"Note","color":"teal"}]}"#,
            r#"{"kinds":[{"id":"a","name":"A","color":"teal"},{"id":"a","name":"B","color":"teal"}]}"#,
            r#"{"kinds":[{"id":"a","name":"A","color":"orange"}]}"#,
            r#"{"limits":{"heavyRatio":0}}"#,
        ] {
            let tmp = folder(&[SITE, ("settings.json", body)]);
            let ws = load_ws(tmp.path()).unwrap();
            assert_eq!(ws.settings, Settings::default(), "{body}");
            assert!(ws.problems.iter().any(|p| p.file == FILE), "{body}");
        }
    }

    #[test]
    fn save_keeps_unknown_fields_and_refuses_stale_or_lossy_changes() {
        let tmp = folder(&[SITE, RESEARCH, ENTRY]);
        let ws = load_ws(tmp.path()).unwrap();
        let seen = ws.settings.clone();

        let mut next = seen.clone();
        next.kinds.retain(|k| k.id != "research");
        assert!(
            matches!(save(&ws, &next, &seen), Err(WriteError::Settings(m)) if m.contains("hide"))
        );
        next = seen.clone();
        next.kinds.retain(|k| k.id != "tech");
        assert!(matches!(
            save(&ws, &next, &seen),
            Err(WriteError::Settings(_))
        ));

        next = seen.clone();
        next.kinds[0].name = "Study".into();
        next.limits.quiet_weeks = 12;
        save(&ws, &next, &seen).unwrap();
        let text = fs::read_to_string(tmp.path().join(FILE)).unwrap();
        assert!(text.contains(r#""icon": "x""#) && text.contains(r#""owner": "me""#));
        assert!(text.contains(r#""heavyRatio": 2,"#), "{text}");
        let again = load_ws(tmp.path()).unwrap();
        assert_eq!(again.settings, next);
        assert!(matches!(
            save(&again, &next, &seen),
            Err(WriteError::ChangedOnDisk(_))
        ));
    }
}

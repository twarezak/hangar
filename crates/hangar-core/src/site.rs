//! Adding and editing project cards, `sites/<id>.json`.

use std::fs;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::model::Tier;
use crate::schema;
use crate::store::{relative_file, Collection, Workspace};
use crate::write::{read_doc, write_doc, WriteError};

/// The card fields a person edits. A text that is empty stands for a field the
/// card does not have.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Card {
    pub name: String,
    pub cadence: f64,
    pub tier: Tier,
    pub kind: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub github: String,
    #[serde(default)]
    pub repo: String,
    #[serde(default)]
    pub stack: String,
    #[serde(default)]
    pub hosting: String,
}

impl Card {
    /// A new project: new content every 4 weeks, in maintenance.
    pub fn new(name: &str) -> Card {
        Card {
            name: name.to_string(),
            cadence: 4.0,
            tier: Tier::Maint,
            kind: "site".into(),
            note: String::new(),
            url: String::new(),
            github: String::new(),
            repo: String::new(),
            stack: String::new(),
            hosting: String::new(),
        }
    }

    /// The card as it stands in the loaded data folder.
    pub fn of(ws: &Workspace, id: &str) -> Result<Card, WriteError> {
        known(ws, id)?;
        let doc = open(ws, id)?;
        Ok(Card::from_doc(&doc))
    }

    fn from_doc(doc: &Map<String, Value>) -> Card {
        let text = |key: &str| {
            let value = doc.get(key).and_then(Value::as_str).unwrap_or_default();
            value.trim().to_string()
        };
        let kind = text("kind");
        Card {
            name: text("name"),
            cadence: doc.get("cadence").and_then(Value::as_f64).unwrap_or(0.0),
            tier: doc
                .get("tier")
                .and_then(|v| Tier::deserialize(v).ok())
                .unwrap_or(Tier::Maint),
            kind: if kind.is_empty() { "site".into() } else { kind },
            note: text("note"),
            url: text("url"),
            github: text("github"),
            repo: text("repo"),
            stack: text("stack"),
            hosting: text("hosting"),
        }
    }

    fn trimmed(&self) -> Card {
        let trim = |s: &String| s.trim().to_string();
        Card {
            name: trim(&self.name),
            cadence: self.cadence,
            tier: self.tier,
            kind: trim(&self.kind),
            note: trim(&self.note),
            url: trim(&self.url),
            github: trim(&self.github),
            repo: trim(&self.repo),
            stack: trim(&self.stack),
            hosting: trim(&self.hosting),
        }
    }

    /// Writes the fields that differ from `before` and leaves the rest of the
    /// document as it is, including defaults the card does not spell out.
    fn apply(&self, before: Option<&Card>, doc: &mut Map<String, Value>) {
        if before.is_none_or(|b| b.cadence != self.cadence) {
            doc.insert("cadence".into(), number(self.cadence));
        }
        if before.is_none_or(|b| b.tier != self.tier) {
            doc.insert("tier".into(), self.tier.as_str().into());
        }
        let default_kind = before.is_none() && self.kind == "site";
        if !default_kind && before.is_none_or(|b| b.kind != self.kind) {
            doc.insert("kind".into(), self.kind.clone().into());
        }
        let texts = |c: &Card| {
            [
                ("name", c.name.clone()),
                ("note", c.note.clone()),
                ("url", c.url.clone()),
                ("github", c.github.clone()),
                ("repo", c.repo.clone()),
                ("stack", c.stack.clone()),
                ("hosting", c.hosting.clone()),
            ]
        };
        let old = before.map(texts);
        for (i, (key, value)) in texts(self).into_iter().enumerate() {
            if old.as_ref().is_some_and(|o| o[i].1 == value) {
                continue;
            }
            if value.is_empty() && key != "name" {
                doc.remove(key);
            } else {
                doc.insert(key.into(), value.into());
            }
        }
    }
}

/// Whole weeks are written as `4`, the way people and agents write them.
fn number(n: f64) -> Value {
    if n.fract() == 0.0 && (0.0..=f64::from(u32::MAX)).contains(&n) {
        Value::from(n as u32)
    } else {
        Value::from(n)
    }
}

/// Adds `sites/<id>.json`. Never replaces a file that is already there.
pub fn create_site(ws: &Workspace, id: &str, card: &Card) -> Result<(), WriteError> {
    if !valid_id(id) {
        return Err(WriteError::BadProjectId(id.to_string()));
    }
    let file = relative_file(Collection::Sites, id);
    let path = ws
        .root
        .join(Collection::Sites.dir_name())
        .join(format!("{id}.json"));
    if path.exists() {
        return Err(WriteError::ProjectExists(file));
    }
    let mut doc = Map::new();
    card.trimmed().apply(None, &mut doc);
    save(ws, id, doc)
}

/// Changes a card and keeps every field that is not in [`Card`]. With `seen`,
/// the write is refused when the file no longer holds what the form showed.
pub fn edit_site(
    ws: &Workspace,
    id: &str,
    card: &Card,
    seen: Option<&Card>,
) -> Result<(), WriteError> {
    known(ws, id)?;
    let mut doc = open(ws, id)?;
    let before = Card::from_doc(&doc);
    if seen.is_some_and(|s| s.trimmed() != before) {
        return Err(WriteError::ChangedOnDisk(relative_file(
            Collection::Sites,
            id,
        )));
    }
    card.trimmed().apply(Some(&before), &mut doc);
    save(ws, id, doc)
}

/// Every file that belongs to a project, its card last. Files with errors in
/// them count too, except entries: a broken one does not say whose it is.
pub fn project_files(ws: &Workspace, id: &str) -> Result<Vec<(Collection, String)>, WriteError> {
    known(ws, id)?;
    let entries = entries_of(ws, id).into_iter();
    let mut files: Vec<_> = entries.map(|e| (Collection::Entries, e)).collect();
    for collection in Collection::ALL {
        if matches!(collection, Collection::Sites | Collection::Entries) {
            continue;
        }
        if ws.root.join(relative_file(collection, id)).is_file() {
            files.push((collection, id.to_string()));
        }
    }
    files.push((Collection::Sites, id.to_string()));
    Ok(files)
}

fn entries_of(ws: &Workspace, id: &str) -> Vec<String> {
    ws.entries
        .iter()
        .filter(|(_, e)| e.site == id)
        .map(|(entry, _)| entry.clone())
        .collect()
}

/// Deletes a project with everything recorded about it and returns the removed
/// files. `seen` are the ids of the entries the user was asked about. The card
/// goes last, so a deletion that stops half way can be run again.
pub fn delete_site(
    ws: &Workspace,
    id: &str,
    seen: Option<&[String]>,
) -> Result<Vec<String>, WriteError> {
    let files = project_files(ws, id)?;
    if let Some(seen) = seen {
        let mut seen = seen.to_vec();
        seen.sort();
        if seen != entries_of(ws, id) {
            return Err(WriteError::ChangedOnDisk(relative_file(
                Collection::Sites,
                id,
            )));
        }
    }
    let mut removed = Vec::new();
    for (collection, name) in files {
        let file = relative_file(collection, &name);
        let path = ws.root.join(&file);
        fs::remove_file(&path).map_err(|e| WriteError::Io(path, e))?;
        removed.push(file);
    }
    Ok(removed)
}

fn save(ws: &Workspace, id: &str, doc: Map<String, Value>) -> Result<(), WriteError> {
    let text = |key: &str| doc.get(key).and_then(Value::as_str).unwrap_or_default();
    if text("name").is_empty() {
        return Err(WriteError::InvalidCard("the project needs a name".into()));
    }
    // JSON has no infinity or NaN: they would arrive here as null.
    if !doc
        .get("cadence")
        .and_then(Value::as_f64)
        .is_some_and(|n| n >= 0.0)
    {
        return Err(WriteError::InvalidCard(
            "the cadence is a number of weeks, 0 or more".into(),
        ));
    }
    let doc = Value::Object(doc);
    let errors = schema::validate(Collection::Sites, &doc);
    if !errors.is_empty() {
        return Err(WriteError::InvalidCard(errors.join("; ")));
    }
    let path = ws.root.join(Collection::Sites.dir_name());
    write_doc(&ws.root, Collection::Sites, id, &doc)
        .map(|_| ())
        .map_err(|e| WriteError::Io(path.join(format!("{id}.json")), e))
}

/// Only ids from the loaded folder are opened, so an id can't point elsewhere.
fn known(ws: &Workspace, id: &str) -> Result<(), WriteError> {
    if ws.sites.contains_key(id) {
        return Ok(());
    }
    let file = relative_file(Collection::Sites, id);
    match ws.problems.iter().find(|p| p.file == file) {
        Some(p) => Err(WriteError::Corrupt(file, p.message.clone())),
        None => Err(WriteError::UnknownProject(id.to_string())),
    }
}

fn open(ws: &Workspace, id: &str) -> Result<Map<String, Value>, WriteError> {
    read_doc(&ws.root, Collection::Sites, id)?
        .ok_or_else(|| WriteError::UnknownProject(id.to_string()))
}

/// The id is a file name on every system and the `site` of every entry, so new
/// ones stay with lowercase ASCII, digits, dots and hyphens.
fn valid_id(id: &str) -> bool {
    let edge = |c: Option<char>| c.is_some_and(|c| c.is_ascii_alphanumeric());
    edge(id.chars().next())
        && edge(id.chars().last())
        && id.len() <= 100
        && id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.' || c == '-')
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::load;

    const CARD: &str =
        r#"{"name":"example.com","cadence":4,"owner":"me","tags":["a"],"note":"Old note"}"#;

    fn ws() -> (tempfile::TempDir, Workspace) {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("sites")).unwrap();
        fs::write(dir.path().join("sites/example.com.json"), CARD).unwrap();
        let ws = load(dir.path()).unwrap();
        (dir, ws)
    }

    fn text(ws: &Workspace, id: &str) -> String {
        fs::read_to_string(ws.root.join("sites").join(format!("{id}.json"))).unwrap()
    }

    #[test]
    fn creates_a_card_that_loads_without_problems() {
        let (dir, ws) = ws();
        create_site(&ws, "new.example", &Card::new(" new.example ")).unwrap();
        assert_eq!(
            text(&ws, "new.example"),
            "{\n  \"cadence\": 4,\n  \"name\": \"new.example\",\n  \"tier\": \"maint\"\n}\n"
        );
        let ws = load(dir.path()).unwrap();
        assert!(ws.problems.is_empty(), "{:?}", ws.problems);
        assert!(ws.sites.contains_key("new.example"));
    }

    #[test]
    fn create_refuses_taken_and_unsafe_ids() {
        let (_dir, ws) = ws();
        let card = Card::new("x");
        assert!(matches!(
            create_site(&ws, "example.com", &card),
            Err(WriteError::ProjectExists(_))
        ));
        for id in ["", "../x", "a/b", "a b", ".x", "x.", "Example", "żuk"] {
            assert!(
                matches!(
                    create_site(&ws, id, &card),
                    Err(WriteError::BadProjectId(_))
                ),
                "{id:?}"
            );
        }
        assert_eq!(text(&ws, "example.com"), CARD);
    }

    #[test]
    fn create_never_replaces_an_invalid_file() {
        let (_dir, ws) = ws();
        fs::write(ws.root.join("sites/broken.json"), "{oops").unwrap();
        assert!(matches!(
            create_site(&ws, "broken", &Card::new("x")),
            Err(WriteError::ProjectExists(_))
        ));
        assert_eq!(text(&ws, "broken"), "{oops");
    }

    #[test]
    fn edit_keeps_unknown_fields_and_adds_no_defaults() {
        let (_dir, ws) = ws();
        let seen = Card::of(&ws, "example.com").unwrap();
        let next = Card {
            cadence: 1.5,
            note: String::new(),
            stack: "Astro".into(),
            ..seen.clone()
        };
        edit_site(&ws, "example.com", &next, Some(&seen)).unwrap();
        let doc: Value = serde_json::from_str(&text(&ws, "example.com")).unwrap();
        assert_eq!(
            doc,
            serde_json::json!({"name": "example.com", "cadence": 1.5, "owner": "me", "tags": ["a"], "stack": "Astro"})
        );
    }

    #[test]
    fn edit_refuses_stale_unknown_and_invalid() {
        let (_dir, ws) = ws();
        let seen = Card::of(&ws, "example.com").unwrap();
        let stale = Card {
            note: "Something else".into(),
            ..seen.clone()
        };
        assert!(matches!(
            edit_site(&ws, "example.com", &seen, Some(&stale)),
            Err(WriteError::ChangedOnDisk(_))
        ));
        assert!(matches!(
            edit_site(&ws, "../sites/example.com", &seen, None),
            Err(WriteError::UnknownProject(_))
        ));
        let bad = [
            Card {
                name: "  ".into(),
                ..seen.clone()
            },
            Card {
                cadence: -1.0,
                ..seen.clone()
            },
            Card {
                cadence: f64::NAN,
                ..seen.clone()
            },
            Card {
                kind: "spaceship".into(),
                ..seen.clone()
            },
        ];
        for card in &bad {
            assert!(matches!(
                edit_site(&ws, "example.com", card, Some(&seen)),
                Err(WriteError::InvalidCard(_))
            ));
        }
        assert_eq!(text(&ws, "example.com"), CARD);
    }

    #[test]
    fn delete_removes_only_the_files_of_the_project() {
        let (dir, _) = ws();
        let put = |rel: &str, body: &str| {
            let path = dir.path().join(rel);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, body).unwrap();
        };
        put(
            "sites/other.example.json",
            r#"{"name":"other.example","cadence":0}"#,
        );
        put(
            "entries/a.json",
            r#"{"site":"example.com","date":"2026-12-01","fix":1}"#,
        );
        put(
            "entries/b.json",
            r#"{"site":"other.example","date":"2026-12-01","fix":1}"#,
        );
        put(
            "ideas/example.com.json",
            r#"{"site":"example.com","ideas":[]}"#,
        );
        put(
            "ideas/other.example.json",
            r#"{"site":"other.example","ideas":[]}"#,
        );
        put("seo/example.com.json", "{ not json");
        let ws = load(dir.path()).unwrap();

        // An entry that came after the question stops it before anything goes.
        assert!(matches!(
            delete_site(&ws, "example.com", Some(&[])),
            Err(WriteError::ChangedOnDisk(_))
        ));
        assert!(dir.path().join("sites/example.com.json").exists());

        let removed = delete_site(&ws, "example.com", Some(&["a".into()])).unwrap();
        assert_eq!(removed.len(), 4);
        assert_eq!(removed[3], relative_file(Collection::Sites, "example.com"));
        let ws = load(dir.path()).unwrap();
        assert!(ws.problems.is_empty(), "{:?}", ws.problems);
        assert_eq!(ws.sites.len(), 1);
        assert_eq!(ws.entries.len(), 1);
        assert_eq!(ws.ideas.len(), 1);
    }

    #[test]
    fn delete_refuses_an_unknown_id() {
        let (_dir, ws) = ws();
        assert!(matches!(
            delete_site(&ws, "../sites/example.com", None),
            Err(WriteError::UnknownProject(_))
        ));
    }
}

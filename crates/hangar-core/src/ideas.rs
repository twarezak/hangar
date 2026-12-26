//! Changes to `ideas/<id>.json`: what could be done next in a project. The
//! file is read again right before each change, so an agent's work from a
//! moment ago is not lost.

use std::path::PathBuf;

use chrono::NaiveDate;
use serde_json::{Map, Value};

use crate::model::{Idea, Ideas};
use crate::store::{relative_file, Collection, Workspace};
use crate::write::{read_doc, write_doc, WriteError};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum IdeaChange {
    /// Marks an open idea done on this day.
    Done(NaiveDate),
    /// Opens a done idea again.
    Reopen,
    /// Replaces the text of an open idea.
    Edit(String),
    /// Removes an open idea.
    Delete,
}

/// Ideas that `query` can mean: an exact text wins, otherwise a part of it.
pub fn find_ideas<'a>(ideas: &'a Ideas, query: &str, done: bool) -> Vec<&'a Idea> {
    let q = query.trim().to_lowercase();
    let wanted = || ideas.ideas.iter().filter(|i| i.done == done);
    let exact: Vec<&Idea> = wanted().filter(|i| i.text.to_lowercase() == q).collect();
    if !exact.is_empty() {
        return exact;
    }
    wanted()
        .filter(|i| i.text.to_lowercase().contains(&q))
        .collect()
}

pub fn add_idea(
    ws: &Workspace,
    site: &str,
    text: &str,
    today: NaiveDate,
    source: &str,
) -> Result<PathBuf, WriteError> {
    let mut doc = open(ws, site)?;
    let ideas = ideas_mut(&mut doc, site)?;
    let text = new_text(ideas, site, text)?;
    let mut idea = Map::new();
    idea.insert("text".into(), Value::from(text));
    idea.insert("addedAt".into(), day_value(today));
    idea.insert("source".into(), Value::from(source));
    ideas.push(Value::Object(idea));
    save(ws, site, doc)
}

/// Changes the idea with exactly this text.
pub fn change_idea(
    ws: &Workspace,
    site: &str,
    text: &str,
    change: IdeaChange,
) -> Result<PathBuf, WriteError> {
    let mut doc = open(ws, site)?;
    let ideas = ideas_mut(&mut doc, site)?;
    let done = change == IdeaChange::Reopen;
    let missing = || WriteError::NoSuchIdea {
        file: relative_file(Collection::Ideas, site),
        text: text.to_string(),
        done,
    };
    let at = position(ideas, text, done).ok_or_else(missing)?;
    // Two open ideas with one text could not be told apart.
    let next = match &change {
        IdeaChange::Edit(next) if next.trim() != text => Some(new_text(ideas, site, next)?),
        IdeaChange::Reopen if position(ideas, text, false).is_some() => {
            return Err(same_idea(site, text))
        }
        _ => None,
    };
    if change == IdeaChange::Delete {
        ideas.remove(at);
        return save(ws, site, doc);
    }
    let idea = ideas[at].as_object_mut().ok_or_else(missing)?;
    match change {
        IdeaChange::Done(day) => {
            idea.insert("done".into(), Value::from(true));
            idea.insert("doneAt".into(), day_value(day));
        }
        IdeaChange::Reopen => {
            idea.remove("done");
            idea.remove("doneAt");
        }
        IdeaChange::Edit(_) | IdeaChange::Delete => {
            if let Some(next) = next {
                idea.insert("text".into(), Value::from(next));
            }
        }
    }
    save(ws, site, doc)
}

fn position(ideas: &[Value], text: &str, done: bool) -> Option<usize> {
    ideas.iter().position(|i| {
        i["text"].as_str() == Some(text) && i["done"].as_bool().unwrap_or(false) == done
    })
}

/// The trimmed text, if it can name an open idea of its own.
fn new_text(ideas: &[Value], site: &str, text: &str) -> Result<String, WriteError> {
    let text = text.trim();
    if text.is_empty() {
        return Err(WriteError::EmptyIdea);
    }
    if position(ideas, text, false).is_some() {
        return Err(same_idea(site, text));
    }
    Ok(text.to_string())
}

fn same_idea(site: &str, text: &str) -> WriteError {
    WriteError::SameIdea {
        file: relative_file(Collection::Ideas, site),
        text: text.to_string(),
    }
}

fn day_value(day: NaiveDate) -> Value {
    Value::from(day.format("%Y-%m-%d").to_string())
}

/// The project's ideas, or a new empty document.
fn open(ws: &Workspace, site: &str) -> Result<Map<String, Value>, WriteError> {
    if !ws.sites.contains_key(site) {
        return Err(WriteError::UnknownProject(site.to_string()));
    }
    Ok(
        read_doc(&ws.root, Collection::Ideas, site)?.unwrap_or_else(|| {
            let mut doc = Map::new();
            doc.insert("site".into(), Value::from(site));
            doc
        }),
    )
}

fn ideas_mut<'a>(
    doc: &'a mut Map<String, Value>,
    site: &str,
) -> Result<&'a mut Vec<Value>, WriteError> {
    doc.entry("ideas")
        .or_insert_with(|| Value::Array(Vec::new()))
        .as_array_mut()
        .ok_or_else(|| {
            WriteError::Corrupt(
                relative_file(Collection::Ideas, site),
                "\"ideas\" is not a list".into(),
            )
        })
}

fn save(ws: &Workspace, site: &str, doc: Map<String, Value>) -> Result<PathBuf, WriteError> {
    write_doc(&ws.root, Collection::Ideas, site, &Value::Object(doc))
        .map_err(|e| WriteError::Io(ws.root.join(relative_file(Collection::Ideas, site)), e))
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;
    use crate::model::parse_date;
    use crate::store::load;

    const IDEAS: &str = r#"{"site":"example.com","owner":"me","ideas":[
        {"text":"Town name generator","volume":900},
        {"text":"Dark mode","done":true,"doneAt":"2026-11-02"}]}"#;

    fn ws_with(ideas: Option<&str>) -> (tempfile::TempDir, Workspace) {
        let tmp = tempfile::tempdir().unwrap();
        fs::create_dir_all(tmp.path().join("sites")).unwrap();
        fs::write(
            tmp.path().join("sites").join("example.com.json"),
            r#"{"name":"example.com","cadence":4}"#,
        )
        .unwrap();
        if let Some(body) = ideas {
            fs::create_dir_all(tmp.path().join("ideas")).unwrap();
            fs::write(tmp.path().join("ideas").join("example.com.json"), body).unwrap();
        }
        let ws = load(tmp.path()).unwrap();
        (tmp, ws)
    }

    fn today() -> NaiveDate {
        parse_date("2026-12-20").unwrap()
    }

    fn on_disk(tmp: &tempfile::TempDir) -> Value {
        let text = fs::read_to_string(tmp.path().join("ideas").join("example.com.json")).unwrap();
        serde_json::from_str(&text).unwrap()
    }

    #[test]
    fn first_idea_creates_a_valid_file() {
        let (tmp, ws) = ws_with(None);
        add_idea(&ws, "example.com", "  Town names \n", today(), "manual").unwrap();
        let doc = on_disk(&tmp);
        assert_eq!(doc["ideas"][0]["text"], "Town names");
        assert_eq!(doc["ideas"][0]["addedAt"], "2026-12-20");
        let ws = load(tmp.path()).unwrap();
        assert!(ws.problems.is_empty(), "{:?}", ws.problems);
        assert_eq!(ws.ideas["example.com"].ideas.len(), 1);
    }

    #[test]
    fn changes_keep_unknown_fields() {
        let (tmp, ws) = ws_with(Some(IDEAS));
        let change = |text: &str, c| change_idea(&ws, "example.com", text, c).unwrap();
        change(
            "Town name generator",
            IdeaChange::Edit("Village names".into()),
        );
        change("Village names", IdeaChange::Done(today()));
        let doc = on_disk(&tmp);
        assert_eq!(doc["owner"], "me");
        assert_eq!(doc["ideas"][0]["volume"], 900);
        assert_eq!(doc["ideas"][0]["doneAt"], "2026-12-20");
        change("Dark mode", IdeaChange::Reopen);
        assert!(on_disk(&tmp)["ideas"][1].get("doneAt").is_none());
        change("Dark mode", IdeaChange::Delete);
        assert_eq!(on_disk(&tmp)["ideas"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn refuses_empty_repeated_and_missing_ideas() {
        let (tmp, ws) = ws_with(Some(IDEAS));
        let add = |site: &str, text: &str| add_idea(&ws, site, text, today(), "manual");
        assert!(matches!(
            add("example.com", " \n"),
            Err(WriteError::EmptyIdea)
        ));
        assert!(matches!(
            add("example.com", "Town name generator"),
            Err(WriteError::SameIdea { .. })
        ));
        assert!(matches!(
            add("other.example", "x"),
            Err(WriteError::UnknownProject(_))
        ));
        assert!(matches!(
            change_idea(&ws, "example.com", "Gone", IdeaChange::Delete),
            Err(WriteError::NoSuchIdea { .. })
        ));
        // A done idea may come up again, but then the old one stays done.
        add("example.com", "Dark mode").unwrap();
        assert!(matches!(
            change_idea(&ws, "example.com", "Dark mode", IdeaChange::Reopen),
            Err(WriteError::SameIdea { .. })
        ));
        assert_eq!(on_disk(&tmp)["ideas"].as_array().unwrap().len(), 3);
    }

    #[test]
    fn never_overwrites_a_broken_file() {
        let (tmp, ws) = ws_with(Some("{ not json"));
        let err = add_idea(&ws, "example.com", "x", today(), "manual").unwrap_err();
        assert!(err.to_string().contains("example.com.json"));
        let text = fs::read_to_string(tmp.path().join("ideas").join("example.com.json")).unwrap();
        assert_eq!(text, "{ not json");
    }

    #[test]
    fn finds_ideas_by_part_of_the_text() {
        let (_tmp, ws) = ws_with(Some(IDEAS));
        let ideas = &ws.ideas["example.com"];
        assert_eq!(find_ideas(ideas, "TOWN", false).len(), 1);
        assert!(find_ideas(ideas, "dark", false).is_empty());
        assert_eq!(find_ideas(ideas, "dark", true).len(), 1);
    }

    #[test]
    fn ideas_without_a_card_are_reported() {
        let (tmp, _) = ws_with(None);
        fs::create_dir_all(tmp.path().join("ideas")).unwrap();
        fs::write(
            tmp.path().join("ideas").join("lost.example.json"),
            r#"{"site":"lost.example","ideas":[]}"#,
        )
        .unwrap();
        let ws = load(tmp.path()).unwrap();
        assert_eq!(ws.problems.len(), 1);
        assert!(ws.problems[0].message.contains("has no card"));
    }
}

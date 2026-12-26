//! Reading the data folder. One document is one file; every file that cannot
//! be read, parsed or validated becomes a [`Problem`] with its path instead of
//! being skipped silently.

use std::collections::{BTreeMap, HashMap};
use std::fmt;
use std::fs;
use std::path::{Path, PathBuf};

use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;

use crate::model::{Entry, History, Ideas, Seo, Site};
use crate::schema;
use crate::settings::{self, Settings};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Collection {
    Sites,
    Entries,
    History,
    Seo,
    Ideas,
}

impl Collection {
    pub const ALL: [Collection; 5] = [
        Collection::Sites,
        Collection::Entries,
        Collection::History,
        Collection::Seo,
        Collection::Ideas,
    ];

    pub fn dir_name(self) -> &'static str {
        match self {
            Collection::Sites => "sites",
            Collection::Entries => "entries",
            Collection::History => "history",
            Collection::Seo => "seo",
            Collection::Ideas => "ideas",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    Error,
    Warning,
}

/// Something wrong with one file, shown to the user as is.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Problem {
    /// Path relative to the data folder, e.g. `entries/abc.json`.
    pub file: String,
    pub message: String,
    pub severity: Severity,
}

impl fmt::Display for Problem {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let tag = match self.severity {
            Severity::Error => "error",
            Severity::Warning => "warning",
        };
        write!(f, "{tag}: {}: {}", self.file, self.message)
    }
}

#[derive(Debug)]
pub enum LoadError {
    Missing(PathBuf),
    NotADataFolder(PathBuf),
}

impl fmt::Display for LoadError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            LoadError::Missing(p) => write!(f, "folder {} does not exist", p.display()),
            LoadError::NotADataFolder(p) => write!(
                f,
                "{} is not a Hangar data folder: expected a sites/ or entries/ folder in it or in its data/ subfolder",
                p.display()
            ),
        }
    }
}

impl std::error::Error for LoadError {}

/// Everything in the data folder, keyed by file name without `.json`.
#[derive(Debug, Clone, Default)]
pub struct Workspace {
    pub root: PathBuf,
    pub sites: BTreeMap<String, Site>,
    pub entries: BTreeMap<String, Entry>,
    pub history: BTreeMap<String, History>,
    pub seo: BTreeMap<String, Seo>,
    pub ideas: BTreeMap<String, Ideas>,
    pub settings: Settings,
    pub problems: Vec<Problem>,
}

/// Accepts either the data folder itself or a repository that keeps it in
/// `data/` (as the original work log does).
pub fn resolve_data_dir(dir: &Path) -> Result<PathBuf, LoadError> {
    if !dir.is_dir() {
        return Err(LoadError::Missing(dir.to_path_buf()));
    }
    let looks_like_data = |d: &Path| {
        d.join(Collection::Sites.dir_name()).is_dir()
            || d.join(Collection::Entries.dir_name()).is_dir()
    };
    if looks_like_data(dir) {
        return Ok(dir.to_path_buf());
    }
    let nested = dir.join("data");
    if looks_like_data(&nested) {
        return Ok(nested);
    }
    Err(LoadError::NotADataFolder(dir.to_path_buf()))
}

pub fn relative_file(collection: Collection, id: &str) -> String {
    Path::new(collection.dir_name())
        .join(format!("{id}.json"))
        .to_string_lossy()
        .into_owned()
}

pub fn load(dir: &Path) -> Result<Workspace, LoadError> {
    let root = resolve_data_dir(dir)?;
    let mut ws = Workspace {
        root: root.clone(),
        ..Workspace::default()
    };
    (ws.settings, ws.problems) = settings::load(&root);
    ws.sites = load_collection(&root, Collection::Sites, &mut ws.problems);
    ws.entries = load_collection(&root, Collection::Entries, &mut ws.problems);
    ws.history = load_collection(&root, Collection::History, &mut ws.problems);
    ws.seo = load_collection(&root, Collection::Seo, &mut ws.problems);
    ws.ideas = load_collection(&root, Collection::Ideas, &mut ws.problems);
    keep_work_types(&mut ws);
    cross_check(&mut ws);
    Ok(ws)
}

/// Only the types from the settings are work; other numbers stay in `extra`.
fn keep_work_types(ws: &mut Workspace) {
    let settings = &ws.settings;
    let known = |id: &str| settings.knows(id);
    for (id, e) in &mut ws.entries {
        e.counts.keep(known, &mut e.extra);
        // The schema checks the built-in types, and cannot know the others.
        for key in e.extra.keys().filter(|k| known(k)) {
            ws.problems.push(Problem {
                file: relative_file(Collection::Entries, id),
                message: format!("/{key}: the count of a work type must be a whole number"),
                severity: Severity::Error,
            });
        }
    }
    for h in ws.history.values_mut() {
        for w in h.weeks.values_mut() {
            w.counts.keep(known, &mut w.extra);
        }
    }
}

fn load_collection<T: DeserializeOwned>(
    root: &Path,
    collection: Collection,
    problems: &mut Vec<Problem>,
) -> BTreeMap<String, T> {
    let mut out = BTreeMap::new();
    let dir = root.join(collection.dir_name());
    let Ok(read) = fs::read_dir(&dir) else {
        return out;
    };
    let mut files: Vec<PathBuf> = read
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .collect();
    files.sort();
    for path in files {
        let Some(id) = path.file_stem().map(|s| s.to_string_lossy().into_owned()) else {
            continue;
        };
        let rel = relative_file(collection, &id);
        let mut fail = |message: String| {
            problems.push(Problem {
                file: rel.clone(),
                message,
                severity: Severity::Error,
            });
        };
        let text = match fs::read_to_string(&path) {
            Ok(t) => t,
            Err(e) => {
                fail(format!("cannot read the file ({e})"));
                continue;
            }
        };
        let value: Value = match serde_json::from_str(&text) {
            Ok(v) => v,
            Err(e) => {
                fail(format!("invalid JSON ({e})"));
                continue;
            }
        };
        let errors = schema::validate(collection, &value);
        if !errors.is_empty() {
            for e in errors {
                fail(e);
            }
            continue;
        }
        match serde_json::from_value::<T>(value) {
            Ok(doc) => {
                out.insert(id, doc);
            }
            Err(e) => fail(format!("does not match the data model ({e})")),
        }
    }
    out
}

/// Rules that span files: entries must point at a project card, one entry per
/// project per day, and per-project files should name their own project.
fn cross_check(ws: &mut Workspace) {
    let mut seen: HashMap<(String, String), String> = HashMap::new();
    for (id, e) in &ws.entries {
        let file = relative_file(Collection::Entries, id);
        if !ws.sites.contains_key(&e.site) {
            ws.problems.push(Problem {
                file: file.clone(),
                message: format!(
                    "project \"{}\" has no card ({} is missing)",
                    e.site,
                    relative_file(Collection::Sites, &e.site)
                ),
                severity: Severity::Warning,
            });
        }
        let key = (e.site.clone(), e.date.clone());
        if let Some(first) = seen.get(&key) {
            ws.problems.push(Problem {
                file,
                message: format!(
                    "second entry for {} on {} (the first is {}); keep one entry per project per day, for example with `hangar entry merge`",
                    e.site,
                    e.date,
                    relative_file(Collection::Entries, first)
                ),
                severity: Severity::Warning,
            });
        } else {
            seen.insert(key, id.clone());
        }
    }
    let mut mismatch = |collection: Collection, id: &str, site: &str| {
        if id != site {
            ws.problems.push(Problem {
                file: relative_file(collection, id),
                message: format!("\"site\" is \"{site}\" but the file name says \"{id}\""),
                severity: Severity::Warning,
            });
        }
    };
    for (id, h) in &ws.history {
        mismatch(Collection::History, id, &h.site);
    }
    for (id, s) in &ws.seo {
        mismatch(Collection::Seo, id, &s.site);
    }
    for (id, i) in &ws.ideas {
        mismatch(Collection::Ideas, id, &i.site);
    }
    // The app shows ideas in the project, so without a card nobody sees them.
    for id in ws.ideas.keys().filter(|id| !ws.sites.contains_key(*id)) {
        ws.problems.push(Problem {
            file: relative_file(Collection::Ideas, id),
            message: format!(
                "project \"{id}\" has no card ({} is missing)",
                relative_file(Collection::Sites, id)
            ),
            severity: Severity::Warning,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn write(root: &Path, rel: &str, body: &str) {
        let path = root.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, body).unwrap();
    }

    #[test]
    fn finds_nested_data_folder() {
        let tmp = tempfile::tempdir().unwrap();
        write(
            tmp.path(),
            "data/sites/example.com.json",
            r#"{"name":"example.com","cadence":4}"#,
        );
        let ws = load(tmp.path()).unwrap();
        assert_eq!(ws.root, tmp.path().join("data"));
        assert_eq!(ws.sites.len(), 1);
    }

    #[test]
    fn rejects_folder_without_data() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(matches!(
            load(tmp.path()),
            Err(LoadError::NotADataFolder(_))
        ));
    }

    #[test]
    fn bad_files_become_problems_not_silence() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        write(
            root,
            "sites/example.com.json",
            r#"{"name":"example.com","cadence":4}"#,
        );
        write(root, "entries/broken.json", "{ not json");
        write(
            root,
            "entries/bad-date.json",
            r#"{"site":"example.com","date":"2026/12/01"}"#,
        );
        write(
            root,
            "entries/a.json",
            r#"{"site":"example.com","date":"2026-12-01","new":1}"#,
        );
        write(
            root,
            "entries/b.json",
            r#"{"site":"example.com","date":"2026-12-01","fix":1}"#,
        );
        write(
            root,
            "entries/orphan.json",
            r#"{"site":"nowhere.test","date":"2026-12-02"}"#,
        );
        let ws = load(root).unwrap();
        assert_eq!(ws.entries.len(), 3);
        let files: Vec<_> = ws
            .problems
            .iter()
            .map(|p| (p.file.as_str(), p.severity))
            .collect();
        assert!(
            files.contains(&("entries/broken.json", Severity::Error)),
            "{files:?}"
        );
        assert!(files.contains(&("entries/bad-date.json", Severity::Error)));
        assert!(files.contains(&("entries/b.json", Severity::Warning)));
        assert!(files.contains(&("entries/orphan.json", Severity::Warning)));
    }

    #[test]
    fn keeps_unknown_fields_and_counts() {
        let tmp = tempfile::tempdir().unwrap();
        write(
            tmp.path(),
            "entries/a.json",
            r#"{"site":"example.com","date":"2026-12-01","new":2,"links":["https://example.com/a"],"mood":"good"}"#,
        );
        let ws = load(tmp.path()).unwrap();
        let e = &ws.entries["a"];
        assert_eq!(e.counts.get("new"), 2);
        assert!(e.extra.contains_key("links") && e.extra.contains_key("mood"));
        assert!(
            !e.extra.contains_key("new"),
            "counts must not leak into extra"
        );
    }
}

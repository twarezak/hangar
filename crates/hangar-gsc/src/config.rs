//! Where the Google key and the archive are. This belongs to a computer, not to
//! the data folder, so it sits in the user's config folder, never in a repository.

use std::path::{Path, PathBuf};

use serde::Deserialize;

use crate::{Error, Result};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Config {
    /// JSON key of a Google service account that can read the properties.
    pub key: Option<PathBuf>,
    pub database: PathBuf,
}

#[derive(Default, Deserialize)]
struct File {
    key: Option<String>,
    database: Option<String>,
}

/// `$HANGAR_GSC_CONFIG`, or `hangar/search-console.json` in the config folder.
pub fn path() -> Option<PathBuf> {
    std::env::var_os("HANGAR_GSC_CONFIG")
        .map(PathBuf::from)
        .or_else(|| {
            Some(
                dirs::config_dir()?
                    .join("hangar")
                    .join("search-console.json"),
            )
        })
}

fn expand(text: &str) -> PathBuf {
    match (text.strip_prefix("~/"), dirs::home_dir()) {
        (Some(rest), Some(home)) => home.join(rest),
        _ => PathBuf::from(text),
    }
}

impl Config {
    pub fn load() -> Result<Config> {
        let path = path().ok_or_else(|| Error("no config folder on this system".into()))?;
        Config::from_file(&path)
    }

    /// A missing file means the defaults; a broken one is an error.
    pub fn from_file(path: &Path) -> Result<Config> {
        let file: File = match std::fs::read_to_string(path) {
            Ok(text) => serde_json::from_str(&text)
                .map_err(|e| Error(format!("{}: {e}", path.display())))?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => File::default(),
            Err(e) => return Err(Error(format!("cannot read {}: {e}", path.display()))),
        };
        let database = match &file.database {
            Some(p) => expand(p),
            None => dirs::data_dir()
                .ok_or_else(|| Error("no data folder on this system".into()))?
                .join("hangar")
                .join("search-console.sqlite"),
        };
        Ok(Config {
            key: file.key.as_deref().map(expand),
            database,
        })
    }
}

/// Sets the key and keeps everything else in the file.
pub fn save_key(path: &Path, key: &Path) -> Result<()> {
    let failed = |e: String| Error(format!("{}: {e}", path.display()));
    let mut file: serde_json::Map<String, serde_json::Value> = match std::fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| failed(e.to_string()))?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Default::default(),
        Err(e) => return Err(failed(e.to_string())),
    };
    file.insert("key".into(), short(key).into());
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| failed(e.to_string()))?;
    }
    let text = hangar_core::write::to_canonical_string(&file.into());
    hangar_core::write::write_atomic(path, &text).map_err(|e| failed(e.to_string()))
}

/// The path with `~` for the home folder, as people write it.
pub fn short(path: &Path) -> String {
    match dirs::home_dir().and_then(|h| Some(path.strip_prefix(h).ok()?.to_path_buf())) {
        Some(rest) => format!("~/{}", rest.display()),
        None => path.display().to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_expansion_and_broken_files() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("c.json");
        let c = Config::from_file(&file).unwrap();
        assert!(c.key.is_none() && c.database.ends_with("search-console.sqlite"));

        std::fs::write(
            &file,
            r#"{"key": "~/key.json", "database": "/tmp/a.sqlite"}"#,
        )
        .unwrap();
        let c = Config::from_file(&file).unwrap();
        assert_eq!(c.key, Some(dirs::home_dir().unwrap().join("key.json")));
        assert_eq!(c.database, PathBuf::from("/tmp/a.sqlite"));

        save_key(&file, &dirs::home_dir().unwrap().join("other.json")).unwrap();
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(text.contains(r#""key": "~/other.json""#) && text.contains("a.sqlite"));

        std::fs::write(&file, "{").unwrap();
        assert!(save_key(&file, Path::new("/k.json")).is_err());
        assert!(Config::from_file(&file).unwrap_err().0.contains("c.json"));
    }
}

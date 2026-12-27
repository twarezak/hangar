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

        std::fs::write(&file, "{").unwrap();
        assert!(Config::from_file(&file).unwrap_err().0.contains("c.json"));
    }
}

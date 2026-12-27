//! Search Console archive and measured SEO checks.
//!
//! The archive is a SQLite file outside the data folder. It holds what cannot be
//! rebuilt from the files: Search Console forgets everything older than 16 months.
//! Nothing here writes to the data folder.

pub mod api;
pub mod config;
pub mod db;
pub mod fetch;
pub mod measure;
pub mod results;
pub mod schedule;
pub mod sync;
pub mod traffic;

pub use config::Config;
pub use rusqlite::Connection;

/// An error the user can read: which file or property, and what is wrong with it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Error(pub String);

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Error {}

impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        Error(format!("Search Console archive: {e}"))
    }
}

pub type Result<T> = std::result::Result<T, Error>;

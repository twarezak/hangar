//! The archive file.

use std::path::Path;
use std::time::Duration;

use rusqlite::{Connection, OpenFlags, OptionalExtension};

use crate::{Error, Result};

/// `position_sum` is position × impressions, so an average can be taken over any
/// range.
///
/// Search Console leaves out the traffic of rare queries as soon as an answer is
/// split by query, and also when it is split by page and country together. So full
/// totals need a table each, and only `query_day` has a page and a country at once.
const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS site (id INTEGER PRIMARY KEY, property TEXT UNIQUE NOT NULL, domain TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS page (id INTEGER PRIMARY KEY, site INT NOT NULL, url TEXT NOT NULL, UNIQUE (site, url));
CREATE TABLE IF NOT EXISTS query (id INTEGER PRIMARY KEY, text TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS site_day (site INT, type TEXT, date TEXT, clicks INT, impressions INT, position_sum REAL,
  PRIMARY KEY (site, type, date)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS page_day (site INT, type TEXT, page INT, date TEXT, clicks INT, impressions INT, position_sum REAL,
  PRIMARY KEY (site, type, page, date)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS country_day (site INT, type TEXT, country TEXT, date TEXT, clicks INT, impressions INT, position_sum REAL,
  PRIMARY KEY (site, type, country, date)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS query_day (site INT, type TEXT, query INT, page INT, date TEXT, country TEXT, clicks INT, impressions INT, position_sum REAL,
  PRIMARY KEY (site, type, query, page, date, country)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS fetched (site INT, type TEXT, first TEXT, last TEXT, at TEXT, PRIMARY KEY (site, type, first));
CREATE TABLE IF NOT EXISTS inspection (site INT, url TEXT, state TEXT, last_crawl TEXT, checked TEXT, PRIMARY KEY (site, url));
";

/// Added in version 2: how the last download went.
const RUN: &str = "
CREATE TABLE IF NOT EXISTS run (at TEXT, properties INT, batches INT, inspected INT, errors TEXT);
PRAGMA user_version = 2;
";

pub fn schema(db: &Connection) -> Result<()> {
    let version: i64 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if version > 2 {
        return Err(Error(
            "the Search Console archive was made by a newer Hangar".into(),
        ));
    }
    if version == 0 {
        db.execute_batch(SCHEMA)?;
    }
    if version < 2 {
        db.execute_batch(RUN)?;
    }
    Ok(())
}

/// Opens the archive for writing and creates it when it is missing.
pub fn create(path: &Path) -> Result<Connection> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)
            .map_err(|e| Error(format!("cannot create {}: {e}", dir.display())))?;
    }
    let db = Connection::open(path).map_err(|e| Error(format!("{}: {e}", path.display())))?;
    db.busy_timeout(Duration::from_secs(60))?;
    db.pragma_update(None, "journal_mode", "WAL")?;
    schema(&db)?;
    Ok(db)
}

/// Opens an existing archive. `None` when there is none yet. It is opened for
/// writing too, because SQLite cannot read a WAL file otherwise.
pub fn open(path: &Path) -> Result<Option<Connection>> {
    if !path.exists() {
        return Ok(None);
    }
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE)
        .map_err(|e| Error(format!("{}: {e}", path.display())))?;
    db.busy_timeout(Duration::from_secs(10))?;
    schema(&db)?;
    Ok(Some(db))
}

/// Copies the archive to one file, also while a fetch is running.
pub fn backup(db: &Connection, to: &Path) -> Result<()> {
    if to.exists() {
        return Err(Error(format!("{} already exists", to.display())));
    }
    db.execute("VACUUM INTO ?", [to.to_string_lossy()])?;
    Ok(())
}

/// `sc-domain:example.com` and `https://www.example.com/` are both `example.com`.
pub fn domain(property: &str) -> String {
    let rest = property
        .strip_prefix("sc-domain:")
        .or_else(|| property.split_once("://").map(|(_, r)| r))
        .unwrap_or(property);
    let host = rest.split('/').next().unwrap_or(rest);
    host.strip_prefix("www.").unwrap_or(host).to_string()
}

/// Id and property of a project: by the property on its card, otherwise by its name.
pub fn find_site(
    db: &Connection,
    project: &str,
    property: Option<&str>,
) -> Result<Option<(i64, String)>> {
    let (column, wanted) = match property.map(str::trim).filter(|p| !p.is_empty()) {
        Some(p) => ("property", p.to_string()),
        None => ("domain", domain(project)),
    };
    let sql = format!("SELECT id, property FROM site WHERE {column} = ?");
    Ok(db
        .query_row(&sql, [&wanted], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upgrades_an_archive_and_refuses_a_newer_one() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(SCHEMA).unwrap();
        db.execute_batch("PRAGMA user_version = 1; INSERT INTO query VALUES (1, 'kept');")
            .unwrap();
        schema(&db).unwrap();
        schema(&db).unwrap();
        let count = |table: &str| -> i64 {
            db.query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0))
                .unwrap()
        };
        assert_eq!((count("query"), count("run")), (1, 0));
        db.pragma_update(None, "user_version", 3).unwrap();
        assert!(schema(&db).is_err());
    }
}

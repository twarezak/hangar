//! Fills the archive with the days it does not have yet.

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{mpsc, Mutex};

use chrono::{Days, NaiveDate};
use rusqlite::{params, Connection};

use crate::api::{Row, Source};
use crate::{db, Error, Result};

/// How far back Search Console goes.
const HISTORY: u64 = 486;
const KINDS: [&str; 2] = ["web", "image"];
const THREADS: usize = 8;

#[derive(Debug, Default)]
pub struct Report {
    pub properties: usize,
    /// Batches of at most 7 days that were saved.
    pub batches: usize,
    pub errors: Vec<String>,
}

/// One property and one kind of search, days still to fetch in batches from the
/// oldest. After an error the rest of the line is dropped, so that the next run
/// starts at the gap.
struct Line {
    site: i64,
    property: String,
    kind: &'static str,
    days: HashMap<String, Row>,
    batches: VecDeque<(String, String)>,
}

struct Batch {
    line: usize,
    first: String,
    last: String,
    pages: Vec<Row>,
    countries: Vec<Row>,
    queries: Vec<Row>,
}

fn day(s: &str) -> Option<NaiveDate> {
    hangar_core::model::parse_date(s)
}

/// Days with data in batches of at most 7 calendar days.
fn batches(mut days: Vec<String>) -> VecDeque<(String, String)> {
    days.sort();
    let mut out: VecDeque<(String, String)> = VecDeque::new();
    for d in days {
        match out.back_mut() {
            Some((first, last))
                if day(&d)
                    .zip(day(first))
                    .is_some_and(|(d, f)| (d - f).num_days() < 7) =>
            {
                *last = d
            }
            _ => out.push_back((d.clone(), d)),
        }
    }
    out
}

/// Runs `work` for every item on a few threads and hands results to `each` here.
fn parallel<T: Send, R: Send>(
    items: Vec<T>,
    work: impl Fn(T) -> R + Sync,
    mut each: impl FnMut(R),
) {
    let queue = Mutex::new(VecDeque::from(items));
    let (tx, rx) = mpsc::sync_channel(THREADS);
    std::thread::scope(|s| {
        for _ in 0..THREADS {
            let (tx, queue, work) = (tx.clone(), &queue, &work);
            s.spawn(move || loop {
                let item = queue.lock().unwrap_or_else(|e| e.into_inner()).pop_front();
                let Some(item) = item else { break };
                if tx.send(work(item)).is_err() {
                    break;
                }
            });
        }
        drop(tx);
        rx.iter().for_each(&mut each);
    });
}

pub fn run(
    db: &mut Connection,
    source: &dyn Source,
    today: NaiveDate,
    only: Option<&str>,
    progress: &mut dyn FnMut(usize, usize),
) -> Result<Report> {
    let mut properties = source.properties()?;
    properties.retain(|p| only.is_none_or(|o| o == p || o == db::domain(p)));
    if properties.is_empty() {
        return Err(Error(match only {
            Some(o) => format!("the Google key has no access to {o} in Search Console"),
            None => "the Google key has no access to any Search Console property".into(),
        }));
    }
    let mut report = Report {
        properties: properties.len(),
        ..Report::default()
    };
    let start = (today - Days::new(HISTORY)).to_string();
    let mut wanted = Vec::new();
    for property in properties {
        db.execute(
            "INSERT OR IGNORE INTO site (property, domain) VALUES (?, ?)",
            params![property, db::domain(&property)],
        )?;
        let site: i64 =
            db.query_row("SELECT id FROM site WHERE property = ?", [&property], |r| {
                r.get(0)
            })?;
        for kind in KINDS {
            let last: Option<String> = db.query_row(
                "SELECT max(last) FROM fetched WHERE site = ? AND type = ?",
                params![site, kind],
                |r| r.get(0),
            )?;
            let first = last
                .as_deref()
                .and_then(day)
                .map_or(start.clone(), |d| (d + Days::new(1)).to_string());
            if first <= today.to_string() {
                wanted.push((site, property.clone(), kind, first));
            }
        }
    }

    // Daily totals are cheap and show which days have any data at all.
    let mut lines = Vec::new();
    let until = today.to_string();
    parallel(
        wanted,
        |(site, property, kind, first)| {
            let rows = source.rows(&property, kind, &first, &until, &["date"]);
            (site, property, kind, rows)
        },
        |(site, property, kind, rows)| match rows {
            Ok(rows) => {
                let days: HashMap<String, Row> =
                    rows.into_iter().map(|r| (r.keys[0].clone(), r)).collect();
                let batches = batches(days.keys().cloned().collect());
                lines.push(Line {
                    site,
                    property,
                    kind,
                    days,
                    batches,
                });
            }
            Err(e) => report.errors.push(format!("{property} ({kind}): {e}")),
        },
    );

    let mut total: usize = lines.iter().map(|l| l.batches.len()).sum();
    progress(0, total);
    // Rounds of one batch per line keep each line in order.
    loop {
        let round: Vec<_> = lines
            .iter_mut()
            .enumerate()
            .filter_map(|(i, l)| Some((i, l.property.clone(), l.kind, l.batches.pop_front()?)))
            .collect();
        if round.is_empty() {
            return Ok(report);
        }
        let mut failed = Vec::new();
        parallel(
            round,
            |(line, property, kind, (first, last))| {
                let get = |dimensions: &[&str]| {
                    source
                        .rows(&property, kind, &first, &last, dimensions)
                        .map_err(|e| (line, format!("{property} ({kind}) {first} to {last}: {e}")))
                };
                let pages = get(&["date", "page"])?;
                let countries = get(&["date", "country"])?;
                let queries = get(&["date", "page", "query", "country"])?;
                Ok(Batch {
                    line,
                    first,
                    last,
                    pages,
                    countries,
                    queries,
                })
            },
            |result: std::result::Result<Batch, (usize, String)>| {
                let (line, saved) = match result {
                    Ok(b) => (
                        b.line,
                        save(db, &lines[b.line], &b)
                            .map_err(|e| format!("{}: {e}", lines[b.line].property)),
                    ),
                    Err((line, e)) => (line, Err(e)),
                };
                match saved {
                    Ok(()) => {
                        report.batches += 1;
                        progress(report.batches, total);
                    }
                    Err(e) => {
                        report.errors.push(e);
                        failed.push(line);
                    }
                }
            },
        );
        for line in failed {
            total -= lines[line].batches.len() + 1;
            lines[line].batches.clear();
        }
    }
}

fn numbers(r: &Row) -> (i64, i64, f64) {
    (
        r.clicks as i64,
        r.impressions as i64,
        r.position * r.impressions,
    )
}

/// One batch is one transaction, so a fetch that was cut off breaks nothing.
fn save(db: &mut Connection, line: &Line, b: &Batch) -> Result<()> {
    let (site, kind) = (line.site, line.kind);
    let tx = db.transaction()?;
    {
        let mut insert =
            tx.prepare_cached("INSERT OR REPLACE INTO site_day VALUES (?, ?, ?, ?, ?, ?)")?;
        for (date, r) in line
            .days
            .iter()
            .filter(|(d, _)| **d >= b.first && **d <= b.last)
        {
            let (clicks, impressions, position) = numbers(r);
            insert.execute(params![site, kind, date, clicks, impressions, position])?;
        }

        let mut pages = HashMap::new();
        let mut add = tx.prepare_cached("INSERT OR IGNORE INTO page (site, url) VALUES (?, ?)")?;
        let mut find = tx.prepare_cached("SELECT id FROM page WHERE site = ? AND url = ?")?;
        for url in b
            .pages
            .iter()
            .chain(&b.queries)
            .map(|r| r.keys[1].as_str())
            .collect::<HashSet<_>>()
        {
            add.execute(params![site, url])?;
            pages.insert(
                url,
                find.query_row(params![site, url], |r| r.get::<_, i64>(0))?,
            );
        }
        let mut queries = HashMap::new();
        let mut add = tx.prepare_cached("INSERT OR IGNORE INTO query (text) VALUES (?)")?;
        let mut find = tx.prepare_cached("SELECT id FROM query WHERE text = ?")?;
        for text in b
            .queries
            .iter()
            .map(|r| r.keys[2].as_str())
            .collect::<HashSet<_>>()
        {
            add.execute([text])?;
            queries.insert(text, find.query_row([text], |r| r.get::<_, i64>(0))?);
        }

        let mut insert =
            tx.prepare_cached("INSERT OR REPLACE INTO page_day VALUES (?, ?, ?, ?, ?, ?, ?)")?;
        for r in &b.pages {
            let (clicks, impressions, position) = numbers(r);
            insert.execute(params![
                site,
                kind,
                pages[r.keys[1].as_str()],
                r.keys[0],
                clicks,
                impressions,
                position
            ])?;
        }
        let mut insert =
            tx.prepare_cached("INSERT OR REPLACE INTO country_day VALUES (?, ?, ?, ?, ?, ?, ?)")?;
        for r in &b.countries {
            let (clicks, impressions, position) = numbers(r);
            insert.execute(params![
                site,
                kind,
                r.keys[1],
                r.keys[0],
                clicks,
                impressions,
                position
            ])?;
        }
        let mut insert = tx.prepare_cached(
            "INSERT OR REPLACE INTO query_day VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )?;
        for r in &b.queries {
            let (clicks, impressions, position) = numbers(r);
            insert.execute(params![
                site,
                kind,
                queries[r.keys[2].as_str()],
                pages[r.keys[1].as_str()],
                r.keys[0],
                r.keys[3],
                clicks,
                impressions,
                position
            ])?;
        }
        tx.execute(
            "INSERT OR REPLACE INTO fetched VALUES (?, ?, ?, ?, datetime('now'))",
            params![site, kind, b.first, b.last],
        )?;
    }
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::Inspection;

    /// Two pages and one query on each day; fails for ranges that start on `broken`.
    struct Fake {
        broken: Option<&'static str>,
    }

    impl Source for Fake {
        fn properties(&self) -> Result<Vec<String>> {
            Ok(vec!["sc-domain:example.com".into()])
        }
        fn rows(
            &self,
            _: &str,
            kind: &str,
            first: &str,
            last: &str,
            dimensions: &[&str],
        ) -> Result<Vec<Row>> {
            if kind == "image" {
                return Ok(vec![]);
            }
            if dimensions.len() > 1 && self.broken == Some(first) {
                return Err(Error("HTTP 500".into()));
            }
            let mut rows = Vec::new();
            let mut d = day(first).unwrap().max(day("2026-12-01").unwrap());
            while d <= day(last).unwrap().min(day("2026-12-20").unwrap()) {
                for page in ["https://example.com/a", "https://example.com/b"]
                    .iter()
                    .take(if dimensions.contains(&"page") { 2 } else { 1 })
                {
                    let keys = dimensions.iter().map(|k| match *k {
                        "date" => d.to_string(),
                        "page" => page.to_string(),
                        "query" => "bread".into(),
                        _ => "pol".into(),
                    });
                    rows.push(Row {
                        keys: keys.collect(),
                        clicks: 1.0,
                        impressions: 10.0,
                        position: 5.0,
                    });
                }
                d = d + Days::new(1);
            }
            Ok(rows)
        }
        fn inspect(&self, _: &str, _: &str) -> Result<Inspection> {
            unreachable!()
        }
    }

    fn count(db: &Connection, table: &str) -> i64 {
        db.query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn fetches_once_and_resumes_at_a_gap() {
        let mut db = Connection::open_in_memory().unwrap();
        db::schema(&db).unwrap();
        let today = day("2026-12-22").unwrap();

        let r = run(
            &mut db,
            &Fake {
                broken: Some("2026-12-08"),
            },
            today,
            None,
            &mut |_, _| {},
        )
        .unwrap();
        assert_eq!((r.batches, r.errors.len()), (1, 1));
        assert_eq!(count(&db, "site_day"), 7);

        let r = run(
            &mut db,
            &Fake { broken: None },
            today,
            Some("example.com"),
            &mut |_, _| {},
        )
        .unwrap();
        assert_eq!((r.batches, r.errors.len()), (2, 0));
        assert_eq!(
            (
                count(&db, "site_day"),
                count(&db, "page_day"),
                count(&db, "query_day")
            ),
            (20, 40, 40)
        );

        assert_eq!(
            run(&mut db, &Fake { broken: None }, today, None, &mut |_, _| {})
                .unwrap()
                .batches,
            0
        );
        assert!(run(
            &mut db,
            &Fake { broken: None },
            today,
            Some("other.com"),
            &mut |_, _| {}
        )
        .is_err());
    }

    #[test]
    fn batches_cover_at_most_a_week() {
        let days = ["2026-01-08", "2026-01-01", "2026-01-07", "2026-02-01"]
            .map(String::from)
            .to_vec();
        let got: Vec<_> = batches(days)
            .into_iter()
            .map(|(a, b)| format!("{a} {b}"))
            .collect();
        assert_eq!(
            got,
            [
                "2026-01-01 2026-01-07",
                "2026-01-08 2026-01-08",
                "2026-02-01 2026-02-01"
            ]
        );
    }
}

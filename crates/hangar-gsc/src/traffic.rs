//! Clicks from Google over time: a summary of every project, and what moved in one.

use std::collections::BTreeMap;

use chrono::{Datelike, Days, NaiveDate};
use hangar_core::model::{parse_date, Tier};
use hangar_core::store::Workspace;
use rusqlite::{params, Connection, Row};
use serde::Serialize;

use crate::measure::path_of;
use crate::{db, results, Error, Result};

/// Length of the periods compared: full weeks, so weekends weigh the same.
const DAYS: u64 = 28;
const YEAR: u64 = 364;
/// A fall is a loss of over 30% of at least this many clicks. Below that,
/// chance alone moves the numbers as much.
const FALL: f64 = 0.7;
const FALL_FROM: i64 = 30;
/// How many rows each list has at most.
const ROWS: usize = 8;
/// A page or a query has to gain or lose this many clicks to be listed.
const MIN_CHANGE: i64 = 3;
/// Average positions just outside the results most people see.
const NEAR: std::ops::RangeInclusive<f64> = 8.0..=20.0;
const NEAR_IMPRESSIONS: i64 = 100;

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize)]
pub struct Totals {
    pub clicks: i64,
    pub impressions: i64,
    pub position: Option<f64>,
}

impl Totals {
    /// From three columns: clicks, impressions and the sum of positions.
    fn read(r: &Row, at: usize) -> rusqlite::Result<Totals> {
        let impressions: i64 = r.get::<_, Option<i64>>(at + 1)?.unwrap_or(0);
        let sum: f64 = r.get::<_, Option<f64>>(at + 2)?.unwrap_or(0.0);
        Ok(Totals {
            clicks: r.get::<_, Option<i64>>(at)?.unwrap_or(0),
            impressions,
            position: (impressions > 0).then(|| sum / impressions as f64),
        })
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Week {
    pub monday: String,
    /// Days of the week the archive could have data for; under 7 the week is not over.
    pub days: i64,
    #[serde(flatten)]
    pub totals: Totals,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SiteTraffic {
    /// The last day with final data.
    pub newest: String,
    pub last: Totals,
    /// The 28 days before. `None` when Search Console does not go back that far.
    pub before: Option<Totals>,
    pub year_ago: Option<Totals>,
    /// Clicks fell enough on the 28 days before to go and see why.
    pub fell: bool,
    pub weeks: Vec<Week>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Moved {
    /// A path or a query.
    pub name: String,
    pub last: Totals,
    pub before: Totals,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct Movers {
    pub up: Vec<Moved>,
    pub down: Vec<Moved>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Detail {
    pub pages: Movers,
    pub queries: Movers,
    /// Queries with many impressions just outside the top results.
    pub near: Vec<Moved>,
}

#[derive(Debug, Clone)]
struct Span {
    id: i64,
    oldest: NaiveDate,
    newest: NaiveDate,
}

fn span(db: &Connection, ws: &Workspace, project: &str) -> Result<Option<Span>> {
    let Some((id, _)) = db::find_site(db, project, results::property(ws, project))? else {
        return Ok(None);
    };
    let (oldest, newest): (Option<String>, Option<String>) = db.query_row(
        "SELECT min(date), max(date) FROM site_day WHERE site = ? AND type = 'web'",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let day = |s: Option<String>| s.as_deref().and_then(parse_date);
    Ok(day(oldest)
        .zip(day(newest))
        .map(|(oldest, newest)| Span { id, oldest, newest }))
}

/// Every project the archive has data for. The archive ends on the same day for
/// all of them, so a site Google stopped showing has zeros, not old numbers.
pub fn overview(db: &Connection, ws: &Workspace) -> Result<BTreeMap<String, SiteTraffic>> {
    let Some(newest) = results::newest(db)?.as_deref().and_then(parse_date) else {
        return Ok(BTreeMap::new());
    };
    let mut out = BTreeMap::new();
    for project in ws.sites.keys() {
        let Some(span) = span(db, ws, project)? else {
            continue;
        };
        let period = |back: u64| -> Result<Option<Totals>> {
            let last = newest - Days::new(back);
            let first = last - Days::new(DAYS - 1);
            if first < span.oldest && back > 0 {
                return Ok(None);
            }
            Ok(Some(db.query_row(
                "SELECT sum(clicks), sum(impressions), sum(position_sum) FROM site_day
                 WHERE site = ? AND type = 'web' AND date BETWEEN ? AND ?",
                params![span.id, first.to_string(), last.to_string()],
                |r| Totals::read(r, 0),
            )?))
        };
        let (last, before) = (period(0)?.unwrap_or_default(), period(DAYS)?);
        let traffic = SiteTraffic {
            newest: newest.to_string(),
            fell: before.is_some_and(|b| fell(last.clicks, b.clicks)),
            last,
            before,
            year_ago: period(YEAR)?,
            weeks: weeks(
                db,
                "SELECT date, clicks, impressions, position_sum FROM site_day WHERE site = ?1 AND type = 'web'",
                params![span.id],
                span.oldest,
                newest,
            )?,
        };
        out.insert(project.clone(), traffic);
    }
    Ok(out)
}

fn fell(last: i64, before: i64) -> bool {
    before >= FALL_FROM && (last as f64) < before as f64 * FALL
}

/// Projects whose clicks fell, the largest loss first. Projects on hold are left
/// out, as in "What's next".
pub fn falls(all: &BTreeMap<String, SiteTraffic>, ws: &Workspace) -> Vec<String> {
    let mut out: Vec<(i64, &String)> = all
        .iter()
        .filter(|(id, t)| t.fell && ws.sites.get(*id).is_some_and(|s| s.tier() != Tier::Hold))
        .map(|(id, t)| (t.before.map_or(0, |b| b.clicks) - t.last.clicks, id))
        .collect();
    out.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(b.1)));
    out.into_iter().map(|(_, id)| id.clone()).collect()
}

fn monday(d: NaiveDate) -> NaiveDate {
    d - Days::new(d.weekday().num_days_from_monday().into())
}

/// Adds daily rows up to weeks. A week without rows is a week with zeros.
fn weeks(
    db: &Connection,
    sql: &str,
    values: &[&dyn rusqlite::ToSql],
    oldest: NaiveDate,
    newest: NaiveDate,
) -> Result<Vec<Week>> {
    let mut sums: BTreeMap<NaiveDate, (i64, i64, f64)> = BTreeMap::new();
    let mut statement = db.prepare(sql)?;
    let mut rows = statement.query(values)?;
    while let Some(r) = rows.next()? {
        let Some(day) = parse_date(&r.get::<_, String>(0)?) else {
            continue;
        };
        let sum = sums.entry(monday(day)).or_default();
        sum.0 += r.get::<_, i64>(1)?;
        sum.1 += r.get::<_, i64>(2)?;
        sum.2 += r.get::<_, f64>(3)?;
    }
    Ok(monday(oldest)
        .iter_weeks()
        .take_while(|m| *m <= newest)
        .map(|m| {
            let (clicks, impressions, sum) = sums.get(&m).copied().unwrap_or_default();
            let last = newest.min(m + Days::new(6));
            Week {
                monday: m.to_string(),
                days: (last - oldest.max(m)).num_days() + 1,
                totals: Totals {
                    clicks,
                    impressions,
                    position: (impressions > 0).then(|| sum / impressions as f64),
                },
            }
        })
        .collect())
}

/// Weeks of one page or one query. Search Console hides rare queries, so a query
/// can have fewer clicks here than it really got.
pub fn series(
    db: &Connection,
    ws: &Workspace,
    project: &str,
    page: Option<&str>,
    query: Option<&str>,
) -> Result<Vec<Week>> {
    let span = known(db, ws, project)?;
    let newest = results::newest(db)?
        .as_deref()
        .and_then(parse_date)
        .unwrap_or(span.newest);
    match (page, query) {
        (Some(page), None) => {
            let ids: Vec<String> = db
                .prepare("SELECT id, url FROM page WHERE site = ?")?
                .query_map([span.id], |r| {
                    Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
                })?
                .filter_map(|r| r.ok())
                .filter(|(_, url)| path_of(url) == page)
                .map(|(id, _)| id.to_string())
                .collect();
            let sql = format!(
                "SELECT date, clicks, impressions, position_sum FROM page_day WHERE site = ?1 AND type = 'web' AND page IN ({})",
                ids.join(",")
            );
            weeks(db, &sql, params![span.id], span.oldest, newest)
        }
        (None, Some(query)) => weeks(
            db,
            "SELECT date, clicks, impressions, position_sum FROM query_day
             WHERE site = ?1 AND type = 'web' AND query = (SELECT id FROM query WHERE text = ?2)",
            params![span.id, query],
            span.oldest,
            newest,
        ),
        _ => Err(Error("choose one page or one query".into())),
    }
}

fn known(db: &Connection, ws: &Workspace, project: &str) -> Result<Span> {
    span(db, ws, project)?.ok_or_else(|| {
        Error(format!(
            "{project} has no data in the Search Console archive"
        ))
    })
}

/// What gained and lost clicks in the last 28 days against the 28 before.
pub fn detail(db: &Connection, ws: &Workspace, project: &str) -> Result<Detail> {
    let span = known(db, ws, project)?;
    let newest = results::newest(db)?
        .as_deref()
        .and_then(parse_date)
        .unwrap_or(span.newest);
    let split = (newest - Days::new(DAYS - 1)).to_string();
    let start = (newest - Days::new(2 * DAYS - 1)).to_string();
    let compared = |table: &str, id: &str, name: &str| -> Result<Vec<Moved>> {
        let sql = format!(
            "SELECT n.{name},
               sum(iif(date >= ?2, clicks, 0)), sum(iif(date >= ?2, impressions, 0)), sum(iif(date >= ?2, position_sum, 0)),
               sum(iif(date < ?2, clicks, 0)), sum(iif(date < ?2, impressions, 0)), sum(iif(date < ?2, position_sum, 0))
             FROM {table} d JOIN {id} n ON n.id = d.{id}
             WHERE d.site = ?1 AND type = 'web' AND date BETWEEN ?3 AND ?4 GROUP BY d.{id}"
        );
        let mut statement = db.prepare(&sql)?;
        let rows =
            statement.query_map(params![span.id, split, start, newest.to_string()], |r| {
                Ok(Moved {
                    name: r.get(0)?,
                    last: Totals::read(r, 1)?,
                    before: Totals::read(r, 4)?,
                })
            })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    };
    // Addresses that differ only by the host, a closing slash or an anchor are one page.
    let mut pages: BTreeMap<String, Moved> = BTreeMap::new();
    for m in compared("page_day", "page", "url")? {
        let path = path_of(&m.name);
        match pages.get_mut(&path) {
            Some(p) => {
                p.last = add(p.last, m.last);
                p.before = add(p.before, m.before);
            }
            None => {
                pages.insert(path.clone(), Moved { name: path, ..m });
            }
        }
    }
    let queries = compared("query_day", "query", "text")?;
    let mut near: Vec<Moved> = queries
        .iter()
        .filter(|q| {
            q.last.impressions >= NEAR_IMPRESSIONS
                && q.last.position.is_some_and(|p| NEAR.contains(&p))
        })
        .cloned()
        .collect();
    near.sort_by_key(|q| std::cmp::Reverse(q.last.impressions));
    near.truncate(ROWS);
    Ok(Detail {
        pages: movers(pages.into_values().collect()),
        queries: movers(queries),
        near,
    })
}

fn add(a: Totals, b: Totals) -> Totals {
    let impressions = a.impressions + b.impressions;
    let sum = |t: Totals| t.position.unwrap_or(0.0) * t.impressions as f64;
    Totals {
        clicks: a.clicks + b.clicks,
        impressions,
        position: (impressions > 0).then(|| (sum(a) + sum(b)) / impressions as f64),
    }
}

fn movers(all: Vec<Moved>) -> Movers {
    let change = |m: &Moved| m.last.clicks - m.before.clicks;
    let (mut up, mut down): (Vec<_>, Vec<_>) = all
        .into_iter()
        .filter(|m| change(m).abs() >= MIN_CHANGE)
        .partition(|m| change(m) > 0);
    up.sort_by_key(|m| std::cmp::Reverse(change(m)));
    down.sort_by_key(change);
    up.truncate(ROWS);
    down.truncate(ROWS);
    Movers { up, down }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::measure::tests::Case;

    fn workspace(dir: &std::path::Path) -> Workspace {
        std::fs::create_dir_all(dir.join("sites")).unwrap();
        for site in ["example.com", "no-data.com"] {
            std::fs::write(
                dir.join(format!("sites/{site}.json")),
                format!(r#"{{"name": "{site}", "cadence": 4}}"#),
            )
            .unwrap();
        }
        hangar_core::load(dir).unwrap()
    }

    /// Data from 1 June to 25 December 2026, `/a` doubles on 28 November.
    fn archive() -> Connection {
        let db = Case::default().db();
        db.execute_batch(
            "INSERT INTO fetched VALUES (1, 'web', '2026-06-01', '2026-12-25', '');
             UPDATE page_day SET clicks = 20 WHERE page = 1;
             UPDATE page_day SET clicks = 100 WHERE page = 2;
             UPDATE page_day SET clicks = 40 WHERE page = 1 AND date >= '2026-11-28';
             UPDATE query_day SET clicks = 10, impressions = 50, position_sum = 600;
             UPDATE site_day SET clicks = 120, impressions = 2000, position_sum = 10000;",
        )
        .unwrap();
        db
    }

    #[test]
    fn sums_up_periods_and_weeks() {
        let dir = tempfile::tempdir().unwrap();
        let (ws, db) = (workspace(dir.path()), archive());
        let all = overview(&db, &ws).unwrap();
        assert_eq!(all.keys().collect::<Vec<_>>(), ["example.com"]);
        let t = &all["example.com"];
        assert_eq!(
            t.last,
            Totals {
                clicks: 28 * 120,
                impressions: 56_000,
                position: Some(5.0)
            }
        );
        assert_eq!(t.before, Some(t.last));
        assert_eq!(t.year_ago, None);
        let (first, last) = (&t.weeks[0], t.weeks.last().unwrap());
        assert_eq!(
            (first.monday.as_str(), first.days, first.totals.clicks),
            ("2026-06-01", 7, 840)
        );
        assert_eq!(
            (last.monday.as_str(), last.days, last.totals.clicks),
            ("2026-12-21", 5, 600)
        );
    }

    #[test]
    fn points_out_falls_but_not_chance_or_projects_on_hold() {
        assert!(fell(69, 100) && !fell(70, 100) && !fell(0, 29));
        let dir = tempfile::tempdir().unwrap();
        let (mut ws, db) = (workspace(dir.path()), archive());
        db.execute(
            "UPDATE site_day SET clicks = 50 WHERE date >= '2026-11-28'",
            [],
        )
        .unwrap();
        let all = overview(&db, &ws).unwrap();
        assert_eq!(falls(&all, &ws), ["example.com"]);
        ws.sites.get_mut("example.com").unwrap().tier = Some(Tier::Hold);
        assert!(falls(&all, &ws).is_empty());
    }

    #[test]
    fn lists_what_moved() {
        let dir = tempfile::tempdir().unwrap();
        let (ws, db) = (workspace(dir.path()), archive());
        let d = detail(&db, &ws, "example.com").unwrap();
        assert_eq!(d.pages.up.len(), 1);
        assert_eq!(
            (
                d.pages.up[0].name.as_str(),
                d.pages.up[0].last.clicks,
                d.pages.up[0].before.clicks
            ),
            ("/a", 28 * 40, 28 * 20)
        );
        assert!(d.pages.down.is_empty() && d.queries.up.is_empty());
        assert_eq!(
            (d.near[0].name.as_str(), d.near[0].last.position),
            ("żur", Some(12.0))
        );
        assert!(detail(&db, &ws, "no-data.com").is_err());
    }

    #[test]
    fn follows_one_page_or_query() {
        let dir = tempfile::tempdir().unwrap();
        let (ws, db) = (workspace(dir.path()), archive());
        let page = series(&db, &ws, "example.com", Some("/a"), None).unwrap();
        assert_eq!(page.last().unwrap().totals.clicks, 5 * 40);
        let query = series(&db, &ws, "example.com", None, Some("żur")).unwrap();
        assert_eq!(query[0].totals.clicks, 70);
        let none = series(&db, &ws, "example.com", None, Some("nothing")).unwrap();
        assert!(none.iter().all(|w| w.totals.clicks == 0));
        assert!(series(&db, &ws, "example.com", None, None).is_err());
    }
}

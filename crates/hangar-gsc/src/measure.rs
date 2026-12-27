//! Compares a page, a query or a site before and after a change.
//!
//! Both periods are the same number of full weeks. A page or a query is judged
//! against the rest of its site in the same days, a whole site against the same
//! change a year earlier. A difference counts only when it is large and well
//! outside the usual day-to-day swings. Even then it is not proof: another change
//! at the same time, or the season of that one query, looks the same.

use std::collections::BTreeMap;

use chrono::{Days, NaiveDate};
use hangar_core::model::{parse_date, Measure};
use percent_encoding::percent_decode_str;
use rusqlite::types::Value;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use serde::Serialize;

use crate::{db, Error, Result};

/// Days left out right after a change: Google has to visit the page first.
const PAUSE: u64 = 7;
const MIN_DAYS: i64 = 14;
const MAX_DAYS: i64 = 56;
/// Clicks in both periods together, below which clicks are not judged.
const MIN_CLICKS: i64 = 30;
/// Clicks in each period the comparison needs to be of any use.
const MIN_REFERENCE: i64 = 50;
/// Impressions in each period needed to judge the position alone.
const MIN_IMPRESSIONS: i64 = 100;
/// A smaller difference is not called a change, even when it is certain.
const THRESHOLD: f64 = 0.15;
const YEAR: u64 = 364;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Verdict {
    Helped,
    Hurt,
    Up,
    Down,
    CtrUp,
    CtrDown,
    PositionBetter,
    PositionWorse,
    NoChange,
    TooLittleData,
    TooEarly,
    /// No impressions before the change, some after it.
    New,
    NoImpressions,
    NoBaseline,
    /// The measure has no `since`, so there is nothing to judge.
    NoDate,
}

impl Verdict {
    pub fn text(self) -> &'static str {
        match self {
            Verdict::Helped => "Helped",
            Verdict::Hurt => "Hurt",
            Verdict::Up => "Clicks up",
            Verdict::Down => "Clicks down",
            Verdict::CtrUp => "CTR up",
            Verdict::CtrDown => "CTR down",
            Verdict::PositionBetter => "Better position",
            Verdict::PositionWorse => "Worse position",
            Verdict::NoChange => "No clear change",
            Verdict::TooLittleData => "Too little data",
            Verdict::TooEarly => "Too early",
            Verdict::New => "New, has impressions",
            Verdict::NoImpressions => "No impressions",
            Verdict::NoBaseline => "Nothing to compare with",
            Verdict::NoDate => "No change date",
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Period {
    pub first: String,
    pub last: String,
    pub clicks: i64,
    pub impressions: i64,
    pub ctr: f64,
    pub position: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    /// What was measured: a label, or the pages and queries.
    pub subject: String,
    pub verdict: Verdict,
    pub text: &'static str,
    /// Why this verdict, in a few words.
    pub detail: String,
    pub before: Option<Period>,
    pub after: Option<Period>,
    pub index: Vec<IndexState>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexState {
    pub page: String,
    /// `None` until a fetch has asked Google.
    pub state: Option<String>,
    pub last_crawl: Option<String>,
}

#[derive(Debug, Clone, Copy, Default)]
struct Day {
    clicks: i64,
    impressions: i64,
    position: f64,
}

/// The verdict, why, and the numbers before and after.
type Judged = (Verdict, String, Option<(Period, Period)>);

type Daily = BTreeMap<String, Day>;

#[derive(Debug, Clone)]
struct Window {
    first: NaiveDate,
    last: NaiveDate,
}

impl Window {
    fn days(&self) -> i64 {
        (self.last - self.first).num_days() + 1
    }
    fn year_before(&self) -> Window {
        Window {
            first: self.first - Days::new(YEAR),
            last: self.last - Days::new(YEAR),
        }
    }
}

/// `None` while there is too little time after the change.
fn windows(since: NaiveDate, newest: NaiveDate) -> Option<(Window, Window)> {
    let first = since + Days::new(PAUSE);
    let n = (((newest - first).num_days() + 1).div_euclid(7) * 7).min(MAX_DAYS);
    if n < MIN_DAYS {
        return None;
    }
    let n = n as u64;
    let after = Window {
        first,
        last: first + Days::new(n - 1),
    };
    let before = Window {
        first: since - Days::new(n),
        last: since - Days::new(1),
    };
    Some((before, after))
}

/// The path of an address, decoded and without the closing slash.
pub fn path_of(url: &str) -> String {
    let rest = url.split_once("://").map_or(url, |(_, r)| r);
    let path = rest.find('/').map_or("", |i| &rest[i..]);
    clean(path.split(['?', '#']).next().unwrap_or(""))
}

fn clean(path: &str) -> String {
    let text = percent_decode_str(path).decode_utf8_lossy();
    match text.trim_end_matches('/') {
        "" => "/".into(),
        t => t.to_string(),
    }
}

/// One property in the archive.
pub struct Site<'a> {
    db: &'a Connection,
    pub id: i64,
    pub property: String,
    pages: Vec<(i64, String)>,
    oldest: NaiveDate,
    pub newest: NaiveDate,
}

impl<'a> Site<'a> {
    /// By the property on the project's card, otherwise by the project's name.
    pub fn open(db: &'a Connection, project: &str, property: Option<&str>) -> Result<Site<'a>> {
        let (id, property) = db::find_site(db, project, property)?.ok_or_else(|| {
            let wanted = property.unwrap_or(project);
            Error(format!("{wanted} is not in the Search Console archive"))
        })?;
        let (oldest, newest): (Option<String>, Option<String>) = db.query_row(
            "SELECT min(date), max(date) FROM site_day WHERE site = ? AND type = 'web'",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        let (oldest, newest) = oldest
            .as_deref()
            .and_then(parse_date)
            .zip(newest.as_deref().and_then(parse_date))
            .ok_or_else(|| Error(format!("{property} has no data in Search Console yet")))?;
        let pages = db
            .prepare_cached("SELECT id, url FROM page WHERE site = ?")?
            .query_map([id], |r| Ok((r.get(0)?, r.get::<_, String>(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(Site {
            db,
            id,
            property,
            pages,
            oldest,
            newest,
        })
    }

    fn pages(&self, wanted: &[String]) -> Vec<i64> {
        let wanted: Vec<(String, bool)> = wanted
            .iter()
            .map(|w| match w.strip_suffix('*') {
                Some(prefix) => (
                    percent_decode_str(prefix).decode_utf8_lossy().into_owned(),
                    true,
                ),
                None => (clean(w), false),
            })
            .collect();
        self.pages
            .iter()
            .filter(|(_, url)| {
                let path = path_of(url);
                wanted.iter().any(|(w, prefix)| {
                    if *prefix {
                        path.starts_with(w.as_str())
                    } else {
                        path == *w
                    }
                })
            })
            .map(|(id, _)| *id)
            .collect()
    }

    fn queries(&self, wanted: &[String]) -> Result<Vec<i64>> {
        let mut ids = Vec::new();
        for w in wanted {
            let w = w.to_lowercase();
            let (from, to) = match w.strip_suffix('*') {
                Some(prefix) => (prefix.to_string(), format!("{prefix}\u{10ffff}")),
                None => (w.clone(), w),
            };
            let mut s = self
                .db
                .prepare_cached("SELECT id FROM query WHERE text >= ?1 AND text <= ?2")?;
            for id in s.query_map([from, to], |r| r.get(0))? {
                ids.push(id?);
            }
        }
        Ok(ids)
    }

    /// Daily numbers for a measure, or for its whole site with the same country
    /// and kind of search.
    fn daily(&self, m: &Measure, w: &Window, whole: bool) -> Result<Daily> {
        let kind = m.kind.clone().unwrap_or_else(|| "web".into());
        let mut table = "site_day";
        let mut filter = String::new();
        let mut values: Vec<Value> = vec![
            self.id.into(),
            kind.into(),
            w.first.to_string().into(),
            w.last.to_string().into(),
        ];
        if let Some(country) = &m.country {
            table = "country_day";
            filter.push_str(" AND country = ?");
            values.push(country.to_lowercase().into());
        }
        let mut narrow = |column: &str, ids: Vec<i64>| {
            // The ids are our own numbers, and there can be more than SQLite takes as parameters.
            let ids: Vec<String> = ids.iter().map(i64::to_string).collect();
            filter.push_str(&format!(" AND {column} IN ({})", ids.join(",")));
        };
        if !whole && !m.pages.is_empty() {
            // Pages of one country are only known by their queries, without the rare ones.
            table = if m.country.is_some() {
                "query_day"
            } else {
                "page_day"
            };
            narrow("page", self.pages(&m.pages));
        }
        if !whole && !m.queries.is_empty() {
            table = "query_day";
            narrow("query", self.queries(&m.queries)?);
        }
        let sql = format!(
            "SELECT date, sum(clicks), sum(impressions), sum(position_sum) FROM {table}
             WHERE site = ? AND type = ? AND date BETWEEN ? AND ?{filter} GROUP BY date"
        );
        let mut statement = self.db.prepare(&sql)?;
        let rows = statement.query_map(params_from_iter(values), |r| {
            Ok((
                r.get(0)?,
                Day {
                    clicks: r.get(1)?,
                    impressions: r.get(2)?,
                    position: r.get(3)?,
                },
            ))
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// The address Google knows a page by.
    pub fn url_of(&self, path: &str) -> String {
        let path = clean(path);
        let known = self
            .pages
            .iter()
            .map(|(_, u)| u)
            .find(|u| !u.contains(['#', '?']) && path_of(u) == path);
        if let Some(url) = known {
            return url.clone();
        }
        let base = if self.property.contains("://") {
            self.property.trim_end_matches('/').to_string()
        } else {
            // The host most pages use, with or without www.
            let mut hosts: BTreeMap<&str, usize> = BTreeMap::new();
            for (_, u) in &self.pages {
                let end = u
                    .find("://")
                    .and_then(|i| u[i + 3..].find('/').map(|j| i + 3 + j))
                    .unwrap_or(u.len());
                *hosts.entry(&u[..end]).or_default() += 1;
            }
            hosts.into_iter().max_by_key(|(_, n)| *n).map_or_else(
                || format!("https://{}", db::domain(&self.property)),
                |(h, _)| h.to_string(),
            )
        };
        format!("{base}{path}")
    }

    fn index(&self, m: &Measure) -> Result<Vec<IndexState>> {
        if !m.index {
            return Ok(vec![]);
        }
        m.pages
            .iter()
            .filter(|p| !p.ends_with('*'))
            .map(|p| {
                let found: Option<(String, Option<String>)> = self
                    .db
                    .query_row(
                        "SELECT state, last_crawl FROM inspection WHERE site = ? AND url = ?",
                        params![self.id, self.url_of(p)],
                        |r| Ok((r.get(0)?, r.get(1)?)),
                    )
                    .optional()?;
                let (state, last_crawl) = found.map_or((None, None), |(s, c)| (Some(s), c));
                Ok(IndexState {
                    page: p.clone(),
                    state,
                    last_crawl,
                })
            })
            .collect()
    }

    pub fn evaluate(&self, m: &Measure) -> Result<Outcome> {
        let (verdict, detail, periods) = self.judge(m)?;
        let (before, after) = periods.map_or((None, None), |(b, a)| (Some(b), Some(a)));
        Ok(Outcome {
            subject: subject(m),
            verdict,
            text: verdict.text(),
            detail,
            before,
            after,
            index: self.index(m)?,
        })
    }

    fn judge(&self, m: &Measure) -> Result<Judged> {
        let Some(since) = m.since.as_deref().and_then(parse_date) else {
            let after = Window {
                first: self.newest - Days::new(27),
                last: self.newest,
            };
            let before = Window {
                first: self.newest - Days::new(55),
                last: self.newest - Days::new(28),
            };
            let periods = (
                total(&self.daily(m, &before, false)?, &before),
                total(&self.daily(m, &after, false)?, &after),
            );
            return Ok((
                Verdict::NoDate,
                "last 28 days and the 28 before".into(),
                Some(periods),
            ));
        };
        let Some((mut before, after)) = windows(since, self.newest) else {
            // Final data is about 2 days old.
            let day = since + Days::new(PAUSE + MIN_DAYS as u64 + 2);
            return Ok((
                Verdict::TooEarly,
                format!("a result is possible around {day}"),
                None,
            ));
        };
        let yearly = m.compare.as_deref() == Some("year");
        if yearly {
            before = after.year_before();
        }
        let days = (
            self.daily(m, &before, false)?,
            self.daily(m, &after, false)?,
        );
        let (b, a) = (total(&days.0, &before), total(&days.1, &after));
        let done = |v: Verdict, detail: String| Ok((v, detail, Some((b.clone(), a.clone()))));

        if self.oldest > before.first {
            return done(
                Verdict::NoBaseline,
                format!("Search Console has data only from {}", self.oldest),
            );
        }
        if b.impressions == 0 {
            let v = if a.impressions > 0 {
                Verdict::New
            } else {
                Verdict::NoImpressions
            };
            return done(
                v,
                format!(
                    "no impressions {}",
                    if yearly {
                        "a year ago"
                    } else {
                        "before the change"
                    }
                ),
            );
        }
        if a.impressions == 0 {
            return done(
                Verdict::NoImpressions,
                "no impressions after the change".into(),
            );
        }

        let spread = dispersion(&days.0, &before).max(dispersion(&days.1, &after));
        let (cb, ca) = (b.clicks as f64, a.clicks as f64);
        if b.clicks + a.clicks < MIN_CLICKS {
            if let (false, true, Some(pb), Some(pa)) = (
                m.queries.is_empty(),
                b.impressions.min(a.impressions) >= MIN_IMPRESSIONS,
                b.position,
                a.position,
            ) {
                let moved = pa - pb;
                let v = match moved.abs() >= (0.1 * pb).max(1.0) {
                    true if moved < 0.0 => Verdict::PositionBetter,
                    true => Verdict::PositionWorse,
                    false => Verdict::NoChange,
                };
                return done(v, "too few clicks, judged by position".into());
            }
            return done(
                Verdict::TooLittleData,
                format!("{} in both periods", clicks(b.clicks + a.clicks)),
            );
        }

        if m.metric.as_deref() == Some("ctr") {
            let (change, z) = compare(
                cb,
                ca,
                b.impressions as f64,
                a.impressions as f64,
                spread,
                0.0,
            );
            let mut detail = format!("CTR {}", percent(change));
            if b.position
                .zip(a.position)
                .is_some_and(|(b, a)| (a - b).abs() >= 1.0)
            {
                detail.push_str(", but the position moved too");
            }
            return done(pick(change, z, Verdict::CtrUp, Verdict::CtrDown), detail);
        }

        let mut detail = match b.clicks {
            0 => "clicks from zero".to_string(),
            _ => format!("clicks {}", percent(ca / cb - 1.0)),
        };
        let whole_site = m.pages.is_empty() && m.queries.is_empty();
        // What the change is measured against: daily clicks in both periods.
        let reference = if !whole_site {
            let rest = |w: &Window, own: &Daily| -> Result<Daily> {
                let mut all = self.daily(m, w, true)?;
                for (date, d) in &mut all {
                    d.clicks = (d.clicks - own.get(date).map_or(0, |o| o.clicks)).max(0);
                }
                Ok(all)
            };
            Some((
                rest(&before, &days.0)?,
                rest(&after, &days.1)?,
                before.clone(),
                after.clone(),
                "rest of the site",
            ))
        } else if !yearly && self.oldest <= before.year_before().first {
            let (wb, wa) = (before.year_before(), after.year_before());
            Some((
                self.daily(m, &wb, false)?,
                self.daily(m, &wa, false)?,
                wb,
                wa,
                "same change a year ago",
            ))
        } else {
            None
        };
        let usable = reference.and_then(|(db, da, wb, wa, name)| {
            let (rb, ra) = (total(&db, &wb).clicks, total(&da, &wa).clicks);
            (rb.min(ra) >= MIN_REFERENCE).then(|| {
                (
                    rb as f64,
                    ra as f64,
                    dispersion(&db, &wb).max(dispersion(&da, &wa)),
                    name,
                )
            })
        });
        let (change, z) = match usable {
            Some((rb, ra, reference_spread, name)) => {
                detail.push_str(&format!(", {name} {}", percent(ra / rb - 1.0)));
                compare(cb, ca, rb, ra, spread, reference_spread)
            }
            None => {
                detail.push_str(if yearly {
                    " on last year"
                } else {
                    ", nothing to compare with, so it may be the season"
                });
                compare(cb, ca, 1.0, 1.0, spread, 0.0)
            }
        };
        let (up, down) = if usable.is_some() && !whole_site {
            (Verdict::Helped, Verdict::Hurt)
        } else {
            (Verdict::Up, Verdict::Down)
        };
        done(pick(change, z, up, down), detail)
    }
}

fn pick(change: f64, z: f64, up: Verdict, down: Verdict) -> Verdict {
    if z.abs() < 2.0 || change.abs() < THRESHOLD {
        Verdict::NoChange
    } else if z > 0.0 {
        up
    } else {
        down
    }
}

fn total(days: &Daily, w: &Window) -> Period {
    let sum = days.values().fold(Day::default(), |s, d| Day {
        clicks: s.clicks + d.clicks,
        impressions: s.impressions + d.impressions,
        position: s.position + d.position,
    });
    let n = sum.impressions as f64;
    Period {
        first: w.first.to_string(),
        last: w.last.to_string(),
        clicks: sum.clicks,
        impressions: sum.impressions,
        ctr: if n > 0.0 { sum.clicks as f64 / n } else { 0.0 },
        position: (n > 0.0).then(|| sum.position / n),
    }
}

/// How many times larger the daily swings are than pure chance (Poisson), at least 1.
fn dispersion(days: &Daily, w: &Window) -> f64 {
    let clicks: Vec<f64> = w
        .first
        .iter_days()
        .take(w.days() as usize)
        .map(|d| days.get(&d.to_string()).map_or(0.0, |x| x.clicks as f64))
        .collect();
    let mean = clicks.iter().sum::<f64>() / clicks.len() as f64;
    if mean == 0.0 {
        return 1.0;
    }
    let variance =
        clicks.iter().map(|c| (c - mean).powi(2)).sum::<f64>() / (clicks.len() - 1) as f64;
    (variance / mean).max(1.0)
}

/// The change relative to a reference, and how many standard errors it is from
/// none. A `reference_spread` of 0 means the reference is exact.
fn compare(
    before: f64,
    after: f64,
    ref_before: f64,
    ref_after: f64,
    spread: f64,
    reference_spread: f64,
) -> (f64, f64) {
    let (a, b, ra, rb) = (after + 0.5, before + 0.5, ref_after + 0.5, ref_before + 0.5);
    let log = (a / b * rb / ra).ln();
    let error = spread * (1.0 / a + 1.0 / b) + reference_spread * (1.0 / ra + 1.0 / rb);
    (log.exp() - 1.0, log / error.sqrt())
}

fn percent(x: f64) -> String {
    format!("{:+.0}%", x * 100.0)
}

fn clicks(n: i64) -> String {
    format!("{n} click{}", if n == 1 { "" } else { "s" })
}

fn subject(m: &Measure) -> String {
    let base = m.label.clone().unwrap_or_else(|| {
        let mut parts = m.pages.clone();
        parts.extend(m.queries.iter().map(|q| format!("“{q}”")));
        match parts.len() {
            0 => "Whole site".into(),
            n if n > 4 => format!("{} and {} more", parts[..4].join(", "), n - 4),
            _ => parts.join(", "),
        }
    });
    let extra: Vec<String> = [
        m.country.as_ref().map(|c| c.to_uppercase()),
        m.kind.clone().filter(|k| k != "web"),
    ]
    .into_iter()
    .flatten()
    .collect();
    if extra.is_empty() {
        base
    } else {
        format!("{base} ({})", extra.join(", "))
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    const SINCE: &str = "2026-11-01";

    /// Repeatable noise with the variance of Poisson counts.
    struct Noise(u64);
    impl Noise {
        fn uniform(&mut self) -> f64 {
            self.0 = self
                .0
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (self.0 >> 33) as f64 / (1u64 << 31) as f64
        }
        fn around(&mut self, mean: f64) -> i64 {
            let normal = (0..12).map(|_| self.uniform()).sum::<f64>() - 6.0;
            (mean + normal * mean.sqrt()).round().max(0.0) as i64
        }
    }

    /// `/a` changes on 1 November, `/b` is the rest of the site.
    pub(crate) struct Case {
        pub a: (f64, f64),
        pub b: (f64, f64),
        pub position: (f64, f64),
        pub impressions: (i64, i64),
        pub start: &'static str,
        pub seed: u64,
    }

    impl Default for Case {
        fn default() -> Self {
            Case {
                a: (20.0, 20.0),
                b: (100.0, 100.0),
                position: (8.0, 8.0),
                impressions: (1000, 1000),
                start: "2026-06-01",
                seed: 1,
            }
        }
    }

    impl Case {
        pub(crate) fn db(&self) -> Connection {
            let db = Connection::open_in_memory().unwrap();
            db::schema(&db).unwrap();
            db.execute_batch(
                "INSERT INTO site VALUES (1, 'sc-domain:example.com', 'example.com');
                 INSERT INTO page VALUES (1, 1, 'https://example.com/a/'), (2, 1, 'https://example.com/b');
                 INSERT INTO query VALUES (1, 'żur');",
            )
            .unwrap();
            let (mut noise, since) = (Noise(self.seed), parse_date(SINCE).unwrap());
            for d in parse_date(self.start)
                .unwrap()
                .iter_days()
                .take_while(|d| *d <= parse_date("2026-12-25").unwrap())
            {
                let pick = |x: (f64, f64)| if d < since { x.0 } else { x.1 };
                let (a, b, position) = (
                    noise.around(pick(self.a)),
                    noise.around(pick(self.b)),
                    pick(self.position),
                );
                let shown = if d < since {
                    self.impressions.0
                } else {
                    self.impressions.1
                };
                let d = d.to_string();
                if shown > 0 {
                    let sum = position * shown as f64;
                    db.execute(
                        "INSERT INTO page_day VALUES (1, 'web', 1, ?, ?, ?, ?)",
                        params![d, a, shown, sum],
                    )
                    .unwrap();
                    db.execute(
                        "INSERT INTO query_day VALUES (1, 'web', 1, 1, ?, 'pol', ?, ?, ?)",
                        params![d, a, shown, sum],
                    )
                    .unwrap();
                }
                db.execute(
                    "INSERT INTO page_day VALUES (1, 'web', 2, ?, ?, 1000, 5000)",
                    params![d, b],
                )
                .unwrap();
                db.execute(
                    "INSERT INTO site_day VALUES (1, 'web', ?1, ?2, ?3, 5000)",
                    params![d, a + b, shown + 1000],
                )
                .unwrap();
                db.execute(
                    "INSERT INTO country_day VALUES (1, 'web', 'pol', ?1, ?2, ?3, 5000)",
                    params![d, a + b, shown + 1000],
                )
                .unwrap();
            }
            db
        }

        fn outcome(&self, m: &Measure) -> Outcome {
            let db = self.db();
            let site = Site::open(&db, "example.com", None).unwrap();
            site.evaluate(m).unwrap()
        }
    }

    fn page() -> Measure {
        Measure {
            since: Some(SINCE.into()),
            pages: vec!["/a".into()],
            ..Measure::default()
        }
    }

    #[test]
    fn periods_are_equal_full_weeks() {
        let day = |s| parse_date(s).unwrap();
        let (b, a) = windows(day("2026-11-01"), day("2026-12-25")).unwrap();
        let text = [b.first, b.last, a.first, a.last].map(|d| d.to_string());
        assert_eq!(
            text,
            ["2026-09-20", "2026-10-31", "2026-11-08", "2026-12-19"]
        );
        assert!(windows(day("2026-12-10"), day("2026-12-25")).is_none());
        assert!(windows(day("2027-02-10"), day("2026-12-25")).is_none());
    }

    #[test]
    fn finds_an_effect_and_ignores_the_season() {
        let verdict = |a, b| {
            Case {
                a,
                b,
                ..Case::default()
            }
            .outcome(&page())
            .verdict
        };
        assert_eq!(verdict((20.0, 30.0), (100.0, 100.0)), Verdict::Helped);
        assert_eq!(verdict((20.0, 12.0), (100.0, 100.0)), Verdict::Hurt);
        assert_eq!(verdict((20.0, 10.0), (100.0, 50.0)), Verdict::NoChange);
        assert_eq!(verdict((20.0, 20.0), (100.0, 50.0)), Verdict::Helped);
    }

    #[test]
    fn rarely_sees_an_effect_that_is_not_there() {
        let wrong = (0..200u64)
            .filter(|i| {
                Case {
                    seed: i * 7919 + 3,
                    ..Case::default()
                }
                .outcome(&page())
                .verdict
                    != Verdict::NoChange
            })
            .count();
        assert!(wrong <= 10, "{wrong} of 200");
    }

    #[test]
    fn says_when_the_data_cannot_answer() {
        let quiet = Case {
            a: (0.0, 0.0),
            impressions: (10, 10),
            ..Case::default()
        };
        assert_eq!(quiet.outcome(&page()).verdict, Verdict::TooLittleData);
        let late = Case {
            start: "2026-10-20",
            ..Case::default()
        };
        assert_eq!(late.outcome(&page()).verdict, Verdict::NoBaseline);
        let early = Measure {
            since: Some("2026-12-20".into()),
            ..page()
        };
        assert_eq!(Case::default().outcome(&early).verdict, Verdict::TooEarly);
        assert_eq!(
            Case::default()
                .outcome(&Measure {
                    since: None,
                    ..page()
                })
                .verdict,
            Verdict::NoDate
        );
        let missing = Measure {
            pages: vec!["/missing".into()],
            ..page()
        };
        assert_eq!(
            Case::default().outcome(&missing).verdict,
            Verdict::NoImpressions
        );
    }

    #[test]
    fn new_and_vanished_pages() {
        let new = Case {
            a: (0.0, 5.0),
            impressions: (0, 100),
            ..Case::default()
        };
        assert_eq!(new.outcome(&page()).verdict, Verdict::New);
        let gone = Case {
            a: (20.0, 0.0),
            impressions: (1000, 0),
            ..Case::default()
        };
        assert_eq!(gone.outcome(&page()).verdict, Verdict::NoImpressions);
    }

    #[test]
    fn position_decides_when_a_query_has_few_clicks() {
        let m = Measure {
            pages: vec![],
            queries: vec!["ŻUR".into()],
            ..page()
        };
        let case = |position| Case {
            a: (0.0, 0.0),
            position,
            ..Case::default()
        };
        assert_eq!(
            case((12.0, 8.0)).outcome(&m).verdict,
            Verdict::PositionBetter
        );
        assert_eq!(
            case((8.0, 12.0)).outcome(&m).verdict,
            Verdict::PositionWorse
        );
        assert_eq!(case((8.0, 8.4)).outcome(&m).verdict, Verdict::NoChange);
        let prefix = Measure {
            queries: vec!["żu*".into()],
            ..m
        };
        assert_eq!(
            case((12.0, 8.0)).outcome(&prefix).verdict,
            Verdict::PositionBetter
        );
    }

    #[test]
    fn click_rate_country_and_whole_site() {
        let better = Case {
            a: (20.0, 30.0),
            ..Case::default()
        };
        assert_eq!(
            better
                .outcome(&Measure {
                    metric: Some("ctr".into()),
                    ..page()
                })
                .verdict,
            Verdict::CtrUp
        );
        assert_eq!(
            better
                .outcome(&Measure {
                    country: Some("POL".into()),
                    ..page()
                })
                .verdict,
            Verdict::Helped
        );
        assert_eq!(
            better
                .outcome(&Measure {
                    country: Some("bra".into()),
                    ..page()
                })
                .verdict,
            Verdict::NoImpressions
        );

        let grown = Case {
            b: (100.0, 200.0),
            ..Case::default()
        }
        .outcome(&Measure {
            pages: vec![],
            ..page()
        });
        assert_eq!(grown.verdict, Verdict::Up);
        assert!(
            grown.detail.contains("may be the season"),
            "{}",
            grown.detail
        );
    }

    #[test]
    fn compares_with_last_year() {
        let case = Case {
            a: (20.0, 30.0),
            start: "2025-09-01",
            ..Case::default()
        };
        let o = case.outcome(&Measure {
            compare: Some("year".into()),
            ..page()
        });
        assert_eq!(
            (o.verdict, o.before.unwrap().first.as_str()),
            (Verdict::Helped, "2025-11-09")
        );
        let site = case.outcome(&Measure {
            pages: vec![],
            ..page()
        });
        assert!(site.detail.contains("a year ago"), "{}", site.detail);
    }

    #[test]
    fn finds_the_address_of_a_page() {
        let db = Case::default().db();
        let site = Site::open(&db, "example.com", Some("sc-domain:example.com")).unwrap();
        assert_eq!(site.url_of("/a"), "https://example.com/a/");
        assert_eq!(site.url_of("/new"), "https://example.com/new");
        assert_eq!(path_of("https://example.com/%C5%BCur/?x=1"), "/żur");
        assert_eq!(path_of("https://example.com"), "/");
        assert!(Site::open(&db, "other.com", None).is_err());
    }
}

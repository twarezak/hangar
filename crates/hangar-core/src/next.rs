//! "What's next": where to come back to now, most urgent first.

use chrono::NaiveDate;
use serde::Serialize;

use crate::attention::{AttentionMap, Balance, CadenceStatus};
use crate::model::{parse_date, Counts, Tier};
use crate::store::Workspace;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Reason {
    /// New content is past due by cadence.
    Overdue,
    /// SEO checks or the next audit are due. One item per project.
    Seo,
    /// The project has a cadence but never got new content.
    Never,
    DueSoon,
    /// A core or growth project got very little work lately.
    Light,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NextItem {
    pub site: String,
    pub name: String,
    pub tier: Tier,
    pub reason: Reason,
    /// One plain sentence for people.
    pub detail: String,
    /// The date the item refers to (due date, check date).
    pub date: Option<String>,
    pub days_over: Option<i64>,
}

/// Ordering: reason, then tier (planning order), then most days over.
pub fn whats_next(ws: &Workspace, map: &AttentionMap, today: NaiveDate) -> Vec<NextItem> {
    let mut items = Vec::new();
    for t in &map.tracks {
        if t.tier == Tier::Hold {
            continue;
        }
        let item = |reason: Reason,
                    detail: String,
                    date: Option<String>,
                    days_over: Option<i64>| NextItem {
            site: t.id.clone(),
            name: t.name.clone(),
            tier: t.tier,
            reason,
            detail,
            date,
            days_over,
        };
        match t.status {
            CadenceStatus::Overdue => {
                let days = t.days_over.unwrap_or(0);
                items.push(item(
                    Reason::Overdue,
                    format!(
                        "No new content for {} (every {} weeks), {} overdue",
                        ago(t.last_new.as_deref(), today),
                        fmt_cadence(t.cadence),
                        days_phrase(days)
                    ),
                    t.due.clone(),
                    t.days_over,
                ));
            }
            CadenceStatus::DueSoon => items.push(item(
                Reason::DueSoon,
                format!("New content due {}", due_phrase(t.days_over.unwrap_or(0))),
                t.due.clone(),
                t.days_over,
            )),
            CadenceStatus::Never => items.push(item(
                Reason::Never,
                format!(
                    "No new content logged yet (every {} weeks)",
                    fmt_cadence(t.cadence)
                ),
                None,
                None,
            )),
            _ => {}
        }
        if t.balance == Balance::Light
            && !matches!(t.status, CadenceStatus::Overdue | CadenceStatus::Never)
        {
            items.push(item(
                Reason::Light,
                format!(
                    "{:.0}% of recent work, a {} project would get about {:.0}%",
                    t.share * 100.0,
                    t.tier.as_str(),
                    t.expected_share * 100.0
                ),
                None,
                None,
            ));
        }
    }

    for (id, seo) in &ws.seo {
        let Some(site) = ws.sites.get(id) else {
            continue;
        };
        if site.tier() == Tier::Hold {
            continue;
        }
        let due = |d: &str| parse_date(d).filter(|d| *d <= today);
        let audit = seo.next_audit.as_deref().and_then(due);
        let mut checks: Vec<(NaiveDate, &str)> = seo
            .checks
            .iter()
            .filter(|c| !c.done)
            .filter_map(|c| due(&c.date).map(|d| (d, c.what.as_str())))
            .collect();
        checks.sort_by_key(|(d, _)| *d);
        let Some(oldest) = audit.into_iter().chain(checks.iter().map(|c| c.0)).min() else {
            continue;
        };
        items.push(NextItem {
            site: id.clone(),
            name: site.name.clone(),
            tier: site.tier(),
            reason: Reason::Seo,
            detail: seo_phrase(audit.is_some(), &checks),
            date: Some(oldest.format("%Y-%m-%d").to_string()),
            days_over: Some((today - oldest).num_days()),
        });
    }

    items.sort_by(|a, b| {
        a.reason
            .cmp(&b.reason)
            .then(a.tier.cmp(&b.tier))
            .then(b.days_over.unwrap_or(0).cmp(&a.days_over.unwrap_or(0)))
            .then(a.name.cmp(&b.name))
    });
    items
}

/// Planned entries (dated after today), soonest first.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scheduled {
    pub id: String,
    pub site: String,
    pub date: String,
    pub counts: Counts,
    pub note: Option<String>,
}

pub fn scheduled(ws: &Workspace, today: NaiveDate) -> Vec<Scheduled> {
    let mut out: Vec<Scheduled> = ws
        .entries
        .iter()
        .filter(|(_, e)| e.day().is_some_and(|d| d > today))
        .map(|(id, e)| Scheduled {
            id: id.clone(),
            site: e.site.clone(),
            date: e.date.clone(),
            counts: e.counts.clone(),
            note: e.note.clone(),
        })
        .collect();
    out.sort_by(|a, b| a.date.cmp(&b.date).then(a.site.cmp(&b.site)));
    out
}

/// `checks` are the due ones, oldest first.
fn seo_phrase(audit: bool, checks: &[(NaiveDate, &str)]) -> String {
    match (audit, checks) {
        (true, []) => "SEO audit due".into(),
        (true, [_]) => "SEO audit and 1 check due".into(),
        (true, _) => format!("SEO audit and {} checks due", checks.len()),
        (false, [(_, what)]) => format!("SEO check: {what}"),
        (false, _) => format!(
            "{} SEO checks due, oldest: {}",
            checks.len(),
            checks.first().map_or("", |c| c.1)
        ),
    }
}

fn fmt_cadence(c: f64) -> String {
    if c.fract() == 0.0 {
        format!("{c:.0}")
    } else {
        format!("{c}")
    }
}

fn ago(date: Option<&str>, today: NaiveDate) -> String {
    match date.and_then(parse_date) {
        Some(d) => {
            let days = (today - d).num_days();
            if days >= 14 {
                format!("{} weeks", days / 7)
            } else {
                days_phrase(days)
            }
        }
        None => "a long time".to_string(),
    }
}

fn days_phrase(days: i64) -> String {
    if days == 1 {
        "1 day".to_string()
    } else {
        format!("{days} days")
    }
}

fn due_phrase(days_over: i64) -> String {
    match -days_over {
        0 => "today".to_string(),
        1 => "tomorrow".to_string(),
        n => format!("in {n} days"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::attention::build;
    use crate::test_support::fixture_ws;

    #[test]
    fn ranks_overdue_then_seo_then_light() {
        let ws = fixture_ws();
        let today = parse_date("2026-12-19").unwrap();
        let map = build(&ws, today, 26, 12);
        let items = whats_next(&ws, &map, today);
        let got: Vec<(&str, Reason)> = items.iter().map(|i| (i.site.as_str(), i.reason)).collect();
        assert_eq!(
            got,
            [
                ("old-blog.example", Reason::Overdue),
                ("bakery.example", Reason::Seo),
                ("fresh.example", Reason::Never),
                ("garden.example", Reason::Light),
            ]
        );
        assert_eq!(
            items[0].detail,
            "No new content for 10 weeks (every 4 weeks), 47 days overdue"
        );
        // One row for the audit (2026-12-01) and the check (2026-12-10).
        assert_eq!(items[1].detail, "SEO audit and 1 check due");
        assert_eq!(items[1].date.as_deref(), Some("2026-12-01"));
        assert!(items.iter().all(|i| i.site != "parked.example"));
    }

    #[test]
    fn seo_phrase_covers_every_mix() {
        let d = parse_date("2026-12-01").unwrap();
        let one = [(d, "Titles")];
        let two = [(d, "Titles"), (d, "Sitemap")];
        assert_eq!(seo_phrase(true, &[]), "SEO audit due");
        assert_eq!(seo_phrase(true, &two), "SEO audit and 2 checks due");
        assert_eq!(seo_phrase(false, &one), "SEO check: Titles");
        assert_eq!(seo_phrase(false, &two), "2 SEO checks due, oldest: Titles");
    }

    #[test]
    fn scheduled_lists_future_entries_in_order() {
        let ws = fixture_ws();
        let s = scheduled(&ws, parse_date("2026-12-19").unwrap());
        let dates: Vec<&str> = s.iter().map(|x| x.date.as_str()).collect();
        assert_eq!(
            dates,
            ["2026-12-22", "2026-12-23", "2027-01-05", "2027-01-12"]
        );
    }
}

//! The attention map: projects as rows, ISO weeks as columns, with each
//! project judged against its cadence (is new content overdue?) and its
//! share of recent work (is it getting far more or less than its tier?).

use std::collections::BTreeMap;

use chrono::{Duration, NaiveDate};
use serde::Serialize;

use crate::model::{parse_date, Counts, Tier};
use crate::settings::Limits;
use crate::store::Workspace;
use crate::week::{monday_of, weeks_around, Week};

/// Window used for the effort share, in weeks.
pub const SHARE_WEEKS: i64 = 8;

#[derive(Debug, Clone, Default, Serialize)]
pub struct Cell {
    /// Work done on or before today.
    pub done: Counts,
    /// Work dated after today.
    pub planned: Counts,
    /// Ids of the entries in this week (history weeks have none).
    pub entries: Vec<String>,
    /// The week includes imported history.
    pub history: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CadenceStatus {
    /// Tier `hold`: skipped in planning.
    Paused,
    /// Cadence 0.
    NoCadence,
    /// Has a cadence but no new content was ever logged. There is no due date
    /// to miss, so this is not late.
    Never,
    /// Late: past due, with nothing new scheduled in time. The only status
    /// that counts as late, in the app and the CLI.
    Overdue,
    DueSoon,
    /// Would be due or overdue, but new content is already planned in time.
    Planned,
    Ok,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Balance {
    Heavy,
    Even,
    Light,
    /// Tier `hold`, no cadence, or no work logged anywhere in the window.
    None,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: String,
    pub name: String,
    pub tier: Tier,
    pub cadence: f64,
    pub kind: String,
    pub url: Option<String>,
    pub cells: Vec<Cell>,
    pub last_new: Option<String>,
    pub next_planned_new: Option<String>,
    /// When the next new content is due by cadence.
    pub due: Option<String>,
    pub status: CadenceStatus,
    /// Days past `due` (negative: days left).
    pub days_over: Option<i64>,
    pub units: u32,
    pub share: f64,
    pub expected_share: f64,
    pub balance: Balance,
    pub planned_count: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttentionMap {
    pub today: String,
    pub weeks: Vec<Week>,
    pub tracks: Vec<Track>,
    /// Work in the share window, across the projects that share it.
    pub total_units: u32,
}

fn fmt(d: NaiveDate) -> String {
    d.format("%Y-%m-%d").to_string()
}

/// How much of the work a project should get, against the others. A project on
/// hold or without a cadence gets no share and leaves the others' alone.
fn share_weight(tier: Tier, cadence: f64) -> f64 {
    if cadence > 0.0 {
        tier.weight()
    } else {
        0.0
    }
}

pub fn build(ws: &Workspace, today: NaiveDate, back: u32, ahead: u32) -> AttentionMap {
    let limits = &ws.settings.limits;
    let weeks = weeks_around(today, back, ahead);
    let first = parse_date(&weeks[0].monday).expect("own format");
    let col_of = |d: NaiveDate| -> Option<usize> {
        let m = monday_of(d);
        if m < first {
            return None;
        }
        let i = ((m - first).num_days() / 7) as usize;
        (i < weeks.len()).then_some(i)
    };
    let share_from = today - Duration::weeks(SHARE_WEEKS);

    struct Acc {
        cells: Vec<Cell>,
        last_new: Option<NaiveDate>,
        next_new: Option<NaiveDate>,
        units: u32,
        planned_count: u32,
    }
    let mut acc: BTreeMap<&str, Acc> = ws
        .sites
        .keys()
        .map(|id| {
            (
                id.as_str(),
                Acc {
                    cells: vec![Cell::default(); weeks.len()],
                    last_new: None,
                    next_new: None,
                    units: 0,
                    planned_count: 0,
                },
            )
        })
        .collect();

    for (eid, e) in &ws.entries {
        let (Some(a), Some(day)) = (acc.get_mut(e.site.as_str()), e.day()) else {
            continue;
        };
        let future = day > today;
        if let Some(i) = col_of(day) {
            let cell = &mut a.cells[i];
            if future {
                cell.planned.add(&e.counts);
            } else {
                cell.done.add(&e.counts);
            }
            cell.entries.push(eid.clone());
        }
        if future {
            a.planned_count += 1;
            if ws.settings.has_new(&e.counts) && a.next_new.is_none_or(|n| day < n) {
                a.next_new = Some(day);
            }
        } else {
            if ws.settings.has_new(&e.counts) && a.last_new.is_none_or(|l| day > l) {
                a.last_new = Some(day);
            }
            if day > share_from {
                a.units += e.counts.total();
            }
        }
    }

    for h in ws.history.values() {
        let Some(a) = acc.get_mut(h.site.as_str()) else {
            continue;
        };
        for (monday, w) in &h.weeks {
            let Some(day) = parse_date(monday) else {
                continue;
            };
            if day > today {
                continue;
            }
            if let Some(i) = col_of(day) {
                a.cells[i].done.add(&w.counts);
                a.cells[i].history = true;
            }
            if ws.settings.has_new(&w.counts) && a.last_new.is_none_or(|l| day > l) {
                a.last_new = Some(day);
            }
            if day > share_from {
                a.units += w.counts.total();
            }
        }
    }

    let active_weight: f64 = ws
        .sites
        .values()
        .map(|s| share_weight(s.tier(), s.cadence))
        .sum();
    let total_units: u32 = ws
        .sites
        .iter()
        .filter(|(_, s)| share_weight(s.tier(), s.cadence) > 0.0)
        .map(|(id, _)| acc[id.as_str()].units)
        .sum();

    let mut tracks: Vec<Track> = ws
        .sites
        .iter()
        .map(|(id, site)| {
            let a = acc.remove(id.as_str()).expect("one accumulator per site");
            let tier = site.tier();
            let cadence = site.cadence;
            let due = a
                .last_new
                .filter(|_| cadence > 0.0)
                .map(|l| l + Duration::days((cadence * 7.0).round() as i64));
            let status = cadence_status(tier, cadence, due, a.next_new, today, limits);
            let days_over = due.map(|d| (today - d).num_days());
            let weight = share_weight(tier, cadence);
            let expected_share = if active_weight > 0.0 {
                weight / active_weight
            } else {
                0.0
            };
            let share = if total_units > 0 && weight > 0.0 {
                f64::from(a.units) / f64::from(total_units)
            } else {
                0.0
            };
            let balance = balance(tier, a.units, share, expected_share, total_units, limits);
            Track {
                id: id.clone(),
                name: site.name.clone(),
                tier,
                cadence,
                kind: site.str_field("kind").unwrap_or("site").to_string(),
                url: site.str_field("url").map(String::from),
                cells: a.cells,
                last_new: a.last_new.map(fmt),
                next_planned_new: a.next_new.map(fmt),
                due: due.map(fmt),
                status,
                days_over,
                units: a.units,
                share,
                expected_share,
                balance,
                planned_count: a.planned_count,
            }
        })
        .collect();
    tracks.sort_by(|a, b| a.tier.cmp(&b.tier).then_with(|| a.name.cmp(&b.name)));

    AttentionMap {
        today: fmt(today),
        weeks,
        tracks,
        total_units,
    }
}

fn cadence_status(
    tier: Tier,
    cadence: f64,
    due: Option<NaiveDate>,
    next_new: Option<NaiveDate>,
    today: NaiveDate,
    limits: &Limits,
) -> CadenceStatus {
    if tier == Tier::Hold {
        return CadenceStatus::Paused;
    }
    if cadence <= 0.0 {
        return CadenceStatus::NoCadence;
    }
    let soon = today + Duration::days(i64::from(limits.due_soon_days));
    let Some(due) = due else {
        return match next_new {
            Some(n) if n <= soon => CadenceStatus::Planned,
            _ => CadenceStatus::Never,
        };
    };
    if due >= soon {
        return CadenceStatus::Ok;
    }
    // Planned new content counts when it lands by the due date, or within a
    // week from today when the project is already late.
    let deadline = due.max(today) + Duration::days(i64::from(limits.due_soon_days));
    if next_new.is_some_and(|n| n <= deadline) {
        return CadenceStatus::Planned;
    }
    if due < today {
        CadenceStatus::Overdue
    } else {
        CadenceStatus::DueSoon
    }
}

fn balance(
    tier: Tier,
    units: u32,
    share: f64,
    expected: f64,
    total_units: u32,
    limits: &Limits,
) -> Balance {
    if total_units == 0 || expected <= 0.0 {
        return Balance::None;
    }
    let ratio = share / expected;
    if ratio >= limits.heavy_ratio && units >= limits.heavy_min_units {
        Balance::Heavy
    } else if ratio <= limits.light_ratio && matches!(tier, Tier::Core | Tier::Growth) {
        Balance::Light
    } else {
        Balance::Even
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::fixture_ws;

    fn d(s: &str) -> NaiveDate {
        parse_date(s).unwrap()
    }

    fn track<'a>(map: &'a AttentionMap, id: &str) -> &'a Track {
        map.tracks.iter().find(|t| t.id == id).unwrap()
    }

    #[test]
    fn places_done_and_planned_work_in_weeks() {
        let ws = fixture_ws();
        let map = build(&ws, d("2026-12-19"), 26, 12);
        assert_eq!(map.weeks.len(), 39);
        let current = map.weeks.iter().position(|w| w.current).unwrap();
        assert_eq!(current, 26);
        let t = track(&map, "bakery.example");
        // 2026-12-17 (Thu, done) and 2026-12-22 (next week, planned).
        assert_eq!(t.cells[current].done.get("new"), 1);
        assert_eq!(t.cells[current + 1].planned.get("new"), 1);
        assert_eq!(t.next_planned_new.as_deref(), Some("2026-12-22"));
    }

    #[test]
    fn history_counts_towards_last_new() {
        let ws = fixture_ws();
        let map = build(&ws, d("2026-12-19"), 26, 12);
        let t = track(&map, "old-blog.example");
        assert_eq!(t.last_new.as_deref(), Some("2026-10-05"));
        assert!(t.cells.iter().any(|c| c.history));
    }

    #[test]
    fn cadence_statuses() {
        let ws = fixture_ws();
        let map = build(&ws, d("2026-12-19"), 26, 12);
        assert_eq!(track(&map, "bakery.example").status, CadenceStatus::Ok);
        // last new 2026-10-05, cadence 4 => due 2026-11-02, nothing planned.
        let t = track(&map, "old-blog.example");
        assert_eq!(t.status, CadenceStatus::Overdue);
        assert_eq!(t.due.as_deref(), Some("2026-11-02"));
        assert_eq!(t.days_over, Some(47));
        // overdue, but new content planned for 2026-12-23.
        assert_eq!(track(&map, "garden.example").status, CadenceStatus::Planned);
        assert_eq!(track(&map, "parked.example").status, CadenceStatus::Paused);
        assert_eq!(track(&map, "tool.example").status, CadenceStatus::NoCadence);
        assert_eq!(track(&map, "fresh.example").status, CadenceStatus::Never);
    }

    #[test]
    fn due_soon_and_ok_boundaries() {
        let today = d("2026-12-19");
        let s = |due: &str, next: Option<&str>| {
            cadence_status(
                Tier::Core,
                4.0,
                Some(d(due)),
                next.map(d),
                today,
                &Limits::default(),
            )
        };
        assert_eq!(s("2026-12-26", None), CadenceStatus::Ok);
        assert_eq!(s("2026-12-25", None), CadenceStatus::DueSoon);
        assert_eq!(s("2026-12-19", None), CadenceStatus::DueSoon);
        assert_eq!(s("2026-12-18", None), CadenceStatus::Overdue);
        assert_eq!(s("2026-12-18", Some("2026-12-26")), CadenceStatus::Planned);
        assert_eq!(s("2026-12-18", Some("2026-12-27")), CadenceStatus::Overdue);
    }

    #[test]
    fn effort_share_flags_heavy_and_light() {
        let mut ws = fixture_ws();
        // tool.example (maint) gets most of the recent work.
        ws.sites.get_mut("tool.example").unwrap().cadence = 4.0;
        let map = build(&ws, d("2026-12-19"), 26, 12);
        let tool = track(&map, "tool.example");
        assert_eq!(
            tool.balance,
            Balance::Heavy,
            "share {} expected {}",
            tool.share,
            tool.expected_share
        );
        // garden.example (core) got almost nothing in eight weeks.
        assert_eq!(track(&map, "garden.example").balance, Balance::Light);
        assert_eq!(track(&map, "parked.example").balance, Balance::None);
        let sum: f64 = map.tracks.iter().map(|t| t.share).sum();
        assert!((sum - 1.0).abs() < 1e-9);
    }

    #[test]
    fn projects_without_a_cadence_stay_out_of_the_shares() {
        let mut ws = fixture_ws();
        let map = build(&ws, d("2026-12-19"), 26, 12);
        let tool = track(&map, "tool.example");
        assert!(tool.units > 0);
        assert_eq!(tool.balance, Balance::None);
        assert_eq!((tool.share, tool.expected_share), (0.0, 0.0));
        let sum = |f: fn(&Track) -> f64| map.tracks.iter().map(f).sum::<f64>();
        assert!((sum(|t| t.share) - 1.0).abs() < 1e-9);
        assert!((sum(|t| t.expected_share) - 1.0).abs() < 1e-9);

        // The others are judged as if it were not there.
        ws.sites.remove("tool.example");
        let without = build(&ws, d("2026-12-19"), 26, 12);
        for t in &without.tracks {
            let with = track(&map, &t.id);
            assert_eq!(
                (t.share, t.expected_share, t.balance),
                (with.share, with.expected_share, with.balance),
                "{}",
                t.id
            );
        }
    }

    #[test]
    fn tracks_follow_planning_order() {
        let ws = fixture_ws();
        let map = build(&ws, d("2026-12-19"), 26, 12);
        let tiers: Vec<Tier> = map.tracks.iter().map(|t| t.tier).collect();
        let mut sorted = tiers.clone();
        sorted.sort();
        assert_eq!(tiers, sorted);
        assert_eq!(map.tracks.last().unwrap().tier, Tier::Hold);
    }
}

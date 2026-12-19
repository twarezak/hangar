//! ISO 8601 weeks: Monday to Sunday, numbered as in the calendar.

use chrono::{Datelike, Duration, NaiveDate, Weekday};
use serde::Serialize;

/// Monday of the ISO week that contains `date`.
pub fn monday_of(date: NaiveDate) -> NaiveDate {
    date - Duration::days(i64::from(date.weekday().num_days_from_monday()))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Week {
    /// Monday, `YYYY-MM-DD`.
    pub monday: String,
    pub iso_year: i32,
    pub iso_week: u32,
    /// `2026-W51`
    pub label: String,
    /// The week that contains today.
    pub current: bool,
    /// Starts after the current week.
    pub future: bool,
}

impl Week {
    pub fn of(date: NaiveDate, today: NaiveDate) -> Week {
        let monday = monday_of(date);
        let iso = date.iso_week();
        let this_monday = monday_of(today);
        Week {
            monday: monday.format("%Y-%m-%d").to_string(),
            iso_year: iso.year(),
            iso_week: iso.week(),
            label: format!("{}-W{:02}", iso.year(), iso.week()),
            current: monday == this_monday,
            future: monday > this_monday,
        }
    }
}

/// Weeks from `back` weeks before the current one to `ahead` weeks after it,
/// both inclusive, oldest first.
pub fn weeks_around(today: NaiveDate, back: u32, ahead: u32) -> Vec<Week> {
    let this_monday = monday_of(today);
    let first = this_monday - Duration::weeks(i64::from(back));
    (0..=(back + ahead))
        .map(|i| Week::of(first + Duration::weeks(i64::from(i)), today))
        .collect()
}

/// Monday of ISO week `week` in ISO year `year`.
pub fn monday_of_iso(year: i32, week: u32) -> Option<NaiveDate> {
    NaiveDate::from_isoywd_opt(year, week, Weekday::Mon)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(s: &str) -> NaiveDate {
        NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
    }

    #[test]
    fn monday_of_handles_sunday_and_monday() {
        assert_eq!(monday_of(d("2026-12-20")), d("2026-12-14"));
        assert_eq!(monday_of(d("2026-12-14")), d("2026-12-14"));
    }

    #[test]
    fn week_number_matches_calendar() {
        // From the work log README: 30.11.2026 is week 49.
        let w = Week::of(d("2026-11-30"), d("2026-11-30"));
        assert_eq!(w.iso_week, 49);
        assert_eq!(w.label, "2026-W49");
        assert!(w.current);
    }

    #[test]
    fn year_boundary_uses_iso_year() {
        // 2027-01-01 is a Friday in ISO week 53 of 2026.
        let w = Week::of(d("2027-01-01"), d("2026-12-19"));
        assert_eq!((w.iso_year, w.iso_week), (2026, 53));
        assert_eq!(w.monday, "2026-12-28");
        assert!(w.future);
        // 2024-12-30 belongs to 2025-W01.
        let w = Week::of(d("2024-12-30"), d("2024-12-30"));
        assert_eq!((w.iso_year, w.iso_week), (2025, 1));
    }

    #[test]
    fn weeks_around_is_contiguous() {
        let ws = weeks_around(d("2026-12-19"), 2, 1);
        let mondays: Vec<_> = ws.iter().map(|w| w.monday.as_str()).collect();
        assert_eq!(
            mondays,
            ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"]
        );
        assert!(ws[2].current && !ws[2].future);
        assert!(ws[3].future);
    }

    #[test]
    fn iso_monday_lookup() {
        assert_eq!(monday_of_iso(2026, 53), Some(d("2026-12-28")));
        assert_eq!(monday_of_iso(2025, 53), None);
    }
}

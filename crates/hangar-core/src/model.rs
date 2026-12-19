//! Typed view of the data folder. Every struct keeps the fields it does not
//! know in `extra`, so a round trip through Hangar never drops data.

use std::collections::BTreeMap;

use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// Planning tier of a project. The declaration order is the planning order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Tier {
    Core,
    Growth,
    New,
    Maint,
    Hold,
}

impl Tier {
    pub const ALL: [Tier; 5] = [Tier::Core, Tier::Growth, Tier::New, Tier::Maint, Tier::Hold];

    /// Relative weight used to judge how much of the total work a project
    /// "should" get. `hold` gets nothing.
    pub fn weight(self) -> f64 {
        match self {
            Tier::Core => 4.0,
            Tier::Growth => 3.0,
            Tier::New => 2.0,
            Tier::Maint => 1.0,
            Tier::Hold => 0.0,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Tier::Core => "core",
            Tier::Growth => "growth",
            Tier::New => "new",
            Tier::Maint => "maint",
            Tier::Hold => "hold",
        }
    }
}

/// Project card, `sites/<id>.json`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Site {
    pub name: String,
    pub cadence: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tier: Option<Tier>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl Site {
    /// `maint` is the default tier for a card that names none.
    pub fn tier(&self) -> Tier {
        self.tier.unwrap_or(Tier::Maint)
    }

    pub fn str_field(&self, key: &str) -> Option<&str> {
        self.extra.get(key).and_then(Value::as_str)
    }
}

/// The four kinds of work the Shiplog counts.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Counts {
    #[serde(default, skip_serializing_if = "is_zero")]
    pub new: u32,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub fix: u32,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub tech: u32,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub sponsored: u32,
}

fn is_zero(n: &u32) -> bool {
    *n == 0
}

impl Counts {
    pub fn total(&self) -> u32 {
        self.new + self.fix + self.tech + self.sponsored
    }

    pub fn is_empty(&self) -> bool {
        self.total() == 0
    }

    pub fn add(&mut self, other: &Counts) {
        self.new += other.new;
        self.fix += other.fix;
        self.tech += other.tech;
        self.sponsored += other.sponsored;
    }
}

/// Shiplog entry, `entries/<id>.json`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Entry {
    pub site: String,
    pub date: String,
    #[serde(flatten)]
    pub counts: Counts,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(rename = "createdAt", default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<i64>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl Entry {
    pub fn day(&self) -> Option<NaiveDate> {
        parse_date(&self.date)
    }
}

/// One week of imported history.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct HistoryWeek {
    #[serde(flatten)]
    pub counts: Counts,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub raw: Option<String>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// Imported weekly history, `history/<id>.json`. Keys are Monday dates.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct History {
    pub site: String,
    pub weeks: BTreeMap<String, HistoryWeek>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// A dated SEO check.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeoCheck {
    pub date: String,
    pub what: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(default)]
    pub done: bool,
    #[serde(rename = "doneAt", default, skip_serializing_if = "Option::is_none")]
    pub done_at: Option<String>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// SEO state, `seo/<id>.json`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Seo {
    pub site: String,
    #[serde(rename = "lastAudit", default)]
    pub last_audit: Option<String>,
    #[serde(rename = "nextAudit", default)]
    pub next_audit: Option<String>,
    #[serde(default)]
    pub checks: Vec<SeoCheck>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

pub fn parse_date(s: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").ok()
}

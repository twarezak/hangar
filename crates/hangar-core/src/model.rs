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

/// How much work of each type, by the type's id. Which types there are is in
/// `settings::Settings`. Zeros are not kept.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct Counts(BTreeMap<String, u32>);

/// Takes every whole number it finds. Loading then drops those that are not
/// work types, see `keep`.
impl<'de> Deserialize<'de> for Counts {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let all = Map::<String, Value>::deserialize(d)?;
        Ok(all
            .iter()
            .filter_map(|(k, v)| Some((k.as_str(), u32::try_from(v.as_u64()?).ok()?)))
            .collect())
    }
}

impl<'a> FromIterator<(&'a str, u32)> for Counts {
    fn from_iter<I: IntoIterator<Item = (&'a str, u32)>>(iter: I) -> Self {
        let mut out = Counts::default();
        for (id, n) in iter {
            out.set(id, n);
        }
        out
    }
}

impl Counts {
    pub fn get(&self, id: &str) -> u32 {
        self.0.get(id).copied().unwrap_or(0)
    }

    pub fn set(&mut self, id: &str, n: u32) {
        if n == 0 {
            self.0.remove(id);
        } else {
            self.0.insert(id.to_string(), n);
        }
    }

    pub fn iter(&self) -> impl Iterator<Item = (&str, u32)> {
        self.0.iter().map(|(id, n)| (id.as_str(), *n))
    }

    pub fn total(&self) -> u32 {
        self.0.values().sum()
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    pub fn add(&mut self, other: &Counts) {
        for (id, n) in other.iter() {
            self.set(id, self.get(id) + n);
        }
    }

    /// Drops what is not a work type, and takes the types out of `extra`.
    pub(crate) fn keep(&mut self, known: impl Fn(&str) -> bool, extra: &mut Map<String, Value>) {
        self.0.retain(|id, _| known(id));
        extra.retain(|key, value| !(known(key) && value.as_u64().is_some()));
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
    /// What Search Console data answers this check, see `hangar-gsc`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub measure: Vec<Measure>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// One comparison before and after a change. Pages and queries in one measure
/// are added up; neither means the whole site.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Measure {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub since: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pages: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub queries: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub country: Option<String>,
    #[serde(rename = "type", default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metric: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compare: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub index: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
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

/// Something that could be done in a project, with no date yet.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Idea {
    pub text: String,
    #[serde(rename = "addedAt", default, skip_serializing_if = "Option::is_none")]
    pub added_at: Option<String>,
    #[serde(default)]
    pub done: bool,
    #[serde(rename = "doneAt", default, skip_serializing_if = "Option::is_none")]
    pub done_at: Option<String>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// Ideas for a project, `ideas/<id>.json`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Ideas {
    pub site: String,
    pub ideas: Vec<Idea>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

pub fn parse_date(s: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").ok()
}

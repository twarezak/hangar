//! Everything a UI needs in one serializable value.

use std::collections::BTreeMap;

use chrono::NaiveDate;
use serde::Serialize;
use serde_json::Value;

use crate::attention::{self, AttentionMap};
use crate::next::{self, NextItem, Scheduled};
use crate::settings::Settings;
use crate::store::{Problem, Workspace};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub data_dir: String,
    pub map: AttentionMap,
    pub next: Vec<NextItem>,
    pub scheduled: Vec<Scheduled>,
    pub problems: Vec<Problem>,
    /// Work types and limits, with defaults filled in.
    pub settings: Settings,
    /// Raw documents, for detail views. Unknown fields included.
    pub sites: BTreeMap<String, Value>,
    pub entries: BTreeMap<String, Value>,
    pub seo: BTreeMap<String, Value>,
    pub ideas: BTreeMap<String, Value>,
    pub history: BTreeMap<String, Value>,
}

fn to_values<T: Serialize>(m: &BTreeMap<String, T>) -> BTreeMap<String, Value> {
    m.iter()
        .map(|(k, v)| (k.clone(), serde_json::to_value(v).unwrap_or(Value::Null)))
        .collect()
}

pub fn snapshot(ws: &Workspace, today: NaiveDate, back: u32, ahead: u32) -> Snapshot {
    let map = attention::build(ws, today, back, ahead);
    Snapshot {
        data_dir: ws.root.to_string_lossy().into_owned(),
        next: next::whats_next(ws, &map, today),
        scheduled: next::scheduled(ws, today),
        problems: ws.problems.clone(),
        settings: ws.settings.clone(),
        sites: to_values(&ws.sites),
        entries: to_values(&ws.entries),
        seo: to_values(&ws.seo),
        ideas: to_values(&ws.ideas),
        history: to_values(&ws.history),
        map,
    }
}

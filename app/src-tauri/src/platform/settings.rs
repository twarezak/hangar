//! App settings (only the chosen data folder for now), stored as JSON in the
//! OS config folder that Tauri resolves for us.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub data_dir: Option<PathBuf>,
}

fn file(config_dir: &Path) -> PathBuf {
    config_dir.join("settings.json")
}

pub fn load(config_dir: &Path) -> Settings {
    fs::read_to_string(file(config_dir))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

pub fn save(config_dir: &Path, settings: &Settings) -> Result<(), String> {
    let value = serde_json::to_value(settings).map_err(|e| e.to_string())?;
    hangar_core::write::write_atomic(
        &file(config_dir),
        &hangar_core::write::to_canonical_string(&value),
    )
    .map_err(|e| format!("cannot save settings in {}: {e}", config_dir.display()))
}

//! One window per project. Opening a project that already has a window brings
//! that window to the front.

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, LogicalPosition, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::platform::window::chrome;

/// What the window should show: the shape `app/ui/src/api.ts` uses.
#[derive(Clone, Deserialize, Serialize)]
pub struct ProjectView {
    /// Monday of the week to highlight.
    week: Option<String>,
    /// Open the form that logs work.
    log: bool,
}

/// Window labels allow only a few characters, so the project id goes in as hex.
fn label(site: &str) -> String {
    let hex: String = site.bytes().map(|b| format!("{b:02x}")).collect();
    format!("project-{hex}")
}

pub fn open(app: &AppHandle, site: &str, title: &str, view: &ProjectView) -> Result<(), String> {
    let label = label(site);
    let text = |e: tauri::Error| e.to_string();
    if let Some(window) = app.get_webview_window(&label) {
        window.unminimize().map_err(text)?;
        window.set_focus().map_err(text)?;
        return app.emit_to(&label, "show-in-project", view).map_err(text);
    }

    let data = serde_json::json!({ "site": site, "view": view });
    let mut builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::default())
        .title(title)
        .inner_size(1080.0, 820.0)
        .min_inner_size(720.0, 520.0)
        .initialization_script(format!("window.__HANGAR_PROJECT__ = {data};"));
    if let Some((x, y)) = beside_focused(app) {
        builder = builder.position(x, y);
    }
    chrome(builder).build().map_err(text)?;
    Ok(())
}

/// A little below and to the right of the focused window, so windows opened
/// one after another don't cover each other.
fn beside_focused(app: &AppHandle) -> Option<(f64, f64)> {
    let windows = app.webview_windows();
    let window = windows.values().find(|w| w.is_focused().unwrap_or(false))?;
    let scale = window.scale_factor().ok()?;
    let at: LogicalPosition<f64> = window.outer_position().ok()?.to_logical(scale);
    Some((at.x + 36.0, at.y + 36.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_are_valid_and_distinct() {
        let a = label("example.com");
        assert!(a.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'));
        assert_ne!(a, label("example-com"));
    }
}

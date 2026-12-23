//! How Hangar's windows look on each system.

use tauri::{Manager, Runtime, WebviewWindowBuilder};

/// On macOS the page draws its own title bar under the window controls, as in
/// the main window. Other systems keep their standard title bar.
pub fn chrome<'a, R: Runtime, M: Manager<R>>(
    builder: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true);
    builder
}

//! Watches the data folder and reports changed documents in batches, so a
//! `git pull` that touches fifty files becomes one refresh.

use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};

/// Keeps the OS watcher alive; dropping it stops watching.
pub struct DataWatcher {
    _watcher: RecommendedWatcher,
}

const SETTLE: Duration = Duration::from_millis(250);

pub fn watch<F>(root: &Path, on_change: F) -> Result<DataWatcher, String>
where
    F: Fn(Vec<String>) + Send + 'static,
{
    let (tx, rx) = mpsc::channel::<PathBuf>();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(event) = res {
            if matches!(event.kind, EventKind::Access(_)) {
                return;
            }
            for p in event.paths {
                let _ = tx.send(p);
            }
        }
    })
    .map_err(|e| format!("cannot watch {}: {e}", root.display()))?;
    watcher
        .watch(root, RecursiveMode::Recursive)
        .map_err(|e| format!("cannot watch {}: {e}", root.display()))?;

    let root = root.to_path_buf();
    thread::spawn(move || {
        while let Ok(first) = rx.recv() {
            let mut batch = vec![first];
            while let Ok(p) = rx.recv_timeout(SETTLE) {
                batch.push(p);
            }
            let mut files: Vec<String> = batch
                .iter()
                .filter(|p| p.extension().is_some_and(|x| x == "json"))
                .filter(|p| {
                    !p.file_name()
                        .is_some_and(|n| n.to_string_lossy().starts_with('.'))
                })
                .filter_map(|p| {
                    p.strip_prefix(&root)
                        .ok()
                        .map(|r| r.to_string_lossy().into_owned())
                })
                .collect();
            files.sort();
            files.dedup();
            if !files.is_empty() {
                on_change(files);
            }
        }
    });
    Ok(DataWatcher { _watcher: watcher })
}

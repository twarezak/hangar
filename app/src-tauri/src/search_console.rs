//! Setting up Search Console from the app: the key, access, downloads and the daily job.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use chrono::Local;
use hangar_gsc::sync::{self, Run, SiteAccess};
use hangar_gsc::{config, db, results, schedule, Config};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::{current_dir, AppState};

/// Starts the app without a window, only to download. The daily job uses it, so
/// nobody has to install the command line for that.
pub const FETCH: &str = "--fetch-search-console";

#[derive(Default)]
pub struct Fetching(AtomicBool);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Setup {
    key: Option<String>,
    /// The address to add as a user in Search Console.
    email: Option<String>,
    /// What is wrong with the key or the config file.
    error: Option<String>,
    database: Option<String>,
    megabytes: Option<u64>,
    newest: Option<String>,
    last_run: Option<Run>,
    fetching: bool,
    schedule: schedule::Schedule,
}

fn text(e: hangar_gsc::Error) -> String {
    e.0
}

#[tauri::command(async)]
pub fn search_console(fetching: State<'_, Fetching>) -> Result<Setup, String> {
    let mut setup = Setup {
        key: None,
        email: None,
        error: None,
        database: None,
        megabytes: None,
        newest: None,
        last_run: None,
        fetching: fetching.0.load(Ordering::SeqCst),
        schedule: schedule::read().map_err(text)?,
    };
    let config = match Config::load() {
        Ok(c) => c,
        Err(e) => {
            setup.error = Some(e.0);
            return Ok(setup);
        }
    };
    setup.database = Some(config::short(&config.database));
    if let Some(key) = &config.key {
        setup.key = Some(config::short(key));
        match sync::google(&config) {
            Ok(g) => setup.email = Some(g.email().to_string()),
            Err(e) => setup.error = Some(e.0),
        }
    }
    if let Some(db) = db::open(&config.database).map_err(text)? {
        setup.megabytes = std::fs::metadata(&config.database)
            .ok()
            .map(|m| m.len() / 1_000_000);
        setup.newest = results::newest(&db).map_err(text)?;
        setup.last_run = sync::last_run(&db).map_err(text)?;
    }
    Ok(setup)
}

/// Checks the file first, so that a wrong one never replaces a key that works.
#[tauri::command(async)]
pub fn search_console_key(path: String) -> Result<(), String> {
    let key = Path::new(&path);
    hangar_gsc::api::Google::new(key).map_err(text)?;
    let file = config::path().ok_or("no config folder on this system")?;
    config::save_key(&file, key).map_err(text)
}

#[tauri::command(async)]
pub fn search_console_access(state: State<'_, AppState>) -> Result<Vec<SiteAccess>, String> {
    let ws = hangar_core::load(&current_dir(&state)?).map_err(|e| e.to_string())?;
    let google = Config::load()
        .and_then(|c| sync::google(&c))
        .map_err(text)?;
    sync::access(&google, &ws).map_err(text)
}

#[tauri::command(async)]
pub fn search_console_fetch(
    app: AppHandle,
    state: State<'_, AppState>,
    fetching: State<'_, Fetching>,
) -> Result<Run, String> {
    if fetching.0.swap(true, Ordering::SeqCst) {
        return Err("A download is already running.".into());
    }
    let run = || {
        let ws = hangar_core::load(&current_dir(&state)?).map_err(|e| e.to_string())?;
        let config = Config::load().map_err(text)?;
        let today = Local::now().date_naive();
        sync::sync(&config, Some(&ws), today, None, &mut |done, total| {
            let _ = app.emit("search-console-progress", (done, total));
        })
        .map_err(text)
    };
    let result = run();
    fetching.0.store(false, Ordering::SeqCst);
    result
}

/// Turns the daily download on at `time`, or off.
#[tauri::command(async)]
pub fn search_console_schedule(time: Option<String>) -> Result<schedule::Schedule, String> {
    let program = std::env::current_exe().map_err(|e| e.to_string())?;
    let program = program.to_string_lossy();
    // macOS runs a freshly downloaded app from a temporary place that is gone tomorrow.
    if time.is_some() && program.contains("/AppTranslocation/") {
        return Err("Move Hangar to the Applications folder and open it from there first.".into());
    }
    schedule::set(time.as_deref(), &[program.into_owned(), FETCH.into()]).map_err(text)?;
    schedule::read().map_err(text)
}

/// The daily job. The open data folder is only needed to look up pages in the
/// index, so without one the download goes on.
pub fn fetch_and_exit(data_dir: Option<&Path>) -> i32 {
    let ws = data_dir.and_then(|d| hangar_core::load(d).ok());
    let today = Local::now().date_naive();
    let run = Config::load().and_then(|c| sync::sync(&c, ws.as_ref(), today, None, &mut |_, _| {}));
    match run {
        Ok(r) => {
            println!(
                "{}: {} properties, {} new batches",
                r.at, r.properties, r.batches
            );
            r.errors.iter().for_each(|e| eprintln!("{e}"));
            i32::from(!r.errors.is_empty())
        }
        Err(e) => {
            eprintln!("{e}");
            1
        }
    }
}

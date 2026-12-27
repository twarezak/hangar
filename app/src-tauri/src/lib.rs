//! Tauri shell: thin commands over `hangar-core`, plus the file watcher.

mod git;
mod platform;
mod search_console;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::{Local, NaiveDate};
use hangar_core::entry::{delete_entry, edit_entry, merge_day, EntryEdit, Merged, Seen};
use hangar_core::ideas::{add_idea, change_idea, IdeaChange};
use hangar_core::model::{parse_date, Counts};
use hangar_core::seo::{change_check, record_audit, CheckChange, CheckRef};
use hangar_core::site::{create_site, delete_site, edit_site, Card};
use hangar_core::snapshot::Snapshot;
use hangar_core::store::{relative_file, resolve_data_dir, Collection};
use hangar_core::write::{LogOutcome, LogRequest};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use platform::mouse;
use platform::settings::{self, Settings};

use platform::watch::{self, DataWatcher};

struct AppState {
    config_dir: PathBuf,
    data_dir: Mutex<Option<PathBuf>>,
    watcher: Mutex<Option<DataWatcher>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Session {
    data_dir: Option<String>,
    /// With a folder: it is open but not watched. Without one: the saved
    /// folder cannot be opened any more.
    error: Option<String>,
}

fn start_watching(app: &AppHandle, state: &AppState, root: &Path) -> Result<(), String> {
    // Drop the old watcher first, so a failure never leaves the last folder watched.
    *state.watcher.lock().expect("watcher lock") = None;
    let handle = app.clone();
    let w = watch::watch(root, move |files| {
        let _ = handle.emit("data-changed", files);
    })?;
    *state.watcher.lock().expect("watcher lock") = Some(w);
    Ok(())
}

fn current_dir(state: &AppState) -> Result<PathBuf, String> {
    state
        .data_dir
        .lock()
        .expect("data dir lock")
        .clone()
        .ok_or_else(|| "No data folder chosen yet".to_string())
}

/// Makes `root` the open folder. It stays open when watching it fails.
fn open_folder(app: &AppHandle, state: &AppState, root: PathBuf) -> Session {
    *state.data_dir.lock().expect("data dir lock") = Some(root.clone());
    Session {
        error: start_watching(app, state, &root).err(),
        data_dir: Some(root.to_string_lossy().into_owned()),
    }
}

/// Also called again to retry watching.
#[tauri::command]
fn session(app: AppHandle, state: State<'_, AppState>) -> Session {
    let saved = settings::load(&state.config_dir).data_dir;
    let Some(dir) = saved else {
        return Session {
            data_dir: None,
            error: None,
        };
    };
    match resolve_data_dir(&dir) {
        Ok(root) => open_folder(&app, &state, root),
        Err(e) => Session {
            data_dir: None,
            error: Some(e.to_string()),
        },
    }
}

#[tauri::command]
fn set_data_dir(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<Session, String> {
    let root = resolve_data_dir(&PathBuf::from(&path)).map_err(|e| e.to_string())?;
    settings::save(
        &state.config_dir,
        &Settings {
            data_dir: Some(PathBuf::from(&path)),
        },
    )?;
    Ok(open_folder(&app, &state, root))
}

#[tauri::command]
fn snapshot(state: State<'_, AppState>, back: u32, ahead: u32) -> Result<Snapshot, String> {
    let dir = current_dir(&state)?;
    let ws = hangar_core::load(&dir).map_err(|e| e.to_string())?;
    let today = Local::now().date_naive();
    Ok(hangar_core::snapshot::snapshot(
        &ws,
        today,
        back.min(156),
        ahead.min(52),
    ))
}

fn parse_day(s: &str) -> Result<NaiveDate, String> {
    parse_date(s).ok_or_else(|| format!("\"{s}\" is not a date (YYYY-MM-DD)"))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LogInput {
    site: String,
    date: String,
    #[serde(flatten)]
    counts: Counts,
    note: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LogResult {
    created: bool,
    file: String,
}

#[tauri::command]
fn log_entry(state: State<'_, AppState>, input: LogInput) -> Result<LogResult, String> {
    let dir = current_dir(&state)?;
    let ws = hangar_core::load(&dir).map_err(|e| e.to_string())?;
    let date = parse_day(&input.date)?;
    let req = LogRequest {
        site: input.site,
        date,
        counts: input.counts,
        note: input.note,
        source: "manual".into(),
        now_ms: Local::now().timestamp_millis(),
    };
    let out = hangar_core::write::log_entry(&ws, &req).map_err(|e| e.to_string())?;
    Ok(LogResult {
        created: matches!(out, LogOutcome::Created(_)),
        file: relative_file(Collection::Entries, out.id()),
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ChangeResult {
    file: String,
    /// Files that were merged into `file`.
    removed: Vec<String>,
}

impl From<Merged> for ChangeResult {
    fn from(m: Merged) -> Self {
        let file = |id: &String| relative_file(Collection::Entries, id);
        ChangeResult {
            file: file(&m.kept),
            removed: m.removed.iter().map(file).collect(),
        }
    }
}

/// `seen` is the entry as the form showed it, `next` as it should be.
#[tauri::command]
fn entry_edit(
    state: State<'_, AppState>,
    id: String,
    seen: Seen,
    next: Seen,
    merge: bool,
) -> Result<ChangeResult, String> {
    let ws = hangar_core::load(&current_dir(&state)?).map_err(|e| e.to_string())?;
    let edit = EntryEdit {
        date: Some(parse_day(&next.date)?),
        counts: ws
            .settings
            .kinds
            .iter()
            .map(|k| (k.id.clone(), next.counts.get(&k.id)))
            .collect(),
        note: Some(next.note.unwrap_or_default()),
    };
    edit_entry(&ws, &id, &edit, Some(&seen), merge)
        .map(ChangeResult::from)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn entry_merge(
    state: State<'_, AppState>,
    site: String,
    date: String,
) -> Result<ChangeResult, String> {
    let ws = hangar_core::load(&current_dir(&state)?).map_err(|e| e.to_string())?;
    merge_day(&ws, &site, parse_day(&date)?)
        .map(ChangeResult::from)
        .map_err(|e| e.to_string())
}

/// Deletes an entry and returns the removed file.
#[tauri::command]
fn entry_delete(state: State<'_, AppState>, id: String, seen: Seen) -> Result<String, String> {
    let ws = hangar_core::load(&current_dir(&state)?).map_err(|e| e.to_string())?;
    delete_entry(&ws, &id, Some(&seen)).map_err(|e| e.to_string())?;
    Ok(relative_file(Collection::Entries, &id))
}

/// Saves the work types and limits. `seen` is what the form showed.
#[tauri::command]
fn settings_save(
    state: State<'_, AppState>,
    seen: hangar_core::settings::Settings,
    next: hangar_core::settings::Settings,
) -> Result<String, String> {
    let ws = hangar_core::load(&current_dir(&state)?).map_err(|e| e.to_string())?;
    hangar_core::settings::save(&ws, &next, &seen).map_err(|e| e.to_string())?;
    Ok(hangar_core::settings::FILE.into())
}

/// Adds a project card and returns its file.
#[tauri::command]
fn site_create(state: State<'_, AppState>, id: String, next: Card) -> Result<String, String> {
    let ws = hangar_core::load(&current_dir(&state)?).map_err(|e| e.to_string())?;
    create_site(&ws, &id, &next).map_err(|e| e.to_string())?;
    Ok(relative_file(Collection::Sites, &id))
}

/// Deletes a project and returns the removed files. `entries` are the ids of
/// the entries the question named.
#[tauri::command]
fn site_delete(
    state: State<'_, AppState>,
    id: String,
    entries: Vec<String>,
) -> Result<Vec<String>, String> {
    let ws = hangar_core::load(&current_dir(&state)?).map_err(|e| e.to_string())?;
    delete_site(&ws, &id, Some(&entries)).map_err(|e| e.to_string())
}

/// Changes a project card and returns its file. `seen` is what the form showed.
#[tauri::command]
fn site_edit(
    state: State<'_, AppState>,
    id: String,
    seen: Card,
    next: Card,
) -> Result<String, String> {
    let ws = hangar_core::load(&current_dir(&state)?).map_err(|e| e.to_string())?;
    edit_site(&ws, &id, &next, Some(&seen)).map_err(|e| e.to_string())?;
    Ok(relative_file(Collection::Sites, &id))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", tag = "action")]
enum CheckAction {
    Done,
    Reopen,
    Move { to: String },
}

/// Changes one SEO check and returns the changed file.
#[tauri::command]
fn seo_check(
    state: State<'_, AppState>,
    site: String,
    date: String,
    what: String,
    change: CheckAction,
) -> Result<String, String> {
    let ws = hangar_core::load(&current_dir(&state)?).map_err(|e| e.to_string())?;
    let change = match change {
        CheckAction::Done => CheckChange::Done(Local::now().date_naive()),
        CheckAction::Reopen => CheckChange::Reopen,
        CheckAction::Move { to } => CheckChange::Move(parse_day(&to)?),
    };
    change_check(&ws, &site, &CheckRef { date, what }, change).map_err(|e| e.to_string())?;
    Ok(relative_file(Collection::Seo, &site))
}

/// Records an SEO audit and returns the changed file.
#[tauri::command]
fn seo_audit(
    state: State<'_, AppState>,
    site: String,
    date: String,
    next: String,
    doc: Option<String>,
) -> Result<String, String> {
    let ws = hangar_core::load(&current_dir(&state)?).map_err(|e| e.to_string())?;
    record_audit(
        &ws,
        &site,
        parse_day(&date)?,
        parse_day(&next)?,
        doc.as_deref(),
    )
    .map_err(|e| e.to_string())?;
    Ok(relative_file(Collection::Seo, &site))
}

/// Writes down an idea and returns the changed file.
#[tauri::command]
fn idea_add(state: State<'_, AppState>, site: String, text: String) -> Result<String, String> {
    let ws = hangar_core::load(&current_dir(&state)?).map_err(|e| e.to_string())?;
    let today = Local::now().date_naive();
    add_idea(&ws, &site, &text, today, "manual").map_err(|e| e.to_string())?;
    Ok(relative_file(Collection::Ideas, &site))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", tag = "action")]
enum IdeaAction {
    Done,
    Reopen,
    Edit { to: String },
    Delete,
}

/// Changes one idea and returns the changed file.
#[tauri::command]
fn idea_change(
    state: State<'_, AppState>,
    site: String,
    text: String,
    change: IdeaAction,
) -> Result<String, String> {
    let ws = hangar_core::load(&current_dir(&state)?).map_err(|e| e.to_string())?;
    let change = match change {
        IdeaAction::Done => IdeaChange::Done(Local::now().date_naive()),
        IdeaAction::Reopen => IdeaChange::Reopen,
        IdeaAction::Edit { to } => IdeaChange::Edit(to),
        IdeaAction::Delete => IdeaChange::Delete,
    };
    change_idea(&ws, &site, &text, change).map_err(|e| e.to_string())?;
    Ok(relative_file(Collection::Ideas, &site))
}

/// Reads the Search Console archive. `None` when there is none on this computer.
fn from_archive<T>(
    state: &State<'_, AppState>,
    read: impl FnOnce(&hangar_gsc::Connection, &hangar_core::Workspace) -> hangar_gsc::Result<T>,
) -> Result<Option<T>, String> {
    let ws = hangar_core::load(&current_dir(state)?).map_err(|e| e.to_string())?;
    let config = hangar_gsc::Config::load().map_err(|e| e.to_string())?;
    match hangar_gsc::db::open(&config.database).map_err(|e| e.to_string())? {
        Some(db) => read(&db, &ws).map(Some).map_err(|e| e.to_string()),
        None => Ok(None),
    }
}

/// What Search Console data says about open checks. Async, like the commands
/// below, so that reading the archive never blocks the window.
#[tauri::command(async)]
fn seo_results(state: State<'_, AppState>) -> Result<Option<hangar_gsc::results::Results>, String> {
    let today = Local::now().date_naive();
    from_archive(&state, |db, ws| {
        hangar_gsc::results::results(db, ws, today, None, true)
    })
}

/// Clicks of every project, by its id.
#[tauri::command(async)]
fn traffic(
    state: State<'_, AppState>,
) -> Result<Option<BTreeMap<String, hangar_gsc::traffic::SiteTraffic>>, String> {
    from_archive(&state, hangar_gsc::traffic::overview)
}

/// What gained and lost clicks in one project.
#[tauri::command(async)]
fn traffic_detail(
    state: State<'_, AppState>,
    site: String,
) -> Result<Option<hangar_gsc::traffic::Detail>, String> {
    from_archive(&state, |db, ws| hangar_gsc::traffic::detail(db, ws, &site))
}

/// Weekly clicks of one page or one query.
#[tauri::command(async)]
fn traffic_series(
    state: State<'_, AppState>,
    site: String,
    page: Option<String>,
    query: Option<String>,
) -> Result<Option<Vec<hangar_gsc::traffic::Week>>, String> {
    from_archive(&state, |db, ws| {
        hangar_gsc::traffic::series(db, ws, &site, page.as_deref(), query.as_deref())
    })
}

#[tauri::command]
fn git_status(state: State<'_, AppState>) -> Result<git::GitStatus, String> {
    Ok(git::status(&current_dir(&state)?))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if std::env::args().any(|a| a == search_console::FETCH) {
        // The folder Tauri uses for this app's identifier.
        let settings = dirs::config_dir().map(|d| settings::load(&d.join("dev.hangar.desktop")));
        let data = settings.and_then(|s| s.data_dir);
        std::process::exit(search_console::fetch_and_exit(data.as_deref()));
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            app.manage(search_console::Fetching::default());
            let config_dir = app.path().app_config_dir()?;
            app.manage(AppState {
                config_dir,
                data_dir: Mutex::new(None),
                watcher: Mutex::new(None),
            });
            let handle = app.handle().clone();
            mouse::listen(move |step| {
                let by = if step == mouse::Step::Back { -1 } else { 1 };
                let _ = handle.emit("step", by);
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            session,
            set_data_dir,
            snapshot,
            site_create,
            site_edit,
            site_delete,
            log_entry,
            entry_edit,
            entry_merge,
            entry_delete,
            seo_check,
            seo_audit,
            seo_results,
            traffic,
            traffic_detail,
            traffic_series,
            search_console::search_console,
            search_console::search_console_key,
            search_console::search_console_access,
            search_console::search_console_fetch,
            search_console::search_console_schedule,
            idea_add,
            idea_change,
            settings_save,
            git_status
        ])
        .run(tauri::generate_context!())
        .expect("error while running Hangar");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cards_match_the_ui() {
        let sent = r#"{"name":"example.com","cadence":4,"tier":"maint","kind":"site","note":"","url":"","github":"","repo":"","stack":"","hosting":""}"#;
        assert_eq!(
            serde_json::from_str::<Card>(sent).unwrap(),
            Card::new("example.com")
        );
    }

    /// The shapes `app/ui/src/api.ts` sends.
    #[test]
    fn check_actions_match_the_ui() {
        let parse = |s: &str| serde_json::from_str::<CheckAction>(s);
        assert!(matches!(
            parse(r#"{"action":"done"}"#),
            Ok(CheckAction::Done)
        ));
        assert!(matches!(
            parse(r#"{"action":"reopen"}"#),
            Ok(CheckAction::Reopen)
        ));
        assert!(matches!(
            parse(r#"{"action":"move","to":"2027-01-20"}"#),
            Ok(CheckAction::Move { to }) if to == "2027-01-20"
        ));
    }
    #[test]
    fn idea_actions_match_the_ui() {
        let parse = |s: &str| serde_json::from_str::<IdeaAction>(s);
        assert!(matches!(
            parse(r#"{"action":"done"}"#),
            Ok(IdeaAction::Done)
        ));
        assert!(matches!(
            parse(r#"{"action":"delete"}"#),
            Ok(IdeaAction::Delete)
        ));
        assert!(matches!(
            parse(r#"{"action":"edit","to":"Town names"}"#),
            Ok(IdeaAction::Edit { to }) if to == "Town names"
        ));
    }
}

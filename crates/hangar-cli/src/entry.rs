//! `hangar entry`: change, merge and delete Shiplog entries.

use std::process::ExitCode;

use chrono::NaiveDate;
use clap::Subcommand;
use hangar_core::entry::{delete_entry, edit_entry, merge_day, EntryEdit, Merged};
use hangar_core::store::{relative_file, Collection};
use hangar_core::Workspace;

use crate::{fail, parse_count, parse_day, symbols};

#[derive(Subcommand)]
pub enum EntryCommand {
    /// List a project's entries with their ids, newest first.
    List { site: String },
    /// Change an entry. Only the fields you give are changed.
    Edit {
        /// Entry id: its file name without .json.
        id: String,
        /// Move it to this day (YYYY-MM-DD).
        #[arg(long, value_parser = parse_day)]
        date: Option<NaiveDate>,
        #[arg(long)]
        new: Option<u32>,
        #[arg(long)]
        fix: Option<u32>,
        #[arg(long)]
        tech: Option<u32>,
        #[arg(long)]
        sponsored: Option<u32>,
        /// Count of any work type, as ID=N. Can be given more than once.
        #[arg(long = "count", value_name = "ID=N", value_parser = parse_count)]
        counts: Vec<(String, u32)>,
        /// Replaces the whole note. An empty text removes it.
        #[arg(long)]
        note: Option<String>,
        /// If the new day already has an entry, merge the two.
        #[arg(long)]
        merge: bool,
    },
    /// Merge all entries of a project on one day: counts are added, notes joined.
    Merge {
        site: String,
        #[arg(value_parser = parse_day)]
        date: NaiveDate,
    },
    /// Delete an entry.
    Delete { id: String },
}

pub fn run(ws: &Workspace, command: EntryCommand) -> ExitCode {
    let file = |id: &str| relative_file(Collection::Entries, id);
    let report = |m: Merged| {
        let mut lines = vec![format!("updated {}", file(&m.kept))];
        lines.extend(m.removed.iter().map(|id| format!("removed {}", file(id))));
        lines.join("\n")
    };
    let result = match command {
        EntryCommand::List { site } => list(ws, &site),
        EntryCommand::Edit {
            id,
            date,
            new,
            fix,
            tech,
            sponsored,
            counts,
            note,
            merge,
        } => {
            let named = [
                ("new", new),
                ("fix", fix),
                ("tech", tech),
                ("sponsored", sponsored),
            ];
            let edit = EntryEdit {
                date,
                counts: named
                    .into_iter()
                    .filter_map(|(id, n)| Some((id.to_string(), n?)))
                    .chain(counts)
                    .collect(),
                note,
            };
            edit_entry(ws, &id, &edit, None, merge)
                .map(report)
                .map_err(|e| e.to_string())
        }
        EntryCommand::Merge { site, date } => merge_day(ws, &site, date)
            .map(report)
            .map_err(|e| e.to_string()),
        EntryCommand::Delete { id } => delete_entry(ws, &id, None)
            .map(|()| format!("removed {}", file(&id)))
            .map_err(|e| e.to_string()),
    };
    match result {
        Ok(text) => {
            println!("{text}");
            ExitCode::SUCCESS
        }
        Err(e) => fail(&e),
    }
}

fn list(ws: &Workspace, site: &str) -> Result<String, String> {
    if !ws.sites.contains_key(site) {
        return Err(format!("no project \"{site}\""));
    }
    let mut rows: Vec<_> = ws.entries.iter().filter(|(_, e)| e.site == site).collect();
    if rows.is_empty() {
        return Ok("No entries yet.".into());
    }
    rows.sort_by(|a, b| b.1.date.cmp(&a.1.date).then(a.0.cmp(b.0)));
    let lines: Vec<String> = rows
        .iter()
        .map(|(id, e)| {
            let note = e.note.as_deref().unwrap_or("");
            format!("{}  {id}  {} {note}", e.date, symbols(&e.counts))
        })
        .collect();
    Ok(lines.join("\n"))
}

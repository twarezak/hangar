//! `hangar idea`: what could be done next in a project.

use std::process::ExitCode;

use chrono::NaiveDate;
use clap::Subcommand;
use hangar_core::ideas::{add_idea, change_idea, find_ideas, IdeaChange};
use hangar_core::store::{relative_file, Collection};
use hangar_core::Workspace;

use crate::{fail, parse_day};

#[derive(Subcommand)]
pub enum IdeaCommand {
    /// List open ideas, of one project or of all.
    List {
        site: Option<String>,
        /// Also show ideas that are done.
        #[arg(long)]
        all: bool,
    },
    /// Write down an idea.
    Add {
        site: String,
        text: String,
        /// Whose idea it is.
        #[arg(long, default_value = "claude")]
        source: String,
    },
    /// Change the text of an open idea.
    Edit {
        site: String,
        /// Part of the idea's text.
        idea: String,
        /// The new text, in full.
        #[arg(long)]
        text: String,
    },
    /// Mark an open idea done.
    Done {
        site: String,
        /// Part of the idea's text.
        idea: String,
        /// Day it was done (YYYY-MM-DD). Defaults to today.
        #[arg(long, value_parser = parse_day)]
        date: Option<NaiveDate>,
    },
    /// Open a done idea again.
    Reopen {
        site: String,
        /// Part of the idea's text.
        idea: String,
    },
    /// Delete an open idea.
    Delete {
        site: String,
        /// Part of the idea's text.
        idea: String,
    },
}

pub fn run(ws: &Workspace, today: NaiveDate, command: IdeaCommand) -> ExitCode {
    let result = match command {
        IdeaCommand::List { site, all } => list(ws, site.as_deref(), all),
        IdeaCommand::Add { site, text, source } => add_idea(ws, &site, &text, today, &source)
            .map(|_| {
                let file = relative_file(Collection::Ideas, &site);
                println!("updated {file}: {} (added)", text.trim());
            })
            .map_err(|e| e.to_string()),
        IdeaCommand::Edit { site, idea, text } => apply(ws, &site, &idea, IdeaChange::Edit(text)),
        IdeaCommand::Done { site, idea, date } => {
            apply(ws, &site, &idea, IdeaChange::Done(date.unwrap_or(today)))
        }
        IdeaCommand::Reopen { site, idea } => apply(ws, &site, &idea, IdeaChange::Reopen),
        IdeaCommand::Delete { site, idea } => apply(ws, &site, &idea, IdeaChange::Delete),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => fail(&e),
    }
}

fn known(ws: &Workspace, site: &str) -> Result<(), String> {
    if ws.sites.contains_key(site) {
        return Ok(());
    }
    Err(format!(
        "no project \"{site}\" ({} is missing or invalid)",
        relative_file(Collection::Sites, site)
    ))
}

/// Finds the one idea `query` means and changes it.
fn apply(ws: &Workspace, site: &str, query: &str, change: IdeaChange) -> Result<(), String> {
    known(ws, site)?;
    let file = relative_file(Collection::Ideas, site);
    let ideas = ws
        .ideas
        .get(site)
        .ok_or_else(|| format!("{file} is missing or invalid (see hangar check)"))?;
    let done = change == IdeaChange::Reopen;
    let kind = if done { "done" } else { "open" };
    let text = match find_ideas(ideas, query, done)[..] {
        [one] => one.text.clone(),
        [] => return Err(format!("{file}: no {kind} idea matches \"{query}\"")),
        ref many => {
            let lines: Vec<String> = many.iter().map(|i| format!("  {}", i.text)).collect();
            return Err(format!(
                "{file}: {} {kind} ideas match \"{query}\". Use more of the text:\n{}",
                many.len(),
                lines.join("\n")
            ));
        }
    };
    let verb = match &change {
        IdeaChange::Done(day) => format!("done {day}"),
        IdeaChange::Reopen => "open again".into(),
        IdeaChange::Edit(next) => format!("now: {}", next.trim()),
        IdeaChange::Delete => "deleted".into(),
    };
    change_idea(ws, site, &text, change).map_err(|e| e.to_string())?;
    println!("updated {file}: {text} ({verb})");
    Ok(())
}

fn list(ws: &Workspace, only: Option<&str>, all: bool) -> Result<(), String> {
    if let Some(site) = only {
        known(ws, site)?;
    }
    let mut empty = true;
    for (id, doc) in &ws.ideas {
        if only.is_some_and(|site| site != id) {
            continue;
        }
        let shown: Vec<_> = doc.ideas.iter().filter(|i| all || !i.done).collect();
        if shown.is_empty() {
            continue;
        }
        empty = false;
        println!("{id}");
        for i in shown {
            let mark = if i.done { "done" } else { "" };
            let day = i.added_at.as_deref().unwrap_or("");
            let text = i.text.replace('\n', "\n                    ");
            println!("  {mark:<4}  {day:<10}  {text}");
        }
    }
    if empty {
        println!("No {}ideas.", if all { "" } else { "open " });
    }
    Ok(())
}

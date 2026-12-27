//! `hangar seo`: SEO checks and audits.

use std::process::ExitCode;

use chrono::NaiveDate;
use clap::Subcommand;
use hangar_core::model::Tier;
use hangar_core::seo::{
    change_check, default_next_audit, find_checks, record_audit, CheckChange, CheckRef,
};
use hangar_core::store::{relative_file, Collection};
use hangar_core::Workspace;

use crate::{fail, parse_day};

#[derive(Subcommand)]
pub enum SeoCommand {
    /// List open checks and coming audits, oldest first. Without a project: only what is due, in every project.
    List { site: Option<String> },
    /// Show what Search Console data says about checks that have a `measure`. Only due ones unless you pass --all.
    Results {
        site: Option<String>,
        /// Also checks with a later date.
        #[arg(long)]
        all: bool,
        #[arg(long)]
        json: bool,
    },
    /// Mark an open check done.
    Done {
        site: String,
        /// Part of the check's text, or its date.
        check: String,
        /// Day it was done (YYYY-MM-DD). Defaults to today.
        #[arg(long, value_parser = parse_day)]
        date: Option<NaiveDate>,
    },
    /// Open a done check again.
    Reopen {
        site: String,
        /// Part of the check's text, or its date.
        check: String,
    },
    /// Move an open check to another date.
    Move {
        site: String,
        /// Part of the check's text, or its date.
        check: String,
        /// New date (YYYY-MM-DD).
        #[arg(long, value_parser = parse_day)]
        to: NaiveDate,
    },
    /// Record an audit and plan the next one.
    Audit {
        site: String,
        /// Day of the audit (YYYY-MM-DD). Defaults to today.
        #[arg(long, value_parser = parse_day)]
        date: Option<NaiveDate>,
        /// Day of the next audit (YYYY-MM-DD). Defaults to 6 months later.
        #[arg(long, value_parser = parse_day)]
        next: Option<NaiveDate>,
        /// Path of the audit report in the project's repository.
        #[arg(long)]
        doc: Option<String>,
    },
}

pub fn run(ws: &Workspace, today: NaiveDate, command: SeoCommand) -> ExitCode {
    let result = match command {
        SeoCommand::Results { site, all, json } => {
            return match site.as_deref().map_or(Ok(()), |s| known(ws, s)) {
                Ok(()) => crate::gsc::results(ws, today, site.as_deref(), all, json),
                Err(e) => fail(&e),
            };
        }
        SeoCommand::List { site } => {
            return match list(ws, today, site.as_deref()) {
                Ok(()) => ExitCode::SUCCESS,
                Err(e) => fail(&e),
            }
        }
        SeoCommand::Done { site, check, date } => {
            let change = CheckChange::Done(date.unwrap_or(today));
            apply(ws, &site, &check, change)
        }
        SeoCommand::Reopen { site, check } => apply(ws, &site, &check, CheckChange::Reopen),
        SeoCommand::Move { site, check, to } => apply(ws, &site, &check, CheckChange::Move(to)),
        SeoCommand::Audit {
            site,
            date,
            next,
            doc,
        } => {
            let date = date.unwrap_or(today);
            let next = next.unwrap_or_else(|| default_next_audit(date));
            record_audit(ws, &site, date, next, doc.as_deref())
                .map(|_| {
                    let file = relative_file(Collection::Seo, &site);
                    format!("updated {file}: audit {date}, next {next}")
                })
                .map_err(|e| e.to_string())
        }
    };
    match result {
        Ok(line) => {
            println!("{line}");
            ExitCode::SUCCESS
        }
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

/// Finds the one check `query` means and changes it.
fn apply(ws: &Workspace, site: &str, query: &str, change: CheckChange) -> Result<String, String> {
    known(ws, site)?;
    let file = relative_file(Collection::Seo, site);
    let seo = ws
        .seo
        .get(site)
        .ok_or_else(|| format!("{file} is missing or invalid (see hangar check)"))?;
    let done = change == CheckChange::Reopen;
    let kind = if done { "done" } else { "open" };
    let found = match find_checks(seo, query, done)[..] {
        [one] => CheckRef::from(one),
        [] => return Err(format!("{file}: no {kind} check matches \"{query}\"")),
        ref many => {
            let lines: Vec<String> = many
                .iter()
                .map(|c| format!("  {}  {}", c.date, c.what))
                .collect();
            return Err(format!(
                "{file}: {} {kind} checks match \"{query}\". Use more of the text, or the date:\n{}",
                many.len(),
                lines.join("\n")
            ));
        }
    };
    change_check(ws, site, &found, change).map_err(|e| e.to_string())?;
    let verb = match change {
        CheckChange::Done(day) => format!("done {day}"),
        CheckChange::Reopen => "open again".into(),
        CheckChange::Move(day) => format!("moved to {day}"),
    };
    Ok(format!("updated {file}: {} ({verb})", found.what))
}

fn list(ws: &Workspace, today: NaiveDate, only: Option<&str>) -> Result<(), String> {
    if let Some(site) = only {
        known(ws, site)?;
    }
    let today = today.format("%Y-%m-%d").to_string();
    let mut rows: Vec<(&str, &str, &str)> = Vec::new();
    for (id, seo) in &ws.seo {
        let wanted = match only {
            Some(site) => id == site,
            None => ws.sites.get(id).is_some_and(|s| s.tier() != Tier::Hold),
        };
        if !wanted {
            continue;
        }
        if let Some(day) = &seo.next_audit {
            rows.push((day, id, "SEO audit"));
        }
        for c in seo.checks.iter().filter(|c| !c.done) {
            rows.push((&c.date, id, &c.what));
        }
    }
    // YYYY-MM-DD sorts and compares as text.
    rows.retain(|r| only.is_some() || r.0 <= today.as_str());
    rows.sort();
    if rows.is_empty() {
        println!(
            "No open SEO checks{}.",
            if only.is_some() { "" } else { " due" }
        );
    }
    let width = rows.iter().map(|r| r.1.len()).max().unwrap_or(0);
    for (day, id, what) in rows {
        let due = if day <= today.as_str() { "due" } else { "" };
        println!("{due:<4} {day}  {id:<width$}  {what}");
    }
    Ok(())
}

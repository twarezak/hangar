//! `hangar`: the command line for people and agents.

mod entry;
mod gsc;
mod idea;
mod project;
mod seo;

use std::path::PathBuf;
use std::process::ExitCode;

use chrono::{Local, NaiveDate};
use clap::{Parser, Subcommand};
use hangar_core::attention::{self, CadenceStatus};
use hangar_core::model::{parse_date, Counts};
use hangar_core::next::{scheduled, whats_next, Reason};
use hangar_core::settings::Settings;
use hangar_core::store::{self, relative_file, Collection, Severity};
use hangar_core::write::{log_entry, to_canonical_string, write_atomic, LogOutcome, LogRequest};

#[derive(Parser)]
#[command(
    name = "hangar",
    version,
    about = "Keep track of your projects: Shiplog, schedule and what's next."
)]
struct Cli {
    /// Data folder (or a repository with a data/ folder). Defaults to $HANGAR_DATA, then the current folder.
    #[arg(long, global = true, env = "HANGAR_DATA")]
    data: Option<PathBuf>,
    /// Pretend today is this date (YYYY-MM-DD).
    #[arg(long, global = true, value_parser = parse_day)]
    today: Option<NaiveDate>,
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Validate every file against the schemas and the cross-file rules.
    Check,
    /// Show where to come back to now, and what is scheduled.
    Next {
        /// Also list scheduled (future) entries.
        #[arg(long)]
        scheduled: bool,
    },
    /// Create or add to the entry for a project on one day (today by default).
    Log {
        /// Project id: the file name of its card in sites/.
        site: String,
        #[arg(long, default_value_t = 0)]
        new: u32,
        #[arg(long, default_value_t = 0)]
        fix: u32,
        #[arg(long, default_value_t = 0)]
        tech: u32,
        #[arg(long, default_value_t = 0)]
        sponsored: u32,
        /// Count of any work type, as ID=N. Can be given more than once.
        #[arg(long = "count", value_name = "ID=N", value_parser = parse_count)]
        counts: Vec<(String, u32)>,
        #[arg(long)]
        note: Option<String>,
        /// Date of the work, or of the planned publication (YYYY-MM-DD).
        #[arg(long, value_parser = parse_day)]
        date: Option<NaiveDate>,
        /// Who logged it.
        #[arg(long, default_value = "claude")]
        source: String,
    },
    /// List, add, change and delete projects.
    #[command(subcommand)]
    Project(project::ProjectCommand),
    /// List, change, merge and delete Shiplog entries.
    #[command(subcommand)]
    Entry(entry::EntryCommand),
    /// Show the work types and limits from settings.json.
    Settings,
    /// Keep Search Console data and compare before and after a change.
    #[command(subcommand)]
    Gsc(gsc::GscCommand),
    /// List and update SEO checks and audits.
    #[command(subcommand)]
    Seo(seo::SeoCommand),
    /// List and write down ideas for a project.
    #[command(subcommand)]
    Idea(idea::IdeaCommand),
    /// Print everything the app shows (attention map, what's next, schedule, problems) as JSON.
    Snapshot {
        /// Weeks of history to include.
        #[arg(long, default_value_t = 26)]
        back: u32,
        /// Weeks of schedule to include.
        #[arg(long, default_value_t = 12)]
        ahead: u32,
    },
    /// Rewrite files in the canonical format (sorted keys, 2-space indent).
    Fmt {
        /// Only report files that would change; exit 1 if any.
        #[arg(long)]
        check: bool,
    },
}

pub(crate) fn fail(message: &str) -> ExitCode {
    eprintln!("hangar: {message}");
    ExitCode::FAILURE
}

pub(crate) fn parse_day(s: &str) -> Result<NaiveDate, String> {
    parse_date(s).ok_or_else(|| format!("\"{s}\" is not a date, use YYYY-MM-DD"))
}

fn main() -> ExitCode {
    let cli = Cli::parse();
    let dir = cli.data.clone().unwrap_or_else(|| PathBuf::from("."));
    let today = cli.today.unwrap_or_else(|| Local::now().date_naive());
    let ws = match store::load(&dir) {
        Ok(ws) => ws,
        Err(e) => {
            eprintln!("hangar: {e}");
            return ExitCode::from(2);
        }
    };

    match cli.command {
        Command::Check => {
            let errors = ws
                .problems
                .iter()
                .filter(|p| p.severity == Severity::Error)
                .count();
            for p in &ws.problems {
                println!("{p}");
            }
            println!(
                "{} projects, {} entries, {} history, {} seo, {} ideas; {} errors, {} warnings",
                ws.sites.len(),
                ws.entries.len(),
                ws.history.len(),
                ws.seo.len(),
                ws.ideas.values().map(|i| i.ideas.len()).sum::<usize>(),
                errors,
                ws.problems.len() - errors
            );
            if errors > 0 {
                ExitCode::FAILURE
            } else {
                ExitCode::SUCCESS
            }
        }
        Command::Next {
            scheduled: show_scheduled,
        } => {
            let map = attention::build(&ws, today, 26, 12);
            let items = whats_next(&ws, &map, today);
            if items.is_empty() {
                println!("Nothing overdue. Every project is on its cadence.");
            }
            let width = items.iter().map(|i| i.name.len()).max().unwrap_or(0);
            for i in &items {
                let tag = match i.reason {
                    Reason::Overdue => "overdue",
                    Reason::Seo => "seo",
                    Reason::Never => "never",
                    Reason::DueSoon => "due soon",
                    Reason::Light => "light",
                };
                println!(
                    "{:<9} {:<width$}  {:<6}  {}",
                    tag,
                    i.name,
                    i.tier.as_str(),
                    i.detail
                );
            }
            gsc::print_falls(&ws, width);
            let heavy: Vec<_> = map
                .tracks
                .iter()
                .filter(|t| t.balance == attention::Balance::Heavy)
                .collect();
            if !heavy.is_empty() {
                println!();
                for t in heavy {
                    println!(
                        "heavy     {:<width$}  {:<6}  {:.0}% of the last {} weeks' work, a {} project would get about {:.0}%",
                        t.name,
                        t.tier.as_str(),
                        t.share * 100.0,
                        attention::SHARE_WEEKS,
                        t.tier.as_str(),
                        t.expected_share * 100.0
                    );
                }
            }
            let planned_ok = map
                .tracks
                .iter()
                .filter(|t| t.status == CadenceStatus::Planned)
                .count();
            if planned_ok > 0 {
                println!("\n{planned_ok} project(s) would be due but already have new content scheduled.");
            }
            if show_scheduled {
                println!("\nScheduled:");
                for s in scheduled(&ws, today) {
                    println!(
                        "  {}  {:<width$}  {}  {}",
                        s.date,
                        s.site,
                        symbols(&s.counts),
                        s.note.unwrap_or_default()
                    );
                }
            }
            ExitCode::SUCCESS
        }
        Command::Log {
            site,
            new,
            fix,
            tech,
            sponsored,
            counts,
            note,
            date,
            source,
        } => {
            let mut all: Counts = [
                ("new", new),
                ("fix", fix),
                ("tech", tech),
                ("sponsored", sponsored),
            ]
            .into_iter()
            .collect();
            all.add(&counts.iter().map(|(id, n)| (id.as_str(), *n)).collect());
            let req = LogRequest {
                site,
                date: date.unwrap_or(today),
                counts: all,
                note,
                source,
                now_ms: Local::now().timestamp_millis(),
            };
            match log_entry(&ws, &req) {
                Ok(out) => {
                    let verb = match out {
                        LogOutcome::Created(_) => "created",
                        LogOutcome::Updated(_) => "updated",
                    };
                    println!("{verb} {}", relative_file(Collection::Entries, out.id()));
                    ExitCode::SUCCESS
                }
                Err(e) => {
                    eprintln!("hangar: {e}");
                    ExitCode::FAILURE
                }
            }
        }
        Command::Project(command) => project::run(&ws, command),
        Command::Entry(command) => entry::run(&ws, command),
        Command::Settings => {
            print_settings(&ws.settings);
            ExitCode::SUCCESS
        }
        Command::Gsc(command) => gsc::run(&ws, today, command),
        Command::Seo(command) => seo::run(&ws, today, command),
        Command::Idea(command) => idea::run(&ws, today, command),
        Command::Snapshot { back, ahead } => {
            let snap = hangar_core::snapshot::snapshot(&ws, today, back, ahead);
            match serde_json::to_string_pretty(&snap) {
                Ok(json) => {
                    println!("{json}");
                    ExitCode::SUCCESS
                }
                Err(e) => {
                    eprintln!("hangar: {e}");
                    ExitCode::FAILURE
                }
            }
        }
        Command::Fmt { check } => {
            let mut changed = 0;
            let mut groups = vec![vec![ws.root.join(hangar_core::settings::FILE)]];
            for collection in Collection::ALL {
                let Ok(read) = std::fs::read_dir(ws.root.join(collection.dir_name())) else {
                    continue;
                };
                let mut files: Vec<_> = read
                    .filter_map(Result::ok)
                    .map(|e| e.path())
                    .filter(|p| p.extension().is_some_and(|x| x == "json"))
                    .collect();
                files.sort();
                groups.push(files);
            }
            for files in groups {
                for path in files {
                    let Ok(text) = std::fs::read_to_string(&path) else {
                        continue;
                    };
                    let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) else {
                        continue; // `hangar check` reports it
                    };
                    let canonical = to_canonical_string(&value);
                    if canonical != text {
                        changed += 1;
                        let rel = path
                            .strip_prefix(&ws.root)
                            .unwrap_or(&path)
                            .display()
                            .to_string();
                        if check {
                            println!("would reformat {rel}");
                        } else if let Err(e) = write_atomic(&path, &canonical) {
                            eprintln!("hangar: cannot write {rel}: {e}");
                            return ExitCode::FAILURE;
                        } else {
                            println!("reformatted {rel}");
                        }
                    }
                }
            }
            if check && changed > 0 {
                ExitCode::FAILURE
            } else {
                ExitCode::SUCCESS
            }
        }
    }
}

const SYMBOLS: [(&str, &str); 4] = [
    ("new", "⭐"),
    ("fix", "❇️"),
    ("tech", "🔷"),
    ("sponsored", "🤑"),
];

/// The built-in types as symbols, the others as `id×n`.
pub(crate) fn symbols(c: &Counts) -> String {
    let mut out: String = SYMBOLS
        .iter()
        .map(|(id, sym)| sym.repeat(c.get(id).min(5) as usize))
        .collect();
    for (id, n) in c.iter() {
        if !SYMBOLS.iter().any(|(known, _)| *known == id) {
            if !out.is_empty() {
                out.push(' ');
            }
            out.push_str(&format!("{id}×{n}"));
        }
    }
    out
}

fn parse_count(text: &str) -> Result<(String, u32), String> {
    let wrong = || format!("\"{text}\" is not a count like research=1");
    let (id, n) = text.split_once('=').ok_or_else(wrong)?;
    Ok((
        id.trim().to_string(),
        n.trim().parse().map_err(|_| wrong())?,
    ))
}

fn print_settings(s: &Settings) {
    println!("Work types:");
    for k in &s.kinds {
        let mut about = vec![k.color.as_str()];
        if k.cadence {
            about.push("counts as new content");
        }
        if k.hidden {
            about.push("hidden");
        }
        println!("  {:<12} {} ({})", k.id, k.name, about.join(", "));
    }
    let l = &s.limits;
    println!("Limits:");
    println!("  quietWeeks    {}", l.quiet_weeks);
    println!("  dueSoonDays   {}", l.due_soon_days);
    println!("  heavyRatio    {}", l.heavy_ratio);
    println!("  heavyMinUnits {}", l.heavy_min_units);
    println!("  lightRatio    {}", l.light_ratio);
}

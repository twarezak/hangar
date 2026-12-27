//! `hangar gsc` and `hangar seo results`: Search Console data.

use std::path::PathBuf;
use std::process::ExitCode;

use chrono::NaiveDate;
use clap::Subcommand;
use hangar_core::model::Measure;
use hangar_core::store::Workspace;
use hangar_gsc::measure::{Outcome, Period, Site};
use hangar_gsc::sync::{self, Access};
use hangar_gsc::traffic::{self, Moved, Totals};
use hangar_gsc::{db, results, schedule, Config, Error};

use crate::{fail, parse_day};

#[derive(Subcommand)]
pub enum GscCommand {
    /// Download the days the archive does not have yet. Run it once a day.
    Fetch {
        /// Only this project or property.
        site: Option<String>,
    },
    /// Show which websites the Google key can read.
    Access,
    /// Download every day at a time (HH:MM), or `off`. Without a time: show when.
    Schedule { time: Option<String> },
    /// Show what the archive holds.
    Status,
    /// Clicks of the last 28 days. With a project also what moved in it.
    Traffic {
        site: Option<String>,
        #[arg(long)]
        json: bool,
    },
    /// Copy the archive to a new file, safely also during a fetch.
    Backup { file: PathBuf },
    /// Compare any page or query before and after a change.
    Compare {
        site: String,
        /// Day the change went live (YYYY-MM-DD).
        #[arg(long, value_parser = parse_day)]
        since: NaiveDate,
        /// Path of a page, `*` at the end for all that start with it. Repeatable.
        #[arg(long)]
        page: Vec<String>,
        /// Exact query, `*` at the end for all that start with it. Repeatable.
        #[arg(long)]
        query: Vec<String>,
        /// Country as three letters, for example deu.
        #[arg(long)]
        country: Option<String>,
        #[arg(long = "type", value_parser = ["web", "image"])]
        kind: Option<String>,
        /// Judge the click rate, for a changed title or description.
        #[arg(long)]
        ctr: bool,
        /// Compare with the same weeks a year earlier, for seasonal content.
        #[arg(long)]
        year: bool,
    },
}

type Run = Result<ExitCode, Error>;

fn finish(result: Run) -> ExitCode {
    result.unwrap_or_else(|e| fail(&e.0))
}

fn archive(config: &Config) -> Result<rusqlite::Connection, Error> {
    db::open(&config.database)?.ok_or_else(|| {
        Error(format!(
            "no Search Console archive at {}, run `hangar gsc fetch` first",
            config.database.display()
        ))
    })
}

pub fn run(ws: &Workspace, today: NaiveDate, command: GscCommand) -> ExitCode {
    finish(Config::load().and_then(|config| match command {
        GscCommand::Fetch { site } => fetch(ws, today, &config, site.as_deref()),
        GscCommand::Access => print_access(ws, &config),
        GscCommand::Schedule { time } => set_schedule(ws, time.as_deref()),
        GscCommand::Status => status(&config),
        GscCommand::Traffic { site, json } => traffic(ws, &config, site.as_deref(), json),
        GscCommand::Backup { file } => {
            db::backup(&archive(&config)?, &file)?;
            println!("created {}", file.display());
            Ok(ExitCode::SUCCESS)
        }
        GscCommand::Compare {
            site,
            since,
            page,
            query,
            country,
            kind,
            ctr,
            year,
        } => {
            let measure = Measure {
                since: Some(since.to_string()),
                pages: page,
                queries: query,
                country,
                kind,
                metric: ctr.then(|| "ctr".into()),
                compare: year.then(|| "year".into()),
                ..Measure::default()
            };
            let db = archive(&config)?;
            print_outcome(
                &Site::open(&db, &site, results::property(ws, &site))?.evaluate(&measure)?,
            );
            Ok(ExitCode::SUCCESS)
        }
    }))
}

fn fetch(ws: &Workspace, today: NaiveDate, config: &Config, only: Option<&str>) -> Run {
    let run = sync::sync(config, Some(ws), today, only, &mut |_, _| {})?;
    println!(
        "{}: {} properties, {} new batches, {} pages inspected, data up to {}",
        run.at,
        run.properties,
        run.batches,
        run.inspected,
        results::newest(&archive(config)?)?
            .as_deref()
            .unwrap_or("-")
    );
    for e in &run.errors {
        eprintln!("hangar: {e}");
    }
    Ok(if run.errors.is_empty() {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    })
}

fn print_access(ws: &Workspace, config: &Config) -> Run {
    let google = sync::google(config)?;
    println!("Add {} as a user of each property.", google.email());
    for a in sync::access(&google, ws)? {
        let (state, property) = (a.access, a.property.as_deref().unwrap_or("no property"));
        let text = match state {
            Access::Ready => "ready",
            Access::Denied => "no access",
            Access::Unknown => "not found",
        };
        println!("{text:<10} {:<32} {property}", a.site);
    }
    Ok(ExitCode::SUCCESS)
}

fn set_schedule(ws: &Workspace, time: Option<&str>) -> Run {
    if let Some(time) = time {
        let program = std::env::current_exe().map_err(|e| Error(e.to_string()))?;
        let data = ws.root.canonicalize().map_err(|e| Error(e.to_string()))?;
        let command = [
            &*program.to_string_lossy(),
            "--data",
            &*data.to_string_lossy(),
            "gsc",
            "fetch",
        ];
        schedule::set((time != "off").then_some(time), &command.map(String::from))?;
    }
    let now = schedule::read()?;
    match (now.supported, now.time) {
        (_, Some(time)) => println!("Every day at {time}."),
        (true, None) => println!("No daily download."),
        (false, None) => {
            println!("Hangar cannot schedule on this system, use cron or a systemd timer.")
        }
    }
    Ok(ExitCode::SUCCESS)
}

fn status(config: &Config) -> Run {
    let db = archive(config)?;
    let size = std::fs::metadata(&config.database).map_or(0, |m| m.len());
    println!("{} ({} MB)", config.database.display(), size / 1_000_000);
    let mut statement = db.prepare(
        "SELECT domain, min(date), max(date), sum(clicks), sum(impressions) FROM site_day
         JOIN site ON site.id = site_day.site WHERE type = 'web' GROUP BY site.id ORDER BY 4 DESC",
    )?;
    let rows = statement.query_map([], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, i64>(3)?,
            r.get::<_, i64>(4)?,
        ))
    })?;
    for row in rows {
        let (domain, first, last, clicks, impressions) = row?;
        println!(
            "{domain:<32} {first} to {last} {clicks:>10} clicks {impressions:>12} impressions"
        );
    }
    Ok(ExitCode::SUCCESS)
}

pub fn results(
    ws: &Workspace,
    today: NaiveDate,
    only: Option<&str>,
    all: bool,
    json: bool,
) -> ExitCode {
    finish((|| {
        let db = archive(&Config::load()?)?;
        let found = results::results(&db, ws, today, only, all)?;
        if json {
            println!(
                "{}",
                serde_json::to_string_pretty(&found).map_err(|e| Error(e.to_string()))?
            );
            return Ok(ExitCode::SUCCESS);
        }
        if found.checks.is_empty() {
            println!(
                "No open SEO checks with a measure{}.",
                if all { "" } else { " due" }
            );
        }
        for c in &found.checks {
            println!("{}  {}  {}", c.date, c.site, c.what);
            c.outcomes.iter().for_each(print_outcome);
            if let Some(e) = &c.error {
                println!("  ! {e}");
            }
            println!();
        }
        println!(
            "Search Console data up to {}.",
            found.newest.as_deref().unwrap_or("-")
        );
        Ok(ExitCode::SUCCESS)
    })())
}

fn print_outcome(o: &Outcome) {
    println!("  {}: {} ({})", o.text, o.subject, o.detail);
    let line =
        |name: &str, p: &Period| {
            let position = p.position.map_or_else(|| "-".into(), |p| format!("{p:.1}"));
            println!(
            "    {name:<6} {} to {}  {} clicks, {} impressions, CTR {:.2}%, position {position}",
            p.first, p.last, p.clicks, p.impressions, p.ctr * 100.0
        );
        };
    if let (Some(before), Some(after)) = (&o.before, &o.after) {
        line("before", before);
        line("after", after);
    }
    for i in &o.index {
        let state = i
            .state
            .as_deref()
            .unwrap_or("not asked yet, `hangar gsc fetch` does it once the check is due");
        let crawl = i
            .last_crawl
            .as_ref()
            .map_or_else(String::new, |d| format!(", last crawl {d}"));
        println!("    index  {}: {state}{crawl}", i.page);
    }
}

fn change(now: &Totals, then: Option<&Totals>) -> String {
    match then {
        Some(t) if t.clicks > 0 => {
            format!(
                "{:+.0}%",
                (now.clicks as f64 / t.clicks as f64 - 1.0) * 100.0
            )
        }
        _ => "-".into(),
    }
}

fn traffic(ws: &Workspace, config: &Config, only: Option<&str>, json: bool) -> Run {
    let db = archive(config)?;
    let mut all = traffic::overview(&db, ws)?;
    if let Some(site) = only {
        all.retain(|id, _| id == site);
    }
    let detail = only.map(|s| traffic::detail(&db, ws, s)).transpose()?;
    if json {
        let value = serde_json::json!({ "projects": all, "detail": detail });
        let text = serde_json::to_string_pretty(&value).map_err(|e| Error(e.to_string()))?;
        println!("{text}");
        return Ok(ExitCode::SUCCESS);
    }
    let mut rows: Vec<_> = all.iter().collect();
    rows.sort_by_key(|(_, t)| std::cmp::Reverse(t.last.clicks));
    println!(
        "{:<32} {:>9} {:>8} {:>8}",
        "clicks in 28 days", "", "before", "year ago"
    );
    for (id, t) in rows {
        println!(
            "{id:<32} {:>9} {:>8} {:>8}",
            t.last.clicks,
            change(&t.last, t.before.as_ref()),
            change(&t.last, t.year_ago.as_ref())
        );
    }
    if let Some(d) = detail {
        let list = |title: &str, rows: &[Moved]| {
            if !rows.is_empty() {
                println!("\n{title}");
            }
            for m in rows {
                let position = m.last.position.map_or("-".into(), |p| format!("{p:.1}"));
                println!(
                    "  {:>7} -> {:<7} position {position:<5} {}",
                    m.before.clicks, m.last.clicks, m.name
                );
            }
        };
        list("Pages that gained", &d.pages.up);
        list("Pages that lost", &d.pages.down);
        list("Queries that gained", &d.queries.up);
        list("Queries that lost", &d.queries.down);
        list("Close to page one", &d.near);
    }
    Ok(ExitCode::SUCCESS)
}

/// Projects whose clicks fell, for `hangar next`. Without an archive there is nothing to add.
pub fn print_falls(ws: &Workspace, width: usize) {
    let read = || -> Result<(), Error> {
        let Some(db) = db::open(&Config::load()?.database)? else {
            return Ok(());
        };
        let all = traffic::overview(&db, ws)?;
        for id in traffic::falls(&all, ws) {
            let (Some(t), Some(site)) = (all.get(&id), ws.sites.get(&id)) else {
                continue;
            };
            let before = t.before.unwrap_or_default();
            let year = t
                .year_ago
                .map_or_else(String::new, |y| format!(", {} a year earlier", y.clicks));
            println!(
                "{:<9} {:<width$}  {:<6}  {} clicks in 28 days, {} in the 28 before{year}",
                "fell",
                site.name,
                site.tier().as_str(),
                t.last.clicks,
                before.clicks
            );
        }
        Ok(())
    };
    if let Err(e) = read() {
        eprintln!("hangar: {e}");
    }
}

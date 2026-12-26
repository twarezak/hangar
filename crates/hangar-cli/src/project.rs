//! `hangar project`: list, add, change and delete projects.

use std::process::ExitCode;

use clap::{Args, Subcommand};
use hangar_core::model::Tier;
use hangar_core::site::{create_site, delete_site, edit_site, project_files, Card};
use hangar_core::store::{relative_file, Collection};
use hangar_core::Workspace;

use crate::fail;

#[derive(Subcommand)]
pub enum ProjectCommand {
    /// List projects with their ids, in planning order.
    List,
    /// Add a project card.
    Add {
        /// Project id: the file name of its card, for example example.com.
        id: String,
        #[command(flatten)]
        fields: Fields,
    },
    /// Change a project card. Only the fields you give are changed; an empty text removes a field.
    Edit {
        id: String,
        #[command(flatten)]
        fields: Fields,
    },
    /// Delete a project with its entries, history, SEO and ideas. Without --yes it only lists the files.
    Delete {
        id: String,
        /// Delete the files.
        #[arg(long)]
        yes: bool,
    },
}

#[derive(Args)]
pub struct Fields {
    /// Name shown in the app. A new project uses its id if you give none.
    #[arg(long)]
    name: Option<String>,
    /// Weeks between new content; 0 means no cadence. 4 for a new project.
    #[arg(long)]
    cadence: Option<f64>,
    /// core, growth, new, maint or hold. maint for a new project.
    #[arg(long, value_parser = parse_tier)]
    tier: Option<Tier>,
    /// site, app or tool. site for a new project.
    #[arg(long, value_parser = ["site", "app", "tool"])]
    kind: Option<String>,
    #[arg(long)]
    note: Option<String>,
    #[arg(long)]
    url: Option<String>,
    /// owner/name or a full address.
    #[arg(long)]
    github: Option<String>,
    /// Local path of the repository.
    #[arg(long)]
    repo: Option<String>,
    #[arg(long)]
    stack: Option<String>,
    #[arg(long)]
    hosting: Option<String>,
}

fn parse_tier(s: &str) -> Result<Tier, String> {
    Tier::ALL
        .into_iter()
        .find(|t| t.as_str() == s)
        .ok_or_else(|| "use core, growth, new, maint or hold".into())
}

impl Fields {
    fn over(self, card: Card) -> Card {
        Card {
            name: self.name.unwrap_or(card.name),
            cadence: self.cadence.unwrap_or(card.cadence),
            tier: self.tier.unwrap_or(card.tier),
            kind: self.kind.unwrap_or(card.kind),
            note: self.note.unwrap_or(card.note),
            url: self.url.unwrap_or(card.url),
            github: self.github.unwrap_or(card.github),
            repo: self.repo.unwrap_or(card.repo),
            stack: self.stack.unwrap_or(card.stack),
            hosting: self.hosting.unwrap_or(card.hosting),
        }
    }
}

pub fn run(ws: &Workspace, command: ProjectCommand) -> ExitCode {
    let file = |id: &str| relative_file(Collection::Sites, id);
    let result = match command {
        ProjectCommand::List => Ok(list(ws)),
        ProjectCommand::Add { id, fields } => create_site(ws, &id, &fields.over(Card::new(&id)))
            .map(|()| format!("created {}", file(&id))),
        ProjectCommand::Edit { id, fields } => Card::of(ws, &id)
            .and_then(|card| edit_site(ws, &id, &fields.over(card), None))
            .map(|()| format!("updated {}", file(&id))),
        ProjectCommand::Delete { id, yes: true } => delete_site(ws, &id, None).map(|removed| {
            let lines: Vec<String> = removed.iter().map(|f| format!("removed {f}")).collect();
            lines.join("\n")
        }),
        ProjectCommand::Delete { id, yes: false } => project_files(ws, &id).map(|files| {
            let mut lines: Vec<String> = files
                .iter()
                .map(|(collection, name)| {
                    format!("would remove {}", relative_file(*collection, name))
                })
                .collect();
            lines.push("Nothing was deleted. Add --yes to delete these files.".into());
            lines.join("\n")
        }),
    };
    match result {
        Ok(text) => {
            println!("{text}");
            ExitCode::SUCCESS
        }
        Err(e) => fail(&e.to_string()),
    }
}

fn list(ws: &Workspace) -> String {
    if ws.sites.is_empty() {
        return "No projects yet.".into();
    }
    let mut rows: Vec<_> = ws.sites.iter().collect();
    rows.sort_by_key(|(id, s)| (s.tier(), id.to_string()));
    let lines: Vec<String> = rows
        .iter()
        .map(|(id, s)| {
            let cadence = if s.cadence > 0.0 {
                format!("every {} wk", s.cadence)
            } else {
                "no cadence".into()
            };
            let name = if s.name == **id { "" } else { &s.name };
            format!("{:<6}  {cadence:<11}  {id}  {name}", s.tier().as_str())
                .trim_end()
                .to_string()
        })
        .collect();
    lines.join("\n")
}

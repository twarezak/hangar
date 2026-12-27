# Hangar

A desktop app for people with too many side projects. It shows what you did in each one, what is planned, and which one to go back to now.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/map-light.png">
  <img src="docs/screenshots/map-dark.png" alt="The Map view: a row for each project and a column for each week, coloured by type of work, with a line at today and scheduled work to the right of it">
</picture>

Each website, app or tool gets a card (what it is, where it lives, what it runs on, how often it should get new content) and a **Shiplog**, a record of what was done and when, including planned work. Hangar compares the two and tells you which projects are late and which take more than their share of your time.

Everything is stored as plain JSON files in a folder you own, so an AI agent can log its work there by editing a file or running a command, and you see it in the app as it lands.

Status: early. macOS first, Linux and Windows later. There is no download yet, so you [build it from source](#install). Built mainly for my own needs, shared in case it helps someone else.

## What you see

The screenshots show invented projects.

### Up next

The working list. The project to go back to first is at the top, followed by every other project that needs something, with the reasons spelled out. You can tick off or move SEO checks, record audits and log work right there. With a [Search Console archive](docs/search-console.md), a check also shows whether the change helped.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/up-next-light.png">
  <img src="docs/screenshots/up-next-dark.png" alt="The Up next view: one project at the top, then projects with late new content and SEO checks to do">
</picture>

### Projects

Every project by tier, from core to on hold, with what was done last, what is scheduled and how many ideas are waiting. The app opens here unless you choose another view in the settings.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/projects-light.png">
  <img src="docs/screenshots/projects-dark.png" alt="The Projects view: cards grouped into core, growth, new, maintenance and on hold">
</picture>

### One project

Click a project anywhere to see all of it: its details and links, its weeks and the full Shiplog, with tabs for scheduled work, ideas and SEO. Edit the details, entries and ideas there, or delete the project.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/project-light.png">
  <img src="docs/screenshots/project-dark.png" alt="A project page: details, a strip of weeks, the scheduled entries and the Shiplog">
</picture>

### Schedule and Map

**Schedule** lists every planned publication by week. Switch it to **Done** to see past work in all projects, newest first. Pick one or more work types to list only those.

**Map**, at the top of this page, shows projects as rows and ISO weeks as columns. The bars on the right compare how much of your recent work each project got with what its tier should get.

### Your year

The first start greets you with a dial of a sample year. Once you choose your data folder it shows your own last 52 weeks. Click HANGAR to see it again.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/welcome-light.png">
  <img src="docs/screenshots/welcome-dark.png" alt="The welcome screen: a dial with the last 52 weeks of work, coloured by type">
</picture>

## Install

You need Rust and Node.

```sh
git clone https://github.com/twarezak/hangar.git
cd hangar/app
npm install
npm run tauri build    # build Hangar.app
npm run tauri dev      # or run it without building
```

On first start, choose your data folder. The theme follows your system. The settings (⌘,) change it, along with the work types and their colours, the limits for judging a project, and the view the app opens on.

## Your data

One record is one file, ideally in a git repository:

```json
{
  "date": "2026-12-17",
  "new": 1,
  "note": "Rye bread recipe",
  "site": "bakery.example"
}
```

You or an AI agent can edit the files by hand, with or without the app. Hangar watches the folder, points out what changed outside it, and names any file it can't read. It shows the git state of the folder but never commits, pulls or pushes.

The format is described in [docs/data-format.md](docs/data-format.md). Copy that page into your data folder's `README.md` so that agents know the rules. Example data lives in [`fixtures/data`](fixtures/data).

## Command line

The `hangar` command reads and writes the same files. To install it, run this in the repository:

```sh
cargo install --path crates/hangar-cli
```

Point it at your data with `--data` or `$HANGAR_DATA`: the data folder itself, or a repository with a `data/` folder. Without either, it uses the current folder.

```sh
hangar next                                    # what to come back to
hangar next --scheduled                        # and what is planned
hangar log bakery.example --new 1 --note "Rye bread recipe"
hangar log bakery.example --new 1 --note "Winter bread guide" --date 2027-01-05
hangar check                                   # validate every file
```

<details>
<summary>More commands: projects, entries, SEO, ideas</summary>

```sh
hangar project list                            # projects with their ids
hangar project add new.example --cadence 2 --tier growth
hangar project edit new.example --note "Started in May"
hangar project delete new.example              # lists the files; --yes deletes them

hangar entry list bakery.example               # entries with their ids
hangar entry edit <id> --date 2027-01-09
hangar entry merge bakery.example 2026-12-12   # one entry out of several on one day
hangar entry delete <id>

hangar seo list                                # SEO checks and audits that are due
hangar seo done bakery.example "refreshed recipes"
hangar seo move bakery.example 2026-12-10 --to 2027-01-20
hangar seo audit bakery.example --doc docs/seo-audit.md

hangar seo results                             # what Search Console says about due checks
hangar gsc fetch                               # update the Search Console archive

hangar idea list                               # open ideas in every project
hangar idea add bakery.example "Bread name generator"
hangar idea done bakery.example "name generator"

hangar settings                                # work types and limits
hangar fmt --check                             # files not in the canonical format
```

</details>

`hangar help <command>` lists the options. To try it on the example data without installing, run `cargo run -p hangar -- --data fixtures next`.

## Keyboard

| Key | What it does |
|---|---|
| ⌘1 to ⌘4 | Projects, Up next, Schedule, Map |
| ⌘K | Jump anywhere, search notes and ideas, change the theme |
| ⌘F | Filter projects |
| ⌘N | Add a project |
| ⌘, | Settings |
| ⌘[ and ⌘] | Back and forward, also on the side buttons of a mouse |
| Arrow keys | Move between projects, and across weeks in Map |
| Enter | Open the project |
| L | Log work in Projects, Up next or Map |
| Esc | Close what is open |

## Development

```sh
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
cd app && npm run typecheck
```

To work on the UI in a browser with the example data: `cd app && npm run mock && npm run dev`.

After a change to the UI, `scripts/screenshots.sh` takes the screenshots on this page again. It needs Python 3 and [agent-browser](https://github.com/vercel-labs/agent-browser).

Architecture decisions are in [docs/decisions.md](docs/decisions.md). The functional spec is [docs/spec.md](docs/spec.md).

## License

MIT

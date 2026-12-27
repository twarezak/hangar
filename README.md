# Hangar

A desktop app for keeping track of all your own projects: websites, apps and tools. Each project gets a card with the essentials (what it is, where it lives, what it runs on, how often it gets new content) and a **Shiplog**, a record of what was done and when, including planned work.

The first start greets you with a dial of the last 52 weeks of work. Click HANGAR to see it again. From then on the app opens on **Projects** (the settings can change that): every project by tier, with what was done last and what is scheduled. **Up next** is the working list: the project to go back to first, then every other project that needs something, with the reasons spelled out. You can tick off or move SEO checks, record audits and log work right there. Two more views show the rest:

- **Schedule** lists every planned publication by week. Switch it to **Done** to see past work in all projects, newest first. Pick one or more work types to list only those.
- **Map** shows projects as rows and ISO weeks as columns, with a line at today. It also shows how much of your recent work each project got, compared with what its tier should get.

Click a project anywhere to see all of it at full width, with its weeks, SEO checks, schedule and full Shiplog.

Your data stays in plain JSON files, one file per record, ideally in a git repository. You or an AI agent can edit them by hand, with or without the app. Hangar watches the folder and shows changes as they land. It never commits, pulls or pushes on its own.

Status: early. macOS first, Linux and Windows later. Built mainly for my own needs, shared in case it helps someone else.

## Data

See [docs/data-format.md](docs/data-format.md). Example data lives in [`fixtures/data`](fixtures/data).

## Command line

```sh
cargo run -p hangar -- --data fixtures check        # validate every file
cargo run -p hangar -- --data fixtures next         # what to come back to
cargo run -p hangar -- --data fixtures next --scheduled
cargo run -p hangar -- --data fixtures log example.com --new 1 --note "New page"
cargo run -p hangar -- --data fixtures project list # projects with their ids
cargo run -p hangar -- --data fixtures project add new.example --cadence 2 --tier growth
cargo run -p hangar -- --data fixtures project edit new.example --note "Started in May"
cargo run -p hangar -- --data fixtures project delete new.example  # lists the files; --yes deletes them
cargo run -p hangar -- --data fixtures entry list bakery.example   # entries with their ids
cargo run -p hangar -- --data fixtures entry edit <id> --date 2027-01-09
cargo run -p hangar -- --data fixtures entry merge example.com 2026-12-12
cargo run -p hangar -- --data fixtures entry delete <id>
cargo run -p hangar -- --data fixtures seo list     # SEO checks and audits that are due
cargo run -p hangar -- --data fixtures seo done bakery.example "refreshed recipes"
cargo run -p hangar -- --data fixtures seo move bakery.example 2026-12-10 --to 2027-01-20
cargo run -p hangar -- --data fixtures seo audit bakery.example --doc docs/seo-audit.md
cargo run -p hangar -- --data fixtures idea list    # open ideas in every project
cargo run -p hangar -- --data fixtures idea add bakery.example "Bread name generator"
cargo run -p hangar -- --data fixtures idea done bakery.example "name generator"
cargo run -p hangar -- --data fixtures fmt --check  # files not in the canonical format
```

`--data` also reads `$HANGAR_DATA`. It accepts the data folder or a repository with a `data/` folder.

## App

Needs Rust and Node.

```sh
cd app
npm install
npm run tauri dev      # run
npm run tauri build    # build Hangar.app
```

On first start, choose your data folder. The theme follows your system; the settings (⌘,) and ⌘K change it. The settings also hold the work types with their names and colours, the limits for judging a project, and the view the app opens on. Keyboard: ⌘1 to ⌘4 switch views, ⌘K jumps anywhere and searches notes, ⌘F filters, ⌘N adds a project, Esc closes what is open. ⌘[ and ⌘], or the side buttons of a mouse, go back and forward. In Projects, the arrow keys move between projects, Enter opens one and L logs work. In Up next, the up and down arrows move between projects, Enter opens one and L logs work. In the map, the arrow keys move across weeks and projects.

## Development

```sh
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
cd app && npm run typecheck
```

To work on the UI in a browser with the example data: `cd app && npm run mock && npm run dev`.

Architecture decisions are in [docs/decisions.md](docs/decisions.md). The functional spec is [docs/spec.md](docs/spec.md).

## License

MIT

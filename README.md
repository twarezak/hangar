# Hangar

A desktop app for keeping track of all your own projects: websites, apps and tools. Each project gets a card with the essentials (what it is, where it lives, what it runs on, how often it gets new content) and a **Shiplog**, a record of what was done and when, including planned work.

The home screen is an attention map. Projects are rows, ISO weeks are columns, and a line marks today. Past work sits to the left of it, scheduled publications to the right. For each project you can see:

- whether new content is late for its cadence,
- how much of your recent work it got, compared with what its tier should get,
- what is already scheduled.

Next to the map, "Up next" lists the projects to come back to first, and "Scheduled" lists every planned publication by week.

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
cargo run -p hangar -- --data fixtures entry list bakery.example   # entries with their ids
cargo run -p hangar -- --data fixtures entry edit <id> --date 2027-01-09
cargo run -p hangar -- --data fixtures entry merge example.com 2026-12-12
cargo run -p hangar -- --data fixtures entry delete <id>
cargo run -p hangar -- --data fixtures seo list     # SEO checks and audits that are due
cargo run -p hangar -- --data fixtures seo done bakery.example "refreshed recipes"
cargo run -p hangar -- --data fixtures seo move bakery.example 2026-12-10 --to 2027-01-20
cargo run -p hangar -- --data fixtures seo audit bakery.example --doc docs/seo-audit.md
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

On first start, choose your data folder. Keyboard: arrow keys move across weeks and projects, Enter opens a project at that week, L logs work, ⌘K jumps anywhere and searches notes, ⌘F filters, Esc goes back.

## Development

```sh
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
cd app && npm run typecheck
```

To work on the UI in a browser with the example data: `cd app && npm run mock && npm run dev`.

Architecture decisions are in [docs/decisions.md](docs/decisions.md). The functional spec is [docs/spec.md](docs/spec.md).

## License

MIT

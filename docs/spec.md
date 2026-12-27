# Hangar: functional spec

Status: written on 2026-12-19, partly implemented. The core, the CLI and the first version of the app exist, and the app can add projects and edit their cards, log work, edit, move, merge and delete entries, close or move SEO checks and record audits. The remaining editing features and milestone 5 are still planned.

## What Hangar is

Hangar is a desktop app for keeping track of all your own projects: websites, apps and tools. For each project it keeps the essentials (what it is, where it lives, what it runs on, how often it gets new content) and a **Shiplog**, a record of what was done and when, including planned work. From both it builds a "What's next" view: which project you should come back to now.

The project is open source, but it is built first of all for its author's needs: one person, a few dozen projects, work done by hand and with AI agents.

Inspiration: [OpenBoard](https://igorsyrbu.github.io/openboard/) (local, native, ⌘K, agent access through a CLI and MCP). The difference: OpenBoard keeps its data in SQLite, while Hangar keeps it in JSON files that you can change with a plain text edit and version in git.

## Core rule: easy to edit by AI agents

1. **The source of truth is a folder of JSON files**, ideally a git repository. One record is one file, formatted the same way every time (2-space indent, fixed key order), so diffs stay small and parallel work from several places rarely conflicts.
2. **Agents don't need the app.** They work as with any repo: `git pull --rebase`, edit files, validate, commit and push. The app must never require anything an agent can't do with a text editor.
3. **The app watches the folder** and shows changes made by an agent or by git right away. The only database is the optional [Search Console archive](search-console.md), kept outside the folder. Any cache (a search index, for example) can be deleted at any time and rebuilt from the files.
4. **The app writes the same format** agents do and keeps fields it doesn't know.
5. **One validation for everyone**: JSON Schema files in the repo, used by the app, the CLI and agents. The data folder has a `README.md` that describes the data model for agents.
6. **A `hangar` CLI** for agents and for terminal work: `hangar log <project> --new 1 --note "..."` creates or updates today's entry, `hangar next` shows "What's next", `hangar entry` lists, edits, merges and deletes entries, `hangar seo` lists and updates SEO checks and audits, `hangar idea` lists and updates ideas, `hangar check` validates the data. Later, an MCP server with the same commands. Editing the files by hand always stays allowed.
7. **Git stays with the user and the agent.** The app shows the state (uncommitted changes, commits to pull) and has "Pull" and "Commit & push" buttons, but never does anything in the background without asking.

## Data model

Version 1 reads the format of the author's existing work log with no migration. The data folder contains:

- `sites/<id>.json`: a project card. Currently `{name, cadence, tier, note}`.
  - `cadence`: how often new content should appear, in weeks; 0 means no cadence.
  - `tier`: `core`, `growth`, `new`, `maint`, `hold` (also the order used for planning; `hold` is skipped).
- `entries/<id>.json`: a log entry: `{site, date, new, fix, tech, sponsored, note, source, createdAt}`. The counters are new content, content or SEO fix, technical change and sponsored post. A future date marks a planned entry. One entry per project per day.
- `history/<id>.json`: imported weekly history (read-only).
- `seo/<id>.json`: SEO state: last and next audit, and a list of dated checks with a done flag.
- `ideas/<id>.json`: ideas for the project, a list of texts with a done flag and no date to do them by.

Project card extensions (all optional, so old files stay valid):

- `kind`: `site` | `app` | `tool` (default `site`)
- `url`, `repo` (local path), `github`
- `stack`, `hosting`, `analytics` (`{gsc, ga4, gtm}`)
- `schedule`: path to the publishing schedule file in the project's repo
- `tags`, `startedAt`, `note` (a longer Markdown description)
- for apps: `stores` (App Store, Google Play), and releases in entries (`kind: "release"`, `version`)
- in entries, optional `links` (commits, URLs of published pages)

Folder names and the `site` field stay as they are in version 1, so agents working on the current data aren't disrupted. Renaming them (to `projects/`, for example) would be a separate, deliberate migration.

## Features

### Version 1: move over what already works

- **Projects** as the start view (every project by `tier`), with **Up next**, **Schedule** and **Map** (projects grouped by `tier`) as separate views, and a filter for all of them. Schedule can also be narrowed to chosen work types.
- **Project view**: one project at full width in the main window. The Shiplog is always on screen, and Scheduled, Ideas and SEO are tabs beside it. The view has card details (editable in a form), the last and next new content, cadence, SEO state (last and next audit, open checks), links (site, repo, Search Console, Google Analytics).
- **Shiplog**: a timeline of a project's entries and an all-projects view by week (ISO 8601 weeks; symbols ⭐ new content, ❇️ fix, 🔷 technical, 🤑 sponsored), including history. Future dates shown as "planned".
- **Add and edit entries** in a form, keeping the one-entry-per-project-per-day rule.
- **Ideas**: a list in the project view for what could be done next (a keyword, a page, a feature). Add, edit, tick off and delete them, and find them with ⌘K.
- **Delete a project** together with its entries, history, SEO and ideas, after a question that names them.
- **Add a project** with defaults `cadence: 4` and `tier: maint`.
- **What's next**: the last or planned new content compared with the project's cadence, plus overdue SEO checks.
- **⌘K**: jump to a project, add an entry or an idea, search ideas and notes.
- **Data errors in plain sight**: when a file is invalid, the app shows the file name and the problem instead of silently skipping it.

### Later

- Tasks per project, also stored as files.
- Reading publishing schedules from project repos (`schedule`) and comparing them with planned entries.
- GA4 data on the project page, and traffic as a reason in "What's next". (Search Console traffic and results of SEO checks are done.)
- A menu bar item with "What's next" and SEO check reminders.
- An MCP server.

## Platforms

macOS comes first. Linux and Windows should be possible to build later without a rewrite, so:

- all logic (reading and writing files, validation, ISO weeks, "What's next") lives in one OS-independent core shared by the app and the CLI;
- OS-specific code (file watching, paths, menus, shortcuts, the menu bar) sits behind a small interface;
- the core has no dependencies that exist on only one OS.

Proposed stack: core and CLI in Rust, the app in Tauri 2 with a web UI. That gives one UI codebase for three systems and small bundles. The decision is made when implementation starts and recorded in `docs/`.

## Milestones

1. Core: data model, JSON Schemas, validation, "What's next", tests on fixtures shaped like real data.
2. `hangar` CLI: `check`, `next`, `log`.
3. Read-only app: projects, Shiplog, "What's next", refresh on file changes.
4. Editing: entry and project forms, saving with unknown fields kept, git buttons.
5. New project fields, then MCP, tasks and Search Console data.

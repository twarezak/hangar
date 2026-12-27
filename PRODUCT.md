# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

Desktop app for macOS first (Tauri 2 webview), with Linux and Windows builds possible later. The UI is web technology but runs as a native desktop window, not a website.

## Stack

Rust core and `hangar` CLI, app in Tauri 2 with a web UI (confirmed by the user, as proposed in `docs/spec.md`).

## Users

One person (the author) running a few dozen of their own projects: content websites and blogs, apps and tools. Work is done by hand and with AI agents (Claude Code sessions in the terminal) that log what they did into the same data folder. The job: decide where to spend the next hours, and keep every project on its rhythm.

## Product Purpose

Hangar is the one place that shows when something was done in each project and what is already scheduled. It answers three questions at a glance:

1. Which projects have I been working on too much, and which too little?
2. What is already planned for publication, across all sites and blogs?
3. Which project should I come back to now?

Success: the author opens Hangar instead of reading JSON files or asking an agent "what should I do", and no project silently drifts past its cadence.

## Positioning

Local, file-first: the source of truth is a git-versioned folder of plain JSON files that agents edit directly, with no app required. The one database is an optional archive of Search Console data, outside that folder. Hangar is the view and editor over that folder, and shows agent changes live.

## Operating Context

- Data lives in a git repo (currently the author's existing work log, read with no migration). Agents run `git pull --rebase`, edit files, validate, commit and push.
- Projects have a `tier` (core, growth, new, maint, hold) and a `cadence` in weeks for new content.
- Entries count work per day by type: new content, content/SEO fix, technical change and sponsored post, plus types the user adds in the settings. A future date means planned.
- Weeks are ISO 8601 weeks (Monday to Sunday).
- SEO state per project: last and next audit, dated checks.

## Capabilities and Constraints

- Start view: "Projects" (confirmed). Every project in its place by tier, with its last work and next publication, to see at a glance which projects are alive and which are going quiet.
- "Up next" is a view of its own. One project to go back to first, then every other project that needs something, once each, with actions in place.
- Schedule and the attention map are separate views. The map has projects as rows, ISO weeks as columns, past on the left and planned publications to the right of a "today" line.
- A project opens as a full-width view in the same window, with a way back to the list it was opened from.
- Balance is judged on two axes (confirmed): neglected = no new content within the project's cadence; over-invested = its share of all logged work in the last 8 weeks is far above what its tier suggests. Projects on hold or without a cadence are not part of the shares.
- Everything the app does must be possible by editing files. Writes keep unknown fields, fixed formatting (2-space indent, sorted keys as in existing data) and are atomic.
- The app never runs git in the background.
- Invalid files are shown with the file name and the problem, never skipped silently.
- Undecided: exact over-investment threshold; tasks and ideas per project; traffic trends from Search Console; MCP server.

## Brand Commitments

- Name: Hangar. The work log is called the Shiplog.
- Legacy symbols from the author's spreadsheet: ⭐ new content, ❇️ fix, 🔷 technical, 🤑 sponsored.
- Interface copy in English.

## Evidence on Hand

- Real data exists in the author's private work log (a few dozen projects, a few hundred entries, weekly history from a spreadsheet). It must never be committed to this public repo. Tests and examples use invented projects (e.g. `example.com`).

## Product Principles

1. Files first: the app is a lens on the folder, never the owner of the data.
2. Time is the axis: every screen answers "when", past and planned.
3. Judgement, not just data: say plainly which project is starved and which is hogging time.
4. Agent parity: nothing works only through the UI.
5. Errors in plain sight, with the file and the reason.

## Accessibility & Inclusion

Full keyboard use (⌘K, arrow navigation in the map), sufficient contrast, light and dark mode.

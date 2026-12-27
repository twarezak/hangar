# Hangar: guidelines for contributors and agents

Hangar is a desktop app for keeping track of your own projects (websites, apps, tools). It has a card for each project, a work log (Shiplog) and a "What's next" view. Read the functional spec in `docs/spec.md` before a larger change.

The project is open source but built mainly for its author's needs. When you have to choose, pick what helps the author keep track of all their projects over generality for hypothetical users.

## Language

Everything in the repo is in English: interface, messages, code, comments, commits and documentation. Translation files, if we add them, are the exception.

## Interface and copy

- Follow `DESIGN.md` for layout, color, typography and motion, and `PRODUCT.md` for product decisions.
- Design empty and error states along with the main one.
- Support the keyboard, sufficient contrast, and light and dark mode.
- Write interface copy and documentation in plain, specific language.

## Data and agents (the overriding rule)

- The source of truth is the JSON files in the user's data folder, one document per file. Any cache must be rebuildable from the files. The one database is the Search Console archive, which holds only data from Google and sits outside the data folder (`docs/search-console.md`).
- An agent must be able to do everything the app does by editing files. Don't add features that only work through the UI.
- Writes keep unknown fields, use fixed formatting (2 spaces, stable key order) and are atomic (write a temporary file, then rename).
- A change to the data format needs updated JSON Schemas, a description in `docs/`, and either backward compatibility or an explicit migration with a test.
- Only the user or an agent runs git operations that change the repository. The app never commits in the background.

## Platforms

- macOS comes first. Linux and Windows must be possible to build later without a rewrite.
- Domain logic (model, validation, ISO weeks, "What's next") lives in a system-independent core shared by the app and the CLI.
- System-dependent code (paths, file watching, menus, shortcuts, menu bar) sits behind a small interface in its own module. Build paths with the path API, never by joining strings with `/`.
- Record important architecture decisions in `docs/decisions.md`: context, decision, consequences. Keep them short.

## Working on the code

- Keep modules small and readable, with one responsibility each. Prefer simple solutions to abstractions added in advance.
- Test domain logic, especially "What's next", ISO weeks, validation and writes that preserve fields. Tests use the fixtures in the repo, never anyone's real data.
- Formatting, linting and tests must pass before a commit:
  - `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
  - `cd app && npm run typecheck`
- Run the app with `cd app && npm run tauri dev` and the CLI with `cargo run -p hangar -- --data fixtures check`. To preview the UI in a browser with data from `fixtures/`, use `cd app && npm run mock && npm run dev`.
- Handle errors explicitly and show the user which file is affected and what is wrong with it. Never skip them silently.
- Add a dependency only when it saves real work, and choose mature, maintained libraries.
- Make small commits that say what changed and why. Work on branches; `main` always works.

## Privacy

This repo is public. Don't commit real user data (project lists, log entries, analytics IDs), paths from your computer, or tokens. Use invented projects such as `example.com` in tests and examples.

`app/ui/public/mock-snapshot.json` is in `.gitignore`. If you generate it from real data for a local preview, never commit it.

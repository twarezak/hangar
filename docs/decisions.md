# Decisions

Short records of architectural decisions: context, decision, consequences.

## 2026-12-19: Rust core and CLI, Tauri 2 app

**Context.** Hangar is macOS first, but Linux and Windows builds should be possible later without a rewrite. The same logic (reading files, validation, ISO weeks, "What's next") has to run in the app and in a CLI that agents use.

**Decision.** A Cargo workspace with three crates:

- `crates/hangar-core`: data model, loading, JSON Schema validation, ISO weeks, the attention map, "What's next", canonical writing. No OS-specific code.
- `crates/hangar-cli`: the `hangar` binary (`check`, `next`, `log`, `snapshot`, `fmt`).
- `app/src-tauri`: the Tauri 2 shell. OS-dependent code (settings location, file watching) sits in `src/platform/`.

The UI is plain TypeScript and CSS built with Vite (`app/ui`), with no framework. It renders one snapshot from the core and re-renders the parts that change.

**Consequences.** One UI codebase for all three systems and small bundles. Building needs Rust and Node. The CLI is a single binary with no runtime.

## 2026-12-19: Validation with bundled JSON Schemas

**Context.** The app, the CLI and agents must agree on what a valid file is.

**Decision.** The schemas in `schemas/` are the single definition. The core compiles them into the binary (`jsonschema` crate, without network or file resolution). Cross-file rules (an entry's project must have a card, one entry per project per day, `site` matches the file name) are checked in code and reported as warnings.

**Consequences.** Agents can validate with any JSON Schema tool or with `hangar check`. A schema change ships with the next build of the app and the CLI.

## 2026-12-19: Writing format

**Context.** The existing work log has files in mixed formats (single line, keys in random order). Small diffs matter because several agents edit the same repository.

**Decision.** Hangar writes keys sorted alphabetically at every level, a 2-space indent and a trailing newline, through a temporary file and a rename. Unknown fields are kept. Counts that are zero are left out. Hangar only rewrites a file it changes; `hangar fmt` reformats the whole folder on request.

**Consequences.** The first time Hangar edits an old single-line file, the diff shows the whole file once. Running `hangar fmt` once in the data repository and committing the result avoids that.

## 2026-12-19: How "too much" and "too little" are judged

**Context.** The home screen has to show which projects get too much or too little attention.

**Decision.** Two separate signals:

- Cadence: the last new content (from entries and imported history) plus the project's cadence gives a due date. Late means past due with nothing new scheduled within a week. New content scheduled in time counts as on track.
- Share of work: all counts (new, fix, tech, sponsored) from the last 8 weeks, per project, as a share of the total, compared with the tier's weight (core 4, growth 3, new 2, maint 1, hold 0). Heavy: at least twice the expected share and at least 3 units. Light: a core or growth project at a quarter of its expected share or less. Projects on hold or without a cadence (`cadence: 0`) are left out: their work is not in the total, and they take nothing from what the others are expected to get.

The thresholds started as constants and are now `limits` in `settings.json`, see "Settings are part of the data" below.

**Consequences.** Counts are a rough measure of effort: one big article and one typo fix both count as one. That is good enough to spot a project that gets far more or far less than the others.

## 2026-12-19: Visual direction "Step Sequencer"

**Context.** The home screen is a map of projects by week.

**Decision.** The interface borrows from a drum machine's step sequencer: each project is a track, each ISO week a step, today is the playhead, scheduled work shows as lit rings ahead of it, and a level meter shows each project's share of work against its tier. One signal orange is reserved for "now": the playhead, late projects and the project to return to next.

**Consequences.** `DESIGN.md` keeps the direction for later UI work.

## 2026-12-23: SEO checks are found by date and text

**Context.** The app and the CLI need to close and move single SEO checks, but checks in `seo/<id>.json` have no id. A position in the list is unsafe, because an agent can edit the file between reading and writing.

**Decision.** The date and the exact text identify a check within a project. The file is read again right before each write, and the change fails if that check is gone. The CLI also accepts part of the text or the date, and refuses when more than one check matches. "What's next" shows one SEO item per project; `hangar seo list` shows each check.

**Consequences.** The data format stays the same. Two open checks with the same date and text cannot be told apart, so the first one is changed.

## 2026-12-23: Editing and merging entries

**Context.** A schedule file and a piece of logged work can land on the same day, which breaks the rule of one entry per project per day. Agents also change files while a form is open in the app.

**Decision.** Merging adds the counts, joins the notes and lists, and keeps every other field. It stops when two entries have a different value in such a field, for example two release versions. The entry whose id comes from a schedule keeps its file (any id that does not start with `c-`), then the oldest one. The merged file is written before the others are removed. The app sends what the form showed when it was opened, and the write is refused if the file says something else by then. Moving an entry does not rename its file.

**Consequences.** Ids in publishing schedules stay valid. The date in an id can differ from the entry's date, so read the `date` field. An interrupted merge leaves work counted twice, which `hangar check` reports, but loses nothing.

## 2026-12-23: "Up next" is the home screen, a project is a full-width view

**Context.** The week map filled the window, and "Up next" and project details shared a narrow rail beside it. The answer to "what should I do now" was the hardest thing to read.

**Decision.** The app opens on "Up next" at full width. Schedule and Map are separate views. The rail is gone: a project opens at full width over the current view, and going back returns to the same place in it. Separate system windows for projects were tried first and dropped, because one window is simpler to work in. Visual identity stays, but capitals and small type are limited to the map.

**Consequences.** There is one window and one state. Comparing projects takes a switch to the Map.

## 2026-12-23: Adding and editing project cards

**Context.** Cards could only be changed by editing `sites/<id>.json`. Entries, history and SEO files refer to a project by that file name.

**Decision.** The app and `hangar project` add and edit cards through the same core code. The id is chosen once, when the project is added, and an edit changes only the card. An edit writes only the fields that differ, so it adds no defaults the card left out. The app sends what the form showed, and the write is refused if the file has changed since. Adding never replaces an existing file, even an invalid one.

**Consequences.** Renaming an id or deleting a project is still done by hand in the files. The form leaves out `analytics`, `schedule`, `tags`, `startedAt` and `stores`, and keeps them when it saves.

## 2026-12-23: Unsaved changes stay with the form

**Context.** Escape, the filter or a change of view closed a form and lost what was typed. Agents write to the same files, so the entry or card behind a form can change while it is open.

**Decision.** A form that closes without saving keeps its values in memory and shows them when it opens again. Save, Cancel and "Start over" forget them. On reopening, only the fields the user changed come from the draft and the rest follow the file. If the same field changed in both places, the form shows the user's version and says so. The core still refuses a write when the file differs from what the form showed.

**Consequences.** Drafts are lost when the app quits, and nothing unsaved is written to the data folder.

## 2026-12-23: One meaning of late

**Context.** The map counted a project with no new content as late, while Up next did not.

**Decision.** Late is only the `overdue` status from the core: past due, with nothing new scheduled in time. A project that never had new content has no due date to miss, so "No new content yet" is a status of its own. A project past due with new content scheduled in time is not counted as late, but its header gives both facts: "Late since 3 Nov, next one scheduled 23 Dec". The project header also names overdue SEO work, and does not say "On rhythm" beside it.

**Consequences.** The app and `hangar next` agree, because both take the status from the core.

## 2026-12-23: Changes made outside the app are named until seen

**Context.** Agents do much of the logging. Their changes appeared in the views without a word, and waited unannounced while a form was open.

**Decision.** After each load the app compares the new data with the data before it, file by file, and leaves out the files it has just written. A strip under the bar names the projects that differ until the user opens them or marks them as seen. While a form is open, the strip says that the page updates when the form closes.

**Consequences.** Comparing data needs no watcher, so it also works after a missed event. The list is kept in memory, so changes made while the app is closed are not named.

## 2026-12-23: The app opens on "Projects"

**Context.** Up next opened first, so the app greeted its user with a list of tasks. There was no calm place that showed all projects.

**Decision.** The start view is Projects: every project in a fixed place by tier. The tier sets the size of a tile and how much it says. It shows what was done last and what is scheduled, and leaves lateness and actions to Up next, which is now the second view. This replaces the earlier decision to open on Up next.

**Consequences.** View shortcuts moved by one: Projects is ⌘1 and Map is ⌘4. A new or maintenance project shows its plan only on hover or when it is opened.

## 2026-12-23: Back and forward

**Context.** Many mice have back and forward buttons, and the app only had a way out of a project.

**Decision.** The UI keeps a list of visited places: a view, a project, or the new project form. The side buttons, ⌘[ and ⌘] move along it. On macOS the buttons are read from the app's own events in `platform/mouse.rs`, because the web view is not certain to pass them on. Elsewhere the web view's mouse events are used.

**Consequences.** ⌘[ now steps back through views too. The list is not kept between runs.

## 2026-12-23: Settings are part of the data

**Context.** The four work types and the limits for judging a project were fixed in the code.

**Decision.** They are in `settings.json` in the data folder, so the app, the CLI and agents follow the same ones. A type of one's own is one more count field in an entry, next to `new` and `fix`, so existing files stay as they are and need no migration. Each type says whether it counts as new content. The built-in types cannot be removed, and neither can a type that entries use; both can be hidden. Colours come from a fixed palette that works in both themes. The theme, the start view and the choice of folder belong to a computer and stay out of the data.

**Consequences.** Other tools that read the entries have to learn new types themselves. An older Hangar ignores them and keeps them in the files.

## 2026-12-23: The welcome screen is a year of work

**Context.** The first start showed a small card with a button, and the name in the bar did nothing.

**Decision.** The welcome screen is a view of its own, drawn from the entries and imported history of the last 52 weeks. The wordmark opens it, and it can be the start view. The first start shows it with a sample year until a folder is chosen, then with the folder's own. The height of a week is logarithmic, because imported history counts less per week than the entries logged by agents.

**Consequences.** The dial compares weeks only roughly. The exact number is read by pointing at a week, and the map stays the place for precise work.

## 2026-12-26: Ideas are a file per project

**Context.** Ideas for a project, such as a keyword worth a new page, had no place. The card's `note` says what the project is, and an entry needs a date.

**Decision.** Ideas are a list in `ideas/<id>.json`, next to `seo/<id>.json` and changed the same way: the file is read again before each write, and the exact text identifies an open idea. They stay out of "What's next", which is about dates and cadence.

**Consequences.** Existing data needs no migration, and an older Hangar ignores the folder. Two open ideas in a project cannot have the same text. Turning an idea into scheduled work means logging an entry by hand.

## 2026-12-26: Tabs beside the Shiplog

**Context.** Scheduled and Ideas were stacked under SEO in the project view, so they had to be looked for further down, and each new section would have made that worse.

**Decision.** The Shiplog keeps its column. The other column shows one section at a time, chosen with tabs that carry counts and say what is due. The chosen tab is kept in memory and is the same for every project. `panels.ts` lists the tabs.

**Consequences.** All sections are named in one place whatever their length. Only one of them can be read at a time.

## 2026-12-26: Deleting a project deletes its files

**Context.** A project could only be removed by hand, file by file. Deleting the card alone leaves entries that `hangar check` reports as having no project.

**Decision.** Deleting a project removes its card and every entry, history, SEO and ideas file. The app first asks and names what goes, and `hangar project delete` only lists the files unless it gets `--yes`. The app sends the entries it named, and nothing is deleted if there are others by then. The card is removed last, so an interrupted deletion can be run again.

**Consequences.** Hangar has no undo or trash. Files committed to git can be restored from there. Work of a deleted project also disappears from the shares of work and the welcome dial. A project to keep but not work on goes on hold.

## 2026-12-27: Search Console data is in a database outside the data folder

**Context.** SEO checks such as "see if the new title helped" were done by hand and piled up. Judging them needs daily numbers for every page and query, millions of rows, and Search Console drops them after 16 months. The rule so far was that Hangar has no database and any cache can be rebuilt from the files.

**Decision.** The rule still holds for everything the user or an agent writes: projects, entries, checks and ideas stay in JSON files under git. Search Console data goes into a SQLite archive in the user's own folders, and the key and the path of the archive are set in a config file there. The `hangar-gsc` crate holds the database, the Google API and the judging, so `hangar-core` stays free of all three. A check says what to measure in its file, and the result is computed on reading and never stored. Downloads run from the CLI, from the settings, or as a daily job of the system.

**Consequences.** The archive needs its own backup. On a computer without it, checks look as they did before. The verdict depends on constants in `measure.rs`, so changing them changes past results too.

## 2026-12-27: Traffic sits on the weeks of work

**Context.** The archive was used only for SEO checks. Search Console itself shows traffic well, but it does not know what was done in a project and when.

**Decision.** Clicks are drawn on the same week columns as the work, with the year before for the season. Tiles carry the last 28 days. A Search tab lists what moved, and there are no filters by country or device: the link to Search Console is for that. Lateness does not depend on traffic. "Up next" adds one reason of its own: a loss of over 30% of at least 30 clicks, against the 28 days before.

**Consequences.** `traffic.rs` sums the archive on every read, which takes under half a second for a few dozen sites. Anything the app shows is also in `hangar gsc traffic --json`, and `hangar next` lists the same falls. A fall can be the season, so the reason gives the clicks a year earlier too.

## 2026-12-27: Search Console is set up in the app

**Context.** Setting up the archive took editing a config file, installing the command line and writing a launchd job by hand. A failed daily download was only in a log.

**Decision.** The settings have a Search Console section: the key, which websites it can read, a download, and a daily job. The job is a LaunchAgent that starts the app itself with `--fetch-search-console`, which downloads without a window, so the command line is not needed. `hangar gsc schedule` writes the same job for its own program. The archive keeps how the last download went. launchd code sits in `schedule.rs` behind two functions, and other systems report that a schedule is not supported.

**Consequences.** Moving the app breaks the daily job until it is turned off and on again. The limits for pointing out a fall stay constants.

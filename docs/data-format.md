# Data format

Hangar reads a folder of JSON files. One record is one file. The folder can be the data folder itself or a repository with the data in `data/`. Copy this page into the data folder's `README.md` so agents know the rules.

The schemas in [`schemas/`](../schemas) are the full definition. `hangar check` validates a folder against them.

## Folders

| Folder | One file per | Written by |
|---|---|---|
| `sites/<id>.json` | project card | people, agents, the app, `hangar project` |
| `entries/<id>.json` | Shiplog entry (one project, one day) | people, agents, the app, `hangar log` |
| `history/<id>.json` | imported weekly history of a project | import only, read-only |
| `seo/<id>.json` | SEO state of a project | people, agents |

The `<id>` of a project is its card's file name without `.json`, for example `example.com`. Entries, history and SEO files point at it with `site`.

## Project card

```json
{
  "cadence": 4,
  "name": "example.com",
  "tier": "core"
}
```

- `cadence`: weeks between new content; `0` means no cadence.
- `tier`: `core`, `growth`, `new`, `maint` or `hold`. This is also the planning order, and `hold` is skipped. Default `maint`.
- Optional: `note`, `kind` (`site`, `app`, `tool`), `url`, `repo`, `github`, `stack`, `hosting`, `analytics` (`gsc`, `ga4`, `gtm`), `schedule`, `tags`, `startedAt`, `stores`.
- The id of a new project uses lowercase letters a-z, digits, dots and hyphens. Changing `name` leaves the id as it is, because entries, history and SEO files refer to it.
- `hangar project` does this from the command line: `list` (with ids), `add` and `edit`. `edit` changes only the fields you give, and an empty text removes a field.

## Entry

```json
{
  "createdAt": 1797505200000,
  "date": "2026-12-17",
  "new": 1,
  "note": "Rye bread recipe",
  "site": "example.com",
  "source": "claude"
}
```

- Counts: `new` (new page, article, tool or release), `fix` (content or SEO fix), `tech` (technical change), `sponsored` (sponsored post). Leave out zeros.
- A date after today means scheduled work, for example a planned publication.
- One entry per project per day. If one exists, add to it instead of creating a second.
- Id: `c-YYYYMMDD-<site>-<short-description>` for logged work. Schedules imported from a project's plan may use their own prefix, such as `plan-<project>-NN`.
- An entry that moves to another day keeps its file name. The date in the id is only the day it was created for.
- `hangar entry` does this from the command line: `list` (with ids), `edit`, `merge` and `delete`.
- Optional: `kind: "release"` with `version`, and `links` (commits, published URLs).

## History

`{site, weeks: {"<Monday YYYY-MM-DD>": {new, fix, tech, sponsored, raw}}}`. Imported once and not edited.

## SEO

`{site, lastAudit, nextAudit, auditDoc, note, checks: [{date, what, source, done, doneAt}]}`. A check with `done: false` and a date on or before today shows up in "What's next". Mark a finished check `done: true` with `doneAt`; don't delete it.

`hangar seo` makes these changes from the command line: `list`, `done`, `reopen`, `move` and `audit`. It finds a check by part of its text or by its date. `audit` sets `lastAudit` and `nextAudit`, 6 months later unless you pass `--next`.

## Weeks

ISO 8601: weeks run Monday to Sunday and are numbered as in the calendar, so 30 November 2026 is in week 49.

## Writing rules

- Keep fields you don't know.
- Sorted keys, 2-space indent, trailing newline (`hangar fmt` does this).
- Workflow for agents: `git pull --rebase`, edit files, `hangar check`, commit, push. If the push is rejected, pull with rebase and push again.

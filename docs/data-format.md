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
| `ideas/<id>.json` | ideas for a project | people, agents, the app, `hangar idea` |

The `<id>` of a project is its card's file name without `.json`, for example `example.com`. Entries, history, SEO and ideas files point at it with `site`.

## Project card

```json
{
  "cadence": 4,
  "name": "example.com",
  "tier": "core"
}
```

- `cadence`: weeks between new content; `0` means no cadence. A project without one is also left out of the shares of work.
- `tier`: `core`, `growth`, `new`, `maint` or `hold`. This is also the planning order, and `hold` is skipped. Default `maint`.
- Optional: `note`, `kind` (`site`, `app`, `tool`), `url`, `repo`, `github`, `stack`, `hosting`, `analytics` (`gsc`, `ga4`, `gtm`), `schedule`, `tags`, `startedAt`, `stores`.
- In `analytics`, `gsc` is the Search Console property (`sc-domain:example.com` or `https://example.com/`), `ga4` is the numeric GA4 property ID (not the `G-…` measurement ID) and `gtm` is the container ID. The project view links to Search Console and Google Analytics when `gsc` and `ga4` are filled in.
- The id of a new project uses lowercase letters a-z, digits, dots and hyphens. Changing `name` leaves the id as it is, because entries, history and SEO files refer to it.
- `hangar project` does this from the command line: `list` (with ids), `add`, `edit` and `delete`. `edit` changes only the fields you give, and an empty text removes a field. `delete` removes the card and every entry, history, SEO and ideas file of the project; without `--yes` it only lists them. A project you may come back to can go to the `hold` tier instead.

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

- Counts: `new` (new page, article, tool or release), `fix` (content or SEO fix), `tech` (technical change), `sponsored` (sponsored post), and any type added in `settings.json`, under its id. Leave out zeros.
- A date after today means scheduled work, for example a planned publication.
- One entry per project per day. If one exists, add to it instead of creating a second.
- Id: `c-YYYYMMDD-<site>-<short-description>` for logged work. Schedules imported from a project's plan may use their own prefix, such as `plan-<project>-NN`.
- An entry that moves to another day keeps its file name. The date in the id is only the day it was created for.
- `hangar entry` does this from the command line: `list` (with ids), `edit`, `merge` and `delete`.
- Optional: `kind: "release"` with `version`, and `links` (commits, published URLs).

## Settings

`settings.json`, next to the `sites/` and `entries/` folders. Optional, and anything left out keeps its default.

```json
{
  "kinds": [
    { "id": "new", "name": "New content", "color": "amber", "cadence": true },
    { "id": "research", "name": "Research", "color": "teal" },
    { "id": "sponsored", "name": "Sponsored", "color": "violet", "hidden": true }
  ],
  "limits": { "dueSoonDays": 7, "heavyMinUnits": 3, "heavyRatio": 2, "lightRatio": 0.25, "quietWeeks": 8 }
}
```

- `kinds` are the work types, in the order the app shows them. `id` is the field with the count in entries: lower case letters, digits and hyphens, and not a field entries already have.
- `color` is one of `amber`, `green`, `blue`, `violet`, `teal`, `pink`, `lime` and `brown`.
- `cadence: true` makes a type count as new content, so it sets when the next new content is due.
- `hidden: true` stops offering a type for new work. What was logged stays and still counts.
- `new`, `fix`, `tech` and `sponsored` always exist. One left out of the list is added as hidden.
- A number in an entry that is not a known type is kept and ignored.
- With an error in the file, the defaults are used and `hangar check` says what is wrong.
- `hangar settings` prints the types and limits. `hangar log <site> --count research=1` logs any type.

## History

`{site, weeks: {"<Monday YYYY-MM-DD>": {new, fix, tech, sponsored, raw}}}`. Imported once and not edited.

## SEO

`{site, lastAudit, nextAudit, auditDoc, note, checks: [{date, what, source, done, doneAt}]}`. A check with `done: false` and a date on or before today shows up in "What's next". Mark a finished check `done: true` with `doneAt`; don't delete it.

`hangar seo` makes these changes from the command line: `list`, `done`, `reopen`, `move` and `audit`. It finds a check by part of its text or by its date. `audit` sets `lastAudit` and `nextAudit`, 6 months later unless you pass `--next`.

### Checks that measure themselves

A check about clicks, positions or indexing can say what to measure in `measure`. Hangar then compares the numbers before and after the change, using its [Search Console archive](search-console.md).

```json
{
  "date": "2027-01-10",
  "measure": [
    { "metric": "ctr", "pages": ["/recipes/rye-bread"], "since": "2026-11-29" },
    { "queries": ["rye bread recipe"], "since": "2026-11-29" }
  ],
  "what": "Rye bread after the new title"
}
```

- `since` is the day the change went live. Without it you only see the last 28 days next to the 28 before, with no verdict.
- `pages` are paths and `queries` are exact queries. Either can end with `*`. Everything in one measure is added up, so give queries you want judged separately a measure each. With neither, the whole site is measured.
- `metric: "ctr"` judges the click rate, for a new title or description.
- `compare: "year"` compares with the same weeks a year earlier, for seasonal content.
- `country` is three letters (`deu`), `type` is `web` or `image`, and `label` replaces the list of pages in the result.
- `index: true` also shows whether Google has the pages in its index.

Date the check at least 4 weeks after `since`, better 6. `hangar seo results` prints the results of due checks, `--all` those of later ones too. The app shows them under each check. A result never closes a check: read it, then mark the check done.

## Ideas

```json
{
  "ideas": [
    {
      "addedAt": "2026-12-11",
      "source": "manual",
      "text": "Bread name generator. Keyword \"bakery name ideas\"."
    }
  ],
  "site": "bakery.example"
}
```

What could be done next in a project, with no date yet. Only `text` is required, and it can have several lines. An idea has no id, so two open ideas in one project need different texts. Mark a finished idea `done: true` with `doneAt`, and delete one you gave up on. Ideas do not affect "What's next". Once an idea has a date, log it as an entry.

`hangar idea` makes these changes from the command line: `list`, `add`, `edit`, `done`, `reopen` and `delete`. It finds an idea by part of its text.

## Weeks

ISO 8601: weeks run Monday to Sunday and are numbered as in the calendar, so 30 November 2026 is in week 49.

## Writing rules

- Keep fields you don't know.
- Sorted keys, 2-space indent, trailing newline (`hangar fmt` does this).
- Workflow for agents: `git pull --rebase`, edit files, `hangar check`, commit, push. If the push is rejected, pull with rebase and push again.

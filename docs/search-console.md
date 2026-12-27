# Search Console archive

Search Console deletes data after 16 months. Hangar can keep its own copy and use it to judge SEO checks. This is optional, and without it the rest of Hangar works the same.

## Setup

1. In [Google Cloud](https://console.cloud.google.com/), create a project, enable the Search Console API, create a service account and download its JSON key. Keep the file somewhere outside your repositories.
2. In Hangar open Settings (⌘,), go to Search Console and choose the key.
3. Copy the address of the key shown there. In [Search Console](https://search.google.com/search-console) open each property, then Settings and Users, and add the address as a user. Google has no way to do this for all properties at once.
4. Back in Hangar, "Check again" shows which websites are ready. A project is matched by `analytics.gsc` on its card, otherwise by its domain.
5. Choose "Download now". The first download goes back 16 months and can take several minutes.
6. On macOS, turn on "Every day". The download then also runs while Hangar is closed. If the Mac sleeps at that time, it runs on waking.

Settings also show how the last download went, including the daily one.

### Without the app

The settings are in `hangar/search-console.json` in your config folder: `~/Library/Application Support` on macOS, `~/.config` on Linux.

```json
{ "key": "~/keys/search-console.json", "database": "~/backups/search-console.sqlite" }
```

`database` is optional and defaults to `hangar/search-console.sqlite` in `~/Library/Application Support` on macOS or `~/.local/share` on Linux. `$HANGAR_GSC_CONFIG` points to another config file.

Keep the key and the archive out of the repository with your Hangar data.

## Commands

```sh
hangar gsc access                    # the address to add, and which websites are ready
hangar gsc fetch                     # download the days that are missing
hangar gsc schedule 10:15            # every day at this time (macOS), or off
hangar gsc status                    # what the archive holds
hangar gsc traffic                   # clicks of every project, --json for all numbers
hangar gsc traffic bakery.example    # what gained and lost clicks in one project
hangar gsc backup copy.sqlite        # a safe copy, also during a fetch
hangar gsc compare bakery.example --since 2026-11-29 --page /recipes/rye-bread
```

On Linux run `hangar gsc fetch` once a day with cron or a systemd timer, for example:

```
15 10 * * * hangar --data ~/projects-log gsc fetch
```

After a break it fetches everything it missed.

Back up the archive. Days older than 16 months exist nowhere else.

## Traffic in the app

- **Projects** shows clicks of the last 28 days on each tile, and the change on the 28 days before. The tooltip adds last year.
- **Up next** has a section for projects whose clicks fell by over 30% against the 28 days before, if there were at least 30. Projects on hold are left out. `hangar next` lists the same ones as `fell`. Other rows carry the clicks and the change.
- **Map** can show clicks instead of work: a number for each project and week, with a stripe for the work done then.
- A project page has a chart of clicks per week on the same columns as its work. Under each bar are its clicks, the clicks a year earlier and the change. A checkbox hides the year earlier in every project on this computer. Point at a week for impressions and position too.
- The **Search** tab lists the pages and queries that gained or lost at least 3 clicks in 28 days, and queries often shown at positions 8 to 20. Pick one to see it on the chart.

Under 30 clicks in the earlier period no percentage is shown. The newest week is paler until it is over, and Google's final data is 2 to 3 days old. Without an archive, or for a project that is not in it, none of this appears.

## How a result is judged

- Both periods have the same number of full weeks, from 2 to 8. The first 7 days after the change are skipped, because Google has to visit the page first.
- A page or query is compared with the rest of its site on the same days. A whole site is compared with the same change a year earlier.
- "Helped" and "Hurt" need a difference of at least 15% that is also well outside normal daily swings (2 standard errors).
- With fewer than 30 clicks in both periods, only the position of a query is judged. A page then gets "Too little data".
- Search Console hides rare queries. Clicks summed over queries are therefore lower than the clicks of the page. The same traffic is missing when a measure has both `pages` and `country`.

A verdict is not proof. Another change made at the same time gives the same picture, and so does a query with a season of its own.

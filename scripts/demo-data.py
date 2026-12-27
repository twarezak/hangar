#!/usr/bin/env python3
"""Writes a year of invented work for the README screenshots.

Usage: demo-data.py <new folder>

The dates are fixed around TODAY and the random seed never changes, so the
same data comes out every time.
"""
import json
import random
import sys
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

TODAY = date(2026, 12, 19)
WEEKS = 54

# id, tier, cadence, kind, how busy it is, days since the last work, topics, more card fields
PROJECTS = [
    ("bakery.example", "core", 2, "site", 0.85, 2,
     ["Rye bread recipe", "Sourdough starter guide", "Focaccia with olives", "Baguette shaping guide", "Brioche recipe", "Pizza dough calculator", "Bread flour comparison"],
     {"note": "Recipes and baking guides.", "stack": "Astro", "hosting": "Cloudflare Pages", "startedAt": "2024-03-01", "tags": ["food"],
      "analytics": {"gsc": "sc-domain:bakery.example", "ga4": "123456789"}}),
    ("garden.example", "core", 2, "site", 0.7, 20,
     ["Tomato pruning guide", "Raised bed planner", "Composting basics", "Winter sowing calendar", "Herbs for shade"], {}),
    ("trails.example", "core", 1, "site", 1.1, 1,
     ["Ridge loop with map", "Hut-to-hut weekend", "Packing list for day hikes", "Lake circuit in autumn", "Beginner winter routes"], {}),
    ("notes-app.example", "growth", 6, "app", 0.6, 9,
     ["Offline search", "Folder colours", "Export to Markdown", "Quick capture"], {"stack": "Swift"}),
    ("cityguide.example", "growth", 3, "site", 0.5, 12,
     ["Best museums on a rainy day", "Weekend by tram", "Where to eat near the station"], {}),
    ("old-blog.example", "growth", 4, "site", 0.3, 76, ["Year in review", "Writing setup", "Reading list"], {}),
    ("chess-club.example", "growth", 4, "site", 0.45, 16,
     ["Opening traps for beginners", "Endgame drills", "Club night report"], {}),
    ("fresh.example", "new", 4, "site", 0, 0, [], {}),
    ("budget-tool.example", "new", 4, "tool", 0.8, 3, ["Loan calculator", "Savings goal page", "CSV import"], {"stack": "TypeScript"}),
    ("recipes-cli.example", "maint", 0, "tool", 0.25, 18, ["Shopping list command"], {"stack": "Rust"}),
    ("weather-widget.example", "maint", 12, "app", 0.2, 25, ["Hourly view"], {}),
    ("parked.example", "hold", 4, "site", 0.05, 100, ["Landing page"], {}),
]
FIXES = ["Refreshed titles and descriptions", "Fixed broken links", "Updated outdated prices", "Better internal links"]
TECH = ["Faster image loading", "Dependency updates", "New build pipeline", "Dark mode"]

# project, days from today, note
PLANNED = [
    ("bakery.example", 3, "Christmas cookies"),
    ("bakery.example", 17, "Winter bread guide"),
    ("bakery.example", 31, "Cinnamon rolls"),
    ("trails.example", 5, "New Year sunrise hikes"),
    ("trails.example", 12, "Snowshoe routes for beginners"),
    ("trails.example", 19, "Winter hut guide"),
    ("notes-app.example", 24, "Version 2.0"),
    ("cityguide.example", 10, "Winter markets"),
    ("cityguide.example", 31, "Free museum days"),
    ("chess-club.example", 20, "January tournament preview"),
    ("budget-tool.example", 14, "Yearly budget template"),
    ("budget-tool.example", 28, "Rent or buy calculator"),
]

SEO = [
    {"site": "bakery.example", "lastAudit": "2026-06-10", "nextAudit": "2027-01-10", "auditDoc": "docs/seo-audit.md", "checks": [
        {"date": "2026-11-01", "done": True, "doneAt": "2026-11-02", "what": "Positions of the bread category", "source": "claude"},
        {"date": "2026-12-17", "what": "Positions and CTR of the five refreshed recipes", "source": "docs/seo-audit.md"},
        {"date": "2027-01-20", "what": "Traffic to the pizza dough calculator", "source": "claude"},
    ]},
    {"site": "trails.example", "lastAudit": "2026-09-15", "nextAudit": "2027-03-15", "checks": []},
]

IDEAS = [
    {"site": "bakery.example", "ideas": [
        {"addedAt": "2026-12-11", "source": "manual", "text": "Bread name generator"},
        {"addedAt": "2026-11-24", "source": "claude", "text": "Hydration calculator: flour and water in, dough percentage out"},
    ]},
    {"site": "garden.example", "ideas": [{"addedAt": "2026-12-01", "source": "manual", "text": "Frost date lookup by city"}]},
]


def millis(day):
    return int(datetime.combine(day, time(10), timezone.utc).timestamp() * 1000)


def main(root):
    def write(path, record):
        file = root / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(json.dumps(record, indent=2, sort_keys=True, ensure_ascii=False) + "\n", encoding="utf-8")

    rng = random.Random(11)
    for site, tier, cadence, kind, busy, quiet, topics, more in PROJECTS:
        write(f"sites/{site}.json", {"name": site, "tier": tier, "cadence": cadence, "kind": kind, "url": f"https://{site}", **more})
        used = 0
        # Up to two entries a week.
        for week in range(WEEKS):
            for _ in range(2):
                if rng.random() > busy * 0.62:
                    continue
                ago = week * 7 + rng.randrange(7)
                if ago < quiet:
                    continue
                day = TODAY - timedelta(days=ago)
                entry = {"site": site, "date": str(day), "source": rng.choice(["claude", "manual"]), "createdAt": millis(day)}
                notes = []
                what = rng.random()
                if what < 0.55:
                    entry["new"] = rng.choice([1, 1, 1, 2])
                    notes.append(topics[used % len(topics)])
                    used += 1
                if what > 0.45:
                    if rng.random() < 0.6:
                        entry["fix"] = rng.randint(1, 3)
                        notes.append(rng.choice(FIXES))
                    else:
                        entry["tech"] = rng.randint(1, 2)
                        notes.append(rng.choice(TECH))
                if tier == "core" and rng.random() < 0.07:
                    entry["sponsored"] = 1
                    notes.append("Sponsored post")
                entry["note"] = "; ".join(notes)
                # The same day again replaces the entry: one per project per day.
                write(f"entries/c-{day:%Y%m%d}-{site}.json", entry)

    for i, (site, days, note) in enumerate(PLANNED):
        day = TODAY + timedelta(days=days)
        write(f"entries/plan-{site}-{i:02}.json", {"site": site, "date": str(day), "new": 1, "note": note, "source": "claude", "createdAt": millis(TODAY)})
    for record in SEO:
        write(f"seo/{record['site']}.json", record)
    for record in IDEAS:
        write(f"ideas/{record['site']}.json", record)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    target = Path(sys.argv[1])
    if target.exists():
        sys.exit(f"{target} already exists. Give a new folder.")
    main(target)

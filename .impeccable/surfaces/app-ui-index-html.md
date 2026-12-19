---
version: 1
slug: "app-ui-index-html"
primary_target: "app/ui/index.html"
related_targets: []
---

# Surface: Attention map (app home)

Mode: Operate. The author opens Hangar to see, across a few dozen projects, when work happened, what is scheduled, and where to go back.

Task: scan rows (projects) against weeks; spot starved rows (no new content within cadence) and heavy rows (effort share far above tier); read the planned steps ahead of today; jump into a project's Shiplog. Frequency: several times a day, between terminal/agent sessions. Data changes live when agents commit.

## Direction contract

THESIS: Cadence is rhythm. Every project is a sequencer track, every ISO week a step, today the playhead; planned work is programmed steps ahead of it. Refuses the category default: a sidebar of project cards plus a GitHub contribution heatmap.

OWN-WORLD: A drum-machine panel. Charcoal enclosure (dark) or pale anodised aluminium (light), silkscreened expanded-caps labels in Archivo, square recessed step pads in fixed cells. Pads light amber for new content, green for fixes, blue for technical, violet for sponsored; programmed (planned) pads are lit rings. One signal orange reserved for the playhead and the single project to return to next. All rules one device pixel. A small LCD readout carries the focused step's details. Channel level meters show effort share against the tier's expected level.

STORY: The author sees which tracks are silent past their loop length, which are clipping their meter, and what is programmed for the coming weeks; then opens a track to read or add Shiplog entries.

FIRST VIEWPORT: Transport bar on top (wordmark, LCD readout, range selector, search, data and git state). Under it the week ruler with ISO numbers and months, playhead line at today. Main area: tier banks of tracks, name and cadence at left, 26 past + 12 planned steps, level meter at right. Right rail: "Up next" (ranked) above "Scheduled" (planned publications by week). Primary action: select a track or step; ⌘K.

FORM: Step Sequencer, my top-ranked grounded candidate (1 of 7), taken by the user as IMPECCABLE'S PICK over the rolled Loom Drawdown; seed key b7a40c8d. Signature interaction: arrow-key step cursor with the LCD readout and the track's cadence loop ticks; agent changes arriving from disk trigger the new pads like a step hit.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Unresolved

- Over-investment threshold (start: share ≥ 2× tier expectation and ≥ 3 units in 8 weeks).
- Entry and project editing forms beyond quick logging; git buttons.

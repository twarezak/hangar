---
name: Hangar
description: A step-sequencer panel for keeping a few dozen personal projects on rhythm.
colors:
  enclosure: "#131518"
  panel: "#1a1d21"
  panel-2: "#1f2327"
  raised: "#262a30"
  rule: "rgb(236 233 226 / 0.1)"
  rule-strong: "rgb(236 233 226 / 0.18)"
  ink: "#ece9e2"
  ink-2: "#aeaba3"
  ink-3: "#8c8a83"
  pad-off: "#2a2e34"
  pad-off-fut: "#23272c"
  pad-hi: "rgb(255 255 255 / 0.05)"
  pad-lo: "rgb(0 0 0 / 0.4)"
  new: "#f2b632"
  fix: "#4fbf86"
  tech: "#5aa2e6"
  sponsored: "#c486e8"
  signal: "#ff6a1a"
  clip: "#ff5552"
  lcd-bg: "#aebb8d"
  lcd-bg-2: "#9fae7c"
  lcd-ink: "#1c2614"
  key: "#ece9e2"
  key-ink: "#16181b"
  enclosure-light: "#d6d9dd"
  panel-light: "#e5e7ea"
  panel-2-light: "#eceef0"
  raised-light: "#f5f6f7"
  rule-light: "rgb(23 25 28 / 0.12)"
  rule-strong-light: "rgb(23 25 28 / 0.22)"
  ink-light: "#16181b"
  ink-2-light: "#464a50"
  ink-3-light: "#555a61"
  pad-off-light: "#d9dce0"
  pad-off-fut-light: "#e0e2e5"
  pad-hi-light: "rgb(255 255 255 / 0.55)"
  pad-lo-light: "rgb(0 0 0 / 0.12)"
  new-light: "#a86d00"
  fix-light: "#17824c"
  tech-light: "#2a6cb5"
  sponsored-light: "#8a45b8"
  signal-light: "#e4560a"
  clip-light: "#d92d2a"
  new-text-light: "#7f5300"
  tech-text-light: "#1d5799"
  clip-text-light: "#b01e1b"
  key-light: "#16181b"
  key-ink-light: "#eceef0"
typography:
  display:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "34px"
    fontWeight: 800
    letterSpacing: "0.14em"
    fontVariation: "'wdth' 125"
  wordmark:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 800
    letterSpacing: "0.16em"
    fontVariation: "'wdth' 125"
  headline:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "'tnum'"
  body-small:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "'tnum'"
  label:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "10px"
    fontWeight: 600
    letterSpacing: "0.09em"
    fontVariation: "'wdth' 118"
  lcd:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 650
    lineHeight: 1.2
    fontVariation: "'wdth' 92"
rounded:
  seg: "1px"
  pad: "3px"
  control: "4px"
  field: "5px"
  item: "6px"
  well: "7px"
  dialog: "10px"
spacing:
  step: "19px"
  row: "26px"
  names: "300px"
  meter: "96px"
  page: "1080px"
  whose: "250px"
  transport: "62px"
  gutter: "20px"
components:
  button-primary:
    backgroundColor: "{colors.key}"
    textColor: "{colors.key-ink}"
    rounded: "{rounded.field}"
    padding: "0 14px"
    height: "32px"
  button-ghost:
    textColor: "{colors.ink-2}"
    rounded: "{rounded.field}"
    padding: "0 12px"
    height: "32px"
  segment-button:
    backgroundColor: "{colors.pad-off}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.control}"
    padding: "0 6px"
    height: "26px"
  segment-button-active:
    backgroundColor: "{colors.key}"
    textColor: "{colors.key-ink}"
  step-pad:
    backgroundColor: "{colors.pad-off}"
    rounded: "{rounded.pad}"
    size: "15px"
  step-pad-future:
    backgroundColor: "{colors.pad-off-fut}"
  step-pad-new:
    backgroundColor: "{colors.new}"
  lcd-readout:
    backgroundColor: "{colors.lcd-bg}"
    textColor: "{colors.lcd-ink}"
    typography: "{typography.lcd}"
    rounded: "{rounded.control}"
    padding: "4px 10px"
    height: "40px"
  search-field:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    padding: "0 8px"
    height: "28px"
  text-field:
    backgroundColor: "{colors.enclosure}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    padding: "6px 8px"
  palette-item-selected:
    backgroundColor: "{colors.key}"
    textColor: "{colors.key-ink}"
    rounded: "{rounded.item}"
    padding: "7px 10px"
  toast:
    backgroundColor: "{colors.key}"
    textColor: "{colors.key-ink}"
    rounded: "{rounded.item}"
    padding: "9px 14px"
---

# Design System: Hangar

## Overview

**Creative North Star: "The Step Sequencer"**

Hangar is a drum-machine front panel. Every project is a track, every ISO week a step, today is the playhead, and planned work is programmed steps waiting ahead of it. The enclosure is charcoal in dark mode and pale anodised aluminium in light mode. Labels are silkscreened in wide caps, step pads are small square recessed keys in fixed cells, and one reflective green LCD reads out whatever the cursor is on. The start view shelves every project by tier, and Up next is one calm column of plain text that says which project to go back to and why.

The panel is dense and quiet. Most of it is unlit hardware in two or three greys, and colour shows up only where something happened (a lit pad), is scheduled (a lit ring), or needs attention now (the one signal orange). Depth is physical but shallow: pads and segment keys carry a one-pixel bevel and sit in the panel rather than floating above it. Only things that are summoned, the command palette and the toast, cast a shadow.

Motion is a step hit. When data changes on disk, the new pads flash and settle the way a sequencer step fires. The welcome screen has one entrance: the hand goes round once in 1500ms and each week lights as it passes. Nothing else animates on its own.

**Key Characteristics:**
- Fixed 19px step cells on a week grid, with sticky track names at left and a level meter at right.
- Category colour lives in pad fills; planned work is the same hue drawn as a ring.
- One signal orange, used only for "now" and for the one project to go back to next.
- Reading views use sentence case at 14px. Silkscreen capitals stay on the wordmark and the map's printed labels.
- Rules are one pixel, drawn in translucent ink.
- Dark and light are two finishes of the same device, following the system unless one is chosen in the settings or in ⌘K.

## Colors

A two-finish hardware palette: neutral enclosure greys, four category lamps, one orange for "now", a red for overload and a fixed green LCD.

### Primary
- **Signal Orange** (`signal`, light finish `signal-light`): the playhead line and its triangle, the hand of the welcome dial, the current week number in the ruler, and the dot before the single next project, in Up next and in the map. Nothing else.

### Secondary
- **Lamp Amber** (`new`): new content. Pad fill, programmed ring, the "due soon" marker, meter segments in the normal band, caret and selection tint.
- **Lamp Green** (`fix`): fixes to existing content, plus the small "watching" dot in the folder indicator.
- **Lamp Blue** (`tech`): technical work and SEO reasons.
- **Lamp Violet** (`sponsored`): sponsored work.
- **Other lamps** (`lamp-teal`, `lamp-pink`, `lamp-lime`, `lamp-brown`): for work types the user adds. Any type can take any of the eight lamps, and the uses above are the defaults. Orange and red are not offered, because they mean "now" and trouble.

### Tertiary
- **Clip Red** (`clip`): the meter's clip segments, the "Taking more than its share" reason, error states in the problems strip.
- **Reflective LCD** (`lcd-bg` to `lcd-bg-2` gradient, `lcd-ink`): the transport readout only. It is the same in both finishes, because it is a separate part of the device.

### Neutral
- **Enclosure** (`enclosure`): the outer body, the transport bar, the welcome screen and the inside of text fields.
- **Panel** (`panel`): all views. **Panel 2** (`panel-2`): forms, the week strip and the command palette. **Raised** (`raised`): the lightest layer.
- **Ink** (`ink`, `ink-2`, `ink-3`): primary text, secondary text, and printed labels/metadata.
- **Rule** (`rule`, `rule-strong`): one-pixel dividers and control borders, as translucent ink rather than solid grey.
- **Unlit Pad** (`pad-off`, `pad-off-fut`, with `pad-hi`/`pad-lo` bevel): pads, segment keys, steppers and meter segments when unlit. The future side of the playhead is one step darker in dark mode and lighter in light mode.
- **Key** (`key`, `key-ink`): an inverted ink-on-enclosure pair for the primary button, the selected range segment, the selected palette item and the toast.

### Named Rules
**The One Orange Rule.** Signal orange marks "now" and "next", and nothing else: the playhead, the current week number, and the single project to return to. It never marks a category, a warning, a legend entry or a hover.

**The Text-Safe Rule.** Accent hues used as text go through `new-text`, `tech-text` and `clip-text`. In dark mode these equal the base lamps. In light mode they are deeper (`new-text-light`, `tech-text-light`, `clip-text-light`) because the base lamp colours are tuned for fills and are too light for small text on aluminium.

**The Key Rule.** Selection and the primary action use the inverted key pair, never a lamp colour. Lamps mean kinds of work.

## Typography

**Display Font:** Archivo Variable (with Archivo, ui-sans-serif, system-ui), loaded with its `wdth` axis.
**Body Font:** Archivo Variable at normal width.
**Label/Mono Font:** Archivo for labels; `ui-monospace, "SF Mono", Menlo` only for file paths and codes in the problems list.

**Character:** One family carries the whole panel by changing width. It is wide and heavy for the printed name plate, wide caps for silkscreen, normal for reading, and slightly condensed for the LCD so more fits on two lines.

### Hierarchy
- **Display** (800, uppercase, width 125%, 0.08em): the name on the welcome screen only. It is 5.8% of the shorter side of the window, 52px at 900px.
- **Wordmark** (800, 15px, 0.16em, uppercase, width 125%): "Hangar" in the transport.
- **Headline** (700, 30px, 1.15, -0.015em): the project to go back to. The project view's title is the same at 26px.
- **Title** (700, 16px, 1.3): section headings, with a plain count after them.
- **Body** (400, 14px, 1.45, tabular figures): everything meant to be read. Project names are 15px/650, the lead project's reasons 15px, and long texts stop at 72ch. Welcome prose is 14px/1.55 with a 62ch limit.
- **Body small** (13px): metadata, field labels, text buttons and form messages, and on the map each project's status ("47d late"). Only the map goes smaller.
- **Label** (600, 10px, 0.09em, uppercase, width 118%): silkscreen, in the map only: tier bank names, ruler months and column heads. Kind tags on tracks use the same treatment at 9px, width 112%, inside a 1px box.
- **LCD** (13px, width 92%, 650 over 550): the two readout lines.

### Named Rules
**The Reading Rule.** Anything that is a sentence, a name or a decision is at least 13px, in sentence case, at normal width. Long notes show two lines with "Show all" (four in the Shiplog).

**The Width Axis Rule.** On the map, hierarchy comes from width and case before size. Use the `wdth` axis (92, 104, 112, 118, 125) instead of adding families or large sizes.

**The Silkscreen Rule.** A silkscreen label is the heading or the control name itself, printed on the panel. It never sits above another heading as a kicker.

**The Tabular Rule.** All figures are tabular (`font-variant-numeric: tabular-nums` on body) so counts, weeks and dates line up across tracks.

## Layout

The main window is a three-row grid: a 62px transport bar, an optional problems strip, then one view at full width. The views are Projects (the start view), Up next, Schedule and Map, on ⌘1 to ⌘4.

The welcome screen opens on the first start, from the wordmark, and on every start if chosen in the settings. It has no bar. A dial as tall as the window turns the last 52 weeks into a ring around the name: one column of up to nine pads per week, in the colours and shares of its work, on a logarithmic scale. Today is at the top under the signal hand. One sentence under the name sums up the year, and a second one changes with each visit. Pointing at a week, or the left and right arrows, outlines that week in `ink` and reads it there instead. The dial gives way to the block in the lower left corner, so it is smaller in square windows. The view keys are in the lower left corner. Before a folder is chosen, the dial shows a sample year and the corner has the first step.

Projects gives every project a fixed place by tier, and the tier sets the size. Core tiles are 154px tall with an 18px name, the last work in two lines and the next publication. Growth tiles say the same in short lines. New and Maintenance are 31px rows with the name, how much is scheduled, how many ideas there are and when something was last done, and On hold is folded. Tiles fill the width up to 1600px, at least 250px each (280px for rows). A project with no work for longer than its cadence, or for 8 weeks without one, has its date in `ink` at 650 weight. Every tile says all of it on hover and to a screen reader.

Up next and Schedule are one 1080px column with 36px/32px padding. Up next opens with the lead project, then lists every other project once under its most urgent reason. A row is a 250px name column, the reasons, and "Log work" as a text button. A section with more than four projects shows the first three in full and the rest on one 33px line each: the name, the first reason and what else applies, cut with an ellipsis. "Keep in mind" folds away with its heading, and this computer remembers it. Schedule opens with two segment keys, Scheduled and Done. Done lists past work with the newest week first, eight weeks with work at a time, and "Show earlier weeks" adds eight more. Sections are 36px apart and rows are split by one-pixel rules.

A project opens over the current view at full width. The view keys stay, and a back button names the view it returns to, at the same scroll position. The header stays in place with the name, the status and "Log work". Below it come the facts in two rows on the same four columns (how the work is going, then stack, hosting and a double-width repository), the project's week strip, then two columns: SEO and Scheduled at 5 parts, the Shiplog at 6. Below 860px they stack.

The sequencer is a fixed-cell grid. Each row is a 300px name column (256px in windows up to 1040px wide, without the kind tag), one 19px column per week, and a 96px meter column. Tracks are 26px tall. Pads are 15px squares with 2px side margins. The week ruler (a 22px month row over a 20px week-number row) and the name column are sticky, so the grid scrolls in both directions under fixed labels. Tracks are grouped into tier banks, each with a 30px silkscreen header followed by a one-pixel rule that runs to the end of the grid. The playhead is an absolutely positioned 2px line placed at the fractional position of today inside the current week. Everything to its right sits on a faint 135-degree hatch, marking the programmed field.

Spacing is small and even (2, 4, 6, 7, 8, 10, 12, 14, 16, 18, 20px). The horizontal gutter for the transport and sequencer is 20px.

## Elevation & Depth

Depth is mostly tonal: enclosure, panel and panel 2 are three adjacent greys separated by one-pixel rules. Controls are recessed hardware, with a one-pixel top highlight (`pad-hi`) and bottom shade (`pad-lo`) drawn as inset shadows. A lit pad adds a soft top sheen (a white 22% to transparent gradient over the top 55%). The LCD is sunk into the transport with an inner shadow. Only summoned surfaces float.

### Shadow Vocabulary
- **Key bevel** (`box-shadow: inset 0 1px 0 var(--pad-hi), inset 0 -1px 0 var(--pad-lo)`): unlit pads, segment keys, steppers, the pads of the welcome dial.
- **Lit bevel** (`box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.2), inset 0 -1px 0 rgb(0 0 0 / 0.25)`): pads with a level.
- **LCD well** (`box-shadow: inset 0 2px 3px rgb(0 0 0 / 0.35), inset 0 0 0 1px rgb(0 0 0 / 0.35), 0 1px 0 var(--pad-hi)`): the readout.
- **Key press** (`box-shadow: inset 0 -2px 0 rgb(0 0 0 / 0.18)`, active `inset 0 1px 0 rgb(0 0 0 / 0.2)` plus 1px drop): the primary button.
- **Float** (`--shadow`: dark `0 18px 50px rgb(0 0 0 / 0.5), 0 2px 8px rgb(0 0 0 / 0.35)`; light uses `rgb(20 24 30)` at 0.22/0.12): the command palette and the toast only.

### Named Rules
**The One Pixel Rule.** Every divider, border and rule is one pixel of translucent ink. Weight comes from `rule-strong`, never from thickness. The exceptions are deliberate marks, not dividers: the 2px playhead, 2px focus outlines and 2px programmed rings.

**The Recessed Rule.** Panel controls sit in the surface with an inset bevel. They never get a drop shadow.

## Shapes

Corners are small and mechanical: 1px meter segments, 3px pads and kind tags, 4px segment keys, tracks and the LCD, 5px buttons, view keys and fields, 6px palette items and toast, 7px log well, 10px for the palette dialog. Nothing is pill-shaped except the 6px status dots. Programmed steps are rings: an inset 2px ring in the pad's own outline, or, when the pad is also lit, a 1.5px ring 3px outside it with a 5px radius. Markers are drawn in CSS: a downward triangle on the playhead, a small upward triangle under the pad where new content is due, a 2px band under late pads, and 1px by 3px ticks above pads on the cadence loop.

## Components

### Buttons
Tactile keys rather than flat links.
- **Shape:** gently squared (5px), 32px tall; small variant 26px at 12px text, for both primary and ghost.
- **Primary:** key pair (`key` / `key-ink`), 650 weight, 0 14px padding, bottom key shade.
- **Hover / Focus:** brightness 1.08 on hover; pressed moves down 1px with an inset top shade; focus is the global 2px `ink` outline at 2px offset.
- **Ghost:** transparent with a 1px `rule-strong` border and `ink-2` text, going to `ink` on hover.
- **Segment keys** (range selector): 26px unlit pads with the key bevel and `ink-2` text. The pressed segment switches to the key pair.
- **Type keys** (Schedule): segment keys with the type's 9px swatch before its name, beside Scheduled / Done. Several can be pressed at once; "All types" clears them. They wrap to a new line in narrow windows.

### Chips
- **Style:** legend and count chips are 11.5px/600 `ink-2` text after a 9px square swatch (2px radius) in the lamp colour. A planned chip is the same square drawn as a 2px inset ring.

### Cards / Containers
- **Corner Style:** 7px wells.
- **Background:** rows sit on the view with no box. The log well is `panel-2` with a 1px `rule` border, 16px padding and a 640px limit.
- **Shadow Strategy:** none (see The Recessed Rule).
- **Project tile:** a `panel-2` button with a 1px `rule` border and 7px corners, going to `raised` with a `rule-strong` border on hover. Names are 18px/700 on Core tiles, 15px/650 on Growth tiles and 14px/650 in the rows, which have only a rule above them. A swatch gives the kind of the last work, and a ring in the same hues gives the kind of the next. Core and Growth tiles put the date after the ring, with the number when more than one is scheduled; the rows have only the number. A bulb icon with a number stands for open ideas. Nothing is shown for zero, so names keep the room.
- **Status line:** a 5px block with a 6% ink tint. When late it is `ink` text on a 9% tint with a 1px `rule-strong` inset. When due soon it is `new-text` on an 11% `new` tint. A late fact below the header uses the same late block. Late means past due with nothing new scheduled in time; "No new content yet" is a plain status, never late.

### Inputs / Fields
- **Style:** text fields are `enclosure` wells with a 1px `rule-strong` border, 5px radius and 6px 8px padding. The search field is a 28px `panel` box with a 1px `rule` border and a drawn search icon.
- **Focus:** fields take a 2px outline of 60% ink at 0 offset. The search box strengthens its border to `rule-strong` and lifts its icon to `ink-2`.
- **Error:** form messages in clip red.

### Entry editing
- **Edit:** an underlined text button after the source. The form (the log well) replaces the row, so the entry stays where it was.
- **Same day:** two entries on one day get a row above them with the count and a small ghost "Merge into one".
- **Delete:** a ghost button at the right end that asks once, in place of the other buttons, with the focus on "Keep it".

### Project card form
- **Open:** a ghost "Edit details" after "Log work" opens it at the top of the project. "New project" in the bar (⌘N), a small ghost button with a plus and its label, opens it for a new project (in windows up to 1040px wide only its plus is shown), at full width over the current view with the same way back.
- **Order:** name, then what planning uses (tier, cadence, kind), then the optional details, in the log well. A new project also has an id, suggested from the name until it is typed by hand.
- **Delete project:** a ghost button at the right end of the edit form. It asks once in place of the other buttons, as for an entry, and a 13px line in `ink-2` says what goes with the project.
- **Select:** a field like any other, with the drawn chevron at the right edge.

### Unsaved changes
- **Draft note:** a form that closes without saving keeps its values. When it opens again, a 13px `ink-2` line at the top says "Your unsaved changes are back." with a "Start over" text button at the right end. If the same field changed on disk, the line says so instead.

### Settings
- **Page:** covers the view like the new project form, on ⌘, or the sliders button. First what is saved with the data, with its own Save button, then "This computer", which applies at once.
- **Work types:** one row each: a swatch with a colour select, the name, two checkboxes, and keys to move and remove. A key that cannot be used is at 35% opacity and says why on hover.

### SEO checks
- **Row:** a native 16px checkbox in a 24px hit area (accent `key`), the date, then the text. Due dates are `ink` at 650 weight.
- **Date:** a button with a `rule-strong` underline that opens the move form in place of the row.
- **Done today:** on a project page the check moves to "Closed checks" with its box ticked, so a wrong tick can be taken back. In Up next it moves to "SEO checks done today" at the end.
- **Measured checks:** the verdict stands above the text of the check, in red only when things got worse. Under the text is a table with a column for each of clicks, impressions, CTR and position, and rows for before, after and the change.
- **Closed checks:** a list of their own at the end of the tab, three until "Show all". The result comes after the question, in readable ink and never struck through.

### Clicks from Google
- **One grid:** the strip on a project page has a row each for weeks, the chart, the numbers and the work, all on the same columns. Row names sit in a column on the left, stay there when the weeks scroll, and carry the swatches, so there is no legend.
- **Numbers, always shown:** every bar has its value under it (`5.2k`), with the year earlier and the change below. Pointing at a week only adds impressions and position. Figures are 12px on the narrow width axis, and a column is at least 32px.
- **Chart:** bars are 52% ink and the year earlier is a 2px ink line. It takes no lamp colour, because lamps mean kinds of work. Its checkbox is in the row name.
- **Above it:** clicks of the last 28 days, then the change on the 28 before and on a year earlier, at 20px.
- **Room:** empty weeks at the end are left out, down to four after this one.
- **Tiles:** clicks and the change are the main figures, always in the same place: 22px on core tiles, 17px on growth ones, and in columns of fixed width in the rows below. The last work is one line under them. One note above the tiles says what the figures are.
- **Falls:** a loss of over 30% gets the tinted block of a late status. It is not red, because it is often the season. In Up next a fall is a reason in words with the clicks of both periods and a year earlier, so the row does not repeat them as figures.

### Project tabs
- **Place:** the left column under the week strip, beside the Shiplog, which is always on screen. The tabs are view keys (32px, the open one in the key pair) with a count. When something is due, the count says so ("2 due") at 700 weight.
- **Order:** Scheduled, Ideas, SEO. A new kind of section gets a tab of its own and is never stacked below another one. The tab is the section's heading, so the panel has none.
- **Choice:** stays the same from project to project. Opening a form or picking a week with scheduled entries shows the tab it belongs to. Arrow keys, Home and End move between tabs.

### Ideas
- **Row:** the SEO check row without a date: checkbox, text, and an underlined "Edit" at the right end. Newest first, and ideas done today stay struck through.
- **Form:** the log well with one text field, above the list for a new idea and in place of the row for an edit. ⌘Enter saves. Delete asks once, as in entry editing.

### Navigation
- **Transport bar:** wordmark, view keys, search, a ⌘K key cap, the settings button, the folder indicator (green live dot, folder icon, folder name) and git state. The dot is a hollow `ink-2` ring while the folder is not watched. On macOS the bar leaves 88px for the window controls and doubles as the drag region.
- **View keys:** 32px unlit pads with a count. The current view uses the key pair.
- **Map tools:** the LCD (up to 720px), the week keys and the "Weeks" range keys (13 / 26 / 52), above the map only.
- **Week keys:** Earlier, Today and Later as segment keys, also under a project's week strip. A step is 13 weeks. Later carries the count of entries scheduled after the last week shown, and a key that leads nowhere is at half opacity. In windows up to 1040px wide the map shows only the arrows.
- **Folder notice:** a strip under the bar in the error tint, with what is wrong in 600 weight, the cause below it in `ink-2`, and small ghost buttons at the right end that fix it.
- **Changes strip:** `panel-2`, under the bar, naming up to three projects changed on disk. "Show changes" lists them all with what changed. It is news, so it takes no lamp or error colour, and it stays until the projects are opened or marked as seen.
- **Command palette:** a 600px max dialog at 14vh from the top, `panel-2` with a 10px radius, `rule-strong` border and float shadow over a 38% black backdrop. It has a 15px input, silkscreen group labels at 9.5px with a plain 12px "12 of 47, type to narrow" when a group is cut at 12 rows, and the selected item in the key pair.
- **Toast:** the key pair at 12.5px/600, rising 8px into place over 220ms.

### Step Pad (signature)
The unit of the whole interface.
- **Unlit:** `pad-off` (or `pad-off-fut` past the playhead) with the key bevel, 15px, 3px radius.
- **Lit:** a mix of the category lamp into `pad-off` at 70%, 86% or 100% for activity levels 1 to 3, with the top sheen and lit bevel. Notes are 22% ink.
- **Programmed:** the lamp colour as a ring (see Shapes).
- **Hover:** brightness 1.18. **Cursor / focus:** 2px `ink` outline at 3px offset; the cursor's week number in the ruler turns `ink`, 700, with a 2px ink underline (never signal). **Picked:** 1.5px dashed `ink-2` outline.
- **Hit:** when data arrives from disk, new pads scale from 1.45 and brightness 1.9 back to rest over 700ms on `cubic-bezier(0.16, 1, 0.3, 1)`. With reduced motion the hit is a static brightness 1.6 / saturate 1.2, without scale or outline.

### LCD Readout (signature)
A two-line, 40px reflective green display above the map, the same in both finishes. Both lines are 13px; line 1 is 650 weight and line 2 is 550. It reads whatever was pointed at last, by the pointer or the keys. It is one stable `aria-hidden` node. A separate polite live region announces the keyboard cursor, so pointer hovering never speaks.

### Level Meter (signature)
Twelve 5px by 10px segments with 2px gaps: `ink-2` in the low band, `new` in the expected band and `clip` past it, plus a 1px `ink` target mark at 70% opacity. Beside it are the figures, the share in `ink` 650 and the expected one in `ink-3`. In windows up to 1040px wide only the figures stay. A track with no expected share dims the meter to 35% and has no figures.

### Map of clicks
The "Show" keys above the map switch the squares from work to clicks from Google.
- **Cell:** the number itself, 12px on the narrow width axis, at least 34px wide. The fill is up to 34% ink, by how close the week is to the best one of the same project in the weeks shown, because projects differ a thousandfold. An unfinished week has no shade.
- **Work:** a 3px stripe in the lamp colour under the number, so work and clicks can be compared week by week.
- **Room:** weeks ahead, cadence and due dates are left out. The last column has the clicks of 28 days and the change. Projects without Google data are left out and counted in the legend.
- **Legend:** a line of its own above the map in both views, at 13px, always in sight.

## Do's and Don'ts

### Do:
- **Do** keep step cells fixed at 19px and pads at 15px; scroll the grid rather than stretching cells.
- **Do** encode the kind of work only through the lamps, as fills for done work and rings for planned work.
- **Do** reserve signal orange for the playhead, the current week number and the single "next" project.
- **Do** use the `-text` variants whenever a lamp or clip colour is set as text.
- **Do** draw icons in the house set: 16px grid, single 1.5px round-capped stroke, `currentColor`, shown at 14px.
- **Do** separate surfaces with one-pixel `rule` lines and adjacent greys.
- **Do** give every motion a reduced-motion equivalent that keeps the information (brightness instead of scale).

### Don't:
- **Don't** use signal orange for legends, warnings, late markers or hover states.
- **Don't** set small text in the base `new`, `tech` or `clip` colours in the light finish.
- **Don't** put drop shadows on panel controls, pads or rows; only the palette and toast float.
- **Don't** use a silkscreen label as a kicker above a heading; the label is the heading.
- **Don't** use emoji or text glyphs as icons, or add a second icon style.
- **Don't** add a second typeface for display; change Archivo's width instead.
- **Don't** theme the LCD per finish or make it a live region.

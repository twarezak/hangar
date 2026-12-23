// The attention map, drawn as a step sequencer: one track per project, one
// step per ISO week, the playhead on today, programmed steps ahead of it.
import { newProject, openProject } from "./data";
import { h } from "./dom";
import { cadence, daysBetween, dominant, pct, total } from "./format";
import { currentCol, isLate, set, state, visibleTracks } from "./store";
import type { Cell, Kind, Track, Week } from "./types";
import { KIND_LABEL, KINDS, TIER_LABEL } from "./types";
import { colOf, weekHeads } from "./weeks";

const METER_SEGMENTS = 12;
/** The segment where a project's expected share sits. */
const METER_EXPECTED = 4;

export function level(n: number): 0 | 1 | 2 | 3 {
  if (n <= 0) return 0;
  if (n === 1) return 1;
  if (n <= 3) return 2;
  return 3;
}

function statusText(t: Track): { text: string; tone: "late" | "soon" | "ok" | "quiet" } {
  switch (t.status) {
    case "overdue":
      return { text: `${t.daysOver}d late`, tone: "late" };
    case "never":
      return { text: "no new yet", tone: "ok" };
    case "dueSoon": {
      const d = -(t.daysOver ?? 0);
      return { text: d === 0 ? "due today" : `due ${d}d`, tone: "soon" };
    }
    case "planned":
      return { text: "scheduled", tone: "ok" };
    case "ok":
      return { text: t.due ? `due ${Math.max(0, -(t.daysOver ?? 0))}d` : "", tone: "quiet" };
    case "paused":
      return { text: "paused", tone: "quiet" };
    case "noCadence":
      return { text: "no cadence", tone: "quiet" };
  }
}

/** Index of the column that contains `date`, or -1. */
export function describeCell(t: Track, w: Week, c: Cell): string {
  const parts: string[] = [];
  for (const k of KINDS) {
    if (c.done[k]) parts.push(`${c.done[k]} ${KIND_LABEL[k].toLowerCase()}`);
  }
  for (const k of KINDS) {
    if (c.planned[k]) parts.push(`${c.planned[k]} ${KIND_LABEL[k].toLowerCase()} planned`);
  }
  if (!parts.length && c.entries.length) parts.push(`${c.entries.length} note${c.entries.length > 1 ? "s" : ""}`);
  return `${t.name}, week ${w.isoWeek}: ${parts.length ? parts.join(", ") : "nothing"}`;
}

function pad(t: Track, w: Week, c: Cell, col: number, late: [number, number], dueCol: number): HTMLElement {
  const done = dominant(c.done);
  const planned = dominant(c.planned);
  const el = h("div.pad", {
    role: "gridcell",
    "data-track": t.id,
    "data-col": col,
    tabindex: -1,
    "aria-label": describeCell(t, w, c),
  });
  if (done) {
    // New content always shows as new: it is what the cadence tracks.
    el.dataset.k = (c.done.new ?? 0) > 0 ? "new" : done;
    el.dataset.lvl = String(level(total(c.done)));
  } else if (c.entries.length && !planned) {
    el.dataset.k = "note";
  }
  if (planned) el.dataset.pk = (c.planned.new ?? 0) > 0 ? "new" : planned;
  if (w.future) el.classList.add("fut");
  if (w.current) el.classList.add("cur");
  if (col >= late[0] && col <= late[1]) el.classList.add("late");
  if (col === dueCol) el.classList.add("due");
  if (state.hits.has(`${t.id}|${col}`)) el.classList.add("hit");
  const isCursor = state.cursor?.track === t.id && state.cursor.col === col;
  if (isCursor) {
    el.classList.add("cursor");
    el.tabIndex = 0;
  }
  if (state.project === t.id && state.selectedCol === col) el.classList.add("picked");
  return el;
}

function meter(t: Track): HTMLElement {
  const ratio = t.expectedShare > 0 ? t.share / t.expectedShare : 0;
  const lit = t.share > 0 ? Math.max(1, Math.min(METER_SEGMENTS, Math.round(ratio * METER_EXPECTED))) : 0;
  const segs = Array.from({ length: METER_SEGMENTS }, (_, i) => {
    const zone = i < METER_EXPECTED ? "lo" : i < METER_EXPECTED * 2 ? "mid" : "clip";
    return h(`i.seg.${zone}`, { "data-on": i < lit ? "1" : null });
  });
  const label =
    t.balance === "none"
      ? `${t.name}: not counted`
      : `${t.name}: ${pct(t.share)} of recent work, expected about ${pct(t.expectedShare)}`;
  return h(
    "div.meter",
    { role: "gridcell", "aria-label": label, "data-balance": t.balance, title: label },
    h("span.segs", null, segs),
  );
}

/** The last column that is not ahead of today; -1 when all of them are. */
const lastPast = (weeks: Week[]) => weeks.filter((w) => !w.future).length - 1;

function duePart(t: Track, weeks: Week[]): { late: [number, number]; dueCol: number } {
  const dueCol = t.status === "paused" || t.status === "noCadence" ? -1 : colOf(weeks, t.due);
  // Steps between the due date and today, while nothing new has landed.
  let late: [number, number] = [-1, -2];
  if (isLate(t) && t.due) {
    // The due date can be before the weeks shown, or after them.
    const from = dueCol >= 0 ? dueCol : t.due < weeks[0].monday ? 0 : weeks.length;
    late = [from, lastPast(weeks)];
  }
  return { late, dueCol };
}

/** One project's pads for its own view; arrows move from the current week. */
export function projectPads(t: Track, weeks: Week[]): HTMLElement[] {
  const { late, dueCol } = duePart(t, weeks);
  const focusCol = state.selectedCol ?? Math.max(0, currentCol());
  return t.cells.map((c, i) => {
    const el = pad(t, weeks[i], c, i, late, dueCol);
    // The map's cursor means nothing here.
    el.classList.remove("cursor");
    el.title = describeCell(t, weeks[i], c);
    el.tabIndex = i === focusCol ? 0 : -1;
    return el;
  });
}

function trackRow(t: Track, weeks: Week[]): HTMLElement {
  const { late, dueCol } = duePart(t, weeks);
  const st = statusText(t);
  const name = h(
    "button.track-name",
    {
      role: "rowheader",
      type: "button",
      "data-track": t.id,
      "data-focus": `proj|${t.id}`,
      title: `Open ${t.name}`,
      onclick: () => openProject(t.id),
    },
    h("span.nm", null, t.name),
    t.kind !== "site" ? h("span.kind", null, t.kind) : null,
    h("span.cad", { title: t.cadence > 0 ? `New content every ${t.cadence} weeks` : "No cadence" }, cadence(t.cadence)),
    h(`span.st.${st.tone}`, null, st.text),
  );
  const row = h(
    "div.track",
    {
      role: "row",
      "data-track": t.id,
      "data-status": t.status,
      class: [t.id === nextId() ? "next" : ""].filter(Boolean).join(" "),
    },
    name,
    ...t.cells.map((c, i) => pad(t, weeks[i], c, i, late, dueCol)),
    meter(t),
  );
  return row;
}

let cachedNext: string | null = null;
function nextId(): string | null {
  return cachedNext;
}

function ruler(weeks: Week[]): HTMLElement {
  return h(
    "div.ruler",
    { "aria-hidden": "true" },
    h("div.corner", { style: "grid-row: 1 / span 2" }, h("span.lbl", null, "Project"), h("span.lbl", null, "Due")),
    ...weekHeads(weeks, 2),
    h("div.meter-head", { style: `grid-column: ${weeks.length + 2}; grid-row: 1 / span 2` }, h("span.lbl", null, "Share"), h("span.sub", null, "8 wk")),
  );
}

export function renderSequencer(root: HTMLElement) {
  const snap = state.snap;
  if (!snap) return;
  const { weeks } = snap.map;
  const cur = currentCol();
  cachedNext = snap.next[0]?.site ?? null;
  const tracks = visibleTracks();
  const frac = (daysBetween(weeks[cur]?.monday ?? snap.map.today, snap.map.today) + 0.5) / 7;

  const banks: HTMLElement[] = [];
  const tiers = Array.from(new Set(snap.map.tracks.map((t) => t.tier)));
  for (const tier of tiers) {
    const all = snap.map.tracks.filter((t) => t.tier === tier);
    const shown = tracks.filter((t) => t.tier === tier);
    if (tier === "hold" && !state.filter) {
      banks.push(
        h(
          "div.bank.hold",
          { role: "rowgroup", "aria-label": TIER_LABEL[tier] },
          h(
            "button.bank-head",
            { type: "button", "aria-expanded": state.showHold ? "true" : "false", "data-focus": "hold", onclick: () => set({ showHold: !state.showHold }) },
            h("span.lbl", null, TIER_LABEL[tier]),
            h("span.count", null, String(state.showHold ? shown.length : all.length)),
            h("span.hint", null, state.showHold ? "Hide" : "Show"),
          ),
          ...shown.map((t) => trackRow(t, weeks)),
        ),
      );
      continue;
    }
    if (!shown.length) continue;
    banks.push(
      h(
        "div.bank",
        { role: "rowgroup", "aria-label": TIER_LABEL[tier] },
        h("div.bank-head", null, h("span.lbl", null, TIER_LABEL[tier]), h("span.count", null, String(shown.length))),
        ...shown.map((t) => trackRow(t, weeks)),
      ),
    );
  }

  const empty =
    tracks.length === 0
      ? h(
          "div.seq-empty",
          null,
          state.filter
            ? h("p", null, `No project matches “${state.filter}”.`)
            : [h("p", null, "No projects yet. Add one here, or put a card in sites/ and it appears by itself."), h("button.primary", { type: "button", onclick: newProject }, "New project")],
        )
      : null;

  const grid = h(
    "div.seq-grid",
    {
      role: "grid",
      "aria-label": "Attention map: projects by ISO week",
      "aria-rowcount": tracks.length,
      style: `--cols: ${weeks.length}; --cur: ${lastPast(weeks)}; --frac: ${frac.toFixed(3)}`,
    },
    ruler(weeks),
    ...banks,
    empty,
    cur >= 0 ? h("div.playhead", { "aria-hidden": "true" }) : null,
    lastPast(weeks) < weeks.length - 1 ? h("div.future-field", { "aria-hidden": "true" }) : null,
  );
  root.replaceChildren(grid, legend());
}

function legend(): HTMLElement {
  const sw = (k: Kind | "plan" | "late") =>
    h("span.lg", null, h(`i.sw.${k}`, { "aria-hidden": "true" }), k === "plan" ? "Scheduled" : k === "late" ? "Past due" : KIND_LABEL[k]);
  return h(
    "div.legend",
    null,
    ...KINDS.map((k) => sw(k)),
    sw("plan"),
    sw("late"),
    h("span.lg.meter-key", null, h("i.sw.meter", { "aria-hidden": "true" }), "Share of work vs. tier (mark = expected)"),
  );
}

/** Keeps a pad size that fills the width, within readable bounds. */
export function fitSteps(scroller: HTMLElement) {
  const cols = state.snap?.map.weeks.length ?? 39;
  const styles = getComputedStyle(scroller);
  const names = parseFloat(styles.getPropertyValue("--names")) || 256;
  const meterW = parseFloat(styles.getPropertyValue("--meter")) || 92;
  const avail = scroller.clientWidth - names - meterW - 40;
  const step = Math.max(15, Math.min(26, Math.floor(avail / cols)));
  scroller.style.setProperty("--step", `${step}px`);
}

/** When the map is wider than the window, keep today and the schedule in view. */
export function scrollToNow(scroller: HTMLElement) {
  requestAnimationFrame(() => {
    scroller.scrollLeft = scroller.scrollWidth;
  });
}

/** Columns where new content should land, every `cadence` weeks from the last. */
export function loopCols(t: Track, weeks: Week[]): number[] {
  if (t.cadence <= 0 || !t.lastNew || t.status === "paused") return [];
  const step = Math.max(1, Math.round(t.cadence));
  const start = colOf(weeks, t.lastNew);
  const out: number[] = [];
  // History may begin before the visible range: walk forward from the last hit.
  const first = start >= 0 ? start : -Math.ceil(daysBetween(t.lastNew, weeks[0].monday) / 7);
  for (let c = first + step; c < weeks.length; c += step) if (c >= 0) out.push(c);
  return out;
}

/** Marks the cadence loop on one track and the cursor's week in the ruler. */
export function markFocus(root: HTMLElement, trackId: string | null, col: number | null) {
  root.querySelectorAll(".pad.loop").forEach((p) => p.classList.remove("loop"));
  root.querySelectorAll(".wk.cursor-col").forEach((w) => w.classList.remove("cursor-col"));
  const snap = state.snap;
  if (!snap) return;
  const t = trackId ? snap.map.tracks.find((x) => x.id === trackId) : undefined;
  if (t) {
    for (const c of loopCols(t, snap.map.weeks)) {
      const pad = root.querySelector<HTMLElement>(`.pad[data-track="${CSS.escape(t.id)}"][data-col="${c}"]`);
      if (pad && !pad.classList.contains("late") && !pad.classList.contains("due")) pad.classList.add("loop");
    }
  }
  if (col !== null) root.querySelectorAll<HTMLElement>(".wk")[col]?.classList.add("cursor-col");
}

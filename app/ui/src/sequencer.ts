// The attention map, drawn as a step sequencer: one track per project, one
// step per ISO week, the playhead on today, programmed steps ahead of it.
import { h } from "./dom";
import { cadence, daysBetween, dominant, month, parse, pct, total } from "./format";
import { currentCol, set, state, visibleTracks } from "./store";
import type { Cell, Kind, Tier, Track, Week } from "./types";
import { KIND_LABEL, KINDS } from "./types";

const TIER_LABEL: Record<Tier, string> = {
  core: "Core",
  growth: "Growth",
  new: "New",
  maint: "Maintenance",
  hold: "On hold",
};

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
      return { text: "no new yet", tone: "late" };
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
export function colOf(weeks: Week[], date: string | null): number {
  if (!date) return -1;
  const first = weeks[0]?.monday;
  if (!first) return -1;
  const d = daysBetween(first, date);
  if (d < 0) return -1;
  const i = Math.floor(d / 7);
  return i < weeks.length ? i : -1;
}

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
  if (state.selected === t.id && state.selectedCol === col) el.classList.add("picked");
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

function trackRow(t: Track, weeks: Week[], cur: number): HTMLElement {
  const dueCol = t.status === "paused" || t.status === "noCadence" ? -1 : colOf(weeks, t.due);
  // Steps between the due date and today, while nothing new has landed.
  let late: [number, number] = [-1, -2];
  if (t.status === "overdue" && t.due) {
    const from = dueCol >= 0 ? dueCol : 0;
    late = [from, cur];
  }
  const st = statusText(t);
  const name = h(
    "button.track-name",
    {
      role: "rowheader",
      type: "button",
      "data-track": t.id,
      "aria-pressed": state.selected === t.id ? "true" : "false",
      onclick: () => set({ selected: t.id, selectedCol: null, logFor: null }),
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
      class: [state.selected === t.id ? "sel" : "", t.id === nextId() ? "next" : ""].filter(Boolean).join(" "),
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
  const months: HTMLElement[] = [];
  let start = 0;
  for (let i = 1; i <= weeks.length; i++) {
    // A week belongs to the month its Thursday falls in, as ISO weeks do.
    const m = (w: Week) => month(thursday(w));
    if (i === weeks.length || m(weeks[i]) !== m(weeks[start])) {
      const span = i - start;
      months.push(
        h(
          "div.month",
          { style: `grid-column: ${start + 2} / span ${span}`, "data-alt": String(months.length % 2) },
          span >= 2 ? m(weeks[start]) : "",
        ),
      );
      start = i;
    }
  }
  const nums = weeks.map((w, i) =>
    h(
      "div.wk",
      { style: `grid-column: ${i + 2}`, class: [w.current ? "cur" : "", w.future ? "fut" : ""].join(" ") },
      String(w.isoWeek),
    ),
  );
  return h(
    "div.ruler",
    { "aria-hidden": "true" },
    h("div.corner", { style: "grid-row: 1 / span 2" }, h("span.lbl", null, "Project"), h("span.lbl", null, "Due")),
    ...months,
    ...nums,
    h("div.meter-head", { style: `grid-column: ${weeks.length + 2}; grid-row: 1 / span 2` }, h("span.lbl", null, "Share"), h("span.sub", null, "8 wk")),
  );
}

function thursday(w: Week): string {
  const d = parse(w.monday);
  d.setUTCDate(d.getUTCDate() + 3);
  return d.toISOString().slice(0, 10);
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
            { type: "button", "aria-expanded": state.showHold ? "true" : "false", onclick: () => set({ showHold: !state.showHold }) },
            h("span.lbl", null, TIER_LABEL[tier]),
            h("span.count", null, String(state.showHold ? shown.length : all.length)),
            h("span.hint", null, state.showHold ? "Hide" : "Show"),
          ),
          ...shown.map((t) => trackRow(t, weeks, cur)),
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
        ...shown.map((t) => trackRow(t, weeks, cur)),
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
            : h("p", null, "No projects yet. Add a card to sites/ (for example sites/example.com.json with a name and a cadence) and it appears here."),
        )
      : null;

  const grid = h(
    "div.seq-grid",
    {
      role: "grid",
      "aria-label": "Attention map: projects by ISO week",
      "aria-rowcount": tracks.length,
      style: `--cols: ${weeks.length}; --cur: ${cur}; --frac: ${frac.toFixed(3)}`,
    },
    ruler(weeks),
    ...banks,
    empty,
    cur >= 0 ? h("div.playhead", { "aria-hidden": "true" }) : null,
    cur >= 0 ? h("div.future-field", { "aria-hidden": "true" }) : null,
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

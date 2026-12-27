// The week map: every project by ISO week, with the LCD readout above it.
import { openProject, showWeeks } from "./data";
import { h, keepFocus } from "./dom";
import { addDays, cadence, monday, pct, relative, short, weekSpan } from "./format";
import { describePad, fitSteps, legend, mapTracks, mapWeeks, markFocus, renderSequencer, scrollToNow, showsTraffic } from "./sequencer";
import { change, clicks, siteWeek, summary } from "./traffic";
import { currentCol, isLate, set, setMapShows, state, track } from "./store";
import type { Cursor, State } from "./store";
import { kinds } from "./kinds";
import { weekKeys } from "./window";

/** What was pointed at last, by the pointer or the keys, if the filter still shows it. */
function pointed(): Cursor | State["hover"] {
  const at = state.hover ?? state.cursor;
  return at && mapTracks().some((t) => t.id === at.track) ? at : null;
}

function lcdLines(): [string, string] {
  const snap = state.snap;
  const lines: [string, string] = ["", ""];
  const focus = pointed();
  const t = track(focus?.track);
  if (snap && t && focus && focus.col !== null) {
    const w = snap.map.weeks[focus.col];
    const c = t.cells[focus.col];
    lines[0] = `${t.name}  ·  W${w.isoWeek}  ${weekSpan(w.monday)}${w.future ? "  ·  ahead" : w.current ? "  ·  this week" : ""}`;
    const parts = kinds().flatMap(({ id, name }) => {
      const out: string[] = [];
      if (c.done[id]) out.push(`${name.toUpperCase()} ${c.done[id]}`);
      if (c.planned[id]) out.push(`${name.toUpperCase()} ${c.planned[id]} SCHEDULED`);
      return out;
    });
    const google = showsTraffic() ? siteWeek(t.id, w.monday) : null;
    if (showsTraffic()) {
      const { now, year } = google ?? {};
      const by = now?.days === 7 ? change(now.clicks, year?.clicks) : null;
      lines[1] = [
        now ? `${clicks(now.clicks)}${now.days < 7 ? " so far" : ""}` : "No data",
        year ? `${clicks(year.clicks)} a year earlier${by ? ` (${by})` : ""}` : null,
        now?.position ? `position ${now.position.toFixed(1)}` : null,
        parts.length ? `work: ${parts.join(", ")}` : null,
      ]
        .filter(Boolean)
        .join("  ·  ")
        .toUpperCase();
      return lines;
    }
    const notes = c.entries.map((id) => snap.entries[id]?.note).filter(Boolean);
    lines[1] = parts.length || notes.length ? [parts.join("  "), notes.join(" / ")].filter(Boolean).join("  —  ") : "No work logged this week";
  } else if (snap && t) {
    lines[0] = `${t.name}  ·  ${t.tier.toUpperCase()}  ·  EVERY ${cadence(t.cadence).toUpperCase()}`;
    const google = showsTraffic() ? state.traffic?.[t.id] : undefined;
    lines[1] = google ? summary(google).toUpperCase() : [
      t.lastNew ? `LAST NEW ${short(t.lastNew)} (${relative(t.lastNew, snap.map.today)})` : "NO NEW CONTENT YET",
      t.due ? `DUE ${short(t.due)}` : null,
      t.balance !== "none" ? `SHARE ${pct(t.share)} / EXP ${pct(t.expectedShare)}` : null,
    ]
      .filter(Boolean)
      .join("  ·  ");
  } else if (snap && showsTraffic()) {
    const all = mapTracks().flatMap((x) => state.traffic?.[x.id] ?? []);
    const sum = (of: (x: (typeof all)[number]) => number) => all.reduce((n, x) => n + of(x), 0);
    lines[0] = `CLICKS FROM GOOGLE  ·  ${all.length} PROJECTS`;
    lines[1] = `${clicks(sum((x) => x.last.clicks))} in 28 days  ·  ${clicks(sum((x) => x.before?.clicks ?? 0))} in the 28 before  ·  ${sum((x) => (x.fell ? 1 : 0))} fell`.toUpperCase();
  } else if (snap) {
    const { weeks, today } = snap.map;
    const cur = weeks[currentCol()];
    const late = snap.map.tracks.filter(isLate).length;
    const never = snap.map.tracks.filter((x) => x.status === "never").length;
    const units = snap.map.tracks.reduce((n, x) => n + x.units, 0);
    const thisWeek = snap.scheduled.filter((s) => s.date <= addDays(monday(today), 13)).length;
    lines[0] = `${cur ? `W${cur.isoWeek}  ${weekSpan(cur.monday)}` : `${short(weeks[0].monday)} – ${short(addDays(weeks[weeks.length - 1].monday, 6))}`}  ·  ${snap.map.tracks.length} PROJECTS`;
    lines[1] = `${late} LATE  ·  ${never ? `${never} WITH NO NEW CONTENT  ·  ` : ""}${snap.scheduled.length} SCHEDULED (${thisWeek} BY NEXT WEEK)  ·  ${units} UNITS IN 8 WEEKS`;
  } else {
    lines[0] = "HANGAR";
    lines[1] = "NO DATA FOLDER";
  }
  return lines;
}

const lcdL1 = h("span.l1");
const lcdL2 = h("span.l2");
const lcdNode = h("div.lcd", { "aria-hidden": "true" }, lcdL1, lcdL2);
const liveRegion = h("div.sr", { role: "status", "aria-live": "polite" });

function updateLcd() {
  const [a, b] = lcdLines();
  lcdL1.textContent = a;
  lcdL2.textContent = b;
}

function rangeSwitch(): HTMLElement {
  const opt = (n: number) =>
    h(
      "button.seg-btn",
      { type: "button", "aria-pressed": state.back === n ? "true" : "false", "data-focus": `weeks|${n}`, onclick: () => set({ back: n }) },
      `${n}`,
    );
  return h("div.range", { role: "group", "aria-label": "Weeks of history" }, h("span.lbl", null, "Weeks"), opt(13), opt(26), opt(52));
}

/** Work or clicks in the squares. Without an archive there is nothing to choose. */
function showsSwitch(): HTMLElement | null {
  if (!state.traffic) return null;
  const pick = (v: State["mapShows"]) => {
    setMapShows(v);
    // Weeks ahead have no clicks.
    if (v === "traffic" && state.shift > 0) void showWeeks(0);
  };
  const opt = (v: State["mapShows"], label: string) => h("button.seg-btn", { type: "button", "aria-pressed": String(state.mapShows === v), "data-focus": `shows|${v}`, onclick: () => pick(v) }, label);
  return h("div.range", { role: "group", "aria-label": "What the map shows" }, h("span.lbl", null, "Show"), opt("work", "Work"), opt("traffic", "Clicks"));
}

export const seqRoot = h("div.seq-scroll", { tabindex: -1 });
const tools = h("div.map-tools");
export const mapRoot = h("main.view.map", { "aria-label": "Map: projects by week" }, tools, seqRoot, liveRegion);

function openCell(site: string, col: number) {
  openProject(site, { week: state.snap?.map.weeks[col]?.monday ?? null });
}

let lastAnnounced = "";
export function renderLcd() {
  updateLcd();
  const focus = pointed();
  markFocus(seqRoot, focus?.track ?? null, focus?.col ?? null);
  // Announce only what the keyboard cursor points at, not pointer movement.
  if (state.cursor && !state.hover && document.activeElement?.classList.contains("pad")) {
    const text = `${lcdL1.textContent}. ${lcdL2.textContent}`;
    if (text !== lastAnnounced) liveRegion.textContent = lastAnnounced = text;
  }
}

export function renderMap(fresh: boolean) {
  const hadPad = document.activeElement?.classList.contains("pad");
  const first = fresh || !seqRoot.firstChild;
  keepFocus(mapRoot, () => {
    tools.replaceChildren(lcdNode, h("div.map-keys", null, showsSwitch(), weekKeys(showsTraffic() ? [] : (state.snap?.scheduled ?? []).map((s) => s.date), showsTraffic()), rangeSwitch()), legend());
    renderSequencer(seqRoot);
  });
  fitSteps(seqRoot);
  if (first) scrollToNow(seqRoot);
  enterAtToday();
  if (hadPad) focusCursor();
  renderLcd();
}

new ResizeObserver(() => fitSteps(seqRoot)).observe(seqRoot);

// ---------- Step cursor (keyboard) ----------

/** Tab always finds one pad: the cursor, or today in the first project. */
function enterAtToday() {
  if (seqRoot.querySelector('.pad[tabindex="0"]')) return;
  const pad = seqRoot.querySelector<HTMLElement>(`.pad[data-col="${Math.max(0, currentCol())}"]`);
  if (pad) pad.tabIndex = 0;
}

export function focusCursor() {
  const c = state.cursor;
  if (!c) return;
  const el = seqRoot.querySelector<HTMLElement>(`.pad[data-track="${CSS.escape(c.track)}"][data-col="${c.col}"]`);
  if (!el) return;
  seqRoot.querySelectorAll('.pad.cursor, .pad[tabindex="0"]').forEach((p) => {
    p.classList.remove("cursor");
    (p as HTMLElement).tabIndex = -1;
  });
  el.classList.add("cursor");
  el.tabIndex = 0;
  el.focus({ preventScroll: false });
}

const onPad = () => document.activeElement?.classList.contains("pad") ?? false;
const focusedName = () => document.activeElement?.closest<HTMLElement>(".track-name") ?? null;

function moveCursor(dRow: number, dCol: number, absolute?: "home" | "end") {
  const tracks = mapTracks();
  if (!tracks.length || !state.snap) return;
  const cols = mapWeeks().length;
  const name = focusedName();
  if (name && dRow) {
    const names = [...seqRoot.querySelectorAll<HTMLElement>(".track-name")];
    names[names.indexOf(name) + dRow]?.focus();
    return;
  }
  const today = Math.max(0, currentCol());
  const first = { track: tracks[0].id, col: today };
  const known = state.cursor && tracks.some((t) => t.id === state.cursor?.track) ? state.cursor : first;
  const cur = name ? { track: name.dataset.track!, col: today } : known;
  // From outside the pads, the first arrow only enters them.
  if (!onPad()) dRow = dCol = 0;
  // Past the edge the weeks move on under the cursor.
  if (dCol && (cur.col + dCol < 0 || cur.col + dCol >= cols)) {
    void showWeeks(state.shift + dCol).then((moved) => moved && onPad() && moveCursor(0, dCol));
    return;
  }
  let row = Math.max(0, tracks.findIndex((t) => t.id === cur.track));
  let col = cur.col;
  row = Math.max(0, Math.min(tracks.length - 1, row + dRow));
  col = absolute === "home" ? 0 : absolute === "end" ? cols - 1 : Math.max(0, Math.min(cols - 1, col + dCol));
  set({ cursor: { track: tracks[row].id, col }, hover: null });
  focusCursor();
}

seqRoot.addEventListener("keydown", (e) => {
  const map: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  if (map[e.key]) {
    moveCursor(...map[e.key]);
    e.preventDefault();
  } else if (e.key === "Home" || e.key === "End") {
    moveCursor(0, 0, e.key === "Home" ? "home" : "end");
    e.preventDefault();
  } else if (e.key === "Enter" && state.cursor && onPad()) {
    openCell(state.cursor.track, state.cursor.col);
    e.preventDefault();
  } else if (e.key.toLowerCase() === "l" && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const site = focusedName()?.dataset.track ?? (onPad() ? state.cursor?.track : undefined);
    if (!site) return;
    openProject(site, { log: true });
    e.preventDefault();
  }
});

seqRoot.addEventListener("focusin", (e) => {
  const el = e.target as HTMLElement;
  if (el.classList.contains("pad") && el.dataset.track) {
    const c = { track: el.dataset.track, col: Number(el.dataset.col) };
    if (state.cursor?.track !== c.track || state.cursor.col !== c.col) set({ cursor: c, hover: null });
  }
});

// Scrolling with the keys slides pads under a resting pointer, which fires
// pointerover too. Only a pointer that moved takes the readout over.
let restsAt = "";
const spot = (e: PointerEvent) => `${e.screenX},${e.screenY}`;
seqRoot.addEventListener("pointermove", (e) => (restsAt = spot(e)));
seqRoot.addEventListener("pointerover", (e) => {
  if (spot(e) === restsAt) return;
  restsAt = spot(e);
  const el = (e.target as HTMLElement).closest<HTMLElement>(".pad, .track-name");
  if (!el?.dataset.track) return;
  const col = el.classList.contains("pad") ? Number(el.dataset.col) : null;
  if (state.hover?.track !== el.dataset.track || state.hover.col !== col) set({ hover: { track: el.dataset.track, col } as State["hover"] });
});
seqRoot.addEventListener("pointerleave", () => set({ hover: null }));

seqRoot.addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>(".pad");
  if (!el?.dataset.track) return;
  const col = Number(el.dataset.col);
  set({ cursor: { track: el.dataset.track, col } });
  openCell(el.dataset.track, col);
});

// Tooltip text on demand, so 1,800 pads don't carry a title each.
seqRoot.addEventListener("pointerenter", (e) => {
  const el = e.target as HTMLElement;
  if (!el.classList?.contains("pad") || el.title || !state.snap) return;
  const t = track(el.dataset.track);
  const col = Number(el.dataset.col);
  if (t) el.title = describePad(t, state.snap.map.weeks[col], t.cells[col]);
}, true);

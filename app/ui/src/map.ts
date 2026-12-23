// The week map: every project by ISO week, with the LCD readout above it.
import { openProject } from "./data";
import { focusIn, h } from "./dom";
import { cadence, pct, relative, short, weekSpan } from "./format";
import { describeCell, fitSteps, markFocus, renderSequencer, scrollToNow } from "./sequencer";
import { currentCol, isLate, set, state, track, visibleTracks } from "./store";
import type { State } from "./store";
import { KIND_LABEL, KINDS } from "./types";
import { colOf } from "./weeks";

function lcdLines(): [string, string] {
  const snap = state.snap;
  const lines: [string, string] = ["", ""];
  const focus = state.cursor ?? state.hover;
  const t = track(focus?.track);
  if (snap && t && focus && focus.col !== null) {
    const w = snap.map.weeks[focus.col];
    const c = t.cells[focus.col];
    lines[0] = `${t.name}  ·  W${w.isoWeek}  ${weekSpan(w.monday)}${w.future ? "  ·  ahead" : w.current ? "  ·  this week" : ""}`;
    const parts = KINDS.flatMap((k) => {
      const out: string[] = [];
      if (c.done[k]) out.push(`${KIND_LABEL[k].toUpperCase()} ${c.done[k]}`);
      if (c.planned[k]) out.push(`${KIND_LABEL[k].toUpperCase()} ${c.planned[k]} SCHEDULED`);
      return out;
    });
    const notes = c.entries.map((id) => snap.entries[id]?.note).filter(Boolean);
    lines[1] = parts.length || notes.length ? [parts.join("  "), notes.join(" / ")].filter(Boolean).join("  —  ") : "No work logged this week";
  } else if (snap && t) {
    lines[0] = `${t.name}  ·  ${t.tier.toUpperCase()}  ·  EVERY ${cadence(t.cadence).toUpperCase()}`;
    lines[1] = [
      t.lastNew ? `LAST NEW ${short(t.lastNew)} (${relative(t.lastNew, snap.map.today)})` : "NO NEW CONTENT YET",
      t.due ? `DUE ${short(t.due)}` : null,
      t.balance !== "none" ? `SHARE ${pct(t.share)} / EXP ${pct(t.expectedShare)}` : null,
    ]
      .filter(Boolean)
      .join("  ·  ");
  } else if (snap) {
    const cur = snap.map.weeks[currentCol()];
    const late = snap.map.tracks.filter(isLate).length;
    const never = snap.map.tracks.filter((x) => x.status === "never").length;
    const thisWeek = snap.scheduled.filter((s) => cur && colOf(snap.map.weeks, s.date) <= currentCol() + 1).length;
    lines[0] = `W${cur?.isoWeek ?? "?"}  ${cur ? weekSpan(cur.monday) : ""}  ·  ${snap.map.tracks.length} PROJECTS`;
    lines[1] = `${late} LATE  ·  ${never ? `${never} WITH NO NEW CONTENT  ·  ` : ""}${snap.scheduled.length} SCHEDULED (${thisWeek} BY NEXT WEEK)  ·  ${snap.map.totalUnits} UNITS OF WORK IN 8 WEEKS`;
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
      { type: "button", "aria-pressed": state.back === n ? "true" : "false", onclick: () => set({ back: n }) },
      `${n}`,
    );
  return h("div.range", { role: "group", "aria-label": "Weeks of history" }, h("span.lbl", null, "Weeks"), opt(13), opt(26), opt(52));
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
  const focus = state.cursor ?? state.hover;
  markFocus(seqRoot, focus?.track ?? null, state.cursor?.col ?? (state.hover?.col ?? null));
  // Announce only what the keyboard cursor points at, not pointer movement.
  if (state.cursor && document.activeElement?.classList.contains("pad")) {
    const text = `${lcdL1.textContent}. ${lcdL2.textContent}`;
    if (text !== lastAnnounced) liveRegion.textContent = lastAnnounced = text;
  }
}

export function renderMap(fresh: boolean) {
  const active = document.activeElement;
  const hadPad = active?.classList.contains("pad");
  const onName = active instanceof HTMLElement && seqRoot.contains(active) ? active.dataset.focus : undefined;
  const first = fresh || !seqRoot.firstChild;
  tools.replaceChildren(lcdNode, rangeSwitch());
  renderSequencer(seqRoot);
  fitSteps(seqRoot);
  if (first) scrollToNow(seqRoot);
  enterAtToday();
  if (hadPad) focusCursor();
  else if (onName) focusIn(seqRoot, onName);
  renderLcd();
}

new ResizeObserver(() => fitSteps(seqRoot)).observe(seqRoot);

// ---------- Step cursor (keyboard) ----------

/** Tab always finds one pad: the cursor, or today in the first project. */
function enterAtToday() {
  if (seqRoot.querySelector('.pad[tabindex="0"]')) return;
  const pad = seqRoot.querySelector<HTMLElement>(`.pad[data-col="${currentCol()}"]`);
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
  const tracks = visibleTracks();
  if (!tracks.length || !state.snap) return;
  const cols = state.snap.map.weeks.length;
  const name = focusedName();
  if (name && dRow) {
    const names = [...seqRoot.querySelectorAll<HTMLElement>(".track-name")];
    names[names.indexOf(name) + dRow]?.focus();
    return;
  }
  const first = { track: tracks[0].id, col: currentCol() };
  const known = state.cursor && tracks.some((t) => t.id === state.cursor?.track) ? state.cursor : first;
  const cur = name ? { track: name.dataset.track!, col: currentCol() } : known;
  // From outside the pads, the first arrow only enters them.
  if (!onPad()) dRow = dCol = 0;
  let row = Math.max(0, tracks.findIndex((t) => t.id === cur.track));
  let col = cur.col;
  row = Math.max(0, Math.min(tracks.length - 1, row + dRow));
  col = absolute === "home" ? 0 : absolute === "end" ? cols - 1 : Math.max(0, Math.min(cols - 1, col + dCol));
  set({ cursor: { track: tracks[row].id, col } });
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
    if (state.cursor?.track !== c.track || state.cursor.col !== c.col) set({ cursor: c });
  }
});

seqRoot.addEventListener("pointerover", (e) => {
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
  if (t) el.title = describeCell(t, state.snap.map.weeks[col], t.cells[col]);
}, true);

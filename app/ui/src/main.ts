import "@fontsource-variable/archivo/wdth.css";
import "./styles.css";

import { api } from "./api";
import { h, icon } from "./dom";
import { cadence, pct, relative, short, weekSpan } from "./format";
import { openPalette } from "./palette";
import { renderRail } from "./rail";
import { closeEntryForm } from "./entries";
import { closeSeoForm } from "./seo";
import { colOf, describeCell, fitSteps, markFocus, renderSequencer, scrollToNow } from "./sequencer";
import { currentCol, set, state, subscribe, track, visibleTracks } from "./store";
import type { State } from "./store";
import { KIND_LABEL, KINDS } from "./types";

const app = document.getElementById("app")!;
if (api.inTauri) document.documentElement.classList.add("tauri");

// ---------- Loading ----------

export async function refresh(changed: string[] = []) {
  try {
    const before = state.snap;
    const snap = await api.snapshot(state.back, state.ahead);
    const hits = new Set<string>();
    if (before && changed.length) {
      for (const file of changed) {
        const m = file.match(/^entries[\\/](.+)\.json$/);
        const e = m ? snap.entries[m[1]] : undefined;
        if (!e) continue;
        const col = colOf(snap.map.weeks, e.date);
        if (col >= 0) hits.add(`${e.site}|${col}`);
      }
    }
    set({ snap, loadError: null, hits });
    if (hits.size) setTimeout(() => set({ hits: new Set() }), 1200);
    void api.git().then((git) => set({ git }));
  } catch (err) {
    set({ loadError: String(err) });
  }
}

/** After a write: says what changed and shows the new data at once. */
export async function saved(toast: string, files: string[]) {
  set({ toast });
  await refresh(files);
}

export async function chooseFolder() {
  try {
    const dir = await api.chooseFolder();
    if (!dir) return;
    set({ session: { dataDir: dir, error: null }, selected: null, cursor: null });
    await refresh();
  } catch (err) {
    set({ session: { dataDir: state.session?.dataDir ?? null, error: String(err) } });
  }
}

// ---------- Transport bar ----------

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
    const late = snap.map.tracks.filter((x) => x.status === "overdue" || x.status === "never").length;
    const thisWeek = snap.scheduled.filter((s) => cur && colOf(snap.map.weeks, s.date) <= currentCol() + 1).length;
    lines[0] = `W${cur?.isoWeek ?? "?"}  ${cur ? weekSpan(cur.monday) : ""}  ·  ${snap.map.tracks.length} PROJECTS`;
    lines[1] = `${late} LATE  ·  ${snap.scheduled.length} SCHEDULED (${thisWeek} BY NEXT WEEK)  ·  ${snap.map.totalUnits} UNITS OF WORK IN 8 WEEKS`;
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

function lcd(): HTMLElement {
  updateLcd();
  return lcdNode;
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

function gitBadge(): HTMLElement | null {
  const g = state.git;
  if (!g || !g.repo) return null;
  const bits = [g.branch ?? "detached"];
  if (g.changed) bits.push(`${g.changed} changed`);
  if (g.ahead) bits.push(`${g.ahead} to push`);
  if (g.behind) bits.push(`${g.behind} to pull`);
  const title = "Git state of the data repository. Hangar never commits, pulls or pushes by itself.";
  return h("div.git", { title, class: g.changed || g.ahead || g.behind ? "dirty" : "" }, icon("branch"), h("span", null, bits.join(" · ")));
}

function folderBadge(): HTMLElement | null {
  const dir = state.snap?.dataDir ?? state.session?.dataDir;
  if (!dir) return null;
  const parts = dir.split(/[\\/]/).filter(Boolean);
  const name = parts.slice(-2).join("/");
  return h(
    "button.folder",
    { type: "button", title: `${dir}\nWatching for changes. Click to choose another folder.`, onclick: () => void chooseFolder() },
    h("i.live", { "aria-hidden": "true" }),
    icon("folder"),
    h("span", null, name),
  );
}

function transport(): HTMLElement {
  const search = h("input.filter", {
    type: "search",
    placeholder: "Filter projects",
    "aria-label": "Filter projects",
    value: state.filter,
    oninput: (e: Event) => set({ filter: (e.target as HTMLInputElement).value }),
  }) as HTMLInputElement;
  return h(
    "header.transport",
    { "data-tauri-drag-region": true },
    h("div.brand", { "data-tauri-drag-region": true }, h("span.wordmark", null, "Hangar"), h("span.model", null, "Shiplog")),
    h("div.lcd-slot", null, lcd()),
    h("div.controls", null, rangeSwitch(), h("label.search", null, icon("search"), search), h("button.k", { type: "button", onclick: openPalette, "aria-label": "Command palette" }, h("kbd", null, "⌘K")), folderBadge(), gitBadge()),
  );
}

function problemsStrip(): HTMLElement | null {
  const probs = state.snap?.problems ?? [];
  if (!probs.length) return null;
  const errors = probs.filter((p) => p.severity === "error").length;
  const warnings = probs.length - errors;
  const summary = [errors ? `${errors} file${errors > 1 ? "s" : ""} could not be read` : "", warnings ? `${warnings} warning${warnings > 1 ? "s" : ""}` : ""]
    .filter(Boolean)
    .join(", ");
  return h(
    "div.problems",
    { class: errors ? "has-errors" : "" },
    h(
      "button.problems-toggle",
      { type: "button", "aria-expanded": state.showProblems ? "true" : "false", onclick: () => set({ showProblems: !state.showProblems }) },
      icon("warning"),
      h("span", null, `Data: ${summary}`),
      h("span.hint", null, state.showProblems ? "Hide" : "Show files"),
    ),
    state.showProblems
      ? h(
          "ul.problem-list",
          null,
          probs.map((p) => h("li", { class: p.severity }, h("code", null, p.file), h("span", null, p.message))),
        )
      : null,
  );
}

// ---------- Onboarding ----------

function welcome(): HTMLElement {
  const err = state.session?.error;
  return h(
    "main.welcome",
    { "data-tauri-drag-region": true },
    h(
      "div.welcome-card",
      null,
      h("div.welcome-pads", { "aria-hidden": "true" }, ...Array.from({ length: 16 }, (_, i) => h("i", { "data-on": [2, 5, 8, 11, 15].includes(i) ? "1" : null }))),
      h("h1", null, "Hangar"),
      h("p.lede", null, "One view of every project: when work happened, what is scheduled, and where to go back next."),
      h(
        "p",
        null,
        "Hangar reads a folder of JSON files (",
        h("code", null, "sites/"),
        ", ",
        h("code", null, "entries/"),
        ", ",
        h("code", null, "history/"),
        ", ",
        h("code", null, "seo/"),
        "), ideally a git repository. Choose that folder, or a repository with a ",
        h("code", null, "data/"),
        " folder in it. Hangar has no database of its own and never commits for you.",
      ),
      err ? h("p.form-msg.err", null, err) : null,
      h("button.primary", { type: "button", onclick: () => void chooseFolder() }, icon("folder"), "Choose data folder…"),
      api.inTauri ? null : h("p.quiet.small", null, "Browser preview: start the app with npm run tauri dev to open real folders."),
    ),
  );
}

// ---------- Layout ----------

const seqRoot = h("div.seq-scroll", { tabindex: -1 });
const railRoot = h("aside.rail", { "aria-label": "Up next and schedule" });
const transportSlot = h("div.transport-slot");
const problemsSlot = h("div.problems-slot");
const toastSlot = h("div.toast-slot", { role: "status", "aria-live": "polite" });
document.body.append(liveRegion);

function renderShell() {
  if (!state.session?.dataDir) {
    app.replaceChildren(transportSlot, welcome());
    transportSlot.replaceChildren(transport());
    return;
  }
  if (!app.contains(seqRoot)) {
    app.replaceChildren(transportSlot, problemsSlot, h("div.body", null, h("main.seq", { "aria-label": "Attention map" }, seqRoot), railRoot), toastSlot);
  }
}

let lastAnnounced = "";
function renderLcd() {
  updateLcd();
  const focus = state.cursor ?? state.hover;
  markFocus(seqRoot, focus?.track ?? null, state.cursor?.col ?? (state.hover?.col ?? null));
  // Announce only what the keyboard cursor points at, not pointer movement.
  if (state.cursor && document.activeElement?.classList.contains("pad")) {
    const text = `${lcdL1.textContent}. ${lcdL2.textContent}`;
    if (text !== lastAnnounced) liveRegion.textContent = lastAnnounced = text;
  }
}

/** The form (or none) the rail was last drawn with. */
let railForm = "";

function render(keys: (keyof State)[]) {
  const all = keys.includes("snap") || keys.includes("session");
  if (all) renderShell();
  if (all || keys.some((k) => ["git", "filter", "back"].includes(k))) {
    const hadFocus = document.activeElement?.classList.contains("filter");
    transportSlot.replaceChildren(transport());
    if (hadFocus) {
      const f = transportSlot.querySelector<HTMLInputElement>(".filter");
      f?.focus();
      f?.setSelectionRange(f.value.length, f.value.length);
    }
  }
  if (!state.session?.dataDir) return;
  if (all || keys.includes("showProblems")) problemsSlot.replaceChildren(problemsStrip() ?? "");
  if (all || keys.some((k) => ["filter", "selected", "selectedCol", "showHold", "hits"].includes(k))) {
    const hadPad = document.activeElement?.classList.contains("pad");
    const first = !seqRoot.firstChild || keys.includes("session");
    renderSequencer(seqRoot);
    fitSteps(seqRoot);
    if (first) scrollToNow(seqRoot);
    if (hadPad) focusCursor();
    renderLcd();
  }
  if (all || keys.some((k) => ["selected", "selectedCol", "logFor", "seoForm", "editing"].includes(k))) {
    // Nothing but the person closes a form that is being filled in: new data
    // from disk and clicks on the map wait until then.
    const form = JSON.stringify([state.session, state.selected, state.logFor, state.seoForm, state.editing]);
    if (form !== railForm || !railRoot.querySelector("form")) renderRail(railRoot);
    railForm = form;
  }
  if (all || keys.some((k) => ["cursor", "hover", "selected"].includes(k))) renderLcd();
  if (keys.includes("toast")) {
    toastSlot.replaceChildren(state.toast ? h("div.toast", null, state.toast) : "");
    if (state.toast) setTimeout(() => state.toast && set({ toast: null }), 3200);
  }
  if (keys.includes("back")) void refresh();
}

subscribe(render);

// ---------- Step cursor (keyboard) ----------

function focusCursor() {
  const c = state.cursor;
  if (!c) return;
  const el = seqRoot.querySelector<HTMLElement>(`.pad[data-track="${CSS.escape(c.track)}"][data-col="${c.col}"]`);
  if (!el) return;
  seqRoot.querySelectorAll(".pad.cursor").forEach((p) => {
    p.classList.remove("cursor");
    (p as HTMLElement).tabIndex = -1;
  });
  el.classList.add("cursor");
  el.tabIndex = 0;
  el.focus({ preventScroll: false });
}

function moveCursor(dRow: number, dCol: number, absolute?: "home" | "end") {
  const tracks = visibleTracks();
  if (!tracks.length || !state.snap) return;
  const cols = state.snap.map.weeks.length;
  const cur = state.cursor ?? { track: tracks[0].id, col: currentCol() };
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
  } else if (e.key === "Enter" && state.cursor) {
    set({ selected: state.cursor.track, selectedCol: state.cursor.col, logFor: null });
    e.preventDefault();
  } else if ((e.key === "l" || e.key === "L") && state.cursor && !e.metaKey) {
    set({ selected: state.cursor.track, logFor: state.cursor.track });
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
  set({ cursor: { track: el.dataset.track, col }, selected: el.dataset.track, selectedCol: col, logFor: null });
});

// Tooltip text on demand, so 1,800 pads don't carry a title each.
seqRoot.addEventListener("pointerenter", (e) => {
  const el = e.target as HTMLElement;
  if (!el.classList?.contains("pad") || el.title || !state.snap) return;
  const t = track(el.dataset.track);
  const col = Number(el.dataset.col);
  if (t) el.title = describeCell(t, state.snap.map.weeks[col], t.cells[col]);
}, true);

// ---------- Global keys ----------

document.addEventListener("keydown", (e) => {
  if (e.metaKey && e.key.toLowerCase() === "k") {
    e.preventDefault();
    openPalette();
  } else if (e.metaKey && e.key.toLowerCase() === "f") {
    e.preventDefault();
    transportSlot.querySelector<HTMLInputElement>(".filter")?.focus();
  } else if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
    if (state.logFor) set({ logFor: null });
    else if (state.seoForm) closeSeoForm();
    else if (state.editing) closeEntryForm();
    else if (state.selected) set({ selected: null, selectedCol: null });
    else if (state.filter) set({ filter: "" });
  }
});

new ResizeObserver(() => fitSteps(seqRoot)).observe(seqRoot);
window.addEventListener("focus", () => void api.git().then((git) => set({ git })));

// ---------- Start ----------

async function start() {
  const session = await api.session();
  set({ session });
  if (session.dataDir) await refresh();
  await api.onDataChanged((files) => void refresh(files));
}

void start();

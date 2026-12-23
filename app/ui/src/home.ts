// The main window: the bar with the views, data problems, and one view at a time.
import { api } from "./api";
import { chooseFolder, newProject } from "./data";
import { h, icon } from "./dom";
import { focusCursor, mapRoot, renderLcd, renderMap, seqRoot } from "./map";
import { nextKeys, renderNext } from "./next";
import { renderNewProject, renderProject } from "./project";
import { openPalette } from "./palette";
import { renderSchedule } from "./schedule";
import { set, state } from "./store";
import type { State, View } from "./store";
import { setTheme, shown } from "./theme";

const nextRoot = h("main.view", { "aria-label": "Up next" });
const scheduleRoot = h("main.view", { "aria-label": "Schedule" });
const projectRoot = h("main.view.project", { "aria-label": "Project", hidden: true });
const views: Record<View, HTMLElement> = { next: nextRoot, schedule: scheduleRoot, map: mapRoot };
const barSlot = h("div");
const problemsSlot = h("div.problems-slot");
const viewSlot = h("div.views", null, Object.values(views), projectRoot);
nextKeys(nextRoot);

const VIEWS: { id: View; label: string }[] = [
  { id: "next", label: "Up next" },
  { id: "schedule", label: "Schedule" },
  { id: "map", label: "Map" },
];

/** Shows the view for ⌘1, ⌘2 or ⌘3. */
export function viewByNumber(n: number) {
  const v = VIEWS[n - 1];
  if (v) set({ view: v.id });
}

function viewKeys(): HTMLElement {
  const snap = state.snap;
  const count: Partial<Record<View, number>> = snap ? { next: new Set(snap.next.map((i) => i.site)).size, schedule: snap.scheduled.length } : {};
  return h(
    "nav.view-keys",
    { "aria-label": "Views" },
    VIEWS.map((v, i) =>
      h(
        "button.view-key",
        { type: "button", title: `${v.label} (⌘${i + 1})`, "aria-current": state.view !== v.id ? null : state.project || state.cardForm === "new" ? "true" : "page", "data-focus": `view|${v.id}`, onclick: () => set({ view: v.id }) },
        v.label,
        count[v.id] !== undefined ? h("span.count", null, String(count[v.id])) : null,
      ),
    ),
  );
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

function newButton(): HTMLElement | null {
  if (!state.session?.dataDir) return null;
  return h("button.theme", { type: "button", title: "New project (⌘N)", "aria-label": "New project", "data-focus": "new-project", onclick: newProject }, icon("plus"));
}

function themeButton(): HTMLElement {
  const other = shown() === "light" ? "dark" : "light";
  const label = `Switch to the ${other} theme`;
  return h("button.theme", { type: "button", title: label, "aria-label": label, "data-focus": "theme", onclick: () => (setTheme(other), drawBar()) }, icon(other === "light" ? "sun" : "moon"));
}

function bar(): HTMLElement {
  const search = h("input.filter", {
    type: "search",
    placeholder: "Filter projects",
    "aria-label": "Filter projects",
    value: state.filter,
    "data-focus": "filter",
    // The filter is for the lists, so it goes back to one.
    oninput: (e: Event) => set({ filter: (e.target as HTMLInputElement).value, project: null, cardForm: null }),
  });
  return h(
    "header.transport",
    { "data-tauri-drag-region": true },
    h("span.wordmark", { "data-tauri-drag-region": true }, "Hangar"),
    state.session?.dataDir ? viewKeys() : null,
    h("div.controls", null, h("label.search", null, icon("search"), search), h("button.k", { type: "button", onclick: openPalette, "aria-label": "Command palette" }, h("kbd", null, "⌘K")), newButton(), themeButton(), folderBadge(), gitBadge()),
  );
}

export function focusFilter() {
  barSlot.querySelector<HTMLInputElement>(".filter")?.focus();
}

function problemsStrip(): HTMLElement | null {
  if (state.loadError) {
    return h("div.problems.has-errors", { role: "alert" }, h("p.problems-toggle", null, icon("warning"), h("span", null, `Could not read the data folder, so this may be out of date. ${state.loadError}`)));
  }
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

// ---------- Drawing ----------

export function drawBar() {
  const old = document.activeElement instanceof HTMLElement && barSlot.contains(document.activeElement) ? document.activeElement.dataset.focus : undefined;
  barSlot.replaceChildren(bar());
  if (!old) return;
  const el = barSlot.querySelector<HTMLElement>(`[data-focus="${old}"]`);
  el?.focus();
  if (el instanceof HTMLInputElement) el.setSelectionRange(el.value.length, el.value.length);
}

/** Where each list was scrolled when a project opened over it. */
const places = new Map<HTMLElement, [number, number]>();

/** Draws what changed. `redraw` keeps forms and focus safe, see main.ts. */
export function renderHome(app: HTMLElement, keys: (keyof State)[], redraw: (root: HTMLElement, draw: () => void) => void) {
  const has = (...k: (keyof State)[]) => keys.some((x) => k.includes(x));
  const all = has("snap", "session");
  if (all || has("git", "filter", "view", "project", "cardForm")) drawBar();
  if (!state.session?.dataDir) {
    app.replaceChildren(barSlot, welcome());
    return;
  }
  if (!app.contains(viewSlot)) app.replaceChildren(barSlot, problemsSlot, viewSlot);
  if (all || has("showProblems", "loadError")) problemsSlot.replaceChildren(problemsStrip() ?? "");
  const scrollers = [nextRoot, scheduleRoot, seqRoot];
  // A project, or the form for a new one, covers the view.
  const adding = state.cardForm === "new";
  const covered = state.project !== null || adding;
  if (covered && projectRoot.hidden) for (const el of scrollers) places.set(el, [el.scrollLeft, el.scrollTop]);
  const closing = !covered && !projectRoot.hidden;
  for (const [id, el] of Object.entries(views)) el.hidden = covered || id !== state.view;
  projectRoot.hidden = !covered;
  projectRoot.setAttribute("aria-label", adding ? "New project" : "Project");
  if (adding) {
    if (all || has("project", "cardForm")) redraw(projectRoot, () => renderNewProject(projectRoot));
    return;
  }
  if (state.project) {
    const site = state.project;
    if (all || has("project", "selectedCol", "logFor", "seoForm", "editing", "cardForm")) redraw(projectRoot, () => renderProject(projectRoot, site));
    return;
  }
  // A form left here would come back with its old text, see redraw in main.ts.
  if (closing) projectRoot.querySelector("form")?.remove();
  drawView(has, all, redraw);
  if (closing && !has("view", "filter")) {
    for (const el of scrollers) el.scrollTo(...(places.get(el) ?? [0, 0]));
    if (state.view === "map" && state.cursor) focusCursor();
  }
}

function drawView(has: (...k: (keyof State)[]) => boolean, all: boolean, redraw: (root: HTMLElement, draw: () => void) => void) {
  if (state.view === "map") {
    if (all || has("view", "project", "cardForm", "filter", "back", "showHold", "hits")) renderMap(has("session", "view"));
    else if (has("cursor", "hover")) renderLcd();
  } else if (all || has("view", "project", "filter", "logFor", "seoForm", "editing", "cardForm")) {
    if (state.view === "next") redraw(nextRoot, () => renderNext(nextRoot));
    else redraw(scheduleRoot, () => renderSchedule(scheduleRoot));
  }
}

// The main window: the bar with the views, data problems, and one view at a time.
import { renderFirstRun, renderWelcome } from "./welcome";
import { chooseFolder, newProject, openProject, openSettings, retryWatching } from "./data";
import { focusLost, focusView, h, icon, keepFocus } from "./dom";
import { focusCursor, mapRoot, renderLcd, renderMap, seqRoot } from "./map";
import { nextKeys, renderNext } from "./next";
import { renderNewProject, renderProject, renderSettings } from "./project";
import { projectsKeys, renderProjects } from "./projects";
import { openPalette } from "./palette";
import { renderSchedule } from "./schedule";
import { covering, set, state, track } from "./store";
import { nextItems } from "./traffic";
import type { State, View } from "./store";

const welcomeRoot = h("main.view.greeting", { "aria-label": "Welcome" });
const projectsRoot = h("main.view", { "aria-label": "Projects" });
const nextRoot = h("main.view", { "aria-label": "Up next" });
const scheduleRoot = h("main.view", { "aria-label": "Schedule" });
const projectRoot = h("main.view.project", { "aria-label": "Project", hidden: true });
const views: Record<View, HTMLElement> = { welcome: welcomeRoot, projects: projectsRoot, next: nextRoot, schedule: scheduleRoot, map: mapRoot };
const barSlot = h("div");
const noticeSlot = h("div");
const dataSlot = h("div");
// Always in the page, so that a screen reader hears what is put into it.
const changesSlot = h("div", { role: "status" });
const problemsSlot = h("div.problems-slot", null, noticeSlot, dataSlot, changesSlot);
const viewSlot = h("div.views", null, Object.values(views), projectRoot);
projectsKeys(projectsRoot);
nextKeys(nextRoot);

const VIEWS: { id: View; label: string }[] = [
  { id: "projects", label: "Projects" },
  { id: "next", label: "Up next" },
  { id: "schedule", label: "Schedule" },
  { id: "map", label: "Map" },
];

/** Shows the view for ⌘1 to ⌘4. */
export function viewByNumber(n: number) {
  const v = VIEWS[n - 1];
  if (!v) return;
  set({ view: v.id });
  // The same view again keeps a form that is open in it.
  if (!views[v.id].querySelector("form")) focusView();
}

function viewKeys(): HTMLElement {
  const snap = state.snap;
  const count: Partial<Record<View, number>> = snap ? { next: new Set(nextItems(snap).map((i) => i.site)).size, schedule: snap.scheduled.length } : {};
  return h(
    "nav.view-keys",
    { "aria-label": "Views" },
    VIEWS.map((v, i) =>
      h(
        "button.view-key",
        { type: "button", title: `${v.label} (⌘${i + 1})`, "aria-current": state.view !== v.id ? null : state.project || covering() ? "true" : "page", "data-focus": `view|${v.id}`, onclick: () => set({ view: v.id }) },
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
  const watching = !state.session?.error && !state.loadError;
  const doing = state.loadError ? "Could not read this folder" : watching ? "Watching for changes" : "Not watching for changes";
  return h(
    "button.folder",
    { type: "button", title: `${dir}\n${doing}. Click to choose another folder.`, "data-focus": "folder", onclick: () => void chooseFolder() },
    h("i.live", { "aria-hidden": "true", class: watching ? "" : "off" }),
    icon("folder"),
    h("span", null, name),
  );
}

function newButton(): HTMLElement | null {
  if (!state.snap) return null;
  return h("button.ghost.small.add", { type: "button", title: "New project (⌘N)", "aria-label": "New project", "data-focus": "new-project", onclick: newProject }, icon("plus"), h("span.word", null, "New project"));
}

function settingsButton(): HTMLElement | null {
  if (!state.snap) return null;
  return h("button.theme", { type: "button", title: "Settings (⌘,)", "aria-label": "Settings", "data-focus": "settings", onclick: openSettings }, icon("settings"));
}

/** The welcome screen has the name and the views in it, so the bar only drags the window. */
const greeting = () => !state.session?.dataDir || (state.snap !== null && state.view === "welcome" && !state.project && !covering());

function bar(): HTMLElement {
  if (greeting()) return h("header.transport.bare", { "data-tauri-drag-region": true });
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
    state.snap ? h("button.wordmark", { type: "button", title: "Welcome screen", "data-focus": "wordmark", onclick: () => set({ view: "welcome" }) }, "Hangar") : h("span.wordmark", { "data-tauri-drag-region": true }, "Hangar"),
    state.snap ? viewKeys() : null,
    h("div.controls", null, newButton(), state.snap ? h("label.search", null, icon("search"), search) : null, h("button.k", { type: "button", "data-focus": "palette", onclick: openPalette, "aria-label": "Command palette" }, h("kbd", null, "⌘K")), settingsButton(), folderBadge(), gitBadge()),
  );
}

export function focusFilter() {
  // The welcome screen has nothing to filter.
  if (greeting() && state.snap) set({ view: "projects" });
  barSlot.querySelector<HTMLInputElement>(".filter")?.focus();
}

const notice = (text: string, detail: string, ...actions: HTMLElement[]) =>
  h("div.problems.has-errors", { role: "alert" }, h("div.problems-toggle", null, icon("warning"), h("p.notice-text", null, h("strong", null, text), h("span", null, detail)), h("div.notice-actions", null, actions)));
const button = (label: string, onclick: () => void, key?: string) => h("button.ghost.small", { type: "button", onclick, "data-focus": key }, label);

/** Trouble with the folder itself, with a way out of it. */
function folderNotices(): HTMLElement[] {
  const { session, folderError } = state;
  const out: HTMLElement[] = [];
  if (session?.error) {
    out.push(
      notice(
        "Not watching the data folder. Changes made outside Hangar show up only when you come back to this window.",
        session.error,
        button("Try again", () => void retryWatching(), "retry-watching"),
        button("Choose another folder…", () => void chooseFolder(), "choose-folder"),
      ),
    );
  }
  if (folderError) {
    out.push(
      notice(
        "Could not open the folder you picked. The one before stays open.",
        folderError,
        button("Choose another folder…", () => void chooseFolder(), "choose-folder"),
        button("Dismiss", () => (set({ folderError: null }), focusView())),
      ),
    );
  }
  return out;
}

function problemsStrip(): HTMLElement | null {
  if (state.loadError) {
    return notice("Could not read the data folder. What you see is from the last time it worked.", state.loadError, button("Try again", () => void retryWatching(), "retry-watching"));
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
      { type: "button", "aria-expanded": state.showProblems ? "true" : "false", "data-focus": "problems", onclick: () => set({ showProblems: !state.showProblems }) },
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

/** Projects changed on disk since the user last looked, until they look. */
function changesStrip(): HTMLElement | null {
  const { changes, showChanges, waiting } = state;
  if (!changes.size) return null;
  const name = (site: string) => track(site)?.name ?? site;
  const names = [...changes.keys()].map(name);
  const text = `Changed outside Hangar: ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}.${waiting ? " This page updates when you close the form." : ""}`;
  const seen = () => {
    set({ changes: new Map(), showChanges: false });
    if (focusLost()) focusView();
  };
  return h(
    "div.problems.changes",
    null,
    h(
      "div.problems-toggle",
      null,
      icon("folder"),
      h("p.notice-text", null, h("span", null, text)),
      h(
        "div.notice-actions",
        null,
        h("button.link", { type: "button", "aria-expanded": String(showChanges), "data-focus": "changes", onclick: () => set({ showChanges: !showChanges }) }, showChanges ? "Hide changes" : "Show changes"),
        h("button.link", { type: "button", "data-focus": "changes-seen", onclick: seen }, "Mark as seen"),
      ),
    ),
    showChanges
      ? h(
          "ul.problem-list",
          null,
          [...changes].map(([site, what]) =>
            h("li", null, track(site) ? h("button.proj", { type: "button", title: "Open project", "data-focus": `changed|${site}`, onclick: () => openProject(site) }, name(site)) : h("span", null, site), h("span", null, what.join(", "))),
          ),
        )
      : null,
  );
}

/** Nothing could be read yet, so there is no older data to show either. */
function unreadable(): HTMLElement {
  return h(
    "main.welcome",
    { role: "alert" },
    h(
      "div.welcome-card.unreadable",
      null,
      h("h1", null, "Could not read the data folder"),
      h("p", null, h("code", null, state.session?.dataDir ?? "")),
      h("p.form-msg.err", null, state.loadError),
      h("p", null, "Hangar has not changed anything in it."),
      h(
        "div.form-actions",
        null,
        h("button.primary", { type: "button", "data-focus": "retry-watching", onclick: () => void retryWatching() }, "Try again"),
        h("button.ghost", { type: "button", "data-focus": "choose-folder", onclick: () => void chooseFolder() }, "Choose another folder…"),
      ),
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

/** The welcome screen has been on since it was last opened. */
let greeted = false;

/** The shift the project was last drawn with. */
let shownShift = 0;

/** Where each list was scrolled when a project opened over it. */
const places = new Map<HTMLElement, [number, number]>();

/** `around` draws the rest of the view even while a form is open in it. */
type Redraw = (root: HTMLElement, draw: () => void, around?: boolean) => void;

/** Draws what changed. `redraw` keeps forms and focus safe, see main.ts. */
export function renderHome(app: HTMLElement, keys: (keyof State)[], redraw: Redraw) {
  const has = (...k: (keyof State)[]) => keys.some((x) => k.includes(x));
  const all = has("snap", "session");
  if (all || has("git", "filter", "view", "project", "cardForm", "loadError", "traffic")) drawBar();
  if (!state.session?.dataDir) {
    const enter = !app.contains(welcomeRoot);
    if (enter || has("session", "folderError")) keepFocus(welcomeRoot, () => renderFirstRun(welcomeRoot, state.folderError ?? state.session?.error, enter));
    welcomeRoot.hidden = false;
    if (enter) app.replaceChildren(barSlot, welcomeRoot);
    return;
  }
  if (has("session", "folderError")) keepFocus(noticeSlot, () => noticeSlot.replaceChildren(...folderNotices()));
  if (!state.snap) {
    dataSlot.replaceChildren();
    if (all || has("loadError")) app.replaceChildren(barSlot, problemsSlot, state.loadError ? unreadable() : h("main.view"));
    return;
  }
  if (!app.contains(viewSlot)) {
    viewSlot.prepend(welcomeRoot);
    app.replaceChildren(barSlot, problemsSlot, viewSlot);
  }
  if (all || has("showProblems", "loadError")) keepFocus(dataSlot, () => dataSlot.replaceChildren(problemsStrip() ?? ""));
  // The strips are apart, so new data does not announce all of them again.
  if (has("changes", "showChanges", "waiting")) keepFocus(changesSlot, () => changesSlot.replaceChildren(changesStrip() ?? ""));
  if (state.view !== "welcome") greeted = false;
  const scrollers = [projectsRoot, nextRoot, scheduleRoot, seqRoot];
  // A project, or the form for a new one, covers the view.
  const cover = covering();
  const covered = state.project !== null || cover !== null;
  if (covered && projectRoot.hidden) for (const el of scrollers) places.set(el, [el.scrollLeft, el.scrollTop]);
  const closing = !covered && !projectRoot.hidden;
  for (const [id, el] of Object.entries(views)) el.hidden = covered || id !== state.view;
  projectRoot.hidden = !covered;
  projectRoot.setAttribute("aria-label", cover === "new" ? "New project" : cover ? "Settings" : "Project");
  if (cover) {
    if (all || has("project", "cardForm")) redraw(projectRoot, () => (cover === "new" ? renderNewProject(projectRoot) : renderSettings(projectRoot)));
    return;
  }
  if (state.project) {
    const site = state.project;
    // The week strip moves even with a form open above it.
    const moved = state.shift !== shownShift;
    shownShift = state.shift;
    if (all || has("project", "selectedCol", "logFor", "seoForm", "ideaForm", "panel", "editing", "cardForm", "results", "resultsError", "traffic", "search", "series", "yearBefore", "openRows")) redraw(projectRoot, () => renderProject(projectRoot, site), moved || has("panel"));
    return;
  }
  // A form left here would come back as it was, even after a save. Unsaved
  // text comes back from its draft instead.
  if (closing) projectRoot.querySelector("form")?.remove();
  drawView(has, all, redraw);
  if (closing && !has("view", "filter")) {
    for (const el of scrollers) el.scrollTo(...(places.get(el) ?? [0, 0]));
    if (state.view === "map" && state.cursor) focusCursor();
  }
}

function drawView(has: (...k: (keyof State)[]) => boolean, all: boolean, redraw: Redraw) {
  if (state.view === "welcome") {
    // The entrance is for coming in, not for new data or a closed project.
    if (all || has("view", "project", "cardForm")) keepFocus(welcomeRoot, () => renderWelcome(welcomeRoot, !greeted));
    greeted = true;
  } else if (state.view === "projects") {
    if (all || has("view", "project", "cardForm", "filter", "showHold", "traffic")) redraw(projectsRoot, () => renderProjects(projectsRoot));
  } else if (state.view === "map") {
    if (all || has("view", "project", "cardForm", "filter", "back", "showHold", "hits", "traffic", "mapShows")) renderMap(has("session", "view"));
    else if (has("cursor", "hover")) renderLcd();
  } else if (all || has("view", "project", "filter", "logFor", "seoForm", "editing", "cardForm", "changes", "keepFolded", "openRows", "schedule", "doneWeeks", "workTypes", "results", "traffic")) {
    if (state.view === "next") redraw(nextRoot, () => renderNext(nextRoot), has("filter"));
    else redraw(scheduleRoot, () => renderSchedule(scheduleRoot), has("filter", "doneWeeks", "workTypes"));
  }
}

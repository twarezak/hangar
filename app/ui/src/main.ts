import "@fontsource-variable/archivo/wdth.css";
import "./styles.css";

import { api } from "./api";
import { refresh } from "./data";
import { focusIn, h } from "./dom";
import { closeEntryForm } from "./entries";
import { focusFilter, renderHome, viewByNumber } from "./home";
import { openPalette } from "./palette";
import { renderProject, showInProject } from "./project";
import { closeSeoForm } from "./seo";
import { set, state, subscribe } from "./store";
import type { State } from "./store";

const app = document.getElementById("app")!;
if (api.inTauri) document.documentElement.classList.add("tauri");

const toastSlot = h("div.toast-slot", { role: "status", "aria-live": "polite" });
document.body.append(toastSlot);

// ---------- Drawing ----------

const drawnForm = new Map<HTMLElement, string>();

/**
 * Draws a view and puts the focus back on the same control. Nothing but the
 * person closes a form that is being filled in: new data from disk waits
 * until the form is closed or another one opens.
 */
function redraw(root: HTMLElement, draw: () => void) {
  const form = JSON.stringify([state.session, state.logFor, state.seoForm, state.editing]);
  if (form === drawnForm.get(root) && root.querySelector("form")) return;
  drawnForm.set(root, form);
  const active = document.activeElement;
  const focused = active instanceof HTMLElement && root.contains(active) ? active.dataset.focus : undefined;
  draw();
  if (focused) focusIn(root, focused);
}

subscribe((keys: (keyof State)[]) => {
  const project = state.project;
  if (project) {
    if (keys.some((k) => ["snap", "loadError", "selectedCol", "logFor", "seoForm", "editing"].includes(k))) redraw(app, () => renderProject(app, project));
  } else {
    renderHome(app, keys, redraw);
  }
  if (keys.includes("toast")) {
    toastSlot.replaceChildren(state.toast ? h("div.toast", null, state.toast) : "");
    if (state.toast) setTimeout(() => state.toast && set({ toast: null }), 3200);
  }
  if (keys.includes("back")) void refresh();
});

// ---------- Global keys ----------

/** ⌘ on macOS, Ctrl elsewhere. */
const command = (e: KeyboardEvent) => (navigator.platform.startsWith("Mac") ? e.metaKey : e.ctrlKey);

document.addEventListener("keydown", (e) => {
  if (command(e) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    openPalette();
  } else if (command(e) && !state.project && e.key.toLowerCase() === "f") {
    e.preventDefault();
    focusFilter();
  } else if (command(e) && !state.project && ["1", "2", "3"].includes(e.key)) {
    e.preventDefault();
    viewByNumber(Number(e.key));
  } else if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
    if (state.logFor) {
      const site = state.logFor;
      set({ logFor: null });
      focusIn(document, state.project ? "log" : `log|${site}`);
    } else if (state.seoForm) closeSeoForm();
    else if (state.editing) closeEntryForm();
    else if (state.selectedCol !== null) set({ selectedCol: null });
    else if (state.filter) set({ filter: "" });
  }
});

window.addEventListener("focus", () => void api.git().then((git) => set({ git })));

// ---------- Start ----------

async function start() {
  const project = api.projectWindow();
  if (project) {
    document.documentElement.classList.add("project-window");
    set({ project: project.site });
    await refresh();
    document.title = state.snap?.sites[project.site]?.name ?? project.site;
    showInProject(project.site, project.view);
    await api.onShowInProject((view) => showInProject(project.site, view));
  } else {
    const session = await api.session();
    set({ session });
    if (session.dataDir) await refresh();
  }
  await api.onDataChanged((files) => void refresh(files));
}

void start();

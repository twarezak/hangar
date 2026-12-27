import "@fontsource-variable/archivo/wdth.css";
import "./styles.css";

import { api } from "./api";
import { closeCardForm, closeProject, newProject, openSettings, readArchive, refresh } from "./data";
import { focusView, h, keepFocus } from "./dom";
import { closeEntryForm, closeLogForm } from "./entries";
import { drawBar, focusFilter, renderHome, viewByNumber } from "./home";
import { startHistory, step } from "./history";
import { openPalette } from "./palette";
import { closeIdeaForm } from "./ideas";
import { closeSeoForm } from "./seo";
import { set, state, subscribe } from "./store";
import type { State } from "./store";
import { startTheme } from "./theme";

startTheme(drawBar);

const app = document.getElementById("app")!;
if (api.inTauri) document.documentElement.classList.add("tauri");

const toastSlot = h("div.toast-slot", { role: "status", "aria-live": "polite" });
document.body.append(toastSlot);

// ---------- Drawing ----------

/** Which form each view was drawn with; `held` is one the filter has hidden. */
const drawn = new Map<HTMLElement, { key: string; held: HTMLFormElement | null }>();

/**
 * Draws a view and puts the focus back on the same control. Nothing but the
 * person closes a form that is being filled in: new data from disk waits
 * until the form is closed or another one opens. The filter works around the
 * form: the list is drawn again and the same form goes back into it.
 */
function redraw(root: HTMLElement, draw: () => void, around = false) {
  const key = JSON.stringify([state.session, state.project, state.logFor, state.seoForm, state.ideaForm, state.editing, state.cardForm]);
  const was = drawn.get(root);
  const form = was?.key === key ? (root.querySelector("form") ?? was.held) : null;
  if (form?.isConnected && !around) return;
  keepFocus(root, () => {
    draw();
    const fresh = form && root.querySelector("form");
    if (form) fresh?.replaceWith(form);
    drawn.set(root, { key, held: fresh ? null : form });
  });
}

subscribe((keys: (keyof State)[]) => {
  renderHome(app, keys, redraw);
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
  } else if (command(e) && e.key.toLowerCase() === "f") {
    e.preventDefault();
    focusFilter();
  } else if (command(e) && !e.shiftKey && e.key.toLowerCase() === "n") {
    e.preventDefault();
    if (state.cardForm !== "new") newProject();
  } else if (command(e) && e.key === ",") {
    e.preventDefault();
    openSettings();
  } else if (command(e) && ["1", "2", "3", "4"].includes(e.key)) {
    e.preventDefault();
    viewByNumber(Number(e.key));
  } else if (command(e) && (e.key === "[" || e.key === "]")) {
    e.preventDefault();
    step(e.key === "[" ? -1 : 1);
  } else if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
    if (e.target instanceof HTMLInputElement && e.target.classList.contains("filter")) {
      // In the filter it clears the filter, and then leaves it. Nothing else closes.
      e.preventDefault();
      if (state.filter) set({ filter: "" });
      else focusView();
    } else if (state.logFor) closeLogForm();
    else if (state.seoForm) closeSeoForm();
    else if (state.ideaForm) closeIdeaForm();
    else if (state.editing) closeEntryForm();
    else if (state.cardForm) closeCardForm();
    else if (state.project) closeProject();
    else if (state.filter) set({ filter: "" });
  }
});

window.addEventListener("focus", () => {
  // Without a watcher this is when changes from outside come in.
  if (state.session?.dataDir && state.session.error) void refresh();
  else {
    void api.git().then((git) => set({ git }));
    if (state.snap) void readArchive();
  }
});

// ---------- Start ----------

async function start() {
  void startHistory();
  const session = await api.session();
  set({ session });
  if (session.dataDir) await refresh();
  await api.onDataChanged((files) => void refresh(files));
}

void start();

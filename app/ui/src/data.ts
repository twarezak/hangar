// Loading and changing data: every write goes through here back to the screen.
import { api } from "./api";
import { focusIn } from "./dom";
import { colOf } from "./weeks";
import { set, state } from "./store";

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
    set({ session: { dataDir: dir, error: null }, cursor: null });
    await refresh();
  } catch (err) {
    set({ session: { dataDir: state.session?.dataDir ?? null, error: String(err) } });
  }
}

/** Shows one project over the current view; `week` is a Monday to highlight. */
export function openProject(site: string, view: { week?: string | null; log?: boolean } = {}) {
  const col = view.week ? colOf(state.snap?.map.weeks ?? [], view.week) : -1;
  set({ project: site, selectedCol: col >= 0 ? col : null, ...(view.log ? { logFor: site } : {}) });
  if (!view.log) focusIn(document, "back");
  if (col >= 0) document.querySelector(".entry.picked")?.scrollIntoView({ block: "center" });
}

/** Opens the form for a new project over the current view. */
export function newProject() {
  if (state.session?.dataDir) set({ project: null, selectedCol: null, cardForm: "new" });
}

/** Closes the project card form and puts the focus on the button that opened it. */
export function closeCardForm() {
  const was = state.cardForm;
  set({ cardForm: null });
  focusIn(document, was === "new" ? "new-project" : "details");
}

/** Back to the view the project was opened from, at the same place. */
export function closeProject() {
  const site = state.project;
  set({ project: null, selectedCol: null });
  if (site) focusIn(document, `proj|${site}`);
}

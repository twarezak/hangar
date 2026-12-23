// Loading and changing data: every write goes through here back to the screen.
import { api } from "./api";
import type { ProjectView } from "./api";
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

/** Opens the project's own window, or brings it to the front. */
export function openProject(site: string, view: Partial<ProjectView> = {}) {
  api.openProject(site, { week: null, log: false, ...view }).catch((err) => set({ toast: String(err) }));
}

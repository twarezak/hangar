// Loading and changing data: every write goes through here back to the screen.
import { api } from "./api";
import { diskChanges } from "./changes";
import { focusFirst, focusIn, focusLost } from "./dom";
import type { State } from "./store";
import type { Series, Snapshot } from "./types";
import { colOf } from "./weeks";
import { addDays, daysBetween, monday } from "./format";
import { shiftLimits } from "./window";
import { formOpen, set, state } from "./store";

/** `own` are the files this app has just written; other differences came from outside. */
export async function refresh(changed: string[] = [], own: string[] = []) {
  const [min, max] = shiftLimits();
  const shift = (wanted = Math.max(min, Math.min(max, wanted)));
  const { back, ahead } = state;
  let snap: Snapshot;
  try {
    snap = await api.snapshot(Math.max(0, back - shift), Math.max(0, ahead + shift));
  } catch (err) {
    // Only reading ends up here: a fault in drawing is not the folder's.
    set({ loadError: String(err) });
    return;
  }
  cut(snap, shift - back, shift + ahead);
  const before = state.snap;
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
  set({ snap, shift, loadError: null, hits, ...sameWeeks(before, snap), ...(before ? unseen(before, snap, own) : {}) });
  if (hits.size) setTimeout(() => set({ hits: new Set() }), 1200);
  void api.git().then((git) => set({ git }));
  void readArchive();
}

/** Reads the Search Console archive again. A fetch outside the app updates it. */
export async function readArchive() {
  let next: Pick<State, "results" | "traffic" | "resultsError">;
  try {
    const [results, traffic] = await Promise.all([api.results(), api.traffic()]);
    next = { results, traffic, resultsError: null };
  } catch (err) {
    next = { results: null, traffic: null, resultsError: String(err) };
  }
  const { results, traffic, resultsError } = state;
  if (JSON.stringify(next) !== JSON.stringify({ results, traffic, resultsError })) set({ ...next, search: null });
}

let reading: string | null = null;

/** Reads what moved in a project, once until the archive changes. */
export async function readSearch(site: string) {
  if (state.search?.site === site || reading === site) return;
  reading = site;
  let search: State["search"];
  try {
    search = { site, detail: await api.trafficDetail(site), error: null };
  } catch (err) {
    search = { site, detail: null, error: String(err) };
  }
  // Another project may have been opened in the meantime.
  if (reading !== site) return;
  reading = null;
  set({ search });
}

/** Puts one page or query on the chart; the one already there goes back to the whole site. */
export async function showSeries(site: string, kind: Series["kind"], name: string) {
  const at = state.series;
  if (at?.site === site && at.kind === kind && at.name === name) return set({ series: null });
  try {
    const weeks = await api.trafficSeries(site, kind, name);
    if (!weeks || state.project !== site) return;
    set({ series: { site, kind, name, weeks } });
    // The lists are long, and the chart is above them.
    document.querySelector(".traffic-head")?.scrollIntoView({ block: "nearest" });
  } catch (err) {
    set({ toast: String(err) });
  }
}

/** The shift asked for last; the screen follows once its weeks are read. */
let wanted = 0;

/** Keeps the weeks from `from` to `to`, counted from this one. The core always starts at today. */
function cut(snap: Snapshot, from: number, to: number) {
  const now = monday(snap.map.today);
  const keep = snap.map.weeks.map((w) => w.monday >= addDays(now, from * 7) && w.monday <= addDays(now, to * 7));
  // The browser preview has only the weeks around today.
  if (!keep.includes(true)) return;
  snap.map.weeks = snap.map.weeks.filter((_, i) => keep[i]);
  for (const t of snap.map.tracks) t.cells = t.cells.filter((_, i) => keep[i]);
}

/** Columns move with the range, so the picked week and the cursor stay on their dates. */
function sameWeeks(before: Snapshot | null, snap: Snapshot): Partial<State> {
  if (!before) return {};
  const moved = (col: number) => colOf(snap.map.weeks, before.map.weeks[col]?.monday ?? null);
  const picked = state.selectedCol === null ? -1 : moved(state.selectedCol);
  const at = state.cursor ? moved(state.cursor.col) : -1;
  return { selectedCol: picked >= 0 ? picked : null, cursor: state.cursor && at >= 0 ? { ...state.cursor, col: at } : null, hover: null };
}

/** Moves the weeks on screen to `shift` from today. False when they are already there. */
export async function showWeeks(shift: number): Promise<boolean> {
  const was = state.shift;
  wanted = shift;
  await refresh();
  return state.shift !== was;
}

/** Adds what changed on disk to what the user has not looked at yet. */
function unseen(before: Snapshot, snap: Snapshot, own: string[]): Partial<State> {
  if (before.dataDir !== snap.dataDir) return { changes: new Map() };
  const fresh = diskChanges(before, snap, own);
  // The open project shows its new data by itself, unless a form holds it back.
  if (!formOpen() && state.project) fresh.delete(state.project);
  if (!fresh.size) return {};
  const changes = new Map([...fresh].map(([site, what]) => [site, [...new Set([...what, ...(state.changes.get(site) ?? [])])]]));
  for (const [site, what] of state.changes) if (!changes.has(site)) changes.set(site, what);
  return { changes, waiting: state.waiting || formOpen() };
}

/** After a write: says what changed and shows the new data at once. */
export async function saved(toast: string, files: string[]) {
  set({ toast });
  await refresh(files, files);
}

export async function chooseFolder() {
  try {
    const session = await api.chooseFolder();
    if (!session) return;
    // The first folder is greeted with its own year.
    set({ session, folderError: null, cursor: null, ...(state.session?.dataDir ? {} : { view: "welcome" as const }) });
    await refresh();
  } catch (err) {
    set({ folderError: String(err) });
  }
}

/** Opens the same folder again and tries to watch it. */
export async function retryWatching() {
  const session = await api.session();
  set({ session, ...(session.error ? {} : { toast: "Watching for changes again" }) });
  if (session.dataDir) await refresh();
  if (focusLost()) focusFirst("retry-watching");
}

/** The control that opened the project, when it is not named after the project. */
let openedFrom: string | undefined;

/** Shows one project over the current view; `week` is a Monday to highlight. */
export function openProject(site: string, view: { week?: string | null; log?: boolean; from?: string } = {}) {
  const col = view.week ? colOf(state.snap?.map.weeks ?? [], view.week) : -1;
  openedFrom = view.from;
  if (state.changes.has(site)) set({ changes: new Map([...state.changes].filter(([id]) => id !== site)) });
  set({ project: site, selectedCol: col >= 0 ? col : null, ...(view.log ? { logFor: site } : {}) });
  if (!view.log) focusIn(document, "back");
  if (col >= 0) document.querySelector(".entry.picked")?.scrollIntoView({ block: "center" });
  else if (view.week) void bringWeek(site, view.week);
}

/** Moves the range just far enough to show a week outside it, and picks that week. */
async function bringWeek(site: string, week: string) {
  if (!state.snap) return;
  const at = daysBetween(monday(state.snap.map.today), week) / 7;
  await showWeeks(at > 0 ? at - state.ahead : at + state.back);
  const col = colOf(state.snap.map.weeks, week);
  if (col < 0 || state.project !== site) return;
  set({ selectedCol: col });
  document.querySelector(".entry.picked")?.scrollIntoView({ block: "center" });
}

/** Opens the form for a new project over the current view. */
export function newProject() {
  if (state.snap) set({ project: null, selectedCol: null, cardForm: "new" });
}

/** Opens the settings over the current view. */
export function openSettings() {
  if (state.snap && state.cardForm !== "settings") set({ project: null, selectedCol: null, cardForm: "settings" });
}

/** Closes the project card form and puts the focus on the button that opened it. */
export function closeCardForm() {
  const was = state.cardForm;
  set({ cardForm: null });
  focusFirst(was === "new" ? "new-project" : was === "settings" ? "settings" : "details");
}

/** Back to the view the project was opened from, at the same place. */
export function closeProject() {
  const site = state.project;
  set({ project: null, selectedCol: null });
  // On the map the cursor takes the focus back, if it was on this project.
  if (site && !(state.view === "map" && state.cursor?.track === site)) focusFirst(...(openedFrom ? [openedFrom] : []), `proj|${site}`);
}

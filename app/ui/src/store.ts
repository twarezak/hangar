import { monday } from "./format";
import type { GitStatus, IdeaForm, Panel, Results, SeoForm, Series, Session, SiteTraffic, Snapshot, Track, TrafficDetail } from "./types";

export interface Cursor {
  track: string;
  col: number;
}

export type View = "welcome" | "projects" | "next" | "schedule" | "map";

/** Weeks with work that "Done" in Schedule starts with, and adds each time. */
export const DONE_STEP = 8;

export interface State {
  /** The project open over the current view. */
  project: string | null;
  view: View;
  session: Session | null;
  snap: Snapshot | null;
  loadError: string | null;
  /** Why the folder picked last could not be opened; the one before stays open. */
  folderError: string | null;
  back: number;
  ahead: number;
  /** Weeks the range on screen is moved by: later when positive. */
  shift: number;
  filter: string;
  /** Week picked in the open project. */
  selectedCol: number | null;
  cursor: Cursor | null;
  /** What the LCD shows while the pointer rests on something. */
  hover: Cursor | { track: string; col: null } | null;
  showHold: boolean;
  showProblems: boolean;
  git: GitStatus | null;
  /** What Search Console says about open checks; null without an archive. */
  results: Results | null;
  /** Clicks from Google by project id; null without an archive. */
  traffic: Record<string, SiteTraffic> | null;
  /** What moved in the project whose Search tab was opened last. */
  search: { site: string; detail: TrafficDetail | null; error: string | null } | null;
  series: Series | null;
  /** Charts of clicks show the same weeks a year earlier. */
  yearBefore: boolean;
  mapShows: "work" | "traffic";
  /** Why the archive could not be read. */
  resultsError: string | null;
  /** Pads that just changed on disk: "trackId|col". */
  hits: Set<string>;
  /** Projects changed on disk and not looked at yet, newest first, with what changed. */
  changes: Map<string, string[]>;
  showChanges: boolean;
  /** New data is held back until the open form closes. */
  waiting: boolean;
  /** "Keep in mind" on the home screen is folded away. */
  keepFolded: boolean;
  /** Short rows on the home screen opened to their full size. */
  openRows: Set<string>;
  /** What Schedule lists, and how many weeks of work done. */
  schedule: "scheduled" | "done";
  doneWeeks: number;
  /** Ids of the work types Schedule is narrowed to; none means all of them. */
  workTypes: Set<string>;
  logFor: string | null;
  /** Open SEO form on the project card. */
  seoForm: SeoForm | null;
  /** The tab shown in every project, until another is chosen. */
  panel: Panel;
  /** Open idea form on the project card. */
  ideaForm: IdeaForm | null;
  /** Id of the entry open for editing. */
  editing: string | null;
  /** Details of the open project, or a page over the current view: a new project or the settings. */
  cardForm: "edit" | "new" | "settings" | null;
  toast: string | null;
}

/** A choice about this computer's screen, so it is not kept in the data folder. */
const FOLDED = "hangar.keepFolded";

export function foldKeep(folded: boolean) {
  if (folded) localStorage.setItem(FOLDED, "1");
  else localStorage.removeItem(FOLDED);
  set({ keepFolded: folded });
}

const NO_YEAR = "hangar.hideYearBefore";

/** Shows or hides the year before on the charts of clicks. */
export function showYearBefore(on: boolean) {
  if (on) localStorage.removeItem(NO_YEAR);
  else localStorage.setItem(NO_YEAR, "1");
  set({ yearBefore: on });
}

const MAP = "hangar.map";

/** What the squares of the map say: the work done, or the clicks from Google. */
export function setMapShows(mapShows: State["mapShows"]) {
  if (mapShows === "work") localStorage.removeItem(MAP);
  else localStorage.setItem(MAP, mapShows);
  set({ mapShows });
}

const START = "hangar.start";

/** The view the app opens on. */
export function startView(): View {
  const saved = localStorage.getItem(START);
  return saved === "welcome" || saved === "next" || saved === "schedule" || saved === "map" ? saved : "projects";
}

export const setStartView = (view: View) => localStorage.setItem(START, view);

export const state: State = {
  project: null,
  view: startView(),
  session: null,
  snap: null,
  loadError: null,
  folderError: null,
  back: 26,
  ahead: 12,
  shift: 0,
  filter: "",
  selectedCol: null,
  cursor: null,
  hover: null,
  showHold: false,
  showProblems: false,
  git: null,
  results: null,
  resultsError: null,
  traffic: null,
  search: null,
  series: null,
  yearBefore: localStorage.getItem(NO_YEAR) === null,
  mapShows: localStorage.getItem(MAP) === "traffic" ? "traffic" : "work",
  hits: new Set(),
  changes: new Map(),
  showChanges: false,
  waiting: false,
  keepFolded: localStorage.getItem(FOLDED) === "1",
  openRows: new Set(),
  schedule: "scheduled",
  doneWeeks: DONE_STEP,
  workTypes: new Set(),
  logFor: null,
  seoForm: null,
  panel: "scheduled",
  ideaForm: null,
  editing: null,
  cardForm: null,
  toast: null,
};

type Listener = (keys: (keyof State)[]) => void;
const listeners: Listener[] = [];

export function subscribe(fn: Listener) {
  listeners.push(fn);
}

const FORMS = ["logFor", "seoForm", "ideaForm", "editing", "cardForm"] as const;

/** A page over the current view that is not a project. */
export const covering = () => (state.cardForm === "new" || state.cardForm === "settings" ? state.cardForm : null);

export const formOpen = () => FORMS.some((k) => state[k]);

/** The tab that has to be on screen for what was just opened or picked. */
function panelFor(patch: Partial<State>): Panel | null {
  if (patch.ideaForm) return "ideas";
  const site = patch.project ?? state.project;
  if (patch.seoForm && site) return "seo";
  // A week picked by hand, not one that moved with new data or behind a form.
  const { snap } = state;
  if (patch.selectedCol == null || patch.snap || !snap || formOpen()) return null;
  const week = snap.map.weeks[patch.selectedCol]?.monday;
  return week && snap.scheduled.some((s) => s.site === site && monday(s.date) === week) ? "scheduled" : null;
}

export function set(patch: Partial<State>) {
  // Choosing a view leaves the open project.
  if (patch.view && !("project" in patch)) patch = { ...patch, project: null, selectedCol: null };
  // One form at a time: opening one, or going elsewhere, closes the others.
  const opened = FORMS.find((k) => patch[k]);
  if (opened || (patch.view && (patch.view !== state.view || covering())) || ("project" in patch && patch.project !== state.project)) {
    patch = { ...patch };
    for (const k of FORMS) if (k !== opened) patch[k] = null;
  }
  const panel = panelFor(patch);
  if (panel) patch = { ...patch, panel };
  if (state.waiting && !FORMS.some((k) => (k in patch ? patch[k] : state[k]))) patch = { ...patch, waiting: false };
  Object.assign(state, patch);
  const keys = Object.keys(patch) as (keyof State)[];
  for (const fn of listeners) fn(keys);
}

export function track(id: string | null | undefined): Track | undefined {
  if (!id || !state.snap) return undefined;
  return state.snap.map.tracks.find((t) => t.id === id);
}

/** Past due with nothing new scheduled in time. No other status counts as late. */
export const isLate = (t: Track) => t.status === "overdue";

export function matchesFilter(t: Track | undefined): boolean {
  const q = state.filter.trim().toLowerCase();
  return !q || (t !== undefined && (t.name.toLowerCase().includes(q) || t.id.includes(q)));
}

/** Tracks in display order, after the filter and the hold toggle. */
export function visibleTracks(): Track[] {
  if (!state.snap) return [];
  const searching = state.filter.trim() !== "";
  return state.snap.map.tracks.filter((t) => (searching ? matchesFilter(t) : t.tier !== "hold" || state.showHold));
}

export function currentCol(): number {
  return state.snap ? state.snap.map.weeks.findIndex((w) => w.current) : -1;
}

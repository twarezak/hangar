import type { GitStatus, SeoForm, Session, Snapshot, Track } from "./types";

export interface Cursor {
  track: string;
  col: number;
}

export type View = "next" | "schedule" | "map";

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
  filter: string;
  /** Week picked in the open project. */
  selectedCol: number | null;
  cursor: Cursor | null;
  /** What the LCD shows while the pointer rests on something. */
  hover: Cursor | { track: string; col: null } | null;
  showHold: boolean;
  showProblems: boolean;
  git: GitStatus | null;
  /** Pads that just changed on disk: "trackId|col". */
  hits: Set<string>;
  logFor: string | null;
  /** Open SEO form on the project card. */
  seoForm: SeoForm | null;
  /** Id of the entry open for editing. */
  editing: string | null;
  /** The project card form: details of the open project, or a new project over the current view. */
  cardForm: "edit" | "new" | null;
  toast: string | null;
}

export const state: State = {
  project: null,
  view: "next",
  session: null,
  snap: null,
  loadError: null,
  folderError: null,
  back: 26,
  ahead: 12,
  filter: "",
  selectedCol: null,
  cursor: null,
  hover: null,
  showHold: false,
  showProblems: false,
  git: null,
  hits: new Set(),
  logFor: null,
  seoForm: null,
  editing: null,
  cardForm: null,
  toast: null,
};

type Listener = (keys: (keyof State)[]) => void;
const listeners: Listener[] = [];

export function subscribe(fn: Listener) {
  listeners.push(fn);
}

const FORMS = ["logFor", "seoForm", "editing", "cardForm"] as const;

export function set(patch: Partial<State>) {
  // Choosing a view leaves the open project.
  if (patch.view && !("project" in patch)) patch = { ...patch, project: null, selectedCol: null };
  // One form at a time: opening one, or going elsewhere, closes the others.
  const opened = FORMS.find((k) => patch[k]);
  if (opened || (patch.view && (patch.view !== state.view || state.cardForm === "new")) || ("project" in patch && patch.project !== state.project)) {
    patch = { ...patch };
    for (const k of FORMS) if (k !== opened) patch[k] = null;
  }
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

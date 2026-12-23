import type { GitStatus, SeoForm, Session, Snapshot, Track } from "./types";

export interface Cursor {
  track: string;
  col: number;
}

export interface State {
  session: Session | null;
  snap: Snapshot | null;
  loadError: string | null;
  back: number;
  ahead: number;
  filter: string;
  selected: string | null;
  /** Week column highlighted in the detail view. */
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
  toast: string | null;
}

export const state: State = {
  session: null,
  snap: null,
  loadError: null,
  back: 26,
  ahead: 12,
  filter: "",
  selected: null,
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
  toast: null,
};

type Listener = (keys: (keyof State)[]) => void;
const listeners: Listener[] = [];

export function subscribe(fn: Listener) {
  listeners.push(fn);
}

const FORMS = ["logFor", "seoForm", "editing"] as const;

export function set(patch: Partial<State>) {
  // One form at a time: opening one, or leaving the project, closes the others.
  const opened = FORMS.find((k) => patch[k]);
  if (opened || ("selected" in patch && patch.selected !== state.selected)) {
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

/** Tracks in display order, after the filter and the hold toggle. */
export function visibleTracks(): Track[] {
  if (!state.snap) return [];
  const q = state.filter.trim().toLowerCase();
  return state.snap.map.tracks.filter((t) => {
    if (q) return t.name.toLowerCase().includes(q) || t.id.includes(q);
    return t.tier !== "hold" || state.showHold;
  });
}

export function currentCol(): number {
  return state.snap ? state.snap.map.weeks.findIndex((w) => w.current) : -1;
}

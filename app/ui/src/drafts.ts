// Unsaved form values. A form that closes without saving leaves them here, and
// they come back when the same form opens again. Saving, Cancel and "Start
// over" forget them, and so does quitting the app.
import { h } from "./dom";
import { state } from "./store";

interface Draft {
  /** What the form showed before it was changed. */
  seen: object;
  values: object;
}

export interface Restored<T> {
  values: T;
  /** Some of the values are unsaved changes. */
  changed: boolean;
  /** A field changed here has also changed on disk. */
  conflict: boolean;
}

const drafts = new Map<string, Draft>();
// The same project id can exist in another data folder.
const inFolder = (key: string) => `${state.session?.dataDir}|${key}`;

/** `seen` with the unsaved changes on top; fields left alone follow the disk. */
export function restore<T extends object>(key: string, seen: T): Restored<T> {
  const out: Restored<T> = { values: { ...seen }, changed: false, conflict: false };
  const draft = drafts.get(inFolder(key));
  if (!draft) return out;
  const was = draft.seen as T;
  const mine = draft.values as T;
  for (const k of Object.keys(mine) as (keyof T)[]) {
    if (Object.is(mine[k], was[k]) || Object.is(mine[k], seen[k])) continue;
    out.values[k] = mine[k];
    out.changed = true;
    if (!Object.is(seen[k], was[k])) out.conflict = true;
  }
  return out;
}

/** Remembers what `read` returns on every change in the form. */
export function keepDraft<T extends object>(form: HTMLElement, key: string, seen: T, read: () => T) {
  form.addEventListener("input", () => {
    const values = read();
    const same = (Object.keys(values) as (keyof T)[]).every((k) => Object.is(values[k], seen[k]));
    if (same) dropDraft(key);
    else drafts.set(inFolder(key), { seen, values });
  });
}

export function dropDraft(key: string) {
  drafts.delete(inFolder(key));
}

/** Says that the form holds unsaved changes; `again` builds it without them. */
export function draftNote(key: string, r: Restored<object>, again: () => HTMLElement): HTMLElement | null {
  if (!r.changed) return null;
  const text = r.conflict ? "This was changed elsewhere while you were editing. The form shows your version, and saving replaces the other one." : "Your unsaved changes are back.";
  const startOver = (e: Event) => {
    const form = (e.target as HTMLElement).closest("form");
    dropDraft(key);
    form?.replaceWith(again());
  };
  return h("p.draft-note", null, h("span", null, text), h("button.link", { type: "button", onclick: startOver }, "Start over"));
}

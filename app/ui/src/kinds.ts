// The work types from settings.json: their names, colours and order.
import { state } from "./store";
import type { Counts, WorkType } from "./types";

export const kinds = (): WorkType[] => state.snap?.settings.kinds ?? [];

/** Types to offer in a form: the shown ones, and hidden ones already counted there. */
export const offered = (counts: Counts): WorkType[] => kinds().filter((k) => !k.hidden || (counts[k.id] ?? 0) > 0);

/** The types counted in `c`, in the order of the settings. */
export const counted = (c: Counts): { kind: WorkType; n: number }[] => kinds().flatMap((kind) => (c[kind.id] ? [{ kind, n: c[kind.id]! }] : []));

export const total = (c: Counts): number => counted(c).reduce((sum, x) => sum + x.n, 0);

/** The type with the largest count; the first in the settings wins ties. */
export function dominant(c: Counts): WorkType | null {
  let best: { kind: WorkType; n: number } | null = null;
  for (const x of counted(c)) if (!best || x.n > best.n) best = x;
  return best?.kind ?? null;
}

/** The type a week shows: new content if there is any, as that is what a cadence tracks. */
export function shownKind(c: Counts): WorkType | null {
  return dominant(Object.fromEntries(counted(c).flatMap((x) => (x.kind.cadence ? [[x.kind.id, x.n]] : [])))) ?? dominant(c);
}

/** A type's colour as the `--k` that swatches, chips and steppers draw with. */
export const lamp = (kind: Pick<WorkType, "color"> | null) => (kind ? `--k: var(--lamp-${kind.color})` : null);

/** Only the counts of a document that also has other fields. */
export const countsOf = (doc: Record<string, unknown>): Counts => Object.fromEntries(kinds().flatMap((k) => (typeof doc[k.id] === "number" ? [[k.id, doc[k.id] as number]] : [])));

/** "2 new content, 1 fix" */
export const inWords = (c: Counts): string[] => counted(c).map(({ kind, n }) => `${n} ${kind.name.toLowerCase()}`);

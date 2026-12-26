// What changed on disk without Hangar: the work of agents, `git pull` or an
// editor. Found by comparing two snapshots, so it does not need the watcher.
import { short } from "./format";
import type { Snapshot } from "./types";

const KINDS = ["sites", "entries", "seo", "ideas", "history"] as const;

/** Project id to what changed in it, in words. `own` are files this app just wrote. */
export function diskChanges(before: Snapshot, after: Snapshot, own: string[]): Map<string, string[]> {
  const written = new Set(own.map((f) => f.replace(/\\/g, "/")));
  const out = new Map<string, string[]>();
  for (const kind of KINDS) {
    const was = before[kind];
    const is = after[kind];
    for (const id of new Set([...Object.keys(was), ...Object.keys(is)])) {
      if (written.has(`${kind}/${id}.json`) || JSON.stringify(was[id]) === JSON.stringify(is[id])) continue;
      const doc = kind === "entries" ? (after.entries[id] ?? before.entries[id]) : null;
      const site = doc ? doc.site : id;
      out.set(site, [...(out.get(site) ?? []), describe(kind, !was[id], !is[id], doc?.date, after.map.today)]);
    }
  }
  return out;
}

function describe(kind: (typeof KINDS)[number], added: boolean, removed: boolean, date: string | undefined, today: string): string {
  if (date) {
    const what = date > today ? "scheduled entry" : "entry";
    return added ? `new ${what} for ${short(date)}` : `${what} of ${short(date)} ${removed ? "removed" : "changed"}`;
  }
  if (kind === "sites") return added ? "project added" : removed ? "project removed" : "details changed";
  if (kind === "ideas") return "ideas changed";
  return `${kind === "seo" ? "SEO" : "history"} changed`;
}

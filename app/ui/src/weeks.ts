// The week ruler shared by the map and the project view.
import { h } from "./dom";
import { addDays, daysBetween, month } from "./format";
import type { Week } from "./types";

export function colOf(weeks: Week[], date: string | null): number {
  if (!date) return -1;
  return weeks.findIndex((w) => w.monday <= date && date <= addDays(w.monday, 6));
}

/** ISO week number of the week that starts on this Monday. */
export function isoWeek(monday: string): number {
  // The Thursday decides which year the week belongs to.
  const thursday = addDays(monday, 3);
  return Math.floor(daysBetween(`${thursday.slice(0, 4)}-01-01`, thursday) / 7) + 1;
}

/** Month bands and week numbers; `first` is the grid column of the first week. */
export function weekHeads(weeks: Week[], first: number): HTMLElement[] {
  // A week belongs to the month its Thursday falls in, as ISO weeks do.
  const m = (w: Week) => month(addDays(w.monday, 3));
  const months: HTMLElement[] = [];
  let start = 0;
  for (let i = 1; i <= weeks.length; i++) {
    if (i < weeks.length && m(weeks[i]) === m(weeks[start])) continue;
    const span = i - start;
    months.push(h("div.month", { style: `grid-column: ${start + first} / span ${span}`, "data-alt": String(months.length % 2) }, span >= 2 ? m(weeks[start]) : ""));
    start = i;
  }
  const nums = weeks.map((w, i) =>
    h("div.wk", { style: `grid-column: ${i + first}`, class: [w.current ? "cur" : "", w.future ? "fut" : ""].join(" ") }, String(w.isoWeek)),
  );
  return [...months, ...nums];
}

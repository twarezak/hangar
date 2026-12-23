import type { Counts, Kind } from "./types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function parse(d: string): Date {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

export function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: string, n: number): string {
  const x = parse(d);
  x.setUTCDate(x.getUTCDate() + n);
  return iso(x);
}

/** Same day `n` months later, or the last day of a shorter month. */
export function addMonths(d: string, n: number): string {
  const x = parse(d);
  const day = x.getUTCDate();
  x.setUTCDate(1);
  x.setUTCMonth(x.getUTCMonth() + n + 1, 0);
  x.setUTCDate(Math.min(day, x.getUTCDate()));
  return iso(x);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000);
}

export function month(d: string): string {
  return MONTHS[parse(d).getUTCMonth()];
}

/** "17 Dec" */
export function short(d: string): string {
  const x = parse(d);
  return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`;
}

/** "Tue 22 Dec" */
export function withDay(d: string): string {
  return `${DAYS[parse(d).getUTCDay()]} ${short(d)}`;
}

/** "14–20 Dec" for a week starting on `monday`. */
export function weekSpan(monday: string): string {
  const end = addDays(monday, 6);
  const a = parse(monday);
  const b = parse(end);
  return a.getUTCMonth() === b.getUTCMonth()
    ? `${a.getUTCDate()}–${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]}`
    : `${short(monday)} – ${short(end)}`;
}

export function relative(d: string, today: string): string {
  const n = daysBetween(today, d);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  const abs = Math.abs(n);
  const span = abs >= 14 ? `${Math.round(abs / 7)} weeks` : `${abs} days`;
  return n > 0 ? `in ${span}` : `${span} ago`;
}

/** How long ago `d` was due: "18 days late", or "due today". */
export function lateness(d: string, today: string): string {
  const n = daysBetween(d, today);
  return n > 0 ? `${plural(n, "day")} late` : "due today";
}

/** Monday of the ISO week that holds `d`. */
export function monday(d: string): string {
  return addDays(d, -((parse(d).getUTCDay() + 6) % 7));
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** "week", "4 weeks": reads after "every". */
export function weeksText(n: number): string {
  return n === 1 ? "week" : `${n} weeks`;
}

export function total(c: Counts): number {
  return (c.new ?? 0) + (c.fix ?? 0) + (c.tech ?? 0) + (c.sponsored ?? 0);
}

/** The kind with the largest count; new content wins ties. */
export function dominant(c: Counts): Kind | null {
  let best: Kind | null = null;
  let max = 0;
  for (const k of ["new", "fix", "tech", "sponsored"] as Kind[]) {
    const v = c[k] ?? 0;
    if (v > max) {
      max = v;
      best = k;
    }
  }
  return best;
}

export function pct(x: number): string {
  if (x > 0 && x < 0.01) return "<1%";
  return `${Math.round(x * 100)}%`;
}

export function cadence(c: number): string {
  return c > 0 ? `${c}w` : "—";
}

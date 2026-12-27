// Clicks from Google: the chart over a project's weeks, the Search tab with what
// moved, and the figures on the tiles.
import { readSearch, showSeries } from "./data";
import { h } from "./dom";
import { addDays, short } from "./format";
import { set, showYearBefore, state, track } from "./store";
import type { Moved, NextItem, Series, SiteTraffic, Snapshot, Totals, TrafficWeek, Week } from "./types";

const whole = new Intl.NumberFormat("en-GB");
/** Below this many clicks a percentage says more about chance than about the project. */
const FEW = 30;
const FEW_IN_WEEK = 8;

export const clicks = (n: number) => `${whole.format(n)} ${n === 1 ? "click" : "clicks"}`;

/** "+13%", or null when there was too little to compare with. */
export function change(now: number, then: number | undefined): string | null {
  if (then === undefined || then < FEW) return null;
  const p = Math.round((now / then - 1) * 100);
  return p === 0 ? "0%" : `${p > 0 ? "+" : "\u2212"}${whole.format(Math.abs(p))}%`;
}

/** "45,620 clicks in 28 days, +13% on the 28 before, +8% on last year" */
export function summary(t: SiteTraffic): string {
  const before = change(t.last.clicks, t.before?.clicks);
  const year = change(t.last.clicks, t.yearAgo?.clicks);
  return [`${clicks(t.last.clicks)} in the 28 days to ${short(t.newest)}`, before && `${before} on the 28 before`, year && `${year} on last year`].filter(Boolean).join(", ");
}

/** A week of a whole site, and the same week a year earlier. */
export function siteWeek(site: string, monday: string): { now: TrafficWeek; year: TrafficWeek | undefined } | null {
  const weeks = state.traffic?.[site]?.weeks;
  const now = weeks?.find((w) => w.monday === monday);
  if (!now) return null;
  const before = addDays(monday, -364);
  const year = weeks?.find((w) => w.monday === before);
  return { now, year: year?.days === 7 ? year : undefined };
}

/** What one week says in words. */
function weekText(site: string, monday: string): string | null {
  const weeks = weeksOf(site);
  const w = weeks?.get(monday);
  if (!w) return null;
  const year = state.yearBefore ? weeks?.get(addDays(monday, -364)) : undefined;
  return [
    `${clicks(w.clicks)}${w.days < 7 ? ` so far, ${w.days} of 7 days` : ""}`,
    year && year.days === 7 ? `${whole.format(year.clicks)} in the same week a year earlier` : null,
    `${whole.format(w.impressions)} impressions`,
    w.position === null ? null : `position ${w.position.toFixed(1)}`,
  ]
    .filter(Boolean)
    .join(", ");
}

const seriesOf = (site: string): Series | null => (state.series?.site === site ? state.series : null);

function weeksOf(site: string): Map<string, TrafficWeek> | null {
  const list = seriesOf(site)?.weeks ?? state.traffic?.[site]?.weeks;
  return list ? new Map(list.map((w) => [w.monday, w])) : null;
}

const quoted = (s: Pick<Series, "kind" | "name">) => (s.kind === "query" ? `“${s.name}”` : s.name);

/** The picked week in words, naming the page or query on the chart. */
export function pickedText(site: string, monday: string): string | null {
  const text = weekText(site, monday);
  const series = seriesOf(site);
  return text && `Google${series ? `, ${quoted(series)}` : ""}: ${text}`;
}

/** "823", "5.2k", "46k": short enough for the column of one week. */
export function brief(n: number): string {
  if (n < 1000) return String(n);
  if (n < 9950) return `${(n / 1000).toFixed(1)}k`;
  return n < 999_500 ? `${Math.round(n / 1000)}k` : `${(n / 1_000_000).toFixed(1)}M`;
}

/** The same for a change: "−46%", and "2.4×" once it more than doubled. */
function briefChange(now: number, then: number): string {
  if (then < FEW_IN_WEEK) return "";
  const x = now / then;
  if (x >= 9.95) return `${Math.round(x)}×`;
  if (x >= 2) return `${x.toFixed(1)}×`;
  const p = Math.round((x - 1) * 100);
  return p === 0 ? "0%" : `${p > 0 ? "+" : "−"}${Math.abs(p)}%`;
}

/** Two or three round values for the scale. */
function ticks(top: number): number[] {
  const rough = top / 2.5;
  const power = 10 ** Math.floor(Math.log10(Math.max(1, rough)));
  const step = Math.max(1, ([1, 2, 5, 10].find((m) => m * power >= rough) ?? 10) * power);
  return Array.from({ length: Math.floor(top / step) }, (_, i) => (i + 1) * step);
}

/** Last 28 days against the 28 before and a year ago. A page or a query is known by weeks, so it gets 4 full ones. */
function figures(site: string): HTMLElement | null {
  const traffic = state.traffic?.[site];
  if (!traffic) return null;
  const series = seriesOf(site);
  let now = traffic.last.clicks;
  let before = traffic.before?.clicks;
  let year = traffic.yearAgo?.clicks;
  let period = `28 days to ${short(traffic.newest)}`;
  let earlier = "the 28 days before";
  if (series) {
    const full = series.weeks.filter((w) => w.days === 7);
    const sum = (from: number, to?: number) => {
      const part = full.slice(from, to);
      return part.length === 4 ? part.reduce((n, w) => n + w.clicks, 0) : undefined;
    };
    now = sum(-4) ?? 0;
    before = sum(-8, -4);
    year = sum(-56, -52);
    period = "Last 4 full weeks";
    earlier = "the 4 weeks before";
  }
  const compared = (label: string, then: number | undefined) =>
    then === undefined ? null : h("div", null, h("dt", null, `Against ${label}`), h("dd", null, change(now, then) ?? "\u2013", h("span", null, `from ${whole.format(then)}`)));
  return h("dl.traffic-figures", null, h("div.now", null, h("dt", null, period), h("dd", null, whole.format(now), h("span", null, now === 1 ? "click" : "clicks"))), compared(earlier, before), compared("a year earlier", year));
}

export interface TrafficRows {
  head: HTMLElement;
  plot: HTMLElement;
  numbers: HTMLElement[];
}

/** Clicks on the columns of the strip: a chart, and under it every number it is drawn from. */
export function trafficRows(site: string, weeks: Week[]): TrafficRows | null {
  const data = weeksOf(site);
  if (!state.traffic?.[site] || !data) return null;
  const series = seriesOf(site);
  const pairs = weeks.map((w) => {
    const now = data.get(w.monday);
    const year = data.get(addDays(w.monday, -364));
    return { now, year: now && year?.days === 7 ? year : undefined };
  });
  const anyYear = pairs.some((p) => p.year);
  // Hidden, last year no longer sets the scale either, so the bars use the full height.
  const withYear = anyYear && state.yearBefore;
  const top = Math.max(1, ...pairs.map(({ now, year }) => Math.max(now?.clicks ?? 0, withYear ? (year?.clicks ?? 0) : 0)));
  const at = (n: number) => `${(n / top) * 100}%`;
  const picked = (i: number, more = "") => `${more}${i === state.selectedCol ? " picked" : ""}`;

  // The rows below say all of this in numbers, so a screen reader skips the drawing.
  const plot = h(
    "div.traffic-plot",
    { "aria-hidden": "true" },
    h("div.gutter.scale", null, ticks(top).map((n) => h("span", { style: `bottom: ${at(n)}` }, brief(n).replace(".0", "")))),
    pairs.map(({ now, year }, i) =>
      h(
        "div.traffic-week",
        { class: picked(i), "data-col": i },
        now ? h("i.bar", { class: now.days < 7 ? "partial" : "", style: `height: ${at(now.clicks)}` }) : null,
        withYear && year ? h("i.year", { style: `bottom: ${at(year.clicks)}` }) : null,
      ),
    ),
    h("div.lines", null, ticks(top).map((n) => h("i", { style: `bottom: ${at(n)}` }))),
  );

  const row = (name: string, label: (Node | string)[], cell: (p: (typeof pairs)[number]) => string) =>
    h("div.traffic-row", { role: "row", class: name }, h("div.gutter", { role: "rowheader" }, label), pairs.map((p, i) => h("span", { role: "gridcell", class: picked(i, p.now && p.now.days < 7 ? "partial" : ""), "data-col": i }, cell(p))));
  const toggle = h("label", null, h("input", { type: "checkbox", checked: state.yearBefore, "data-focus": "year-before", onchange: (e: Event) => showYearBefore((e.target as HTMLInputElement).checked) }), h("i.year", { "aria-hidden": "true" }), "Year earlier");
  const numbers = [
    row("now", [h("i.bar", { "aria-hidden": "true" }), "Clicks"], ({ now }) => (now ? brief(now.clicks) : "")),
    anyYear ? row("then", [toggle], ({ year }) => (withYear && year ? brief(year.clicks) : "")) : null,
    // An unfinished week is no match for a full one.
    withYear ? row("by", ["Change"], ({ now, year }) => (now && year && now.days === 7 ? briefChange(now.clicks, year.clicks) : "")) : null,
  ].filter((r) => r !== null);

  const head = h(
    "div.traffic-head",
    null,
    h("div.traffic-title", null, h("h2", null, series ? `Clicks from Google for ${quoted(series)}` : "Clicks from Google"), series ? h("button.link", { type: "button", "data-focus": "whole-site", onclick: () => set({ series: null }) }, "Show the whole site") : null),
    figures(site),
  );
  return { head, plot, numbers };
}

const position = (t: Totals) => (t.position === null ? "\u2013" : t.position.toFixed(1));

function table(site: string, kind: Series["kind"], title: string, rows: Moved[], impressions = false): HTMLElement | null {
  if (!rows.length) return null;
  const on = seriesOf(site);
  return h(
    "table.moved",
    null,
    h("caption", null, title),
    h("thead", null, h("tr", null, h("th", { scope: "col" }, kind === "page" ? "Page" : "Query"), h("th", { scope: "col" }, impressions ? "Impressions" : "Before"), h("th", { scope: "col" }, impressions ? "Clicks" : "Last 28 days"), h("th", { scope: "col" }, "Position"))),
    h(
      "tbody",
      null,
      rows.map((m) =>
        h(
          "tr",
          null,
          h(
            "th",
            { scope: "row" },
            h("button.moved-name", { type: "button", title: `Show ${m.name} on the chart`, "aria-pressed": String(on?.kind === kind && on.name === m.name), "data-focus": `moved|${title}|${m.name}`, onclick: () => void showSeries(site, kind, m.name) }, m.name),
          ),
          h("td", null, whole.format(impressions ? m.last.impressions : m.before.clicks)),
          h("td", null, whole.format(m.last.clicks)),
          h("td", null, position(m.last)),
        ),
      ),
    ),
  );
}

/** What gained and lost clicks. A name puts that page or query on the chart above. */
export function searchSection(site: string): HTMLElement {
  const found = state.search?.site === site ? state.search : null;
  if (!found) {
    void readSearch(site);
    return h("section.moves", null, h("p.quiet", null, "Reading the Search Console archive…"));
  }
  const d = found.detail;
  if (!d) return h("section.moves", null, h("p.form-msg.err", null, found.error ?? "There is no Search Console archive on this computer."));
  const tables = [
    table(site, "page", "Pages that lost clicks", d.pages.down),
    table(site, "page", "Pages that gained clicks", d.pages.up),
    table(site, "query", "Queries that lost clicks", d.queries.down),
    table(site, "query", "Queries that gained clicks", d.queries.up),
    table(site, "query", "Often shown at positions 8 to 20", d.near, true),
  ].filter((t) => t !== null);
  return h(
    "section.moves",
    null,
    h("p.quiet", null, tables.length ? "The last 28 days against the 28 before. Pick a page or a query to see it on the chart." : "No page or query gained or lost 3 clicks or more in the last 28 days."),
    tables,
  );
}

/** Clicks of 28 days and the change, as the two figures of a tile. Null for a project Google knows nothing of. */
export function tileTraffic(site: string): { count: HTMLElement; by: HTMLElement } | null {
  const t = state.traffic?.[site];
  if (!t) return null;
  const now = t.last.clicks;
  const then = t.before?.clicks;
  const by = change(now, then);
  return {
    count: h("span.clicks", null, h("b", null, whole.format(now)), now === 1 ? " click" : " clicks"),
    by: h("span.by", { class: t.fell ? "fell" : "" }, by ?? ""),
  };
}

/** What the figures on the tiles are, said once for all of them. */
export function tilesNote(): string | null {
  const newest = Object.values(state.traffic ?? {})[0]?.newest;
  return newest ? `Clicks from Google in the 28 days to ${short(newest)}, and the change on the 28 days before.` : null;
}

/** "87 in 28 days, 228 in the 28 before, 953 a year earlier." */
export function fallText(t: SiteTraffic): string {
  return `${[`${clicks(t.last.clicks)} in 28 days`, t.before && `${whole.format(t.before.clicks)} in the 28 before`, t.yearAgo && `${whole.format(t.yearAgo.clicks)} a year earlier`].filter(Boolean).join(", ")}.`;
}

/** What needs doing, with falls in clicks after late content. The largest loss goes first. */
export function nextItems(snap: Snapshot): NextItem[] {
  const lost = (t: SiteTraffic) => (t.before?.clicks ?? 0) - t.last.clicks;
  const falls = Object.entries(state.traffic ?? {})
    .filter(([, t]) => t.fell)
    .sort(([, a], [, b]) => lost(b) - lost(a))
    .flatMap(([site, t]): NextItem[] => {
      const at = track(site);
      return at && at.tier !== "hold" ? [{ site, name: at.name, tier: at.tier, reason: "fell", detail: fallText(t), date: null, daysOver: null }] : [];
    });
  const late = snap.next.filter((i) => i.reason === "overdue");
  return [...late, ...falls, ...snap.next.filter((i) => i.reason !== "overdue")];
}

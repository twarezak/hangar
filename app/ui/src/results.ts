// What Search Console data says about an SEO check: the verdict first, then the
// numbers before and after the change, in columns.
import { h } from "./dom";
import { short } from "./format";
import { state } from "./store";
import type { CheckRef, CheckResult, Outcome, Period } from "./types";

const whole = new Intl.NumberFormat("en-GB");
const WORSE = ["hurt", "down", "ctrDown", "positionWorse", "noImpressions"];

/** Dates inside a sentence from the core: "2027-01-10" is "10 Jan". */
const dated = (text: string) => text.replace(/\d{4}-\d{2}-\d{2}/g, short);

const verdict = (o: Outcome, text = o.text) => h("strong", { class: WORSE.includes(o.verdict) ? "worse" : "" }, text);

export function resultFor(site: string, c: CheckRef): CheckResult | null {
  return state.results?.checks.find((x) => x.site === site && x.date === c.date && x.what === c.what) ?? null;
}

/** The answer in one line: "Clicks down", or "Hurt, 3 × No clear change" for several measures. */
export function answer(r: CheckResult): HTMLElement | null {
  if (!r.outcomes.length) return null;
  const same = new Map<string, Outcome[]>();
  for (const o of r.outcomes) same.set(o.text, [...(same.get(o.text) ?? []), o]);
  // Until there is data, how many measures wait for it does not matter.
  if (same.size === 1 && r.outcomes[0].verdict === "tooEarly") return h("p.answer", null, verdict(r.outcomes[0]));
  const parts = [...same.values()].map((list) => verdict(list[0], list.length > 1 ? `${list.length} × ${list[0].text}` : list[0].text));
  return h("p.answer", null, parts.flatMap((p, i) => (i ? [", ", p] : [p])));
}

function percent(before: number, after: number): string {
  if (!before) return "";
  const p = Math.round((after / before - 1) * 100);
  return p === 0 ? "0%" : `${p > 0 ? "+" : "−"}${whole.format(Math.abs(p))}%`;
}

/** Places gained or lost; a lower position is the better one. */
function places(before: number | null, after: number | null): string {
  if (before === null || after === null) return "";
  const by = Math.abs(after - before).toFixed(1);
  return by === "0.0" ? "same" : `${by} ${after < before ? "better" : "worse"}`;
}

/** `changed`: there is a day of change between the two periods. */
function numbers(b: Period, a: Period, changed: boolean): HTMLElement {
  const row = (name: string, p: Period) =>
    h(
      "tr",
      null,
      h("th", { scope: "row" }, name, h("span", null, `${short(p.first)} – ${short(p.last)}`)),
      [whole.format(p.clicks), whole.format(p.impressions), `${(p.ctr * 100).toFixed(2)}%`, p.position === null ? "–" : p.position.toFixed(1)].map((x) => h("td", null, x)),
    );
  return h(
    "table.compared",
    null,
    h("thead", null, h("tr", null, h("td"), ["Clicks", "Impressions", "CTR", "Position"].map((x) => h("th", { scope: "col" }, x)))),
    h(
      "tbody",
      null,
      row(changed ? "Before" : "Earlier", b),
      row(changed ? "After" : "Latest", a),
      h("tr.by", null, h("th", { scope: "row" }, "Change"), [percent(b.clicks, a.clicks), percent(b.impressions, a.impressions), percent(b.ctr, a.ctr), places(b.position, a.position)].map((x) => h("td", null, x))),
    ),
  );
}

function outcome(o: Outcome, alone: boolean): HTMLElement {
  return h(
    "li",
    null,
    // A single verdict already stands above the check.
    h("p", null, alone ? null : [verdict(o), ". "], `${o.subject}: ${dated(o.detail)}.`),
    o.before && o.after ? numbers(o.before, o.after, o.verdict !== "noDate") : null,
    o.index.map((i) => h("p", null, `${i.page} in Google: ${i.state ?? "not asked yet"}${i.lastCrawl ? `, last crawl ${short(i.lastCrawl)}` : ""}.`)),
  );
}

export function evidence(r: CheckResult): HTMLElement {
  if (r.error) return h("p.no-result", null, `No result: ${r.error}.`);
  // Nothing measured yet: the same date for each measure would only repeat itself.
  const first = r.outcomes[0];
  if (r.outcomes.every((o) => o.verdict === "tooEarly" && o.detail === first.detail && !o.index.some((i) => i.state))) return h("p.no-result", null, `${dated(first.detail).replace(/^a/, "A")}.`);
  return h("ul.outcomes", { "aria-label": "Numbers from Search Console" }, r.outcomes.map((o) => outcome(o, r.outcomes.length === 1)));
}

/** A closed check keeps its result at the end of its text: "… → Result: clicks up". */
export function split(what: string): [string, string | null] {
  const at = what.search(/\s→\s(?=\p{L}+:\s)/u);
  return at < 0 ? [what, null] : [what.slice(0, at), what.slice(at).replace(/^\s→\s\p{L}+:\s*/u, "")];
}

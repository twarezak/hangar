// What Search Console data says about an SEO check: a verdict for each measure
// and the numbers before and after the change.
import { h } from "./dom";
import { short } from "./format";
import { state } from "./store";
import type { CheckRef, Outcome, Period } from "./types";

const whole = new Intl.NumberFormat("en-GB");

const position = (p: Period) => (p.position === null ? "none" : p.position.toFixed(1));

function numbers(name: string, before: string, after: string): HTMLElement {
  return h("div", null, h("dt", null, name), h("dd", null, before, h("span.to", { "aria-label": "to" }, "→"), after));
}

function outcome(o: Outcome): HTMLElement {
  const { before: b, after: a } = o;
  return h(
    "li",
    null,
    h("p", null, h("strong", { class: ["hurt", "down", "ctrDown", "positionWorse"].includes(o.verdict) ? "worse" : "" }, `${o.text}.`), ` ${o.subject}: ${o.detail}.`),
    b && a
      ? h(
          "dl",
          { title: `${short(b.first)} to ${short(b.last)}, then ${short(a.first)} to ${short(a.last)}` },
          numbers("Clicks", whole.format(b.clicks), whole.format(a.clicks)),
          numbers("Impressions", whole.format(b.impressions), whole.format(a.impressions)),
          numbers("CTR", `${(b.ctr * 100).toFixed(2)}%`, `${(a.ctr * 100).toFixed(2)}%`),
          numbers("Position", position(b), position(a)),
        )
      : null,
    o.index.map((i) => h("p.index", null, `${i.page} in Google: ${i.state ?? "not asked yet"}${i.lastCrawl ? `, last crawl ${short(i.lastCrawl)}` : ""}.`)),
  );
}

export function resultOf(site: string, c: CheckRef): HTMLElement | null {
  const r = state.results?.checks.find((x) => x.site === site && x.date === c.date && x.what === c.what);
  if (!r) return null;
  if (r.error) return h("p.no-result", null, `No result: ${r.error}.`);
  return h("ul.outcomes", { "aria-label": "Results from Search Console" }, r.outcomes.map(outcome));
}

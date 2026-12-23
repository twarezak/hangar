// The right rail: "Up next" and "Scheduled" across projects, or one
// project's card and Shiplog when a track is selected.
import { api } from "./api";
import { fact, focusIn, h, icon } from "./dom";
import { addDays, cadence, pct, relative, short, weekSpan, withDay } from "./format";
import { chips, logForm, shiplogSection } from "./entries";
import { seoSection } from "./seo";
import { colOf } from "./sequencer";
import { focusIn, seoSection } from "./seo";
import { set, state, track } from "./store";
import type { NextItem, Reason, Snapshot, Track } from "./types";

const REASON: Record<Reason, string> = {
  overdue: "Late",
  seo: "SEO",
  never: "No new",
  dueSoon: "Due soon",
  light: "Light",
};

function select(site: string) {
  set({ selected: site, selectedCol: null, logFor: null });
}

function nextList(snap: Snapshot): HTMLElement {
  const items = snap.next;
  const heavy = snap.map.tracks.filter((t) => t.balance === "heavy");
  const row = (i: NextItem, idx: number) =>
    h(
      "li",
      null,
      h(
        "button.next-row",
        { type: "button", onclick: () => select(i.site), class: idx === 0 ? "first" : "", "data-reason": i.reason },
        h("span.reason", null, REASON[i.reason]),
        h("span.who", null, i.name),
        h("span.what", null, i.detail),
      ),
    );
  return h(
    "section.panel",
    { "aria-labelledby": "next-h" },
    h("h2#next-h.panel-h", null, "Up next", h("span.count", null, String(items.length))),
    items.length
      ? h("ol.next", null, items.map(row))
      : h("p.quiet", null, "Nothing is late. Every project with a cadence has new content in time."),
    heavy.length
      ? h(
          "div.heavy",
          null,
          h("h3.sub-h", null, "Taking more than its share"),
          h(
            "ul.next",
            null,
            heavy.map((t) =>
              h(
                "li",
                null,
                h(
                  "button.next-row",
                  { type: "button", "data-reason": "heavy", onclick: () => select(t.id) },
                  h("span.reason", null, "Heavy"),
                  h("span.who", null, t.name),
                  h("span.what", null, `${pct(t.share)} of the last 8 weeks' work; a ${t.tier} project would get about ${pct(t.expectedShare)}`),
                ),
              ),
            ),
          ),
        )
      : null,
  );
}

function scheduledList(snap: Snapshot): HTMLElement {
  const byWeek = new Map<string, typeof snap.scheduled>();
  for (const s of snap.scheduled) {
    const w = snap.map.weeks[colOf(snap.map.weeks, s.date)];
    const key = w ? w.monday : mondayOf(s.date);
    if (!byWeek.has(key)) byWeek.set(key, []);
    byWeek.get(key)!.push(s);
  }
  const groups = [...byWeek.entries()].map(([monday, list]) => {
    const w = snap.map.weeks.find((x) => x.monday === monday);
    return h(
      "li.week-group",
      null,
      h("h3.week-h", null, h("span.wn", null, w ? `W${w.isoWeek}` : ""), h("span", null, weekSpan(monday))),
      h(
        "ul",
        null,
        list.map((s) =>
          h(
            "li",
            null,
            h(
              "button.sched-row",
              { type: "button", onclick: () => select(s.site) },
              h("span.day", null, withDay(s.date).split(" ").slice(0, 2).join(" ")),
              h("span.who", null, track(s.site)?.name ?? s.site),
              chips(s.counts, true),
              s.note ? h("span.what", null, s.note) : null,
            ),
          ),
        ),
      ),
    );
  });
  return h(
    "section.panel",
    { "aria-labelledby": "sched-h" },
    h("h2#sched-h.panel-h", null, "Scheduled", h("span.count", null, String(snap.scheduled.length))),
    groups.length
      ? h("ol.sched", null, groups)
      : h("p.quiet", null, "Nothing scheduled. An entry with a future date is a planned publication, for example from a publishing schedule."),
  );
}

function mondayOf(d: string): string {
  const x = new Date(`${d}T00:00:00Z`);
  const wd = (x.getUTCDay() + 6) % 7;
  return addDays(d, -wd);
}

function detail(snap: Snapshot, t: Track): HTMLElement {
  const site = snap.sites[t.id];
  const seo = snap.seo[t.id];
  const today = snap.map.today;

  const status: Record<Track["status"], [string, string]> = {
    overdue: [`${t.daysOver} days past due`, "late"],
    never: ["No new content logged yet", "late"],
    dueSoon: [t.due ? `New content due ${relative(t.due, today)}` : "Due soon", "soon"],
    planned: ["New content is scheduled in time", "ok"],
    ok: [t.due ? `On rhythm, next due ${relative(t.due, today)}` : "On rhythm", "ok"],
    paused: ["On hold: skipped in planning", "quiet"],
    noCadence: ["No cadence set", "quiet"],
  };
  const [statusLine, tone] = status[t.status];

  const links = [
    site?.url ? { label: site.url.replace(/^https?:\/\//, ""), href: site.url } : null,
    site?.github ? { label: "GitHub", href: site.github.startsWith("http") ? site.github : `https://github.com/${site.github}` } : null,
  ].filter(Boolean) as { label: string; href: string }[];

  return h(
    "section.detail",
    { "aria-labelledby": "detail-h" },
    h(
      "div.detail-top",
      null,
      h("button.back", { type: "button", onclick: () => set({ selected: null, selectedCol: null, logFor: null }) }, icon("back"), "All projects"),
      h("button.primary.small", { type: "button", onclick: () => set({ logFor: t.id, seoForm: null }) }, "Log work"),
    ),
    h("h2#detail-h.detail-h", null, t.name),
    h("p.detail-sub", null, [t.tier === "maint" ? "Maintenance" : t.tier[0].toUpperCase() + t.tier.slice(1), t.kind, t.cadence > 0 ? `new content every ${t.cadence} weeks` : "no cadence"].join(" · ")),
    links.length
      ? h(
          "p.links",
          null,
          links.map((l) => h("a", { href: l.href, onclick: (e: Event) => (e.preventDefault(), void api.openUrl(l.href)) }, l.label, icon("link"))),
        )
      : null,
    h(`p.status-line.${tone}`, null, statusLine),
    state.logFor === t.id ? logForm(t, today) : null,
    h(
      "dl.facts",
      null,
      fact("Last new", t.lastNew ? `${short(t.lastNew)}, ${relative(t.lastNew, today)}` : "—"),
      fact("Next scheduled", t.nextPlannedNew ? `${short(t.nextPlannedNew)}, ${relative(t.nextPlannedNew, today)}` : "—"),
      fact("Due by cadence", t.due ? short(t.due) : "—", t.status === "overdue" ? "late" : ""),
      fact("Share, 8 weeks", t.balance === "none" ? "not counted" : `${pct(t.share)} (expected ${pct(t.expectedShare)})`, t.balance === "heavy" ? "heavy" : t.balance === "light" ? "light" : ""),
      fact("Cadence", cadence(t.cadence)),
      fact("Planned entries", String(t.plannedCount)),
    ),
    site?.note ? h("p.card-note", null, site.note) : null,
    seo || t.kind === "site" ? seoSection(t.id, seo, today) : null,
    shiplogSection(snap, t),
  );
}

export function renderRail(root: HTMLElement) {
  const snap = state.snap;
  if (!snap) return;
  const t = track(state.selected);
  const active = document.activeElement;
  const focused = active instanceof HTMLElement && root.contains(active) ? active.dataset.focus : undefined;
  if (t) {
    root.replaceChildren(detail(snap, t));
  } else {
    root.replaceChildren(nextList(snap), scheduledList(snap));
  }
  if (focused) focusIn(root, focused);
}

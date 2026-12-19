// The right rail: "Up next" and "Scheduled" across projects, or one
// project's card and Shiplog when a track is selected.
import { api } from "./api";
import { h, icon } from "./dom";
import { addDays, cadence, pct, relative, short, total, weekSpan, withDay } from "./format";
import { colOf } from "./sequencer";
import { set, state, track } from "./store";
import type { Counts, EntryDoc, Kind, NextItem, Reason, Snapshot, Track } from "./types";
import { KIND_LABEL, KINDS } from "./types";
import { refresh } from "./main";

const REASON: Record<Reason, string> = {
  overdue: "Late",
  seo: "SEO",
  never: "No new",
  dueSoon: "Due soon",
  light: "Light",
};

/** Count chips: a drawn square in the kind's colour plus the number. */
export function chips(c: Counts, planned = false): HTMLElement {
  return h(
    "span.chips",
    null,
    ...KINDS.filter((k) => (c[k] ?? 0) > 0).map((k) =>
      h(`span.chip.${k}`, { class: planned ? "plan" : "", title: KIND_LABEL[k] }, h("i", { "aria-hidden": "true" }), String(c[k]), h("span.sr", null, ` ${KIND_LABEL[k]}`)),
    ),
  );
}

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

function fact(label: string, value: string | HTMLElement, tone = ""): HTMLElement {
  return h("div.fact", { class: tone }, h("dt", null, label), h("dd", null, value));
}

interface LogLine {
  id: string;
  date: string;
  counts: Counts;
  note: string;
  source: string;
  planned: boolean;
  history: boolean;
  extra: string | null;
}

function shiplog(snap: Snapshot, t: Track): LogLine[] {
  const today = snap.map.today;
  const lines: LogLine[] = Object.entries(snap.entries)
    .filter(([, e]) => e.site === t.id)
    .map(([id, e]: [string, EntryDoc]) => ({
      id,
      date: e.date,
      counts: { new: e.new, fix: e.fix, tech: e.tech, sponsored: e.sponsored },
      note: e.note ?? "",
      source: e.source ?? "",
      planned: e.date > today,
      history: false,
      extra: e.kind === "release" && e.version ? `Release ${e.version}` : null,
    }));
  const hist = snap.history[t.id];
  if (hist) {
    for (const [monday, w] of Object.entries(hist.weeks)) {
      lines.push({
        id: `history-${monday}`,
        date: monday,
        counts: { new: w.new, fix: w.fix, tech: w.tech, sponsored: w.sponsored },
        note: `Week of ${weekSpan(monday)}`,
        source: "imported history",
        planned: false,
        history: true,
        extra: null,
      });
    }
  }
  return lines.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

function logForm(t: Track, today: string): HTMLElement {
  const counts: Record<Kind, number> = { new: 0, fix: 0, tech: 0, sponsored: 0 };
  const out = h("output.form-msg", { "aria-live": "polite" });
  const stepper = (k: Kind) => {
    const val = h("span.val", { "aria-live": "polite" }, "0");
    const change = (d: number) => {
      counts[k] = Math.max(0, Math.min(20, counts[k] + d));
      val.textContent = String(counts[k]);
      wrap.dataset.on = counts[k] > 0 ? "1" : "";
    };
    const wrap = h(
      `div.stepper.${k}`,
      { role: "group", "aria-label": KIND_LABEL[k] },
      h("span.k", null, h("i", { "aria-hidden": "true" }), KIND_LABEL[k]),
      h("button.step-btn", { type: "button", "aria-label": `One less ${KIND_LABEL[k].toLowerCase()}`, onclick: () => change(-1) }, icon("minus")),
      val,
      h("button.step-btn", { type: "button", "aria-label": `One more ${KIND_LABEL[k].toLowerCase()}`, onclick: () => change(1) }, icon("plus")),
    );
    return wrap;
  };
  const date = h("input#log-date", { type: "date", value: today, required: true }) as HTMLInputElement;
  const note = h("textarea#log-note", { rows: 3, placeholder: "What was done, and where" }) as HTMLTextAreaElement;
  const save = h("button.primary", { type: "submit" }, "Save entry");
  const form = h(
    "form.log",
    {
      onsubmit: async (e: Event) => {
        e.preventDefault();
        if (total(counts) === 0 && !note.value.trim()) {
          out.textContent = "Add at least one count or a note.";
          out.className = "form-msg err";
          return;
        }
        save.setAttribute("disabled", "");
        save.textContent = "Saving…";
        try {
          const res = await api.log({ site: t.id, date: date.value, note: note.value.trim() || null, ...counts });
          set({ logFor: null, toast: `${res.created ? "Created" : "Updated"} ${res.file}` });
          await refresh([res.file]);
        } catch (err) {
          out.textContent = String(err);
          out.className = "form-msg err";
          save.removeAttribute("disabled");
          save.textContent = "Save entry";
        }
      },
    },
    h("div.steppers", null, KINDS.map(stepper)),
    h("label.field", { for: "log-date" }, h("span", null, "Date"), date, h("small", null, "A future date makes it a scheduled publication.")),
    h("label.field", { for: "log-note" }, h("span", null, "Note"), note),
    h(
      "div.form-actions",
      null,
      save,
      h("button.ghost", { type: "button", onclick: () => set({ logFor: null }) }, "Cancel"),
      out,
    ),
    h("p.quiet.small", null, "One entry per project per day: if one exists for this date, the counts are added to it."),
  );
  queueMicrotask(() => note.focus());
  return form;
}

function detail(snap: Snapshot, t: Track): HTMLElement {
  const site = snap.sites[t.id];
  const seo = snap.seo[t.id];
  const today = snap.map.today;
  const lines = shiplog(snap, t);
  const pickedMonday = state.selectedCol !== null ? snap.map.weeks[state.selectedCol]?.monday : null;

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

  const openChecks = (seo?.checks ?? []).filter((c) => !c.done).sort((a, b) => (a.date < b.date ? -1 : 1));

  return h(
    "section.detail",
    { "aria-labelledby": "detail-h" },
    h(
      "div.detail-top",
      null,
      h("button.back", { type: "button", onclick: () => set({ selected: null, selectedCol: null, logFor: null }) }, icon("back"), "All projects"),
      h("button.primary.small", { type: "button", onclick: () => set({ logFor: t.id }) }, "Log work"),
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
    seo
      ? h(
          "div.seo",
          null,
          h("h3.sub-h", null, "SEO"),
          h(
            "dl.facts",
            null,
            fact("Last audit", seo.lastAudit ? short(seo.lastAudit) : "—"),
            fact("Next audit", seo.nextAudit ? short(seo.nextAudit) : "—", seo.nextAudit && seo.nextAudit <= today ? "late" : ""),
          ),
          openChecks.length
            ? h(
                "ul.checks",
                null,
                openChecks.map((c) => h("li", { class: c.date <= today ? "late" : "" }, h("span.day", null, short(c.date)), h("span", null, c.what))),
              )
            : h("p.quiet.small", null, "No open checks."),
        )
      : null,
    h(
      "div.log-list",
      null,
      h("h3.sub-h", null, "Shiplog", h("span.count", null, String(lines.length))),
      lines.length
        ? h(
            "ol.entries",
            null,
            lines.map((l) => {
              const inPicked = pickedMonday ? l.date >= pickedMonday && l.date <= addDays(pickedMonday, 6) : false;
              return h(
                "li.entry",
                { class: [l.planned ? "planned" : "", l.history ? "hist" : "", inPicked ? "picked" : ""].join(" ") },
                h("span.day", null, l.history ? `W ${short(l.date)}` : short(l.date)),
                chips(l.counts, l.planned),
                h("span.what", null, l.extra ? h("strong", null, `${l.extra}. `) : null, l.note || h("span.quiet", null, "No note")),
                h("span.src", null, l.planned ? "scheduled" : l.source),
              );
            }),
          )
        : h("p.quiet", null, "No entries yet. Log the first piece of work with “Log work”, or run hangar log in a terminal."),
    ),
  );
}

export function renderRail(root: HTMLElement) {
  const snap = state.snap;
  if (!snap) return;
  const t = track(state.selected);
  if (t) {
    root.replaceChildren(detail(snap, t));
  } else {
    root.replaceChildren(nextList(snap), scheduledList(snap));
  }
}

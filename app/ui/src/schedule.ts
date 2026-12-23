// Every planned publication by week. Edit moves it without leaving the list.
import { openProject } from "./data";
import { h } from "./dom";
import { chips, editForm, toLine } from "./entries";
import { addDays, monday, weekSpan, withDay } from "./format";
import { prose } from "./prose";
import { matchesFilter, set, state, track } from "./store";
import type { Scheduled, Snapshot } from "./types";
import { colOf } from "./weeks";

function row(s: Scheduled, snap: Snapshot): HTMLElement {
  if (state.editing === s.id) return h("li.entry-edit", null, editForm(toLine(s.id, snap.entries[s.id], snap.map.today)));
  const name = track(s.site)?.name ?? s.site;
  return h(
    "li.pub",
    null,
    h("span.day", null, withDay(s.date)),
    h("button.proj", { type: "button", title: "Open project", "data-focus": `pub|${s.id}`, onclick: () => openProject(s.site, { week: monday(s.date), from: `pub|${s.id}` }) }, name),
    h("span.what", null, s.note ? prose(`sched|${s.id}`, s.note) : h("span.quiet", null, "No note")),
    chips(s.counts, true),
    h("button.link", { type: "button", "aria-label": `Edit the entry of ${withDay(s.date)} for ${name}`, "data-focus": `entry|${s.id}`, onclick: () => set({ editing: s.id }) }, "Edit"),
  );
}

export function renderSchedule(root: HTMLElement) {
  const snap = state.snap;
  if (!snap) return;
  const list = snap.scheduled.filter((s) => matchesFilter(track(s.site)));
  const thisWeek = monday(snap.map.today);
  const weeks = new Map<string, Scheduled[]>();
  for (const s of list) weeks.set(monday(s.date), [...(weeks.get(monday(s.date)) ?? []), s]);
  const label = (m: string) => (m === thisWeek ? "This week" : m === addDays(thisWeek, 7) ? "Next week" : null);
  root.replaceChildren(
    h(
      "div.page",
      null,
      h("h1.sr", null, "Schedule"),
      ...[...weeks].map(([m, items]) => {
        const w = snap.map.weeks[colOf(snap.map.weeks, m)];
        const range = [w ? `week ${w.isoWeek}` : null, weekSpan(m)].filter(Boolean).join(", ");
        const named = label(m);
        return h(
          "section.todos",
          null,
          h("h2", null, named ?? weekSpan(m), h("span.count", null, named ? range : w ? `week ${w.isoWeek}` : "")),
          h("ul", null, items.map((s) => row(s, snap))),
        );
      }),
      list.length
        ? ""
        : h("p.none", null, state.filter.trim() ? `Nothing scheduled matches “${state.filter.trim()}”.` : "Nothing is scheduled. An entry with a future date is a planned publication: log one with a later date, or let an agent add your publishing schedule."),
    ),
  );
}

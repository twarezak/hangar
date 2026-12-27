// Work of all projects by week: what is scheduled, or what was done. Edit
// changes an entry without leaving the list.
import { openProject } from "./data";
import { focusFirst, h } from "./dom";
import { chips, editForm, lines } from "./entries";
import type { LogLine } from "./entries";
import { addDays, monday, weekSpan, withDay } from "./format";
import { counted, kinds, lamp } from "./kinds";
import { prose } from "./prose";
import { DONE_STEP, matchesFilter, set, state, track } from "./store";
import type { Snapshot, WorkType } from "./types";
import { isoWeek } from "./weeks";

type Line = LogLine & { site: string };

/** Every entry the project filter lets through: scheduled ones nearest first, done ones newest first. */
function linesOf(snap: Snapshot, planned: boolean): Line[] {
  const sites = new Set([...Object.values(snap.entries).map((e) => e.site), ...Object.keys(snap.history)]);
  const dir = planned ? 1 : -1;
  return [...sites]
    .filter((site) => matchesFilter(track(site)))
    .flatMap((site) => lines(snap, site).filter((l) => l.planned === planned).map((l) => ({ ...l, site })))
    .sort((a, b) => dir * a.date.localeCompare(b.date) || a.site.localeCompare(b.site));
}

const focusKey = (l: Line) => `pub|${l.site}|${l.id}`;

function row(l: Line): HTMLElement {
  if (state.editing === l.id) return h("li.entry-edit", null, editForm(l));
  const name = track(l.site)?.name ?? l.site;
  const key = focusKey(l);
  // Imported history has counts for a whole week, and no notes.
  const what = l.history ? h("span.quiet", null, "Imported history") : l.note ? prose(`sched|${l.id}`, l.note) : l.extra ? null : h("span.quiet", null, "No note");
  return h(
    "li.pub",
    null,
    h("span.day", null, l.history ? "All week" : withDay(l.date)),
    h("button.proj", { type: "button", title: "Open project", "data-focus": key, onclick: () => openProject(l.site, { week: monday(l.date), from: key }) }, name),
    h("span.what", null, l.extra ? h("strong", null, `${l.extra}. `) : null, what),
    chips(l.counts, l.planned),
    l.history
      ? null
      : h("button.link", { type: "button", "aria-label": `Edit the entry of ${withDay(l.date)} for ${name}`, "data-focus": `entry|${l.id}`, onclick: () => set({ editing: l.id }) }, "Edit"),
  );
}

function weekSection(m: string, items: Line[], thisWeek: string): HTMLElement {
  const named = m === thisWeek ? "This week" : m === addDays(thisWeek, 7) ? "Next week" : m === addDays(thisWeek, -7) ? "Last week" : null;
  // The Thursday decides the year of an ISO week.
  const year = addDays(m, 3).slice(0, 4);
  const week = `week ${isoWeek(m)}${year === addDays(thisWeek, 3).slice(0, 4) ? "" : ` of ${year}`}`;
  return h(
    "section.todos",
    null,
    h("h2", null, named ?? weekSpan(m), h("span.count", null, named ? `${week}, ${weekSpan(m)}` : week)),
    h("ul", null, items.map(row)),
  );
}

function switchKeys(root: HTMLElement): HTMLElement {
  const key = (id: "scheduled" | "done", label: string) =>
    h(
      "button.seg-btn",
      {
        type: "button",
        "aria-pressed": String(state.schedule === id),
        "data-focus": `schedule|${id}`,
        onclick: () => {
          if (state.schedule === id) return;
          set({ schedule: id, doneWeeks: DONE_STEP, editing: null });
          root.scrollTop = 0;
        },
      },
      label,
    );
  return h("div.range.page-keys", { role: "group", "aria-label": "Work to show" }, key("scheduled", "Scheduled"), key("done", "Done"));
}

/** The picked types that are still in the settings. */
const pickedTypes = (): WorkType[] => kinds().filter((k) => state.workTypes.has(k.id));

/** Narrows the list to one or more work types. Hidden types show only when there is work of that type. */
function typeKeys(root: HTMLElement, all: Line[]): HTMLElement | null {
  const used = new Set(all.flatMap((l) => counted(l.counts).map((x) => x.kind.id)));
  const picked = new Set(pickedTypes().map((k) => k.id));
  const types = kinds().filter((k) => !k.hidden || used.has(k.id) || picked.has(k.id));
  if (types.length < 2 && !picked.size) return null;
  const show = (workTypes: Set<string>) => {
    set({ workTypes, doneWeeks: DONE_STEP, editing: null });
    root.scrollTop = 0;
  };
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    show(next);
  };
  return h(
    "div.range.page-keys",
    { role: "group", "aria-label": "Work types" },
    h("button.seg-btn", { type: "button", "aria-pressed": String(!picked.size), "data-focus": "work-type|", onclick: () => picked.size && show(new Set()) }, "All types"),
    ...types.map((k) =>
      h(
        "button.seg-btn.type-key",
        { type: "button", "aria-pressed": String(picked.has(k.id)), "data-focus": `work-type|${k.id}`, style: lamp(k), onclick: () => toggle(k.id) },
        h("i", { "aria-hidden": "true" }),
        k.name,
      ),
    ),
  );
}

function nothing(done: boolean): string {
  const q = state.filter.trim();
  const types = pickedTypes().map((k) => k.name);
  if (types.length) {
    const what = `${done ? "No work done" : "Nothing scheduled"} of type ${types.join(" or ")}`;
    return `${what}${q ? ` matches “${q}”` : ""}. Choose “All types” to see the rest.`;
  }
  if (done) return q ? `No work done matches “${q}”.` : "No work logged yet. Use “Log work” on a project, or let an agent log it.";
  return q
    ? `Nothing scheduled matches “${q}”.`
    : "Nothing is scheduled. An entry with a future date is a planned publication: log one with a later date, or let an agent add your publishing schedule.";
}

export function renderSchedule(root: HTMLElement) {
  const snap = state.snap;
  if (!snap) return;
  const done = state.schedule === "done";
  const weeks = new Map<string, Line[]>();
  const listed = linesOf(snap, !done);
  const types = pickedTypes();
  for (const l of listed) {
    if (types.length && !types.some((k) => l.counts[k.id])) continue;
    const m = monday(l.date);
    const items = weeks.get(m);
    if (items) items.push(l);
    else weeks.set(m, [l]);
  }
  const all = [...weeks];
  const shown = done ? all.slice(0, state.doneWeeks) : all;
  const next = all[shown.length];
  const showEarlier = () => {
    set({ doneWeeks: state.doneWeeks + DONE_STEP });
    // The button moved down, so go on to the first project it revealed.
    focusFirst(focusKey(next[1][0]));
  };
  root.replaceChildren(
    h(
      "div.page",
      null,
      h("h1.sr", null, "Schedule"),
      h("div.schedule-keys", null, switchKeys(root), typeKeys(root, listed)),
      ...shown.map(([m, items]) => weekSection(m, items, monday(snap.map.today))),
      all.length ? null : h("p.none", null, nothing(done)),
      next ? h("button.ghost.earlier", { type: "button", "data-focus": "earlier-done", onclick: showEarlier }, "Show earlier weeks") : null,
    ),
  );
}

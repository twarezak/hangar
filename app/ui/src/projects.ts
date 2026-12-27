// The start view: every project in its fixed place by tier. The higher the
// tier, the larger the tile and the more it says about recent and coming work.
import { newProject, openProject } from "./data";
import { h, icon } from "./dom";
import { lines } from "./entries";
import type { LogLine } from "./entries";
import { addDays, daysBetween, monday, plural, relative, short, weekSpan, weeksText } from "./format";
import { dominant, inWords, lamp } from "./kinds";
import { set, state, visibleTracks } from "./store";
import { summary, tilesNote, tileTraffic } from "./traffic";
import type { Snapshot, Tier, Track } from "./types";
import { TIER_LABEL } from "./types";

type Size = "large" | "medium" | "small";

const SIZE: Record<Tier, Size> = { core: "large", growth: "medium", new: "small", maint: "small", hold: "small" };
const TIERS = Object.keys(SIZE) as Tier[];

/** What was done: the note, or the counts when nobody wrote one down. */
function text(l: LogLine): string {
  const said = [l.extra, l.history ? null : l.note].filter(Boolean).join(". ");
  return said || inWords(l.counts).join(", ");
}

/** Imported history knows only the week, so its work counts from the week's last day. */
const doneOn = (l: LogLine) => (l.history ? addDays(l.date, 6) : l.date);

/** "2 days ago"; only the week for imported history, whose day nobody recorded. */
function ago(l: LogLine, today: string): string {
  if (!l.history) return relative(l.date, today);
  const weeks = daysBetween(l.date, monday(today)) / 7;
  return weeks < 1 ? "this week" : weeks < 2 ? "last week" : `${Math.round(weeks)} weeks ago`;
}

/** "Fix, 17 Dec: what was done", or "Scheduled fix, 22 Dec: …". */
function sentence(l: LogLine): string {
  const kind = dominant(l.counts);
  const label = kind?.name ?? "Note";
  const what = l.planned ? `Scheduled ${label.toLowerCase()}` : label;
  const when = l.history ? `week of ${weekSpan(l.date)}` : short(l.date);
  return `${what}, ${when}${text(l) ? `: ${text(l)}` : ""}`;
}

/** Weeks without any work after which a project with no cadence counts as quiet. */
const quietWeeks = () => state.snap?.settings.limits.quietWeeks ?? 8;

/** Quiet: nothing at all was done for longer than the project's cadence. */
const isQuiet = (t: Track, last: LogLine | undefined, today: string) => t.status !== "paused" && last !== undefined && daysBetween(doneOn(last), today) > (t.cadence || quietWeeks()) * 7;

function tile(t: Track, snap: Snapshot): HTMLElement {
  const today = snap.map.today;
  const log = lines(snap, t.id);
  const last = log.find((l) => !l.planned);
  const planned = log.filter((l) => l.planned);
  const next = planned.at(-1);
  const ideas = snap.ideas[t.id]?.ideas.filter((i) => !i.done).length ?? 0;
  const kind = last ? dominant(last.counts) : null;
  const size = SIZE[t.tier];
  const quiet = isQuiet(t, last, today);

  const swatch = kind ? h("i.sw", { "aria-hidden": "true", style: lamp(kind) }) : null;
  const when = h("span.when", null, last ? ago(last, today) : "No work yet");
  const plan = h("span.plan", null, next ? [h("i.sw.plan", { "aria-hidden": "true", style: lamp(dominant(next.counts)) }), planned.length > 1 ? `${short(next.date)}, ${planned.length} scheduled` : short(next.date)] : "Nothing scheduled");
  const idea = ideas ? h("span.ideas-n", null, icon("idea"), String(ideas)) : null;
  // The rows have no room for a date, so the ring carries the number.
  const tally = [next ? h("span.plan-n", null, h("i.sw.plan", { "aria-hidden": "true", style: lamp(dominant(next.counts)) }), String(planned.length)) : null, idea];
  // Small tiles leave these out, so every tile says them in full on hover and to a screen reader.
  const found = state.traffic?.[t.id];
  const about = [
    last ? sentence(last) : "No work logged yet",
    quiet ? (t.cadence ? `Quiet for longer than its cadence, every ${weeksText(t.cadence)}` : `Quiet for more than ${quietWeeks()} weeks`) : null,
    next ? sentence(next) : "Nothing scheduled",
    planned.length > 1 ? `${planned.length} scheduled in all` : null,
    ideas ? plural(ideas, "idea") : null,
    found ? `Google: ${summary(found)}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const google = tileTraffic(t.id);
  const figures = google ? h("span.figures", null, google.count, google.by) : null;
  // Rows are columns that line up from project to project, so an empty one stays.
  const body =
    size === "small"
      ? [h("span.name", null, t.name), h("span.tally", null, tally), google?.count ?? h("span.clicks"), google?.by ?? h("span.by"), when]
      : [
          h("span.name", null, t.name),
          figures,
          h("span.did", null, swatch, when, last && text(last) ? `: ${text(last)}` : null),
          size === "large" || next || idea ? h("span.coming", null, size === "large" || next ? plan : null, idea) : null,
        ];
  return h(
    "li",
    null,
    h("button.tile", { type: "button", class: `${size}${quiet ? " quiet" : ""}`, title: about, "aria-label": `${t.name}. ${about.replace(/\n/g, ". ")}`, "data-site": t.id, "data-focus": `proj|${t.id}`, onclick: () => openProject(t.id) }, body),
  );
}

function bank(tier: Tier, snap: Snapshot, shown: Track[]): HTMLElement | null {
  const searching = state.filter.trim() !== "";
  const folds = tier === "hold" && !searching;
  const count = folds ? snap.map.tracks.filter((t) => t.tier === tier).length : shown.length;
  if (!count) return null;
  const head = [TIER_LABEL[tier], h("span.count", null, String(count))];
  return h(
    "section.bank-of",
    { "aria-label": TIER_LABEL[tier] },
    h("h2", null, folds ? h("button.fold", { type: "button", "aria-expanded": String(state.showHold), "data-focus": "hold-tiles", onclick: () => set({ showHold: !state.showHold }) }, head, icon("down")) : head),
    shown.length ? h("ul.tiles", { class: SIZE[tier] }, shown.map((t) => tile(t, snap))) : null,
  );
}

export function renderProjects(root: HTMLElement) {
  const snap = state.snap;
  if (!snap) return;
  const shown = visibleTracks();
  const filter = state.filter.trim();
  const none = !snap.map.tracks.length
    ? h(
        "section.lead",
        null,
        h("div.lead-top", null, h("h1", null, "No projects yet"), h("button.primary", { type: "button", onclick: newProject }, "New project")),
        h("p.reason", null, h("span", null, "Add your first project here, or let an agent add it.")),
      )
    : filter && !shown.length
      ? h("p.none", null, `No project matches “${filter}”.`)
      : null;
  root.replaceChildren(h("div.shelf", null, none ?? h("h1.sr", null, "Projects"), none ? null : tilesNote() && h("p.shelf-note", null, tilesNote()), ...TIERS.map((tier) => bank(tier, snap, shown.filter((t) => t.tier === tier))).filter((x) => x !== null)));
}

/** Arrows move between tiles as they lie on screen, L logs work. */
export function projectsKeys(root: HTMLElement) {
  root.addEventListener("keydown", (e) => {
    const at = (e.target as HTMLElement).closest<HTMLElement>(".tile");
    if (!at || e.metaKey || e.ctrlKey || e.altKey) return;
    const all = [...root.querySelectorAll<HTMLElement>(".tile")];
    const i = all.indexOf(at);
    let to: HTMLElement | undefined;
    if (e.key === "ArrowRight") to = all[i + 1];
    else if (e.key === "ArrowLeft") to = all[i - 1];
    else if (e.key === "Home") to = all[0];
    else if (e.key === "End") to = all.at(-1);
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") to = nearest(at, all, e.key === "ArrowDown");
    else if (e.key.toLowerCase() === "l" && at.dataset.site) openProject(at.dataset.site, { log: true });
    else return;
    to?.focus();
    e.preventDefault();
  });
}

/** The tile in the next row, below or above, that starts closest to this one. */
function nearest(at: HTMLElement, all: HTMLElement[], down: boolean): HTMLElement | undefined {
  const from = at.getBoundingClientRect();
  const boxes = all.map((el) => ({ el, box: el.getBoundingClientRect() })).filter(({ box }) => (down ? box.top > from.top + 1 : box.top < from.top - 1));
  const row = down ? Math.min(...boxes.map((b) => b.box.top)) : Math.max(...boxes.map((b) => b.box.top));
  return boxes.filter((b) => Math.abs(b.box.top - row) < 1).sort((a, b) => Math.abs(a.box.left - from.left) - Math.abs(b.box.left - from.left))[0]?.el;
}

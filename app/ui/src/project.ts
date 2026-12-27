// The project view: one project, everything about it.
import { api } from "./api";
import { editCardForm, newCardForm } from "./card";
import { closeCardForm, closeProject, showWeeks } from "./data";
import { fact, h, icon } from "./dom";
import { logForm, shiplogSection } from "./entries";
import { addDays, lateness, pct, plural, relative, short, weekSpan, weeksText, monday } from "./format";
import { panels } from "./panels";
import { settingsView } from "./settings";
import { describeCell, projectPads } from "./sequencer";
import { isLate, set, state, track } from "./store";
import { pickedText, trafficRows } from "./traffic";
import type { Snapshot, Track } from "./types";
import { TIER_LABEL } from "./types";
import { colOf, weekHeads } from "./weeks";
import { weekKeys } from "./window";

function status(t: Track, today: string): [string, string] {
  switch (t.status) {
    case "overdue":
      return [`New content is ${plural(t.daysOver ?? 0, "day")} late`, "late"];
    case "never":
      return ["No new content yet", "ok"];
    case "dueSoon":
      return [t.due ? `New content is due ${relative(t.due, today)}` : "New content is due soon", "soon"];
    case "planned": {
      const next = t.nextPlannedNew ? short(t.nextPlannedNew) : "soon";
      if (!t.due) return [`First new content scheduled ${next}`, "ok"];
      return [t.due < today ? `Late since ${short(t.due)}, next one scheduled ${next}` : `New content is scheduled in time, ${next}`, "ok"];
    }
    case "ok":
      return [t.due ? `On rhythm, next new content due ${relative(t.due, today)}` : "On rhythm", "ok"];
    case "paused":
      return ["On hold, skipped in planning", "quiet"];
    default:
      return ["No cadence set", "quiet"];
  }
}

/** What the header says: new content, and SEO work that is due. */
function statuses(snap: Snapshot, t: Track): [string, string][] {
  const content = status(t, snap.map.today);
  const seo = snap.next.find((i) => i.site === t.id && i.reason === "seo");
  if (!seo) return [content];
  const over = seo.daysOver ?? 0;
  const line: [string, string] = [over > 0 ? `SEO work is ${plural(over, "day")} late` : "SEO work is due today", "late"];
  // "On rhythm" next to late SEO work would say that all is well.
  return t.status === "ok" ? [line] : [content, line];
}

const FROM = { welcome: "Welcome", projects: "Projects", next: "Up next", schedule: "Schedule", map: "Map" };

const backButton = (onclick = closeProject) => h("div.back-row", null, h("button.back", { type: "button", title: "Back (Esc)", "data-focus": "back", onclick: () => onclick() }, icon("back"), FROM[state.view]));

function head(snap: Snapshot, t: Track): HTMLElement {
  const about = [TIER_LABEL[t.tier], t.kind, t.cadence > 0 ? `new content every ${weeksText(t.cadence)}` : "no cadence"].join(", ");
  return h(
    "header.project-head",
    null,
    backButton(),
    h("div.project-title", null, h("h1", null, t.name), h("p.meta", null, about)),
    ...statuses(snap, t).map(([line, tone]) => h(`p.status-line.${tone}`, null, line)),
    h("button.primary", { type: "button", "aria-expanded": String(state.logFor === t.id), "data-focus": "log", onclick: () => set({ logFor: t.id }) }, "Log work"),
    h("button.ghost", { type: "button", "aria-expanded": String(state.cardForm === "edit"), "data-focus": "details", onclick: () => set({ cardForm: "edit" }) }, "Edit details"),
  );
}

/** Weeks ahead that stay on screen even when nothing is planned in them. */
const AHEAD = 4;

/** The weeks of the map without the empty ones at the end: the numbers of the others need the room. */
function shownWeeks(snap: Snapshot, t: Track): Snapshot["map"]["weeks"] {
  const { weeks, today } = snap.map;
  // Someone who moved on to later weeks wants to see them.
  if (state.shift > 0 || !state.traffic?.[t.id]) return weeks;
  const planned = snap.scheduled.filter((s) => s.site === t.id).map((s) => colOf(weeks, s.date));
  const last = Math.max(colOf(weeks, monday(today)) + AHEAD, colOf(weeks, t.due ?? null), state.selectedCol ?? 0, ...planned);
  return weeks.slice(0, last + 1);
}

/** The project's own row of the map under its clicks, week by week, with the picked week spelled out. */
function strip(snap: Snapshot, t: Track): HTMLElement {
  const weeks = shownWeeks(snap, t);
  const col = state.selectedCol;
  const traffic = trafficRows(t.id, weeks);
  // Names of the rows need a column of their own; the work alone needs none.
  const root = h(
    "div.strip",
    { class: traffic ? "named" : "", style: `--cols: ${weeks.length}`, role: "grid", "aria-label": `${t.name} by week` },
    h("div.strip-heads", { "aria-hidden": "true" }, traffic ? h("div.gutter", null, "Week") : null, weekHeads(weeks, traffic ? 2 : 1)),
    traffic?.plot,
    traffic?.numbers,
    h("div.strip-pads", { role: "row" }, traffic ? h("div.gutter", { role: "rowheader" }, "Your work") : null, projectPads(t, weeks)),
  );
  const words = (i: number | null) => {
    const w = i === null ? undefined : weeks[i];
    if (!w || i === null) return "Pick a week to find its entries below.";
    const google = pickedText(t.id, w.monday);
    return `${weekSpan(w.monday)}: ${describeCell(t, w, t.cells[i]).split(": ").slice(1).join(": ")}${google ? `. ${google}` : ""}`;
  };
  const foot = h("p.meta", { "aria-live": "polite" }, words(col));
  // Pointing at any row of a week lights its column and says the rest: impressions and position.
  const point = (i: number | null) => {
    for (const el of root.querySelectorAll(".pointed")) el.classList.remove("pointed");
    if (i !== null) for (const el of root.querySelectorAll(`[data-col="${i}"]`)) el.classList.add("pointed");
    foot.textContent = words(i ?? col);
  };
  let pointed: number | null = null;
  root.addEventListener("pointermove", (e) => {
    const at = (e.target as HTMLElement).closest<HTMLElement>("[data-col]")?.dataset.col;
    const i = at === undefined ? null : Number(at);
    if (i !== pointed) point((pointed = i));
  });
  root.addEventListener("pointerleave", () => point((pointed = null)));
  const pick = (el: Element | null | undefined, focus = false) => {
    if (!(el instanceof HTMLElement) || !el.dataset.col) return;
    set({ selectedCol: Number(el.dataset.col) });
    if (focus) document.querySelector<HTMLElement>(`.strip .pad[data-col="${el.dataset.col}"]`)?.focus();
    else document.querySelector(".entry.picked")?.scrollIntoView({ block: "nearest" });
  };
  /** Past the edge the weeks move on, and the next one is picked. */
  const beyond = async (from: string, step: number) => {
    await showWeeks(state.shift + step);
    const shown = state.snap?.map.weeks ?? [];
    const to = colOf(shown, addDays(from, step * 7));
    set({ selectedCol: to >= 0 ? to : colOf(shown, from) });
    document.querySelector<HTMLElement>(`.strip .pad[data-col="${state.selectedCol}"]`)?.focus();
  };
  root.addEventListener("click", (e) => pick((e.target as HTMLElement).closest("[data-col]")));
  root.addEventListener("keydown", (e) => {
    const at = (e.target as HTMLElement).closest(".pad");
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const step = e.key === "ArrowLeft" ? -1 : 1;
    const next = step < 0 ? at?.previousElementSibling : at?.nextElementSibling;
    if (next?.matches(".pad")) pick(next, true);
    else if (at instanceof HTMLElement) void beyond(weeks[Number(at.dataset.col)].monday, step);
    e.preventDefault();
  });
  const planned = snap.scheduled.filter((s) => s.site === t.id).map((s) => s.date);
  return h("section.strip-box", null, traffic?.head, root, h("div.strip-foot", null, foot, weekKeys(planned)));
}

/** Two rows on the same columns: how the work is going, then what the project runs on. */
function facts(snap: Snapshot, t: Track): HTMLElement {
  const today = snap.map.today;
  const site = snap.sites[t.id];
  const when = (d: string | null) => (d ? `${short(d)}, ${relative(d, today)}` : "None");
  const setup = [
    site?.stack ? fact("Stack", String(site.stack)) : null,
    site?.hosting ? fact("Hosting", String(site.hosting)) : null,
    site?.repo ? fact("Repository", String(site.repo), "wide") : null,
  ].filter((f) => f !== null);
  return h(
    "div.project-facts",
    null,
    h(
      "dl.facts",
      null,
      fact("Last new content", when(t.lastNew)),
      fact("Next scheduled", when(t.nextPlannedNew)),
      t.due ? (isLate(t) ? fact("Due by cadence", `${short(t.due)}, ${lateness(t.due, today)}`, "late") : fact("Due by cadence", when(t.due))) : null,
      t.balance === "none" ? fact("Share of work, 8 weeks", "Not counted") : fact("Share of work, 8 weeks", `${pct(t.share)}, expected ${pct(t.expectedShare)}`, t.balance),
    ),
    setup.length ? h("dl.facts", null, setup) : null,
  );
}

async function open(url: string) {
  try {
    await api.openUrl(url);
  } catch (e) {
    set({ toast: `Could not open ${url}: ${e}` });
  }
}

function links(snap: Snapshot, t: Track): HTMLElement | null {
  const site = snap.sites[t.id];
  const gsc = String(site?.analytics?.gsc ?? "").trim();
  const ga4 = String(site?.analytics?.ga4 ?? "").trim();
  const list = [
    site?.url ? { label: site.url.replace(/^https?:\/\//, ""), href: site.url } : null,
    site?.github ? { label: "GitHub", href: site.github.startsWith("http") ? site.github : `https://github.com/${site.github}` } : null,
    gsc ? { label: "Search Console", href: `https://search.google.com/search-console?resource_id=${encodeURIComponent(gsc)}` } : null,
    // Google Analytics opens a property by its number; a G-… measurement ID has no page of its own.
    /^\d+$/.test(ga4) ? { label: "Google Analytics", href: `https://analytics.google.com/analytics/web/#/p${ga4}` } : null,
  ].filter((l) => l !== null);
  if (!list.length) return null;
  return h(
    "p.links",
    null,
    list.map((l) => h("a", { href: l.href, onclick: (e: Event) => (e.preventDefault(), void open(l.href)) }, l.label, icon("link"))),
  );
}

export function renderNewProject(root: HTMLElement) {
  delete root.dataset.site;
  root.replaceChildren(h("header.project-head", null, backButton(closeCardForm), h("div.project-title", null, h("h1", null, "New project"))), h("div.project-body", null, newCardForm()));
}

export function renderSettings(root: HTMLElement) {
  delete root.dataset.site;
  root.replaceChildren(h("header.project-head", null, backButton(closeCardForm), h("div.project-title", null, h("h1", null, "Settings"))), h("div.project-body", null, settingsView()));
}

/** How far to scroll a strip wider than the window, so that this week and the next four show. */
function nowAt(el: HTMLElement): number {
  const pad = el.querySelector<HTMLElement>(`.pad[data-col="${Math.max(0, colOf(state.snap?.map.weeks ?? [], monday(state.snap?.map.today ?? "")))}"]`);
  return pad ? pad.offsetLeft + pad.offsetWidth * 5 - el.clientWidth : 0;
}

export function renderProject(root: HTMLElement, site: string) {
  const snap = state.snap;
  if (!snap) return;
  const t = track(site);
  if (!t) {
    root.replaceChildren(h("header.project-head", null, backButton(), h("h1", null, site)), h("p.none", null, `This project has no valid card in the open data folder. Check sites/${site}.json.`));
    return;
  }
  // The same project keeps its place; another one starts at the top.
  const scroll = root.dataset.site === site ? (root.querySelector(".project-body")?.scrollTop ?? 0) : 0;
  const across = root.dataset.site === site ? root.querySelector(".strip")?.scrollLeft : undefined;
  root.dataset.site = site;
  const doc = snap.sites[t.id];
  const note = doc?.note;
  const body = h(
    "div.project-body",
    null,
    state.logFor === t.id ? logForm(t, snap.map.today) : null,
    state.cardForm === "edit" && doc ? editCardForm(t.id, doc) : null,
    note || links(snap, t) ? h("div.about", null, note ? h("p", null, note) : null, links(snap, t)) : null,
    facts(snap, t),
    strip(snap, t),
    h(
      "div.columns",
      null,
      panels(snap, t),
      shiplogSection(snap, t),
    ),
  );
  root.replaceChildren(head(snap, t), body);
  body.scrollTop = scroll;
  const weeksRow = root.querySelector<HTMLElement>(".strip");
  if (weeksRow) weeksRow.scrollLeft = across ?? nowAt(weeksRow);
}

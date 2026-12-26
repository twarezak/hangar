// The project view: one project, everything about it.
import { api } from "./api";
import { editCardForm, newCardForm } from "./card";
import { closeCardForm, closeProject, showWeeks } from "./data";
import { fact, h, icon } from "./dom";
import { logForm, scheduledSection, shiplogSection } from "./entries";
import { addDays, lateness, pct, plural, relative, short, weekSpan, weeksText } from "./format";
import { ideasSection } from "./ideas";
import { seoSection } from "./seo";
import { settingsView } from "./settings";
import { describeCell, projectPads } from "./sequencer";
import { isLate, set, state, track } from "./store";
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

/** The project's own row of the map, with the picked week spelled out. */
function strip(snap: Snapshot, t: Track): HTMLElement {
  const { weeks } = snap.map;
  const col = state.selectedCol;
  const w = col !== null ? weeks[col] : undefined;
  const root = h(
    "div.strip",
    { style: `--cols: ${weeks.length}`, role: "grid", "aria-label": `${t.name} by week` },
    h("div.strip-heads", { "aria-hidden": "true" }, weekHeads(weeks, 1)),
    h("div.strip-pads", { role: "row" }, projectPads(t, weeks)),
  );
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
  root.addEventListener("click", (e) => pick((e.target as HTMLElement).closest(".pad")));
  root.addEventListener("keydown", (e) => {
    const at = (e.target as HTMLElement).closest(".pad");
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const step = e.key === "ArrowLeft" ? -1 : 1;
    const next = step < 0 ? at?.previousElementSibling : at?.nextElementSibling;
    if (next) pick(next, true);
    else if (at instanceof HTMLElement) void beyond(weeks[Number(at.dataset.col)].monday, step);
    e.preventDefault();
  });
  const planned = snap.scheduled.filter((s) => s.site === t.id).map((s) => s.date);
  return h("section.strip-box", null, root, h("div.strip-foot", null, h("p.meta", { "aria-live": "polite" }, w && col !== null ? `${weekSpan(w.monday)}: ${describeCell(t, w, t.cells[col]).split(": ").slice(1).join(": ")}` : "Pick a week to find its entries below."), weekKeys(planned)));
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
  root.dataset.site = site;
  const seo = snap.seo[t.id];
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
      h("div.side", null, seo || t.kind === "site" ? seoSection(t.id, seo, snap.map.today) : null, scheduledSection(snap, t), ideasSection(t.id, snap.ideas[t.id], snap.map.today)),
      shiplogSection(snap, t),
    ),
  );
  root.replaceChildren(head(snap, t), body);
  body.scrollTop = scroll;
}

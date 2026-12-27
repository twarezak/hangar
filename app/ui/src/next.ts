// Home: the one project to go back to, then every other project that needs
// something, each once with all its reasons.
import { newProject, openProject } from "./data";
import { focusFirst, h, icon } from "./dom";
import { logForm } from "./entries";
import { daysBetween, lateness, pct, plural, relative, short, weeksText } from "./format";
import { doneTodayRows, dueSeo } from "./seo";
import { foldKeep, matchesFilter, set, state, track } from "./store";
import { change, nextItems, tileTraffic } from "./traffic";
import type { NextItem, Reason, Snapshot, Tier, Track } from "./types";
import { TIER_LABEL } from "./types";

interface Group {
  site: string;
  tier: Tier;
  /** Most urgent first, as the core ranks them. */
  items: NextItem[];
}

const KEEP = "Keep in mind";
const SECTIONS: { title: string; reasons: Reason[] }[] = [
  { title: "New content is late", reasons: ["overdue"] },
  { title: "Clicks from Google fell", reasons: ["fell"] },
  { title: "SEO to do", reasons: ["seo"] },
  { title: KEEP, reasons: ["never", "dueSoon", "light"] },
];

function groups(snap: Snapshot): Group[] {
  const by = new Map<string, Group>();
  for (const i of nextItems(snap)) {
    const g = by.get(i.site);
    if (g) g.items.push(i);
    else by.set(i.site, { site: i.site, tier: i.tier, items: [i] });
  }
  return [...by.values()].filter((g) => matchesFilter(track(g.site)));
}

/** A longer section shows this many rows in full and the rest on one line each. */
const FULL = 3;

/** SEO work in short: what is due, then how late and the oldest check. */
function seoWords(i: NextItem, today: string): [string, string] {
  const doc = state.snap?.seo[i.site];
  const checks = (doc?.checks ?? []).filter((c) => !c.done && c.date <= today).sort((a, b) => (a.date < b.date ? -1 : 1));
  const audit = doc?.nextAudit && doc.nextAudit <= today;
  const some = checks.length ? plural(checks.length, "check") : "";
  const fact = audit ? `SEO audit ${some ? `and ${some} ` : ""}due` : `${checks.length === 1 ? "SEO check" : `${checks.length} SEO checks`} due`;
  const late = i.date ? lateness(i.date, today) : "";
  // The audit is the bigger job, so its row does not quote a check.
  return [fact, [late && `${late[0].toUpperCase()}${late.slice(1)}.`, audit ? "" : checks[0]?.what].filter(Boolean).join(" ")];
}

/** A reason as a short fact to scan and a quieter explanation. */
function words(i: NextItem, t: Track | undefined, today: string, lead = false): [string, string] {
  const every = t ? `planned every ${weeksText(t.cadence)}` : "";
  const fall = state.traffic?.[i.site];
  const parts: Partial<Record<Reason, [string, string]>> = {
    // In the list the section title already says what is late.
    overdue: [`${lead ? "New content is " : ""}${plural(i.daysOver ?? 0, "day")} late`, t?.lastNew ? `Last new content ${short(t.lastNew)}, ${every}.` : i.detail],
    seo: seoWords(i, today),
    fell: [`Clicks down ${change(fall?.last.clicks ?? 0, fall?.before?.clicks)?.slice(1) ?? ""}`, i.detail],
    never: ["No new content yet", `New content is ${every}.`],
    dueSoon: [i.date ? `New content due ${relative(i.date, today)}` : "New content due soon", `It is ${every}.`],
    light: ["Little recent work", t ? `${pct(t.share)} of the last 8 weeks, a ${TIER_LABEL[t.tier].toLowerCase()} project would get about ${pct(t.expectedShare)}.` : i.detail],
  };
  return parts[i.reason] ?? [i.detail, ""];
}

function reason(i: NextItem, t: Track | undefined, today: string, lead: boolean): HTMLElement {
  const [fact, why] = words(i, t, today, lead);
  const key = `fell|${i.site}`;
  const see = () => {
    set({ panel: "search" });
    openProject(i.site, { from: key });
  };
  return h("p.reason", null, h("strong", null, fact), why ? h("span", null, why) : null, i.reason === "fell" ? h("button.link", { type: "button", "data-focus": key, onclick: see }, "See what fell") : null);
}

function body(g: Group, snap: Snapshot, lead = false): (HTMLElement | null)[] {
  const today = snap.map.today;
  const t = track(g.site);
  return [
    ...g.items.filter((i) => i.reason !== "seo").map((i) => reason(i, t, today, lead)),
    g.items.some((i) => i.reason === "seo") ? dueSeo(g.site, snap.seo[g.site], today) : null,
    state.logFor === g.site && t ? logForm(t, today) : null,
  ];
}

const nameButton = (site: string, name: string, cls = "") =>
  h("button.proj", { type: "button", class: cls, title: "Open project", "data-site": site, "data-focus": `proj|${site}`, onclick: () => openProject(site) }, name);

const logButton = (site: string, cls: string) =>
  h("button", { type: "button", class: cls, "aria-expanded": String(state.logFor === site), "data-focus": `log|${site}`, onclick: () => set({ logFor: state.logFor === site ? null : site }) }, "Log work");

const meta = (t: Track | undefined, tier: Tier) => [TIER_LABEL[tier], t && t.kind !== "site" ? t.kind : null, t && state.changes.has(t.id) ? "just changed" : null].filter(Boolean).join(", ");

function lead(g: Group, snap: Snapshot): HTMLElement {
  const t = track(g.site);
  return h(
    "section.lead",
    { "aria-label": "Go back to this project first" },
    h("div.lead-top", null, h("h1", null, nameButton(g.site, t?.name ?? g.site, "now")), logButton(g.site, "primary"), h("button.ghost", { type: "button", "data-focus": `open|${g.site}`, onclick: () => openProject(g.site, { from: `open|${g.site}` }) }, "Open project")),
    h("p.meta", null, meta(t, g.tier)),
    h("div.what-to-do", null, body(g, snap, true)),
  );
}

function row(g: Group, snap: Snapshot): HTMLElement {
  const t = track(g.site);
  return h("li.todo", null, h("div.whose", null, nameButton(g.site, t?.name ?? g.site), h("span.meta", null, meta(t, g.tier)), g.items.some((i) => i.reason === "fell") ? null : figures(g.site)), h("div.what-to-do", null, body(g, snap)), logButton(g.site, "link"));
}

/** Clicks and the change, beside every project Google knows. A row about a fall already says them. */
function figures(site: string): HTMLElement | null {
  const google = tileTraffic(site);
  return google && h("span.figures", { title: "Clicks from Google in 28 days, and the change on the 28 before" }, google.count, google.by);
}

/** The same project on one line: its first reason, and the others in short. */
function shortRow(g: Group, snap: Snapshot): HTMLElement {
  const t = track(g.site);
  const [first, ...others] = g.items.map((i) => words(i, t, snap.map.today));
  const more = others.length ? `Also: ${others.map(([fact]) => fact).join(", ")}` : first[1];
  const open = () => {
    set({ openRows: new Set([...state.openRows, g.site]) });
    focusFirst(`proj|${g.site}`);
  };
  return h(
    "li.todo.short",
    null,
    nameButton(g.site, t?.name ?? g.site),
    h("p.reason", { title: `${first[0]}. ${more}` }, h("strong", null, first[0]), more ? h("span", null, more) : null),
    figures(g.site) ?? h("span.figures"),
    // The checks can be ticked off only in the full row.
    g.items.some((i) => i.reason === "seo") ? h("button.link", { type: "button", "aria-label": `Show SEO work for ${t?.name ?? g.site}`, "data-focus": `more|${g.site}`, onclick: open }, "Show SEO") : h("span"),
    logButton(g.site, "link"),
  );
}

/** Full rows first; a project someone is working on stays full. */
function rows(list: Group[], snap: Snapshot): HTMLElement[] {
  const full = list.length > FULL + 1 ? FULL : list.length;
  const busy = (g: Group) => state.openRows.has(g.site) || state.logFor === g.site || state.seoForm?.site === g.site;
  return list.map((g, i) => (i < full || busy(g) ? row(g, snap) : shortRow(g, snap)));
}

function section(title: string, count: number, rows: HTMLElement[], fold = false): HTMLElement | null {
  if (!rows.length) return null;
  const head = [title, h("span.count", null, String(count))];
  // Looking for a project always shows it.
  const folded = fold && state.keepFolded && !state.filter.trim();
  return h(
    "section.todos",
    { "aria-label": title },
    h("h2", null, fold ? h("button.fold", { type: "button", "aria-expanded": String(!folded), "data-focus": "keep", onclick: () => foldKeep(!folded) }, head, icon("down")) : head),
    folded ? null : h("ul", null, rows),
  );
}

/** Nothing to do: says what comes next instead of leaving the page empty. */
function calm(snap: Snapshot): HTMLElement {
  if (!snap.map.tracks.length) {
    return h(
      "section.lead",
      null,
      h("div.lead-top", null, h("h1", null, "No projects yet"), h("button.primary", { type: "button", onclick: newProject }, "New project")),
      h("p.reason", null, h("span", null, "Add your first project here, or let an agent add it.")),
    );
  }
  const soonest = snap.map.tracks.filter((t) => t.due && t.tier !== "hold" && daysBetween(snap.map.today, t.due) >= 0).sort((a, b) => (a.due! < b.due! ? -1 : 1))[0];
  return h(
    "section.lead",
    null,
    h("div.lead-top", null, h("h1", null, "Nothing needs you today")),
    h("p.reason", null, h("span", null, soonest ? `Next in line is ${soonest.name}: new content due ${relative(soonest.due!, snap.map.today)}.` : "No project has a cadence yet. Open a project and choose Edit details to set one.")),
  );
}

export function renderNext(root: HTMLElement) {
  const snap = state.snap;
  if (!snap) return;
  const all = groups(snap);
  const filtered = state.filter.trim() !== "";
  const [first, ...rest] = all;
  const heavy = snap.map.tracks.filter((t) => t.balance === "heavy" && matchesFilter(t));
  const done = doneTodayRows(snap, matchesFilter);
  const top = first ? lead(first, snap) : filtered ? h("p.none", null, `Nothing to do matches “${state.filter.trim()}”.`) : calm(snap);
  root.replaceChildren(
    h(
      "div.page",
      null,
      top,
      ...SECTIONS.map((s) => {
        const list = rest.filter((g) => s.reasons.includes(g.items[0].reason));
        return section(s.title, list.length, rows(list, snap), s.title === KEEP);
      }).filter((x) => x !== null),
      section(
        "Getting more than their share",
        heavy.length,
        heavy.map((t, i) => {
          const share = h("p.reason", null, h("strong", null, `${pct(t.share)} of recent work`), h("span", null, `Expected about ${pct(t.expectedShare)}.`));
          if (heavy.length > FULL + 1 && i >= FULL) return h("li.todo.short", null, nameButton(t.id, t.name), share);
          return h("li.todo", null, h("div.whose", null, nameButton(t.id, t.name), h("span.meta", null, meta(t, t.tier))), h("div.what-to-do", null, share));
        }),
      ) ?? "",
      section("SEO checks done today", done.length, done) ?? "",
    ),
  );
}

/** Up and down between projects, L to log work. */
export function nextKeys(root: HTMLElement) {
  root.addEventListener("keydown", (e) => {
    const at = (e.target as HTMLElement).closest<HTMLElement>(".proj");
    if (!at || e.metaKey || e.ctrlKey || e.altKey) return;
    const all = [...root.querySelectorAll<HTMLElement>(".proj")];
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      all[all.indexOf(at) + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
      e.preventDefault();
    } else if (e.key.toLowerCase() === "l" && state.snap && nextItems(state.snap).some((i) => i.site === at.dataset.site)) {
      set({ logFor: at.dataset.site ?? null });
      e.preventDefault();
    }
  });
}

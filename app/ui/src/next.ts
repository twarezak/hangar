// Home: the one project to go back to, then every other project that needs
// something, each once with all its reasons.
import { newProject, openProject } from "./data";
import { h } from "./dom";
import { logForm } from "./entries";
import { daysBetween, pct, plural, relative, short, weeksText } from "./format";
import { doneTodayRows, dueSeo } from "./seo";
import { matchesFilter, set, state, track } from "./store";
import type { NextItem, Reason, Snapshot, Tier, Track } from "./types";
import { TIER_LABEL } from "./types";

interface Group {
  site: string;
  tier: Tier;
  /** Most urgent first, as the core ranks them. */
  items: NextItem[];
}

const SECTIONS: { title: string; reasons: Reason[] }[] = [
  { title: "New content is late", reasons: ["overdue"] },
  { title: "SEO to do", reasons: ["seo"] },
  { title: "Keep in mind", reasons: ["never", "dueSoon", "light"] },
];

function groups(snap: Snapshot): Group[] {
  const by = new Map<string, Group>();
  for (const i of snap.next) {
    const g = by.get(i.site);
    if (g) g.items.push(i);
    else by.set(i.site, { site: i.site, tier: i.tier, items: [i] });
  }
  return [...by.values()].filter((g) => matchesFilter(track(g.site)));
}

/** A reason as a short fact to scan and a quieter explanation. */
function reason(i: NextItem, t: Track | undefined, today: string, lead: boolean): HTMLElement {
  const every = t ? `planned every ${weeksText(t.cadence)}` : "";
  const parts: Partial<Record<Reason, [string, string]>> = {
    // In the list the section title already says what is late.
    overdue: [`${lead ? "New content is " : ""}${plural(i.daysOver ?? 0, "day")} late`, t?.lastNew ? `Last new content ${short(t.lastNew)}, ${every}.` : i.detail],
    never: ["No new content yet", `New content is ${every}.`],
    dueSoon: [i.date ? `New content due ${relative(i.date, today)}` : "New content due soon", `It is ${every}.`],
    light: ["Little recent work", t ? `${pct(t.share)} of the last 8 weeks, a ${TIER_LABEL[t.tier].toLowerCase()} project would get about ${pct(t.expectedShare)}.` : i.detail],
  };
  const [fact, why] = parts[i.reason] ?? [i.detail, ""];
  return h("p.reason", null, h("strong", null, fact), why ? h("span", null, why) : null);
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

const meta = (t: Track | undefined, tier: Tier) => [TIER_LABEL[tier], t && t.kind !== "site" ? t.kind : null].filter(Boolean).join(", ");

function lead(g: Group, snap: Snapshot): HTMLElement {
  const t = track(g.site);
  return h(
    "section.lead",
    { "aria-label": "Go back to this project first" },
    h("div.lead-top", null, h("h1", null, nameButton(g.site, t?.name ?? g.site, "now")), logButton(g.site, "primary"), h("button.ghost", { type: "button", onclick: () => openProject(g.site) }, "Open project")),
    h("p.meta", null, meta(t, g.tier)),
    h("div.what-to-do", null, body(g, snap, true)),
  );
}

function row(g: Group, snap: Snapshot): HTMLElement {
  const t = track(g.site);
  return h("li.todo", null, h("div.whose", null, nameButton(g.site, t?.name ?? g.site), h("span.meta", null, meta(t, g.tier))), h("div.what-to-do", null, body(g, snap)), logButton(g.site, "link"));
}

function section(title: string, count: number, rows: HTMLElement[]): HTMLElement | null {
  if (!rows.length) return null;
  return h("section.todos", { "aria-label": title }, h("h2", null, title, h("span.count", null, String(count))), h("ul", null, rows));
}

/** Nothing to do: says what comes next instead of leaving the page empty. */
function calm(snap: Snapshot): HTMLElement {
  if (!snap.map.tracks.length) {
    return h(
      "section.lead",
      null,
      h("div.lead-top", null, h("h1", null, "No projects yet"), h("button.primary", { type: "button", onclick: newProject }, "New project")),
      h("p.reason", null, h("span", null, "Add your first project here, or put a card in sites/ and it appears by itself.")),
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
        return section(s.title, list.length, list.map((g) => row(g, snap)));
      }).filter((x) => x !== null),
      section(
        "Getting more than their share",
        heavy.length,
        heavy.map((t) =>
          h("li.todo", null, h("div.whose", null, nameButton(t.id, t.name), h("span.meta", null, meta(t, t.tier))), h("div.what-to-do", null, h("p.reason", null, h("strong", null, `${pct(t.share)} of recent work`), h("span", null, `Expected about ${pct(t.expectedShare)}.`)))),
        ),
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
    } else if (e.key.toLowerCase() === "l" && state.snap?.next.some((i) => i.site === at.dataset.site)) {
      set({ logFor: at.dataset.site ?? null });
      e.preventDefault();
    }
  });
}

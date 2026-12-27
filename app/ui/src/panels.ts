// The tabs beside the Shiplog: everything else there is to do in a project.
// A new kind of section is one more entry in `panelsOf`.
import { scheduledSection } from "./entries";
import { h } from "./dom";
import { ideasSection } from "./ideas";
import { seoSection } from "./seo";
import { set, state } from "./store";
import { searchSection } from "./traffic";
import type { Panel, Snapshot, Track } from "./types";

interface Tab {
  id: Panel;
  label: string;
  count?: number;
  /** Said in place of the count when something is due. */
  due?: string;
  body: () => HTMLElement;
}

function panelsOf(snap: Snapshot, t: Track): Tab[] {
  const { today } = snap.map;
  const seo = snap.seo[t.id];
  const ideas = snap.ideas[t.id];
  const tabs: Tab[] = [
    { id: "scheduled", label: "Scheduled", count: snap.scheduled.filter((s) => s.site === t.id).length, body: () => scheduledSection(snap, t) },
    { id: "ideas", label: "Ideas", count: ideas?.ideas.filter((i) => !i.done).length ?? 0, body: () => ideasSection(t.id, ideas, today) },
  ];
  if (seo || t.kind === "site") {
    const open = (seo?.checks ?? []).filter((c) => !c.done);
    const due = open.filter((c) => c.date <= today).length + (seo?.nextAudit && seo.nextAudit <= today ? 1 : 0);
    tabs.push({ id: "seo", label: "SEO", count: open.length, due: due ? `${due} due` : undefined, body: () => seoSection(t.id, seo, today) });
  }
  if (state.traffic?.[t.id]) tabs.push({ id: "search", label: "Search", body: () => searchSection(t.id) });
  return tabs;
}

/** Shows a tab. A form open in the one before it closes and keeps its draft. */
function show(id: Panel) {
  if (state.panel === id) return;
  const editing = state.editing ? state.snap?.entries[state.editing] : undefined;
  const planned = editing && state.snap && editing.date > state.snap.map.today;
  set({ panel: id, ideaForm: null, seoForm: null, ...(planned ? { editing: null } : {}) });
}

export function panels(snap: Snapshot, t: Track): HTMLElement {
  const tabs = panelsOf(snap, t);
  const at = tabs.find((p) => p.id === state.panel) ?? tabs[0];
  const key = (id: Panel) => `panel|${id}`;
  const list = h(
    "div.tabs",
    { role: "tablist", "aria-label": `Plans for ${t.name}` },
    tabs.map((p) =>
      h(
        "button.view-key",
        {
          type: "button",
          role: "tab",
          id: `tab-${p.id}`,
          "aria-selected": String(p === at),
          "aria-controls": "panel",
          tabindex: p === at ? "0" : "-1",
          "data-focus": key(p.id),
          onclick: () => show(p.id),
        },
        p.label,
        p.count === undefined ? null : h("span.count", { class: p.due ? "due" : "" }, p.due ?? String(p.count)),
      ),
    ),
  );
  list.addEventListener("keydown", (e) => {
    const i = tabs.indexOf(at);
    const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length];
    // Focus first: drawing again keeps it on the same tab.
    list.querySelector<HTMLElement>(`#tab-${next.id}`)?.focus();
    show(next.id);
  });
  return h("div.side", null, list, h("div.panel", { id: "panel", role: "tabpanel", "aria-labelledby": `tab-${at.id}` }, at.body()));
}

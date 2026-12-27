// ⌘K: jump to a project, log work, search notes, change the range.
import { focusLost, focusView, h, icon } from "./dom";
import { monday, short } from "./format";
import { set, state, track } from "./store";
import { drawBar } from "./home";
import { setTheme, theme } from "./theme";
import { nextItems } from "./traffic";
import type { Theme } from "./theme";
import { chooseFolder, newProject, openProject, openSettings } from "./data";
import { TIER_LABEL } from "./types";

interface Item {
  label: string;
  hint: string;
  group: "Projects" | "Actions" | "Ideas" | "Notes";
  run: () => void;
}

/** How many rows a group shows for a query; its heading says how many there are. */
const CAP = 12;
/** With nothing typed: the most urgent projects, then every action. */
const URGENT = 5;

/** Lower is better: how well `label` fits, with the words in any order. Null when a word is missing. */
function fit(label: string, words: string[]): number | null {
  const text = label.toLowerCase();
  let score = 0;
  for (const w of words) {
    const at = text.indexOf(w);
    if (at < 0) return null;
    // The start of the label, the start of a word in it, or the middle of one.
    const starts = at === 0 ? 0 : new RegExp(`[^\\p{L}\\p{N}]${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").test(text) ? 1 : 2;
    score = Math.max(score, starts);
  }
  return score;
}

interface Group {
  name: Item["group"];
  items: Item[];
  /** How many matched before the cap. */
  of: number;
}

function find(q: string): Group[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const best = (name: Item["group"], list: Item[]): Group & { score: number } => {
    const found = list.flatMap((item) => {
      const score = fit(item.label, words);
      return score === null ? [] : [{ item, score }];
    });
    found.sort((a, b) => a.score - b.score);
    return { name, items: found.slice(0, CAP).map((f) => f.item), of: found.length, score: found[0]?.score ?? 9 };
  };
  if (!words.length) {
    const all = projects();
    const rank = new Map([...new Set((state.snap ? nextItems(state.snap) : []).map((i) => i.site))].map((site, i) => [site, i]));
    const urgent = [...all].sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999)).slice(0, URGENT);
    const every = actions();
    return [
      { name: "Projects" as const, items: urgent, of: all.length },
      { name: "Actions" as const, items: every, of: every.length },
    ].filter((g) => g.items.length);
  }
  const ranked = [best("Projects", projects()), best("Actions", [...actions(), ...projectActions()])];
  // The group with the better match first, so "log" finds logging work before "old-blog".
  ranked.sort((a, b) => a.score - b.score);
  return [...ranked, ideas(q, words), notes(q, words)].filter((g) => g.items.length);
}

const projects = (): (Item & { id: string })[] => (state.snap?.map.tracks ?? []).map((t) => ({ id: t.id, label: t.name, hint: TIER_LABEL[t.tier], group: "Projects", run: () => openProject(t.id) }));

const projectActions = (): Item[] =>
  (state.snap?.map.tracks ?? []).flatMap((t): Item[] => [
    { label: `Log work for ${t.name}`, hint: "", group: "Actions", run: () => openProject(t.id, { log: true }) },
    { label: `Add idea for ${t.name}`, hint: "", group: "Actions", run: () => (openProject(t.id), set({ ideaForm: { site: t.id, text: null } })) },
    { label: `Edit details of ${t.name}`, hint: "", group: "Actions", run: () => (openProject(t.id), set({ cardForm: "edit" })) },
  ]);

const actions = (): Item[] => [
  { label: "New project", hint: "⌘N", group: "Actions", run: newProject },
  { label: "Settings", hint: "⌘,", group: "Actions", run: openSettings },
  { label: "Go to Welcome", hint: "", group: "Actions", run: () => set({ view: "welcome" }) },
  { label: "Go to Projects", hint: "⌘1", group: "Actions", run: () => set({ view: "projects" }) },
  { label: "Go to Up next", hint: "⌘2", group: "Actions", run: () => set({ view: "next" }) },
  { label: "Go to Schedule", hint: "⌘3", group: "Actions", run: () => set({ view: "schedule" }) },
  { label: "Go to Map", hint: "⌘4", group: "Actions", run: () => set({ view: "map" }) },
  { label: "Show 13 weeks", hint: "map", group: "Actions", run: () => set({ back: 13, view: "map" }) },
  { label: "Show 26 weeks", hint: "map", group: "Actions", run: () => set({ back: 26, view: "map" }) },
  { label: "Show 52 weeks", hint: "map", group: "Actions", run: () => set({ back: 52, view: "map" }) },
  { label: state.showHold ? "Hide projects on hold" : "Show projects on hold", hint: "", group: "Actions", run: () => set({ showHold: !state.showHold, view: state.view === "projects" ? "projects" : "map" }) },
  ...(["system", "light", "dark"] as Theme[]).map(
    (t): Item => ({ label: t === "system" ? "Theme: same as system" : `Theme: ${t}`, hint: theme() === t ? "current" : "", group: "Actions", run: () => (setTheme(t), drawBar()) }),
  ),
  { label: "Choose data folder…", hint: "", group: "Actions", run: () => void chooseFolder() },
];

/** Open ideas; choosing one opens it for editing. */
function ideas(q: string, words: string[]): Group {
  const found = q.trim().length < 2 ? [] : Object.entries(state.snap?.ideas ?? {}).flatMap(([site, doc]) => (track(site) ? doc.ideas.filter((i) => !i.done && fit(i.text, words) !== null).map((i) => ({ site, text: i.text })) : []));
  const items = found.slice(0, CAP).map(({ site, text }): Item => ({ label: text, hint: site, group: "Ideas", run: () => (openProject(site), set({ ideaForm: { site, text } })) }));
  return { name: "Ideas", items, of: found.length };
}

function notes(q: string, words: string[]): Group {
  const found = q.trim().length < 2 ? [] : Object.values(state.snap?.entries ?? {}).filter((e) => e.note && fit(e.note, words) !== null);
  found.sort((a, b) => (a.date < b.date ? 1 : -1));
  const items = found.slice(0, CAP).map((e): Item => ({ label: e.note ?? "", hint: `${e.site} · ${short(e.date)}`, group: "Notes", run: () => openProject(e.site, { week: monday(e.date) }) }));
  return { name: "Notes", items, of: found.length };
}

let openEl: HTMLDialogElement | null = null;

export function openPalette() {
  if (openEl) return;
  let active = 0;
  let groups = find("");
  let list = groups.flatMap((g) => g.items);
  const input = h("input.pal-input", {
    type: "text",
    placeholder: "Jump to a project, log work, search ideas and notes",
    "aria-label": "Command",
    role: "combobox",
    "aria-expanded": "true",
    "aria-controls": "pal-list",
    autocomplete: "off",
    spellcheck: "false",
  }) as HTMLInputElement;
  const ul = h("ul#pal-list.pal-list", { role: "listbox" });

  const draw = () => {
    ul.replaceChildren();
    const heads = new Map(groups.map((g) => [g.items[0], g]));
    list.forEach((it, i) => {
      const g = heads.get(it);
      if (g) ul.append(h("li.pal-group", { role: "presentation" }, g.name, g.of > g.items.length ? h("span.pal-of", null, `${g.items.length} of ${g.of}, type to narrow`) : null));
      const li = h(
        "li.pal-item",
        { role: "option", id: `pal-${i}`, "aria-selected": i === active ? "true" : "false", onmousedown: (e: Event) => (e.preventDefault(), choose(i)) },
        h("span.pal-label", null, it.label),
        it.hint ? h("span.pal-hint", null, it.hint) : null,
      );
      ul.append(li);
    });
    if (!list.length) ul.append(h("li.pal-none", null, "Nothing matches."));
    input.setAttribute("aria-activedescendant", list.length ? `pal-${active}` : "");
    ul.querySelector(`#pal-${active}`)?.scrollIntoView({ block: "nearest" });
  };
  const choose = (i: number) => {
    const it = list[i];
    close();
    it?.run();
    // After the forms, which take the focus the same way.
    queueMicrotask(() => focusLost() && focusView());
  };
  input.addEventListener("input", () => {
    groups = find(input.value);
    list = groups.flatMap((g) => g.items);
    active = 0;
    draw();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      active = Math.min(list.length - 1, active + 1);
      draw();
      e.preventDefault();
    } else if (e.key === "ArrowUp") {
      active = Math.max(0, active - 1);
      draw();
      e.preventDefault();
    } else if (e.key === "Enter") {
      choose(active);
      e.preventDefault();
    }
  });

  const dialog = h(
    "dialog.palette",
    { "aria-label": "Command palette" },
    h("div.pal-field", null, icon("search"), input, h("kbd", null, "esc")),
    ul,
  ) as HTMLDialogElement;
  dialog.addEventListener("close", () => {
    dialog.remove();
    openEl = null;
  });
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) close();
  });
  const close = () => dialog.open && dialog.close();
  document.body.append(dialog);
  openEl = dialog;
  dialog.showModal();
  draw();
  input.focus();
}

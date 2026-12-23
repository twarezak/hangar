// ⌘K: jump to a project, log work, search notes, change the range.
import { focusLost, focusView, h, icon } from "./dom";
import { monday, short } from "./format";
import { set, state } from "./store";
import { drawBar } from "./home";
import { setTheme, theme } from "./theme";
import type { Theme } from "./theme";
import { chooseFolder, newProject, openProject } from "./data";

interface Item {
  label: string;
  hint: string;
  group: "Projects" | "Actions" | "Notes";
  run: () => void;
}

function items(q: string): Item[] {
  const snap = state.snap;
  const out: Item[] = [];
  const query = q.trim().toLowerCase();
  const match = (s: string) => !query || s.toLowerCase().includes(query);
  if (snap) {
    for (const t of snap.map.tracks) {
      if (match(t.name)) {
        out.push({ label: t.name, hint: t.tier, group: "Projects", run: () => openProject(t.id) });
      }
    }
    for (const t of snap.map.tracks) {
      const label = `Log work for ${t.name}`;
      if (query && match(label)) out.push({ label, hint: "", group: "Actions", run: () => openProject(t.id, { log: true }) });
      const details = `Edit details of ${t.name}`;
      if (query && match(details)) out.push({ label: details, hint: "", group: "Actions", run: () => (openProject(t.id), set({ cardForm: "edit" })) });
    }
  }
  const actions: Item[] = [
    { label: "New project", hint: "⌘N", group: "Actions", run: newProject },
    { label: "Go to Up next", hint: "⌘1", group: "Actions", run: () => set({ view: "next" }) },
    { label: "Go to Schedule", hint: "⌘2", group: "Actions", run: () => set({ view: "schedule" }) },
    { label: "Go to Map", hint: "⌘3", group: "Actions", run: () => set({ view: "map" }) },
    { label: "Show 13 weeks", hint: "map", group: "Actions", run: () => set({ back: 13, view: "map" }) },
    { label: "Show 26 weeks", hint: "map", group: "Actions", run: () => set({ back: 26, view: "map" }) },
    { label: "Show 52 weeks", hint: "map", group: "Actions", run: () => set({ back: 52, view: "map" }) },
    { label: state.showHold ? "Hide projects on hold" : "Show projects on hold", hint: "", group: "Actions", run: () => set({ showHold: !state.showHold, view: "map" }) },
    ...(["system", "light", "dark"] as Theme[]).map(
      (t): Item => ({ label: t === "system" ? "Theme: same as system" : `Theme: ${t}`, hint: theme() === t ? "current" : "", group: "Actions", run: () => (setTheme(t), drawBar()) }),
    ),
    { label: "Choose data folder…", hint: "", group: "Actions", run: () => void chooseFolder() },
  ];
  out.push(...actions.filter((a) => match(a.label)));
  if (snap && query.length >= 2) {
    const notes = Object.entries(snap.entries)
      .filter(([, e]) => e.note?.toLowerCase().includes(query))
      .sort((a, b) => (a[1].date < b[1].date ? 1 : -1))
      .slice(0, 12);
    for (const [, e] of notes) {
      out.push({
        label: e.note ?? "",
        hint: `${e.site} · ${short(e.date)}`,
        group: "Notes",
        run: () => openProject(e.site, { week: monday(e.date) }),
      });
    }
  }
  return out.slice(0, 40);
}

let openEl: HTMLDialogElement | null = null;

export function openPalette() {
  if (openEl) return;
  let active = 0;
  let list: Item[] = items("");
  const input = h("input.pal-input", {
    type: "text",
    placeholder: "Jump to a project, log work, search notes",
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
    let group = "";
    list.forEach((it, i) => {
      if (it.group !== group) {
        group = it.group;
        ul.append(h("li.pal-group", { role: "presentation" }, group));
      }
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
    list = items(input.value);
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

// The Settings view. Work types and limits are kept with the data, so agents
// and the CLI follow them. The theme and the start view belong to this computer.
import { api } from "./api";
import { chooseFolder, closeCardForm, saved } from "./data";
import { draftNote, dropDraft, keepDraft, restore } from "./drafts";
import { focusFirst, h, icon } from "./dom";
import { runner } from "./entries";
import { lamp } from "./kinds";
import { searchConsoleSection } from "./search-console";
import { setStartView, startView, state } from "./store";
import type { View } from "./store";
import { setTheme, theme } from "./theme";
import type { Theme } from "./theme";
import type { Limits, Settings, Snapshot, WorkType } from "./types";
import { LAMPS } from "./types";

const BUILT_IN = ["new", "fix", "tech", "sponsored"];
/** Fields an entry already has; the core refuses them as ids too. */
const TAKEN = ["site", "date", "note", "source", "kind", "version", "links", "raw", "weeks", "merge", "seen", "next", "id"];
const DRAFT = "settings";

/** A type in the form. A new one has no id until it is saved. */
type Row = WorkType & { fresh?: boolean };

const LIMITS: { key: keyof Limits; label: string; hint: string; min: number; max: number; step: number }[] = [
  { key: "dueSoonDays", label: "Due soon, days ahead", hint: "Also how far past its date scheduled content still counts as in time.", min: 0, max: 60, step: 1 },
  { key: "quietWeeks", label: "Quiet after, weeks", hint: "For projects with no cadence. The others go quiet after their own cadence.", min: 1, max: 104, step: 1 },
  { key: "heavyRatio", label: "Too much work, times its share", hint: "2 means twice what a project of its tier should get.", min: 1.1, max: 20, step: 0.1 },
  { key: "heavyMinUnits", label: "Too much work, at least", hint: "Units of work in 8 weeks. Fewer than this never counts as too much.", min: 1, max: 100, step: 1 },
  { key: "lightRatio", label: "Too little work, part of its share", hint: "0.25 means a quarter. Only for core and growth projects.", min: 0, max: 0.95, step: 0.05 },
];

/**
 * The id entries count a type under, free among `ids`: "Badania własne" becomes
 * "badania-wlasne". It is made once, so renaming a type later leaves it alone.
 */
function idFor(name: string, ids: string[]): string {
  const slug = name
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[^a-z]+|-+$/g, "")
    .slice(0, 34)
    .replace(/-+$/, "");
  // A name with no letters from a to z still needs an id.
  const base = TAKEN.includes(slug) ? `${slug}-work` : slug || "type";
  let id = base;
  for (let n = 2; ids.includes(id); n++) id = `${base}-${n}`;
  return id;
}

/** How many entries and history weeks count this type. */
function uses(snap: Snapshot, id: string): number {
  const entries = Object.values(snap.entries).filter((e) => Number(e[id]) > 0).length;
  const weeks = Object.values(snap.history).flatMap((x) => Object.values(x.weeks)).filter((w) => Number(w[id]) > 0).length;
  return entries + weeks;
}

function check(label: string, on: boolean, change: (on: boolean) => void): HTMLElement {
  const box = h("input", { type: "checkbox", checked: on, "aria-label": label, onchange: () => change(box.checked) });
  return h("label.tick", null, box);
}

function typesTable(rows: Row[], snap: Snapshot): HTMLElement {
  const list = h("ul.types");
  const changed = () => list.dispatchEvent(new Event("input", { bubbles: true }));
  const draw = () => list.replaceChildren(...rows.map(line));
  const move = (r: Row, by: number) => {
    const i = rows.indexOf(r);
    rows.splice(i, 1);
    rows.splice(i + by, 0, r);
    draw();
    changed();
    const at = list.children[i + by];
    (at?.querySelector<HTMLElement>(`.${by < 0 ? "up" : "down"}:not([disabled])`) ?? at?.querySelector<HTMLElement>("input"))?.focus();
  };

  function line(r: Row, i: number): HTMLElement {
    const swatch = h("i.sw", { "aria-hidden": "true", style: lamp(r) });
    const colour = h("select", { "aria-label": `Colour of ${r.name || "the new type"}`, onchange: () => ((r.color = colour.value as Row["color"]), swatch.setAttribute("style", lamp(r)!)) }, LAMPS.map((c) => h("option", { value: c, selected: c === r.color }, c[0].toUpperCase() + c.slice(1))));
    const name = h("input", { type: "text", value: r.name, required: true, maxlength: "40", autocomplete: "off", "aria-label": `Name of the type ${r.name || "you are adding"}`, placeholder: "Research", oninput: () => (r.name = name.value) });
    const used = r.fresh ? 0 : uses(snap, r.id);
    const label = r.name || "the new type";
    const remove = () => {
      rows.splice(rows.indexOf(r), 1);
      draw();
      changed();
      (list.children[Math.min(i, rows.length - 1)]?.querySelector("input") as HTMLElement | null)?.focus();
    };
    return h(
      "li",
      null,
      h("span.colour", null, swatch, h("span.select", null, colour, icon("down"))),
      name,
      check(`${label} counts as new content`, r.cadence, (on) => (r.cadence = on)),
      check(`Offer ${label} when logging work`, !r.hidden, (on) => (r.hidden = !on)),
      h(
        "span.row-keys",
        null,
        h("button.step-btn.up", { type: "button", disabled: i === 0, "aria-label": `Move ${label} up`, title: "Move up", onclick: () => move(r, -1) }, icon("down")),
        h("button.step-btn.down", { type: "button", disabled: i === rows.length - 1, "aria-label": `Move ${label} down`, title: "Move down", onclick: () => move(r, 1) }, icon("down")),
        BUILT_IN.includes(r.id) && !r.fresh
          ? null
          : h("button.step-btn", { type: "button", disabled: used > 0, "aria-label": `Remove ${label}`, title: used ? `Used ${used} time${used > 1 ? "s" : ""}, so it can only be hidden` : "Remove", onclick: remove }, icon("close")),
      ),
    );
  }

  const add = () => {
    const free = LAMPS.find((c) => !rows.some((r) => r.color === c)) ?? LAMPS[0];
    rows.push({ id: "", name: "", color: free, cadence: false, hidden: false, fresh: true });
    draw();
    changed();
    list.lastElementChild?.querySelector("input")?.focus();
  };
  draw();
  return h(
    "div.types-box",
    null,
    h("div.types-head", { "aria-hidden": "true" }, h("span", null, "Colour"), h("span", null, "Name"), h("span", null, "New content"), h("span", null, "Offered"), h("span")),
    list,
    h("button.ghost.small.add-type", { type: "button", onclick: add }, icon("plus"), "Add a type"),
  );
}

/** The form's values as flat fields, which is what drafts compare. */
type Flat = Limits & { kinds: string };
const flat = (s: { kinds: Row[]; limits: Limits }): Flat => ({ ...s.limits, kinds: JSON.stringify(s.kinds) });

function dataForm(snap: Snapshot): HTMLElement {
  const seen: Settings = snap.settings;
  const start = flat(seen);
  const draft = restore(DRAFT, start);
  const rows = JSON.parse(draft.values.kinds) as Row[];
  const inputs = LIMITS.map((l) => ({ ...l, input: h("input", { type: "number", min: l.min, max: l.max, step: "any", required: true, value: draft.values[l.key] }) }));
  const limits = () => Object.fromEntries(inputs.map((x) => [x.key, x.input.valueAsNumber])) as unknown as Limits;
  const out = h("output.form-msg.err", { "aria-live": "polite" });
  const save = h("button.primary", { type: "submit" }, "Save settings");
  const run = runner(save, out);
  const form = h(
    "form.settings-form",
    {
      "aria-label": "Work types and limits",
      onsubmit: (e: Event) => {
        e.preventDefault();
        const ids = rows.filter((r) => !r.fresh).map((r) => r.id);
        const kinds: WorkType[] = [];
        for (const { fresh, ...r } of rows) {
          const id = fresh ? idFor(r.name, ids) : r.id;
          if (fresh) ids.push(id);
          kinds.push({ ...r, id, name: r.name.trim() });
        }
        void run(async () => {
          const file = await api.saveSettings(seen, { kinds, limits: limits() });
          dropDraft(DRAFT);
          closeCardForm();
          await saved("Settings saved", [file]);
        });
      },
    },
    draftNote(DRAFT, draft, () => dataForm(snap)),
    h("h2", null, "Work types"),
    h("p.hint", null, "The squares on tiles, the map and the Shiplog. A type marked as new content sets when the next one is due. A type already used in entries can be hidden, but not removed."),
    typesTable(rows, snap),
    h("h2", null, "When to point something out"),
    h("div.limits", null, inputs.map((x) => h("label.field", null, h("span", null, x.label), x.input, h("small", null, x.hint)))),
    h("p.hint", null, "Types and limits are kept with your data, so agents follow them too."),
    h("div.form-actions", null, save, h("button.ghost", { type: "button", onclick: () => (dropDraft(DRAFT), closeCardForm()) }, "Cancel"), out),
  );
  keepDraft(form, DRAFT, start, () => flat({ kinds: rows, limits: limits() }));
  return form;
}

/** One of a few choices that applies at once. */
function choice<T extends string>(label: string, options: [T, string][], now: T, pick: (v: T) => void): HTMLElement {
  const keys = options.map(([v, text]) =>
    h("button.seg-btn", { type: "button", "aria-pressed": String(v === now), onclick: () => (pick(v), keys.forEach((k, i) => k.setAttribute("aria-pressed", String(options[i][0] === v)))) }, text),
  );
  return h("div.setting", null, h("span.setting-name", null, label), h("div.range", { role: "group", "aria-label": label }, keys));
}

export function settingsView(): HTMLElement {
  const snap = state.snap;
  queueMicrotask(() => focusFirst("back"));
  return h(
    "div.settings",
    null,
    snap ? dataForm(snap) : null,
    searchConsoleSection(),
    h(
      "section",
      { "aria-labelledby": "this-computer" },
      h("h2#this-computer", null, "This computer"),
      choice<Theme>("Theme", [["system", "Same as system"], ["light", "Light"], ["dark", "Dark"]], theme(), setTheme),
      choice<View>("Open on", [["welcome", "Welcome"], ["projects", "Projects"], ["next", "Up next"], ["schedule", "Schedule"], ["map", "Map"]], startView(), setStartView),
      h("div.setting", null, h("span.setting-name", null, "Data folder"), h("code", null, snap?.dataDir ?? state.session?.dataDir ?? ""), h("button.ghost.small", { type: "button", "data-focus": "choose-folder", onclick: () => void chooseFolder() }, "Choose another folder…")),
    ),
  );
}

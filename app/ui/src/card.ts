// The project card form: adding a project and editing its details.
import { api } from "./api";
import { closeCardForm, closeProject, openProject, saved } from "./data";
import { draftNote, dropDraft, keepDraft, restore } from "./drafts";
import { focusFirst, focusLost, focusView, h, icon } from "./dom";
import { runner } from "./entries";
import { plural } from "./format";
import { set, state, track } from "./store";
import type { CardValues, SiteDoc, Tier } from "./types";
import { TIER_LABEL } from "./types";

const BLANK: CardValues = { name: "", cadence: 4, tier: "maint", kind: "site", note: "", url: "", github: "", repo: "", stack: "", hosting: "" };

/** What the form shows for a card; the core compares it with the file before a write. */
function valuesOf(doc: SiteDoc): CardValues {
  const { name, cadence, tier = "maint", kind = "site", note = "", url = "", github = "", repo = "", stack = "", hosting = "" } = doc;
  return { name, cadence, tier, kind, note, url, github, repo, stack, hosting };
}

/** A project id suggested from its name: "Żuraw & Co" becomes "zuraw-co". */
function suggestId(name: string): string {
  return name
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "");
}

const field = (label: string, control: HTMLElement, hint?: string) => h("label.field", null, h("span", null, label), control, hint ? h("small", null, hint) : null);

function text(value: string, attrs: Record<string, string | boolean> = {}): HTMLInputElement {
  return h("input", { type: "text", value, autocomplete: "off", spellcheck: "false", ...attrs });
}

function choice(value: string, options: [string, string][]): { el: HTMLElement; select: HTMLSelectElement } {
  const select = h("select", null, options.map(([v, label]) => h("option", { value: v, selected: v === value }, label)));
  return { el: h("span.select", null, select, icon("down")), select };
}

function fields(start: CardValues) {
  const name = text(start.name, { required: true, placeholder: "example.com" });
  const tier = choice(start.tier, Object.entries(TIER_LABEL));
  const kind = choice(start.kind, [["site", "Site"], ["app", "App"], ["tool", "Tool"]]);
  const cadence = h("input", { type: "number", min: 0, step: "any", required: true, value: Number.isNaN(start.cadence) ? "" : start.cadence });
  const note = h("textarea", { rows: 3 });
  note.value = start.note;
  const url = text(start.url, { inputmode: "url", placeholder: "https://example.com" });
  const github = text(start.github, { placeholder: "owner/name" });
  const repo = text(start.repo, { placeholder: "~/code/example" });
  const stack = text(start.stack);
  const hosting = text(start.hosting);
  /** An address typed without https:// would not open. */
  const address = () => {
    const v = url.value.trim();
    return !v || v === start.url || /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`;
  };
  const typed = (): CardValues => ({
    name: name.value.trim(),
    cadence: cadence.valueAsNumber,
    tier: tier.select.value as Tier,
    kind: kind.select.value,
    note: note.value.trim(),
    url: url.value.trim(),
    github: github.value.trim(),
    repo: repo.value.trim(),
    stack: stack.value.trim(),
    hosting: hosting.value.trim(),
  });
  return {
    name,
    typed,
    values: (): CardValues => ({ ...typed(), url: address() }),
    planning: h(
      "div.trio",
      null,
      field("Tier", tier.el, "Core gets the most work. On hold is left out of planning."),
      field("Weeks between new content", cadence, "0 means no cadence."),
      field("Kind", kind.el),
    ),
    about: [
      field("Note", note),
      h("div.duo", null, field("Website", url), field("GitHub", github), field("Stack", stack), field("Hosting", hosting)),
      field("Repository folder", repo),
    ],
  };
}

/** What goes with a project, in words, for the question before deleting it. */
function belongings(site: string, entries: number): string {
  const snap = state.snap;
  const ideas = snap?.ideas[site]?.ideas.length ?? 0;
  const parts = [
    "its card",
    entries ? (entries === 1 ? "1 entry" : `${entries} entries`) : null,
    snap?.history[site] ? "imported history" : null,
    snap?.seo[site] ? "SEO checks and audits" : null,
    ideas ? plural(ideas, "idea") : null,
  ].filter((p) => p !== null);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
}

export function editCardForm(site: string, doc: SiteDoc): HTMLElement {
  const seen = valuesOf(doc);
  const key = `card|${site}`;
  const draft = restore(key, seen);
  const f = fields(draft.values);
  const out = h("output.form-msg.err", { "aria-live": "polite" });
  const save = h("button.primary", { type: "submit" }, "Save details");
  const run = runner(save, out);

  const actions = h("div.form-actions");
  const remove = h("button.ghost.end", { type: "button", onclick: () => confirmDelete() }, "Delete project");
  const normal = [save, h("button.ghost", { type: "button", onclick: () => (dropDraft(key), closeCardForm()) }, "Cancel"), remove];
  const confirmDelete = () => {
    // The question names these, and only these are deleted.
    const entries = Object.entries(state.snap?.entries ?? {}).flatMap(([id, e]) => (e.site === site ? [id] : []));
    const keep = h("button.ghost", { type: "button", onclick: () => (actions.replaceChildren(...normal), remove.focus()) }, "Keep it");
    const del = h("button.primary", { type: "button" }, "Delete project");
    const runDelete = runner(del, out);
    del.addEventListener("click", () =>
      void runDelete(async () => {
        const files = await api.deleteSite(site, entries);
        dropDraft(key);
        closeProject();
        await saved(`${doc.name} deleted`, files);
        if (focusLost()) focusView();
      }),
    );
    out.textContent = "";
    actions.replaceChildren(
      h("span.confirm", null, `Delete ${doc.name}?`, h("small", null, `This deletes ${belongings(site, entries.length)} from the data folder. Hangar can't undo it.`)),
      del,
      keep,
    );
    keep.focus();
  };
  actions.append(...normal);

  const form = h(
    "form.log",
    {
      "aria-label": "Project details",
      onsubmit: (e: Event) => {
        e.preventDefault();
        // Enter in a field must not save while the question is shown.
        if (!save.isConnected) return;
        void run(async () => {
          const file = await api.editSite(site, seen, f.values());
          dropDraft(key);
          set({ cardForm: null });
          await saved("Details saved", [file]);
          focusFirst("details");
        });
      },
    },
    draftNote(key, draft, () => editCardForm(site, doc)),
    field("Name", f.name),
    f.planning,
    ...f.about,
    actions,
    out,
  );
  keepDraft(form, key, seen, f.typed);
  queueMicrotask(() => f.name.focus());
  return form;
}

export function newCardForm(): HTMLElement {
  // No project id has a slash, so this never meets the draft of a card.
  const key = "card/new";
  const start = { ...BLANK, id: "" };
  const draft = restore(key, start);
  const f = fields(draft.values);
  const id = text(draft.values.id, { required: true, maxlength: "100", placeholder: "example.com" });
  let own = id.value !== "" && id.value !== suggestId(f.name.value);
  id.addEventListener("input", () => (own = id.value !== ""));
  f.name.addEventListener("input", () => {
    if (!own) id.value = suggestId(f.name.value);
  });
  const out = h("output.form-msg.err", { "aria-live": "polite" });
  const save = h("button.primary", { type: "submit" }, "Add project");
  const run = runner(save, out);
  const form = h(
    "form.log",
    {
      "aria-label": "New project",
      onsubmit: (e: Event) => {
        e.preventDefault();
        const site = id.value.trim();
        void run(async () => {
          const file = await api.createSite(site, f.values());
          dropDraft(key);
          await saved(`${f.values().name} added`, [file]);
          // The browser preview writes nothing, so there is no project to open.
          if (track(site)) openProject(site);
          else closeCardForm();
        });
      },
    },
    draftNote(key, draft, newCardForm),
    h("div.duo", null, field("Name", f.name), field("Id", id, "Agents use it to name the project. You can't change it here later.")),
    f.planning,
    ...f.about,
    h("div.form-actions", null, save, h("button.ghost", { type: "button", onclick: () => (dropDraft(key), closeCardForm()) }, "Cancel"), out),
  );
  keepDraft(form, key, start, () => ({ ...f.typed(), id: id.value.trim() }));
  queueMicrotask(() => f.name.focus());
  return form;
}

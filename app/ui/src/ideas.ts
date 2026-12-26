// Ideas for a project: what could be done next, with no date yet.
import { api } from "./api";
import { saved } from "./data";
import { focusFirst, focusIn, h } from "./dom";
import { draftNote, dropDraft, keepDraft, restore } from "./drafts";
import { prose } from "./prose";
import { set, state } from "./store";
import type { IdeaDoc, IdeasDoc } from "./types";

const addKey = (site: string) => `idea-add|${site}`;
const editKey = (site: string, text: string) => `idea-edit|${site}|${text}`;

/** Closes the open form and returns the focus to the control that opened it. */
export function closeIdeaForm() {
  const form = state.ideaForm;
  if (!form) return;
  set({ ideaForm: null });
  focusFirst(form.text === null ? addKey(form.site) : editKey(form.site, form.text));
}

/** Adds an idea, or edits the one with the text `was`. */
function ideaForm(site: string, was: string | null): HTMLElement {
  const key = was === null ? addKey(site) : editKey(site, was);
  const seen = { text: was ?? "" };
  const draft = { ...restore(key, seen), conflict: false };
  const text = h("textarea", { rows: 3, required: true, placeholder: "What to build or write, and why" }) as HTMLTextAreaElement;
  text.value = draft.values.text;
  const out = h("output.form-msg.err", { "aria-live": "polite" });
  const save = h("button.primary.small", { type: "submit" }, was === null ? "Add idea" : "Save");

  /** Runs one write at a time; `label` is the toast. */
  const write = async (button: HTMLElement, label: string, run: () => Promise<string>, next: () => string) => {
    out.textContent = "";
    button.setAttribute("disabled", "");
    try {
      const file = await run();
      dropDraft(key);
      set({ ideaForm: null });
      await saved(label, [file]);
      focusFirst(next(), addKey(site));
    } catch (err) {
      out.textContent = String(err);
      button.removeAttribute("disabled");
    }
  };

  const actions = h("div.form-actions");
  const cancel = h("button.ghost.small", { type: "button", onclick: () => (dropDraft(key), closeIdeaForm()) }, "Cancel");
  const normal = [save, cancel];
  if (was !== null) {
    const remove = h("button.ghost.small.end", { type: "button" }, "Delete");
    remove.addEventListener("click", () => {
      const keep = h("button.ghost.small", { type: "button", onclick: () => (actions.replaceChildren(...normal), remove.focus()) }, "Keep it");
      const del = h("button.primary.small", { type: "button" }, "Delete idea");
      del.addEventListener("click", () => void write(del, "Idea deleted", () => api.changeIdea(site, was, { action: "delete" }), () => addKey(site)));
      out.textContent = "";
      actions.replaceChildren(h("span.confirm", null, "Delete this idea?"), del, keep);
      keep.focus();
    });
    normal.push(remove);
  }
  actions.append(...normal);

  queueMicrotask(() => text.focus());
  const form = h(
    "form.log",
    {
      onsubmit: (e: Event) => {
        e.preventDefault();
        // Enter pressed twice, or while the question about deleting is shown.
        if (save.hasAttribute("disabled") || !save.isConnected) return;
        const now = text.value.trim();
        if (was === null) void write(save, "Idea added", () => api.addIdea(site, now), () => addKey(site));
        else void write(save, "Idea saved", () => api.changeIdea(site, was, { action: "edit", to: now }), () => editKey(site, now));
      },
      onkeydown: (ev: Event) => {
        const e = ev as KeyboardEvent;
        if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
        e.preventDefault();
        (form as HTMLFormElement).requestSubmit();
      },
    },
    draftNote(key, draft, () => ideaForm(site, was)),
    h("label.field", null, h("span", null, was === null ? "New idea" : "Idea"), text),
    actions,
    out,
  );
  keepDraft(form, key, seen, () => ({ text: text.value }));
  return form;
}

function ideaRow(site: string, idea: IdeaDoc, msg: HTMLElement): HTMLElement {
  const { text } = idea;
  const form = state.ideaForm;
  if (!idea.done && form?.site === site && form.text === text) return h("li.editing", null, ideaForm(site, text));
  const key = `idea-tick|${site}|${text}`;
  let busy = false;
  const tick = h("input", {
    type: "checkbox",
    checked: idea.done === true,
    "aria-label": `Done: ${text}`,
    "data-focus": key,
    onchange: async () => {
      if (busy) return;
      busy = true;
      msg.textContent = "";
      try {
        const file = await api.changeIdea(site, text, { action: idea.done ? "reopen" : "done" });
        await saved(idea.done ? "Idea reopened" : "Idea done", [file]);
        if (document.activeElement === document.body) focusIn(document, key);
      } catch (err) {
        tick.checked = idea.done === true;
        msg.textContent = String(err);
      }
      busy = false;
    },
  }) as HTMLInputElement;
  return h(
    "li",
    { class: idea.done ? "done" : "" },
    h("label.tick", null, tick),
    h("span.check-text", null, prose(`idea|${site}|${text}`, text)),
    idea.done
      ? null
      : h("button.link", { type: "button", "aria-label": `Edit idea: ${text}`, "data-focus": editKey(site, text), onclick: () => set({ ideaForm: { site, text } }) }, "Edit"),
  );
}

export function ideasSection(site: string, doc: IdeasDoc | undefined, today: string): HTMLElement {
  const all = doc?.ideas ?? [];
  const open = all.filter((i) => !i.done);
  // Newest first. Ideas done today stay, so a wrong tick can be taken back.
  const shown = all
    .filter((i) => !i.done || i.doneAt === today)
    .reverse()
    .sort((a, b) => (b.addedAt ?? "").localeCompare(a.addedAt ?? ""));
  const adding = state.ideaForm?.site === site && state.ideaForm.text === null;
  const msg = h("output.form-msg.err", { "aria-live": "polite" });
  return h(
    "section.ideas",
    { "aria-labelledby": "ideas-h" },
    h(
      "div.seo-top",
      null,
      h("h2#ideas-h", null, "Ideas", h("span.count", null, String(open.length))),
      adding ? null : h("button.ghost.small", { type: "button", "data-focus": addKey(site), onclick: () => set({ ideaForm: { site, text: null } }) }, "Add idea"),
    ),
    adding ? ideaForm(site, null) : null,
    shown.length ? h("ul.checks", null, shown.map((i) => ideaRow(site, i, msg))) : adding ? null : h("p.quiet", null, "No ideas yet. Write down a keyword, a page or a feature to come back to."),
    msg,
  );
}

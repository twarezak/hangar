// The SEO part of the project card: due checks to tick off or move, and the
// form that records an audit.
import { api } from "./api";
import { fact, h } from "./dom";
import { addDays, addMonths, short } from "./format";
import { refresh } from "./main";
import { set, state } from "./store";
import type { CheckRef, SeoDoc } from "./types";

/** Matches AUDIT_EVERY_MONTHS in hangar-core. */
const AUDIT_EVERY_MONTHS = 6;

const sameCheck = (a: CheckRef, b: CheckRef) => a.date === b.date && a.what === b.what;
/** Lets renderRail put the focus back on the same control after a redraw. */
const focusKey = (part: "tick" | "move", c: CheckRef) => `${part}|${c.date}|${c.what}`;

export function focusIn(root: ParentNode, key: string) {
  for (const el of root.querySelectorAll<HTMLElement>("[data-focus]")) {
    if (el.dataset.focus === key) return el.focus({ preventScroll: true });
  }
}

/** Closes the open form and returns the focus to the control that opened it. */
export function closeSeoForm() {
  const form = state.seoForm;
  if (!form) return;
  set({ seoForm: null });
  focusIn(document, form.kind === "audit" ? "audit" : focusKey("move", form.check));
}

async function saved(file: string) {
  set({ toast: `Updated ${file}` });
  await refresh([file]);
}

function actions(label: string): { row: HTMLElement; start: () => void; fail: (e: unknown) => void } {
  const save = h("button.primary.small", { type: "submit" }, label);
  const out = h("output.form-msg.err", { "aria-live": "polite" });
  const start = () => {
    out.textContent = "";
    save.disabled = true;
  };
  const fail = (e: unknown) => {
    out.textContent = String(e);
    save.disabled = false;
  };
  const row = h("div.form-actions", null, save, h("button.ghost.small", { type: "button", onclick: closeSeoForm }, "Cancel"), out);
  return { row, start, fail };
}

function moveForm(site: string, c: CheckRef, today: string): HTMLElement {
  const date = h("input", { type: "date", value: c.date > today ? c.date : addDays(today, 14), required: true }) as HTMLInputElement;
  const { row, start, fail } = actions("Move check");
  queueMicrotask(() => date.focus());
  return h(
    "form.move",
    {
      onsubmit: async (e: Event) => {
        e.preventDefault();
        start();
        try {
          const file = await api.seoCheck(site, c, { action: "move", to: date.value });
          set({ seoForm: null });
          await saved(file);
          focusIn(document, focusKey("move", { ...c, date: date.value }));
        } catch (err) {
          fail(err);
        }
      },
    },
    h("label.field", null, h("span", null, "New date"), date),
    row,
  );
}

function auditForm(site: string, seo: SeoDoc | undefined, today: string): HTMLElement {
  const date = h("input", { type: "date", value: today, max: today, required: true }) as HTMLInputElement;
  const next = h("input", { type: "date", value: addMonths(today, AUDIT_EVERY_MONTHS), min: addDays(today, 1), required: true }) as HTMLInputElement;
  const doc = h("input", { type: "text", placeholder: "docs/seo-audit.md", spellcheck: "false", autocomplete: "off" }) as HTMLInputElement;
  const { row, start, fail } = actions("Save audit");
  // The next date follows the audit date until it is changed by hand.
  let edited = false;
  next.addEventListener("input", () => (edited = true));
  date.addEventListener("input", () => {
    if (!date.value) return;
    next.min = addDays(date.value, 1);
    if (!edited) next.value = addMonths(date.value, AUDIT_EVERY_MONTHS);
  });
  queueMicrotask(() => date.focus());
  return h(
    "form.log",
    {
      onsubmit: async (e: Event) => {
        e.preventDefault();
        start();
        try {
          const file = await api.seoAudit(site, date.value, next.value, doc.value.trim() || null);
          set({ seoForm: null });
          await saved(file);
          focusIn(document, "audit");
        } catch (err) {
          fail(err);
        }
      },
    },
    h("div.pair", null, h("label.field", null, h("span", null, "Audit date"), date), h("label.field", null, h("span", null, "Next audit"), next)),
    h(
      "label.field",
      null,
      h("span", null, "Report file"),
      doc,
      h("small", null, seo?.auditDoc ? `Optional. Leave it empty to keep ${seo.auditDoc}.` : "Optional. A path in the project's repository."),
    ),
    row,
  );
}

function checkRow(site: string, c: CheckRef & { done?: boolean }, today: string, msg: HTMLElement): HTMLElement {
  const form = state.seoForm;
  if (form?.kind === "move" && form.site === site && sameCheck(form.check, c)) {
    return h("li.editing", null, h("span.check-text", null, c.what), moveForm(site, c, today));
  }
  const late = !c.done && c.date <= today;
  let busy = false;
  const tick = h("input", {
    type: "checkbox",
    checked: c.done === true,
    "aria-label": `Done: ${c.what}`,
    "data-focus": focusKey("tick", c),
    onchange: async () => {
      if (busy) return;
      busy = true;
      msg.textContent = "";
      try {
        await saved(await api.seoCheck(site, c, { action: c.done ? "reopen" : "done" }));
      } catch (err) {
        tick.checked = c.done === true;
        msg.textContent = String(err);
      }
      busy = false;
    },
  }) as HTMLInputElement;
  return h(
    "li",
    { class: c.done ? "done" : late ? "late" : "" },
    h("label.tick", null, tick),
    c.done
      ? h("span.day", null, short(c.date))
      : h(
          "button.day",
          {
            type: "button",
            title: "Move to another date",
            "aria-label": `${short(c.date)}, move to another date: ${c.what}`,
            "data-focus": focusKey("move", c),
            onclick: () => set({ seoForm: { kind: "move", site, check: { date: c.date, what: c.what } }, logFor: null }),
          },
          short(c.date),
        ),
    h("span.check-text", null, c.what),
  );
}

export function seoSection(site: string, seo: SeoDoc | undefined, today: string): HTMLElement {
  // Checks done today stay in the list, so a wrong tick can be taken back.
  const checks = (seo?.checks ?? []).filter((c) => !c.done || c.doneAt === today).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const auditing = state.seoForm?.kind === "audit" && state.seoForm.site === site;
  const msg = h("output.form-msg.err", { "aria-live": "polite" });
  return h(
    "section.seo",
    { "aria-labelledby": "seo-h" },
    h(
      "div.seo-top",
      null,
      h("h3#seo-h.sub-h", null, "SEO"),
      auditing
        ? null
        : h("button.ghost.small", { type: "button", "data-focus": "audit", onclick: () => set({ seoForm: { kind: "audit", site }, logFor: null }) }, "Record audit"),
    ),
    auditing ? auditForm(site, seo, today) : null,
    seo
      ? h(
          "dl.facts",
          null,
          fact("Last audit", seo.lastAudit ? short(seo.lastAudit) : "—"),
          fact("Next audit", seo.nextAudit ? short(seo.nextAudit) : "—", seo.nextAudit && seo.nextAudit <= today ? "late" : ""),
        )
      : null,
    checks.length
      ? h("ul.checks", null, checks.map((c) => checkRow(site, c, today, msg)))
      : h("p.quiet.small", null, seo ? "No open checks." : "No audits or checks recorded for this project."),
    msg,
  );
}

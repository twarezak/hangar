// The SEO part of the project card: due checks to tick off or move, and the
// form that records an audit.
import { api } from "./api";
import { fact, focusIn, h } from "./dom";
import { addDays, addMonths, relative, short } from "./format";
import { saved } from "./data";
import { prose } from "./prose";
import { set, state, track } from "./store";
import type { CheckRef, SeoDoc, Snapshot, Track } from "./types";

/** Matches AUDIT_EVERY_MONTHS in hangar-core. */
const AUDIT_EVERY_MONTHS = 6;

const sameCheck = (a: CheckRef, b: CheckRef) => a.date === b.date && a.what === b.what;
/** Lets renderRail put the focus back on the same control after a redraw. */
const focusKey = (part: "move", site: string, c: CheckRef) => `${part}|${site}|${c.date}|${c.what}`;
const auditKey = (site: string) => `audit|${site}`;

/** Closes the open form and returns the focus to the control that opened it. */
export function closeSeoForm() {
  const form = state.seoForm;
  if (!form) return;
  set({ seoForm: null });
  focusIn(document, form.kind === "audit" ? auditKey(form.site) : focusKey("move", form.site, form.check));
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
          await saved(`Updated ${file}`, [file]);
          focusIn(document, focusKey("move", site, { ...c, date: date.value }));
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
          await saved(`Updated ${file}`, [file]);
          focusIn(document, auditKey(site));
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

function checkRow(site: string, c: CheckRef & { done?: boolean }, today: string, msg: HTMLElement, list = "tick"): HTMLElement {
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
    "data-focus": `${list}|${site}|${c.date}|${c.what}`,
    onchange: async () => {
      if (busy) return;
      busy = true;
      msg.textContent = "";
      try {
        // On the home list a done check leaves its row: go on to the next one.
        const ticks = [...document.querySelectorAll<HTMLElement>(".tick input")];
        const following = ticks[ticks.indexOf(tick) + 1]?.dataset.focus;
        const file = await api.seoCheck(site, c, { action: c.done ? "reopen" : "done" });
        await saved(`Updated ${file}`, [file]);
        if (document.activeElement === document.body && following) focusIn(document, following);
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
            "data-focus": focusKey("move", site, c),
            onclick: () => set({ seoForm: { kind: "move", site, check: { date: c.date, what: c.what } } }),
          },
          short(c.date),
        ),
    h("span.check-text", null, prose(`check|${site}|${c.what}`, c.what)),
  );
}

const byDate = (a: CheckRef, b: CheckRef) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
const isAuditing = (site: string) => state.seoForm?.kind === "audit" && state.seoForm.site === site;

const auditButton = (site: string, cls: string) =>
  h("button", { type: "button", class: cls, "data-focus": auditKey(site), onclick: () => set({ seoForm: { kind: "audit", site } }) }, "Record audit");

/** Only what is due, for the home list. */
export function dueSeo(site: string, seo: SeoDoc | undefined, today: string): HTMLElement {
  const checks = (seo?.checks ?? []).filter((c) => !c.done && c.date <= today).sort(byDate);
  const msg = h("output.form-msg.err", { "aria-live": "polite" });
  const audit = seo?.nextAudit && seo.nextAudit <= today ? seo.nextAudit : null;
  return h(
    "div.due-seo",
    null,
    audit ? h("p.reason", null, h("strong", null, "SEO audit due"), h("span", null, `Planned for ${short(audit)}, ${relative(audit, today)}.`), isAuditing(site) ? null : auditButton(site, "link")) : null,
    isAuditing(site) ? auditForm(site, seo, today) : null,
    checks.length ? h("ul.checks", null, checks.map((c) => checkRow(site, c, today, msg))) : null,
    msg,
  );
}

/** Checks ticked today, so a wrong tick can be taken back from the home list. */
export function doneTodayRows(snap: Snapshot, wanted: (t: Track | undefined) => boolean): HTMLElement[] {
  const today = snap.map.today;
  return Object.entries(snap.seo).flatMap(([site, seo]) => {
    const t = track(site);
    const done = (seo.checks ?? []).filter((c) => c.done && c.doneAt === today).sort(byDate);
    if (!done.length || !wanted(t)) return [];
    const msg = h("output.form-msg.err", { "aria-live": "polite" });
    return [h("li.todo", null, h("div.whose", null, h("span", null, t?.name ?? site)), h("div.what-to-do", null, h("ul.checks", null, done.map((c) => checkRow(site, c, today, msg, "done"))), msg))];
  });
}

export function seoSection(site: string, seo: SeoDoc | undefined, today: string): HTMLElement {
  // Checks done today stay in the list, so a wrong tick can be taken back.
  const checks = (seo?.checks ?? []).filter((c) => !c.done || c.doneAt === today).sort(byDate);
  const auditing = isAuditing(site);
  const msg = h("output.form-msg.err", { "aria-live": "polite" });
  return h(
    "section.seo",
    { "aria-labelledby": "seo-h" },
    h(
      "div.seo-top",
      null,
      h("h2#seo-h", null, "SEO"),
      auditing ? null : auditButton(site, "ghost small"),
    ),
    auditing ? auditForm(site, seo, today) : null,
    seo
      ? h(
          "dl.facts",
          null,
          fact("Last audit", seo.lastAudit ? short(seo.lastAudit) : "None"),
          fact("Next audit", seo.nextAudit ? short(seo.nextAudit) : "None", seo.nextAudit && seo.nextAudit <= today ? "late" : ""),
        )
      : null,
    checks.length
      ? h("ul.checks", null, checks.map((c) => checkRow(site, c, today, msg)))
      : h("p.quiet.small", null, seo ? "No open checks." : "No audits or checks recorded for this project."),
    msg,
  );
}

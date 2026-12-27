// The SEO part of the project card: due checks to tick off or move, and the
// form that records an audit.
import { api } from "./api";
import { draftNote, dropDraft, keepDraft, restore } from "./drafts";
import { fact, focusFirst, focusIn, h } from "./dom";
import { addDays, addMonths, lateness, short } from "./format";
import { saved } from "./data";
import { prose } from "./prose";
import { answer, evidence, resultFor, split } from "./results";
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
  focusFirst(form.kind === "audit" ? auditKey(form.site) : focusKey("move", form.site, form.check));
}

/** `key` names the draft that Cancel forgets. */
function actions(label: string, key: string): { row: HTMLElement; start: () => void; fail: (e: unknown) => void } {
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
  const row = h("div.form-actions", null, save, h("button.ghost.small", { type: "button", onclick: () => (dropDraft(key), closeSeoForm()) }, "Cancel"), out);
  return { row, start, fail };
}

function moveForm(site: string, c: CheckRef, today: string): HTMLElement {
  const key = focusKey("move", site, c);
  const seen = { date: c.date > today ? c.date : addDays(today, 14) };
  const draft = { ...restore(key, seen), conflict: false };
  const date = h("input", { type: "date", value: draft.values.date, required: true }) as HTMLInputElement;
  const { row, start, fail } = actions("Move check", key);
  queueMicrotask(() => date.focus());
  const form = h(
    "form.move",
    {
      onsubmit: async (e: Event) => {
        e.preventDefault();
        start();
        try {
          const file = await api.seoCheck(site, c, { action: "move", to: date.value });
          dropDraft(key);
          set({ seoForm: null });
          await saved(`Check moved to ${short(date.value)}`, [file]);
          focusFirst(focusKey("move", site, { ...c, date: date.value }), `proj|${site}`);
        } catch (err) {
          fail(err);
        }
      },
    },
    draftNote(key, draft, () => moveForm(site, c, today)),
    h("label.field", null, h("span", null, "New date"), date),
    row,
  );
  keepDraft(form, key, seen, () => ({ date: date.value }));
  return form;
}

function auditForm(site: string, seo: SeoDoc | undefined, today: string): HTMLElement {
  const key = auditKey(site);
  const seen = { date: today, next: addMonths(today, AUDIT_EVERY_MONTHS), doc: "" };
  const draft = { ...restore(key, seen), conflict: false };
  const date = h("input", { type: "date", value: draft.values.date, max: today, required: true }) as HTMLInputElement;
  const next = h("input", { type: "date", value: draft.values.next, min: addDays(today, 1), required: true }) as HTMLInputElement;
  const doc = h("input", { type: "text", value: draft.values.doc, placeholder: "docs/seo-audit.md", spellcheck: "false", autocomplete: "off" }) as HTMLInputElement;
  const { row, start, fail } = actions("Save audit", key);
  // The next date follows the audit date until it is changed by hand.
  let edited = date.value !== "" && next.value !== addMonths(date.value, AUDIT_EVERY_MONTHS);
  next.addEventListener("input", () => (edited = true));
  date.addEventListener("input", () => {
    if (!date.value) return;
    next.min = addDays(date.value, 1);
    if (!edited) next.value = addMonths(date.value, AUDIT_EVERY_MONTHS);
  });
  queueMicrotask(() => date.focus());
  const form = h(
    "form.log",
    {
      onsubmit: async (e: Event) => {
        e.preventDefault();
        start();
        try {
          const file = await api.seoAudit(site, date.value, next.value, doc.value.trim() || null);
          dropDraft(key);
          set({ seoForm: null });
          await saved("Audit recorded", [file]);
          focusFirst(auditKey(site), `proj|${site}`);
        } catch (err) {
          fail(err);
        }
      },
    },
    draftNote(key, draft, () => auditForm(site, seo, today)),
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
  keepDraft(form, key, seen, () => ({ date: date.value, next: next.value, doc: doc.value.trim() }));
  return form;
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
        await saved(c.done ? "Check reopened" : "Check done", [file]);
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
    checkText(site, c),
  );
}

/** The answer first, when there is one, then what was asked and the numbers behind the answer. */
function checkText(site: string, c: CheckRef & { done?: boolean }): HTMLElement {
  const key = `check|${site}|${c.what}`;
  if (c.done) {
    const [asked, result] = split(c.what);
    return h("div.check-text", null, result ? h("p.asked", null, asked) : null, prose(key, result ?? asked));
  }
  const r = resultFor(site, c);
  return h("div.check-text", null, r ? answer(r) : null, prose(key, c.what), r ? evidence(r) : null);
}

/** Closed checks shown before "Show all". */
const CLOSED = 3;

/** Closed checks with their results, the last one closed on top. */
function closedChecks(site: string, seo: SeoDoc | undefined, today: string, msg: HTMLElement): HTMLElement | null {
  const done = (seo?.checks ?? []).filter((c) => c.done).sort((a, b) => -((a.doneAt ?? a.date) < (b.doneAt ?? b.date) ? -1 : (a.doneAt ?? a.date) > (b.doneAt ?? b.date) ? 1 : 0));
  if (!done.length) return null;
  const key = `closed|${site}`;
  const all = state.openRows.has(key);
  const toggle = () => {
    const openRows = new Set(state.openRows);
    if (!openRows.delete(key)) openRows.add(key);
    set({ openRows });
  };
  return h(
    "div.closed",
    null,
    h("h3", null, "Closed checks", h("span.count", null, String(done.length))),
    h("ul.checks", null, (all ? done : done.slice(0, CLOSED)).map((c) => checkRow(site, c, today, msg, "done"))),
    done.length > CLOSED ? h("button.link.more", { type: "button", "data-focus": key, "aria-expanded": String(all), onclick: toggle }, all ? "Show fewer" : `Show all ${done.length}`) : null,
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
    audit ? h("p.reason", null, h("strong", null, "SEO audit due"), h("span", null, `Planned for ${short(audit)}, ${lateness(audit, today)}.`), isAuditing(site) ? null : auditButton(site, "link")) : null,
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
  const checks = (seo?.checks ?? []).filter((c) => !c.done).sort(byDate);
  const auditing = isAuditing(site);
  const msg = h("output.form-msg.err", { "aria-live": "polite" });
  const facts = seo
    ? h(
        "dl.facts",
        null,
        fact("Last audit", seo.lastAudit ? short(seo.lastAudit) : "None"),
        seo.nextAudit && seo.nextAudit <= today
          ? fact("Next audit", `${short(seo.nextAudit)}, ${lateness(seo.nextAudit, today)}`, "late")
          : fact("Next audit", seo.nextAudit ? short(seo.nextAudit) : "None"),
        state.results?.newest ? fact("Search Console data", `Up to ${short(state.results.newest)}`) : null,
      )
    : h("p.quiet", null, "No audits or checks recorded for this project.");
  return h(
    "section.seo",
    null,
    h("div.panel-top", null, facts, auditing ? null : auditButton(site, "ghost small")),
    auditing ? auditForm(site, seo, today) : null,
    checks.length ? h("ul.checks", null, checks.map((c) => checkRow(site, c, today, msg))) : seo ? h("p.quiet", null, "No open checks.") : null,
    state.resultsError ? h("p.form-msg.err", null, `Check results are missing. ${state.resultsError}`) : null,
    msg,
    closedChecks(site, seo, today, msg),
  );
}

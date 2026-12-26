// The Shiplog of one project: its entries, and the forms that add, edit,
// merge and delete them.
import { api } from "./api";
import { draftNote, dropDraft, keepDraft, restore } from "./drafts";
import { focusFirst, h, icon } from "./dom";
import { addDays, short, weekSpan } from "./format";
import { saved } from "./data";
import { prose } from "./prose";
import { set, state } from "./store";
import type { ChangeResult, Counts, EntryDoc, EntryValues, Snapshot, Track, WorkType } from "./types";
import { counted, countsOf, kinds, lamp, offered, total } from "./kinds";

/** Count chips: a drawn square in the kind's colour plus the number. */
export function chips(c: Counts, planned = false): HTMLElement {
  return h(
    "span.chips",
    null,
    ...counted(c).map(({ kind, n }) =>
      h("span.chip", { class: planned ? "plan" : "", style: lamp(kind), title: kind.name }, h("i", { "aria-hidden": "true" }), String(n), h("span.sr", null, ` ${kind.name}`)),
    ),
  );
}

export interface LogLine {
  id: string;
  date: string;
  counts: Counts;
  note: string;
  source: string;
  planned: boolean;
  history: boolean;
  extra: string | null;
}

export function toLine(id: string, e: EntryDoc, today: string): LogLine {
  return {
    id,
    date: e.date,
    counts: countsOf(e),
    note: e.note ?? "",
    source: e.source ?? "",
    planned: e.date > today,
    history: false,
    extra: e.kind === "release" && e.version ? `Release ${e.version}` : null,
  };
}

/** Newest first. */
export function lines(snap: Snapshot, site: string): LogLine[] {
  const out = Object.entries(snap.entries)
    .filter(([, e]) => e.site === site)
    .map(([id, e]) => toLine(id, e, snap.map.today));
  for (const [monday, w] of Object.entries(snap.history[site]?.weeks ?? {})) {
    out.push({
      id: `history-${monday}`,
      date: monday,
      counts: countsOf(w),
      note: `Week of ${weekSpan(monday)}`,
      source: "imported history",
      planned: false,
      history: true,
      extra: null,
    });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

// ---------- Forms ----------

/** Every type with a number, so that forms compare like with like. */
const withZeros = (c: Counts): Record<string, number> => Object.fromEntries(kinds().map((k) => [k.id, c[k.id] ?? 0]));

/** Steppers, date and note, shared by the forms that add and edit entries. */
function fields(start: EntryValues) {
  const counts = withZeros(countsOf(start));
  const stepper = ({ id: k, name, color }: WorkType) => {
    const max = Math.max(20, counts[k]);
    const val = h("span.val", { "aria-live": "polite" });
    const show = () => {
      val.textContent = String(counts[k]);
      wrap.dataset.on = counts[k] > 0 ? "1" : "";
    };
    const change = (d: number) => {
      counts[k] = Math.max(0, Math.min(max, counts[k] + d));
      show();
      // Counts for the draft like typing does.
      wrap.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const wrap = h(
      "div.stepper",
      { role: "group", "aria-label": name, "data-kind": k, style: lamp({ color }) },
      h("span.k", null, h("i", { "aria-hidden": "true" }), name),
      h("button.step-btn", { type: "button", "aria-label": `One less ${name.toLowerCase()}`, onclick: () => change(-1) }, icon("minus")),
      val,
      h("button.step-btn", { type: "button", "aria-label": `One more ${name.toLowerCase()}`, onclick: () => change(1) }, icon("plus")),
    );
    show();
    return wrap;
  };
  const date = h("input", { type: "date", value: start.date, required: true }) as HTMLInputElement;
  const note = h("textarea", { rows: (start.note?.length ?? 0) > 150 ? 7 : 3, placeholder: "What was done, and where" }) as HTMLTextAreaElement;
  note.value = start.note ?? "";
  const dateHint = h("small", { "aria-live": "polite" }, "A future date makes it a scheduled publication.");
  return {
    date,
    note,
    dateHint,
    values: (): EntryValues => ({ date: date.value, note: note.value.trim() || null, ...counts }),
    body: [
      h("div.steppers", null, offered(counts).map(stepper)),
      h("label.field", null, h("span", null, "Date"), date, dateHint),
      h("label.field", null, h("span", null, "Note"), note),
    ],
  };
}

/** Runs a write once: blocks the button, and shows what went wrong. */
export function runner(button: HTMLButtonElement, out: HTMLElement) {
  return async (work: () => Promise<void>) => {
    const label = button.textContent;
    out.textContent = "";
    button.disabled = true;
    button.textContent = "Saving…";
    try {
      await work();
    } catch (err) {
      out.textContent = String(err);
      button.disabled = false;
      button.textContent = label;
    }
  };
}

const isEmpty = (v: EntryValues) => total(countsOf(v)) === 0 && !v.note;
const EMPTY = "Add at least one count or a note.";

const draftOfLog = (site: string) => `log|${site}`;

/** The form after "Log work", back to that button when it closes. */
const focusLog = (site: string) => focusFirst(state.project ? "log" : `log|${site}`, `proj|${site}`);

export function closeLogForm() {
  const site = state.logFor;
  set({ logFor: null });
  if (site) focusLog(site);
}

export function logForm(t: Track, today: string): HTMLElement {
  const key = draftOfLog(t.id);
  const start: EntryValues = { date: today, note: null, ...withZeros({}) };
  // Nothing on disk to clash with: a new day only moves the default date.
  const draft = { ...restore(key, start), conflict: false };
  const f = fields(draft.values);
  const out = h("output.form-msg.err", { "aria-live": "polite" });
  const save = h("button.primary", { type: "submit" }, "Save entry");
  const run = runner(save, out);
  const form = h(
    "form.log",
    {
      onsubmit: (e: Event) => {
        e.preventDefault();
        const v = f.values();
        if (isEmpty(v)) return void (out.textContent = EMPTY);
        void run(async () => {
          const res = await api.log({ site: t.id, ...v });
          dropDraft(key);
          set({ logFor: null });
          await saved(v.date > today ? `Scheduled for ${short(v.date)}: ${t.name}` : res.created ? `Work logged for ${t.name}` : `Added to the entry of ${short(v.date)} for ${t.name}`, [res.file]);
          focusLog(t.id);
        });
      },
    },
    draftNote(key, draft, () => logForm(t, today)),
    ...f.body,
    h("div.form-actions", null, save, h("button.ghost", { type: "button", onclick: () => (dropDraft(key), closeLogForm()) }, "Cancel"), out),
    h("p.quiet.small", null, "One entry per project per day: if one exists for this date, the counts are added to it."),
  );
  keepDraft(form, key, start, f.values);
  queueMicrotask(() => f.note.focus());
  return form;
}

/** Names both the entry's Edit button and its draft. */
const focusKey = (id: string) => `entry|${id}`;

/** Closes the edit form and returns the focus to the entry's Edit button. */
export function closeEntryForm() {
  const id = state.editing;
  set({ editing: null });
  if (id) focusFirst(focusKey(id));
}

function changed(res: ChangeResult): Promise<void> {
  const toast = res.removed.length ? `Merged ${res.removed.length + 1} entries into one` : "Entry saved";
  return saved(toast, [res.file, ...res.removed]);
}

const idOf = (file: string) => file.replace(/^entries[\\/]/, "").replace(/\.json$/, "");

export function editForm(l: LogLine): HTMLElement {
  const seen: EntryValues = { date: l.date, note: l.note || null, ...l.counts };
  const key = focusKey(l.id);
  // As the form gives them back, so that only real changes count as a draft.
  const start: EntryValues = { date: l.date, note: l.note.trim() || null, ...withZeros(l.counts) };
  const draft = restore(key, start);
  const f = fields(draft.values);
  const hint = f.dateHint.textContent;
  const out = h("output.form-msg.err", { "aria-live": "polite" });
  const save = h("button.primary", { type: "submit" }, "Save changes");
  const run = runner(save, out);

  const site = state.snap?.entries[l.id]?.site;
  const taken = () => f.date.value !== l.date && Object.entries(state.snap?.entries ?? {}).some(([id, e]) => id !== l.id && e.site === site && e.date === f.date.value);
  const checkDate = () => {
    const merge = taken();
    save.textContent = merge ? "Save and merge" : "Save changes";
    f.dateHint.textContent = merge ? `There is already an entry on ${short(f.date.value)}. Saving adds this one to it.` : hint;
    f.dateHint.classList.toggle("notice", merge);
  };
  f.date.addEventListener("input", checkDate);
  checkDate();

  const actions = h("div.form-actions");
  const normal = [
    save,
    h("button.ghost", { type: "button", onclick: () => (dropDraft(key), closeEntryForm()) }, "Cancel"),
    h("button.ghost.end", { type: "button", onclick: () => confirmDelete() }, "Delete"),
  ];
  const confirmDelete = () => {
    const keep = h("button.ghost", { type: "button", onclick: () => (actions.replaceChildren(...normal), normal[2].focus()) }, "Keep it");
    const del = h("button.primary", { type: "button" }, "Delete entry");
    const runDelete = runner(del, out);
    del.addEventListener("click", () =>
      void runDelete(async () => {
        const file = await api.deleteEntry(l.id, seen);
        dropDraft(key);
        const near = neighbours(del);
        set({ editing: null });
        await saved(`Entry of ${short(l.date)} deleted`, [file]);
        focusFirst(...near, "shiplog");
      }),
    );
    out.textContent = "";
    actions.replaceChildren(h("span.confirm", null, `Delete the entry of ${short(l.date)}?`), del, keep);
    keep.focus();
  };
  actions.append(...normal);

  queueMicrotask(() => f.date.focus());
  const form = h(
    "form.log",
    {
      onsubmit: (e: Event) => {
        e.preventDefault();
        const v = f.values();
        if (isEmpty(v)) return void (out.textContent = EMPTY);
        void run(async () => {
          const res = await api.editEntry(l.id, seen, v, taken());
          dropDraft(key);
          set({ editing: null });
          await changed(res);
          focusFirst(focusKey(idOf(res.file)));
        });
      },
    },
    draftNote(key, draft, () => editForm(l)),
    ...f.body,
    actions,
    out,
  );
  keepDraft(form, key, start, f.values);
  return form;
}

/** Edit buttons next to `at`, the one below first. */
function neighbours(at: HTMLElement): string[] {
  const all = [...(at.closest("main")?.querySelectorAll<HTMLElement>('[data-focus^="entry|"]') ?? [])];
  const below = all.find((b) => at.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  const above = all.filter((b) => at.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_PRECEDING).at(-1);
  return [below, above].flatMap((b) => b?.dataset.focus ?? []);
}

// ---------- List ----------

function mergeRow(t: Track, date: string, n: number): HTMLElement {
  const out = h("output.form-msg.err", { "aria-live": "polite" });
  const button = h("button.ghost.small", { type: "button" }, "Merge into one");
  const run = runner(button, out);
  button.addEventListener("click", () =>
    void run(async () => {
      const res = await api.mergeDay(t.id, date);
      await changed(res);
      focusFirst(focusKey(idOf(res.file)));
    }),
  );
  return h("li.same-day", null, h("span", null, `${n} entries on ${short(date)}`), button, out);
}

function row(l: LogLine, pickedMonday: string | null | undefined): HTMLElement {
  if (state.editing === l.id) return h("li.entry-edit", null, editForm(l));
  const picked = pickedMonday ? l.date >= pickedMonday && l.date <= addDays(pickedMonday, 6) : false;
  return h(
    "li.entry",
    { class: [l.planned ? "planned" : "", l.history ? "hist" : "", picked ? "picked" : ""].join(" ") },
    h("span.day", null, short(l.date)),
    chips(l.counts, l.planned),
    h("span.what", null, l.extra ? h("strong", null, `${l.extra}. `) : null, l.note ? prose(`entry|${l.id}`, l.note, 320) : h("span.quiet", null, "No note")),
    h(
      "span.src",
      null,
      l.planned ? null : l.source,
      l.history
        ? null
        : h("button.link", { type: "button", "aria-label": `Edit the entry of ${short(l.date)}`, "data-focus": focusKey(l.id), onclick: () => set({ editing: l.id }) }, "Edit"),
    ),
  );
}

/** Rows for `list`, with an offer to merge above entries that share a day. */
function rowsOf(t: Track, list: LogLine[], picked: string | null | undefined): HTMLElement[] {
  return list.flatMap((l, i) => {
    const same = l.history ? [] : list.filter((x) => !x.history && x.date === l.date);
    return same.length > 1 && list.indexOf(same[0]) === i ? [mergeRow(t, l.date, same.length), row(l, picked)] : [row(l, picked)];
  });
}

const pickedWeek = (snap: Snapshot) => (state.selectedCol !== null ? snap.map.weeks[state.selectedCol]?.monday : null);

export function shiplogSection(snap: Snapshot, t: Track): HTMLElement {
  const past = lines(snap, t.id).filter((l) => !l.planned);
  return h(
    "section.log-list",
    { "aria-labelledby": "log-h" },
    h("h2#log-h", { tabindex: "-1", "data-focus": "shiplog" }, "Shiplog", h("span.count", null, String(past.length))),
    past.length
      ? h("ol.entries", null, rowsOf(t, past, pickedWeek(snap)))
      : h("p.quiet", null, "No work logged yet. Use “Log work”, or let an agent log it."),
  );
}

const NEAREST = 6;
let allPlanned = false;

/** Coming publications, nearest first. */
export function scheduledSection(snap: Snapshot, t: Track): HTMLElement {
  const planned = lines(snap, t.id)
    .filter((l) => l.planned)
    .reverse();
  const picked = pickedWeek(snap);
  const all = allPlanned || planned.slice(NEAREST).some((l) => l.id === state.editing || (picked && l.date >= picked && l.date <= addDays(picked, 6)));
  const shown = all ? planned : planned.slice(0, NEAREST);
  const showAll = () => {
    allPlanned = true;
    set({ selectedCol: state.selectedCol });
    // The button is gone, so go on to the first entry it revealed.
    focusFirst(focusKey(planned[NEAREST].id));
  };
  return h(
    "section.scheduled",
    { "aria-labelledby": "sched-h" },
    h("h2#sched-h", null, "Scheduled", h("span.count", null, String(planned.length))),
    planned.length ? h("ol.entries", null, rowsOf(t, shown, picked)) : h("p.quiet", null, "Nothing scheduled. Log work with a future date to plan a publication."),
    planned.length > shown.length
      ? h("button.link.more", { type: "button", "data-focus": "all-planned", onclick: showAll }, `Show all ${planned.length}`)
      : null,
  );
}

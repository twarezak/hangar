// The Shiplog of one project: its entries, and the forms that add, edit,
// merge and delete them.
import { api } from "./api";
import { focusIn, h, icon } from "./dom";
import { addDays, short, total, weekSpan } from "./format";
import { saved } from "./main";
import { set, state } from "./store";
import type { ChangeResult, Counts, EntryDoc, EntryValues, Kind, Snapshot, Track } from "./types";
import { KIND_LABEL, KINDS } from "./types";

/** Count chips: a drawn square in the kind's colour plus the number. */
export function chips(c: Counts, planned = false): HTMLElement {
  return h(
    "span.chips",
    null,
    ...KINDS.filter((k) => (c[k] ?? 0) > 0).map((k) =>
      h(`span.chip.${k}`, { class: planned ? "plan" : "", title: KIND_LABEL[k] }, h("i", { "aria-hidden": "true" }), String(c[k]), h("span.sr", null, ` ${KIND_LABEL[k]}`)),
    ),
  );
}

interface LogLine {
  id: string;
  date: string;
  counts: Counts;
  note: string;
  source: string;
  planned: boolean;
  history: boolean;
  extra: string | null;
}

function lines(snap: Snapshot, t: Track): LogLine[] {
  const today = snap.map.today;
  const out: LogLine[] = Object.entries(snap.entries)
    .filter(([, e]) => e.site === t.id)
    .map(([id, e]: [string, EntryDoc]) => ({
      id,
      date: e.date,
      counts: { new: e.new, fix: e.fix, tech: e.tech, sponsored: e.sponsored },
      note: e.note ?? "",
      source: e.source ?? "",
      planned: e.date > today,
      history: false,
      extra: e.kind === "release" && e.version ? `Release ${e.version}` : null,
    }));
  for (const [monday, w] of Object.entries(snap.history[t.id]?.weeks ?? {})) {
    out.push({
      id: `history-${monday}`,
      date: monday,
      counts: { new: w.new, fix: w.fix, tech: w.tech, sponsored: w.sponsored },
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

/** Steppers, date and note, shared by the forms that add and edit entries. */
function fields(start: EntryValues) {
  const counts: Record<Kind, number> = { new: start.new ?? 0, fix: start.fix ?? 0, tech: start.tech ?? 0, sponsored: start.sponsored ?? 0 };
  const stepper = (k: Kind) => {
    const max = Math.max(20, counts[k]);
    const val = h("span.val", { "aria-live": "polite" });
    const show = () => {
      val.textContent = String(counts[k]);
      wrap.dataset.on = counts[k] > 0 ? "1" : "";
    };
    const change = (d: number) => {
      counts[k] = Math.max(0, Math.min(max, counts[k] + d));
      show();
    };
    const wrap = h(
      `div.stepper.${k}`,
      { role: "group", "aria-label": KIND_LABEL[k] },
      h("span.k", null, h("i", { "aria-hidden": "true" }), KIND_LABEL[k]),
      h("button.step-btn", { type: "button", "aria-label": `One less ${KIND_LABEL[k].toLowerCase()}`, onclick: () => change(-1) }, icon("minus")),
      val,
      h("button.step-btn", { type: "button", "aria-label": `One more ${KIND_LABEL[k].toLowerCase()}`, onclick: () => change(1) }, icon("plus")),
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
      h("div.steppers", null, KINDS.map(stepper)),
      h("label.field", null, h("span", null, "Date"), date, dateHint),
      h("label.field", null, h("span", null, "Note"), note),
    ],
  };
}

/** Runs a write once: blocks the button, and shows what went wrong. */
function runner(button: HTMLButtonElement, out: HTMLElement) {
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

const isEmpty = (v: EntryValues) => total(v) === 0 && !v.note;
const EMPTY = "Add at least one count or a note.";

export function logForm(t: Track, today: string): HTMLElement {
  const f = fields({ date: today, note: null });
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
          set({ logFor: null });
          await saved(`${res.created ? "Created" : "Updated"} ${res.file}`, [res.file]);
        });
      },
    },
    ...f.body,
    h("div.form-actions", null, save, h("button.ghost", { type: "button", onclick: () => set({ logFor: null }) }, "Cancel"), out),
    h("p.quiet.small", null, "One entry per project per day: if one exists for this date, the counts are added to it."),
  );
  queueMicrotask(() => f.note.focus());
  return form;
}

const focusKey = (id: string) => `entry|${id}`;

/** Closes the edit form and returns the focus to the entry's Edit button. */
export function closeEntryForm() {
  const id = state.editing;
  set({ editing: null });
  if (id) focusIn(document, focusKey(id));
}

function changed(res: ChangeResult): Promise<void> {
  const toast = res.removed.length ? `Merged ${res.removed.length + 1} entries into ${res.file}` : `Updated ${res.file}`;
  return saved(toast, [res.file, ...res.removed]);
}

const idOf = (file: string) => file.replace(/^entries[\\/]/, "").replace(/\.json$/, "");

function editForm(l: LogLine): HTMLElement {
  const seen: EntryValues = { date: l.date, note: l.note || null, ...l.counts };
  const f = fields(seen);
  const hint = f.dateHint.textContent;
  const out = h("output.form-msg.err", { "aria-live": "polite" });
  const save = h("button.primary", { type: "submit" }, "Save changes");
  const run = runner(save, out);

  const site = state.snap?.entries[l.id]?.site;
  const taken = () => f.date.value !== l.date && Object.entries(state.snap?.entries ?? {}).some(([id, e]) => id !== l.id && e.site === site && e.date === f.date.value);
  f.date.addEventListener("input", () => {
    const merge = taken();
    save.textContent = merge ? "Save and merge" : "Save changes";
    f.dateHint.textContent = merge ? `There is already an entry on ${short(f.date.value)}. Saving adds this one to it.` : hint;
    f.dateHint.classList.toggle("notice", merge);
  });

  const actions = h("div.form-actions");
  const normal = [
    save,
    h("button.ghost", { type: "button", onclick: closeEntryForm }, "Cancel"),
    h("button.ghost.end", { type: "button", onclick: () => confirmDelete() }, "Delete"),
  ];
  const confirmDelete = () => {
    const keep = h("button.ghost", { type: "button", onclick: () => (actions.replaceChildren(...normal), normal[2].focus()) }, "Keep it");
    const del = h("button.primary", { type: "button" }, "Delete entry");
    const runDelete = runner(del, out);
    del.addEventListener("click", () =>
      void runDelete(async () => {
        const file = await api.deleteEntry(l.id, seen);
        set({ editing: null });
        await saved(`Deleted ${file}`, [file]);
        focusIn(document, "shiplog");
      }),
    );
    out.textContent = "";
    actions.replaceChildren(h("span.confirm", null, `Delete the entry of ${short(l.date)}?`), del, keep);
    keep.focus();
  };
  actions.append(...normal);

  queueMicrotask(() => f.date.focus());
  return h(
    "form.log",
    {
      onsubmit: (e: Event) => {
        e.preventDefault();
        const v = f.values();
        if (isEmpty(v)) return void (out.textContent = EMPTY);
        void run(async () => {
          const res = await api.editEntry(l.id, seen, v, taken());
          set({ editing: null });
          await changed(res);
          focusIn(document, focusKey(idOf(res.file)));
        });
      },
    },
    ...f.body,
    actions,
    out,
  );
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
      focusIn(document, focusKey(idOf(res.file)));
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
    h("span.day", null, l.history ? `W ${short(l.date)}` : short(l.date)),
    chips(l.counts, l.planned),
    h("span.what", null, l.extra ? h("strong", null, `${l.extra}. `) : null, l.note || h("span.quiet", null, "No note")),
    h(
      "span.src",
      null,
      l.planned ? "scheduled" : l.source,
      l.history
        ? null
        : h("button.edit", { type: "button", "aria-label": `Edit the entry of ${short(l.date)}`, "data-focus": focusKey(l.id), onclick: () => set({ editing: l.id }) }, "Edit"),
    ),
  );
}

export function shiplogSection(snap: Snapshot, t: Track): HTMLElement {
  const all = lines(snap, t);
  const pickedMonday = state.selectedCol !== null ? snap.map.weeks[state.selectedCol]?.monday : null;
  const sameDay = (l: LogLine) => (l.history ? 1 : all.filter((x) => !x.history && x.date === l.date).length);
  const rows = all.flatMap((l, i) => {
    const n = sameDay(l);
    const first = all.findIndex((x) => !x.history && x.date === l.date) === i;
    return n > 1 && first ? [mergeRow(t, l.date, n), row(l, pickedMonday)] : [row(l, pickedMonday)];
  });
  return h(
    "div.log-list",
    null,
    h("h3.sub-h", { tabindex: "-1", "data-focus": "shiplog" }, "Shiplog", h("span.count", null, String(all.length))),
    all.length
      ? h("ol.entries", null, rows)
      : h("p.quiet", null, "No entries yet. Log the first piece of work with “Log work”, or run hangar log in a terminal."),
  );
}

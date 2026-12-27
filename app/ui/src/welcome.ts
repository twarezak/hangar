// The welcome screen: the last 52 weeks of work as a dial around the name, with
// today at the top. The first start shows the same dial with a sample year.
import { api } from "./api";
import { chooseFolder } from "./data";
import { focusLost, h, icon } from "./dom";
import { addDays, monday, month, weekSpan } from "./format";
import { counted, countsOf, dominant, kinds, total } from "./kinds";
import { set, state } from "./store";
import { nextItems } from "./traffic";
import type { View } from "./store";
import type { Counts, Snapshot } from "./types";

const WEEKS = 52;
/** How many pads a week can stack, and their place on the dial. */
const RINGS = 9;
const INNER = 246;
const PITCH = 20;
const PAD = 16;
const OUTER = INNER + RINGS * PITCH;
/** Room outside the pads for the head of the hand. */
const EDGE = 22;

interface WeekSum {
  monday: string;
  counts: Counts;
  units: number;
}

/** What was done in each of the last 52 weeks, this one last. */
function year(snap: Snapshot): WeekSum[] {
  const first = addDays(monday(snap.map.today), -(WEEKS - 1) * 7);
  const weeks = Array.from({ length: WEEKS }, (_, i): WeekSum => ({ monday: addDays(first, i * 7), counts: {}, units: 0 }));
  const at = new Map(weeks.map((w) => [w.monday, w]));
  const add = (date: string, doc: Record<string, unknown>) => {
    const w = date <= snap.map.today ? at.get(monday(date)) : undefined;
    if (w) for (const { kind, n } of counted(countsOf(doc))) w.counts[kind.id] = (w.counts[kind.id] ?? 0) + n;
  };
  for (const e of Object.values(snap.entries)) if (snap.sites[e.site]) add(e.date, e);
  for (const [site, x] of Object.entries(snap.history)) if (snap.sites[site]) for (const [day, w] of Object.entries(x.weeks)) add(day, w);
  for (const w of weeks) w.units = total(w.counts);
  return weeks;
}

/** The colours of a week's pads from the centre out, in the shares of its work. */
function stack(w: WeekSum, most: number): string[] {
  if (!w.units) return [];
  // Logarithmic: a week with 200 things must not flatten the ones with 10.
  const height = Math.max(1, Math.round((RINGS * Math.log1p(w.units)) / Math.log1p(most)));
  const parts = counted(w.counts);
  return Array.from({ length: height }, (_, i) => {
    let left = ((i + 0.5) / height) * w.units;
    return (parts.find((p) => (left -= p.n) <= 0) ?? parts[parts.length - 1]).kind.color;
  });
}

const SVG = "http://www.w3.org/2000/svg";
function s(tag: string, attrs: Record<string, string | number>, ...children: (Node | string)[]): SVGElement {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
}

/** The outline of a week's column, `grow` outside its pads. */
function wedgePath(grow: number): string {
  const half = Math.tan(Math.PI / WEEKS);
  const [low, high] = [INNER - grow, OUTER - (PITCH - PAD) + grow];
  return `M${-low * half} ${-low}L${-high * half} ${-high}H${high * half}L${low * half} ${-low}Z`;
}

const angle = (week: number) => ((week + 1) * 360) / WEEKS;

/** The hand's turn: how long it takes, and its easing, as in the `sweep` animation. */
const TURN = 1500;
const EASE = [0.45, 0, 0.25, 1];

/** When the easing hand passes a week, so that the week lights up right then. */
function passes(week: number): number {
  const bezier = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let low = 0;
  let high = 1;
  for (let n = 0; n < 20; n++) {
    const t = (low + high) / 2;
    if (bezier(EASE[1], EASE[3], t) < (week + 1) / WEEKS) low = t;
    else high = t;
  }
  return Math.round(TURN * bezier(EASE[0], EASE[2], low));
}

function dial(columns: string[][], mondays: string[] | null, onWeek: ((i: number | null) => void) | null): SVGElement {
  const edge = OUTER + EDGE;
  const sheen = s("defs", {}, s("linearGradient", { id: "pad-sheen", x1: 0, y1: 0, x2: 0, y2: 1 }, s("stop", { offset: 0, "stop-color": "#fff", "stop-opacity": 0.22 }), s("stop", { offset: 0.55, "stop-color": "#fff", "stop-opacity": 0 })));
  const weeks = columns.map((colors, i) => {
    const pads = Array.from({ length: RINGS }, (_, ring) => {
      const r = INNER + ring * PITCH;
      const w = (2 * Math.PI * r) / WEEKS - 4;
      const box = { x: -w / 2, y: -r - PAD, width: w, height: PAD, rx: 3 };
      const lamp = colors[ring];
      return lamp ? [s("rect", { ...box, class: "lit", style: `--k: var(--lamp-${lamp})` }), s("rect", { ...box, class: "sheen", fill: "url(#pad-sheen)" })] : [s("rect", box)];
    }).flat();
    // The bevel of a recessed key, one line above and one below each pad.
    const lines = (y: number) => Array.from({ length: RINGS }, (_, ring) => `M${-((Math.PI * (INNER + ring * PITCH)) / WEEKS - 4)} ${-INNER - ring * PITCH - PAD + y}h${2 * ((Math.PI * (INNER + ring * PITCH)) / WEEKS - 4)}`).join("");
    // The whole wedge answers to the pointer, not only its pads.
    const wedge = s("path", { d: wedgePath(0), class: "wedge" });
    const g = s("g", { transform: `rotate(${angle(i).toFixed(3)})`, class: "week", "data-week": i, style: `--at: ${passes(i)}ms` }, ...pads, s("path", { d: lines(0.5), class: "hi" }), s("path", { d: lines(PAD - 0.5), class: "lo" }), wedge);
    if (onWeek) g.addEventListener("pointerenter", () => onWeek(i));
    return g;
  });
  // A month is named at the week that holds its first Thursday, as in the map.
  const names = (mondays ?? []).flatMap((m, i, all) => {
    const thursday = addDays(m, 3);
    const name = month(thursday);
    if (i === 0 ? Number(thursday.slice(8)) > 7 : month(addDays(all[i - 1], 3)) === name) return [];
    const a = angle(i);
    // The lower half is turned round, so that no month stands on its head.
    const low = a > 95 && a < 265;
    return [s("text", { transform: `rotate(${a.toFixed(3)}) translate(0 ${-INNER + 22})${low ? " rotate(180)" : ""}`, "text-anchor": "middle", "dominant-baseline": "middle" }, name)];
  });
  const hand = s("g", { class: "hand" }, s("path", { d: `M0 ${-INNER + 34}V${-OUTER - 6}`, class: "needle" }), s("path", { d: `M-9 ${-OUTER - 16}h18l-9 14z` }));
  const svg = s("svg", { viewBox: `${-edge} ${-edge} ${edge * 2} ${edge * 2}`, class: "dial", "aria-hidden": "true" }, sheen, ...weeks, ...names, s("path", { class: "mark", d: wedgePath(3) }), hand);
  if (onWeek) svg.addEventListener("pointerleave", () => onWeek(null));
  return svg;
}

const count = (n: number) => n.toLocaleString("en");
const things = (n: number) => `${count(n)} ${n === 1 ? "thing" : "things"}`;

/** One more line about the year. Each visit says the next one. */
function facts(snap: Snapshot, weeks: WeekSum[]): string[] {
  const all: Counts = {};
  for (const w of weeks) for (const { kind, n } of counted(w.counts)) all[kind.id] = (all[kind.id] ?? 0) + n;
  const fresh = kinds().reduce((sum, k) => sum + (k.cadence ? (all[k.id] ?? 0) : 0), 0);
  const since = weeks[0].monday;
  const isNew = (doc: Record<string, unknown>) => kinds().some((k) => k.cadence && Number(doc[k.id]) > 0);
  const projects = new Set([
    ...Object.values(snap.entries).flatMap((e) => (snap.sites[e.site] && e.date >= since && e.date <= snap.map.today && isNew(e) ? [e.site] : [])),
    ...Object.entries(snap.history).flatMap(([site, x]) => (snap.sites[site] && Object.entries(x.weeks).some(([day, w]) => day >= since && day <= snap.map.today && isNew(w)) ? [site] : [])),
  ]).size;
  const best = weeks.reduce((a, b) => (b.units > a.units ? b : a));
  // This week can still be empty without breaking a run.
  const run = weeks.slice(0, weeks[WEEKS - 1].units ? WEEKS : WEEKS - 1).reverse();
  const inRow = run.findIndex((w) => !w.units);
  const streak = inRow < 0 ? run.length : inRow;
  return [
    fresh ? `${count(fresh)} of them new, in ${projects} ${projects === 1 ? "project" : "projects"}.` : null,
    `The busiest week was ${weekSpan(best.monday)}.`,
    streak > 1 ? `${streak} weeks in a row with something done.` : null,
    snap.scheduled.length ? `${count(snap.scheduled.length)} more scheduled.` : null,
  ].filter((x) => x !== null);
}

let visits = 0;

function keys(snap: Snapshot): HTMLElement {
  const due = new Set(nextItems(snap).map((i) => i.site)).size;
  const list: [View, string, number | null][] = [
    ["projects", "Projects", snap.map.tracks.length],
    ["next", "Up next", due],
    ["schedule", "Schedule", snap.scheduled.length],
    ["map", "Map", null],
  ];
  return h(
    "nav.go",
    { "aria-label": "Views" },
    list.map(([view, label, n], i) => h("button.go-key", { type: "button", title: `${label} (⌘${i + 1})`, "data-focus": `go|${view}`, onclick: () => set({ view }) }, label, n === null ? null : h("span.count", null, count(n)))),
  );
}

/** `enter` plays the sweep; new data only redraws. */
export function renderWelcome(root: HTMLElement, enter: boolean) {
  const snap = state.snap;
  if (!snap) return;
  if (enter) visits += 1;
  const weeks = year(snap);
  const sum = weeks.reduce((n, w) => n + w.units, 0);
  const said = sum ? facts(snap, weeks) : [];
  const first = h("strong");
  const second = h("span");
  let read: number | null = null;
  const svg = dial(weeks.map((w) => stack(w, Math.max(...weeks.map((x) => x.units)))), weeks.map((w) => w.monday), say);

  /** The year, or the week that is pointed at. */
  function say(i: number | null) {
    const mark = svg.querySelector(".mark")!;
    mark.classList.toggle("on", i !== null);
    if (i !== null) mark.setAttribute("transform", `rotate(${angle(i).toFixed(3)})`);
    read = i;
    if (i === null) {
      first.textContent = sum ? `${things(sum)} done in a year.` : "A year with nothing logged yet.";
      second.textContent = sum ? said[(visits - 1) % said.length] : "Log some work and it lights up here.";
      return;
    }
    const w = weeks[i];
    const main = dominant(w.counts);
    first.textContent = i === WEEKS - 1 ? "This week" : weekSpan(w.monday);
    second.textContent = !w.units ? "Nothing logged." : `${things(w.units)} done${main && counted(w.counts).length > 1 ? `, mostly ${main.name.toLowerCase()}` : main ? `, ${main.name.toLowerCase()}` : ""}.`;
  }
  say(null);

  root.onkeydown = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Escape" && read !== null) {
      // Back from one week to the year.
      say(null);
      e.stopPropagation();
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") say(((read ?? (e.key === "ArrowLeft" ? 0 : WEEKS - 1)) + (e.key === "ArrowLeft" ? -1 : 1) + WEEKS) % WEEKS);
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const all = [...root.querySelectorAll<HTMLElement>(".go-key")];
      const at = all.indexOf(document.activeElement as HTMLElement);
      all[Math.max(0, Math.min(all.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
    } else return;
    e.preventDefault();
  };
  show(root, svg, enter, [h("p.year", { "aria-live": "polite" }, first, second)], keys(snap));
  // So that the arrows work at once, also when the app opens here.
  root.tabIndex = -1;
  if (enter) queueMicrotask(() => focusLost() && root.focus());
}

/** Makes the dial as large as fits beside the block in the corner. */
function fit(hello: HTMLElement, corner: HTMLElement) {
  const [w, tall] = [hello.clientWidth, hello.clientHeight];
  if (!w || !tall) return;
  const x = corner.offsetLeft + corner.offsetWidth + 16;
  const dy = Math.max(0, corner.offsetTop - 16 - tall / 2);
  let size = Math.min(w, tall);
  let cx = w / 2;
  for (; size > 320; size -= 4) {
    const r = ((size / 2) * OUTER) / (OUTER + EDGE);
    cx = Math.max(w / 2, dy < r ? x + Math.sqrt(r * r - dy * dy) : 0);
    if (cx + r <= w - 8) break;
  }
  hello.style.setProperty("--d", `${size}px`);
  hello.style.setProperty("--x", `${cx}px`);
}

const resized = new ResizeObserver((entries) => {
  for (const { target } of entries) fit(target as HTMLElement, target.lastElementChild as HTMLElement);
});

function show(root: HTMLElement, svg: SVGElement, enter: boolean, inside: HTMLElement[], corner: HTMLElement) {
  const hello = h("div.hello", { class: enter ? "enter" : "" }, svg as unknown as HTMLElement, h("div.hub", null, h("h1", null, "Hangar"), ...inside), corner);
  root.replaceChildren(hello);
  resized.disconnect();
  resized.observe(hello);
  fit(hello, corner);
}

/** A made-up year for the first start: quiet, busier, a holiday, and a good autumn. */
const SAMPLE = "3422543134345223455412100233443254345434556567687898".split("").map(Number);

/** No data folder yet. */
export function renderFirstRun(root: HTMLElement, error: string | null | undefined, enter: boolean) {
  const mix = ["amber", "amber", "amber", "green", "green", "green", "blue", "blue", "violet"];
  show(
    root,
    dial(SAMPLE.map((n) => Array.from({ length: n }, (_, i) => mix[Math.floor((i * mix.length) / Math.max(n, 4))])), null, null),
    enter,
    [h("p.year", null, h("strong", null, "All your projects,"), h("strong", null, "and when you worked on them."))],
    h(
      "div.begin",
      null,
      h("p", null, "Your projects are kept as plain files in a folder of your own, ideally a git repository. Hangar has no database and never commits for you."),
      h("p", null, "This is a sample year. Choose your folder to see yours."),
      error ? h("p.form-msg.err", { role: "alert" }, error) : null,
      h("button.primary", { type: "button", "data-focus": "choose-folder", onclick: () => void chooseFolder() }, icon("folder"), "Choose data folder…"),
      api.inTauri ? null : h("p.quiet.small", null, "Browser preview: start the app with npm run tauri dev to open real folders."),
    ),
  );
}

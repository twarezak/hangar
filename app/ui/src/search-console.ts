// The Search Console part of the settings: the key, which sites it can read, the
// download and the daily job. Everything here applies at once and belongs to this
// computer. The section redraws itself, because the settings form beside it stays
// as it is while someone fills it in.
import { api } from "./api";
import { readArchive } from "./data";
import { h, keepFocus } from "./dom";
import { iso, plural, relative, short } from "./format";
import { set } from "./store";
import type { FetchRun, SearchConsole, SiteAccess } from "./types";

const HELP = "https://github.com/twarezak/hangar/blob/main/docs/search-console.md";
const DEFAULT_TIME = "10:15";
const whole = new Intl.NumberFormat("en-GB");

let setup: SearchConsole | null = null;
let access: SiteAccess[] | null = null;
let accessError = "";
/** Downloading in this window; progress is null until Google says how much there is. */
let fetching = false;
let progress: [number, number] | null = null;
let error = "";
let root: HTMLElement | null = null;
let listening = false;

const redraw = () => root?.isConnected && keepFocus(root, () => root?.replaceChildren(...content()));

async function load() {
  try {
    setup = await api.searchConsole();
    fetching = setup.fetching;
  } catch (err) {
    error = String(err);
  }
  redraw();
}

async function checkAccess() {
  access = null;
  accessError = "";
  redraw();
  try {
    access = await api.searchConsoleAccess();
  } catch (err) {
    accessError = String(err);
  }
  redraw();
}

/** Runs a change and shows what went wrong with it here. */
async function change(work: () => Promise<unknown>) {
  error = "";
  try {
    await work();
  } catch (err) {
    error = String(err);
  }
  await load();
}

const chooseKey = () =>
  change(async () => {
    if (await api.chooseKey()) void checkAccess();
  });

async function download() {
  fetching = true;
  progress = null;
  error = "";
  redraw();
  await change(() => api.searchConsoleFetch());
  fetching = false;
  redraw();
  await readArchive();
}

const schedule = (time: string | null) =>
  change(async () => {
    await api.searchConsoleSchedule(time);
    set({ toast: time ? `Daily download set for ${time}` : "Daily download turned off" });
  });

const row = (name: string, ...rest: (HTMLElement | string | null)[]) => h("div.setting", null, h("span.setting-name", null, name), ...rest);
const link = (text: string, href: string) => h("a", { href, onclick: (e: Event) => (e.preventDefault(), void api.openUrl(href)) }, text);

function keyRow(s: SearchConsole): HTMLElement[] {
  const button = h("button.small", { type: "button", class: s.key ? "ghost" : "primary", "data-focus": "gsc-key", onclick: () => void chooseKey() }, s.key ? "Choose another key…" : "Choose the key…");
  const rows = [row("Google key", s.key ? h("code", null, s.key) : h("span", null, "None yet"), button)];
  if (!s.key) rows.push(h("p.hint", null, "Hangar reads Search Console with the key of a Google service account, a JSON file you download once. ", link("How to get one", HELP)));
  const email = s.email;
  if (email) {
    const copy = async () => {
      await navigator.clipboard.writeText(email);
      set({ toast: "Address copied" });
    };
    rows.push(row("Address of the key", h("code", null, email), h("button.ghost.small", { type: "button", "data-focus": "gsc-email", onclick: () => void copy() }, "Copy")));
  }
  return rows;
}

function accessRow(s: SearchConsole): HTMLElement[] {
  const again = h("button.ghost.small", { type: "button", "data-focus": "gsc-access", disabled: !access && !accessError, onclick: () => void checkAccess() }, "Check again");
  if (accessError) return [row("Websites", h("span.form-msg.err", null, accessError), again)];
  if (!access) return [row("Websites", h("span", null, "Checking what the key can read…"), again)];
  const left = access.filter((a) => a.access !== "ready");
  const ready = access.length - left.length;
  return [
    row("Websites", h("span", null, `${ready} of ${access.length} ready`), again),
    left.length
      ? h(
          "div.gsc-left",
          null,
          h("p.hint", null, `Without data. In Search Console open the property, then Settings and Users, and add ${s.email ?? "the address above"}.`),
          h("ul", null, left.map((a) => h("li", null, h("b", null, a.site), a.access === "denied" ? `The key cannot read ${a.property}` : "No property found with this domain, and none on the project's card"))),
        )
      : null,
  ].filter((x) => x !== null);
}

/** "today at 10:15, nothing new" */
function lastRun(run: FetchRun): string {
  const [day, time] = run.at.split(" ");
  const news = run.errors.length ? plural(run.errors.length, "error") : run.batches ? "new data saved" : "nothing new";
  return `${relative(day, iso(new Date(Date.now() - new Date().getTimezoneOffset() * 60_000)))} at ${time}, ${news}`;
}

function downloadRow(s: SearchConsole): HTMLElement[] {
  const has = s.newest ? `Data up to ${short(s.newest)}${s.megabytes ? `, ${whole.format(s.megabytes)} MB` : ""}. ` : "Nothing downloaded yet. ";
  const now = fetching ? (progress ? `Downloading, ${whole.format(progress[0])} of ${whole.format(progress[1])} parts.` : "Downloading…") : s.lastRun ? `Last download ${lastRun(s.lastRun)}.` : s.newest ? "" : "The first download goes back 16 months and can take several minutes.";
  const errors = fetching ? [] : (s.lastRun?.errors ?? []);
  return [
    row(
      "Download",
      h("span", { role: "status" }, has, now),
      fetching && progress ? h("progress", { value: progress[0], max: Math.max(1, progress[1]), "aria-label": "Download" }) : null,
      h("button.ghost.small", { type: "button", "data-focus": "gsc-fetch", disabled: fetching || !s.email, onclick: () => void download() }, "Download now"),
    ),
    errors.length ? h("ul.gsc-errors", null, errors.slice(0, 5).map((e) => h("li", null, e)), errors.length > 5 ? h("li", null, `And ${errors.length - 5} more`) : null) : null,
  ].filter((x) => x !== null);
}

function dailyRow(s: SearchConsole): HTMLElement[] {
  if (!s.schedule.supported) return [row("Every day", h("span", null, "Hangar can set this up only on macOS. Add ", h("code", null, "hangar gsc fetch"), " to cron or a systemd timer."))];
  const time = h("input", { type: "time", required: true, value: s.schedule.time ?? DEFAULT_TIME, "aria-label": "Time of the daily download", "data-focus": "gsc-time", disabled: !s.schedule.time, onchange: () => void (time.value && schedule(time.value)) }) as HTMLInputElement;
  const on = h("input", { type: "checkbox", checked: s.schedule.time !== null, "data-focus": "gsc-daily", disabled: !s.email && !s.schedule.time, onchange: () => void schedule(on.checked ? time.value || DEFAULT_TIME : null) }) as HTMLInputElement;
  return [row("Every day", h("label.gsc-daily", null, on, "Download at"), time), h("p.hint", null, "Also when Hangar is closed. Days missed are fetched the next time.")];
}

function content(): HTMLElement[] {
  const s = setup;
  return [
    h("h2#search-console", null, "Search Console"),
    h("p.hint", null, "Clicks from Google on every project, and answers to SEO checks. The key and the data stay on this computer, outside your data folder."),
    ...(s ? [...keyRow(s), ...(s.email ? accessRow(s) : []), ...(s.key || s.newest ? [...downloadRow(s), ...dailyRow(s)] : [])] : error ? [] : [h("p.quiet", null, "Reading…")]),
    error || s?.error ? h("p.form-msg.err", { role: "alert" }, error || s?.error || "") : null,
  ].filter((x) => x !== null);
}

export function searchConsoleSection(): HTMLElement {
  if (!listening) {
    listening = true;
    void api.onFetchProgress((done, total) => {
      progress = [done, total];
      redraw();
    });
  }
  error = "";
  root = h("section.gsc", { "aria-labelledby": "search-console" }, ...content());
  void load().then(() => (setup?.email && !access ? checkAccess() : undefined));
  return root;
}

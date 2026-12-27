export type Tier = "core" | "growth" | "new" | "maint" | "hold";
/** The palette's lamps, the only colours a work type can have. */
export const LAMPS = ["amber", "green", "blue", "violet", "teal", "pink", "lime", "brown"] as const;

/** A type of work, as settings.json defines it. */
export interface WorkType {
  /** The field with its count in entries. */
  id: string;
  name: string;
  color: (typeof LAMPS)[number];
  /** Counts as new content for the cadence. */
  cadence: boolean;
  hidden: boolean;
}

export interface Limits {
  quietWeeks: number;
  dueSoonDays: number;
  heavyRatio: number;
  heavyMinUnits: number;
  lightRatio: number;
}

export interface Settings {
  kinds: WorkType[];
  limits: Limits;
}

/** Counts by the id of a work type. */
export type Counts = Record<string, number | undefined>;

export interface Week {
  monday: string;
  isoYear: number;
  isoWeek: number;
  label: string;
  current: boolean;
  future: boolean;
}

export interface Cell {
  done: Counts;
  planned: Counts;
  entries: string[];
  history: boolean;
}

export type CadenceStatus = "paused" | "noCadence" | "never" | "overdue" | "dueSoon" | "planned" | "ok";
export type Balance = "heavy" | "even" | "light" | "none";

export interface Track {
  id: string;
  name: string;
  tier: Tier;
  cadence: number;
  kind: string;
  url: string | null;
  cells: Cell[];
  lastNew: string | null;
  nextPlannedNew: string | null;
  due: string | null;
  status: CadenceStatus;
  daysOver: number | null;
  units: number;
  share: number;
  expectedShare: number;
  balance: Balance;
  plannedCount: number;
}

export interface AttentionMap {
  today: string;
  weeks: Week[];
  tracks: Track[];
  totalUnits: number;
}

/** `fell` comes from the Search Console archive, the others from the core. */
export type Reason = "overdue" | "fell" | "seo" | "never" | "dueSoon" | "light";

export interface NextItem {
  site: string;
  name: string;
  tier: Tier;
  reason: Reason;
  detail: string;
  date: string | null;
  daysOver: number | null;
}

export interface Scheduled {
  id: string;
  site: string;
  date: string;
  counts: Counts;
  note: string | null;
}

export interface Problem {
  file: string;
  message: string;
  severity: "error" | "warning";
}

export interface EntryDoc {
  site: string;
  date: string;
  note?: string;
  source?: string;
  kind?: string;
  version?: string;
  links?: string[];
  [key: string]: unknown;
}

/** Checks have no id: date and text identify one within a project. */
export interface CheckRef {
  date: string;
  what: string;
}

export type CheckChange = { action: "done" } | { action: "reopen" } | { action: "move"; to: string };

export type SeoForm = { kind: "audit"; site: string } | { kind: "move"; site: string; check: CheckRef };

export interface SeoDoc {
  site: string;
  lastAudit?: string | null;
  nextAudit?: string | null;
  auditDoc?: string | null;
  checks?: (CheckRef & { done?: boolean; doneAt?: string; source?: string })[];
  [key: string]: unknown;
}

/** Ideas have no id: the text identifies an open one within a project. */
export interface IdeaDoc {
  text: string;
  addedAt?: string | null;
  done?: boolean;
  doneAt?: string | null;
  source?: string | null;
  [key: string]: unknown;
}

export interface IdeasDoc {
  site: string;
  ideas: IdeaDoc[];
  [key: string]: unknown;
}

export type IdeaChange = { action: "done" } | { action: "reopen" } | { action: "edit"; to: string } | { action: "delete" };

/** The tabs beside a project's Shiplog. */
export type Panel = "scheduled" | "ideas" | "seo" | "search";

/** `text` is the idea being edited, or null for a new one. */
export interface IdeaForm {
  site: string;
  text: string | null;
}

export interface HistoryDoc {
  site: string;
  weeks: Record<string, Record<string, unknown>>;
}

export interface SiteDoc {
  name: string;
  cadence: number;
  tier?: Tier;
  note?: string;
  url?: string;
  repo?: string;
  github?: string;
  stack?: string;
  hosting?: string;
  analytics?: { gsc?: string; ga4?: string; gtm?: string };
  kind?: string;
  [key: string]: unknown;
}

export interface Snapshot {
  dataDir: string;
  map: AttentionMap;
  next: NextItem[];
  scheduled: Scheduled[];
  problems: Problem[];
  settings: Settings;
  sites: Record<string, SiteDoc>;
  entries: Record<string, EntryDoc>;
  seo: Record<string, SeoDoc>;
  ideas: Record<string, IdeasDoc>;
  history: Record<string, HistoryDoc>;
}

export interface Period {
  first: string;
  last: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number | null;
}

/** One comparison before and after a change; the core decides the verdict and words it. */
export interface Outcome {
  subject: string;
  verdict: string;
  text: string;
  detail: string;
  before: Period | null;
  after: Period | null;
  index: { page: string; state: string | null; lastCrawl: string | null }[];
}

export interface CheckResult extends CheckRef {
  site: string;
  outcomes: Outcome[];
  error: string | null;
}

/** Search Console data for the open checks that have a `measure`. */
export interface Results {
  newest: string | null;
  checks: CheckResult[];
}

export interface Totals {
  clicks: number;
  impressions: number;
  position: number | null;
}

export interface TrafficWeek extends Totals {
  monday: string;
  /** Under 7 in the newest week, which is not over. */
  days: number;
}

/** Clicks from Google in one project. */
export interface SiteTraffic {
  newest: string;
  /** The last 28 days, the 28 before and the same 28 a year ago. */
  last: Totals;
  before: Totals | null;
  yearAgo: Totals | null;
  /** Clicks fell enough to go and see why; the archive decides. */
  fell: boolean;
  weeks: TrafficWeek[];
}

export interface Moved {
  name: string;
  last: Totals;
  before: Totals;
}

export interface TrafficDetail {
  pages: { up: Moved[]; down: Moved[] };
  queries: { up: Moved[]; down: Moved[] };
  near: Moved[];
}

/** One page or query shown on the chart instead of the whole site. */
export interface Series {
  site: string;
  kind: "page" | "query";
  name: string;
  weeks: TrafficWeek[];
}

export interface FetchRun {
  /** Local time, "2026-12-27 10:15". */
  at: string;
  properties: number;
  batches: number;
  inspected: number;
  errors: string[];
}

/** What there is to know about Search Console on this computer. */
export interface SearchConsole {
  key: string | null;
  /** To add as a user of each property. */
  email: string | null;
  error: string | null;
  database: string | null;
  megabytes: number | null;
  newest: string | null;
  lastRun: FetchRun | null;
  fetching: boolean;
  schedule: Schedule;
}

export interface Schedule {
  supported: boolean;
  time: string | null;
}

export interface SiteAccess {
  site: string;
  property: string | null;
  access: "ready" | "denied" | "unknown";
}

export interface GitStatus {
  repo: boolean;
  branch: string | null;
  changed: number;
  ahead: number;
  behind: number;
}

export interface Session {
  dataDir: string | null;
  /** With a folder: it is open but not watched. Without one: the saved folder cannot be opened. */
  error: string | null;
}

/** What the project form shows and saves; an empty text is a field the card does not have. */
export interface CardValues {
  name: string;
  cadence: number;
  tier: Tier;
  kind: string;
  note: string;
  url: string;
  github: string;
  repo: string;
  stack: string;
  hosting: string;
}

/** What an entry form shows and saves. */
export interface EntryValues {
  date: string;
  note: string | null;
  /** Counts by the id of a work type. */
  [kind: string]: string | number | null | undefined;
}

export interface ChangeResult {
  file: string;
  /** Files merged into `file`. */
  removed: string[];
}

export interface LogInput extends EntryValues {
  site: string;
}

export const TIER_LABEL: Record<Tier, string> = {
  core: "Core",
  growth: "Growth",
  new: "New",
  maint: "Maintenance",
  hold: "On hold",
};

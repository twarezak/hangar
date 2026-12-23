export type Tier = "core" | "growth" | "new" | "maint" | "hold";
export type Kind = "new" | "fix" | "tech" | "sponsored";
export const KINDS: Kind[] = ["new", "fix", "tech", "sponsored"];
export const KIND_LABEL: Record<Kind, string> = {
  new: "New content",
  fix: "Fix",
  tech: "Technical",
  sponsored: "Sponsored",
};

export type Counts = Partial<Record<Kind, number>>;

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

export type Reason = "overdue" | "seo" | "never" | "dueSoon" | "light";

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

export interface EntryDoc extends Counts {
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

export interface HistoryDoc {
  site: string;
  weeks: Record<string, Counts & { raw?: string }>;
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
  kind?: string;
  [key: string]: unknown;
}

export interface Snapshot {
  dataDir: string;
  map: AttentionMap;
  next: NextItem[];
  scheduled: Scheduled[];
  problems: Problem[];
  sites: Record<string, SiteDoc>;
  entries: Record<string, EntryDoc>;
  seo: Record<string, SeoDoc>;
  history: Record<string, HistoryDoc>;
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
export interface EntryValues extends Counts {
  date: string;
  note: string | null;
}

export interface ChangeResult {
  file: string;
  /** Files merged into `file`. */
  removed: string[];
}

export interface LogInput extends Counts {
  site: string;
  date: string;
  note: string | null;
}

export const TIER_LABEL: Record<Tier, string> = {
  core: "Core",
  growth: "Growth",
  new: "New",
  maint: "Maintenance",
  hold: "On hold",
};

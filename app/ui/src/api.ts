// Thin wrapper over the Tauri commands. In a plain browser (vite dev without
// Tauri) it serves the fixture snapshot so the UI can be developed alone.
import type { CardValues, ChangeResult, CheckChange, CheckRef, EntryValues, FetchRun, GitStatus, IdeaChange, LogInput, Results, Schedule, SearchConsole, Series, Session, Settings, SiteAccess, SiteTraffic, Snapshot, TrafficDetail, TrafficWeek } from "./types";

const inTauri = "__TAURI_INTERNALS__" in window;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export const api = {
  inTauri,

  async session(): Promise<Session> {
    if (!inTauri) return { dataDir: "fixtures/data (browser preview)", error: null };
    return invoke("session");
  },

  async snapshot(back: number, ahead: number): Promise<Snapshot> {
    if (!inTauri) {
      const res = await fetch("/mock-snapshot.json");
      if (!res.ok) throw new Error("Run `npm run mock` to create the browser preview data.");
      return res.json();
    }
    return invoke("snapshot", { back, ahead });
  },

  /** Null when no folder was picked. */
  async chooseFolder(): Promise<Session | null> {
    if (!inTauri) return null;
    const { open } = await import("@tauri-apps/plugin-dialog");
    const picked = await open({ directory: true, multiple: false, title: "Choose the Hangar data folder" });
    if (typeof picked !== "string") return null;
    return invoke("set_data_dir", { path: picked });
  },

  /** Both return the written file. */
  async createSite(id: string, next: CardValues): Promise<string> {
    if (!inTauri) return "sites/(browser preview, nothing written).json";
    return invoke("site_create", { id, next });
  },

  /** Refused when the file no longer matches `seen`. */
  async editSite(id: string, seen: CardValues, next: CardValues): Promise<string> {
    if (!inTauri) return "sites/(browser preview, nothing written).json";
    return invoke("site_edit", { id, seen, next });
  },

  /** Refused when the project's entries are no longer `entries`. Returns the removed files. */
  async deleteSite(id: string, entries: string[]): Promise<string[]> {
    if (!inTauri) return [];
    return invoke("site_delete", { id, entries });
  },

  async log(input: LogInput): Promise<{ created: boolean; file: string }> {
    if (!inTauri) return { created: true, file: "entries/(browser preview, nothing written).json" };
    return invoke("log_entry", { input });
  },

  /** Refused when the file no longer matches `seen`. */
  async editEntry(id: string, seen: EntryValues, next: EntryValues, merge: boolean): Promise<ChangeResult> {
    if (!inTauri) return { file: "entries/(browser preview, nothing written).json", removed: [] };
    return invoke("entry_edit", { id, seen, next, merge });
  },

  async mergeDay(site: string, date: string): Promise<ChangeResult> {
    if (!inTauri) return { file: "entries/(browser preview, nothing written).json", removed: [] };
    return invoke("entry_merge", { site, date });
  },

  async deleteEntry(id: string, seen: EntryValues): Promise<string> {
    if (!inTauri) return "entries/(browser preview, nothing written).json";
    return invoke("entry_delete", { id, seen });
  },

  /** Both return the changed file. */
  async seoCheck(site: string, check: CheckRef, change: CheckChange): Promise<string> {
    if (!inTauri) return "seo/(browser preview, nothing written).json";
    return invoke("seo_check", { site, date: check.date, what: check.what, change });
  },

  async seoAudit(site: string, date: string, next: string, doc: string | null): Promise<string> {
    if (!inTauri) return "seo/(browser preview, nothing written).json";
    return invoke("seo_audit", { site, date, next, doc });
  },

  /** Both return the changed file. */
  async addIdea(site: string, text: string): Promise<string> {
    if (!inTauri) return "ideas/(browser preview, nothing written).json";
    return invoke("idea_add", { site, text });
  },

  async changeIdea(site: string, text: string, change: IdeaChange): Promise<string> {
    if (!inTauri) return "ideas/(browser preview, nothing written).json";
    return invoke("idea_change", { site, text, change });
  },

  /** Refused when the file no longer matches `seen`. Returns the written file. */
  async saveSettings(seen: Settings, next: Settings): Promise<string> {
    if (!inTauri) return "settings.json (browser preview, nothing written)";
    return invoke("settings_save", { seen, next });
  },

  /** Null when there is no Search Console archive on this computer. */
  async results(): Promise<Results | null> {
    if (!inTauri) return (await fetch("/mock-results.json")).json();
    return invoke("seo_results");
  },

  /** By project id. Null when there is no Search Console archive on this computer. */
  async traffic(): Promise<Record<string, SiteTraffic> | null> {
    if (!inTauri) return (await fetch("/mock-traffic.json")).json();
    return invoke("traffic");
  },

  async trafficDetail(site: string): Promise<TrafficDetail | null> {
    if (!inTauri) return (await (await fetch("/mock-traffic-detail.json")).json())[site] ?? null;
    return invoke("traffic_detail", { site });
  },

  async trafficSeries(site: string, kind: Series["kind"], name: string): Promise<TrafficWeek[] | null> {
    if (!inTauri) return (await this.traffic())?.[site]?.weeks.map((w) => ({ ...w, clicks: Math.round(w.clicks / 6) })) ?? null;
    return invoke("traffic_series", { site, [kind]: name });
  },

  async searchConsole(): Promise<SearchConsole> {
    if (!inTauri) return (await fetch("/mock-search-console.json")).json();
    return invoke("search_console");
  },

  /** False when no file was picked. */
  async chooseKey(): Promise<boolean> {
    if (!inTauri) return false;
    const { open } = await import("@tauri-apps/plugin-dialog");
    const path = await open({ multiple: false, title: "Choose the Google service account key", filters: [{ name: "JSON key", extensions: ["json"] }] });
    if (typeof path !== "string") return false;
    await invoke("search_console_key", { path });
    return true;
  },

  async searchConsoleAccess(): Promise<SiteAccess[]> {
    if (!inTauri) return [{ site: "bakery.example", property: "sc-domain:bakery.example", access: "ready" }, { site: "garden.example", property: "sc-domain:garden.example", access: "denied" }, { site: "fresh.example", property: null, access: "unknown" }];
    return invoke("search_console_access");
  },

  async searchConsoleFetch(): Promise<FetchRun> {
    return invoke("search_console_fetch");
  },

  async searchConsoleSchedule(time: string | null): Promise<Schedule> {
    if (!inTauri) return { supported: true, time };
    return invoke("search_console_schedule", { time });
  },

  async onFetchProgress(fn: (done: number, total: number) => void): Promise<void> {
    if (!inTauri) return;
    const { listen } = await import("@tauri-apps/api/event");
    await listen<[number, number]>("search-console-progress", (e) => fn(...e.payload));
  },

  async git(): Promise<GitStatus | null> {
    if (!inTauri) return { repo: true, branch: "main", changed: 0, ahead: 0, behind: 0 };
    try {
      return await invoke("git_status");
    } catch {
      return null;
    }
  },

  async openUrl(url: string): Promise<void> {
    if (!inTauri) {
      window.open(url, "_blank", "noopener");
      return;
    }
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  },

  async onDataChanged(handler: (files: string[]) => void): Promise<void> {
    if (!inTauri) return;
    const { listen } = await import("@tauri-apps/api/event");
    await listen<string[]>("data-changed", (e) => handler(e.payload));
  },

  /** The side buttons of a mouse, where the system reads them for the app. */
  async onStep(handler: (by: -1 | 1) => void): Promise<void> {
    if (!inTauri) return;
    const { listen } = await import("@tauri-apps/api/event");
    await listen<-1 | 1>("step", (e) => handler(e.payload));
  },
};

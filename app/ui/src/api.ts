// Thin wrapper over the Tauri commands. In a plain browser (vite dev without
// Tauri) it serves the fixture snapshot so the UI can be developed alone.
import type { ChangeResult, CheckChange, CheckRef, EntryValues, GitStatus, LogInput, Session, Snapshot } from "./types";

const inTauri = "__TAURI_INTERNALS__" in window;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

/** What a project window should show when it opens. */
export interface ProjectView {
  /** Monday of the week to highlight. */
  week: string | null;
  log: boolean;
}

declare global {
  interface Window {
    /** Set by the app before a project window loads. */
    __HANGAR_PROJECT__?: { site: string; view: ProjectView };
  }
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

  async chooseFolder(): Promise<string | null> {
    if (!inTauri) return null;
    const { open } = await import("@tauri-apps/plugin-dialog");
    const picked = await open({ directory: true, multiple: false, title: "Choose the Hangar data folder" });
    if (typeof picked !== "string") return null;
    return invoke("set_data_dir", { path: picked });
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

  async git(): Promise<GitStatus | null> {
    if (!inTauri) return { repo: true, branch: "main", changed: 0, ahead: 0, behind: 0 };
    try {
      return await invoke("git_status");
    } catch {
      return null;
    }
  },

  /** The project this window is for; null in the main window. */
  projectWindow(): { site: string; view: ProjectView } | null {
    if (inTauri) return window.__HANGAR_PROJECT__ ?? null;
    const q = new URLSearchParams(location.search);
    const site = q.get("project");
    return site ? { site, view: { week: q.get("week"), log: q.has("log") } } : null;
  },

  async openProject(site: string, view: ProjectView): Promise<void> {
    if (inTauri) return invoke("open_project", { site, view });
    const q = new URLSearchParams({ project: site, ...(view.week ? { week: view.week } : {}), ...(view.log ? { log: "1" } : {}) });
    window.open(`?${q}`, `project-${site}`, "width=1080,height=820");
  },

  async onShowInProject(handler: (view: ProjectView) => void): Promise<void> {
    if (!inTauri) return;
    const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    await getCurrentWebviewWindow().listen<ProjectView>("show-in-project", (e) => handler(e.payload));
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
};

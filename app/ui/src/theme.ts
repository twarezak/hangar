// Light, dark, or whatever the system uses. The choice belongs to this
// computer, so it is not kept in the data folder.
export type Theme = "system" | "light" | "dark";

const KEY = "hangar.theme";
const systemLight = matchMedia("(prefers-color-scheme: light)");

export function theme(): Theme {
  const saved = localStorage.getItem(KEY);
  return saved === "light" || saved === "dark" ? saved : "system";
}

/** The finish on screen now. */
export function shown(): "light" | "dark" {
  const t = theme();
  return t === "system" ? (systemLight.matches ? "light" : "dark") : t;
}

function apply() {
  document.documentElement.dataset.theme = shown();
}

export function setTheme(t: Theme) {
  if (t === "system") localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, t);
  apply();
}

/** Applies the saved theme and calls `onChange` when the system switches. */
export function startTheme(onChange: () => void) {
  apply();
  systemLight.addEventListener("change", () => {
    apply();
    onChange();
  });
}

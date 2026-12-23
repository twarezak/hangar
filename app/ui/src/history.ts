// Back and forward between the places the user has been, as in a browser.
import { api } from "./api";
import { closeCardForm, closeProject, newProject, openProject, openSettings } from "./data";
import { focusLost, focusView } from "./dom";
import { covering, set, state, subscribe, track } from "./store";
import type { View } from "./store";

interface Place {
  view: View;
  project: string | null;
  /** The new project form or the settings cover the view. */
  cover: "new" | "settings" | null;
}

const here = (): Place => ({ view: state.view, project: state.project, cover: covering() });
const same = (a: Place | undefined, b: Place) => a !== undefined && a.view === b.view && a.project === b.project && a.cover === b.cover;

let places: Place[] = [here()];
let at = 0;
/** Set while `step` changes the state, which is not a new place. */
let stepping = false;

function record() {
  const now = here();
  if (stepping || same(places[at], now)) return;
  // Closing a project with Esc is a step back, so forward opens it again.
  // Going from view to view is not, even to the one before.
  const closed = places[at].project !== null || places[at].cover !== null;
  if (closed && same(places[at - 1], now)) at -= 1;
  else {
    places = [...places.slice(0, at + 1), now];
    at += 1;
  }
}

/** One place back (-1) or forward (1). */
export function step(by: -1 | 1) {
  if (document.querySelector("dialog[open]")) return;
  // A project can be gone from the folder since.
  let i = at + by;
  while (places[i]?.project && !track(places[i].project)) i += by;
  const to = places[i];
  if (!to) return;
  stepping = true;
  try {
    // Closing first puts the list back where it was scrolled.
    if (state.project && to.project === null) closeProject();
    else if (covering() && covering() !== to.cover) closeCardForm();
    if (state.view !== to.view) set({ view: to.view });
    if (to.cover === "new") newProject();
    else if (to.cover === "settings") openSettings();
    else if (to.project && to.project !== state.project) openProject(to.project);
  } finally {
    stepping = false;
  }
  at = i;
  if (focusLost()) focusView();
}

export async function startHistory() {
  subscribe(record);
  // Buttons 3 and 4 are back and forward. The press is taken so that the web
  // view does not navigate by itself.
  for (const type of ["mousedown", "mouseup"] as const) {
    window.addEventListener(type, (e) => {
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault();
      if (type === "mousedown") step(e.button === 3 ? -1 : 1);
    });
  }
  await api.onStep(step);
}

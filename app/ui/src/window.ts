// The weeks on screen, shared by the map and the project's week strip: a
// range around today that can be moved earlier and later.
import { showWeeks } from "./data";
import { h, icon } from "./dom";
import { addDays, short } from "./format";
import { state } from "./store";

/** A quarter, so most of the weeks stay on screen after a step. */
const STEP = 13;

/** Earlier, Today and Later. `planned` are the dates that Later can lead to; `past` stops at this week. */
export function weekKeys(planned: string[], past = false): HTMLElement {
  const weeks = state.snap?.map.weeks ?? [];
  const end = weeks.length ? addDays(weeks[weeks.length - 1].monday, 6) : "";
  const beyond = planned.filter((d) => d > end).length;
  const [min, furthest] = shiftLimits();
  const max = past ? 0 : furthest;
  const key = (id: string, label: string, title: string, to: number, off: boolean, ...content: (HTMLElement | SVGElement | null)[]) =>
    // Not `disabled`: that would take the focus away at the last step.
    h("button.seg-btn", { type: "button", title, "aria-label": label, "aria-disabled": off ? "true" : null, "data-focus": `shift|${id}`, onclick: () => void (off || showWeeks(to)) }, ...content);
  return h(
    "div.week-keys",
    { role: "group", "aria-label": "Move the weeks shown" },
    key("earlier", "Earlier weeks", "Earlier weeks", state.shift - STEP, state.shift <= min, icon("back"), h("span.word", null, "Earlier")),
    key("today", "Back to today", "Back to today", 0, state.shift === 0, h("span", null, "Today")),
    key(
      "later",
      beyond ? `Later weeks, ${beyond} scheduled` : "Later weeks",
      beyond ? `${beyond === 1 ? "1 entry" : `${beyond} entries`} scheduled after ${short(end)}` : "Later weeks",
      Math.min(max, state.shift + STEP),
      state.shift >= max,
      h("span.word", null, "Later"),
      beyond ? h("span.count", null, String(beyond)) : null,
      icon("back"),
    ),
  );
}

/** How far the weeks can move: the core reads up to 156 weeks back and 52 ahead. */
export const shiftLimits = (): [number, number] => [state.back - 156, 52 - state.ahead];

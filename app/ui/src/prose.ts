// Long notes and checks: two lines first, the rest on request.
import { h } from "./dom";

const LONG = 190;
/** Texts opened by hand stay open when the view is drawn again. */
const open = new Set<string>();

export function prose(key: string, text: string, long = LONG): HTMLElement {
  if (text.length <= long) return h("span.prose", null, text);
  const body = h("span.prose", null, text);
  const more = h("button.link.more", { type: "button", onclick: () => toggle() });
  const show = () => {
    const on = open.has(key);
    body.classList.toggle("clamp", !on);
    more.textContent = on ? "Show less" : "Show all";
    more.setAttribute("aria-expanded", String(on));
  };
  const toggle = () => {
    if (!open.delete(key)) open.add(key);
    show();
  };
  show();
  return h("span.prose-box", null, body, more);
}

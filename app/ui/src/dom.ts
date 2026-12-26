type Attrs = Record<string, string | number | boolean | null | undefined | EventListener>;
type Child = Node | string | null | undefined | false;

/** Small hyperscript helper: h("div.cls", { title: "x", onclick: fn }, children...). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K | `${K}.${string}` | `${K}#${string}`,
  attrs: Attrs | null = null,
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const [head, ...classes] = tag.split(".");
  const [name, id] = head.split("#");
  const el = document.createElement(name as K);
  if (id) el.id = id;
  if (classes.length) el.className = classes.join(" ");
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith("on") && typeof v === "function") {
        el.addEventListener(k.slice(2), v as EventListener);
      } else if (k === "class") {
        el.className = [el.className, String(v)].filter(Boolean).join(" ");
      } else if (k === "style") {
        el.setAttribute("style", String(v));
      } else if (v === true) {
        el.setAttribute(k, "");
      } else {
        el.setAttribute(k, String(v));
      }
    }
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return el;
}

/** One labelled value in a `dl.facts` list. */
export function fact(label: string, value: string | HTMLElement, tone = ""): HTMLElement {
  return h("div.fact", { class: tone }, h("dt", null, label), h("dd", null, value));
}

/** Focuses the control with this `data-focus` key, if it is on screen. */
export function focusIn(root: ParentNode, key: string): boolean {
  for (const el of root.querySelectorAll<HTMLElement>("[data-focus]")) {
    // The views stay in the page while hidden, with controls of the same name.
    if (el.dataset.focus !== key || el.closest("[hidden]")) continue;
    el.focus({ preventScroll: true });
    return true;
  }
  return false;
}

/** Runs `draw` and puts the focus back on the control it replaced in `root`. */
export function keepFocus(root: HTMLElement, draw: () => void) {
  const at = document.activeElement;
  const key = at instanceof HTMLElement && root.contains(at) ? at.dataset.focus : undefined;
  draw();
  if (key) focusIn(root, key);
}

/** Focuses the first of these controls that is on screen, or the start of the view. */
export function focusFirst(...keys: string[]) {
  if (!keys.some((k) => focusIn(document, k))) focusView();
}

/** Puts the focus where the arrow keys work in the view on screen. */
export function focusView() {
  const view = document.querySelector<HTMLElement>("main.view:not([hidden])");
  if (!view) return;
  const to = view.querySelector<HTMLElement>(".pad.cursor") ?? view.querySelector<HTMLElement>(".seq-scroll") ?? view.querySelector<HTMLElement>(".back, .proj, .tile, .go-key") ?? view;
  if (to === view) view.tabIndex = -1;
  to.focus();
}

/** After a change of view: nothing on screen has the focus any more. */
export function focusLost(): boolean {
  const at = document.activeElement;
  return !at || at === document.body || at.closest("[hidden]") !== null;
}

const SVG = "http://www.w3.org/2000/svg";

/** Icons are drawn here, one 1.5px stroke on a 16px grid. */
export function icon(name: "search" | "folder" | "branch" | "link" | "back" | "down" | "warning" | "plus" | "minus" | "close" | "settings" | "idea"): SVGSVGElement {
  const paths: Record<string, string> = {
    settings: "M2 5h6.5M12.5 5H14M2 11h1.5M7.5 11H14M10.5 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM5.5 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
    search: "M7 12.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11ZM11 11l3.5 3.5",
    folder: "M1.75 4.25v8.5h12.5v-7H8L6.5 3.75H1.75v.5Z",
    branch: "M4.5 2.5v11M4.5 9.5c0-3 7-2 7-5M4.5 13.5a1.5 1.5 0 1 0 0-.01M11.5 4.5a1.5 1.5 0 1 0 0-.01",
    link: "M9 2.5h4.5V7M13.5 2.5 7.5 8.5M11.5 9v4.5h-9v-9H7",
    back: "M10 3 5 8l5 5",
    down: "M4 6.5 8 10.5l4-4",
    warning: "M8 2 14.5 13.5h-13L8 2ZM8 6.5v3.25M8 11.75v.25",
    plus: "M8 3v10M3 8h10",
    minus: "M3 8h10",
    idea: "M6 11.5v-1C4.7 9.8 3.75 8.4 3.75 6.75a4.25 4.25 0 0 1 8.5 0c0 1.65-.95 3.05-2.25 3.75v1ZM6.5 14h3",
    close: "M3.5 3.5l9 9M12.5 3.5l-9 9",
  };
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("icon");
  const p = document.createElementNS(SVG, "path");
  p.setAttribute("d", paths[name]);
  svg.append(p);
  return svg;
}

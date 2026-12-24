import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * The slide of the side panels (FLIP). A toggle commits its final layout at once; then the toggled panel and what
 * stands beside it only play a `transform` from where they were seen. Nothing waits for the motion: a closing panel
 * is already `hidden` and `inert`, and stays painted at its old place only until it is out of sight.
 */
const PANELS = ".sidebar, .document-panel, .assistant-panel";
/** What stands in the document area. A document is measured at its page, so its text starts where it was seen. */
const DOCUMENT_AREA = ".document-tabs, .top-bar-actions, .editor-group-resize, .document-scroll-slide, .shell-tab";
const PLACE = ["left", "top", "width", "height"] as const;

type SeenPanel = { open: boolean; left: number; offset: number; place: Record<typeof PLACE[number], number> };
type Seen = { panels: Map<HTMLElement, SeenPanel>; area: Map<HTMLElement, DOMRect> };

const displayed = (element: Element) => getComputedStyle(element).display !== "none";
const isLeft = (panel: Element) => panel.classList.contains("sidebar");

/** How far a running slide draws `element` from its place in the layout; measured positions include it. */
export function panelMotionOffset(element: Element): number {
  const moving = element.closest("[data-panel-moving]");
  return moving ? new DOMMatrixReadOnly(getComputedStyle(moving).transform).m41 : 0;
}

function motionTiming() {
  const style = getComputedStyle(document.documentElement);
  const value = style.getPropertyValue("--duration-panel").trim();
  return { duration: parseFloat(value) * (value.endsWith("ms") ? 1 : 1000), easing: style.getPropertyValue("--ease-motion").trim() };
}

function createPanelMotion(shell: HTMLElement) {
  let running: Animation[] = [];
  let requested: Seen | undefined;
  let openPanels = "";
  const panels = () => [...shell.children].filter((element): element is HTMLElement => element.matches(PANELS));

  function measureArea() {
    return new Map([...shell.querySelectorAll<HTMLElement>(DOCUMENT_AREA)].filter(element => element.getClientRects().length > 0).map(element => {
      return [element, (element.querySelector(".document-column") ?? element).getBoundingClientRect()];
    }));
  }

  function stop() {
    for (const animation of running) animation.cancel();
    running = [];
    delete shell.dataset.panelMotion;
    for (const element of shell.querySelectorAll<HTMLElement>("[data-panel-moving]")) delete element.dataset.panelMoving;
    for (const tab of shell.querySelectorAll<HTMLElement>(".shell-tab")) tab.style.removeProperty("box-shadow");
    for (const panel of panels()) {
      delete panel.dataset.panelClosing;
      for (const name of PLACE) panel.style.removeProperty(`--panel-closing-${name}`);
    }
  }

  function play(seen: Seen) {
    stop();
    const { duration, easing } = motionTiming();
    if (!duration) return;
    const all = panels(), open = new Set(all.filter(displayed));
    // The two right panels share one place: one replacing the other only changes what is shown there.
    const beside = (panel: HTMLElement) => all.filter(other => other !== panel && isLeft(other) === isLeft(panel));
    const closing = all.filter(panel => seen.panels.has(panel) && !open.has(panel) && !beside(panel).some(other => open.has(other)));
    for (const panel of closing) {
      panel.dataset.panelClosing = "";
      for (const name of PLACE) panel.style.setProperty(`--panel-closing-${name}`, `${seen.panels.get(panel)!.place[name]}px`);
    }
    const slides: [HTMLElement, from: number, to: number, clip?: "left" | "right"][] = [];
    for (const panel of [...open, ...closing]) {
      const before = seen.panels.get(panel), rect = panel.getBoundingClientRect();
      // Beside the left of two groups the panel comes from under that group and pushes the other one;
      // over it, from the group's right edge. Only that place shows it, so it is clipped there.
      const middle = !isLeft(panel) && rect.right < shell.clientWidth - 1;
      const fromLeft = isLeft(panel) || middle && !panel.classList.contains("document-panel--overlay");
      const out = fromLeft ? -rect.width : rect.width;
      const clip = !middle ? undefined : fromLeft ? "left" : "right";
      if (!open.has(panel)) slides.push([panel, before!.offset, out, clip]);
      else if (before) slides.push([panel, before.left - rect.left, 0, before.open ? undefined : clip]);
      else if (!beside(panel).some(other => seen.panels.get(other)?.open)) slides.push([panel, out, 0, clip]);
    }
    // Swapping the two right panels moves nothing, even where their widths differ.
    if (!slides.some(([, from, to]) => from !== to)) return;
    for (const [element, rect] of measureArea()) {
      const before = seen.area.get(element);
      if (!before) continue;
      const from = before.left - rect.left;
      slides.push([element, from, 0]);
      if (!element.matches(".shell-tab")) continue;
      // A work tab already has its new width: its face continues over the strip it gave up. Set on the element
      // itself, as a custom property would restyle everything the tab holds.
      const strip = Math.max(0, before.right - rect.right - from);
      const face = getComputedStyle(element.querySelector(".pdf-scroll") ?? element.firstElementChild ?? element).backgroundColor;
      if (strip) element.style.boxShadow = `${strip}px 0 0 ${face}`;
    }
    const frame = (offset: number, clip?: "left" | "right") => ({
      transform: `translateX(${offset}px)`,
      ...clip ? { clipPath: clip === "left" ? `inset(-100vh -100vw -100vh ${-offset}px)` : `inset(-100vh ${offset}px -100vh -100vw)` } : {},
    });
    running = slides.filter(([, from, to]) => Math.abs(from - to) > 0.5).map(([element, from, to, clip]) => {
      element.dataset.panelMoving = "";
      return element.animate([frame(from, clip), frame(to, clip)], { duration, easing, fill: "both" });
    });
    if (!running.length) { stop(); return; }
    shell.dataset.panelMotion = "";
    // A stopped slide rejects; the one that replaced it ends by itself.
    Promise.all(running.map(animation => animation.finished)).then(stop, () => {});
  }

  return {
    /** The next commit is the user's own toggle: remember where everything is seen now, also in the middle of a slide. */
    request() {
      requested = { area: measureArea(), panels: new Map(panels().filter(displayed).map(panel => {
        const rect = panel.getBoundingClientRect(), offset = panelMotionOffset(panel);
        return [panel, { open: panel.dataset.panelClosing === undefined, left: rect.left, offset,
          place: { left: rect.left - offset, top: rect.top, width: rect.width, height: rect.height } }];
      })) };
    },
    /** After every commit. Panels that opened or closed without a request, and full screen, change at once. */
    commit() {
      const now = [shell, ...panels()].map(element => element.hidden || element.matches(".sidebar--collapsed, .app-shell--fullscreen")).join();
      if (now === openPanels) return;
      openPanels = now;
      // A press that a split panel waits out commits without a change first, so the request stays until one comes.
      const seen = requested;
      requested = undefined;
      if (seen) play(seen); else stop();
    },
    stop() { requested = undefined; stop(); },
  };
}

/** Returns `slide`, called just before a state change that opens or closes a side panel by the user's own action. */
export function usePanelMotion(shell: RefObject<HTMLElement | null>): () => void {
  const motion = useRef<ReturnType<typeof createPanelMotion>>(undefined);
  useLayoutEffect(() => {
    const current = motion.current ??= createPanelMotion(shell.current!);
    // A new window size has its own layout; the places remembered for the slide no longer exist.
    window.addEventListener("resize", current.stop);
    return () => { window.removeEventListener("resize", current.stop); current.stop(); };
  }, [shell]);
  useLayoutEffect(() => { motion.current!.commit(); });
  return () => motion.current?.request();
}

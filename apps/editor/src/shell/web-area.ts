import type { ScreenBounds } from "../../shared/desktop-bridge.ts";
import type { WebBridge } from "../../shared/web-tab.ts";

export function overlaps(a: ScreenBounds, b: ScreenBounds) {
  return a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0 &&
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

let captureSequence = 0;
// Measure painted surfaces, not the portal's full-window focus guards or transparent positioners.
const surfaces = [
  '.ui-portal [data-slot$="-content"]', '[data-slot="dialog-overlay"]', ".command-menu", ".web-suggestions",
  ".notification-auto", ".editor-tab-drop-indicator", ".sidebar--overlay", ".document-panel--overlay",
  ".assistant-panel--overlay", ".document-find", ".selection-toolbar",
].join(",");

export function watchWebArea(web: WebBridge, id: string, canvas: HTMLCanvasElement) {
  const shell = canvas.closest(".app-shell")!;
  const run = (action: Parameters<WebBridge["run"]>[1], value?: Parameters<WebBridge["run"]>[2]) =>
    web.run(id, action, value).catch(() => {});
  let frame = 0;
  let discard = 0;
  let last = "";
  let dragging = false;
  let disposed = false;
  let covering: Element | undefined;
  const clearImage = () => {
    cancelAnimationFrame(discard);
    if (canvas.width) canvas.width = 0;
  };
  function freeze(tabDragging: boolean) {
    if (canvas.dataset.capture) {
      if (tabDragging && last) hide();
      return;
    }
    clearImage();
    const token = String(++captureSequence);
    canvas.dataset.capture = token;
    if (!last) return;
    // Give Chromium a paint between drawing the new canvas and removing the native surface.
    // A rejected/empty capture still uncovers the menu. Only tab drops need the hit area immediately.
    const finish = () => {
      if (canvas.dataset.capture !== token || !last) return;
      hide();
    };
    const shot = run("capture", token);
    if (tabDragging) finish();
    else void shot.then(() => requestAnimationFrame(() => requestAnimationFrame(finish)));
  }
  function hide() {
    last = "";
    void run("hide");
  }
  function measure() {
    frame = 0;
    if (disposed) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height || document.hidden) {
      if (last) hide();
      delete canvas.dataset.capture;
      clearImage();
      return;
    }
    const tabDragging = shell.hasAttribute("data-tab-dragging");
    const moving = dragging || shell.hasAttribute("data-panel-motion");
    const covered = [...document.querySelectorAll(surfaces)].find(surface =>
      overlaps(rect, surface.getBoundingClientRect()) && getComputedStyle(surface).visibility === "visible");
    // A discrete display transition can finish after the last DOM change (automatic alerts).
    if (covering !== covered) {
      if (covering) resize.unobserve(covering);
      if (covered) resize.observe(covered);
      covering = covered;
    }
    if (moving || tabDragging || covered) {
      freeze(tabDragging);
      return;
    }
    const { x, y, width, height } = rect;
    const fullscreen = shell.classList.contains("app-shell--fullscreen");
    const key = [x, y, width, height, fullscreen, devicePixelRatio].join("/");
    if (last === key && !canvas.dataset.capture) return;
    last = key;
    const restore = canvas.dataset.capture && document.activeElement === canvas;
    delete canvas.dataset.capture;
    void run("show", { x, y, width, height, fullscreen }).then(() => {
      // Leave the still underneath until the live surface has had a chance to paint.
      if (!canvas.width || disposed || canvas.dataset.capture) return;
      cancelAnimationFrame(discard);
      discard = requestAnimationFrame(() => { discard = requestAnimationFrame(clearImage); });
    });
    if (restore) void run("focus");
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
  const resize = new ResizeObserver(schedule);
  resize.observe(canvas);
  const mutation = new MutationObserver(schedule);
  mutation.observe(document.body, { subtree: true, childList: true, attributes: true,
    attributeFilter: ["class", "style", "hidden", "data-panel-motion", "data-tab-dragging", "data-open", "data-closed"] });
  const drag = (event: Event) => {
    // Panel widths follow the pointer live. Only the split preview moves over the unchanged page.
    if (event.target instanceof Element && event.target.closest(".editor-group-resize")) {
      dragging = event.type === "gotpointercapture";
      schedule();
    }
  };
  document.addEventListener("gotpointercapture", drag, true);
  document.addEventListener("lostpointercapture", drag, true);
  document.addEventListener("visibilitychange", measure);
  document.addEventListener("transitionend", schedule, true);
  document.addEventListener("scroll", schedule, true);
  window.addEventListener("resize", schedule);
  measure();
  return () => {
    disposed = true;
    mutation.disconnect();
    resize.disconnect();
    document.removeEventListener("gotpointercapture", drag, true);
    document.removeEventListener("lostpointercapture", drag, true);
    document.removeEventListener("visibilitychange", measure);
    document.removeEventListener("transitionend", schedule, true);
    document.removeEventListener("scroll", schedule, true);
    window.removeEventListener("resize", schedule);
    cancelAnimationFrame(frame);
    delete canvas.dataset.capture;
    clearImage();
    if (last) hide();
  };
}

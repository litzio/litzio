import { captureTooLarge, SCREEN_CAPTURE_BASE64_LIMIT, type ScreenCapture } from "../../shared/screen-check.ts";

// Check the shell's overlapping surfaces explicitly. The transparent resize handles
// straddle docked panes, so IntersectionObserver.isVisible rejects even an open tab.
function boundsOf(element: HTMLElement) {
  if (!element.isConnected || document.hidden || element.closest("[hidden], [inert]")) return;
  const rect = element.getBoundingClientRect();
  const { x, y, width, height } = rect;
  if (width <= 0 || height <= 0 || x < 0 || y < 0 || rect.right > innerWidth + 0.5 || rect.bottom > innerHeight + 0.5) return;
  for (const surface of document.querySelectorAll(
    ':modal, dialog[open], [role="dialog"], [role="alertdialog"], [data-slot="dialog-overlay"], [data-base-ui-portal], ' +
    '.notification-center ul, .sidebar--overlay, .assistant-panel--overlay, .document-panel--overlay, [data-slot="tooltip-content"], [role="menu"], [data-slot="popover-content"]'
  )) {
    if (element.contains(surface)) continue;
    if (surface.matches(":modal")) return;
    const box = surface.getBoundingClientRect();
    if (box.width && box.height && box.right > x && box.bottom > y && box.top < rect.bottom && box.left < rect.right) return;
  }
  return { x, y, width, height };
}

const failed = { unavailable: "capture_failed", message: "Desktop could not capture the screen tab." } as const;

export async function captureScreen(element: HTMLElement | null, signal?: AbortSignal): Promise<ScreenCapture> {
  const capture = window.litzioDesktop?.capturePluginScreen;
  if (!capture) return { unavailable: "not_desktop", message: "Screen capture requires a compatible Litzio Desktop." };
  const obscured = {
    unavailable: "obscured",
    message: "The screen tab was hidden, covered or moved during capture. Bring the tab to the front, close any notification cards, menus or dialogs covering it, and try again.",
  } as const;
  if (!element || !boundsOf(element)) return obscured;
  // Frames can stop when the window is minimized. Return the diagnostics even then.
  const timeout = AbortSignal.timeout(3000);
  const take = async (): Promise<ScreenCapture> => {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const bounds = boundsOf(element);
    if (signal?.aborted || timeout.aborted || !bounds) return obscured;
    const theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    const image = await capture(bounds);
    const after = boundsOf(element);
    if (!after || after.x !== bounds.x || after.y !== bounds.y || after.width !== bounds.width ||
        after.height !== bounds.height || document.documentElement.dataset.theme !== theme) return obscured;
    return image.png.length > SCREEN_CAPTURE_BASE64_LIMIT ? captureTooLarge() : { ...image, theme };
  };
  const settled = new AbortController();
  try {
    return await Promise.race([take().catch(() => failed), new Promise<ScreenCapture>(resolve => {
      timeout.addEventListener("abort", () => resolve(document.hidden ? obscured : failed), { once: true, signal: settled.signal });
    })]);
  } finally { settled.abort(); }
}

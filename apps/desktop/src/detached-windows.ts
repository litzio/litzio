import { detachedTabToken } from "../../editor/shared/detached-window.ts";
import { DESKTOP_ENTRY, trustedDesktopUrl } from "../../editor/shared/desktop-origin.ts";

export function isDetachedWindowRequest(url: string, disposition: string): boolean {
  if (disposition !== "new-window" || !trustedDesktopUrl(url)) return false;
  const entry = new URL(url);
  return entry.pathname === new URL(DESKTOP_ENTRY).pathname && !entry.hash &&
    [...entry.searchParams].length === 1 && detachedTabToken(url) !== null;
}

/** Wait for each window's own unload confirmation before asking the next one. */
export async function closeDetachedWindows<T>(children: Iterable<T>, close: (child: T) => Promise<boolean>): Promise<boolean> {
  for (const child of children) {
    if (!await close(child)) return false;
  }
  return true;
}

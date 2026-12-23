import { useEffect, useRef } from "react";
import type { DesktopBridge } from "../../shared/desktop-bridge.ts";

/**
 * Opens the folders the OS file manager sent to Desktop, one at a time and in order. Main keeps each
 * request until it is taken here, so one that arrives before `ready` waits and a reload repeats none.
 */
export function useFolderRequests(desktop: DesktopBridge | undefined, ready: boolean, open: (folder: string) => Promise<void>): void {
  const latest = useRef(open);
  latest.current = open;
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    if (!ready || !desktop?.nextOpenFolder) return;
    let active = true;
    const next = desktop.nextOpenFolder;
    const drain = () => {
      queue.current = queue.current.then(async () => {
        for (let folder; active && (folder = await next());) await latest.current(folder);
      }).catch((cause: unknown) => console.error("Could not open the requested folder:", cause));
    };
    const stop = desktop.onOpenFolderRequested?.(drain);
    drain();
    return () => { active = false; stop?.(); };
  }, [desktop, ready]);
}

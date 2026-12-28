import { useEffect, useRef } from "react";
import type { DesktopBridge, ExplorerRequest } from "../../shared/desktop-bridge.ts";

/**
 * Opens the paths the OS file manager sent to Desktop, one at a time and in order. Main keeps each
 * request until it is taken here, so one that arrives before `ready` waits and a reload repeats none.
 */
export function useExplorerRequests(desktop: DesktopBridge | undefined, ready: boolean, filesReady: boolean, open: (request: ExplorerRequest) => Promise<void>): void {
  const latest = useRef(open);
  latest.current = open;
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    if (!ready || !desktop?.nextExplorerRequest) return;
    let active = true;
    const next = desktop.nextExplorerRequest;
    const drain = () => {
      queue.current = queue.current.then(async () => {
        for (let item; active && (item = await next(filesReady));) await latest.current(item);
      }).catch((cause: unknown) => console.error("Could not open the requested path:", cause));
    };
    const stop = desktop.onExplorerRequest?.(drain);
    drain();
    return () => { active = false; stop?.(); };
  }, [desktop, ready, filesReady]);
}

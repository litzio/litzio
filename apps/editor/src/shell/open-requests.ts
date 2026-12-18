import { useEffect, useRef } from "react";
import { OPEN_FILE_ROUTE, type OpenFileDelivery } from "../../shared/open-file.ts";
import { getHostClient, type HostClient } from "../host-client.ts";

// Background browser tabs can throttle this to one poll a minute, within the Host's 90-second lease.
const OPEN_POLL_MS = 2_000;

/** Registers a main window as a `litzio open` receiver, with or without opened folders. Only a visible poll takes requests. */
export function useOpenRequests(windowId: string | undefined, receive: (files: OpenFileDelivery[], client: HostClient) => void) {
  const receiver = useRef(receive);
  receiver.current = receive;
  // The Host keeps the queue and window lease; a periodic poll is the window's only registration.
  useEffect(() => {
    if (!windowId) return;
    let cancelled = false;
    let polling = false;
    const controller = new AbortController();
    const poll = async () => {
      if (cancelled || polling) return;
      polling = true;
      const client = getHostClient();
      try {
        const query = new URLSearchParams({ openWindow: windowId });
        if (document.visibilityState === "visible") query.set("openTake", "1");
        const response = await client.request(`${OPEN_FILE_ROUTE}?${query}`, { signal: controller.signal });
        if (!response.ok) return;
        const { openFiles } = await response.json() as { openFiles?: OpenFileDelivery[] };
        if (!cancelled && client === getHostClient() && openFiles?.length) receiver.current(openFiles, client);
      } catch { /* The next poll registers the window again. */ }
      finally { polling = false; }
    };
    const onVisible = () => { if (document.visibilityState === "visible") void poll(); };
    void poll();
    const interval = window.setInterval(() => { void poll(); }, OPEN_POLL_MS);
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      controller.abort();
      clearInterval(interval);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [windowId]);
}

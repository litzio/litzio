import type { ScreenCheck } from "../../shared/screen-check.ts";
import { useEffect, useRef, useState } from "react";
import { hostConnection, type HostClient } from "../host-client.ts";
import { viewRequest, type PluginUpdate, type ViewScreen, type HostPluginNotification } from "./view-api.ts";
export function useViewScreens(windowId: string | undefined, onCheck: (request: ScreenCheck, screens: ViewScreen[], client: HostClient) => void) {
  const receive = useRef(onCheck);
  receive.current = onCheck;
  const [catalog, setCatalog] = useState<{ client: HostClient; screens: ViewScreen[] }>();
  const [notifications, setNotifications] = useState<{ client: HostClient; items: HostPluginNotification[]; updates: PluginUpdate[]; initial: boolean }>();
  useEffect(() => {
    let controller: AbortController;
    let refreshing = false;
    let requested = false;
    let initial = true;
    const availableClient = () => hostConnection.get().state === "connected" ? hostConnection.getScreenClient() : undefined;
    const refresh = () => {
      // A visible poll can carry a one-shot request. Do not discard it on focus or reload.
      if (refreshing) { requested = true; return; }
      controller = new AbortController();
      const signal = controller.signal;
      const client = availableClient();
      if (!client) { refreshing = false; setCatalog(undefined); return; }
      refreshing = true;
      const receiver = windowId ? { openWindow: windowId, openTake: document.visibilityState === "visible" } : {};
      void viewRequest(client, { action: "screens", screenCode: false, ...receiver }, signal, "low").then(value => {
        if (signal.aborted) return;
        setCatalog({ client, screens: value.screens ?? [] });
        setNotifications({ client, updates: value.updates ?? [], items: value.notifications ?? [], initial });
        initial = false;
        if (value.check && windowId) receive.current(value.check, value.screens ?? [], client);
      }).catch(() => { if (!signal.aborted) setCatalog(undefined); }).finally(() => {
        if (signal.aborted) return;
        refreshing = false;
        if (requested) { requested = false; refresh(); }
      });
    };
    let previous = availableClient();
    const unsubscribe = hostConnection.subscribe(() => {
      const next = availableClient();
      if (next !== previous) {
        controller.abort();
        previous = next; initial = true; refreshing = requested = false; refresh();
      }
    });
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    const interval = setInterval(() => { if (!refreshing && document.visibilityState === "visible") refresh(); }, 2000);
    refresh(); window.addEventListener("plugins-changed", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval); controller.abort(); unsubscribe(); window.removeEventListener("plugins-changed", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [windowId]);
  const client = hostConnection.getScreenClient();
  return {
    screenCatalog: hostConnection.get().state === "connected" && catalog?.client === client ? catalog : undefined,
    // Preserve the last observation through transient loss so dismissed causes stay hidden.
    initialNotifications: notifications?.initial,
    pluginUpdates: !client || notifications?.client === client ? notifications?.updates ?? [] : [],
    pluginNotifications: !client || notifications?.client === client ? notifications?.items ?? [] : [],
  };
}

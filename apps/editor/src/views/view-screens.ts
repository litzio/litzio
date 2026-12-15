import { useEffect, useState } from "react";
import { hostConnection, type HostClient } from "../host-client.ts";
import { viewRequest, type ViewScreen, type HostPluginNotification } from "./view-api.ts";
export function useViewScreens() {
  const [catalog, setCatalog] = useState<{ client: HostClient; screens: ViewScreen[] }>();
  const [notifications, setNotifications] = useState<{ client: HostClient; items: HostPluginNotification[]; initial: boolean }>();
  useEffect(() => {
    let controller: AbortController;
    let refreshing = false;
    let initial = true;
    const availableClient = () => hostConnection.get().state === "connected" ? hostConnection.getScreenClient() : undefined;
    const refresh = () => {
      controller?.abort(); controller = new AbortController();
      const signal = controller.signal;
      const client = availableClient();
      if (!client) { refreshing = false; setCatalog(undefined); return; }
      refreshing = true;
      void viewRequest(client, { action: "screens", screenCode: false }, signal).then(value => {
        if (signal.aborted) return;
        setCatalog({ client, screens: value.screens ?? [] });
        setNotifications({ client, items: value.notifications ?? [], initial });
        initial = false;
      }).catch(() => { if (!signal.aborted) setCatalog(undefined); }).finally(() => { if (!signal.aborted) refreshing = false; });
    };
    let previous = availableClient();
    const unsubscribe = hostConnection.subscribe(() => {
      const next = availableClient();
      if (next !== previous) { previous = next; initial = true; refresh(); }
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
  }, []);
  const client = hostConnection.getScreenClient();
  return {
    screenCatalog: hostConnection.get().state === "connected" && catalog?.client === client ? catalog : undefined,
    // Preserve the last observation through transient loss so dismissed causes stay hidden.
    initialNotifications: notifications?.initial,
    pluginNotifications: !client || notifications?.client === client ? notifications?.items ?? [] : [],
  };
}

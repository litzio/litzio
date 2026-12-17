import type { ScreenCheck } from "../../shared/screen-check.ts";
import { useEffect, useRef, useState } from "react";
import { hostConnection, type HostClient } from "../host-client.ts";
import { viewRequest, type ViewResult, type PluginUpdate, type ViewScreen, type HostPluginNotification } from "./view-api.ts";

export type ScreenCatalog = { client: HostClient; screens: ViewScreen[]; onRepeat: Set<() => void> };
type Notifications = { badges: ViewResult["badges"]; client: HostClient; items: HostPluginNotification[]; updates: PluginUpdate[]; initial: boolean };
type Observation = { catalog?: ScreenCatalog; notifications?: Notifications };

export function observeScreens(previous: Observation, client: HostClient, value: ViewResult, initial: boolean) {
  const screens = value.screens ?? [], items = value.notifications ?? [], updates = value.updates ?? [];
  const { catalog, notifications } = previous;
  return {
    catalog: catalog?.client === client && JSON.stringify(catalog.screens) === JSON.stringify(screens)
      ? catalog : { client, screens, onRepeat: new Set<() => void>() },
    notifications: notifications?.client === client && notifications.initial === initial &&
      JSON.stringify(notifications.badges) === JSON.stringify(value.badges) &&
      JSON.stringify(notifications.items) === JSON.stringify(items) && JSON.stringify(notifications.updates) === JSON.stringify(updates)
      ? notifications : { client, items, updates, initial, badges: value.badges },
  };
}

export function useViewScreens(windowId: string | undefined, onCheck: (request: ScreenCheck, screens: ViewScreen[], client: HostClient) => void) {
  const receive = useRef(onCheck);
  receive.current = onCheck;
  const [catalog, setCatalog] = useState<ScreenCatalog>();
  const [notifications, setNotifications] = useState<Notifications>();
  useEffect(() => {
    let last: Observation = {};
    const clearCatalog = () => { last.catalog = undefined; setCatalog(undefined); };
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
      if (!client) { refreshing = false; clearCatalog(); return; }
      refreshing = true;
      const receiver = windowId ? { openWindow: windowId, openTake: document.visibilityState === "visible" } : {};
      void viewRequest(client, { action: "screens", screenCode: false, ...receiver }, signal).then(value => {
        if (signal.aborted) return;
        const next = observeScreens(last, client, value, initial);
        if (next.catalog !== last.catalog) setCatalog(next.catalog);
        else for (const retry of next.catalog.onRepeat) retry();
        if (next.notifications !== last.notifications) setNotifications(next.notifications);
        last = next;
        initial = false;
        if (value.check && windowId) receive.current(value.check, value.screens ?? [], client);
      }).catch(() => { if (!signal.aborted) clearCatalog(); }).finally(() => {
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
    pluginBadges: notifications?.client === client ? notifications?.badges : undefined,
    pluginUpdates: !client || notifications?.client === client ? notifications?.updates ?? [] : [],
    pluginNotifications: !client || notifications?.client === client ? notifications?.items ?? [] : [],
  };
}

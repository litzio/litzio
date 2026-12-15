import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { Notification } from "./notification-center.tsx";
import { i18n } from "../../i18n.ts";

const NEWS_DURATION_MS = 5000;

export function nextPluginNews(
  visible: Notification[], previous: string[], pending: string[],
  listOpen: boolean, deferred: boolean, visiblePlugins: string[],
) {
  if (listOpen) return [];
  const eligible = visible.filter(item => item.plugin && item.severity === "info" &&
    (deferred || !visiblePlugins.includes(item.plugin)));
  // Keep arrival order across independent producers, even when their registry order differs.
  const retained = pending.filter(id => eligible.some(item => item.id === id));
  const added = eligible.filter(item => !item.initial && !previous.includes(item.id));
  return [...retained, ...added.map(item => item.id)];
}

export function pluginNewsRow(entries: Notification[], showList: () => void): Notification {
  const latest = entries.at(-1)!;
  const message = entries.length === 1 ? latest.message : i18n.t("{{count}} new notifications", { count: entries.length });
  if (entries.some(item => item.plugin !== latest.plugin)) {
    return { id: latest.id, message, severity: "info", actionLabel: i18n.t("Show notifications"), reveal: showList };
  }
  if (latest.openScreen) return { ...latest, message, actionLabel: i18n.t("Open plugin screen"), reveal: latest.openScreen };
  return { ...latest, message };
}

/** Keep the live announcement concise while showing the latest message on the card. */
export function pluginNewsCard(entries: Notification[], showList: () => void): Notification {
  const row = pluginNewsRow(entries, showList);
  if (entries.length === 1) return row;
  const latest = entries.at(-1)!;
  const count = i18n.t("pluginNewsCount", { count: entries.length });
  return {
    ...row,
    context: row.context ? `${row.context} · ${count}` : count,
    message: !row.plugin && latest.context ? `${latest.context}: ${latest.message}` : latest.message,
  };
}

export function usePluginNews(settingsOpen: boolean) {
  const [ids, setIds] = useState<string[]>([]);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [away, setAway] = useState(() => typeof document !== "undefined" && (document.hidden || !document.hasFocus()));
  const card = useRef<HTMLElement>(null);
  const [exiting, setExiting] = useState<string[]>([]);
  useLayoutEffect(() => {
    const update = () => setAway(document.hidden || !document.hasFocus());
    update();
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  const deferred = settingsOpen || away;
  const active = ids.length > 0 && !deferred;
  const latest = ids.at(-1);
  const expire = useEffectEvent(() => {
    setExiting(ids);
    setIds([]);
  });
  // Keep the expired row inert only for its upward transition.
  useLayoutEffect(() => {
    if (!exiting.length) return;
    const animations = card.current?.getAnimations() ?? [];
    if (!animations.length || active) { setExiting([]); return; }
    let cancelled = false;
    void Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
      if (!cancelled) setExiting([]);
    });
    return () => { cancelled = true; };
  }, [exiting, active]);
  useLayoutEffect(() => {
    if (!active) {
      setHover(false);
      setFocus(false);
      return;
    }
    if (hover || focus) return;
    const timer = window.setTimeout(expire, NEWS_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [active, latest, hover, focus]);
  return { ids, setIds, active, deferred, setHover, setFocus, exiting, card };
}

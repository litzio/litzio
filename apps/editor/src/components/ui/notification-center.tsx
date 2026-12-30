import { createContext, useCallback, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode, type CSSProperties, type KeyboardEventHandler, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { Bell, ChevronDown, ChevronRight, CircleAlert, Info, TriangleAlert, X } from "lucide-react";
import { nextPluginNews, pluginNewsCard, pluginNewsRow, usePluginNews } from "./plugin-news.ts";
import { Button } from "./button.tsx";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { Popover, PopoverContent } from "./popover.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "./tooltip.tsx";
import { i18n } from "../../i18n.ts";

export type Notification = {
  id: string; message: string; severity: "info" | "warning" | "error";
  actionLabel?: string;
  autoExpand?: boolean;
  showRequest?: number;
  plugin?: string;
  initial?: boolean;
  openScreen?(): void;
  reveal?(): void;
  render?(): ReactNode;
  /** Changes to details/navigation, without treating them as a new cause. */
  revision?: string;
  testId?: string;
  context?: string;
  dismissLabel?: string;
};
type RegisteredNotification = Notification & { source?: string };
type Register = (source: string, items?: Notification[]) => void;
const Registry = createContext<Register>(() => {});
const Items = createContext<RegisteredNotification[]>([]);
export const NotificationScope = createContext<{ name: string; plugin?: string; openScreen?(): void; reveal(action: () => void): void } | null>(null);

/** In-memory UI state owned by this App instance; never part of document/recovery state. */
export function NotificationProvider({ children }: { children: ReactNode }) {
  const [sources, setSources] = useState<Record<string, RegisteredNotification[]>>({});
  const register = useCallback<Register>((source, items) => setSources(previous => {
    const next = { ...previous };
    if (items?.length) next[source] = items.map(item => ({ ...item, source }));
    else delete next[source];
    return next;
  }), []);
  return <Registry value={register}><Items value={Object.values(sources).flat()}>{children}</Items></Registry>;
}

type NewsOptions = {
  settingsOpen?: boolean; visiblePlugins?: string[];
  /** The plugin's Activity bar icon; nothing when the window does not know one. */
  pluginIcon?(plugin: string): ReactNode;
};

/**
 * Keep the history boundary outside the shell. The button is placed over its reserved Activity bar
 * slot (coordinates set by the shell); only automatic cards use panel geometry.
 */
export function ShellNotificationCenter({ ref, fullscreen, panelWidth, documentPanelWidth, onKeyDown, ...news }: NewsOptions & { ref?: Ref<HTMLDivElement>; fullscreen?: boolean; panelWidth: string; documentPanelWidth?: number; onKeyDown?: KeyboardEventHandler<HTMLDivElement> }) {
  return <div ref={ref} className="shell-notifications" data-fullscreen={fullscreen || undefined} onKeyDown={onKeyDown} style={{ "--notification-panel-width": panelWidth, "--document-panel-width": documentPanelWidth ? `${documentPanelWidth}px` : undefined } as CSSProperties}><NotificationCenter items={useContext(Items)} {...news} /></div>;
}

/** Settings reports its own operation errors inside the modal focus boundary. */
export function SettingsNotifications() {
  const items = useContext(Items);
  return items.length ? <div className="settings-notifications"><NotificationCenter items={items} inSettings /></div> : null;
}

/** Callbacks read the latest source render, while registry updates follow observable content. */
export function useNotifications(items: Notification[]) {
  const register = useContext(Registry);
  const scope = useContext(NotificationScope);
  const source = useId();
  const latest = useRef({ items, scope });
  latest.current = { items, scope };
  const signature = JSON.stringify([scope?.name, items.map(({ id, message, severity, revision, testId, dismissLabel, actionLabel, reveal, context, showRequest, autoExpand, plugin, initial, openScreen }) =>
    [id, message, severity, revision, testId, dismissLabel, actionLabel, !!reveal, context, showRequest, autoExpand, plugin, initial, !!openScreen])]);
  useLayoutEffect(() => {
    register(source, items.map((item, index) => ({ ...item, id: `${source}:${item.id}`,
      context: scope?.name ?? item.context,
      render: item.render ? () => latest.current.items[index]?.render?.() : undefined,
      reveal: item.reveal ? () => {
        const current = latest.current;
        const action = () => current.items[index]?.reveal?.();
        if (current.scope) current.scope.reveal(action); else action();
      } : undefined,
    })));
  }, [register, source, signature]);
  useLayoutEffect(() => () => register(source), [register, source]);
}

export function NotificationSource({ items }: { items: Notification[] }) { useNotifications(items); return null; }

const severityIcons = { info: Info, warning: TriangleAlert, error: CircleAlert };

function expandsAutomatically(item: Notification) {
  return item.autoExpand ?? (item.severity !== "info" || !!item.actionLabel);
}

/** Warnings/errors and explicitly named actions expand once without moving focus. */
export function NotificationCenter({ items, inSettings = false, settingsOpen = false, visiblePlugins = [], pluginIcon }: NewsOptions & { items: RegisteredNotification[]; inSettings?: boolean }) {
  useTranslation();
  const scopedListId = useId();
  const listId = inSettings ? scopedListId : "notification-list";
  const toggle = useRef<HTMLButtonElement>(null);
  const [outlet, setOutlet] = useState<HTMLElement | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const returnFocus = useRef(false);
  const previousCount = useRef(0);
  const dismissed = useRef(false);
  const [openGroups, setOpenGroups] = useState<string[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [presentation, setPresentation] = useState<"closed" | "automatic" | "manual">(() =>
    items.some(expandsAutomatically) ? "automatic" : "closed");
  const expanded = presentation !== "closed";
  const news = usePluginNews(settingsOpen);
  useLayoutEffect(() => {
    if (inSettings || (presentation !== "automatic" && !news.active)) return;
    const collapse = (event: PointerEvent) => {
      if (!(event.target instanceof Element && event.target.matches(".web-area canvas[data-capture]"))) return;
      setPresentation("closed");
      news.setIds([]);
    };
    document.addEventListener("pointerdown", collapse, true);
    return () => document.removeEventListener("pointerdown", collapse, true);
  }, [inSettings, presentation, news.active, news.setIds]);
  const [manualMounted, setManualMounted] = useState(false);
  const [announcement, setAnnouncement] = useState<{ sequence: number; text: string }>();
  const previous = useRef<string[]>([]);
  // A source action can reopen a dismissed row without duplicating it or its exit animation.
  const requests = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const next = new Map(items.map(item => [item.id, item.showRequest ?? 0]));
    const requested = items.find(item => item.showRequest && requests.current.get(item.id) !== item.showRequest);
    requests.current = next;
    if (requested && !inSettings) {
      setHidden(ids => ids.filter(id => id !== requested.id));
      setPresentation(value => value === "manual" ? value : "automatic");
    }
  }, [items, inSettings]);
  const visible = items.filter(item => !hidden.includes(item.id));
  // Retain only the presentation of removed rows until CSS transitions finish.
  // Live counts, announcements and actions continue to use visible/source items.
  const [presented, setPresented] = useState(visible);
  const reducedMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Source updates are live immediately. Only removed rows may be retained, and
  // reduced motion removes them in the same render rather than a later microtask.
  const displayed = [...visible, ...presented.filter(item => !reducedMotion && !visible.some(next => next.id === item.id))];
  useLayoutEffect(() => {
    setPresented(previous => !list.current ? visible : [...visible, ...previous.filter(item => !reducedMotion && !visible.some(next => next.id === item.id))]);
  }, [items, hidden, reducedMotion]);
  useLayoutEffect(() => {
    let cancelled = false;
    const exiting = [...(list.current?.querySelectorAll<HTMLElement>("li[data-ending-style]") ?? [])];
    const animations = exiting.flatMap(element => element.getAnimations());
    if (exiting.length) Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
      if (!cancelled) setPresented(previous => previous.filter(item => visible.some(next => next.id === item.id)));
    });
    return () => { cancelled = true; };
  }, [presented, visibleIdsForMotion(visible)]);
  // testId already identifies typed producers. Generic errors/standing warnings
  // need their message too, so unrelated causes are not presented as one kind.
  const groups = new Map<string, RegisteredNotification[]>();
  for (const item of displayed) {
    const kind = item.testId && !["error", "notice", "writeability-warning"].includes(item.testId) ? item.testId : item.message;
    const key = JSON.stringify([item.source, item.context, item.severity, kind]);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const visibleIds = JSON.stringify(visible.map(item => item.id));
  useLayoutEffect(() => {
    if (!visible.length && previousCount.current) {
      setPresentation("closed");
      if (dismissed.current || list.current?.contains(document.activeElement)) toggle.current?.focus();
    } else if (dismissed.current) {
      if (visibleIdsForMotion(displayed) !== visibleIds) return;
      list.current?.querySelector<HTMLButtonElement>("li:not([inert]) button")?.focus();
    }
    dismissed.current = false;
    previousCount.current = visible.length;
  }, [visibleIds, presented]);
  const dismiss = (entries: Notification[]) => {
    if (news.active) toggle.current?.focus();
    else dismissed.current = true;
    setHidden(value => [...value, ...entries.map(item => item.id)]);
  };
  const severity = visible.some(item => item.severity === "error") ? "error" : visible.some(item => item.severity === "warning") ? "warning" : "info";
  const label = i18n.t(severity === "error" ? "Error" : severity === "warning" ? "Warning" : "Information");
  const accessibleLabel = visible.length ? i18n.t("Notifications: {{severity}}, {{count}}", { severity: label, count: visible.length }) : i18n.t("Notifications: none");
  const unannounced = useRef<string[]>([]);
  const showList = () => { setManualMounted(true); setPresentation("manual"); };
  const newsEntries = (ids: string[]) => ids.flatMap(id => visible.find(item => item.id === id) ?? []);
  const causes = JSON.stringify(items.map(item => [item.id, item.severity]));
  useLayoutEffect(() => {
    // Removed producers must not leave their transient progress in the live region.
    if (!items.length) setAnnouncement(undefined);
    const ids = items.map(item => item.id);
    if (hidden.some(id => !ids.includes(id))) setHidden(hidden.filter(id => ids.includes(id)));
    const added = visible.filter(item => !previous.current.includes(item.id));
    const automatic = added.some(expandsAutomatically);
    if (automatic) setPresentation(value => value === "manual" ? value : "automatic");
    const next = nextPluginNews(visible, previous.current, news.ids, expanded || automatic || inSettings, news.deferred, visiblePlugins);
    news.setIds(next);
    const fresh = next.filter(id => !previous.current.includes(id) || unannounced.current.includes(id));
    unannounced.current = news.deferred ? fresh : [];
    const announceNews = fresh.length > 0 && !news.deferred;
    if (announceNews || added.some(item => !next.includes(item.id))) {
      const text = announceNews ? pluginNewsRow(newsEntries(next), showList).message :
        added.filter(item => item.actionLabel && expandsAutomatically(item))
          .map(item => `${item.message} · ${item.actionLabel}`).join(". ") || accessibleLabel;
      setAnnouncement(value => ({ sequence: (value?.sequence ?? 0) + 1, text }));
    }
    previous.current = ids;
  }, [causes, visibleIds, expanded, news.deferred, JSON.stringify(visiblePlugins)]);
  const entries = newsEntries(news.active ? news.ids : news.exiting);
  const newsRow = !expanded && !manualMounted && entries.length ? pluginNewsCard(entries, showList) : undefined;
  const contents = (
    <ul ref={list} hidden={!expanded && !manualMounted} id={listId} aria-label={i18n.t("Notifications")}>{Array.from(groups, ([key, entries]) => {
      const rows = entries.map(item => <NotificationRow key={item.id} item={item} showContext={entries.length === 1}
        ending={!visible.some(next => next.id === item.id)} onDismiss={() => dismiss([item])} />);
      if (entries.length === 1) return rows;
      const first = entries[0]!;
      const kind = i18n.t(first.testId === "numbering-warning" ? "Numbering warnings" : first.testId === "mermaid-error" ? "Mermaid errors" : first.severity === "error" ? "Error" : first.severity === "warning" ? "Warning" : "Information");
      const summary = i18n.t("{{kind}} · {{count}}", { kind, count: entries.length });
      return <NotificationGroup key={key} summary={summary} context={first.context} severity={first.severity}
        expanded={openGroups.includes(key)} onToggle={() => setOpenGroups(value => value.includes(key) ? value.filter(entry => entry !== key) : [...value, key])}
        onDismiss={() => dismiss(entries)}>{rows}</NotificationGroup>;
    })}{visible.length ? null : <li>{i18n.t("No notifications")}</li>}</ul>
  );
  return <>
    <div className="sr-only" aria-live="polite" aria-atomic="true" data-testid="notification-announcement">
      {announcement ? <span key={announcement.sequence}>{announcement.text}</span> : null}
    </div>
    <Popover open={presentation === "manual"} onOpenChange={(next, details) => {
      if (next && presentation === "automatic") { details.cancel(); setPresentation("closed"); return; }
      // Notifications remain readable while a named action or keyboard returns to the document.
      // Outside pointer dismissal, the bell and Escape still close the nonmodal list.
      if (!next && details.reason === "focus-out") { details.cancel(); return; }
      returnFocus.current = !next && details.reason === "escape-key" && !!list.current?.contains(document.activeElement);
      if (next) setManualMounted(true);
      setPresentation(next ? "manual" : "closed");
    }} onOpenChangeComplete={next => { if (!next) setManualMounted(false); }} modal={false}>
    <aside ref={setOutlet} className="notification-center" data-severity={visible.length ? severity : undefined} aria-label={i18n.t("Notifications")} data-presentation={presentation}>
    <Tooltip><TooltipTrigger render={<PopoverPrimitive.Trigger
      aria-expanded={expanded} aria-controls={expanded ? listId : undefined}
      aria-haspopup={presentation === "automatic" ? false : "dialog"}
      render={<Button ref={toggle} size="icon-sm" variant="ghost"
        aria-label={i18n.t("Notifications")} aria-description={accessibleLabel} />} />}>
      <Bell />{visible.length ? <span className="notification-count" aria-hidden="true">{visible.length}</span> : null}
    </TooltipTrigger><TooltipContent side="right">{i18n.t("Notifications")}</TooltipContent></Tooltip>
    {newsRow ? <section key="news" className="notification-auto notification-news" ref={news.card} aria-label={i18n.t("Notifications")}
      hidden={!news.active} inert={!news.active}
      onMouseEnter={() => news.setHover(true)} onMouseLeave={() => news.setHover(false)}
      onFocus={() => news.setFocus(true)} onBlur={event => news.setFocus(event.currentTarget.contains(event.relatedTarget))}>
      <ul><NotificationRow item={newsRow} showContext ending={false}
        newsIcon={(newsRow.plugin && pluginIcon?.(newsRow.plugin)) || <Bell />} onDismiss={() => dismiss(entries)} /></ul>
    </section> : presentation === "manual" || manualMounted ? <PopoverContent anchor={toggle} portalContainer={outlet} side={inSettings ? "bottom" : "right"} align="end"
      // The shell aligns the list with the automatic cards: its offset clears the Activity bar edge.
      sideOffset={() => parseFloat(outlet ? getComputedStyle(outlet).getPropertyValue("--notification-list-offset") : "") || 8}
      collisionAvoidance={{ side: "none", align: "shift", fallbackAxisSide: "none" }}
      initialFocus={false} finalFocus={() => {
        const target = returnFocus.current ? toggle.current : false;
        returnFocus.current = false;
        return target;
      }} className="notification-popover" aria-label={i18n.t("Notifications")}>
    {contents}
    </PopoverContent> : <section className="notification-auto" hidden={presentation !== "automatic"} aria-label={i18n.t("Notifications")}>{contents}</section>}

  </aside></Popover></>;
}

function NotificationRow({ item, ending, showContext, newsIcon, onDismiss }: {
  item: Notification; ending: boolean; newsIcon?: ReactNode; showContext: boolean; onDismiss(): void;
}) {
  return <li data-severity={item.severity} data-ending-style={ending ? "" : undefined} inert={ending} aria-hidden={ending || undefined}>
    {newsIcon ? <>
      <span className="notification-news-icon" aria-hidden="true">{newsIcon}</span>
      <Tooltip>
        <TooltipTrigger render={<span tabIndex={0} className="notification-news-text" />}>
          {item.context ? <span className="type-helper">{item.context}</span> : null}
          <span className="type-body">{item.message}</span>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="wrap-anywhere">{[item.context, item.message].filter(Boolean).join(" · ")}</TooltipContent>
      </Tooltip>
      {item.reveal ? <Button size="sm" variant="outline" aria-label={item.actionLabel} onClick={item.reveal}>
        {item.plugin ? i18n.t("Open") : item.actionLabel}
      </Button> : null}
    </> : <>
      <NotificationSeverity severity={item.severity} />
      <div className="notification-content">
        {showContext && item.context ? <p className="notification-context">{item.context}</p> : null}
        <div data-testid={!ending ? item.testId : undefined} role={ending ? undefined : item.severity === "error" && !item.actionLabel ? "alert" : "status"}>
          {item.render ? item.render() : <p>{item.message}</p>}
          {item.reveal ? <Button className="notification-reveal" size="sm" variant="outline" onClick={item.reveal}>{item.actionLabel ?? i18n.t("Go to problem")}</Button> : null}
        </div>
      </div>
    </>}
    <Button size="icon-sm" variant="ghost" aria-label={item.dismissLabel ?? i18n.t("Dismiss notification")}
      onClick={onDismiss}><X /></Button>
  </li>;
}

function NotificationGroup({ summary, context, severity, expanded, onToggle, onDismiss, children }: {
  summary: string; context?: string; severity: Notification["severity"]; expanded: boolean;
  onToggle(): void; onDismiss(): void; children: ReactNode;
}) {
  const id = useId();
  return <li className="notification-group" data-severity={severity}>
    <div>
      <div className="notification-group-heading">
        <NotificationSeverity severity={severity} />
        <div className="notification-content">
          {context ? <p className="notification-context">{context}</p> : null}
          <Button size="sm" variant="ghost" aria-expanded={expanded} aria-controls={id} onClick={onToggle}>
            {expanded ? <ChevronDown /> : <ChevronRight />}{summary}
          </Button>
        </div>
        <Button size="icon-sm" variant="ghost" aria-label={i18n.t("Dismiss group: {{summary}}", { summary })} onClick={onDismiss}><X /></Button>
      </div>
      <ul id={id} hidden={!expanded} aria-label={summary}>{children}</ul>
    </div>
  </li>;
}

function NotificationSeverity({ severity }: { severity: Notification["severity"] }) {
  const Icon = severityIcons[severity];
  const label = i18n.t(severity === "error" ? "Error" : severity === "warning" ? "Warning" : "Information");
  return <span className="notification-severity" data-severity={severity}><Icon aria-hidden="true" /><span className="sr-only">{label}</span></span>;
}

function visibleIdsForMotion(items: Notification[]) { return JSON.stringify(items.map(item => item.id)); }

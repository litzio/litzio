import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import type { PluginBadge } from "@litzio/plugin-sdk";
import { useTranslation } from "react-i18next";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { Ellipsis, Files as FilesIcon, MessageSquare, Moon, Settings, Sun } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Popover, PopoverContent } from "@/components/ui/popover.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip.tsx";
import { HostStatus } from "../components/HostStatus.tsx";
import { hostConnection } from "../host-client.ts";
import { i18n } from "../i18n.ts";
import { ACTIVITY_ORDER_KEY, readActivityOrder, writeActivityOrder, THEME_LABELS, type ThemePreference } from "../preferences.ts";
import { desktopConnection } from "../desktop-connection.ts";
import { DesktopMenu } from "./DesktopDaemon.tsx";
import type { AssistantButtonStatus } from "./AssistantPanel.tsx";
import { assistantStatusLabel } from "./TopBar.tsx";

function badgeCount(count: number) { return count > 99 ? "99+" : String(count); }

function badgeLabel(label: string, badge?: PluginBadge) {
  if (!badge) return label;
  const tone = badge.tone === "error" ? i18n.t("Error") : badge.tone === "warning" ? i18n.t("Warning") : undefined;
  return [label, badge.count ? badgeCount(badge.count) : undefined, tone ?? (badge.count ? undefined : i18n.t("Has notifications"))].filter(Boolean).join(" · ");
}

function ActivityBadge({ badge }: { badge?: PluginBadge }) {
  return badge ? <span aria-hidden="true" className="activity-badge" data-wide={badge.count && badge.count > 9 ? "" : undefined} data-tone={badge.tone ?? "info"}>{badge.count ? badgeCount(badge.count) : null}</span> : null;
}

/** A task tab entry, pinned above the separator or in the middle group. */
export type ActivityItem = { badge?: PluginBadge; id: string; label: string; icon: ReactNode; active?: boolean; loading?: boolean; run(returnFocus: HTMLElement): void };

type ActivityBarProps = {
  explorerOpen: boolean;
  onExplorer(): void;
  /** The Explorer item: the focus-return target when the Explorer overlay or a task closes. */
  explorerRef: RefObject<HTMLButtonElement | null>;
  /** The Assistant roster view of the Sidebar, below Explorer, with the conversations' combined status. */
  assistant?: { open: boolean; status: AssistantButtonStatus; onToggle(): void; ref: RefObject<HTMLButtonElement | null> };
  pinnedItem: ActivityItem;
  items: (ActivityItem & { plugin: string })[];
  itemsDisabled?: boolean;
  theme: ThemePreference;
  onThemeChange(theme: ThemePreference): void;
  /** App Settings. Names the control focus returns to. */
  onSettings(returnFocus: HTMLElement): void;
  settingsActive: boolean;
  settingsDisabled?: boolean;
  updateVersion?: string;
  /** Reserved place of the window notification button, which stays outside the shell history boundary. */
  notificationSlot?: RefObject<HTMLSpanElement | null>;
};

const ACTIVITY_TYPE = "application/x-litzio-activity";

/** Keep absent plugins in their saved slots, even across another reorder. */
export function activityOrder(saved: string[], available: string[], move?: { from: number; to: number }) {
  const present = new Set(available);
  const all = [...new Set([...saved, ...available])];
  const visible = all.filter(id => present.has(id));
  if (move) {
    const [id] = visible.splice(move.from, 1);
    visible.splice(move.to, 0, id!);
  }
  let index = 0;
  return { visible, saved: all.map(id => present.has(id) ? visible[index++]! : id) };
}

const MORE = "more";

const NOTIFICATIONS = ".notification-center > button";

/**
 * Up/Down/Home/End between the bar's items. The window notification button is outside the shell
 * (and this toolbar's DOM), so it joins at its reserved slot and keeps its own Tab stop.
 */
export function moveActivityFocus(event: React.KeyboardEvent) {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
  const bar = document.querySelector<HTMLElement>(".activity-bar");
  const bell = document.querySelector<HTMLElement>(NOTIFICATIONS);
  const from = event.target === bell ? bell : (event.target as Element).closest<HTMLElement>("[data-activity-id]");
  if (!bar || !from || (from !== bell && !bar.contains(from))) return;
  const nodes = [...bar.querySelectorAll<HTMLElement>("[data-activity-id], [data-notification-slot]")]
    .map(node => node.hasAttribute("data-notification-slot") ? bell : node)
    .filter((node): node is HTMLElement => !!node && !!node.getClientRects().length && !node.closest("[inert]") && !(node as HTMLButtonElement).disabled);
  const index = nodes.indexOf(from);
  if (index < 0) return;
  const next = event.key === "Home" ? 0 : event.key === "End" ? nodes.length - 1
    : (index + (event.key === "ArrowDown" ? 1 : -1) + nodes.length) % nodes.length;
  event.preventDefault();
  nodes[next]?.focus();
}

/**
 * Always-visible left bar: Sidebar views, a pinned task, screen entries, then Notifications, Settings, Color mode, Desktop menu and
 * connection status. One Tab stop; Up/Down/Home/End move between items (roving tabindex).
 */
export function ActivityBar({ explorerOpen, onExplorer, explorerRef, assistant, pinnedItem, items: screens, itemsDisabled, theme, onThemeChange, onSettings, settingsActive, settingsDisabled, updateVersion, notificationSlot }: ActivityBarProps) {
  const { i18n: language } = useTranslation();
  useSyncExternalStore(hostConnection.subscribe, hostConnection.snapshot, hostConnection.snapshot);
  const group = useRef<HTMLDivElement>(null);
  const [saved, setSaved] = useState(readActivityOrder);
  useLayoutEffect(() => {
    function sync(event: StorageEvent) {
      if (event.storageArea === window.localStorage && (event.key === null || event.key === ACTIVITY_ORDER_KEY)) setSaved(readActivityOrder());
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const byPlugin = new Map(screens.map(item => [item.plugin, item]));
  const available = [...byPlugin.keys()];
  const items = activityOrder(saved, available).visible.map(id => byPlugin.get(id)!);
  const [fit, setFit] = useState(items.length);
  const [current, setCurrent] = useState("explorer");
  const itemKey = items.map(item => `${item.id}\u0000${item.label}`).join("\u0001");
  // Items that do not fit the window height move into More. Heights differ by label lines. Hiding the
  // names in Settings (root dataset) shrinks the Explorer item, so this group grows and is measured again.
  useLayoutEffect(() => {
    const element = group.current;
    if (!element) return;
    const measure = () => {
      const gap = parseFloat(getComputedStyle(element).rowGap) || 0;
      const heights = [...element.querySelectorAll<HTMLElement>(":scope > [data-activity-item]")].map(node => node.offsetHeight);
      const available = element.clientHeight;
      const total = heights.reduce((sum, height) => sum + height, 0) + gap * Math.max(0, heights.length - 1);
      if (total <= available) { setFit(heights.length); return; }
      // More has one label line, like the Explorer item.
      let used = explorerRef.current?.offsetHeight ?? 0, count = 0;
      while (count < heights.length && used + heights[count]! + gap <= available) { used += heights[count]! + gap; count++; }
      setFit(count);
    };
    measure();
    let frame = 0;
    const observer = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); });
    observer.observe(element);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [itemKey, language.language, explorerRef]);
  const source = useRef<string | null>(null);
  const [line, setLine] = useState<React.CSSProperties>();
  function endDrag() {
    source.current = null;
    setLine(undefined);
  }
  useLayoutEffect(endDrag, [itemKey, fit, itemsDisabled]);

  function dragTarget(event: React.DragEvent<HTMLDivElement>) {
    if (!source.current || itemsDisabled || !event.dataTransfer.types.includes(ACTIVITY_TYPE)) return;
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(":scope > [draggable=true]")];
    const from = rows.findIndex(row => row.dataset.activityId === source.current);
    if (from < 0) return;
    const boxes = rows.map(row => row.getBoundingClientRect());
    const y = event.clientY;
    if (y < boxes[0]!.top || y > boxes.at(-1)!.bottom) return;
    const next = boxes.findIndex(box => y < box.top + box.height / 2);
    const slot = next < 0 ? rows.length : next;
    const to = slot > from ? slot - 1 : slot;
    if (from === to) return;
    const edge = boxes[slot]?.top ?? boxes.at(-1)!.bottom;
    return { from, to, line: { left: boxes[0]!.left, top: edge - 1, width: boxes[0]!.width, height: 2 } };
  }
  const overflow = fit < items.length;
  const desktop = typeof window !== "undefined" ? window.litzioDesktop : undefined;
  const connection = useSyncExternalStore(desktopConnection.subscribe, desktopConnection.get, desktopConnection.get);
  const [reveal, setReveal] = useState(0);
  const runtime = hostConnection.get();
  const failed = desktop && (connection.phase === "disconnected" || (connection.phase === "connected" && runtime.state === "disconnected"));
  const stops = ["explorer", ...(assistant ? ["assistant"] : []),
    ...(itemsDisabled ? [] : [pinnedItem.id, ...items.slice(0, fit).map(item => item.id)]), ...(overflow && !itemsDisabled ? [MORE] : []),
    ...(settingsDisabled ? [] : ["settings"]), "theme", ...(desktop ? ["desktop"] : []), ...(failed ? ["connection"] : [])];
  const stop = stops.includes(current) ? current : "explorer";
  const tabIndex = (id: string) => id === stop ? 0 : -1;
  const account = runtime.state === "connected" ? runtime.identity?.runAs : undefined;
  const settingsLabel = updateVersion ? i18n.t("Settings, new version available") : i18n.t("Settings");
  const themeLabel = `${i18n.t("Color mode")}: ${i18n.t(THEME_LABELS[theme])}`;
  const explorerLabel = i18n.t(explorerOpen ? "Collapse Explorer" : "Expand Explorer");
  const assistantStatus = assistantStatusLabel(assistant?.status);
  const assistantLabel = `${i18n.t(assistant?.open ? "Collapse Assistant roster" : "Expand Assistant roster")}${assistantStatus ? ` — ${assistantStatus}` : ""}`;
  const itemButton = (item: ActivityItem, hidden: boolean) => <BarItem key={item.id} id={item.id} label={item.label} tabIndex={hidden ? -1 : tabIndex(item.id)}
    hidden={hidden} draggable={!hidden && !itemsDisabled && item !== pinnedItem} disabled={itemsDisabled} active={item.active} loading={item.loading}
    ariaLabel={badgeLabel(item.label, item.badge)}
    tooltip={badgeLabel(item.loading ? `${item.label} · ${i18n.t("Loading")}` : item.label, item.badge)} onClick={event => item.run(event.currentTarget)}>{item.icon}<ActivityBadge badge={item.badge} /></BarItem>;
  return <div className="activity-bar" role="toolbar" aria-orientation="vertical" aria-label={i18n.t("Activity bar")} data-testid="activity-bar"
    onFocus={event => { const id = (event.target as Element).closest<HTMLElement>("[data-activity-id]")?.dataset.activityId; if (id) setCurrent(id); }}
    onKeyDown={moveActivityFocus}>
    <div className="activity-bar-group">
      <BarItem id="explorer" buttonRef={explorerRef} label={i18n.t("Explorer")} tooltip={explorerLabel} ariaLabel={explorerLabel} tabIndex={tabIndex("explorer")}
        selected={explorerOpen} aria-expanded={explorerOpen} aria-controls="sidebar-files" onClick={onExplorer}><FilesIcon aria-hidden="true" /></BarItem>
      {assistant ? <BarItem id="assistant" buttonRef={assistant.ref} label={i18n.t("Assistant")} tooltip={assistantLabel} ariaLabel={assistantLabel} tabIndex={tabIndex("assistant")}
        selected={assistant.open} aria-expanded={assistant.open} aria-controls="sidebar-assistant" onClick={assistant.onToggle}>
        <MessageSquare aria-hidden="true" />
        {assistant.status ? <span className="assistant-status agent-dot" data-status={assistant.status} aria-hidden="true" /> : null}
      </BarItem> : null}
      {itemButton(pinnedItem, false)}
    </div>
    {items.length > 0 && <div className="activity-bar-separator" aria-hidden="true" />}
    <div ref={group} className="activity-bar-group activity-bar-screens"
      onDragStart={event => {
        const row = (event.target as Element).closest<HTMLElement>("[draggable=true][data-activity-item]");
        if (!row || itemsDisabled) { event.preventDefault(); return; }
        source.current = row.dataset.activityId!;
        event.dataTransfer.setData(ACTIVITY_TYPE, source.current);
        event.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={event => {
        const target = dragTarget(event);
        setLine(target?.line);
        if (!target) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }}
      onDragLeave={event => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setLine(undefined);
      }}
      onDragEnd={endDrag}
      onDrop={event => {
        const target = dragTarget(event);
        if (!target || event.dataTransfer.getData(ACTIVITY_TYPE) !== source.current) return;
        event.preventDefault();
        endDrag();
        const order = activityOrder(saved, available, target).saved;
        setSaved(order);
        writeActivityOrder(order);
      }}>
      {line && <div className="editor-tab-drop-indicator" style={line} aria-hidden="true" />}
      {items.slice(0, fit).map(item => itemButton(item, false))}
      {overflow ? <MoreItems fit={fit} items={items} tabIndex={tabIndex(MORE)} disabled={itemsDisabled} /> : null}
      {items.slice(fit).map(item => itemButton(item, true))}
    </div>
    <div className="activity-bar-group activity-bar-preferences">
      <span ref={notificationSlot} className="notification-slot" data-notification-slot="" aria-hidden="true" />
      <IconItem id="settings" label={settingsLabel} tooltip={updateVersion ? i18n.t("New version {{version}} available", { version: updateVersion }) : i18n.t("Settings")}
        tabIndex={tabIndex("settings")} active={settingsActive} disabled={settingsDisabled} data-open-settings="" onClick={event => onSettings(event.currentTarget)}>
        <span className="settings-entry-icon"><Settings aria-hidden="true" />
          {updateVersion ? <span className="settings-update-dot" data-testid="settings-update-dot" aria-hidden="true" /> : null}</span>
      </IconItem>
      <IconItem id="theme" label={themeLabel} tooltip={themeLabel} tabIndex={tabIndex("theme")} onClick={() => onThemeChange(theme === "dark" ? "light" : "dark")}>
        {theme === "dark" ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
      </IconItem>
      {desktop ? <DesktopMenu desktop={desktop} reveal={reveal} tabIndex={tabIndex("desktop")} /> : null}
      {failed ? <Button variant="ghost" size="icon-sm" className="activity-bar-status" data-activity-id="connection"
        aria-label={i18n.t("Disconnected from daemon") + " · " + i18n.t("Connection details")} tabIndex={tabIndex("connection")} onClick={() => setReveal(value => value + 1)}>
        <HostStatus runtime={{ state: "disconnected", failure: runtime.failure }} compact showDetails={false} iconOnly />
      </Button> : <div role="group" className="activity-bar-status" aria-label={`${i18n.t("Background service")} · ${i18n.t("Run as")}${account ? `: ${account}` : ""}`}>
        <HostStatus runtime={runtime} compact showDetails={false} iconOnly />
      </div>}
    </div>
  </div>;
}

type BarItemProps = {
  id: string; label: string; tooltip?: string; ariaLabel?: string; tabIndex: number; hidden?: boolean; disabled?: boolean;
  selected?: boolean; active?: boolean; loading?: boolean; buttonRef?: RefObject<HTMLButtonElement | null>; children: ReactNode;
  onClick(event: React.MouseEvent<HTMLButtonElement>): void;
  draggable?: boolean; "aria-expanded"?: boolean; "aria-controls"?: string;
};

/** An icon with its name below, up to two lines; the full name is the tooltip and accessible name. */
function BarItem({ id, label, tooltip = label, ariaLabel = label, tabIndex, hidden, disabled, selected, active, loading, buttonRef, children, onClick, ...aria }: BarItemProps) {
  return <Tooltip>
    <TooltipTrigger render={<Button ref={buttonRef} variant="ghost" className="activity-bar-item" data-activity-id={id} data-activity-item=""
      data-selected={selected ? "" : undefined} data-active={active ? "" : undefined} aria-current={active ? "page" : undefined}
      aria-label={ariaLabel} aria-description={loading ? i18n.t("Loading") : undefined} data-loading={loading ? "" : undefined} tabIndex={tabIndex} disabled={disabled} inert={hidden} data-overflow={hidden ? "" : undefined} onClick={onClick} {...aria} />}>
      <span className="activity-bar-icon">{children}</span>
      <span className="activity-bar-label" aria-hidden="true">{label}</span>
    </TooltipTrigger>
    <TooltipContent side="right">{tooltip}</TooltipContent>
  </Tooltip>;
}

/** A compact icon-only bottom item. */
function IconItem({ id, label, tooltip, tabIndex, active, disabled, children, onClick, ...rest }: { id: string; label: string; tooltip: string; tabIndex: number; active?: boolean; disabled?: boolean; children: ReactNode;
  onClick(event: React.MouseEvent<HTMLButtonElement>): void; "data-open-settings"?: string }) {
  return <Tooltip>
    <TooltipTrigger render={<Button variant="ghost" size="icon-sm" data-activity-id={id} data-active={active ? "" : undefined}
      aria-current={active ? "page" : undefined} aria-label={label} tabIndex={tabIndex} disabled={disabled} onClick={onClick} {...rest} />}>{children}</TooltipTrigger>
    <TooltipContent side="right">{tooltip}</TooltipContent>
  </Tooltip>;
}

/** More: the searchable list of every screen entry, so the list stays the same whatever the window height. */
function MoreItems({ items, fit, tabIndex, disabled }: { fit: number; items: ActivityItem[]; tabIndex: number; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const hidden = items.slice(fit);
  const tone = (["error", "warning", "info"] as const).find(value =>
    hidden.some(item => item.badge && (item.badge.tone ?? "info") === value));
  const badge = tone ? { tone } : undefined;
  const label = badgeLabel(i18n.t("More"), badge);
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const text = query.trim().toLocaleLowerCase();
    return items.filter(item => item.label.toLocaleLowerCase().includes(text));
  }, [items, query]);
  // Every opening starts from the whole list.
  const choose = (next: boolean) => { setOpen(next); if (!next) setQuery(""); };
  const run = (item: ActivityItem, target: HTMLElement) => { choose(false); item.run(target); };
  return <Popover open={open} onOpenChange={choose}>
    <Tooltip>
      <TooltipTrigger render={<PopoverPrimitive.Trigger render={<Button variant="ghost" className="activity-bar-item" data-activity-id={MORE} data-activity-more=""
        aria-label={label} tabIndex={tabIndex} disabled={disabled} />} />}>
        <span className="activity-bar-icon"><Ellipsis aria-hidden="true" /><ActivityBadge badge={badge} /></span>
        <span className="activity-bar-label" aria-hidden="true">{i18n.t("More")}</span>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
    <PopoverContent side="right" align="end" sideOffset={8} className="activity-more" aria-label={i18n.t("More")}>
      <Input autoFocus aria-label={i18n.t("Search screens")} placeholder={i18n.t("Search screens")} value={query} onChange={event => setQuery(event.target.value)}
        onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing && shown[0]) { event.preventDefault(); run(shown[0], event.currentTarget); } }} />
      <ul className="activity-more-list">
        {shown.map(item => <li key={item.id}>
          <Tooltip>
            <TooltipTrigger render={<Button variant="ghost" size="sm" className="activity-more-item" aria-label={badgeLabel(item.label, item.badge)} data-active={item.active ? "" : undefined} aria-current={item.active ? "page" : undefined}
              data-loading={item.loading ? "" : undefined} aria-description={item.loading ? i18n.t("Loading") : undefined} onClick={event => run(item, event.currentTarget)} />}>
              <span className="activity-bar-icon">{item.icon}</span><span className="activity-more-name">{item.label}</span>
              <ActivityBadge badge={item.badge} />
            </TooltipTrigger>
            <TooltipContent side="right">{badgeLabel(item.label, item.badge)}</TooltipContent>
          </Tooltip>
        </li>)}
        {shown.length ? null : <li className="type-helper activity-more-empty">{i18n.t("No matching screens")}</li>}
      </ul>
    </PopoverContent>
  </Popover>;
}

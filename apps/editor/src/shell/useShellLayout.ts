import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { usePanelWidth, useRememberedSize } from "./panel-width.ts";
import { assistantWidth } from "./AssistantPanel.tsx";
import { usePanelMotion } from "./panel-motion.ts";

// Below the docking width of styles.css the Document panel starts closed and overlays the
// document; at and above it the panel docks. Independent of the Sidebar overlay boundary.
export const SPLIT_GROUP_MIN_WIDTH = 432;
export const SPLIT_DIVIDER_WIDTH = 1;

export type SidebarView = "explorer" | "assistant" | "plugins";

const PANEL_OVERLAY_LAYOUT = "(width < 89rem)";
// CSS custom properties cannot be used in media queries. Both navigation surfaces consume
// this adjustable token through matchMedia and expose their layout as shell classes.
const navigationOverlayLayout = () => `(width < ${getComputedStyle(globalThis.document.documentElement).getPropertyValue("--layout-navigation-overlay-breakpoint").trim()})`;

/**
 * The window's layout: media-query subscriptions, docked/overlay state and docked open memory of
 * the Sidebar (and the view it shows), Document panel and Assistant, their widths and the layout DOM refs.
 * `fileOperationPending` joins the overlaid Assistant in making the rest of the shell inert.
 */
export function useShellLayout({ fileOperationPending, fullscreen, detached }: {
  fileOperationPending: boolean; fullscreen: boolean; detached: boolean;
}) {
  const shell = useRef<HTMLDivElement>(null);
  const slidePanels = usePanelMotion(shell);
  const [assistantOpen, setAssistantOpen] = useState(false);
  /** The user's own opening or closing, which slides; `setAssistantOpen` alone is for what follows another action. */
  const chooseAssistantOpen = (open: boolean) => { if (open !== assistantOpen) slidePanels(); setAssistantOpen(open); };
  const [splitRatio, setSplitRatio] = useRememberedSize("splitRatio", 1);
  const [sidebarSize, setSidebarSize] = usePanelWidth("sidebar");
  const [documentPanelSize, setDocumentPanelSize] = usePanelWidth("document-panel", !detached);
  const [assistantSize, setAssistantSize] = useState(assistantWidth);
  const [assistantOverlay, setAssistantOverlay] = useState(() => matchMedia(navigationOverlayLayout()).matches);
  const assistantReturn = useRef<HTMLElement | null>(null);
  /** `byKey`: closed from the keyboard to go on writing, so the panel is gone at once (DESIGN.md Motion). */
  const closeAssistant = (byKey = false) => { if (!byKey) slidePanels(); setAssistantOpen(false); requestAnimationFrame(() => assistantReturn.current?.focus({ preventScroll: true })); };
  const toggleAssistant = (byKey = false) => {
    if (assistantOpen) closeAssistant(byKey);
    else { assistantReturn.current = globalThis.document.activeElement as HTMLElement; chooseAssistantOpen(true); }
  };
  const sidebarOverlay = assistantOverlay;
  const sidebarLayout = useRef(sidebarOverlay);
  const [sidebarOpen, setSidebarOpen] = useState(() => !matchMedia(navigationOverlayLayout()).matches);
  const dockedSidebarOpen = useRef(true);
  const chooseSidebarOpen = (open: boolean) => {
    if (!sidebarOverlay) dockedSidebarOpen.current = open;
    setSidebarOpen(open);
  };
  // Which view the open Sidebar shows; page memory like its open state, kept while it is closed.
  const [sidebarView, setSidebarView] = useState<SidebarView>("explorer");
  const showSidebarView = (view: SidebarView) => { setSidebarView(view); if (!sidebarOpen) chooseSidebarOpen(true); };
  /** An Activity bar view item: shows its view, or closes the Sidebar when that view is already shown. */
  const toggleSidebarView = (view: SidebarView) => {
    if (!sidebarOpen || sidebarView === view) slidePanels();
    if (sidebarOpen && sidebarView === view) chooseSidebarOpen(false);
    else showSidebarView(view);
  };
  const sidebarToggle = useRef<HTMLButtonElement>(null);
  const pluginToggle = useRef<HTMLButtonElement>(null);
  const assistantToggle = useRef<HTMLButtonElement>(null);
  const sidebarFocus = useRef<"sidebar" | null>(null);
  const closeSidebar = () => { if (!fullscreen) { sidebarFocus.current = "sidebar"; setSidebarOpen(false); } };
  /** Escape or a press outside the overlay, as opposed to `closeSidebar` after another action. */
  const dismissSidebar = () => { if (!fullscreen) slidePanels(); closeSidebar(); };
  useEffect(() => {
    const media = matchMedia(navigationOverlayLayout());
    const change = () => {
      setAssistantOverlay(media.matches);
      if (!fullscreen && sidebarLayout.current !== media.matches) {
        if (media.matches && globalThis.document.activeElement?.closest(".sidebar")) sidebarFocus.current = "sidebar";
        sidebarLayout.current = media.matches;
        setSidebarOpen(media.matches ? false : dockedSidebarOpen.current);
      }
    };
    change();
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, [fullscreen]);
  useEffect(() => {
    if (fullscreen || !sidebarOverlay || !sidebarOpen || assistantOpen) return;
    const outside = (event: PointerEvent) => {
      const target = event.target;
      // Nested Explorer interactions dismiss first so their return target stays visible.
      if (!(target instanceof Element) || target.closest('.sidebar, .activity-bar, .ui-portal, [role="dialog"], [role="menu"]')) return;
      if ([...globalThis.document.querySelectorAll('[role="menu"], [role="dialog"], .sidebar .explorer-name-field')].some(element => element.getClientRects().length)) return;
      dismissSidebar();
    };
    window.addEventListener("pointerdown", outside);
    return () => window.removeEventListener("pointerdown", outside);
  }, [fullscreen, sidebarOverlay, sidebarOpen, assistantOpen]);
  useLayoutEffect(() => {
    const target = sidebarFocus.current === "sidebar" ? (sidebarView === "assistant" ? assistantToggle.current : sidebarView === "plugins" ? pluginToggle.current : null) ?? sidebarToggle.current : null;
    sidebarFocus.current = null;
    // An Activity bar item that closed the overlay stays visible and keeps its focus.
    if (!globalThis.document.activeElement?.closest(".activity-bar")) target?.focus();
  }, [sidebarOpen]);
  const [panelOverlay, setPanelOverlay] = useState(() => globalThis.matchMedia?.(PANEL_OVERLAY_LAYOUT).matches ?? false);
  // Page state only: open when docked, closed (and overlaying when opened) below the docking width.
  const [panelOpen, setPanelOpen] = useState(!detached && !panelOverlay);
  // Only explicit docked choices survive layout changes; overlays always start closed.
  const dockedPanelOpen = useRef<boolean | undefined>(undefined);
  const choosePanelOpen = (open: boolean) => {
    slidePanels();
    if (!panelOverlay) dockedPanelOpen.current = open;
    setPanelOpen(open);
  };
  const toggleOutline = () => {
    if (assistantOpen) { setAssistantOpen(false); choosePanelOpen(true); }
    else choosePanelOpen(!panelOpen);
  };
  const outlineToggle = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLDivElement>(null);
  const titlebar = useRef<HTMLDivElement>(null);
  const notifications = useRef<HTMLDivElement>(null);
  const notificationSlot = useRef<HTMLSpanElement>(null);
  const assistantModal = assistantOpen && assistantOverlay;
  function keepAssistantFocus(event: KeyboardEvent<HTMLDivElement>) {
    if (!assistantModal || event.defaultPrevented || event.key !== "Tab" || event.ctrlKey || event.metaKey ||
        !(event.target instanceof Element) || !event.target.closest(".title-actions, .assistant-panel")) return;
    const controls = [...event.currentTarget.querySelectorAll<HTMLElement>(
      ':is(.title-actions, .assistant-panel) :is(a[href], button, select, input, textarea, [tabindex="0"])',
    )].filter(element => !element.matches(':disabled, [tabindex="-1"]') && !element.closest("[inert]") && element.getClientRects().length);
    const edge = event.shiftKey ? controls[0] : controls.at(-1);
    if (event.target !== edge) return;
    event.preventDefault();
    (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
  }
  // Remove the operation guard before newly mounted Explorer rows restore focus in layout.
  useLayoutEffect(() => {
    if (!assistantModal && !fileOperationPending) return;
    const elements = globalThis.document.querySelectorAll<HTMLElement>(".activity-bar, .sidebar, .app-main, .app-brand, .command-center-trigger, .document-panel, .notification-center");
    const titleActions = fileOperationPending ? shell.current?.querySelector<HTMLElement>(".title-actions") : null;
    if (titleActions) titleActions.inert = true;
    elements.forEach(element => { element.inert = true; });
    return () => {
      if (titleActions) titleActions.inert = false;
      elements.forEach(element => { element.inert = false; });
    };
  }, [assistantModal, fileOperationPending]);

  // Resolve when an overlay closes: a viewport change can replace its original opener.
  function shellReturnFocus(preferred: HTMLElement | null): HTMLElement | true {
    return preferred?.isConnected && preferred.getClientRects().length ? preferred
      : sidebarToggle.current ?? true;
  }

  // The overlaid Document panel starts below the sticky header, whose height changes when
  // a message appears; it never covers Save, File actions or the Outline toggle.
  useLayoutEffect(() => {
    if (fullscreen) {
      for (const target of [shell.current, notifications.current]) target?.style.removeProperty("--app-header-height");
      return;
    }
    const element = header.current;
    const title = titlebar.current;
    if (!element) return;
    const measure = () => {
      const titleHeight = title?.offsetHeight ?? 0;
      shell.current?.style.setProperty("--app-titlebar-height", `${titleHeight}px`);
      // Automatic notification cards start below the same header, outside the shell history boundary.
      for (const target of [shell.current, notifications.current]) target?.style.setProperty("--app-header-height", `${titleHeight + element.offsetHeight}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (title) observer.observe(title);
    return () => observer.disconnect();
  }, [fullscreen]);

  // The notification button stays outside the shell history boundary, placed over its Activity bar slot.
  // The slot moves when the window height changes or the bar scrolls in a very short window.
  useLayoutEffect(() => {
    if (fullscreen) return;
    const slot = notificationSlot.current, bar = slot?.closest<HTMLElement>(".activity-bar");
    if (!slot || !bar) return;
    const place = () => {
      const rect = slot.getBoundingClientRect();
      notifications.current?.style.setProperty("--notification-top", `${rect.top}px`);
      notifications.current?.style.setProperty("--notification-left", `${rect.left}px`);
      // The manual list starts where automatic cards do: the bar's right edge plus --space-2.
      const gap = parseFloat(getComputedStyle(slot).scrollMarginRight) || 0;
      notifications.current?.style.setProperty("--notification-list-offset", `${bar.getBoundingClientRect().right - rect.right + gap}px`);
    };
    // The fixed bell cannot scroll its reserved slot into view on focus or resize.
    const outlet = notifications.current;
    const reveal = () => {
      if (outlet?.matches(":focus-within") || outlet?.querySelector('[data-presentation="manual"]')) {
        slot.scrollIntoView({ block: "nearest" });
      }
      place();
    };
    place();
    outlet?.addEventListener("focusin", reveal);
    const observer = new ResizeObserver(reveal);
    observer.observe(bar);
    observer.observe(slot.parentElement ?? slot);
    bar.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      outlet?.removeEventListener("focusin", reveal);
      bar.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [fullscreen]);

  // Entering overlay closes it; returning to docked restores the explicit choice or default.
  useEffect(() => {
    const query = matchMedia(PANEL_OVERLAY_LAYOUT);
    const change = () => {
      setPanelOverlay(query.matches);
      if (!detached) setPanelOpen(query.matches ? false : dockedPanelOpen.current ?? true);
    };
    if (fullscreen) return;
    if (query.matches !== panelOverlay) change();
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, [fullscreen, panelOverlay, detached]);

  return {
    assistantModal, keepAssistantFocus, assistantOpen, setAssistantOpen, chooseAssistantOpen, assistantOverlay, assistantSize, setAssistantSize, assistantReturn, closeAssistant, toggleAssistant,
    sidebarSize, setSidebarSize, sidebarOverlay, sidebarOpen, chooseSidebarOpen, closeSidebar, dismissSidebar, sidebarToggle, sidebarFocus,
    sidebarView, showSidebarView, toggleSidebarView, assistantToggle, pluginToggle,
    documentPanelSize, setDocumentPanelSize, panelOverlay, panelOpen, choosePanelOpen, toggleOutline, outlineToggle,
    splitRatio: splitRatio ?? 0.5, setSplitRatio,
    shell, header, main, titlebar, notifications, notificationSlot, shellReturnFocus,
  };
}

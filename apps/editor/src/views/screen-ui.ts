import { Row, Section } from "../components/ui/row.tsx";
import { createContext, createElement, useContext, useEffectEvent, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { SCREEN_UI, ScreenDialogProps, ScreenNotification, ScreenPopoverProps } from "@litzio/plugin-sdk";
import { Button } from "../components/ui/button.tsx";
import { Checkbox, Input, Textarea } from "../components/ui/input.tsx";
import { DataTable } from "../components/DataTable.tsx";
import { FieldError, InPlaceStatus } from "../ui/primitives.tsx";
import { Status, Steps, EmptyState, Progress, Select, Chart, ScreenLayout, Slider, SummaryCard, Toolbar } from "../components/ui/screen-parts.tsx";
import { ContextMenu } from "../components/ui/context-menu.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../components/ui/dialog.tsx";
import { Popover, PopoverContent } from "../components/ui/popover.tsx";
import { ItemList } from "../components/ui/item-list.tsx";
import { NotificationSource, NotificationScope } from "../components/ui/notification-center.tsx";
import { DocumentView } from "./screen-document-view.tsx";
import { LinkedDocumentView } from "./screen-linked-document-view.tsx";
import { screenPopoverReason } from "./screen-popover-reason.ts";

export const ScreenVisibility = createContext(true);
// Undefined means there is no enclosing surface. Null means its popup ref is pending.
const FieldErrorContainer = createContext<HTMLElement | null | undefined>(undefined);

export const screenUI = { ContextMenu, Dialog: ScreenDialog, Popover: ScreenPopover, Row, Section, Button: ScreenButton, Checkbox, Input, Textarea, Select, Status, Steps, EmptyState, Progress, ItemList, DataTable: ScreenDataTable, FieldError: ScreenFieldError, InPlaceStatus, Notifications: ScreenNotifications, Chart, ScreenLayout, Slider, SummaryCard, Toolbar, DocumentView, LinkedDocumentView } satisfies Record<keyof typeof SCREEN_UI, unknown>;

function ScreenDialog({ open, onOpenChange, title, description, children, actions, size }: ScreenDialogProps<ReactNode>) {
  const visible = useContext(ScreenVisibility);
  const [popup, setPopup] = useState<HTMLDivElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  // Preserve the original opener while Base UI deactivates and reopens the modal on tab changes.
  useLayoutEffect(() => {
    if (open) {
      const focused = document.activeElement;
      opener.current = focused instanceof HTMLElement && focused !== document.body ? focused : null;
    }
  }, [open]);
  return createElement(Dialog, { open: visible && open, modal: visible, onOpenChange: next => { if (visible) onOpenChange(next); } },
    createElement(DialogContent, {
      ref: setPopup,
      keepMounted: open,
      className: size === "wide" ? "sm:max-w-xl" : undefined,
      preserveOutsideFocus: true,
      finalFocus: visible ? () => opener.current?.isConnected ? opener.current : true : false,
    },
      createElement(FieldErrorContainer.Provider, { value: popup },
        createElement(DialogHeader, { className: "pr-8" },
          createElement(DialogTitle, null, title),
          description && createElement(DialogDescription, null, description)),
        children,
        createElement(DialogFooter, null, actions))));
}

function ScreenPopover({ anchor, open, onOpenChange, children, side, align, compact, label }: ScreenPopoverProps<ReactNode>) {
  const visible = useContext(ScreenVisibility);
  const [popup, setPopup] = useState<HTMLDivElement | null>(null);
  const shown = visible && open && !!anchor;
  const reportFocusExit = useEffectEvent(() => onOpenChange(false, "focus"));
  useLayoutEffect(() => {
    if (!shown || !anchor || !popup) return;
    const document = popup.ownerDocument;
    const contains = (node: Node | null) => popup.contains(node) || anchor.contains(node);
    let active = true;
    let pending = false;
    function handleFocusOut(event: Event) {
      const next = (event as FocusEvent).relatedTarget;
      if (pending || (next instanceof Node && contains(next))) return;
      pending = true;
      // Let the portal's focus guards finish redirecting Tab before checking the destination.
      queueMicrotask(() => {
        pending = false;
        if (active && (next || document.hasFocus()) && !contains(document.activeElement)) reportFocusExit();
      });
    }
    for (const element of [popup, anchor]) element.addEventListener("focusout", handleFocusOut, true);
    return () => {
      active = false;
      for (const element of [popup, anchor]) element.removeEventListener("focusout", handleFocusOut, true);
    };
  }, [shown, anchor, popup]);
  return createElement(Popover, { open: shown, onOpenChange: (next, details) => {
    const reason = screenPopoverReason(next, details.reason);
    // Base UI can miss exits from a standalone anchor. The listeners above own
    // focus requests and leave Base UI's pointer-down record intact for outside clicks.
    if (reason === "focus") details.cancel();
    else if (visible) onOpenChange(next, reason);
  } },
    createElement(PopoverContent, { ref: setPopup, keepMounted: open, anchor, side, align, compact, "aria-label": label, finalFocus: visible ? undefined : false },
      createElement(FieldErrorContainer.Provider, { value: popup }, children)));
}

function ScreenFieldError({ children, portalContainer, ...props }: Pick<ComponentProps<typeof FieldError>, "id" | "side" | "portalContainer"> & { children?: string | null }) {
  const visible = useContext(ScreenVisibility);
  const popup = useContext(FieldErrorContainer);
  if (!visible || (popup === null && !portalContainer)) return null;
  return createElement(FieldError, { ...props, portalContainer: portalContainer ?? popup, passive: popup !== undefined, children });
}

// Cards render in the window-level center outside the screen's error boundary, so only
// plain-text items are registered; anything else is dropped rather than risking the window.
function ScreenNotifications({ items }: { items: readonly ScreenNotification[] }) {
  const scope = useContext(NotificationScope);
  const notifications = items
    .filter(item => typeof item?.id === "string" && !!item.id.trim() && typeof item.message === "string" && !!item.message.trim()
      && (item.severity === "info" || item.severity === "warning" || item.severity === "error"))
    .map(({ id, message, severity }) => ({ id, message, severity, plugin: scope?.plugin, openScreen: scope?.openScreen }));
  return createElement(NotificationSource, { items: notifications });
}

function ScreenDataTable(props: ComponentProps<typeof DataTable>) {
  return createElement("div", { className: "screen-data-table" }, createElement(DataTable, props));
}

function ScreenButton({ variant = "outline", ...props }: Omit<ComponentProps<typeof Button>, "variant"> & { variant?: ComponentProps<typeof Button>["variant"] | "secondary" }) {
  return createElement(Button, { ...props, variant: variant === "secondary" ? "outline" : variant });
}

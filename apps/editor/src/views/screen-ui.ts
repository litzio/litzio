import { Row, Section } from "../components/ui/row.tsx";
import { createContext, createElement, useContext, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { SCREEN_UI, ScreenDialogProps, ScreenNotification, ScreenPopoverProps } from "@litzio/plugin-sdk";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { DataTable } from "../components/DataTable.tsx";
import { FieldError, InPlaceStatus } from "../ui/primitives.tsx";
import { Status, Steps, EmptyState, Progress, Select, Chart, ScreenLayout, Slider, SummaryCard, Toolbar } from "../components/ui/screen-parts.tsx";
import { ContextMenu } from "../components/ui/context-menu.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../components/ui/dialog.tsx";
import { Popover, PopoverContent } from "../components/ui/popover.tsx";
import { ItemList } from "../components/ui/item-list.tsx";
import { NotificationSource } from "../components/ui/notification-center.tsx";
import { DocumentView } from "./screen-document-view.tsx";
import { LinkedDocumentView } from "./screen-linked-document-view.tsx";
import { screenPopoverReason } from "./screen-popover-reason.ts";

export const ScreenVisibility = createContext(true);
// Undefined means there is no enclosing surface. Null means its popup ref is pending.
const FieldErrorContainer = createContext<HTMLElement | null | undefined>(undefined);

export const screenUI = { ContextMenu, Dialog: ScreenDialog, Popover: ScreenPopover, Row, Section, Button: ScreenButton, Input, Select, Status, Steps, EmptyState, Progress, ItemList, DataTable: ScreenDataTable, FieldError: ScreenFieldError, InPlaceStatus, Notifications: ScreenNotifications, Chart, ScreenLayout, Slider, SummaryCard, Toolbar, DocumentView, LinkedDocumentView } satisfies Record<keyof typeof SCREEN_UI, unknown>;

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
  return createElement(Popover, { open: visible && open && !!anchor, onOpenChange: (next, details) => {
    // Let the controlled prop close after focus-out. Base UI's internal close
    // clears the pointer-down record before the same outside click can finish.
    if (!next && details.reason === "focus-out") details.cancel();
    if (visible) onOpenChange(next, screenPopoverReason(next, details.reason));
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
  const notifications = items
    .filter(item => typeof item?.id === "string" && !!item.id.trim() && typeof item.message === "string" && !!item.message.trim()
      && (item.severity === "info" || item.severity === "warning" || item.severity === "error"))
    .map(({ id, message, severity }) => ({ id, message, severity }));
  return createElement(NotificationSource, { items: notifications });
}

function ScreenDataTable(props: ComponentProps<typeof DataTable>) {
  return createElement("div", { className: "screen-data-table" }, createElement(DataTable, props));
}

function ScreenButton({ variant = "outline", ...props }: Omit<ComponentProps<typeof Button>, "variant"> & { variant?: ComponentProps<typeof Button>["variant"] | "secondary" }) {
  return createElement(Button, { ...props, variant: variant === "secondary" ? "outline" : variant });
}

import { Row, Section } from "../components/ui/row.tsx";
import { createContext, createElement, useContext, type ComponentProps, type ReactNode } from "react";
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

export const ScreenVisibility = createContext(true);

export const screenUI = { ContextMenu, Dialog: ScreenDialog, Popover: ScreenPopover, Row, Section, Button: ScreenButton, Input, Select, Status, Steps, EmptyState, Progress, ItemList, DataTable: ScreenDataTable, FieldError: ScreenFieldError, InPlaceStatus, Notifications: ScreenNotifications, Chart, ScreenLayout, Slider, SummaryCard, Toolbar, DocumentView, LinkedDocumentView } satisfies Record<keyof typeof SCREEN_UI, unknown>;

function ScreenDialog({ open, onOpenChange, title, description, children, actions, size }: ScreenDialogProps<ReactNode>) {
  if (!useContext(ScreenVisibility)) return null;
  return createElement(Dialog, { open, onOpenChange: next => onOpenChange(next) },
    createElement(DialogContent, { className: size === "wide" ? "sm:max-w-xl" : undefined },
      createElement(DialogHeader, { className: "pr-8" },
        createElement(DialogTitle, null, title),
        description && createElement(DialogDescription, null, description)),
      children,
      createElement(DialogFooter, null, actions)));
}

function ScreenPopover({ anchor, open, onOpenChange, children, side, label }: ScreenPopoverProps<ReactNode>) {
  if (!useContext(ScreenVisibility) || !anchor) return null;
  return createElement(Popover, { open, onOpenChange: next => onOpenChange(next) },
    createElement(PopoverContent, { anchor, side, "aria-label": label }, children));
}

function ScreenFieldError({ children, ...props }: Pick<ComponentProps<typeof FieldError>, "id" | "side" | "portalContainer"> & { children?: string | null }) {
  return useContext(ScreenVisibility) && createElement(FieldError, { ...props, children });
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

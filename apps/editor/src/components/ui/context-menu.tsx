import { Fragment, useRef, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { ContextMenu as Primitive } from "@base-ui/react/context-menu";
import { MENU_ITEM_CLASS, MENU_POPUP_CLASS, MENU_SEPARATOR_CLASS } from "./dropdown-menu.tsx";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipTrigger, TooltipContent } from "./tooltip.tsx";

export type ContextMenuAction = {
  id: string;
  label: string;
  icon: ReactNode;
  group?: string;
  visible?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  disabledReasonSide?: ComponentProps<typeof TooltipContent>["side"];
  /** Hover and keyboard-focus guidance for an available action, shown beside the item. */
  hint?: string;
  danger?: boolean;
  run(): void;
};

/** A target owns its action data; the shared primitive owns rendering and interactions. */
export function ContextMenu({ trigger, actions, onShow, disabled = false }: {
  trigger: ReactElement;
  actions: ContextMenuAction[];
  onShow?(): void;
  disabled?: boolean;
}) {
  const handingOff = useRef(false);
  return <Primitive.Root disabled={disabled} onOpenChange={open => { if (open) { handingOff.current = false; onShow?.(); } }}>
    <Primitive.Trigger render={trigger} onKeyDown={event => {
      if (disabled || !(event.key === "ContextMenu" || event.key === "F10" && event.shiftKey)) return;
      event.preventDefault(); event.stopPropagation();
      const rect = event.currentTarget.getBoundingClientRect();
      // Base UI's trigger owns the anchor, focus and opening path for every entry method.
      event.currentTarget.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: rect.left + 12, clientY: rect.bottom }));
    }} />
    <Primitive.Portal className="ui-portal">
      <Primitive.Positioner className="isolate z-50 outline-none" sideOffset={4}>
        <Primitive.Popup data-slot="context-menu-content" className={MENU_POPUP_CLASS}
          finalFocus={() => {
            if (!handingOff.current) return true;
            const focused = document.activeElement;
            return !focused || focused === document.body || focused.closest('[data-slot="context-menu-content"]') !== null;
          }}>
          {actions.filter(action => action.visible !== false).map((action, index, visible) => {
            const item = <Primitive.Item
              className={cn(MENU_ITEM_CLASS, action.disabledReason && "opacity-50", action.danger && "text-destructive data-highlighted:text-destructive data-highlighted:bg-[var(--id-color-surface-danger)]")}
              data-danger={action.danger || undefined} disabled={action.disabled && !action.disabledReason}
              aria-disabled={action.disabled || undefined} closeOnClick={!action.disabled}
              onClick={() => { if (action.disabled) return; handingOff.current = true; action.run(); }}>
              {action.icon}{action.label}
            </Primitive.Item>;
            return <Fragment key={action.id}>
              {index > 0 && action.group !== visible[index - 1]?.group && <Primitive.Separator className={MENU_SEPARATOR_CLASS} />}
              {action.disabledReason ?? action.hint ? <Tooltip><TooltipTrigger render={item} /><TooltipContent side={action.disabledReason ? action.disabledReasonSide : "right"}>{action.disabledReason ?? action.hint}</TooltipContent></Tooltip> : item}
            </Fragment>;
          })}
        </Primitive.Popup>
      </Primitive.Positioner>
    </Primitive.Portal>
  </Primitive.Root>;
}

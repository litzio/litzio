import { Fragment, useRef, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { Check, ChevronRight } from "lucide-react";
import type { ScreenContextMenuAction } from "@litzio/plugin-sdk";
import { ContextMenu as Primitive } from "@base-ui/react/context-menu";
import { MENU_ITEM_CLASS, MENU_POPUP_CLASS, MENU_SEPARATOR_CLASS } from "./dropdown-menu.tsx";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipTrigger, TooltipContent } from "./tooltip.tsx";

export type ContextMenuAction = ScreenContextMenuAction<ReactNode> & {
  children?: ContextMenuAction[];
  disabledReasonSide?: ComponentProps<typeof TooltipContent>["side"];
  /** Hover and keyboard-focus guidance for an available action, shown beside the item. */
  hint?: string;
};

function isVisible(action: ContextMenuAction): boolean {
  return action.visible !== false && (!action.children || action.children.some(isVisible));
}

function MenuItems({ actions, onRun }: { actions: ContextMenuAction[]; onRun(): void }) {
  const visible = actions.filter(isVisible);
  const checks = visible.some(action => !action.children && action.checked !== undefined);
  const icons = checks && visible.some(action => action.icon != null);
  return visible.map((action, index) => {
    const props = {
      className: cn(MENU_ITEM_CLASS, action.disabledReason && "opacity-50", action.danger && "text-destructive data-highlighted:text-destructive data-highlighted:bg-[var(--id-color-surface-danger)]"),
      "data-danger": action.danger || undefined,
      disabled: action.disabled && !action.disabledReason,
      "aria-disabled": action.disabled || undefined,
    };
    const label = <>
      {checks && <span className="size-[var(--size-icon-slot)] shrink-0">
        {!action.children && action.checked && <Check aria-hidden="true" />}
      </span>}
      {icons ? <span className="size-[var(--size-icon-slot)] shrink-0">{action.icon}</span> : action.icon}
      {action.label}
      {action.children && <ChevronRight aria-hidden="true" className="ml-auto" />}
    </>;
    const tip = action.disabledReason ?? action.hint;
    const withTip = (item: ReactElement) => tip ? <Tooltip><TooltipTrigger render={item} /><TooltipContent side={action.disabledReason ? action.disabledReasonSide : "right"}>{tip}</TooltipContent></Tooltip> : item;
    let item;
    if (action.children) {
      // Keep a disabled reason focusable without attaching any submenu opening handlers.
      item = action.disabled
        ? withTip(<Primitive.Item {...props} aria-haspopup="menu" aria-expanded={false} closeOnClick={false}>{label}</Primitive.Item>)
        : <Primitive.SubmenuRoot>
          {withTip(<Primitive.SubmenuTrigger {...props}>{label}</Primitive.SubmenuTrigger>)}
          <Primitive.Portal className="ui-portal">
            <Primitive.Positioner className="isolate z-50 outline-none" sideOffset={4}>
              <Primitive.Popup data-slot="context-menu-content" className={MENU_POPUP_CLASS}>
                <MenuItems actions={action.children} onRun={onRun} />
              </Primitive.Popup>
            </Primitive.Positioner>
          </Primitive.Portal>
        </Primitive.SubmenuRoot>;
    } else if (action.checked !== undefined) {
      item = withTip(<Primitive.CheckboxItem {...props} checked={action.checked} closeOnClick={false}
        onCheckedChange={() => { if (!action.disabled) action.run(); }}>{label}</Primitive.CheckboxItem>);
    } else {
      item = withTip(<Primitive.Item {...props} closeOnClick={!action.disabled}
        onClick={() => { if (action.disabled) return; onRun(); action.run(); }}>{label}</Primitive.Item>);
    }
    return <Fragment key={action.id}>
      {index > 0 && action.group !== visible[index - 1]?.group && <Primitive.Separator className={MENU_SEPARATOR_CLASS} />}
      {item}
    </Fragment>;
  });
}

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
          <MenuItems actions={actions} onRun={() => { handingOff.current = true; }} />
        </Primitive.Popup>
      </Primitive.Positioner>
    </Primitive.Portal>
  </Primitive.Root>;
}

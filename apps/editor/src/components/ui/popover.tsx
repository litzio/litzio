"use client"

import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { cn } from "@/lib/utils"

function Popover({ ...props }: PopoverPrimitive.Root.Props) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />
}

function PopoverContent({
  className,
  compact = false,
  align = "center",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 4,
  anchor,
  collisionBoundary,
  sticky,
  keepMounted,
  positionerClassName,
  portalContainer,
  collisionAvoidance,
  ...props
}: PopoverPrimitive.Popup.Props & { compact?: boolean; keepMounted?: boolean; portalContainer?: HTMLElement | null; positionerClassName?: string } &
  Pick<
    PopoverPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "anchor" | "collisionBoundary" | "sticky" | "collisionAvoidance"
  >) {
  return (
    <PopoverPrimitive.Portal className="ui-portal" keepMounted={keepMounted} container={portalContainer ?? undefined}>
      <PopoverPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        anchor={anchor}
        collisionBoundary={collisionBoundary}
        sticky={sticky}
        collisionAvoidance={collisionAvoidance}
        className={cn("isolate z-50", positionerClassName)}
      >
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          className={cn(
            "z-50 flex max-w-[calc(100vw-1rem)] max-h-[var(--available-height)] overflow-y-auto flex-col rounded-lg bg-popover text-sm text-popover-foreground border border-border shadow-[var(--shadow-overlay)] outline-hidden",
            compact ? "w-fit gap-[var(--space-1)] p-[var(--space-1)]" : "w-80 gap-4 p-4",
            className
          )}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  )
}

export { Popover, PopoverContent }

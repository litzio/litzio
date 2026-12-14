import type { ScreenCheckboxProps } from "@litzio/plugin-sdk"
import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { cn } from "@/lib/utils"

function Input({ className, compact = false, type, ...props }: React.ComponentProps<"input"> & { compact?: boolean }) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "w-full min-w-0 rounded-md border border-input bg-background px-[var(--space-3)] text-sm leading-[var(--line-height-label)] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-50 aria-invalid:border-destructive",
        compact ? "h-[var(--size-control-compact)] py-0" : "h-[var(--size-control)] py-1",
        className
      )}
      {...props}
    />
  )
}

export function Checkbox({ label, checked, onCheckedChange, disabled, hideLabel, ...props }: ScreenCheckboxProps) {
  return <label className="ui-checkbox">
    <input {...props} type="checkbox" checked={checked} disabled={disabled} onChange={event => onCheckedChange(event.currentTarget.checked)} />
    <span className={hideLabel ? "sr-only" : undefined}>{label}</span>
  </label>
}

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea {...props} className={cn("ui-textarea", className)} />
}

export { Input }

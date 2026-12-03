import type { HTMLAttributes, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Popover, PopoverContent } from "../components/ui/popover.tsx";
import { i18n } from "../i18n.ts";
import { cn } from "../lib/utils.ts";

export function fieldErrorText(message: string) {
  return i18n.t(message, { defaultValue: message });
}

/** The input or action names this message with aria-describedby. */
export function FieldError({ id, side = "bottom", children }: {
  id: string; side?: "top" | "bottom"; children: ReactNode;
}) {
  useTranslation();
  if (!children) return null;
  return <Popover open modal={false}>
    <PopoverContent anchor={() => document.querySelector<HTMLElement>(`[aria-describedby~="${CSS.escape(id)}"]`)}
      side={side} align="start" initialFocus={false} finalFocus={false}
      className="field-error-popover" positionerClassName="field-error-positioner" role="presentation">
      <div id={id} role="alert">{typeof children === "string" ? fieldErrorText(children) : children}</div>
    </PopoverContent>
  </Popover>;
}

/** Renders in the slot normally occupied by the unavailable content. */
export function InPlaceStatus({ className, tone = "info", ...props }: HTMLAttributes<HTMLDivElement> & { tone?: "info" | "error" }) {
  return <div role={tone === "error" ? "alert" : "status"} {...props}
    className={cn("in-place-status type-body", className)} data-tone={tone} />;
}

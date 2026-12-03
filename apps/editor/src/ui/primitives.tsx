import { useLayoutEffect, type HTMLAttributes, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Popover, PopoverContent } from "../components/ui/popover.tsx";
import { i18n } from "../i18n.ts";
import { cn } from "../lib/utils.ts";

export function fieldErrorText(message: string) {
  return i18n.t(message, { defaultValue: message });
}

/** The input or action names this message with aria-describedby. */
export function FieldError({ id, side = "bottom", align = "start", anchor, portalContainer, children }: {
  id: string; side?: "top" | "bottom"; align?: "start" | "end"; anchor?: HTMLElement | null; portalContainer?: HTMLElement | null; children: ReactNode;
}) {
  useTranslation();
  const shown = !!children;
  useLayoutEffect(() => {
    if (!anchor || !shown) return;
    // An action may originate in a menu that closes before the async failure arrives.
    const description = () => (anchor.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
    if (description().includes(id)) return;
    anchor.setAttribute("aria-describedby", [...description(), id].join(" "));
    return () => {
      const remaining = description().filter(value => value !== id);
      if (remaining.length) anchor.setAttribute("aria-describedby", remaining.join(" "));
      else anchor.removeAttribute("aria-describedby");
    };
  }, [anchor, id, shown]);
  if (!shown) return null;
  return <Popover open modal={false}>
    <PopoverContent portalContainer={portalContainer} anchor={() => anchor ?? document.querySelector<HTMLElement>(`[aria-describedby~="${CSS.escape(id)}"]`)}
      side={side} align={align} initialFocus={false} finalFocus={false}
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

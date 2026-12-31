import { cloneElement, useId, useLayoutEffect, useState, type ReactElement, type HTMLAttributes, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Tooltip } from "@base-ui/react/tooltip";
import { Popover, PopoverContent } from "../components/ui/popover.tsx";
import { i18n } from "../i18n.ts";
import { cn } from "../lib/utils.ts";

export function fieldErrorText(message: string) {
  return i18n.t(message, { defaultValue: message });
}

/** A single control that forwards ARIA attributes. Actions describe a failure without marking the value invalid. */
export function WithFieldError({ error, action, side = "top", align, children }: {
  error?: string | false | null; action?: boolean; side?: "top" | "bottom"; align?: "start" | "end";
  children: ReactElement<Pick<HTMLAttributes<HTMLElement>, "aria-invalid" | "aria-describedby">>;
}) {
  const id = useId();
  return <>
    {error ? cloneElement(children, {
      "aria-describedby": [children.props["aria-describedby"], id].filter(Boolean).join(" "),
      ...(!action && { "aria-invalid": true }),
    }) : children}
    <FieldError id={id} passive side={side} align={align}>{error}</FieldError>
  </>;
}

/** The input or action names this message with aria-describedby. */
export function FieldError({ id, side = "bottom", align = "start", anchor, portalContainer, passive, children }: {
  id: string; side?: "top" | "bottom"; align?: "start" | "end"; anchor?: HTMLElement | null; portalContainer?: HTMLElement | null; children: ReactNode;
  passive?: boolean;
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
  // Resolve after React commits the description, including on the first render of a modal.
  // Rich errors can contain keyboard actions. Keep their Popover focus guards in the tab order.
  const automatic = shown && !portalContainer && (passive || typeof children === "string");
  const [surface, setSurface] = useState<HTMLElement | null>();
  const getAnchor = () => anchor ?? document.querySelector<HTMLElement>(`[aria-describedby~="${CSS.escape(id)}"]`);
  useLayoutEffect(() => {
    if (!automatic) return;
    setSurface(getAnchor()?.closest<HTMLElement>('[data-slot="dialog-content"], [data-slot="popover-content"]') ?? null);
    return () => setSurface(undefined);
  }, [anchor, id, automatic]);
  if (!shown || (automatic && surface === undefined)) return null;
  const container = portalContainer ?? (automatic ? surface ?? undefined : undefined);
  const message = <div id={id} role="alert">{typeof children === "string" ? fieldErrorText(children) : children}</div>;
  // A text-only hint inside a popup must not insert its own Tab guards.
  if (passive || (automatic && surface)) return <Tooltip.Root open onOpenChange={(_, event) => { event.cancel(); event.allowPropagation(); }}>
    <Tooltip.Portal className="ui-portal contents" container={container}>
      <Tooltip.Positioner anchor={getAnchor} side={side} align={align} sideOffset={4} className="field-error-positioner isolate z-50">
        <Tooltip.Popup data-slot="popover-content" role="presentation"
          className="field-error-popover max-h-[var(--available-height)] overflow-y-auto rounded-lg border text-sm shadow-[var(--shadow-overlay)] outline-hidden">
          {message}
        </Tooltip.Popup>
      </Tooltip.Positioner>
    </Tooltip.Portal>
  </Tooltip.Root>;
  return <Popover open modal={false}>
    <PopoverContent portalContainer={container} anchor={getAnchor}
      side={side} align={align} initialFocus={false} finalFocus={false}
      className="field-error-popover" positionerClassName="field-error-positioner" role="presentation">
      {message}
    </PopoverContent>
  </Popover>;
}

/** Renders in the slot normally occupied by the unavailable content. */
export function InPlaceStatus({ className, tone = "info", ...props }: HTMLAttributes<HTMLDivElement> & { tone?: "info" | "error" }) {
  return <div role={tone === "error" ? "alert" : "status"} {...props}
    className={cn("in-place-status type-body", className)} data-tone={tone} />;
}

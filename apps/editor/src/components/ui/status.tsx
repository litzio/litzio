import type { ScreenStatusProps } from "@litzio/plugin-sdk";
import { LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
export function Status({tone = "neutral", label, variant = "pill", hideIndicator = false}: ScreenStatusProps<ReactNode>) {
  return <span className="screen-status" data-tone={tone} data-variant={variant}>{!hideIndicator && <span data-status-indicator aria-hidden="true">{tone === "progress" && <LoaderCircle strokeWidth={3} className="motion-safe:animate-spin" />}</span>}{label}</span>;
}

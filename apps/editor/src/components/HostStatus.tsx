import { Status } from "./ui/status.tsx";
import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { HostRuntime } from "../host-client.ts";
import { i18n } from "../i18n.ts";
import { Button } from "./ui/button.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "./ui/tooltip.tsx";

/** A read-only observation; nothing here connects or selects a Host. */
type ObservedHost = Pick<HostRuntime, "state" | "failure" | "reason" | "warning">;
type HostStatusProps = {
  runtime?: ObservedHost;
  restartRequired?: boolean;
  showDetails?: boolean;
};

/** The state's words and tone, shared by HostStatus and the service button's indicator. */
export function hostStatus(runtime?: ObservedHost): { label: string; tone: "ok" | "progress" | "warning" | "error" } {
  if (!runtime || runtime.state === "connecting") return { label: i18n.t("Connecting"), tone: "progress" };
  if (runtime.failure === "protocol-mismatch") return { label: i18n.t("Protocol mismatch"), tone: "error" };
  if (runtime.state === "disconnected") return { label: i18n.t("Unreachable"), tone: "error" };
  return runtime.warning ? { label: i18n.t("Version warning"), tone: "warning" } : { label: i18n.t("Connected"), tone: "ok" };
}

/** Shared Host status for settings and other Host surfaces, independent of the registry. */
export function HostStatus({ runtime, restartRequired = false, showDetails = true }: HostStatusProps) {
  const { t } = useTranslation();
  const { label, tone } = restartRequired ? { label: t("Restart required"), tone: "neutral" as const } : hostStatus(runtime);
  const detail = runtime?.reason ?? runtime?.warning;
  return <span className="host-status" data-tone={tone === "ok" ? "connected" : tone === "error" ? "danger" : tone === "neutral" ? "muted" : tone} role="status">
    <Status variant="plain" tone={tone} label={label} />
    {showDetails && detail ? <Tooltip><TooltipTrigger render={<Button size="icon-sm" variant="ghost" aria-label={t("Connection details")} />}><Info aria-hidden="true" /></TooltipTrigger><TooltipContent>{detail}</TooltipContent></Tooltip> : null}
  </span>;
}

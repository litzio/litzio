import { useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { CircleAlert, ExternalLink, Power, Server } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Popover, PopoverContent } from "@/components/ui/popover.tsx";
import { Row } from "@/components/ui/row.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip.tsx";
import { HostStatus, hostStatus } from "../components/HostStatus.tsx";
import { desktopConnection } from "../desktop-connection.ts";
import { hostConnection } from "../host-client.ts";
import { i18n } from "../i18n.ts";
import type { DaemonActions } from "./DesktopDaemon.tsx";

/** Desktop supplies actions. In the browser the service card only reports status. */
export function ServiceButton({ daemon, tabIndex }: { daemon?: DaemonActions; tabIndex: number }) {
  useTranslation();
  const connection = useSyncExternalStore(desktopConnection.subscribe, desktopConnection.get, desktopConnection.get);
  useSyncExternalStore(hostConnection.subscribe, hostConnection.snapshot, hostConnection.snapshot);
  const host = hostConnection.get();
  // Desktop finds the service before the window observes it as a Host.
  const runtime = !daemon || connection.phase === "connected" ? host
    : { state: connection.phase, failure: host.failure };
  const { label: status, tone } = hostStatus(runtime);
  const button = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // False where the closing action moves focus itself.
  const [returnFocus, setReturnFocus] = useState(true);
  const close = (focusButton: boolean) => { setReturnFocus(focusButton); setOpen(false); };
  const reconnect = async () => {
    const connected = await daemon!.reconnect();
    const stillOpen = !!card.current;
    // The button leaves with the problem, so the card keeps the focus.
    if (connected) { if (stillOpen) card.current?.focus(); return; }
    if (stillOpen) close(false);
    daemon!.showProblem(stillOpen);
  };
  const runAs = !daemon && host.state === "connected" ? host.identity?.runAs : undefined;
  const title = i18n.t("Background service");
  const label = title + " — " + status;
  return <Popover open={open} onOpenChange={next => {
    if (next) setReturnFocus(true);
    setOpen(next);
  }}>
    <Tooltip>
      <TooltipTrigger render={<PopoverPrimitive.Trigger render={<Button ref={button} variant="ghost" size="icon-sm" className="service-button" data-activity-id="service"
        aria-label={label} tabIndex={tabIndex} />} />}>
        <Server aria-hidden="true" />
        <span className="activity-bar-status" data-tone={tone} aria-hidden="true">{tone === "error" ? <CircleAlert /> : null}</span>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
    <PopoverContent ref={card} side="right" align="end" sideOffset={8} anchor={() => button.current?.closest(".activity-bar-group") ?? button.current}
      finalFocus={returnFocus} className="user-card" aria-label={title}>
      <div className="user-card-section">
        <Row kind="fact" label={title}>
          <HostStatus runtime={runtime} showDetails={false} />
        </Row>
        {!daemon ? <Row kind="fact" label={i18n.t("Run as")}><span>{runAs ?? i18n.t("The account cannot be determined.")}</span></Row> : null}
        {daemon ? <span className="type-helper">{i18n.t("Saves files and runs the assistant on this PC.")}</span> : null}
        {daemon && (tone === "error" || connection.phase === "connecting") ? <Button variant="outline" size="sm" disabled={connection.phase === "connecting"} focusableWhenDisabled
          onClick={() => { void reconnect(); }}>{i18n.t("Reconnect")}</Button> : null}
      </div>
      {daemon ? <div className="user-card-section user-card-actions">
        <Button variant="ghost" size="sm" onClick={() => { close(true); daemon.openInBrowser(); }}><ExternalLink aria-hidden="true" />{i18n.t("Open in browser")}</Button>
        <Button variant="ghost" size="sm" onClick={() => { close(true); daemon.stop(); }}><Power aria-hidden="true" />{i18n.t("Stop daemon")}</Button>
      </div> : null}
    </PopoverContent>
  </Popover>;
}

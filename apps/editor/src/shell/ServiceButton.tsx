import { type RefObject, useSyncExternalStore } from "react";
import { CircleAlert, ExternalLink, Power } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Row } from "@/components/ui/row.tsx";
import { HostStatus, hostStatus } from "../components/HostStatus.tsx";
import { desktopConnection } from "../desktop-connection.ts";
import { hostConnection } from "../host-client.ts";
import { i18n } from "../i18n.ts";
import type { DaemonActions } from "./DesktopDaemon.tsx";

export function useService(daemon?: DaemonActions) {
  const connection = useSyncExternalStore(desktopConnection.subscribe, desktopConnection.get, desktopConnection.get);
  useSyncExternalStore(hostConnection.subscribe, hostConnection.snapshot, hostConnection.snapshot);
  const host = hostConnection.get();
  // Desktop finds the service before the window observes it as a Host.
  const runtime = !daemon || connection.phase === "connected" ? host
    : { state: connection.phase, failure: host.failure };
  const { label: status, tone } = hostStatus(runtime);
  return { daemon, connection, host, runtime, status, tone };
}

export function ServiceMark({ tone }: Pick<ReturnType<typeof useService>, "tone">) {
  return <span className="activity-bar-status" data-tone={tone} aria-hidden="true">{tone === "error" ? <CircleAlert /> : null}</span>;
}

export function ServiceDetails({ service, card, close }: {
  service: ReturnType<typeof useService>;
  card: RefObject<HTMLDivElement | null>;
  close(focusButton: boolean): void;
}) {
  const { daemon, connection, runtime, tone } = service;
  const reconnect = async () => {
    const connected = await daemon!.reconnect();
    const stillOpen = !!card.current;
    // The button leaves with the problem, so the card keeps the focus.
    if (connected) { if (stillOpen) card.current?.focus(); return; }
    if (stillOpen) close(false);
    daemon!.showProblem(stillOpen);
  };
  return <>
    <div className="user-card-section">
      <Row kind="fact" label={i18n.t("Background service")}>
        <HostStatus runtime={runtime} showDetails={false} />
      </Row>
      {daemon && (tone === "error" || connection.phase === "connecting") ? <Button variant="outline" size="sm" disabled={connection.phase === "connecting"} focusableWhenDisabled
        onClick={() => { void reconnect(); }}>{i18n.t("Reconnect")}</Button> : null}
    </div>
    {daemon ? <div className="user-card-section user-card-actions">
      <Button variant="ghost" size="sm" onClick={() => { close(true); daemon.openInBrowser(); }}><ExternalLink aria-hidden="true" />{i18n.t("Open in browser")}</Button>
      <Button variant="ghost" size="sm" onClick={() => { close(true); daemon.stop(); }}><Power aria-hidden="true" />{i18n.t("Stop daemon")}</Button>
    </div> : null}
  </>;
}

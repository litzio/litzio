import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import type { DesktopBridge, SignedInUser } from "../../shared/desktop-bridge.ts";
import { DaemonRecoveryDialog, recoveryState, type RecoveryState, type RecoveryProblem } from "./DaemonRecoveryDialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useNotifications } from "@/components/ui/notification-center.tsx";
import { Row } from "@/components/ui/row.tsx";
import { Status } from "@/components/ui/status.tsx";
import { bindDesktopConnection, connectDesktop, desktopConnection, disconnectDesktop } from "../desktop-connection.ts";
import { i18n } from "../i18n.ts";
import { formatDateTime } from "../format-time.ts";
import { hostConnection } from "../host-client.ts";

/** What the service card can ask of the background service. */
export type DaemonActions = {
  openInBrowser(): void;
  stop(): void;
  /** Resolves to whether the window is connected again. */
  reconnect(): Promise<boolean>;
  checking: boolean;
  showProblem(): void;
};

/** The primary Desktop window owns the notification, recovery dialog and health checks. */
export function DesktopDaemon({ desktop, hasUnsavedWork, children }: {
  desktop: DesktopBridge; hasUnsavedWork(): boolean; children(actions: DaemonActions): ReactNode;
}) {
  const [recovery, setRecovery] = useState<RecoveryState>("startup");
  const connection = useSyncExternalStore(desktopConnection.subscribe, desktopConnection.get);
  useSyncExternalStore(hostConnection.subscribe, hostConnection.snapshot, hostConnection.snapshot);
  const host = hostConnection.get();
  const [problem, setProblem] = useState("");
  const [restart, setRestart] = useState<{ connection: typeof connection; instance?: string; error?: string }>();
  const probeRequired = connection.phase === "disconnected" && !connection.ended &&
    connection.kind !== "blocked" && connection.kind !== "unconfirmed" && !!desktop.daemonRestartTarget;
  const checking = probeRequired && restart?.connection !== connection;
  useEffect(() => {
    if (!probeRequired) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const probe = async () => {
      try {
        const instance = await desktop.daemonRestartTarget();
        if (!active) return;
        if (typeof instance === "object") return setRestart({ connection, error: instance.problem });
        setRestart({ connection, instance });
        if (instance) timer = setTimeout(probe, 5000);
      } catch (error) {
        if (active) setRestart({ connection, error: String(error) });
      }
    };
    void probe();
    return () => { active = false; clearTimeout(timer); };
  }, [desktop, connection, probeRequired]);
  const checkingConnection = !!connection.version && connection.phase !== "connecting" && !connection.ended;
  useEffect(() => {
    if (!checkingConnection || !desktop.checkDaemon) return;
    let active = true, checking = false;
    const isCurrent = () => active && desktopConnection.get().version === connection.version && desktopConnection.get().phase !== "connecting";
    const check = async () => {
      if (checking) return;
      checking = true;
      try {
        const failure = await desktop.checkDaemon();
        if (!isCurrent()) return;
        if (failure) disconnectDesktop(failure.problem, failure.ended, failure.kind);
        else if (desktopConnection.get().phase === "disconnected" && connection.version) bindDesktopConnection(connection.version);
      } catch (error) { if (isCurrent()) disconnectDesktop(String(error)); }
      finally { checking = false; }
    };
    void check();
    const timer = setInterval(() => { void check(); }, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [desktop, connection.version, checkingConnection]);
  const stop = async () => {
    const { version } = desktopConnection.get();
    try {
      if (await desktop.stopDaemon()) {
        const current = desktopConnection.get();
        if (current.version === version && current.phase !== "connecting") disconnectDesktop(undefined, true);
      }
    } catch (error) { setProblem(String(error)); }
  };
  const busy = connection.phase === "connecting" || checking;
  const hostFailed = host.state === "disconnected";
  const failure = useMemo<RecoveryProblem | null | undefined>(() => {
    if (busy) return;
    if (connection.phase === "connected") return hostFailed ? { kind: "other", problem: host.reason } : null;
    const target = restart?.connection === connection ? restart : undefined;
    return { kind: connection.kind ?? "other", problem: target?.error ?? connection.problem, instance: target?.instance };
  }, [busy, connection, restart, hostFailed, host.reason]);
  const next = recoveryState(recovery, failure, !!connection.used);
  if (next !== recovery) setRecovery(next);
  const dialog = typeof next === "object" ? next : undefined;
  const message = i18n.t(busy ? "Connecting to daemon" : "Cannot open or save documents");
  const showProblem = () => setRecovery("requested");
  useNotifications([
    ...(!dialog && failure !== null ? [{ id: "daemon-disconnected", message, severity: busy ? "info" as const : "error" as const,
      testId: "daemon-disconnected", revision: String(connection.used),
      actionLabel: i18n.t(busy ? "Reconnect" : "Troubleshoot…"), render: () => <>
        <p>{message}</p>
        {!busy && connection.used && <p>{i18n.t("You can keep editing. You can save once the problem is resolved.")}</p>}
        <div className="mt-2"><Button pending={busy} pendingLabel={i18n.t("Reconnect")} className="notification-reveal" variant="outline" size="sm" disabled={busy}
          onClick={showProblem}>{i18n.t("Troubleshoot…")}</Button></div>
      </> }] : []),
    ...(connection.version && connection.version.productVersion !== connection.version.desktopVersion ? [{ id: "daemon-version", message: i18n.t("Daemon version differs. Restart the daemon with the CLI to switch versions."), severity: "warning" as const }] : []),
    ...(problem ? [{ id: "daemon-problem", message: problem, severity: "error" as const }] : []),
  ]);
  return <>{dialog && <DaemonRecoveryDialog desktop={desktop} failure={dialog} busy={busy}
    hasUnsavedWork={hasUnsavedWork} close={() => setRecovery("closed")} />}
  {children({
    openInBrowser: () => { void desktop.openInBrowser().catch(error => setProblem(String(error))); },
    stop: () => { void stop(); },
    reconnect: async () => { await connectDesktop("manual"); return desktopConnection.get().phase === "connected"; },
    checking, showProblem,
  })}</>;
}

/** `user` names the run-as account only when it is that same account. */
export function DaemonStatus({ desktop, user, children }: { desktop: DesktopBridge; user?: SignedInUser | null; children?: ReactNode }) {
  const [info, setInfo] = useState<Awaited<ReturnType<DesktopBridge["daemonInfo"]>>>();
  useEffect(() => {
    let active = true;
    const read = () => { void desktop.daemonInfo?.().then(value => { if (active) setInfo(value); }).catch(() => {}); };
    read(); const timer = setInterval(read, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [desktop]);
  if (!info) return <>{children}</>;
  const host = hostConnection.get();
  const runAs = host.state === "connected" ? host.identity?.runAs : undefined;
  const person = runAs && user?.account.toLowerCase() === runAs.toLowerCase()
    ? [user.name, user.title, user.department].filter(Boolean).join(" · ") : "";
  return <>
    <Row kind="fact" label={i18n.t("Status")}><Status variant="plain" tone={info.state === "running" ? "ok" : "error"} label={i18n.t(info.state === "running" ? "Running" : "Unreachable")} /><span className="type-helper">{i18n.t(info.launcher === "desktop" ? "Desktop" : info.launcher === "cli-start" ? "CLI (start)" : "CLI (run)")} · {info.productVersion}</span></Row>
    <Row kind="fact" label={i18n.t("Address")}><span className="break-all">{info.url}</span></Row>
    {runAs ? <Row kind="fact" label={i18n.t("Run as")} description={i18n.t("This Host performs file operations and assistant execution with this account's permissions.")}>{person ? <span>{person}</span> : null}<span className={person ? "type-helper break-all" : "break-all"}>{runAs}</span></Row> : null}
    {children}
    <details className="settings-section settings-section--stacked"><summary>{i18n.t("Details")}</summary>
      <div>
        <Row kind="fact" label={i18n.t("Protocol version")}>{info.protocolVersion}</Row>
        <Row kind="fact" label={i18n.t("Process ID (PID)")}>{info.pid}</Row>
        <Row kind="fact" label={i18n.t("Start time")}><time dateTime={info.startedAt}>{formatDateTime(new Date(info.startedAt))}</time></Row>
        <Row kind="fact" label={i18n.t("Accessible folders")}>{info.roots.length ? <code>{info.roots.join(", ")}</code> : i18n.t("Unrestricted")}</Row>
        <Row kind="fact" label={i18n.t("Direct access from other devices")}>{i18n.t(info.nonLoopback ? "Allowed" : "Not allowed")}</Row>
        <Row kind="fact" label={i18n.t("Data folder")}><code>{info.daemonHome}</code></Row>
        <Row kind="fact" label={i18n.t("Executable")}><code>{info.executable}</code></Row>
        {info.log ? <Row kind="fact" label={i18n.t("Log file")}><code>{info.log}</code></Row> : null}
      </div>
    </details>
  </>;
}

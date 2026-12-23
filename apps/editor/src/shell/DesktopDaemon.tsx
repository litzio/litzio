import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Monitor } from "lucide-react";
import type { DesktopBridge, SignedInUser } from "../../shared/desktop-bridge.ts";
import { DangerConfirmation } from "@/components/ui/danger-confirmation.tsx";
import { Button } from "@/components/ui/button.tsx";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu.tsx";
import { useNotifications } from "@/components/ui/notification-center.tsx";
import { Row } from "@/components/ui/row.tsx";
import { Status } from "@/components/ui/status.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip.tsx";
import { bindDesktopConnection, connectDesktop, desktopConnection, disconnectDesktop } from "../desktop-connection.ts";
import { i18n } from "../i18n.ts";
import { hostConnection } from "../host-client.ts";

// Native errors include Electron wrappers; unknown failures keep a neutral explanation.
function connectionMessage(problem = "") {
  if (/Cannot verify daemon|Invalid daemon lock/.test(problem)) return "The background service could not be safely identified or stopped. Check the logs before trying again.";
  if (problem.includes("Daemon no longer stalled")) return "The service responded or its status changed. Try reconnecting.";
  if (problem.includes("EADDRINUSE")) return "The background service port is in use. Check the running service before reconnecting.";
  if (/daemon records|Daemon records/.test(problem)) return "The startup records may still be in use. Try reconnecting later.";
  if (problem.includes("protocol mismatch")) return "The local daemon uses an incompatible protocol.";
  if (problem.includes("fetch failed") || problem.includes("not responding")) return "The local daemon is not responding or is incompatible.";
  if (problem.includes("Daemon startup")) return "The local daemon could not be started.";
  return "Cannot connect to the local daemon.";
}

/** The Activity bar's Desktop item; tabIndex follows the bar's roving focus. */
export function DesktopMenu({ desktop, reveal, tabIndex }: { desktop: DesktopBridge; reveal: number; tabIndex?: number }) {
  const connection = useSyncExternalStore(desktopConnection.subscribe, desktopConnection.get);
  useSyncExternalStore(hostConnection.subscribe, hostConnection.snapshot, hostConnection.snapshot);
  const host = hostConnection.get();
  const reconnect = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!reveal) return;
    const frame = requestAnimationFrame(() => reconnect.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [reveal]);
  const [problem, setProblem] = useState("");
  const [restart, setRestart] = useState<{ instance?: string; error?: string }>({});
  const [confirm, setConfirm] = useState<string>();
  useEffect(() => {
    setRestart({});
    setConfirm(undefined);
    if (connection.phase !== "disconnected" || connection.ended || !desktop.daemonRestartTarget) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const probe = async () => {
      try {
        const instance = await desktop.daemonRestartTarget();
        if (!active) return;
        setRestart({ instance });
        if (instance) timer = setTimeout(probe, 5000);
      } catch (error) {
        if (active) setRestart({ error: String(error) });
      }
    };
    void probe();
    return () => { active = false; clearTimeout(timer); };
  }, [desktop, connection]);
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
        if (failure) disconnectDesktop(failure.problem, failure.ended);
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
  const busy = connection.phase === "connecting";
  const reason = restart.error ?? connection.problem ?? (connection.phase === "connected" ? host.reason : undefined);
  // Keep the same notice through reconnect; its disappearance acknowledges success.
  useNotifications([
    ...(connection.phase !== "connected" || host.state === "disconnected" ? [{ id: "daemon-disconnected", showRequest: reveal, message: i18n.t(busy ? "Connecting to daemon" : "Disconnected from daemon"), severity: busy ? "info" as const : "error" as const,
      testId: "daemon-disconnected", revision: JSON.stringify([busy, reason, restart.instance]), actionLabel: i18n.t("Reconnect"), render: () => <>
        <p>{i18n.t(busy ? "Connecting to daemon" : "Disconnected from daemon")}</p>
        {!busy ? <><p>{i18n.t(restart.instance ? "The background service is running but has stopped responding." : connectionMessage(reason))}</p>{connection.version ? <p className="break-all">{connection.version.url}</p> : null}{!restart.instance && <p>{i18n.t("Reconnect, or use the CLI matching the running daemon to stop it and start the desired version.")}</p>}</> : null}
        {reason ? <details><summary>{i18n.t("Details")}</summary><p className="break-all">{reason}</p></details> : null}
        <div className="mt-2 flex flex-wrap gap-2"><Button ref={reconnect} className="notification-reveal" variant="outline" size="sm" disabled={busy} onClick={() => { void connectDesktop("manual"); }}>{i18n.t("Reconnect")}</Button>
          {!busy && restart.instance && <Button variant="destructive" size="sm" onClick={() => setConfirm(restart.instance)}>{i18n.t("Force restart")}</Button>}
        </div></> }] : []),
    ...(connection.version && connection.version.productVersion !== connection.version.desktopVersion ? [{ id: "daemon-version", message: i18n.t("Daemon version differs. Restart the daemon with the CLI to switch versions."), severity: "warning" as const }] : []),
    ...(problem ? [{ id: "daemon-problem", message: problem, severity: "error" as const }] : []),
  ]);
  return <>{confirm && restart.instance === confirm && !busy && <DangerConfirmation
    title={i18n.t("Force restart the background service?")}
    description={i18n.t("Open documents keep your edits. Unsaved input in plugin screens will be lost. Ongoing assistant and plugin tasks will stop.")}
    action={i18n.t("Force restart")} pending={false} error="" returnFocus={reconnect}
    onClose={() => setConfirm(undefined)}
    onConfirm={() => { setConfirm(undefined); void connectDesktop("manual", confirm); }} />}
  <DropdownMenu><Tooltip>
    <TooltipTrigger render={<DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" data-activity-id="desktop" tabIndex={tabIndex} aria-label={i18n.t("Desktop menu")} />} />}><Monitor aria-hidden="true" /></TooltipTrigger>
    <TooltipContent side="right">{i18n.t("Desktop menu")}</TooltipContent></Tooltip>
    <DropdownMenuContent side="right" align="end">
      <DropdownMenuItem onClick={() => { void desktop.openInBrowser().catch(error => setProblem(String(error))); }}>{i18n.t("Open in browser")}</DropdownMenuItem>
      <DropdownMenuItem onClick={() => { void stop(); }}>{i18n.t("Stop daemon")}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu></>;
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
    <details className="settings-section"><summary>{i18n.t("Details")}</summary>

        {Object.entries({ protocolVersion: info.protocolVersion, pid: info.pid, startedAt: info.startedAt, access: info.roots.length ? info.roots.join(", ") : "unrestricted", nonLoopback: String(info.nonLoopback), daemonHome: info.daemonHome, executable: info.executable, ...(info.log ? { log: info.log } : {}) }).map(([name, value]) => <Row kind="fact" key={name} label={name}><code>{value}</code></Row>)}

    </details>
  </>;
}

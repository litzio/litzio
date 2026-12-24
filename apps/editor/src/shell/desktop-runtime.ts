import type { DesktopBridge, DesktopInfo, HostConnection, RestartCheck } from "../../shared/desktop-bridge.ts";
import { desktopConnection } from "../desktop-connection.ts";
import { messageOf } from "../document-session.ts";
import { monitorDesktopHost } from "../host-client.ts";
import type { UiMessage } from "../ui-message.ts";

/**
 * The version the title-strip Update button names: one ready to install, or one whose download failed. A failed
 * version keeps the button while it is checked and downloaded again; a first download does not show it.
 */
export function updateButton(info: DesktopInfo | null): { version: string; failed: boolean; installing: boolean } | undefined {
  const state = info?.update;
  if (state?.phase === "downloaded" || state?.phase === "installing") return { version: state.version, failed: false, installing: state.phase === "installing" };
  const failed = state?.phase === "downloading" ? state.retry && state : state?.phase === "checking" || state?.phase === "error" ? state.update : undefined;
  return failed ? { version: failed.version, failed: true, installing: false } : undefined;
}

type DesktopRuntimeHandlers = {
  problem(message: UiMessage): void;
  /** Answers from the window's current state, synchronously. */
  restartCheck(): RestartCheck;
  /** A newly verified connection, or undefined when the connection was ended. */
  connection(version?: HostConnection): void;
};

/**
 * The primary window's Desktop information, update state, restart check and connection monitoring.
 * It runs from the first subscriber to the last: the first one reads info() once and starts the
 * listeners, and the last unsubscribe stops all of them. The information read so far is kept.
 */
export function createDesktopRuntime(desktop: DesktopBridge, on: DesktopRuntimeHandlers) {
  let info: DesktopInfo | null = null;
  let stop: (() => void) | undefined;
  const listeners = new Set<() => void>();

  function setInfo(next: DesktopInfo): void {
    info = next;
    listeners.forEach(listener => listener());
  }

  function start(): () => void {
    let active = true;
    let stopMonitor: (() => void) | undefined;
    void desktop.info().then(next => {
      if (!active) return;
      setInfo(next);
      stopMonitor = monitorDesktopHost(next.version);
    }).catch((cause: unknown) => {
      if (active) on.problem({ key: "Desktop settings unavailable: {{reason}}", values: { reason: messageOf(cause) } });
    });
    const stopState = desktop.onUpdateState(update => { if (info) setInfo({ ...info, update }); });
    const stopCheck = desktop.onRestartCheck(on.restartCheck);
    let version = desktopConnection.get().version;
    const stopConnection = desktopConnection.subscribe(() => {
      const next = desktopConnection.get();
      const changed = next.phase === "connected" && next.version !== version;
      if (changed) version = next.version;
      if (changed || next.ended) on.connection(changed ? next.version : undefined);
    });
    return () => {
      active = false;
      stopMonitor?.();
      stopState();
      stopCheck();
      stopConnection();
    };
  }

  return {
    get: () => info,
    setInfo,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      stop ??= start();
      return () => {
        listeners.delete(listener);
        if (listeners.size) return;
        stop?.();
        stop = undefined;
      };
    },
  };
}

/** A detached window with a plugin screen monitors the connection its primary window shares with it. */
export function monitorDetachedScreenHost(): () => void {
  let stop: (() => void) | undefined;
  const monitor = () => {
    stop?.();
    stop = undefined;
    const { phase, version } = desktopConnection.get();
    if (phase === "connected" && version) stop = monitorDesktopHost(version.desktopVersion);
  };
  const unsubscribe = desktopConnection.subscribe(monitor);
  monitor();
  return () => { unsubscribe(); stop?.(); };
}

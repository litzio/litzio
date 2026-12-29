import type { DaemonFailure, HostConnection } from "../shared/desktop-bridge.ts";
import { hostConnection, setDesktopHost } from "./host-client.ts";

type Connection = {
  phase: "connecting" | "connected" | "disconnected";
  problem?: string;
  kind?: DaemonFailure["kind"];
  /** Stays true for this window even when manual reconnect drops the last verified version. */
  used?: boolean;
  version?: HostConnection;
  ended?: boolean;
};
let state: Connection = { phase: "connecting" };
const listeners = new Set<() => void>();
export const desktopConnection = {
  get: () => state,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
};
function update(value: Connection) { state = value; listeners.forEach(listener => listener()); }
export function disconnectDesktop(problem?: string, ended = false, kind: DaemonFailure["kind"] = "other") {
  if (ended) hostConnection.endScreenConnection();
  if (state.phase === "connected" || ended || (state.phase === "disconnected" && !state.ended && (state.problem !== problem || state.kind !== kind))) {
    hostConnection.disconnect(problem);
    update({ ...state, phase: "disconnected", problem, ended, kind });
  }
}
export function bindDesktopConnection(version: HostConnection): void {
  setDesktopHost(version.url, version.instanceId, version.screenInstanceGuard);
  update({ phase: "connected", used: true, version });
}
export async function connectDesktop(intent: "initial" | "reopen" | "manual" = "initial", restartInstance?: string): Promise<void> {
  const desktop = window.litzioDesktop;
  if (!desktop) return;
  const ended = intent === "manual";
  if (ended) hostConnection.endScreenConnection();
  update({ ...state, phase: "connecting", problem: undefined, ended });
  let failure: DaemonFailure;
  try {
    const version = await (intent === "initial" ? desktop.hostConnection() : desktop.reconnectDaemon(restartInstance));
    if (!("problem" in version)) return bindDesktopConnection(version);
    failure = version;
  } catch (error) {
    failure = { kind: "other", problem: String(error) };
  }
  hostConnection.disconnect(failure.problem);
  // Reopening the window only retries discovery. Keep monitoring the last verified instance.
  update({ phase: "disconnected", ...failure, used: state.used, version: intent === "reopen" ? state.version : undefined });
}

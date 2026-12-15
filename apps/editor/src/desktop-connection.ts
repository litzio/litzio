import type { HostConnection } from "../shared/desktop-bridge.ts";
import { hostConnection, setDesktopHost } from "./host-client.ts";

type Connection = { phase: "connecting" | "connected" | "disconnected"; problem?: string; version?: HostConnection; ended?: boolean };
let state: Connection = { phase: "connecting" };
const listeners = new Set<() => void>();
export const desktopConnection = {
  get: () => state,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
};
function update(value: Connection) { state = value; listeners.forEach(listener => listener()); }
export function disconnectDesktop(problem?: string, ended = false) {
  if (ended) hostConnection.endScreenConnection();
  if (state.phase === "connected" || ended || (state.phase === "disconnected" && !state.ended && state.problem !== problem)) {
    hostConnection.disconnect(problem);
    update({ ...state, phase: "disconnected", problem, ended });
  }
}
export function bindDesktopConnection(version: HostConnection): void {
  setDesktopHost(version.url, version.instanceId, version.screenInstanceGuard);
  update({ phase: "connected", version });
}
export async function connectDesktop(reconnect = false, restartInstance?: string): Promise<void> {
  const desktop = window.litzioDesktop;
  if (!desktop) return;
  if (reconnect) hostConnection.endScreenConnection();
  update({ ...state, phase: "connecting", problem: undefined });
  try {
    const version = await (reconnect ? desktop.reconnectDaemon(restartInstance) : desktop.hostConnection());
    bindDesktopConnection(version);
  } catch (error) {
    hostConnection.disconnect(String(error));
    update({ phase: "disconnected", problem: String(error) });
  }
}

import path from "node:path";
import type { OpenFileReceipt } from "../shared/open-file.ts";

// Background browser tabs can throttle the Explorer polling interval to one minute.
const WINDOW_LEASE_MS = 90_000;
const validWindowId = (value: unknown): value is string => typeof value === "string" && /^[0-9]+(?:-[0-9]+){3}$/.test(value) && value.length <= 43;

type OpenRoot = { path: string; id: string };
type WindowScope = { roots: OpenRoot[]; observedAt: number; visibleAt: number; pending: { receipt: OpenFileReceipt; expiresAt: number; root: OpenRoot }[] };

export function createWindowRequests(now: () => number) {
  const windows = new Map<string, WindowScope>();

  function prune() {
    const time = now();
    for (const [id, window] of windows) {
      if (time - window.observedAt >= WINDOW_LEASE_MS) windows.delete(id);
      else window.pending = window.pending.filter(item => item.expiresAt > time);
    }
  }

  function poll(id: unknown, roots: unknown, take: boolean): OpenFileReceipt[] {
    if (!validWindowId(id) || !Array.isArray(roots) || !roots.every(root => root && typeof root.path === "string" &&
      path.isAbsolute(root.path) && typeof root.id === "string" && /^[a-f0-9]{64}$/.test(root.id))) throw new Error("Invalid open window scope.");
    prune();
    const previous = windows.get(id);
    const time = now();
    const scope: WindowScope = { roots, observedAt: time, visibleAt: take ? time : previous?.visibleAt ?? -Infinity, pending: previous?.pending.filter(item =>
      roots.some(root => root.path === item.root.path && root.id === item.root.id)) ?? [] };
    windows.set(id, scope);
    return take ? scope.pending.splice(0).map(item => item.receipt) : [];
  }

  function select(submissionId: string | undefined, submissionWindow: (id: string) => string | undefined) {
    prune();
    // A new page takes precedence over its predecessor once its first visible poll reaches the Host.
    return submissionId === undefined
      ? [...windows.values()].sort((a, b) => b.visibleAt - a.visibleAt)[0]
      : windows.get(submissionWindow(submissionId) ?? "");
  }

  return { poll, select };
}

import { randomUUID } from "node:crypto";
import { lstatSync } from "node:fs";
import path from "node:path";
import type { OpenFileReceipt } from "../shared/open-file.ts";
import { accessPath, actualFolderMembership, canonicalFilePath, FileAccessError, inside, rootIdentity, type FileAccess } from "./file-access.ts";

const OPEN_TTL_MS = 30_000;
// Background browser tabs can throttle the Explorer polling interval to one minute.
const WINDOW_LEASE_MS = 90_000;
const validWindowId = (value: unknown): value is string => typeof value === "string" && /^[0-9]+(?:-[0-9]+){3}$/.test(value) && value.length <= 43;

type OpenRoot = { path: string; id: string };
type WindowScope = { roots: OpenRoot[]; observedAt: number; visibleAt: number; pending: { receipt: OpenFileReceipt; expiresAt: number; root: OpenRoot }[] };

export function createOpenFileOperation(access: FileAccess, now = Date.now) {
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

  function enqueue(input: unknown, submissionWindow: (id: string) => string | undefined): OpenFileReceipt {
    if (!input || typeof input !== "object" || !Object.hasOwn(input, "path")) throw new Error("An absolute file path is required.");
    const { path: target, beside = false, submissionId } = input as Record<string, unknown>;
    if (typeof target !== "string" || !path.isAbsolute(target) || target.includes("\0") || typeof beside !== "boolean" ||
        (submissionId !== undefined && (typeof submissionId !== "string" || !/^[a-zA-Z0-9-]{1,128}$/.test(submissionId)))) throw new Error("Invalid file open request.");
    prune();
    // A new page takes precedence over its predecessor once its first visible poll reaches the Host.
    const window = submissionId === undefined
      ? [...windows.values()].sort((a, b) => b.visibleAt - a.visibleAt)[0]
      : windows.get(submissionWindow(submissionId) ?? "");
    if (!window) throw new Error("No target Litzio window is available.");
    const requested = path.resolve(target);
    const root = window.roots.find(root => requested !== root.path && inside(root.path, requested));
    if (!root) throw new FileAccessError("The file is outside the target window's opened folders.");
    if (rootIdentity(root.path, access) !== root.id) throw new FileAccessError("The opened folder changed or is unavailable.");
    const file = accessPath(requested, access);
    const entry = lstatSync(file, { throwIfNoEntry: false });
    if (!entry?.isFile() || path.basename(file).startsWith(".")) throw new Error("The file is missing or cannot be opened.");
    if (actualFolderMembership(root.path, file, access) !== "inside") throw new FileAccessError("The file is outside the target window's opened folders.");
    const relative = path.relative(canonicalFilePath(root.path), canonicalFilePath(file));
    const receipt: OpenFileReceipt = { status: "queued", id: randomUUID(), path: path.join(root.path, relative), beside };
    window.pending.push({ receipt, root, expiresAt: now() + OPEN_TTL_MS });
    return receipt;
  }

  return { poll, enqueue };
}

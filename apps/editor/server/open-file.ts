import { randomUUID } from "node:crypto";
import { lstatSync } from "node:fs";
import path from "node:path";
import type { OpenFileReceipt } from "../shared/open-file.ts";
import { accessPath, actualFolderMembership, canonicalFilePath, FileAccessError, inside, rootIdentity, type FileAccess } from "./file-access.ts";
import { createWindowRequests } from "./window-requests.ts";

const OPEN_TTL_MS = 30_000;

export function createOpenFileOperation(access: FileAccess, now = Date.now) {
  const windows = createWindowRequests(now);

  function enqueue(input: unknown, submissionWindow: (id: string) => string | undefined): OpenFileReceipt {
    if (!input || typeof input !== "object" || !Object.hasOwn(input, "path")) throw new Error("An absolute file path is required.");
    const { path: target, beside = false, submissionId } = input as Record<string, unknown>;
    if (typeof target !== "string" || !path.isAbsolute(target) || target.includes("\0") || typeof beside !== "boolean" ||
        (submissionId !== undefined && (typeof submissionId !== "string" || !/^[a-zA-Z0-9-]{1,128}$/.test(submissionId)))) throw new Error("Invalid file open request.");
    const window = windows.select("file", submissionId, submissionWindow);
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

  return { ...windows, enqueue };
}

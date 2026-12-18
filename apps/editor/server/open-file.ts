import { randomUUID } from "node:crypto";
import { lstatSync } from "node:fs";
import path from "node:path";
import type { OpenFileDelivery, OpenFileReceipt } from "../shared/open-file.ts";
import { isHtmlPreviewFile } from "../shared/html-preview.ts";
import { accessPath, canonicalFilePath, type FileAccess } from "./file-access.ts";
import { fileEntry } from "./document-reader.ts";
import { createWindowRequests } from "./window-requests.ts";

const OPEN_TTL_MS = 30_000;

/** The canonical path of a visible regular file the Host's path policy allows. Opened folders do not bound it. */
function openableFile(requested: string, access: FileAccess): string {
  const file = accessPath(requested, access);
  const entry = lstatSync(file, { throwIfNoEntry: false });
  if (!entry?.isFile() || path.basename(file).startsWith(".")) throw new Error("The file is missing or cannot be opened.");
  const canonical = canonicalFilePath(file);
  // An HTML preview runs the page's scripts. The user opens it from a link or the Explorer.
  if (isHtmlPreviewFile(canonical)) throw new Error("HTML files are not opened automatically. Link the file so the user can open it.");
  return canonical;
}

export function createOpenFileOperation(access: FileAccess, now = Date.now) {
  const windows = createWindowRequests(now);

  function enqueue(input: unknown, submissionWindow: (id: string) => string | undefined): OpenFileReceipt {
    if (!input || typeof input !== "object" || !Object.hasOwn(input, "path")) throw new Error("An absolute file path is required.");
    const { path: target, beside = false, submissionId } = input as Record<string, unknown>;
    if (typeof target !== "string" || !path.isAbsolute(target) || target.includes("\0") || typeof beside !== "boolean" ||
        (submissionId !== undefined && (typeof submissionId !== "string" || !/^[a-zA-Z0-9-]{1,128}$/.test(submissionId)))) throw new Error("Invalid file open request.");
    const window = windows.select("file", submissionId, submissionWindow);
    if (!window) throw new Error("No target Litzio window is available.");
    const receipt: OpenFileReceipt = { status: "queued", id: randomUUID(), path: openableFile(path.resolve(target), access), beside };
    window.pending.push({ receipt, expiresAt: now() + OPEN_TTL_MS });
    return receipt;
  }

  /** A visible poll takes the window's requests. Each is checked again; a file now missing, replaced by a link or moved through a link is dropped. */
  function poll(id: unknown, take: boolean): OpenFileDelivery[] {
    return windows.poll(id, take).flatMap(({ path: file, beside }) => {
      try {
        if (openableFile(file, access) !== file) return [];
      } catch { return []; }
      return [{ path: file, beside, kind: fileEntry(file).kind as OpenFileDelivery["kind"] }];
    });
  }

  return { ...windows, enqueue, poll };
}

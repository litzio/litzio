import type { HostClient } from "../host-client.ts";
import type { DuplicateFileResponse, FileOperationResponse, DeletionConfirmation, FolderTrashResult, MoveFileRequest, RenameFileRequest } from "../../shared/file-operations.ts";
import { i18n, type MessageKey } from "../i18n.ts";
import { splitDocumentPath } from "./document-path.ts";

/**
 * Host requests for Rename, Delete, Duplicate, and folder Trash, and how their replies read.
 * Every value is captured by the caller when the action starts (client, root, path, revision,
 * identity); nothing here reads tabs, sessions or the active tab, so a reply belongs to the
 * target the action started with.
 */

export type FileActionRequest = {
  action: "rename" | "delete"; root: string; path: string;
  confirmation?: DeletionConfirmation;
  /** Folder Trash checks this window's unsaved tabs and verifies cleanup candidates. */
  folder?: { openDocuments: string[]; cleanupPaths: string[] };
  /** Rename or move: the new location and this window's dirty documents. An image rename is checked, then confirmed. */
  rename?: Pick<MoveFileRequest, "openDocuments" | "expectedRevision" | "destinationRoot"> & Pick<RenameFileRequest, "checkOnly" | "referenceRoot" | "confirmedDocuments" | "confirmedIncomplete"> & { name?: string; destinationFolder?: string };
  /** Image rename from a Figure form: that form's own document. */
  figureDocument?: NonNullable<RenameFileRequest["figureDocument"]>;
};

export type FileActionResult = Partial<Omit<FileOperationResponse, "path">> & Partial<Pick<FolderTrashResult, "unsavedDocuments" | "containedPaths">> & {
  path?: unknown; error?: string; references?: string[]; linkedDocuments?: string[];
};
export type FileActionReply = { ok: boolean; status: number; result: FileActionResult };

/** Sends one file action. A lost folder Trash or image rename reply leaves files uncertain, so it says so. */
export async function requestFileAction(client: HostClient, request: FileActionRequest): Promise<FileActionReply> {
  const { action, root, path, confirmation, folder, rename, figureDocument } = request;
  const interrupted = (cause: unknown): never => {
    if (rename?.checkOnly) throw cause;
    if (folder) throw new Error(i18n.t("The Trash operation did not complete reliably. Some items may have moved. Check the source folder and OS Trash before trying again."));
    if (action === "delete") throw new Error(i18n.t("The deletion response was interrupted. Check the folder before trying again."));
    if (rename?.destinationFolder) throw new Error(i18n.t("The move response was interrupted. Check both folders before trying again."));
    if (figureDocument) throw new Error(i18n.t("The image rename response was interrupted. Files may have changed. Keep your edits and check the files before Reloading."));
    throw cause;
  };
  const response = await client.request(folder ? "/api/folder-trash" : `/api/file`, {
    method: folder ? "POST" : action === "delete" ? "DELETE" : "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ root, path,
      ...(folder ? { expectedIdentity: confirmation?.identity, expectedRevision: confirmation?.revision, openDocuments: folder.openDocuments, cleanupPaths: folder.cleanupPaths } : { confirmation }),
      ...(action === "rename" && rename ? rename : {}),
      ...(figureDocument ? { figureDocument } : {}) }),
  }).catch(interrupted);
  const result: FileActionResult = await response.json().catch(interrupted);
  return { ok: response.ok, status: response.status, result };
}

/** Copies a file's saved bytes beside it; returns the copy's path. A lost reply may still have copied. */
export async function requestFileDuplicate(client: HostClient, root: string, path: string): Promise<string> {
  const interrupted = (): never => { throw new Error(i18n.t("The duplicate response was interrupted. Check the folder before trying again.")); };
  const response = await client.request("/api/file-duplicate", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ root, path }) }).catch(interrupted);
  const result: Partial<DuplicateFileResponse> & { error?: string } = await response.json().catch(interrupted);
  if (!response.ok || typeof result.path !== "string") throw new Error(result.error ? i18n.t(result.error as MessageKey) : `File operation failed (${response.status})`);
  return result.path;
}

export async function requestSaveAsName(client: HostClient, root: string, path: string, extension: string): Promise<string> {
  const response = await client.request(`/api/file-save-as?${new URLSearchParams({ root, path, extension })}`);
  const result: { name?: string; error?: string } = await response.json();
  if (!response.ok || typeof result.name !== "string") throw new Error(result.error ? i18n.t(result.error as MessageKey) : i18n.t("Unavailable"));
  return result.name;
}

export async function requestSaveAs(client: HostClient, request: import("../../shared/file-operations.ts").SaveAsRequest): Promise<{ path: string; canonicalPath?: string }> {
  const interrupted = (): never => { throw new Error(i18n.t("The Save as response was interrupted. Check the folder before trying again.")); };
  const response = await client.request("/api/file-save-as", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request) }).catch(interrupted);
  const result: Partial<DuplicateFileResponse> & { error?: string } = await response.json().catch(interrupted);
  if (!response.ok || typeof result.path !== "string") throw new Error(result.error ? i18n.t(result.error as MessageKey) : `File operation failed (${response.status})`);
  return { path: result.path, canonicalPath: result.canonicalPath };
}

/** The Host refused because open work needs attention first. */
export function saveFirstRefusal(result: FileActionResult, folder: boolean, unsavedScreenPaths: readonly string[], retainedPaths: readonly string[] = []): Error | undefined {
  if (folder && result.unsavedDocuments?.length) {
    const recovery = result.unsavedDocuments.filter(path => retainedPaths.includes(path));
    if (recovery.length) return new Error(i18n.t("Review recovery for {{documents}} in Notifications. If you dismissed the notice, close and reopen the affected files.",
      { documents: recovery.map(path => splitDocumentPath(path).name).join(", ") }));
    const names = result.unsavedDocuments.map(path => splitDocumentPath(path).name).join(", ");
    return result.unsavedDocuments.some(path => unsavedScreenPaths.includes(path))
      ? new Error(i18n.t("Save or discard changes in these tabs before moving the folder to Trash: {{names}}", { names }))
      : new Error(i18n.t("Save these documents before moving the folder to Trash: {{documents}}", { documents: names }));
  }
  if (Array.isArray(result.references)) return new Error(i18n.t("Save these documents before renaming the image: {{documents}}", { documents: result.references.join(", ") }));
  if (Array.isArray(result.linkedDocuments)) return new Error(i18n.t("These documents have hard links, so their image references cannot be updated: {{documents}}", { documents: result.linkedDocuments.join(", ") }));
  return undefined;
}

/** The operation did not complete: the Host's own message, or the status. */
export function fileActionFailure({ ok, status, result }: FileActionReply): Error | undefined {
  if (ok && typeof result.path === "string") return undefined;
  return new Error(result.error ? i18n.t(result.error as MessageKey) : `File operation failed (${status})`);
}

/** Paths the Host verified inside a trashed folder; only these tabs close. */
export function trashedPaths(result: FileActionResult): string[] {
  return Array.isArray(result.containedPaths) ? result.containedPaths.filter((path: unknown): path is string => typeof path === "string") : [];
}

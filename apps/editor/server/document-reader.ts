import { setImmediate } from "node:timers/promises";
import fs, { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { writeIssueOf } from "@litzio/core";
import { decodeUtf8, prepareFileCreation, textRevision } from "@litzio/file-commit";
import { accessPath, canonicalFilePath, directFileParent, inside, LOCAL_FILE_ACCESS, rootIdentity, directoryIdentity, type FileAccess } from "./file-access.ts";
import { resolveDocumentPath, resolveEditorPath } from "./document-path.ts";
import { entryKind, entryKindAsync, type EntryKind } from "./entry-kind.ts";
import { readModel } from "./document-replay.ts";
import type { DocumentSaveCache } from "./document-save-cache.ts";
import type { DocumentFileResponse, EditorFileResponse, FolderBrowseResponse, FolderCrumb, FolderEntry, FolderResponse } from "../shared/document-protocol.ts";
import { isNewItemName } from "../shared/file-operations.ts";
import { isEditorFile, isPlainTextFile, PLAIN_TEXT_MAX_BYTES } from "../shared/text-files.ts";

/** Media a document can show from beside it, by extension; also what choosing an image lists. */
export const MEDIA_TYPES: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml",
};

export const documentRevision = textRevision;

export function loadDocumentFile(requestedPath?: string, access: FileAccess = LOCAL_FILE_ACCESS): DocumentFileResponse {
  const filePath = resolveDocumentPath(requestedPath, access);
  const source = decodeUtf8(readFileSync(filePath));
  return { kind: "native", path: filePath, source, ...readModel(source), revision: documentRevision(source) };
}

export function readEditorMarkdown(filePath: string, source: string, cache?: DocumentSaveCache) {
  try { return { kind: "native" as const, ...readModel(cache?.open(filePath, source) ?? source) }; }
  catch (error) {
    const issue = writeIssueOf(error);
    return { kind: "text" as const, ...(issue.code === "parser-loss" ? { issue } : {}) };
  }
}

export function editorFile(filePath: string, source: string, cache?: DocumentSaveCache): EditorFileResponse {
  const file = { path: filePath, source, revision: documentRevision(source) };
  return path.extname(filePath).toLowerCase() === ".md"
    ? { ...file, ...readEditorMarkdown(filePath, source, cache) }
    : { ...file, kind: "text" };
}

export class TextFileTooLargeError extends Error {
  constructor() { super(`Text files larger than ${PLAIN_TEXT_MAX_BYTES / 1024 / 1024} MiB cannot be opened or saved.`); }
}

/** Call with the file's stat size before reading it, or with the byte length about to be written. */
export function checkTextFileSize(filePath: string, bytes: number): void {
  if (isPlainTextFile(filePath) && bytes > PLAIN_TEXT_MAX_BYTES) throw new TextFileTooLargeError();
}

export function loadEditorFile(requestedPath?: string, access: FileAccess = LOCAL_FILE_ACCESS, cache?: DocumentSaveCache): EditorFileResponse {
  const filePath = resolveEditorPath(requestedPath, access);
  checkTextFileSize(filePath, statSync(filePath).size);
  return editorFile(filePath, decodeUtf8(readFileSync(filePath)), cache);
}

const entryOrder = new Intl.Collator(undefined, { numeric: true });

/** Check the directory entry itself, including hidden files and dangling symlinks. */
export function checkFileTarget(directory: string, requestedName: string, access: FileAccess): { path: string; exists: boolean } {
  if (!path.isAbsolute(directory)) throw new Error("An absolute folder path is required.");
  const name = requestedName.trim();
  if (!isNewItemName(name)) throw new Error("Enter a file name without a directory path.");
  const parent = path.resolve(accessPath(directory, access));
  if (!statSync(parent).isDirectory()) throw new Error("folder path must point to a directory");
  const target = path.join(parent, name);
  prepareFileCreation(target);
  const exists = fs.lstatSync(target, { throwIfNoEntry: false }) !== undefined;
  return { path: exists ? target : accessPath(target, access, true), exists };
}

/**
 * One level of a folder the user chose. Regular folders and files of every extension are listed:
 * hidden entries and symlinks are left out, and a requested folder must stay inside the chosen
 * one, symlinks resolved. Markdown admission is decided on Open. Nothing is remembered between requests.
 */
function folderPaths(requestedRoot: string | undefined, requestedPath: string | undefined, access: FileAccess) {
  if (!requestedRoot?.trim()) throw new Error("folder path is required");
  const root = path.resolve(accessPath(requestedRoot.trim(), access));
  const folder = path.resolve(accessPath(requestedPath?.trim() || root, access));
  if (!inside(root, folder)) throw new Error("folder is outside the chosen folder");
  return { root, folder };
}

function treeLocation(root: string, folder: string, rootId: string) {
  return { rootId, root, path: folder, ...(path.relative(root, folder) === "" ? {} : { parent: path.dirname(folder) }) };
}

// Synchronous document tools use this entry point. HTTP listings use listFolderAsync.
export function listFolder(requestedRoot: string | undefined, requestedPath?: string, access: FileAccess = LOCAL_FILE_ACCESS): FolderResponse {
  const { root, folder } = folderPaths(requestedRoot, requestedPath, access);
  try {
    if (!statSync(folder).isDirectory()) throw new Error("folder path must point to a directory");
    if (!inside(fs.realpathSync(root), fs.realpathSync(folder))) throw new Error("folder symlink escapes the chosen folder");
    const location = treeLocation(root, folder, rootIdentity(root, access));
    const entries: FolderEntry[] = [];
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const item = folderItem(folder, entry.name, entryKind(folder, entry), "all");
      if (!item) continue;
      try { addMetadata(item, statSync(item.path)); } catch { /* optional */ }
      entries.push(item);
    }
    return { ...location, entries: entries.sort(compareEntries) };
  } catch (error) { return folderError(error); }
}

export async function listFolderAsync(requestedRoot: string | undefined, requestedPath: string | undefined, access: FileAccess, metadata: boolean, signal: AbortSignal): Promise<FolderResponse> {
  const { root, folder } = folderPaths(requestedRoot, requestedPath, access);
  return readFolder(folder, "all", metadata, signal, async () => {
    if (!inside(await fs.promises.realpath(root), await fs.promises.realpath(folder))) throw new Error("folder symlink escapes the chosen folder");
    return treeLocation(root, folder, directoryIdentity(await fs.promises.stat(root, { bigint: true })));
  });
}

/** One folder with Host-bounded crumbs and filtered entries, never file contents. */
export async function browseFolder(requestedPath: string | undefined, access: FileAccess = LOCAL_FILE_ACCESS, files: FileKind | "all" = "document", metadata = true, signal?: AbortSignal): Promise<FolderBrowseResponse> {
  if (!requestedPath?.trim()) throw new Error("folder path is required");
  const folder = path.resolve(accessPath(requestedPath.trim(), access));
  const boundary = access?.boundary(folder);
  return readFolder(folder, files, metadata, signal, () => {
    const crumbs: FolderCrumb[] = [];
    for (let current = folder; ; current = path.dirname(current)) {
      const root = boundary ? path.relative(boundary, current) === "" : path.dirname(current) === current;
      crumbs.unshift({ name: root && !boundary ? current.replace(/[\\/]+$/, "") || current : path.basename(current) || current, path: current });
      if (root) break;
    }
    return { path: folder, crumbs };
  });
}

type FileKind = "document" | "image" | "pdf";
const fileKinds: Record<FileKind, (name: string) => boolean> = {
  document: isEditorFile,
  image: name => Object.hasOwn(MEDIA_TYPES, path.extname(name).toLowerCase()),
  pdf: name => path.extname(name).toLowerCase() === ".pdf",
};

function folderItem(folder: string, name: string, type: EntryKind, files: FileKind | "all"): FolderEntry | undefined {
  const kind = type !== "file" ? type : files === "all"
    ? fileKinds.document(name) ? "document" : fileKinds.image(name) ? "image" : "file"
    : fileKinds[files](name) ? files === "pdf" ? "file" : files : undefined;
  return kind && { name, kind, path: path.join(folder, name) };
}

/** A file's Explorer kind, classified by its name as in folder listings. */
export function fileEntry(file: string): FolderEntry {
  return folderItem(path.dirname(file), path.basename(file), "file", "all")!;
}

/** Resolve only the clicked entry. Never follow a replacement link or classify an alias by its suffix. */
export function linkedFile(requested: string, access: FileAccess): FolderEntry | undefined {
  if (!path.isAbsolute(requested) || requested !== path.resolve(requested) || requested !== requested.trim()) return;
  const name = path.basename(requested);
  if (name.startsWith(".")) return;
  try {
    const file = accessPath(requested, access);
    const realParent = directFileParent(path.dirname(file), access);
    if (!realParent || !fs.lstatSync(file).isFile() || canonicalFilePath(file) !== path.join(realParent, name)) return;
    return fileEntry(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

function addMetadata(item: FolderEntry, metadata: fs.Stats) {
  item.modifiedAt = metadata.mtime.toISOString();
  if (item.kind !== "folder") item.size = metadata.size;
}

function compareEntries(a: FolderEntry, b: FolderEntry) {
  return a.kind === "folder" && b.kind !== "folder" ? -1 : b.kind === "folder" && a.kind !== "folder" ? 1 : entryOrder.compare(a.name, b.name);
}

async function readFolder<T>(folder: string, files: FileKind | "all", metadata: boolean, signal: AbortSignal | undefined, check: () => T | Promise<T>): Promise<T & { entries: FolderEntry[] }> {
  try {
    if (!(await fs.promises.stat(folder)).isDirectory()) throw new Error("folder path must point to a directory");
    const result = await check();
    const entries: FolderEntry[] = [];
    const pending = (await fs.promises.readdir(folder, { withFileTypes: true })).values();
    // Bound outstanding stats so navigation and other Host work can share the fs pool.
    async function collect() {
      let count = 0;
      for (const entry of pending) {
        signal?.throwIfAborted();
        if (!metadata && ++count % 128 === 0) await setImmediate();
        if (entry.name.startsWith(".")) continue;
        const type = await entryKindAsync(folder, entry).catch(() => undefined);
        const item = folderItem(folder, entry.name, type, files);
        if (!item) continue;
        if (metadata) {
          try { addMetadata(item, await fs.promises.lstat(item.path)); } catch { /* optional */ }
        }
        entries.push(item);
      }
    }
    await Promise.all(Array.from({ length: 8 }, collect));
    return { ...result, entries: entries.sort(compareEntries) };
  } catch (error) { return folderError(error); }
}

function folderError(error: unknown): never {
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "ENOENT") throw new Error("folder does not exist");
  if (code === "ENOTDIR") throw new Error("folder path must point to a directory");
  if (code === "EACCES" || code === "EPERM") throw new Error("folder cannot be read: permission denied");
  throw error;
}

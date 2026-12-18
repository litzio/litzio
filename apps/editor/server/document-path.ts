import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertUnicode } from "@litzio/file-commit";
import { isEditorFile, PLAIN_TEXT_EXTENSIONS } from "../shared/text-files.ts";
import { accessPath, canonicalFilePath, FileAccessError, inside, LOCAL_FILE_ACCESS, type FileAccess } from "./file-access.ts";

const editorRoot = fileURLToPath(new URL("..", import.meta.url));

const DOCUMENT_DIR = path.join(editorRoot, "document");

const DEFAULT_DOCUMENT_PATH = path.join(DOCUMENT_DIR, "technical-document.md");

export function resolveDocumentPath(requestedPath?: string, access: FileAccess = LOCAL_FILE_ACCESS, create = false): string {
  return resolveEditorPath(requestedPath, access, create, false);
}

/** Only opening existing files and plain-text saving admit the plain-text extensions. New remains native .md. */
export function resolveEditorPath(requestedPath?: string, access: FileAccess = LOCAL_FILE_ACCESS, create = false, text = true): string {
  const candidate = requestedPath?.trim() || DEFAULT_DOCUMENT_PATH;
  const resolved = path.resolve(accessPath(candidate, access, create));
  if (text ? !isEditorFile(resolved) : path.extname(resolved).toLowerCase() !== ".md") {
    throw new Error(text ? `file path must point to a .md file or a plain-text file (${PLAIN_TEXT_EXTENSIONS.join(", ")})` : "document path must point to a .md file");
  }
  return resolved;
}

/** Resolve even a not-yet-created media path without probing file type or readability. */
function realMediaLocation(locator: string, allowMissing: boolean): string {
  for (let current = locator; ; current = path.dirname(current)) {
    try { return canonicalFilePath(current); }
    catch (error) {
      if (!allowMissing || (error as NodeJS.ErrnoException).code !== "ENOENT" ||
          fs.lstatSync(current, { throwIfNoEntry: false }) || path.dirname(current) === current) throw error;
    }
  }
}

/** Windows path.relative also equates some Unicode names that NTFS keeps distinct. */
export function sameReferenceTarget(first: string, second: string): boolean {
  if (path.relative(first, second)) return false;
  if (process.platform !== "win32") return true;
  try { return realMediaLocation(first, true) === realMediaLocation(second, true); }
  catch { return false; }
}

/** Compare canonical spellings without JavaScript's Windows Unicode case folding. */
function includesRealPath(root: string, target: string): boolean {
  return target === root || target.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
}

/** Automatic relative reads may use one parent, never the volume/share root or another Host root.
 * Keep the document directory when a directory alias has a different physical parent. */
export function documentReadRoot(document: string, access: FileAccess): string {
  const directory = path.dirname(document);
  const parent = path.dirname(directory);
  if (parent === path.dirname(parent) || (access && !inside(access.boundary(directory), parent))) return directory;
  const realDirectory = canonicalFilePath(directory);
  if (path.dirname(canonicalFilePath(document, true)) !== realDirectory) throw new FileAccessError();
  const realParent = path.dirname(realDirectory);
  if (realParent === path.dirname(realParent) || canonicalFilePath(parent) !== realParent) return directory;
  return parent;
}

/** Relocation checks the same read boundary before publishing the new document. */
export function resolveDocumentMediaPath(assetPath: string, documentPath?: string, access: FileAccess = LOCAL_FILE_ACCESS, creating = false): string {
  const document = resolveDocumentPath(documentPath, access, creating);
  const root = documentReadRoot(document, access);
  return resolveRelativeMedia(assetPath, document, access, root === path.dirname(document) ? undefined : root);
}

/** Check logical and physical containment within the operation's boundary. */
export function mediaBoundary(document: string, access: FileAccess, openedFolder?: string, creating = false) {
  const folder = path.resolve(accessPath(openedFolder ?? path.dirname(document), access));
  const real = canonicalFilePath(folder);
  if (!fs.lstatSync(real).isDirectory() || !inside(folder, document) ||
      !includesRealPath(real, realMediaLocation(document, creating))) throw new FileAccessError();
  return {
    folder,
    containsReal(target: string, allowMissing = false) {
      return includesRealPath(real, realMediaLocation(target, allowMissing));
    },
  };
}

export function resolveMediaPath(assetPath: string, documentPath?: string, access: FileAccess = LOCAL_FILE_ACCESS, openedFolder?: string): string {
  return resolveRelativeMedia(assetPath, resolveDocumentPath(documentPath, access), access, openedFolder);
}

function resolveRelativeMedia(assetPath: string, documentFile: string, access: FileAccess, openedFolder?: string): string {
  const decodedPath = decodeURIComponent(assetPath);
  assertUnicode(decodedPath);
  const documentDirectory = path.dirname(documentFile);
  const boundaryName = openedFolder === undefined ? "document directory" : "opened folder";
  if (!decodedPath || decodedPath.includes("\0") || path.isAbsolute(decodedPath) || path.win32.isAbsolute(decodedPath) || /^[A-Za-z]:/.test(decodedPath)) {
    throw new Error("media path must be relative to the document");
  }
  if (/%(?:2e|2f|5c|00)/i.test(decodedPath)) {
    throw new Error(`media path escapes the ${boundaryName}`);
  }
  const resolved = path.resolve(documentDirectory, decodedPath);
  const boundary = mediaBoundary(documentFile, access, openedFolder, true);
  if (!inside(boundary.folder, resolved)) {
    throw new Error(`media path escapes the ${boundaryName}`);
  }
  if (!boundary.containsReal(resolved, true)) {
    if (openedFolder === undefined) throw new Error("media symlink escapes the document directory");
    throw new FileAccessError("media path escapes the opened folder");
  }
  return accessPath(resolved, access, true);
}

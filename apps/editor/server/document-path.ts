import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertUnicode } from "@litzio/file-commit";
import { accessPath, FileAccessError, inside, LOCAL_FILE_ACCESS, RootAccess, type FileAccess } from "./file-access.ts";

const editorRoot = fileURLToPath(new URL("..", import.meta.url));

const DOCUMENT_DIR = path.join(editorRoot, "document");

const DEFAULT_DOCUMENT_PATH = path.join(DOCUMENT_DIR, "technical-document.md");

export function resolveDocumentPath(requestedPath?: string, access: FileAccess = LOCAL_FILE_ACCESS, create = false): string {
  return resolveEditorPath(requestedPath, access, create, false);
}

/** Only opening existing files and plain-text saving admit .txt. New remains native .md. */
export function resolveEditorPath(requestedPath?: string, access: FileAccess = LOCAL_FILE_ACCESS, create = false, text = true): string {
  const candidate = requestedPath?.trim() || DEFAULT_DOCUMENT_PATH;
  const resolved = path.resolve(accessPath(candidate, access, create));
  if (!(text ? [".md", ".txt"] : [".md"]).includes(path.extname(resolved).toLowerCase())) {
    throw new Error(text ? "file path must point to a .md or .txt file" : "document path must point to a .md file");
  }
  return resolved;
}

/** The client supplies its current folder per request, as for folder listing. */
export function mediaBoundary(document: string, access: FileAccess, openedFolder?: string, creating = false): RootAccess {
  const root = path.resolve(accessPath(openedFolder ?? path.dirname(document), access));
  const boundary = new RootAccess([root]);
  boundary.resolve(document, creating);
  return boundary;
}

export function resolveMediaPath(assetPath: string, documentPath?: string, access: FileAccess = LOCAL_FILE_ACCESS, openedFolder?: string): string {
  const decodedPath = decodeURIComponent(assetPath);
  assertUnicode(decodedPath);
  const documentFile = resolveDocumentPath(documentPath, access);
  const documentDirectory = path.dirname(documentFile);
  if (!decodedPath || decodedPath.includes("\0") || path.isAbsolute(decodedPath) || path.win32.isAbsolute(decodedPath) || /^[A-Za-z]:/.test(decodedPath)) {
    throw new Error("media path must be relative to the document");
  }
  if (/%(?:2e|2f|5c|00)/i.test(decodedPath)) {
    throw new Error("media path escapes the document directory");
  }
  const resolved = path.resolve(documentDirectory, decodedPath);
  const boundary = mediaBoundary(documentFile, access, openedFolder, true);
  if (!inside(boundary.roots[0], resolved)) {
    throw new Error("media path escapes the media folder");
  }
  try { boundary.resolve(resolved, true, true); }
  catch (error) {
    if (error instanceof FileAccessError) {
      if (openedFolder === undefined) throw new Error("media symlink escapes the document directory");
      throw new FileAccessError("media path escapes the media folder");
    }
    throw error;
  }
  return accessPath(resolved, access, true);
}

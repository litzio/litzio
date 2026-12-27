import fs from "node:fs";
import path from "node:path";
import { createHash, hash } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { assertUnicode, commitFile, createFileFromPath, decodeUtf8, FileChangedError, preflightFileCommit, prepareFileCreation, textRevision } from "@litzio/file-commit";
import { parse, rebaseDocumentReferences, serialize, updateMediaReferences } from "@litzio/core";
import { fileIdentity, type FileIdentity, validFileStem, type FileOperationRequest, type RenameFileRequest, type FileRelocationRequest, type FileOperationResponse, type DuplicateFileRequest, type DuplicateFileResponse } from "../shared/file-operations.ts";
import { accessPath, actualFolderMembership, canonicalFilePath, directoryIdentity, FileAccessError, inside, LOCAL_FILE_ACCESS, RootAccess, type FileAccess } from "./file-access.ts";
import { loadDocumentFile, MEDIA_TYPES } from "./document-reader.ts";
import { documentReadRoot, resolveDocumentMediaPath, resolveMediaPath } from "./document-path.ts";
import { entryKind, type EntryKind } from "./entry-kind.ts";
import { readModel } from "./document-replay.ts";
import { figureMediaPath } from "../shared/figure-media-path.ts";
import { isEditorFile } from "../shared/text-files.ts";
import type { DeletionConfirmation, FolderTrashRequest, FolderTrashResult, SaveAsRequest, SaveAsSuggestion } from "../shared/file-operations.ts";
import { TrashPreservedError } from "./os-trash.ts";
import { checkReference, documentRelocation, referenceError, referenceTarget, relativeReference } from "./document-relocation.ts";
import { createDocumentSourceFile } from "./document-create.ts";
import type { DocumentThread } from "./document-thread.ts";

export class ReferencedImageError extends Error {
  constructor(readonly references: string[]) { super(`Save these documents before renaming the image: ${references.join(", ")}`); }
}
/** The Host would replace only one name of a hard-linked document, so it changes nothing. */
export class LinkedDocumentsError extends Error {
  constructor(readonly linkedDocuments: string[]) { super(`These documents have hard links and cannot be updated safely: ${linkedDocuments.join(", ")}`); }
}

/** A complete metadata manifest, not a sample. An incomplete scan grants no deletion permission.
 * Folders of any size are read, so other Host requests run in between: a change to an entry already
 * read here is not seen, apart from entries added to, removed from or renamed in `folder` itself. */
async function folderState(folder: string, access: FileAccess, signal?: AbortSignal) {
  const pending = [folder], boundary = new RootAccess([folder]);
  // Grouped by first byte, so ordering a large manifest never holds the event loop in one sort.
  const digests: string[][] = Array.from({ length: 256 }, () => []);
  let fileCount = 0, complete = true;
  const record = (value: unknown[]) => {
    const digest = hash("sha256", JSON.stringify(value));
    digests[Number.parseInt(digest.slice(0, 2), 16)].push(digest);
  };
  const stamp = (target: string, stat: fs.BigIntStats) => [path.relative(folder, target), stat.mode.toString(), ...Object.values(fileIdentity(stat)), stat.size.toString(), stat.mtimeNs.toString(), stat.ctimeNs.toString()];
  const root = JSON.stringify(stamp(folder, fs.lstatSync(folder, { bigint: true })));
  record([parentStamp(folder)]); record([root]);
  while (complete && pending.length) {
    const current = pending.pop()!;
    let directory: fs.Dir | undefined;
    const collect = async (entries: fs.Dir) => {
      try {
        for (let entry; complete && (entry = await entries.read());) {
          signal?.throwIfAborted();
          const target = path.join(current, entry.name), stat = await fs.promises.lstat(target, { bigint: true });
          record(stamp(target, stat));
          if (stat.isSymbolicLink()) record([path.relative(folder, target), await fs.promises.readlink(target)]);
          if (stat.isDirectory()) pending.push(target);
          else fileCount++;
        }
      } catch { complete = false; }
    };
    try {
      signal?.throwIfAborted();
      if ((await fs.promises.lstat(current)).isSymbolicLink()) throw new FileAccessError();
      await boundary.resolveDirectory(current);
      if (access) await access.resolveDirectory(current); else accessPath(current, access);
      directory = await fs.promises.opendir(current);
      // Two reads at a time leave half of the default fs pool to saves and other Host work.
      await Promise.all([collect(directory), collect(directory)]);
    } catch { complete = false; }
    finally { await directory?.close(); }
  }
  const manifest = createHash("sha256");
  if (complete) for (const group of digests) { manifest.update(group.sort().join("")); await setImmediate(); }
  if (JSON.stringify(stamp(folder, fs.lstatSync(folder, { bigint: true }))) !== root) complete = false;
  return { fileCount, countComplete: complete, revision: complete ? manifest.digest("hex") : undefined };
}

export class ImageRenameError extends Error {
  constructor(message: string, readonly updatedDocuments: string[], readonly skippedDocuments: string[]) { super(message); }
}

/** Bind the name to its physical parent, including across a confirmation round trip. */
function parentStamp(file: string) {
  const parent = path.dirname(file);
  return [canonicalFilePath(parent), directoryIdentity(fs.statSync(parent, { bigint: true })), path.basename(file)];
}

/** No retained roots or sessions: every request validates its chosen folder and file anew. */
function scope(request: FileOperationRequest, access: FileAccess, directory = false) {
  if (!request || typeof request.root !== "string" || !request.root.trim() || typeof request.path !== "string" || !request.path.trim()) throw new Error("Folder and file paths are required.");
  assertUnicode(request.root); assertUnicode(request.path);
  const root = path.resolve(accessPath(request.root, access));
  const file = path.resolve(accessPath(request.path, access));
  if (!inside(root, file) || path.relative(root, file) === "" || !fs.statSync(root).isDirectory()) throw new FileAccessError();
  // Reuse pinned-root identity checks, including Windows Unicode case-fold lookalikes.
  new RootAccess([root]).resolve(file);
  for (let current = file; ; current = path.dirname(current)) {
    if (fs.lstatSync(current).isSymbolicLink()) throw new FileAccessError("Symlinks cannot be changed.");
    if (path.relative(root, current) === "") break;
  }
  if (!inside(fs.realpathSync(root), fs.realpathSync(file))) throw new FileAccessError();
  const owner = fs.lstatSync(file, { bigint: true });
  if (directory ? !owner.isDirectory() : !owner.isFile()) throw new FileAccessError(directory ? "Only directories can be changed." : "Only regular files can be changed.");
  return { root, file, owner };
}

/** Stateless Host operation. The adapter receives the folder once, never its children. */
export async function executeFolderTrash(request: FolderTrashRequest, options: {
  access?: FileAccess; remove?: (folder: string) => void | Promise<void>;
  /** Stops a check whose caller left. A confirmed move always runs to its end. */
  signal?: AbortSignal;
} = {}): Promise<FolderTrashResult> {
  const receipt: FolderTrashResult["receipt"] = { operation: "folder.trash", outcome: "refused", source: "unchanged", checkOnly: request?.checkOnly === true };
  let attempted = false;
  const access = options.access ?? LOCAL_FILE_ACCESS;
  try {
    if (!options.remove) throw new Error("The Host trash is unavailable.");
    const { file, owner } = scope(request, access, true);
    const identity = fileIdentity(owner);
    const unsaved = () => (request.openDocuments ?? []).filter(value => actualFolderMembership(file, value, access) !== "outside");
    const refuseUnsaved = (unsavedDocuments: string[]): FolderTrashResult => ({ path: file, unsavedDocuments, error: "Save these documents before moving the folder to Trash.", receipt });
    if (request.checkOnly !== undefined && typeof request.checkOnly !== "boolean") throw new Error("Invalid deletion check.");
    if (request.expectedIdentity !== undefined && Object.entries(identity).some(([key, value]) => request.expectedIdentity?.[key as keyof FileIdentity] !== value)) throw new Error("The folder changed. Review it and try again.");
    if (request.openDocuments !== undefined && (!Array.isArray(request.openDocuments) || request.openDocuments.some(value => typeof value !== "string"))) throw new Error("Invalid open documents.");
    const unsavedDocuments = unsaved();
    if (unsavedDocuments.length) return refuseUnsaved(unsavedDocuments);
    if (request.checkOnly) {
      const state = await folderState(file, access, options.signal);
      options.signal?.throwIfAborted();
      // References are only a warning: limit entries, elapsed work, document count and bytes. Never follow child links.
      const limit = 2000, deadline = Date.now() + 250;
      let visited = 0, documents = 0, referencesComplete = true;
      const references: string[] = [];
      const referenceRoot = path.dirname(file);
      const inspectionAccess = new RootAccess([referenceRoot]);
      const walk = async (start: string, inspect: (target: string, kind: EntryKind) => boolean | void): Promise<boolean> => {
        const pending = [start];
        let resumed = performance.now();
        while (pending.length) {
          if (visited >= limit || Date.now() > deadline) return false;
          const folder = pending.pop()!;
          let directory: fs.Dir | undefined;
          try {
            if (fs.lstatSync(folder).isSymbolicLink()) throw new FileAccessError();
            inspectionAccess.resolve(folder);
            directory = fs.opendirSync(accessPath(folder, access));
            for (let entry; (entry = directory.readSync());) {
              if (visited++ >= limit || Date.now() > deadline) return false;
              if (performance.now() - resumed > 8) { await setImmediate(); resumed = performance.now(); }
              const target = path.join(folder, entry.name), kind = entryKind(folder, entry);
              if (inspect(target, kind) === false) continue;
              if (kind === "folder") {
                // Recheck real-path policy if a directory was replaced during inspection.
                if (fs.lstatSync(target).isSymbolicLink()) throw new FileAccessError();
                accessPath(target, access); pending.push(target);
              }
            }
          } catch { return false; }
          finally { directory?.closeSync(); }
        }
        return true;
      };
      const realFolder = fs.realpathSync(file);
      referencesComplete = await walk(referenceRoot, (target, kind) => {
        if (inside(file, target)) return false;
        if (kind !== "file" || path.extname(target).toLowerCase() !== ".md") return;
        if (++documents > 200 || fs.statSync(target).size > 1024 * 1024) { referencesComplete = false; return; }
        try {
          const loaded = loadDocumentFile(target, access);
          if (loaded.document.blocks.some(block => {
            if (block.block !== "figure" || !block.imageUrl) return false;
            try { const media = figureMediaPath(block.imageUrl); return !!media && inside(realFolder, fs.realpathSync(resolveMediaPath(media, target, access, referenceRoot))); }
            catch { return false; }
          })) references.push(path.relative(referenceRoot, target));
        } catch { referencesComplete = false; }
      }) && referencesComplete;
      return { path: file, identity, ...state, referenceRoot, references, referencesComplete, receipt: { ...receipt, outcome: "success" } };
    }
    if (typeof request.expectedRevision !== "string" || !/^[a-f0-9]{64}$/.test(request.expectedRevision)) throw new Error("Inspect the folder again before moving it to Trash.");
    if (request.cleanupPaths !== undefined && (!Array.isArray(request.cleanupPaths) || request.cleanupPaths.some(value => typeof value !== "string"))) throw new Error("Invalid cleanup paths.");
    const state = await folderState(file, access);
    // Other Host requests ran during that check. Nothing below awaits before the adapter call.
    const current = scope(request, access, true);
    if (Object.entries(identity).some(([key, value]) => fileIdentity(current.owner)[key as keyof FileIdentity] !== value)) throw new Error("The folder changed. Review it and try again.");
    if (!state.revision || state.revision !== request.expectedRevision) throw new Error("The folder changed or could not be fully checked. Check it, then delete it again.");
    const movedIn = unsaved();
    if (movedIn.length) return refuseUnsaved(movedIn);
    const containedPaths = [...new Set(request.cleanupPaths ?? [])].filter(value => actualFolderMembership(current.file, value, access) === "inside");
    attempted = true;
    await options.remove(current.file);
    // Some OS APIs can return after partial work. A surviving source is never success.
    if (fs.lstatSync(file, { throwIfNoEntry: false })) throw new Error("The source folder still exists.");
    return { path: file, containedPaths, receipt: { ...receipt, outcome: "success", source: "moved" } };
  } catch (error) {
    const uncertain = attempted && !(error instanceof TrashPreservedError);
    return { error: uncertain ? "The Trash operation did not complete reliably. Some items may have moved. Check the source folder and OS Trash before trying again." : error instanceof Error ? error.message : String(error),
      receipt: { ...receipt, outcome: uncertain ? "uncertain" : "refused", source: uncertain ? "unknown" : "unchanged" } };
  }
}

function assertOwner(request: FileOperationRequest, owner: fs.BigIntStats, access: FileAccess) {
  const current = scope(request, access);
  if (current.owner.dev !== owner.dev || current.owner.ino !== owner.ino || current.owner.birthtimeMs !== owner.birthtimeMs) throw new Error("The file changed during the operation.");
  return current.file;
}

/** Other Host requests run during the read. Afterwards, refuse a file that was replaced or
 * written since `owner` was taken, so the caller can act on these bytes without another await. */
async function readOwnedFile(request: FileOperationRequest, owner: fs.BigIntStats, access: FileAccess): Promise<Buffer> {
  const bytes = await fs.promises.readFile(assertOwner(request, owner, access));
  const target = assertOwner(request, owner, access);
  const { size, mtimeNs } = fs.lstatSync(target, { bigint: true });
  if (size !== owner.size || mtimeNs !== owner.mtimeNs) throw new FileChangedError(target);
  return bytes;
}

/** Confirmation is tied to this entry and its metadata, without reading an unbounded file. */
function deletionSnapshot(file: string, owner: fs.BigIntStats): DeletionConfirmation {
  const identity = fileIdentity(owner);
  const revision = createHash("sha256").update(JSON.stringify([
    parentStamp(file), identity, String(owner.size), String(owner.mtimeNs), String(owner.ctimeNs),
  ])).digest("hex");
  return { identity, revision };
}

export function inspectFileDeletion(request: FileOperationRequest, access: FileAccess) {
  const { file, owner } = scope(request, access);
  return deletionSnapshot(file, owner);
}

/** The same validated file deletion for permanent development deletion and OS trash adapters. */
export async function deleteFile(request: FileOperationRequest & { confirmation?: DeletionConfirmation }, access: FileAccess = LOCAL_FILE_ACCESS, remove: (file: string) => void | Promise<void> = fs.unlinkSync): Promise<{ path: string }> {
  if (Object.keys(request).some(key => key !== "root" && key !== "path" && key !== "confirmation")) throw new Error("File deletion accepts only root and path plus an optional confirmation.");
  const { file, owner } = scope(request, access);
  if (request.confirmation !== undefined) {
    const { identity, revision } = deletionSnapshot(file, owner);
    if (request.confirmation?.revision !== revision || Object.entries(identity).some(([key, value]) => request.confirmation?.identity?.[key as keyof FileIdentity] !== value)) {
      throw new Error("The file changed. Check it, then delete it again in Explorer.");
    }
  }
  const target = assertOwner(request, owner, access);
  await remove(target);
  return { path: target };
}

const DUPLICATE_NAMES = 1000, DUPLICATE_COLLISIONS = 5;

/** `<stem> (사본).<ext>`, then `(사본 2)` and on. */
function duplicateName(stem: string, extension: string, number: number): string {
  return `${stem} (사본${number === 1 ? "" : ` ${number}`})${extension}`;
}

function* freeCopyNames(file: string, extension: string) {
  const stem = path.basename(file, extension);
  for (let number = 1; number <= DUPLICATE_NAMES; number++) {
    const name = duplicateName(stem, extension, number);
    if (!fs.lstatSync(path.join(path.dirname(file), name), { throwIfNoEntry: false })) yield name;
  }
}

function assertCopySourceUnchanged(request: FileOperationRequest, owner: fs.BigIntStats, access: FileAccess) {
  const file = assertOwner(request, owner, access);
  const current = fs.lstatSync(file, { bigint: true });
  if (current.size !== owner.size || current.mtimeNs !== owner.mtimeNs || current.ctimeNs !== owner.ctimeNs) throw new FileChangedError(file);
}

async function copySavedFile(file: string, destination: string, beforePublish: (target: string) => void, access: FileAccess): Promise<DuplicateFileResponse> {
  const target = accessPath(destination, access, true);
  if (Buffer.byteLength(path.basename(destination), "utf8") > 255) throw new Error("The file name is too long.");
  prepareFileCreation(target);
  const revision = await createFileFromPath(target, file, Number.MAX_SAFE_INTEGER, beforePublish);
  return { path: destination, revision, identity: fileIdentity(fs.lstatSync(destination, { bigint: true })) };
}

/**
 * Copies the source's saved bytes, without document processing, to the next free copy name in
 * its folder. Publication is exclusive; a name taken in the meantime moves on to the next number.
 */
export async function duplicateFile(request: DuplicateFileRequest, access: FileAccess = LOCAL_FILE_ACCESS): Promise<DuplicateFileResponse> {
  const { root, file, owner } = scope(request, access);
  const parent = pinFolder(root, path.dirname(file), access);
  let collisions = 0;
  for (const name of freeCopyNames(file, path.extname(file))) {
    const destination = path.join(path.dirname(file), name);
    try {
      return await copySavedFile(file, destination, realTarget => {
        parent.check();
        // The staging path may retain a Windows short name or alternate casing.
        if (canonicalFilePath(path.dirname(realTarget)) !== parent.real) throw new FileAccessError();
        assertCopySourceUnchanged(request, owner, access);
      }, access);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (++collisions >= DUPLICATE_COLLISIONS) throw new Error("A file with this name already exists.");
    }
  }
  throw new Error("Too many copies of this file already exist.");
}

export function suggestSaveAs(request: SaveAsSuggestion, access: FileAccess = LOCAL_FILE_ACCESS): { name: string } {
  const { file } = scope(request, access);
  if (path.extname(file).toLowerCase() === ".bib") throw new Error("Bibliography files do not support Save as.");
  const { extension } = request;
  if (typeof extension !== "string" || !path.basename(file).endsWith(extension) ||
      (extension === "" ? path.extname(file) !== "" : !extension.startsWith("."))) throw new Error("The file extension must stay the same.");
  const name = freeCopyNames(file, extension).next().value;
  if (!name) throw new Error("Too many copies of this file already exist.");
  return { name };
}

/** Create a separate saved file within the chosen destination Root. */
export async function saveFileAs(request: SaveAsRequest, access: FileAccess = LOCAL_FILE_ACCESS): Promise<DuplicateFileResponse> {
  const { root, file, owner } = scope(request, access);
  const extension = path.extname(file);
  if (extension.toLowerCase() === ".bib") throw new Error("Bibliography files do not support Save as.");
  if (request.bytes !== undefined && typeof request.bytes !== "boolean") throw new Error("Invalid file copy mode.");
  if (request.targetRoot !== undefined && (typeof request.targetRoot !== "string" || !request.targetRoot.trim())) throw new FileAccessError();
  if (typeof request.target !== "string" || !request.target.trim()) throw new Error("A destination file path is required.");
  const targetRoot = path.resolve(accessPath(request.targetRoot ?? root, access));
  const target = path.resolve(accessPath(request.target, access, true));
  if (!inside(targetRoot, target) || path.relative(targetRoot, target) === "") throw new FileAccessError();
  if (path.extname(target) !== extension) throw new Error("The file extension must stay the same.");
  const directory = path.dirname(target);
  const checkDestination = () => {
    if (path.relative(targetRoot, directory) !== "") scope({ root: targetRoot, path: directory }, access, true);
    else {
      if (fs.lstatSync(targetRoot).isSymbolicLink()) throw new FileAccessError("Symlinks cannot be changed.");
      new RootAccess([targetRoot]).resolve(directory);
    }
    return path.join(canonicalFilePath(directory), path.basename(target));
  };
  const publication = checkDestination();
  try {
    if (request.bytes || extension.toLowerCase() !== ".md" || path.relative(path.dirname(file), directory) === "") {
      return await copySavedFile(file, target, realTarget => {
        assertCopySourceUnchanged(request, owner, access);
        if (checkDestination() !== publication || canonicalFilePath(path.dirname(realTarget)) !== path.dirname(publication)) throw new FileAccessError();
      }, access);
    }
    const bytes = await readOwnedFile(request, owner, access);
    let document: ReturnType<typeof parse>;
    try { document = parse(decodeUtf8(bytes)); }
    catch { throw new Error("This document can only be saved in the same folder because its image and link paths cannot be rewritten."); }

    const prefix = path.relative(directory, path.dirname(file)).split(path.sep).join("/");
    const rebased = rebaseDocumentReferences(document, prefix, (relative, kind, original) => {
      if (path.isAbsolute(prefix)) throw referenceError();
      checkReference(referenceTarget(original, kind, file, access), relative, kind, target, access);
    });
    const markdown = serialize(rebased);
    assertOwner(request, owner, access);
    if (checkDestination() !== publication) throw new FileAccessError();
    const { source: _source, ...receipt } = createDocumentSourceFile(target, markdown, access);
    return receipt;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw Object.assign(new Error("file already exists"), { errorKind: "conflict" });
    throw error;
  }
}

/** The folder whose documents an image rename or move checks: the Figure document's folder or the
 * image's folder by default, or a wider folder holding the image that the user chose for this
 * operation. Never a volume or share root, whose whole drive would be read. */
const REFERENCE_ENTRY_LIMIT = 2000;
function referenceScope(chosen: unknown, file: string, access: FileAccess, figureDocument?: { path: string }): string {
  const fallback = path.dirname(figureDocument?.path ?? file);
  if (chosen !== undefined && (typeof chosen !== "string" || !chosen.trim())) throw new Error("Choose a folder that holds the image.");
  if (typeof chosen === "string") assertUnicode(chosen);
  const folder = chosen === undefined ? fallback : path.resolve(accessPath(chosen, access));
  if (path.dirname(folder) === folder) throw new FileAccessError("Image references are not checked at the top of a drive or share. Move the image into a folder first.");
  if (!path.relative(folder, fallback)) return fallback;
  // The image must physically sit below the folder.
  if (!inside(folder, file) || actualFolderMembership(folder, file, access) !== "inside") {
    throw new FileAccessError("Choose a folder that holds the image, below the volume or share root.");
  }
  return folder;
}

/** Request-local scan of every regular `.md` below the folder; links are skipped. */
function referenceDocuments(folder: string, access: FileAccess) {
  const documents: string[] = [], pending = [folder];
  let entries = 0, complete = true;
  scan: while (pending.length) {
    const directory = pending.shift()!;
    let listing: fs.Dirent[];
    try { listing = fs.readdirSync(accessPath(directory, access), { withFileTypes: true }); }
    catch { if (directory === folder) throw new FileAccessError(); complete = false; continue; }
    for (const entry of listing) {
      if (++entries > REFERENCE_ENTRY_LIMIT) { complete = false; break scan; }
      const target = path.join(directory, entry.name), kind = entryKind(directory, entry);
      if (kind === "folder") pending.push(target);
      else if (kind === "file" && path.extname(entry.name).toLowerCase() === ".md") documents.push(target);
    }
  }
  return { documents, complete };
}

/** The automatic read rule (rule B) decides which image a Figure source names. */
function documentMedia(source: string, documentPath: string, access: FileAccess) {
  const encoded = figureMediaPath(source);
  if (!encoded) throw new Error("Choose a document-relative image file.");
  return resolveDocumentMediaPath(encoded, documentPath, access);
}

function findImageReferences(folder: string, file: string, access: FileAccess, figureDocument?: RenameFileRequest["figureDocument"]) {
  const documents: { target: string; loaded: ReturnType<typeof loadDocumentFile>; sources: Set<string> }[] = [];
  const references = new Set<string>(), skipped: string[] = [];
  const image = fs.statSync(file, { bigint: true });
  const scope = referenceDocuments(folder, access);
  // The Figure form's own saved document is always checked, even outside the chosen folder.
  if (figureDocument && !scope.documents.some(target => !path.relative(target, figureDocument.path) || sameDocument(target, figureDocument.path))) scope.documents.push(figureDocument.path);
  const name = (target: string) => path.relative(folder, target);
  const matches = (documentPath: string, source: string) => {
    try {
      const referenced = fs.statSync(referenceTarget(source, "image", documentPath, access), { bigint: true });
      return referenced.dev === image.dev && referenced.ino === image.ino;
    } catch { return false; } // Remote, missing and out-of-scope media are not this image.
  };
  const inspect = (documentPath: string, document: ReturnType<typeof readModel>["document"]) => {
    const sources = new Set<string>();
    for (const block of document.blocks) {
      if (block.block !== "figure" || !block.imageUrl) continue;
      if (matches(documentPath, block.imageUrl)) sources.add(block.imageUrl);
    }
    return sources;
  };
  for (const target of scope.documents) {
    let loaded: ReturnType<typeof loadDocumentFile>;
    try { loaded = loadDocumentFile(target, access); }
    catch { skipped.push(name(target)); continue; }
    const sources = inspect(target, loaded.document);
    if (!sources.size) continue;
    references.add(target);
    documents.push({ target, loaded, sources });
  }
  return { documents, references, skipped, inspect, matches, name, complete: scope.complete };
}

function imageReferences(folder: string, file: string, destination: string, openDocuments: RenameFileRequest["openDocuments"], access: FileAccess, figureDocument?: RenameFileRequest["figureDocument"], moving = false) {
  const { documents, references, skipped, inspect, matches, name, complete } = findImageReferences(folder, file, access, figureDocument);
  // Open drafts in the checked folder count, whichever opened folder holds them; membership is by identity.
  const dirty = new Map<string, string>();
  for (const opened of openDocuments ?? []) {
    const documentPath = path.resolve(accessPath(opened.path, access));
    const saved = references.has(documentPath) ? documentPath : [...references].find(target => sameDocument(target, documentPath));
    if (!saved && actualFolderMembership(folder, documentPath, access) === "outside") continue;
    let referenced = !!saved;
    if (!referenced) {
      try { referenced = inspect(documentPath, loadDocumentFile(documentPath, access).document).size > 0; }
      catch { /* An unreadable disk copy is checked through its applied snapshot. */ }
    }
    if (referenced || (opened.source !== undefined && inspect(documentPath, readModel(opened.source).document).size)) dirty.set(saved ?? documentPath, name(saved ?? documentPath));
  }
  if (dirty.size && !moving) throw new ReferencedImageError([...dirty.values()]);
  // commitFile replaces one path; another hard link to the same document would keep the old name.
  const linked = documents.filter(({ target }) => { try { return fs.statSync(target).nlink > 1; } catch { return false; } });
  if (linked.length) throw new LinkedDocumentsError(linked.map(({ target }) => name(target)));
  skipped.push(...dirty.values());
  const changes = documents.filter(({ target }) => !dirty.has(target)).map(({ loaded, sources }) => {
    // A hard-link alias may be reachable where the newly named image is not. Preserve the
    // automatic read boundary: refuse the whole plan rather than write a broken URL.
    const replacements = [...sources].map(from => {
      const to = relativeReference(moving ? from : "./", loaded.path, destination);
      checkReference(destination, to, "image", loaded.path, access);
      return { from, to };
    });
    const markdown = serialize(updateMediaReferences(parse(loaded.source), replacements));
    preflightFileCommit(loaded.path, markdown, loaded.revision);
    return { path: loaded.path, source: loaded.source, revision: loaded.revision, markdown };
  });
  const replacements = figureDocument ? [...new Set([...inspect(figureDocument.path, readModel(figureDocument.source).document),
    ...inspect(figureDocument.path, loadDocumentFile(figureDocument.path, access).document),
    ...(figureDocument.historicalSources ?? []).filter(source => matches(figureDocument.path, source))])]
    .map(from => ({ from, to: `./${path.relative(path.dirname(figureDocument.path), destination).split(path.sep).join("/")}` })) : [];
  return { changes, skipped, replacements, referenceRoot: folder, referencesComplete: complete };
}

function sameDocument(first: string, second: string): boolean {
  try { return canonicalFilePath(first) === canonicalFilePath(second); }
  catch { return false; }
}

/** Keep each end pinned separately. A new directory at the same path is not the chosen parent. */
function pinFolder(root: string, folder: string, access: FileAccess) {
  const directory = path.resolve(accessPath(folder, access));
  const boundary = new RootAccess([root]);
  const checkScope = () => {
    boundary.resolve(accessPath(directory, access));
    if (path.relative(root, directory)) scope({ root, path: directory }, access, true);
    else if (fs.lstatSync(directory).isSymbolicLink()) throw new FileAccessError("Symlinks cannot be changed.");
  };
  checkScope();
  const parent = new RootAccess([directory]);
  const real = canonicalFilePath(directory);
  return { directory, real, check() {
    checkScope();
    parent.resolve(directory);
  } };
}

const reviewAgain = "Documents that reference this image changed. Review them and try again.";

export async function renameFile(input: FileRelocationRequest, access: FileAccess = LOCAL_FILE_ACCESS, thread?: DocumentThread,
  verify?: (file: string, plan: ReturnType<typeof imageReferences>) => void): Promise<FileOperationResponse> {
  let request = input;
  if (!request || typeof request !== "object") throw new Error("Folder and file paths are required.");
  const folder = "destinationFolder" in request ? request.destinationFolder : undefined;
  const moving = "destinationFolder" in request;
  if (moving && ("name" in request || "figureDocument" in request)) throw new Error("Choose either a new name or a destination folder.");
  const current = "figureDocument" in request ? request.figureDocument as RenameFileRequest["figureDocument"] : undefined;
  let figureDocument = current;
  if (current) {
    if (typeof current.path !== "string" || typeof current.revision !== "string" || typeof current.source !== "string" || typeof current.imageUrl !== "string") throw new Error("Invalid Figure document snapshot.");
    assertUnicode(current.path); assertUnicode(current.imageUrl);
    if (current.historicalSources !== undefined) {
      if (!Array.isArray(current.historicalSources) || !current.historicalSources.every(source => typeof source === "string")) throw new Error("Invalid historical image sources.");
      current.historicalSources.forEach(assertUnicode);
    }
    const loaded = loadDocumentFile(current.path, access);
    if (loaded.revision !== current.revision) throw new FileChangedError(current.path);
    // The form renames what it displays: the automatic read rule decides eligibility and the
    // operation root, whichever opened folder the document is in.
    const file = documentMedia(current.imageUrl, loaded.path, access);
    request = { ...request, root: documentReadRoot(loaded.path, access), path: file };
    figureDocument = { ...current, path: loaded.path };
  }
  const { root, file, owner } = scope(request, access);
  if (figureDocument && !inside(root, figureDocument.path)) throw new FileAccessError();
  const extension = path.extname(file);
  const kind = extension.toLowerCase();
  if (thread && (moving || request.checkOnly === true || !MEDIA_TYPES[kind])) {
    return thread.inSaveOrder(canonicalFilePath(file), () => renameFile(input, access));
  }
  let destination: string;
  const sourceParent = moving ? pinFolder(root, path.dirname(file), access) : undefined;
  let destinationRoot = root;
  let targetParent: ReturnType<typeof pinFolder> | undefined;
  if (moving) {
    if (typeof folder !== "string" || !folder.trim()) throw new Error("Choose a destination folder.");
    if ("destinationRoot" in request && request.destinationRoot !== undefined) {
      if (typeof request.destinationRoot !== "string" || !request.destinationRoot.trim()) throw new FileAccessError();
      destinationRoot = path.resolve(accessPath(request.destinationRoot, access));
    }
    targetParent = pinFolder(destinationRoot, folder, access);
    destination = path.join(targetParent.directory, path.basename(file));
    if (path.relative(file, destination) === "") throw new Error("The file is already in this folder.");
    if (fs.lstatSync(destination, { throwIfNoEntry: false })) throw new Error("A file with this name already exists.");
  } else {
    const name = "name" in request ? request.name : undefined;
    if (typeof name !== "string" || !validFileStem(name)) throw new Error("Enter a valid file name without an extension or directory path.");
    const leaf = name + extension;
    if (Buffer.byteLength(leaf, "utf8") > 255) throw new Error("The file name is too long.");
    destination = path.join(path.dirname(file), leaf);
    if (figureDocument) documentMedia(relativeReference("./", figureDocument.path, destination), figureDocument.path, access);
    if (destination === file) return { path: file };
    // Do not turn a no-extension or hidden entry into a different kind of tree item.
    if (path.extname(leaf) !== extension || leaf.startsWith(".")) throw new Error("The file extension must stay unchanged.");
  }
  if (request.openDocuments !== undefined && !Array.isArray(request.openDocuments)) throw new Error("Invalid open document snapshots.");
  if (current && !MEDIA_TYPES[kind]) throw new Error("Choose a local image file.");
  for (const opened of request.openDocuments ?? []) {
    if (!opened || typeof opened.path !== "string" || (opened.source !== undefined && typeof opened.source !== "string")) throw new Error("Invalid open document snapshot.");
  }
  if (moving && isEditorFile(file) &&
      request.openDocuments?.some(opened => actualFolderMembership(root, opened.path, access) === "inside" && sameDocument(file, opened.path))) {
    throw new Error("Save the document before moving it.");
  }
  const expectedRevision = moving ? request.expectedRevision : undefined;
  if (expectedRevision !== undefined && (typeof expectedRevision !== "string" || !/^[a-f0-9]{64}$/.test(expectedRevision))) throw new Error("Invalid expected revision.");
  if (thread) {
    // Discover only the files to reserve. Re-run the original request in its turn so
    // the Figure checkpoint and source resolution are checked again too.
    const image = canonicalFilePath(file);
    const folder = referenceScope(request.referenceRoot, file, access, figureDocument);
    const identity = directoryIdentity(fs.statSync(folder, { bigint: true }));
    const { documents, complete } = findImageReferences(folder, file, access, figureDocument);
    const candidates = new Map(documents.map(({ loaded }) => [canonicalFilePath(loaded.path), loaded.revision]));
    return thread.inSaveOrder([image, ...candidates.keys()], () => {
      assertOwner(request, owner, access);
      return renameFile(input, access, undefined, (source, plan) => {
        if (canonicalFilePath(source) !== image || plan.referenceRoot !== folder || plan.referencesComplete !== complete ||
            directoryIdentity(fs.statSync(folder, { bigint: true })) !== identity || plan.changes.length !== candidates.size ||
            plan.changes.some(change => candidates.get(canonicalFilePath(change.path)) !== change.revision)) throw new Error(reviewAgain);
      });
    });
  }
  const assertSource = async (...revisions: (string | undefined)[]) => {
    const expected = revisions.filter(revision => revision !== undefined);
    if (!expected.length) return assertOwner(request, owner, access);
    const actual = createHash("sha256").update(await readOwnedFile(request, owner, access)).digest("hex");
    if (expected.some(revision => revision !== actual)) throw new FileChangedError(file);
    return file;
  };
  // Read before planning: the plan, publication and document updates below run without an
  // await, so no other Host request can save a document between its plan and its update.
  await assertSource(expectedRevision);
  const references = MEDIA_TYPES[kind] ? imageReferences(referenceScope(request.referenceRoot, file, access, figureDocument), file, destination, request.openDocuments, access, figureDocument, moving) : undefined;
  if (references) verify?.(file, references);
  const plan = references ?? { changes: [] as NonNullable<typeof references>["changes"], skipped: [] as string[], replacements: [] };
  // Referring documents are rechecked against the reference scope, not the request root.
  const changeRoot = (target: string) => !references ? root : inside(references.referenceRoot, target) ? references.referenceRoot : path.dirname(target);
  const review = references ? { referenceRoot: references.referenceRoot, referencesComplete: references.referencesComplete } : {};
  const checkOnly = request.checkOnly === true;
  if (checkOnly) return { path: destination, checkOnly, updatedDocuments: plan.changes.map(change => change.path), skippedDocuments: [...new Set(plan.skipped)],
    documentRevisions: plan.changes.map(change => change.revision), ...review };
  const confirmed = request.confirmedDocuments;
  if (confirmed !== undefined) {
    if (!Array.isArray(confirmed) || confirmed.some(item => !item || typeof item.path !== "string" || typeof item.revision !== "string")) throw new Error("Invalid confirmed documents.");
    // The reviewed list is the write list: a document changed or added since then asks for review again.
    const reviewed = (items: { path: string; revision: string }[]) => JSON.stringify(items.map(item => [item.path, item.revision]).sort());
    if (reviewed(confirmed) !== reviewed(plan.changes) || references?.referencesComplete === false && request.confirmedIncomplete !== true) {
      throw new Error(reviewAgain);
    }
  }
  const doc = moving && kind === ".md" ? documentRelocation(file, destination, access) : undefined;
  if (doc?.skipped) {
    if (canonicalFilePath(root) !== canonicalFilePath(destinationRoot)) {
      throw referenceError();
    }
    plan.skipped.push(path.relative(root, destination));
  }
  // Hard-link publication is exclusive on Windows and POSIX, unlike rename which can overwrite.
  // A failed publication leaves the original intact. Unsupported filesystems report the error.
  const published = { root: destinationRoot, path: destination };
  sourceParent?.check();
  targetParent?.check();
  assertOwner(request, owner, access);
  // A case-only spelling resolves to this inode without being a distinct directory entry.
  // Enumerate exact spellings: Windows realpath preserves the caller's case. Existing hard
  // links have their own entry and still conflict, even when their inode is the same.
  const caseOnly = !moving && fs.existsSync(destination) && !fs.readdirSync(path.dirname(file)).includes(path.basename(destination));
  if (caseOnly) {
    assertOwner({ root, path: destination }, owner, access);
    fs.renameSync(assertOwner(request, owner, access), destination);
  } else try { fs.linkSync(file, accessPath(destination, access, true)); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error("A file with this name already exists.");
    throw error;
  }
  const rollbackCandidates: typeof plan.changes = [];
  let pending: (typeof plan.changes)[number] | undefined;
  let updatedDestinationOwner: fs.BigIntStats | undefined;
  const hasOriginalContent = async (change: (typeof plan.changes)[number]): Promise<boolean> => {
    try {
      const target = scope({ root: changeRoot(change.path), path: change.path }, access).file;
      return (await fs.promises.readFile(target)).equals(Buffer.from(change.source, "utf8"));
    } catch { return false; } // Unreadable/uncertain state must retain the image and be reported.
  };
  try {
    for (const change of plan.changes) {
      // Recheck root/symlink policy immediately before each replacement as well as revision.
      scope({ root: changeRoot(change.path), path: change.path }, access);
      pending = change;
      commitFile(change.path, change.markdown, change.revision);
      rollbackCandidates.push(change);
      pending = undefined;
    }
    targetParent?.check();
    assertOwner(published, owner, access);
    if (doc && doc.change) {
      commitFile(destination, doc.change.markdown, doc.change.revision);
      updatedDestinationOwner = scope(published, access).owner;
      const written = await readOwnedFile(published, updatedDestinationOwner, access);
      if (!written.equals(Buffer.from(doc.change.markdown, "utf8"))) throw new FileChangedError(destination);
    }
    if (!caseOnly) {
      const source = await assertSource(expectedRevision, doc?.change?.revision);
      // Another request may have removed or replaced the new name during the reads.
      sourceParent?.check();
      targetParent?.check();
      assertOwner(published, updatedDestinationOwner ?? owner, access);
      fs.unlinkSync(source);
    }
  } catch (error) {
    // commitFile may throw from temporary cleanup AFTER replacing the document. Only
    // its explicit revision conflict proves refusal before replacement. Keep every
    // other interrupted attempt; actual bytes and revision checks decide restoration.
    if (pending && !(error instanceof FileChangedError)) rollbackCandidates.push(pending);
    const remaining: string[] = [], failures: string[] = [], cleanupFailures: string[] = [];
    const unrestored: { change: (typeof plan.changes)[number]; cause: unknown }[] = [];
    // Restore every document before the first read yields: a document opened by another request
    // meanwhile cannot be replaced on Windows. The revision check leaves other content alone.
    for (const change of [...rollbackCandidates].reverse()) {
      try {
        scope({ root: changeRoot(change.path), path: change.path }, access);
        commitFile(change.path, change.source, textRevision(change.markdown));
      } catch (cause) { unrestored.push({ change, cause }); }
    }
    for (const { change, cause } of unrestored) {
      if (!await hasOriginalContent(change)) { remaining.push(change.path); failures.push(`${change.path}: ${String(cause)}`); }
      // A refused revision with original content means this document was never replaced.
      else if (!(cause instanceof FileChangedError)) cleanupFailures.push(`${change.path}: ${String(cause)}`);
    }
    if (!remaining.length) {
      try {
        if (caseOnly) fs.renameSync(assertOwner({ root, path: destination }, owner, access), file);
        else {
          if (updatedDestinationOwner && doc?.change) {
            targetParent?.check();
            if (!(await readOwnedFile(published, updatedDestinationOwner, access)).equals(Buffer.from(doc.change.markdown, "utf8"))) throw new FileChangedError(destination);
          }
          targetParent?.check();
          fs.unlinkSync(assertOwner(published, updatedDestinationOwner ?? owner, access));
        }
      } catch (cause) { failures.push(`${destination}: ${String(cause)}`); }
    }
    const item = moving ? "File" : "Image";
    throw new ImageRenameError(`File ${moving ? "move" : "rename"} failed: ${String(error)}. ${failures.length
      ? `Rollback incomplete. ${item} paths: ${file} (${fs.existsSync(file) ? "present" : "absent"}), ${destination} (${fs.existsSync(destination) ? "present" : "absent"}). Documents requiring review: ${remaining.join(", ") || "none"}. ${failures.join("; ")}`
      : `${item} publication and committed document changes rolled back; external changes preserved.`}${cleanupFailures.length
      ? ` Cleanup errors after verified content restoration: ${cleanupFailures.join("; ")}` : ""}`, remaining, plan.skipped);
  }
  const currentChange = figureDocument && plan.changes.find(change => change.path === figureDocument.path);
  return { path: destination, updatedDocuments: doc && doc.change ? [destination] : plan.changes.map(change => change.path), skippedDocuments: [...new Set(plan.skipped)], ...review,
    ...(current ? { figureDocument: { revision: currentChange ? textRevision(currentChange.markdown) : current.revision, replacements: plan.replacements } } : {}) };
}

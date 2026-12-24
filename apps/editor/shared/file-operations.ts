export type FileIdentity = { dev: string; ino: string; birthtimeMs: string };
export function fileIdentity(stat: { dev: bigint; ino: bigint; birthtimeMs: bigint }): FileIdentity {
  return { dev: stat.dev.toString(), ino: stat.ino.toString(), birthtimeMs: stat.birthtimeMs.toString() };
}
export type FileOperationRequest = { root: string; path: string; expectedRevision?: string };
export type DeletionConfirmation = { identity: FileIdentity; revision: string };
export type FolderTrashRequest = FileOperationRequest & {
  expectedIdentity?: FileIdentity;
  checkOnly?: boolean;
  /** Unsaved documents in the calling window only. CLI has no window state. */
  openDocuments?: string[];
  /** Only paths physically verified inside the target are returned for client cleanup. */
  cleanupPaths?: string[];
};
export type FolderTrashResult = {
  canonicalPath?: string;
  path?: string; identity?: FileIdentity; revision?: string; fileCount?: number; countComplete?: boolean;
  referenceRoot?: string; references?: string[]; referencesComplete?: boolean; unsavedDocuments?: string[]; error?: string;
  containedPaths?: string[];
  receipt: { operation: "folder.trash"; outcome: "success" | "refused" | "uncertain"; source: "unchanged" | "moved" | "unknown"; checkOnly: boolean };
};

export type RenameFileRequest = FileOperationRequest & {
  /** The stem only. The Host preserves the original extension. */
  name: string;
  /** Dirty tabs in this Editor window. Applied source supplements the disk check;
   * path-only entries include unapplied property drafts. Other windows use Save conflicts. */
  openDocuments?: { path: string; source?: string }[];
  /** Figure form's own session: only its paths change; unsaved properties stay local. */
  figureDocument?: { path: string; revision: string; source: string; imageUrl: string; historicalSources?: string[] };
  /** Plan only: report the documents the rename would change, then stop. */
  checkOnly?: boolean;
  /** The folder to check for references: a folder holding the image, chosen for this rename.
   * Defaults to the Figure document's folder, or else the image's folder. */
  referenceRoot?: string;
  /** The documents and revisions the user reviewed. Any other write list refuses the rename. */
  confirmedDocuments?: { path: string; revision: string }[];
  /** The user saw that the check did not finish. Without it an unfinished check refuses. */
  confirmedIncomplete?: boolean;
};
export type MoveFileRequest = Pick<FileOperationRequest, "root" | "path" | "expectedRevision"> & {
  destinationFolder: string;
  destinationRoot?: string;
  openDocuments?: RenameFileRequest["openDocuments"];
} & Pick<RenameFileRequest, "checkOnly" | "referenceRoot" | "confirmedDocuments" | "confirmedIncomplete">;
export type FileRelocationRequest = RenameFileRequest | MoveFileRequest;
export type DuplicateFileRequest = Pick<FileOperationRequest, "root" | "path">;
export type SaveAsSuggestion = DuplicateFileRequest & { extension: string };
export type SaveAsRequest = DuplicateFileRequest & { target: string; targetRoot?: string; bytes?: boolean };
/** The new file and its saved bytes, the same receipt as document creation. */
export type DuplicateFileResponse = { path: string; canonicalPath?: string; revision: string; identity: FileIdentity };
export type MediaReplacement = { from: string; to: string };
export type FileOperationResponse = { path: string; canonicalPath?: string; previousCanonicalPath?: string; updatedDocuments?: string[]; skippedDocuments?: string[];
  /** Image rename/move: the folder whose documents were checked, and whether the check finished. */
  referenceRoot?: string; referencesComplete?: boolean;
  /** checkOnly: nothing changed; `documentRevisions` pairs with `updatedDocuments`. */
  checkOnly?: true; documentRevisions?: string[];
  highlightChoiceWarning?: true;
  figureDocument?: { revision: string; replacements: MediaReplacement[] } };

/** New items take one name, with final path validation owned by the Host. */
export function isNewItemName(name: string): boolean {
  return !!name.trim() && name !== "." && name !== ".." && !/[\\/]/.test(name);
}

/** Shared input feedback; Host remains the authority, including on non-Windows systems. */
export function validFileStem(name: string): boolean {
  return !!name.trim() && name === name.trim() && name !== "." && name !== ".." &&
    !/[<>:"/\\|?*\u0000-\u001f\u007f]/.test(name) && !/[. ]$/.test(name) &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name) &&
    !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(name);
}

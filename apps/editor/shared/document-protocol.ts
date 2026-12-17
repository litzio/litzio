import type { BibliographySource } from "@litzio/core";
import type {
  AdmonitionVariant,
  CodeBlockContent,
  DocumentComparison,
  EditableDocument,
  FigureContent,
  InlineContent,
  ListContent,
  NodePath,
} from "@litzio/core";
import type { ComplexTableInput, NativeDocumentErrorCode, TableCellBlock, WriteIssue } from "@litzio/core";
import type { FileIdentity } from "./file-operations.ts";
import type { SaveFailure } from "./save-error.ts";
import type { TEXT_FILE_TOO_LARGE } from "./text-files.ts";

/** Read-only recovery mode of document-source; disk is null only for an absent file. */
export type RecoveryPreviewResponse = {
  disk: { source: string; revision: string; document?: EditableDocument; error?: string } | null;
  markdown?: string;
  error?: string;
  code?: DocumentErrorResponse["code"];
  failure?: SaveFailure;
};

// Browser Editor/local Host data contract, not a Core operation or backend architecture.
// Paths in edits address the session's opening snapshot, including after Save.
/** The new inline content of an editable Heading. */
export type HeadingEdit = {
  path: NodePath;
  content: InlineContent[];
};

export type HeadingLevelEdit = {
  path: NodePath;
  from: number;
  to: number;
};

export type ParagraphEdit = {
  path: NodePath;
  content: InlineContent[];
};

export type EquationEdit = {
  path: NodePath;
  from: string;
  to: string;
};

export type FigureEdit = {
  path: NodePath;
  from: FigureContent;
  to: FigureContent;
};

/** A simple admonition's new kind and/or body; absent fields are unchanged. */
export type AdmonitionEdit = {
  path: NodePath;
  variant?: AdmonitionVariant;
  content?: InlineContent[];
};

/** The new inline content of an editable table cell (empty clears it), or the new blocks of a
 * complex table's cell (ADR-0024), whose path names the column where the cell starts. */
export type TableCellEdit =
  | { path: NodePath; content: InlineContent[] }
  | { path: NodePath; blocks: TableCellBlock[] };

/** A table's new grid: each row and column is its snapshot index, or null when added. Snapshot
 * rows and columns that are absent were removed; the order of the others is their new order. */
export type TableShapeEdit = {
  path: NodePath;
  rows: (number | null)[];
  columns: (number | null)[];
  /** Each column's alignment in the new grid, when any differs from the snapshot. */
  align?: ("left" | "center" | "right" | null)[];
  /** Content typed into added cells, by position in the new grid. */
  cells: { row: number; column: number; content: InlineContent[] }[];
};

/** The new content of an editable code block, including any retained fence info. */
export type CodeEdit = {
  path: NodePath;
  code: CodeBlockContent;
};

/** The whole new content of an editable list. */
export type ListEdit = {
  path: NodePath;
  list: ListContent;
};

/** An Equation, Figure, Table or section target label; an empty `to` removes it (never a target's). */
export type LabelEdit = {
  path: NodePath;
  from: string;
  to: string;
};

/** The new paragraph content of an editable Quote. */
export type QuoteEdit = {
  path: NodePath;
  content: InlineContent[];
};

/** The new paragraph content of an editable footnote definition; its label stays. */
export type FootnoteEdit = {
  path: NodePath;
  content: InlineContent[];
};

export type InsertEdit =
  | { block: "paragraph"; content: InlineContent[] }
  | { block: "heading"; level: number; content: InlineContent[] }
  | { block: "admonition"; variant: AdmonitionVariant; content: InlineContent[] }
  | { block: "quote"; content: InlineContent[] }
  | { block: "footnote"; label: string; content: InlineContent[] }
  | { block: "divider" }
  | { block: "htmlComment"; source: string }
  | { block: "equation"; latex: string; label?: string; enumerator?: string }
  | ({ block: "figure"; label?: string; enumerated?: boolean; enumerator?: string } & FigureContent)
  | { block: "table"; grid?: undefined; rows: InlineContent[][][]; align?: ("left" | "center" | "right" | null)[]; caption?: InlineContent[]; notes?: InlineContent[][]; label?: string; enumerated?: boolean; enumerator?: string }
  /** A complex table moved or copied through Litzio's own clipboard (ADR-0024). */
  | { block: "table"; grid: "complex"; headerRows: number; rows: ComplexTableInput["rows"]; caption?: InlineContent[]; notes?: InlineContent[][]; label?: string; enumerated?: boolean; enumerator?: string }
  | { block: "list"; list: ListContent }
  | ({ block: "code" } & CodeBlockContent)
  /** A `(label)=` target, labeling the block after it (a section heading in the Editor). */
  | { block: "target"; label: string };

export type OrderItem = { path: NodePath; part: number } | { insert: number };

export type SupportedEdits = {
  /** Plain frontmatter title; null removes the optional field. */
  title?: string | null;
  /** Staged document-relative declarations; [] removes the optional field through Core. */
  bibliography?: string[];
  /** Default document policy: numbered H1-H6 body sections; false disables heading numbers. */
  headingNumbering?: boolean;
  /** Optional document review state; null removes it through the Core operation. */
  status?: import("@litzio/core").DocumentStatus | null;
  referenceTemplates?: import("@litzio/core").ReferenceTemplateUpdate;
  order?: OrderItem[];
  headings?: HeadingEdit[];
  headingLevels?: HeadingLevelEdit[];
  paragraphs?: ParagraphEdit[];
  equations?: EquationEdit[];
  figures?: FigureEdit[];
  cells?: TableCellEdit[];
  tables?: TableShapeEdit[];
  tableCaptions?: { path: NodePath; content: InlineContent[] }[];
  tableNotes?: { path: NodePath; notes: InlineContent[][] }[];
  admonitions?: AdmonitionEdit[];
  quotes?: QuoteEdit[];
  footnotes?: FootnoteEdit[];
  lists?: ListEdit[];
  codes?: CodeEdit[];
  labels?: LabelEdit[];
  /** Authored fixed numbers; empty `to` clears through Core updateEnumerator. */
  enumerators?: { path: NodePath; from: string; to: string }[];
  splits?: { path: NodePath; parts: InlineContent[][] }[];
  merges?: { paths: NodePath[]; parts: InlineContent[][] }[];
  inserts?: InsertEdit[];
  deletes?: NodePath[];
};

export type SaveRequest = SupportedEdits & {
  path: string;
  revision: string;
  /** Session locators address this opening source, including across Save and engine history.
   * The previous accepted edits must reproduce the current disk before new edits can write. */
  base: { source: string; savedEdits?: SupportedEdits };
  /** Ask for the accepted document's inspect nodes of the top-level blocks this Save changed. */
  describe?: true;
};

/** Inspect nodes (`inspect --format json`) of one top-level block of an accepted Save. */
export type SavedBlock = { path: import("@litzio/core").NodePath; nodes: ReturnType<typeof import("@litzio/core").machineNodes> };

export type SampleDocuments = { ko: string; en: string };

export type SampleAvailability = { samples?: SampleDocuments; sampleProblem?: "unavailable" };

export type DocumentFileResponse = SampleAvailability & {

  kind?: "native";
  /** Per-open dependency context; changing the Sidebar never changes this value. */
  bibliographyRoot?: string;
  bibliography?: { declarations: string[]; sources?: BibliographySource[] };
  path: string;
  source: string;
  document: EditableDocument;
  revision: string;
  /** The opened source differs from the Core's canonical Markdown. */
  normalizationPending: boolean;
  /** False when the source writes footnote definitions elsewhere than after the body in endnote
   * order: the first Save moves them there, as Source shows. Opening never writes. */
  endnotesInPlace: boolean;
};

/** Plain text has no Core read model or semantic edits. */
export type TextFileResponse = SampleAvailability & {
  kind: "text";
  path: string;
  source: string;
  revision: string;
  issue?: WriteIssue;
};
export type EditorFileResponse = DocumentFileResponse | TextFileResponse;
export type TextSaveRequest = { kind: "text"; path: string; revision: string; source: string };

/**
 * The Host's answer to the first request, which names no document, when it opens none: the
 * Editor starts without a document. `samples` offers writable localized samples the user may open.
 */
export type DocumentStartResponse = SampleAvailability & { start: true; allowedRoots?: string[] };

/** Save acknowledges applied edits without replacing the Editor's opening source. */
export type SaveResponse = Pick<DocumentFileResponse, "revision"> & { pendingLocalWrite?: true;
  /** Canonical changes in the pre-save source. Present for structured writes. */
  normalizedLineCount?: number;
  /** With `describe`, when the Save kept the top-level structure: the blocks it changed, in document order. */
  blocks?: SavedBlock[] };

/** Temporary #1986 verification receipt, scoped to the path and acknowledged revision. */
export type LocalWriteStatus =
  | { state: "pending" }
  /** An expired or unknown receipt does not confirm the candidate. */
  | { state: "done"; verified?: true }
  | { state: "corrected"; revision: string }
  | { state: "rejected"; revision: string; reason: string; failure: SaveFailure }
  | { state: "uncorrected" };

export type SourceResponse = { markdown: string };

export type DocumentErrorResponse = { error: string; code?: NativeDocumentErrorCode | typeof TEXT_FILE_TOO_LARGE; issue?: WriteIssue; target?: OrderItem; failure?: SaveFailure };

/**
 * A listed folder, document (Markdown or plain text), image or other regular file. In the sidebar listing, `native` is true when
 * a Markdown marker was found, false for plain-text files, and otherwise absent. It does not predict admission.
 * Optional `modifiedAt` is an ISO timestamp; `size` is bytes for files only. Missing stat metadata does not remove the entry.
 */
export type FolderEntry = { name: string; kind: "folder" | "document" | "image" | "file"; path: string; modifiedAt?: string; size?: number };

/**
 * One level of a folder the user chose (`root`). `path` is the listed folder inside it and
 * `parent` the folder above it, absent at the root.
 */
export type FolderResponse = { rootId?: string; root: string; path: string; parent?: string; entries: FolderEntry[] };

/** A folder on the way from the filesystem root to a browsed folder. */
export type FolderCrumb = { name: string; path: string };

/** One level of any folder while choosing which folder to open; `crumbs` ends with `path`. */
export type FolderBrowseResponse = { path: string; crumbs: FolderCrumb[]; entries: FolderEntry[] };

export type FolderPlace = { kind: "home" | "documents" | "drive" | "root"; name: string; path: string };

export type FolderPlacesResponse = { places: FolderPlace[] };

/** Creates the folder `name` directly inside the existing folder `parent`. */
export type FolderCreateRequest = { parent: string; name: string };

export type FolderCreateResponse = { path: string };

/** Identifies the file actually written by exclusive document creation. */
export type DocumentCreationReceipt = { path: string; source: string; revision: string; identity: FileIdentity };

/** Read-only comparison of two source snapshots; the receipt names the compared revisions. */
export type CompareResult = DocumentComparison & { before: EditableDocument; after: EditableDocument; receipt: { beforeRevision: string; afterRevision: string } };

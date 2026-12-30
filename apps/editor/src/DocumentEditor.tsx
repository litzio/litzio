import { comparisonLayout, comparisonLayoutKey, type ComparisonLayout } from "./comparison-layout.ts";
import { holdInput, isInputHeld, ReadOnlyBoundary } from "./read-only-boundary.ts";
import { rebaseTopLevel, replaceTopLevel, type DocumentViewAttrs } from "./document-view-change.ts";
import { useHostClient } from "./host-context.tsx";
import { useTableWrap, setTableWrap } from "./table-wrap.ts";
import { DocumentSettings, type DocumentSettingsHandle } from "./shell/DocumentSettings.tsx";
import { useDocumentReading, type ReadingCallbacks } from "./document-reading.ts";
import { NumberingNotice, editorNumberingReport, changeEditorNumbering } from "./numbering-properties.tsx";
import { documentScrollContainer, PointerSelection, pointerSelectionInsideViewport } from "./document-scroll.ts";
import type { OverlayAnchor } from "./ui/use-overlay-bounds.ts";
import { webMenuUrl, bindLinkCursor, fragmentTarget, handleLinkActivation, handleLinkClick, handleLinkKeyDown, handleLinkMouseDown, unresolvedLink } from "./link-opening.ts";
import type { EditorView } from "@tiptap/pm/view";
import { ReadingPreview } from "./ReadingPreview.tsx";
import { DocumentFind } from "./document-find.ts";
import { Globe, X } from "lucide-react";
import { type EditedSection, findEditedSection, trackEditedSection } from "./edited-section.ts";
import { changeHeadingFolds, foldingKey, headingFolding, revealFoldedBlocks } from "./heading-folding.ts";
import { highlightExtension, highlightRedraw, highlightWordAt } from "./highlight-decorations.ts";
import { activeHighlightSet, HIGHLIGHT_COLOR_LABELS, HIGHLIGHT_COLORS, highlightSnapshot, highlightWordIn, observeHighlightPath, setHighlightWord, subscribeHighlightSets, type HighlightColor } from "./highlight-sets.ts";
import { DocumentFindBar, type DocumentFindHandle } from "./DocumentFindBar.tsx";
import { ImageRenameContext, imageRenameKey, renameSnapshot, type ImageRenamer } from "./image-rename.ts";
import type { MediaReplacement } from "../shared/file-operations.ts";
import { EDITOR_SHORTCUTS, LINK_SHORTCUT } from "./shortcuts.ts";
import { DIALOG_SHORTCUT_BLOCKER } from "./components/ui/dialog.tsx";
import { BibliographyContent, useBibliographyEntries, type BibliographyHandle } from "./Bibliography.tsx";
import { CITATION_COMMAND, CitationForm, citationCommandItems, citationKeyOfCommand, insertCitation } from "./citation.tsx";
import type { DocumentFileResponse } from "../shared/document-protocol.ts";
import type { UiMessage } from "./ui-message.ts";
import { useTranslation } from "react-i18next";
import { i18n } from "./i18n.ts";
import { prepareEditorSnapshot, type EditorSnapshot } from "./editor-snapshot.ts";
import { forwardRef, useCallback, useEffect, useLayoutEffect, useImperativeHandle, useReducer, useRef, useState, type CSSProperties, type RefObject } from "react";
import { EditorAuthoring, EditorContentOnly, useEditorVisible } from "./editor-visibility.ts";
import { normalizeSaveTails } from "./save-normalization.ts";
import { closeHistory } from "@tiptap/pm/history";
import {
  BLOCK_COMMANDS,
  TABLE_DELETE_META,
  blockCommandGroup,
  canInsertInlineMathAt,
  changeListFormat,
  filterInsertCommands,
  formattableSelection,
  INSERT_COMMANDS,
  INLINE_MATH_COMMAND,
  inlineMathCommandItems,
  inlineInsertionAt,
  slashQueryAt,
  type SlashRange,
} from "./block-commands.ts";
import { BlockHandles } from "./BlockHandles.tsx";
import { blockMoveBlockedHint } from "./block-reorder.ts";
import { DocumentTitle } from "./document-title.tsx";
import { CommandMenu, type CommandMenuItem } from "./CommandMenu.tsx";
import { insertCommandIcon, blockCommandAppearance } from "./command-icons.ts";
import { admonitionAppearance } from "./admonition-kinds.ts";
import { OBJECT_ACTION, type ObjectAction } from "./node-views/shared.ts";
import { InlineMathProperties } from "./node-views/inline-math-view.tsx";
import { insertReference, referenceCommandItems, referenceOfCommand, ReferenceForm, referencesBrokenByDeletion, referenceTargets, isResolved, type ReferenceTarget } from "./cross-reference.tsx";
import { ENDNOTE_COMMAND, ENDNOTE_DRAFT_CLOSED, canEditEndnoteAt, endnoteAt, endnoteCommandItems, endnoteEditingKey, endnoteEditorToken, insertEndnote, setEndnoteEditing } from "./endnotes.ts";
import { LinkForm, linkDraftOf, makeInlineMath, SelectionToolbar, type LinkDraft } from "./SelectionToolbar.tsx";
import { inToolbarLayer } from "./selection-toolbar-layer.ts";
import { Extension, getSchema, type Editor } from "@tiptap/core";
import { EditorContent, useEditor, useEditorState, type UseEditorOptions } from "@tiptap/react";
import { Placeholder } from "@tiptap/extensions/placeholder";
import { REFERENCE_STYLES, type ReferenceStyle } from "./reference-style.ts";
import type { ReferenceTemplates } from "@litzio/core/numbering";
import { defaultHeadingNumbering } from "@litzio/core/numbering";
import { labelKey } from "@litzio/core/label";
import { LIST_STYLES, isAdmonitionVariant, type EditableDocument, type ListStyle, type ListDelimiter } from "@litzio/core";
import {
  DocumentPathContext,
  headingNumberAt,
  createEditorExtensions,
  type FigureValidator,
  type ImageChooser,
  type DraftKind,
  editorDocumentJSON,
} from "./editor-schema.tsx";
import { appliedDocument, freshBlockPath, toTiptapDocument, type TiptapJSON } from "./tiptap-document.ts";
import { MARKDOWN_INPUT_RULES } from "./markdown-input-rules.ts";
import { currentOutlineItem, documentOutline, documentTargets, sameOutline, type DocumentOutline, type NavigationList, type OutlineItem, type PositionedOutlineItem } from "./outline.ts";
import { documentEnd, runHistoryShortcut } from "./document-interaction.ts";
import { EditorState, NodeSelection, Selection, TextSelection } from "@tiptap/pm/state";
import type { Mark } from "@tiptap/pm/model";
import type { SaveErrorLocation } from "./save-error.ts";
import { forEachTableRow } from "./table-structure.ts";

/** `highlight` is the set's word under a context menu (#2020). */
type BlockMenu = { kind: "insert" | "block" | "list-format" | "highlight-color"; index: number; top: number; left?: number; context?: boolean; webUrl?: string; highlight?: { word: string; color: HighlightColor; setId: string; revision: string } };
type InlineMathDraft = { pos: number; path: string; marks: readonly Mark[]; deleted: boolean };

/** An insert command or reference item as the insert menu shows it: grouped, with its icon. */
function insertMenuItem(item: { id: string; label: string; group: string; hint?: string }): CommandMenuItem {
  return { id: item.id, label: item.label, group: item.group, hint: item.hint, icon: insertCommandIcon(item.id) };
}

export type DocumentEditorHandle = {
  getDocument(): TiptapJSON;
  getSnapshot(mode?: "recovery"): EditorSnapshot;
  /** Let the New dialog hand focus to the newly mounted editor through Base UI. */
  getFocusTarget(): HTMLElement | null;
  canUndo(): boolean;
  canRedo(): boolean;
  undo(): void;
  redo(): void;
  canInsertInline(): boolean;
  openInlineInsertion(kind: "citation" | "reference"): void;
  openBibliographyConnection(returnFocus: HTMLElement | null): void;
  openDocumentSettings(): void;
  toggleHeadingNumbering(): void;
  setReferenceStyle(style: ReferenceStyle): void;
  captureSection(): (() => EditedSection | null) | undefined;
  beginSave(): TiptapJSON;
  finishSave(succeeded?: boolean): void;
  provisionalCheckpoint(): { savedDocument: TiptapJSON; reject(locations: readonly SaveErrorLocation[]): void };
  showSaveErrors(locations: readonly SaveErrorLocation[]): void;
  revealSaveLocation(location: SaveErrorLocation): void;
  renameImagePaths(replacements: MediaReplacement[]): void;
  imageRenameSources(): string[];
  /** Live applied-content comparison with the acknowledged snapshot; excludes property drafts. */
  hasDocumentChanges(): boolean;
  /** Include a provisional save only for operations that also remove its recovery record. */
  hasUnsavedChanges(unconfirmedRevision?: string): boolean;
  /** An input method composition is in progress; a Save then defers its cleanup. */
  isComposing(): boolean;
  /** Plugin document view (#1995): show a change of top-level blocks [from, from + removed) before
   * its write, outside history. Returns what it replaced and how many blocks stand in its place. */
  applyViewChange(from: number, removed: number, nodes: readonly TiptapJSON[], attrs: DocumentViewAttrs): { nodes: TiptapJSON[]; inserted: number; attrs: DocumentViewAttrs };
  /** Plugin document view (#1995): this read model of the written file becomes the opening and acknowledged snapshot. */
  rebaseView(document: EditableDocument): void;
  /** Reveal a heading, table or figure in the Visual document view. */
  revealItem(item: OutlineItem | { section?: string }): void;
  foldHeadings(all: boolean): void;
  /** A click below the document places the caret at its end; returns whether it did. */
  focusEnd(clientY: number): boolean;
  /** Open Find in document, as Ctrl/Cmd+F does inside the document area. */
  openFind(): void;
};


/** ProseMirror's scroll room around the caret, except below it: writing keeps the caret above the
 * paper's end space (`--layout-document-end-space`), which also leaves that room after the last line.
 * A pointer selection away from the viewport edges keeps the same small room as the other sides, so
 * a press or a drag inside the viewport does not move the document under the pointer. */
function caretRoom(paper: RefObject<HTMLElement | null>, side: number, pointer: RefObject<boolean>) {
  return {
    top: side, right: side, left: side,
    get bottom() { return paper.current && !pointer.current ? parseFloat(getComputedStyle(paper.current).paddingBottom) : side; },
  };
}

type DocumentEditorProps = ReadingCallbacks & {
  /** Reuse rendering/navigation while keeping forms and history alive. */
  readOnly?: boolean;
  /** Isolated preview outside document sessions. Read-only, it replaces the displayed model without recreating the editor. */
  preview?: boolean;
  /** Edit only the content inside the opening top-level blocks: the structure guard keeps every
   * block, and block, table-shape, property, title and settings authoring is hidden. Fixed for the editor's lifetime. */
  contentOnly?: boolean;
  validateReplacement?(candidate: TiptapJSON, signal: AbortSignal): Promise<unknown>;
  /** Input waits (a plugin document view's change before its write, #1995); the editor stays editable. */
  inputHeld?: boolean;
  /** The top-level block holding the selection changed (index of the block left). */
  onBlockLeave?: (index: number) => void;
  comparison?: ComparisonLayout;
  showHeadingLevels?: boolean;
  settingsExpanded?: boolean;
  onSettingsExpandedChange?(expanded: boolean): void;
  settingsDisabled?: boolean;
  document: EditableDocument;
  bibliography?: DocumentFileResponse["bibliography"];
  /** Internal initialization only; the opening model remains the structural baseline. */
  initialSnapshot?: EditorSnapshot;
  documentPath?: string;
  onOpenWebLink?(url: string): void;
  webLinkDisabled?: boolean;
  onOpenFileLink?(href: string, documentPath: string): void;
  onStructuralReject: (reason?: UiMessage) => void;
  onNotice?: (message: UiMessage, action?: () => void) => void;
  onDraftChange?: (active: boolean) => void;
  onAssetPendingChange?: (active: boolean) => void;
  onAssetChange?: (path: string) => void;
  onAssetError?: (reason: string) => void;
  /** Presentation only; reuse the existing document dirty comparison. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Applied-content changes only, excluding draft forms and filtered placeholders. */
  onAppliedEdit?: (dirty: boolean) => void;
  onSaveLocationsChange?: (locations: readonly SaveErrorLocation[]) => void;
  onHeadingNumberingChange?: (enabled: boolean) => void;
  onReferenceTemplatesChange?: (templates: ReferenceTemplates | null) => void;
  validateFigure?: FigureValidator;
  /** Opens the Host image picker for a Figure's image. */
  chooseImage?: ImageChooser;
  renameImage?: ImageRenamer;
  /** Headings, tables and figures with their current reading positions. */
  onOutlineChange?: (outline: DocumentOutline) => void;
};

export const DocumentEditor = forwardRef<DocumentEditorHandle, DocumentEditorProps>(function DocumentEditor(
  { readOnly = false, preview = false, contentOnly = false, validateReplacement, inputHeld = false, onBlockLeave, comparison, showHeadingLevels = !readOnly && !contentOnly, onReadingLayout, onReadingSelection, settingsExpanded = false, onSettingsExpandedChange, settingsDisabled = false, document, bibliography, initialSnapshot, documentPath, onOpenFileLink, onOpenWebLink, webLinkDisabled, onStructuralReject, onNotice, onDraftChange, onAssetPendingChange, onAssetError, onAssetChange, onDirtyChange, onAppliedEdit, onSaveLocationsChange, onHeadingNumberingChange, onReferenceTemplatesChange, validateFigure, chooseImage, renameImage, onOutlineChange },
  ref,
) {
  useTranslation();
  if (comparison && (!readOnly || !preview)) throw new Error("Comparison decorations require an isolated read-only preview.");
  const visible = useEditorVisible();

  const tableWrap = useTableWrap(documentPath ?? "");
  // Each tab keeps its editor; only Reload remounts it. Save keeps its opening projection.
  const [projection] = useState(() => {
    const projected = toTiptapDocument(document);
    return { ...projected, attrs: { ...projected.attrs, bibliography: bibliography?.declarations ?? [] } };
  });
  const pending = useRef<TiptapJSON | null>(null);
  const pendingDocument = useRef<Editor["state"]["doc"] | null>(null);
  const [saveLocations, setSaveLocations] = useState<readonly SaveErrorLocation[]>([]);
  const saveLocationsRef = useRef(saveLocations);
  const saveLocationsChanged = useRef(onSaveLocationsChange);
  saveLocationsChanged.current = onSaveLocationsChange;
  function updateSaveLocations(locations: readonly SaveErrorLocation[]): void {
    const view = draftEditor.current?.view;
    if (view) {
      const reveal = revealFoldedBlocks(view.state, locations.map(location => location.index));
      if (reveal) view.dispatch(reveal);
    }
    saveLocationsRef.current = locations;
    setSaveLocations(locations);
    saveLocationsChanged.current?.(locations);
  }
  const brokenReferences = useRef(new Map<string, ReferenceTarget>());
  const tableDeletionDocument = useRef<Editor["state"]["doc"] | null>(null);
  const saved = useRef<TiptapJSON | null>(null);
  // Save, rollback and image rename replace the baseline, never mutate it.
  const savedApplied = useRef<{ document: TiptapJSON; text: string } | null>(null);
  const onDraftChangeRef = useRef(onDraftChange);
  onDraftChangeRef.current = onDraftChange;
  const activeDrafts = useRef(new Map<string, { kind: DraftKind; path: string }>());
  const draftEditor = useRef<Editor | null>(null);
  const [section] = useState(() => trackEditedSection(initialSnapshot?.editedBlock));
  const onAppliedEditRef = useRef(onAppliedEdit);
  onAppliedEditRef.current = onAppliedEdit;
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  const onOutlineChangeRef = useRef(onOutlineChange);
  onOutlineChangeRef.current = onOutlineChange;
  const onBlockLeaveRef = useRef(onBlockLeave);
  onBlockLeaveRef.current = onBlockLeave;
  // A revealed navigation target stays current until the reader scrolls,
  // even when the document ends before it can reach the top of the view.
  const revealed = useRef<{ index: number; scrollTop: number } | null>(null);
  const scheduleOutline = useRef(() => {});
  const host = useRef<HTMLElement>(null);
  const pointerScroll = useRef(false);
  const [blockMenu, setBlockMenu] = useState<BlockMenu | null>(null);
  const insertBlockMenu = useCallback((index: number, top: number) => setBlockMenu({ kind: "insert", index, top }), []);
  const openBlockMenu = useCallback((index: number, top: number) => setBlockMenu({ kind: "block", index, top }), []);
  const [slashActive, setSlashActive] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const toolbar = useRef<HTMLDivElement>(null);
  const [linkDraft, setLinkDraft] = useState<LinkDraft | null>(null);
  const [linkTarget, setLinkTarget] = useState<{ path: string } | null>(null);
  useEffect(() => {
    if (!linkTarget) return;
    const timer = setTimeout(() => setLinkTarget(null), 1800);
    return () => clearTimeout(timer);
  }, [linkTarget]);
  // The selected paragraph text a new cross-reference will replace.
  const [referenceDraft, setReferenceDraft] = useState<{
    from: number; to: number; text: string; path: string; lastValid: LinkDraft["lastValid"];
  } | null>(null);
  // The retained caret for the Citation form.
  const [citationDraft, setCitationDraft] = useState<number | null>(null);
  const [inlineMathDraft, setInlineMathDraft] = useState<InlineMathDraft | null>(null);
  const inlineMathAnchor = useRef<HTMLSpanElement>(null);
  const inlineMathKey = useRef<(editor: Editor) => boolean>(() => false);
  const commandInsertion = useRef(false);
  const citationEntries = useBibliographyEntries(bibliography);
  const documentSettings = useRef<DocumentSettingsHandle>(null);
  const findBar = useRef<DocumentFindHandle>(null);
  const bibliographyControls = useRef<BibliographyHandle>(null);
  const linkKey = useRef<(event: KeyboardEvent) => boolean>(() => false);
  const slashKeys = useRef<(event: KeyboardEvent) => boolean>(() => false);
  // Draft changes are not transactions; re-render so the block handles reflect them.
  const [draftRevision, draftsChanged] = useReducer((count: number) => count + 1, 0);
  const reportDraft = useCallback((kind: DraftKind, path: string, active: boolean, id = "") => {
    const key = `${kind}:${path}:${id}`;
    if (activeDrafts.current.has(key) === active) return;
    if (active) activeDrafts.current.set(key, { kind, path });
    else activeDrafts.current.delete(key);
    onDraftChangeRef.current?.(activeDrafts.current.size > 0);
    draftsChanged();
    if (!active) queueMicrotask(() => {
      const current = draftEditor.current;
      if (current && !current.isDestroyed) current.view.dispatch(current.state.tr.setMeta(ENDNOTE_DRAFT_CLOSED, true));
    });
  }, []);
  const documentPathRef = useRef(documentPath);
  const followFile = onOpenFileLink ? (href: string) => onOpenFileLink(href, documentPath ?? "") : undefined;
  const followFileRef = useRef(followFile);
  followFileRef.current = followFile;
  documentPathRef.current = documentPath;
  // This component remounts for a new document. Keep extension and view option identities
  // stable during React updates so setOptions cannot rebuild NodeViews holding drafts.
  const assetClient = useHostClient();
  const [editorOptions] = useState<UseEditorOptions>(() => {
    const initialDeletedPaths: string[] = [];
    const extensions = createEditorExtensions(projection, onStructuralReject, reportDraft, () => documentPathRef.current ?? "", validateFigure, onAssetPendingChange, onAssetError,
      sourcePath => sourcePath === undefined ? activeDrafts.current.size > 0
        : [...activeDrafts.current.values()].some(draft => draft.path === sourcePath), chooseImage, initialDeletedPaths, onAssetChange, assetClient,
      editor => inlineMathKey.current(editor), contentOnly);
    const restored = initialSnapshot && prepareEditorSnapshot(getSchema(extensions), projection, initialSnapshot);
    if (restored) {
      saved.current = restored.savedDocument;
      initialDeletedPaths.push(...restored.editorDocument.attrs!.deletedPaths as string[]);
    }
    return {
      editable: !readOnly,
      immediatelyRender: true,
      shouldRerenderOnTransaction: true,
      extensions: [
        ...extensions,
        ...(comparison ? [comparisonLayout(comparison)] : [DocumentFind]),
        ...(!preview && !comparison ? [headingFolding(() => documentPathRef.current ?? "", () => onNotice?.(i18n.t("Sections expanded. Repeat the edit to apply it.")))] : []),
        highlightExtension(() => activeHighlightSet(documentPathRef.current ?? "")?.set.words ?? null),
        // editable:false stops native input. Explicit keymaps, commands and async form
        // completions also dispatch transactions, so reject every content change here.
        ReadOnlyBoundary,
        PointerSelection,
        Placeholder.configure({ placeholder: () => i18n.t("Start writing, or type / to add a block.") }),
        // Tab from a text selection enters its formatting toolbar, after table and list Tab keys.
        Extension.create({
          name: "selectionToolbarFocus",
          priority: 50,
          addKeyboardShortcuts: () => ({
            Tab: () => {
              if (toolbar.current && getComputedStyle(toolbar.current).visibility === "hidden") return false;
              const first = toolbar.current?.querySelector("button");
              first?.focus();
              return Boolean(first);
            },
          }),
        }),
      ],
      content: restored?.editorDocument ?? projection,
      // Only Litzio's Markdown shortcuts; they never drop typed text where a result is not allowed.
      enableInputRules: [MARKDOWN_INPUT_RULES],
      // Core reads pasted Markdown (markdown-paste.ts) and the paste plugin links a pasted URL
      // (pasted-url.ts). The engine's paste rules would re-read the document text after a paste,
      // also inside code, literal text and links that already carry their own target.
      enablePasteRules: false,
      onTransaction({ editor, transaction, appendedTransactions }) {
        if (!preview) section.observe(transaction, appendedTransactions);
        // The final state includes appended transactions even when the root changed no content.
        if (tableDeletionDocument.current && tableDeletionDocument.current !== editor.state.doc) {
          tableDeletionDocument.current = null;
          onNotice?.("");
        }
        // Block indexes are snapshot positions; a document change invalidates an open menu.
        if (transaction.docChanged) {
          // Outside editing keeps the forms open. Let the engine map their retained ranges
          // so Apply still edits the original inline content after insertions/deletions.
          const doc = editor.state.doc;
          const mapRange = <T extends Pick<LinkDraft, "from" | "to" | "lastValid">>(draft: T | null, reference: boolean): T | null => {
            if (!draft) return null;
            // Deleting a whole block loses position identity. An exact Undo can restore
            // the last usable document and range even when mapping alone cannot.
            if (doc.eq(draft.lastValid.doc)) return { ...draft, from: draft.lastValid.from, to: draft.lastValid.to };
            const from = transaction.mapping.map(draft.from, 1);
            const to = transaction.mapping.map(draft.to, draft.from === draft.to ? 1 : -1);
            const start = Math.min(from, to), end = Math.max(from, to);
            const $from = doc.resolve(start), $to = doc.resolve(end);
            const valid = (reference
              ? $from.sameParent($to) && $from.parent.type.contentMatch.matchType(editor.schema.nodes.crossReference)
              : $from.parent.type.allowsMarkType(editor.schema.marks.link) && $to.parent.type.allowsMarkType(editor.schema.marks.link)) &&
              (start < end || draft.lastValid.from === draft.lastValid.to);
            return { ...draft, from: start, to: end,
              lastValid: valid ? { doc, from: start, to: end } : draft.lastValid };
          };
          setLinkDraft(draft => mapRange(draft, false));
          setReferenceDraft(draft => mapRange(draft, true));
          setInlineMathDraft(draft => {
            if (!draft) return null;
            const mapped = transaction.mapping.mapResult(draft.pos);
            return { ...draft, pos: Math.min(mapped.pos, doc.content.size), deleted: draft.deleted || mapped.deletedAcross };
          });
          // All locators belong to the submitted snapshot. Invalidate rather than guess
          // after typing, insertion, deletion, split/merge or a move (including Undo).
          if (saveLocationsRef.current.length) updateSaveLocations([]);
          setBlockMenu(null);
          const broken = referencesBrokenByDeletion(transaction.before, transaction.doc);
          if (broken.length) {
            for (const reference of broken) brokenReferences.current.set(`${reference.role}:${labelKey(reference.label)}`, reference);
            onNotice?.({ key: "Deleting this target broke a reference. Press {{shortcut}} to undo.", values: { shortcut: EDITOR_SHORTCUTS.undo.label } });
          } else if (brokenReferences.current.size) {
            // Ordinary text input cannot restore a target. Keep this check to cheap block
            // type/label comparisons; enumerate targets only after their shape changes.
            let targetsChanged = transaction.before.childCount !== transaction.doc.childCount;
            transaction.before.forEach((node, _pos, index) => {
              const next = transaction.doc.maybeChild(index);
              if (node.type !== next?.type || node.attrs.label !== next?.attrs.label) targetsChanged = true;
            });
            if (targetsChanged) {
              const targets = referenceTargets(transaction.doc);
              for (const [key, reference] of brokenReferences.current) {
                if (isResolved(targets, reference.role, reference.label)) brokenReferences.current.delete(key);
              }
              if (!brokenReferences.current.size) onNotice?.("");
            }
          }
          if (transaction.getMeta(TABLE_DELETE_META)) {
            const deletedDocument = editor.state.doc;
            tableDeletionDocument.current = deletedDocument;
            // Subsequent typing must be a different history step, even at the deletion caret.
            editor.view.dispatch(closeHistory(editor.state.tr));
            onNotice?.({ key: "Table deleted" }, () => {
              if (editor.isDestroyed || editor.state.doc !== deletedDocument) return;
              editor.commands.undo();
              editor.view.focus();
            });
          }
        }
      },
      editorProps: {
        handleClick: (view, pos, event) => handleLinkClick(view, pos, event, comparison ? undefined : href => followFragment(view, href), comparison ? undefined : followFileRef.current),
        handleDOMEvents: {
          mousedown: handleLinkMouseDown,
          keydown: (view, event) => handleLinkKeyDown(view, event, comparison ? undefined : href => followFragment(view, href), comparison ? undefined : followFileRef.current),
          click: (view, event) => handleLinkActivation(view, event, comparison ? undefined : href => followFragment(view, href), comparison ? undefined : followFileRef.current),
        },
        handleKeyDown: (_view, event) => linkKey.current(event) || slashKeys.current(event),
        // Read synchronously right before the engine measures scrollThreshold and scrollMargin.
        handleScrollToSelection: view => {
          pointerScroll.current = pointerSelectionInsideViewport(view);
          // A press on a link in a Read endnote selects the whole endnote. Revealing all of it would move the link off the pointer.
          const { selection } = view.state;
          return pointerScroll.current && !view.editable && selection instanceof NodeSelection && selection.node.type.name === "footnoteDefinition";
        },
        scrollThreshold: caretRoom(host, 0, pointerScroll),
        scrollMargin: caretRoom(host, 5, pointerScroll),
        attributes: {
          class: "document-editor",
          spellcheck: "false",
          tabindex: "0",
        },
      },
    };
  });
  const editor = useEditor(editorOptions);
  useEffect(() => {
    if (editor && foldingKey.getState(editor.state)) {
      // A file move can change the preference path while keeping the same editor.
      editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false));
    }
  }, [editor, documentPath]);

  // A preview owns one disposable reading state, with no drafts, saving or history to retain.
  // Replace state directly rather than authoring a transaction through the document write guard.
  useEffect(() => { if (editor && comparison) editor.view.dispatch(editor.state.tr.setMeta(comparisonLayoutKey, comparison)); }, [editor, comparison]);
  // Reuse unchanged words across Host reads. A redraw never changes the document or history.
  useEffect(() => {
    if (!editor) return;
    const release = documentPath ? observeHighlightPath(documentPath) : undefined;
    let previous: readonly unknown[] | null | undefined;
    const redraw = () => {
      const next = documentPath ? activeHighlightSet(documentPath)?.set.words ?? null : null;
      if (previous === next || editor.isDestroyed) return;
      previous = next;
      editor.view.dispatch(highlightRedraw(editor.state.tr));
    };
    redraw();
    const unsubscribe = subscribeHighlightSets(redraw);
    return () => { unsubscribe(); release?.(); };
  }, [editor, documentPath]);
  const previewModel = useRef(document);
  useLayoutEffect(() => {
    if (!editor || !preview || !readOnly || previewModel.current === document) return;
    let current = true;
    // React NodeViews may flush synchronously. Run after this commit, before paint,
    // rather than asking them to mount inside React's layout lifecycle.
    queueMicrotask(() => {
      if (!current || editor.isDestroyed) return;
      const doc = editor.schema.nodeFromJSON(toTiptapDocument(document));
      editor.view.updateState(EditorState.create({ schema: editor.schema, doc, plugins: editor.state.plugins }));
      saved.current = editorDocumentJSON(editor.state);
      previewModel.current = document;
      editor.emit("transaction", { editor, transaction: editor.state.tr, appendedTransactions: [] });
    });
    return () => { current = false; };
  }, [editor, preview, readOnly, document]);
  useDocumentReading(editor, host, { onReadingLayout, onReadingSelection });
  useLayoutEffect(() => {
    if (editor && isInputHeld(editor.state) !== inputHeld) editor.view.dispatch(holdInput(editor.state.tr, inputHeld));
  }, [editor, inputHeld]);
  useLayoutEffect(() => {
    if (!editor || editor.isEditable === !readOnly) return;
    editor.setEditable(!readOnly, false);
    // Notify NodeViews/selectors without an update event or a document/history edit.
    editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false));
    setBlockMenu(null);
  }, [editor, readOnly]);
  const hasWebMenu = !!onOpenWebLink;
  const hasFileHandler = !!onOpenFileLink;
  useEffect(() => {
    if (editor && visible && !comparison) return bindLinkCursor(editor.view, hasFileHandler);
  }, [editor, visible, comparison, hasFileHandler, readOnly]);
  const settings = useEditorState({ editor, selector: ({ editor: current }) => current ? {
    status: (current.state.doc.attrs.status ?? null) as NonNullable<EditableDocument["status"]> | null,
    numberingMode: editorNumberingReport(current.state.doc).mode,
    headingNumbering: Boolean(current.state.doc.attrs.headingNumbering),
    referenceTemplates: current.state.doc.attrs.referenceTemplates as ReferenceTemplates | null,
    bibliography: (current.state.doc.attrs.bibliography ?? []) as string[],
    readOnly: !current.isEditable,
  } : null });
  draftEditor.current = editor;
  // A draft transition invalidates the handle hints even when document geometry is unchanged.
  const moveBlockedHint = useCallback((index: number) => {
    const path = String(editor.state.doc.maybeChild(index)?.attrs.sourcePath ?? "");
    const draft = [...activeDrafts.current.values()].find(draft => draft.path === path);
    return draft ? i18n.t("Apply or Cancel the {{kind}} edit before moving it.", { kind: i18n.t(draft.kind) }) : undefined;
  }, [editor, draftRevision]);

  useEffect(() => {
    if (!editor || !visible || (readOnly && !hasWebMenu) || contentOnly) return;
    const { view } = editor;
    const dom = view.dom;
    let selectedAtPointer: Selection | null = null;
    let nativeKeyboardMenu = false;
    // Tiptap gives the editor root itself role="textbox"; only fields inside it are native.
    const nativeTarget = (target: EventTarget | null) => {
      const field = target instanceof Element ? target.closest('input, textarea, select, button, [role="textbox"], pre') : null;
      return !!field && field !== dom;
    };
    const webTarget = (target: EventTarget | null) => hasWebMenu && target instanceof Element && target.closest("a[href]")
      ? webMenuUrl(view, target) : undefined;
    const blockAt = (target: EventTarget | null) => {
      let block: { index: number; pos: number } | undefined;
      editor.state.doc.forEach((_node, pos, index) => {
        const element = view.nodeDOM(pos);
        if (element instanceof Element && element.contains(target as Node)) block = { index, pos };
      });
      return block;
    };
    const pointer = (event: MouseEvent) => {
      selectedAtPointer = null;
      nativeKeyboardMenu = false;
      if (event.button !== 2 || !editor.isEditable || nativeTarget(event.target) && !webTarget(event.target)) return;
      const { selection } = editor.state;
      // Test the actual selected lines, not the selection's bounding box (which includes gaps).
      const native = dom.ownerDocument.getSelection();
      if (!(selection instanceof NodeSelection) && !selection.empty && native && !native.isCollapsed) {
        for (let index = 0; index < native.rangeCount; index++) {
          if ([...native.getRangeAt(index).getClientRects()].some(rect =>
            event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom)) {
            selectedAtPointer = selection;
            return;
          }
        }
      }
      if (blockAt(event.target)) {
        // On Linux contextmenu precedes mouseup. The engine's pending click must not
        // select/focus the preview after our menu has taken focus; we place its selection below.
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const open = (index: number, x: number, y: number, webUrl?: string) => {
      const rect = host.current?.getBoundingClientRect();
      if (!rect || !editor.state.doc.maybeChild(index)) return false;
      const word = highlightWordAt(editor.state, editor.state.selection.from);
      const snapshot = highlightSnapshot();
      const active = word ? activeHighlightSet(documentPathRef.current ?? "", snapshot) : null;
      const match = active && word ? highlightWordIn(active.set, word) : undefined;
      const highlight = active && match ? { word: match.text, color: match.color, setId: active.set.id, revision: snapshot.revision } : undefined;
      setBlockMenu({ kind: "block", index, left: x - rect.left, top: y - rect.top, context: true, highlight, webUrl });
      return true;
    };
    const context = (event: MouseEvent) => {
      const retained = selectedAtPointer;
      selectedAtPointer = null;
      const nativeKey = nativeKeyboardMenu;
      nativeKeyboardMenu = false;
      const url = webTarget(event.target);
      if (nativeKey || !url && (!editor.isEditable || nativeTarget(event.target))) return;
      if (retained) {
        // NodeViews can handle secondary mousedown themselves. Native Copy still needs the text selection.
        if (!retained.eq(editor.state.selection)) view.dispatch(editor.state.tr.setSelection(retained));
        return;
      }
      const block = blockAt(event.target);
      if (!block) return;
      if (readOnly) {
        // A disabled single item cannot take focus. Keep Escape and return focus on the link.
        if (event.target instanceof Element) event.target.closest("a")?.focus({ preventScroll: true });
        if (url && open(block.index, event.clientX, event.clientY, url)) event.preventDefault();
        return;
      }
      const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
      const node = editor.state.doc.child(block.index);
      const readonly = event.target instanceof Element ? event.target.closest('[contenteditable="false"]') : null;
      const clicked = hit && hit.inside >= 0 ? editor.state.doc.nodeAt(hit.inside) : null;
      // Match the engine's clicked-leaf selection for inline NodeViews, without selecting their paragraph.
      // Rendered block content has no text caret; captions/cells keep their clicked text position.
      const atomPos = hit && clicked?.isInline
        ? clicked.isAtom && NodeSelection.isSelectable(clicked) ? hit.inside : null
        : node.isAtom || readonly && readonly !== dom ? block.pos : null;
      const selection = atomPos !== null
        ? NodeSelection.create(editor.state.doc, atomPos)
        : Selection.near(editor.state.doc.resolve(hit?.pos ?? block.pos + 1));
      view.dispatch(editor.state.tr.setSelection(selection));
      if (open(block.index, event.clientX, event.clientY, url)) event.preventDefault();
    };
    const key = (event: KeyboardEvent) => {
      if (!(event.key === "ContextMenu" || event.key === "F10" && event.shiftKey) ||
          event.isComposing || view.composing) return;
      const url = hasWebMenu ? webMenuUrl(view, event.target) : undefined;
      if (url && event.target instanceof Element && event.target.closest("a[href]")) {
        const rect = event.target.getBoundingClientRect();
        const block = blockAt(event.target);
        if (block && open(block.index, rect.left, rect.bottom, url)) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (!editor.isEditable) return;
      const { selection } = editor.state;
      if (nativeTarget(event.target) || (!selection.empty && !(selection instanceof NodeSelection)) || selection.$from.parent.type.spec.code) {
        // Some Hosts emit contextmenu after the unhandled key as well.
        nativeKeyboardMenu = true;
        return;
      }
      const coords = view.coordsAtPos(selection.from);
      if (open(selection.$from.index(0), coords.left, coords.bottom, url)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    // Capture also covers NodeViews whose source/form events ProseMirror intentionally ignores.
    dom.addEventListener("mousedown", pointer, true);
    dom.addEventListener("contextmenu", context, true);
    dom.addEventListener("keydown", key, true);
    return () => {
      dom.removeEventListener("mousedown", pointer, true);
      dom.removeEventListener("contextmenu", context, true);
      dom.removeEventListener("keydown", key, true);
    };
  }, [editor, visible, readOnly, hasWebMenu, contentOnly]);

  useEffect(() => {
    // Re-evaluate decoration text (placeholders/title) without a transaction, history entry,
    // or recreation of the editor/NodeViews. React NodeViews subscribe independently.
    const redraw = () => { if (!editor.isDestroyed) editor.view.updateState(editor.state); };
    i18n.on("languageChanged", redraw);
    return () => { i18n.off("languageChanged", redraw); };
  }, [editor]);

  const empty = editor?.isEmpty && editor.state.doc.childCount === 1 &&
    editor.state.doc.firstChild?.type.name === "paragraph";
  const focusEnd = (clientY: number): boolean => {
    if (!editor?.isEditable || clientY <= editor.view.dom.getBoundingClientRect().bottom) return false;
    editor.view.dispatch(documentEnd(editor.state));
    editor.view.focus();
    return true;
  };

  useEffect(() => {
    if (!editor) return;
    const notify = () => {
      onHeadingNumberingChange?.(Boolean(editor.state.doc.attrs.headingNumbering));
      onReferenceTemplatesChange?.(editor.state.doc.attrs.referenceTemplates);
    };
    notify();
    editor.on("update", notify);
    return () => { editor.off("update", notify); };
  }, [editor, onHeadingNumberingChange, onReferenceTemplatesChange]);

  // Keep the opening snapshot and its locators for the lifetime of the editor. Save
  // acknowledges the submitted snapshot; tail cleanup happens before capture.
  if (editor && saved.current === null) saved.current = editorDocumentJSON(editor.state);
  const hasDocumentChanges = (currentApplied?: string) => {
    if (!editor) return false;
    const baseline = saved.current!;
    if (savedApplied.current?.document !== baseline) {
      savedApplied.current = { document: baseline, text: JSON.stringify(appliedDocument(baseline)) };
    }
    return (currentApplied ?? JSON.stringify(appliedDocument(editorDocumentJSON(editor.state)))) !== savedApplied.current.text;
  };

  function setReferenceStyle(style: ReferenceStyle): void {
    if (!editor?.isEditable) return;
    editor.view.dispatch(closeHistory(editor.state.tr).setDocAttribute("referenceTemplates", REFERENCE_STYLES[style].templates));
    editor.view.dispatch(closeHistory(editor.state.tr));
  }
  function toggleHeadingNumbering(): void {
    if (!editor?.isEditable) return;
    const settings = editor.state.doc.attrs.headingNumbering ? null : defaultHeadingNumbering(true);
    editor.view.dispatch(editor.state.tr.setDocAttribute("headingNumbering", settings));
  }

  /** Shared outline / save-error navigation; selection remains owned by ProseMirror. */
  function revealBlock(index: number, type: string, cell?: SaveErrorLocation["cell"]): void {
    if (!editor || editor.view.dom.closest("[hidden]")) return;
    const node = editor.state.doc.maybeChild(index);
    if (!node || node.type.name !== type) return;
    let pos = 0;
    for (let i = 0; i < index; i++) pos += editor.state.doc.child(i).nodeSize;
    let target = pos;
    if (cell && node.type.name === "table") forEachTableRow(node, pos, (row, rowPos, rowIndex) => {
      if (rowIndex !== cell.row || !row.maybeChild(cell.column)) return;
      target = rowPos + 1;
      for (let i = 0; i < cell.column; i++) target += row.child(i).nodeSize;
    });
    const selection = node.type.name === "figure" ? NodeSelection.create(editor.state.doc, pos)
      : node.isTextblock ? TextSelection.create(editor.state.doc, pos + 1)
      : node.type.name === "table" || cell ? TextSelection.near(editor.state.doc.resolve(target + 1))
      : NodeSelection.create(editor.state.doc, pos);
    editor.view.dispatch(editor.state.tr.setSelection(selection));
    if (!editor.isEditable) editor.view.dom.focus({ preventScroll: true });
    editor.view.focus();
    const element = editor.view.nodeDOM(pos);
    if (element instanceof HTMLElement) {
      const cellElement = cell ? element.querySelectorAll("tr")[cell.row]?.children[cell.column] : undefined;
      (cellElement ?? element).scrollIntoView({ block: "start", inline: "nearest" });
    }
    revealed.current = { index, scrollTop: documentScrollContainer(editor.view.dom)?.scrollTop ?? 0 };
    scheduleOutline.current();
  }

  function followFragment(view: EditorView, href: string): void {
    const index = fragmentTarget(view.state.doc, href);
    if (index === undefined) onNotice?.(unresolvedLink(href));
    else revealLinkBlock(view, index);
  }

  function revealLinkBlock(view: EditorView, index: number): void {
    const node = view.state.doc.child(index);
    let pos = 0;
    for (let i = 0; i < index; i++) pos += view.state.doc.child(i).nodeSize;
    const reveal = revealFoldedBlocks(view.state, [index]);
    if (reveal) view.dispatch(reveal);
    const element = view.nodeDOM(pos);
    if (!(element instanceof HTMLElement)) return;
    element.scrollIntoView({ block: "center", inline: "nearest" });
    setLinkTarget({ path: String(node.attrs.sourcePath) });
  }

  useImperativeHandle(
    ref,
    () => ({
      getFocusTarget() { return editor?.view.dom ?? null; },
      canUndo() { return Boolean(editor?.isEditable && editor.can().undo()); },
      canRedo() { return Boolean(editor?.isEditable && editor.can().redo()); },
      // The center releases modal focus before dispatch, just like inline insertion below.
      undo() { if (editor?.isEditable) { runHistoryShortcut(editor.view, EDITOR_SHORTCUTS.undo); editor.view.focus(); } },
      redo() { if (editor?.isEditable) { runHistoryShortcut(editor.view, EDITOR_SHORTCUTS.redo); editor.view.focus(); } },
      canInsertInline() { return Boolean(editor?.isEditable && inlineInsertionAt(editor.state)); },
      openDocumentSettings() { documentSettings.current?.reveal(); },
      openBibliographyConnection(returnFocus) { bibliographyControls.current?.connect(returnFocus); },
      openInlineInsertion(kind) {
        if (!editor?.isEditable) return;
        if (kind === "reference" && referenceDraft) {
          host.current?.querySelector<HTMLElement>('[data-testid="reference-target"], [data-testid="reference-cancel"]')?.focus();
          return;
        }
        const caret = inlineInsertionAt(editor.state);
        if (!caret) return;
        // CommandCenter calls this after releasing its modal focus/inertness.
        editor.view.focus();
        setBlockMenu(null);
        commandInsertion.current = true;
        if (kind === "citation") setCitationDraft(caret.from);
        else setReferenceDraft({ from: caret.from, to: caret.to, text: "",
          path: String(editor.state.doc.resolve(caret.from).node(1).attrs.sourcePath),
          lastValid: { doc: editor.state.doc, from: caret.from, to: caret.to } });
      },
      setReferenceStyle,
      toggleHeadingNumbering,
      captureSection() {
        return editor ? section.capture(editor.state.doc, pos => headingNumberAt(editor.state, pos)) : undefined;
      },
      beginSave() {
        if (!editor) throw new Error("Editor is not ready");
        // Replacing text before Chromium's live composition range invalidates that
        // range and can duplicate the next IME update. Save the current snapshot,
        // but defer cleanup/history boundaries until a Save outside composition.
        if (!editor.view.composing) {
          const cleanup = normalizeSaveTails(editor.state);
          if (cleanup.docChanged) editor.view.dispatch(cleanup.setMeta("saveCleanup", true));
          editor.view.dispatch(closeHistory(editor.state.tr));
        }
        updateSaveLocations([]);
        pendingDocument.current = editor.state.doc;
        pending.current = editorDocumentJSON(editor.state);
        return pending.current;
      },
      finishSave(succeeded = false) {
        if (succeeded && pending.current) saved.current = pending.current;
        pending.current = null;
        pendingDocument.current = null;
        onDirtyChangeRef.current?.(hasDocumentChanges());
      },
      provisionalCheckpoint() {
        const savedDocument = saved.current!;
        const submitted = pendingDocument.current;
        return { savedDocument, reject(locations) {
          saved.current = savedDocument;
          updateSaveLocations(editor?.state.doc === submitted ? locations : []);
          onDirtyChangeRef.current?.(hasDocumentChanges());
        } };
      },
      showSaveErrors(locations) {
        // Input during the request invalidates the submitted coordinates before they arrive.
        updateSaveLocations(editor && editor.state.doc === pendingDocument.current ? locations : []);
      },
      revealSaveLocation(location) {
        if (saveLocationsRef.current.includes(location)) revealBlock(location.index, location.type, location.cell);
      },
      hasUnsavedChanges(unconfirmedRevision) {
        if (unconfirmedRevision !== undefined) return true;
        if (!editor) return false;
        return activeDrafts.current.size > 0 || hasDocumentChanges();
      },
      hasDocumentChanges,
      isComposing() { return Boolean(editor?.view.composing); },
      applyViewChange(from, removed, nodes, attrs) {
        if (!editor) throw new Error("Editor is not ready");
        const change = replaceTopLevel(editor.state, from, removed, nodes, attrs);
        editor.view.dispatch(change.tr);
        return { nodes: change.replaced, inserted: change.inserted, attrs: change.attrs };
      },
      rebaseView(document) {
        if (!editor) throw new Error("Editor is not ready");
        const projected = toTiptapDocument(document);
        editor.view.dispatch(rebaseTopLevel(editor.state, { ...projected, attrs: { ...projected.attrs, bibliography: editor.state.doc.attrs.bibliography } }).tr);
        saved.current = editorDocumentJSON(editor.state);
        onDirtyChangeRef.current?.(false);
      },
      imageRenameSources() {
        return editor ? [...new Set([...imageRenameKey.getState(editor.state)!.seen.values()].flatMap(urls => [...urls]))] : [];
      },
      renameImagePaths(replacements) {
        if (!editor || !saved.current) throw new Error("Editor is not ready");
        saved.current = renameSnapshot(saved.current, replacements);
        editor.view.dispatch(editor.state.tr.setMeta(imageRenameKey, replacements).setMeta("addToHistory", false));
      },
      foldHeadings(all) {
        if (!editor) return;
        const tr = changeHeadingFolds(editor.state, { all });
        if (tr) editor.view.dispatch(tr);
      },
      revealItem(item) {
        if ("index" in item) return revealBlock(item.index, item.kind ?? "heading");
        if (!editor) return;
        const index = findEditedSection(editor.state.doc, item.section);
        if (index !== null) return revealBlock(index, "heading");
        editor.view.dispatch(editor.state.tr.setSelection(Selection.atStart(editor.state.doc)));
        editor.view.focus();
        documentScrollContainer(editor.view.dom)?.scrollTo(0, 0);
      },
      focusEnd,
      openFind() { findBar.current?.open(); },
      getSnapshot(mode) {
        if (!editor || !saved.current) throw new Error("Editor is not ready");
        const editedBlock = section.snapshot(editor.state.doc);
        const snapshot = { editorDocument: editorDocumentJSON(editor.state), savedDocument: saved.current,
          ...(editedBlock !== undefined ? { editedBlock } : {}) };
        return mode === "recovery" ? snapshot : structuredClone(snapshot);
      },
      getDocument() {
        if (!editor) {
          throw new Error("Editor is not ready");
        }
        return editorDocumentJSON(editor.state);
      },
    }),
    [editor, referenceDraft],
  );

  const observeBlockLeave = !!onBlockLeave;
  useEffect(() => {
    if (!editor || !observeBlockLeave) return;
    let block = editor.state.selection.$head.index(0);
    const moved = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      const next = editor.state.selection.$head.index(0);
      if (next === block) return;
      const left = block;
      block = next;
      // Typing that lands before a click's selection is read moves the caret with the
      // new text; that is entering a block, not leaving one with its edits complete.
      if (!transaction.docChanged) onBlockLeaveRef.current?.(left);
    };
    editor.on("transaction", moved);
    return () => { editor.off("transaction", moved); };
  }, [editor, observeBlockLeave]);

  useEffect(() => {
    if (!editor) return;
    // Read the same baseline as Open/Save guards; do not create a second dirty model.
    let previousApplied = JSON.stringify(appliedDocument(editorDocumentJSON(editor.state)));
    onDirtyChangeRef.current?.(hasDocumentChanges(previousApplied));
    const updated = () => {
      const applied = JSON.stringify(appliedDocument(editorDocumentJSON(editor.state)));
      const dirty = hasDocumentChanges(applied);
      onDirtyChangeRef.current?.(dirty);
      if (applied !== previousApplied) { previousApplied = applied; onAppliedEditRef.current?.(dirty); }
    };
    editor.on("update", updated);
    return () => { editor.off("update", updated); };
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const leave = (event: Event) => {
      const active = endnoteEditingKey.getState(editor.state)?.label;
      if (!active) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      // The definition and its transient controls explicitly carry their owning label.
      const owned = target.closest<HTMLElement>("[data-endnote-owner][data-endnote-editor]");
      if (owned?.dataset.endnoteOwner === active && owned.dataset.endnoteEditor === endnoteEditorToken(editor)) return;
      // Focus returns to the editor root after a form closes; its engine selection is authoritative.
      if (event.type === "focusin" && target === editor.view.dom && endnoteAt(editor.state, editor.state.selection.from) === active) return;
      setEndnoteEditing(editor, null);
    };
    globalThis.document.addEventListener("pointerdown", leave, true);
    globalThis.document.addEventListener("focusin", leave, true);
    return () => {
      globalThis.document.removeEventListener("pointerdown", leave, true);
      globalThis.document.removeEventListener("focusin", leave, true);
    };
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    if (!visible) return;
    const viewport = documentScrollContainer(editor.view.dom);
    if (!viewport) return;
    // Recompute on edits, scrolling and resizing; report only when something changed.
    let reported: DocumentOutline | null = null;
    let frame = 0;
    const report = () => {
      frame = 0;
      if (revealed.current && Math.abs(viewport.scrollTop - revealed.current.scrollTop) > 1) revealed.current = null;
      const bounds = viewport.getBoundingClientRect();
      // All three lists share the existing reading line, pin and scroll/update/resize lifecycle.
      const track = (items: PositionedOutlineItem[]): NavigationList => {
        const tops = items.map(item => {
          const element = editor.view.nodeDOM(item.pos);
          return element instanceof HTMLElement && !element.classList.contains("heading-fold-hidden")
            ? element.getBoundingClientRect().top : Number.POSITIVE_INFINITY;
        });
        const pinned = revealed.current && items.findIndex(item => item.index === revealed.current!.index);
        // Retain the existing physical reading line while excluding chrome from scrolling.
        const current = pinned !== null && pinned >= 0 ? pinned : currentOutlineItem(tops, bounds.bottom * 0.3,
          viewport.scrollTop > 0 && viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 1 ? bounds.bottom : undefined);
        return { items, current };
      };
      const folded = new Set(foldingKey.getState(editor.state)?.folded.map(fold => fold.heading));
      const next = { ...track(documentOutline(editor.state.doc).map(item => ({ ...item, folded: folded.has(item.pos) }))),
        tables: track(documentTargets(editor.state.doc, "table")), figures: track(documentTargets(editor.state.doc, "figure")) };
      const same = (left: NavigationList, right: NavigationList) => left.current === right.current && sameOutline(left.items, right.items);
      if (reported && same(reported, next) && same(reported.tables, next.tables) && same(reported.figures, next.figures)) return;
      reported = next;
      onOutlineChangeRef.current?.(reported);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(report); };
    // Edits move headings; the reading position decides again.
    const edited = () => { revealed.current = null; schedule(); };
    scheduleOutline.current = schedule;
    report();
    editor.on("update", edited);
    let lastFolds = foldingKey.getState(editor.state)?.folded;
    const updateFolds = () => {
      const folds = foldingKey.getState(editor.state)?.folded;
      if (folds !== lastFolds) schedule();
      lastFolds = folds;
    };
    editor.on("transaction", updateFolds);
    viewport.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // A settings disclosure can move headings across the reading line without a scroll/edit.
    const settings = host.current?.querySelector(".document-settings");
    const resize = new ResizeObserver(schedule);
    if (settings) resize.observe(settings);
    return () => {
      resize.disconnect();
      if (frame) cancelAnimationFrame(frame);
      editor.off("update", edited);
      editor.off("transaction", updateFolds);
      viewport.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [editor, visible]);

  useEffect(() => {
    if (!editor) return;
    const focus = () => setFocused(true);
    // Focus moving into the formatting toolbar keeps it for the selection.
    const blur = ({ event }: { event: FocusEvent }) => setFocused(toolbar.current?.contains(event.relatedTarget as Node | null) || inToolbarLayer(event.relatedTarget));
    editor.on("focus", focus);
    editor.on("blur", blur);
    return () => {
      editor.off("focus", focus);
      editor.off("blur", blur);
    };
  }, [editor]);

  if (!editor) {
    return null;
  }

  const openInlineMath = (range: SlashRange) => {
    if (!editor.isEditable || !canInsertInlineMathAt(editor.state, range.from) ||
      !canEditEndnoteAt(editor.state, range.from)) return false;
    if (inlineMathDraft) return true;
    const point = editor.state.doc.resolve(range.from);
    // Inline code is text-only in the document projection.
    const marks = (editor.state.storedMarks ?? point.marks()).filter(mark => mark.type.name !== "code");
    if (range.from !== range.to) {
      const tr = editor.state.tr.delete(range.from, range.to).setMeta("addToHistory", false);
      editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, range.from)));
    }
    setInlineMathDraft({ pos: range.from, path: String(point.node(1).attrs.sourcePath), marks, deleted: false });
    return true;
  };
  inlineMathKey.current = instance => {
    if (!instance.isEditable || instance.view.composing) return false;
    const { selection } = instance.state;
    if (!(selection instanceof TextSelection)) return false;
    if (selection.empty) return openInlineMath({ from: selection.from, to: selection.to });
    if (!makeInlineMath(instance)) onStructuralReject();
    return true;
  };
  const runInsert = (id: string, index: number, slash?: SlashRange) => {
    if (id === INLINE_MATH_COMMAND && slash) {
      openInlineMath(slash);
      return;
    }
    const citationKey = citationKeyOfCommand(id);
    if (citationKey !== undefined && slash) {
      setBlockMenu(null);
      insertCitation(editor, slash, { role: "cite:p", keys: [citationKey] });
      return;
    }
    if (id === CITATION_COMMAND && slash) {
      setBlockMenu(null);
      editor.view.dispatch(editor.state.tr.delete(slash.from, slash.to));
      commandInsertion.current = false;
      setCitationDraft(slash.from);
      return;
    }
    const reference = referenceOfCommand(id);
    if (reference && slash) {
      setBlockMenu(null);
      insertReference(editor, slash, reference);
      return;
    }
    if (id === ENDNOTE_COMMAND && slash) {
      setBlockMenu(null);
      insertEndnote(editor, slash, freshBlockPath());
      return;
    }
    const command = INSERT_COMMANDS.find(command => command.id === id);
    if (!command) return;
    setBlockMenu(null);
    editor.view.dispatch(command.run(editor.state, index, slash));
    editor.view.focus();
  };
  const runBlockCommand = (id: string, index: number) => {
    if (id === "list-format") {
      setBlockMenu(menu => menu ? { ...menu, kind: "list-format" } : null);
      return;
    }
    const command = BLOCK_COMMANDS.find(command => command.id === id);
    setBlockMenu(null);
    if (!command?.enabled(editor.state, index)) return;
    if (id.startsWith("move-") && moveBlockedHint(index)) return;
    const rejection = command.rejection?.(editor.state, index);
    if (rejection) {
      onStructuralReject(rejection);
      return;
    }
    editor.view.dispatch(command.run(editor.state, index));
    editor.view.focus();
  };
  // A highlighted word's own actions lead the menu opened on it (#2020).
  const highlightMenuItems = (highlight: BlockMenu["highlight"]): CommandMenuItem[] => {
    if (!highlight) return [];
    const { word, color } = highlight;
    const group = i18n.t("Highlight");
    return [
      { id: "highlight-color", label: i18n.t("Change color of “{{word}}”", { word }), group, marker: <span className="highlight-swatch" data-highlight={color} /> },
      { id: "highlight-remove", label: i18n.t("Remove “{{word}}” from highlights", { word }), group, icon: X },
    ];
  };
  // A document object's own entry points lead its block menu, under the names its tool row uses.
  const objectMenuItems = (index: number): CommandMenuItem[] => {
    const node = editor.state.doc.child(index);
    if (!["table", "figure", "equation"].includes(node.type.name)) return [];
    const content = node.type.name === "equation" || typeof node.attrs.mermaidSource === "string"
      ? { id: "object-source", label: i18n.t("Edit source") }
      : node.type.name === "figure" && node.attrs.imageUrl ? { id: "object-image", label: i18n.t("Replace image") } : undefined;
    return [{ id: "object-properties", label: i18n.t("Properties") }, ...(content ? [content] : [])]
      .map(item => ({ ...item, group: i18n.t("Properties"), icon: blockCommandAppearance(item.id).icon }));
  };

  const blockMenuItems = (index: number): CommandMenuItem[] => {
    const node = editor.state.doc.child(index);
    const variant = node.type.name === "admonition" ? String(node.attrs.variant) : "";
    const items = BLOCK_COMMANDS.filter(command => (command.applies?.(editor.state, index) ?? true) &&
      command.id !== `heading-level-${node.attrs.level}`).map((command): CommandMenuItem => ({
      id: command.id,
      label: command.label,
      group: blockCommandGroup(command.id),
      ...blockCommandAppearance(command.id),
      checked: command.id.startsWith("admonition-") ? command.id === `admonition-${variant}` : undefined,
      disabled: !command.enabled(editor.state, index) ||
        (command.id.startsWith("move-") && !!moveBlockedHint(index)),
      disabledReason: command.id.startsWith("move-")
        // Fixed blocks stay fixed; an actionable draft takes priority over a boundary.
        ? blockMoveBlockedHint(editor.state, index) ?? moveBlockedHint(index) ??
          command.rejection?.(editor.state, index) : undefined,
    }));
    if (isAdmonitionVariant(variant) && !items.some(item => item.checked)) {
      const id = `admonition-${variant}`;
      const { label, icon } = admonitionAppearance(variant);
      const group = blockCommandGroup(id);
      items.splice(items.findIndex(item => item.group === group), 0, { id, label, icon, group, checked: true, disabled: true });
    }
    return items;
  };
  const runObjectAction = (id: string, index: number) => {
    setBlockMenu(null);
    let position = 0;
    for (let block = 0; block < index; block++) position += editor.state.doc.child(block).nodeSize;
    const dom = editor.view.nodeDOM(position);
    const wrapper = dom instanceof HTMLElement ? dom.querySelector("[data-node-view-wrapper]") : null;
    wrapper?.dispatchEvent(new CustomEvent<ObjectAction>(OBJECT_ACTION, { detail: id === "object-properties" ? "properties" : "content" }));
  };
  const closeBlockMenu = (event?: MouseEvent) => {
    setBlockMenu(null);
    if (!readOnly && blockMenu?.context && event) {
      // A click on inert shell space must not blur the restored editor as its default action.
      // Actual controls and document clicks still receive their normal focus/caret handoff.
      if (event?.target instanceof Element &&
          !event.target.closest('button, a[href], input, textarea, select, [tabindex], [contenteditable="true"]')) event.preventDefault();
      editor.view.focus();
    }
  };

  // Only top-level paragraphs offer block commands; other inline surfaces keep this menu.
  const slash = blockMenu ? null : slashQueryAt(editor.state);
  const slashOpen = slash !== null && slash.from !== slashDismissed && focused;
  const slashItems = slash
    ? [
      ...(slash.blockCommands && !contentOnly ? filterInsertCommands(slash.query) : []),
      ...(slash.inlineMath && canEditEndnoteAt(editor.state, slash.from) ? inlineMathCommandItems(slash.query) : []),
      ...(slash.endnote && !contentOnly ? endnoteCommandItems(slash.query) : []),
      ...referenceCommandItems(editor.state.doc, slash.query),
      ...citationCommandItems(citationEntries, slash.query),
    ].map(insertMenuItem)
    : [];
  const slashIndex = Math.min(slashActive, Math.max(slashItems.length - 1, 0));
  // Both entry points reuse the engine selection and existing link draft/form.
  const editLink = () => {
    if (linkDraft) {
      host.current?.querySelector<HTMLElement>('[data-testid="link-url"]')?.focus();
      return;
    }
    setFocused(editor.view.hasFocus());
    setLinkDraft(linkDraftOf(editor));
  };
  linkKey.current = (event) => {
    if (!LINK_SHORTCUT.matches(event) || !editor.isEditable || !formattableSelection(editor.state) ||
        globalThis.document.querySelector(DIALOG_SHORTCUT_BLOCKER)) return false;
    editLink();
    return true;
  };
  slashKeys.current = (event) => {
    if (event.key === "/") {
      // A newly typed `/` starts a fresh query.
      setSlashDismissed(null);
      setSlashActive(0);
      return false;
    }
    if (!slashOpen || !slash) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const step = event.key === "ArrowDown" ? 1 : -1;
      setSlashActive((slashIndex + step + slashItems.length) % Math.max(slashItems.length, 1));
      return true;
    }
    if (event.key === "Enter" && slashItems[slashIndex]) {
      setSlashActive(0);
      runInsert(slashItems[slashIndex].id, slash.index, slash);
      return true;
    }
    if (event.key === "Escape") {
      setSlashDismissed(slash.from);
      return true;
    }
    return false;
  };

  const hostRect = visible ? host.current?.getBoundingClientRect() : undefined;
  const caretStyle = (pos: number, below: boolean): CSSProperties | undefined => {
    if (!hostRect) return undefined;
    const coords = editor.view.coordsAtPos(pos);
    return below
      ? { top: coords.bottom - hostRect.top + 4, left: coords.left - hostRect.left }
      : { top: coords.top - hostRect.top - 4, left: coords.left - hostRect.left };
  };
  const formatting = !readOnly && focused ? formattableSelection(editor.state) : null;
  const caretAnchor = (from: number, to = from, side: OverlayAnchor["side"] = "top", hideWhenDetached = false): OverlayAnchor => ({
    side, hideWhenDetached,
    rect: () => {
      const start = editor.view.coordsAtPos(from), end = editor.view.coordsAtPos(to);
      return { top: Math.min(start.top, end.top), bottom: Math.max(start.bottom, end.bottom),
        left: Math.min(start.left, end.left), right: Math.max(start.right, end.right) };
    },
  });
  const toolbarStyle = formatting ? caretStyle(formatting.from, false) : undefined;
  const linkStyle = linkDraft ? caretStyle(linkDraft.from, false) : undefined;
  const referenceStyle = referenceDraft ? caretStyle(referenceDraft.from, false) : undefined;
  const citationStyle = citationDraft !== null && citationDraft <= editor.state.doc.content.size ? caretStyle(citationDraft, false) : undefined;
  const inlineMathStyle = inlineMathDraft ? caretStyle(inlineMathDraft.pos, true) : undefined;
  const inlineMathEndnote = inlineMathDraft ? endnoteAt(editor.state, inlineMathDraft.pos) : null;
  const canApplyInlineMath = !!inlineMathDraft && !inlineMathDraft.deleted && editor.isEditable &&
    canInsertInlineMathAt(editor.state, inlineMathDraft.pos) && canEditEndnoteAt(editor.state, inlineMathDraft.pos) &&
    String(editor.state.doc.resolve(inlineMathDraft.pos).node(1).attrs.sourcePath) === inlineMathDraft.path;
  const slashStyle = !readOnly && slashOpen && slash ? caretStyle(slash.from, true) : undefined;
  const webItems: CommandMenuItem[] = blockMenu?.webUrl && onOpenWebLink
    ? [{ id: "open-web", label: i18n.t("Open in {{product}}"), icon: Globe, disabled: webLinkDisabled }] : [];
  const blockMenuStyle: CSSProperties | undefined = visible && blockMenu && (!readOnly || blockMenu.webUrl) ? {
    top: blockMenu.top + (blockMenu.context ? 0 : 32), left: blockMenu.left ?? "var(--space-2)",
  } : undefined;

  return (
    <EditorAuthoring value={!readOnly}><EditorContentOnly value={contentOnly}><article data-read-only={readOnly} data-content-only={contentOnly || undefined}
      onKeyDownCapture={event => {
        if (readOnly && blockMenu?.webUrl && webLinkDisabled && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setBlockMenu(null);
        }
      }}
      onMouseDownCapture={event => {
        if (readOnly && event.button === 0 && event.target instanceof Element && event.target.closest(".document-editor")) {
          editor.view.dom.focus({ preventScroll: true });
        }
      }} className={`document${empty ? " document--empty" : ""}`} data-testid="document-editor" data-table-wrap={tableWrap} ref={host}
      onMouseDown={(event) => {
        // The paper extends below the editor content, including in a brand-new document.
        if (event.button === 0 && event.target === event.currentTarget && focusEnd(event.clientY)) event.preventDefault();
      }}>
      {settings && !readOnly && !contentOnly ? <DocumentSettings ref={documentSettings} {...settings} expanded={settingsExpanded}
        onExpandedChange={value => onSettingsExpandedChange?.(value)} disabled={settingsDisabled}
        onStatusChange={status => {
          if (!editor.isEditable || settingsDisabled) return;
          editor.view.dispatch(closeHistory(editor.state.tr).setDocAttribute("status", status));
          editor.view.dispatch(closeHistory(editor.state.tr));
        }}
        onNumberingModeChange={mode => changeEditorNumbering(editor, mode)}
        onToggleHeadingNumbering={toggleHeadingNumbering} onReferenceStyleChange={setReferenceStyle}
        onConnectBibliography={target => bibliographyControls.current?.connect(target)} /> : null}
      {!comparison ? <NumberingNotice editor={editor} onReveal={revealBlock} disabled={settingsDisabled} /> : null}
      {!preview || editor.state.doc.attrs.title ? <DocumentTitle editor={editor} readOnly={contentOnly} /> : null}
      <DocumentPathContext.Provider value={documentPath}><ImageRenameContext.Provider value={renameImage}>
        <BibliographyContent ref={bibliographyControls} editor={editor} bibliography={bibliography} documentPath={documentPath ?? ""}>
          <EditorContent className={comparison ? "visual-engine-content" : undefined} editor={editor} />
          {!comparison ? <ReadingPreview editor={editor} host={host} documentPath={documentPath} /> : null}
          {!comparison ? <DocumentFindBar ref={findBar} editor={editor} visible={visible}
            validateReplacement={readOnly ? undefined : validateReplacement} /> : null}
        </BibliographyContent>
      </ImageRenameContext.Provider></DocumentPathContext.Provider>
      {visible && !comparison ? <BlockHandles
        readOnly={readOnly || contentOnly} showHeadingLevels={showHeadingLevels} editor={editor}
        saveLocations={saveLocations}
        linkTargetPath={linkTarget?.path}
        menuIndex={blockMenu?.index}
        onInsert={insertBlockMenu}
        onOpenMenu={openBlockMenu}
        moveBlockedHint={moveBlockedHint}
      /> : null}
      <div style={{ display: "contents" }} data-endnote-editor={endnoteEditorToken(editor)} data-endnote-owner={
        citationDraft !== null && citationDraft <= editor.state.doc.content.size ? endnoteAt(editor.state, citationDraft) ?? undefined :
          formatting ? endnoteAt(editor.state, formatting.from) ?? undefined : undefined
      }>
      {referenceDraft ? (
        <ReferenceForm
          editor={editor}
          style={referenceStyle}
          anchor={caretAnchor(referenceDraft.from, referenceDraft.to)}
          preferredLabel={referenceDraft.text.trim()}
          busy={!canEditEndnoteAt(editor.state, referenceDraft.from)}
          endnoteOwner={endnoteAt(editor.state, referenceDraft.from) ?? ""}
          sourcePath={referenceDraft.path}
          onDraftChange={reportDraft}
          onApply={(target) => {
            if (commandInsertion.current) editor.view.dispatch(closeHistory(editor.state.tr));
            if (!insertReference(editor, referenceDraft, target)) return false;
            if (commandInsertion.current) editor.view.dispatch(closeHistory(editor.state.tr));
            commandInsertion.current = false;
            setReferenceDraft(null);
            return true;
          }}
          onClose={() => {
            setReferenceDraft(null);
            editor.view.focus();
          }}
        />
      ) : null}
      {citationDraft !== null && citationStyle ? (
        <CitationForm
          entries={citationEntries}
          style={citationStyle}
          anchor={caretAnchor(citationDraft)}
          onApply={(citation) => {
            if (commandInsertion.current) editor.view.dispatch(closeHistory(editor.state.tr));
            insertCitation(editor, { from: citationDraft, to: citationDraft }, citation);
            if (commandInsertion.current) editor.view.dispatch(closeHistory(editor.state.tr));
            commandInsertion.current = false;
            setCitationDraft(null);
          }}
          onClose={() => {
            setCitationDraft(null);
            editor.view.focus();
          }}
          onDismiss={() => setCitationDraft(null)}
        />
      ) : null}
      {linkDraft ? (
        <LinkForm editor={editor} draft={linkDraft} style={linkStyle} anchor={caretAnchor(linkDraft.from, linkDraft.to)} onClose={() => setLinkDraft(null)}
          onReveal={index => revealLinkBlock(editor.view, index)} onOpenFileLink={followFile} onDraftChange={reportDraft} />
      ) : null}
      {inlineMathDraft ? (
        <>
          <span aria-hidden="true" ref={inlineMathAnchor} style={{ ...inlineMathStyle, position: "absolute", pointerEvents: "none" }} />
          <InlineMathProperties anchor={inlineMathAnchor} value="" path={inlineMathDraft.path} busy={!canApplyInlineMath}
            endnoteOwner={inlineMathEndnote ? { label: inlineMathEndnote, editor: endnoteEditorToken(editor) } : undefined}
            onDraftChange={reportDraft}
            onApply={value => {
              if (!canApplyInlineMath) return;
              const { pos, marks } = inlineMathDraft;
              const { state, view } = editor;
              const parent = state.doc.resolve(pos).parent;
              const node = state.schema.nodes.inlineMath.create({ value }, null, parent.type.allowedMarks(marks));
              const tr = closeHistory(state.tr).insert(pos, node);
              view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + node.nodeSize)).scrollIntoView());
              if (view.state.doc === state.doc) return;
              view.dispatch(closeHistory(editor.state.tr));
              setInlineMathDraft(null);
              view.focus();
            }}
            onCancel={() => {
              if (canApplyInlineMath) editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, inlineMathDraft.pos)));
              setInlineMathDraft(null);
              editor.view.focus();
            }} />
        </>
      ) : null}
      {citationDraft === null && toolbarStyle ? (
        <SelectionToolbar
          editor={editor}
          style={toolbarStyle}
          anchor={caretAnchor(formatting!.from, formatting!.to, "top", true)}
          onReject={onStructuralReject}
          toolbarRef={toolbar}
          highlightPath={documentPath}
          onLeave={() => setFocused(false)}
          // The form takes focus; opened from the toolbar by keyboard, the editor had none.
          onEditLink={editLink}
          onEditReference={() => {
            if (referenceDraft) {
              host.current?.querySelector<HTMLElement>('[data-testid="reference-target"], [data-testid="reference-cancel"]')?.focus();
              return;
            }
            setFocused(editor.view.hasFocus());
            const { from, to } = editor.state.selection;
            commandInsertion.current = false;
            setReferenceDraft({ from, to, text: editor.state.doc.textBetween(from, to, "\n", "\n"),
              path: String(editor.state.selection.$from.node(1).attrs.sourcePath), lastValid: { doc: editor.state.doc, from, to } });
          }}
        />
      ) : null}
      </div>
      {slashStyle && slash ? (
        <div style={{ display: "contents" }} data-endnote-editor={endnoteEditorToken(editor)} data-endnote-owner={endnoteAt(editor.state, slash.from) ?? undefined}>
        <CommandMenu
          key={`slash-${slash.from}`}
          anchor={caretAnchor(slash.from, slash.to, "bottom", true)}
          label={i18n.t("Insert block")}
          items={slashItems}
          activeIndex={slashIndex}
          style={slashStyle}
          onSelect={id => runInsert(id, slash.index, slash)}
          onClose={() => setSlashDismissed(slash.from)}
        />
        </div>
      ) : null}
      {blockMenu?.kind === "insert" && blockMenuStyle ? (
        <CommandMenu
          key={`insert-${blockMenu.index}`}
          label={i18n.t("Insert block")}
          items={filterInsertCommands("").map(insertMenuItem)}
          focusOnOpen
          style={blockMenuStyle}
          onSelect={id => runInsert(id, blockMenu.index)}
          onClose={() => setBlockMenu(null)}
        />
      ) : null}
      {blockMenu?.kind === "block" && blockMenuStyle ? (
        <div style={{ display: "contents" }} data-endnote-editor={endnoteEditorToken(editor)}
          data-endnote-owner={blockMenu.webUrl ? endnoteAt(editor.state, editor.state.selection.from) ?? undefined : undefined}>
        <CommandMenu
          key={`block-${blockMenu.index}`}
          label={readOnly ? i18n.t("Link") : i18n.t("Block actions")}
          items={readOnly ? webItems : [...webItems, ...highlightMenuItems(blockMenu.highlight), ...objectMenuItems(blockMenu.index), ...(editor.state.doc.child(blockMenu.index).type.name === "orderedList"
            ? [{ id: "list-format", label: i18n.t("List format"), group: i18n.t("Lists"), icon: insertCommandIcon("numbered-list") }] : []),
            ...blockMenuItems(blockMenu.index), ...(editor.state.doc.child(blockMenu.index).type.name === "table" ? [{
            id: "table-wrap", label: i18n.t("This document’s tables: wrap long text"),
            group: i18n.t("View"), checked: tableWrap, checkRole: "checkbox" as const,
          }] : [])]}
          focusOnOpen
          onReturnFocus={!readOnly && blockMenu.context ? () => editor.view.focus() : undefined}
          style={blockMenuStyle}
          onSelect={id => {
            if (id === "open-web" && blockMenu.webUrl) {
              closeBlockMenu();
              onOpenWebLink?.(blockMenu.webUrl);
            } else if (id === "highlight-color") setBlockMenu(menu => menu ? { ...menu, kind: "highlight-color" } : null);
            else if (id === "highlight-remove") {
              const highlight = blockMenu.highlight;
              if (highlight) setHighlightWord(highlight.setId, highlight.word, null, highlight.revision);
              closeBlockMenu(); editor.view.focus();
            } else if (id === "table-wrap") {
              setTableWrap(documentPath ?? "", !tableWrap);
              closeBlockMenu(); editor.view.focus();
            } else if (id.startsWith("object-")) runObjectAction(id, blockMenu.index);
            else runBlockCommand(id, blockMenu.index);
          }}
          onClose={closeBlockMenu}
        />
        </div>
      ) : null}
      {blockMenu?.kind === "highlight-color" && blockMenu.highlight && blockMenuStyle ? (
        <CommandMenu
          key={`highlight-color-${blockMenu.index}`}
          label={i18n.t("Highlight color")}
          items={HIGHLIGHT_COLORS.map(color => ({ id: color, label: i18n.t(HIGHLIGHT_COLOR_LABELS[color]),
            checked: blockMenu.highlight?.color === color,
            marker: <span className="highlight-swatch" data-highlight={color} /> }))}
          focusOnOpen
          onReturnFocus={() => editor.view.focus()}
          style={blockMenuStyle}
          onSelect={id => {
            const highlight = blockMenu.highlight;
            if (highlight) setHighlightWord(highlight.setId, highlight.word, id as HighlightColor, highlight.revision);
            setBlockMenu(null);
            editor.view.focus();
          }}
          onClose={closeBlockMenu}
        />
      ) : null}
      {blockMenu?.kind === "list-format" && blockMenuStyle ? (
        <CommandMenu
          key={`list-format-${blockMenu.index}`}
          label={i18n.t("List format")}
          items={LIST_STYLES.flatMap((style, index) => ([".", ")"] as const).map(delimiter => ({
            id: `${style}:${delimiter}`,
            label: `${["1", "a", "A", "i", "I"][index]}${delimiter}`,
            checked: editor.state.doc.child(blockMenu.index).attrs.style === style &&
              editor.state.doc.child(blockMenu.index).attrs.delimiter === delimiter,
          })))}
          focusOnOpen
          onReturnFocus={blockMenu.context ? () => editor.view.focus() : undefined}
          style={blockMenuStyle}
          onSelect={id => {
            const [style, delimiter] = id.split(":") as [ListStyle, ListDelimiter];
            const index = blockMenu.index;
            setBlockMenu(null);
            const list = editor.state.doc.child(index);
            if (list.attrs.style !== style || list.attrs.delimiter !== delimiter) {
              editor.view.dispatch(changeListFormat(editor.state, index, style, delimiter));
            }
            editor.view.focus();
          }}
          onClose={event => {
            const index = blockMenu.index;
            closeBlockMenu(event);
            if (!blockMenu.context) host.current?.querySelectorAll<HTMLElement>(".block-handle")[index]?.focus();
          }}
        />
      ) : null}
    </article></EditorContentOnly></EditorAuthoring>
  );
});

import { updateDocumentStatus as updateDocumentStatusTree } from "./myst/status.ts";
/**
 * Public Core API. Consumers (CLI, Editor Host, automation) see `Document` as an
 * opaque handle; the MyST AST behind it stays inside Core. Every export below is
 * the Core implementation itself, typed with the opaque `Document` (no copy, no
 * wrapper at runtime). MyST types and raw tree access are never exported here.
 */
import { compareDocuments as compareTrees } from "./compare.ts";
import * as templates from "./myst/template.ts";
import type { Document } from "./document.ts";
import { inspectDocument as inspectTree } from "./document.ts";
import { getEditableDocument as editableTree } from "./editable.ts";
import { createDocument as createNativeDocument, parseNativeDocument as parseTree, parseNativeSnapshot, serializeNativeDocument as serializeTree,
  serializeNativeDocumentWithReadback as serializeTreeWithReadback,
  canonicalWriteError as canonicalWriteErrorTree, canonicalWriteIssue as canonicalWriteIssueTree } from "./myst/native.ts";
import type { MystDocument } from "./myst/tree.ts";
import * as operations from "./operations.ts";
import { replaceAllText as replaceAllTextTree } from "./replace-text.ts";
import { unresolvedReferences as unresolvedReferencesTree } from "./references.ts";
import { validateStructure as validateTree } from "./validation.ts";
import { updateDocumentTitle as updateDocumentTitleTree } from "./myst/title.ts";
import { updateEndnoteNumbering as updateEndnoteNumberingTree } from "./myst/endnote-numbering.ts";
import { updateHeadingNumbering as updateHeadingNumberingTree } from "./myst/heading-numbering.ts";
import { updateReferenceTemplates as updateReferenceTemplatesTree } from "./myst/reference-templates.ts";
import { bodyEndIndex as bodyEndIndexTree, endnotesInPlace as endnotesInPlaceTree } from "./myst/footnote.ts";
import { citationReport as citationReportTree, updateBibliography as updateBibliographyTree } from "./myst/citation.ts";

export type { Document, NodePath, BlockSummary } from "./document.ts";
export { LocalWriteBaseline, type LocalWriteEdit, type LocalWriteKind } from "./myst/local-write.ts";
export { authorDocument, documentAuthoringSchema, DOCUMENT_AUTHORING_LIMITS, DOCUMENT_AUTHORING_CONTRACT, DocumentAuthoringError } from "./document-authoring.ts";
export type { DocumentAuthoringInput, AuthoredDocument } from "./document-authoring.ts";
export { NativeDocumentError } from "./myst/native.ts";
export { countNormalizedLines } from "./normalization.ts";
/** Markdown text (for example pasted) read as native body blocks, with the open-document parser and admission. */
export { readMarkdownFragment, type MarkdownFragment } from "./myst/fragment.ts";
export type { NativeDocumentErrorCode } from "./myst/native.ts";
export { writeIssueOf, DocumentDiagnosticError } from "./write-error.ts";
export type { WriteIssue, WriteIssueCode } from "./write-error.ts";
export { countDocumentCharacters, type CharacterCount } from "./character-count.ts";
export type { EditableDocument, EditableBlock, EditableComplexTableCell } from "./editable.ts";
export { tableCellAtPath } from "./editable.ts";
export type { TableCellBlock, ComplexTableInput, ComplexTableCellInput } from "./table.ts";
export { tableCellBlocksText } from "./table.ts";
export type { InlineContent, ReferenceRole } from "./inline.ts";
export type { CitationContent, CitationRole, CitationReport } from "./citation.ts";
export { bibliographyError, citationContentError, citationText } from "./citation.ts";
export type { AdmonitionVariant } from "./myst/admonition.ts";
export { ADMONITION_VARIANTS, isAdmonitionVariant } from "./myst/admonition.ts";
/** Shared semantic-write cleanup for paragraph indentation and blank-line tails. */
export { paragraphInlineContent, paragraphLeadingSpaceLength } from "./inline.ts";
/** Paragraph offset length of inline content, as used by split and hard break offsets. */
export { inlineContentLength, inlineContentText, sameInlineContent } from "./inline.ts";
export { literalSearchPattern } from "./inline.ts";
export { groupInlineLeaves, orderInlineMarks, type InlineMark, type InlineLeaf } from "./inline-group.ts";
export type { ReplaceAllTextOptions } from "./replace-text.ts";
export type { FigureContent } from "./figure.ts";
export { LIST_STYLES } from "./list.ts";
export type { ListContent, ListItemContent, ListStyle, ListDelimiter } from "./list.ts";
export type { CodeBlockContent } from "./code.ts";
export type { BlockConversion, TableCellInput } from "./operations.ts";
export type { UnresolvedReference } from "./references.ts";
export { figureContentError } from "./figure.ts";
export { labelError, labelKey, targetLabelError } from "./label.ts";
export { fragmentTargetLookup, planLabelRename, type LabelRenameBlock, type LabelRenameReference } from "./myst/label-rename-plan.ts";
export { assertPastedLabelsAvailable } from "./myst/label.ts";
export { planEndnoteLifecycle } from "./numbering.ts";
export type { FootnoteDefinition } from "./operations.ts";
export { planFootnotePaste, footnoteDefinitionsMarkdown, endnoteRemovalEmptiesParagraph } from "./operations.ts";
export { sectionBoundaries, sectionMarker, sectionRange, type SectionMarker } from "./section.ts";
export { planNumberingChange, blockTargets, NUMBERED_KINDS, targetNumbers, numberingReport, type NumberingDiagnostic, type NumberedKind, type NumberedTargets } from "./numbering.ts";
export { endnoteOrder, footnoteNumbers, nextFootnoteLabel, type EndnoteNumbering, orphanedEndnotes, headingNumbers, sectionReferenceText, defaultHeadingNumbering, type EndnoteBlock, type HeadingNumbering } from "./numbering.ts";
export { firstReferenceNumbers } from "./numbering.ts";
export { DOCUMENT_STATUSES, type DocumentStatus } from "./status.ts";
export const updateDocumentStatus = fence(updateDocumentStatusTree);
export const updateDocumentTitle = fence(updateDocumentTitleTree);
export const updateEndnoteNumbering = fence(updateEndnoteNumberingTree);
export const updateHeadingNumbering = fence(updateHeadingNumberingTree);
export const updateReferenceTemplates = fence(updateReferenceTemplatesTree);
export { referenceNumberText, captionNumberText, referenceTemplatesError, DEFAULT_REFERENCE_TEMPLATES, type ReferenceTemplates, type ReferenceTemplateUpdate } from "./numbering.ts";

type Opaque<T> = T extends MystDocument ? Document
  : T extends { document: MystDocument } ? Omit<T, "document"> & { document: Document }
  : T;
type Fenced<F> = F extends (...args: infer A) => infer R
  ? (...args: { [K in keyof A]: Opaque<A[K]> }) => Opaque<R>
  : never;

/** Type-only boundary: a Document is the internal tree, seen opaquely. */
function fence<F>(implementation: F): Fenced<F> {
  return implementation as unknown as Fenced<F>;
}

export const parse = fence(parseTree);
export const parseWithCanonicalMarkdown = fence(parseNativeSnapshot);
export const createDocument = fence(createNativeDocument);
export const serialize = fence(serializeTree);
/** Canonical bytes and the parsed document that passed their readback check. */
export const serializeWithReadback = fence(serializeTreeWithReadback);
/** Why canonical write (serialize) would refuse the document, or undefined when it is writable. */
export const canonicalWriteError = fence(canonicalWriteErrorTree);
/** Same canonical verdict with actionable, snapshot-relative location information. */
export const canonicalWriteIssue = fence(canonicalWriteIssueTree);
export const getEditableDocument = fence(editableTree);
export const inspectDocument = fence(inspectTree);
export const validateStructure = fence(validateTree);
/** Whether a parsed snapshot's footnote definitions are already where canonical write puts them;
 * when false, its first canonical write moves them after the body. */
export const endnotesInPlace = fence(endnotesInPlaceTree);
/** Top-level insertion index at the end of the body, before endnote definitions. */
export const bodyEndIndex = fence(bodyEndIndexTree);
/** Unresolved references and unescaped literal syntax from parsed
 * source text; reported, never a write rule. Operation-created text is literal. */
export const unresolvedReferences = fence(unresolvedReferencesTree);
export const citationReport = fence(citationReportTree);
export const updateBibliography = fence(updateBibliographyTree);
export const insertCitation = fence(operations.insertCitation);
export const updateCitation = fence(operations.updateCitation);
export const removeCitation = fence(operations.removeCitation);

export const insertHardBreak = fence(operations.insertHardBreak);
export const splitParagraph = fence(operations.splitParagraph);
export const mergeParagraphWithPrevious = fence(operations.mergeParagraphWithPrevious);
export const replaceText = fence(operations.replaceText);
export const replaceAllText = fence(replaceAllTextTree);
export const moveBlock = fence(operations.moveBlock);
export const reorderBlocks = fence(operations.reorderBlocks);
export const moveSection = fence(operations.moveSection);
export const removeSection = fence(operations.removeSection);
export const reconcileEndnotes = fence(operations.reconcileEndnotes);
export const placeEndnotes = fence(operations.placeEndnotes);
export const removeFootnote = fence(operations.removeFootnote);
export const insertParagraph = fence(operations.insertParagraph);
export const insertHeading = fence(operations.insertHeading);
export const insertAdmonition = fence(operations.insertAdmonition);
export const insertEquation = fence(operations.insertEquation);
export const insertFigure = fence(operations.insertFigure);
export const insertTable = fence(operations.insertTable);
export const insertTableRow = fence(operations.insertTableRow);
export const insertTableColumn = fence(operations.insertTableColumn);
export const removeTableRow = fence(operations.removeTableRow);
export const removeTableColumn = fence(operations.removeTableColumn);
export const moveTableRow = fence(operations.moveTableRow);
export const moveTableColumn = fence(operations.moveTableColumn);
export const updateTableColumnAlignment = fence(operations.updateTableColumnAlignment);
export const insertList = fence(operations.insertList);
export const updateList = fence(operations.updateList);
export const updateListItemChecked = fence(operations.updateListItemChecked);
export const insertCodeBlock = fence(operations.insertCodeBlock);
export const updateCodeBlock = fence(operations.updateCodeBlock);
export const removeBlock = fence(operations.removeBlock);
export const updateNodeTextAtPath = fence(operations.updateNodeTextAtPath);
export const updateHeadingLevel = fence(operations.updateHeadingLevel);
export const convertBlock = fence(operations.convertBlock);
export const updateHeadingInlineContent = fence(operations.updateHeadingInlineContent);
export const updateEquationLatex = fence(operations.updateEquationLatex);
export const updateNumberingMode = fence(operations.updateNumberingMode);
export const updateEnumeration = fence(operations.updateEnumeration);
export const updateEnumerator = fence(operations.updateEnumerator);
export const updateFigure = fence(operations.updateFigure);
export const updateMediaReferences = fence(operations.updateMediaReferences);
export const rebaseDocumentReferences = fence(operations.rebaseDocumentReferences);
export const hasNoLocalMarkdownReferences = operations.hasNoLocalMarkdownReferences;
export const rewriteDocumentLinks = fence(operations.rewriteDocumentLinks);
export const updateTableCell = fence(operations.updateTableCell);
export const tryUpdateTableCells = fence(operations.tryUpdateTableCells);
export const updateTableCellBlocks = fence(operations.updateTableCellBlocks);
export const updateTableCaption = fence(operations.updateTableCaption);
export const insertTableNote = fence(operations.insertTableNote);
export const updateTableNote = fence(operations.updateTableNote);
export const removeTableNote = fence(operations.removeTableNote);
export const moveTableNote = fence(operations.moveTableNote);
export const updateParagraphInlineContent = fence(operations.updateParagraphInlineContent);
export const updateParagraphsInlineContent = fence(operations.updateParagraphsInlineContent);
export const updateAdmonitionInlineContent = fence(operations.updateAdmonitionInlineContent);
export const updateAdmonitionVariant = fence(operations.updateAdmonitionVariant);
export const insertQuote = fence(operations.insertQuote);
export const updateQuoteInlineContent = fence(operations.updateQuoteInlineContent);
export const insertDivider = fence(operations.insertDivider);
export const insertHtmlComment = fence(operations.insertHtmlComment);
export const insertFootnote = fence(operations.insertFootnote);
export const insertFootnoteDefinition = fence(operations.insertFootnoteDefinition);
export const updateFootnoteDefinition = fence(operations.updateFootnoteDefinition);
export const updateLabel = fence(operations.updateLabel);
export const insertTarget = fence(operations.insertTarget);
export const validateFigure = operations.validateFigure;
export { evaluateBibliography, BIBLIOGRAPHY_LIMITS } from "./bibliography.ts";
export type { BibliographySource, BibliographyDiagnostic, BibliographyPart, BibliographyReference, BibliographyEntry, BibliographyEvaluation } from "./bibliography.ts";

export type { TemplateMetadata } from "./myst/template.ts";
export const getTemplateMetadata = fence(templates.getTemplateMetadata);
export const updateTemplateMetadata = fence(templates.updateTemplateMetadata);
export const createDocumentFromTemplate = fence(templates.createDocumentFromTemplate);

export type { DocumentComparison, BlockChange } from "./compare.ts";
export const compareDocuments = fence(compareTrees);

export { serializeChange, serializeChangeWithReadback, machineNodes, snapshotSection } from "./document-output.ts";

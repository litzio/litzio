import { figureCaptionContent } from "@litzio/core/figure";
import {
  updateDocumentStatus,
  endnotesInPlace,
  citationReport,
  getEditableDocument,
  tableCellAtPath,
  inspectDocument,
  isAdmonitionVariant,
  inlineContentLength,
  paragraphLeadingSpaceLength,
  inlineContentText,
  insertAdmonition,
  insertHeading,
  insertEquation,
  insertFigure,
  insertTable,
  insertTarget,
  insertTableColumn,
  insertTableRow,
  moveTableColumn,
  moveTableRow,
  removeTableColumn,
  removeTableRow,
  updateTableColumnAlignment,
  insertList,
  insertCodeBlock,
  insertParagraph,
  parseWithCanonicalMarkdown,
  removeBlock,
  reconcileEndnotes,
  serializeWithReadback,
  splitParagraph,
  mergeParagraphWithPrevious,
  moveBlock,
  reorderBlocks,
  updateHeadingLevel,
  updateHeadingInlineContent,
  updateEquationLatex,
  updateAdmonitionInlineContent,
  updateAdmonitionVariant,
  insertQuote,
  updateQuoteInlineContent,
  insertFootnoteDefinition,
  updateFootnoteDefinition,
  insertDivider,
  insertHtmlComment,
  updateFigure,
  updateLabel,
  updateEnumerator,
  updateEnumeration,
  updateList,
  updateCodeBlock,
  updateTableCell,
  tryUpdateTableCells,
  updateTableCellBlocks,
  updateTableCaption,
  insertTableNote,
  updateTableNote,
  removeTableNote,
  sameInlineContent,
  updateDocumentTitle,
  updateHeadingNumbering,
  updateEndnoteNumbering,
  updateReferenceTemplates,
  updateBibliography,
  updateParagraphInlineContent,
  updateParagraphsInlineContent,
  validateFigure,
  validateStructure,
  type Document as CoreDocument,
  type EditableBlock,
  type EditableDocument,
  type FigureContent,
  type InlineContent,
  type NodePath,
  writeIssueOf,
} from "@litzio/core";
import type {
  OrderItem,
  SupportedEdits,
  TableCellEdit,
} from "../shared/document-protocol.ts";
import { SaveContentError } from "../shared/save-error.ts";
export { SaveContentError } from "../shared/save-error.ts";

/**
 * SupportedEdits → Core operations: replay an editing session's declarative edits on its
 * opening snapshot. Pure functions over Markdown source; no HTTP, filesystem or revision
 * handling (document-api.ts owns those).
 */

function editAt<T>(target: OrderItem, apply: () => T, cell?: SaveContentError["cell"]): T {
  try { return apply(); }
  catch (error) {
    if (error instanceof SaveContentError && error.target) throw error;
    const issue = writeIssueOf(error);
    throw new SaveContentError(issue.reason, target, { cause: error, cell,
      line: error instanceof SaveContentError ? error.line : issue.line,
      action: error instanceof SaveContentError ? error.action : issue.action });
  }
}

type ReplaySnapshot = Readonly<{ original: CoreDocument; editable: EditableDocument; normalizationSource?: string }>;

/** Both replays read this snapshot. Core operations return separate documents. */
export function prepareReplay(source: string): ReplaySnapshot {
  const { document: original, canonicalMarkdown } = parseWithCanonicalMarkdown(source);
  return { original, editable: getEditableDocument(original),
    ...(source !== canonicalMarkdown ? { normalizationSource: canonicalMarkdown } : {}) };
}

/** The read model, canonical writeability and endnote placement of one parsed snapshot. */
export function readModel(source: string | ReplaySnapshot): { document: EditableDocument; endnotesInPlace: boolean; normalizationPending: boolean; bibliography: { declarations: string[] } } {
  const { original, editable, normalizationSource } = typeof source === "string" ? prepareReplay(source) : source;
  return { document: editable, endnotesInPlace: endnotesInPlace(original), normalizationPending: normalizationSource !== undefined, bibliography: { declarations: citationReport(original).bibliography } };
}

export function saveEdits(
  source: string,
  edits: SupportedEdits,
  shareParagraphClone = true,
): { markdown: string } {
  return { markdown: replayEdits(prepareReplay(source), edits, shareParagraphClone).markdown };
}

export function replayEdits(
  { original, editable }: ReplaySnapshot,
  edits: SupportedEdits,
  shareParagraphClone = true,
): { markdown: string; document: CoreDocument } {
  let document = original;
  /** Check each edit's opening snapshot path just before it is applied. */
  function* checkedBlockEdits<E extends { path: NodePath }, K extends EditableBlock["block"]>(
    list: E[] | undefined,
    kind: K,
    rule: { name: string; denied?: string; editable?: true; topLevel?: true },
  ) {
    for (const edit of list ?? []) {
      const target = { path: [edit.path[0]], part: 0 };
      const block = editAt(target, () => {
        assertPath(edit.path, rule.name);
        const block = blockAt(editable, edit.path);
        if ((rule.topLevel && edit.path.length !== 1) || block?.block !== kind ||
            (rule.editable && !(block as { editable?: boolean }).editable)) {
          throw new Error(`${rule.denied ?? `${rule.name} edit`} is not allowed at [${edit.path.join(",")}]`);
        }
        return block as Extract<EditableBlock, { block: K }>;
      });
      yield { target, edit, block };
    }
  }
  const replayBlockEdits = <E extends { path: NodePath }, K extends EditableBlock["block"]>(
    list: E[] | undefined,
    kind: K,
    rule: { name: string; denied?: string; editable?: true; topLevel?: true },
    apply: (current: CoreDocument, edit: E, block: Extract<EditableBlock, { block: K }>) => CoreDocument,
  ) => {
    for (const { target, edit, block } of checkedBlockEdits(list, kind, rule)) {
      document = editAt(target, () => apply(document, edit, block));
    }
  };
  replayBlockEdits(edits.headings, "heading", { name: "heading", editable: true },
    (current, edit) => updateHeadingInlineContent(current, edit.path, edit.content));
  replayBlockEdits(edits.headingLevels, "heading", { name: "heading", denied: "heading level change", editable: true }, (current, edit, block) => {
    if (edit.from !== block.level) throw new Error(`heading level does not match at [${edit.path.join(",")}]`);
    return updateHeadingLevel(current, edit.path, edit.from, edit.to);
  });
  function* checkedParagraphs() {
    for (const { target, edit } of checkedBlockEdits(edits.paragraphs, "paragraph", { name: "paragraph", editable: true })) {
      editAt(target, () => {
        if (inlineText(edit.content).length === 0) {
          throw new SaveContentError("empty paragraph cannot be saved", undefined, { code: "empty-content", action: "Enter text or delete this block." });
        }
      });
      yield { path: edit.path, content: edit.content, target };
    }
  }
  if (shareParagraphClone) {
    document = updateParagraphsInlineContent(document, checkedParagraphs(), (error, path) =>
      editAt({ path: [path[0]], part: 0 }, () => { throw error; }));
  } else {
    for (const { target, path, content } of checkedParagraphs()) {
      document = editAt(target, () => updateParagraphInlineContent(document, path, content));
    }
  }
  replayBlockEdits(edits.admonitions, "admonition", { name: "admonition", editable: true }, (current, { path, variant, content }) => {
    if (variant !== undefined) current = updateAdmonitionVariant(current, path, variant);
    if (content !== undefined) current = updateAdmonitionInlineContent(current, path, content);
    return current;
  });
  replayBlockEdits(edits.quotes, "quote", { name: "quote", editable: true },
    (current, edit) => updateQuoteInlineContent(current, edit.path, edit.content));
  replayBlockEdits(edits.footnotes, "footnote", { name: "footnote", editable: true },
    (current, edit) => updateFootnoteDefinition(current, edit.path, edit.content));
  replayBlockEdits(edits.lists, "list", { name: "list", topLevel: true },
    (current, edit) => updateList(current, edit.path, edit.list));
  replayBlockEdits(edits.codes, "code", { name: "code block", topLevel: true },
    (current, edit) => updateCodeBlock(current, edit.path, edit.code));
  replayBlockEdits(edits.equations, "equation", { name: "equation" },
    (current, edit) => updateEquationLatex(current, edit.path, edit.from, edit.to));
  replayBlockEdits(edits.figures, "figure", { name: "figure", editable: true }, (current, figure, block) => {
    if (figure.from?.imageUrl !== block.imageUrl || figure.from.imageAlt !== block.imageAlt ||
        figure.from.mermaidSource !== block.mermaidSource ||
        JSON.stringify(figureCaptionContent(figure.from.caption)) !== JSON.stringify(block.caption.content)) {
      throw new Error(`figure does not match at [${figure.path.join(",")}]`);
    }
    return updateFigure(current, figure.path, figureContent(figure.to));
  });
  function checkCell(edit: TableCellEdit) {
    assertPath(edit.path, "table cell");
    // A complex table's cell path names the column where the cell starts (ADR-0024).
    const cell = tableCellAtPath(blockAt(editable, [edit.path[0]]), edit.path);
    if (!cell?.editable) {
      throw new Error(`table cell edit is not allowed at [${edit.path.join(",")}]`);
    }
  }
  function applyCell(edit: TableCellEdit) {
    const target = { path: edit.path, part: 0 };
    editAt(target, () => {
      checkCell(edit);
      if ("blocks" in edit) {
        if (!Array.isArray(edit.blocks)) throw new Error(`table cell blocks must be an array at [${edit.path.join(",")}]`);
        document = editAt(target, () => updateTableCellBlocks(document, edit.path, edit.blocks));
        return;
      }
      if (!Array.isArray(edit.content)) {
        throw new Error(`table cell content must be InlineContent at [${edit.path.join(",")}]`);
      }
      document = editAt(target, () => updateTableCell(document, edit.path, edit.content));
    });
  }
  const cells = edits.cells ?? [];
  for (let start = 0; start < cells.length;) {
    const table = cells[start]?.path?.[0];
    let end = start + 1;
    while (table !== undefined && end < cells.length && cells[end]?.path?.[0] === table) end++;
    if (end - start > 1) {
      try {
        const group = cells.slice(start, end);
        if (group.every((edit): edit is Extract<TableCellEdit, { content: InlineContent[] }> =>
          !("blocks" in edit) && Array.isArray(edit.content))) {
          for (const edit of group) checkCell(edit);
          const next = tryUpdateTableCells(document, group);
          if (next) {
            document = next;
            start = end;
            continue;
          }
        }
      } catch { /* Report the first refusal in the original order below. */ }
    }
    for (; start < end; start++) applyCell(cells[start]);
  }
  // Snapshot cells are edited above at their snapshot paths. Core then removes the absent rows and
  // columns, moves the kept ones into their new order, adds rows and columns in new-grid order,
  // aligns the columns and fills the added cells.
  for (const edit of edits.tables ?? []) {
    const target = { path: [edit.path[0]], part: 0 };
    editAt(target, () => {
      assertPath(edit.path, "table");
      const block = blockAt(editable, edit.path);
      const width = block?.block === "table" ? block.rows[0]?.cells.length ?? 0 : 0;
      // Rows and columns move whole only in a rectangular grid; Core refuses the others too.
      if (edit.path.length !== 1 || block?.block !== "table" || block.grid === "complex" || edit.rows[0] !== 0 ||
          !isTableAxis(edit.rows, block.rows.length) || !isTableAxis(edit.columns, width) || !Array.isArray(edit.cells) ||
          (edit.align !== undefined && (!Array.isArray(edit.align) || edit.align.length !== edit.columns.length ||
            edit.align.some(align => align !== null && !["left", "center", "right"].includes(align))))) {
        throw new Error(`table edit is not allowed at [${edit.path.join(",")}]`);
      }
      const reshape = (axis: (number | null)[], count: number, remove: typeof removeTableRow, move: typeof moveTableRow) => {
        for (let index = count - 1; index >= 0; index--) {
          if (!axis.includes(index)) document = editAt(target, () => remove(document, edit.path, index));
        }
        const order = [...Array(count).keys()].filter(index => axis.includes(index));
        axis.filter(index => index !== null).forEach((index, to) => {
          const from = order.indexOf(index);
          if (from === to) return;
          document = editAt(target, () => move(document, edit.path, from, to));
          order.splice(to, 0, ...order.splice(from, 1));
        });
      };
      reshape(edit.rows, block.rows.length, removeTableRow, moveTableRow);
      reshape(edit.columns, width, removeTableColumn, moveTableColumn);
      for (const [row, from] of edit.rows.entries()) if (from === null) document = insertTableRow(document, edit.path, row);
      for (const [column, from] of edit.columns.entries()) if (from === null) document = insertTableColumn(document, edit.path, column);
      for (const [column, align] of (edit.align ?? []).entries()) {
        document = editAt(target, () => updateTableColumnAlignment(document, edit.path, column, align));
      }
      const added = (cell: typeof edit.cells[number]) => edit.rows[cell.row] === null || edit.columns[cell.column] === null;
      const next = edit.cells.length > 1 && edit.cells.every(cell => cell && added(cell))
        ? tryUpdateTableCells(document, edit.cells.map(cell => ({ path: [edit.path[0], cell.row, cell.column], content: cell.content })))
        : undefined;
      if (next) {
        document = next;
        return;
      }
      for (const cell of edit.cells) {
        if (!added(cell)) {
          throw new Error(`table cell [${cell.row},${cell.column}] was not added`);
        }
        document = editAt(target, () => updateTableCell(document, [edit.path[0], cell.row, cell.column], cell.content), { row: cell.row, column: cell.column });
      }
    });
  }
  for (const edit of edits.tableCaptions ?? []) {
    const target = { path: edit.path, part: 0 };
    editAt(target, () => {
      assertPath(edit.path, "table caption");
      if (edit.path.length !== 1 || blockAt(editable, edit.path)?.block !== "table" || !Array.isArray(edit.content)) {
        throw new Error("table caption edit is not allowed");
      }
      document = editAt(target, () => updateTableCaption(document, edit.path, edit.content));
    });
  }
  for (const edit of edits.tableNotes ?? []) {
    const target = { path: edit.path, part: 0 };
    editAt(target, () => {
      assertPath(edit.path, "table notes");
      const table = blockAt(editable, edit.path);
      if (edit.path.length !== 1 || table?.block !== "table" || !Array.isArray(edit.notes) || !edit.notes.every(Array.isArray)) {
        throw new Error("table notes edit is not allowed");
      }
      const before = table.notes ?? [];
      for (let index = before.length - 1; index >= edit.notes.length; index--) {
        document = removeTableNote(document, edit.path, index);
      }
      for (const [index, content] of edit.notes.entries()) {
        if (index >= before.length) document = insertTableNote(document, edit.path, index, content);
        else if (!sameInlineContent(content, before[index])) document = updateTableNote(document, edit.path, index, content);
      }
    });
  }
  for (const edit of edits.enumerators ?? []) {
    const target = { path: edit.path, part: 0 };
    editAt(target, () => {
      assertPath(edit.path, "fixed number");
      const block = blockAt(editable, edit.path);
      if (edit.path.length !== 1 || !(block?.block === "equation" || block?.block === "table" || block?.block === "figure") ||
          edit.from !== (block.enumerator ?? "") || typeof edit.to !== "string") {
        throw new Error("fixed number does not match its target");
      }
      document = updateEnumerator(document, edit.path, edit.to);
    });
  }
  const labels = edits.labels ?? [];
  for (const edit of labels) {
    assertPath(edit.path, "label");
    const block = blockAt(editable, edit.path);
    if (edit.path.length !== 1 || !(block?.block === "equation" || block?.block === "table" || block?.block === "target" || (block?.block === "figure" && block.editable))) {
      throw new Error(`label edit is not allowed at [${edit.path.join(",")}]`);
    }
    if (edit.from !== (block.label ?? "") || typeof edit.to !== "string") {
      throw new Error(`label does not match at [${edit.path.join(",")}]`);
    }
  }
  // Reference changes are already final inline content in this payload (including manual
  // retargeting after a rename). Do not rewrite them again during label replay.
  // Clear the changed labels first, so labels can move between blocks in one save.
  // A section label target is its label and is only renamed.
  for (const edit of labels) {
    if (blockAt(editable, edit.path)?.block === "target") continue;
    const target = { path: edit.path, part: 0 };
    document = editAt(target, () => updateLabel(document, edit.path, ""));
  }
  for (const edit of labels) if (edit.to.length > 0) {
    const target = { path: edit.path, part: 0 };
    document = editAt(target, () => updateLabel(document, edit.path, edit.to));
  }
  const splits = edits.splits ?? [];
  const merges = edits.merges ?? [];
  if (splits.some(split => !Array.isArray(split.parts) || split.parts.length < 2) ||
      merges.some(merge => !Array.isArray(merge.paths) || merge.paths.length < 2)) {
    throw new Error("invalid paragraph split or merge");
  }
  const groups = [
    ...splits.map(split => ({ paths: [split.path], parts: split.parts })),
    ...merges,
  ];
  const seen = new Set<number>();
  for (const group of groups) {
    if (!Array.isArray(group.parts) || group.parts.length === 0) throw new Error("invalid paragraph parts");
    for (const [index, path] of group.paths.entries()) {
      assertPath(path, "paragraph");
      const block = blockAt(editable, path);
      if (path.length !== 1 || block?.block !== "paragraph" || !block.editable || seen.has(path[0]) ||
          (!edits.order && index > 0 && path[0] !== group.paths[index - 1][0] + 1) ||
          (edits.paragraphs ?? []).some(edit => edit.path.join(",") === path.join(","))) {
        throw new Error("invalid paragraph split or merge");
      }
      seen.add(path[0]);
    }
  }
  const inserts = edits.inserts ?? [];
  const deletes = edits.deletes ?? [];
  const edited = new Set([
    ...(edits.headings ?? []).map(edit => edit.path),
    ...(edits.headingLevels ?? []).map(edit => edit.path),
    ...(edits.paragraphs ?? []).map(edit => edit.path),
    ...(edits.equations ?? []).map(edit => edit.path),
    ...(edits.figures ?? []).map(edit => edit.path),
    ...(edits.admonitions ?? []).map(edit => edit.path),
    ...(edits.quotes ?? []).map(edit => edit.path),
    ...(edits.footnotes ?? []).map(edit => edit.path),
    ...(edits.lists ?? []).map(edit => edit.path),
    ...(edits.codes ?? []).map(edit => edit.path),
    ...(edits.tables ?? []).map(edit => edit.path),
    ...(edits.tableCaptions ?? []).map(edit => edit.path),
    ...(edits.tableNotes ?? []).map(edit => edit.path),
    ...labels.map(edit => edit.path),
    ...(edits.enumerators ?? []).map(edit => edit.path),
    ...groups.flatMap(group => group.paths),
  ].map(path => path.join(",")));
  const deleted = new Set<string>();
  for (const path of deletes) {
    assertPath(path, "delete");
    if (path.length !== 1 || !blockAt(editable, path) || edited.has(path.join(",")) || deleted.has(path.join(","))) {
      throw new Error("invalid block deletion");
    }
    deleted.add(path.join(","));
  }
  for (const [insertIndex, insert] of inserts.entries()) {
    editAt({ insert: insertIndex }, () => {
      if ((insert.block === "equation" || insert.block === "figure") &&
          insert.label !== undefined && typeof insert.label !== "string") {
        throw new Error("inserted label must be a string");
      }
      if (insert.block === "paragraph") {
        if (!Array.isArray(insert.content) || inlineText(insert.content).length === 0) {
          throw new SaveContentError("empty paragraph cannot be saved", undefined, { code: "empty-content", action: "Enter text or delete this block." });
        }
        return;
      }
      if (insert.block === "admonition") {
        if (!isAdmonitionVariant(insert.variant)) throw new Error("inserted admonition must be of a standard MyST kind");
        return;
      }
      if (insert.block === "equation") {
        return;
      }
      if (insert.block === "figure") {
        figureContent(insert);
        return;
      }
      if (insert.block === "table") {
        // Core validates table structure, including tables with entirely empty cells.
        return;
      }
      if (insert.block === "quote") {
        return;
      }
      // Core validates the label and the content when it inserts the definition.
      if (insert.block === "footnote") return;
      // Core validates list and code block content and target labels itself when it inserts them.
      if (insert.block === "list" || insert.block === "code" || insert.block === "divider" || insert.block === "target" || insert.block === "htmlComment") return;
      if (insert.block !== "heading" || !Number.isInteger(insert.level) || insert.level < 1 || insert.level > 6) {
        throw new Error("invalid heading insertion");
      }
      if (!Array.isArray(insert.content) || inlineText(insert.content).length === 0) {
        throw new SaveContentError("empty heading cannot be saved", undefined, { code: "empty-content", action: "Enter text or delete this block." });
      }
    });
  }
  if ((inserts.length > 0 || deletes.length > 0) && edits.order === undefined) {
    throw new Error("block insertion or deletion requires a block order");
  }
  // Locators address this save's source snapshot, then each split result.
  // Core alone performs every persistent move, merge, content update and split.
  const locators: Locator[] = inspectDocument(document).map(block => ({ path: [block.index], part: 0 }));
  const bodyPaths = new Set(editable.blocks.map(block => block.path.join(",")));
  const metadata = locators.filter(item => "path" in item && !bodyPaths.has(item.path.join(",")));
  const move = (from: number, to: number) => {
    document = moveBlock(document, from, to);
    locators.splice(to, 0, locators.splice(from, 1)[0]);
  };
  for (const group of [...groups].sort((a, b) => b.paths[0][0] - a.paths[0][0])) {
    const target = { path: group.paths[0], part: 0 };
    // Reordered neighbors may originate at non-adjacent snapshot paths.
    for (let index = 1; index < group.paths.length; index++) {
      const from = locators.findIndex(item => locatorKey(item) === locatorKey({path: group.paths[index], part: 0}));
      let previous = locators.findIndex(item => locatorKey(item) === locatorKey({path: group.paths[index - 1], part: 0}));
      if (from < previous) previous--;
      move(from, previous + 1);
    }
    const start = locators.findIndex(item => locatorKey(item) === locatorKey({path: group.paths[0], part: 0}));
    for (let index = group.paths.length - 1; index > 0; index--) {
      document = editAt(target, () => mergeParagraphWithPrevious(document, [start + index]));
    }
    document = editAt(target, () => updateParagraphInlineContent(document, [start], group.parts.flat()));
    // Split offsets use Core's paragraph offset definition (inline math counts as one).
    const lengths = group.parts.map(part => inlineContentLength(part));
    let offset = lengths.reduce((sum, length) => sum + length, 0) - paragraphLeadingSpaceLength(group.parts.flat());
    for (let index = lengths.length - 1; index > 0; index--) {
      offset -= lengths[index];
      const splitTarget = { path: group.paths[0], part: lengths[index] === 0 ? index : offset === 0 ? 0 : index - 1 };
      document = editAt(splitTarget, () => splitParagraph(document, [start], offset));
    }
    locators.splice(start, group.paths.length, ...group.parts.map((_, part) => ({path: group.paths[0], part})));
  }
  for (const path of deletes) {
    const index = locators.findIndex(item => locatorKey(item) === locatorKey({path, part: 0}));
    document = removeBlock(document, index);
    locators.splice(index, 1);
  }
  // Create heading destinations before their targets, including newly inserted headings.
  const insertionOrder = [...inserts.entries()];
  if (edits.order) insertionOrder.sort((a, b) => Number(a[1].block === "target") - Number(b[1].block === "target"));
  for (const [insert, item] of insertionOrder) {
    const target = { insert };
    // Other new blocks start at the end; the requested order places them.
    let index = locators.length;
    if (item.block === "target" && edits.order) {
      const position = edits.order.findIndex(entry => "insert" in entry && entry.insert === insert);
      const following = position >= 0 ? edits.order[position + 1] : undefined;
      const destination = following ? locators.findIndex(entry => locatorKey(entry) === locatorKey(following)) : -1;
      // Core must see the actual following heading to allow its own implicit ID.
      if (destination >= 0) index = destination;
    }
    if (item.block === "paragraph") {
      document = editAt(target, () => insertParagraph(document, index, item.content));
    } else if (item.block === "heading") {
      document = editAt(target, () => insertHeading(document, index, item.level, item.content));
    } else if (item.block === "admonition") {
      document = editAt(target, () => insertAdmonition(document, index, item.variant, item.content));
    } else if (item.block === "quote") {
      document = editAt(target, () => insertQuote(document, index, item.content));
    } else if (item.block === "footnote") {
      document = editAt(target, () => insertFootnoteDefinition(document, index, item.label, item.content));
    } else if (item.block === "divider") {
      document = editAt(target, () => insertDivider(document, index));
    } else if (item.block === "htmlComment") {
      document = editAt(target, () => insertHtmlComment(document, index, item.source));
    } else if (item.block === "equation") {
      document = editAt(target, () => insertEquation(document, index, item.latex));
    } else if (item.block === "table") {
      document = editAt(target, () => item.grid === "complex"
        ? insertTable(document, index, { grid: "complex", headerRows: item.headerRows, rows: item.rows }, undefined, item.notes)
        : insertTable(document, index, item.rows, item.align, item.notes));
      if (item.caption) document = editAt(target, () => updateTableCaption(document, [index], item.caption!));
    } else if (item.block === "list") {
      document = editAt(target, () => insertList(document, index, item.list));
    } else if (item.block === "code") {
      document = editAt(target, () => insertCodeBlock(document, index, item));
    } else if (item.block === "target") {
      document = editAt(target, () => insertTarget(document, index, typeof item.label === "string" ? item.label : ""));
    } else {
      document = editAt(target, () => insertFigure(document, index, figureContent(item)));
    }
    if ((item.block === "equation" || item.block === "figure" || item.block === "table") && item.label) {
      const label = item.label;
      document = editAt(target, () => updateLabel(document, [index], label));
    }
    if ((item.block === "figure" || item.block === "table") && item.enumerated !== undefined) {
      document = editAt(target, () => updateEnumeration(document, [index], item.enumerated!));
    }
    if ((item.block === "equation" || item.block === "figure" || item.block === "table") && item.enumerator !== undefined) {
      const enumerator = item.enumerator;
      document = editAt(target, () => updateEnumerator(document, [index], enumerator));
    }
    locators.splice(index, 0, { insert });
  }
  if (edits.order !== undefined) {
    if (!Array.isArray(edits.order) || edits.order.length + metadata.length !== locators.length) throw new Error("invalid block order");
    const order = [...metadata, ...edits.order];
    const expected = new Set(locators.map(locatorKey));
    for (const item of order) {
      if ("insert" in item) {
        if (!Number.isInteger(item.insert) || !expected.delete(locatorKey(item))) throw new Error("invalid block order");
        continue;
      }
      assertPath(item.path, "order");
      if (item.path.length !== 1 || !Number.isInteger(item.part) || !expected.delete(locatorKey(item))) throw new Error("invalid block order");
    }
    // One Core reorder: its block-boundary check runs once on the final order, not per block.
    const positions = new Map(locators.map((locator, index) => [locatorKey(locator), index]));
    const permutation = order.map(item => positions.get(locatorKey(item))!);
    document = reorderBlocks(document, permutation);
    locators.splice(0, locators.length, ...permutation.map(index => locators[index]));
  }
  if (edits.title !== undefined) document = updateDocumentTitle(document, edits.title);
  if (edits.headingNumbering !== undefined) document = updateHeadingNumbering(document, edits.headingNumbering);
  if (edits.endnoteNumbering !== undefined) document = updateEndnoteNumbering(document, edits.endnoteNumbering);
  if (edits.status !== undefined) document = updateDocumentStatus(document, edits.status);
  if (edits.referenceTemplates !== undefined) document = updateReferenceTemplates(document, edits.referenceTemplates);
  if (edits.bibliography !== undefined && JSON.stringify(edits.bibliography) !== JSON.stringify(citationReport(document).bibliography)) {
    document = updateBibliography(document, edits.bibliography);
  }
  try {
    document = reconcileEndnotes(original, document);
    validateStructure(document);
    return serializeWithReadback(document);
  } catch (error) {
    const issue = writeIssueOf(error);
    const target = issue.path?.length ? locators[issue.path[0]] : undefined;
    throw new SaveContentError(issue.reason, target, { cause: error, phase: "serialize", action: issue.action, line: issue.line });
  }
}

type Locator = OrderItem;

/** Each new row or column is a distinct snapshot index or null (added); at least one remains. */
function isTableAxis(axis: unknown, count: number): axis is (number | null)[] {
  if (!Array.isArray(axis) || axis.length === 0) return false;
  const kept = axis.filter(item => item !== null);
  return new Set(kept).size === kept.length && kept.every(item => Number.isInteger(item) && item >= 0 && item < count);
}

function locatorKey(item: Locator): string {
  return "insert" in item ? `insert:${item.insert}` : `${item.path.join(",")}:${item.part}`;
}

function blockAt(document: EditableDocument, path: NodePath): EditableBlock | undefined {
  return document.blocks.find(
    (block) => block.path.length === path.length && block.path.every((part, index) => part === path[index]),
  );
}

function assertPath(path: NodePath, label: string): void {
  if (!Array.isArray(path) || path.length === 0 || path.some((index) => !Number.isInteger(index) || index < 0)) {
    throw new Error(`${label} path is invalid`);
  }
}

/** Core's persistent Figure validation for Editor Apply, label included (a pending Figure may
 * have only a label); returns the error message, if any. */
export function validateFigureRequest(value: (FigureContent & { label?: string }) | undefined): string | undefined {
  if (value?.label !== undefined && typeof value.label !== "string") throw new Error("figure label must be a string");
  return validateFigure(figureContent(value), value?.label ?? "");
}

/** A complete typed Figure value; omitted properties are not treated as unchanged. */
function figureContent(value: FigureContent | undefined): FigureContent {
  if (typeof value?.imageUrl !== "string" || typeof value.imageAlt !== "string" ||
      (typeof value.caption !== "string" && !Array.isArray(value.caption))) {
    throw new Error("figure image URL and alt text must be strings; caption must be text or InlineContent");
  }
  if (value.mermaidSource !== undefined && typeof value.mermaidSource !== "string") throw new Error("figure Mermaid source must be a string");
  return { imageUrl: value.imageUrl, imageAlt: value.imageAlt, caption: value.caption,
    ...(value.mermaidSource !== undefined ? { mermaidSource: value.mermaidSource } : {}) };
}

function inlineText(content: InlineContent[]): string {
  if (!Array.isArray(content)) return "";
  return inlineContentText(content);
}

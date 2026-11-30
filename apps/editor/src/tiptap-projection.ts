import type { EditableBlock, EditableDocument, InlineContent, ListContent, NodePath } from "@litzio/core";
import { toTiptapContent, type TiptapJSON } from "./tiptap-inline.ts";

/**
 * Core → Tiptap: the editor document a Core read model projects to, and the session-only
 * locators (snapshot paths, new-block paths) both directions share.
 * Pure functions; nothing here collects edits or validates an editor change (tiptap-edits.ts).
 */

// Unsaved top-level paragraphs have no snapshot locator yet. This session-only
// marker stays in the session across saves; a newly opened document gets fresh snapshot paths. It is never persisted.
const NEW_BLOCK_PREFIX = "new:";

const EMPTY_DOCUMENT_BLOCK_PATH = `${NEW_BLOCK_PREFIX}empty`;

export function isNewBlockPath(path: string): boolean {
  return path.startsWith(NEW_BLOCK_PREFIX);
}

export function pathKey(path: NodePath): string {
  return path.join(",");
}

/** The editor document of a Core read model, block for block. Core's order already puts the
 * endnotes after the body (endnotes.ts keeps it while editing). */
export function toTiptapDocument(document: EditableDocument): TiptapJSON {
  return {
    type: "doc",
    ...(document.status !== undefined || document.title !== undefined || document.headingNumbering || document.endnoteNumbering || document.referenceTemplates ? { attrs: {
      ...(document.status !== undefined ? { status: document.status } : {}),
      ...(document.title !== undefined ? { title: document.title } : {}),
      ...(document.headingNumbering ? { headingNumbering: document.headingNumbering } : {}),
      ...(document.endnoteNumbering ? { endnoteNumbering: document.endnoteNumbering } : {}),
      ...(document.referenceTemplates ? { referenceTemplates: document.referenceTemplates } : {}),
    } } : {}),
    content: [
      ...document.blocks.map(toTiptapBlockNode),
      ...(document.blocks.every(block => block.block === "htmlComment")
        ? [{ type: "paragraph", attrs: { sourcePath: EMPTY_DOCUMENT_BLOCK_PATH } }] : []),
    ],
  };
}

function toTiptapBlockNode(block: EditableBlock): TiptapJSON {
  return toTiptapBlock(block);
}

export function toTiptapBlock(block: EditableBlock): TiptapJSON {
  const attrs = { sourcePath: pathKey(block.path),
    ...("enumerated" in block && block.enumerated !== undefined ? { enumerated: block.enumerated } : {}),
    ...("enumerator" in block && block.enumerator !== undefined ? { enumerator: block.enumerator } : {}) };
  switch (block.block) {
    case "heading": return { type: "heading", attrs: { ...attrs, level: block.level }, content: paragraphContent(block.content) };
    case "paragraph": return { type: "paragraph", attrs, content: paragraphContent(block.content) };
    case "admonition": return { type: "admonition", attrs: { ...attrs, variant: block.variant }, content: paragraphContent(block.content) };
    case "quote": return { type: "quote", attrs, content: paragraphContent(block.content) };
    case "footnote": return { type: "footnoteDefinition", attrs: { ...attrs, label: block.label }, content: paragraphContent(block.content) };
    case "divider": return { type: "divider", attrs };
    case "htmlComment": return { type: "htmlComment", attrs: { ...attrs, source: block.source } };
    case "figure": return { type: "figure", attrs: { ...attrs, label: block.label, imageUrl: block.imageUrl, imageAlt: block.imageAlt,
      ...(block.contentKind === "mermaid" ? { mermaidSource: block.mermaidSource } : {}) }, content: paragraphContent(block.caption.content) };
    case "equation": return { type: "equation", attrs: { ...attrs, latex: block.latex, label: block.label } };
    case "code": return { type: "codeBlock", attrs: { ...attrs, language: block.language, ...(block.meta !== undefined ? { meta: block.meta } : {}) }, content: block.code ? [{ type: "text", text: block.code }] : [] };
    case "list": { const node = listNode(block); return { ...node, attrs: { ...node.attrs, ...attrs } }; }
    case "table": return {
      type: "table", attrs: { ...attrs, label: block.label ?? "" },
      content: [{ type: "tableGrid", content: block.grid === "complex"
        // ADR-0024: each row holds the cells that start in it, with their spans and blocks.
        ? block.rows.map((row, rowIndex) => ({ type: "tableRow", content: row.cells.map(cell => ({
          type: "tableCell", attrs: { header: cell.header, ...(cell.align ? { align: cell.align } : {}), [TABLE_CELL_SOURCE_ATTR]: `${rowIndex},${cell.column}`,
            colspan: cell.colspan, rowspan: cell.rowspan },
          content: cell.blocks.map(cellBlock => cellBlock.kind === "paragraph"
            ? { type: "paragraph", content: paragraphContent(cellBlock.content) } : listNode(cellBlock.list)),
        })) }))
        : block.rows.map((row, rowIndex) => ({ type: "tableRow", content: row.cells.map((cell, column) => ({
          type: "tableCell", attrs: { header: cell.header, ...(cell.align ? { align: cell.align } : {}), [TABLE_CELL_SOURCE_ATTR]: `${rowIndex},${column}` },
          content: [{ type: "paragraph", content: paragraphContent(cell.content) }],
        })) })) }, { type: "tableCaption", content: paragraphContent(block.caption ?? []) },
        ...(block.notes?.length ? [{ type: "tableNotes", content: block.notes.map(note => ({
          type: "tableNote", content: paragraphContent(note),
        })) }] : [])],
    };
    case "target": return { type: "labelTarget", attrs: { ...attrs, label: block.label } };
  }
}

function listNode(list: ListContent): TiptapJSON {
  return {
    type: list.ordered ? "orderedList" : list.checklist ? "taskList" : "bulletList",
    attrs: {
      ...(list.ordered ? { start: list.start, style: list.style ?? "decimal", delimiter: list.delimiter ?? "." } : {}),
      ...(list.loose ? { loose: true } : {}),
    },
    content: list.items.map(item => ({
      type: list.checklist ? "taskItem" : "listItem",
      ...(list.checklist ? { attrs: { checked: item.checked === true } } : {}),
      content: [
        { type: "paragraph", content: paragraphContent(item.content) },
        ...(item.list ? [listNode(item.list)] : []),
      ],
    })),
  };
}

export function paragraphContent(content: InlineContent[]): TiptapJSON[] {
  const projected = toTiptapContent(content);
  return projected.content?.[0]?.content ?? [];
}

/** Session-only cell attribute: the cell's `row,column` in the opening snapshot table, empty for a
 * cell added since Open/New. A snapshot locator like `sourcePath`, never persisted (ADR-0003). */
export const TABLE_CELL_SOURCE_ATTR = "sourceCell";

export function sourcePathOf(node: TiptapJSON | undefined): string {
  return String(node?.attrs?.sourcePath ?? "");
}

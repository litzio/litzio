import type { Node as PmNode } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { headingKeys } from "./heading-folding.ts";

// Return the top-level outline index, or the start of the document.
export function findEditedSection(doc: PmNode, section: string | undefined): number | null {
  if (section) {
    for (const [pos, key] of headingKeys(doc)) {
      if (key === section) return doc.resolve(pos).index();
    }
  }
  return null;
}

export type EditedSection = { section: string; sectionNumber?: string };

function sectionAt(doc: PmNode, pos: number, numberAt?: (heading: number) => string | undefined): EditedSection | null {
  let heading = -1;
  doc.forEach((node, offset) => {
    if (offset <= pos && node.type.name === "heading") heading = offset;
  });
  const section = headingKeys(doc).get(heading);
  if (!section) return null;
  const sectionNumber = numberAt?.(heading);
  return sectionNumber ? { section, sectionNumber } : { section };
}

// Carry only a block index with the exact engine snapshot, never a cursor.
export function trackEditedSection(initialBlock?: number) {
  let marker: { pos: number } | undefined;
  function resume(doc: PmNode) {
    if (initialBlock === undefined) return;
    if (Number.isInteger(initialBlock) && initialBlock >= 0 && initialBlock < doc.childCount) {
      marker = { pos: doc.resolve(0).posAtIndex(initialBlock, 0) };
    }
    initialBlock = undefined;
  }
  return {
    snapshot(doc: PmNode) {
      resume(doc);
      if (!marker || !doc.childCount) return undefined;
      // Deleting the final block can leave the changed range at the document end.
      return Math.min(doc.resolve(marker.pos).index(0), doc.childCount - 1);
    },
    observe(tr: Transaction, appended: readonly Transaction[] = []) {
      if (tr.docChanged) {
        resume(tr.before);
        if (marker) marker.pos = tr.mapping.map(marker.pos);
        if (tr.getMeta("addToHistory") !== false && !tr.getMeta("saveCleanup")) {
          // Mark and attribute steps can have empty maps. Use the changed range,
          // not the selection (a command can edit a different block).
          for (let i = tr.steps.length - 1; i >= 0; i--) {
            const step = tr.steps[i]!;
            const pos = "from" in step ? step.from : "pos" in step ? step.pos : undefined;
            if (typeof pos !== "number") continue;
            marker = { pos: tr.mapping.slice(i).map(pos, -1) };
            break;
          }
        }
      }
      if (marker) for (const extra of appended) marker.pos = extra.mapping.map(marker.pos);
    },
    capture(doc: PmNode, numberAt?: (heading: number) => string | undefined) {
      resume(doc);
      if (!marker) return undefined;
      const submitted = marker;
      const section = sectionAt(doc, submitted.pos, numberAt);
      // Consume only a confirmed submission. Later edits belong to the next save.
      return () => {
        if (marker === submitted) marker = undefined;
        return section;
      };
    },
  };
}

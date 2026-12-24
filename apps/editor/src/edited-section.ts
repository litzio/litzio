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

function sectionAt(doc: PmNode, pos: number): string | null {
  let heading = -1;
  doc.forEach((node, offset) => {
    if (offset <= pos && node.type.name === "heading") heading = offset;
  });
  return headingKeys(doc).get(heading) ?? null;
}

// One marker per mounted editor. Only Save needs to inspect headings.
export function trackEditedSection() {
  let marker: { pos: number } | undefined;
  return {
    observe(tr: Transaction, appended: readonly Transaction[] = []) {
      if (tr.docChanged) {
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
    capture(doc: PmNode) {
      if (!marker) return undefined;
      const submitted = marker;
      const section = sectionAt(doc, submitted.pos);
      // Consume only a confirmed submission. Later edits belong to the next save.
      return () => {
        if (marker === submitted) marker = undefined;
        return section;
      };
    },
  };
}

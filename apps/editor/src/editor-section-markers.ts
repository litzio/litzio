import type { Node as PmNode } from "@tiptap/pm/model";
import { sectionMarker, type SectionMarker } from "@litzio/core/section";
import { endnoteLabel } from "./endnotes.ts";

/** Section markers of the engine document's top-level blocks, as Core classifies read-model blocks. */
export function sectionMarkers(doc: PmNode): SectionMarker[] {
  const markers: SectionMarker[] = [];
  doc.forEach(node => {
    const heading = node.type.name === "heading";
    markers.push(sectionMarker({
      block: heading ? "heading" : endnoteLabel(node) !== undefined ? "footnote"
        : node.type.name === "labelTarget" ? "target" : node.type.name,
      level: Number(node.attrs.level),
    }));
  });
  return markers;
}

import type { HighlightWord } from "../../shared/highlight-sets.ts";
import { highlightMatches, matcherFor } from "../highlight-matching.ts";

/** Register only this page's text ranges, leaving pdf.js's selection layer intact. */
export function paintPdfHighlights(textDivs: readonly HTMLElement[], words: readonly HighlightWord[]) {
  const matcher = matcherFor(words);
  const registry = CSS.highlights;
  if (!matcher || !registry) return;
  const owned = new Map<Highlight, StaticRange[]>();
  for (const div of textDivs) {
    const node = div.firstChild;
    if (!(node instanceof Text)) continue;
    for (const { from, to, color } of highlightMatches(node.data, matcher)) {
      const name = `litzio-pdf-${color}`;
      let highlight = registry.get(name);
      if (!highlight) {
        highlight = new Highlight();
        registry.set(name, highlight);
      }
      const range = new StaticRange({ startContainer: node, startOffset: from, endContainer: node, endOffset: to });
      highlight.add(range);
      const ranges = owned.get(highlight);
      if (ranges) ranges.push(range);
      else owned.set(highlight, [range]);
    }
  }
  return () => {
    for (const [highlight, ranges] of owned) {
      for (const range of ranges) highlight.delete(range);
    }
  };
}

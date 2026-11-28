import type { MystDocument, MystNode } from "./tree.ts";

export function isHtmlCommentSource(source: string): boolean {
  if (!/^ {0,3}<!--/.test(source) || source.includes("\0")) return false;
  let start = source.indexOf("<!--");
  for (;;) {
    const end = source.indexOf("-->", start + 4);
    if (end < 0) return false;
    const tail = /^[ \t]*/.exec(source.slice(end + 3))![0];
    start = end + 3 + tail.length;
    if (start === source.length) return true;
    if (!source.startsWith("<!--", start)) return false;
  }
}

export function htmlCommentSource(node: MystNode): string | undefined {
  return node.type === "htmlComment" && typeof node.value === "string" ? node.value : undefined;
}

/** MyST's block positions identify physical lines, with no useful columns. Keep
 * those exact lines, excluding only the final line separator. */
export function retainHtmlCommentBlocks(document: MystDocument, source: string): void {
  let lines: RegExpMatchArray[] | undefined;
  for (const node of document.children) {
    if (node.type !== "html" || !node.position || !String(node.value).trimStart().startsWith("<!--")) continue;
    lines ??= [...source.matchAll(/[^\r\n]*(?:\r\n?|\n|$)/g)];
    const first = lines[node.position.start.line - 1];
    const last = lines[node.position.end.line - 1];
    if (!first || !last) continue;
    const raw = source.slice(first.index, last.index! + last[0].replace(/\r\n?$|\n$/, "").length);
    if (!isHtmlCommentSource(raw)) continue;
    node.type = "htmlComment";
    node.value = raw;
  }
}

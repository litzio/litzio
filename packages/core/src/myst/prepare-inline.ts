import { createTokenizer } from "myst-parser";
import { encodeEmphasisBoundaries } from "./emphasis-boundary.ts";
import { minimalEscapeText, type TextWriterState } from "./minimal-escape.ts";
import { MATH_EXTENSIONS } from "./parse.ts";
import type { MystNode } from "./tree.ts";

// Ask the pinned upstream citation rule which literal @ positions need protection.
// Do not duplicate its key grammar, preceding-character or URL-context rules.
export const writerTokenizer = createTokenizer({ extensions: { smartquotes: false, math: MATH_EXTENSIONS } });
const citationRules = writerTokenizer.inline.ruler.getRules("");
writerTokenizer.inline.ruler.disable("citation");
const nonCitationRules = new Set(writerTokenizer.inline.ruler.getRules(""));
const citationRule = citationRules.find(rule => !nonCitationRules.has(rule))!;
// Likewise ask the pinned dollar-math rule which literal $ positions would open math.
const mathRule = (() => {
  const rules = writerTokenizer.inline.ruler.getRules("");
  writerTokenizer.inline.ruler.disable("math_inline");
  const others = new Set(writerTokenizer.inline.ruler.getRules(""));
  writerTokenizer.inline.ruler.enable("math_inline");
  return rules.find(rule => !others.has(rule))!;
})();
const roleRule = (() => {
  const rules = writerTokenizer.inline.ruler.getRules("");
  writerTokenizer.inline.ruler.disable("parse_roles");
  const others = new Set(writerTokenizer.inline.ruler.getRules(""));
  writerTokenizer.inline.ruler.enable("parse_roles");
  return rules.find(rule => !others.has(rule))!;
})();

/** Whether a trailing brace header would consume the opening fence of the next code span. */
function opensRoleBeforeCode(text: string): boolean {
  if (!text.endsWith("}")) return false;
  const start = text.lastIndexOf("}", text.length - 2) + 1;
  const tail = text.slice(start);
  const state = new writerTokenizer.inline.State(tail + "`x`", writerTokenizer, {}, []);
  for (let index = tail.indexOf("{"); index !== -1; index = tail.indexOf("{", index + 1)) {
    state.pos = index;
    if (roleRule(state, true)) return true;
  }
  return false;
}

type InlineTextWriterState = TextWriterState & {
  nestedLevels?: { role: number };
  nestedMaxLevels?: { role: number };
};

export function writeInlineText(node: MystNode, parent: MystNode | undefined, state: InlineTextWriterState, info: object): string {
  const text = minimalEscapeText(node, state, info);
  if (text.includes("\\`") && state.nestedLevels?.role && state.nestedMaxLevels) {
    // MyST scans a role's raw body for its closing fence before parsing escapes.
    // Count an escaped backtick like a one-tick code fence in the upstream role writer.
    state.nestedMaxLevels.role = Math.max(state.nestedMaxLevels.role, state.nestedLevels.role + 1);
  }
  if (text.endsWith("}") || text.endsWith("\\\\")) {
    const siblings = parent?.children;
    const next = siblings?.[siblings.indexOf(node) + 1];
    // Encode the one closing brace even if several opening braces could start a header.
    if (next?.type === "inlineCode" && opensRoleBeforeCode(text)) return text.slice(0, -1) + "&#125;";
    // The role rule rejects even an escaped backslash immediately before the header.
    if ((next?.type === "subscript" || next?.type === "superscript") && text.endsWith("\\\\")) {
      return text.slice(0, -2) + "&#92;";
    }
  }
  return text;
}

/** Prepare inline children on the writer clone before visiting them. */
export function prepareInlineChildren(node: MystNode, alternate: boolean, inLink: boolean, useConvention: boolean, inCell: boolean): void {
  // Before escaping: text after an encoded boundary character starts its own context,
  // so a following `@` or `$` is judged where MyST will read it.
  if (node.children?.some(child => child.type === "strong" || child.type === "emphasis")) {
    node.children = encodeEmphasisBoundaries(node.children, alternate);
  }
  // myst-to-md does not protect literal dollars or citation-triggering @ text.
  // The writer emits these escaped `html` values verbatim.
  if (node.children?.some(child => child.type === "text" && /[$@]/.test(String(child.value)))) {
    const children: MystNode[] = [];
    for (const child of node.children) {
      if (child.type === "text") escapeText(child, inLink, useConvention, inCell, children);
      else children.push(child);
    }
    node.children = children;
  }
  // myst-to-md writes inline math as the `{math}` role; write MyST's usual `$...$`.
  if (node.children?.some(child => child.type === "inlineMath")) {
    node.children = node.children.map((child, index, siblings) => isDollarMath(child, siblings[index - 1], siblings[index + 1])
      ? { type: "html", value: `$${child.value}$` } : child);
  }
}

/** Whether inline math can be written as `$...$`. The value must not hold `$` or end in a
 * backslash that would escape the closing `$`. The writer turns a line ending before an `html`
 * node into a space, so math right after a line break keeps the role. */
function isDollarMath(node: MystNode, previous: MystNode | undefined, next: MystNode | undefined): boolean {
  if (node.type !== "inlineMath" || typeof node.value !== "string" || !/^[^$\r\n]*[^$\r\n\\]$/.test(node.value) ||
      !Object.keys(node).every(key => key === "type" || key === "value" || key === "position") ||
      previous?.type === "break" || (previous?.type === "text" && /[\r\n]$/.test(String(previous.value)))) return false;
  const before = previous?.type === "text" ? String(previous.value).slice(-1) : "";
  const after = next?.type === "text" ? String(next.value).slice(0, 1) : "";
  // A preceding text backslash is escaped by the Markdown writer.
  const source = `${before === "\\" ? " " : before}$${node.value}$${after}`;
  const state = new writerTokenizer.inline.State(source, writerTokenizer, {}, []);
  state.pos = before.length;
  return mathRule(state, true);
}

/** Escape a literal `@` where the citation rule would read one, and a `$` where dollar math
 * would open; without `minimal` (a block written with upstream escapes) every `$`. */
function escapeText(text: MystNode, inLink: boolean, minimal: boolean, inCell: boolean, result: MystNode[]): void {
  const value = String(text.value);
  const state = new writerTokenizer.inline.State(value, writerTokenizer, {}, []);
  let start = 0;
  for (let index = 0; index < value.length; index++) {
    if (value[index] !== "$" && value[index] !== "@") continue;
    state.pos = index;
    if (value[index] === "@" && (inLink || !citationRule(state, true))) continue;
    if (value[index] === "$" && minimal && !mathRule(state, true)) continue;
    // mdast replaces the line ending before raw inline output with a space.
    // Carry that ending in the escape itself. Cell breaks are written as <br>.
    const softBreak = index > start && value[index - 1] === "\n";
    const boundary = softBreak ? index - 1 : index;
    let lineEnding = softBreak ? "\n" : "";
    if (index === 0) {
      const previous = result.at(-1);
      if (previous?.type === "break" && !inCell) {
        result.pop();
        lineEnding = "\\\n";
      } else if (previous?.type === "text" && String(previous.value).endsWith("\n")) {
        const prefix = String(previous.value).slice(0, -1);
        result.pop();
        if (prefix) result.push({ ...previous, value: prefix });
        lineEnding = "\n";
      }
    }
    if (boundary > start) result.push({ ...text, value: value.slice(start, boundary) });
    result.push({ type: "html", value: `${lineEnding}\\${value[index]}` });
    start = index + 1;
  }
  if (start < value.length) result.push({ ...text, value: value.slice(start) });
}

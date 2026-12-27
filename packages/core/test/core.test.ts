import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { toText } from "myst-common";
import {
  getEditableDocument as readNative, machineNodes, parse as parseNative, replaceAllText, replaceText as replaceNative,
  serialize as serializeNative, updateNodeTextAtPath, writeIssueOf,
} from "../src/index.ts";
import {
  insertParagraph,
  insertHeading,
  insertEquation,
  getEditableDocument,
  moveBlock,
  reorderBlocks,
  parse,
  removeBlock,
  replaceText,
  serialize,
  validateStructure,
  type MystDocument,
  type MystNode,
} from "./core-internal.ts";

const ORIGINAL_TEXT = "The converter regulates voltage.";
const MUTATED_TEXT = "The converter regulates voltage and current.";
const INSERTED_TEXT = "Inserted block.";

const source = readFileSync(new URL("./fixtures/document.md", import.meta.url), "utf8");
const technicalSource = readFileSync(new URL("./fixtures/technical-document.md", import.meta.url), "utf8");

for (const [name, change] of [
  ["replaceText", replaceNative],
  ["updateNodeTextAtPath", (doc: ReturnType<typeof parseNative>, from: string, to: string) =>
    updateNodeTextAtPath(doc, [1], from, to)],
] as const) {
  test(`${name} preserves literal text and each inline structure on readback`, () => {
    const original = parseNative('old old [old](https://example.org "site") **old** *old* `old`\n\nold\n');
    const text = "$$ $& $1";
    const saved = serializeNative(change(original, "old", text));
    const [first, second] = machineNodes(readNative(parseNative(saved)));
    const leaf = { kind: "text", text };
    const space = { kind: "text", text: " " };
    assert.deepEqual(first.content, [
      { kind: "text", text: `${text} ${text} ` },
      { kind: "link", url: "https://example.org", title: "site", children: [leaf] }, space,
      { kind: "strong", children: [leaf] }, space, { kind: "emphasis", children: [leaf] }, space,
      { kind: "code", value: text },
    ]);
    assert.equal(second.text, "old");
  });

  test(`${name} preserves a paragraph consisting of inline code`, () => {
    const saved = serializeNative(change(parseNative("`old`\n"), "old", "new"));
    assert.deepEqual(machineNodes(readNative(parseNative(saved)))[0].content, [{ kind: "code", value: "new" }]);
  });

  test(`${name} refuses the whole target when a match crosses inline boundaries`, () => {
    for (const source of ["[ab](https://example.org)**cd**\n", "abcd a**bcd**.\n", "ab`cd` and abcd\n"]) {
      const original = parseNative(source);
      assert.throws(() => change(original, "abcd", "new"), error => {
        const issue = writeIssueOf(error);
        assert.equal(issue.code, "invalid-operation");
        assert.deepEqual(issue.path, [1]);
        return true;
      });
      assert.equal(serializeNative(original), source);
    }
  });
}

test("updateNodeTextAtPath treats dollars literally on a directly addressed value", () => {
  const changed = updateNodeTextAtPath(parseNative("`old`\n"), [1, 0], "old", "$$ $& $1");
  const [block] = machineNodes(readNative(parseNative(serializeNative(changed))));
  assert.deepEqual(block.content, [{ kind: "code", value: "$$ $& $1" }]);
});

test("replaceAllText counts leftmost literal changes and preserves marks common to the match", () => {
  const original = parseNative("---\nlitzio: 1\n---\n\n**MOTor** mo*to*r and motor$x$motor. aaaa.\n");
  const { document, replaced } = replaceAllText(original, { from: "motor", to: "$&", caseSensitive: false });
  assert.equal(replaced, 4);
  const markdown = serializeNative(document);
  const block = serializeNative(parseNative(markdown));
  assert.equal(block, markdown);
  assert.match(markdown, /\*\*\\?\$&\*\*/);
  assert.doesNotMatch(markdown, /\*to\*/);
  const overlap = replaceAllText(document, { from: "aaa", to: "x" });
  assert.equal(overlap.replaced, 1);
  assert.match(serializeNative(overlap.document), /xa\./);
  const noMatch = replaceAllText(document, { from: "missing", to: "x" });
  assert.equal(noMatch.replaced, 0);
  assert.equal(noMatch.document, document);
});

test("replaceAllText refuses an empty required heading without changing the original", () => {
  const markdown = "---\nlitzio: 1\n---\n\n# Motor\n\nA Motor.\n";
  const original = parseNative(markdown);
  assert.throws(() => replaceAllText(original, { from: "Motor", to: "" }), /empty heading/);
  assert.equal(serializeNative(original), markdown);
});

test("Core can parse a real document", () => {
  const document = parse(source);
  const types = collectTypes(document);
  assert.equal(document.type, "root");
  assert.ok((document.children?.length ?? 0) > 0);
  assert.ok(types.has("heading"));
  assert.ok(types.has("paragraph"));
  assert.ok(types.has("strong"));
  assert.ok(types.has("emphasis"));
  assert.ok(types.has("list"));
  assert.ok(types.has("admonition"));
  assert.ok(types.has("math"));
});

test("Core can replace text", () => {
  const document = parse(source);
  const changed = replaceText(document, ORIGINAL_TEXT, MUTATED_TEXT);
  const originalBlock = findTextBlock(document, ORIGINAL_TEXT);
  const mutatedBlock = findTextBlock(changed, MUTATED_TEXT);
  assert.ok(originalBlock);
  assert.equal(toText(originalBlock), ORIGINAL_TEXT);
  assert.ok(mutatedBlock);
  assert.equal(toText(mutatedBlock), MUTATED_TEXT);
  assert.equal(mutatedBlock.type, "paragraph");
  assert.notEqual(changed, document);
  assert.equal(source.includes(ORIGINAL_TEXT), true);
  assert.equal(source.includes(MUTATED_TEXT), false);
});

test("Core can insert a top-level block", () => {
  const document = parse(source);
  const originalLength = document.children.length;
  const changed = insertParagraph(document, 1, INSERTED_TEXT);
  assert.equal(document.children.length, originalLength);
  assert.equal(changed.children.length, originalLength + 1);
  assert.equal(changed.children[1]?.type, "paragraph");
  assert.equal(toText(changed.children[1]!), INSERTED_TEXT);
  assert.equal(changed.children[2]?.type, "paragraph");
  assert.equal(toText(changed.children[2]!), ORIGINAL_TEXT);
});

test("Core inserts headings with a canonical semantic round-trip", () => {
  const changed = insertHeading(parse("Intro"), 1, 3, "Details");
  const editable = getEditableDocument(parse(serialize(changed)));
  assert.deepEqual(editable.blocks.map((block) => block.block), ["paragraph", "heading"]);
  assert.deepEqual(editable.blocks[1], {
    block: "heading",
    path: [1],
    level: 3,
    text: "Details",
    content: [{ kind: "text", text: "Details" }],
    editable: true,
  });
  assert.throws(() => insertHeading(parse("Intro"), 1, 0, "Invalid"), /1 to 6/);
  assert.throws(() => insertHeading(parse("Intro"), 1, 7, "Invalid"), /1 to 6/);
  assert.throws(() => insertHeading(parse("Intro"), 1, 1, ""), /empty heading/);
});

test("Core inserts equations with a canonical semantic round-trip", () => {
  const changed = insertEquation(parse("Intro"), 1, "x^2 + 1");
  const editable = getEditableDocument(parse(serialize(changed)));
  assert.deepEqual(editable.blocks.map((block) => block.block), ["paragraph", "equation"]);
  assert.deepEqual(editable.blocks[1], {
    block: "equation",
    path: [1],
    latex: "x^2 + 1",
    label: "",
  });
  assert.equal(serialize(parse(serialize(changed))), serialize(changed));
  assert.match(serialize(insertEquation(parse("Intro"), 1, "")), /\$\$\n\$\$/);
});

test("Core can remove a top-level block", () => {
  const document = parse(source);
  const noteIndex = indexOfType(document, "admonition");
  const originalLength = document.children.length;
  const changed = removeBlock(document, noteIndex);
  assert.equal(document.children[noteIndex]?.type, "admonition");
  assert.equal(changed.children.length, originalLength - 1);
  assert.equal(
    changed.children.some((node) => node.type === "admonition"),
    false,
  );
});

test("Core can move a top-level block", () => {
  const document = parse(source);
  const fromIndex = indexOfType(document, "admonition");
  const changed = moveBlock(document, fromIndex, 1);
  assert.equal(document.children[fromIndex]?.type, "admonition");
  assert.equal(changed.children[1]?.type, "admonition");
  assert.equal(changed.children[2]?.type, "paragraph");
  assert.equal(toText(changed.children[2]!), ORIGINAL_TEXT);
  assert.notEqual(changed.children, document.children);
});

test("Core preserves separate lists when reordering makes them adjacent", () => {
  const document = parse("- A\n\nMiddle\n\n- B");
  const before = structuredClone(document);
  const moved = moveBlock(document, 2, 1);
  const markdown = serialize(moved);
  assert.deepEqual(parse(markdown).children.map(node => [node.type, toText(node)]), [
    ["list", "A"], ["list", "B"], ["paragraph", "Middle"],
  ]);
  assert.equal(serialize(parse(markdown)), markdown);
  assert.deepEqual(document, before);
});

test("reorderBlocks equals the moveBlock sequence and checks boundaries on the final order", () => {
  const document = parse("---\nlitzio: 1\n---\n\n- A\n\nP\n\n| T | U |\n| --- | --- |\n| 1 | 2 |\n\n```text\ncode\n```\n\n1. One\n\n| V | W |\n| --- | --- |\n| 3 | 4 |\n\n- B\n");
  const before = structuredClone(document);
  // Lists, tables and code become adjacent in intermediate and final orders.
  const order = [0, 7, 1, 5, 4, 3, 6, 2];
  let moved = document;
  const positions = document.children.map((_, index) => index);
  for (const [to, index] of order.entries()) {
    const from = positions.indexOf(index);
    if (from === to) continue;
    moved = moveBlock(moved, from, to);
    positions.splice(to, 0, positions.splice(from, 1)[0]);
  }
  const reordered = reorderBlocks(document, order);
  assert.deepEqual(reordered, moved);
  assert.equal(serialize(reordered), serialize(moved));
  assert.deepEqual(document, before);

  const unwritable = parse("---\nlitzio: 1\n---\n\nP\n\n- {kbd}`Ctrl`\n\nQ\n");
  assert.throws(() => moveBlock(unwritable, 3, 1), /this order cannot be saved \(Line 7: Unsupported node type: keyboard\)/);
  assert.throws(() => reorderBlocks(unwritable, [0, 3, 1, 2]), /this order cannot be saved \(Line 7: Unsupported node type: keyboard\)/);
  assert.throws(() => reorderBlocks(document, [1, 0, 2, 3, 4, 5, 6, 7]), /block 0 is the document metadata/);
  assert.throws(() => reorderBlocks(document, [0, 1, 1, 3, 4, 5, 6, 7]), /each top-level block index exactly once/);
});

test("Core preserves canonical semantics when reordering paragraph, heading, figure, and equation blocks", () => {
  const document = parse(technicalSource);
  // Reorder individual body blocks around the first H1 section.
  for (const type of ["paragraph", "heading", "container", "math"]) {
    const index = document.children.findIndex((node, position) =>
      position > 1 && node.type === type && (type !== "container" || node.kind === "figure"),
    );
    assert.ok(index >= 0, `missing ${type} block`);
    const changed = moveBlock(document, index, 1);
    assert.deepEqual(
      getEditableDocument(parse(serialize(changed))).blocks.map((block) => block.block),
      getEditableDocument(changed).blocks.map((block) => block.block),
    );
  }
});

test("Modified document validates", () => {
  const document = modify(parse(source));
  validateStructure(document);
  assert.equal(document.type, "root");
  assert.ok(Array.isArray(document.children));
});

test("Modified document serializes canonically", () => {
  const output = serialize(modify(parse(source)));
  assert.equal(output.includes(MUTATED_TEXT), true);
  assert.equal(output.includes(INSERTED_TEXT), true);
  assert.equal(output.includes("phase current"), false);
  assert.match(output, /^# Converter Control\n\n> \[!NOTE\]/);
  assert.equal(output.endsWith("\n"), true);
});

test("Serialized document reparses successfully", () => {
  const output = serialize(modify(parse(source)));
  const reparsed = parse(output);
  assert.equal(reparsed.type, "root");
  assert.ok((reparsed.children?.length ?? 0) > 0);
  assert.equal(reparsed.children[1]?.type, "admonition");
  assert.equal(toText(findTextBlock(reparsed, MUTATED_TEXT)!), MUTATED_TEXT);
  assert.equal(toText(findTextBlock(reparsed, INSERTED_TEXT)!), INSERTED_TEXT);
});

test("Second serialization is stable", () => {
  const output1 = serialize(modify(parse(source)));
  const output2 = serialize(parse(output1));
  assert.equal(output1, output2);
});

function modify(document: MystDocument): MystDocument {
  const withText = replaceText(document, ORIGINAL_TEXT, MUTATED_TEXT);
  const withInsert = insertParagraph(withText, 1, INSERTED_TEXT);
  const withMove = moveBlock(withInsert, indexOfType(withInsert, "admonition"), 1);
  return removeBlock(withMove, 4);
}

function indexOfType(document: MystDocument, type: string): number {
  const index = document.children.findIndex((node) => node.type === type);
  assert.ok(index >= 0, `missing top-level ${type}`);
  return index;
}

function findTextBlock(node: MystNode, text: string): MystNode | undefined {
  if ((node.type === "paragraph" || node.type === "heading") && toText(node).includes(text)) {
    return node;
  }
  for (const child of node.children ?? []) {
    const found = findTextBlock(child, text);
    if (found) return found;
  }
  return undefined;
}

function collectTypes(node: MystNode, types = new Set<string>()): Set<string> {
  types.add(node.type);
  for (const child of node.children ?? []) collectTypes(child, types);
  return types;
}

test("replaceText rejects lossy paragraph and heading replacements without mutating the source", () => {
  for (const source of ["Original.", "# Original."]) {
    const document = parse(source);
    const before = structuredClone(document);
    assert.throws(() => replaceText(document, "Original.", "A\n\nB"), /round-trip/);
    assert.deepEqual(document, before);
  }
});

test("insertParagraph rejects text that serializes as multiple paragraphs without mutation", () => {
  const document = parse("Original.");
  const before = structuredClone(document);
  assert.throws(() => insertParagraph(document, 1, "A\n\nB"), /round-trip/);
  assert.deepEqual(document, before);
});

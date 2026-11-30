import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getSchema } from "@tiptap/core";
import { history, undoDepth } from "@tiptap/pm/history";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { editorExtensions } from "../src/editor-schema.tsx";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { highlightKey, highlightPlugin, highlightRanges, highlightRedraw, highlightSet, highlightWordAt } from "../src/highlight-decorations.ts";
import { HIGHLIGHT_PRESETS, parseHighlightState, type HighlightWord } from "../shared/highlight-sets.ts";
import { activeHighlightSet, retainHighlightSnapshot } from "../src/highlight-sets.ts";
import { HighlightSetsStore } from "../server/highlight-sets.ts";
import { canonicalFilePath, RootAccess } from "../server/file-access.ts";
import { toTiptapDocument } from "../src/tiptap-document.ts";
import { loadEditableDocument, nativeSource } from "./helpers/document.ts";

const source = nativeSource([
  "# The system shall start",
  "It SHALL stop. Marshall and shallow are other words; shall-like is not one either.",
  "Users must wait. 위약금은 기한 안에 냅니다. 확인 필요 항목과 확인 항목.",
  "Inline $x$ math: sha$y$ll stays split, **sh**all joins across marks.",
  "```python\nshall = 1\n```",
  ":::{table} Caption shall\n:label: tbl-hl\n\n| Must cell | Other |\n| --- | --- |\n| One | Two |\n:::",
  "The API Key and api key match. APIs key, capi keys and apikey do not. SHaLL   noT or shall not; Marshall nothing.",
].join("\n\n") + "\n");
const words: HighlightWord[] = [
  { text: "shall", color: "blue" }, { text: "shall not", color: "red" }, { text: "must", color: "blue" }, { text: "위약금", color: "red" },
  { text: "기한", color: "amber" }, { text: "확인 필요", color: "amber" }, { text: "확인", color: "gray" }, { text: "API Key", color: "violet" },
];

function editorState(getWords: () => readonly HighlightWord[] | null = () => words, text = source) {
  const extensions = editorExtensions();
  const schema = getSchema(extensions);
  const doc = schema.nodeFromJSON(toTiptapDocument(loadEditableDocument(text)));
  return EditorState.create({ schema, doc, plugins: [highlightPlugin(getWords), history()] });
}
const shown = (state: EditorState) => highlightKey.getState(state)!.decorations.find()
  .map(item => `${state.doc.textBetween(item.from, item.to)}:${(item as unknown as { type: { attrs: Record<string, string> } }).type.attrs["data-highlight"]}`);

test("English words and phrases ignore case and honor word boundaries; Korean matches literally", () => {
  const texts = shown(editorState());
  assert.deepEqual(texts.filter(text => /^shall:/i.test(text)), ["shall:blue", "SHALL:blue", "shall:blue", "shall:blue", "shall:blue"],
    "heading, upper case, before a hyphen, joined across a bold mark and in a table caption; not Marshall, shallow or code");
  assert.ok(texts.includes("Must:blue"), "table cells are text blocks too");
  assert.ok(texts.includes("위약금:red") && texts.includes("기한:amber"), "Korean matches inside a word with its particle");
  assert.deepEqual(texts.filter(text => text.startsWith("확인")), ["확인 필요:amber", "확인:gray"], "the longer phrase wins where both match");
  assert.deepEqual(texts.filter(text => /api/i.test(text)), ["API Key:violet", "api key:violet"], "each end respects a word boundary");
  assert.deepEqual(texts.filter(text => /^shall +not:/i.test(text)), ["SHaLL   noT:red", "shall not:red"], "the longer phrase wins across runs of spaces");
  assert.ok(!texts.some(text => text.startsWith("sha$") || text === "sha"), "inline math interrupts a match");
  const standard = editorState(() => HIGHLIGHT_PRESETS[0]!.words, nativeSource("The controller shall start and SHALL NOT trip.\n"));
  assert.deepEqual(shown(standard), ["shall:red", "SHALL NOT:red"], "the bundled preset highlights the entire prohibition");
  // The block menu names the set's word under the caret, as the set spells it.
  const state = editorState();
  let at = -1;
  state.doc.descendants((node, pos) => { if (at < 0 && node.isText && node.text!.includes("SHALL")) at = pos + node.text!.indexOf("SHALL"); });
  assert.equal(highlightWordAt(state, at + 2), "shall");
  assert.equal(highlightWordAt(state, at - 3), undefined);
  // Touching words: the word starting at a position wins, so the menu acts on the word under the pointer or caret.
  const touching = editorState(() => [{ text: "입력", color: "blue" }, { text: "전압", color: "red" }, { text: "must", color: "green" }, { text: "shall", color: "teal" }],
    nativeSource("입력전압을 재고 must-shall, shall.must 순서로 적는다.\n"));
  const textAt = (text: string) => {
    let found = -1;
    touching.doc.descendants((node, pos) => { if (found < 0 && node.isText && node.text!.includes(text)) found = pos + node.text!.indexOf(text); });
    return found;
  };
  const voltage = textAt("전압");
  assert.deepEqual([highlightWordAt(touching, voltage - 1), highlightWordAt(touching, voltage), highlightWordAt(touching, voltage + 2)],
    ["입력", "전압", "전압"], "inside 입력, at the start of 전압, and a caret just after 전압");
  const hyphen = textAt("must-shall"), period = textAt("shall.must");
  assert.deepEqual([highlightWordAt(touching, hyphen + 4), highlightWordAt(touching, hyphen + 5)], ["must", "shall"], "a hyphen between English words");
  assert.deepEqual([highlightWordAt(touching, period + 5), highlightWordAt(touching, period + 6)], ["shall", "must"], "a period between English words");
});

test("the per-node decoration tree is the one DecorationSet.create builds", () => {
  // highlightSet uses DecorationSet's tree constructor; a prosemirror-view upgrade must keep this equal.
  const { doc } = editorState();
  const ranges = highlightRanges(doc, words);
  const built = highlightSet(doc, ranges);
  const created = DecorationSet.create(doc, ranges.map(range => Decoration.inline(range.from, range.to, { "data-highlight": range.color })));
  const spans = (set: DecorationSet) => set.find().map(item => [item.from, item.to]);
  assert.deepEqual(spans(built), spans(created));
  doc.forEach((child, offset) => assert.deepEqual(spans(built.forChild(offset, child) as DecorationSet), spans(created.forChild(offset, child) as DecorationSet)));
});

test("decorations change no document, history or selection and follow a changed set", () => {
  let words2: readonly HighlightWord[] | null = words;
  const opening = editorState(() => words2);
  words2 = null;
  let state = opening.apply(highlightRedraw(opening.tr));
  assert.equal(state.doc, opening.doc);
  assert.equal(undoDepth(state), 0);
  assert.deepEqual(shown(state), [], "turning the set off removes every highlight");
  words2 = [{ text: "wait", color: "green" }];
  state = state.apply(highlightRedraw(state.tr));
  assert.deepEqual(shown(state), ["wait:green"]);
  assert.equal(undoDepth(state), 0);
});

test("edits rescan only what they touch and agree with a full scan", () => {
  let state = editorState();
  const at = (text: string) => {
    let found = -1;
    state.doc.descendants((node, pos) => { if (found < 0 && node.isText) { const index = node.text!.indexOf(text); if (index >= 0) found = pos + index; } });
    return found;
  };
  const edits: ((s: EditorState) => EditorState)[] = [
    s => s.apply(s.tr.insertText("x", at("shall start") + 5)), // breaks a word
    s => s.apply(s.tr.delete(at("x start"), at("x start") + 1)), // restores it
    s => s.apply(s.tr.insertText("must ", at("wait"))), // adds one
    s => s.apply(s.tr.setSelection(TextSelection.create(s.doc, at("Users"))).split(at("Users") + 6)), // splits a block
    s => s.apply(s.tr.insertText(" shall", at("api key") + 7)),
    s => { const from = at("It SHALL"); return s.apply(s.tr.join(from - 1)); }, // joins blocks
  ];
  for (const edit of edits) {
    state = edit(state);
    const expected = highlightRanges(state.doc, words).map(range => `${state.doc.textBetween(range.from, range.to)}:${range.color}`);
    assert.deepEqual(shown(state), expected);
  }
});

test("the Host applies a whole set in one revision and preserves path choices across rename and reload", async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-highlights-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const settings = path.join(directory, "highlight-sets.json");
  const docs = path.join(directory, "docs");
  fs.mkdirSync(path.join(docs, "sub"), { recursive: true });
  const one = path.join(docs, "one.md"), two = path.join(docs, "two.md"), three = path.join(docs, "sub", "three.md");
  for (const filename of [one, two, three]) fs.writeFileSync(filename, source);
  const access = new RootAccess([docs]);
  const store = new HighlightSetsStore(settings, access);
  const initial = await store.snapshot();
  const outside = path.join(directory, "outside.md");
  fs.writeFileSync(outside, source);
  await assert.rejects(store.run({ action: "create", name: "Invalid", path: outside }), /outside/);
  await assert.rejects(store.run({ action: "create", name: "Invalid", words: [{ text: "broken", color: "orange" }], path: one }), /palette/);
  assert.deepEqual(await store.snapshot(), initial, "a rejected combined operation publishes no partial set");
  const created = await store.run({ action: "create", name: " Requirements ", path: one, paths: [one],
    words: [{ text: "Shall Not", color: "blue" }, { text: "SHALL   NOT", color: "green" }, { text: " 해야 한다 ", color: "red" }] });
  assert.ok("receipt" in created && created.receipt && created.snapshot);
  assert.equal(created.receipt.changed, true);
  const [a] = created.snapshot.sets;
  assert.equal(a!.name, "Requirements");
  assert.deepEqual(a!.words, [{ text: "Shall Not", color: "green" }, { text: "해야 한다", color: "red" }]);
  assert.equal(created.snapshot.documents[canonicalFilePath(one)], a!.id);
  const exported = await store.run({ action: "export", id: a!.id });
  assert.deepEqual(exported, { name: a!.name, words: a!.words });
  await assert.rejects(store.run({ action: "import", definition: { name: a!.name,
    words: [...a!.words, { text: "invalid", color: "orange" }] } }), /palette/);
  assert.deepEqual(await store.snapshot([one]), created.snapshot, "a malformed import does not save even the valid prefix");
  const imported = await store.run({ action: "import", definition: exported, revision: created.snapshot.revision, paths: [one] });
  assert.ok("snapshot" in imported && imported.snapshot);
  const copy = imported.snapshot.sets.find(set => set.name === "Requirements (2)")!;
  assert.notEqual(copy.id, a!.id);
  assert.deepEqual(copy.words, a!.words);
  assert.deepEqual(imported.snapshot.documents, created.snapshot.documents);
  const made = await store.run({ action: "create", name: "Contract" });
  assert.ok("snapshot" in made && made.snapshot);
  const b = made.snapshot.sets.find(set => set.name === "Contract")!;
  await Promise.all([
    store.run({ action: "folder", path: docs, choice: a!.id }),
    store.run({ action: "apply", path: one, choice: b.id }),
    store.run({ action: "apply", path: two, choice: "off" }),
  ]);
  const reloaded = await new HighlightSetsStore(settings, access).snapshot([one, two, three]);
  assert.equal(activeHighlightSet(canonicalFilePath(one), reloaded)?.set.id, b.id);
  assert.equal(activeHighlightSet(canonicalFilePath(two), reloaded), null, "explicit Off masks the folder default");
  assert.equal(activeHighlightSet(canonicalFilePath(three), reloaded), null, "subfolders do not inherit");
  await store.run({ action: "update", id: a!.id, name: "Different set edited", revision: reloaded.revision });
  await assert.rejects(store.run({ action: "update", id: b.id, name: "Stale revision", revision: reloaded.revision }),
    /current highlight revision/, "a revision condition also detects concurrent edits to different sets");
  await assert.rejects(store.run({ action: "delete", id: b.id, revision: initial.revision }), /current highlight revision/);

  const renamed = path.join(docs, "renamed.md"), previous = canonicalFilePath(one);
  fs.renameSync(one, renamed);
  const renamedPath = canonicalFilePath(renamed);
  await store.relocate(previous, renamedPath);
  const relocated = await store.snapshot([renamed]);
  assert.equal(activeHighlightSet(renamedPath, relocated)?.set.id, b.id);
  const deleted = await store.run({ action: "delete", id: b.id, revision: relocated.revision });
  assert.ok("receipt" in deleted && deleted.receipt);
  assert.deepEqual(deleted.receipt.before, { set: b, documentCount: 1, folderCount: 0 });
  const after = await store.snapshot([renamed]);
  assert.equal(activeHighlightSet(renamedPath, after)?.source, "folder", "deleting the selected set exposes the folder default");
  assert.equal(await fs.promises.readFile(renamed, "utf8"), source);
  assert.equal(retainHighlightSnapshot(after, structuredClone(after)), after, "a poll of the same state never publishes");
  const modified = { ...structuredClone(after), revision: "renamed", sets: after.sets.map(set => ({ ...structuredClone(set), name: "Renamed" })) };
  assert.equal(retainHighlightSnapshot(after, modified).sets[0]!.words, after.sets[0]!.words,
    "name-only changes never invalidate open editors' word arrays");
  assert.deepEqual(parseHighlightState({ sets: [{ id: "x", name: "X", words: [{ text: "a", color: "orange" }] }], documents: { "/d.md": "gone" } }),
    { sets: [{ id: "x", name: "X", words: [] }], documents: {}, folders: {} }, "legacy device decoding skips unknown colors and sets");
  fs.writeFileSync(settings, '{"sets":null}');
  await assert.rejects(store.run({ action: "create", name: "Keep the damaged file" }), /original data was kept/);
  assert.equal(fs.readFileSync(settings, "utf8"), '{"sets":null}');
});

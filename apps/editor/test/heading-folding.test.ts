import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { history, undo } from "@tiptap/pm/history";
import type { EditorView } from "@tiptap/pm/view";
import { AllSelection, EditorState, TextSelection } from "@tiptap/pm/state";
import { changeHeadingFolds, foldingKey, headingFoldingPlugin } from "../src/heading-folding.ts";
import { findEditedSection, trackEditedSection } from "../src/edited-section.ts";
import { editorExtensions } from "../src/editor-schema.tsx";
import { toTiptapDocument } from "../src/tiptap-document.ts";
import { loadEditableDocument, nativeSource } from "./helpers/document.ts";

function documentState() {
  const schema = getSchema(editorExtensions());
  const doc = schema.nodeFromJSON(toTiptapDocument(loadEditableDocument(nativeSource(
    "# First\n\nBefore[^n]\n\n## Child\n\nInside\n\n(next)=\n# Next\n\nAfter\n\n[^n]: Note\n",
  ))));
  return EditorState.create({ schema, doc, plugins: [headingFoldingPlugin(), history()] });
}

test("saved sections follow unique headings and acknowledge only the submitted edit", () => {
  let state = documentState();
  const tracker = trackEditedSection();
  const paragraph = state.schema.nodes.paragraph!.create(null, state.schema.text("Intro"));
  const external = state.tr.insert(0, paragraph).setMeta("addToHistory", false);
  tracker.observe(external);
  state = state.apply(external);
  assert.equal(tracker.capture(state.doc), undefined);

  const child = state.doc.child(3);
  const edit = state.tr.insertText("private", state.doc.child(0).nodeSize + state.doc.child(1).nodeSize
    + state.doc.child(2).nodeSize + child.nodeSize + 1);
  tracker.observe(edit);
  state = state.apply(edit);
  const numbered = tracker.capture(state.doc, pos => state.doc.nodeAt(pos) === child ? "3.2" : undefined)!;
  const confirm = tracker.capture(state.doc)!;
  assert.ok(tracker.capture(state.doc)); // no acknowledgement on failure
  const later = state.tr.insertText("new", 1);
  tracker.observe(later);
  const saved = confirm()!;
  const key = saved.section;
  assert.deepEqual(saved, { section: key });
  assert.deepEqual(numbered(), { section: key, sectionNumber: "3.2" });
  assert.equal(key, JSON.stringify([2, "Child"]));
  assert.equal(tracker.capture(later.doc)!(), null);
  assert.equal(tracker.capture(later.doc), undefined);
  assert.equal(findEditedSection(state.doc, key), 3);
  assert.equal(trackEditedSection(state.doc.childCount).capture(state.doc), undefined);
  assert.equal(findEditedSection(state.tr.delete(0, paragraph.nodeSize).doc, key), 2);
  assert.equal(findEditedSection(state.tr.insert(0, child).doc, key), null);
  assert.equal(findEditedSection(state.doc, '[2,"Changed"]'), null);
  assert.equal(findEditedSection(state.doc, '[1,"Child"]'), null);
});

test("a deletion at document end keeps the same section across snapshots", () => {
  const state = documentState();
  const end = state.doc.content.size;
  const deletion = state.tr.delete(end - state.doc.lastChild!.nodeSize, end);
  const tracker = trackEditedSection();
  tracker.observe(deletion);
  const restored = trackEditedSection(tracker.snapshot(deletion.doc));
  assert.deepEqual(restored.capture(deletion.doc)?.(), tracker.capture(deletion.doc)?.());
});

const hidden = (state: EditorState) => foldingKey.getState(state)!.decorations.find()
  .map(({ from }) => state.doc.nodeAt(from)!.textContent);

test("folds include descendant sections and exclude the next heading's target and trailing endnotes", () => {
  let state = documentState();
  const opening = state.doc;
  state = state.apply(changeHeadingFolds(state, { toggle: 0 })!);
  assert.deepEqual(hidden(state), ["Before", "Child", "Inside"]);
  assert.equal(state.doc, opening);

  const body = foldingKey.getState(state)!.folded[0]!;
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, body.from + 1)));
  assert.deepEqual(hidden(state), []);
  state = state.apply(changeHeadingFolds(state, { all: true })!);
  assert.equal(state.selection.$head.parent.textContent, "First");
  state = state.apply(state.tr.setSelection(new AllSelection(state.doc)));
  assert.deepEqual(hidden(state), []);
});

test("folds map through edits and Undo, and disappear with the heading", () => {
  let state = documentState();
  state = state.apply(changeHeadingFolds(state, { toggle: 0 })!);
  const paragraph = state.schema.nodes.paragraph!.create(null, state.schema.text("New"));
  state = state.apply(state.tr.insert(0, paragraph));
  assert.equal(foldingKey.getState(state)!.folded[0]?.heading, paragraph.nodeSize);
  assert.ok(undo(state, tr => { state = state.apply(tr); }));
  assert.equal(foldingKey.getState(state)!.folded[0]?.heading, 0);
  state = state.apply(state.tr.setNodeMarkup(0, undefined, { ...state.doc.firstChild!.attrs, sourcePath: "shifted" }));
  assert.equal(foldingKey.getState(state)!.folded[0]?.heading, 0);
  state = state.apply(state.tr.delete(0, state.doc.firstChild!.nodeSize));
  assert.deepEqual(hidden(state), []);
});

test("rereading restores a remembered fold only for a unique title and level", t => {
  const storage = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
  } });
  const schema = getSchema(editorExtensions());
  const path = "sections.md";
  const open = (source: string) => {
    const plugin = headingFoldingPlugin(() => path);
    const doc = schema.nodeFromJSON(toTiptapDocument(loadEditableDocument(nativeSource(source))));
    return { plugin, state: EditorState.create({ schema, doc, plugins: [plugin] }) };
  };
  const rememberFirstNotes = (source: string) => {
    const { plugin, state } = open(source);
    const view = { state } as EditorView;
    const persistence = plugin.spec.view!(view);
    const heading = [...foldingKey.getState(state)!.available.values()].find(fold => state.doc.nodeAt(fold.heading)?.textContent === "Notes")!;
    view.state = state.apply(changeHeadingFolds(state, { toggle: heading.heading })!);
    persistence.update!(view, state);
    assert.deepEqual(hidden(view.state), ["First body."]);
  };
  const intro = "# Introduction\n\nOverview.\n\n";
  const first = "## Notes\n\nFirst body.\n\n";
  const second = "## Notes\n\nSecond body.\n";
  rememberFirstNotes(intro + first + second);
  assert.deepEqual(hidden(open(intro + second).state), []);
  storage.clear();
  rememberFirstNotes(intro + first);
  assert.deepEqual(hidden(open(intro + first).state), ["First body."]);
  const longerIntro = intro.replace("Overview.", "Overview with more detail.");
  assert.deepEqual(hidden(open(longerIntro + first).state), ["First body."]);
  assert.deepEqual(hidden(open(intro + first + second).state), []);
  assert.deepEqual(hidden(open(intro + first + second.replace("## Notes", "# Notes")).state), ["First body."]);
});

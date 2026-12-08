import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { history, undo } from "@tiptap/pm/history";
import { AllSelection, EditorState, TextSelection } from "@tiptap/pm/state";
import { changeHeadingFolds, foldingKey, headingFoldingPlugin } from "../src/heading-folding.ts";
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

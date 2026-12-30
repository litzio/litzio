import { nativeSource } from "./helpers/document.ts";
import { assistantFileLinkPath, externalLinkUrl, fragmentTarget, linkClickAction, resolveRelativeFileLink } from "../src/link-opening.ts";
import { containingRoot } from "../src/shell/folder-tree.ts";
import { isRelativeImageLink } from "../src/image-link.ts";
import { MEDIA_TYPES } from "../server/document-api.ts";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import { parse, serialize, type InlineContent } from "@litzio/core";
import { editorExtensions, structureGuardPlugin } from "../src/editor-schema.tsx";
import { collectSupportedEdits, toTiptapDocument, type TiptapJSON } from "../src/tiptap-document.ts";
import { documentRevision, saveDocumentFile } from "../server/document-api.ts";
import { loadEditableDocument } from "./helpers/document.ts";
import { saveEdits } from "../server/document-replay.ts";
import { resolveLinkTargetChoice } from "../src/LinkTargetPicker.tsx";
import { referenceCandidates } from "../src/cross-reference.tsx";

const source = nativeSource("See [OpenAI](https://openai.com) for **bold [docs](https://a.example/docs) text**.\n");
const text = (value: string): InlineContent => ({ kind: "text", text: value });

test("image link previews accept Figure Host formats only on relative paths", () => {
  for (const extension of Object.keys(MEDIA_TYPES)) {
    for (const prefix of ["", "./", "../assets/", "한글 폴더/"]) {
      assert.equal(isRelativeImageLink(`${prefix}image${extension.toUpperCase()}`), true);
    }
    for (const prefix of ["https://example.com/", "http://example.com/", "//example.com/", "/", "file:///", "C:\\", "\\\\server\\", "data:", "custom:"]) {
      assert.equal(isRelativeImageLink(`${prefix}image${extension}`), false);
    }
  }
  for (const value of ["", "readme.md", "image.tiff", "#image.png", "image.png?query", "image.png#fragment"]) {
    assert.equal(isRelativeImageLink(value), false, value);
  }
});

test("link click feedback distinguishes editor gestures from native handling in Read", () => {
  const plain = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  const command = { ...plain, metaKey: true };
  assert.equal(linkClickAction("https://example.org", true, command, false), "external");
  assert.equal(linkClickAction("https://example.org", false, plain, false), "external");
  for (const key of ["ctrlKey", "metaKey", "altKey", "shiftKey"]) {
    assert.equal(linkClickAction("https://example.org", false, { ...plain, [key]: true }, false), "native", key);
  }
  assert.equal(linkClickAction("mailto:a@example.org", false, plain, false), "native");
  assert.equal(linkClickAction("mailto:a@example.org", true, command, false), undefined);
  assert.equal(linkClickAction("./note.md", true, command, false), undefined);
  assert.equal(linkClickAction("./note.md", false, plain, false), undefined);
  assert.equal(linkClickAction("./note.md", true, command, true), "file");
  for (const href of ["/note.md", "//example.invalid/path", "\\\\example.invalid\\path"]) {
    assert.equal(linkClickAction(href, false, plain, true), undefined, href);
    assert.equal(linkClickAction(href, false, command, false), undefined, href);
  }
  assert.equal(linkClickAction("#heading", false, plain, false), "fragment");
  assert.equal(linkClickAction("#heading", true, { ...command, altKey: true }, false), undefined);
  assert.equal(linkClickAction("#heading", true, { ...command, shiftKey: true }, false), undefined);
});

test("opening links accepts only complete absolute http(s) URLs, independently of authoring", () => {
  for (const value of ["./other.md", "#section", "//example.com", "mailto:a@example.com", "file:///a.md",
    "javascript:alert(1)", "data:text/html,test", "https://", "https://example.com/a b", "https://example.com/\na", "http:example.com", ""]) {
    assert.equal(externalLinkUrl(value), undefined, value);
  }
  assert.equal(externalLinkUrl(" https://example.com/path?q=1#part "), "https://example.com/path?q=1#part");
  assert.equal(externalLinkUrl("HTTP://example.com"), "http://example.com/");
});

test("document file links resolve decoded relative paths for the Host's file check", () => {
  const source = "/workspace/design/guide.md";
  assert.equal(resolveRelativeFileLink("./Circuit%20A.md#unused", source), "/workspace/design/Circuit A.md");
  assert.equal(resolveRelativeFileLink("../notes/Part%231.md", source), "/workspace/notes/Part#1.md");
  assert.equal(resolveRelativeFileLink("../assets/a.svg", String.raw`C:\workspace\design\guide.md`), String.raw`C:\workspace\assets\a.svg`);
  assert.equal(resolveRelativeFileLink("../assets/a.svg", String.raw`\\server\share\design\guide.md`), String.raw`\\server\share\assets\a.svg`);
  const outside = resolveRelativeFileLink("../%2e%2e/workspace-copy/notes.md", source)!;
  assert.equal(outside, "/workspace-copy/notes.md");
  assert.equal(containingRoot(["/workspace"], outside), undefined);
  assert.equal(resolveRelativeFileLink("../%2Ehidden/report/page.html", source), undefined);
  for (const href of ["#fragment", "https://example.com/file.md", "https://", "mailto:a@example.com", "file:///file.md", "/file.md", "//host/file.md", "%2Ffile.md", "bad%2", "bad%00file.md"]) {
    assert.equal(resolveRelativeFileLink(href, source), undefined, href);
  }
  assert.equal(resolveRelativeFileLink("note.md", ""), undefined);
});

test("assistant file links decode absolute paths and drop source locations", () => {
  for (const [href, path] of [
    [String.raw`C:\reports\a.md:12:3`, "C:\\reports\\a.md"],
    ["C:/reports/a.md:12", "C:\\reports\\a.md"],
    ["/c:/reports/a.md#L12-L20", "C:\\reports\\a.md"],
    ["/reports/검사%20결과.md#L12", "/reports/검사 결과.md"],
    ["file:///C:/reports/a.md:12:3#L12", "C:\\reports\\a.md"],
    ["file:///reports/a%23L12.md", "/reports/a#L12.md"],
    ["file://server/share/a.md#L12", "\\\\server\\share\\a.md"],
  ] as const) assert.equal(assistantFileLinkPath(href), path, href);
  for (const href of ["./a.md", "#L12", "C:a.md", "//example.com/a.md", "file://", "/a%ZZ.md", "/a%00.md", "javascript:alert(1)", "https://example.com/a.md#L12"]) {
    assert.equal(assistantFileLinkPath(href), undefined, href);
  }
});

function editorDoc(markdown: string): { baseline: TiptapJSON; doc: ProseMirrorNode; schema: ReturnType<typeof getSchema> } {
  const baseline = toTiptapDocument(loadEditableDocument(markdown));
  const schema = getSchema(editorExtensions());
  return { baseline, schema, doc: schema.nodeFromJSON(baseline) };
}

test("link target picker refuses a heading when the fragment would open a different block", () => {
  const chooseSetup = (body: string) => {
    const { doc, schema } = editorDoc(nativeSource(body));
    const candidate = referenceCandidates(doc, "setup", true).find(item => item.label === "Section reference: Setup");
    assert.ok(candidate);
    return { choice: resolveLinkTargetChoice(EditorState.create({ doc, schema }), candidate), doc };
  };
  const labeled = chooseSetup("## Sec Setup\n\n(sec-setup)=\n\n## Setup\n\nJump\n");
  const mismatch = { error: { key: "This link does not point to the selected block." } };
  assert.deepEqual(labeled.choice, mismatch);
  assert.equal(fragmentTarget(labeled.doc, "#sec-setup"), 0);
  assert.deepEqual(chooseSetup("## Sec Setup\n\n## Setup\n\nJump\n").choice, mismatch);
  const unique = chooseSetup("## Setup\n\nJump\n").choice;
  assert.ok("href" in unique);
  assert.equal(unique.href, "#sec-setup");
});

/** Apply a transaction through the structure guard and return the saved Markdown. */
function edit(markdown: string, change: (state: EditorState) => EditorState["tr"]): string {
  const { baseline, schema, doc } = editorDoc(markdown);
  let rejected = 0;
  const state = EditorState.create({ schema, doc, plugins: [structureGuardPlugin(baseline, () => rejected++)] });
  const next = state.apply(change(state));
  assert.equal(rejected, 0);
  const edits = collectSupportedEdits(loadEditableDocument(markdown), next.doc.toJSON() as TiptapJSON);
  return saveEdits(markdown, edits).markdown;
}

function range(doc: ProseMirrorNode, needle: string): { from: number; to: number } {
  let found: { from: number; to: number } | undefined;
  doc.descendants((node, position) => {
    if (found || !node.isText) return;
    const index = node.text!.indexOf(needle);
    if (index >= 0) found = { from: position + index, to: position + index + needle.length };
  });
  assert.ok(found, needle);
  return found;
}

test("Editor collection and Host replay retain whitespace-label links in structural bodies", () => {
  const link = '[Body](https://example.com/important "Keep destination")';
  for (const body of [`:::{note}\n${link}\n:::\n`, `> ${link}\n`, `3. ${link}\n`]) {
    const markdown = nativeSource(body);
    const saved = edit(markdown, state => {
      const { from, to } = range(state.doc, "Body");
      // Link marks are non-inclusive; retain the authored link while changing its label.
      return state.tr.replaceWith(from, to, state.schema.text(" ", state.doc.nodeAt(from)!.marks));
    });
    assert.equal(saved, serialize(parse(nativeSource(body.replace("Body", " ")))));
  }
});

test("paragraphs with ordinary links project to editable paragraphs with link marks", () => {
  const paragraph = toTiptapDocument(loadEditableDocument(source)).content![0];
  assert.equal(paragraph.type, "paragraph");
  assert.deepEqual(paragraph.content?.find((node) => node.text === "OpenAI")?.marks,
    [{ type: "link", attrs: { href: "https://openai.com", title: null } }]);
  assert.deepEqual(paragraph.content?.find((node) => node.text === "docs")?.marks,
    [{ type: "bold" }, { type: "link", attrs: { href: "https://a.example/docs", title: null } }]);

});

test("unchanged link paragraphs send no edit, whatever the mark nesting", () => {
  for (const markdown of [source, nativeSource("[**a**](u) and **[b](v)**\n"), nativeSource("[*x* y](u)\n")]) {
    const document = loadEditableDocument(markdown);
    const projection = toTiptapDocument(document);
    const normalized = getSchema(editorExtensions()).nodeFromJSON(projection).toJSON() as TiptapJSON;
    assert.deepEqual(collectSupportedEdits(document, normalized).paragraphs, [], markdown);
  }
});

test("links are added, retargeted, relabeled and removed through editor transactions", () => {
  const added = edit(nativeSource("See OpenAI for details.\n"), (state) => {
    const { from, to } = range(state.doc, "OpenAI");
    return state.tr.addMark(from, to, state.schema.marks.link.create({ href: "https://openai.com" }));
  });
  assert.equal(added, nativeSource("See [OpenAI](https://openai.com) for details.\n"));

  const retargeted = edit(source, (state) => {
    const { from, to } = range(state.doc, "OpenAI");
    return state.tr.addMark(from, to, state.schema.marks.link.create({ href: "https://openai.com/research" }));
  });
  assert.equal(retargeted, nativeSource("See [OpenAI](https://openai.com/research) for **bold [docs](https://a.example/docs) text**.\n"));

  const relabeled = edit(source, (state) => {
    const { from, to } = range(state.doc, "OpenAI");
    const link = state.schema.marks.link.create({ href: "https://openai.com" });
    return state.tr.insertText("the OpenAI site", from, to).addMark(from, from + "the OpenAI site".length, link);
  });
  assert.equal(relabeled, nativeSource("See [the OpenAI site](https://openai.com) for **bold [docs](https://a.example/docs) text**.\n"));

  const removed = edit(source, (state) => {
    const { from, to } = range(state.doc, "docs");
    return state.tr.removeMark(from, to, state.schema.marks.link);
  });
  assert.equal(removed, nativeSource("See [OpenAI](https://openai.com) for **bold docs text**.\n"));
});

test("fragment links stay ordinary links and cross-references stay untouched", () => {
  const markdown = nativeSource("See {eq}`eq-current`.\n\nThe [current](#eq-current) reference.\n");
  const saved = edit(markdown, (state) => {
    const { from } = range(state.doc, " reference.");
    return state.tr.insertText(" updated", from + " reference".length);
  });
  assert.equal(saved, nativeSource("See {eq}`eq-current`.\n\nThe [current](#eq-current) reference updated.\n"));
});

test("Host rejects links Core cannot preserve without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-link-save-"));
  const file = path.join(dir, "links.md");
  const markdown = nativeSource("See OpenAI.\n");
  writeFileSync(file, markdown);
  try {
    const revision = documentRevision(markdown);
    const link = (url: string): InlineContent[] =>
      [text("See "), { kind: "link", url, children: [text("OpenAI")] }, text(".")];
    for (const [url, reason] of [
      ["https://example.com/a b", /no whitespace/],
      ["https://example.com/한글", /cannot round-trip/],
    ] as const) {
      assert.throws(() => saveDocumentFile(file, { revision, paragraphs: [{ path: [1], content: link(url) }] }), reason);
      assert.equal(readFileSync(file, "utf8"), markdown);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

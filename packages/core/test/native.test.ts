import { createHash } from "node:crypto";
import { parse as parseYaml } from "yaml";
import * as core from "@litzio/core";
import type { MystDocument } from "../src/myst/tree.ts";
import { semanticFingerprint } from "../src/myst/fingerprint.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { mystParse } from "myst-parser";
import {
  authorDocument, DocumentAuthoringError, DOCUMENT_AUTHORING_LIMITS,
  createDocument, parse, serialize, getEditableDocument, NativeDocumentError, canonicalWriteIssue,
  insertHeading, insertParagraph, insertFigure, updateHeadingNumbering, removeBlock,
  updateHeadingInlineContent, updateHeadingLevel, insertFootnote, updateParagraphInlineContent, moveBlock,
  insertTarget, moveSection, removeSection, updateNodeTextAtPath, updateTableCell, mergeParagraphWithPrevious,
} from "@litzio/core";

const native = (body: string) => `---\nlitzio: 1\n---\n\n${body}`;

test("standalone HTML comments keep their source bytes when the surrounding document changes", async () => {
  const first = "  <!-- generated -->  ";
  const second = "<!--\r\n  **Markdown** -- &gt;\r\n\r\n  `code` -->\t";
  const code = "```md\n<!-- fenced -->\n```\n\n`<!-- inline code -->`";
  const document = parse(`${first}\n\nBefore\n\n${code}\n\n${second}\n`);
  const saved = serialize(updateParagraphInlineContent(document, [2], [{ kind: "text", text: "After" }]));
  assert.equal(saved, `${first}\n\nAfter\n\n${code}\n\n${second}\n`);
  assert.equal(serialize(parse(saved)), saved);
  assert.equal(serialize(parse(`${first}\n`)), `${first}\n`);
  assert.equal(serialize(parse(`${first} <!-- adjacent -->\n`)), `${first} <!-- adjacent -->\n`);
  const block = core.machineNodes(getEditableDocument(parse(saved)))[0];
  assert.equal(block.type, "htmlComment");
  assert.equal(block.source, first);
  assert.equal((await authorDocument({ inputs: [{ key: "comment", blocks: [{ kind: "htmlComment", source: second }] }] })).source, `${second}\n`);
  const withHeader = native(saved);
  assert.equal(core.LocalWriteBaseline.fromCanonical(withHeader, parse(withHeader)), undefined);
  for (const source of ["before <!-- inline --> after", "<!-- comment --> <kbd>x</kbd>", "<!-- unclosed",
    "> <!-- quote -->", "- <!-- list -->", "| A |\n| --- |\n| <!-- cell --> |"]) {
    assert.throws(() => parse(source), NativeDocumentError, source);
  }
});

test("frontmatter title alone owns the title; edits preserve body levels, labels and metadata", () => {
  const source = "---\nlitzio: 1 # marker\ntitle: IEEE 1547 · 제7장 발췌\nnumbering:\n  headings: true # sections\n  title: false\n---\n\n(clause)=\n# Power quality\n\n## Detail\n\nSee {ref}`clause`.\n";
  const original = parse(source);
  const body = getEditableDocument(original).blocks;
  assert.equal(getEditableDocument(original).title, "IEEE 1547 · 제7장 발췌");
  for (const title of ["Changed", "", null]) {
    const changed = core.updateDocumentTitle(original, title);
    const saved = serialize(changed);
    assert.deepEqual(getEditableDocument(parse(saved)).blocks, body);
    assert.equal(getEditableDocument(parse(saved)).title, title ?? undefined);
    assert.equal(serialize(parse(saved)), saved);
    assert.match(saved, /# marker/);
    assert.match(saved, /# sections/);
    assert.deepEqual(core.unresolvedReferences(changed), []);
    const headings = body.filter(block => block.block === "heading");
    assert.deepEqual(core.headingNumbers(headings, getEditableDocument(changed).headingNumbering), ["1", "1.1"]);
  }
  assert.equal(getEditableDocument(original).title, "IEEE 1547 · 제7장 발췌");
  for (const source of [native("# Existing leading H1\n"), serialize(createDocument())]) {
    assert.equal(getEditableDocument(parse(source)).title, undefined);
  }
  assert.equal(getEditableDocument(core.updateDocumentTitle(createDocument(), "Only a title")).blocks.length, 0);
});

test("single-line title boundaries preserve exact values through every metadata edit and repeated writes", () => {
  const values = ["", " ", "  first second  ", "\t한글 제목\t", '"quoted"', "it's plain", "title: value", "# heading", "null", "true", "123", "1.20", "유니코드 漢字 🙂", "A long title ".repeat(20)];
  for (const title of values) for (const titleFirst of [true, false]) {
    const fields = [`title: ${JSON.stringify(title)}`, "litzio: 1", "bibliography: [refs.bib]", "numbering: {headings: false, title: false, figure: 'Figure %s'}"];
    if (!titleFirst) fields.push(fields.shift()!);
    const original = parse(`---\n${fields.join("\n")}\n---\n\n# Body\n`);
    const edited = core.updateDocumentTitle(original, title);
    for (const changed of [edited, core.updateHeadingNumbering(edited, true), core.updateReferenceTemplates(edited, { table: "Table %s" }), core.updateBibliography(edited, ["other.bib"])]) {
      assert.equal(getEditableDocument(changed).title, title);
      const saved = serialize(changed);
      assert.equal(getEditableDocument(parse(saved)).title, title);
      assert.equal(serialize(parse(saved)), saved);
      assert.deepEqual(getEditableDocument(changed).blocks, getEditableDocument(original).blocks);
    }
    assert.equal(getEditableDocument(original).title, title);
  }
});

test("multiline and YAML block scalar titles refuse at operations, admission and final writing", () => {
  const refused = (run: () => unknown) => assert.throws(run, error => {
    const issue = core.writeIssueOf(error);
    assert.equal(issue.code, "native-metadata");
    assert.match(issue.reason, /plain string on one line/);
    assert.match(issue.action, /single-line/);
    return true;
  });
  const original = core.createDocument();
  const source = serialize(original);
  const values = ["\n", "line\n\n", "  first\n second  ", ...["\n", "\r", "\r\n", "\v", "\f", "\u0085", "\u2028", "\u2029"].map(separator => `first${separator}second`)];
  for (const title of values) {
    refused(() => core.updateDocumentTitle(original, title));
    for (const titleFirst of [true, false]) {
      const fields = [`title: ${JSON.stringify(title)}`, "litzio: 1"];
      if (!titleFirst) fields.push(fields.shift()!);
      const yaml = fields.join("\n") + "\n";
      refused(() => parse(`---\n${yaml}---\n`));
      const corrupt = structuredClone(original) as unknown as MystDocument;
      corrupt.children[0].value = yaml;
      refused(() => serialize(corrupt as never));
    }
  }
  for (const style of ["|", "|-", "|+", ">", ">-", ">+"]) for (const content of ["", "  line\n\n"]) for (const titleFirst of [true, false]) {
    const title = `title: ${style}\n${content}`;
    const yaml = titleFirst ? title + "litzio: 1\n" : "litzio: 1\n" + title;
    refused(() => parse(`---\n${yaml}---\n`));
    const corrupt = structuredClone(original) as unknown as MystDocument;
    corrupt.children[0].value = yaml;
    refused(() => serialize(corrupt as never));
  }
  assert.equal(serialize(original), source);
});

test("reference-template block scalar endings keep YAML meaning regardless of key order or metadata writes", () => {
  const expected = "Figure %s  \n\n";
  const numbering = "numbering:\n  headings: false\n  title: false\n  table: Table %s\n  figure: |+\n    Figure %s  \n\n";
  const other = 'litzio: 1\ntitle: "  File title  "\nbibliography: [refs.bib]\n';
  for (const yaml of [other + numbering, numbering + other]) {
    const document = parse(`---\n${yaml}---\n\n# Body\n`);
    assert.equal(getEditableDocument(document).referenceTemplates?.figure, expected);
    for (const changed of [document, core.updateDocumentTitle(document, "  Changed  "), core.updateHeadingNumbering(document, true), core.updateReferenceTemplates(document, { table: "Values %s" }), core.updateBibliography(document, ["other.bib"])]) {
      assert.equal(getEditableDocument(changed).referenceTemplates?.figure, expected);
      const saved = serialize(changed);
      assert.equal(getEditableDocument(parse(saved)).referenceTemplates?.figure, expected);
      assert.equal(serialize(parse(saved)), saved);
    }
  }
});

test("title refuses nonstrings and formatted inline meaning instead of flattening it", () => {
  for (const title of [null, 42, true, [], {}, "**Bold**", "*Italic*", "`Code`", "$x$", "[Link](https://example.com)", "{ref}`section`", "<em>HTML</em>"]) {
    assert.throws(() => parse(`---\nlitzio: 1\ntitle: ${JSON.stringify(title)}\n---\n`), error => {
      assert(error instanceof NativeDocumentError);
      assert.equal(error.code, "native-metadata");
      assert.match(error.message, /plain string/);
      return true;
    });
    if (title !== null) assert.throws(() => core.updateDocumentTitle(createDocument(), title as never), /plain string/);
  }
});

test("literal @ text opens, edits and writes safely for both Litzio and default MyST", () => {
  for (const input of ["Contact @kim for details.", "Contact \\@kim for details.", "@param value",
    "(@kim), @a and @username", "한글 @kim", "Hi\n@kim", "a@b.com", "https://example.com/@kim"]) {
    const document = parse(native(input + "\n"));
    const paragraph = getEditableDocument(document).blocks[0];
    assert(paragraph.block === "paragraph");
    assert.equal(paragraph.text, input.replaceAll("\\@", "@"));
    const markdown = serialize(document);
    assert.deepEqual(getEditableDocument(parse(markdown)), getEditableDocument(document));
    assert.equal(serialize(parse(markdown)), markdown);
    assert.doesNotMatch(JSON.stringify(mystParse(markdown)), /"type":"cite(?:Group)?"/);
    if (input === "a@b.com" || input.startsWith("https:")) assert.equal(markdown, native(input + "\n"));
    else assert.match(markdown, /\\@/);
  }
  const document = insertParagraph(createDocument(), 1, "Contact @kim for details.");
  assert.equal(serialize(document), "Contact \\@kim for details.\n");
  const edited = updateParagraphInlineContent(document, [1], [
    { kind: "strong", children: [{ kind: "text", text: "@param" }] },
    { kind: "text", text: " [@key, p. 3] a@b.com" },
  ]);
  assert.deepEqual(getEditableDocument(parse(serialize(edited))), getEditableDocument(edited));
  assert.doesNotMatch(JSON.stringify(mystParse(serialize(edited))), /"type":"cite(?:Group)?"/);
  for (const source of ["[@kim](https://example.com)", "[**@kim**](https://example.com)",
    "Text[^a].\n\n[^a]: Literal @param", ":::{figure} ./x.png\n\nCaption @kim\n:::"]) {
    const document = parse(native(source + "\n"));
    const markdown = serialize(document);
    assert.deepEqual(getEditableDocument(parse(markdown)), getEditableDocument(document));
    assert.doesNotMatch(JSON.stringify(mystParse(markdown)), /"type":"cite(?:Group)?"/);
    if (source.startsWith("[")) assert.equal(markdown, native(source + "\n"));
  }
});

for (const [position, separator] of [["mid-line", " "], ["soft break", "\n"], ["hard break", "\\\n"]]) {
  for (const [literal, escaped] of [["@name", "\\@name"], ["$x$", "\\$x$"]]) {
    test(`literal ${literal} after ${position} survives native Save and reopen`, () => {
      const original = parse(native("Plain.\n"));
      const content: core.InlineContent[] = position === "hard break"
        ? [{ kind: "text", text: "A" }, { kind: "break" }, { kind: "text", text: literal }]
        : [{ kind: "text", text: `A${separator}${literal}` }];
      const saved = serialize(updateParagraphInlineContent(original, [1], content));
      assert.equal(saved, native(`A${separator}${escaped}\n`));
      const reopened = parse(saved);
      const block = getEditableDocument(reopened).blocks[0];
      assert(block.block === "paragraph");
      assert.deepEqual(block.content, content);
      assert.equal(serialize(reopened), saved);
      assert.doesNotMatch(JSON.stringify(mystParse(saved)), /"type":"cite(?:Group)?"|"type":"inlineMath"/);
    });
  }
}

test("bracket citation shorthand refuses with literal guidance without changing literal @", () => {
  for (const body of ["[@key]", "[@key, p. 3]", "[@a; @b]", "[see @key, p. 3]",
    "**[@key]**", "- [@key]", "| A |\n|---|\n| [@key] |",
    "Text[^a].\n\n[^a]: [@key]", ":::{note}\n[@key]\n:::"]) {
    assert.throws(() => parse(native(body + "\n")), error => {
      assert(error instanceof NativeDocumentError);
      assert.equal(error.code, "native-content");
      assert.match(error.message, /citation shorthand/);
      assert.match(error.location.action, /escape/);
      return true;
    }, body);
  }
  // Code or math inside the brackets does not stop default MyST from reading a citation.
  for (const body of ["See [`@param`] for details.", "See [$@key$] here."]) {
    assert.match(JSON.stringify(mystParse(body)), /"type":"cite"/, body);
    assert.throws(() => parse(native(body + "\n")), /citation shorthand/, body);
  }
  for (const body of ["\\[@key]", "[\\@key]", "`[@key]`", "$[@key]$", "See \\[`@param`] here.",
    "[@key](https://example.com)", "```text\n[@key]\n```"]) {
    assert.doesNotThrow(() => parse(native(body + "\n")), body);
  }
});

test("explicit citation roles preserve kind, exact keys and groups through canonical writes", () => {
  for (const role of ["cite", "cite:t", "cite:p"]) {
    for (const keys of ["KeyA", "KeyA; 한글:key"]) {
      const document = parse(native(`{${role}}\`${keys}\`\n`));
      const block = getEditableDocument(document).blocks[0];
      assert(block.block === "paragraph");
      const canonicalRole = role === "cite" && keys.includes(";") ? "cite:t" : role;
      assert.deepEqual(block.content, [{ kind: "citation", role: canonicalRole, keys: keys.split("; ") }]);
      const markdown = serialize(document);
      assert.equal(markdown, native(`{${canonicalRole}}\`${keys.replace("; ", ",")}\`\n`));
      assert.deepEqual(getEditableDocument(parse(markdown)), getEditableDocument(document));
      assert.equal(serialize(parse(markdown)), markdown);
    }
  }
  for (const body of ["{cite:p}`{see}Key{p. 3}`", "{cite:author}`Key`", "{cite:year}`Key`",
    "{cite:p}`see [@Key, p. 3]`", "[{cite}`Key`](./url)"]) {
    assert.throws(() => parse(native(body)), Error, body);
  }
});

test("bibliography declarations validate shape without reading resources and keep original spelling", () => {
  const source = "---\nlitzio: 1\n# Shared bibliography\nbibliography:\n  - ../refs.bib\n  - ./자료/standards.bib\nnumbering:\n  headings: true\n  title: false\n---\n\nBody.\n";
  const document = parse(source);
  assert.equal(serialize(document), source);
  assert.equal(serialize(updateParagraphInlineContent(document, [1], [{ kind: "text", text: "Edited." }])), source.replace("Body.", "Edited."));
  for (const value of ["refs.bib", "[]", "null", "[null]", "[1]", "[{title: Book}]", "[refs.bib, refs.bib]",
    "[refs.bib, ./refs.bib]", "[a/../refs.bib, refs.bib]", "['']", "[' refs.bib']", "[/refs.bib]",
    "['C:/refs.bib']", "['C:refs.bib']", "['\\\\server\\refs.bib']", "['refs\\a.bib']", "['https://host/refs.bib']",
    "['*.bib']", "['ref?.bib']", "['[ab].bib']", "['{a,b}.bib']", "['@(a|b).bib']", "['+(a|b).bib']", "['refs.json']", "['refs.bib/']"]) {
    assert.throws(() => parse(`---\nlitzio: 1\nbibliography: ${value}\n---\n`), error => {
      assert(error instanceof NativeDocumentError);
      assert.equal(error.code, "native-metadata");
      return true;
    }, value);
  }
  assert.throws(() => parse("---\nlitzio: 1\nbibliography: [a.bib]\nbibliography: [b.bib]\n---\n"), /Invalid native frontmatter/);
});

test("native admission accepts optional YAML and checks its complete contract when present", () => {
  for (const source of ["---\nlitzio: 1\nlitzio: 1\n---\n", "---\nlitzio: [\n---\n", "---\n- litzio: 1\n---\n",
    "---\nlitzio: 1\n? [author]\n: Title\n---\n", "---\nlitzio: 1\nnumbering: true\n---\n",
    "---\nlitzio: 1\nnumbering:\n  headings: true\n  heading_1: 3\n---\n",
    "---\nlitzio: 1\nnumbering:\n  title: true\n---\n", "---\nlitzio: 1\n"]) {
    assert.throws(() => parse(source), NativeDocumentError, source);
  }
  const marked = native("# Title\n");
  assert.equal(serialize(parse(`\uFEFF${marked.replaceAll("\n", "\r\n")}`)), marked);
});

test("metadata occupies block zero even when no frontmatter is written", () => {
  const source = "# Heading\n\nBody.\n";
  const document = parse(source);
  assert.deepEqual(getEditableDocument(document).blocks.map(block => block.path), [[1], [2]]);
  assert.throws(() => core.removeBlock(document, 0), /body blocks start at 1/);
  assert.equal(getEditableDocument(document).title, undefined);
  assert.equal(serialize(parse("")), "\n");
  assert.equal(serialize(core.updateDocumentTitle(document, null)), source);
  const bodyEdit = serialize(updateParagraphInlineContent(document, [2], [{ kind: "text", text: "Edited." }]));
  assert.equal(bodyEdit, source.replace("Body.", "Edited."));
  assert.equal(serialize(parse(bodyEdit)), bodyEdit);
  const firstTitle = serialize(core.updateDocumentTitle(document, "Document title"));
  const firstStatus = serialize(core.updateDocumentStatus(document, "draft"));
  assert.equal(firstTitle, `---\ntitle: Document title\n---\n\n${source}`);
  assert.equal(firstStatus, `---\nstatus: draft\n---\n\n${source}`);
  for (const saved of [firstTitle, firstStatus]) assert.equal(serialize(parse(saved)), saved);
});

test("native open and title-only save preserve the first list item's dashes", () => {
  for (const [source, body] of [
    ["- x--\n", "- x--\n"],
    ["- x--\n\n[x][ref]\n\n[ref]: /target\n", "- x--\n\n[x](/target)\n"],
  ]) {
    const { document, canonicalMarkdown } = core.parseWithCanonicalMarkdown(source);
    const saved = serialize(core.updateDocumentTitle(document, "x"));
    assert.equal(saved, `---\ntitle: x\n---\n\n${body}`);
    assert.equal(canonicalMarkdown, body);
    const reopened = parse(saved);
    assert.equal(getEditableDocument(reopened).title, "x");
    assert.equal(serialize(reopened), saved);
  }
});

test("document frontmatter does not consume dash-prefixed MyST callout text", () => {
  const header = "---\ntitle: x\n---\n\n";
  for (const [body, text] of [
    ["::::{note}\n---text\n::::\n", "---text"],
    ["::::{note}\n---text [x][ref]\n::::\n\n[ref]: /target\n", "---text x"],
  ]) {
    const saved = serialize(parse(header + body));
    const reopened = parse(saved);
    const model = getEditableDocument(reopened);
    assert.equal(model.title, "x");
    const [callout] = model.blocks;
    assert.equal(callout.block, "admonition");
    assert.equal(callout.text, text);
    assert.equal(serialize(reopened), saved);
  }
  // A bare delimiter inside a callout is a divider. The divider and paragraph
  // exceed the native callout shape and must be refused rather than swallowed.
  assert.throws(() => parse(header + "::::{note}\n---\ntext\n::::\n"),
    (error: unknown) => core.writeIssueOf(error).code === "native-content");
});

test("applying a body-only user template leaves no frontmatter on creation or resave", () => {
  const source = "Body.\n";
  const template = core.updateTemplateMetadata(parse(source), { name: "Body only", description: "" });
  const created = core.createDocumentFromTemplate(parse(serialize(template)));
  const saved = serialize(created);
  assert.equal(saved, source);
  assert.equal(serialize(parse(saved)), saved);
});

test("removing the last metadata field omits the header on save and resave", () => {
  const source = "Body.\n";
  for (const [field, remove] of [
    ["title: Old", core.updateDocumentTitle],
    ["{title: Old}", core.updateDocumentTitle],
    ["status: draft", core.updateDocumentStatus],
  ] as const) {
    const document = parse("---\n" + field + "\n---\n\n" + source);
    const saved = serialize(remove(document, null));
    assert.equal(saved, source);
    assert.equal(serialize(parse(saved)), saved);
  }
});

test("removing metadata leaves other tools' fields and their source intact", () => {
  const remaining = "---\nmask: 0x1F   # original\n---\n\nBody.\n";
  const source = remaining.replace("mask:", "title: Old\nmask:");
  const saved = serialize(core.updateDocumentTitle(parse(source), null));
  assert.equal(saved, remaining);
  assert.equal(serialize(parse(saved)), saved);
});

test("existing litzio fields preserve their exact lines regardless of value", () => {
  for (const field of ["litzio: 1 # original", "litzio: '1'   # quoted", "litzio: 2", "litzio: {version: 2}"]) {
    const source = `---\n${field}\n---\n\nBody.\n`;
    const document = parse(source);
    assert.equal(serialize(document), source);
    const saved = serialize(core.updateDocumentStatus(document, "draft"));
    assert.equal(saved, source.replace(`${field}\n`, `${field}\nstatus: draft\n`));
    assert.equal(serialize(parse(saved)), saved);
  }
  const flow = parse("---\n{litzio: 0x1F, title: Old}\n---\n\nBody.\n");
  assert.throws(() => core.updateDocumentStatus(flow, "draft"), /fields of other tools keep their source/);
});

test("frontmatter fields of other tools keep their exact source through body and metadata edits", () => {
  // Comments, quoting, block scalars, nested values and trailing spaces that a whole-YAML write would respell.
  const before = "# Site settings\nlayout: post   \ntags: [draft, \"a: b\"]\nsummary: |\n  Line one\n    indented\n";
  const after = "excerpt: >-\n  A folded value longer than the eighty columns at which a YAML writer would fold it again.\n" +
    "author:\n  name: 'Kim'\n  links:\n    - https://example.com # home\n    - mail\ndate: 2024-01-01\n";
  const sources = [`---\nlitzio: 1\n${before}${after}---\n\n# Heading\n\nBody.\n`,
    `---\nlitzio: 1\n${before}title: Old # kept\n${after}---\n\n# Heading\n\nBody.\n`,
    // A blank line before the closing marker stays after a new key.
    `---\nlitzio: 1\n${before}${after}\n---\n\n# Heading\n\nBody.\n`];
  const edits: ((document: core.Document) => core.Document)[] = [
    document => updateParagraphInlineContent(document, [2], [{ kind: "text", text: "Edited." }]),
    document => core.updateDocumentTitle(document, "New: title"),
    document => core.updateDocumentTitle(document, null),
    document => core.updateDocumentStatus(document, "draft"),
    document => updateHeadingNumbering(document, true),
  ];
  for (const source of sources) {
    let document = parse(source);
    for (const edit of [...edits, edits[1]]) {
      document = edit(document);
      const saved = serialize(document);
      assert.ok(saved.includes(`\n${before}`) && saved.includes(after), saved);
      assert.equal(serialize(parse(saved)), saved);
    }
    assert.equal(getEditableDocument(document).title, "New: title");
  }
  assert.equal(serialize(core.updateDocumentTitle(parse(sources[1]), "New")), sources[1].replace("title: Old", "title: New"));

  // A flow mapping has no lines of its own per key. With Litzio's fields only, the whole YAML is written.
  const flow = parse("---\n{title: Old}\n---\n\nBody.\n");
  const saved = serialize(core.updateDocumentStatus(flow, "draft"));
  assert.deepEqual(parseYaml(saved.split("---\n")[1]), { title: "Old", status: "draft" });
  assert.equal(serialize(parse(saved)), saved);
});

test("values of other tools' frontmatter fields are never rewritten through their YAML reading", () => {
  // A JavaScript number, a YAML 1.2 reading or a writer's default spelling would change each of these.
  const values = "id: 9007199254740993\nratio: 1.0\nlarge: 1e3\nmask: 0x1F\nmode: 0o17\nday: 2024-01-01\n" +
    "at: 2024-01-01T10:00:00+09:00\nempty: ~\nnone: null\nflag: yes\noff: no\n";
  const block = `---\nlitzio: 1\n${values}---\n\nBody.\n`;
  for (const edit of [(document: core.Document) => core.updateDocumentStatus(document, "draft"),
    (document: core.Document) => core.updateDocumentTitle(document, "New"), (document: core.Document) => updateHeadingNumbering(document, true)]) {
    const saved = serialize(edit(parse(block)));
    assert.ok(saved.startsWith(`---\nlitzio: 1\n${values}`), saved);
    assert.equal(serialize(parse(saved)), saved);
  }
  // A flow mapping cannot keep their lines, so a metadata edit refuses instead of writing other values.
  const flow = parse(`---\n{litzio: 1, ${values.trimEnd().split("\n").join(", ")}}\n---\n\nBody.\n`);
  for (const edit of [() => core.updateDocumentStatus(flow, "draft"), () => core.updateDocumentTitle(flow, "New")]) {
    assert.throws(edit, (error: unknown) => core.writeIssueOf(error).code === "native-metadata");
  }
  assert.equal(serialize(updateParagraphInlineContent(flow, [1], [{ kind: "text", text: "Edited." }])).split("---\n")[1],
    `{litzio: 1, ${values.trimEnd().split("\n").join(", ")}}\n`);
});

test("Litzio's own field names keep their rules when another tool uses them differently", () => {
  for (const field of ["title: |\n  Block title\n", "status: deprecated\n", "template: post\n"]) {
    assert.throws(() => parse(`---\nlitzio: 1\nlayout: post\n${field}---\n`), (error: unknown) =>
      error instanceof NativeDocumentError && error.code === "native-metadata", field);
  }
});

test("native admission refuses unused link definitions but keeps resolved reference links", () => {
  const unused = "# Runbook\n\nFix typo.\n\n[backup-console]: https://ops.example.org/recovery\n";
  assert.throws(() => parse(unused), error => {
    const issue = core.writeIssueOf(error);
    return issue.code === "invalid-reference" && issue.line === 5 && /backup-console/i.test(issue.reason);
  });
  const used = unused.replace("Fix typo.", "Open [the backup console][Backup-Console].");
  assert.equal(serialize(parse(used)), "# Runbook\n\nOpen [the backup console](https://ops.example.org/recovery).\n");
  const definition = "[site]: https://example.com\n";
  // Equal URLs do not demonstrate that this particular definition was used.
  for (const source of [
    `See [the site](https://example.com).\n\n${definition}`,
    `See [site].\n\n${definition}[SITE]: https://else.example\n`,
    `:::{note}\nSee [site].\n\n${definition}[other]: https://example.com\n:::\n`,
  ]) {
    assert.throws(() => parse(source), error => core.writeIssueOf(error).code === "invalid-reference", source);
  }
  assert.equal(serialize(parse(`:::{note}\nSee [site][].\n\n${definition}:::\n`)), "> [!NOTE]\n> See [site](https://example.com).\n");
  const alert = `> [!NOTE]\n> See [site].\n\n${definition}`;
  assert.equal(serialize(parse(alert)), "> [!NOTE]\n> See [site](https://example.com).\n");
  const fenced = `Body.\n\n\`\`\`text\n${definition}\`\`\`\n`;
  assert.equal(serialize(parse(fenced)), fenced);
});

test("native admission rejects unsupported structure instead of projecting partial documents", () => {
  for (const body of ["Text ![inline](./x.png).\n", "[![linked](./x.png)](./y)\n", "![one](a.png)\n![two](b.png)\n",
    "![titled](./x.png \"A title\")\n", "![reference][img]\n\n[img]: ./x.png\n", "1. [x] task\n",
    "> One.\n>\n> Two.\n", ":::{note}\n# Nested\n:::\n", "Text {kbd}`Ctrl`.\n",
    "## See {ref}`Custom <target>`\n", "[a](./same)[b](./same)\n", "| A |\n|---|\n| ![x](./x.png) |\n",
    "Text[^a].\n\n[^a]: One.\n\n    Two.\n", ":::{figure} ./x.png\n:width: 100px\n:::\n",
    "```{math}\n:enumerated: false\nx\n```\n",
    "```{code-block} python\n:enumerator: 17\n\nprint(1)\n```\n",
    ":::{figure}\n\n```{mermaid}\n:enumerator: 17\n\ngraph LR; A-->B\n```\n:::\n"]) {
    assert.throws(() => parse(native(body)), NativeDocumentError, body);
  }
});

test("GitHub alerts share existing admonition meaning and keep literal quotes and MyST variants distinct", () => {
  const source = native("> [!NOTE]\n> **Note.**\n\n> [!TIP]\n> $x$\n\n> [!IMPORTANT]\n> Important.\n\n" +
    "> [!WARNING]\n> Warning.\n\n> [!CAUTION]\n> Danger.\n\n:::{caution}\nMyST caution.\n:::\n\n" +
    "> \\[!NOTE]\n> Someone quoted the marker.\n");
  const doc = parse(source);
  assert.deepEqual(getEditableDocument(doc).blocks.map(block => block.block === "admonition" ? block.variant : block.block),
    ["note", "tip", "important", "warning", "danger", "caution", "quote"]);
  assert.equal(serialize(doc), source);
  assert.equal(serialize(parse(serialize(doc))), source);
  for (const body of ["> [!NOTE]\n> First.\n>\n> Second.\n", "> [!NOTE]\n> - Item\n",
    ":::{note} Custom title\n\nBody.\n:::\n", ":::{note}\nOne.\n\nTwo.\n:::\n"]) {
    assert.throws(() => parse(native(body)), NativeDocumentError, body);
  }
});

test("native admonitions refuse unsupported options before canonical writing can drop them", () => {
  for (const body of [
    ":::{note}\n:class: x\n\nBody.\n:::\n",
    ":::{note}\n:title: nested\n\nBody.\n:::\n",
    ":::{note}\n---\ntitle: nested\n---\n\nBody.\n:::\n",
    "```{note}\n---\nclass: x\n---\n\nBody.\n```\n",
    "```{note}\n---\ntitle: nested\n---\n\nBody.\n```\n",
    ":::{note}\n---\nconstructor: x\n---\n\nBody.\n:::\n",
  ]) {
    assert.throws(() => parse(body), { name: "NativeDocumentError", code: "native-content" }, body);
  }
});

test("an image that a bare Markdown image cannot keep stays a Figure without dropping other conventions or the fast-save baseline", () => {
  // Korean and space paths read back percent-encoded or not as an image.
  const source = native("# T\n\nFirst ~~struck~~.\n\n:::{figure} ./그림 1.png\n:::\n\n:::{figure} ./사진.png\n:alt: 사진\n:::\n\n" +
    "![](./plain.png)\n\n> [!NOTE]\n> Keep.\n\nLast.\n");
  const saved = serialize(parse(source));
  assert.equal(saved, source);
  assert.ok(core.LocalWriteBaseline.fromCanonical(saved, parse(saved)));
  assert.equal(serialize(parse(saved)), saved);
});

test("a Markdown fragment reads as the body of an opened document, with endnotes apart", () => {
  const body = "# 측정시스템 분석\n\n## 발표 흐름\n\n1. **MSA 목적:** 측정값 신뢰\n2. **반복성:** 같은 사람\n\n| A | B |\n|---|:-:|\n| `x` | [y](https://example.com) |\n\n오늘은 **측정**을 설명합니다[^n].\n\n[^n]: 주석.\n";
  const fragment = core.readMarkdownFragment(body.replace(/\n/g, "\r\n"));
  const opened = getEditableDocument(parse(native(body))).blocks;
  assert.ok(fragment);
  assert.deepEqual(fragment.blocks, opened.filter(block => block.block !== "footnote"));
  assert.deepEqual(fragment.footnotes, [{ label: "n", content: [{ kind: "text", text: "주석." }] }]);
  assert.equal(fragment.formatted, true);
});

test("a Markdown fragment counts as formatted only from visible Markdown syntax", () => {
  for (const text of ["First line\nsecond line\n\nThird & last", "Intro\n\n    four-space indented text", "Trailing spaces  \nbreak the line"]) {
    assert.equal(core.readMarkdownFragment(text)?.formatted, false, text);
  }
  for (const text of ["# Title", "- item", "2. item", "> quote", "```\ncode\n```", "---", "a **b**", "a *b*", "a `b`", "[a](https://example.com)"]) {
    assert.equal(core.readMarkdownFragment(text)?.formatted, true, text);
  }
});

test("a Markdown fragment is read all or nothing", () => {
  // Read only when the whole text opens as a native document body.
  for (const text of [":::{note}\nhi\n:::\n\n**b**", "[x](https://example.com) and T[^1]\n\n[^1]: Note.", "# 측정\n\n1. **a:** b\n2. **c:** d\n\n오늘은 **x**입니다.",
    "# Kept\n\n- [ ] task\n- [x] done"]) {
    assert.ok(core.readMarkdownFragment(text), text);
  }
  for (const text of [
    // Native admission or the canonical round-trip refuses part of it.
    "# Kept\n\n1. [x] task", "# Kept\n\n- [ ] task\n- plain", "**Rich**\n\n:::{table}\n:widths: 1 2\n\n| A | B |\n| - | - |\n:::", "**a** [@key]", "**a**\n\n[^x]: orphan", "**a**\n\n<div>raw</div>",
    // The parse consumes it without editable content: link reference definitions (used or not,
    // at any depth), comments and block breaks.
    "**a** [x][r]\n\n[r]: https://example.com", "> Quote\n>\n> [unused]: https://example.com \"Keep\"",
    ":::{note}\nText\n\n[unused]: https://example.com \"Keep\"\n:::", "**a**\n\n% hidden\n\nb", "**a**\n\n+++ {\"m\": 1}\n\nb",
    // A leading thematic break is read by the same parse as the rest, not as front matter.
    "---\n[r]: https://example.com\n---\n\n**b**",
  ]) {
    assert.equal(core.readMarkdownFragment(text), undefined, text);
  }
});

test("canonical write keeps its bytes for colon fences, block breaks and comments inside other syntax", () => {
  // Pasting adds no writer rule: these bytes are what canonical write already produced.
  for (const body of ["# ::: heading\n", "| A |\n| --- |\n| ::: |\n", "> [!NOTE]\n> **::: body**\n",
    "H{sub}`::: example`\n", "[:::x](https://e.com)\n", "x :::\n", "**a** :::b\n", ":::{table} ::: Caption\n\n| A |\n| - |\n| x |\n:::\n",
    "# +++ heading\n", "# % heading\n", "**+++** x\n", "**% x**\n", "a % b +++ c (l)=\n", "(lab)= x\n", "cost $5 and $6 here\n"]) {
    assert.equal(serialize(parse(native(body))), native(body), body);
  }
});

test("native table directives reject source options before the parser can discard them", async (t) => {
  for (const caption of ["", " Values"]) {
    for (const options of [":align: left", ":widths: 1 2", ":unknown: value", "---\nalign: left\n---",
      ...["constructor", "__proto__", "toString", "hasOwnProperty"].flatMap(name => [
        `:${name}: value`, `---\n${name}: value\n---`,
      ])]) {
      await t.test(`${caption || "no caption"}: ${options}`, () => {
        const source = native(`:::{table}${caption}\n${options}\n\n| A | B |\n|---|---|\n| x | y |\n:::\n`);
        assert.throws(() => parse(source), (error) => {
          assert(error instanceof NativeDocumentError);
          assert.equal(error.code, "native-content");
          return true;
        });
      });
    }
    for (const name of ["name", "label"]) {
      const source = native(`:::{table}${caption}\n:${name}: values\n\n| A | B |\n|:---|---:|\n| x | y |\n:::\n`);
      const document = parse(source);
      const saved = serialize(document);
      assert.match(saved, /:name: values/);
      assert.deepEqual(getEditableDocument(parse(saved)), getEditableDocument(document));
      assert.equal(serialize(parse(saved)), saved);
    }
  }
});

test("native tables admit only GFM and the table directive", async (t) => {
  for (const caption of ["", " Values"]) {
    for (const unknown of ["", ":unknown: value\n"]) {
      for (const body of [
        `:::{csv-table}${caption}\n:header: A, B\n${unknown}\n1,2\n:::\n`,
        `:::{list-table}${caption}\n:header-rows: 1\n${unknown}\n* -\n  -\n:::\n`,
      ]) await t.test(body, () => assert.throws(() => parse(native(body)), NativeDocumentError));
    }
    const grid = "| A | B |\n|:---|---:|\n| x | y |\n";
    for (const body of [grid, `:::{table}${caption}\n\n${grid}:::\n`]) {
      const document = parse(native(body));
      const saved = serialize(document);
      assert.deepEqual(getEditableDocument(parse(saved)), getEditableDocument(document));
      assert.equal(serialize(parse(saved)), saved);
    }
  }
});

test("native supported semantics accept alternative spellings and preserve snapshot paths", () => {
  const body = "Title\n=====\n\nA **bold** [link](./x) and $y$.\n\n- item\n  - nested\n\n> Quote.\n\n---\n\n:::{note}\nNote.\n:::\n\n```ts\nconst n = 1;\n```\n\n| A | B |\n|:--|--:|\n| x | y |\n\nSee[^a] and {ref}`later`.\n\n[^a]: A note.\n";
  const document = parse(native(body));
  const blocks = getEditableDocument(document).blocks;
  assert.deepEqual(blocks[0].path, [1]);
  assert.equal(blocks[0].block, "heading");
  const markdown = serialize(document);
  assert.match(markdown, /# Title/);
  assert.equal(serialize(parse(markdown)), markdown);
  assert.deepEqual(getEditableDocument(parse(markdown)), getEditableDocument(document));
});

test("creation and authoring omit the format marker and support empty Figures and unresolved references", () => {
  const empty = createDocument();
  assert.equal(serialize(empty), "\n");
  const divider = core.insertDivider(empty, 1);
  assert.equal(serialize(divider), "***\n");
  assert.equal(serialize(parse(serialize(divider))), "***\n");
  assert.deepEqual(getEditableDocument(empty).blocks, []);
  let document = insertHeading(empty, 1, 1, "Title");
  document = insertParagraph(document, 2, "Body.");
  document = insertFigure(document, 3, { imageUrl: "", imageAlt: "", caption: "" });
  document = updateHeadingInlineContent(document, [1], [{ kind: "text", text: "Updated title" }]);
  document = updateHeadingLevel(document, [1], 1, 2);
  document = insertFootnote(document, [2], 5, [{ kind: "text", text: "Note." }]);
  const heading = getEditableDocument(document).blocks[0];
  assert.equal(heading.block, "heading");
  assert(heading.block === "heading");
  assert.equal(heading.text, "Updated title");
  assert.equal(heading.level, 2);
  document = updateHeadingNumbering(document, true);
  const orphan = updateParagraphInlineContent(document, [2], [{ kind: "text", text: "Body." }]);
  assert.throws(() => serialize(moveBlock(orphan, 2, 1)), /has no reference/);
  const source = serialize(document);
  assert.match(source, /^---\nnumbering:\n  headings: true\n  title: false\n---/);
  assert.equal(serialize(parse(source)), source);
  assert.equal(canonicalWriteIssue(document), undefined);
  assert.throws(() => removeBlock(document, 0), /block 0 is the document metadata; body blocks start at 1/);
});

test("body operations reject metadata indices and paths before mutation or round-trip checks", () => {
  const empty = createDocument();
  const document = parse(native("# Title\n\nBody.\n"));
  const message = "block 0 is the document metadata; body blocks start at 1";
  for (const operation of [
    () => insertParagraph(empty, 0, "Hello"),
    () => insertHeading(empty, 0, 1, "Title"),
    () => insertTarget(document, 0, "intro"),
    () => moveBlock(document, 0, 1),
    () => moveBlock(document, 1, 0),
    () => mergeParagraphWithPrevious(document, [0]),
    () => updateNodeTextAtPath(document, [0], "1", "2"),
    () => updateNodeTextAtPath(document, [0, 0], "1", "2"),
    () => updateTableCell(document, [0, 0, 0], "Cell"),
    () => insertFootnote(document, [0], 0, [{ kind: "text", text: "Note" }]),
    () => moveSection(document, 0, 3),
    () => moveSection(document, 1, 0),
    () => removeSection(document, 0),
  ]) assert.throws(operation, { message });
  assert.throws(() => mergeParagraphWithPrevious(parse(native("Body.\n")), [1]), /merge requires a previous paragraph/);
  assert.equal(serialize(document), native("# Title\n\nBody.\n"));
});

const filledText = [{ kind: "text" as const, text: "Filled" }];
function assertStableEmpty(document: ReturnType<typeof core.createDocument>) {
  const source = core.serialize(document);
  const reopened = core.parse(source);
  assert.deepEqual(semanticFingerprint(reopened as unknown as MystDocument), semanticFingerprint(document as unknown as MystDocument));
  assert.deepEqual(core.getEditableDocument(reopened), core.getEditableDocument(document));
  assert.equal(core.serialize(reopened), source);
  return source;
}
test("empty and whitespace-only structural elements insert, fill, clear and reopen without losing structure", () => {
  const emptyContents: core.InlineContent[][] = [
    [], [{ kind: "text", text: " " }], [{ kind: "text", text: "\t\r\n\u00a0\u2003\ufeff" }],
    [{ kind: "break" }], [{ kind: "break" }, { kind: "text", text: " " }, { kind: "break" }],
    ...(["strong", "emphasis", "delete", "subscript", "superscript"] as const).map(kind =>
      [{ kind, children: [{ kind: "text" as const, text: " \t " }] }]),
    [{ kind: "strong", children: [{ kind: "emphasis", children: [{ kind: "break" }, { kind: "text", text: " " }] }] }],
  ];
  for (const content of emptyContents) {
    for (const variant of core.ADMONITION_VARIANTS) {
      const empty = core.insertAdmonition(core.createDocument(), 1, variant, []);
      assert.equal(assertStableEmpty(core.insertAdmonition(core.createDocument(), 1, variant, content)), assertStableEmpty(empty));
      assert.match(assertStableEmpty(empty), new RegExp(":::\\{" + variant + "\\}\\n:::"));
      const filled = core.updateAdmonitionInlineContent(empty, [1], filledText);
      assertStableEmpty(filled);
      assert.equal(assertStableEmpty(core.updateAdmonitionInlineContent(filled, [1], content)), assertStableEmpty(empty));
    }
    const quote = core.insertQuote(core.createDocument(), 1, []);
    assert.equal(assertStableEmpty(core.insertQuote(core.createDocument(), 1, content)), assertStableEmpty(quote));
    assert.match(assertStableEmpty(quote), />\n$/);
    assert.equal(assertStableEmpty(core.updateQuoteInlineContent(core.updateQuoteInlineContent(quote, [1], filledText), [1], content)), assertStableEmpty(quote));
    for (const ordered of [false, true]) {
      const list = { ordered, ...(ordered ? { start: 3 } : {}), items: [
        { content: [] }, { content: [], list: { ordered: false, items: [{ content: [] }] } },
      ] };
      const empty = core.insertList(core.createDocument(), 1, list);
      const whitespaceList = { ...list, items: [
        { content }, { content, list: { ordered: false, items: [{ content }] } },
      ] };
      assert.equal(assertStableEmpty(core.insertList(core.createDocument(), 1, whitespaceList)), assertStableEmpty(empty));
      assertStableEmpty(empty);
      const filled = core.updateList(empty, [1], { ...list, items: [{ content: filledText }] });
      assertStableEmpty(filled);
      assert.equal(assertStableEmpty(core.updateList(filled, [1], whitespaceList)), assertStableEmpty(empty));
    }
  }
});

test("structural whitespace normalization preserves visible text and semantic-only inline content", () => {
  const document = core.parse(native("After[^note].\n\n[^note]: Note.\n"));
  const original = core.serialize(document);
  const contents: core.InlineContent[][] = [
    [{ kind: "text", text: "Keep   spacing" }],
    ...[" ", "\t", "\n"].map(text => [{ kind: "link" as const, url: "https://example.com/important", title: "Keep destination", children: [{ kind: "text" as const, text }] }]),
    [{ kind: "link", url: "https://example.com/important", children: [{ kind: "break" }] }],
    [{ kind: "math", value: "x" }], [{ kind: "code", value: "x" }],
    [{ kind: "reference", role: "eq", label: "eq-pending" }], [{ kind: "footnote", label: "note" }],
    ...(["cite", "cite:t", "cite:p"] as const).map(role => [{ kind: "citation" as const, role, keys: ["Alpha"] }]),
    [{ kind: "strong", children: [{ kind: "citation", role: "cite:p", keys: ["Alpha"] }] }],
  ];
  for (const content of contents) {
    const note = core.insertAdmonition(document, 1, "note", content);
    const quote = core.insertQuote(document, 1, content);
    const list = { ordered: false, items: [{ content, list: { ordered: true, start: 3, items: [{ content }] } }] };
    const insertedList = core.insertList(document, 1, list);
    for (const next of [note, core.updateAdmonitionInlineContent(note, [1], content),
      quote, core.updateQuoteInlineContent(quote, [1], content)]) {
      assertStableEmpty(next);
      const block = core.getEditableDocument(next).blocks[0];
      assert(block.block === "admonition" || block.block === "quote");
      assert.deepEqual(block.content, content);
    }
    for (const next of [insertedList, core.updateList(insertedList, [1], list)]) {
      assertStableEmpty(next);
      assert.deepEqual(core.getEditableDocument(next).blocks[0], { block: "list", path: [1], loose: true, ...list });
    }
    assert.equal(core.serialize(document), original);
  }
});

test("generic text replacements retain whitespace-label links and their destination data", () => {
  const link = '[Body](https://example.com/important "Keep destination")';
  for (const body of [`:::{note}\n${link}\n:::\n`, `> ${link}\n`, `3. Parent\n   * ${link}\n`]) {
    const document = core.parse(native(body));
    const original = core.serialize(document);
    const expected = core.serialize(core.parse(native(body.replace("Body", " "))));
    for (const run of [() => core.replaceText(document, "Body", " "),
      () => core.updateNodeTextAtPath(document, [1], "Body", " ")]) {
      assert.equal(assertStableEmpty(run()), expected);
      assert.equal(core.serialize(document), original);
    }
  }
});

test("unrepresentable whitespace-label link formatting fails closed with corrective guidance", () => {
  const content: core.InlineContent[] = [{ kind: "link", url: "https://example.com/important", title: "Keep destination",
    children: [{ kind: "strong", children: [{ kind: "text", text: " " }] }] }];
  const document = core.parse(native(':::{note}\n[**Body**](https://example.com/important "Keep destination")\n:::\n\n> [**Body**](https://example.com/important "Keep destination")\n\n* [**Body**](https://example.com/important "Keep destination")\n'));
  const original = core.serialize(document);
  for (const run of [
    () => core.insertAdmonition(document, 4, "note", content),
    () => core.updateAdmonitionInlineContent(document, [1], content),
    () => core.insertQuote(document, 4, content),
    () => core.updateQuoteInlineContent(document, [2], content),
    () => core.insertList(document, 1, { ordered: false, items: [{ content }] }),
    () => core.updateList(document, [3], { ordered: false, items: [{ content }] }),
    () => core.replaceText(document, "Body", " "),
    () => core.updateNodeTextAtPath(document, [2, 0, 0, 0, 0], "Body", " "),
  ]) {
    assert.throws(() => core.serialize(run()), error => {
      const issue = core.writeIssueOf(error);
      assert.match(issue.reason, /cannot.*(?:round-trip|preserved)/);
      assert.match(issue.action, /simplify or replace/);
      return true;
    });
    assert.equal(core.serialize(document), original);
  }
});

test("generic text replacements normalize only supported structural bodies, including nested list items", () => {
  const cases = [
    { body: ":::{note}\n**Body**\n:::\n", empty: ":::{note}\n:::\n", paths: [[1], [1, 0], [1, 0, 0, 0]] },
    { body: "> Body\n", empty: ">\n", paths: [[1], [1, 0], [1, 0, 0]] },
    { body: "3. Body\n   * Keep\n   * Body\n4. {cite}`Alpha`\n", empty: "3.\n   * Keep\n   *\n4. {cite}`Alpha`\n", paths: [[1]] },
  ];
  for (const { body, empty, paths } of cases) {
    const document = core.parse(native(body));
    const original = core.serialize(document);
    const expected = core.serialize(core.parse(native(empty)));
    for (const whitespace of ["", " ", "\t\n", "\u00a0"]) {
      for (const path of paths) {
        const edited = core.updateNodeTextAtPath(document, path, "Body", whitespace);
        assert.equal(assertStableEmpty(edited), expected);
      }
      let edited = document;
      // replaceText changes the first matching paragraph; update-node-text can address a whole list.
      for (let index = 0; index < (body.startsWith("3.") ? 2 : 1); index++) {
        edited = core.replaceText(edited, "Body", whitespace);
      }
      assert.equal(assertStableEmpty(edited), expected);
      assert.equal(core.serialize(document), original);
    }
  }
  for (const body of ["## Body\n", "A[^note].\n\n[^note]: Body\n"]) {
    const document = core.parse(native(body));
    const original = core.serialize(document);
    const path = body.startsWith("##") ? [1] : [2];
    for (const whitespace of ["", " "]) {
      for (const run of [() => core.replaceText(document, "Body", whitespace),
        () => core.updateNodeTextAtPath(document, path, "Body", whitespace)]) {
        if (whitespace === "") assert.throws(() => core.serialize(run()));
        else {
          const edited = run();
          assertStableEmpty(edited);
          const block = core.getEditableDocument(edited).blocks.find(block => block.path[0] === path[0]);
          assert(block && "content" in block);
          assert.deepEqual(block.content, [{ kind: "text", text: " " }]);
        }
        assert.equal(core.serialize(document), original);
      }
    }
  }
});
test("empty labeled equations retain identity and numbering through notation changes", () => {
  for (const label of ["", "eq-empty", "식-A"]) {
    let empty = core.insertEquation(core.createDocument(), 1, "");
    if (label) empty = core.updateLabel(empty, [1], label);
    assert.match(assertStableEmpty(empty), /\$\$\n\$\$/);
    assert.deepEqual(core.targetNumbers(core.getEditableDocument(core.insertEquation(empty, 2, "y")).blocks.map(core.blockTargets)), [{ equation: 1 }, { equation: 2 }]);
    if (label) assertStableEmpty(core.updateLabel(core.parse(assertStableEmpty(empty)), [1], "renamed"));
    const filled = core.updateEquationLatex(core.parse(assertStableEmpty(empty)), [1], "", "x^2");
    assert.match(assertStableEmpty(filled), label ? /```\{math\}/ : /\$\$\nx\^2\n\$\$/);
    assert.equal(assertStableEmpty(core.updateEquationLatex(filled, [1], "x^2", "")), assertStableEmpty(empty));
  }
});

test("display math uses dollar fences when they preserve the complete LaTeX", () => {
  for (const [latex, body] of [
    ["a\nb", "$$\na\nb\n$$\n"],
    ["a\n\nb", "```{math}\na\n\nb\n```\n"],
    ["a $$\nb", "```{math}\na $$\nb\n```\n"],
  ]) {
    const document = core.insertEquation(core.createDocument(), 1, latex);
    const markdown = core.serialize(document);
    assert.equal(markdown, body);
    const reopened = core.parse(markdown);
    assert.deepEqual(core.getEditableDocument(reopened), core.getEditableDocument(document));
    assert.equal(core.serialize(reopened), markdown);
  }
});

test("unrepresentable empty equation labels fail with an action and preserve the original", () => {
  for (const label of ["A B", "a)b", "a$b"]) {
    const original = core.updateLabel(core.insertEquation(core.createDocument(), 1, "x"), [1], label);
    const before = core.serialize(original);
    assert.throws(() => core.updateEquationLatex(original, [1], "x", ""), error => {
      const issue = core.writeIssueOf(error);
      assert.match(issue.reason, /empty equation.*label/);
      assert.match(issue.action, /Enter equation content, remove the label/);
      assert.deepEqual(issue.path, [1]);
      return true;
    });
    assert.equal(core.serialize(original), before);
  }
});


test("native Mermaid Figures admit only a single option-free non-empty diagram and keep the fingerprint", () => {
  const body = (source: string, extra = "") => `:::{figure}\n:label: fig-flow\n\n\`\`\`\`{mermaid}\n${source}\n\`\`\`\`\n${extra}\n신호 흐름\n:::\n`;
  for (const source of ["graph LR\n  A --> B", 'graph LR\n  A["``` 유니코드 😀"] --> B', "graph LR\n\n  %% :::\n  A --> B"]) {
    const document = parse(native(body(source)));
    const block = getEditableDocument(document).blocks[0];
    assert.ok(block.block === "figure");
    assert.equal(block.contentKind, "mermaid"); assert.equal(block.mermaidSource, source);
    const markdown = serialize(document);
    const reopened = parse(markdown);
    assert.deepEqual(semanticFingerprint(document as unknown as MystDocument), semanticFingerprint(reopened as unknown as MystDocument));
    assert.equal(serialize(reopened), markdown);
    assert.deepEqual(core.unresolvedReferences(parse(native(body(source) + "\nSee [Flow](#fig-flow) and {numref}`fig-flow`.\n"))), []);
  }
  for (const source of ["", " \n\t", ":label: inner\ngraph LR", ":class: wide\ngraph LR", ":unknown: value\ngraph LR",
    ":constructor: value\ngraph LR", "---\nclass: wide\n---\ngraph LR", "---\nunknown: value\n---\ngraph LR"]) {
    assert.throws(() => parse(native(body(source))), /Unsupported native content/);
  }
  for (const extra of ["\n![other](./other.svg)\n", "\nExtra paragraph.\n\n", "\n```{mermaid}\ngraph TD\n```\n"]) {
    assert.throws(() => parse(native(body("graph LR", extra))), /Unsupported native content/);
  }
  // Standalone diagram directives remain outside the native boundary.
  assert.throws(() => parse(native("```{mermaid}\ngraph LR\n```\n")), /Unsupported native content/);
});

test("installed MyST title extraction and output normalization do not define Native stored semantics", async () => {
  const { getFrontmatter, headingDepthTransform } = await import("myst-transforms");
  const { VFile } = await import("vfile");
  for (const title of [undefined, "", "First", "File title"]) {
    const source = `---\nlitzio: 1\n${title === undefined ? "" : `title: ${JSON.stringify(title)}\n`}---\n\n# First\n\n## Detail\n`;
    const nativeDocument = parse(source);
    const raw = mystParse(serialize(nativeDocument));
    assert.deepEqual(raw.children.filter(node => node.type === "heading").map(node => node.depth), [1, 2]);
    const transformed = getFrontmatter(new VFile(), structuredClone(raw));
    assert.equal(transformed.frontmatter.title, title || "First");
    assert.deepEqual(transformed.tree.children.filter(node => node.type === "heading").map(node => node.depth), title === "File title" ? [1, 2] : [2]);
    const kept = getFrontmatter(new VFile(), structuredClone(raw), { keepTitleNode: true });
    assert.deepEqual(kept.tree.children.filter(node => node.type === "heading").map(node => node.depth), [1, 2]);
    // Output depth normalization is opt-in and acts on a disposable output tree.
    await headingDepthTransform(kept.tree, new VFile());
    assert.deepEqual(kept.tree.children.map(node => node.depth), [1, 2]);
    await headingDepthTransform(kept.tree, new VFile(), { firstDepth: 2 });
    assert.deepEqual(kept.tree.children.map(node => node.depth), [2, 3]);
    assert.deepEqual(getEditableDocument(nativeDocument).blocks.map(block => block.block === "heading" && block.level), [1, 2]);
    assert.equal(getEditableDocument(parse(serialize(nativeDocument))).title, title);
  }
});


test("template metadata round-trips and creation removes only template semantics", () => {
  const original = parse('---\nlitzio: 1 # marker\ntitle: Different document title\nnumbering: {headings: true, title: false}\nbibliography: [refs.bib]\n---\n\n## Goal\n\nBody.\n');
  const meta = { name: "보고서 🙂", description: "  Plain description **kept literally**  " };
  const template = core.updateTemplateMetadata(original, meta);
  const saved = serialize(template);
  assert.deepEqual(core.getTemplateMetadata(parse(saved)), meta);
  assert.match(saved, /litzio: 1 # marker/);
  assert.equal(serialize(parse(saved)), saved);
  const edited = core.updateDocumentTitle(template, "Changed");
  assert.deepEqual(core.getTemplateMetadata(parse(serialize(edited))), meta);
  const created = core.createDocumentFromTemplate(parse(saved));
  assert.equal(core.getTemplateMetadata(created), undefined);
  assert.match(serialize(created), /litzio: 1 # marker/);
  const before = original as unknown as MystDocument, after = created as unknown as MystDocument;
  assert.deepEqual(parseYaml(String(after.children[0].value)), parseYaml(String(before.children[0].value)));
  assert.deepEqual(after.children.slice(1).map(semanticFingerprint), before.children.slice(1).map(semanticFingerprint));
  assert.equal(core.getTemplateMetadata(original), undefined, "operation leaves input intact");
  assert.throws(() => core.createDocumentFromTemplate(original), /Template metadata/);
});

test("template malformed metadata refuses at admission, operations and final writes", () => {
  for (const value of [null, [], "report", {}, { name: "Report" }, { name: "Report", description: "", extra: true },
    { name: " ", description: "" }, { name: 1, description: "" }, { name: "Report", description: null },
    { name: "Report", description: "two\nlines" }, { name: "Bad\u2028name", description: "" }]) {
    const source = `---\nlitzio: 1\ntemplate: ${JSON.stringify(value)}\n---\n`;
    assert.throws(() => parse(source), error => core.writeIssueOf(error).code === "native-metadata");
    if (value !== null) assert.throws(() => core.updateTemplateMetadata(createDocument(), value as never));
    const corrupt = structuredClone(createDocument()) as unknown as MystDocument;
    corrupt.children[0].value = `litzio: 1\ntemplate: ${JSON.stringify(value)}\n`;
    assert.throws(() => serialize(corrupt as never), error => core.writeIssueOf(error).code === "native-metadata");
  }
  for (const field of ['{name: Report, name: Again, description: ok}', '{name: Report, description: |\n    line\n  }',
    '\n  name: Report\n  description: >-\n    line']) {
    assert.throws(() => parse(`---\nlitzio: 1\ntemplate: ${field}\n---\n`), error => core.writeIssueOf(error).code === "native-metadata");
  }
  assert.throws(() => core.updateTemplateMetadata(createDocument(), { name: "Bad\uD800", description: "" }), /Unicode/);
});


test("structured authoring preserves keyed zero/multiple targets in the canonical snapshot", async () => {
  const result = await authorDocument({ title: "Imported document", inputs: [
    { key: "z-first", blocks: [{ kind: "heading", level: 2, text: "Heading" }, { kind: "paragraph", text: "Literal *text* and [brackets]." }] },
    { key: "__proto__", blocks: [] },
    { key: "a-last", blocks: [
      { kind: "list", ordered: true, start: 3, items: ["First", "Second"] },
      { kind: "list", ordered: false, checklist: true, items: ["Todo", { content: [{ kind: "text", text: "Done" }], checked: true }] },
      { kind: "table", rows: [["Name", "Value"], ["A", "B"]] },
      { kind: "figure", imageUrl: "images/page.png", imageAlt: "Page", caption: "Caption" },
      { kind: "code", language: "js", code: "const x = 1;" },
      { kind: "equation", latex: "x^2" }, { kind: "divider" },
    ] },
  ] });
  const snapshot = parse(result.source);
  assert.equal(serialize(snapshot), result.source);
  assert.match(result.source, /\n- \[ \] Todo\n- \[x\] Done\n/);
  assert.equal(result.documentRevision, createHash("sha256").update(result.source).digest("hex"));
  assert.equal(result.documentHash, result.documentRevision);
  assert.deepEqual(result.inputs.map(item => [item.key, item.targets.length]), [["z-first", 2], ["__proto__", 0], ["a-last", 7]]);
  assert.deepEqual(result.inputs.flatMap(item => item.targets.map(target => target.path)), getEditableDocument(snapshot).blocks.map(block => block.path));
  for (const target of result.inputs.flatMap(item => item.targets)) assert.equal(target.documentRevision, result.documentRevision);
});

test("structured authoring rejects invalid, excessive and unrepresentable content without partial results", async () => {
  for (const raw of [undefined, { inputs: [{ key: "same", blocks: [] }, { key: "same", blocks: [] }] },
    { inputs: [{ key: "x", blocks: [{ kind: "html", text: "<b>HTML</b>" }] }] },
    { inputs: [{ key: "x", blocks: [{ kind: "heading", level: 7, text: "bad" }] }] },
    { inputs: [{ key: "x", blocks: [{ kind: "paragraph", text: "\ud800" }] }] },
    { inputs: Array.from({ length: DOCUMENT_AUTHORING_LIMITS.inputs + 1 }, (_, i) => ({ key: String(i), blocks: [] })) },
  ]) await assert.rejects(authorDocument(raw), (error: any) => error instanceof DocumentAuthoringError && error.code === "invalid-input");
  await assert.rejects(authorDocument({ inputs: [], extra: "x".repeat(DOCUMENT_AUTHORING_LIMITS.bytes) }), (error: any) => error.code === "limit");
  await assert.rejects(authorDocument({ inputs: [{ key: "x", blocks: [{ kind: "figure", imageUrl: "one\ntwo", imageAlt: "", caption: "" }] }] }), (error: any) => error.code === "unsupported-content");
  assert.deepEqual((await authorDocument({ inputs: [] })).inputs, []);
});

test("structured authoring computes Host-compatible revisions without secure-context Crypto APIs", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto")!;
  const original = globalThis.crypto;
  try {
    Object.defineProperty(globalThis, "crypto", { configurable: true, value: { getRandomValues: original.getRandomValues.bind(original) } });
    for (const input of [{ inputs: [] }, { inputs: [{ key: "unicode", blocks: [{ kind: "paragraph", text: "한글 · 😀 literal *text*" }] }] }]) {
      const result = await authorDocument(input);
      assert.equal(result.documentRevision, createHash("sha256").update(result.source, "utf8").digest("hex"));
      assert.equal(result.documentHash, result.documentRevision);
      for (const target of result.inputs.flatMap(item => item.targets)) assert.equal(target.documentRevision, result.documentRevision);
    }
  } finally { Object.defineProperty(globalThis, "crypto", descriptor); }
});

test("structured authoring binds supplied images and preserves fixed numbers on canonical reparse", async () => {
  const input = { inputs: [{ key: "numbered", blocks: [
    { kind: "figure", imageAsset: "picture", imageAlt: "Alt", caption: "Caption", enumerator: "A.3" },
    { kind: "table", rows: [["Header"], ["Body"]], enumerator: "17" },
    { kind: "equation", latex: "x^2", enumerator: "4-2" },
    { kind: "figure", imageUrl: "", imageAlt: "", caption: "Logo", enumerated: false },
    { kind: "table", rows: [["H"]], enumerated: false },
    { kind: "figure", imageUrl: "", imageAlt: "", caption: "Auto" },
  ] }] };
  const authored = await authorDocument(input, { picture: "./assets/report-picture.png" });
  assert.equal(serialize(parse(authored.source)), authored.source);
  const blocks = getEditableDocument(parse(authored.source)).blocks;
  assert.deepEqual(blocks.map(block => "enumerator" in block ? block.enumerator : undefined), ["A.3", "17", "4-2", undefined, undefined, undefined]);
  assert.equal((blocks[3] as any).enumerated, false);
  assert.equal((blocks[4] as any).enumerated, false);
  assert.equal((blocks[0] as any).imageUrl, "./assets/report-picture.png");
  const { targetNumbers, blockTargets } = await import("@litzio/core/numbering");
  assert.equal(targetNumbers(blocks.map(blockTargets)).at(-1)?.figure, 1);
  await assert.rejects(authorDocument(input), (error: any) => error.code === "unsupported-content");
  for (const figure of [{ ...input.inputs[0].blocks[0], imageUrl: "x" }, { kind: "figure", imageAlt: "", caption: "" }]) {
    await assert.rejects(authorDocument({ inputs: [{ key: "x", blocks: [figure] }] }), (error: any) => error.code === "invalid-input");
  }
  await assert.rejects(authorDocument({ inputs: [{ key: "x", blocks: [{ kind: "equation", latex: "x", enumerator: "1\n2" }] }] }), (error: any) => error.code === "unsupported-content");
});

test("structured authoring retains explicit long-document and table/string boundaries", async () => {
  const limits = DOCUMENT_AUTHORING_LIMITS;
  const atLimit = { inputs: Array.from({ length: limits.inputs }, (_, i) => ({ key: String(i), blocks: [{ kind: "paragraph", text: "Block " + i }] })) };
  assert.equal((await authorDocument(atLimit)).inputs.length, limits.inputs);
  atLimit.inputs[0].blocks.push({ kind: "paragraph", text: "overflow" });
  await assert.rejects(authorDocument(atLimit), (error: any) => error.code === "invalid-input");
  for (const block of [
    { kind: "paragraph", text: "x".repeat(limits.string) },
    { kind: "table", rows: Array.from({ length: limits.tableRows }, () => Array(limits.tableCells / limits.tableRows).fill("")) },
  ]) {
    assert.ok((await authorDocument({ inputs: [{ key: "boundary", blocks: [block] }] })).source);
    if (block.kind === "paragraph") block.text += "x";
    else block.rows!.push(Array(limits.tableColumns).fill(""));
    await assert.rejects(authorDocument({ inputs: [{ key: "boundary", blocks: [block] }] }), (error: any) => error.code === "invalid-input");
  }
  const table = (rows: number, columns: number) => ({ inputs: [{ key: "cells", blocks: [{ kind: "table", rows: Array.from({ length: rows }, () => Array(columns).fill("")) }] }] });
  assert.ok((await authorDocument(table(250, 32))).source);
  await assert.rejects(authorDocument(table(500, 17)), (error: any) => error.code === "invalid-input" && error.message.includes("8000 cells"));
  const oversized = { inputs: [{ key: "cells", blocks: [{ kind: "table", rows: Array.from({ length: limits.tableRows + 1 }, () => Array(limits.tableColumns).fill("")) }] }] };
  await assert.rejects(authorDocument(oversized), (error: any) => error.code === "invalid-input" && error.message.includes(String(limits.tableRows)));
  const tooWide = { inputs: [{ key: "columns", blocks: [{ kind: "table", rows: [Array(limits.tableColumns + 1).fill("")] }] }] };
  await assert.rejects(authorDocument(tooWide), (error: any) => error.code === "invalid-input" && error.message.includes(String(limits.tableColumns)));
  // Byte accounting happens before schema validation; pad a JSON value exactly to the cap.
  const boundary: any = { inputs: [], padding: "x".repeat(limits.bytes - Buffer.byteLength(JSON.stringify({ inputs: [], padding: "" }))) };
  await assert.rejects(authorDocument(boundary), (error: any) => error.code === "invalid-input");
  boundary.padding += "x";
  await assert.rejects(authorDocument(boundary), (error: any) => error.code === "limit");
});


test("authoring reuses native inline/list semantics and preserves canonical source and receipt paths", async () => {
  const rich = "**bold** *italic* {sup}`2` {sub}`n` $x$ `code` [link](https://example.com) {ref}`section`";
  const original = parse(native(`(section)=\n# ${rich}\n\n${rich}[^n]\n\n> ${rich}\n\n:::{note}\n${rich}\n:::\n\na) ${rich}\n   i. Nested $y$\n\n:::{table} ${rich}\n:label: tbl\n\n| Value |\n| --- |\n| ${rich}[^n] |\n:::\n\n:::{figure} ./image.png\n:label: fig\n${rich}\n:::\n\n[^n]: ${rich}\n`));
  const model = getEditableDocument(original);
  const blocks = model.blocks.map(block => {
    if (block.block === "table") return { kind: "table", rows: block.rows.map(row => row.cells.map(cell => cell.content)), caption: block.caption, label: block.label };
    if (block.block === "figure") return { kind: "figure", imageUrl: block.imageUrl, imageAlt: block.imageAlt, caption: block.caption.content, label: block.label };
    const { block: kind, path, ...fields } = block;
    const { text, editable, ...semantic } = fields as any;
    return { kind, ...semantic };
  });
  const authored = await authorDocument({ inputs: [{ key: "sample", blocks }] });
  assert.equal(authored.source, serialize(original).slice(native("").length));
  assert.deepEqual(getEditableDocument(parse(authored.source)), model);
  // Endnote relocation must not retarget input receipts.
  const moved = await authorDocument({ inputs: [{ key: "moved", blocks: [
    { kind: "footnote", label: "n", text: "definition" },
    { kind: "paragraph", content: [{ kind: "footnote", label: "n" }] },
  ] }] });
  assert.deepEqual(moved.inputs[0].targets.map(target => target.path), [[2], [1]]);
});

test("authoring refuses broken connections, invalid nesting and ambiguous inputs with locations", async () => {
  const cases = [
    [{ kind: "paragraph", content: [{ kind: "footnote", label: "missing" }] }],
    [{ kind: "paragraph", content: [{ kind: "reference", role: "ref", label: "missing" }] }],
    [{ kind: "equation", latex: "x", label: "same" }, { kind: "equation", latex: "y", label: "same" }],
    [{ kind: "paragraph", content: [{ kind: "superscript", children: [{ kind: "subscript", children: [{ kind: "text", text: "x" }] }] }] }],
    [{ kind: "paragraph", text: "literal", content: [] }],
    [{ kind: "paragraph" }],
    [{ kind: "table", rows: [[[ { kind: "paragraph", text: "block" } ]]] }],
    [{ kind: "footnote", label: "unused", text: "definition" }],
    [{ kind: "list", ordered: false, style: "lower-alpha", items: ["x"] }],
  ];
  for (const blocks of cases) await assert.rejects(authorDocument({ inputs: [{ key: "bad", blocks }] }), (error: any) => {
    assert.ok(error instanceof DocumentAuthoringError);
    assert.ok(error.diagnostics.length);
    assert.deepEqual(error.diagnostics[0].path.slice(0, 3), ["inputs", 0, "blocks"]);
    assert.ok(error.diagnostics[0].reason);
    return true;
  });
});


test("authoring keeps label conflict reasons and checks many labels without rebuilding the target index", async () => {
  const conflict = (label: string) => `label ${JSON.stringify(label)} already names another target (including implicit heading IDs)`;
  for (const [blocks, at, reason] of [
    [[{ kind: "heading", level: 2, text: "Intro" }, { kind: "equation", latex: "y", label: "intro" }], 1, conflict("intro")],
    [[{ kind: "target", label: "t" }, { kind: "heading", level: 2, text: "H" }, { kind: "equation", latex: "y", label: "t" }], 0, conflict("t")],
    [[{ kind: "equation", latex: "x", label: "same" }, { kind: "equation", latex: "y", label: "same" }], 0, conflict("same")],
    [[{ kind: "equation", latex: "y", label: "constructor" }], 0, 'MyST target lookup for "constructor" hits an inherited Object.prototype property and cannot process references'],
  ] as const) await assert.rejects(authorDocument({ inputs: [{ key: "bad", blocks }] }), (error: any) => {
    assert.deepEqual(error.diagnostics, [{ path: ["inputs", 0, "blocks", at], reason }]);
    return true;
  });
  // Rebuilding the index per label made time grow with labels × document size (#1761).
  const timed = async (count: number) => {
    const blocks = Array.from({ length: count }, (_, i) => [{ kind: "equation", latex: `x_${i}`, label: `eq-${i}` },
      { kind: "paragraph", content: [{ kind: "reference", role: "eq", label: `eq-${i}` }] }]).flat();
    const started = performance.now();
    await authorDocument({ inputs: [{ key: "labels", blocks }] });
    return performance.now() - started;
  };
  await timed(50);
  const ratio = await timed(400) / await timed(50);
  assert.ok(ratio < 20, `400 labels took ${ratio.toFixed(1)}x the time of 50`);
});

test("structured authoring applies limits inside inline content and nested lists", () => {
  const parseInput = (blocks: unknown[]) => core.documentAuthoringSchema.safeParse({ inputs: [{ key: "limits", blocks }] });
  assert.equal(parseInput([{ kind: "paragraph", content: [{ kind: "strong", children: [{ kind: "text", text: "x".repeat(DOCUMENT_AUTHORING_LIMITS.string) }] }] }]).success, true);
  assert.equal(parseInput([{ kind: "paragraph", content: [{ kind: "strong", children: [{ kind: "text", text: "x".repeat(DOCUMENT_AUTHORING_LIMITS.string + 1) }] }] }]).success, false);
  const list = { ordered: false, items: Array.from({ length: 100 }, () => ({ content: [] })) };
  assert.equal(parseInput([{ kind: "list", ordered: false, items: Array.from({ length: 49 }, () => ({ content: [], list })) }]).success, true);
  assert.equal(parseInput([{ kind: "list", ordered: false, items: Array.from({ length: 50 }, () => ({ content: [], list })) }]).success, false);
});


test("document status is strict optional metadata preserved through body writes", async () => {
  const source = native("Body.\n");
  const original = parse(source);
  const baseline = serialize(original);
  assert.equal(getEditableDocument(original).status, undefined);
  for (const status of core.DOCUMENT_STATUSES) {
    const changed = core.updateDocumentStatus(original, status);
    const saved = serialize(changed);
    assert.equal(getEditableDocument(parse(saved)).status, status);
    assert.equal(serialize(parse(saved)), saved);
    assert.deepEqual(getEditableDocument(changed).blocks, getEditableDocument(original).blocks);
    const edited = updateNodeTextAtPath(changed, [1], "Body.", "Edited.");
    assert.equal(getEditableDocument(parse(serialize(edited))).status, status);
    assert.equal(serialize(core.updateDocumentStatus(changed, null)), baseline);
    assert.equal(getEditableDocument(core.updateDocumentStatus(changed, "review")).status, "review");
    const authored = await authorDocument({ status, inputs: [] });
    assert.equal(getEditableDocument(parse(authored.source)).status, status);
  }
  assert.equal(serialize(original), source);
  for (const value of ["", "pending", "Draft", "null", "false", "12", "[]", "{}", "[draft]", '""']) {
    assert.throws(() => parse(`---\nlitzio: 1\nstatus: ${value}\n---\n\nBody.\n`), error => error instanceof NativeDocumentError && error.code === "native-metadata");
  }
  for (const value of ["", "pending", false, 12, {}, [], undefined]) {
    assert.throws(() => core.updateDocumentStatus(original, value as core.DocumentStatus));
  }
  await assert.rejects(authorDocument({status: "pending", inputs: []}));
  const marked = parse('---\nstatus: draft # review state\nlitzio: 1 # marker\ntitle: Example\n---\n\nBody.\n');
  assert.match(serialize(marked), /status: draft # review state\nlitzio: 1 # marker\ntitle: Example\n---/);
  const comparison = core.compareDocuments(original, core.updateDocumentStatus(original, "draft"));
  assert.deepEqual(comparison.changes, []);
  assert.equal(comparison.documentChanged, true);
  const template = core.updateTemplateMetadata(core.updateDocumentStatus(original, "approved"), {name: "Example", description: ""});
  const created = core.createDocumentFromTemplate(template);
  assert.equal(getEditableDocument(created).status, undefined);
  assert.deepEqual(getEditableDocument(created).blocks, getEditableDocument(original).blocks);
});

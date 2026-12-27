import { removeTestDirectory } from "../../../test/helpers/test-directory.ts";
import { commitFile, FileChangedError, textRevision } from "@litzio/file-commit";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { executeFolderTrash, deleteFile, duplicateFile, renameFile, saveFileAs, suggestSaveAs, ReferencedImageError, ImageRenameError } from "../server/file-operations.ts";
import { RootAccess } from "../server/file-access.ts";
import { resolveDocumentMediaPath } from "../server/document-path.ts";
import { relativeReference } from "../server/document-relocation.ts";
import { nativeSource } from "./helpers/document.ts";
import { reportAsCloudEntries } from "./helpers/cloud-entries.ts";
import { getEditableDocument, parse, serialize } from "@litzio/core";
import { loadDocumentFile } from "../server/document-api.ts";

/** Image rename checks one folder above the image, so keep that folder inside the test's own directory. */
function projectFolder(t: { after(fn: () => void): void }, prefix: string): string {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  t.after(() => removeTestDirectory(base));
  const root = path.join(base, "project");
  fs.mkdirSync(root);
  return root;
}

test("folder trash protects unsaved documents opened through a directory junction alias", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "folder-alias-"));
  t.after(() => removeTestDirectory(root));
  const folder = path.join(root, "Child"), alias = path.join(root, "Alias"); fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "draft.txt"), "saved");
  fs.symlinkSync(folder, alias, process.platform === "win32" ? "junction" : "dir");
  const opened = path.join(alias, "draft.txt");
  assert.equal(fs.statSync(opened, { bigint: true }).ino, fs.statSync(path.join(folder, "draft.txt"), { bigint: true }).ino);
  let calls = 0;
  const remove = (target: string) => { calls++; fs.renameSync(target, path.join(root, "moved")); };
  const checked = await executeFolderTrash({ root, path: folder, checkOnly: true }, { remove });
  const result = await executeFolderTrash({ root, path: folder, expectedRevision: checked.revision, openDocuments: [opened] }, { remove });
  assert.equal(result.receipt.outcome, "refused"); assert.equal(calls, 0);
  const missing = await executeFolderTrash({ root, path: folder, expectedRevision: checked.revision, openDocuments: [path.join(root, "missing", "draft.txt")] }, { remove });
  assert.equal(missing.receipt.outcome, "refused", "unidentifiable protected paths refuse conservatively"); assert.equal(calls, 0);
});

test("folder trash cleanup candidates use real identities, preserving Kelvin siblings and missing paths", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "folder-kelvin-"));
  t.after(() => removeTestDirectory(root));
  const folder = path.join(root, "k"), other = path.join(root, "K"), alias = path.join(root, "Alias");
  fs.mkdirSync(folder); fs.mkdirSync(other);
  const target = path.join(folder, "draft.txt"), sibling = path.join(other, "draft.txt"), missing = path.join(folder, "missing.txt");
  fs.writeFileSync(target, "target"); fs.writeFileSync(sibling, "unrelated");
  assert.notEqual(fs.statSync(folder, { bigint: true }).ino, fs.statSync(other, { bigint: true }).ino);
  fs.symlinkSync(folder, alias, process.platform === "win32" ? "junction" : "dir");
  const aliasPath = path.join(alias, "draft.txt");
  const remove = (value: string) => fs.renameSync(value, path.join(root, "moved"));
  const checked = await executeFolderTrash({ root, path: folder, checkOnly: true }, { remove });
  const result = await executeFolderTrash({ root, path: folder, expectedRevision: checked.revision, openDocuments: [sibling], cleanupPaths: [target, aliasPath, sibling, missing] }, { remove });
  assert.deepEqual(result.containedPaths, [target, aliasPath]);
  assert.equal(fs.readFileSync(sibling, "utf8"), "unrelated");
});

for (const change of ["edit", "add", "remove", "rename"] as const) test(`folder confirmation refuses ${change} after inspection before invoking trash`, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "folder-confirm-"));
  t.after(() => removeTestDirectory(root));
  const folder = path.join(root, "folder"), nested = path.join(folder, "nested"); fs.mkdirSync(nested, { recursive: true });
  const file = path.join(nested, "document.txt"); fs.writeFileSync(file, "before");
  let calls = 0;
  const remove = (target: string) => { calls++; fs.renameSync(target, path.join(root, "moved")); };
  const checked = await executeFolderTrash({ root, path: folder, checkOnly: true }, { remove });
  if (change === "edit") { const stat = fs.statSync(file); fs.writeFileSync(file, "edited"); fs.utimesSync(file, stat.atime, stat.mtime); }
  if (change === "add") fs.writeFileSync(path.join(nested, "new.txt"), "new");
  if (change === "remove") fs.unlinkSync(file);
  if (change === "rename") fs.renameSync(file, path.join(nested, "renamed.txt"));
  const result = await executeFolderTrash({ root, path: folder, expectedIdentity: checked.identity, expectedRevision: checked.revision }, { remove });
  assert.equal(result.receipt.outcome, "refused");
  assert.equal(calls, 0); assert.equal(fs.existsSync(folder), true);
});

test("folder trash refuses roots, links, unavailable trash and dirty documents; moves the whole folder", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "folder-trash-"));
  t.after(() => removeTestDirectory(root));
  const folder = path.join(root, "child"); fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "keep.txt"), "keep");
  const access = new RootAccess([root]);
  let calls = 0;
  const remove = async (target: string) => { calls++; assert.equal(target, folder); fs.renameSync(target, path.join(root, "moved")); };
  for (const target of [root, path.dirname(root)]) assert.equal((await executeFolderTrash({ root, path: target }, { access, remove })).receipt.outcome, "refused");
  const link = path.join(root, "link"); fs.symlinkSync(folder, link, process.platform === "win32" ? "junction" : "dir");
  assert.equal((await executeFolderTrash({ root, path: link }, { access, remove })).receipt.outcome, "refused");
  assert.equal((await executeFolderTrash({ root, path: folder }, { access })).receipt.outcome, "refused");
  assert.equal(calls, 0);
  const check = await executeFolderTrash({ root, path: folder, checkOnly: true }, { access, remove });
  assert.equal(check.fileCount, 1); assert.equal(check.countComplete, true);
  assert.equal((await executeFolderTrash({ root, path: folder, openDocuments: [path.join(folder, "keep.txt")] }, { access, remove })).receipt.outcome, "refused");
  const result = await executeFolderTrash({ root, path: folder, expectedIdentity: check.identity, expectedRevision: check.revision }, { access, remove });
  assert.equal(result.receipt.outcome, "success"); assert.equal(calls, 1);
});

test("folder trash reports the same parent scan under a wider source root", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "trash-scan-"));
  t.after(() => removeTestDirectory(root));
  const parent = path.join(root, "docs"), folder = path.join(parent, "images");
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "a.svg"), "<svg/>");
  fs.writeFileSync(path.join(parent, "ref.md"), nativeSource(":::{figure} ./images/a.svg\n\nCaption.\n:::\n"));
  fs.writeFileSync(path.join(root, "outside.md"), "<div>Not native</div>");
  const inspect = (root: string) => executeFolderTrash({ root, path: folder, checkOnly: true }, { remove: () => {} });
  const result = await inspect(root);
  assert.equal(result.referenceRoot, parent);
  assert.deepEqual(result.references, ["ref.md"]);
  assert.equal(result.referencesComplete, true);
  assert.deepEqual(result, await inspect(parent));
});

test("folder trash bounds reference inspection and never reports partial removal as success", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "folder-trash-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const folder = path.join(root, "images"); fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "a.svg"), "<svg/>");
  fs.writeFileSync(path.join(folder, ".hidden.txt"), "hidden files count too");
  fs.writeFileSync(path.join(root, "ref.md"), nativeSource(":::{figure} ./images/a.svg\n\nCaption.\n:::\n"));
  const checked = await executeFolderTrash({ root, path: folder, checkOnly: true }, { remove: () => {} });
  assert.deepEqual(checked.references, ["ref.md"]); assert.equal(checked.referencesComplete, true);
  const lstat = fs.promises.lstat;
  const unreadable = t.mock.method(fs.promises, "lstat", async (...args: Parameters<typeof lstat>) => {
    if (args[0] === path.join(folder, "a.svg")) throw Object.assign(new Error("denied"), { code: "EACCES" });
    return lstat(...args);
  });
  const incomplete = await executeFolderTrash({ root, path: folder, checkOnly: true }, { remove: () => {} });
  assert.equal(incomplete.countComplete, false);
  assert.equal(incomplete.revision, undefined, "an incomplete manifest never grants deletion permission");
  const unverified = await executeFolderTrash({ root, path: folder, expectedRevision: checked.revision }, { remove: () => { throw new Error("must not invoke trash"); } });
  assert.equal(unverified.receipt.outcome, "refused");
  unreadable.mock.restore();
  const partial = await executeFolderTrash({ root, path: folder, expectedRevision: checked.revision }, { remove: () => { fs.unlinkSync(path.join(folder, "a.svg")); } });
  assert.equal(partial.receipt.outcome, "uncertain");
  const afterPartial = await executeFolderTrash({ root, path: folder, checkOnly: true }, { remove: () => {} });
  const failed = await executeFolderTrash({ root, path: folder, expectedRevision: afterPartial.revision }, { remove: () => { throw new Error("locked"); } });
  assert.equal(failed.receipt.outcome, "uncertain");
  fs.renameSync(folder, path.join(root, "old")); fs.mkdirSync(folder);
  assert.equal((await executeFolderTrash({ root, path: folder, expectedIdentity: checked.identity }, { remove: () => {} })).receipt.outcome, "refused");
});

test("folder trash checks every entry of a large folder while its reference warning stays bounded", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "folder-large-"));
  t.after(() => removeTestDirectory(root));
  const large = path.join(root, "large"), nested = path.join(large, "nested"), images = path.join(root, "images");
  fs.mkdirSync(nested, { recursive: true }); fs.mkdirSync(images);
  for (let index = 0; index < 2100; index++) fs.writeFileSync(path.join(nested, `${index}.txt`), "");
  fs.writeFileSync(path.join(large, "a.svg"), "<svg/>");
  fs.writeFileSync(path.join(root, "ref.md"), nativeSource(":::{figure} ./large/a.svg\n\nCaption.\n:::\n"));
  let calls = 0;
  const remove = (target: string) => { calls++; fs.renameSync(target, path.join(root, "moved")); };
  const check = () => executeFolderTrash({ root, path: large, checkOnly: true }, { remove });
  const checked = await check();
  assert.equal(checked.fileCount, 2101); assert.equal(checked.countComplete, true);
  assert.deepEqual(checked.references, ["ref.md"]);
  assert.equal(checked.referencesComplete, true, "the target's own size does not use up the reference check");
  assert.equal((await check()).revision, checked.revision, "an unchanged folder keeps its revision");
  assert.equal((await executeFolderTrash({ root, path: images, checkOnly: true }, { remove })).referencesComplete, false, "a large neighbor still ends the reference check");

  // Another Host request changes the folder while the confirmed move verifies it again.
  const changing = executeFolderTrash({ root, path: large, expectedRevision: checked.revision }, { remove });
  fs.writeFileSync(path.join(large, "added.txt"), "");
  assert.equal((await changing).receipt.outcome, "refused"); assert.equal(calls, 0);
  fs.unlinkSync(path.join(large, "added.txt"));

  // A caller that left stops its check, but never a move it already confirmed.
  const { revision } = await check();
  const left = new AbortController(), lstat = t.mock.method(fs.promises, "lstat");
  const stopped = executeFolderTrash({ root, path: large, checkOnly: true }, { remove, signal: left.signal });
  left.abort();
  assert.equal((await stopped).receipt.outcome, "refused");
  assert.ok(lstat.mock.callCount() < 10, "the remaining entries are not read");
  lstat.mock.restore();
  // Empty subfolders have no entry to read, so the check also has to stop between folders.
  const empty = path.join(root, "empty");
  for (let index = 0; index < 50; index++) fs.mkdirSync(path.join(empty, String(index)), { recursive: true });
  const leaving = new AbortController(), originalOpen = fs.promises.opendir;
  const opened = t.mock.method(fs.promises, "opendir", async (...args: Parameters<typeof originalOpen>) => {
    if (path.dirname(String(args[0])) === empty) leaving.abort();
    return originalOpen(...args);
  });
  assert.equal((await executeFolderTrash({ root, path: empty, checkOnly: true }, { remove, signal: leaving.signal })).receipt.outcome, "refused");
  assert.equal(opened.mock.callCount(), 2, "only the folder itself and the subfolder open at the abort");
  opened.mock.restore();
  const moved = await executeFolderTrash({ root, path: large, expectedRevision: revision }, { remove, signal: left.signal });
  assert.equal(moved.receipt.outcome, "success"); assert.equal(calls, 1);
});

test("folder trash and image rename find references in OneDrive items without following real links", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-cloud-references-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-cloud-outside-"));
  t.after(() => { removeTestDirectory(root); removeTestDirectory(outside); });
  const images = path.join(root, "images"), cloud = path.join(root, "cloud");
  for (const folder of [images, cloud]) fs.mkdirSync(folder);
  const image = path.join(images, "old.svg"), document = path.join(cloud, "ref.md");
  fs.writeFileSync(image, "<svg/>");
  fs.writeFileSync(document, nativeSource(":::{figure} ../images/old.svg\n\nCaption.\n:::\n"));
  fs.writeFileSync(path.join(outside, "foreign.md"), "<div>Unsupported HTML</div>");
  fs.symlinkSync(outside, path.join(root, "linked"), process.platform === "win32" ? "junction" : "dir");
  reportAsCloudEntries(t, "cloud", "ref.md");
  const checked = await executeFolderTrash({ root, path: images, checkOnly: true }, { remove: () => {} });
  assert.deepEqual(checked.references, [path.join("cloud", "ref.md")]);
  assert.equal(checked.referencesComplete, true, "the unsupported document behind the link was not inspected");
  const renamed = await renameFile({ root, path: image, name: "new", referenceRoot: root });
  assert.deepEqual(renamed.updatedDocuments, [document]);
  assert.deepEqual(renamed.skippedDocuments, []);
  assert.match(fs.readFileSync(document, "utf8"), /\.\.\/images\/new\.svg/);
});

test("Figure-form rename verifies its checkpoint and reports live/saved paths without saving local properties", async t => {
  const root = projectFolder(t, "litzio-figure-rename-");
  const document = path.join(root, "a.md"), image = path.join(root, "old.svg");
  fs.writeFileSync(image, "<svg/>");
  fs.writeFileSync(document, nativeSource(":::{figure} old.svg\n:alt: Saved\n\nCaption\n:::\n"));
  const loaded = loadDocumentFile(document);
  const figureDocument = { path: document, revision: loaded.revision,
    source: nativeSource(":::{figure} ./old.svg\n:alt: Local only\n\nCaption\n:::\n"), imageUrl: "./old.svg",
    historicalSources: ["././old.svg", "https://example.invalid/old.svg", "../outside.svg", "missing.svg"] };
  const request = { root, path: image, name: "회로도", figureDocument };
  await assert.rejects(() => renameFile({ ...request, figureDocument: { ...figureDocument, revision: "stale" } }), /changed/);
  assert.equal(fs.existsSync(image), true);
  const result = await renameFile(request);
  assert.deepEqual(result.figureDocument?.replacements, [
    { from: "./old.svg", to: "./회로도.svg" }, { from: "old.svg", to: "./회로도.svg" },
    { from: "././old.svg", to: "./회로도.svg" },
  ]);
  assert.equal(result.figureDocument?.revision, loadDocumentFile(document).revision);
  const saved = fs.readFileSync(document, "utf8");
  assert.match(saved, /:alt: Saved/);
  assert.doesNotMatch(saved, /Local only/);
  assert.equal(fs.existsSync(image), false);
});

test("referenced image rename updates every admitted document and reports skipped files", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-references-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "nested"));
  const image = path.join(root, "nested", "old.svg"); fs.writeFileSync(image, "<svg/>");
  const docs = [path.join(root, "a.md"), path.join(root, "nested", "b.md")];
  for (const [index, doc] of docs.entries()) fs.writeFileSync(doc, nativeSource(`:::{figure} ${index ? "old.svg" : "./nested/old.svg"}\n:name: fig\n:alt: Keep\n\n**Caption**.\n:::\n`));
  fs.writeFileSync(path.join(root, "foreign.md"), "<div>Unsupported HTML</div>");
  const result = await renameFile({ root, path: image, name: "new", referenceRoot: root });
  assert.equal(fs.existsSync(image), false);
  for (const [index, doc] of docs.entries()) {
    const figure = getEditableDocument(parse(fs.readFileSync(doc, "utf8"))).blocks.find(block => block.block === "figure");
    assert.ok(figure?.block === "figure");
    assert.equal(figure.imageUrl, index ? "./new.svg" : "./nested/new.svg");
    assert.equal(figure.label, "fig"); assert.equal(figure.imageAlt, "Keep");
  }
  assert.deepEqual(result.updatedDocuments, docs);
  assert.deepEqual(result.skippedDocuments, ["foreign.md"]);
});

test("image rename checks the image folder by default, or a wider folder chosen for this rename", async t => {
  const top = projectFolder(t, "litzio-image-scope-");
  const project = path.join(top, "P"), assets = path.join(project, "assets");
  for (const folder of [path.join(assets, "sub"), path.join(project, "docs"), path.join(top, "other")]) fs.mkdirSync(folder, { recursive: true });
  const image = path.join(assets, "chart.svg"); fs.writeFileSync(image, "<svg/>");
  const figure = (url: string) => nativeSource(`:::{figure} ${url}\n\nCaption.\n:::\n`);
  const write = (file: string, url: string) => { fs.writeFileSync(file, figure(url)); return file; };
  const parent = write(path.join(project, "README.md"), "./assets/chart.svg");
  const same = write(path.join(assets, "a.md"), "./chart.svg");
  const sibling = write(path.join(project, "docs", "report.md"), "../assets/chart.svg");
  const child = write(path.join(assets, "sub", "n.md"), "../chart.svg");
  // Displays the image too, but sits outside every folder chosen below.
  const cousin = write(path.join(top, "other", "far.md"), "../P/assets/chart.svg");
  const original = fs.readFileSync(cousin, "utf8");
  // The default is the image's folder, whichever opened folder the request names.
  const narrow = await renameFile({ root: top, path: image, name: "graph", checkOnly: true });
  assert.deepEqual([narrow.updatedDocuments, narrow.referenceRoot, narrow.referencesComplete], [[same, child], assets, true]);
  assert.deepEqual(await renameFile({ root: assets, path: image, name: "graph", checkOnly: true }), narrow);
  // A wider folder must hold the image and stay below the volume or share root.
  for (const referenceRoot of [path.join(project, "docs"), path.parse(top).root]) {
    await assert.rejects(() => renameFile({ root: assets, path: image, name: "graph", referenceRoot, checkOnly: true }), /holds the image|top of a drive/);
  }
  const wide = { root: assets, path: image, name: "graph", referenceRoot: project };
  const checked = await renameFile({ ...wide, checkOnly: true });
  const expected = { updatedDocuments: [parent, same, sibling, child], skippedDocuments: [], referenceRoot: project, referencesComplete: true };
  assert.deepEqual({ ...checked, documentRevisions: undefined }, { path: path.join(assets, "graph.svg"), checkOnly: true, ...expected, documentRevisions: undefined });
  assert.equal(fs.existsSync(image), true, "a check changes nothing");
  const confirmedDocuments = checked.updatedDocuments!.map((file, index) => ({ path: file, revision: checked.documentRevisions![index] }));
  // A referring draft in the chosen folder refuses, whichever opened folder holds it; one outside does not count.
  await assert.rejects(() => renameFile({ ...wide, openDocuments: [{ path: path.join(project, "docs", "..", "docs", "report.md") }] }), (error: unknown) => {
    assert.ok(error instanceof ReferencedImageError);
    assert.deepEqual(error.references, [path.join("docs", "report.md")]);
    return true;
  });
  const draft = write(path.join(project, "docs", "draft.md"), "../assets/other.svg");
  await assert.rejects(() => renameFile({ ...wide, openDocuments: [{ path: draft, source: figure("../assets/chart.svg") }] }), ReferencedImageError,
    "a reference only in the applied draft refuses");
  fs.unlinkSync(draft);
  assert.equal((await renameFile({ root: assets, path: image, name: "graph", checkOnly: true, openDocuments: [{ path: sibling }] })).checkOnly, true);
  // A document added after the review is not written without another review.
  const added = write(path.join(project, "docs", "added.md"), "../assets/chart.svg");
  await assert.rejects(() => renameFile({ ...wide, confirmedDocuments }), /changed\. Review them/);
  fs.unlinkSync(added);
  // A failed replacement in a document outside the request root restores the earlier ones.
  const rename = fs.renameSync;
  t.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
    if (to === sibling) throw new Error("replacement failed");
    return rename(from, to);
  });
  await assert.rejects(() => renameFile({ ...wide, confirmedDocuments }), /rolled back/);
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(parent, "utf8"), figure("./assets/chart.svg"));
  assert.equal(fs.existsSync(path.join(assets, "graph.svg")), false);
  const result = await renameFile({ ...wide, confirmedDocuments });
  assert.deepEqual(result, { path: path.join(assets, "graph.svg"), ...expected });
  assert.match(fs.readFileSync(sibling, "utf8"), /\.\.\/assets\/graph\.svg/);
  assert.match(fs.readFileSync(child, "utf8"), /\.\.\/graph\.svg/);
  assert.equal(fs.readFileSync(cousin, "utf8"), original);
});

test("image rename refuses hard-linked documents and a check that stops after review", async t => {
  const root = projectFolder(t, "litzio-image-links-");
  const image = path.join(root, "x.svg"), a = path.join(root, "a.md"), b = path.join(root, "b.md");
  fs.writeFileSync(image, "<svg/>");
  const source = nativeSource(":::{figure} ./x.svg\n\nCaption.\n:::\n");
  fs.writeFileSync(a, source); fs.linkSync(a, b);
  await assert.rejects(() => renameFile({ root, path: image, name: "y" }), /hard links/);
  assert.equal(fs.existsSync(image), true);
  fs.unlinkSync(b);
  const checked = await renameFile({ root, path: image, name: "y", checkOnly: true });
  const confirmedDocuments = [{ path: a, revision: checked.documentRevisions![0] }];
  for (let index = 0; index < 2000; index++) fs.writeFileSync(path.join(root, `filler-${index}.txt`), "");
  await assert.rejects(() => renameFile({ root, path: image, name: "y", confirmedDocuments }), /Review them/,
    "a complete check that no longer finishes asks for another review");
  assert.equal(fs.readFileSync(a, "utf8"), source);
  assert.equal((await renameFile({ root, path: image, name: "y", confirmedDocuments, confirmedIncomplete: true })).referencesComplete, false);
});

test("Figure-form rename always plans its own saved document", async t => {
  const top = projectFolder(t, "litzio-figure-scope-");
  const assets = path.join(top, "P", "assets"), docs = path.join(top, "docs");
  fs.mkdirSync(assets, { recursive: true }); fs.mkdirSync(docs);
  const image = path.join(assets, "x.svg"), document = path.join(top, "a.md");
  fs.writeFileSync(image, "<svg/>");
  const source = nativeSource(":::{figure} ./P/assets/x.svg\n\nCaption.\n:::\n");
  fs.writeFileSync(document, source);
  const figureDocument = { path: document, revision: loadDocumentFile(document).revision, source, imageUrl: "./P/assets/x.svg" };
  // Even a chosen folder that leaves the document out keeps it in the plan.
  const result = await renameFile({ root: top, path: path.join(top, "unused.svg"), name: "y", figureDocument, referenceRoot: assets });
  assert.equal(result.path, path.join(assets, "y.svg"));
  assert.deepEqual(result.updatedDocuments, [document]);
  assert.deepEqual(result.figureDocument?.replacements, [{ from: "./P/assets/x.svg", to: "./P/assets/y.svg" }]);
  assert.match(fs.readFileSync(document, "utf8"), /\.\/P\/assets\/y\.svg/);
});

test("image rename detects references through differently cased file aliases by identity", async t => {
  const root = projectFolder(t, "litzio-image-case-");
  const image = path.join(root, "diagram.svg"), alias = path.join(root, "DIAGRAM.svg");
  fs.writeFileSync(image, "<svg/>");
  // Windows resolves this spelling directly. Case-sensitive systems exercise the same
  // identity contract through a hard link, rather than pretending names compare alike.
  if (!fs.existsSync(alias)) fs.linkSync(image, alias);
  const original = fs.statSync(image, { bigint: true }), referenced = fs.statSync(alias, { bigint: true });
  assert.equal(original.dev, referenced.dev); assert.equal(original.ino, referenced.ino);
  fs.writeFileSync(path.join(root, "ref.md"), nativeSource("# Reference\n\n:::{figure} ./DIAGRAM.svg\n:alt: Image\n\nCaption.\n:::\n"));
  await assert.rejects(() => renameFile({ root, path: image, name: "renamed", openDocuments: [{ path: path.join(root, "ref.md") }] }), ReferencedImageError);
  assert.equal(fs.readFileSync(image, "utf8"), "<svg/>");
  assert.equal(fs.existsSync(path.join(root, "renamed.svg")), false);
  if (fs.readdirSync(root).includes("DIAGRAM.svg")) {
    // Case-sensitive filesystems may hold two distinct files with these spellings.
    // Lowercasing names would wrongly reject this unreferenced file's rename.
    fs.unlinkSync(alias); fs.writeFileSync(alias, "<svg>different file</svg>");
    assert.equal((await renameFile({ root, path: image, name: "renamed" })).path, path.join(root, "renamed.svg"));
    assert.equal(fs.readFileSync(alias, "utf8"), "<svg>different file</svg>");
  } else {
    await renameFile({ root, path: image, name: "renamed" });
    assert.match(fs.readFileSync(path.join(root, "ref.md"), "utf8"), /\.\/renamed.svg/);
  }
});

test("moves across independently validated roots and refuses a replaced destination parent", async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-cross-move-"));
  t.after(() => removeTestDirectory(base));
  const root = path.join(base, "source"), destinationRoot = path.join(base, "other");
  const destinationFolder = path.join(destinationRoot, "child");
  fs.mkdirSync(root); fs.mkdirSync(destinationFolder, { recursive: true });
  const file = path.join(root, "note.txt"), target = path.join(destinationFolder, "note.txt");
  fs.writeFileSync(file, "original");
  const move = { root, path: file, destinationRoot, destinationFolder, expectedRevision: textRevision("original") };
  await assert.rejects(renameFile(move, new RootAccess([root])), /outside/);
  await assert.rejects(renameFile({ ...move, destinationFolder: base }), /outside/);
  const link = path.join(destinationRoot, "link");
  fs.symlinkSync(destinationFolder, link, process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(renameFile({ ...move, destinationFolder: link }), /Symlinks/);
  await assert.rejects(renameFile({ ...move, destinationRoot: link, destinationFolder: link }), /Symlinks/);
  const pending = renameFile(move);
  fs.renameSync(destinationFolder, destinationFolder + "-old");
  fs.mkdirSync(destinationFolder);
  await assert.rejects(pending, /changed/);
  assert.equal(fs.existsSync(target), false);
  assert.equal(fs.readFileSync(file, "utf8"), "original");
  const access = new RootAccess([root, destinationRoot]);
  assert.equal((await renameFile(move, access)).path, target);
  assert.equal(fs.readFileSync(target, "utf8"), "original");
  assert.equal(fs.existsSync(file), false);
  const markdown = path.join(root, "guide.md"), across = path.join(destinationFolder, "guide.md");
  const relocate = () => renameFile({ root, path: markdown, destinationRoot, destinationFolder }, access);
  const unreadable = Buffer.from([0xff]);
  fs.writeFileSync(markdown, unreadable);
  await assert.rejects(relocate, /Cannot preserve image or link references/);
  assert.deepEqual(fs.readFileSync(markdown), unreadable);
  assert.equal(fs.existsSync(across), false);
  fs.writeFileSync(markdown, nativeSource("No references."));
  assert.equal((await relocate()).path, across);
});

test("moving a native document rebases its stored relative paths and supports the reverse move", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-move-"));
  t.after(() => removeTestDirectory(root));
  const dst = path.join(root, "docs");
  fs.mkdirSync(dst);
  const file = path.join(root, "guide.md");
  const source = serialize(parse(nativeSource("# Guide\n\n[Details](./details.md#section)\n\n:::{figure} ./diagram.svg\n\nCaption.\n:::\n")));
  fs.writeFileSync(file, source);
  fs.writeFileSync(path.join(root, "diagram.svg"), "<svg/>");
  const text = path.join(root, "notes.txt");
  fs.writeFileSync(text, "Saved notes");
  const config = path.join(root, "config.JSON");
  fs.writeFileSync(config, "{}");
  for (const [from, saved] of [[file, source], [text, "Saved notes"], [config, "{}"]]) {
    await assert.rejects(() => renameFile({ root, path: from, destinationFolder: dst,
      expectedRevision: textRevision(saved), openDocuments: [{ path: from }] }), /Save the document before moving it/);
    assert.equal(fs.readFileSync(from, "utf8"), saved);
    assert.equal(fs.existsSync(path.join(dst, path.basename(from))), false);
  }
  const moved = await renameFile({ root, path: file, destinationFolder: dst, expectedRevision: textRevision(source) });
  assert.deepEqual(moved.updatedDocuments, [moved.path]);
  assert.equal(fs.existsSync(file), false);
  assert.match(fs.readFileSync(moved.path, "utf8"), /\.\/\.\.\/details\.md#section/);
  assert.match(fs.readFileSync(moved.path, "utf8"), /\.\/\.\.\/diagram\.svg/);
  assert.equal((await renameFile({ root, path: moved.path, destinationFolder: root })).path, file);
  assert.equal(fs.readFileSync(file, "utf8"), source);
  const unlink = fs.unlinkSync;
  const mocked = t.mock.method(fs, "unlinkSync", (target: fs.PathLike) => {
    if (target === file) throw new Error("Source removal refused");
    unlink(target);
  });
  await assert.rejects(() => renameFile({ root, path: file, destinationFolder: dst }), /rolled back/);
  mocked.mock.restore();
  assert.equal(fs.readFileSync(file, "utf8"), source);
  assert.equal(fs.existsSync(moved.path), false);
});

for (const interruption of ["source replaced", "source written", "destination removed"] as const) {
  test(`a document move keeps the source when the ${interruption} during its last read`, async t => {
    const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "litzio-move-race-")));
    t.after(() => removeTestDirectory(root));
    const docs = path.join(root, "docs"), file = path.join(root, "guide.md"), destination = path.join(docs, "guide.md");
    fs.mkdirSync(docs);
    const source = serialize(parse(nativeSource("# Guide\n\n[Details](./details.md)\n")));
    const saved = source.replace("Details", "Saved meanwhile");
    fs.writeFileSync(file, source);
    const readFile = fs.promises.readFile;
    let interrupted = 0;
    t.mock.method(fs.promises, "readFile", async (...args: Parameters<typeof readFile>) => {
      const bytes = await readFile(...args);
      if (args[0] === file && fs.existsSync(destination)) {
        interrupted++;
        if (interruption === "source replaced") commitFile(file, saved, textRevision(source));
        else if (interruption === "source written") fs.writeFileSync(file, saved);
        else fs.unlinkSync(destination);
      }
      return bytes;
    });
    await assert.rejects(() => renameFile({ root, path: file, destinationFolder: docs, expectedRevision: textRevision(source) }), ImageRenameError);
    assert.equal(interrupted, 1);
    assert.equal(fs.readFileSync(file, "utf8"), interruption === "destination removed" ? source : saved);
    assert.equal(fs.existsSync(destination), false);
  });
}

test("an image move plans references after its revision read, including a document saved meanwhile", async t => {
  const root = projectFolder(t, "litzio-image-move-race-");
  const assets = path.join(root, "assets"), image = path.join(root, "diagram.svg"), document = path.join(root, "ref.md");
  fs.mkdirSync(assets);
  fs.writeFileSync(image, "<svg/>");
  const source = nativeSource("# Reference\n");
  fs.writeFileSync(document, source);
  const readFile = fs.promises.readFile;
  t.mock.method(fs.promises, "readFile", async (...args: Parameters<typeof readFile>) => {
    const bytes = await readFile(...args);
    if (args[0] === image && !fs.existsSync(path.join(assets, "diagram.svg"))) {
      commitFile(document, nativeSource(":::{figure} ./diagram.svg\n\nCaption.\n:::\n"), textRevision(source));
    }
    return bytes;
  });
  const moved = await renameFile({ root, path: image, destinationFolder: assets, expectedRevision: textRevision("<svg/>") });
  assert.deepEqual(moved.updatedDocuments, [document]);
  assert.match(fs.readFileSync(document, "utf8"), /\.\/assets\/diagram\.svg/);
});

test("image move checks the image's folder unless the user picks a wider folder holding it", async t => {
  const root = projectFolder(t, "litzio-move-scope-");
  const assets = path.join(root, "assets"), sub = path.join(assets, "sub");
  fs.mkdirSync(sub, { recursive: true });
  const image = path.join(assets, "x.svg"), report = path.join(root, "report.md");
  fs.writeFileSync(image, "<svg/>");
  const source = serialize(parse(nativeSource(":::{figure} ./assets/x.svg\n\nCaption.\n:::\n")));
  fs.writeFileSync(report, source);
  const move = { root, path: image, destinationFolder: sub };
  // The default leaves the report outside, and says which folder was checked.
  assert.deepEqual(await renameFile({ ...move, checkOnly: true }),
    { path: path.join(sub, "x.svg"), checkOnly: true, updatedDocuments: [], skippedDocuments: [], documentRevisions: [], referenceRoot: assets, referencesComplete: true });
  const wide = await renameFile({ ...move, referenceRoot: root, checkOnly: true });
  assert.deepEqual([wide.updatedDocuments, wide.referenceRoot], [[report], root]);
  assert.equal(fs.existsSync(path.join(sub, "x.svg")), false);
  await assert.rejects(renameFile({ ...move, referenceRoot: root, confirmedDocuments: [] }), /changed\. Review them/);
  await renameFile({ ...move, referenceRoot: root, confirmedDocuments: [{ path: report, revision: wide.documentRevisions![0]! }] });
  assert.match(fs.readFileSync(report, "utf8"), /\.\/assets\/sub\/x\.svg/);
  // An applied draft only in the checked folder is reported as skipped, not silently left behind.
  const notes = path.join(assets, "notes.md");
  fs.writeFileSync(notes, nativeSource("# Notes\n"));
  const moved = await renameFile({ root, path: path.join(sub, "x.svg"), destinationFolder: assets, referenceRoot: assets,
    openDocuments: [{ path: notes, source: nativeSource(":::{figure} ./sub/x.svg\n\nCaption.\n:::\n") }] });
  assert.deepEqual(moved.skippedDocuments, ["notes.md"]);
});

test("image move updates clean references, reports dirty ones, and refuses invalid targets", async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-move-image-"));
  t.after(() => removeTestDirectory(base));
  const root = path.join(base, "open"), docs = path.join(root, "docs"), assets = path.join(root, "assets");
  fs.mkdirSync(docs, { recursive: true });
  const child = path.join(docs, "child");
  fs.mkdirSync(child);
  fs.mkdirSync(assets);
  const image = path.join(docs, "diagram.svg"), destination = path.join(assets, "diagram.svg");
  const clean = path.join(docs, "clean.md"), dirty = path.join(docs, "dirty.md");
  const source = serialize(parse(nativeSource(":::{figure} diagram.svg\n\nCaption.\n:::\n")));
  fs.writeFileSync(clean, source);
  fs.writeFileSync(dirty, source);
  fs.writeFileSync(image, "<svg/>");
  const move = { root, path: image, destinationFolder: assets };
  await assert.rejects(() => renameFile({ ...move, destinationFolder: base }), /outside the allowed folders/);
  await assert.rejects(() => renameFile({ ...move, destinationFolder: image }), /directories/);
  await assert.rejects(() => renameFile({ ...move, path: root, destinationFolder: docs }), /outside the allowed folders/);
  await assert.rejects(() => renameFile({ ...move, path: docs, destinationFolder: child }), /regular files/);
  await assert.rejects(() => renameFile({ ...move, expectedRevision: textRevision("old") }), /changed/);
  fs.writeFileSync(destination, "existing");
  await assert.rejects(() => renameFile(move), /already exists/);
  assert.equal(fs.readFileSync(destination, "utf8"), "existing");
  assert.equal(fs.readFileSync(clean, "utf8"), source);
  fs.unlinkSync(destination);
  const result = await renameFile({ ...move, openDocuments: [{ path: dirty }] });
  assert.deepEqual(result, { path: destination, updatedDocuments: [clean], skippedDocuments: [path.relative(docs, dirty)], referenceRoot: docs, referencesComplete: true });
  assert.match(fs.readFileSync(clean, "utf8"), /\.\.\/assets\/diagram\.svg/);
  assert.equal(fs.readFileSync(dirty, "utf8"), source);
  // Moving back checks the destination image's folder by default; the user picks the folder holding both.
  assert.equal((await renameFile({ ...move, path: destination, destinationFolder: docs, referenceRoot: root })).path, image);
  assert.equal(fs.readFileSync(clean, "utf8"), source);
  const across = { ...move, root: docs, destinationRoot: assets };
  await assert.rejects(renameFile(across, new RootAccess([docs, assets])), /Cannot preserve image/);
  assert.equal(fs.readFileSync(image, "utf8"), "<svg/>");
  assert.equal(fs.readFileSync(clean, "utf8"), source);
  assert.equal(fs.existsSync(destination), false);
  await renameFile(across, new RootAccess([root]));
  assert.match(fs.readFileSync(clean, "utf8"), /\.\.\/assets\/diagram\.svg/);
});

test("file operations constrain roots, symlinks, regular files, names and extension; publish without overwrite", async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-file-ops-"));
  t.after(() => removeTestDirectory(base));
  const root = path.join(base, "root"); fs.mkdirSync(root);
  const file = path.join(root, "문서.md"); fs.writeFileSync(file, "original");
  const outside = path.join(base, "outside.md"); fs.writeFileSync(outside, "outside");
  const request = { root, path: file };
  const access = new RootAccess([root]);
  for (const name of ["", " ", "../escape", "dir/file", "dir\\file", "CON", "con.txt", "COM¹", "LPT9", "a:b", "bad?", "end.", " end", "end ", "bad\0", "bad\ud800", ".hidden"]) {
    await assert.rejects(() => renameFile({ ...request, name }, access), Error, name);
    assert.equal(fs.readFileSync(file, "utf8"), "original");
  }
  await assert.rejects(deleteFile({ root, path: outside }));
  await assert.rejects(deleteFile({ root, path: root }));
  await assert.rejects(deleteFile({ root: base, path: outside }, access));
  const directory = path.join(root, "directory"); fs.mkdirSync(directory);
  await assert.rejects(() => renameFile({ root, path: directory, name: "new" }));
  const link = path.join(root, "linked");
  fs.symlinkSync(directory, link, process.platform === "win32" ? "junction" : "dir");
  fs.writeFileSync(path.join(directory, "inside.md"), "inside");
  await assert.rejects(deleteFile({ root, path: path.join(link, "inside.md") }));
  await assert.rejects(deleteFile({ root: link, path: path.join(link, "inside.md") }));
  fs.writeFileSync(path.join(root, "exists.md"), "keep");
  await assert.rejects(() => renameFile({ ...request, name: "exists" }), /already exists/);
  assert.equal(fs.readFileSync(path.join(root, "exists.md"), "utf8"), "keep");
  fs.linkSync(file, path.join(root, "same-inode.md"));
  await assert.rejects(() => renameFile({ ...request, name: "same-inode" }), /already exists/);
  let renamed = await renameFile({ ...request, name: "새이름A😀" }, access);
  assert.equal(renamed.path, path.join(root, "새이름A😀.md"));
  assert.equal(fs.existsSync(file), false);
  assert.equal(fs.readFileSync(renamed.path, "utf8"), "original");
  renamed = await renameFile({ root, path: renamed.path, name: "새이름a😀" }, access);
  assert.equal(path.basename(renamed.path), "새이름a😀.md");
  assert.ok(fs.readdirSync(root).includes("새이름a😀.md"), "case-only rename updates the actual directory entry");
  let trashed = "";
  const checkedDelete = { root, path: renamed.path, checkOnly: true };
  await assert.rejects(deleteFile(checkedDelete, access), /only root and path/);
  assert.ok(fs.existsSync(renamed.path));
  await deleteFile({ root, path: renamed.path }, access, async target => { trashed = target; });
  assert.equal(trashed, renamed.path, "Desktop receives only the validated file");
  assert.equal(fs.existsSync(renamed.path), true, "trash adapter owns deletion, no unlink fallback");
  await assert.rejects(deleteFile({ root, path: renamed.path }, access, async () => { throw new Error("trash failure"); }), /trash failure/);
  assert.equal(fs.existsSync(renamed.path), true);
  await deleteFile({ root, path: renamed.path }, access);
  assert.equal(fs.existsSync(renamed.path), false);
});

test("duplicate copies saved bytes to the next free copy name without overwriting, inside the root only", async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-duplicate-"));
  t.after(() => removeTestDirectory(base));
  const root = path.join(base, "root"); fs.mkdirSync(root);
  const access = new RootAccess([root]);
  // Opaque plugin bytes, not valid UTF-8: the copy must not decode or rewrite them.
  const bytes = Buffer.from([0xff, 0x00, 0xfe, 0x0d, 0x0a, 0x41]);
  const file = path.join(root, "회로.litzsim"); fs.writeFileSync(file, bytes);
  const copy = (name: string) => path.join(root, name);
  const first = await duplicateFile({ root, path: file }, access);
  assert.equal(first.path, copy("회로 (사본).litzsim"));
  assert.deepEqual(fs.readFileSync(first.path), bytes);
  assert.equal(first.revision, createHash("sha256").update(bytes).digest("hex"));
  assert.equal(first.identity.ino, fs.statSync(first.path, { bigint: true }).ino.toString());
  assert.equal((await duplicateFile({ root, path: file }, access)).path, copy("회로 (사본 2).litzsim"));
  fs.writeFileSync(copy("회로 (사본 3).litzsim"), "keep");
  // Another writer takes the free name between the check and the exclusive publication.
  const link = fs.linkSync;
  t.mock.method(fs, "linkSync", (from: fs.PathLike, to: fs.PathLike) => {
    if (path.basename(String(to)) === "회로 (사본 4).litzsim") fs.writeFileSync(to, "raced");
    return link(from, to);
  });
  assert.equal((await duplicateFile({ root, path: file }, access)).path, copy("회로 (사본 5).litzsim"));
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(copy("회로 (사본 3).litzsim"), "utf8"), "keep");
  assert.equal(fs.readFileSync(copy("회로 (사본 4).litzsim"), "utf8"), "raced");
  assert.deepEqual(fs.readFileSync(first.path), bytes);
  assert.equal(fs.readdirSync(root).some(name => name.endsWith(".tmp")), false);
  const pending = duplicateFile({ root, path: file }, access);
  fs.appendFileSync(file, "changed during copy");
  await assert.rejects(pending, /changed/);
  assert.equal(fs.existsSync(copy("회로 (사본 6).litzsim")), false);
  fs.writeFileSync(copy("Makefile"), "all:");
  assert.equal((await duplicateFile({ root, path: copy("Makefile") }, access)).path, copy("Makefile (사본)"));
  if (process.platform === "win32") {
    // Exercise a noncanonical parent spelling even when TEMP does not use an 8.3 alias.
    const alias = path.join(base, "ROOT", "Makefile");
    const duplicate = await duplicateFile({ root, path: alias }, access);
    assert.equal(duplicate.path, path.join(base, "ROOT", "Makefile (사본 2)"));
    assert.equal(fs.readFileSync(copy("Makefile (사본 2)"), "utf8"), "all:");
  }
  const outside = path.join(base, "outside.md"); fs.writeFileSync(outside, "outside");
  await assert.rejects(duplicateFile({ root, path: outside }));
  await assert.rejects(duplicateFile({ root: base, path: outside }, access));
  fs.mkdirSync(copy("folder"));
  await assert.rejects(duplicateFile({ root, path: copy("folder") }, access), /regular files/);
  assert.deepEqual(fs.readdirSync(base).sort(), ["outside.md", "root"]);
});

test("Save as rejects a same-size rewrite after the first chunk and keeps existing files intact", async t => {
  const root = projectFolder(t, "litzio-save-as-race-");
  const file = path.join(root, "original.bin");
  const target = path.join(root, "copy.bin");
  const request = { root, path: file, target };
  const original = Buffer.alloc(1024 * 1024, "A");
  const changed = Buffer.alloc(original.length, "B");
  fs.writeFileSync(file, original);
  // Give the rewrite a distinct mtime even on filesystems with coarse timestamps.
  fs.utimesSync(file, 1_000_000_000, 1_000_000_000);
  const open = fs.promises.open;
  let firstChunk = 0;
  t.mock.method(fs.promises, "open", async (...args: Parameters<typeof open>) => {
    const input = await open(...args);
    if (args[0] === file) {
      const read = input.createReadStream.bind(input);
      t.mock.method(input, "createReadStream", () => read().once("data", chunk => {
        firstChunk = chunk.length;
        fs.writeFileSync(file, changed);
      }));
    }
    return input;
  });
  await assert.rejects(saveFileAs(request), FileChangedError);
  t.mock.restoreAll();
  assert.ok(firstChunk > 0 && firstChunk < original.length);
  assert.deepEqual(fs.readdirSync(root), ["original.bin"]);
  assert.deepEqual(fs.readFileSync(file), changed);

  await saveFileAs(request);
  assert.deepEqual(fs.readFileSync(target), changed);
  fs.writeFileSync(file, original);
  await assert.rejects(saveFileAs(request), { errorKind: "conflict" });
  assert.deepEqual(fs.readFileSync(target), changed);
});

test("Save as publishes a new file only inside the chosen Roots and excludes bibliographies", async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-save-as-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, "folder");
  const file = path.join(root, "original.md");
  const target = path.join(root, "original (사본).md");
  const bib = path.join(root, "references.bib");
  const source = Buffer.from("# Saved\r\n\r\nBody.\r\n");
  fs.mkdirSync(root);
  fs.writeFileSync(file, source);
  fs.writeFileSync(bib, "");
  const access = new RootAccess([base]);
  assert.deepEqual(suggestSaveAs({ root, path: file, extension: ".md" }, access), { name: "original (사본).md" });
  const request = { root, path: file, target };
  assert.equal((await saveFileAs(request, access)).path, target);
  assert.deepEqual(fs.readFileSync(target), source);
  assert.deepEqual(suggestSaveAs({ root, path: file, extension: ".md" }, access), { name: "original (사본 2).md" });
  await assert.rejects(saveFileAs(request, access), /file already exists/);
  await assert.rejects(saveFileAs({ ...request, target: path.join(base, "escape.md") }, access));
  await assert.rejects(saveFileAs({ ...request, path: bib, target: path.join(root, "copy.bib"), bytes: true }, access), /Bibliography/);
  assert.deepEqual(fs.readFileSync(file), source);
  assert.deepEqual(fs.readFileSync(target), source);
  assert.ok(!fs.existsSync(path.join(base, "escape.md")));
});

test("Save as and move preserve the same targets across favorites under the document media rule", async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-relocation-"));
  t.after(() => removeTestDirectory(base));
  const root = path.join(base, "source"), targetRoot = path.join(base, "reports"), deep = path.join(targetRoot, "deep");
  fs.mkdirSync(root);
  fs.mkdirSync(deep, { recursive: true });
  const file = path.join(root, "guide.md"), target = path.join(targetRoot, "copy.md");
  const image = path.join(root, "art.svg");
  fs.writeFileSync(image, "<svg/>");
  fs.writeFileSync(path.join(targetRoot, "art.svg"), "wrong image");
  const source = nativeSource('[Details](notes%20one.md?q=1#here "Title")\n\n:::{figure} ./art.svg\n\nCaption.\n:::\n');
  fs.writeFileSync(file, source);
  const access = new RootAccess([base]);
  const check = (doc: string) => {
    const loaded = loadDocumentFile(doc, access);
    const figure = loaded.document.blocks.find(block => block.block === "figure");
    assert.ok(figure?.block === "figure");
    assert.equal(resolveDocumentMediaPath(encodeURIComponent(figure.imageUrl), doc, access), image);
    assert.match(loaded.source, /\.\.\/source\/notes%20one\.md\?q=1#here "Title"/);
  };
  const request = { root, path: file, target, targetRoot };
  await saveFileAs(request, access);
  check(target);
  await assert.rejects(saveFileAs(request, access), /file already exists/);
  check(target);
  assert.equal(fs.readFileSync(file, "utf8"), source);
  await assert.rejects(saveFileAs({ ...request, root: base, targetRoot: base, target: path.join(deep, "copy.md") }, access), /references/);
  assert.equal(fs.existsSync(path.join(deep, "copy.md")), false);
  const moved = await renameFile({ root, path: file, destinationRoot: targetRoot, destinationFolder: targetRoot }, access);
  assert.deepEqual(moved.updatedDocuments, [moved.path]);
  check(moved.path);
});

test("a relative path cannot represent a different Windows drive", { skip: process.platform !== "win32" }, () => {
  assert.throws(() => relativeReference("notes.md", "D:/target/doc.md", "C:/source/notes.md", true));
});

test("Save as accepts a separate destination Root and respects operator restrictions", async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-save-as-roots-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, "source"), targetRoot = path.join(base, "destination");
  fs.mkdirSync(root);
  fs.mkdirSync(targetRoot);
  const file = path.join(root, "ref.md"), target = path.join(targetRoot, "copy.md");
  const source = "![Local image](art.svg)\n";
  fs.writeFileSync(file, source);
  fs.writeFileSync(path.join(root, "art.svg"), "<svg/>");
  const request = { root, path: file, target, targetRoot };
  const access = new RootAccess([root, targetRoot]);
  await assert.rejects(saveFileAs(request, access), /Cannot preserve image or link references/);
  assert.ok(!fs.existsSync(target));
  assert.equal((await saveFileAs({ ...request, bytes: true }, access)).path, target);
  assert.equal(fs.readFileSync(target, "utf8"), source);
  const nativeTarget = path.join(targetRoot, "report.md");
  fs.writeFileSync(file, "[Destination notes](../destination/notes.txt)\n");
  assert.equal((await saveFileAs({ ...request, target: nativeTarget }, access)).path, nativeTarget);
  assert.equal(fs.readFileSync(nativeTarget, "utf8"), "[Destination notes](../source/../destination/notes.txt)\n");
});

test("Save as for text Markdown is limited to a same-folder byte copy", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-save-as-text-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const directory = path.join(root, "reports");
  fs.mkdirSync(directory);
  const file = path.join(root, "plain.md"), target = path.join(directory, "copy.md");
  const source = Buffer.from("<!-- ![Local](art.svg) -->\r\n\r\nInline ![Remote](https://example.invalid/image.svg).\r\n");
  fs.writeFileSync(file, source);
  const request = { root, path: file, target };
  await assert.rejects(saveFileAs(request), /can only be saved in the same folder/);
  assert.ok(!fs.existsSync(target));
  const sameFolder = path.join(root, "copy.md");
  await saveFileAs({ ...request, target: sameFolder });
  assert.deepEqual(fs.readFileSync(sameFolder), source);
});

test("image rename checks admitted Figure read models below the chosen folder plus applied unsaved snapshots", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-image-rename-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const folder = path.join(root, "nested"); fs.mkdirSync(folder);
  const image = path.join(folder, "그림.svg"); fs.writeFileSync(image, "<svg/>");
  const reference = (url: string) => nativeSource(`# Images\n\n:::{figure} ${url}\n:alt: Figure\n\nCaption.\n:::\n`);
  const doc = path.join(root, "ref.md"); fs.writeFileSync(doc, reference("./nested/그림.svg"));
  const nested = path.join(folder, "nested.md"); fs.writeFileSync(nested, reference("그림.svg"));
  const foreign = path.join(root, "foreign.md"); fs.writeFileSync(foreign, "![image](nested/그림.svg)");
  const hidden = path.join(root, ".hidden.md"); fs.writeFileSync(hidden, reference("./nested/그림.svg"));
  const before = fs.readFileSync(doc);
  await assert.rejects(() => renameFile({ root, path: image, name: "new", referenceRoot: root, openDocuments: [doc, nested, hidden].map(path => ({ path })) }), error => {
    assert.ok(error instanceof ReferencedImageError);
    assert.deepEqual(new Set(error.references), new Set(["ref.md", ".hidden.md", path.join("nested", "nested.md")]));
    return true;
  });
  assert.deepEqual(fs.readFileSync(doc), before, "dirty refusal keeps all files unchanged");
  fs.writeFileSync(doc, nativeSource("# Empty\n")); fs.unlinkSync(nested); fs.unlinkSync(hidden);
  await assert.rejects(() => renameFile({ root, path: image, name: "new", referenceRoot: root, openDocuments: [{ path: doc, source: reference("./nested/그림.svg") }] }), ReferencedImageError);
  const result = await renameFile({ root, path: image, name: "new", referenceRoot: root });
  assert.equal(result.path, path.join(folder, "new.svg"));
  assert.equal(fs.readFileSync(result.path, "utf8"), "<svg/>");
});

// Fault hooks receive canonical commit targets, including when TEMP is an 8.3 alias.
for (const cleanupFailure of ["once", "rollback", "external", "twice"] as const) {
  test(`post-replacement cleanup failure (${cleanupFailure}) rolls back or reports the changed document`, async t => {
    const root = projectFolder(t, "litzio-rename-cleanup-");
    const image = path.join(root, "old.svg"), destination = path.join(root, "new.svg");
    const a = path.join(root, "a.md"), b = path.join(root, "b.md");
    const original = nativeSource(":::{figure} ./old.svg\n\nCaption.\n:::\n");
    fs.writeFileSync(image, "<svg/>"); fs.writeFileSync(a, original); fs.writeFileSync(b, original);
    const rename = fs.renameSync, rm = fs.rmSync;
    let replacements = 0, cleanupErrors = 0;
    t.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
      if (to === a && replacements && cleanupFailure === "rollback") throw new Error("rollback replacement failed");
      rename(from, to);
      if (to === a) replacements++;
    });
    t.mock.method(fs, "rmSync", (target: fs.PathLike, options?: fs.RmOptions) => {
      if (path.basename(String(target)).startsWith(".a.md.") && replacements > cleanupErrors &&
          (cleanupErrors === 0 || cleanupFailure === "twice")) {
        cleanupErrors++;
        if (cleanupFailure === "external") fs.writeFileSync(a, "External content after replacement");
        throw Object.assign(new Error("post-replacement cleanup denied"), { code: "EACCES" });
      }
      return rm(target, options);
    });
    try {
      const incomplete = cleanupFailure === "rollback" || cleanupFailure === "external";
      await assert.rejects(() => renameFile({ root, path: image, name: "new" }), error => {
        assert.ok(error instanceof ImageRenameError);
        assert.match(error.message, /post-replacement cleanup denied/);
        assert.deepEqual(error.updatedDocuments, incomplete ? [a] : []);
        assert.match(error.message, incomplete ? /Rollback incomplete/ : /rolled back/);
        if (cleanupFailure === "twice") assert.match(error.message, /Cleanup errors after verified content restoration/);
        return true;
      });
      assert.equal(cleanupErrors, cleanupFailure === "twice" ? 2 : 1);
      if (cleanupFailure === "rollback") assert.match(fs.readFileSync(a, "utf8"), /\.\/new.svg/);
      else assert.equal(fs.readFileSync(a, "utf8"), cleanupFailure === "external" ? "External content after replacement" : original);
      assert.equal(fs.readFileSync(b, "utf8"), original, "later documents were never attempted");
      assert.equal(fs.readFileSync(image, "utf8"), "<svg/>");
      assert.equal(fs.existsSync(destination), incomplete, "keep the new image while any changed document cannot be restored");
      assert.equal(fs.readdirSync(root).some(name => name.endsWith(".tmp")), false);
    } finally { t.mock.restoreAll(); }
  });
}

for (const failure of ["preflight", "publication", "document", "unlink", "rollback", "conflict", "case-only"] as const) {
  test(`image rename ${failure} failure preserves originals or reports incomplete rollback`, async t => {
    const root = projectFolder(t, "litzio-rename-failure-");
    const name = failure === "case-only" ? "OLD" : "new";
    const image = path.join(root, "old.svg"), destination = path.join(root, name + ".svg");
    const a = path.join(root, "a.md"), b = path.join(root, "b.md");
    const original = nativeSource(":::{figure} ./old.svg\n\nCaption.\n:::\n");
    fs.writeFileSync(image, "<svg/>"); fs.writeFileSync(a, original); fs.writeFileSync(b, original);
    fs.writeFileSync(path.join(root, "unreadable.md"), Buffer.from([0xff]));
    const rename = fs.renameSync, link = fs.linkSync, unlink = fs.unlinkSync, access = fs.accessSync;
    if (failure === "preflight") t.mock.method(fs, "accessSync", (target: fs.PathLike, mode?: number) => {
      if (target === b && mode === fs.constants.W_OK) throw new Error("preflight denied");
      return access(target, mode);
    });
    if (failure === "publication" || failure === "conflict") t.mock.method(fs, "linkSync", (from: fs.PathLike, to: fs.PathLike) => {
      if (failure === "publication") throw new Error("publication failed");
      fs.writeFileSync(b, "External content");
      return link(from, to);
    });
    if (failure === "document" || failure === "rollback" || failure === "case-only") t.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
      if (to === b || (failure === "rollback" && to === a && fs.readFileSync(from, "utf8") === original)) throw new Error("replacement failed");
      return rename(from, to);
    });
    // A read lets other requests open documents, which then cannot be replaced on Windows.
    const readFile = fs.promises.readFile;
    let restoredBeforeRead: boolean | undefined;
    if (failure === "document") t.mock.method(fs.promises, "readFile", (...args: Parameters<typeof readFile>) => {
      restoredBeforeRead ??= fs.readFileSync(a, "utf8") === original;
      return readFile(...args);
    });
    if (failure === "unlink") t.mock.method(fs, "unlinkSync", (target: fs.PathLike) => {
      if (target === image) throw new Error("unlink failed");
      return unlink(target);
    });
    try {
      if (failure === "preflight") await assert.rejects(() => renameFile({ root, path: image, name, openDocuments: [{ path:b }] }), ReferencedImageError,
        "dirty-document save guidance precedes write preflight");
      await assert.rejects(() => renameFile({ root, path: image, name }), error => {
        assert.ok(error instanceof Error);
        if (failure === "rollback") {
          assert.ok(error instanceof ImageRenameError);
          assert.match(error.message, /Rollback incomplete/);
          assert.ok(error.message.includes(a) && error.message.includes(image) && error.message.includes(destination));
          assert.deepEqual(error.updatedDocuments, [a]);
          assert.deepEqual(error.skippedDocuments, ["unreadable.md"]);
        } else if (["document", "unlink", "conflict"].includes(failure)) assert.match(error.message, /rolled back/);
        return true;
      });
      if (failure === "document") assert.equal(restoredBeforeRead, true);
      assert.equal(fs.readFileSync(image, "utf8"), "<svg/>");
      assert.equal(fs.readdirSync(root).includes(path.basename(destination)), failure === "rollback");
      assert.equal(fs.readFileSync(b, "utf8"), failure === "conflict" ? "External content" : original);
      if (failure === "rollback") assert.match(fs.readFileSync(a, "utf8"), /\.\/new.svg/);
      else assert.equal(fs.readFileSync(a, "utf8"), original);
      assert.equal(fs.readdirSync(root).some(name => name.endsWith(".tmp")), false);
    } finally { t.mock.restoreAll(); }
  });
}

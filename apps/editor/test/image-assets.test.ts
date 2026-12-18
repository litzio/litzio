import { removeTestDirectory } from "../../../test/helpers/test-directory.ts";
import { listenForFetch } from "../../../test/helpers/fetch-server.ts";
import { messageText } from "../src/ui-message.ts";
import { nativeSource } from "./helpers/document.ts";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { history, undo } from "@tiptap/pm/history";
import { EditorState, Plugin, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { editorExtensions, structureGuardPlugin } from "../src/editor-schema.tsx";
import { imageAssetsPlugin } from "../src/image-assets.ts";
import { insertFigureAfter, insertMermaidAfter, updateFigure } from "../src/block-commands.ts";
import { collectSupportedEdits, toTiptapDocument } from "../src/tiptap-document.ts";
import { loadEditableDocument } from "./helpers/document.ts";
import { reportAsCloudEntries } from "./helpers/cloud-entries.ts";
import { saveEdits } from "../server/document-replay.ts";
import { chooseImageAsset, createImageAsset, handleAssetRequest, rollbackImageAsset } from "../server/asset-api.ts";
import { createAuthoredDocumentFile } from "../server/document-authoring.ts";
import { documentReadRoot, resolveDocumentMediaPath } from "../server/document-path.ts";
import { RootAccess } from "../server/file-access.ts";
import { resolveMediaPath } from "../server/document-api.ts";
import { renameFile } from "../server/file-operations.ts";

// A complete 1x1 PNG, rather than a filename/signature-only pseudo image.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=", "base64");
// A 1x1 grey baseline JPEG: one quantization table, one-code DC/AC tables, one scan byte.
const JPEG = Buffer.from(`ffd8ffdb004300${"01".repeat(64)}ffc0000b080001000101011100` +
  `ffc400140001${"00".repeat(15)}00ffc400141001${"00".repeat(15)}00ffda0008010100003f003fffd9`, "hex");
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
const WEBP = Buffer.from("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==", "base64");
const key = randomBytes(32);

test("independent authoring owners retain the successful document image when the other creator fails", async t => {
  const { root } = fixture(t);
  // Independent module instances model the process-local state of two CLI/Host
  // owners over one filesystem. No subprocess startup or long-document delay.
  const first = await import(new URL("../server/document-authoring.ts?owner=first", import.meta.url).href);
  const second = await import(new URL("../server/document-authoring.ts?owner=second", import.meta.url).href);
  const prefix = "abcdefghijklmnopqrstuvwx";
  const existing = path.join(root, `${prefix}-existing.md`), successful = path.join(root, `${prefix}-ok.md`);
  const original = nativeSource("# Keep existing document\n");
  fs.writeFileSync(existing, original);
  const input = { authoring: { inputs: [{ key: "picture", blocks: [{ kind: "figure", imageAsset: "picture", imageAlt: "", caption: "Imported" }] }] },
    images: [{ key: "picture", mime: "image/png", base64: PNG.toString("base64") }] };
  const outcomes = await Promise.allSettled([first.createAuthoredDocumentFile(existing, input), second.createAuthoredDocumentFile(successful, input)]);
  assert.equal(outcomes[0].status, "rejected"); assert.equal(outcomes[1].status, "fulfilled");
  assert.equal(fs.readFileSync(existing, "utf8"), original);
  const source = fs.readFileSync(successful, "utf8");
  const relative = /\.\/assets\/[^\s]+\.png/.exec(source)![0];
  assert.deepEqual(fs.readFileSync(path.join(root, relative)), PNG);
  assert.deepEqual(fs.readdirSync(path.join(root, "assets")), ["picture.png"]); // Identical completed bytes are shared.

  // The same destination can still be shared by independent creators. A semantic
  // failure must retain bytes already reused by the successful creator.
  const same = path.join(root, "same.md");
  const invalid = structuredClone(input) as any;
  invalid.authoring.inputs[0].blocks[0].enumerator = "bad\nnumber";
  const shared = await Promise.allSettled([first.createAuthoredDocumentFile(same, invalid), second.createAuthoredDocumentFile(same, input)]);
  assert.equal(shared[0].status, "rejected"); assert.equal(shared[1].status, "fulfilled");
  const sharedPath = /\.\/assets\/[^\s]+\.png/.exec(fs.readFileSync(same, "utf8"))![0];
  assert.deepEqual(fs.readFileSync(path.join(root, sharedPath)), PNG);
});
function fixture(t: test.TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-asset-"));
  t.after(() => removeTestDirectory(root));
  const doc = path.join(root, "document.md");
  fs.writeFileSync(doc, nativeSource("# Images\n\nKeep this text.\n"));
  return { root, doc, assets: path.join(root, "assets") };
}

test("PNG assets have portable paths, unique names, and request-scoped rollback", t => {
  const { root, doc, assets } = fixture(t);
  const first = createImageAsset(doc, "image/png", PNG, key);
  const second = createImageAsset(doc, "image/png", PNG, key);
  assert.match(first.path, /^\.\/assets\/document-1\.png$/);
  assert.notEqual(first.path, second.path);
  assert.deepEqual(fs.readFileSync(path.resolve(root, first.path)), PNG);
  assert.equal(resolveMediaPath(first.path, doc), path.resolve(root, first.path));
  assert.equal(resolveMediaPath("./assets/../document.md", doc), doc); // Existing normalized in-bound media remains supported.
  const moved = path.join(root, "relocated");
  fs.mkdirSync(moved); fs.mkdirSync(path.join(moved, "assets"));
  fs.copyFileSync(doc, path.join(moved, "document.md"));
  fs.copyFileSync(path.resolve(root, first.path), path.join(moved, first.path));
  assert.deepEqual(fs.readFileSync(resolveMediaPath(first.path, path.join(moved, "document.md"))), PNG);
  rollbackImageAsset({ documentPath: doc, ...first }, key);
  assert.deepEqual(fs.readdirSync(assets), [path.basename(second.path)]);
  // Retry is safe; it does not remove the second request's file.
  rollbackImageAsset({ documentPath: doc, ...first }, key);
  assert.equal(fs.readFileSync(doc, "utf8"), nativeSource("# Images\n\nKeep this text.\n"));
});

test("Host filenames sanitize hints, retain Korean, use MIME, skip sequence gaps and never overwrite", async t => {
  const { root, doc, assets } = fixture(t);
  const create = (name: string) => createImageAsset(doc, "image/png", PNG, key, undefined, name);
  assert.throws(() => create("bad\ud800.png"), /Unicode/);
  assert.equal(fs.existsSync(assets), false);
  for (const [hint, expected] of [["회로도.jpeg", "회로도.png"], ["회로도.png", "회로도-2.png"],
    ["CON.jpg", "_CON.png"], ["dir/../bad?\u0001.jpg", "dir---bad--.png"],
    ["끝. .png", "끝.png"], ["image1.png", "image1.png"], ["a%2f.png", "a-2f.png"]]) {
    const created = create(hint);
    assert.equal(created.path, `./assets/${expected}`);
    assert.deepEqual(fs.readFileSync(resolveMediaPath(created.path.split("/").map(encodeURIComponent).join("/"), doc)), PNG);
  }
  fs.writeFileSync(path.join(assets, "document-8.jpg"), "existing");
  reportAsCloudEntries(t, "document-8.jpg"); // OneDrive files hold their number too.
  fs.writeFileSync(path.join(assets, "document-2.png"), "existing");
  fs.mkdirSync(path.join(assets, "document-90.png"));
  for (const [name, number] of [["image.png", 9], ["IMAGE.JPEG", 10], ["", 11], ["..", 12]] as const) {
    assert.equal(create(name).path, `./assets/document-${number}.png`);
  }
  assert.equal(fs.readFileSync(path.join(assets, "document-8.jpg"), "utf8"), "existing");
  assert.equal(createImageAsset(doc, "image/png", PNG, key, undefined, "image.png", "drop").path, "./assets/image.png");
  assert.equal(createImageAsset(doc, "image/png", PNG, key, undefined, "image.png", "drop").path, "./assets/image-2.png");
  assert.throws(() => createImageAsset(doc, "image/png", PNG, key, undefined, "image.png", "invalid"), /input source/);
  const long = create("한".repeat(150) + ".png");
  assert.ok(Buffer.byteLength(path.basename(long.path), "utf8") <= 255);
  const percent = create("100%.png");
  rollbackImageAsset({ documentPath: doc, ...percent }, key);
  assert.equal(fs.existsSync(path.resolve(root, percent.path)), false);
  const created = create("rollback.png");
  await renameFile({ root, path: path.resolve(root, created.path), name: "renamed" });
  rollbackImageAsset({ documentPath: doc, ...created }, key); // Never follows the rename.
  assert.deepEqual(fs.readFileSync(path.join(assets, "renamed.png")), PNG);
  fs.writeFileSync(path.resolve(root, created.path), "replacement");
  assert.throws(() => rollbackImageAsset({ documentPath: doc, ...created }, key), /changed/);
  assert.equal(fs.readFileSync(path.resolve(root, created.path), "utf8"), "replacement");
});

test("JPEG, GIF and WebP assets keep their format's extension and roll back like PNG", t => {
  const { root, doc, assets } = fixture(t);
  for (const [mime, bytes, extension] of [["image/jpeg", JPEG, "jpg"], ["image/gif", GIF, "gif"], ["image/webp", WEBP, "webp"]] as const) {
    const created = createImageAsset(doc, mime, bytes, key);
    assert.match(created.path, new RegExp(`^\\./assets/document-1\\.${extension}$`));
    assert.deepEqual(fs.readFileSync(path.resolve(root, created.path)), bytes);
    rollbackImageAsset({ documentPath: doc, ...created }, key);
  }
  // Bytes after a JPEG's end marker are kept, as some cameras append data there.
  createImageAsset(doc, "image/jpeg", Buffer.concat([JPEG, Buffer.from("trailer")]), key);
  assert.equal(fs.readdirSync(assets).length, 1);
});

test("invalid MIME, empty, truncated, fake and oversized images create no assets", t => {
  const { doc, assets } = fixture(t);
  for (const [mime, bytes] of [
    ["image/svg+xml", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")], ["image/jpeg", PNG], ["image/png", GIF], ["image/png;bad=1", PNG],
    ["image/png", Buffer.alloc(0)], ["image/png", PNG.subarray(0, 32)],
    ["image/jpeg", JPEG.subarray(0, -2)], ["image/gif", GIF.subarray(0, -1)], ["image/webp", WEBP.subarray(0, -1)],
    ["image/png", Buffer.from("not an image")], ["image/png", Buffer.alloc(10 * 1024 * 1024 + 1)],
  ] as const) {
    assert.throws(() => createImageAsset(doc, mime, bytes, key));
    assert.equal(fs.existsSync(assets), false);
  }
});

test("a publication collision never overwrites the existing file and retries safely", t => {
  const { root, doc, assets } = fixture(t);
  const original = fs.linkSync;
  let collided = "";
  t.mock.method(fs, "linkSync", (temporary: fs.PathLike, destination: fs.PathLike) => {
    if (!collided) {
      collided = String(destination);
      fs.writeFileSync(destination, "pre-existing");
    }
    return original(temporary, destination);
  });
  const created = createImageAsset(doc, "image/png", PNG, key);
  assert.equal(fs.readFileSync(collided, "utf8"), "pre-existing");
  assert.notEqual(path.resolve(root, created.path), collided);
  assert.equal(fs.readdirSync(assets).some(name => name.endsWith(".tmp")), false);
  rollbackImageAsset({ documentPath: doc, ...created }, key);
  assert.deepEqual(fs.readdirSync(assets), [path.basename(collided)]);
});

test("partial write and publication failures clean only this request's temp file", t => {
  const { doc, assets } = fixture(t);
  const original = fs.writeFileSync;
  const write = t.mock.method(fs, "writeFileSync", (file: fs.PathOrFileDescriptor, bytes: string | NodeJS.ArrayBufferView, options?: fs.WriteFileOptions) => {
    original(file, bytes instanceof Buffer ? bytes.subarray(0, 8) : bytes, options);
    throw new Error("injected disk failure");
  });
  assert.throws(() => createImageAsset(doc, "image/png", PNG, key), /disk failure/);
  assert.deepEqual(fs.readdirSync(assets), []);
  write.mock.restore();
  t.mock.method(fs, "linkSync", () => { throw new Error("injected publication failure"); });
  assert.throws(() => createImageAsset(doc, "image/png", PNG, key), /publication failure/);
  assert.deepEqual(fs.readdirSync(assets), []);
});

test("directory replacement during a write never deletes an unowned replacement file", t => {
  const { root, doc, assets } = fixture(t);
  const original = fs.closeSync;
  let replacement = "";
  t.mock.method(fs, "closeSync", (fd: number) => {
    original(fd);
    if (replacement) return;
    if (!fs.existsSync(assets)) return;
    const name = fs.readdirSync(assets)[0];
    // Raw document reads also close descriptors; simulate the race at the asset write.
    if (!name) return;
    fs.renameSync(assets, path.join(root, "moved-assets"));
    fs.mkdirSync(assets);
    replacement = path.join(assets, name);
    fs.writeFileSync(replacement, "unowned replacement");
  });
  assert.throws(() => createImageAsset(doc, "image/png", PNG, key), /directory|cleanup|changed/);
  assert.equal(fs.readFileSync(replacement, "utf8"), "unowned replacement");
});

test("creation never signs a rollback receipt for a file replaced after publication", t => {
  const { root, doc, assets } = fixture(t);
  const original = fs.unlinkSync;
  let replacement = "";
  t.mock.method(fs, "unlinkSync", (target: fs.PathLike) => {
    original(target);
    if (String(target).endsWith(".tmp") && !replacement) {
      replacement = path.join(assets, fs.readdirSync(assets).find(name => name.endsWith(".png"))!);
      fs.renameSync(replacement, path.join(root, "original.png"));
      fs.writeFileSync(replacement, "other actor's file");
    }
  });
  assert.throws(() => createImageAsset(doc, "image/png", PNG, key), /changed|ownership/);
  assert.equal(fs.readFileSync(replacement, "utf8"), "other actor's file");
});

test("failed publication validation retains a user's in-place edit to the published file", t => {
  const { doc, assets } = fixture(t);
  const original = fs.unlinkSync;
  let changed = "";
  t.mock.method(fs, "unlinkSync", (target: fs.PathLike) => {
    original(target);
    if (String(target).endsWith(".tmp") && !changed) {
      changed = path.join(assets, fs.readdirSync(assets).find(name => name.endsWith(".png"))!);
      fs.writeFileSync(changed, "user edited the same inode");
    }
  });
  assert.throws(() => createImageAsset(doc, "image/png", PNG, key), /changed|cleanup/);
  assert.equal(fs.readFileSync(changed, "utf8"), "user edited the same inode");
});

test("rollback refuses traversal, forged receipts and files modified after creation", t => {
  const { root, doc } = fixture(t);
  const created = createImageAsset(doc, "image/png", PNG, key);
  for (const assetPath of ["../outside.png", "/outside.png", "C:\\outside.png", "./assets/../document.md", "./assets/%2e%2e/document.md", "./assets/%252e%252e/document.md", "./assets/image\0.png"]) {
    assert.throws(() => rollbackImageAsset({ documentPath: doc, path: assetPath, rollbackToken: created.rollbackToken }, key));
  }
  assert.throws(() => rollbackImageAsset({ documentPath: doc, ...created, rollbackToken: "forged" }, key));
  fs.writeFileSync(path.resolve(root, created.path), "user replaced content");
  assert.throws(() => rollbackImageAsset({ documentPath: doc, ...created }, key), /changed|match/);
  assert.equal(fs.readFileSync(path.resolve(root, created.path), "utf8"), "user replaced content");
});

test("rollback refuses a replacement made between its stat and content read", t => {
  const { root, doc } = fixture(t);
  const created = createImageAsset(doc, "image/png", PNG, key);
  const file = path.resolve(root, created.path);
  const original = fs.lstatSync;
  let swapped = false;
  t.mock.method(fs, "lstatSync", (target: fs.PathLike) => {
    const stat = original(target);
    if (String(target) === file && !swapped) {
      swapped = true;
      fs.renameSync(file, file + ".original");
      fs.writeFileSync(file, PNG); // Same bytes, different inode.
    }
    return stat;
  });
  assert.throws(() => rollbackImageAsset({ documentPath: doc, ...created }, key), /changed|match|ownership/);
  assert.deepEqual(fs.readFileSync(file), PNG);
});

test("rollback restores a different inode replaced after validation instead of deleting it", t => {
  const { root, doc, assets } = fixture(t);
  const created = createImageAsset(doc, "image/png", PNG, key);
  const file = path.resolve(root, created.path);
  const original = fs.renameSync;
  let swapped = false;
  t.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
    if (String(from) === file && !swapped) {
      swapped = true;
      original(file, file + ".original");
      fs.writeFileSync(file, "other actor's file");
    }
    original(from, to);
  });
  assert.throws(() => rollbackImageAsset({ documentPath: doc, ...created }, key), /changed/);
  assert.equal(fs.readFileSync(file, "utf8"), "other actor's file");
  assert.equal(fs.readdirSync(assets).some(name => name.endsWith(".tmp")), false);
});

test("rollback quarantines into a fresh name instead of replacing a placeholder", t => {
  // Windows refuses to replace a just-created file while a scanner holds it (#111).
  const { root, doc } = fixture(t);
  const created = createImageAsset(doc, "image/png", PNG, key);
  const original = fs.renameSync;
  const replaced: boolean[] = [];
  t.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => { replaced.push(fs.existsSync(to)); original(from, to); });
  rollbackImageAsset({ documentPath: doc, ...created }, key);
  assert.deepEqual(replaced, [false]);
  assert.equal(fs.existsSync(path.resolve(root, created.path)), false);
});

test("rollback does not adopt a quarantine file replaced just after byte validation", t => {
  const { root, doc, assets } = fixture(t);
  const created = createImageAsset(doc, "image/png", PNG, key);
  const original = fs.closeSync;
  let swapped = false;
  t.mock.method(fs, "closeSync", (fd: number) => {
    original(fd);
    const name = fs.readdirSync(assets).find(name => name.startsWith(".rollback-") && fs.statSync(path.join(assets, name)).size > 0);
    if (name && !swapped) {
      swapped = true;
      const quarantine = path.join(assets, name);
      fs.renameSync(quarantine, path.join(root, "original.png"));
      fs.writeFileSync(quarantine, "other actor's file");
    }
  });
  assert.throws(() => rollbackImageAsset({ documentPath: doc, ...created }, key), /changed|ownership/);
  assert.equal(fs.readFileSync(path.resolve(root, created.path), "utf8"), "other actor's file");
});

test("asset and media symlink escapes are rejected", t => {
  const { root, doc, assets } = fixture(t);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-asset-outside-"));
  t.after(() => removeTestDirectory(outside));
  fs.writeFileSync(path.join(outside, "outside.png"), PNG);
  // Windows junctions do not require developer-mode symlink permission.
  fs.symlinkSync(outside, assets, process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => createImageAsset(doc, "image/png", PNG, key), /symlink|directory/);
  assert.throws(() => resolveMediaPath("./assets/outside.png", doc), /escape/);
  fs.unlinkSync(assets);
  fs.mkdirSync(assets);
  const created = createImageAsset(doc, "image/png", PNG, key);
  fs.renameSync(assets, path.join(root, "original-assets"));
  fs.symlinkSync(outside, assets, process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => rollbackImageAsset({ documentPath: doc, ...created }, key), /symlink|directory|match/);
  assert.deepEqual(fs.readdirSync(outside), ["outside.png"]);
});

test("relative reads stop below a volume or share root and cannot follow a directory alias up", t => {
  const { root, doc } = fixture(t);
  const volume = path.parse(root).root;
  for (const base of process.platform === "win32" ? [volume, "\\\\server\\share\\"] : [volume]) {
    const directory = path.join(base, "docs");
    assert.equal(documentReadRoot(path.join(directory, "a.md"), null), directory);
  }
  const dir = path.join(root, "nested", "docs");
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(doc, path.join(dir, "guide.md"));
  const alias = path.join(root, "alias");
  fs.symlinkSync(dir, alias, process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => resolveDocumentMediaPath("..%2Fimage.png", path.join(alias, "guide.md")), /escape/);
  assert.equal(documentReadRoot(path.join(dir, "guide.md"), new RootAccess([dir])), dir);
});

test("media paths reject cross-platform absolute and encoded traversal paths", t => {
  const { doc } = fixture(t);
  for (const assetPath of ["../outside.png", "%2e%2e/outside.png"]) {
    assert.throws(() => resolveMediaPath(assetPath, doc));
  }
  for (const assetPath of ["../../outside.png", "%252e%252e/outside.png", "C:outside.png", "C:\\outside.png", "C:/outside.png", "\\\\server\\image.png", "/outside.png", "image%00.png"]) {
    assert.throws(() => resolveMediaPath(assetPath, doc));
    assert.throws(() => resolveDocumentMediaPath(assetPath, doc));
  }
});

test("asset JSON endpoints reject malformed UTF-8 before copying or deleting files", async t => {
  const { root, doc, assets } = fixture(t);
  const source = path.join(root, "copy%2e.png");
  fs.writeFileSync(source, PNG);
  const original = fs.readFileSync(doc);
  const created = createImageAsset(doc, "image/png", PNG, key);
  const names = fs.readdirSync(assets);
  const server = createServer((req, res) => { void handleAssetRequest(req, res, key); });
  await listenForFetch(server);
  t.after(() => new Promise<void>(done => { server.close(() => done()); server.closeAllConnections(); }));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const url = `http://127.0.0.1:${address.port}/api/asset`;
  for (const [method, request] of [
    ["POST", { documentPath: doc, source }],
    ["DELETE", { documentPath: doc, ...created }],
  ] as const) {
    // Otherwise valid JSON: the formerly lossy decoder would accept it and mutate assets.
    const [before, after] = JSON.stringify({ ...request, note: "_BYTE_" }).split("_BYTE_");
    const body = Buffer.concat([Buffer.from(before), Buffer.from([0xff]), Buffer.from(after)]);
    const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /Invalid UTF-8/);
    assert.deepEqual(fs.readdirSync(assets), names);
    assert.deepEqual(fs.readFileSync(path.resolve(root, created.path)), PNG);
    assert.deepEqual(fs.readFileSync(source), PNG);
    assert.deepEqual(fs.readFileSync(doc), original);
  }
  const deleted = await fetch(url, { method: "DELETE", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ documentPath: doc, ...created }) });
  assert.equal(deleted.status, 204);
  assert.deepEqual(fs.readdirSync(assets), []);
});

test("binary Host endpoint sanitizes filename hints and bounds chunked uploads before writing", async t => {
  const { doc, assets } = fixture(t);
  const server = createServer((req, res) => { void handleAssetRequest(req, res, key); });
  await listenForFetch(server);
  t.after(() => new Promise<void>(done => { server.close(() => done()); server.closeAllConnections(); }));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const origin = `http://127.0.0.1:${address.port}`;
  const malformed = await fetch(`${origin}/api/asset?path=%ED%A0%80`, { method: "POST", headers: { "Content-Type": "image/png" }, body: PNG });
  assert.equal(malformed.status, 400);
  assert.match((await malformed.json()).error, /Invalid request query encoding/);
  assert.equal(fs.existsSync(assets), false);
  const url = `${origin}/api/asset?path=${encodeURIComponent(doc)}&name=../../injected.svg`;
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "image/png" }, body: PNG });
  assert.equal(response.status, 201);
  const created = await response.json();
  assert.equal(created.path, "./assets/----injected.png");
  assert.deepEqual(fs.readdirSync(assets), [path.basename(created.path)]);
  const deleted = await fetch(`${origin}/api/asset`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ documentPath: doc, ...created }) });
  assert.equal(deleted.status, 204);
  const status = await new Promise<number>(resolve => {
    const req = httpRequest(url, { method: "POST", headers: { "Content-Type": "image/png", "Transfer-Encoding": "chunked" } }, res => {
      res.resume(); res.on("end", () => resolve(res.statusCode!));
    });
    req.end(Buffer.alloc(10 * 1024 * 1024 + 1));
  });
  assert.equal(status, 413);
  assert.deepEqual(fs.readdirSync(assets), []);
});

test("unwritable Core snapshots and abnormal document locators cannot create assets", t => {
  const { doc, assets } = fixture(t);
  for (const locator of ["", doc + "\0", path.join(path.dirname(doc), "not-markdown.txt")]) {
    assert.throws(() => createImageAsset(locator, "image/png", PNG, key));
    assert.equal(fs.existsSync(assets), false);
  }
  fs.writeFileSync(doc, nativeSource("# Blocked\n\nPress {kbd}`Ctrl` now.\n"));
  assert.throws(() => createImageAsset(doc, "image/png", PNG, key), /Unsupported native content/);
  assert.equal(fs.existsSync(assets), false);
});

test("chosen images link within one parent and copy beyond it, including real link targets", t => {
  const { root: parent, doc: original } = fixture(t);
  const root = path.join(parent, "docs");
  fs.mkdirSync(root);
  const doc = path.join(root, "document.md"), assets = path.join(root, "assets");
  fs.copyFileSync(original, doc);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-choice-outside-"));
  t.after(() => removeTestDirectory(outside));
  const choose = (source: string) => chooseImageAsset({ documentPath: doc, source }, key);
  const sibling = path.join(parent, "sibling.png");
  fs.writeFileSync(sibling, PNG);
  assert.deepEqual(choose(sibling), { path: "./../sibling.png" });
  fs.mkdirSync(path.join(root, "figures 1"));
  fs.writeFileSync(path.join(root, "figures 1", "회로도.png"), PNG);
  fs.writeFileSync(path.join(root, "diagram.svg"), "<svg xmlns=\"http://www.w3.org/2000/svg\"/>");
  assert.deepEqual(choose(path.join(root, "figures 1", "회로도.png")), { path: "./figures 1/회로도.png" });
  assert.deepEqual(choose(path.join(root, "diagram.svg")), { path: "./diagram.svg" });
  // The media route decodes the URL-encoded path the Editor requests, once.
  fs.writeFileSync(path.join(root, "100%.png"), PNG);
  assert.deepEqual(choose(path.join(root, "100%.png")), { path: "./100%.png" });
  assert.equal(resolveMediaPath("100%25.png", doc), path.join(root, "100%.png"));
  assert.equal(fs.existsSync(assets), false, "Linking writes nothing");
  // A name the media route refuses to serve is copied instead of linked.
  fs.writeFileSync(path.join(root, "a%2e.png"), PNG);
  const unservable = choose(path.join(root, "a%2e.png"));
  assert.equal(unservable.path, "./assets/a-2e.png");
  rollbackImageAsset({ documentPath: doc, path: unservable.path, rollbackToken: unservable.rollbackToken! }, key);

  for (const [name, bytes] of [["photo.jpeg", JPEG], ["diagram.svg", "<svg/>"], ["fake.png", JPEG], ["notes.txt", "x"]] as const) {
    fs.writeFileSync(path.join(outside, name), bytes);
  }
  const copied = choose(path.join(outside, "photo.jpeg"));
  assert.match(copied.path, /^\.\/assets\/photo\.jpg$/);
  assert.deepEqual(fs.readFileSync(path.resolve(root, copied.path)), JPEG);
  rollbackImageAsset({ documentPath: doc, path: copied.path, rollbackToken: copied.rollbackToken! }, key);
  assert.deepEqual(fs.readdirSync(assets), []);
  assert.throws(() => choose(path.join(outside, "diagram.svg")), /can be copied/);
  assert.throws(() => choose(path.join(outside, "fake.png")), /complete PNG/);
  for (const source of [path.join(outside, "notes.txt"), outside, ""]) assert.throws(() => choose(source), /Choose a|Choose an/);
  assert.throws(() => choose(path.join(outside, "missing.png")), /does not exist/);
  assert.deepEqual(fs.readdirSync(assets), []);

  // A link inside the folder that resolves outside it is copied, never served through the link.
  fs.symlinkSync(outside, path.join(root, "linked"), process.platform === "win32" ? "junction" : "dir");
  assert.match(choose(path.join(root, "linked", "photo.jpeg")).path, /^\.\/assets\/photo\.jpg$/);
  assert.equal(fs.readFileSync(doc, "utf8"), nativeSource("# Images\n\nKeep this text.\n"));
});

function imageEditor(doc: string, reject: (reason: string) => void, host: Parameters<typeof imageAssetsPlugin>[0]["host"], extra: Plugin[] = [], hasActiveDraft?: (sourcePath: string) => boolean) {
  const schema = getSchema(editorExtensions());
  const baseline = toTiptapDocument(loadEditableDocument(nativeSource("Alpha.\n\nBeta.\n")));
  let pending = false;
  const plugin = imageAssetsPlugin({ documentPath: doc, reject, host, hasActiveDraft, pending: value => { pending = value; } });
  const view = {
    state: EditorState.create({ schema, doc: schema.nodeFromJSON(baseline), plugins: [history(), plugin, structureGuardPlugin(baseline, reason => reject(messageText(reason ?? "Structure rejected"))), ...extra] }),
    editable: true,
    hasFocus() { return true; },
    dispatch(this: { state: EditorState }, tr: Parameters<EditorState["apply"]>[0]) { this.state = this.state.applyTransaction(tr).state; },
    focus() {},
    posAtCoords() { return { pos: 2, inside: -1 }; },
  } as unknown as EditorView;
  const lifecycle = plugin.spec.view?.(view);
  const paste = (html = "", file = new File([PNG], "../../injected.svg", { type: "image/png" })) => {
    const event = { clipboardData: { files: [file], getData: () => html }, preventDefault() {} } as unknown as ClipboardEvent;
    return plugin.props.handleDOMEvents!.paste!.call(plugin, view, event);
  };
  const finished = async () => {
    for (let i = 0; i < 100 && pending; i++) await new Promise(resolve => setTimeout(resolve, 2));
    assert.equal(pending, false, "image request finished");
  };
  return { view, plugin, paste, finished, destroy: () => lifecycle?.destroy?.() };
}

test("image paste inserts a Core-backed Figure as one independent Undo event", async t => {
  const { doc, assets } = fixture(t);
  const errors: string[] = [];
  const e = imageEditor(doc, reason => errors.push(reason), {
    create: async file => createImageAsset(doc, file.type, Buffer.from(await file.arrayBuffer()), key),
    rollback: async created => rollbackImageAsset({ documentPath: doc, ...created }, key),
  });
  e.view.dispatch(e.view.state.tr.insertText("typed ", 1));
  assert.equal(e.paste('<p>Text alongside screenshot</p>'), true);
  await e.finished();
  assert.deepEqual(errors, []);
  const figure = e.view.state.doc.child(1);
  assert.equal(figure.type.name, "figure");
  assert.match(figure.attrs.imageUrl, /^\.\/assets\/document-1\.png$/);
  assert.equal(figure.attrs.imageAlt, "");
  const saved = saveEdits(nativeSource("Alpha.\n\nBeta.\n"), collectSupportedEdits(loadEditableDocument(nativeSource("Alpha.\n\nBeta.\n")), e.view.state.doc.toJSON()));
  assert.match(saved.markdown, /!\[\]\(\.\/assets\/document-1\.png\)/);
  assert.equal(undo(e.view.state, tr => e.view.dispatch(tr)), true);
  assert.equal(e.view.state.doc.childCount, 2);
  assert.equal(e.view.state.doc.firstChild!.textContent, "typed Alpha.");
  // Filesystem Undo/GC is deliberately not tied to engine history.
  assert.equal(fs.readdirSync(assets).length, 1);
  // A type the Host does not store is refused before any request.
  assert.equal(e.paste("", new File(["<svg/>"], "drawing.svg", { type: "image/svg+xml" })), true);
  assert.match(errors.join(" "), /one PNG, JPEG, GIF or WebP image/);
  assert.equal(fs.readdirSync(assets).length, 1);
});

test("image paste fills a pending Figure without moving its caption caret, as one Undo event", async t => {
  const { doc } = fixture(t);
  const errors: string[] = [];
  const e = imageEditor(doc, reason => errors.push(reason), {
    create: async () => ({ path: "./assets/image-filled.png", rollbackToken: "receipt" }),
    rollback: async () => { throw new Error("Accepted fill must not roll back"); },
  });
  e.view.dispatch(insertFigureAfter(e.view.state, 0));
  const position = e.view.state.doc.firstChild!.nodeSize;
  const caption = e.view.state.tr.insertText("Reserved caption", position + 1);
  e.view.dispatch(caption.setSelection(TextSelection.create(caption.doc, position + 5)));
  const before = e.view.state;
  e.paste(); await e.finished();
  assert.deepEqual(errors, []);
  assert.equal(e.view.state.doc.nodeAt(position)?.attrs.imageUrl, "./assets/image-filled.png");
  assert.deepEqual(e.view.state.selection.toJSON(), before.selection.toJSON(), "Fill retains the original caret offset inside the Figure caption");
  assert.equal(e.view.state.selection.$from.parent, e.view.state.doc.nodeAt(position));
  assert.equal(undo(e.view.state, tr => e.view.dispatch(tr)), true);
  assert.deepEqual(e.view.state.doc.toJSON(), before.doc.toJSON(), "One Undo restores the pending Figure and its caption");
});

test("image paste beside a Mermaid Figure inserts an image without replacing its source", async t => {
  const { doc } = fixture(t);
  const errors: string[] = [];
  const e = imageEditor(doc, reason => errors.push(reason), {
    create: async () => ({ path: "./assets/image.png", rollbackToken: "receipt" }),
    rollback: async () => { throw new Error("Accepted insertion must not roll back"); },
  });
  e.view.dispatch(insertMermaidAfter(e.view.state, 0));
  const position = e.view.state.selection.from;
  const mermaid = e.view.state.doc.nodeAt(position)!;
  e.paste(); await e.finished();
  assert.deepEqual(errors, []);
  assert.ok(e.view.state.doc.nodeAt(position)?.eq(mermaid));
  assert.equal(e.view.state.doc.nodeAt(position + mermaid.nodeSize)?.attrs.imageUrl, "./assets/image.png");
  e.destroy();
});

test("rejected Figure insertion rolls back its created asset and retains the document", async t => {
  const { doc, assets } = fixture(t);
  const errors: string[] = [];
  const e = imageEditor(doc, reason => errors.push(reason), {
    create: async file => createImageAsset(doc, file.type, Buffer.from(await file.arrayBuffer()), key),
    rollback: async created => rollbackImageAsset({ documentPath: doc, ...created }, key),
  }, [new Plugin({ filterTransaction: tr => !tr.docChanged })]);
  const before = e.view.state.doc.toJSON();
  e.paste(); await e.finished();
  assert.deepEqual(e.view.state.doc.toJSON(), before);
  assert.deepEqual(fs.readdirSync(assets), []);
  assert.match(errors.join(" "), /insert|rejected/i);
});

test("Host failure preserves document; rollback failure reports the remaining path", async t => {
  const { doc } = fixture(t);
  const errors: string[] = [];
  const e = imageEditor(doc, reason => errors.push(reason), {
    create: async () => { throw new Error("disk denied"); }, rollback: async () => { throw new Error("should not rollback"); },
  });
  const before = e.view.state.doc.toJSON();
  e.paste(); await e.finished();
  assert.deepEqual(e.view.state.doc.toJSON(), before);
  assert.match(errors.join(" "), /disk denied/);
  const failed = imageEditor(doc, reason => errors.push(reason), {
    create: async () => ({ path: "./assets/image-created.png", rollbackToken: "receipt" }),
    rollback: async () => { throw new Error("delete denied"); },
  }, [new Plugin({ filterTransaction: tr => !tr.docChanged })]);
  failed.paste(); await failed.finished();
  assert.match(errors.join(" "), /rollback failed.*\.\/assets\/image-created\.png.*delete denied/i);
});

test("pending upload maps its block through typing, preserves the newer caret and cancels a changed empty Figure", async t => {
  const { doc } = fixture(t);
  let resolve!: (created: { path: string; rollbackToken: string }) => void;
  const e = imageEditor(doc, () => {}, {
    create: () => new Promise(done => { resolve = done; }), rollback: async () => {},
  });
  e.paste();
  const typing = e.view.state.tr.insertText("before ", 1);
  e.view.dispatch(typing.setSelection(TextSelection.create(typing.doc, 3)));
  resolve({ path: "./assets/image-mapped.png", rollbackToken: "receipt" });
  await e.finished();
  assert.equal(e.view.state.doc.child(1).type.name, "figure");
  assert.equal(e.view.state.selection.from, 3);
  assert.equal(e.view.state.doc.firstChild!.textContent, "before Alpha.");

  // A Figure fill cannot become an insertion or overwrite a newer value while awaiting the Host.
  for (const change of ["caption", "label", "image", "delete", "draft"] as const) {
    const errors: string[] = [];
    const rolledBack: string[] = [];
    let draftPath: string | undefined;
    const filling = imageEditor(doc, reason => errors.push(reason), {
      create: () => new Promise(done => { resolve = done; }),
      rollback: async created => { rolledBack.push(created.path); },
    }, [], sourcePath => sourcePath === draftPath);
    filling.view.dispatch(insertFigureAfter(filling.view.state, 0));
    filling.paste();
    const position = filling.view.state.doc.firstChild!.nodeSize;
    if (change === "draft") draftPath = String(filling.view.state.doc.nodeAt(position)!.attrs.sourcePath);
    if (change === "caption") filling.view.dispatch(filling.view.state.tr.insertText("New caption", position + 1));
    if (change === "label") filling.view.dispatch(updateFigure(filling.view.state, position, { label: "fig-new" }));
    if (change === "image") filling.view.dispatch(updateFigure(filling.view.state, position, { imageUrl: "./newer.png" }));
    if (change === "delete") filling.view.dispatch(filling.view.state.tr.delete(position, position + filling.view.state.doc.nodeAt(position)!.nodeSize));
    const changed = filling.view.state.doc.toJSON();
    resolve({ path: "./assets/image-cancelled.png", rollbackToken: "receipt" });
    await filling.finished();
    assert.deepEqual(filling.view.state.doc.toJSON(), changed, `${change} cancels the fill without changing the newer document`);
    assert.deepEqual(rolledBack, ["./assets/image-cancelled.png"]);
    assert.match(errors.join(" "), /cancelled/);
  }
});

test("upload completion leaves focus in a draft input outside the document", async t => {
  const { doc } = fixture(t);
  let resolve!: (created: { path: string; rollbackToken: string }) => void;
  const e = imageEditor(doc, () => {}, {
    create: () => new Promise(done => { resolve = done; }), rollback: async () => {},
  });
  e.paste();
  e.view.hasFocus = () => false;
  e.view.focus = () => { throw new Error("Upload stole focus"); };
  const caret = e.view.state.selection.from;
  resolve({ path: "./assets/image-focus.png", rollbackToken: "receipt" }); await e.finished();
  assert.equal(e.view.state.selection.from, caret);
  assert.equal(e.view.state.doc.child(1).type.name, "figure");
});

test("destroyed Editor rolls back delayed upload; internal rich and text-only input bypass asset upload", async t => {
  const { doc, assets } = fixture(t);
  let resolve!: () => void;
  const ready = new Promise<void>(done => { resolve = done; });
  const errors: string[] = [];
  const e = imageEditor(doc, reason => errors.push(reason), {
    create: async file => { await ready; return createImageAsset(doc, file.type, Buffer.from(await file.arrayBuffer()), key); },
    rollback: async created => rollbackImageAsset({ documentPath: doc, ...created }, key),
  });
  assert.equal(e.paste('<p data-litzio-type="paragraph">Internal</p>'), false);
  assert.equal(e.plugin.props.handleDOMEvents!.paste!.call(e.plugin, e.view, { clipboardData: { files: [], getData: () => "text" }, preventDefault() {} } as unknown as ClipboardEvent), false);
  e.paste(); e.destroy(); resolve(); await e.finished();
  assert.deepEqual(fs.readdirSync(assets), []);
  assert.equal(e.view.state.doc.childCount, 2);
  assert.match(errors.join(" "), /closed|cancel|insert/i);
});

test("plugin views recreated for a changed plugin set keep a delayed upload", async t => {
  const { doc } = fixture(t);
  let resolve!: () => void;
  const ready = new Promise<void>(done => { resolve = done; });
  const errors: string[] = [];
  const e = imageEditor(doc, reason => errors.push(reason), {
    create: async file => { await ready; return createImageAsset(doc, file.type, Buffer.from(await file.arrayBuffer()), key); },
    rollback: async () => { throw new Error("Accepted insertion must not roll back"); },
  });
  e.paste();
  // EditorView.updatePluginViews: destroy every plugin view, then create one per plugin again.
  e.destroy(); const recreated = e.plugin.spec.view!(e.view);
  resolve(); await e.finished();
  assert.deepEqual(errors, []);
  assert.equal(e.view.state.doc.child(1).type.name, "figure");
  recreated.destroy?.();
});

for (const field of ["dev", "ino"] as const) {
  test(`asset rollback distinguishes large ${field} identities`, t => {
    const { root, doc } = fixture(t);
    let identity = 2n ** 54n;
    assert.equal(Number(identity), Number(identity + 1n));
    for (const method of ["lstatSync", "fstatSync"] as const) {
      const original = fs[method].bind(fs);
      t.mock.method(fs, method, (file: any, options?: fs.StatOptions) => {
        const stat = original(file, options as any);
        return Object.assign(stat, { [field]: options?.bigint ? identity : Number(identity) });
      });
    }
    const created = createImageAsset(doc, "image/png", PNG, key);
    identity++;
    assert.throws(() => rollbackImageAsset({ documentPath: doc, ...created }, key), /Asset file changed; rollback refused/);
    assert.deepEqual(fs.readFileSync(path.join(root, created.path)), PNG);
    identity--;
    rollbackImageAsset({ documentPath: doc, ...created }, key);
    assert.equal(fs.existsSync(path.join(root, created.path)), false);
  });
}


test("authored save creates missing parents only within roots and removes request-owned empty folders on failure", async t => {
  const { root } = fixture(t);
  const access = new RootAccess([root]);
  const input = { authoring: { inputs: [{ key: "text", blocks: [{ kind: "paragraph", text: "Saved" }] }] }, images: [] };
  for (const folder of ["one", "two/nested", Array(4).fill("long-" + "x".repeat(55)).join("/")]) {
    const file = path.join(root, folder, "result.md");
    await createAuthoredDocumentFile(file, input, access);
    assert.match(fs.readFileSync(file, "utf8"), /Saved/);
  }
  const outside = path.join(root, "..", path.basename(root) + "-outside", "nested", "result.md");
  await assert.rejects(createAuthoredDocumentFile(outside, input, access), /outside/);
  assert.equal(fs.existsSync(path.dirname(path.dirname(outside))), false);
  const failed = path.join(root, "failed", "nested", "result.md");
  await assert.rejects(createAuthoredDocumentFile(failed, input, access, () => {
    if (fs.existsSync(path.dirname(failed))) throw new Error("publication refused");
  }), /publication refused/);
  assert.equal(fs.existsSync(path.join(root, "failed")), false);
  await assert.rejects(createAuthoredDocumentFile(failed, input, access, () => {
    if (fs.existsSync(path.dirname(failed))) {
      fs.writeFileSync(path.join(path.dirname(failed), "other.txt"), "another writer");
      throw new Error("publication refused");
    }
  }), /publication refused/);
  assert.equal(fs.readFileSync(path.join(path.dirname(failed), "other.txt"), "utf8"), "another writer");
  fs.rmSync(path.join(root, "failed"), { recursive: true });
  const bad = { ...input, images: [{ key: "bad", mime: "image/png", base64: "AA==" }] };
  await assert.rejects(createAuthoredDocumentFile(failed, bad, access));
  assert.equal(fs.existsSync(path.join(root, "failed")), false);
});

test("authored image keys produce portable bounded names and preserve existing bytes across documents", async t => {
  const { root } = fixture(t);
  const keys = ["table-003", "dir/bad?", "CON", "Chart", "chart", "한".repeat(100)];
  const input = { authoring: { inputs: [{ key: "figures", blocks: keys.map(key => ({ kind: "figure", imageAsset: key, imageAlt: "Image", caption: key })) }] },
    images: keys.map(key => ({ key, mime: "image/png", base64: PNG.toString("base64") })) };
  fs.mkdirSync(path.join(root, "assets"));
  fs.writeFileSync(path.join(root, "assets", "table-003.png"), "keep existing");
  const file = path.join(root, "first.md");
  await createAuthoredDocumentFile(file, input);
  const names = fs.readdirSync(path.join(root, "assets"));
  const hash = createHash("sha256").update(PNG).digest("hex").slice(0, 8);
  for (const name of [`table-003-${hash}.png`, "dir-bad-.png", "_con.png", "chart.png"]) assert.ok(names.includes(name), name);
  assert.ok(names.every(name => Buffer.byteLength(name) <= 93));
  assert.equal(fs.readFileSync(path.join(root, "assets", "table-003.png"), "utf8"), "keep existing");
  await createAuthoredDocumentFile(path.join(root, "second.md"), input);
  assert.deepEqual(fs.readdirSync(path.join(root, "assets")), names);
  assert.equal(loadEditableDocument(fs.readFileSync(file, "utf8")).blocks.length, keys.length);
  for (const name of names.filter(name => name !== "table-003.png")) assert.deepEqual(fs.readFileSync(resolveMediaPath(`assets/${encodeURIComponent(name)}`, file)), PNG);
});


test("successive documents with the same key and different bytes keep both images", async t => {
  const { root } = fixture(t);
  const alternate = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAMAAAABACAIAAADDDu+IAAAA8ElEQVR4nO3SoQ0CQQAAwe8KiaATFDXQAA5Dq4QgseQly+X/kkm2gBWzPF9v6eeWzQ80dQApBZBSACkFkFIAbdz9fBza6H+ANg4gpQBSCiClAFIKIKUAUgogpQBSCiClAFIKoJ12ul2HBhBAAAEEEEAAAbTHAAIIIIAAAmjSAAIIIIAAAmjSAAIIIIAAAmjSAAIIIIAAAmjV4fIYGkAAAQQQQAABBBBAAAEEEEAAAQQQQAABBBBAAAEEEEAAAQQQQAABBBBAAAEEEEAAAQQQQAABBBBAAAEEEEAAAQQQQP8FJH0HkFIAKQWQUgApBZBSHwWDNS8DL1+0AAAAAElFTkSuQmCC", "base64");
  const request = (bytes: Buffer) => ({ authoring: { inputs: [{ key: "source", blocks: [{ kind: "figure", imageAsset: "chart", imageAlt: "Chart", caption: "Chart" }] }] },
    images: [{ key: "chart", mime: "image/png", base64: bytes.toString("base64") }] });
  await createAuthoredDocumentFile(path.join(root, "first.md"), request(PNG));
  await createAuthoredDocumentFile(path.join(root, "second.md"), request(alternate));
  const suffix = createHash("sha256").update(alternate).digest("hex").slice(0, 8);
  assert.deepEqual(fs.readFileSync(path.join(root, "assets", "chart.png")), PNG);
  assert.deepEqual(fs.readFileSync(path.join(root, "assets", `chart-${suffix}.png`)), alternate);
  assert.match(fs.readFileSync(path.join(root, "second.md"), "utf8"), new RegExp(`chart-${suffix}\\.png`));
});

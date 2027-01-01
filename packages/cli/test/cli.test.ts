import { writeSeriesReader } from "../../../test/helpers/series-reader.ts";
import { createPluginService } from "../../../apps/editor/server/plugin-service.ts";
import { createSeriesCache } from "../../../apps/editor/server/timeseries-cache.ts";
import { executeTimeseries } from "../../../apps/editor/server/timeseries.ts";
import { RootAccess } from "../../../apps/editor/server/file-access.ts";
import { removeTestDirectory } from "../../../test/helpers/test-directory.ts";
import type { Document } from "@litzio/core";
import { readDocument, writeDocument, FileChangedError } from "@litzio/plugin-sdk/node";
import { mergeParagraphWithPrevious, splitParagraph, updateHeadingLevel, removeBlock, insertParagraph, machineNodes } from "@litzio/plugin-sdk";
import { DAEMON_INSTANCE_HEADER, DAEMON_PROTOCOL } from "../../../apps/editor/shared/daemon-version.ts";
import { requestOriginAllowed } from "../../../apps/editor/server/host-request-policy.ts";
import { registerHooks, syncBuiltinESMExports } from "node:module";
import assert from "node:assert/strict";
import { promisify } from "node:util";
import { execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  getEditableDocument,
  inspectDocument,
  insertHardBreak,
  moveBlock,
  parse,
  replaceText,
  serialize,
  validateStructure,
  citationReport,
  updateLabel,
  updateTableCell,
  numberingReport,
} from "@litzio/core";
import { textRevision } from "@litzio/file-commit";
import { isReadOnlyCommand, runCli, runCliAsync } from "../src/cli.ts";
import { parseHostOrigin } from "../src/host-json-request.ts";
import { handleDocumentRequest } from "../../../apps/editor/server/document-api.ts";
import { OPEN_FILE_ROUTE, OPEN_SUBMISSION_ENV } from "../../../apps/editor/shared/open-file.ts";
import { versionText } from "../src/version.ts";
import { listenForFetch } from "../../../test/helpers/fetch-server.ts";

const cliRoot = fileURLToPath(new URL("..", import.meta.url));
const nativeSource = (body: string): string => `---\nlitzio: 1\n---\n\n${body}`;
const fixtures = mkdtempSync(path.join(tmpdir(), "litzio-cli-native-fixtures-"));
process.env.LITZIO_DATA_DIR = fixtures;
process.env.LITZIO_PLUGINS_SETTINGS_FILE = path.join(fixtures, "plugins.json");
process.env.LITZIO_ASSISTANT_SETTINGS_FILE = path.join(fixtures, "assistant.json");
process.env.LITZIO_ASSISTANT_CWD = path.join(fixtures, "assistant");

after(() => rmSync(fixtures, { recursive: true, force: true }));
const fixture = path.join(fixtures, "document.md");

test("replace-text exposes case options, counts committed changes, and leaves zero-match files byte-identical", () => {
  const file = path.join(fixtures, "replace-all.md");
  const source = nativeSource("# Motor notes\n\n\nA mo**to**r and MOTOR.\n");
  writeFileSync(file, source);
  const command = ["replace-text", file, "--from", "Motor", "--to", "drive", "--all"];
  const preview = run([...command, "--ignore-case", "--dry-run", "--format", "json"]);
  assert.equal(preview.status, 0, preview.stderr);
  const output = JSON.parse(preview.stdout);
  assert.equal(output.replaced, 3);
  assert.equal(readFileSync(file, "utf8"), source);

  const committed = run(command);
  assert.equal(committed.status, 0, committed.stderr);
  assert.equal(committed.stdout, "Replaced 1 match.\nNormalized Markdown lines: 1\n");
  assert.equal(readFileSync(file, "utf8"), nativeSource("# drive notes\n\nA mo**to**r and MOTOR.\n"));

  writeFileSync(file, source);
  const zero = run(["replace-text", file, "--from", "absent", "--to", "drive", "--all"]);
  assert.equal(zero.status, 0, zero.stderr);
  assert.equal(zero.stdout, "Replaced 0 matches.\n");
  assert.equal(readFileSync(file, "utf8"), source);

  const batch = path.join(fixtures, "replace-all-batch.json");
  writeFileSync(batch, JSON.stringify([{ command: "replace-text", from: "absent", to: "drive", all: true, "ignore-case": true }]));
  assert.equal(run(["apply-batch", file, "--operations", batch]).status, 0);
  assert.equal(readFileSync(file, "utf8"), source);

  const single = run(["replace-text", file, "--from", "MOTOR", "--to", "drive", "--ignore-case"]);
  assert.equal(single.status, 0, single.stderr);
  assert.equal(single.stdout, "Normalized Markdown lines: 1\n");
  assert.match(readFileSync(file, "utf8"), /^# drive notes$/m);
  assert.match(readFileSync(file, "utf8"), /mo\*\*to\*\*r and MOTOR\./);

  const beforeRefusal = nativeSource("# Motor\n\nA Motor.\n");
  writeFileSync(file, beforeRefusal);
  const refusal = run(["replace-text", file, "--from", "Motor", "--to", "", "--all"]);
  assert.equal(refusal.status, 1);
  assert.equal(refusal.stdout, "");
  assert.match(refusal.stderr, /empty heading/);
  assert.equal(readFileSync(file, "utf8"), beforeRefusal);
});

test("plain replacements refuse mixed matches without rewriting file bytes", () => {
  const file = path.join(fixtures, "mixed-matches.md");
  for (const [body, args, target] of [
    ["# ABCD [ab](https://example.org)**cd**", ["replace-text", file, "--ignore-case"], "[1]"],
    ["| H |\n| --- |\n| abcd `ab`cd |", ["update-node-text", file, "--path", "1,1,0"], "[1,1,0]"],
  ] as const) {
    const before = Buffer.from("\uFEFF" + nativeSource(body + "\n").replaceAll("\n", "\r\n"));
    writeFileSync(file, before);
    const result = run([...args, "--from", "abcd", "--to", "new"]);
    assert.equal(result.status, 1, result.stderr);
    assert.ok(result.stderr.includes(target), result.stderr);
    assert.deepEqual(readFileSync(file), before);
  }
});

test("update-node-text preserves inline code and the other cells on disk", () => {
  const file = path.join(fixtures, "cell-text.md");
  writeFileSync(file, nativeSource("| old |\n| --- |\n| `old` |\n"));
  const result = run(["update-node-text", file, "--path", "1,1,0", "--from", "old", "--to", "$$"]);
  assert.equal(result.status, 0, result.stderr);
  const cells = machineNodes(getEditableDocument(parse(readFileSync(file, "utf8")))).filter(node => node.type === "cell");
  assert.deepEqual(cells.map(cell => cell.content), [[{ kind: "text", text: "old" }], [{ kind: "code", value: "$$" }]]);
});

test("inspect appends both counts without changing the file or revision", () => {
  const file = path.join(fixtures, "character-count.md");
  const source = nativeSource("Hello world.\n");
  writeFileSync(file, source);
  const json = run(["inspect", file, "--format", "json"]);
  assert.equal(json.status, 0, json.stderr);
  const result = JSON.parse(json.stdout);
  assert.equal(result.revision, textRevision(source));
  assert.deepEqual(result.characterCount, { withSpaces: 12, withoutSpaces: 11 });
  const text = run(["inspect", file]);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /Characters \(with spaces\): 12\r?\nCharacters \(without spaces\): 11\r?\n$/);
  assert.equal(readFileSync(file, "utf8"), source);
});

test("the reset guard distinguishes Host queries from writes after parsing options", () => {
  const host = ["--host", "http://127.0.0.1", "--json"];
  assert.ok(isReadOnlyCommand(["plugins", "list", ...host]));
  assert.ok(isReadOnlyCommand(["plugins", ...host, "settings", "sample"]));
  assert.ok(!isReadOnlyCommand(["plugins", ...host, "settings", "sample", "--file", "settings.json"]));
  assert.ok(!isReadOnlyCommand(["plugins", "--unknown", "list", ...host]));
  assert.ok(isReadOnlyCommand(["workflows", ...host, "list"]));
  assert.ok(!isReadOnlyCommand(["workflows", ...host, "start", "list"]));
  assert.ok(isReadOnlyCommand(["connections", "status", ...host]));
  assert.ok(!isReadOnlyCommand(["connections", "disconnect", ...host]));
  assert.ok(isReadOnlyCommand(["highlight-sets", ...host, "export", "sample"]));
  assert.ok(!isReadOnlyCommand(["highlight-sets", "--out=copy.json", ...host, "export", "sample"]));
  assert.ok(!isReadOnlyCommand(["highlight-sets", ...host, "unknown"]));
});

test("read-only CLI commands run without a reset lease while writers still refuse a blocked guard", async t => {
  const blockedGuard = path.join(fixtures, "guard-is-a-file");
  writeFileSync(blockedGuard, "blocked");
  const document = path.join(fixtures, "read-only-guard.md");
  writeFileSync(document, nativeSource("Keep this document."));
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const options = { encoding: "utf8", env: { ...process.env, LITZIO_RESET_DIR: blockedGuard }, windowsHide: true } as const;
  const execute = (args: string[]) => spawnSync(process.execPath, ["--import", "tsx", cli, ...args], options);
  for (const args of [["check", document, "--format", "json"], ["inspect", document, "--format", "json"], ["compare", document, document, "--json"], ["insert-figure", "-h"], ["--help"], ["-h"], ["--version"]]) {
    const result = execute(args);
    assert.equal(result.status, 0, result.stderr);
  }
  const requests: string[] = [];
  const server = createServer((req, res) => {
    if (req.url === "/daemon/health") return res.end(JSON.stringify({ protocolVersion: DAEMON_PROTOCOL, instanceId: "instance" }));
    requests.push(req.method + " " + req.url);
    res.end("{}");
  });
  await listenForFetch(server);
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const origin = "http://127.0.0.1:" + (server.address() as { port: number }).port;
  for (const [args, route] of [
    [["assistant", "file-change-compare", "chat", "turn", document], "/api/assistant/conversations"],
    [["plugins", "sources", "publications", "source"], "/api/plugins"],
  ] as const) {
    await t.test(args[0], async () => {
      await promisify(execFile)(process.execPath, ["--import", "tsx", cli, ...args, "--host", origin, "--json"], options);
      assert.deepEqual(requests.splice(0), ["POST " + route]);
    });
  }
  const target = path.join(fixtures, "guard-refused.md"), write = execute(["create", target]);
  assert.equal(write.status, 1);
  assert.match(write.stderr, /app-reset writer guard/);
  assert.match(write.stderr, /This write command cannot run with restricted permissions\. Edit the document file directly with the editing tool, then run litzio check\./);
  assert.doesNotMatch(write.stderr, /request execution approval/);
  assert.equal(fs.existsSync(target), false);
  assert.equal(readFileSync(document, "utf8"), nativeSource("Keep this document."));
});

test("move CLI prints the Host response and refuses a conflicting destination", async t => {
  const root = path.join(fixtures, "move-cli"), destinationFolder = path.join(fixtures, "move-cli-destination");
  mkdirSync(root, { recursive: true });
  mkdirSync(destinationFolder, { recursive: true });
  const source = path.join(root, "example.txt"), destination = path.join(destinationFolder, "example.txt");
  const realSourceRoot = fs.realpathSync.native(root), realDestinationRoot = fs.realpathSync.native(destinationFolder);
  writeFileSync(source, "original");
  const server = createServer((req, res) => void handleDocumentRequest(req, res, () => res.end(), null));
  await listenForFetch(server);
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const address = server.address() as { port: number };
  const args = ["move", source, "--root", root, "--to-root", destinationFolder, "--to", destinationFolder, "--host", `http://127.0.0.1:${address.port}`, "--json"];
  let stdout = "";
  const originalWrite = process.stdout.write.bind(process.stdout);
  t.mock.method(process.stdout, "write", (text: string | Uint8Array) => {
    if (typeof text !== "string") return originalWrite(text);
    stdout += text; return true;
  });
  assert.equal(await runCliAsync(args), 0);
  assert.deepEqual(JSON.parse(stdout), { path: destination, previousCanonicalPath: path.join(realSourceRoot, "example.txt"),
    canonicalPath: path.join(realDestinationRoot, "example.txt"), updatedDocuments: [], skippedDocuments: [] });
  assert.equal(readFileSync(destination, "utf8"), "original");
  assert.equal(fs.existsSync(source), false);
  writeFileSync(source, "new");
  stdout = "";
  assert.equal(await runCliAsync(args), 1);
  assert.match(JSON.parse(stdout).error, /already exists/);
  assert.equal(readFileSync(destination, "utf8"), "original");
  assert.equal(readFileSync(source, "utf8"), "new");
  let stderr = "";
  t.mock.method(process.stderr, "write", (text: string | Uint8Array) => { stderr += text; return true; });
  assert.equal(await runCliAsync(["move", source, "--root", root, "--to", destinationFolder, "--json"]), 1);
  assert.match(stderr, /outside the allowed folders/);
  const child = path.join(root, "child");
  mkdirSync(child);
  stdout = "";
  assert.equal(await runCliAsync(["move", source, "--root", root, "--to", child, "--json"]), 0);
  assert.deepEqual(JSON.parse(stdout), { path: path.join(child, "example.txt"), updatedDocuments: [], skippedDocuments: [] });
  const guide = path.join(root, "guide.md"), moved = path.join(destinationFolder, "guide.md");
  writeFileSync(guide, nativeSource(":::{figure} art.svg\n\nCaption.\n:::\n"));
  writeFileSync(path.join(root, "art.svg"), "<svg/>");
  stdout = "";
  assert.equal(await runCliAsync(["move", guide, ...args.slice(2)]), 0);
  assert.deepEqual(JSON.parse(stdout), { path: moved, previousCanonicalPath: path.join(realSourceRoot, "guide.md"),
    canonicalPath: path.join(realDestinationRoot, "guide.md"), updatedDocuments: [moved], skippedDocuments: [] });
  assert.match(readFileSync(moved, "utf8"), /\.\.\/move-cli\/art\.svg/);
});

test("move CLI and its Host update the same image references below the chosen folder", async t => {
  // #2662: an image move checks the image folder, or --reference-root when given, never --root itself.
  const project = path.join(fixtures, "move-image-scope"), assets = path.join(project, "assets"), images = path.join(project, "images");
  const docs = path.join(project, "docs"), far = path.join(project, "team", "deep");
  for (const folder of [assets, images, docs, far]) mkdirSync(folder, { recursive: true });
  const figure = (url: string) => nativeSource(`:::{figure} ${url}\nCaption.\n:::\n`);
  const report = path.join(docs, "report.md"), unrelated = path.join(far, "far.md");
  writeFileSync(path.join(assets, "chart.svg"), "<svg/>");
  writeFileSync(report, figure("../assets/chart.svg"));
  // The automatic read rule never shows this from team/deep, so it is not a reference to update.
  writeFileSync(unrelated, figure("../../assets/chart.svg"));
  const server = createServer((req, res) => void handleDocumentRequest(req, res, () => res.end(), null));
  await listenForFetch(server);
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const host = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  let stdout = "";
  const originalWrite = process.stdout.write.bind(process.stdout);
  t.mock.method(process.stdout, "write", (text: string | Uint8Array) => {
    if (typeof text !== "string") return originalWrite(text);
    stdout += text; return true;
  });
  const expected = (destination: string) => ({ path: destination, updatedDocuments: [report], skippedDocuments: [], referenceRoot: project, referencesComplete: true });
  assert.equal(await runCliAsync(["move", path.join(assets, "chart.svg"), "--root", project, "--to", images, "--reference-root", project, "--host", host, "--json"]), 0);
  assert.deepEqual(JSON.parse(stdout), { ...expected(path.join(images, "chart.svg")),
    previousCanonicalPath: path.join(fs.realpathSync.native(assets), "chart.svg"), canonicalPath: path.join(fs.realpathSync.native(images), "chart.svg") });
  assert.equal(readFileSync(report, "utf8"), figure("../images/chart.svg"));
  stdout = "";
  assert.equal(await runCliAsync(["move", path.join(images, "chart.svg"), "--root", project, "--to", assets, "--reference-root", project, "--json"]), 0);
  assert.deepEqual(JSON.parse(stdout), expected(path.join(assets, "chart.svg")));
  assert.equal(readFileSync(report, "utf8"), figure("../assets/chart.svg"));
  assert.equal(readFileSync(unrelated, "utf8"), figure("../../assets/chart.svg"));
});

test("open CLI forwards relative paths, placement and the active assistant submission to its Host", async t => {
  const origin = "http://127.0.0.1:5180";
  const original = { ...process.env };
  t.after(() => { for (const key of ["LITZIO_HOST_ORIGIN", "LITZIO_ASSISTANT_CLI", OPEN_SUBMISSION_ENV]) {
    if (original[key] === undefined) delete process.env[key]; else process.env[key] = original[key];
  } });
  delete process.env.LITZIO_ASSISTANT_CLI;
  delete process.env[OPEN_SUBMISSION_ENV];
  const requests: unknown[] = [];
  let output = "", error = "", refused = false;
  const writeStdout = process.stdout.write.bind(process.stdout), writeStderr = process.stderr.write.bind(process.stderr);
  t.mock.method(process.stdout, "write", (text: string | Uint8Array) => {
    if (typeof text !== "string") return writeStdout(text);
    output += text; return true;
  });
  t.mock.method(process.stderr, "write", (text: string | Uint8Array) => {
    if (typeof text !== "string") return writeStderr(text);
    error += text; return true;
  });
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    assert.equal(url.href, origin + OPEN_FILE_ROUTE);
    assert.equal(init.method, "POST");
    assert.equal(new Headers(init.headers).get("Origin"), origin);
    const body = JSON.parse(init.body as string);
    requests.push(body);
    return refused ? Response.json({ error: "The file is missing." }, { status: 400 })
      : Response.json({ status: "queued", id: "open-request", path: body.path, beside: body.beside }, { status: 202 });
  });
  const file = "합성 보고서.md";
  assert.equal(await runCliAsync(["open", file, "--host", origin]), 0);
  assert.deepEqual(JSON.parse(output), { status: "queued", id: "open-request", path: path.resolve(file), beside: false });
  assert.deepEqual(requests.pop(), { path: path.resolve(file), beside: false });
  process.env.LITZIO_HOST_ORIGIN = origin;
  process.env.LITZIO_ASSISTANT_CLI = "litzio";
  assert.equal(await runCliAsync(["open", file]), 1);
  assert.match(error, /submission ID/);
  assert.equal(requests.length, 0);
  process.env[OPEN_SUBMISSION_ENV] = "current-submission";
  assert.equal(await runCliAsync(["open", file, "--beside"]), 0);
  assert.deepEqual(requests.pop(), { path: path.resolve(file), beside: true, submissionId: "current-submission" });
  assert.equal(await runCliAsync(["open", file, "--host", "http://127.0.0.1:5181"]), 1);
  assert.equal(requests.length, 0, "an explicit override cannot send the context to a different Host");
  refused = true;
  assert.equal(await runCliAsync(["open", file]), 1);
  assert.match(error, /The file is missing/);
});

test("duplicate CLI prints the Host receipt and refuses a path outside the root", async t => {
  const root = path.join(fixtures, "duplicate-cli"); mkdirSync(root);
  const source = path.join(root, "circuit.litzsim");
  writeFileSync(source, "saved");
  const server = createServer((req, res) => void handleDocumentRequest(req, res, () => res.end(), null));
  await listenForFetch(server);
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const address = server.address() as { port: number };
  let stdout = "";
  const originalWrite = process.stdout.write.bind(process.stdout);
  t.mock.method(process.stdout, "write", (text: string | Uint8Array) => {
    if (typeof text !== "string") return originalWrite(text);
    stdout += text; return true;
  });
  assert.equal(await runCliAsync(["duplicate", source, "--root", root, "--host", `http://127.0.0.1:${address.port}`, "--json"]), 0);
  const receipt = JSON.parse(stdout);
  assert.equal(receipt.path, path.join(root, "circuit (사본).litzsim"));
  assert.equal(receipt.revision, textRevision("saved"));
  assert.equal(readFileSync(receipt.path, "utf8"), "saved");
  stdout = "";
  assert.equal(await runCliAsync(["duplicate", fixture, "--root", root, "--host", `http://127.0.0.1:${address.port}`, "--json"]), 1);
  assert.equal(typeof JSON.parse(stdout).error, "string");
  assert.deepEqual(readdirSync(root).sort(), ["circuit (사본).litzsim", "circuit.litzsim"]);

  stdout = "";
  const doc = path.join(root, "original.md");
  const folder = path.join(root, "reports");
  mkdirSync(folder);
  writeFileSync(doc, "[Drawing](drawing.pdf#page)\n");
  const target = path.join(folder, "copy.md");
  assert.equal(await runCliAsync(["save-as", doc, target, "--root", root, "--target-root", folder, "--host", `http://127.0.0.1:${address.port}`, "--json"]), 0);
  const result = JSON.parse(stdout);
  assert.equal(result.path, target);
  const markdown = readFileSync(target, "utf8");
  assert.equal(markdown, "[Drawing](../drawing.pdf#page)\n");
  assert.equal(result.revision, textRevision(markdown));
  assert.equal(await runCliAsync(["check", target, "--format", "json"]), 0);
});

test("Host origins accept only HTTP(S) without credentials, subpaths, queries or fragments", () => {
  assert.equal(parseHostOrigin("http://localhost:5180").origin, "http://localhost:5180");
  assert.equal(parseHostOrigin("https://example.org/").origin, "https://example.org");
  for (const value of ["ftp://host", "http://user@host", "http://:pass@host", "http://host/path", "http://host?q", "http://host#part"]) {
    assert.throws(() => parseHostOrigin(value), /Host origin/, value);
  }
});

test("timeseries previews partial rows but refuses measurements beyond the converted interval", async t => {
  const directory = path.join(fixtures, "series-cache-[a]");
  const cache = createSeriesCache(directory, 34);
  t.after(() => cache.close());
  const file = path.join(fixtures, "측정 [A] (1)'s.csv");
  const request = { path: file, start: 1, end: 5, signals: ["x'v"], action: "measure" };
  const run = (options = {}) => executeTimeseries({ ...request, ...options }, null, cache);
  const source = "x'v,Elapsed s,alt\n-2,0,5\n-3,1,6\n100,2,7\n-4,3,8\n0,4,9\n9,5,10\n";
  writeFileSync(file, source);
  // Share the first 34 bytes, just as the default first MiB would split a large file.
  const [blocked, prefix, covered] = await Promise.all([
    run(), run({ action: "view", width: 4 }), run({ start: 0, end: 1 }),
  ]);
  assert.equal(blocked.receipt.outcome, "refused");
  assert.equal(blocked.code, "converting");
  assert.equal(blocked.groups, undefined);
  assert.equal(covered.conversion?.state, "partial");
  assert.deepEqual(covered.groups?.[0].data, [{ name: "x'v", count: 1, mean: -2, rms: 2, min: -2, max: -2 }]);
  assert.equal(prefix.conversion?.state, "partial");
  assert.equal(prefix.groups?.[0].axis.end, 1);
  // The first conversion must work with an empty extension directory and no implicit downloads.
  const connection = await cache.connect();
  try {
    const status = await connection.runAndReadAll(`
      SELECT installed, loaded, install_mode, current_setting('autoinstall_known_extensions'),
             current_setting('autoload_known_extensions'), current_setting('parquet_metadata_cache')
      FROM duckdb_extensions() WHERE extension_name = 'parquet'`);
    assert.deepEqual(status.getRows(), [[true, true, "STATICALLY_LINKED", false, false, true]]);
    assert.equal(fs.readdirSync(directory, { recursive: true }).some(file => String(file).includes(".duckdb_extension")), false);
  } finally { connection.closeSync(); }
  const sample = { time: 1, value: -3 };
  assert.deepEqual(prefix.groups?.[0].data, [{ name: "x'v", columns: [
    { pixel: 0, first: sample, last: sample, min: sample, max: sample },
  ], before: { time: 0, value: -2 } }]);
  async function complete(options = {}) {
    let result = await run(options);
    while (result.code === "converting" || result.conversion?.state === "partial") {
      await new Promise(resolve => setImmediate(resolve));
      result = await run(options);
    }
    return result;
  }
  const full = await complete();
  assert.deepEqual(full.groups?.[0].data, [{ name: "x'v", count: 4, mean: 23.25, rms: Math.sqrt(10025 / 4), min: -4, max: 100 }]);
  // A glob expansion of [a] would silently read the wrong parts in this sibling.
  const sibling = path.join(fixtures, "series-cache-a");
  const parts = fs.readdirSync(directory, { recursive: true, encoding: "utf8" }).filter(name => name.endsWith(".parquet"));
  for (const part of parts) {
    mkdirSync(path.dirname(path.join(sibling, part)), { recursive: true });
    fs.copyFileSync(path.join(directory, parts[0]), path.join(sibling, part));
  }
  const view = await run({ action: "view", width: 1 });
  assert.equal(view.receipt.reused, true);
  assert.deepEqual(view.groups?.[0].data, [{ name: "x'v", columns: [{ pixel: 0, first: { time: 1, value: -3 },
    last: { time: 4, value: 0 }, min: { time: 3, value: -4 }, max: { time: 2, value: 100 } }],
    before: { time: 0, value: -2 }, after: { time: 5, value: 9 } }]);
  const wide = await run({ action: "view", width: 2, start: -2_000_000_000, end: 2_000_000_000 });
  assert.deepEqual(wide.groups?.[0].data, [{ name: "x'v", columns: [{ pixel: 1, first: { time: 0, value: -2 },
    last: { time: 5, value: 9 }, min: { time: 3, value: -4 }, max: { time: 2, value: 100 } }] }]);
  assert.equal((await complete({ timeColumn: "alt", action: "info" })).groups?.[0].axis.start, 5);
  assert.equal(fs.readFileSync(file, "utf8"), source);
  writeFileSync(file, "\uFEFFtime,x'v\r\n1,7\r\n");
  assert.equal((await run({ action: "info" })).code, "settings");
  const rebuilt = await run({ timeColumn: "time" });
  assert.equal(rebuilt.groups?.[0].axis.name, "time");
  assert.equal(rebuilt.receipt.reused, false);
  assert.notEqual(rebuilt.receipt.revision, full.receipt.revision);
  assert.deepEqual(rebuilt.groups?.[0].data, [{ name: "x'v", count: 1, mean: 7, rms: 7, min: 7, max: 7 }]);
  assert.deepEqual((await run({ start: 2, timeColumn: "time" })).groups?.[0].data, [{ name: "x'v", count: 0, mean: null, rms: null, min: null, max: null }]);
  writeFileSync(file, "t,v\n1,2\n1,3");
  const equal = await run({ timeColumn: "t", signals: ["v"] });
  assert.deepEqual(equal.groups?.[0].data, [{ name: "v", count: 2, mean: 2.5, rms: Math.sqrt(6.5), min: 2, max: 3 }]);
  for (const [csv, code] of [["0,1\n1,2", "csv"], ["t,v\n0,", "csv"], ["t,v\n1,text", "csv"],
    ["t,v\nNaN,1", "time"], ["t,v\nInfinity,1", "time"],
    ["t,v\n1,2\n,3", "time"], ["t,v\n1,2\nabc,3", "time"], ["t,v\n1,2\n2,3,4", "csv"], ["t,v\n1,2\n0,3", "time"], ["t,v\n9007199254740993,1", "time"]]) {
    writeFileSync(file, csv);
    assert.equal((await run({ action: "info", timeColumn: "t" })).code, code, csv);
  }
});

test("timeseries cache protects conversions and readers, trims by use and rebuilds after clearing", async t => {
  const directory = path.join(fixtures, "managed-cache");
  const [a, b, c] = ["a.csv", "b.csv", "c.csv"].map(name => path.join(fixtures, name));
  const csv = "t,v\n1,4\n2,8\n";
  for (const file of [a, b, c]) writeFileSync(file, csv);
  const original = process.env.LITZIO_TIMESERIES_CACHE_BYTES;
  let cache = createSeriesCache(directory);
  t.after(async () => {
    if (original === undefined) delete process.env.LITZIO_TIMESERIES_CACHE_BYTES;
    else process.env.LITZIO_TIMESERIES_CACHE_BYTES = original;
    await cache.close();
  });
  const measure = (path: string) => executeTimeseries({ action: "measure", path, timeColumn: "t", signals: ["v"], start: 1, end: 3 }, null, cache);
  const converting = measure(a);
  assert.deepEqual(cache.clear(), { removed: 0, skipped: 1 });
  const first = await converting;
  assert.deepEqual(first.groups?.[0].data, [{ name: "v", count: 2, mean: 6, rms: Math.sqrt(40), min: 4, max: 8 }]);
  const bytes = cache.info().bytes;
  assert.ok(bytes > 0);
  await cache.close();
  process.env.LITZIO_TIMESERIES_CACHE_BYTES = String(bytes * 2);
  cache = createSeriesCache(directory);
  await measure(b);
  assert.equal((await measure(a)).receipt.reused, true);
  await measure(c);
  assert.equal(cache.info().entries, 2);
  assert.equal((await measure(a)).receipt.reused, true);
  assert.equal((await measure(b)).receipt.reused, false);
  // The Host resolves the caller's path spelling before computing the cache key.
  const target = process.platform === "win32" ? b.toUpperCase() : b;
  assert.deepEqual(await executeTimeseries({ action: "cache-clear", path: target }, null, cache), {
    receipt: { operation: "timeseries.cache-clear", outcome: "success", path: target }, removed: 1, skipped: 0,
  });
  assert.equal((await measure(a)).receipt.reused, true);
  assert.equal((await measure(b)).receipt.reused, false);
  const reading = measure(a);
  assert.deepEqual(cache.clear(), { removed: 1, skipped: 1 });
  assert.deepEqual((await reading).groups, first.groups);
  await measure(b);
  await cache.close();

  // A linked source directory and extension directory both contain realistic cache names.
  const outside = path.join(fixtures, "unrelated");
  const extensions = path.join(directory, "extensions");
  const name = "a".repeat(32) + "-" + "b".repeat(32) + ".json";
  for (const dir of [outside, extensions]) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, name), "keep");
  }
  fs.symlinkSync(outside, path.join(directory, "c".repeat(32)), "junction");
  process.env.LITZIO_TIMESERIES_CACHE_BYTES = "1";
  cache = createSeriesCache(directory);
  assert.equal(cache.info().entries, 1);
  assert.equal((await measure(b)).receipt.reused, true);
  const rebuilt = await measure(a);
  assert.equal(rebuilt.receipt.reused, false);
  assert.deepEqual(rebuilt.groups, first.groups);
  assert.equal(cache.info().entries, 1);
  assert.deepEqual(cache.clear(), { removed: 1, skipped: 0 });
  assert.equal(cache.info().bytes, 0);
  for (const dir of [outside, extensions]) assert.equal(readFileSync(path.join(dir, name), "utf8"), "keep");
  assert.equal(readFileSync(a, "utf8"), csv);
});

test("timeseries readers stream independent groups through the CLI and remember only completed inputs", { timeout: 60_000 }, async t => {
  const root = path.join(fixtures, "reader-root");
  const directory = path.join(root, "plugin");
  mkdirSync(directory, { recursive: true });
  const access = new RootAccess([root]);
  const timeseries = createSeriesCache(path.join(root, "cache"));
  const createPlugins = () => createPluginService(access, path.join(root, "state.json"), path.join(root, "assistant"),
    { warn() {} }, path.join(root, "storage"), path.join(root, "data"));
  let plugins = createPlugins();
  const host = plugins.host!;
  const server = createServer((req, res) => void handleDocumentRequest(req, res, () => res.end(), access,
    Infinity, undefined, undefined, { timeseries, plugins, timeseriesPresets: path.join(root, "presets") }));
  await listenForFetch(server);
  t.after(async () => { server.close(); await timeseries.close(); await plugins.close(); });
  const origin = "http://127.0.0.1:" + (server.address() as { port: number }).port;
  const id = "fixture.stream";
  writeSeriesReader(directory, id);
  await plugins.start();
  const file = path.join(root, "sample.TEST.BIN"), definition = path.join(root, "a.def");
  const other = path.join(root, "next.test.bin");
  writeFileSync(file, "2");
  writeFileSync(other, "3");
  writeFileSync(definition, "6");
  const canonicalDefinition = fs.realpathSync.native(definition);
  const input = path.join(root, "request.json");
  let stdout = "";
  const write = process.stdout.write.bind(process.stdout);
  t.mock.method(process.stdout, "write", (text: string | Uint8Array) => {
    if (typeof text !== "string") return write(text);
    stdout += text; return true;
  });
  async function run(action: string, body: object, exit = 0) {
    stdout = "";
    writeFileSync(input, JSON.stringify(body));
    assert.equal(await runCliAsync(["timeseries", action, "--input", input, "--host", origin, "--json"]), exit, stdout);
    return JSON.parse(stdout);
  }
  const target = { path: file, reader: id + ".read" };
  const request = { ...target, definition, signals: ["a", "b"], start: 0, end: 3 };
  const lookup = (file = target.path) => run("definition", { ...target, path: file, mode: "get" });
  await host.invoke("register", { directory });
  assert.deepEqual((await run("readers", { path: file })).readers, []);
  await host.invoke("install", { directory });
  const [reader] = (await run("readers", { path: file })).readers;
  assert.deepEqual([reader.operation, reader.depth, reader.title], [target.reader, 2, "Samples"]);
  assert.equal((await run("definition", { ...target, definition, mode: "save" }, 1)).code, "definition");
  const first = await run("info", request);
  assert.equal(first.conversion.state, "partial");
  assert.equal(first.definition, canonicalDefinition);
  assert.equal(first.groups[0].name, "Power stage");
  assert.equal(first.groups[1].name, undefined);
  assert.equal(first.groups[1].axis.end, undefined);
  const stats = await run("measure", request);
  assert.equal(stats.groups[0].data[0].mean, 4);
  assert.equal(stats.groups[0].data[0].count, 2);
  assert.equal(stats.groups[1].axis.end, 1);
  assert.equal(stats.groups[1].data[0].count, 3);
  const view = await run("view", { ...request, width: 3, signals: ["a"] });
  assert.equal(view.groups[0].data[0].columns[1].gapBefore, true);
  assert.equal(view.groups.length, 1);
  // Each group reads its own neighbours, even from a part that holds none of the interval.
  const between = await run("view", { ...request, width: 3, start: 0.6, end: 0.9 });
  assert.deepEqual(between.groups.map((group: { data: object[] }) => group.data), [
    [{ name: "a", columns: [], before: { time: 0, value: 2 } }],
    [{ name: "b", columns: [], before: { time: 0.5, value: 0 }, after: { time: 1, value: 1 } }],
  ]);
  const direct = async (action: string, ...options: string[]) => {
    stdout = "";
    const args = ["timeseries", action, file, ...options, "--host", origin, "--json"];
    assert.ok(isReadOnlyCommand(args));
    assert.equal(await runCliAsync(args), 0, stdout);
    return JSON.parse(stdout);
  };
  assert.deepEqual((await direct("measure", "--reader", target.reader, "--definition", definition,
    "--signal", "a", "--signal", "b", "--start", "0", "--end", "3")).groups, stats.groups);
  assert.equal((await direct("definition", "--reader", target.reader)).definition, canonicalDefinition);
  assert.deepEqual((await direct("readers", "--remembered-only")).readers, [reader]);
  assert.equal((await lookup()).definition, canonicalDefinition);
  assert.equal((await lookup(other)).candidate, canonicalDefinition);
  const remembered = (path: string) => run("readers", { path, rememberedOnly: true });
  assert.deepEqual((await remembered(file)).readers, [reader]);
  assert.deepEqual((await remembered(other)).readers, []);
  assert.equal((await run("readers", { path: file, rememberedOnly: "true" }, 1)).code, "request");
  assert.equal((await run("info", target, 1)).code, "definition");
  const outside = path.join(fixtures, "outside.def");
  writeFileSync(outside, "2");
  assert.equal((await run("info", { ...target, definition: outside }, 1)).code, "source");
  assert.equal((await run("info", { ...target, path: other }, 1)).code, "definition");
  const second = path.join(root, "second.def");
  writeFileSync(second, "8");
  await run("measure", { ...request, definition: second });
  assert.equal((await lookup()).definition, fs.realpathSync.native(second));
  assert.equal((await run("info", request)).receipt.reused, true);
  assert.equal((await lookup()).definition, canonicalDefinition);
  assert.equal((await lookup(other)).candidate, canonicalDefinition);
  const auto = await executeTimeseries({ ...target, action: "info" }, access, timeseries, undefined, () => host);
  assert.equal(auto.receipt.reused, true);
  writeFileSync(definition, "10");
  assert.equal((await lookup()).reason, "definition-changed");
  assert.equal((await run("measure", request)).groups[0].data[0].mean, 6);
  writeFileSync(file, "20");
  assert.equal((await lookup()).reason, "source-changed");
  assert.equal((await run("measure", request)).groups[0].data[0].mean, 15);
  await run("definition", { ...target, mode: "delete" });
  assert.equal((await lookup(other)).candidate, undefined);
  assert.deepEqual((await remembered(file)).readers, []);
  await run("definition", { ...target, definition, mode: "save" });
  assert.equal((await lookup()).definition, canonicalDefinition);
  const graphs = [{ signals: ["a", "b"] }];
  await run("preset-save", { name: "signals", preset: { graphs } });
  await run("preset-save", { name: "rows", preset: { graphs, csv: { axis: "row", headerRow: 1, delimiter: "," } } });
  const presets = await run("preset-list", { ...target, definition });
  assert.deepEqual(presets.candidates.map((item: { name: string }) => item.name), ["signals"]);
  for (const input of ["bad", "blank", "multiline", "duplicate", "wide", "reverse"]) {
    writeFileSync(other, input);
    const invalid = { ...target, path: other, definition };
    if (input === "reverse") {
      // The first part has already been published when the next explicit time goes backwards.
      assert.equal((await run("info", invalid)).conversion.state, "partial");
      assert.equal((await run("measure", { ...request, path: other }, 1)).code, "reader");
    } else {
      assert.equal((await run("info", invalid, 1)).code, "reader", input);
    }
    assert.equal((await lookup(other)).definition, undefined);
  }

  // A restarted Host starts plugins for the first request that needs one, whichever route it uses.
  const held = path.join(root, "held"), gate = path.join(root, "gate"), entered = path.join(root, "entered");
  mkdirSync(held);
  writeFileSync(path.join(held, "litzio-plugin.json"), JSON.stringify({ id: "fixture.held", name: "Held", entry: "host.js",
    timeseriesPresets: [{ id: "start", label: "Start", file: "start.json" }] }));
  writeFileSync(path.join(held, "start.json"), JSON.stringify({ graphs: [{ signals: ["v"] }] }));
  writeFileSync(path.join(held, "host.js"), `import {existsSync, writeFileSync} from "node:fs";
    export async function activate() {
      writeFileSync(${JSON.stringify(entered)}, "");
      while (!existsSync(${JSON.stringify(gate)})) await new Promise(resolve => setTimeout(resolve, 20));
      return {operations:{},status:()=>({available:true,message:"ok"}),dispose(){}};
    }`);
  writeFileSync(gate, "");
  await host.invoke("install", { directory: held });
  await plugins.close();
  rmSync(gate); rmSync(entered);
  plugins = createPlugins();
  const table = path.join(root, "table.csv");
  writeFileSync(table, "t,v\n0,1\n1,2\n");
  await run("preset-save", { name: "table", preset: { graphs: [{ signals: ["v"] }] } });
  const start = t.mock.method(plugins.host!, "start");
  await run("info", { path: table, timeColumn: "t" });
  await run("measure", { path: table, timeColumn: "t", signals: ["v"], start: 0, end: 1 });
  await run("preset-list", { path: table, timeColumn: "t", name: "table" });
  assert.equal(start.mock.callCount(), 0, "CSV queries and user presets need no plugin");
  // The held plugin is still starting here, so neither request may wait for it.
  assert.deepEqual((await run("readers", { path: file })).readers.map((item: { operation: string }) => item.operation), [target.reader]);
  assert.equal((await run("info", request)).reader, target.reader);
  const listing = run("preset-list", { path: table, timeColumn: "t" });
  while (!fs.existsSync(entered)) await new Promise(resolve => setTimeout(resolve, 10));
  writeFileSync(gate, "");
  assert.deepEqual((await listing).candidates.map((item: { name: string }) => item.name), ["fixture.held/start", "table"]);

  await plugins.host!.invoke("disable", { id });
  assert.deepEqual((await remembered(file)).readers, []);
  assert.equal((await run("info", request, 1)).code, "reader");
  await plugins.close();
  assert.deepEqual((await run("readers", { path: file })).readers, [], "a closing Host still answers");
  writeFileSync(path.join(root, "state.json"), "{");
  plugins = createPlugins();
  assert.deepEqual((await run("readers", { path: file })).readers, [], "unreadable registrations offer no readers");
});

test("timeseries CLI sends the selection to the chosen Host and preserves Root refusals", async t => {
  const root = path.join(fixtures, "series-root");
  mkdirSync(root);
  const timeseries = createSeriesCache(path.join(fixtures, "cli-series-cache"), 32);
  const access = new RootAccess([root]);
  const server = createServer((req, res) => void handleDocumentRequest(req, res, () => res.end(), access,
    Infinity, undefined, undefined, { timeseries, timeseriesPresets: path.join(fixtures, "timeseries-presets") }));
  await listenForFetch(server);
  t.after(async () => { server.close(); await timeseries.close(); });
  const origin = "http://127.0.0.1:" + (server.address() as { port: number }).port;
  const file = path.join(root, "signal.csv");
  const input = path.join(fixtures, "series.json");
  writeFileSync(file, "description".padEnd(23) + "\nt,v\n1,4\n2,8\n");
  const args = ["timeseries", "view", "--input", input, "--host", origin, "--json"];
  let stdout = "";
  const write = process.stdout.write.bind(process.stdout);
  t.mock.method(process.stdout, "write", (text: string | Uint8Array) => {
    if (typeof text !== "string") return write(text);
    stdout += text; return true;
  });
  let progress = "";
  t.mock.method(process.stderr, "write", (text: string) => { progress += text; return true; });
  const query = { path: file, timeColumn: "t", start: 1, end: 3, signals: ["v"], width: 1 };
  writeFileSync(input, JSON.stringify(query));
  assert.equal(await runCliAsync(args), 0, stdout);
  assert.equal(JSON.parse(stdout).conversion.state, "ready");
  assert.equal(JSON.parse(stdout).groups[0].data[0].columns[0].first.value, 4);
  assert.equal(JSON.parse(stdout).groups[0].data[0].columns[0].last.value, 8);
  assert.match(progress, /32\/36/);
  stdout = progress = "";
  writeFileSync(file, "description".padEnd(23) + "\nt,v\n1,4\n2,100\n");
  assert.equal(await runCliAsync(["timeseries", "measure", ...args.slice(2)]), 0, stdout);
  assert.equal(JSON.parse(stdout).conversion.state, "ready");
  assert.equal(JSON.parse(stdout).groups[0].data[0].mean, 52);
  assert.match(progress, /Converting/);
  async function manage(action: string, body: object, status = 0) {
    stdout = "";
    writeFileSync(input, JSON.stringify(body));
    assert.equal(await runCliAsync(["timeseries", action, ...args.slice(2)]), status, stdout);
    return JSON.parse(stdout);
  }
  assert.equal((await manage("cache-info", {})).entries, 1);
  assert.equal((await manage("cache-clear", {}, 1)).code, "request");
  assert.equal((await manage("cache-clear", { path: file })).removed, 1);
  assert.equal((await manage("cache-info", {})).bytes, 0);
  const sample = path.join(root, "mixed.csv");
  const base = { path: sample };
  writeFileSync(sample, "meta\nA;B\n1;2\n2;3\n");
  const ambiguous = await manage("info", base, 1);
  assert.equal(ambiguous.code, "settings");
  assert.deepEqual(ambiguous.preview[1], { row: 2, text: "A;B" });
  assert.deepEqual(ambiguous.candidates[0].timeColumns, ["A", "B"]);
  assert.equal((await manage("cache-info", {})).entries, 0);
  const csv = { headerRow: 2, delimiter: ";" };
  const manual = { ...base, csv, timeColumn: "B" };
  assert.equal((await manage("info", manual)).groups[0].axis.name, "B");
  assert.equal((await manage("info", { ...manual, csv: { ...csv, axis: "row" } }, 1)).code, "request");
  const byRow = { ...base, csv: { ...csv, axis: "row" }, signals: ["A"], start: 2, end: 3 };
  assert.equal((await manage("measure", byRow)).groups[0].data[0].mean, 2);
  assert.equal((await manage("cache-clear", base)).removed, 2);

  // First part ends after the missing value. A mixed column becomes text in the next part.
  writeFileSync(sample, "log\nT\tV\tX\tY\n1\t2\t9\t\n2\t\t8\t\n3\t6\tstatus\t\n4\t7\t4\t\n");
  const preview = await manage("info", { ...base, preview: true }, 1);
  assert.deepEqual(preview.candidates[0].names, ["T", "V", "X", "Y"]);
  assert.equal((await manage("cache-info", {})).entries, 0);
  const partial = await manage("info", base);
  assert.deepEqual(partial.csv, { headerRow: 2, delimiter: "\t" });
  assert.equal(partial.timeColumn, "T");
  assert.deepEqual(partial.groups[0].signals.map((s: { name: string }) => s.name), ["V", "X", "Y"]);
  const range = { ...base, signals: ["V"], start: 1, end: 5, width: 4 };
  const view = await manage("view", range);
  assert.deepEqual(view.excluded, [{ name: "X", reason: "text", row: 5 }, { name: "Y", reason: "empty" }]);
  assert.deepEqual(view.groups[0].signals, [{ name: "V", kind: "analog" }]);
  assert.equal(view.groups[0].data[0].columns[1].gapBefore, true);
  const explicit = { ...range, csv: partial.csv, timeColumn: "T", width: 1, end: 4 };
  const aggregate = await manage("view", explicit);
  stdout = "";
  const direct = ["timeseries", "view", sample, "--time-column", "T", "--header-row", "2", "--delimiter", "tab",
    "--signal", "V", "--start", "1", "--end", "4", "--width", "1", "--host", origin, "--json"];
  assert.ok(isReadOnlyCommand(direct));
  assert.equal(await runCliAsync(direct), 0, stdout);
  assert.deepEqual(JSON.parse(stdout), aggregate);
  for (const [key, value] of [["--input", input], ["--width", "2"], ["--unknown", "x"], ["--signal", "V"]]) {
    progress = stdout = "";
    assert.equal(await runCliAsync([...direct, key, value]), 1);
    assert.ok(progress.includes(key), progress);
    assert.equal(stdout, "");
  }
  progress = "";
  assert.equal(await runCliAsync(direct.map(value => value === "4" ? "Infinity" : value)), 1);
  assert.match(progress, /--end/);
  assert.equal(aggregate.receipt.reused, true);
  assert.deepEqual(aggregate.groups[0].data[0].columns, [{ pixel: 0, gapInside: true,
    first: { time: 1, value: 2 }, min: { time: 1, value: 2 }, last: { time: 3, value: 6 }, max: { time: 3, value: 6 } }]);
  assert.deepEqual((await manage("measure", explicit)).groups[0].data[0],
    { name: "V", count: 2, mean: 4, rms: Math.sqrt(20), min: 2, max: 6 });
  assert.deepEqual((await manage("measure", { ...explicit, start: 2, end: 3 })).groups[0].data[0],
    { name: "V", count: 0, mean: null, rms: null, min: null, max: null });
  assert.deepEqual((await manage("view", { ...range, signals: ["X"] }, 1)).excluded, [view.excluded[0]]);
  const rows = await manage("view", { ...range, csv: { ...partial.csv, axis: "row" }, signals: ["T"] });
  assert.equal(rows.groups[0].data[0].columns[3].last.time, 4);
  assert.equal((await manage("cache-clear", base)).removed, 2);
  writeFileSync(sample, "stamp;v\nMonday;9\nTuesday;1\n");
  assert.equal((await manage("info", base, 1)).code, "settings");
  const dates = await manage("measure", { ...byRow, csv: { ...byRow.csv, headerRow: 1 }, signals: ["v"] });
  assert.deepEqual(dates.excluded, [{ name: "stamp", reason: "text", row: 2 }]);
  assert.equal(dates.groups[0].data[0].mean, 1);
  const preset = { graphs: [{ signals: ["v", "absent"], y: [-5, 5] }, { signals: ["v"] }], colors: { v: "red" }, displayNames: { v: "출력 전압" }, collapsed: ["table"] };
  const save = (name: string, preset: object, status = 0) => manage("preset-save", { name, preset }, status);
  const list = (name?: string) => manage("preset-list", { path: file, timeColumn: "t", name });
  {
    const csv = { headerRow: 1, delimiter: ";", axis: "row" };
    assert.equal((await save("rows", { ...preset, csv, timeColumn: "v" }, 1)).code, "request");
    await save("rows", { ...preset, csv });
    assert.deepEqual((await manage("preset-list", {})).readings, [{ name: "rows", source: "user", csv }]);
    assert.deepEqual((await manage("preset-list", { path: sample, csv, name: "rows" })).candidates[0].matched, ["v"]);
    await manage("preset-delete", { name: "rows" });
  }
  const saved = await save("부분", preset);
  assert.equal(saved.receipt.operation, "timeseries.preset-save");
  assert.equal(saved.path, path.join(fixtures, "timeseries-presets", "부분.json"));
  assert.deepEqual(JSON.parse(readFileSync(saved.path, "utf8")), preset);
  const full = { timeColumn: "v", graphs: [{ signals: ["t"] }] };
  assert.equal((await save("부분", full, 1)).code, "preset");
  await save("축변경", full);
  await save("none", { graphs: [{ signals: ["t", "V"] }] });
  const axis = await save("axis", { ...preset, timeColumn: "missing" });
  assert.equal((await manage("cache-clear", { all: true })).skipped, 0);
  const { candidates } = await list();
  assert.deepEqual(candidates.map((c: { name: string }) => c.name), ["축변경", "부분"]);
  assert.deepEqual(candidates[0].matched, ["t"]);
  assert.deepEqual(candidates[1], { source: "user", name: "부분", preset, revision: saved.receipt.revision,
    matched: ["v"], missing: ["absent"], ratio: 0.5 });
  assert.deepEqual((await list("부분")).candidates, [candidates[1]]);
  assert.equal((await list("none")).reason, "no-match");
  assert.equal((await list("axis")).reason, "missing-axis");
  writeFileSync(axis.path, JSON.stringify({ ...preset, unknown: true }));
  mkdirSync(path.join(path.dirname(axis.path), "folder.json"));
  const remaining = await list();
  assert.deepEqual(remaining.invalid, ["axis", "folder"]);
  assert.deepEqual(remaining.candidates, candidates);
  assert.equal((await manage("preset-list", { path: file, timeColumn: "t", name: "axis" }, 1)).code, "preset");
  await manage("preset-save", { name: "부분", preset: full, overwrite: true });
  assert.deepEqual((await list("부분")).candidates[0].preset, full);
  assert.equal((await manage("preset-delete", { name: "부분" })).name, "부분");
  assert.equal((await manage("preset-list", { path: file, timeColumn: "t", name: "부분" }, 1)).code, "preset");
  for (const invalid of [{ ...preset, path: file }, { graphs: [{ signals: ["v"], extra: true }] },
    { graphs: [{ signals: ["v"], y: [2, 1] }] }, { ...preset, colors: { v: "pink" } }, { ...preset, collapsed: ["other"] }]) {
    assert.equal((await save("invalid", invalid, 1)).code, "request");
  }
  for (const name of ["../outside", "a\\b", "a/b", "..", "NUL", "com1.txt", "name:stream", "bad."]) {
    assert.equal((await save(name, preset, 1)).code, "request");
  }
  stdout = "";
  const outside = path.join(fixtures, "outside.csv");
  writeFileSync(outside, "t,v\n1,5\n");
  for (const source of [outside, "missing.csv"]) {
    stdout = "";
    const info = ["timeseries", "info", source, "--host", origin, "--json"];
    assert.ok(isReadOnlyCommand(info));
    assert.equal(await runCliAsync(info), 1);
    const refusal = JSON.parse(stdout);
    assert.equal(refusal.code, "source");
    assert.ok(refusal.error.includes(JSON.stringify(source)));
    assert.match(refusal.error, /document\.path.*references/);
  }
  writeFileSync(sample, "t,--v\n-1,8\n0,9\n");
  stdout = "";
  assert.equal(await runCliAsync(["timeseries", "measure", sample, "--signal=--v", "--start", "-1",
    "--end", "0", "--time-column", "t", "--host", origin, "--json"]), 0, stdout);
  assert.equal(JSON.parse(stdout).groups[0].data[0].mean, 8);
  assert.equal((await manage("cache-clear", { path: outside }, 1)).code, "source");
  assert.equal((await manage("preset-list", { path: outside }, 1)).code, "source");
  stdout = "";
  writeFileSync(input, JSON.stringify({ ...query, path: outside }));
  assert.equal(await runCliAsync(args), 1);
  assert.equal(JSON.parse(stdout).code, "source");
});


test("folder-trash CLI shares Host receipts, inspection and unavailable-trash refusal", async t => {
  const root = path.join(fixtures, "folder-cli"); mkdirSync(root);
  const child = path.join(root, "child"); mkdirSync(child);
  writeFileSync(path.join(child, "keep.txt"), "keep");
  let available = false;
  let disconnect = false;
  let calls = 0;
  let requests = 0;
  const server = createServer((req, res) => {
    requests++;
    if (!requestOriginAllowed(req, allowedOrigins, false)) {
      res.writeHead(403).end(JSON.stringify({ error: "Request origin is not allowed." }));
      return;
    }
    void handleDocumentRequest(req, res, () => res.end(), null, Infinity,
      available ? target => { calls++; fs.renameSync(target, target + ".moved"); if (disconnect) req.socket.destroy(); } : undefined);
  });
  await listenForFetch(server);
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const address = server.address() as { port: number };
  const origin = `http://127.0.0.1:${address.port}`;
  const allowedOrigins = new Set([origin]);
  const args = ["folder-trash", child, "--root", root, "--host", origin, "--json"];
  let stdout = "";
  const originalWrite = process.stdout.write.bind(process.stdout);
  t.mock.method(process.stdout, "write", (text: string | Uint8Array) => {
    // Node's test runner sends binary IPC frames during awaited I/O; retain them.
    if (typeof text !== "string") return originalWrite(text);
    stdout += text; return true;
  });
  const invalid = await runCliAsync(["folder-trash", child, "--root", root, "--host", origin + "/path", "--json", "--check"]);
  assert.equal(requests, 0);
  assert.equal(invalid, 1);
  stdout = "";
  assert.equal(await runCliAsync(args), 1);
  assert.equal(JSON.parse(stdout).receipt.source, "unchanged");
  available = true; stdout = "";
  assert.equal(await runCliAsync([...args, "--check"]), 0);
  assert.equal(JSON.parse(stdout).fileCount, 1);
  const confirmedRevision = JSON.parse(stdout).revision;
  assert.equal(fs.existsSync(child), true);
  writeFileSync(path.join(child, "keep.txt"), "updated"); stdout = "";
  assert.equal(await runCliAsync([...args, "--revision", confirmedRevision]), 1);
  assert.equal(JSON.parse(stdout).receipt.outcome, "refused");
  assert.equal(calls, 0, "a stale CLI confirmation never reaches the adapter");
  stdout = "";
  assert.equal(await runCliAsync(args), 0);
  assert.equal(JSON.parse(stdout).receipt.source, "moved");
  assert.equal(readFileSync(path.join(root, "child.moved", "keep.txt"), "utf8"), "updated");
  mkdirSync(child); writeFileSync(path.join(child, "keep.txt"), "interrupted");
  fs.renameSync(path.join(root, "child.moved"), path.join(root, "first-move"));
  disconnect = true; stdout = "";
  assert.equal(await runCliAsync(args), 1);
  assert.equal(JSON.parse(stdout).receipt.outcome, "uncertain");
  assert.equal(calls, 2, "an interrupted mutation must not be replayed");
  assert.equal(readFileSync(path.join(root, "child.moved", "keep.txt"), "utf8"), "interrupted");
  t.mock.restoreAll();
});


const technicalFixture = path.join(fixtures, "technical-document.md");
for (const [name, target] of [["document.md", fixture], ["technical-document.md", technicalFixture]]) {
  writeFileSync(target, nativeSource(readFileSync(fileURLToPath(new URL(`../../core/test/fixtures/${name}`, import.meta.url)), "utf8")));
}

const FROM = "The converter regulates voltage.";
const TO = "The converter regulates voltage and current.";
const INSERTED = "Added by CLI.";

test("check suggests manual table references without changing inspect or writeability", () => {
  const file = path.join(fixtures, "manual-reference.md");
  const source = nativeSource("| A |\n| --- |\n| B |\n\n표1을 참고하세요.\n");
  writeFileSync(file, source);
  const checked = run(["check", file, "--format", "json"]);
  assert.equal(checked.status, 0, checked.stderr);
  const report = JSON.parse(checked.stdout);
  assert.equal(report.writeability.writable, true);
  assert.deepEqual(report.numbering.diagnostics, [{
    code: "manual-reference", severity: "warning", kind: "table", path: [2],
    message: "표1 → 대상 라벨을 사용해 {numref} 상호 참조로 바꿀 수 있습니다.",
  }]);
  assert.match(run(["check", file]).stdout, /warning: manual-reference table \(block 2\) 표1.*\{numref\}/);
  assert.deepEqual(JSON.parse(run(["inspect", file, "--format", "json"]).stdout).numbering.diagnostics, []);
  assert.equal(readFileSync(file, "utf8"), source);
});

test("fixed-number CLI edits share revision/dry-run/batch writes and expose nonblocking Core warnings", () => {
  const file = path.join(fixtures, "fixed-numbers.md");
  const operations = path.join(fixtures, "fixed-numbers.json");
  const source = nativeSource(":::{figure}\n:name: fig\n:::\n\n:::{figure}\n:::\n\n| A |\n| --- |\n\nSee {numref}`fig`.\n");
  writeFileSync(file, source);
  const args = ["update-enumerator", file, "--path", "1", "--enumerator", "A.3"];
  const preview = run([...args, "--dry-run", "--format", "json"]);
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(readFileSync(file, "utf8"), source);
  assert.equal(JSON.parse(preview.stdout).numbering.mode, "mixed");
  assert.equal(run([...args, "--if-revision", textRevision(source)]).status, 0);
  const saved = readFileSync(file, "utf8");
  assert.match(saved, /:enumerator: A\.3/);
  assert.equal(run([...args, "--if-revision", textRevision(source)]).status, 1);
  assert.equal(run(["update-enumerator", file, "--path", "4", "--enumerator", "17"]).status, 1);
  assert.equal(readFileSync(file, "utf8"), saved);
  writeFileSync(operations, JSON.stringify([{ command: "update-enumerator", path: 2, enumerator: "A.3" }, { command: "update-enumerator", path: 3, enumerator: "17" }]));
  const batch = run(["apply-batch", file, "--operations", operations]);
  assert.equal(batch.status, 0, batch.stderr);
  const inspected = run(["inspect", file, "--format", "json"]);
  assert.equal(inspected.status, 0, inspected.stderr);
  const model = JSON.parse(inspected.stdout);
  const figure = model.nodes.find((node: { type: string }) => node.type === "figure");
  assert.equal(figure.enumerator, "A.3");
  assert.deepEqual(figure.numbers, { figure: "A.3" });
  assert.equal(figure.referenceText, "Figure\u00a0A.3");
  const checked = run(["check", file, "--format", "json"]);
  assert.equal(checked.status, 0, checked.stderr);
  assert.deepEqual(JSON.parse(checked.stdout).numbering, model.numbering);
  assert.deepEqual(model.numbering.diagnostics.map((d: { code: string }) => d.code), ["numbering-duplicate", "numbering-duplicate"]);
  assert.match(run(["check", file]).stdout, /warning: numbering-duplicate/);
  assert.match(run(["inspect", file]).stdout, /enumerator="A\.3"/);
  const clear = run(["update-enumerator", file, "--path", "1", "--enumerator", ""]);
  assert.equal(clear.status, 0, clear.stderr);
  assert.ok(JSON.parse(run(["check", file, "--format", "json"]).stdout).numbering.diagnostics.some((d: { code: string }) => d.code === "numbering-missing"));
  const mixedSource = readFileSync(file, "utf8");
  assert.equal(run(["update-numbering-mode", file, "--mode", "fixed", "--dry-run"]).status, 0);
  assert.equal(readFileSync(file, "utf8"), mixedSource);
  assert.equal(run(["update-numbering-mode", file, "--mode", "fixed"]).status, 0);
  assert.equal(JSON.parse(run(["check", file, "--format", "json"]).stdout).numbering.mode, "fixed");
  assert.equal(run(["update-numbering-mode", file, "--mode", "automatic"]).status, 0);
  assert.doesNotMatch(readFileSync(file, "utf8"), /:enumerator:/);
  const automaticSource = readFileSync(file, "utf8");
  assert.equal(run(["update-numbering-mode", file, "--mode", "mixed"]).status, 1);
  assert.equal(readFileSync(file, "utf8"), automaticSource);
  const emptyFile = path.join(fixtures, "fixed-empty-guidance.md");
  const emptySource = nativeSource("$$\n$$\n");
  writeFileSync(emptyFile, emptySource);
  const number = { command: "update-enumerator", path: 1, enumerator: "A.3" };
  const fill = { command: "update-equation-latex", path: 1, from: "", to: "x=1" };
  writeFileSync(operations, JSON.stringify([number, fill]));
  const refused = run(["apply-batch", emptyFile, "--operations", operations]);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /Enter equation content before setting the fixed number; in a batch, reorder those operations/);
  assert.equal(readFileSync(emptyFile, "utf8"), emptySource);
  writeFileSync(operations, JSON.stringify([fill, number]));
  const reordered = run(["apply-batch", emptyFile, "--operations", operations]);
  assert.equal(reordered.status, 0, reordered.stderr);
  assert.match(readFileSync(emptyFile, "utf8"), /:enumerator: A\.3/);
});

test("update-media-references supports dry-run, batch, revision conflict and failure without writes", () => {
  const file = path.join(fixtures, "media-references.md"), batchFile = path.join(fixtures, "media-batch.md"), operations = path.join(fixtures, "media-operations.json");
  const source = nativeSource(":::{figure} ./old.svg\n:alt: Keep\n\nCaption.\n:::\n");
  writeFileSync(file, source); writeFileSync(batchFile, source);
  const args = ["update-media-references", file, "--from", "./old.svg", "--to", "./new.svg"];
  const preview = run([...args, "--dry-run", "--format", "json"]);
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(readFileSync(file, "utf8"), source);
  const revision = textRevision(source);
  const edited = run([...args, "--if-revision", revision]);
  assert.equal(edited.status, 0, edited.stderr);
  const output = readFileSync(file, "utf8");
  assert.match(output, /\.\/new.svg/);
  assert.match(output, /:alt: Keep/);
  assert.equal(run([...args, "--if-revision", revision]).status, 1);
  assert.equal(readFileSync(file, "utf8"), output);
  assert.equal(run(["update-media-references", file, "--from", "./new.svg", "--to", "bad\npath"]).status, 1);
  assert.equal(readFileSync(file, "utf8"), output);
  writeFileSync(operations, JSON.stringify([{ command: "update-media-references", from: "./old.svg", to: "./new.svg" }]));
  const batch = run(["apply-batch", batchFile, "--operations", operations]);
  assert.equal(batch.status, 0, batch.stderr);
  assert.equal(readFileSync(batchFile, "utf8"), output);
});

test("citation single edits, batch, check/inspect and format use the same Core report and never rewrite bibliography inputs", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-citations-"));
  try {
    const file = path.join(dir, "paper.md"), batchFile = path.join(dir, "batch.md"), operationsFile = path.join(dir, "operations.json");
    const bib = path.join(dir, "refs.bib"), bibBytes = "% No entries. This external bibliography must never be rewritten.\r\n";
    writeFileSync(bib, bibBytes);
    const source = nativeSource("A claim.\n");
    writeFileSync(file, source); writeFileSync(batchFile, source);
    const operations = [
      { command: "update-bibliography", paths: ["./refs.bib", "../missing.bib"] },
      { command: "insert-citation", path: 1, offset: 1, role: "cite", keys: ["Key", "Other"] },
      { command: "update-citation", path: 1, offset: 1, role: "cite:p", keys: ["Other", "Key"] },
      { command: "insert-citation", path: 1, offset: 0, role: "cite:t", keys: ["Key"] },
      { command: "remove-citation", path: 1, offset: 0 },
    ];
    for (const { command, ...options } of operations) {
      const args = Object.entries(options).flatMap(([key, value]) => [`--${key}`, Array.isArray(value) ? JSON.stringify(value) : String(value)]);
      const result = run([command, file, ...args]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout, "");
    }
    writeFileSync(operationsFile, JSON.stringify(operations));
    const preview = run(["apply-batch", batchFile, "--operations", operationsFile, "--dry-run", "--format", "json"]);
    assert.equal(preview.status, 0, preview.stderr);
    assert.equal(readFileSync(batchFile, "utf8"), source);
    const result = run(["apply-batch", batchFile, "--operations", operationsFile]);
    assert.equal(result.status, 0, result.stderr);
    const final = readFileSync(file, "utf8");
    assert.equal(readFileSync(batchFile, "utf8"), final);
    const expected = citationReport(parse(final), [{ source: "./refs.bib", status: "ok", text: bibBytes }, { source: "../missing.bib", status: "error", code: "bibliography-unreadable" }]);
    assert.deepEqual(JSON.parse(preview.stdout).citations, expected);
    for (const command of ["check", "inspect"]) {
      const json = run([command, file, "--format", "json"]);
      assert.equal(json.status, 0, json.stderr);
      assert.deepEqual(JSON.parse(json.stdout).citations, expected);
      const text = run([command, file]);
      assert.match(text.stdout, /bibliography "\.\/refs\.bib"/);
      assert.match(text.stdout, /keys=\["Other","Key"\] text="\[1\], \[2\]"/);
      assert.match(text.stdout, /citation readiness: evaluated; complete: false/);
    }
    assert.equal(run(["format", file]).status, 0);
    assert.equal(readFileSync(file, "utf8"), final);
    assert.equal(readFileSync(bib, "utf8"), bibBytes);

    for (const args of [
      ["insert-citation", file, "--path", "1", "--offset", "0", "--role", "cite:year", "--keys", '["Key"]'],
      ["insert-citation", file, "--path", "1", "--offset", "0", "--role", "cite", "--keys", '[]'],
      ["insert-citation", file, "--path", "1", "--offset", "0", "--role", "cite", "--keys", '["Key"]', "--suffix", "p. 3"],
      ["remove-citation", file, "--path", "1", "--offset", "0"],
      ["update-bibliography", file, "--paths", '["/refs.bib"]'],
    ]) {
      assert.equal(run(args).status, 1, args.join(" "));
      assert.equal(readFileSync(file, "utf8"), final);
    }
    writeFileSync(operationsFile, JSON.stringify([{ command: "update-bibliography", paths: [] },
      { command: "update-citation", path: 1, offset: 0, role: "cite", keys: ["Key"] }]));
    const failed = run(["apply-batch", file, "--operations", operationsFile]);
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /operation 2 \(update-citation\).*nothing was written/);
    assert.equal(readFileSync(file, "utf8"), final);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI rejects malformed paths before I/O and accepts valid Unicode names", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-path-unicode-"));
  try {
    const valid = path.join(dir, "한글😀�.md");
    assert.equal(run(["create", valid]).status, 0);
    assert.equal(run(["check", valid]).status, 0);
    const original = readFileSync(valid);
    const mocks = (["readFileSync", "writeFileSync", "existsSync", "statSync", "realpathSync", "openSync"] as const)
      .map(name => t.mock.method(fs, name, () => { throw new Error(`unexpected ${name}`); }));
    syncBuiltinESMExports();
    try {
      for (const args of [
        ["check", path.join(dir, "X\uD800Y.md")],
        ["create", path.join(dir, "C\uDC00D.md")],
        ["apply-batch", valid, "--operations", path.join(dir, "ops\uD800.json")],
      ]) {
        const result = run(args);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /Invalid Unicode: unpaired surrogate/);
        assert.equal(result.stdout, "");
      }
      for (const mock of mocks) assert.equal(mock.mock.callCount(), 0);
    } finally { for (const mock of mocks) mock.mock.restore(); syncBuiltinESMExports(); }
    assert.deepEqual(readFileSync(valid), original);
    assert.deepEqual(readdirSync(dir), [path.basename(valid)]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI refuses invalid UTF-8 documents/operation files and escaped surrogates without changing disk bytes", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-unicode-"));
  const file = path.join(dir, "document.md");
  const operations = path.join(dir, "ops.json");
  const original = Buffer.from(nativeSource("한글 😀 �\n"));
  try {
    const malformed = Buffer.concat([original, Buffer.from([0xff])]);
    writeFileSync(file, malformed);
    const format = run(["format", file]);
    assert.equal(format.status, 1);
    assert.match(format.stderr, /Invalid UTF-8/);
    assert.deepEqual(readFileSync(file), malformed);
    writeFileSync(file, original);
    const malformedJson = Buffer.concat([Buffer.from('[{"command":"insert-block","at":1,"text":"A'), Buffer.from([0xff]), Buffer.from('B"}]')]);
    for (const input of [malformedJson, Buffer.from(JSON.stringify([{ command: "insert-block", at: 1, text: "A\uD800B" }]))]) {
      writeFileSync(operations, input);
      const result = run(["apply-batch", file, "--operations", operations, "--format", "json"]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Invalid (UTF-8|Unicode)/);
      assert.equal(result.stdout, "");
      assert.deepEqual(run(["apply-batch", file, "--operations", operations, "--format", "json", "--dry-run"]), result);
      assert.deepEqual(readFileSync(file), original);
    }
    assert.deepEqual(readdirSync(dir).sort(), ["document.md", "ops.json"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("daemon help explains the boundary and invalid invocation never starts a listener", () => {
  for (const args of [["daemon"], ["daemon", "--help"], ["daemon", "run", "--help"], ["help", "daemon"]]) {
    const result = runProcess(args);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /daemon run/);
  }
  for (const args of [["serve"], ["daemon", "unknown"]]) assert.notEqual(runProcess(args).status, 0);
  const help = run(["daemon", "--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Repeat --root/);
  assert.match(help.stdout, /127\.0\.0\.1/);
  for (const args of [["--port", "0"], ["--port", "1.5"], ["--port", "5180", "--port", "5181"], ["--unknown", "x"], ["--root"]]) {
    const result = runProcess(["daemon", "run", ...args]);
    assert.notEqual(result.status, 0, args.join(" "));
    assert.doesNotMatch(result.stdout, /Litzio HTTP:/);
  }
});

test("insert-block accepts Core inline JSON and rejects ambiguous input without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-inline-"));
  const file = path.join(dir, "document.md");
  writeFileSync(file, nativeSource("# Title\n"));
  try {
    const content = JSON.stringify([{ kind: "strong", children: [{ kind: "text", text: "Value" }] },
      { kind: "text", text: " " }, { kind: "math", value: "x" }]);
    const args = ["insert-block", file, "--at", "2", "--content", content];
    const ambiguous = run([...args, "--text", "conflict"]);
    assert.notEqual(ambiguous.status, 0);
    assert.match(ambiguous.stderr, /exactly one/);
    assert.equal(readFileSync(file, "utf8"), nativeSource("# Title\n"));
    const result = run(args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(file, "utf8"), nativeSource("# Title\n\n**Value** $x$\n"));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI writes and dry runs report the same preflight conflict and keep externally changed bytes", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-changed-"));
  const file = path.join(dir, "document.md");
  const external = Buffer.from(nativeSource("# Edited elsewhere\r\n\r\nKept exactly ✓\r\n"), "utf8");
  writeFileSync(file, nativeSource("# Title\n"));
  try {
    const args = ["insert-block", file, "--at", "2", "--text", INSERTED];
    const operations = path.join(dir, "operations.json");
    writeFileSync(operations, JSON.stringify([{ command: "insert-block", at: 2, text: INSERTED }]));
    for (const invocation of [args, ["apply-batch", file, "--operations", operations, "--format", "json"]]
      .flatMap(args => [args, [...args, "--dry-run"]])) {
      writeFileSync(file, nativeSource("# Title\n"));
      const inspected = run(["inspect", file, "--format", "json"]);
      assert.equal(inspected.status, 0, inspected.stderr);
      const changed = runProcess([...invocation, "--if-revision", JSON.parse(inspected.stdout).revision], ["--import", pathToFileURL(path.join(cliRoot, "test", "replace-after-read.ts")).href], {
        ...process.env, LITZIO_TEST_REPLACE_AFTER_READ: file, LITZIO_TEST_REPLACEMENT: external.toString("base64"),
      });
      assert.equal(changed.status, 1, changed.stderr);
      assert.equal(changed.stdout, "");
      assert.equal(changed.stderr, `${file} changed after it was read; nothing was written\n`);
      assert.deepEqual(readFileSync(file), external);
      assert.deepEqual(readdirSync(dir).sort(), ["document.md", "operations.json"]);
    }

    const saved = run(args);
    assert.equal(saved.status, 0, saved.stderr);
    assert.equal(readFileSync(file, "utf8"), serialize(insertParagraph(parse(external.toString("utf8")), 2, INSERTED)));
    assert.deepEqual(readdirSync(dir).sort(), ["document.md", "operations.json"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("dry runs expose the canonical result and check diagnostics without any filesystem mutation", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-dry-run-"));
  const file = path.join(dir, "document.md");
  const operations = path.join(dir, "operations.json");
  const original = Buffer.from(nativeSource("# Report\r\n\r\nSee [missing](#missing). ✓\r\n"));
  try {
    writeFileSync(operations, JSON.stringify([
      { command: "insert-block", at: "end", text: "Preview" },
      { command: "insert-figure", at: "end", label: "pending" },
    ]));
    for (const invocation of [
      ["apply-batch", file, "--operations", operations],
      ["insert-figure", file, "--at", "end", "--label", "pending"],
      ["format", file],
    ]) {
      writeFileSync(file, original);
      const args = [...invocation, "--if-revision", textRevision(original.toString("utf8"))];
      // Catch transient writes too: a final directory listing alone would miss a cleaned-up sibling.
      const mutations = ["writeFileSync", "renameSync", "chmodSync", "rmSync"] as const;
      const mocks = mutations.map(name => t.mock.method(fs, name, () => { throw new Error(`unexpected ${name}`); }));
      let json;
      let text;
      try {
        json = run([...args, "--format", "json", "--dry-run"]);
        text = run([...args, "--dry-run"]);
        for (const mock of mocks) assert.equal(mock.mock.callCount(), 0);
      } finally { for (const mock of mocks) mock.mock.restore(); }
      assert.equal(json.status, 0, json.stderr);
      assert.equal(json.stderr, "");
      assert.equal(text.status, 0, text.stderr);
      assert.deepEqual(readFileSync(file), original);
      assert.deepEqual(readdirSync(dir).sort(), ["document.md", "operations.json"]);
      const { command, dryRun, revision, markdown, applied, originalWarnings, ...diagnostics } = JSON.parse(json.stdout);
      assert.equal(command, invocation[0]);
      assert.equal(dryRun, true);
      assert.deepEqual(originalWarnings, []);
      assert.equal(typeof markdown, "string");
      assert.equal(revision, textRevision(markdown));
      assert.equal(applied, command === "apply-batch" ? 2 : undefined);
      assert.equal(run(args).status, 0);
      assert.equal(readFileSync(file, "utf8"), markdown, "preview is exactly what the real run writes");
      const { command: checkCommand, ...checked } = JSON.parse(run(["check", file, "--format", "json"]).stdout);
      assert.equal(checkCommand, "check");
      assert.deepEqual(diagnostics, checked);
      assert.notDeepEqual(checked.references.unresolved, [], "check warnings remain visible");
      if (command !== "format") assert.notDeepEqual(checked.readiness.pendingFigures, []);
      const checkText = run(["check", file]);
      assert.equal(text.stdout, `dry run; nothing was written\nrevision: ${revision}\n${checkText.stdout}--- markdown ---\n${markdown}`);
      assert.equal(text.stderr, checkText.stderr);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("single dry runs preserve failure messages and reject unsupported or ambiguous preview options", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-dry-failure-"));
  const file = path.join(dir, "document.md");
  const original = Buffer.from(nativeSource("Original.\r\n"));
  try {
    writeFileSync(file, original);
    for (const args of [
      ["format", file, "--if-revision", "0".repeat(64)],
      ["update-heading", file, "--path", "999", "--text", "Missing"],
      ["insert-block", file, "--at", "end", "--text", "A\n\nB"],
    ]) {
      const real = run(args);
      assert.equal(real.status, 1, real.stderr);
      for (const format of ["text", "json"]) {
        assert.deepEqual(run([...args, "--dry-run", "--format", format]), real);
      }
    }
    for (const args of [
      ["format", file, "--dry-run", "--dry-run"],
      ["format", file, "--dry-run", "true"],
      ["format", file, "--dry-run", "--format", "yaml"],
      ...["create", "check", "inspect"].map(command => [command, file, "--dry-run"]),
    ]) assert.equal(run(args).status, 1, args.join(" "));
    assert.deepEqual(readFileSync(file), original);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("apply-batch matches sequential file bytes across canonical endnote and path changes and reports the committed revision", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-batch-"));
  const file = path.join(dir, "batch.md");
  const single = path.join(dir, "single.md");
  const operationsFile = path.join(dir, "operations.json");
  const source = nativeSource("# Report\r\n\r\n## Method\r\n\r\nClaim[^a].\r\n\r\n[^a]: Evidence.\r\n\r\n## Results\r\n\r\nMeasured values.\r\n");
  const content = [{ kind: "strong", children: [{ kind: "text", text: "Draft" }] }];
  const operations = [
    { command: "insert-heading", at: 2, level: 2, content },
    // First write places the endnote last: Results is now path 5, not the original path 6.
    { command: "update-heading", path: "5", text: "Verified results" },
    { command: "move-block", from: 5, to: 2 },
    { command: "remove-block", at: 3 },
  ];
  try {
    writeFileSync(file, source);
    writeFileSync(single, source);
    writeFileSync(operationsFile, JSON.stringify(operations));
    for (const args of [
      ["insert-heading", "--at", "2", "--level", "2", "--content", JSON.stringify(content)],
      ["update-heading", "--path", "5", "--text", "Verified results"],
      ["move-block", "--from", "5", "--to", "2"],
      ["remove-block", "--at", "3"],
    ]) {
      const result = run([args[0], single, ...args.slice(1)]);
      assert.deepEqual(result, { status: 0, stdout: args[0] === "insert-heading" ? "Normalized Markdown lines: 11\n" : "", stderr: "" });
    }
    const result = run(["apply-batch", file, "--operations", operationsFile,
      "--if-revision", textRevision(source), "--format", "json"]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    const saved = readFileSync(file);
    assert.deepEqual(saved, readFileSync(single));
    assert.match(saved.toString("utf8"), /# Report\n\n## Verified results\n\n## Method/);
    assert.equal(result.stdout, `${JSON.stringify({ ok: true, command: "apply-batch", applied: operations.length,
      revision: textRevision(saved.toString("utf8")), normalizedLineCount: 11 })}\n`);
    writeFileSync(operationsFile, JSON.stringify([{ command: "format" }]));
    assert.deepEqual(run(["apply-batch", file, "--operations", operationsFile]), { status: 0, stdout: "", stderr: "" });
    assert.deepEqual(readFileSync(file), saved);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("apply-batch stdin matches file bytes and output, including UTF-8 BOM and dry run", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-batch-stdin-"));
  const file = path.join(dir, "document.md");
  const operationsFile = path.join(dir, "operations.json");
  const original = Buffer.from(nativeSource("# Report\r\n\r\nOriginal.\r\n"));
  const input = JSON.stringify([
    { command: "insert-heading", at: "end", level: 2, text: "한글 😀 �" },
    { command: "insert-block", at: "end", text: "파이프 입력" },
  ]);
  try {
    writeFileSync(operationsFile, input);
    for (const dryRun of [false, true]) {
      const flags = ["--if-revision", textRevision(original.toString("utf8")), "--format", "json",
        ...(dryRun ? ["--dry-run"] : [])];
      writeFileSync(file, original);
      const expected = run(["apply-batch", file, "--operations", operationsFile, ...flags]);
      assert.equal(expected.status, 0, expected.stderr);
      const saved = readFileSync(file);
      if (dryRun) assert.deepEqual(saved, original);
      else assert.match(saved.toString("utf8"), /한글 😀 �\n\n파이프 입력/);
      for (const stdin of [input, "\uFEFF" + input]) {
        writeFileSync(file, original);
        const result = runProcess(["apply-batch", file, "--operations", "-", ...flags], [], undefined, stdin);
        assert.ifError(result.error);
        assert.deepEqual({ status: result.status, stdout: result.stdout, stderr: result.stderr }, expected);
        assert.deepEqual(readFileSync(file), saved);
      }
    }
    // BOM tolerance belongs to stdin only; a file still follows JSON.parse's BOM refusal.
    writeFileSync(operationsFile, "\uFEFF" + input);
    assert.equal(run(["apply-batch", file, "--operations", operationsFile]).status, 1);
    assert.deepEqual(readFileSync(file), original);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("apply-batch stdin refuses malformed input and stale revisions without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-batch-stdin-failure-"));
  const file = path.join(dir, "document.md");
  const original = Buffer.from(nativeSource("# Report\r\n\r\nOriginal ✓\r\n"));
  const valid = JSON.stringify([{ command: "insert-block", at: "end", text: "Added" }]);
  try {
    writeFileSync(file, original);
    for (const { input, flags = [], message } of [
      { input: Buffer.from([0xff]), message: /Invalid UTF-8/ },
      { input: "", message: /Unexpected end of JSON input/ },
      { input: "[{", message: /JSON/ },
      { input: "\uFEFF\uFEFF" + valid, message: /JSON/ },
      { input: "[]", message: /non-empty JSON array/ },
      { input: JSON.stringify([{ command: "insert-block", at: "end", text: "Added" },
        { command: "remove-block", at: 999 }]), message: /operation 2 .*nothing was written/ },
      { input: valid, flags: ["--if-revision", "0".repeat(64)], message: /revision mismatch/ },
    ]) {
      for (const dryRun of [false, true]) {
        const result = runProcess(["apply-batch", file, "--operations", "-", "--format", "json",
          ...flags, ...(dryRun ? ["--dry-run"] : [])], [], undefined, input);
        assert.ifError(result.error);
        assert.equal(result.status, 1);
        assert.equal(result.stdout, "");
        assert.match(result.stderr, message);
        assert.deepEqual(readFileSync(file), original);
      }
    }
    assert.deepEqual(readdirSync(dir), ["document.md"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("apply-batch preserves original bytes for step errors, invalid input and stale revisions", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-batch-failure-"));
  const file = path.join(dir, "document.md");
  const operationsFile = path.join(dir, "operations.json");
  const original = Buffer.from(nativeSource("# Report\r\n\r\nOriginal ✓\r\n"));
  const first = { command: "insert-heading", at: 2, level: 2, text: "Draft" };
  try {
    writeFileSync(file, original);
    for (const [operations, message] of [
      [[first, { command: "update-heading", path: "999", text: "Missing" }], /^operation 2 \(update-heading\): /],
      [[first, { command: "insert-heading", at: 3, text: "Missing level" }], /^operation 2 \(insert-heading\): missing --level/],
      [[first, { command: "insert-block", at: 3, text: "A\n\nB" }], /^operation 2 \(insert-block\): .*round-trip/],
      [[first, { command: "format", "if-revision": textRevision(original.toString("utf8")) }], /^operation 2 \(format\): unknown option: --if-revision/],
      ...["dry-run", "format"].map(option => [
        [{ command: "format", [option]: true }], new RegExp(`^operation 1 \\(format\\): unknown option: --${option}`),
      ]),
      [[{ command: "format", typo: true }], /^operation 1 \(format\): unknown option: --typo/],
      ...["create", "check", "inspect", "daemon", "apply-batch"].map(command => [
        [{ command }], new RegExp(`^operation 1 \\(${command}\\): not a document edit command: ${command}`),
      ]),
      [[first, null], /^operation 2 \(<unknown>\): operation must be an object/],
      [[first, { command: { toString: null } }], /^operation 2 \(<unknown>\): command must be a string/],
      [[first, { command: "insert-figure", at: 2, label: null }], /^operation 2 \(insert-figure\): --label must be a string, number or boolean/],
      [[], /non-empty JSON array/],
      [{ command: "format" }, /non-empty JSON array/],
    ] as [unknown, RegExp][]) {
      writeFileSync(operationsFile, JSON.stringify(operations));
      const failed = run(["apply-batch", file, "--operations", operationsFile, "--format", "json"]);
      assert.equal(failed.status, 1, failed.stderr);
      assert.equal(failed.stdout, "");
      assert.deepEqual(run(["apply-batch", file, "--operations", operationsFile, "--format", "json", "--dry-run"]), failed);
      assert.match(failed.stderr, message);
      if (Array.isArray(operations) && operations.length > 0) assert.match(failed.stderr, /; nothing was written\n$/);
      else assert.doesNotMatch(failed.stderr, /^operation /);
      assert.deepEqual(readFileSync(file), original);
    }
    writeFileSync(operationsFile, "[{");
    const malformed = run(["apply-batch", file, "--operations", operationsFile]);
    assert.equal(malformed.status, 1);
    assert.notEqual(malformed.stderr, "");
    assert.deepEqual(run(["apply-batch", file, "--operations", operationsFile, "--dry-run"]), malformed);
    assert.doesNotMatch(malformed.stderr, /^operation /);
    writeFileSync(operationsFile, JSON.stringify([{ command: "update-heading", path: "999", text: "Invalid path" }]));
    const stale = run(["apply-batch", file, "--operations", operationsFile, "--if-revision", "0".repeat(64)]);
    assert.equal(stale.status, 1);
    assert.equal(stale.stderr, "revision mismatch; run inspect again; nothing was written\n");
    assert.deepEqual(run(["apply-batch", file, "--operations", operationsFile, "--if-revision", "0".repeat(64), "--dry-run"]), stale);
    assert.deepEqual(readFileSync(file), original);
    const invalid = path.join(dir, "invalid.md");
    for (const source of [undefined, "<div>Unsupported HTML</div>\n"]) {
      if (source !== undefined) writeFileSync(invalid, source);
      const batch = run(["apply-batch", invalid, "--operations", operationsFile]);
      assert.equal(batch.status, 1);
      assert.equal(batch.stderr, run(["format", invalid]).stderr);
      assert.deepEqual(run(["apply-batch", invalid, "--operations", operationsFile, "--dry-run"]), batch);
      assert.doesNotMatch(batch.stderr, /^operation /);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI can check and modify a real file through Core", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-"));
  const file = path.join(dir, "document.md");
  copyFileSync(fixture, file);
  const original = readFileSync(file, "utf8");

  try {
    const checked = run(["check", file]);
    assert.equal(checked.status, 0, checked.stderr);
    assert.match(checked.stdout, /^structure valid\n/);
    const expectedLines = inspectDocument(parse(original)).map((block) => {
      const kind = block.kind ? `:${block.kind}` : "";
      return `${block.index} ${block.type}${kind}`;
    });
    for (const line of expectedLines) {
      assert.equal(checked.stdout.includes(line), true);
    }

    assert.equal(run(["replace-text", file, "--from", FROM, "--to", TO]).status, 0);
    assert.equal(run(["insert-block", file, "--at", "2", "--text", INSERTED]).status, 0);
    assert.equal(run(["move-block", file, "--from", "4", "--to", "2"]).status, 0);
    assert.equal(run(["remove-block", file, "--at", "5"]).status, 0);
    assert.equal(run(["format", file]).status, 0);

    const after = run(["check", file]);
    assert.equal(after.status, 0, after.stderr);
    assert.match(after.stdout, /^structure valid\n/);

    const saved = readFileSync(file, "utf8");
    const expected = corePipeline(original);
    assert.equal(saved, expected);
    assert.equal(serialize(parse(saved)), saved);
    assert.equal(original.includes(FROM), true);
    assert.equal(saved.includes(TO), true);
    assert.equal(saved.includes(INSERTED), true);
    assert.equal(saved.includes("phase current"), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--version prints one build identity line and rejects every combination before document I/O", () => {
  assert.equal(versionText({ version: "0.0.0", desktop: false, commit: "123456abcdef" }), "litzio 0.0.0 (123456abcdef)\n");
  assert.equal(versionText({ version: "0.1.0-beta.1", desktop: true, commit: "123456abcdef" }), "litzio 0.1.0-beta.1 (desktop, 123456abcdef)\n");
  assert.equal(versionText({ version: "0.0.0", desktop: false, commit: "unknown" }), "litzio 0.0.0 (unknown)\n");
  const version = run(["--version"]);
  assert.equal(version.status, 0);
  assert.equal(version.stdout, "litzio development (unknown)\n");
  assert.equal(version.stderr, "");
  for (const args of [["--version", "check"], ["--version", "--help"], ["--help", "--version"],
    ["help", "--version"], ["--version", "--version"], ["check", "missing.md", "--version"], ["daemon", "--version"]]) {
    const result = runProcess(args);
    assert.equal(result.status, 1, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /--version must be used alone/);
  }
});

test("litzio help exits successfully", () => {
  for (const args of [[], ["help"], ["--help"], ["-h"]] as const) {
    const result = runProcess([...args]);
    if (args.length === 0) {
      assert.equal(result.status, 2);
      assert.equal(result.stdout, "");
      assert.match(result.stderr, /Litzio CLI/);
    } else {
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stderr, "");
      assert.match(result.stdout, /Litzio CLI/);
    }
    const help = args.length === 0 ? result.stderr : result.stdout;
    const expectedGroups: Record<string, string[]> = {
      "Create and inspect": ["compare", "create", "duplicate", "folder-trash", "inspect", "move", "save-as"],
      "Check": ["check"],
      "Edit — batch": ["apply-batch"],
      "Edit — insert blocks": ["insert-block", "insert-heading", "insert-admonition", "insert-quote", "insert-divider", "insert-equation", "insert-figure", "insert-list", "insert-code-block"],
      "Edit — text and content": ["insert-hard-break", "replace-text", "update-heading", "update-admonition-variant", "update-quote", "update-figure", "update-media-references", "update-list", "update-list-item-checked", "update-code-block", "update-node-text", "update-equation-latex"],
      "Edit — structure": ["split-paragraph", "merge-paragraph", "update-heading-level", "convert-block", "remove-block", "move-block", "move-section", "remove-section"],
      "Edit — tables": ["insert-table", "insert-table-row", "insert-table-column", "remove-table-row", "remove-table-column", "move-table-row", "move-table-column", "update-table-alignment", "update-table-caption", "insert-table-note", "update-table-note", "remove-table-note", "move-table-note", "update-table-cell"],
      "Edit — labels, footnotes and numbering": ["insert-citation", "insert-footnote", "insert-target", "remove-citation", "remove-footnote", "update-bibliography", "update-citation", "update-endnote-numbering", "update-enumerator", "update-footnote", "update-heading-numbering", "update-label", "update-numbering-mode", "update-reference-templates", "update-status", "update-title"],
      "Format": ["format"],
      "Serve": ["app-reset", "assistant", "connections", "daemon", "highlight-sets", "local-write-statistics", "open", "operation", "plugins", "timeseries", "workflows"],
    };
    const expectedCommands = Object.values(expectedGroups).flat();
    const listed: string[] = [];
    let currentGroup = "";
    const actualGroups: Record<string, string[]> = {};
    const commandsStart = help.indexOf("Commands:");
    assert.notEqual(commandsStart, -1);
    for (const line of help.slice(commandsStart + "Commands:".length).split("\n")) {
      const row = line.trim();
      if (!row) continue;
      if (row.endsWith(":")) {
        const heading = row.slice(0, -1);
        assert.equal(Object.hasOwn(actualGroups, heading), false, `duplicate group: ${heading}`);
        currentGroup = heading;
        actualGroups[currentGroup] = [];
      } else {
        const command = row.split(/\s+/)[0];
        assert.ok(currentGroup, `ungrouped command: ${command}`);
        listed.push(command);
        actualGroups[currentGroup].push(command);
      }
    }
    assert.deepEqual(Object.keys(actualGroups).sort(), Object.keys(expectedGroups).sort());
    for (const group of Object.keys(expectedGroups)) {
      assert.deepEqual(actualGroups[group]?.sort(), expectedGroups[group].sort(), group);
    }
    assert.equal(new Set(listed).size, listed.length, "every command appears exactly once");
    assert.deepEqual(listed.sort(), expectedCommands.sort(), "all expected commands remain visible");
    const guidance = help.replace(/\s+/g, " ");
    assert.ok(help.indexOf("Start here:") < help.indexOf("Commands:"));
    assert.match(guidance, /inspect <file> --format json.*current paths and revision/);
    assert.match(guidance, /One edit:.*command below.*Multiple edits:.*apply-batch/);
    assert.match(guidance, /--if-revision.*--dry-run/);
    assert.match(guidance, /Batch paths.*preceding step's result.*not tracked automatically/);
    assert.match(help, /litzio help <command>/);
  }
});

test("command help is available from help and --help", () => {
  const fromHelp = run(["help", "check"]);
  const fromFlag = run(["check", "--help"]);
  const fromShort = run(["check", "-h"]);
  assert.equal(fromHelp.status, 0, fromHelp.stderr);
  assert.equal(fromFlag.status, 0, fromFlag.stderr);
  assert.equal(fromShort.status, 0, fromShort.stderr);
  assert.equal(fromHelp.stdout, fromFlag.stdout);
  assert.equal(fromHelp.stdout, fromShort.stdout);
  assert.match(fromHelp.stdout, /litzio check <file>/);
  assert.match(fromHelp.stdout, /optional error\.code from Core/);
  assert.match(fromHelp.stdout, /unclassified errors may omit the code/);

  const update = run(["help", "update-node-text"]);
  assert.equal(update.status, 0, update.stderr);
  assert.match(update.stdout, /litzio update-node-text <file> --path <indexes> --from <text> --to <text>/);
  assert.match(update.stdout, /litzio inspect <file>/);
  assert.match(update.stdout, /current document snapshot/);
  assert.equal(run(["update-node-text", "--help"]).stdout, update.stdout);

  const guidance: Record<string, RegExp[]> = {
    "replace-text": [/first matching paragraph or heading.*rendered text/, /not throughout the document/,
      /all matches.*individual text nodes/, /crossing formatting\/text-node boundaries.*unchanged.*exiting 0/,
      /Use update-node-text instead when/, /it also substitutes within individual text nodes/,
      /whole block.*structured --content.*update-heading or update-quote/,
      /paragraph.*apply-batch.*insert-block --content.*first.*then remove-block/i,
      /Intermediate steps.*ordinary write checks.*footnote cleanup.*batch completion.*--dry-run/],
    "update-heading": [/entire.*content.*Heading/i, /Use update-node-text instead when/],
    "update-quote": [/entire.*content.*Quote/i, /Use update-node-text instead when/],
    "update-node-text": [/Substitute text at a known Core NodePath/, /Use update-heading or update-quote instead when replacing the entire/],
    "move-block": [/one top-level block only/, /Use move-section instead when.*heading with its content and subsections/],
    "remove-block": [/one top-level block only/, /Use remove-section instead when.*heading with its content and subsections/],
    "move-section": [/heading.*content and (?:deeper sections|subsections)/i, /Use move-block instead when.*one top-level block/],
    "remove-section": [/heading.*content and (?:deeper sections|subsections)/i, /Use remove-block instead when.*one top-level block/],
  };
  for (const [command, patterns] of Object.entries(guidance)) {
    const help = run(["help", command]);
    assert.equal(help.status, 0, help.stderr);
    for (const pattern of patterns) assert.match(help.stdout.replace(/\s+/g, " "), pattern, command);
    assert.equal(run([command, "--help"]).stdout, help.stdout);
  }

  const equation = run(["help", "update-equation-latex"]);
  assert.equal(equation.status, 0, equation.stderr);
  assert.match(equation.stdout, /litzio update-equation-latex <file>/);
  assert.equal(run(["update-equation-latex", "--help"]).stdout, equation.stdout);

  const insert = run(["help", "insert-block"]);
  assert.match(insert.stdout, /The current implementation inserts a Paragraph block only/);
  for (const command of ["insert-block", "move-block", "remove-block", "update-node-text", "move-section", "remove-section", "apply-batch"]) {
    assert.match(run(["help", command]).stdout, /body blocks start at 1/);
  }
  assert.equal(run(["insert-block", "-h"]).stdout, insert.stdout);

  for (const command of ["format", "update-heading", "insert-block"]) {
    const help = run(["help", command]);
    assert.match(help.stdout, /\[--if-revision <revision>\]/);
    assert.match(help.stdout, /run inspect again.*new revision and paths/);
    assert.match(help.stdout, /do not print a new revision/);
    assert.match(help.stdout, /--dry-run/);
    assert.match(help.stdout, /canonical Markdown/);
  }
  assert.match(run(["help", "inspect"]).stdout, /revision.*original UTF-8 text/);
  assert.match(run(["help", "inspect"]).stdout, /Metadata is not listed. Block 0 is the document metadata; body blocks start at 1/);
  assert.doesNotMatch(run(["help", "create"]).stdout, /--if-revision/);
  const batch = run(["help", "apply-batch"]);
  assert.equal(batch.status, 0);
  assert.equal(run(["apply-batch", "--help"]).stdout, batch.stdout);
  assert.match(batch.stdout, /preceding step's canonical placement snapshot; no automatic tracking/);
  assert.match(batch.stdout, /Footnote cleanup waits for the completed batch/);
  assert.match(batch.stdout, /operation <1-based index>/);
  assert.match(batch.stdout, /objects\/arrays/);
  assert.match(batch.stdout, /stdin with -/);
  assert.match(batch.stdout, /cat operations.json \| litzio apply-batch document.md --operations -/);
});

test("CLI insert-heading persists a Core heading", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-heading-"));
  const file = path.join(dir, "document.md");
  writeFileSync(file, nativeSource("Intro\n"));
  try {
    const result = run(["insert-heading", file, "--at", "2", "--level", "2", "--text", "Details"]);
    assert.equal(result.status, 0, result.stderr);
    const saved = readFileSync(file, "utf8");
    const blocks = getEditableDocument(parse(saved)).blocks;
    assert.deepEqual(blocks.map((block) => block.block), ["paragraph", "heading"]);
    assert.deepEqual(blocks[1], {
      block: "heading",
      path: [2],
      level: 2,
      text: "Details",
      content: [{ kind: "text", text: "Details" }],
      editable: true,
    });
    assert.equal(saved, serialize(parse(saved)));
    assert.equal(run(["insert-heading", file, "--at", "1", "--level", "7", "--text", "Invalid"]).status, 1);
    assert.equal(readFileSync(file, "utf8"), saved);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI inserts admonitions, changes their kind and rejects unsafe requests without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-admonition-authoring-"));
  const file = path.join(dir, "document.md");
  writeFileSync(file, nativeSource("Intro paragraph.\n\n## Stable heading\n\nKeep this paragraph.\n"));
  try {
    const warning = run([
      "insert-admonition", file, "--at", "2", "--variant", "warning", "--text", "Check current limit.",
    ]);
    assert.equal(warning.status, 0, warning.stderr);
    const note = run([
      "insert-admonition", file, "--at", "3", "--variant", "note", "--text", "Confirm the result.",
    ]);
    assert.equal(note.status, 0, note.stderr);

    const saved = readFileSync(file, "utf8");
    assert.equal(saved, nativeSource([
      "Intro paragraph.",
      "",
      "> [!WARNING]",
      "> Check current limit.",
      "",
      "> [!NOTE]",
      "> Confirm the result.",
      "",
      "## Stable heading",
      "",
      "Keep this paragraph.",
      "",
    ].join("\n")));
    const blocks = getEditableDocument(parse(saved)).blocks;
    assert.deepEqual(blocks.filter((block) => block.block === "admonition").map((block) =>
      block.block === "admonition" ? [block.variant, block.content] : []), [
      ["warning", [{ kind: "text", text: "Check current limit." }]],
      ["note", [{ kind: "text", text: "Confirm the result." }]],
    ]);
    assert.equal(serialize(parse(saved)), saved);
    const checked = run(["check", file]);
    assert.equal(checked.status, 0, checked.stderr);
    assert.match(checked.stdout, /^structure valid\n/);

    const changed = run(["update-admonition-variant", file, "--path", "2", "--variant", "caution"]);
    assert.equal(changed.status, 0, changed.stderr);
    assert.equal(readFileSync(file, "utf8"), saved.replace("> [!WARNING]\n> Check current limit.", ":::{caution}\nCheck current limit.\n:::"));

    const unchanged = readFileSync(file);
    for (const args of [
      ["insert-admonition", file, "--at", "2", "--variant", "admonition", "--text", "Invalid variant."],
      ["insert-admonition", file, "--at", "100", "--variant", "note", "--text", "Invalid index."],
      ["update-admonition-variant", file, "--path", "2", "--variant", "caution"],
      ["update-admonition-variant", file, "--path", "1", "--variant", "tip"],
    ]) {
      const failed = run(args);
      assert.equal(failed.status, 1, `${args.join(" ")}\n${failed.stderr}`);
      assert.deepEqual(readFileSync(file), unchanged, args.join(" "));
    }
    const conventional = nativeSource("~~Dismissed~~\n\n> [!CAUTION]\n> Check the source.\n\n![Diagram](./plot.png)\n\n- Parent\n  - Child\n");
    writeFileSync(file, conventional);
    const inspected = run(["inspect", file, "--format", "json"]);
    assert.equal(inspected.status, 0, inspected.stderr);
    assert.deepEqual(JSON.parse(inspected.stdout).nodes.map((node: { type: string }) => node.type),
      ["paragraph", "admonition", "figure", "caption", "list"]);
    const formatted = run(["format", file]);
    assert.equal(formatted.status, 0, formatted.stderr);
    assert.equal(readFileSync(file, "utf8"), conventional);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI inserts and edits quotes and dividers in a real file and rejects unsafe requests without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-quote-"));
  const file = path.join(dir, "document.md");
  writeFileSync(file, nativeSource("# Title\n\nAfter.\n"));
  try {
    for (const args of [
      ["insert-quote", file, "--at", "2", "--text", "Quoted."],
      ["insert-divider", file, "--at", "3"],
      ["update-quote", file, "--path", "2", "--content", JSON.stringify([{ kind: "delete", children: [{ kind: "text", text: "Old" }] }, { kind: "text", text: " new." }])],
    ]) {
      const result = run(args);
      assert.equal(result.status, 0, `${args.join(" ")}\n${result.stderr}`);
    }
    const saved = readFileSync(file, "utf8");
    const blocks = getEditableDocument(parse(saved)).blocks;
    assert.deepEqual(blocks.map((block) => block.block), ["heading", "quote", "divider", "paragraph"]);
    assert.deepEqual(blocks[1]?.block === "quote" && blocks[1].content,
      [{ kind: "delete", children: [{ kind: "text", text: "Old" }] }, { kind: "text", text: " new." }]);
    assert.match(run(["inspect", file]).stdout, /^2 quote inlineEditable=true .*\n3 divider$/m);

    const unchanged = readFileSync(file);
    for (const args of [
      ["insert-quote", file, "--at", "2", "--text", "Both", "--content", "[]"],
      ["update-quote", file, "--path", "4", "--text", "Not a quote."],
      ["insert-divider", file, "--at", "10"],
    ]) {
      const failed = run(args);
      assert.equal(failed.status, 1, `${args.join(" ")}\n${failed.stderr}`);
      assert.deepEqual(readFileSync(file), unchanged, args.join(" "));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI inserts footnotes and edits their definitions in a real file and rejects unsafe requests without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-footnote-"));
  const file = path.join(dir, "document.md");
  writeFileSync(file, nativeSource("# Title\n\nA claim.\n"));
  try {
    for (const args of [
      ["insert-footnote", file, "--path", "2", "--offset", "7", "--text", "Source."],
      ["update-footnote", file, "--path", "3", "--content", JSON.stringify([{ kind: "text", text: "See " }, { kind: "math", value: "x" }, { kind: "text", text: "." }])],
    ]) {
      const result = run(args);
      assert.equal(result.status, 0, `${args.join(" ")}\n${result.stderr}`);
    }
    assert.equal(readFileSync(file, "utf8"), nativeSource("# Title\n\nA claim[^1].\n\n[^1]: See $x$.\n"));
    assert.match(run(["inspect", file]).stdout, /^3 footnote label="1" inlineEditable=true text="See \$x\$\." displayNumber="1"$/m);

    const unchanged = readFileSync(file);
    for (const args of [
      ["insert-footnote", file, "--path", "2", "--offset", "99", "--text", "x"],
      ["insert-footnote", file, "--path", "3", "--offset", "0", "--text", "x"],
      ["insert-footnote", file, "--path", "2", "--offset", "0", "--text", " "],
      ["update-footnote", file, "--path", "2", "--text", "Not a definition."],
      ["update-footnote", file, "--path", "3", "--content", JSON.stringify([{ kind: "footnote", label: "1" }])],
    ]) {
      const failed = run(args);
      assert.equal(failed.status, 1, `${args.join(" ")}\n${failed.stderr}`);
      assert.deepEqual(readFileSync(file), unchanged, args.join(" "));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI writes endnotes after the body as Core and Editor Save do, and leaves refused documents intact", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-endnotes-"));
  const file = path.join(dir, "document.md");
  const scattered = nativeSource("# Document\n\n## Section A\n\nFirst claim[^b] and another[^a].\n\n[^a]: Second note.\n\n" +
    "## Section B\n\nAnother paragraph[^b].\n\n[^b]: First note.\n");
  const placed = nativeSource("# Document\n\n## Section A\n\nFirst claim[^b] and another[^a].\n\n## Section B\n\nAnother paragraph[^b].\n\n" +
    "[^b]: First note.\n\n[^a]: Second note.\n");
  try {
    writeFileSync(file, scattered);
    const checked = run(["check", file]);
    assert.equal(checked.status, 0, checked.stderr);
    assert.match(checked.stderr, /^note: format and Save move footnote definitions after the body/m);
    assert.deepEqual(JSON.parse(run(["check", file, "--format", "json"]).stdout).endnotes, { inPlace: false });
    // check only reads; format writes what Core's canonical write gives, and again gives the same.
    assert.equal(readFileSync(file, "utf8"), scattered);
    assert.equal(run(["format", file]).status, 0);
    assert.equal(readFileSync(file, "utf8"), placed);
    assert.equal(serialize(parse(scattered)), placed);
    assert.equal(run(["format", file]).status, 0);
    assert.equal(readFileSync(file, "utf8"), placed);
    assert.deepEqual(JSON.parse(run(["check", file, "--format", "json"]).stdout).endnotes, { inPlace: true });

    // Sections hold no endnotes: 0 # Document, 1 ## A, 2 claims, 3 ## B, 4 another, 5 [^b], 6 [^a].
    assert.equal(run(["move-section", file, "--from", "2", "--to", "8"]).status, 0);
    const moved = nativeSource("# Document\n\n## Section B\n\nAnother paragraph[^b].\n\n## Section A\n\nFirst claim[^b] and another[^a].\n\n" +
      "[^b]: First note.\n\n[^a]: Second note.\n");
    assert.equal(readFileSync(file, "utf8"), moved);
    const orphaning = run(["remove-section", file, "--at", "4"]);
    assert.equal(orphaning.status, 0, orphaning.stderr);
    assert.equal(readFileSync(file, "utf8"), nativeSource("# Document\n\n## Section B\n\nAnother paragraph[^b].\n\n[^b]: First note.\n"));
    writeFileSync(file, moved);
    assert.equal(run(["remove-section", file, "--at", "2"]).status, 0);
    assert.equal(readFileSync(file, "utf8"), nativeSource("# Document\n\n## Section A\n\nFirst claim[^b] and another[^a].\n\n[^b]: First note.\n\n[^a]: Second note.\n"));

    const invalid = nativeSource("Claim[^a].\n\n[^orphan]: Preserve me.\n\nBody.\n\n[^a]: Kept.\n");
    writeFileSync(file, invalid);
    assert.equal(run(["format", file]).status, 1);
    assert.equal(readFileSync(file, "utf8"), invalid);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI footnote deletion and batch completion retain definitions across a temporary last-reference removal", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-endnote-lifecycle-"));
  const file = path.join(dir, "document.md"), operations = path.join(dir, "operations.json");
  const original = nativeSource("## From[^a]\n\n## To\n\n[^a]: **Keep** $x$.\n");
  try {
    writeFileSync(file, original);
    writeFileSync(operations, JSON.stringify([
      { command: "update-heading", path: "1", text: "From" },
      { command: "update-heading", path: "2", content: [{ kind: "text", text: "To" }, { kind: "footnote", label: "a" }] },
    ]));
    const moved = run(["apply-batch", file, "--operations", operations]);
    assert.equal(moved.status, 0, moved.stderr);
    assert.equal(readFileSync(file, "utf8"), nativeSource("## From\n\n## To[^a]\n\n[^a]: **Keep** $x$.\n"));
    const preserved = readFileSync(file);
    assert.equal(run(["remove-footnote", file, "--path", "1"]).status, 1);
    assert.deepEqual(readFileSync(file), preserved);
    const removed = run(["remove-footnote", file, "--path", "3"]);
    assert.equal(removed.status, 0, removed.stderr);
    assert.equal(readFileSync(file, "utf8"), nativeSource("## From\n\n## To\n"));
    writeFileSync(file, original);
    const last = run(["update-heading", file, "--path", "1", "--text", "From"]);
    assert.equal(last.status, 0, last.stderr);
    assert.equal(readFileSync(file, "utf8"), nativeSource("## From\n\n## To\n"));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI writes formatted headings and rejects line breaks without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-heading-content-"));
  const file = path.join(dir, "document.md");
  writeFileSync(file, nativeSource("## See {ref}`intro`\n\nIntro.\n"));
  try {
    const bold = JSON.stringify([{ kind: "text", text: "Limits of " }, { kind: "strong", children: [{ kind: "text", text: "current" }] }]);
    const inserted = run(["insert-heading", file, "--at", "3", "--level", "2", "--content", bold]);
    assert.equal(inserted.status, 0, inserted.stderr);
    const updated = run(["update-heading", file, "--path", "3", "--content",
      JSON.stringify([{ kind: "emphasis", children: [{ kind: "text", text: "Revised" }] }, { kind: "text", text: " limits" }])]);
    assert.equal(updated.status, 0, updated.stderr);
    assert.match(readFileSync(file, "utf8"), /^## \*Revised\* limits$/m);

    const unchanged = readFileSync(file);
    for (const args of [
      ["update-heading", file, "--path", "3", "--content", JSON.stringify([{ kind: "text", text: "A" }, { kind: "break" }])],
      ["update-heading", file, "--path", "3", "--text", "A", "--content", "[]"],
    ]) {
      const failed = run(args);
      assert.equal(failed.status, 1, `${args.join(" ")}\n${failed.stderr}`);
      assert.deepEqual(readFileSync(file), unchanged, args.join(" "));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI updates a real H2 file to H5 and rejects unsafe heading requests without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-heading-level-"));
  const file = path.join(dir, "document.md");
  writeFileSync(file, nativeSource("Intro paragraph.\n\n## Stable heading\n\nKeep this paragraph.\n"));
  try {
    const result = run(["update-heading-level", file, "--path", "2", "--from", "2", "--to", "5"]);
    assert.equal(result.status, 0, result.stderr);
    const saved = readFileSync(file, "utf8");
    assert.equal(saved, nativeSource("Intro paragraph.\n\n##### Stable heading\n\nKeep this paragraph.\n"));
    const blocks = getEditableDocument(parse(saved)).blocks;
    assert.deepEqual(blocks.map((block) => block.block), ["paragraph", "heading", "paragraph"]);
    assert.deepEqual(blocks[1], {
      block: "heading", path: [2], level: 5, text: "Stable heading", content: [{ kind: "text", text: "Stable heading" }], editable: true,
    });
    assert.deepEqual(blocks[2], {
      block: "paragraph", path: [3], text: "Keep this paragraph.",
      content: [{ kind: "text", text: "Keep this paragraph." }], editable: true,
    });
    assert.equal(serialize(parse(saved)), saved);
    const checked = run(["check", file]);
    assert.equal(checked.status, 0, checked.stderr);
    assert.match(checked.stdout, /^structure valid\n/);

    const unchanged = readFileSync(file);
    for (const args of [
      ["update-heading-level", file, "--path", "2", "--from", "2", "--to", "0"],
      ["update-heading-level", file, "--path", "2", "--from", "2", "--to", "7"],
      ["update-heading-level", file, "--path", "2", "--from", "2", "--to", "4"],
      ["update-heading-level", file, "--path", "1", "--from", "1", "--to", "4"],
    ]) {
      const failed = run(args);
      assert.equal(failed.status, 1, `${args.join(" ")}\n${failed.stderr}`);
      assert.deepEqual(readFileSync(file), unchanged, args.join(" "));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI converts a Paragraph to a Heading and back, rejecting invalid requests without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-convert-"));
  const file = path.join(dir, "document.md");
  writeFileSync(file, nativeSource("# Title\n\nPromote **this** text.\n\nFirst\\\nsecond.\n"));
  try {
    const promoted = run(["convert-block", file, "--path", "2", "--to", "heading", "--level", "2"]);
    assert.equal(promoted.status, 0, promoted.stderr);
    const heading = getEditableDocument(parse(readFileSync(file, "utf8"))).blocks[1];
    assert.equal(heading?.block === "heading" && heading.level, 2);

    const demoted = run(["convert-block", file, "--path", "2", "--to", "paragraph"]);
    assert.equal(demoted.status, 0, demoted.stderr);
    const saved = readFileSync(file, "utf8");
    assert.equal(saved, nativeSource("# Title\n\nPromote **this** text.\n\nFirst\\\nsecond.\n"));

    const unchanged = readFileSync(file);
    for (const args of [
      ["convert-block", file, "--path", "3", "--to", "heading", "--level", "2"],
      ["convert-block", file, "--path", "2", "--to", "heading"],
      ["convert-block", file, "--path", "1", "--to", "paragraph", "--level", "2"],
      ["convert-block", file, "--path", "1", "--to", "list"],
    ]) {
      const failed = run(args);
      assert.equal(failed.status, 1, `${args.join(" ")}\n${failed.stderr}`);
      assert.deepEqual(readFileSync(file), unchanged, args.join(" "));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI insert-equation persists a Core equation", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-equation-"));
  const file = path.join(dir, "document.md");
  writeFileSync(file, nativeSource("Intro\n"));
  try {
    const result = run(["insert-equation", file, "--at", "2", "--latex", "x^2 + 1"]);
    assert.equal(result.status, 0, result.stderr);
    const saved = readFileSync(file, "utf8");
    const blocks = getEditableDocument(parse(saved)).blocks;
    assert.deepEqual(blocks.map((block) => block.block), ["paragraph", "equation"]);
    assert.deepEqual(blocks[1], {
      block: "equation",
      path: [2],
      latex: "x^2 + 1",
      label: "",
    });
    assert.equal(saved, serialize(parse(saved)));
    assert.equal(run(["insert-equation", file, "--at", "1", "--latex", ""]).status, 0);
    assert.equal(readFileSync(file, "utf8"), nativeSource("$$\n$$\n\nIntro\n\n$$\nx^2 + 1\n$$\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI inserts equation labels and table captions/labels with one file write, preserving bytes on refusal", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-insert-properties-"));
  const file = path.join(dir, "document.md");
  writeFileSync(file, nativeSource("Intro\n"));
  const writes = t.mock.method(fs, "writeFileSync");
  const replacements = t.mock.method(fs, "renameSync");
  try {
    for (const args of [
      ["insert-equation", "--at", "2", "--latex", "x^2 + 1", "--label", "eq-new"],
      ["insert-table", "--at", "3", "--cells", '[["A"],["1"]]', "--caption", "Values", "--label", "tab-new"],
    ]) {
      writes.mock.resetCalls();
      replacements.mock.resetCalls();
      assert.deepEqual(run([args[0], file, ...args.slice(1)]), { status: 0, stdout: "", stderr: "" });
      assert.equal(writes.mock.callCount(), 1);
      assert.equal(replacements.mock.callCount(), 1);
    }
    const saved = readFileSync(file);
    const blocks = getEditableDocument(parse(saved.toString("utf8"))).blocks;
    assert.ok(blocks[1].block === "equation" && blocks[1].label === "eq-new" && blocks[1].latex === "x^2 + 1");
    assert.ok(blocks[2].block === "table" && blocks[2].label === "tab-new");
    assert.deepEqual(blocks[2].block === "table" && blocks[2].caption, [{ kind: "text", text: "Values" }]);
    for (const args of [
      ["insert-equation", "--at", "1", "--latex", "y", "--label"],
      ["insert-table", "--at", "1", "--cells", '[["B"]]', "--caption", "Other", "--label"],
    ]) {
      for (const label of [" bad-label", "EQ-NEW", "tab-new"]) {
        writes.mock.resetCalls();
        replacements.mock.resetCalls();
        const result = run([args[0], file, ...args.slice(1), label]);
        assert.equal(result.status, 1, result.stderr);
        assert.equal(writes.mock.callCount(), 0);
        assert.equal(replacements.mock.callCount(), 0);
        assert.deepEqual(readFileSync(file), saved);
      }
    }
    // Label-only tables retain the existing Core contract.
    const labelOnly = run(["insert-table", file, "--at", "1", "--cells", '[["B"]]', "--label", "tab-only"]);
    assert.equal(labelOnly.status, 0, labelOnly.stderr);
  } finally {
    writes.mock.restore();
    replacements.mock.restore();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI top-level insertions accept end before endnotes, and batches resolve it on each snapshot", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-insert-end-"));
  const file = path.join(dir, "document.md");
  const operationsFile = path.join(dir, "operations.json");
  const original = nativeSource("Claim[^a].\n\n[^a]: Evidence.\n");
  try {
    for (const args of [
      ["insert-block", "--text", "Appended."],
      ["insert-heading", "--level", "2", "--text", "Appendix"],
      ["insert-admonition", "--variant", "note", "--text", "Note."],
      ["insert-quote", "--text", "Quoted."],
      ["insert-divider"],
      ["insert-equation", "--latex", "x", "--label", "eq-last"],
      ["insert-figure", "--label", "fig-last"],
      ["insert-table", "--cells", '[["A"]]', "--caption", "Last", "--label", "tab-last"],
      ["insert-list", "--list", '{"ordered":false,"items":[{"content":[{"kind":"text","text":"Item"}]}]}'],
      ["insert-code-block", "--code", "code"],
      ["insert-target", "--label", "last"],
    ]) {
      writeFileSync(file, original);
      const result = run([args[0], file, "--at", "end", ...args.slice(1)]);
      assert.equal(result.status, 0, `${args[0]}: ${result.stderr}`);
      const blocks = getEditableDocument(parse(readFileSync(file, "utf8"))).blocks;
      assert.deepEqual(blocks.map(block => block.path), [[1], [2], [3]]);
      assert.equal(blocks[2].block, "footnote");
    }
    const caption = [{ kind: "strong", children: [{ kind: "text", text: "Rich" }] }];
    const operations = [
      { command: "insert-equation", at: "end", latex: "z", label: "eq-batch" },
      { command: "insert-table", at: "end", cells: [["A"]], "caption-content": caption, label: "tab-batch" },
    ];
    writeFileSync(file, original);
    writeFileSync(operationsFile, JSON.stringify(operations));
    const result = run(["apply-batch", file, "--operations", operationsFile]);
    assert.deepEqual(result, { status: 0, stdout: "", stderr: "" });
    const blocks = getEditableDocument(parse(readFileSync(file, "utf8"))).blocks;
    assert.deepEqual(blocks.map(block => block.block), ["paragraph", "equation", "table", "footnote"]);
    assert.ok(blocks[1].block === "equation" && blocks[1].label === "eq-batch");
    assert.ok(blocks[2].block === "table" && blocks[2].label === "tab-batch");
    assert.deepEqual(blocks[2].block === "table" && blocks[2].caption, caption);
    const saved = readFileSync(file);
    for (const args of [
      ["insert-table-row", "--path", "3", "--at", "end"],
      ["insert-table-column", "--path", "3", "--at", "end"],
      ["move-block", "--from", "1", "--to", "end"],
      ["insert-table", "--at", "end", "--cells", '[["A"]]', "--caption", "Plain", "--caption-content", "[]"],
    ]) {
      assert.equal(run([args[0], file, ...args.slice(1)]).status, 1);
      assert.deepEqual(readFileSync(file), saved);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI insert-figure persists a Core Figure", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-figure-"));
  const file = path.join(dir, "document.md");
  writeFileSync(file, nativeSource("Intro\n"));
  try {
    const result = run(["insert-figure", file, "--at", "2", "--image", "./plot.svg", "--alt", "Plot", "--caption", "Measured plot."]);
    assert.equal(result.status, 0, result.stderr);
    const saved = readFileSync(file, "utf8");
    assert.equal(saved, nativeSource("Intro\n\n:::{figure} ./plot.svg\n:alt: Plot\n\nMeasured plot.\n:::\n"));
    const figure = getEditableDocument(parse(saved)).blocks[1];
    assert.equal(figure?.block, "figure");
    if (figure?.block !== "figure") return;
    assert.deepEqual(
      [figure.editable, figure.label, figure.imageUrl, figure.imageAlt, figure.caption.text],
      [true, "", "./plot.svg", "Plot", "Measured plot."],
    );
    const richCaption = [{ kind: "strong", children: [{ kind: "text", text: "Bold" }] }];
    assert.equal(run(["insert-figure", file, "--at", "3", "--image", "./plot.svg", "--caption-content", JSON.stringify(richCaption)]).status, 0);
    assert.match(readFileSync(file, "utf8"), /\*\*Bold\*\*/);
    assert.equal(run(["insert-figure", file, "--at", "1", "--image", "./only.svg"]).status, 0);
    const minimal = readFileSync(file, "utf8");
    assert.match(minimal, /^---\nlitzio: 1\n---\n\n!\[\]\(\.\/only\.svg\)\n/);
    // Invalid under the pending Figure contract too: alt text without an image.
    for (const args of [
      ["insert-figure", file, "--at", "1", "--image", " ./a.svg"],
      ["insert-figure", file, "--at", "1", "--image", "./a.svg", "--caption", "a\n\nb"],
      ["insert-figure", file, "--at", "10", "--image", "./a.svg"],
      ["insert-figure", file, "--at", "1", "--alt", "missing image"],
    ]) {
      assert.equal(run(args).status, 1, args.join(" "));
      assert.equal(readFileSync(file, "utf8"), minimal, args.join(" "));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("check warns per missing relative Figure image and dry runs check the result beside the target file", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-missing-images-"));
  const file = path.join(dir, "document.md");
  const sources = ["./missing.png", "missing.png", "present.png", "./present.png",
    "한글%20.png", "100%.png", "한글.png", "absent%20.png",
    "https://example.org/image.png", "data:image/png;base64,AAAA", "//host/image.png",
    "/image.png", "C:/image.png", "C:\\image.png", "C:image.png", "\\\\host\\image.png",
    "../outside.png", "%2e%2e/outside.png", "./%2Foutside.png", "sub/../present.png", "assets"];
  const source = nativeSource(sources.map((source, index) =>
    `:::{figure} ${source}\n${index === 0 ? ":label: fig-missing\n" : ""}\nCaption\n:::\n`).join("\n"));
  try {
    for (const name of ["present.png", "한글%20.png", "100%.png", "한글.png"]) {
      writeFileSync(path.join(dir, name), "existence only; not decoded");
    }
    fs.mkdirSync(path.join(dir, "assets"));
    writeFileSync(file, source);
    const expected = [
      { path: [1], label: "fig-missing", source: "./missing.png" },
      { path: [2], label: "", source: "missing.png" },
      { path: [8], label: "", source: "absent%20.png" },
      { path: [21], label: "", source: "assets" },
    ];
    const text = run(["check", file]);
    assert.equal(text.status, 0, text.stderr);
    assert.equal(text.stderr, 'warning: Figure "fig-missing" (block 1) image "./missing.png" is not a file or could not be checked\n'
      + 'warning: Figure (block 2) image "missing.png" is not a file or could not be checked\n'
      + 'warning: Figure (block 8) image "absent%20.png" is not a file or could not be checked\n'
      + 'warning: Figure (block 21) image "assets" is not a file or could not be checked\n');
    const checked = run(["check", file, "--format", "json"]);
    assert.equal(checked.status, 0, checked.stderr);
    assert.equal(checked.stderr, "");
    const result = JSON.parse(checked.stdout);
    assert.equal(result.ok, true);
    assert.deepEqual(result.writeability, { writable: true });
    assert.deepEqual(result.readiness, { pendingFigures: [], missingImageFigures: expected });

    // A changed image exists only in the preview, and resolves beside the target, not cwd.
    const args = ["update-figure", file, "--path", "1", "--image", "present.png", "--dry-run"];
    const preview = run([...args, "--format", "json"]);
    assert.equal(preview.status, 0, preview.stderr);
    assert.deepEqual(JSON.parse(preview.stdout).readiness.missingImageFigures, expected.slice(1));
    assert.equal(run(args).stderr, text.stderr.split("\n").slice(1).join("\n"));
    assert.equal(readFileSync(file, "utf8"), source);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("check follows directory links, warning for the directory but accepting a linked regular file", t => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-image-links-"));
  const file = path.join(dir, "document.md");
  const assets = path.join(dir, "assets");
  try {
    fs.mkdirSync(assets);
    writeFileSync(path.join(assets, "present.png"), "file");
    try { fs.symlinkSync(assets, path.join(dir, "linked"), process.platform === "win32" ? "junction" : "dir"); }
    catch (error) {
      if (["EPERM", "EACCES"].includes((error as NodeJS.ErrnoException).code ?? "")) {
        return t.skip("directory symlinks/junctions need extra permission here");
      }
      throw error;
    }
    const source = nativeSource(":::{figure} linked\n:::\n\n:::{figure} linked/present.png\n:::\n");
    writeFileSync(file, source);
    const result = run(["check", file, "--format", "json"]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).readiness.missingImageFigures,
      [{ path: [1], label: "", source: "linked" }]);
    assert.equal(readFileSync(file, "utf8"), source);
  } finally { removeTestDirectory(dir); }
});

test("check warns honestly when an image stat fails without failing or writing", t => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-image-stat-"));
  const file = path.join(dir, "document.md");
  const source = nativeSource(":::{figure} present.png\n:::\n");
  try {
    writeFileSync(file, source);
    writeFileSync(path.join(dir, "present.png"), "file");
    const stat = t.mock.method(fs, "statSync", () => { throw Object.assign(new Error("denied"), { code: "EACCES" }); });
    try {
      const text = run(["check", file]);
      assert.equal(text.status, 0, text.stderr);
      assert.equal(text.stderr, 'warning: Figure (block 1) image "present.png" is not a file or could not be checked\n');
      const json = run(["check", file, "--format", "json"]);
      assert.equal(json.status, 0, json.stderr);
      const result = JSON.parse(json.stdout);
      assert.equal(result.ok, true);
      assert.deepEqual(result.writeability, { writable: true });
      assert.deepEqual(result.readiness.missingImageFigures, [{ path: [1], label: "", source: "present.png" }]);
      assert.equal(readFileSync(file, "utf8"), source);
    } finally { stat.mock.restore(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI insert-figure makes a pending Figure in one write; update-figure connects and removes its image", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-pending-figure-"));
  const file = path.join(dir, "document.md");
  writeFileSync(file, nativeSource("Intro\n\nThe controller structure is shown in [Figure](#fig-pfc-control).\n"));
  const pending = ":::{figure}\n:name: fig-pfc-control\n\nPFC Current Control Architecture\n:::\n";
  const document = (figure: string) => nativeSource(`Intro\n\n${figure}\nThe controller structure is shown in [Figure](#fig-pfc-control).\n`);
  try {
    const inserted = run(["insert-figure", file, "--at", "2", "--label", "fig-pfc-control", "--caption", "PFC Current Control Architecture"]);
    assert.equal(inserted.status, 0, inserted.stderr);
    assert.equal(readFileSync(file, "utf8"), document(pending));

    // Inspect tells a pending Figure from an image Figure; check warns but stays writable and exits 0.
    assert.match(run(["inspect", file]).stdout, /^2 figure figureEditable=true label="fig-pfc-control" image="" alt="" content=none numbers=figure:1$/m);
    const figure = JSON.parse(run(["inspect", file, "--format", "json"]).stdout).nodes.find((node: { type: string }) => node.type === "figure");
    assert.equal(figure.contentKind, "none");
    const checked = run(["check", file, "--format", "json"]);
    assert.equal(checked.status, 0, checked.stderr);
    const result = JSON.parse(checked.stdout);
    assert.deepEqual([result.ok, result.writeability, result.readiness], [true, { writable: true }, { pendingFigures: [{ path: [2], label: "fig-pfc-control" }], missingImageFigures: [] }]);
    const textCheck = run(["check", file]);
    assert.equal(textCheck.status, 0, textCheck.stderr);
    assert.match(textCheck.stdout, /writeability ok/);
    assert.match(textCheck.stderr, /^warning: Figure "fig-pfc-control" \(block 2\) has no content yet$/m);

    // A label alone is one command, and a rejected label leaves the file as it was.
    const before = readFileSync(file, "utf8");
    for (const args of [
      ["insert-figure", file, "--at", "1", "--label", "FIG-PFC-Control"],
      ["insert-figure", file, "--at", "1", "--label", " fig-a"],
    ]) {
      assert.equal(run(args).status, 1, args.join(" "));
      assert.equal(readFileSync(file, "utf8"), before, args.join(" "));
    }
    assert.equal(run(["insert-figure", file, "--at", "1", "--label", "fig-only"]).status, 0);
    assert.equal(readFileSync(file, "utf8"), nativeSource(`:::{figure}\n:name: fig-only\n:::\n\n${before.slice(nativeSource("").length)}`));
    writeFileSync(file, before);
    // With no image, caption or label it is an empty place, saved and reported like any pending Figure.
    assert.equal(run(["insert-figure", file, "--at", "1"]).status, 0);
    assert.equal(readFileSync(file, "utf8"), nativeSource(`:::{figure}\n:::\n\n${before.slice(nativeSource("").length)}`));
    const emptyCheck = run(["check", file]);
    assert.equal(emptyCheck.status, 0, emptyCheck.stderr);
    assert.match(emptyCheck.stderr, /^warning: Figure \(block 1\) has no content yet$/m);
    writeFileSync(file, before);

    // Connecting an image keeps the place, caption, label and the reference.
    writeFileSync(path.join(dir, "pfc-control.svg"), "image");
    assert.equal(run(["update-figure", file, "--path", "2", "--image", "./pfc-control.svg", "--alt", "PFC current control diagram"]).status, 0);
    const connected = document(":::{figure} ./pfc-control.svg\n:name: fig-pfc-control\n:alt: PFC current control diagram\n\nPFC Current Control Architecture\n:::\n");
    assert.equal(readFileSync(file, "utf8"), connected);
    assert.deepEqual(JSON.parse(run(["check", file, "--format", "json"]).stdout).readiness, { pendingFigures: [], missingImageFigures: [] });
    // Removing the image needs its alt text removed too; then it is the pending Figure again.
    const altKept = run(["update-figure", file, "--path", "2", "--image", ""]);
    assert.equal(altKept.status, 1);
    assert.match(altKept.stderr, /without an image cannot have alt text/);
    assert.equal(readFileSync(file, "utf8"), connected);
    assert.equal(run(["update-figure", file, "--path", "2", "--image", "", "--alt", ""]).status, 0);
    assert.equal(readFileSync(file, "utf8"), document(pending));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI update-label sets, changes and removes labels through Core and rejects duplicates without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-update-label-"));
  const file = path.join(dir, "technical-document.md");
  copyFileSync(technicalFixture, file);
  try {
    const blocks = getEditableDocument(parse(readFileSync(file, "utf8"))).blocks;
    const equation = blocks.find((block) => block.block === "equation")!.path.join(",");
    const figure = blocks.find((block) => block.block === "figure")!.path.join(",");
    const labels = () => getEditableDocument(parse(readFileSync(file, "utf8"))).blocks
      .flatMap((block) => block.block === "equation" || block.block === "figure" ? [block.label] : []);
    assert.equal(run(["update-label", file, "--path", equation, "--label", "eq-reference"]).status, 0);
    assert.equal(run(["update-label", file, "--path", figure, "--label", ""]).status, 0);
    assert.deepEqual(labels(), ["", "eq-reference"]);
    const saved = readFileSync(file, "utf8");
    assert.equal(serialize(parse(saved)), saved);
    assert.match(saved, /```\{math\}\n:label: eq-reference\n\ni\^/);
    // References are not renamed.
    assert.match(saved, /\{eq\}`eq-current`/);

    const before = readFileSync(file);
    const duplicate = run(["update-label", file, "--path", figure, "--label", "EQ-Reference"]);
    assert.notEqual(duplicate.status, 0);
    assert.match(duplicate.stderr, /already names another target/);
    assert.notEqual(run(["update-label", file, "--path", "1", "--label", "h"]).status, 0);
    assert.deepEqual(readFileSync(file), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI opt-in label rename shares Core, strict boolean options and atomic batch refusal", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-rename-label-"));
  const file = path.join(dir, "document.md");
  const operations = path.join(dir, "operations.json");
  const source = "\uFEFF" + nativeSource("```{math}\n:label: old\nx\n```\n\n{eq}`old` and [keep](#old).\n\n# Taken\n").replaceAll("\n", "\r\n");
  const original = Buffer.from(source);
  const args = ["update-label", file, "--path", "1", "--label", "new"];
  try {
    const help = run(["help", "update-label"]);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /--update-references <true\|false>/);
    assert.match(help.stdout, /"update-references": true or false/);
    for (const option of [[], ["--update-references", "false"], ["--update-references", "true"]]) {
      writeFileSync(file, original);
      const result = run([...args, ...option]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(readFileSync(file, "utf8"), serialize(updateLabel(parse(source), [1], "new",
        { updateReferences: option.at(-1) === "true" })));
    }
    for (const [option, reason] of [
      [["--update-references"], /missing --update-references/],
      [["--update-references", "yes"], /must be true or false/],
      [["--update-references", "true", "--update-references", "false"], /duplicate option/],
    ] as const) {
      writeFileSync(file, original);
      const result = run([...args, ...option]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, reason);
      assert.deepEqual(readFileSync(file), original);
    }
    writeFileSync(file, original);
    const refused = run(["update-label", file, "--path", "1", "--label", "taken", "--update-references", "true"]);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /already names another target/);
    assert.deepEqual(readFileSync(file), original);

    const step = (label: string, opt: boolean | string | number = true) =>
      ({ command: "update-label", path: 1, label, "update-references": opt });
    for (const opt of [true, false]) {
      writeFileSync(file, original);
      writeFileSync(operations, JSON.stringify([step("mid", opt), step("new", opt)]));
      const result = run(["apply-batch", file, "--operations", operations, "--format", "json"]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(JSON.parse(result.stdout).applied, 2);
      const mid = updateLabel(parse(source), [1], "mid", { updateReferences: opt });
      assert.equal(readFileSync(file, "utf8"), serialize(updateLabel(mid, [1], "new", { updateReferences: opt })));
    }
    for (const [steps, reason] of [
      [[step("mid"), step("taken")], /operation 2 \(update-label\).*already names another target/],
      [[step("new", "yes")], /must be true or false/],
      [[step("new", 1)], /must be true or false/],
    ] as const) {
      writeFileSync(file, original);
      writeFileSync(operations, JSON.stringify(steps));
      const result = run(["apply-batch", file, "--operations", operations]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, reason);
      assert.deepEqual(readFileSync(file), original);
    }
    assert.deepEqual(readdirSync(dir).sort(), ["document.md", "operations.json"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI update-figure changes Figure properties through Core and preserves the label", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-update-figure-"));
  const file = path.join(dir, "technical-document.md");
  copyFileSync(technicalFixture, file);
  try {
    const figurePath = getEditableDocument(parse(readFileSync(file, "utf8"))).blocks
      .find((block) => block.block === "figure")!.path.join(",");
    const result = run(["update-figure", file, "--path", figurePath, "--image", "./diagram-v2.svg", "--alt", "New alt", "--caption", "New caption."]);
    assert.equal(result.status, 0, result.stderr);
    const saved = readFileSync(file, "utf8");
    assert.equal(serialize(parse(saved)), saved);
    const figure = getEditableDocument(parse(saved)).blocks.find((block) => block.block === "figure");
    assert.equal(figure?.block, "figure");
    if (figure?.block !== "figure") return;
    assert.deepEqual(
      [figure.label, figure.imageUrl, figure.imageAlt, figure.caption.text],
      ["fig-control", "./diagram-v2.svg", "New alt", "New caption."],
    );
    assert.equal(saved.includes("See [Figure](#fig-control)"), true);

    assert.equal(run(["update-figure", file, "--path", figurePath, "--caption", "Only caption."]).status, 0);
    const partial = getEditableDocument(parse(readFileSync(file, "utf8"))).blocks.find((block) => block.block === "figure");
    assert.equal(partial?.block === "figure" && partial.imageUrl, "./diagram-v2.svg");
    assert.equal(partial?.block === "figure" && partial.caption.text, "Only caption.");

    const caption = [{ kind: "strong", children: [{ kind: "text", text: "Rich caption" }] }];
    const rich = run(["update-figure", file, "--path", figurePath, "--caption-content", JSON.stringify(caption)]);
    assert.equal(rich.status, 0, rich.stderr);
    const richFigure = getEditableDocument(parse(readFileSync(file, "utf8"))).blocks.find(block => block.block === "figure");
    assert.deepEqual(richFigure?.block === "figure" && richFigure.caption.content, caption);
    assert.equal(richFigure?.block === "figure" && richFigure.label, "fig-control");
    assert.equal(run(["update-figure", file, "--path", figurePath, "--alt", "New alt"]).status, 0);
    assert.match(readFileSync(file, "utf8"), /\*\*Rich caption\*\*/);

    const before = readFileSync(file);
    for (const args of [
      ["update-figure", file, "--path", "1", "--caption", "not a figure"],
      ["update-figure", file, "--path", "100", "--caption", "out of range"],
      ["update-figure", file, "--path", figurePath],
      ["update-figure", file, "--path", figurePath, "--image", ""],
      ["update-figure", file, "--path", figurePath, "--alt", "line\nbreak"],
      ["update-figure", file, "--path", figurePath, "--caption", "a\n\nb"],
      ["update-figure", file, "--path", figurePath, "--caption", "text", "--caption-content", "[]"],
      ["update-figure", file, "--path", figurePath, "--caption-content", "{}"],
      ["update-figure", file, "--path", figurePath, "--caption-content", "[{\"kind\":\"unknown\"}]"],
      ["update-figure", file, "--path", figurePath, "--label", "fig-other"],
    ]) {
      assert.equal(run(args).status, 1, args.join(" "));
      assert.deepEqual(readFileSync(file), before, args.join(" "));
    }
    assert.match(run(["help", "update-figure"]).stdout, /label is preserved/);
    assert.match(run(["inspect", file]).stdout, / figure figureEditable=true label="fig-control" image="\.\/diagram-v2\.svg" alt="New alt"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("unknown command exits 2", () => {
  const result = runProcess(["no-such-command"]);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /unknown command: no-such-command/);
  assert.equal(runProcess(["help", "no-such-command"]).status, 2);
});

test("inspect prints Core editable targets", () => {
  const source = readFileSync(technicalFixture, "utf8");
  const before = source;
  const result = run(["inspect", technicalFixture]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(technicalFixture, "utf8"), before);
  const editable = getEditableDocument(parse(source));
  const lines = result.stdout.trimEnd().split("\n");

  for (const block of editable.blocks) {
    const path = block.path.join(",");
    const line = lines.find((item) => item === `${path} ${block.block}` || item.startsWith(`${path} ${block.block} `));
    assert.ok(line, `${path} ${block.block}`);
    if (block.block === "heading") {
      assert.equal(line?.includes(`level=${block.level}`), true);
      assert.equal(line?.includes(`textEditable=${block.editable}`), true);
      assert.equal(line?.includes(`text=${JSON.stringify(block.text)}`), true);
    }
    if (block.block === "paragraph") {
      assert.equal(line?.includes(`inlineEditable=${block.editable}`), true);
      assert.equal(line?.includes(`text=${JSON.stringify(block.text)}`), true);
    }
    if (block.block === "admonition") {
      assert.equal(line?.includes(`variant=${JSON.stringify(block.variant)}`), true);
      assert.equal(line?.includes("readonly="), false);
    }
    if (block.block === "figure") {
      assert.equal(line?.includes(`label=${JSON.stringify(block.label)}`), true);
      assert.equal(line?.includes("readonly="), false);
      const caption = lines.find((item) => item.startsWith(`  ${block.caption.path.join(",")} caption `));
      assert.ok(caption);
      assert.equal(caption?.includes(`textEditable=${block.caption.editable}`), true);
      assert.equal(caption?.includes(`text=${JSON.stringify(block.caption.text)}`), true);
    }
    if (block.block === "equation") {
      assert.equal(line?.includes(`label=${JSON.stringify(block.label)}`), true);
      assert.equal(line?.includes(`latex=${JSON.stringify(block.latex)}`), true);
      assert.equal(line?.includes("readonly="), false);
    }
    if (block.block === "table") {
      assert.equal(line?.includes("readonly="), false);
      for (const row of block.rows) {
        for (const cell of row.cells) {
          const cellLine = lines.find((item) => item.startsWith(`  ${cell.path.join(",")} cell `));
          assert.ok(cellLine, cell.path.join(","));
          assert.equal(cellLine?.includes(`header=${cell.header}`), true);
          assert.equal(cellLine?.includes(`textEditable=${cell.editable}`), true);
          assert.equal(cellLine?.includes(`text=${JSON.stringify(cell.text)}`), true);
        }
      }
    }
  }
  assert.equal(result.stdout.includes("readonly="), false);

  const listDocument = getEditableDocument(parse(readFileSync(fixture, "utf8")));
  const list = listDocument.blocks.find((block) => block.block === "list");
  assert.equal(list?.block, "list");
  if (list?.block === "list") {
    const listed = run(["inspect", fixture]);
    assert.equal(listed.status, 0, listed.stderr);
    assert.equal(
      listed.stdout.includes(`${list.path.join(",")} list\n  - text="DC-link voltage controller"\n  - text="AC current controller"\n  - text="PLL"\n`),
      true,
    );
  }

  const quoteDir = mkdtempSync(path.join(tmpdir(), "litzio-inspect-"));
  const quoteFile = path.join(quoteDir, "quoted.md");
  try {
    writeFileSync(quoteFile, nativeSource('Paragraph "quoted" text and a \\\\ slash.\n'));
    const quoted = run(["inspect", quoteFile]);
    assert.equal(quoted.status, 0, quoted.stderr);
    const quotedDocument = getEditableDocument(parse(readFileSync(quoteFile, "utf8")));
    const quotedParagraph = quotedDocument.blocks[0];
    assert.equal(quotedParagraph?.block, "paragraph");
    if (quotedParagraph?.block === "paragraph") {
      assert.equal(
        quoted.stdout,
        `status: absent\ntitle: absent\nendnoteNumbering: automatic\n1 paragraph inlineEditable=${quotedParagraph.editable} text=${JSON.stringify(quotedParagraph.text)}\nnumbering: automatic\n` +
        "Characters (with spaces): 38\nCharacters (without spaces): 32\n",
      );
      assert.equal(quoted.stdout.includes("\n\n"), false);
    }
  } finally {
    rmSync(quoteDir, { recursive: true, force: true });
  }


});

test("inspect and check expose stable machine-readable Core results", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-machine-contract-"));
  const file = path.join(dir, "technical-document.md");
  copyFileSync(technicalFixture, file);
  writeFileSync(path.join(dir, "diagram.svg"), "image");
  const before = readFileSync(file);

  try {
    const textInspect = run(["inspect", file]);
    const explicitTextInspect = run(["inspect", file, "--format", "text"]);
    assert.equal(textInspect.status, 0, textInspect.stderr);
    assert.equal(explicitTextInspect.status, 0, explicitTextInspect.stderr);
    assert.equal(explicitTextInspect.stdout, textInspect.stdout);

    const inspected = run(["inspect", file, "--format", "json"]);
    assert.equal(inspected.status, 0, inspected.stderr);
    const inspectResult = JSON.parse(inspected.stdout) as {
      ok: boolean;
      command: string;
      revision: string;
      nodes: Array<{ path: number[]; type: string; level?: number; editable?: boolean; text?: string }>;
    };
    assert.equal(inspectResult.ok, true);
    assert.equal(inspectResult.command, "inspect");
    assert.equal(inspectResult.revision, textRevision(before.toString("utf8")));
    assert.ok(inspectResult.nodes.length > 0);
    const heading = inspectResult.nodes.find((node) => node.type === "heading");
    assert.ok(heading);
    assert.equal(heading.level, 1);
    assert.equal(typeof heading.editable, "boolean");
    assert.equal(typeof heading.text, "string");
    const paragraph = inspectResult.nodes.find((node) => node.type === "paragraph");
    assert.ok(paragraph);
    assert.ok(Array.isArray(paragraph.path));
    assert.equal(typeof paragraph.editable, "boolean");
    assert.equal(typeof paragraph.text, "string");
    // Computed target numbers, as MyST numbers them; they are never written.
    const numbered = inspectResult.nodes.flatMap((node) => "numbers" in node ? [[node.type, node.numbers]] : []);
    assert.deepEqual(numbered, [["figure", { figure: 1 }], ["equation", { equation: 1 }], ["table", { table: 1 }]]);
    assert.match(textInspect.stdout, /^7 figure .* numbers=figure:1$/m);

    const checked = run(["check", file, "--format", "json"]);
    assert.equal(checked.status, 0, checked.stderr);
    assert.deepEqual(JSON.parse(checked.stdout), {
      ok: true,
      command: "check",
      validation: { valid: true },
      writeability: { writable: true },
      references: { unresolved: [] },
      numbering: numberingReport(getEditableDocument(parse(before.toString("utf8"))).blocks),
      readiness: { pendingFigures: [], missingImageFigures: [] },
      endnotes: { inPlace: true },
      citations: { bibliography: [], citations: [], readiness: { status: "evaluated", complete: true, diagnostics: [] }, references: [], entries: [] },
    });
    const textCheck = run(["check", file]);
    const explicitTextCheck = run(["check", file, "--format", "text"]);
    assert.equal(textCheck.status, 0, textCheck.stderr);
    assert.equal(explicitTextCheck.status, 0, explicitTextCheck.stderr);
    assert.equal(explicitTextCheck.stdout, textCheck.stdout);
    assert.deepEqual(readFileSync(file), before);

    // The preload changes the disk after the first read: nodes and revision still
    // describe that single original read, never a later version of the file.
    const external = nativeSource("## Edited elsewhere\n");
    const snapshot = runProcess(["inspect", file, "--format", "json"],
      ["--import", pathToFileURL(path.join(cliRoot, "test", "replace-after-read.ts")).href], {
        ...process.env, LITZIO_TEST_REPLACE_AFTER_READ: file,
        LITZIO_TEST_REPLACEMENT: Buffer.from(external).toString("base64"),
      });
    assert.equal(snapshot.status, 0, snapshot.stderr);
    assert.deepEqual(JSON.parse(snapshot.stdout), inspectResult);
    assert.equal(readFileSync(file, "utf8"), external);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI rejects unknown, duplicate, and unnecessary arguments without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-strict-options-"));
  const file = path.join(dir, "document.md");
  copyFileSync(fixture, file);
  const before = readFileSync(file);

  try {
    for (const args of [
      ["inspect", file, "--json"],
      ["check", file, "--unknown"],
      ["inspect", file, "--format", "yaml"],
      ["check", file, "--format", "json", "--format", "text"],
      ["check", file, "extra"],
      ["create", file, "--if-revision", textRevision(before.toString("utf8"))],
      ["inspect", file, "--if-revision", textRevision(before.toString("utf8"))],
      ["check", file, "--if-revision", textRevision(before.toString("utf8"))],
      ["format", file, "--if-revision"],
      ["format", file, "--if-revision", "a".repeat(64), "--if-revision", "b".repeat(64)],
    ]) {
      const result = run(args);
      assert.notEqual(result.status, 0, args.join(" "));
      assert.deepEqual(readFileSync(file), before, args.join(" "));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI rejects empty NodePath segments in single and batch writes while accepting spaced nested paths", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-node-path-"));
  const file = path.join(dir, "table.md");
  const operations = path.join(dir, "operations.json");
  const original = Buffer.from(nativeSource("| A | B |\n| --- | --- |\n| C | D |\n"));
  writeFileSync(file, original);
  try {
    for (const locator of ["1,,0", "1, ,0", ",1,0", "1,0,", "", " "]) {
      const single = run(["update-table-cell", file, "--path", locator, "--text", "Changed"]);
      assert.equal(single.status, 1, locator);
      assert.match(single.stderr, /--path must be comma-separated non-negative integers.*\[2,0,1\].*"2,0,1"/);
      assert.deepEqual(readFileSync(file), original, locator);

      writeFileSync(operations, JSON.stringify([
        { command: "update-table-cell", path: "1,0,0", text: "Earlier change" },
        { command: "update-table-cell", path: locator, text: "Changed" },
      ]));
      const batch = run(["apply-batch", file, "--operations", operations]);
      assert.equal(batch.status, 1, locator);
      assert.match(batch.stderr, /operation 2 \(update-table-cell\): --path must be comma-separated non-negative integers.*\[2,0,1\].*"2,0,1".*; nothing was written/);
      assert.deepEqual(readFileSync(file), original, locator);
    }

    writeFileSync(operations, JSON.stringify([{ command: "update-table-cell", path: [1, 0, 0], text: "Changed" }]));
    const arrayPath = run(["apply-batch", file, "--operations", operations]);
    assert.equal(arrayPath.status, 1);
    assert.match(arrayPath.stderr, /operation 1 \(update-table-cell\): .*\[2,0,1\].*"2,0,1".*; nothing was written/);
    assert.deepEqual(readFileSync(file), original);

    const single = run(["update-table-cell", file, "--path", " 1 , 0 , 0 ", "--text", "Single"]);
    assert.equal(single.status, 0, single.stderr);
    writeFileSync(operations, JSON.stringify([
      { command: "update-table-cell", path: " 1 , 1 , 0 ", text: "Batch" },
    ]));
    const batch = run(["apply-batch", file, "--operations", operations]);
    assert.equal(batch.status, 0, batch.stderr);
    const table = getEditableDocument(parse(readFileSync(file, "utf8"))).blocks[0];
    assert.equal(table.block, "table");
    if (table.block === "table") {
      assert.deepEqual(table.rows.map(row => row.cells.map(cell => cell.text)), [["Single", "B"], ["Batch", "D"]]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI batch groups plain table edits while retaining the first refused command number", () => {
  const file = path.join(fixtures, "table-batch.md");
  const operations = path.join(fixtures, "table-batch.json");
  const source = nativeSource("| Header |\n| --- |\n| Middle |\n| Last |\n");
  writeFileSync(file, source);
  const edits = [
    { path: [1, 0, 0], text: "First" },
    { path: [1, 1, 0], text: "Second" },
    { path: [1, 2, 0], text: "Third" },
  ];
  const command = (items: typeof edits) => {
    writeFileSync(operations, JSON.stringify(items.map(edit => ({
      command: "update-table-cell", path: edit.path.join(","), text: edit.text,
    }))));
    return run(["apply-batch", file, "--operations", operations]);
  };
  const refusal = command([edits[0], { ...edits[1], text: "invalid\0text" }, edits[2], edits[1]]);
  assert.equal(refusal.status, 1);
  assert.match(refusal.stderr, /operation 2 \(update-table-cell\): A NUL character would be replaced.*nothing was written/);
  assert.deepEqual(readFileSync(file), Buffer.from(source));
  const accepted = command(edits);
  assert.equal(accepted.status, 0, accepted.stderr);
  const sequential = edits.reduce((doc, edit) => updateTableCell(doc, edit.path, edit.text), parse(source));
  assert.deepEqual(readFileSync(file), Buffer.from(serialize(sequential)));
});

test("CLI accepts an inspect revision and only reports normalization for noncanonical input", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-revision-"));
  const file = path.join(dir, "document.md");
  const original = "\uFEFF" + nativeSource("## Target\r\n\r\nBody.\r\n");
  writeFileSync(file, original);
  try {
    const inspected = run(["inspect", file, "--format", "json"]);
    assert.equal(inspected.status, 0, inspected.stderr);
    const snapshot = JSON.parse(inspected.stdout);
    assert.equal(snapshot.revision, textRevision(original));
    assert.notEqual(snapshot.revision, textRevision(serialize(parse(original))));
    const heading = snapshot.nodes.find((node: { type: string }) => node.type === "heading");
    assert.ok(heading);
    const updated = run(["update-heading", file, "--path", heading.path.join(","), "--text", "Changed",
      "--if-revision", snapshot.revision]);
    assert.equal(updated.status, 0, updated.stderr);
    assert.equal(updated.stdout, "Normalized Markdown lines: 4\n");
    assert.equal(readFileSync(file, "utf8"), nativeSource("## Changed\n\nBody.\n"));

    // Refresh the revision for the next write, even when the path stayed the same.
    const refreshed = run(["inspect", file, "--format", "json"]);
    assert.equal(refreshed.status, 0, refreshed.stderr);
    assert.notEqual(JSON.parse(refreshed.stdout).revision, snapshot.revision);
    const formatted = run(["format", file, "--if-revision", JSON.parse(refreshed.stdout).revision]);
    assert.equal(formatted.status, 0, formatted.stderr);
    assert.equal(formatted.stdout, "");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI refuses a stale inspect revision when structural edits retarget a valid path", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-stale-path-"));
  const file = path.join(dir, "document.md");
  const original = nativeSource("## Before\n\n## Target\n\n## After\n");
  try {
    for (const args of [
      ["insert-heading", file, "--at", "1", "--level", "2", "--text", "Inserted"],
      ["remove-block", file, "--at", "1"],
      ["move-block", file, "--from", "3", "--to", "1"],
    ]) {
      writeFileSync(file, original);
      const inspected = run(["inspect", file, "--format", "json"]);
      assert.equal(inspected.status, 0, inspected.stderr);
      const snapshot = JSON.parse(inspected.stdout);
      const target = snapshot.nodes.find((node: { text?: string }) => node.text === "Target");
      assert.ok(target);
      const external = run(args);
      assert.equal(external.status, 0, external.stderr);
      const before = readFileSync(file);
      const retargeted = getEditableDocument(parse(before.toString("utf8"))).blocks
        .find(block => block.path.join(",") === target.path.join(","));
      assert.equal(retargeted?.block, "heading");
      assert.ok(retargeted && "text" in retargeted && retargeted.text !== target.text);
      const failed = run(["update-heading", file, "--path", target.path.join(","), "--text", "Wrong target",
        "--if-revision", snapshot.revision]);
      assert.equal(failed.status, 1, failed.stderr);
      assert.equal(failed.stderr, "revision mismatch; run inspect again; nothing was written\n");
      assert.equal(failed.stdout, "");
      assert.deepEqual(readFileSync(file), before);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI rejects malformed revision arguments without changing file bytes", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-invalid-revision-"));
  const file = path.join(dir, "document.md");
  writeFileSync(file, nativeSource("## Target\r\n"));
  const before = readFileSync(file);
  try {
    for (const revision of ["", "a".repeat(63), "a".repeat(65), "A".repeat(64), "g".repeat(64), "a".repeat(64) + "\n"]) {
      const failed = run(["format", file, "--if-revision", revision]);
      assert.equal(failed.status, 1, failed.stderr);
      assert.equal(failed.stderr, "--if-revision must be 64 lowercase hexadecimal characters\n");
      assert.deepEqual(readFileSync(file), before);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI updates Equation LaTeX through Core without partial writes", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-equation-"));
  const file = path.join(dir, "technical-document.md");
  copyFileSync(technicalFixture, file);
  try {
    const original = readFileSync(file, "utf8");
    const equation = getEditableDocument(parse(original)).blocks.find((block) => block.block === "equation");
    assert.equal(equation?.block, "equation");
    if (equation?.block !== "equation") return;
    const next = "i^{\\ast} = \\frac{P^{\\ast}}{V_{\\mathrm{rms}}} + 1";
    const result = run(["update-equation-latex", file, "--path", equation.path.join(","), "--from", equation.latex, "--to", next]);
    assert.equal(result.status, 0, result.stderr);
    const saved = readFileSync(file, "utf8");
    assert.equal(saved.includes(next), true);
    assert.equal(serialize(parse(saved)), saved);
    const beforeFailure = readFileSync(file);
    const failed = run(["update-equation-latex", file, "--path", equation.path.join(","), "--from", "stale", "--to", "bad"]);
    assert.equal(failed.status, 1);
    assert.deepEqual(readFileSync(file), beforeFailure);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("inspect does not call an admonition readonly when update-node-text can change it", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-admonition-"));
  const file = path.join(dir, "technical-document.md");
  copyFileSync(technicalFixture, file);
  try {
    const admonition = getEditableDocument(parse(readFileSync(file, "utf8"))).blocks.find(
      (block) => block.block === "admonition",
    );
    assert.equal(admonition?.block, "admonition");
    if (admonition?.block !== "admonition") return;
    const inspected = run(["inspect", file]);
    assert.equal(inspected.status, 0, inspected.stderr);
    const line = inspected.stdout.split("\n").find((item) => item.startsWith(`${admonition.path.join(",")} admonition `));
    assert.ok(line);
    assert.equal(line?.includes("readonly="), false);
    const next = "Calibrated before operation.";
    const updated = run([
      "update-node-text",
      file,
      "--path",
      admonition.path.join(","),
      "--from",
      admonition.text,
      "--to",
      next,
    ]);
    assert.equal(updated.status, 0, updated.stderr);
    const checked = run(["check", file]);
    assert.equal(checked.status, 0, checked.stderr);
    const saved = readFileSync(file, "utf8");
    assert.equal(saved.includes(next), true);
    assert.equal(saved.includes(admonition.text), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI source does not interpret MyST AST", () => {
  const source = readFileSync(path.join(cliRoot, "src", "cli.ts"), "utf8");
  assert.equal(source.includes("getEditableDocument"), true);
  assert.equal(/from\s+["']myst-/.test(source), false);
  assert.equal(source.includes("document.children"), false);
  assert.equal(source.includes("GenericNode"), false);
});

function corePipeline(source: string): string {
  let document = replaceText(parse(source), FROM, TO);
  document = insertParagraph(document, 2, INSERTED);
  document = moveBlock(document, 4, 2);
  document = removeBlock(document, 5);
  validateStructure(document);
  return serialize(document);
}

test("insert-target and update-label label a section that {ref} references name", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-target-"));
  const file = path.join(dir, "document.md");
  const original = nativeSource("# Title\n\n## Intro\n\nSee {ref}`intro`.\n");
  writeFileSync(file, original);
  try {
    for (const args of [["insert-target", file, "--at", "2", "--label", "개요"], ["update-label", file, "--path", "3", "--label", "intro"]]) {
      assert.notEqual(run(args).status, 0, args.join(" "));
      assert.equal(readFileSync(file, "utf8"), original);
    }
    assert.equal(run(["insert-target", file, "--at", "2", "--label", "sec-intro"]).status, 0);
    assert.equal(run(["update-label", file, "--path", "2", "--label", "intro"]).status, 0);
    assert.equal(readFileSync(file, "utf8"), nativeSource("# Title\n\n(intro)=\n\n## Intro\n\nSee {ref}`intro`.\n"));
    const nodes = JSON.parse(run(["inspect", file, "--format", "json"]).stdout).nodes;
    assert.deepEqual(nodes[1], { path: [2], type: "target", label: "intro" });
    assert.equal(nodes[3].editable, true);
    const checked = run(["check", file]);
    assert.equal(checked.status, 0, checked.stderr);
    assert.equal(checked.stderr, "");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// Tests in this file run serially; capture only during the synchronous invocation.
// ADR-0024: a complex grid goes in with --grid, comes out of inspect as the same grid, takes cell
// blocks at a start-column path, and refuses rectangular commands without writing.
test("CLI writes, inspects and edits a complex table grid and refuses row commands without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-complex-table-"));
  const file = path.join(dir, "table.md");
  writeFileSync(file, nativeSource("Intro.\n"));
  const paragraph = (text: string) => ({ kind: "paragraph", content: [{ kind: "text", text }] });
  try {
    const grid = { headerRows: 1, rows: [
      { cells: [{ colspan: 2, blocks: [paragraph("Range")] }] },
      { cells: [{ rowspan: 2, blocks: [paragraph("Output"), paragraph("rated")] }, { blocks: [paragraph("230 V")] }] },
      { cells: [{ column: 1, blocks: [{ kind: "list", list: { ordered: false, items: [{ content: [{ kind: "text", text: "Peak" }] }] } }] }] },
    ] };
    const inserted = run(["insert-table", file, "--at", "end", "--grid", JSON.stringify(grid), "--caption", "Limits"]);
    assert.equal(inserted.status, 0, inserted.stderr);
    assert.match(readFileSync(file, "utf8"), /\n<th colspan="2"><p>Range<\/p><\/th>\n[\s\S]*\n<td rowspan="2"><p>Output<\/p><p>rated<\/p><\/td>\n/);
    const inspected = JSON.parse(run(["inspect", file, "--format", "json"]).stdout);
    const table = inspected.nodes.find((node: { type: string }) => node.type === "table");
    assert.deepEqual([table.grid, table.headerRows], ["complex", 1]);
    const cells = inspected.nodes.filter((node: { type: string }) => node.type === "cell");
    assert.deepEqual(cells.map((cell: { path: number[]; rowspan: number; colspan: number }) => [cell.path.join(","), cell.rowspan, cell.colspan]),
      [["2,0,0", 1, 2], ["2,1,0", 2, 1], ["2,1,1", 1, 1], ["2,2,1", 1, 1]]);
    assert.match(run(["inspect", file]).stdout, /\n2 table grid=complex headerRows=1 numbers=table:1\n {2}2,0,0 cell header=true rowspan=1 colspan=2 /);

    const edited = run(["update-table-cell", file, "--path", "2,2,1", "--blocks", JSON.stringify([paragraph("Peak"), paragraph("Mean")])]);
    assert.equal(edited.status, 0, edited.stderr);
    assert.match(readFileSync(file, "utf8"), /\n<td><p>Peak<\/p><p>Mean<\/p><\/td>\n/);
    const before = readFileSync(file);
    for (const args of [["update-table-cell", file, "--path", "2,2,0", "--text", "x"], ["update-table-cell", file, "--path", "2,1,0", "--text", "x"],
      ["insert-table-row", file, "--path", "2", "--at", "1"], ["update-table-alignment", file, "--path", "2", "--column", "0", "--align", "right"]]) {
      const refused = run(args);
      assert.equal(refused.status, 1, args.join(" "));
      assert.match(refused.stderr, /not where a cell starts|replace its blocks|merged cells, header rows or cell blocks/, args.join(" "));
      assert.deepEqual(readFileSync(file), before, args.join(" "));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function run(args: string[]) {
  const stdoutWrite = process.stdout.write;
  const stderrWrite = process.stderr.write;
  let stdout = "";
  let stderr = "";
  try {
    process.stdout.write = (chunk) => { stdout += chunk; return true; };
    process.stderr.write = (chunk) => { stderr += chunk; return true; };
    const status = runCli(args);
    return { status, stdout, stderr };
  } finally {
    process.stdout.write = stdoutWrite;
    process.stderr.write = stderrWrite;
  }
}

// Keep process exit delivery, daemon run, and Node preload/env isolation on the executable path.
function runProcess(args: string[], nodeArgs: string[] = [], env?: NodeJS.ProcessEnv, input?: string | Buffer) {
  const tsxCli = fileURLToPath(import.meta.resolve("tsx/cli"));
  const cli = path.join(cliRoot, "src", "cli.ts");
  return spawnSync(process.execPath, [tsxCli, ...nodeArgs, cli, ...args], {
    encoding: "utf8",
    env,
    input,
  });
}

test("CLI create --input uses shared authoring and image publication without overwriting existing files", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-authoring-"));
  try {
    const file = path.join(dir, "output", "nested", "report.md"), input = path.join(dir, "input.json");
    writeFileSync(input, JSON.stringify({ authoring: { inputs: [{ key: "source", blocks: [
      { kind: "figure", imageAsset: "picture", imageAlt: "Picture", caption: "Caption", enumerator: "A.3" },
      { kind: "table", rows: [["Heading"], ["Value"]], enumerated: false }, { kind: "equation", latex: "x^2", enumerator: "4-2" },
    ] }] }, images: [{ key: "picture", mime: "image/png", base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=" }] }));
    const created = runProcess(["create", file, "--input", input, "--format", "json"]);
    assert.equal(created.status, 0, created.stderr);
    const receipt = JSON.parse(created.stdout);
    const saved = readFileSync(file, "utf8");
    assert.equal(saved, receipt.source);
    assert.match(saved, /\.\/assets\/picture\.png/);
    for (const enumerator of ["A.3", "4-2"]) assert.ok(saved.includes(`:enumerator: ${enumerator}`));
    assert.match(saved, /:enumerated: false/);
    assert.equal(receipt.inputs[0].targets.length, 3);
    const again = runProcess(["create", file, "--input", input]);
    assert.equal(again.status, 1); assert.match(again.stderr, /already exists/);
    assert.equal(readFileSync(file, "utf8"), saved);
    assert.equal(readdirSync(path.join(path.dirname(file), "assets")).length, 1);
    const untouched = path.join(dir, "untouched.md");
    const synchronous = run(["create", untouched, "--input", input]);
    assert.equal(synchronous.status, 1); assert.equal(fs.existsSync(untouched), false);
    writeFileSync(input, Buffer.from([0x7b, 0xff, 0x7d]));
    const invalidUtf8 = runProcess(["create", untouched, "--input", input]);
    assert.equal(invalidUtf8.status, 1); assert.equal(fs.existsSync(untouched), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI format keeps semantic references distinct from fragment links", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-references-"));
  const file = path.join(dir, "technical-document.md");
  const unsupported = path.join(dir, "term.md");
  copyFileSync(technicalFixture, file);
  writeFileSync(unsupported, nativeSource("See {term}`glossary`.\n"));
  try {
    for (let i = 0; i < 2; i++) assert.equal(run(["format", file]).status, 0);
    const saved = readFileSync(file, "utf8");
    // CLI writes exactly Core's canonical form: the {eq} role stays a role and the
    // `[](#...)` fragment links stay links (Core's regression pins their semantics).
    assert.equal(saved, serialize(parse(readFileSync(technicalFixture, "utf8"))));
    assert.match(saved, /^See \[Figure\]\(#fig-control\) and \{eq\}`eq-current`\.$/m);
    assert.match(saved, /^The rated current follows from \[Equation\]\(#eq-current\)\.$/m);

    const failed = run(["format", unsupported]);
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /Unsupported native content/);
    assert.equal(readFileSync(unsupported, "utf8"), nativeSource("See {term}`glossary`.\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI updates Markdown table cells through Core and rejects unsupported text", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-table-"));
  const file = path.join(dir, "technical-document.md");
  copyFileSync(technicalFixture, file);
  try {
    for (const [cell, text] of [["13,0,0", "Port name"], ["13,1,1", "AC-side"], ["13,2,1", ""]]) {
      const result = run(["update-table-cell", file, "--path", cell, "--text", text]);
      assert.equal(result.status, 0, result.stderr);
    }
    const bold = [{ kind: "strong", children: [{ kind: "text", text: "P" }] }];
    const formatted = run(["update-table-cell", file, "--path", "13,2,0", "--content", JSON.stringify(bold)]);
    assert.equal(formatted.status, 0, formatted.stderr);
    const saved = readFileSync(file, "utf8");
    assert.match(saved, /\| Port name \| Type \|\n\| --- \| --- \|\n\| U \| AC-side \|\n\| \*\*P\*\* \| \|\n$/);
    assert.equal(serialize(parse(saved)), saved);
    const table = getEditableDocument(parse(saved)).blocks[12];
    assert.equal(table?.block, "table");
    if (table?.block === "table") {
      assert.deepEqual(table.rows.map((row) => row.cells.map((item) => item.text)), [["Port name", "Type"], ["U", "AC-side"], ["P", ""]]);
      assert.deepEqual(table.rows[2].cells[0].content, bold);
    }
    for (const args of [
      ["--path", "13,1,1", "--text", " padded"],
      ["--path", "13,1,1", "--text", "x", "--content", JSON.stringify(bold)],
      ["--path", "3,0,0", "--text", "x"],
      ["--path", "13,1", "--text", "x"],
    ]) {
      const result = run(["update-table-cell", file, ...args]);
      assert.equal(result.status, 1, args.join(" "));
      assert.equal(readFileSync(file, "utf8"), saved, args.join(" "));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI inserts and updates lists through Core and rejects invalid lists without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-list-"));
  const file = path.join(dir, "doc.md");
  writeFileSync(file, nativeSource("# Steps\n"));
  const text = (value: string) => [{ kind: "text", text: value }];
  try {
    const inserted = {
      ordered: false,
      items: [
        { content: [{ kind: "strong", children: text("Check") }, { kind: "text", text: " wiring" }], list: { ordered: true, start: 1, style: "lower-roman", delimiter: ")", items: [{ content: text("Input") }] } },
        { content: text("Power on") },
      ],
    };
    const insert = run(["insert-list", file, "--at", "2", "--list", JSON.stringify(inserted)]);
    assert.equal(insert.status, 0, insert.stderr);
    const inspected = run(["inspect", file, "--format", "json"]);
    assert.equal(inspected.status, 0, inspected.stderr);
    const node = (JSON.parse(inspected.stdout) as { nodes: Array<Record<string, unknown>> }).nodes[1];
    assert.deepEqual(node, { path: [2], type: "list", ...inserted, loose: true });

    // The inspected shape is the update input.
    const updated = { ordered: true, start: 3, style: "lower-alpha", delimiter: ")", loose: node.loose, items: node.items };
    const update = run(["update-list", file, "--path", "2", "--list", JSON.stringify(updated)]);
    assert.equal(update.status, 0, update.stderr);
    const saved = readFileSync(file, "utf8");
    assert.equal(saved, nativeSource("# Steps\n\n{style=lower-alpha}\n3) **Check** wiring\n\n   {style=lower-roman}\n   1) Input\n4) Power on\n"));
    const after = run(["inspect", file, "--format", "json"]);
    assert.deepEqual(JSON.parse(after.stdout).nodes[1], { path: [2], type: "list", ...updated });
    assert.match(run(["inspect", file]).stdout, /style=lower-alpha delimiter="\)"/);
    assert.match(run(["inspect", file]).stdout, /style=lower-roman/);
    assert.equal(serialize(parse(saved)), saved);

    const valid = JSON.stringify({ ordered: false, items: [{ content: text("x") }] });
    for (const [args, target] of [
      [["update-list", file, "--path", "1", "--list", valid], file],
      [["insert-list", file, "--at", "2", "--list", "{"], file],
      [["insert-list", file, "--at", "2", "--list", JSON.stringify({ ordered: false, items: [] })], file],
    ] as const) {
      const before = readFileSync(target, "utf8");
      const result = run([...args]);
      assert.equal(result.status, 1, args.join(" "));
      assert.equal(readFileSync(target, "utf8"), before, args.join(" "));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI inserts a checklist, checks one item and rejects invalid checks without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-checklist-"));
  const file = path.join(dir, "doc.md");
  writeFileSync(file, nativeSource("# Steps\n\n- plain\n"));
  const text = (value: string) => [{ kind: "text", text: value }];
  try {
    const checklist = { ordered: false, checklist: true, items: [
      { content: text("Wire"), list: { ordered: false, checklist: true, items: [{ content: text("Input") }] } },
      { content: text("Power on"), checked: true },
    ] };
    const insert = run(["insert-list", file, "--at", "2", "--list", JSON.stringify(checklist)]);
    assert.equal(insert.status, 0, insert.stderr);
    const check = run(["update-list-item-checked", file, "--path", "2", "--item", "0,0", "--checked", "true"]);
    assert.equal(check.status, 0, check.stderr);
    const saved = readFileSync(file, "utf8");
    assert.equal(saved, nativeSource("# Steps\n\n- [ ] Wire\n  - [x] Input\n- [x] Power on\n\n* plain\n"));
    const inspected = JSON.parse(run(["inspect", file, "--format", "json"]).stdout) as { nodes: Array<Record<string, unknown>> };
    assert.deepEqual(inspected.nodes[1], { path: [2], type: "list", ordered: false, checklist: true, items: [
      { content: text("Wire"), checked: false, list: { ordered: false, checklist: true, items: [{ content: text("Input"), checked: true }] } },
      { content: text("Power on"), checked: true },
    ] });
    assert.match(run(["inspect", file]).stdout, /- \[x\] text="Input"/);

    for (const args of [
      ["update-list-item-checked", file, "--path", "3", "--item", "0", "--checked", "true"],
      ["update-list-item-checked", file, "--path", "2", "--item", "2", "--checked", "true"],
      ["update-list-item-checked", file, "--path", "2", "--item", "0", "--checked", "yes"],
      ["insert-list", file, "--at", "2", "--list", JSON.stringify({ ordered: true, checklist: true, items: [{ content: text("x") }] })],
    ]) {
      const result = run(args);
      assert.equal(result.status, 1, args.join(" "));
      assert.equal(readFileSync(file, "utf8"), saved, args.join(" "));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI inserts and updates code blocks through Core and rejects invalid code without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-code-"));
  const file = path.join(dir, "doc.md");
  writeFileSync(file, nativeSource("# Setup\n"));
  try {
    const insert = run(["insert-code-block", file, "--at", "2", "--language", "python", "--code", "def f():\n\treturn 1\n"]);
    assert.equal(insert.status, 0, insert.stderr);
    const inspected = run(["inspect", file, "--format", "json"]);
    assert.equal(inspected.status, 0, inspected.stderr);
    assert.deepEqual((JSON.parse(inspected.stdout) as { nodes: unknown[] }).nodes[1],
      { path: [2], type: "code", language: "python", code: "def f():\n\treturn 1\n" });

    const update = run(["update-code-block", file, "--path", "2", "--language", "py"]);
    assert.equal(update.status, 0, update.stderr);
    const saved = readFileSync(file, "utf8");
    assert.equal(saved, nativeSource("# Setup\n\n```py\ndef f():\n\treturn 1\n\n```\n"));
    assert.equal(serialize(parse(saved)), saved);
    assert.match(run(["inspect", file]).stdout, /^2 code language="py" code="def f\(\):\\n\\treturn 1\\n"$/m);

    for (const [args, target] of [
      [["update-code-block", file, "--path", "1", "--code", "x"], file],
      [["update-code-block", file, "--path", "2"], file],
      [["insert-code-block", file, "--at", "2", "--language", "two words", "--code", "x"], file],
    ] as const) {
      const before = readFileSync(target, "utf8");
      const result = run([...args]);
      assert.equal(result.status, 1, args.join(" "));
      assert.equal(readFileSync(target, "utf8"), before, args.join(" "));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI shows heading sections and moves or removes a section through Core", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-section-"));
  const file = path.join(dir, "doc.md");
  writeFileSync(file, nativeSource("# One\n\n(sec-a)=\n## A\n\nBody A.\n\n### A.1\n\n## B\n\nBody B.\n"));
  try {
    const inspected = run(["inspect", file]);
    assert.equal(inspected.status, 0, inspected.stderr);
    // Section A: its target, heading, body and subsection A.1.
    assert.match(inspected.stdout, /^3 heading level=2 .* section=\[2,6\)$/m);
    const json = JSON.parse(run(["inspect", file, "--format", "json"]).stdout) as { nodes: { path: number[]; section?: unknown }[] };
    assert.deepEqual(json.nodes.find(node => node.path[0] === 3)?.section, { start: 2, end: 6 });
    const before = readFileSync(file, "utf8");
    const into = run(["move-section", file, "--from", "3", "--to", "5"]);
    assert.equal(into.status, 1);
    assert.match(into.stderr, /cannot move into itself/);
    assert.equal(readFileSync(file, "utf8"), before);
    assert.equal(run(["move-section", file, "--from", "3", "--to", "8"]).status, 0);
    assert.equal(readFileSync(file, "utf8"), nativeSource("# One\n\n## B\n\nBody B.\n\n(sec-a)=\n\n## A\n\nBody A.\n\n### A.1\n"));
    assert.equal(run(["remove-section", file, "--at", "5"]).status, 0);
    assert.equal(readFileSync(file, "utf8"), nativeSource("# One\n\n## B\n\nBody B.\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI creates a table, adds, moves and removes rows and columns, and aligns columns through Core, rejecting invalid shapes", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-table-insert-"));
  const file = path.join(dir, "doc.md");
  writeFileSync(file, nativeSource("# Ratings\n"));
  try {
    const steps = [
      ["insert-table", file, "--at", "2", "--cells", JSON.stringify([["Port", "Type"], ["U", "AC"]]), "--align", JSON.stringify(["left", "right"])],
      ["insert-table-row", file, "--path", "2", "--at", "2"],
      ["insert-table-column", file, "--path", "2", "--at", "1"],
      ["update-table-cell", file, "--path", "2,2,0", "--text", "P"],
    ];
    for (const args of steps) {
      const result = run(args);
      assert.equal(result.status, 0, `${args[0]}: ${result.stderr}`);
    }
    const saved = readFileSync(file, "utf8");
    assert.equal(saved, nativeSource("# Ratings\n\n| Port | | Type |\n| :--- | --- | ---: |\n| U | | AC |\n| P | | |\n"));
    assert.equal(serialize(parse(saved)), saved);
    const invalid: [string[], RegExp?][] = [
      [["insert-table", file, "--at", "1", "--cells", "[[\"A\",\"B\"],[\"x\"]]"]],
      [["insert-table", file, "--at", "1", "--cells", "not json"], /--cells must be JSON/],
      [["insert-table", file, "--at", "1", "--cells", "[]"]],
      [["insert-table-row", file, "--path", "2", "--at", "0"], /from 1 to 3/],
      [["insert-table-column", file, "--path", "1", "--at", "0"]],
    ];
    for (const [args, reason] of invalid) {
      const result = run(args);
      assert.equal(result.status, 1, args.join(" "));
      assert.equal(readFileSync(file, "utf8"), saved, args.join(" "));
      if (reason) assert.match(result.stderr, reason);
    }
    // Rows and columns are reordered, removed and realigned through the same Core operations as the Editor.
    for (const args of [
      ["move-table-row", file, "--path", "2", "--from", "2", "--to", "1"],
      ["move-table-column", file, "--path", "2", "--from", "2", "--to", "0"],
      ["remove-table-column", file, "--path", "2", "--at", "2"],
      ["update-table-alignment", file, "--path", "2", "--column", "0", "--align", "none"],
      ["remove-table-row", file, "--path", "2", "--at", "2"],
    ]) {
      const result = run(args);
      assert.equal(result.status, 0, `${args[0]}: ${result.stderr}`);
    }
    const reshaped = readFileSync(file, "utf8");
    assert.equal(reshaped, nativeSource("# Ratings\n\n| Type | Port |\n| --- | :--- |\n| | P |\n"));
    for (const [args, reason] of [
      [["remove-table-row", file, "--path", "2", "--at", "0"], /from 1 to 1/],
      [["update-table-alignment", file, "--path", "2", "--column", "0", "--align", "justify"], /--align must be/],
    ] as [string[], RegExp][]) {
      const result = run(args);
      assert.equal(result.status, 1, args.join(" "));
      assert.equal(readFileSync(file, "utf8"), reshaped, args.join(" "));
      assert.match(result.stderr, reason);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI paragraph commands keep ordinary links and {eq} references, and retain section references", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-links-"));
  const file = path.join(dir, "links.md");
  writeFileSync(file, nativeSource("Go to [the site](https://a.example) now.\n\nSee {eq}`eq-a`, there.\n\nSee {ref}`sec-a` there.\n"));
  try {
    const inspected = run(["inspect", file]);
    assert.equal(inspected.status, 0, inspected.stderr);
    assert.match(inspected.stdout, /^1 paragraph inlineEditable=true text="Go to the site now\."$/m);
    assert.match(inspected.stdout, /^2 paragraph inlineEditable=true text="See \{eq\}`eq-a`, there\."$/m);
    const split = run(["split-paragraph", file, "--path", "1", "--offset", "8"]);
    assert.equal(split.status, 0, split.stderr);
    // A reference is one offset unit.
    assert.equal(run(["split-paragraph", file, "--path", "3", "--offset", "5"]).status, 0);
    assert.equal(readFileSync(file, "utf8"),
      nativeSource("Go to [th](https://a.example)\n\n[e site](https://a.example) now.\n\nSee {eq}`eq-a`\n\n, there.\n\nSee {ref}`sec-a` there.\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});


test("CLI writes typed straight quotes as written and formats byte-order-marked files", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-input-safety-"));
  try {
    const file = path.join(dir, "quotes.md");
    writeFileSync(file, nativeSource("# Title\n\nHello.\n"));
    for (const args of [
      ["replace-text", file, "--from", "Hello.", "--to", "Don't panic."],
      ["insert-block", file, "--at", "3", "--text", 'The state is "READY".'],
      ["insert-heading", file, "--at", "2", "--level", "2", "--text", "What's new"],
    ]) {
      const result = run(args);
      assert.equal(result.status, 0, result.stderr);
    }
    assert.equal(readFileSync(file, "utf8"), nativeSource("# Title\n\n## What's new\n\nDon't panic.\n\nThe state is \"READY\".\n"));

    const marked = path.join(dir, "bom.md");
    writeFileSync(marked, "\uFEFF" + nativeSource("# Heading\n\nBody.\n"));
    const formatted = run(["format", marked]);
    assert.equal(formatted.status, 0, formatted.stderr);
    assert.equal(readFileSync(marked, "utf8"), nativeSource("# Heading\n\nBody.\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native create and admission keep existing files intact and report structured errors", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-native-cli-"));
  const file = path.join(dir, "new.md");
  try {
    const created = run(["create", file]);
    assert.equal(created.status, 0, created.stderr);
    assert.equal(created.stdout, file + "\n");
    const source = readFileSync(file, "utf8");
    assert.deepEqual(getEditableDocument(parse(source)).blocks, []);
    assert.equal(runProcess(["create", file]).status, 1);
    assert.equal(readFileSync(file, "utf8"), source);
    const nested = path.join(dir, "missing", "new.md");
    assert.equal(run(["create", nested]).status, 1);
    assert.deepEqual(readdirSync(dir), ["new.md"]);
    for (const args of [["check", file], ["check", file, "--format", "json"]]) assert.equal(run(args).status, 0);
    const ordinary = "# Ordinary document\n\nKeep these exact bytes.\n";
    writeFileSync(file, ordinary);
    assert.equal(run(["check", file]).status, 0);
    const inspected = run(["inspect", file, "--format", "json"]);
    assert.equal(inspected.status, 0, inspected.stderr);
    assert.deepEqual(JSON.parse(inspected.stdout).nodes.map((node: { path: number[] }) => node.path), [[1], [2]]);
    assert.equal(run(["format", file]).status, 0);
    assert.equal(readFileSync(file, "utf8"), ordinary);

    const unsupported = "---\r\ntitle: [\r\n---\r\n\r\nKeep these exact bytes.\r\n";
    writeFileSync(file, unsupported);
    for (const args of [["check", file], ["inspect", file], ["format", file], ["replace-text", file, "--from", "Older", "--to", "Changed"]]) {
      const rejected = run(args);
      assert.equal(rejected.status, 1, args.join(" "));
      assert.match(rejected.stderr, /Invalid native frontmatter/);
      assert.equal(readFileSync(file, "utf8"), unsupported);
    }
    const json = run(["check", file, "--format", "json"]);
    assert.equal(json.status, 1);
    const result = JSON.parse(json.stdout);
    assert.equal(result.ok, false);
    assert.deepEqual(result.validation, { valid: false });
    assert.equal(result.error.code, "native-metadata");
    assert.equal(result.error.line, 1);
    assert.equal(result.nodes, undefined);
    // A non-native write refusal keeps the same JSON envelope and passes through Core's code.
    const unpreservable = nativeSource("[^unused]: Definition.\n");
    writeFileSync(file, unpreservable);
    const refusal = run(["check", file, "--format", "json"]);
    assert.equal(refusal.status, 1);
    const diagnostic = JSON.parse(refusal.stdout);
    assert.equal(diagnostic.error.code, "invalid-footnote");
    assert.ok(diagnostic.error.reason && diagnostic.error.action);
    assert.equal(readFileSync(file, "utf8"), unpreservable);

  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI refuses to edit a paragraph when a nested image alt would lose content", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-parser-loss-"));
  const file = path.join(dir, "figure.md");
  const source = Buffer.from("![overview ![marker&#0;](pin.png)](overview.png)\n\nBefore.\n");
  try {
    writeFileSync(file, source);
    const edited = run(["replace-text", file, "--from", "Before", "--to", "After"]);
    assert.equal(edited.status, 1);
    assert.match(edited.stderr, /invalid numeric character reference/i);
    assert.deepEqual(readFileSync(file), source);
    const checked = run(["check", file, "--format", "json"]);
    assert.equal(checked.status, 1);
    assert.equal(JSON.parse(checked.stdout).error.code, "parser-loss");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("single and batch metadata edits report the Core guidance and preserve original bytes", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-metadata-"));
  const file = path.join(dir, "empty.md");
  const operationsFile = path.join(dir, "operations.json");
  const message = "block 0 is the document metadata; body blocks start at 1";
  try {
    assert.equal(run(["create", file]).status, 0);
    const original = readFileSync(file);
    assert.deepEqual(run(["insert-block", file, "--at", "0", "--text", "Hello"]),
      { status: 1, stdout: "", stderr: `${message}\n` });
    assert.deepEqual(readFileSync(file), original);
    writeFileSync(operationsFile, JSON.stringify([
      { command: "insert-block", at: 1, text: "Unsaved draft" },
      { command: "insert-heading", at: 0, level: 1, text: "Title" },
    ]));
    assert.deepEqual(run(["apply-batch", file, "--operations", operationsFile]),
      { status: 1, stdout: "", stderr: `operation 2 (insert-heading): ${message}; nothing was written\n` });
    assert.deepEqual(readFileSync(file), original);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("check warns about references a removal left without a target, without failing or writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-check-references-"));
  const file = path.join(dir, "document.md");
  writeFileSync(file, nativeSource("# Title\n\nSee {numref}`fig-a` and [the figure](#fig-a).\n\n:::{figure} ./a.png\n:label: fig-a\n:::\n"));
  try {
    const removed = run(["remove-block", file, "--at", "3"]);
    assert.equal(removed.status, 0, removed.stderr);
    const after = readFileSync(file, "utf8");
    assert.match(after, /\[the figure\]\(#fig-a\)/, "the link stays as written");
    const text = run(["check", file]);
    assert.equal(text.status, 0, text.stderr);
    assert.match(text.stdout, /\nwriteability ok\n$/);
    assert.equal(text.stderr, "warning: {numref}`fig-a` (block 2, line 7) names no target in this document\n" +
      "warning: link #fig-a (block 2, line 7) names no target in this document\n");
    const json = run(["check", file, "--format", "json"]);
    assert.equal(json.status, 0, json.stderr);
    assert.deepEqual(JSON.parse(json.stdout).references, {
      unresolved: [{ role: "numref", label: "fig-a", path: [2], line: 7 }, { link: "#fig-a", label: "fig-a", path: [2], line: 7 }],
    });
    assert.equal(readFileSync(file, "utf8"), after, "check never writes");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});


test("check exposes Core's MyST lookup failure reason in text and JSON without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-check-myst-"));
  const file = path.join(dir, "document.md");
  writeFileSync(file, nativeSource("[figure](#toString)\n\n:::{figure} ./a.png\n:name: toString\n\nCaption.\n:::\n"));
  try {
    const original = readFileSync(file);
    const reason = 'MyST target lookup for "toString" hits an inherited Object.prototype property and cannot process references';
    const text = run(["check", file]);
    assert.equal(text.status, 0, text.stderr);
    assert.ok(text.stderr.includes(`warning: link #toString (block 1, line 5) ${reason}\n`));
    const json = run(["check", file, "--format", "json"]);
    assert.equal(json.status, 0, json.stderr);
    const report = JSON.parse(json.stdout);
    assert.equal(report.ok, true);
    assert.deepEqual(report.references.unresolved, [
      { link: "#toString", label: "toString", reason, path: [1], line: 5 },
    ]);
    assert.deepEqual(readFileSync(file), original);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("check and edit previews retain original literal-syntax warnings through literal writes", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-check-footnote-"));
  const file = path.join(dir, "document.md");
  const operations = path.join(dir, "operations.json");
  const source = nativeSource("Loss [^loss] here.\n\nSee [details][missing].\n\n![missing][]\n\nCode `tick without end.\n\n**정확도(Accuracy)**를 본다.\n");
  writeFileSync(file, source);
  writeFileSync(operations, JSON.stringify([{ command: "format" }, { command: "format" }]));
  try {
    const text = run(["check", file]);
    assert.equal(text.status, 0, text.stderr);
    assert.match(text.stdout, /\nwriteability ok\n$/);
    assert.equal(text.stderr, "warning: footnote [^loss] (block 1, line 5) has no definition in this document\n" +
      'warning: reference link "[details][missing]" (block 2, line 7) has no definition in this document\n' +
      'warning: reference image "![missing][]" (block 3, line 9) has no definition in this document\n' +
      'warning: inline code "`" (block 4, line 11) has no closing backtick run; parsed as literal text\n' +
      'warning: emphasis "**정확도(Accuracy)**" (block 5, line 13) has punctuation inside and a letter outside a delimiter; ' +
      "parsed as literal text (write that outside letter as a &#x...; character reference, or use --content InlineContent)\n");
    const json = run(["check", file, "--format", "json"]);
    assert.equal(json.status, 0, json.stderr);
    assert.equal(json.stderr, "");
    const report = JSON.parse(json.stdout);
    assert.equal(report.ok, true);
    assert.deepEqual(report.references.unresolved, [
      { footnote: true, label: "loss", path: [1], line: 5 },
      { syntax: "reference-link", label: "missing", source: "[details][missing]", path: [2], line: 7 },
      { syntax: "reference-image", label: "missing", source: "![missing][]", path: [3], line: 9 },
      { syntax: "inline-code", source: "`", path: [4], line: 11 },
      { syntax: "emphasis", source: "**정확도(Accuracy)**", path: [5], line: 13 },
    ]);
    assert.equal(readFileSync(file, "utf8"), source, "check never writes");
    const warning = "warning: footnote [^loss] (block 1, line 5) has no definition; written as literal \\[^loss]\n" +
      'warning: reference link "[details][missing]" (block 2, line 7) has no definition; written as literal text\n' +
      'warning: reference image "![missing][]" (block 3, line 9) has no definition; written as literal text\n' +
      'warning: inline code "`" (block 4, line 11) has no closing backtick run; written as literal text\n' +
      'warning: emphasis "**정확도(Accuracy)**" (block 5, line 13) has punctuation inside and a letter outside a delimiter; ' +
      "written as literal text (write that outside letter as a &#x...; character reference, or use --content InlineContent)\n";
    for (const args of [["format", file], ["insert-block", file, "--at", "1", "--text", "Added."],
      ["apply-batch", file, "--operations", operations]]) {
      writeFileSync(file, source);
      const textPreview = run([...args, "--dry-run"]);
      assert.equal(textPreview.status, 0, textPreview.stderr);
      assert.equal(textPreview.stderr, warning, "report original intent once, including after two canonical batch steps");
      assert.deepEqual(readFileSync(file), Buffer.from(source));
      const jsonPreview = run([...args, "--dry-run", "--format", "json"]);
      assert.equal(jsonPreview.status, 0, jsonPreview.stderr);
      assert.equal(jsonPreview.stderr, warning, "JSON also emits the same original-source stderr warning");
      const preview = JSON.parse(jsonPreview.stdout);
      assert.equal(preview.ok, true);
      assert.deepEqual(preview.originalWarnings, report.references.unresolved, "original Core diagnostics retain their shape and locations");
      assert.deepEqual(preview.references.unresolved, [], "result diagnostics describe the escaped canonical output");
      assert.equal(preview.revision, textRevision(preview.markdown));
      assert.match(textPreview.stdout, /writeability ok\n--- markdown ---\n/);
      assert.ok(textPreview.stdout.endsWith(preview.markdown));
      assert.deepEqual(readFileSync(file), Buffer.from(source));
      const written = run(args);
      assert.equal(written.status, 0, written.stderr);
      assert.equal(written.stdout, "Normalized Markdown lines: 5\n");
      assert.equal(written.stderr, textPreview.stderr);
      assert.deepEqual(readFileSync(file), Buffer.from(preview.markdown));
      assert.equal(run(["check", file]).stderr, "", "escaped literal no longer warns");
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI writes warn once per original footnote occurrence, keeping literal bytes and stdout", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-write-footnote-"));
  const file = path.join(dir, "document.md");
  const operationsFile = path.join(dir, "operations.json");
  const source = nativeSource("Loss [^loss] and [^loss], \\[^literal].\n\nOther.\n");
  const canonicalBody = "Loss \\[^loss] and \\[^loss], \\[^literal].\n\nOther.\n";
  const warning = "warning: footnote [^loss] (block 1, line 5) has no definition; written as literal \\[^loss]\n";
  const operations = [
    { command: "insert-block", at: 1, text: "Added [^new]." },
    { command: "replace-text", from: "Other.", to: "Changed." },
  ];
  writeFileSync(operationsFile, JSON.stringify(operations));
  try {
    const cases = [
      { args: ["format", file], expected: nativeSource(canonicalBody) },
      { args: ["insert-block", file, "--at", "1", "--text", "Added [^new]."],
        expected: nativeSource("Added \\[^new].\n\n" + canonicalBody) },
      ...[false, true].map(json => ({
        args: ["apply-batch", file, "--operations", operationsFile, ...(json ? ["--format", "json"] : [])],
        expected: nativeSource("Added \\[^new].\n\n" + canonicalBody.replace("Other.", "Changed.")),
      })),
    ];
    for (const { args, expected } of cases) {
      writeFileSync(file, source);
      const written = run(args);
      assert.equal(written.status, 0, written.stderr);
      assert.equal(written.stderr, warning + warning, "report original occurrences only, before their block moved");
      assert.equal(written.stdout, args.includes("json")
        ? JSON.stringify({ ok: true, command: "apply-batch", applied: operations.length, revision: textRevision(expected), normalizedLineCount: 1 }) + "\n"
        : "Normalized Markdown lines: 1\n");
      assert.equal(readFileSync(file, "utf8"), expected);
    }
    writeFileSync(file, source);
    const refused = run(["insert-block", file, "--at", "0", "--text", "Added."]);
    assert.equal(refused.status, 1);
    assert.equal(refused.stdout, "");
    assert.doesNotMatch(refused.stderr, /warning:/);
    assert.deepEqual(run(["insert-block", file, "--at", "0", "--text", "Added.", "--dry-run"]), refused);
    assert.equal(readFileSync(file, "utf8"), source);
    writeFileSync(operationsFile, JSON.stringify([operations[0], { command: "remove-block", at: 999 }]));
    const failed = run(["apply-batch", file, "--operations", operationsFile, "--format", "json"]);
    assert.equal(failed.status, 1);
    assert.equal(failed.stdout, "");
    assert.match(failed.stderr, /operation 2 \(remove-block\):.*nothing was written/);
    assert.doesNotMatch(failed.stderr, /warning:/);
    assert.deepEqual(run(["apply-batch", file, "--operations", operationsFile, "--format", "json", "--dry-run"]), failed);
    assert.equal(readFileSync(file, "utf8"), source);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI format and text editing preserve front matter through the Core writer", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-front-matter-"));
  try {
    for (const [name, source] of [
      ["front-matter.md", "---\nlitzio: 1\n---\n\n# Heading\n"],
      ["bom-front-matter.md", "\uFEFF---\nlitzio: 1\n---\n\n# Heading\n"],
    ]) {
      const file = path.join(dir, name);
      writeFileSync(file, source);
      for (const args of [["format", file], ["replace-text", file, "--from", "Heading", "--to", "Changed"]]) {
        const result = run(args);
        assert.equal(result.status, 0, `${name} ${args[0]}`);
        assert.equal(readFileSync(file, "utf8"), `---\nlitzio: 1\n---\n\n# ${args[0] === "format" ? "Heading" : "Changed"}\n`);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Core rejects lossy text updates before CLI overwrites a real file", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-lossy-"));
  const file = path.join(dir, "document.md");
  try {
    writeFileSync(file, nativeSource("Original.\n"));
    const before = readFileSync(file);
    const result = run(["update-node-text", file, "--path", "1", "--from", "Original.", "--to", "A\n\nB"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /round-trip/);
    assert.deepEqual(readFileSync(file), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("replace-text and insert-block reject lossy text without overwriting file bytes", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-canonical-writes-"));
  const file = path.join(dir, "document.md");
  try {
    writeFileSync(file, nativeSource("Original.\r\n"));
    const before = readFileSync(file);
    for (const args of [
      ["replace-text", file, "--from", "Original.", "--to", "A\n\nB"],
      ["insert-block", file, "--at", "2", "--text", "A\n\nB"],
    ]) {
      const result = run(args);
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /round-trip/);
      assert.deepEqual(readFileSync(file), before);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("paragraph CLI help discovers the offset and path contracts", () => {
  const top = run(["help"]).stdout;
  for (const command of ["insert-hard-break", "split-paragraph", "merge-paragraph"]) {
    assert.ok(top.includes(command));
    const help = run(["help", command]);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /litzio inspect <file>/);
    assert.match(help.stdout, /run inspect again/);
    assert.equal(run([command, "--help"]).stdout, help.stdout);
    if (command !== "merge-paragraph") assert.match(help.stdout, /UTF-16.*\nA hard break and an inline math expression each count as one character position/);
    else assert.match(help.stdout, /No automatic space/);
  }
});

test("real-file paragraph workflow matches Core and remains canonical", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-paragraph-"));
  const file = path.join(dir, "document.md");
  copyFileSync(technicalFixture, file);
  try {
    let expected = parse(readFileSync(file, "utf8"));
    const index = getEditableDocument(expected).blocks.find(b => b.block === "paragraph")!.path[0];
    const execute = (args: string[]) => {
      const result = run(args);
      assert.equal(result.status, 0, result.stderr);
      return result.stdout;
    };
    assert.ok(execute(["inspect", file]).includes(`${index} paragraph`));
    // #1107: the CLI write boundary uses the same paragraph-tail rule as
    // Editor Save. Core owns the content matrix; this checks real-file wiring.
    execute(["insert-block", file, "--at", "end", "--content", JSON.stringify([
      { kind: "text", text: "CLI tail" }, { kind: "break" }, { kind: "text", text: " \t" },
    ])]);
    assert.ok(readFileSync(file, "utf8").endsWith("CLI tail\n"));
    execute(["check", file]);
    execute(["remove-block", file, "--at", String(getEditableDocument(expected).blocks.at(-1)!.path[0] + 1)]);
    assert.equal(readFileSync(file, "utf8"), serialize(expected));
    expected = splitParagraph(expected, [index], 2);
    execute(["split-paragraph", file, "--path", String(index), "--offset", "2"]);
    assert.equal(readFileSync(file, "utf8"), serialize(expected));
    assert.ok(execute(["inspect", file]).includes(`${index + 1} paragraph`));
    execute(["check", file]);
    expected = insertHardBreak(expected, [index + 1], 2);
    execute(["insert-hard-break", file, "--path", String(index + 1), "--offset", "2"]);
    assert.equal(readFileSync(file, "utf8"), serialize(expected));
    assert.ok(execute(["inspect", file]).includes('\\n'));
    execute(["check", file]);
    expected = mergeParagraphWithPrevious(expected, [index + 1]);
    execute(["merge-paragraph", file, "--path", String(index + 1)]);
    assert.equal(readFileSync(file, "utf8"), serialize(expected));
    execute(["inspect", file]);
    execute(["check", file]);
    const saved = readFileSync(file, "utf8");
    for (let i = 0; i < 2; i++) {
      execute(["format", file]);
      assert.equal(readFileSync(file, "utf8"), saved);
    }
    for (const command of ["split-paragraph", "insert-hard-break"]) {
      assert.equal(run([command, file, "--path", String(index), "--offset", "0"]).status, 1);
      assert.equal(readFileSync(file, "utf8"), saved);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});


test("CLI check and format refuse table source options without changing file bytes", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-table-options-"));
  const file = path.join(dir, "document.md");
  try {
    // Core native.test.ts owns the syntax matrix. Here each command must relay
    // a Core admission error and leave the original BOM/CRLF bytes untouched.
    const body = ":::{table} Values\n:align: left\n\n| A | B |\n|---|---|\n| x | y |\n:::\n";
    for (const command of ["check", "format"]) {
      await t.test(command, () => {
        writeFileSync(file, "\uFEFF" + nativeSource(body).replaceAll("\n", "\r\n"));
        const before = readFileSync(file);
        const result = run([command, file]);
        assert.equal(result.status, 1, result.stdout + result.stderr);
        assert.match(result.stderr, /Unsupported native content/);
        assert.deepEqual(readFileSync(file), before);
      });
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI authors table captions and labels through Core and rejects multiline captions without writing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-table-caption-"));
  const file = path.join(dir, "table.md");
  writeFileSync(file, nativeSource("| A |\n|---|\n| 1 |\n"));
  const numbers = () => {
    const result = run(["inspect", file, "--format", "json"]);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout).nodes.filter((node: { type: string }) => node.type === "table")
      .map((node: { captionNumberText: string }) => node.captionNumberText);
  };
  try {
    assert.deepEqual(numbers(), ["Table 1"]);
    for (const args of [
      ["update-table-caption", file, "--path", "1", "--text", "Values"],
      ["update-label", file, "--path", "1", "--label", "tbl-values"],
    ]) { const result = run(args); assert.equal(result.status, 0, result.stderr); }
    const saved = readFileSync(file, "utf8");
    assert.match(saved, /:::\{table\} Values\n:name: tbl-values/);
    const result = run(["update-table-caption", file, "--path", "1", "--text", "two\nlines"]);
    assert.notEqual(result.status, 0);
    assert.equal(readFileSync(file, "utf8"), saved);
    for (const args of [
      ["update-table-caption", file, "--path", "1", "--text", ""],
      ["update-label", file, "--path", "1", "--label", ""],
    ]) {
      const changed = run(args);
      assert.equal(changed.status, 0, changed.stderr);
      assert.deepEqual(numbers(), ["Table 1"]);
    }
    assert.equal(readFileSync(file, "utf8"), nativeSource("| A |\n| --- |\n| 1 |\n"));
    const inserted = run(["insert-table", file, "--at", "end", "--cells", '[[""],[""]]']);
    assert.equal(inserted.status, 0, inserted.stderr);
    assert.deepEqual(numbers(), ["Table 1", "Table 2"]);
    assert.equal(readFileSync(file, "utf8"), nativeSource("| A |\n| --- |\n| 1 |\n\n| |\n| --- |\n| |\n"));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});


test("CLI changes endnote display on a checked revision and allocates past it", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-source-endnotes-"));
  const file = path.join(dir, "source.md");
  const source = "Text[^12].\n\n[^12]: Source note.\n";
  writeFileSync(file, source);
  const inspect = () => {
    const result = run(["inspect", file, "--format", "json"]);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  try {
    const initial = inspect();
    assert.equal(initial.endnoteNumbering, "automatic");
    const args = ["update-endnote-numbering", file, "--mode", "label", "--if-revision", initial.revision, "--format", "json"];
    const preview = run([...args, "--dry-run"]);
    assert.equal(preview.status, 0, preview.stderr);
    assert.match(JSON.parse(preview.stdout).markdown, /endnotes: label/);
    assert.equal(readFileSync(file, "utf8"), source);
    const saved = run(args);
    assert.equal(saved.status, 0, saved.stderr);
    assert.equal(inspect().revision, JSON.parse(saved.stdout).revision);
    const changed = readFileSync(file, "utf8");
    assert.notEqual(run(args).status, 0);
    assert.equal(readFileSync(file, "utf8"), changed);
    const inserted = run(["insert-footnote", file, "--path", "1", "--offset", "4", "--text", "Added."]);
    assert.equal(inserted.status, 0, inserted.stderr);
    const after = inspect();
    assert.equal(after.endnoteNumbering, "label");
    assert.deepEqual(after.nodes.filter((node: { type: string }) => node.type === "footnote").map((node: { label: string; displayNumber: string }) => [node.label, node.displayNumber]), [["13", "13"], ["12", "12"]]);
    const reset = run(["update-endnote-numbering", file, "--mode", "automatic"]);
    assert.equal(reset.status, 0, reset.stderr);
    assert.equal(inspect().endnoteNumbering, "automatic");
    assert.doesNotMatch(readFileSync(file, "utf8"), /^numbering:/m);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI inserts an explicitly labeled footnote in single and batch edits", () => {
  const file = path.join(fixtures, "explicit-endnote-label.md");
  const source = "Text.\n";
  writeFileSync(file, source);
  const single = run(["insert-footnote", file, "--path", "1", "--offset", "4", "--label", "018", "--text", "Source note."]);
  assert.equal(single.status, 0, single.stderr);
  const saved = "Text[^018].\n\n[^018]: Source note.\n";
  assert.equal(readFileSync(file, "utf8"), saved);

  const operations = path.join(fixtures, "explicit-endnote-label.json");
  writeFileSync(operations, JSON.stringify([{ command: "insert-footnote", path: "1", offset: 0, label: "007", text: "Earlier note." }]));
  const args = ["apply-batch", file, "--operations", operations, "--format", "json"];
  const preview = run([...args, "--dry-run", "--if-revision", textRevision(saved)]);
  assert.equal(preview.status, 0, preview.stderr);
  const expected = "[^007]Text[^018].\n\n[^007]: Earlier note.\n\n[^018]: Source note.\n";
  assert.equal(JSON.parse(preview.stdout).markdown, expected);
  assert.equal(readFileSync(file, "utf8"), saved);

  const stale = run([...args, "--if-revision", textRevision(source)]);
  assert.equal(stale.status, 1);
  assert.equal(readFileSync(file, "utf8"), saved);
  const committed = run([...args, "--if-revision", textRevision(saved)]);
  assert.equal(committed.status, 0, committed.stderr);
  assert.equal(readFileSync(file, "utf8"), expected);
});

test("CLI heading numbering persists document settings and exposes the computed numbers", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-heading-numbering-"));
  const file = path.join(dir, "headings.md");
  writeFileSync(file, nativeSource("# Title\n\n## First\n\n### Detail\n"));
  try {
    const changed = run(["update-heading-numbering", file, "--enabled", "true"]);
    assert.equal(changed.status, 0, changed.stderr);
    const saved = readFileSync(file, "utf8");
    assert.match(saved, /headings: true/);
    assert.doesNotMatch(saved, /## 1/);
    const inspected = run(["inspect", file, "--format", "json"]);
    assert.equal(inspected.status, 0, inspected.stderr);
    assert.deepEqual(JSON.parse(inspected.stdout).nodes.filter((node: {type:string}) => node.type === "heading").map((node: {headingNumber?: string}) => node.headingNumber), ["1", "1.1", "1.1.1"]);
    assert.deepEqual(JSON.parse(inspected.stdout).nodes.filter((node: {type:string}) => node.type === "heading").map((node: {referenceText?: string}) => node.referenceText), ["§ 1", "§ 1.1", "§ 1.1.1"]);
    const invalid = run(["update-heading-numbering", file, "--enabled", "yes"]);
    assert.notEqual(invalid.status, 0);
    assert.equal(readFileSync(file, "utf8"), saved);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("CLI bibliography default matches the Editor document rule, explicit roots replace it, and warnings preserve files", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-cli-bibliography-"));
  const chapter = path.join(dir, "chapters"); fs.mkdirSync(chapter);
  const file = path.join(chapter, "paper.md"), bibFile = path.join(dir, "refs.bib");
  const bib = Buffer.from("% external source\r\n@article{a,author={Zhang, Wei},title={Study},journal={Journal},year={2024}}\r\n");
  const source = "---\nlitzio: 1\nbibliography: [../refs.bib]\n---\n\n{cite:p}`a,missing,a`\n";
  writeFileSync(file, source); writeFileSync(bibFile, bib);
  try {
    for (const command of ["check", "inspect", "format"]) {
      const tail = command === "format" ? ["--dry-run"] : [];
      const denied = run([command, file, ...tail, "--bibliography-root", chapter, "--format", "json"]);
      assert.equal(denied.status, 0, denied.stderr);
      assert.deepEqual(JSON.parse(denied.stdout).citations.references.map((r: { status: string }) => r.status), ["unverified", "unverified"]);
      const [omitted, allowed] = [[], ["--bibliography-root", dir]].map(root => run([command, file, ...tail, ...root, "--format", "json"]));
      assert.equal(allowed.status, 0, allowed.stderr);
      const report = JSON.parse(allowed.stdout).citations;
      assert.deepEqual(JSON.parse(omitted.stdout).citations, report, "omitted root reads one folder above, as the Editor Host does");
      assert.deepEqual(report.references.map((r: { status: string }) => r.status), ["complete", "unresolved"]);
      assert.equal(report.readiness.complete, false);
      assert.equal(report.references[0].text, "[1] W. Zhang, “Study,” Journal, 2024.");
      assert.equal(readFileSync(file, "utf8"), source);
      assert.deepEqual(readFileSync(bibFile), bib);
    }
    const changed = run(["replace-text", file, "--from", "a", "--to", "b", "--bibliography-root", dir]);
    // Citation atoms are not rewritten by ordinary text replacement.
    assert.equal(changed.status, 1);
    assert.equal(readFileSync(file, "utf8"), source);
    const formatted = run(["format", file, "--bibliography-root", chapter]);
    assert.equal(formatted.status, 0, formatted.stderr);
    assert.match(formatted.stderr, /bibliography-unreadable/);
    const canonical = readFileSync(file, "utf8");
    assert.match(canonical, /\{cite:p\}`a,missing,a`/);
    assert.doesNotMatch(canonical, /Study|References|\[1\]/);
    writeFileSync(bibFile, "@article{a,author={Zhang, Wei},title={Updated},journal={Journal},year={2024}}");
    const refreshed = run(["inspect", file, "--bibliography-root", dir, "--format", "json"]);
    assert.match(JSON.parse(refreshed.stdout).citations.references[0].text, /Updated/);
    const afterExternal = readFileSync(bibFile);
    writeFileSync(bibFile, "@article{broken");
    const invalid = run(["format", file, "--bibliography-root", dir, "--dry-run", "--format", "json"]);
    assert.equal(invalid.status, 0, invalid.stderr);
    assert.ok(JSON.parse(invalid.stdout).citations.readiness.diagnostics.some((d: { code: string }) => d.code === "bibliography-invalid"));
    assert.equal(readFileSync(bibFile, "utf8"), "@article{broken");
    writeFileSync(bibFile, afterExternal);
    assert.equal(run(["insert-block", file, "--at", "end", "--text", "Editable despite unavailable resources."]).status, 0);
    assert.deepEqual(readFileSync(bibFile), afterExternal);
    assert.match(readFileSync(file, "utf8"), /Editable despite unavailable resources/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});


test("CLI reference templates set partial values, inspect computed text, and reset without rewriting rejected input", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-reference-templates-"));
  const file = path.join(dir, "refs.md");
  writeFileSync(file, nativeSource("```{math}\n:label: eq-a\na\n```\n\n:::{figure} ./a.png\n:label: fig-a\n:::\n\n:::{table} Data\n:label: tbl-a\n| a |\n| - |\n| 1 |\n:::\n"));
  const display = (references: string[], captions: string[]) => {
    const result = run(["inspect", file, "--format", "json"]);
    assert.equal(result.status, 0, result.stderr);
    const nodes = JSON.parse(result.stdout).nodes;
    assert.deepEqual(nodes.filter((node: {referenceText?: string}) => node.referenceText).map((node: {referenceText: string}) => node.referenceText), references);
    assert.deepEqual(nodes.filter((node: {captionNumberText?: string}) => node.captionNumberText).map((node: {captionNumberText: string}) => node.captionNumberText), captions);
  };
  try {
    display(["(1)", "Figure\u00a01", "Table\u00a01"], ["Figure 1", "Table 1"]);
    const changed = run(["update-reference-templates", file, "--figure", "그림 %s", "--table", "표 %s", "--equation", "식 (%s)"]);
    assert.equal(changed.status, 0, changed.stderr);
    display(["식 (1)", "그림 1", "표 1"], ["그림 1", "표 1"]);
    assert.match(readFileSync(file, "utf8"), /template: 그림 %s/);
    const partial = run(["update-reference-templates", file, "--reset", "figure"]);
    assert.equal(partial.status, 0, partial.stderr);
    display(["식 (1)", "Figure\u00a01", "표 1"], ["Figure 1", "표 1"]);
    const saved = readFileSync(file, "utf8");
    for (const args of [["--figure", "no number"], ["--equation", ""], ["--reset", "other"], ["--reset", "all", "--table", "%s"], []]) {
      assert.notEqual(run(["update-reference-templates", file, ...args]).status, 0);
      assert.equal(readFileSync(file, "utf8"), saved);
    }
    const reset = run(["update-reference-templates", file, "--reset", "all"]);
    assert.equal(reset.status, 0, reset.stderr);
    display(["(1)", "Figure\u00a01", "Table\u00a01"], ["Figure 1", "Table 1"]);
    assert.doesNotMatch(readFileSync(file, "utf8"), /numbering:/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("existing CLI inputs persist empty and whitespace-only structures and refuse unrepresentable empty equation labels without writing", () => {
  const file = path.join(fixtures, "empty-structures.md");
  for (const text of ["", " \t"]) {
    writeFileSync(file, nativeSource("Intro.\n"));
    for (const args of [
      ["insert-admonition", file, "--at", "end", "--variant", "note", "--text", text],
      ["insert-quote", file, "--at", "end", "--text", text],
      ["insert-list", file, "--at", "end", "--list", JSON.stringify({ordered: false, items: [{content: text ? [{ kind: "text", text }] : []}]})],
      ["insert-equation", file, "--at", "end", "--latex", "", "--label", "eq-empty"],
      ["format", file],
    ]) {
      const result = run(args);
      assert.equal(result.status, 0, result.stderr);
    }
    const before = readFileSync(file, "utf8");
    assert.deepEqual(getEditableDocument(parse(before)).blocks.map(block => block.block), ["paragraph", "admonition", "quote", "list", "equation"]);
    const failure = run(["update-label", file, "--path", "5", "--label", "A B"]);
    assert.equal(failure.status, 1);
    assert.match(failure.stderr, /empty equation.*label/);
    assert.equal(readFileSync(file, "utf8"), before);
  }
});

test("CLI generic text replacement writes normalized structural bodies in single and batch edits", () => {
  const file = path.join(fixtures, "whitespace-replacement.md");
  writeFileSync(file, nativeSource(":::{note}\nBody\n:::\n\n> Body\n\n3. Body\n   * Body\n4. {cite}`Alpha`\n"));
  const result = run(["replace-text", file, "--from", "Body", "--to", " "]);
  assert.equal(result.status, 0, result.stderr);
  const operations = path.join(fixtures, "whitespace-replacement.json");
  writeFileSync(operations, JSON.stringify([
    { command: "update-node-text", path: "2,0", from: "Body", to: "\t" },
    { command: "update-node-text", path: "3", from: "Body", to: " " },
  ]));
  const batch = run(["apply-batch", file, "--operations", operations]);
  assert.equal(batch.status, 0, batch.stderr);
  const saved = readFileSync(file, "utf8");
  assert.equal(saved, serialize(parse(nativeSource(":::{note}\n:::\n\n>\n\n3.\n   *\n4. {cite}`Alpha`\n"))));
  assert.equal(run(["check", file]).status, 0);
  const refused = run(["update-node-text", file, "--path", "99", "--from", "Body", "--to", " "]);
  assert.equal(refused.status, 1);
  assert.equal(readFileSync(file, "utf8"), saved);
});

test("CLI retains whitespace-label link data and refuses unrepresentable formatting without writing", () => {
  const file = path.join(fixtures, "whitespace-links.md");
  const link = { kind: "link", url: "https://example.com/important", title: "Keep destination", children: [{ kind: "text", text: " " }] };
  writeFileSync(file, nativeSource(':::{note}\n[Body](https://example.com/important "Keep destination")\n:::\n\n> [Body](https://example.com/important "Keep destination")\n\n* [Body](https://example.com/important "Keep destination")\n'));
  for (const args of [
    ["replace-text", file, "--from", "Body", "--to", " "],
    ["update-node-text", file, "--path", "2,0,0,0", "--from", "Body", "--to", " "],
    ["update-list", file, "--path", "3", "--list", JSON.stringify({ ordered: false, items: [{ content: [link] }] })],
  ]) {
    const result = run(args);
    assert.equal(result.status, 0, result.stderr);
  }
  const saved = readFileSync(file, "utf8");
  assert.deepEqual(getEditableDocument(parse(saved)).blocks.map(block => block.block === "list" ? block.items[0].content : "content" in block ? block.content : undefined), [[link], [link], [link]]);
  assert.equal(run(["check", file]).status, 0);
  const marked = { ...link, children: [{ kind: "strong", children: link.children }] };
  for (const args of [
    ["insert-quote", file, "--at", "end", "--content", JSON.stringify([marked])],
    ["update-quote", file, "--path", "2", "--content", JSON.stringify([marked])],
    ["update-list", file, "--path", "3", "--list", JSON.stringify({ ordered: false, items: [{ content: [marked] }] })],
  ]) {
    const failure = run(args);
    assert.equal(failure.status, 1);
    assert.match(failure.stderr, /cannot.*(?:round-trip|preserved)/);
    assert.equal(readFileSync(file, "utf8"), saved);
  }
  const markedSource = nativeSource('> [**Body**](https://example.com/important "Keep destination")\n');
  writeFileSync(file, markedSource);
  for (const args of [
    ["replace-text", file, "--from", "Body", "--to", " "],
    ["update-node-text", file, "--path", "1,0,0,0,0", "--from", "Body", "--to", " "],
  ]) {
    const failure = run(args);
    assert.equal(failure.status, 1);
    assert.match(failure.stderr, /cannot.*(?:round-trip|preserved)/);
    assert.equal(readFileSync(file, "utf8"), markedSource);
  }
});


test("Figure Mermaid argument input supports atomic writes, inspect, dry-run and batch with unchanged files on errors", () => {
  const file = path.join(fixtures, "mermaid 한글.md"), batchFile = path.join(fixtures, "mermaid-batch.md");
  const operationsFile = path.join(fixtures, "mermaid-operations.json");
  const source = nativeSource("Intro.\n");
  const diagram = 'graph LR\n  A["한글 ```"] --> B';
  writeFileSync(file, source); writeFileSync(batchFile, source);
  const args = ["insert-figure", file, "--at", "end", "--mermaid", diagram, "--label", "fig-flow", "--caption", "흐름"];
  const preview = run([...args, "--dry-run", "--format", "json"]);
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(readFileSync(file, "utf8"), source);
  assert.equal(run(args).status, 0);
  const inspected = run(["inspect", file, "--format", "json"]);
  assert.equal(inspected.status, 0, inspected.stderr);
  const figure = JSON.parse(inspected.stdout).nodes.find((block: { type: string }) => block.type === "figure");
  assert.equal(figure.contentKind, "mermaid"); assert.equal(figure.mermaidSource, diagram);
  const updated = run(["update-figure", file, "--path", "2", "--mermaid", "graph TD\n  B --> C"]);
  assert.equal(updated.status, 0, updated.stderr);
  const output = readFileSync(file, "utf8");
  const invalid = run(["update-figure", file, "--path", "2", "--mermaid", ""]);
  assert.equal(invalid.status, 1); assert.match(invalid.stderr, /non-empty/);
  assert.equal(readFileSync(file, "utf8"), output);
  writeFileSync(operationsFile, JSON.stringify([
    { command: "insert-figure", at: "end", label: "fig-flow", caption: "흐름" },
    { command: "update-figure", path: 2, mermaid: "graph TD\n  B --> C" },
  ]));
  const batch = run(["apply-batch", batchFile, "--operations", operationsFile]);
  assert.equal(batch.status, 0, batch.stderr);
  assert.equal(readFileSync(batchFile, "utf8"), output);
});

test("CLI title settings support inspect, revision-safe writes, removal, batches and refusal preservation", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-title-"));
  const file = path.join(dir, "chapter.md");
  const operations = path.join(dir, "operations.json");
  const source = nativeSource("(clause)=\n# Power quality\n\n## Detail\n\nSee {ref}`clause`.\n");
  writeFileSync(file, source);
  try {
    assert.equal(JSON.parse(run(["inspect", file, "--format", "json"]).stdout).title, null);
    const changed = run(["update-title", file, "--text", "IEEE 1547 · Chapter 7", "--if-revision", textRevision(source)]);
    assert.equal(changed.status, 0, changed.stderr);
    const saved = readFileSync(file, "utf8");
    assert.equal(JSON.parse(run(["inspect", file, "--format", "json"]).stdout).title, "IEEE 1547 · Chapter 7");
    assert.match(run(["inspect", file]).stdout, /title: "IEEE 1547 · Chapter 7"/);
    assert.deepEqual(getEditableDocument(parse(saved)).blocks, getEditableDocument(parse(source)).blocks);
    for (const flags of [["--text", "**Formatted**"], ["--text", "Two\nlines"], ["--text", "Stale", "--if-revision", textRevision(source)], [], ["--text", "Both", "--remove"]]) {
      assert.notEqual(run(["update-title", file, ...flags]).status, 0);
      assert.equal(readFileSync(file, "utf8"), saved);
    }
    const preview = run(["update-title", file, "--text", "", "--dry-run", "--format", "json"]);
    assert.equal(preview.status, 0, preview.stderr);
    assert.equal(getEditableDocument(parse(JSON.parse(preview.stdout).markdown)).title, "");
    assert.equal(readFileSync(file, "utf8"), saved);
    writeFileSync(operations, JSON.stringify([{ command: "update-title", text: "Batch title" }, { command: "update-title", remove: true }]));
    const batch = run(["apply-batch", file, "--operations", operations]);
    assert.equal(batch.status, 0, batch.stderr);
    assert.equal(getEditableDocument(parse(readFileSync(file, "utf8"))).title, undefined);
    assert.equal(run(["update-title", file, "--text", "Again"]).status, 0);
    assert.equal(run(["update-title", file, "--remove"]).status, 0);
    assert.equal(getEditableDocument(parse(readFileSync(file, "utf8"))).title, undefined);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});


test("CLI build constant selects distributed defaults even for checkout dist artifacts", async () => {
  const { build } = await import("esbuild");
  const { hostPaths } = await import("../../../apps/editor/server/host-paths.ts");
  const result = await build({ stdin: { contents: 'export { hostPaths } from "./apps/editor/server/host-paths.ts"; export { hostCli } from "./apps/editor/server/assistant-cli.ts";', resolveDir: fileURLToPath(new URL("../../../", import.meta.url)) },
    bundle: true, write: false, platform: "node", format: "esm", logLevel: "silent",
    define: { __LITZIO_CLI_BUILD__: JSON.stringify({ version: "test", desktop: false, commit: "test" }) } });
  const cliFile = path.join(fixtures, "cli.mjs");
  writeFileSync(cliFile, result.outputFiles[0].text);
  const bundled = await import(pathToFileURL(cliFile).href);
  assert.deepEqual(bundled.hostCli(), { bin: process.execPath, args: [cliFile] });
  const expected = hostPaths({ packaged: true }, {}), actual = bundled.hostPaths({}, {});
  assert.equal(actual.settingsFile("assistant"), expected.settingsFile("assistant"));
  assert.equal(actual.assistant, expected.assistant);
});

test("CLI rejects malformed UTF-8 in JSON strings before Host requests or settings writes", async t => {
  const file = path.join(fixtures, "invalid-utf8.json");
  const settings = process.env.LITZIO_ASSISTANT_SETTINGS_FILE!;
  const snapshot = () => fs.existsSync(settings) ? readFileSync(settings) : undefined;
  const before = snapshot();
  const input = Buffer.from(JSON.stringify({ provider: "", model: "", reasoningEffort: "", ollamaUrl: "http://localhost:11434/x" }));
  input[input.lastIndexOf("x")] = 0xff;
  writeFileSync(file, input);
  const host = ["--host", "http://127.0.0.1:5180"];
  const requests = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected request"); });
  let stdout = "", stderr = "";
  const write = process.stdout.write.bind(process.stdout);
  t.mock.method(process.stdout, "write", (chunk: string | Uint8Array) => {
    if (typeof chunk !== "string") return write(chunk);
    stdout += chunk; return true;
  });
  t.mock.method(process.stderr, "write", (chunk: string) => { stderr += chunk; return true; });
  for (const args of [
    ["operation", "invoke", "local.example.read", "--input", file, ...host, "--json"],
    ["timeseries", "view", "--input", file, ...host, "--json"],
    ["assistant", "answer", "conversation", "--file", file, ...host],
    ["assistant", "configure", "--file", file],
  ]) {
    stdout = stderr = "";
    assert.equal(await runCliAsync(args), 1);
    if (args[0] === "operation") {
      assert.equal(JSON.parse(stdout).outcome, "failure");
      assert.match(JSON.parse(stdout).reason, /Invalid UTF-8/);
    } else assert.match(stderr, /Invalid UTF-8/);
  }
  assert.equal(requests.mock.callCount(), 0);
  assert.deepEqual(snapshot(), before);
});

test("assistant configure reports invalid fields without writing settings or calling a provider", () => {
  const file = path.join(fixtures, "invalid-ai.json");
  const settings = process.env.LITZIO_ASSISTANT_SETTINGS_FILE!;
  const before = fs.existsSync(settings) ? readFileSync(settings, "utf8") : undefined;
  for (const [field, value, reason] of [["provider", "bad", /codex, copilot/], ["responseLanguage", "bad", /ko, en, ja/], ["permissionMode", "bad", /opened-folders, read-only, full-access/], ["model", "", /non-empty/], ["reasoningEffort", "BAD", /lowercase/]] as const) {
    writeFileSync(file, JSON.stringify({ provider: "codex", model: "test", reasoningEffort: "low", [field]: value }));
    const result = runProcess(["assistant", "configure", "--file", file]);
    assert.equal(result.status, 1); assert.match(result.stderr, new RegExp(field)); assert.match(result.stderr, reason);
  }
  assert.equal(fs.existsSync(settings) ? readFileSync(settings, "utf8") : undefined, before);
});

test("compare returns shared JSON receipts without changing either file; rejects invalid input", () => {
  const before = path.join(fixtures, "compare-before.md"), after = path.join(fixtures, "compare-after.md");
  const a = nativeSource("## Title\n"), b = nativeSource("### Title\n");
  writeFileSync(before, a); writeFileSync(after, b);
  const result = run(["compare", before, after, "--json"]);
  assert.equal(result.status, 0, result.stderr);
  const comparison = JSON.parse(result.stdout);
  assert.equal(comparison.changes[0].kind, "changed");
  assert.deepEqual(comparison.receipt, { beforeRevision: textRevision(a), afterRevision: textRevision(b) });
  assert.equal(readFileSync(before, "utf8"), a); assert.equal(readFileSync(after, "utf8"), b);
  for (const args of [[before, after], [before, after, "--json", "--json"], [before, "missing.md", "--json"]]) {
    const failure = run(["compare", ...args]);
    assert.notEqual(failure.status, 0); assert.equal(failure.stdout, "");
  }
  writeFileSync(after, "<div>Unsupported HTML</div>");
  const failure = run(["compare", before, after, "--json"]);
  assert.notEqual(failure.status, 0); assert.equal(failure.stdout, "");
  assert.equal(readFileSync(after, "utf8"), "<div>Unsupported HTML</div>");
});

test("plugin CLI forwards authoring and registration consent without implicit approval", async t => {
  const help = run(["plugins", "scaffold", "--help"]);
  assert.equal(help.status, 0);
  assert.doesNotMatch(help.stdout, /(?:plugins |\|)(?:start|status|stop|result)\b/);
  assert.match(help.stdout, /publish <directory> --to <folder>/);
  assert.doesNotMatch(help.stdout, /publish (?:<directory>|--installed)[^|\n]*--track/);
  assert.match(help.stdout, /publish <github-url>[^|\n]*\[--track release\|branch\]/);
  assert.match(help.stdout, /dependencies <directory>\|bundle <directory>/);
  assert.match(help.stdout, /secret-status <id>\|secret-delete <id> <name>/);
  assert.match(help.stdout, /settings <id>\|settings <id> --file <json-file>/);
  assert.match(help.stdout, /--template greet\|screen\|chart/);
  const bodies: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (url: URL, init?: RequestInit) => {
    if (url.pathname === "/daemon/health") return new Response(JSON.stringify({ protocolVersion: DAEMON_PROTOCOL, instanceId: "instance" }));
    bodies.push(JSON.parse(init!.body as string));
    return new Response(JSON.stringify({ valid: false, errors: ["Missing handler: greet"], receipt: { outcome: "failure" } }));
  });
  assert.equal(await runCliAsync(["plugins", "scaffold", "C:/host/greeting", "--id", "local.greeting", "--host", "http://127.0.0.1:5180", "--json"]), 1);
  assert.equal(await runCliAsync(["plugins", "validate", "C:/host/greeting", "--host", "http://127.0.0.1:5180", "--json"]), 1);
  assert.deepEqual(bodies, [{ action: "scaffold", directory: "C:/host/greeting", id: "local.greeting" }, { action: "validate", directory: "C:/host/greeting" }]);
  await runCliAsync(["plugins", "scaffold", "--id", "local.default", "--host", "http://127.0.0.1:5180", "--json"]);
  assert.deepEqual(bodies.at(-1), { action: "scaffold", id: "local.default" });
  for (const template of ["greet", "screen", "chart"]) {
    await runCliAsync(["plugins", "scaffold", "C:/host/example", "--id", "local.example", "--template", template, "--host", "http://127.0.0.1:5180", "--json"]);
    assert.deepEqual(bodies.at(-1), { action: "scaffold", directory: "C:/host/example", id: "local.example", template });
    await runCliAsync(["plugins", "scaffold", "--id", "local.example", "--template", template, "--host", "http://127.0.0.1:5180", "--json"]);
    assert.deepEqual(bodies.at(-1), { action: "scaffold", id: "local.example", template });
  }
  const count = bodies.length;
  await runCliAsync(["plugins", "scaffold", "C:/host/example", "--id", "local.example", "--template", "unknown", "--host", "http://127.0.0.1:5180", "--json"]);
  assert.equal(bodies.length, count, "Unknown template must not reach the Host");
  await runCliAsync(["plugins", "install", "local.example", "--host", "http://127.0.0.1:5180", "--json"]);
  assert.deepEqual(bodies.at(-1), {action:"install",id:"local.example"});
  await runCliAsync(["plugins", "install", "C:/host/example", "--host", "http://127.0.0.1:5180", "--json"]);
  assert.deepEqual(bodies.at(-1), {action:"install",directory:"C:/host/example"});
  bodies.splice(count);
  const registrationId = "62fbf782-043e-4c03-8b20-60aaaf34b6da";
  for (const args of [["trust", "local.greeting", "--registration", registrationId], ["enable", "local.greeting", "--trust", "--registration", registrationId]]) {
    assert.equal(await runCliAsync(["plugins", ...args, "--host", "http://127.0.0.1:5180", "--json"]), 1);
  }
  assert.deepEqual(bodies.slice(count), [{ action: "trust", id: "local.greeting", registrationId }, { action: "enable", id: "local.greeting", trust: true, registrationId }]);
  const sent = bodies.length;
  for (const args of [["trust", "local.greeting"], ["enable", "local.greeting", "--trust"]]) assert.equal(await runCliAsync(["plugins", ...args, "--host", "http://127.0.0.1:5180", "--json"]), 1);
  assert.equal(bodies.length, sent, "missing registration cannot dispatch consent");
  for (const args of [["check-updates"], ["check-updates", "local.greeting"], ["update", "local.greeting"]]) {
    assert.equal(await runCliAsync(["plugins", ...args, "--host", "http://127.0.0.1:5180", "--json"]), 1, "a failure receipt exits with failure");
  }
  assert.deepEqual(bodies.slice(sent), [{ action: "check-updates" }, { action: "check-updates", id: "local.greeting" }, { action: "update", id: "local.greeting" }]);
  assert.equal(await runCliAsync(["plugins", "update", "--host", "http://127.0.0.1:5180", "--json"]), 1);
  assert.equal(bodies.length, sent + 3, "update without a plugin ID is not dispatched");
  const github = "https://github.com/acme/tools/tree/main/plugins/alpha";
  for (const args of [["install", github], ["install", github, "--track", "release"], ["register", github, "--track", "branch"], ["source-plugins", "https://github.com/acme/tools"]]) {
    assert.equal(await runCliAsync(["plugins", ...args, "--host", "http://127.0.0.1:5180", "--json"]), 1, "a failure receipt exits with failure");
  }
  assert.deepEqual(bodies.slice(sent + 3), [{ action: "install", source: github }, { action: "install", source: github, track: "release" },
    { action: "register", source: github, track: "branch" }, { action: "source-plugins", source: "https://github.com/acme/tools" }]);
  assert.equal(await runCliAsync(["plugins", "install", github, "--track", "latest", "--host", "http://127.0.0.1:5180", "--json"]), 1);
  assert.equal(bodies.length, sent + 7, "an unknown track is not dispatched");

  const source = "fixture-source", sha256 = "a".repeat(64);
  for (const options of [[], ["--replace", "--sha256", sha256]]) {
    await runCliAsync(["plugins", "install", "local.example", "--source", source, ...options, "--host", "http://127.0.0.1:5180", "--json"]);
  }
  assert.deepEqual(bodies.slice(sent + 7), [
    { action: "install", id: "local.example", source },
    { action: "install", id: "local.example", source, replace: true, sha256 },
  ]);
  await runCliAsync(["plugins", "install", "local.example", "--replace", "--host", "http://127.0.0.1:5180", "--json"]);
  assert.equal(bodies.length, sent + 9, "replacement requires a folder source");

});

test("plugin CLI reads only its own apply stages and keeps the JSON receipt", async t => {
  const origin = "http://127.0.0.1:5180";
  const skill = { id: "review", name: "litzio-plugin-fixture--example---review", displayName: "Example · Review" };
  const plugins = [{ id: "fixture.example", installedSkills: [skill] }, { id: "fixture.empty" }];
  const result = { id: "fixture.example", receipt: { outcome: "success" } };
  let observationId: string | undefined, reads = 0;
  t.mock.method(globalThis, "fetch", async (url: URL, init?: RequestInit) => {
    if (url.pathname === "/daemon/health") return Response.json({ protocolVersion: DAEMON_PROTOCOL, instanceId: "instance" });
    if (url.searchParams.has("progress")) {
      reads++;
      return Response.json({ applyProgress: [
        { requestId: "another-request", stages: ["dependencies"] },
        { requestId: observationId, stages: ["checking", "downloading", "replacing", "restarting"] },
      ] });
    }
    observationId = url.searchParams.get("observationId") ?? undefined;
    if (JSON.parse(init!.body as string).action === "list") return Response.json({ plugins });
    assert.deepEqual(JSON.parse(init!.body as string), { action: "update", id: "fixture.example" });
    return Response.json(result);
  });
  let stdout = "", stderr = "";
  t.mock.method(process.stdout, "write", (chunk: string) => { stdout += chunk; return true; });
  t.mock.method(process.stderr, "write", (chunk: string) => { stderr += chunk; return true; });
  const args = ["plugins", "update", "fixture.example", "--host", origin];
  assert.equal(await runCliAsync(args), 0);
  assert.ok(observationId);
  assert.equal(stderr, "Check source\nDownload\nReplace copy\nRestart\n");
  assert.deepEqual(JSON.parse(stdout), { target: origin, ...result });
  stdout = ""; stderr = "";
  assert.equal(await runCliAsync([...args, "--json"]), 0);
  assert.equal(observationId, undefined);
  assert.equal(reads, 1);
  assert.equal(stderr, "");
  assert.deepEqual(JSON.parse(stdout), { target: origin, ...result });
  const list = ["plugins", "list", "--host", origin];
  stdout = "";
  assert.equal(await runCliAsync([...list, "--json"]), 0);
  assert.deepEqual(JSON.parse(stdout).plugins, plugins);
  assert.equal(stderr, "");
  assert.equal(await runCliAsync(list), 0);
  assert.equal(stderr, `Installed skills: ${skill.name} (${skill.displayName})\n`);
});

test("statistics and assistant requests follow the shared daemon protocol", async t => {
  const host = ["--host", "https://target.example"];
  const requests: [string, string | null][] = [];
  t.mock.method(process.stdout, "write", () => true);
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    requests.push([`${init.method ?? "GET"} ${url.pathname}`, new Headers(init.headers).get("X-Litzio-Protocol")]);
    return Response.json({});
  });
  async function check(run: typeof runCliAsync, protocol: string) {
    assert.equal(await run(["local-write-statistics", ...host, "--json"]), 0);
    assert.equal(await run(["assistant", "conversations", ...host]), 0);
    assert.equal(await run(["assistant", "provider-log", "chat", "codex", ...host]), 0);
    assert.equal(await run(["assistant", "provider-login", "codex", "--terminal", ...host]), 0);
    assert.deepEqual(requests.splice(0), [
      ["GET /api/local-write-statistics", protocol],
      ["GET /api/assistant/conversations", protocol],
      ["POST /api/assistant/conversations", protocol],
      ["POST /api/assistant/provider-login", protocol],
    ]);
  }
  await check(runCliAsync, DAEMON_PROTOCOL);

  // Load a fresh CLI with only the shared version changed, so a literal cannot pass by coincidence.
  const nextProtocol = String(Number(DAEMON_PROTOCOL) + 1);
  const version = new URL("../../../apps/editor/shared/daemon-version.ts", import.meta.url);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const resolved = next(specifier, context);
      return resolved.url === version.href
        ? { shortCircuit: true, url: `data:text/javascript,export const DAEMON_PROTOCOL = "${nextProtocol}"` }
        : resolved;
    },
  });
  t.after(() => hooks.deregister());
  const cli = await import(new URL("../src/cli.ts?next-protocol", import.meta.url).href);
  await check(cli.runCliAsync, nextProtocol);
});

test("a provider CLI's finished run is reported even when the diagnostics after it fail", async t => {
  const run = { provider: "copilot", action: "update", status: "succeeded", output: "Updated" };
  let stdout = "", stderr = "";
  t.mock.method(process.stdout, "write", (chunk: string) => { stdout += chunk; return true; });
  t.mock.method(process.stderr, "write", (chunk: string) => { stderr += chunk; return true; });
  t.mock.method(globalThis, "fetch", async (url: URL) => url.pathname === "/api/assistant/diagnostics"
    ? Response.json({ error: "Copilot ACP request timed out." }, { status: 400 }) : Response.json(run));
  const host = ["--host", "https://target.example"];
  assert.equal(await runCliAsync(["assistant", "provider-update", "copilot", ...host]), 0);
  assert.deepEqual(JSON.parse(stdout), { provider: "copilot", update: run });
  assert.equal(stderr, "Could not read the diagnostics after the update: Copilot ACP request timed out.\n");
  // `--check` asks for the diagnostics themselves.
  stdout = "";
  assert.equal(await runCliAsync(["assistant", "provider-update", "copilot", "--check", ...host]), 1);
  assert.equal(stdout, "");
});

test("assistant file-change-compare passes the recorded target and returns the Host comparison", async t => {
  const origin = "https://target.example";
  const args = ["assistant", "file-change-compare", "chat", "turn", "C:/shared/a b.md", "--host", origin, "--json"];
  const comparison = { before: "old", after: "current", sourceOnly: true, changed: false, missing: false };
  let output = "", error = "", unavailable = false;
  t.mock.method(process.stdout, "write", (chunk: string) => { output += chunk; return true; });
  t.mock.method(process.stderr, "write", (chunk: string) => { error += chunk; return true; });
  const requests = t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    assert.equal(url.origin, origin);
    if (url.pathname === "/daemon/health") return Response.json({ protocolVersion: DAEMON_PROTOCOL, instanceId: "instance" });
    assert.equal(url.pathname, "/api/assistant/conversations");
    assert.equal(new Headers(init.headers).get(DAEMON_INSTANCE_HEADER), "instance");
    assert.deepEqual(JSON.parse(String(init.body)), { action: args[1], id: args[2], turnId: args[3], path: args[4] });
    return unavailable ? Response.json({ error: "Change unavailable" }, { status: 400 }) : Response.json(comparison);
  });
  assert.equal(await runCliAsync([...args, "--host", origin]), 1);
  assert.match(error, /Specify --host only once/);
  assert.equal(requests.mock.callCount(), 0);
  assert.equal(await runCliAsync(args), 0);
  assert.deepEqual(JSON.parse(output), comparison);
  unavailable = true;
  error = "";
  assert.equal(await runCliAsync(args.slice(0, -1)), 1);
  assert.match(error, /Change unavailable/);
});

test("plugin CLI exposes official source results and publication removal receipts", async t => {
  const origin = "http://127.0.0.1:5180";
  const source = { sourceId: "a".repeat(64), path: "https://example.invalid/official/", official: true };
  const cases = [
    { args: ["sources", "list"], body: { action: "source-list" }, result: { sources: [source] }, exit: 0 },
    { args: ["sources", "show", source.sourceId], body: { action: "source-show", source: source.sourceId },
      result: { sourceId: source.sourceId, official: true, plugins: [] }, exit: 0 },
    { args: ["about", "local.example"], body: { action: "about", id: "local.example" },
      result: { about: { intro: { images: [{ caption: "Example", mime: "image/png" }] },
        overview: { source: "overview", markdown: "![Plot](plot.png)", images: [{ file: "plot.png", mime: "image/png" }] } } }, exit: 0 },
    { args: ["about", "local.example", "--source", source.sourceId], body: { action: "about", id: "local.example", source: source.sourceId },
      result: { about: null }, exit: 0 },
    { args: ["sources", "publications", "C:/shared/plugins"], body: { action: "source-publications", source: "C:/shared/plugins" },
      result: { publications: { local: { available: true, sha256: "saved", sourceChanged: true, originChanged: false }, missing: { available: false }, catalog: {} } }, exit: 0 },
    { args: ["sources", "publications", source.sourceId], body: { action: "source-publications", source: source.sourceId },
      result: { code: "source_read_only", error: "Web plugin sources are read-only." }, exit: 1 },
    { args: ["sources", "remove", source.sourceId], body: { action: "source-remove", source: source.sourceId },
      result: { code: "source_official", error: "The official plugin source cannot be removed." }, exit: 1 },
    { args: ["install", "local.example", "--source", source.sourceId],
      body: { action: "install", id: "local.example", source: source.sourceId }, result: { id: "local.example" }, exit: 0 },
    { args: ["unpublish", "local.example", "--from", "C:/shared/plugins"],
      body: { action: "unpublish", id: "local.example", source: "C:/shared/plugins" },
      result: { entry: { id: "local.example" }, unreferencedBundles: 1, unreferencedFiles: ["example"] }, exit: 0 },
    { args: ["cleanup-bundles", "file1", "file2", "--from", source.sourceId],
      body: { action: "cleanup-bundles", files: ["file1", "file2"], source: source.sourceId },
      result: { unreferencedBundles: 1, unreferencedFiles: ["file2"] }, exit: 0 },
    { args: ["storage-clear", "local.example", "--if-unregistered"],
      body: { action: "storage-clear", unregisteredId: "local.example" },
      result: { code: "plugin_already_registered" }, exit: 1 },
  ];
  let output = "";
  t.mock.method(process.stdout, "write", (chunk: string) => { output += chunk; return true; });
  for (const { args, body, result, exit } of cases) {
    const reply = { ...result, receipt: { outcome: exit ? "failure" : "success" } };
    const fetch = t.mock.method(globalThis, "fetch", async (url: URL, init?: RequestInit) => {
      if (url.pathname === "/daemon/health") return Response.json({ protocolVersion: DAEMON_PROTOCOL, instanceId: "instance" });
      assert.equal(url.pathname, "/api/plugins");
      assert.equal(new Headers(init!.headers).get(DAEMON_INSTANCE_HEADER), "instance");
      assert.deepEqual(JSON.parse(init!.body as string), body);
      if (body.action === "about" && !body.source) {
        return Response.json({ ...reply, about: { intro: { images: [{ caption: "Example", mime: "image/png", base64: "hidden" }] },
          overview: { source: "overview", markdown: "![Plot](plot.png)", images: [{ file: "plot.png", mime: "image/png", base64: "hidden" }] } } });
      }
      return Response.json(reply);
    });
    try {
      output = "";
      assert.equal(await runCliAsync(["plugins", ...args, "--host", origin, "--json"]), exit);
      assert.deepEqual(JSON.parse(output), { target: origin, ...reply });
    } finally { fetch.mock.restore(); }
  }
});

test("plugin CLI forwards management requests and refuses malformed arguments before the Host", async t => {
  const deadlines = new Map<AbortSignal, number>();
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    const signal = new AbortController().signal;
    deadlines.set(signal, ms);
    return signal;
  });
  const settings = path.join(fixtures, "plugin-settings.json"); writeFileSync(settings, JSON.stringify({ folder: "notes" }));
  const host = ["--host", "http://127.0.0.1:5180", "--json"], bodies: unknown[] = [];
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: URL, init?: RequestInit) => {
    calls++;
    if (url.pathname === "/daemon/health") return new Response(JSON.stringify({ protocolVersion: DAEMON_PROTOCOL, instanceId: "instance" }));
    const body = JSON.parse(init!.body as string);
    assert.equal(url.pathname, ["file-actions", "notifications", "check-screen"].includes(body.action) ? "/api/plugin-screens" : "/api/plugins");
    if (["disable", "unregister", "secret-delete", "settings", "secret-status"].includes(body.action)) {
      const query = body.action === "secret-status" || (body.action === "settings" && !body.settings);
      assert.equal(deadlines.get(init!.signal!), query ? 30_000 : 600_000);
    }
    bodies.push(body);
    if (body.capture) return Response.json({ errors: [{ kind: "render", message: "failed" }],
      capture: body.plugin === "browser" ? { unavailable: "not_desktop", message: "No Desktop" } :
        { png: "iVBORw0KGgo=", width: 32, height: 24, theme: "dark" } });
    if (body.action === "check-screen" && body.plugin === "missing") {
      return Response.json({ code: "screen_unavailable", error: "No screen.", receipt: { outcome: "refused" } }, { status: 400 });
    }
    return new Response(JSON.stringify({ receipt: { outcome: "success" } }));
  });
  let output = ""; t.mock.method(process.stdout, "write", (chunk: string) => { output += chunk; return true; });
  const forwarded: [string[], unknown][] = [
    [["list"], { action: "list" }], [["register", "C:/host/example"], { action: "register", directory: "C:/host/example" }],
    [["notifications"], { action: "notifications" }],
    [["check-screen", "local.example"], { action: "check-screen", plugin: "local.example", screen: "main" }],
    [["check-screen", "local.example", "--file", "C:/sample/a.csv", "--screen", "chart"],
      { action: "check-screen", plugin: "local.example", screen: "chart", file: "C:/sample/a.csv" }],
    [["mirror", "--all", "--to", "C:/host/team"], { action: "mirror", to: "C:/host/team", ids: "all" }],
    [["file-actions", "C:/sample/File.DOCX"], { action: "file-actions", path: "C:/sample/File.DOCX" }],
    [["bundle", "C:/host/example"], { action: "bundle", directory: "C:/host/example" }],
    [["dependencies", "C:/host/example"], { action: "dependencies", directory: "C:/host/example" }],
    ...["enable", "disable", "reload", "unregister", "secret-status", "settings"].map(action => [[action, "local.example"], { action, id: "local.example" }] as [string[], unknown]),
    [["secret-delete", "local.example", "token"], { action: "secret-delete", id: "local.example", name: "token" }],
    [["settings", "local.example", "--file", settings], { action: "settings", id: "local.example", settings: { folder: "notes" } }]];
  for (const [args, body] of forwarded) {
    assert.equal(await runCliAsync(["plugins", ...args, ...host]), 0, args.join(" "));
    assert.deepEqual(bodies.at(-1), body);
  }
  output = "";
  assert.equal(await runCliAsync(["plugins", "check-screen", "missing", ...host]), 1);
  assert.equal(JSON.parse(output).code, "screen_unavailable");
  assert.equal(JSON.parse(output).error, "No screen.");
  const file = path.join(fixtures, "captures", "tab.png");
  const capture = async (plugin: string, target: string) => {
    output = "";
    assert.equal(await runCliAsync(["plugins", "check-screen", plugin, "--capture", target, ...host]), 0);
    assert.deepEqual(bodies.at(-1), { action: "check-screen", plugin, screen: "main", capture: true });
    assert.doesNotMatch(output, /iVBOR/);
    const result = JSON.parse(output);
    assert.equal(result.errors[0].kind, "render");
    return result.capture;
  };
  assert.deepEqual(await capture("local.example", path.relative(process.cwd(), file)),
    { path: file, width: 32, height: 24, theme: "dark" });
  writeFileSync(file, "previous");
  assert.equal((await capture("browser", file)).unavailable, "not_desktop");
  assert.equal(readFileSync(file, "utf8"), "previous");
  await capture("local.example", file);
  assert.equal(readFileSync(file).toString("base64"), "iVBORw0KGgo=");
  assert.equal((await capture("local.example", path.join(settings, "file.png"))).unavailable, "write_failed");
  const usage = /^Error: plugins list\|notifications\|file-actions <path>\|install <directory-or-id>\|/;
  const registrationId = "62fbf782-043e-4c03-8b20-60aaaf34b6da";
  calls = 0;
  for (const [args, reason] of [
    [["plugins", "list", "--json"], /Specify --json only once/],
    [["plugins", "sources", "publications", "--unknown"], usage],
    [["plugins", "about", "local.example", "--source"], usage],
    [["plugins"], usage], [["plugins", "list", "extra"], usage], [["plugins", "constructor", "x"], usage], [["plugins", "secret-delete", "local.example"], usage],
    [["plugins", "settings", "local.example", "--input", settings], usage], [["operation", "list"], usage],
    [["plugins", "check-screen", "local.example", "--screen"], usage],
    [["plugins", "check-screen", "local.example", "--capture"], usage],
    [["plugins", "check-screen", "local.example", "--capture", "file.jpg"], /\.png/],
    [["plugins", "check-screen", "local.example", "--capture", "a.png", "--capture", "b.png"], usage],
    [["plugins", "check-screen", "local.example", "--file", "one", "--file", "two"], usage],
    [["plugins", "notifications", "extra"], usage], [["plugins", "file-actions"], usage], [["plugins", "file-actions", "A.docx", "B.docx"], usage],
    [["operation", "invoke", "local.example.read"], /^Error: operation invoke <id> --input <json-file>$/],
    [["plugins", "trust", "local.example", "--registration", registrationId, "--registration", registrationId], /^Error: Duplicate plugin trust option$/],
    [["plugins", "enable", "local.example", "--digest", "abc"], /^Error: Invalid plugin trust option$/]] as [string[], RegExp][]) {
    output = "";
    assert.equal(await runCliAsync([...args, ...host]), 1, args.join(" "));
    const result = JSON.parse(output);
    assert.equal(result.outcome, "failure"); assert.match(result.reason, reason);
  }
  assert.equal(calls, 0, "malformed arguments never reach the Host");
});


test("operation CLI preserves Host failure kind and read advice without replay", async t => {
  const root = mkdtempSync(path.join(tmpdir(), "litzio-operation-cli-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const input = path.join(root, "input.json"); writeFileSync(input, JSON.stringify({ text: "한글\uFFFD" }));
  const { PLUGIN_ERROR_MESSAGES } = await import("@litzio/plugin-sdk");
  const failure = { errorKind: "auth", error: PLUGIN_ERROR_MESSAGES.auth, receipt: { outcome: "failure" } };
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: URL, init?: RequestInit) => {
    if (url.pathname === "/daemon/health") return new Response(JSON.stringify({ protocolVersion: DAEMON_PROTOCOL, instanceId: "instance" }));
    calls++; assert.deepEqual(JSON.parse(init!.body as string), { action: "invoke", operation: "local.example.read", input: { text: "한글\uFFFD" } });
    return new Response(JSON.stringify(failure));
  });
  let output = ""; t.mock.method(process.stdout, "write", (chunk: string) => { output += chunk; return true; });
  assert.equal(await runCliAsync(["operation", "invoke", "local.example.read", "--input", input, "--host", "http://127.0.0.1:5180", "--json"]), 1);
  assert.deepEqual(JSON.parse(output), { target: "http://127.0.0.1:5180", ...failure });
  assert.equal(calls, 1);
});

test("inspect preserves Core inline content at every native location", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-inline-read-"));
  const file = path.join(dir, "sample.md");
  const rich = "**bold** *italic* {sup}`2` {sub}`n` $x$ `code` [link](https://example.com) {ref}`section`";
  const source = `---\nnumbering:\n  endnotes: label\n---\n\n(section)=\n# ${rich}\n\n${rich}[^n]\n\n> ${rich}\n\n:::{note}\n${rich}\n:::\n\n- ${rich}\n  - Nested $y$\n\n:::{table} ${rich}\n:label: tbl\n\n| Value |\n| --- |\n| ${rich}[^n] |\n:::\n\n:::{figure} ./image.png\n${rich}\n:::\n\n[^n]: ${rich}\n`;
  try {
    writeFileSync(file, source);
    const model = getEditableDocument(parse(source));
    const result = run(["inspect", file, "--format", "json"]);
    assert.equal(result.status, 0, result.stderr);
    const { nodes, endnoteNumbering } = JSON.parse(result.stdout);
    assert.equal(endnoteNumbering, "label");
    for (const block of model.blocks) {
      const node = nodes.find((n: any) => JSON.stringify(n.path) === JSON.stringify(block.path));
      if ("content" in block) assert.deepEqual(node.content, block.content);
      if (block.block === "list") assert.deepEqual(node.items, block.items);
      if (block.block === "table") {
        assert.deepEqual(node.caption, block.caption);
        for (const row of block.rows) for (const cell of row.cells)
          assert.deepEqual(nodes.find((n: any) => JSON.stringify(n.path) === JSON.stringify(cell.path)).content, cell.content);
      }
      if (block.block === "figure") assert.deepEqual(nodes.find((n: any) => n.type === "caption" && JSON.stringify(n.path) === JSON.stringify(block.caption.path)).content, block.caption.content);
    }
    const blocks = model.blocks.map(block => {
      const node = nodes.find((n: any) => JSON.stringify(n.path) === JSON.stringify(block.path));
      if (block.block === "table") return { kind: "table", label: node.label, caption: node.caption,
        rows: block.rows.map(row => row.cells.map(cell => nodes.find((n: any) => JSON.stringify(n.path) === JSON.stringify(cell.path)).content)) };
      if (block.block === "figure") return { kind: "figure", imageUrl: node.imageUrl, imageAlt: node.imageAlt,
        caption: nodes.find((n: any) => JSON.stringify(n.path) === JSON.stringify(block.caption.path)).content };
      const { type: kind, path, text, editable, section, numbers, headingNumber, referenceText, captionNumberText, displayNumber, ...fields } = node;
      return { kind, ...fields };
    });
    const input = path.join(dir, "input.json"), rebuilt = path.join(dir, "rebuilt.md");
    writeFileSync(input, JSON.stringify({ authoring: { endnoteNumbering, inputs: [{ key: "read", blocks }] } }));
    const created = runProcess(["create", rebuilt, "--input", input, "--format", "json"]);
    assert.equal(created.status, 0, created.stderr);
    assert.equal(readFileSync(rebuilt, "utf8"), serialize(parse(source)));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("structured CLI writes report normalization of the pre-edit source", () => {
  const file = path.join(fixtures, "normalization.md");
  const operations = path.join(fixtures, "normalization.json");
  const source = "# Heading ###\n\nBody.\n";
  writeFileSync(operations, JSON.stringify([{ command: "replace-text", from: "Heading", to: "Revised" }]));
  for (const [command, ...flags] of [
    ["format"],
    ["replace-text", "--from", "Heading", "--to", "Revised"],
    ["apply-batch", "--operations", operations],
  ]) {
    writeFileSync(file, source);
    const result = run([command!, file, ...flags, "--format", "json"]);
    assert.equal(result.status, 0, result.stderr);
    const written = readFileSync(file, "utf8");
    assert.equal(written, command === "format" ? "# Heading\n\nBody.\n" : "# Revised\n\nBody.\n");
    const receipt = JSON.parse(result.stdout);
    assert.equal(receipt.normalizedLineCount, 1);
    assert.equal(receipt.revision, textRevision(written));
    assert.equal(JSON.parse(run(["format", file, "--format", "json"]).stdout).normalizedLineCount, 0);
    assert.equal(readFileSync(file, "utf8"), written);
  }
  writeFileSync(file, source.replaceAll("\n", "\r\n"));
  const text = run(["format", file]);
  assert.equal(text.status, 0, text.stderr);
  assert.equal(text.stdout, "Normalized Markdown lines: 3\n");
});

// Public SDK/CLI integration: byte parity, locator parity and conflicts, without new subprocesses.
for (const [command, action, extra] of [
  ["workflows", "start", ["--input", "a", "--input=b"]],
  ["highlight-sets", "delete", ["--if-revision", "other"]],
] as const) {
  test(`${command} rejects duplicate options before Host contact and distinguishes lost writes`, async t => {
    const origin = "https://target.example";
    const args = [command, action, "id", "--host", origin, "--json"];
    if (command === "highlight-sets") args.push("--if-revision", "rev");
    let output = "";
    t.mock.method(process.stdout, "write", (chunk: string) => { output += chunk; return true; });
    let protocol = "wrong";
    const requests: { url: URL; init: RequestInit }[] = [];
    t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
      requests.push({ url, init });
      if (url.pathname === "/daemon/health") return Response.json({ protocolVersion: protocol, instanceId: "instance" });
      throw new Error("lost response");
    });
    for (const flags of [["--host=https://other.example"], ["--json"], extra]) {
      output = "";
      assert.equal(await runCliAsync([...args, ...flags]), 1);
      assert.equal(requests.length, 0);
      assert.equal(JSON.parse(output).reason, `Error: Specify ${flags[0]!.split("=")[0]} only once.`);
    }
    output = "";
    assert.equal(await runCliAsync(args), 1);
    assert.equal(JSON.parse(output).outcome, "failure");
    assert.equal(requests.length, 1);
    protocol = DAEMON_PROTOCOL;
    output = "";
    assert.equal(await runCliAsync(args), 1);
    assert.equal(JSON.parse(output).outcome, "uncertain");
    assert.equal(requests.length, 3);
    assert.equal(requests[2]!.init.method, "POST");
    for (const { url, init } of requests) {
      assert.equal(url.origin, origin);
      const headers = new Headers(init.headers);
      assert.equal(headers.get("X-Litzio-Protocol"), DAEMON_PROTOCOL);
      if (init.method === "POST") assert.equal(headers.get(DAEMON_INSTANCE_HEADER), "instance");
    }
  });
}

test("Node document SDK shares CLI inspect and canonical edit results", () => {
  const sdkFile = path.join(fixtures, "sdk.md");
  const cliFile = path.join(fixtures, "cli.md");
  const source = nativeSource("# Heading\n\nFirst paragraph.\n\nSecond paragraph.\n");
  const edits = [
    { args: ["merge-paragraph", "--path", "3"], change: (d: Document) => mergeParagraphWithPrevious(d, [3]) },
    { args: ["split-paragraph", "--path", "2", "--offset", "5"], change: (d: Document) => splitParagraph(d, [2], 5) },
    { args: ["update-heading-level", "--path", "1", "--from", "1", "--to", "2"], change: (d: Document) => updateHeadingLevel(d, [1], 1, 2) },
    { args: ["remove-block", "--at", "3"], change: (d: Document) => removeBlock(d, 3) },
    { args: ["insert-block", "--at", "3", "--text", "Inserted"], change: (d: Document) => insertParagraph(d, 3, "Inserted") },
  ];
  for (const { args: [command, ...flags], change } of edits) {
    writeFileSync(sdkFile, source); writeFileSync(cliFile, source);
    const snapshot = readDocument(sdkFile);
    const inspected = JSON.parse(run(["inspect", cliFile, "--format", "json"]).stdout);
    assert.equal(snapshot.revision, inspected.revision);
    assert.deepEqual(JSON.parse(JSON.stringify(machineNodes(getEditableDocument(snapshot.document)))), inspected.nodes);
    const result = writeDocument(sdkFile, change(snapshot.document), snapshot.revision);
    const cli = run([command, cliFile, ...flags, "--if-revision", snapshot.revision]);
    assert.equal(cli.status, 0, cli.stderr);
    assert.deepEqual(readFileSync(sdkFile), readFileSync(cliFile));
    assert.equal(result.revision, JSON.parse(run(["inspect", cliFile, "--format", "json"]).stdout).revision);
    writeFileSync(sdkFile, source + "External edit.\n");
    const external = readFileSync(sdkFile);
    assert.throws(() => writeDocument(sdkFile, snapshot.document, snapshot.revision), FileChangedError);
    assert.deepEqual(readFileSync(sdkFile), external);
  }
});


test("document status CLI connects inspect, mutation, batch and authoring", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-status-"));
  try {
    const file = path.join(dir, "document.md");
    const input = path.join(dir, "input.json");
    writeFileSync(input, JSON.stringify({authoring: {status: "draft", inputs: [{key: "body", blocks: [{kind: "paragraph", text: "Body."}]}]}}));
    const created = runProcess(["create", file, "--input", input]);
    assert.equal(created.status, 0, created.stderr);
    const inspect = () => JSON.parse(run(["inspect", file, "--format", "json"]).stdout);
    assert.equal(inspect().status, "draft");
    assert.equal(run(["update-status", file, "--value", "review"]).status, 0);
    assert.equal(inspect().status, "review");
    const before = readFileSync(file, "utf8");
    assert.notEqual(run(["update-status", file, "--value", "invalid"]).status, 0);
    assert.equal(readFileSync(file, "utf8"), before);
    writeFileSync(input, JSON.stringify([{command: "update-status", value: "approved"}]));
    assert.equal(run(["apply-batch", file, "--operations", input]).status, 0);
    assert.equal(inspect().status, "approved");
    writeFileSync(input, JSON.stringify([{command: "update-status", remove: true}]));
    assert.equal(run(["apply-batch", file, "--operations", input]).status, 0);
    assert.equal(inspect().status, null);
    assert.equal(run(["update-status", file, "--value", "draft"]).status, 0);
    assert.equal(run(["update-status", file, "--remove"]).status, 0);
    assert.equal(inspect().status, null);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test("CLI edits table notes and cell breaks through the shared write path", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litzio-table-notes-"));
  const file = path.join(dir, "table.md");
  const before = path.join(dir, "before.md");
  const source = nativeSource("| Measurement condition |\n| ---- |\n| Calibrated threshold |\n");
  writeFileSync(file, source);
  writeFileSync(before, source);
  try {
    for (const [command, ...args] of [
      ["update-table-cell", "--path", "1,1,0", "--text", "Calibrated\nthreshold"],
      ["insert-table-note", "--path", "1", "--at", "0", "--text", "a. First"],
      ["insert-table-note", "--path", "1", "--at", "1", "--text", "b. Second"],
      ["update-table-note", "--path", "1", "--at", "1", "--text", "b. Updated"],
      ["move-table-note", "--path", "1", "--from", "1", "--to", "0"],
      ["remove-table-note", "--path", "1", "--at", "1"],
    ]) {
      const result = run([command, file, ...args]);
      assert.equal(result.status, 0, result.stderr);
    }
    const inspected = run(["inspect", file, "--format", "json"]);
    const [table, , cell] = JSON.parse(inspected.stdout).nodes;
    assert.deepEqual(table.notes, [[{ kind: "text", text: "b. Updated" }]]);
    assert.deepEqual(cell.content, [{ kind: "text", text: "Calibrated" }, { kind: "break" }, { kind: "text", text: "threshold" }]);
    const compared = run(["compare", before, file, "--json"]);
    assert.equal(compared.status, 0, compared.stderr);
    assert.match(compared.stdout, /notes/);
    assert.match(compared.stdout, /break/);
    const saved = readFileSync(file, "utf8");
    const failed = run(["remove-table-note", file, "--path", "1", "--at", "1", "--dry-run", "--format", "json"]);
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /note index is out of range/);
    assert.equal(readFileSync(file, "utf8"), saved);
    writeFileSync(before, saved.replace("b. Updated", "- A list in the note position"));
    const checked = run(["check", before, "--format", "json"]);
    assert.equal(checked.status, 1);
    assert.equal(JSON.parse(checked.stdout).error.code, "native-content");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

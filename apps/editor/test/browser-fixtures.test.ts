import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import type { Page } from "@playwright/test";
import { parse, serialize, getEditableDocument, validateStructure, unresolvedReferences, citationReport, type InlineContent, type ListContent } from "@litzio/core";
import { prepareBrowserFixtures, REPOSITORY_ROOT, SCRATCH_DIRS, SOURCE_DIRS } from "./browser/fixtures.ts";
import { NOTIFICATION_SCENARIOS, HTTP_SCENARIOS, selectBrowserScenarios, STABLE_SCENARIOS } from "./browser/scenarios.ts";
import { classifyConsoleErrors, collectScenarioErrors } from "./browser/console-errors.ts";
import { browserHostEnvironment } from "./browser/host-environment.ts";
import { hostPaths } from "../server/host-paths.ts";

test("owned browser Hosts isolate persisted settings and app paths between runs", () => {
  const first = browserHostEnvironment({}), second = browserHostEnvironment({});
  try {
    const paths = [first, second].map(run => hostPaths({ packaged: true }, run.env));
    mkdirSync(path.dirname(paths[0].settingsFile("plugins")), { recursive: true });
    writeFileSync(paths[0].settingsFile("plugins"), "previous run");
    assert.notEqual(paths[0].settingsFile("plugins"), paths[1].settingsFile("plugins"));
    assert.equal(existsSync(paths[1].settingsFile("plugins")), false);
    for (const key of ["LITZIO_DAEMON_DIR", "LITZIO_PLUGINS_SETTINGS_FILE", "LITZIO_ASSISTANT_CWD", "LITZIO_ASSISTANT_SETTINGS_FILE", "LITZIO_RESET_DIR"] as const) {
      assert.notEqual(first.env[key], second.env[key]);
      assert.ok(path.relative(first.env.LITZIO_BROWSER_DAEMON_DIR!, first.env[key]!).startsWith("..") === false);
    }
  } finally { first.cleanup(); second.cleanup(); }
  assert.equal(existsSync(first.env.LITZIO_BROWSER_DAEMON_DIR!), false);
  assert.equal(existsSync(second.env.LITZIO_BROWSER_DAEMON_DIR!), false);
});

test("browser cleanup preserves explicit Host data and never owns an external server", () => withTmp(directory => {
  const file = path.join(directory, "plugin-jobs.json");
  writeFileSync(file, "keep");
  const host = browserHostEnvironment({ LITZIO_DATA_DIR: directory });
  assert.equal(host.env.LITZIO_DATA_DIR, directory);
  try {
    // The assistant launcher can leave a directory link under Host-owned scratch.
    symlinkSync(directory, path.join(host.env.LITZIO_BROWSER_DAEMON_DIR!, "external"),
      process.platform === "win32" ? "junction" : "dir");
  } finally { host.cleanup(); }
  assert.equal(readFileSync(file, "utf8"), "keep");
  const external = browserHostEnvironment({ LITZIO_BROWSER_URL: "http://127.0.0.1:1234", LITZIO_DATA_DIR: directory });
  assert.deepEqual(external.env, {});
  external.cleanup();
  assert.equal(readFileSync(file, "utf8"), "keep");
}));

test("browser cleanup refuses a replaced directory even at its original temporary path", () => {
  const host = browserHostEnvironment({});
  const directory = host.env.LITZIO_BROWSER_DAEMON_DIR!;
  const moved = `${directory}-moved`;
  renameSync(directory, moved);
  mkdirSync(directory);
  const sentinel = path.join(directory, "unowned.txt");
  writeFileSync(sentinel, "keep");
  try {
    assert.throws(() => host.cleanup(), /Refusing to remove/);
    assert.equal(readFileSync(sentinel, "utf8"), "keep");
  } finally {
    // Remove only the known sentinel/replacement, then restore the owned identity.
    rmSync(sentinel);
    rmdirSync(directory);
    renameSync(moved, directory);
    host.cleanup();
  }
});

test("fault injection permits only its expected network failures", () => {
  const missingThread = "Failed to load resource: the server responded with a status of 404 (Not Found) @ http://127.0.0.1:5173/api/assistant/conversations";
  const unloaded = missingThread.replace("404 (Not Found)", "400 (Bad Request)");
  const missingSkills = "Failed to load resource: the server responded with a status of 503 (Service Unavailable) @ http://127.0.0.1:5173/api/assistant/skills?provider=codex";
  const lostResponse = missingThread.replace("404 (Not Found)", "503 (Service Unavailable)");
  const failedSettings = "Failed to load resource: the server responded with a status of 503 (Service Unavailable) @ http://127.0.0.1:5173/api/assistant/settings";
  const failedUsage = failedSettings.replace("/settings", "/diagnostics?provider=codex&summary=account-usage");
  const unavailableModels = failedSettings.replace("/settings", "/models");
  const copilot = unavailableModels + "?provider=copilot";
  const preferredCopilot = copilot + "&cache=prefer";
  const preferredCodex = unavailableModels + "?provider=codex&cache=prefer";
  const settingsFailures = [failedSettings, failedSettings, failedSettings, failedSettings, copilot, preferredCopilot, preferredCopilot];
  const expectedByScenario = {
    assistant: [missingSkills, lostResponse, failedUsage, preferredCodex],
    "assistant-settings": settingsFailures,
    "assistant-ready": [missingThread, missingThread, missingThread, unloaded + "?id=new", unloaded + "?id=c", unloaded + "?id=c", preferredCopilot],
    "assistant-history": [missingThread, lostResponse, preferredCodex],
  };
  for (const [scenario, expected] of Object.entries(expectedByScenario)) {
    assert.deepEqual(classifyConsoleErrors(scenario, expected).unexpected, []);
    assert.deepEqual(classifyConsoleErrors(scenario, expected).missing, []);
    assert.equal(classifyConsoleErrors(scenario, []).missing.length, new Set(expected).size);
  }
  const unexpectedThreadFailure = missingThread.replace("404 (Not Found)", "500 (Internal Server Error)");
  assert.deepEqual(classifyConsoleErrors("assistant-history", [unexpectedThreadFailure]).unexpected, [unexpectedThreadFailure]);
  const unexpectedUndoConflict = missingThread.replace("404 (Not Found)", "400 (Bad Request)");
  assert.deepEqual(classifyConsoleErrors("assistant", [unexpectedUndoConflict]).unexpected, [unexpectedUndoConflict]);
  // A rule with a maximum expects that many failures only: another one is unexpected.
  const refusedSave = "Failed to load resource: the server responded with a status of 400 (Bad Request) @ http://127.0.0.1:1/api/document";
  assert.deepEqual(classifyConsoleErrors("clipboard-label-paste", [refusedSave]).unexpected, []);
  assert.deepEqual(classifyConsoleErrors("clipboard-label-paste", [refusedSave, refusedSave]).unexpected, [refusedSave]);

  assert.deepEqual(classifyConsoleErrors("assistant-settings", settingsFailures).unexpected, []);
  assert.deepEqual(classifyConsoleErrors("assistant-settings", [...settingsFailures, failedSettings]).unexpected, [failedSettings]);
  for (const wrong of [copilot, unavailableModels, unavailableModels + "?provider=ollama"]) {
    const result = classifyConsoleErrors("assistant-settings", [...settingsFailures.slice(0, -1), wrong]);
    assert.deepEqual(result.unexpected, [wrong]);
    assert.equal(result.missing.length, 1);
  }
  const wrongThread = unloaded + "?id=other";
  assert.deepEqual(classifyConsoleErrors("assistant-ready", [wrongThread]).unexpected, [wrongThread]);
});

test("folder restoration permits only the remembered missing root", () => {
  const failure = "Failed to load resource: the server responded with a status of 400 (Bad Request) @ http://127.0.0.1:5173/api/folder?";
  const root = path.join(REPOSITORY_ROOT, "tmp", "folder-navigation", "missing-folder");
  const missing = failure + new URLSearchParams({ root, metadata: "0" });
  const other = failure + "root=other&metadata=0";
  for (const scenario of ["folder-memory", "folder-memory-restoration"]) {
    assert.deepEqual(classifyConsoleErrors(scenario, [missing]).unexpected, []);
    assert.deepEqual(classifyConsoleErrors(scenario, [missing]).missing, []);
    const result = classifyConsoleErrors(scenario, [other]);
    assert.deepEqual(result.unexpected, [other]);
    assert.equal(result.missing.length, 1);
  }
});

test("only non-Windows tab restoration may reject the alternate separators once", () => {
  const request = "Failed to load resource: the server responded with a status of 400 (Bad Request) @ http://127.0.0.1:5173/api/document?path=";
  const file = path.join(REPOSITORY_ROOT, "tmp", "document-tabs", "technical-1.md");
  const original = request + encodeURIComponent(file);
  const alternate = request + encodeURIComponent(file.replaceAll(path.sep, path.sep === "/" ? "\\" : "/"));
  const result = classifyConsoleErrors("document-tab-startup", [original, alternate, alternate]);
  assert.deepEqual(result.unexpected, process.platform === "win32" ? [original, alternate, alternate] : [original, alternate]);
});

const failedSave = "Failed to load resource: the server responded with a status of 500 (Internal Server Error) @ http://127.0.0.1:5173/api/document";

// Playwright reports each event on both the page and its persistent context.
function browserWindows() {
  const context = new EventEmitter();
  const targets = new Map<Page, string>();
  function open(opener?: EventEmitter) {
    const page = Object.assign(new EventEmitter(), { context: () => context });
    context.emit("page", page);
    opener?.emit("popup", page);
    return {
      page,
      collect: (scenario = "quiet-document") => collectScenarioErrors(page as unknown as Page, scenario, targets),
      expectAt: (url: string) => targets.set(page as unknown as Page, url),
      exception(message = "first script") {
        const error = new Error(message);
        context.emit("weberror", { page: () => page, error: () => error });
        page.emit("pageerror", error);
      },
      failedRequest(failure = failedSave) {
        const [text, url] = failure.split(" @ ");
        const message = { page: () => page, type: () => "error", text: () => text, location: () => ({ url }) };
        page.emit("console", message);
        context.emit("console", message);
      },
    };
  }
  return { context, open };
}

test("a popup's first exception fails its scenario once even after the popup closes", () => {
  const { open } = browserWindows();
  const main = open();
  const stop = main.collect();
  const popup = open(main.page);
  popup.exception();
  popup.page.emit("close");
  assert.deepEqual(stop().unexpected, ["Uncaught page error: first script"]);
});

test("a clean child passes and the previous scenario's child cannot report into it", () => {
  const { context, open } = browserWindows();
  const first = open().collect();
  const previous = open();
  const result = first();
  assert.deepEqual(context.eventNames(), []);
  const second = open().collect();
  const clean = open();
  previous.exception();
  previous.failedRequest();
  clean.page.emit("close");
  assert.deepEqual(second(), { errors: [], expected: [], unexpected: [], missing: [] });
  assert.deepEqual(result.errors, []);
});

test("a child cannot consume the parent's single save allowance", () => {
  const { open } = browserWindows();
  const main = open();
  const stop = main.collect("save-before-update");
  const child = open();
  child.failedRequest();
  child.page.emit("close");
  const result = stop();
  assert.deepEqual(result.errors, [failedSave]);
  assert.deepEqual(result.unexpected, [failedSave]);
  assert.equal(result.missing.length, 1);
});

test("the two injected Desktop startup errors count once each and only in child windows", () => {
  const { open } = browserWindows();
  const main = open();
  const stop = main.collect("document-tab-startup");
  const child = open();
  const failure = failedSave.replace("500 (Internal Server Error)", "400 (Bad Request)");
  child.expectAt("http://127.0.0.1:5173/api/document");
  main.failedRequest(failure);
  child.failedRequest(failure);
  child.failedRequest(failure);
  const result = stop();
  assert.deepEqual(result.errors, [failure, failure, failure]);
  assert.deepEqual(result.unexpected, []);
  assert.equal(result.expected.length, 2);
  assert.equal(classifyConsoleErrors("document-tab-startup", [failure], "child").missing.length, 1);
  assert.deepEqual(classifyConsoleErrors("document-tab-startup", [failure, failure, failure], "child").unexpected, [failure]);
});

test("each intentional second-window conflict is limited to its one request", () => {
  for (const [scenario, endpoint] of [["file-actions", "document"], ["highlight-sets", "highlight-sets"]]) {
    const failure = `Failed to load resource: the server responded with a status of 409 (Conflict) @ http://127.0.0.1:5173/api/${endpoint}`;
    const other = failure + "?path=other";
    const result = classifyConsoleErrors(scenario, [other, failure, failure], "child");
    assert.deepEqual(result.unexpected, [other, failure]);
    assert.deepEqual(result.missing, []);
    assert.equal(classifyConsoleErrors(scenario, [], "child").missing.length, 1);
  }
});

const renewal = "Failed to load resource: the server responded with a status of 404 (Not Found) @ http://localhost/api/html-preview?id=" + "a".repeat(32);
const notFound = (url: string) => "Failed to load resource: the server responded with a status of 404 (Not Found) @ " + url;

test("main preview console rules accept browser blocks but reject logged page errors", () => {
  function report(text: string) {
    const main = browserWindows().open();
    const stop = main.collect("html-preview");
    main.failedRequest(renewal);
    main.failedRequest(text + " @ http://localhost/app.js");
    return stop();
  }
  for (const block of [
    "A bad HTTP response code (404) was received when fetching the script.",
    "The frame attempting navigation of the top-level window is sandboxed",
    "has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present on the requested resource.",
  ]) {
    const normal = report(block);
    assert.deepEqual(normal.unexpected, []);
    assert.deepEqual(normal.missing, []);
    const logged = "Uncaught page error: " + block;
    assert.deepEqual(report(logged).unexpected, [logged + " @ http://localhost/app.js"]);
  }
});

test("a service worker console error forwarded to the main page still fails once", () => {
  const { context, open } = browserWindows();
  const main = open();
  const stop = main.collect();
  const message = { page: () => null, type: () => "error", text: () => "worker failure", location: () => ({ url: "" }) };
  main.page.emit("console", message);
  context.emit("console", message);
  assert.deepEqual(stop().unexpected, ["worker failure"]);
  assert.deepEqual(main.page.eventNames(), []);
});

test("an HTTP-shaped exception cannot consume an optional child console error", () => {
  const { open } = browserWindows();
  const main = open();
  const stop = main.collect("html-preview");
  main.failedRequest(renewal);
  const popup = open(main.page);
  const url = "http://preview.localhost/converter-report.html";
  popup.expectAt(url);
  popup.exception(notFound(url));
  const result = stop();
  assert.deepEqual(result.unexpected, ["Uncaught page error: " + notFound(url)]);
  assert.equal(result.expected.length, 1);
});

test("an HTTP-shaped exception cannot satisfy a required child console error", () => {
  const { open } = browserWindows();
  const stop = open().collect("highlight-sets");
  const child = open();
  const url = "http://localhost/api/highlight-sets";
  child.expectAt(url);
  child.exception("Failed to load resource: the server responded with a status of 409 (Conflict) @ " + url);
  const result = stop();
  assert.equal(result.unexpected.length, 1);
  assert.equal(result.missing.length, 1);
});

test("an earlier popup cannot spend the silent released preview's 404 allowance", () => {
  const { open } = browserWindows();
  const main = open();
  const stop = main.collect("html-preview");
  main.failedRequest(renewal);
  const popup = open(main.page);
  const early = notFound("http://" + "a".repeat(32) + ".localhost/converter-report.html");
  popup.failedRequest(early);
  popup.page.emit("close");
  const released = open();
  released.expectAt("http://" + "b".repeat(32) + ".localhost/converter-report.html");
  released.page.emit("close");
  const result = stop();
  assert.deepEqual(result.unexpected, [early]);
  assert.deepEqual(result.missing, []);
});

test("the released preview requires both its exact page and its renewed URL", () => {
  const { open } = browserWindows();
  const main = open();
  const stop = main.collect("html-preview");
  main.failedRequest(renewal);
  const released = open();
  const url = "http://renewed.localhost/converter-report.html";
  released.expectAt(url);
  open(main.page).failedRequest(notFound(url));
  const wrong = notFound("http://other.localhost/converter-report.html");
  released.failedRequest(wrong);
  released.failedRequest(notFound(url));
  assert.deepEqual(stop().unexpected, [notFound(url), wrong]);
});

test("only the child checking the released HTML preview may report its 404 once", () => {
  const released = "Failed to load resource: the server responded with a status of 404 (Not Found) @ http://preview.localhost/converter-report.html";
  assert.deepEqual(classifyConsoleErrors("html-preview", [], "child").missing, []);
  assert.deepEqual(classifyConsoleErrors("html-preview", [released, released], "child").unexpected, [released]);
  assert.deepEqual(classifyConsoleErrors("html-preview", [released]).unexpected, [released]);
});

test("only the directly opened SVGs may report their sandbox blocks", () => {
  const folder = path.join(REPOSITORY_ROOT, "tmp", "file-preview");
  const preview = "http://localhost/api/file-preview?root=" + encodeURIComponent(folder) +
    "&path=" + encodeURIComponent(path.join(folder, "active.svg"));
  const media = "http://localhost/document/unsafe.svg?path=" +
    encodeURIComponent(path.join(REPOSITORY_ROOT, "tmp", "http-host-a", "fixture", "a.md"));
  const blocked = (url: string) => `Blocked script execution in '${url}' because the document's frame is sandboxed and the 'allow-scripts' permission is not set. @ ${url}`;
  const image = `Loading the image 'https://example.invalid/preview-leak' violates the following Content Security Policy directive: "default-src 'none'". The action has been blocked. @ ${preview}`;
  const wrong = blocked(preview.replace("active.svg", "other.svg"));
  const result = classifyConsoleErrors("file-preview", [wrong, blocked(preview), blocked(preview), image, blocked(preview), image], "child");
  assert.deepEqual(result.unexpected, [wrong, blocked(preview), image]);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(classifyConsoleErrors("http-host", [blocked(media), blocked(media)], "child").unexpected, [blocked(media)]);
  assert.deepEqual(classifyConsoleErrors("http-host", [blocked(media)]).unexpected, [blocked(media)]);
});

test("one failed save before an update permits exactly one console error", () => {
  const single = classifyConsoleErrors("save-before-update", [failedSave]);
  assert.deepEqual(single.missing, []);
  assert.deepEqual(single.unexpected, []);
  assert.equal(classifyConsoleErrors("save-before-update", []).missing.length, 1);
  assert.deepEqual(classifyConsoleErrors("save-before-update", [failedSave, failedSave]).unexpected, [failedSave]);
});

test("a document read or a different scenario cannot use the update save allowance", () => {
  const read = failedSave + "?path=other.md";
  const result = classifyConsoleErrors("save-before-update", [read]);
  assert.deepEqual(result.unexpected, [read]);
  assert.equal(result.missing.length, 1);
  assert.deepEqual(classifyConsoleErrors("save-during-edit", [failedSave]).unexpected, [failedSave]);
});

const testDir = path.join(REPOSITORY_ROOT, "apps", "editor", "test");
const documentDir = path.join(REPOSITORY_ROOT, "apps", "editor", "document");
const fixtureDir = path.join(testDir, "browser", "fixtures");

/** Every file under `dir`, by relative path. */
function snapshot(dir: string): Record<string, string> {
  return Object.fromEntries(readdirSync(dir, { recursive: true, encoding: "utf8" }).sort()
    .filter((name) => statSync(path.join(dir, name)).isFile())
    .map((name) => [name.replaceAll("\\", "/"), readFileSync(path.join(dir, name), "latin1")]));
}

function withTmp(run: (tmp: string) => void): void {
  const tmp = mkdtempSync(path.join(tmpdir(), "litzio-browser-fixtures-"));
  try {
    run(tmp);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

test("every scratch directory a browser scenario opens is prepared", () => {
  const scenarios = readdirSync(testDir).filter((name) => name.endsWith(".browser.js"));
  assert.deepEqual([...STABLE_SCENARIOS, ...HTTP_SCENARIOS].sort(), scenarios.map(name => name.replace(".browser.js", "")).sort(),
    "Vite and production HTTP suites cover every browser scenario exactly once");
  const prepared = Object.values(SCRATCH_DIRS).flatMap((dir) => dir.scenarios);
  for (const scenario of scenarios) {
    const source = readFileSync(path.join(testDir, scenario), "utf8");
    const dirs = [...source.matchAll(/'tmp', '([a-z-]+)'/g)].map((match) => match[1]);
    for (const dir of dirs) {
      assert.ok(dir in SCRATCH_DIRS, `${scenario} opens tmp/${dir}`);
      assert.ok(SCRATCH_DIRS[dir].scenarios.includes(scenario.replace(".browser.js", "")), `${scenario} is listed under tmp/${dir}`);
    }
  }
  for (const name of prepared) assert.ok(scenarios.includes(`${name}.browser.js`), name);
});

test("browser shards cover the full stable suite once, with balanced nonempty groups", () => {
  for (const count of [1, 2, 3, 4, 8]) {
    const groups = Array.from({ length: count }, (_, index) => selectBrowserScenarios([`--shard=${index + 1}/${count}`]).scenarios);
    assert.deepEqual(groups.flat().sort(), [...STABLE_SCENARIOS].sort(), "no missing or duplicate scenarios");
    const lengths = groups.map(group => group.length);
    assert.ok(Math.min(...lengths) > 0);
    assert.ok(Math.max(...lengths) - Math.min(...lengths) <= 1);
  }
});

test("invalid or ambiguous browser shards cannot silently run an incomplete suite", () => {
  for (const shard of ["--shard", "--shard=", "--shard=0/2", "--shard=1/0", "--shard=-1/2", "--shard=3/2",
    "--shard=1.5/2", "--shard=1/2/3", "--shard=1/9007199254740992", `--shard=1/${STABLE_SCENARIOS.length + 1}`]) {
    assert.throws(() => selectBrowserScenarios([shard]), /shard/i, shard);
  }
  for (const args of [["--shard=1/2", "--shard=2/2"], ["--shard=1/2", "source-view"], ["--shard=1/2", "--screenshots"]]) {
    assert.throws(() => selectBrowserScenarios(args), /shard/i);
  }
});

test("unsharded browser selection retains the full suite, named runs and visual review", () => {
  assert.deepEqual(selectBrowserScenarios([]), { scenarios: STABLE_SCENARIOS, screenshots: false });
  assert.deepEqual(selectBrowserScenarios(["source-view", "folder-navigation"]),
    { scenarios: ["source-view", "folder-navigation"], screenshots: false });
  assert.deepEqual(selectBrowserScenarios(["folder-navigation", "--screenshots"]),
    { scenarios: ["folder-navigation"], screenshots: true });
  assert.deepEqual(selectBrowserScenarios(["desktop-updates", "--screenshots"]),
    { scenarios: ["desktop-updates"], screenshots: true });
  assert.deepEqual(selectBrowserScenarios(["open-files", "--screenshots"]),
    { scenarios: ["open-files"], screenshots: true });
  assert.deepEqual(selectBrowserScenarios(["footnotes", "--screenshots"]),
    { scenarios: ["footnotes"], screenshots: true });
  assert.deepEqual(selectBrowserScenarios(["source-view", "--screenshots"]),
    { scenarios: ["source-view"], screenshots: true });
  assert.throws(() => selectBrowserScenarios(["--screenshots"]), /Use:/);
});

test("prepared scratch files start as copies of their sources, with the derived assets", () => withTmp((tmp) => {
  prepareBrowserFixtures(tmp);
  const technical = readFileSync(path.join(documentDir, "technical-document.md"));
  for (const dir of ["reference-save-reload", "block-move", "figure-authoring", "table-cell-editing", "source-view", "label-authoring"]) {
    assert.deepEqual(readFileSync(path.join(tmp, dir, "technical-document.md")), technical, dir);
    assert.ok(existsSync(path.join(tmp, dir, "diagram.svg")), dir);
  }
  for (const [dir, name] of [
    ["admonition-authoring", "authoring.md"],
    ["structural-block-authoring", "structural-block-authoring.md"],
    ["inline-math", "math.md"],
    ["inline-math", "split.md"],
    ["link-authoring", "links.md"],
    ["cross-reference", "refs.md"],
    ["table-cell-editing", "mixed-table.md"],
    ["source-view", "writable.md"],
    ["quote-save-reload", "quotes.md"],
    ["writeability-preflight", "writable.md"],
    ["writeability-preflight", "blocked-markdown.md"],
    ["table-authoring", "tables.md"],
  ]) {
    assert.deepEqual(readFileSync(path.join(tmp, dir, name)), readFileSync(path.join(fixtureDir, name)), `${dir}/${name}`);
  }
  assert.ok(existsSync(path.join(tmp, "cross-reference", "diagram.svg")));
  const v2 = readFileSync(path.join(tmp, "figure-authoring", "diagram-v2.svg"), "utf8");
  assert.match(v2, /<svg data-variant="v2" /);
  assert.notEqual(v2, readFileSync(path.join(documentDir, "diagram.svg"), "utf8"));
  assert.equal(readFileSync(path.join(tmp, "source-view", "expected.md"), "utf8"),
    serialize(parse(technical.toString("utf8"))));
  // Wrapping needs the real prose table before the separate long-identifier table.
  const wrapping = getEditableDocument(parse(readFileSync(path.join(tmp, "table-authoring", "wrapping.md"), "utf8"))).blocks
    .filter(block => block.block === "table");
  const nistTable = getEditableDocument(parse(readFileSync(path.join(REPOSITORY_ROOT, "apps/editor/test/browser/fixtures/wide-table.md"), "utf8"))).blocks
    .find(block => block.block === "table");
  assert.ok(nistTable?.block === "table");
  assert.equal(wrapping.length, 2, "prose and identifier tables must both be prepared");
  assert.deepEqual(wrapping[0].rows.map(row => row.cells.map(cell => cell.text)),
    nistTable.rows.map(row => row.cells.map(cell => cell.text)));
  // The fixtures are what the scenarios' freshness checks expect.
  assert.ok(readFileSync(path.join(tmp, "admonition-authoring", "authoring.md"), "utf8").replaceAll("\r\n", "\n").startsWith("# Admonition authoring"));
  assert.ok(readFileSync(path.join(tmp, "structural-block-authoring", "structural-block-authoring.md"), "utf8").replaceAll("\r\n", "\n").startsWith("# Structural authoring"));
  assert.ok(readFileSync(path.join(tmp, "inline-math", "split.md"), "utf8").replaceAll("\r\n", "\n").startsWith("---\nlitzio: 1\n---\n\nThe current $i_d$, then more."));
}));

test("preparing again restores modified scratch files and removes leftovers, and nothing else", () => withTmp((tmp) => {
  const unrelated = path.join(tmp, "unrelated.txt");
  writeFileSync(unrelated, "keep");
  prepareBrowserFixtures(tmp);
  const fresh = snapshot(tmp);
  writeFileSync(path.join(tmp, "inline-math", "split.md"), "changed by a test\n");
  writeFileSync(path.join(tmp, "source-view", "created-during-preview.md"), "leftover\n");
  rmSync(path.join(tmp, "figure-authoring", "diagram-v2.svg"));
  prepareBrowserFixtures(tmp);
  assert.deepEqual(snapshot(tmp), fresh);
  assert.equal(readFileSync(unrelated, "utf8"), "keep");
}));

test("preparing only reads the committed sources", () => withTmp((tmp) => {
  const before = SOURCE_DIRS.map(snapshot);
  prepareBrowserFixtures(tmp);
  prepareBrowserFixtures(tmp);
  assert.deepEqual(SOURCE_DIRS.map(snapshot), before);
}));

test("localized sample folders retain the supported feature set and canonical Core model", () => {
  const structures: string[][] = [];
  for (const language of ["ko", "en"]) {
    const dir = path.join(REPOSITORY_ROOT, "apps/editor/samples", language);
    const source = readFileSync(path.join(dir, "converter-control.md"), "utf8");
    const document = parse(source);
    assert.doesNotThrow(() => validateStructure(document));
    assert.deepEqual(unresolvedReferences(document), []);
    assert.equal(serialize(document), source, "sample is already canonical");
    const model = getEditableDocument(document);
    assert.deepEqual(getEditableDocument(parse(serialize(document))), model);
    assert.deepEqual(model.headingNumbering?.enabled, [true, true, true, true, true, true]);
    assert.ok(model.referenceTemplates?.figure && model.referenceTemplates.table && model.referenceTemplates.equation);
    structures.push(model.blocks.map(block => block.block));
    const inline: InlineContent[] = [];
    const visit = (content: InlineContent[]) => { for (const item of content) { inline.push(item); if ("children" in item) visit(item.children); } };
    const lists: ListContent[] = [];
    const visitList = (list: ListContent) => { lists.push(list); for (const item of list.items) { visit(item.content); if (item.list) visitList(item.list); } };
    for (const block of model.blocks) {
      if ("content" in block && Array.isArray(block.content)) visit(block.content);
      if (block.block === "list") visitList(block);
      if (block.block === "figure") visit(block.caption.content);
      if (block.block === "table") { if (block.caption) visit(block.caption); for (const row of block.rows) for (const cell of row.cells) visit(cell.content ?? []); }
    }
    for (const kind of ["strong", "emphasis", "link", "code", "math", "footnote", "citation"]) assert.ok(inline.some(item => item.kind === kind), kind);
    assert.ok(lists.some(list => list.ordered) && lists.some(list => !list.ordered));
    assert.ok(lists.some(list => list.items.some(item => item.list)), "nested list");
    for (const kind of ["code", "quote", "admonition", "footnote"]) assert.ok(model.blocks.some(block => block.block === kind), kind);
    assert.ok(model.blocks.some(block => block.block === "target" && inline.some(item => item.kind === "reference" && item.role === "ref" && item.label === block.label)), "section reference");
    for (const kind of ["table", "equation", "figure"] as const) {
      const targets = model.blocks.filter(block => block.block === kind && "label" in block);
      assert.ok(targets.length);
      for (const block of targets) {
        assert.ok("label" in block && block.label && inline.some(item => item.kind === "reference" && item.label === block.label), `labeled, referenced ${kind}`);
        if (block.block === "table") assert.ok(block.caption?.length);
        if (block.block === "figure") assert.ok(block.caption.content.length);
      }
    }
    assert.ok(model.blocks.some(block => block.block === "figure" && block.contentKind === "mermaid" && block.mermaidSource));
    const images = model.blocks.filter(block => block.block === "figure" && block.contentKind === "image");
    assert.ok(images.length);
    for (const block of images) if (block.block === "figure") {
      assert.ok(block.imageUrl.startsWith("./assets/"));
      assert.ok(existsSync(path.join(dir, block.imageUrl)));
    }
    const report = citationReport(document, [{ source: "./references.bib", status: "ok", text: readFileSync(path.join(dir, "references.bib"), "utf8") }]);
    assert.equal(report.readiness.complete, true);
    assert.ok(report.references?.length);
  }
  assert.deepEqual(structures[0], structures[1], "both languages offer the same document structure");
});

test("notification opt-ins name existing scenarios while unrelated interactions stay isolated", () => {
  assert.equal(new Set(NOTIFICATION_SCENARIOS).size, NOTIFICATION_SCENARIOS.length);
  for (const name of NOTIFICATION_SCENARIOS) assert.ok([...STABLE_SCENARIOS, ...HTTP_SCENARIOS].includes(name), name);
  // Shared notification opening and error dismissal both require the real center.
  for (const name of [...STABLE_SCENARIOS, ...HTTP_SCENARIOS]) {
    const source = readFileSync(path.join(testDir, `${name}.browser.js`), "utf8");
    if (/await showNotifications\(page\)|name:\s*['"]Dismiss error['"]/.test(source)) assert.ok(NOTIFICATION_SCENARIOS.includes(name), name);
  }
  assert.ok(!NOTIFICATION_SCENARIOS.includes("selection-toolbar"));
});

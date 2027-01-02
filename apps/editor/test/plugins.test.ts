import { reportAsCloudEntries } from "./helpers/cloud-entries.ts";
import { removeTestDirectory, testDirectory } from "../../../test/helpers/test-directory.ts";
import { PLUGIN_CLI_SOURCE, PLUGIN_CLI_OPERATION, verifyPluginCli } from "../../../test/helpers/external-plugin.ts";
import { listenForFetch } from "../../../test/helpers/fetch-server.ts";
import { availableHostCli, hostCli } from "../server/host-cli.ts";
import {writeCodePluginManifest} from "../../../test/helpers/code-plugin.ts";
import { writeSeriesReader } from "../../../test/helpers/series-reader.ts";
import fs from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { canonicalFilePath } from "../server/file-access.ts";

import { compileSchema, SCREEN_UI_GUIDANCE, SDK_VERSION, validateManifest, type PluginManifest } from "@litzio/plugin-sdk";
import { SCREEN_CAPTURE_BASE64_LIMIT } from "../shared/screen-check.ts";
import { PLUGIN_AUTHORING_REFERENCES } from "../server/plugins/authoring-skill.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, symlinkSync, writeFileSync, readFileSync, rmSync, rmdirSync } from "node:fs";
import os from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import path from "node:path";

import { listPresets, presetRequest } from "../server/timeseries-presets.ts";
import { legacyAboutSchema } from "../server/plugins/plugin-about.ts";
import { PluginHost } from "../server/plugins/plugin-host.ts";
import { startPluginProcess } from "../server/plugins/plugin-process.ts";
import { createWindowRequests } from "../server/window-requests.ts";
import { executeViewOperation } from "../server/views.ts";
import { LOCAL_FILE_ACCESS } from "../server/file-access.ts";
import { PLUGIN_MANIFEST_MISSING } from "../shared/plugin-registration-error.ts";
import { GitHubSource } from "../server/plugins/github-source.ts";
import { FakeGitHub } from "./fake-github.ts";
import { executePluginOperationTool, executePluginTool } from "../server/assistant-plugin-tools.ts";


import { PluginAssistantSkills } from "../server/plugins/assistant-skills.ts";
import { artifactDigest } from "../server/plugins/artifact-digest.mjs";

function registeredCopy(state: string, id: string) {
  const record = JSON.parse(readFileSync(state, "utf8"))[id];
  return path.join(`${state}.artifacts`, record.installationId);
}

test("registration rejects a folder without a manifest before creating artifact storage", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-precheck-"));
  const state = path.join(root, "state.json");
  const directory = path.join(root, "not-a-plugin");
  mkdirSync(directory);
  const host = new PluginHost(state);
  try {
    await assert.rejects(host.invoke("register", { directory }), { message: PLUGIN_MANIFEST_MISSING });
    assert.equal(existsSync(`${state}.artifacts`), false);
  } finally {
    await host.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("startup preserves installed copies until it can read a valid registration file", async t => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-registration-"));
  const state = path.join(root, "state.json"), storage = `${state}.artifacts`, id = "fixture.retained";
  let host: PluginHost | undefined;
  try {
    host = new PluginHost(state);
    await host.start();
    assert.equal(existsSync(storage), false, "a fresh Host has no copies to collect");
    assert.equal(existsSync(state), false, "starting an empty Host must not create a cleanup authority");
    await host.close();
    host = new PluginHost(state);
    const directory = lifecycleFixture(root, id, `export function activate() {
      return { operations: { read: () => "retained" }, status: () => ({ available: true, message: "Ready" }), dispose() {} };
    }`);
    const manifestFile = path.join(directory, "litzio-plugin.json");
    const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
    writeFileSync(manifestFile, JSON.stringify({ ...manifest, operations: [{ id: "read" }] }));
    assert.equal((await host.invoke("install", { directory }) as any).receipt.outcome, "success");
    const valid = readFileSync(state, "utf8"), copy = registeredCopy(state, id);
    await host.close();
    for (const invalid of ["[]", "{", JSON.stringify({ [id]: { ...JSON.parse(valid)[id], installationId: "invalid" } })]) {
      host = undefined;
      writeFileSync(state, invalid);
      try {
        host = new PluginHost(state);
        await host.start();
      } catch (error) {
        assert.match(String(error), /Unable to read plugin registrations/);
      } finally {
        await host?.close();
      }
      assert.equal(existsSync(copy), true, `installation must survive invalid registration: ${invalid}`);
      assert.equal(readFileSync(state, "utf8"), invalid);
    }
    host = undefined;
    rmSync(state);
    host = new PluginHost(state);
    await host.start();
    await host.close();
    assert.equal(existsSync(copy), true, "a missing registry cannot identify an orphan");
    writeFileSync(state, valid);
    host = new PluginHost(state);
    const read = fs.readFileSync;
    const unreadable = t.mock.method(fs, "readFileSync", ((file: fs.PathOrFileDescriptor, options: Parameters<typeof read>[1]) => {
      if (file === state) throw Object.assign(new Error("Fixture cannot read registrations"), { code: "EACCES" });
      return read(file, options);
    }) as typeof fs.readFileSync);
    syncBuiltinESMExports();
    try { await assert.rejects(async () => host!.start(), /Unable to read plugin registrations/); }
    finally { unreadable.mock.restore(); syncBuiltinESMExports(); }
    assert.equal(existsSync(copy), true);
    assert.equal(readFileSync(state, "utf8"), valid);
    await host.start();
    assert.equal((await host.invokeOperation(`${id}.read`, {})).result, "retained");
  } finally { await host?.close(); rmSync(root, { recursive: true, force: true }); }
});

test("startup cleanup preserves registered paths inside artifact storage", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-protected-source-"));
  const state = path.join(root, "plugins.json"), storage = `${state}.artifacts`;
  mkdirSync(storage);
  const legacyDirectory = path.join(storage, randomUUID());
  fs.renameSync(lifecycleFixture(root, "fixture.legacy"), legacyDirectory);
  const nestedOwner = path.join(storage, randomUUID());
  mkdirSync(nestedOwner);
  const nestedSource = lifecycleFixture(nestedOwner, "fixture.nested");
  const alias = path.join(root, "source-alias");
  symlinkSync(nestedSource, alias, process.platform === "win32" ? "junction" : "dir");
  const installationId = randomUUID(), installedCopy = path.join(storage, installationId);
  mkdirSync(installedCopy);
  const orphan = path.join(storage, randomUUID());
  mkdirSync(orphan);
  const fields = { enabled: false, settings: {}, operationNames: [] };
  const legacy = { ...fields, registrationId: randomUUID(), directory: legacyDirectory, digest: artifactDigest(legacyDirectory) };
  const current = { ...fields, registrationId: randomUUID(), installationId, digest: artifactDigest(installedCopy), sourceDirectory: alias, sourceDigest: artifactDigest(nestedSource) };
  const save = (directory: string) => writeFileSync(state, JSON.stringify({ "fixture.legacy": { ...legacy, directory }, "fixture.current": current }));
  save(legacyDirectory);
  const host = new PluginHost(state);
  try {
    await host.start();
    assert.equal(artifactDigest(legacyDirectory), legacy.digest);
    assert.equal(artifactDigest(nestedSource), current.sourceDigest, "a registered alias protects the containing copy");
    assert.equal(existsSync(installedCopy), true);
    assert.equal(existsSync(orphan), false);

    mkdirSync(orphan);
    save(storage);
    await host.start();
    assert.equal(existsSync(orphan), true, "a registered ancestor protects its descendants");
  } finally { await host.close(); removeTestDirectory(root); }
});

test("legacy registrations show a recovery error and can be added again from the source", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-legacy-"));
  const state = path.join(root, "state.json"), id = "fixture.legacy";
  const directory = lifecycleFixture(root, id, `export function activate() {
    return { operations: { read: () => "re-added" }, status: () => ({ available: true, message: "Ready" }), dispose() {} };
  }`);
  const manifestFile = path.join(directory, "litzio-plugin.json");
  writeFileSync(manifestFile, JSON.stringify({ ...JSON.parse(readFileSync(manifestFile, "utf8")), operations: [{ id: "read" }] }));
  const registrationId = randomUUID();
  const source = artifactDigest(directory);
  const legacy = JSON.stringify({ [id]: { registrationId, directory, digest: source, trusted: true, enabled: true, settings: {}, operationNames: [`${id}.read`] } });
  writeFileSync(state, legacy);
  const host = new PluginHost(state);
  try {
    await host.start();
    const [entry] = await host.list();
    assert.equal(entry!.enabled, false);
    assert.equal(entry!.running, false);
    assert.equal(entry!.error, "Add this plugin again from its source folder.");
    assert.equal(readFileSync(state, "utf8"), legacy);
    assert.equal(existsSync(`${state}.artifacts`), false);
    const legacyCheck = await host.invoke("check-updates", {}) as any;
    assert.deepEqual(legacyCheck.updates, [{ id, currentVersion: null, sourceVersion: null, available: false, error: "Add this plugin again from its source folder." }]);
    assert.equal(legacyCheck.receipt.outcome, "failure");
    await assert.rejects(host.invoke("update", { id }), /Add this plugin again from its source folder/);
    await assert.rejects(host.invoke("reload", { id }), /Add this plugin again from its source folder/);
    await host.invoke("register", { directory });
    const [registered] = await host.list();
    assert.notEqual(registered!.registrationId, registrationId);
    assert.equal(registered!.trusted, false);
    await host.invoke("enable", { id, registrationId: registered!.registrationId, trust: true });
    assert.equal((await host.invokeOperation(`${id}.read`, {})).result, "re-added");
    assert.equal(existsSync(registeredCopy(state, id)), true);
    assert.equal(artifactDigest(directory), source);
  } finally { await host.close(); rmSync(root, { recursive: true, force: true }); }
});

test("local source update check compares applied source content and update keeps the installed copy on failure", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-update-"));
  const state = path.join(root, "state.json"), id = "fixture.update";
  const code = (label: string) => `export function activate() { return { operations: { read: () => ${JSON.stringify(label)} }, status: () => ({ available: true, message: "Ready" }), dispose() {} }; }`;
  const directory = lifecycleFixture(root, id, code("first"));
  const manifestFile = path.join(directory, "litzio-plugin.json");
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  manifest.skills = [{ id: "read", directory: "skills/read" }];
  mkdirSync(path.join(directory, "skills/read"), { recursive: true });
  writeFileSync(path.join(directory, "skills/read/SKILL.md"), "---\nname: Read\ndescription: Read data\n---\n{{pluginDirectory}}");
  const activeSkill = path.join(root, "assistant/.agents/skills/litzio-plugin-fixture--update---read/SKILL.md");
  const writeManifest = (version: string) => writeFileSync(manifestFile, JSON.stringify({ ...manifest, version, operations: [{ id: "read" }] }));
  writeManifest("0.1.0");
  // A distributed bundle is rebuilt inside the installed copy, so the running digest differs from the source digest.
  writeFileSync(path.join(directory, "screen.bundle.js"), "export default function Screen(){return null}");
  const host = new PluginHost(state);
  const read = async () => ((await host.invokeOperation(`${id}.read`, {})) as { result?: unknown }).result;
  const check = async () => { const value = await host.invoke("check-updates", { id }) as any; return { ...value.updates[0], outcome: value.receipt.outcome }; };
  try {
    await host.start();
    await host.invoke("register", { directory });
    const registrationId = (await host.list())[0]!.registrationId!;
    await host.invoke("enable", { id, registrationId, trust: true });
    const firstCopy = registeredCopy(state, id);
    const record = () => JSON.parse(readFileSync(state, "utf8"))[id];
    assert.notEqual(record().digest, record().sourceDigest, "the installed copy holds a rebuilt bundle");
    assert.deepEqual(await check(), { id, currentVersion: "0.1.0", sourceVersion: "0.1.0", available: false, outcome: "success" });

    writeFileSync(path.join(directory, "host.js"), code("second")); writeManifest("0.2.0");
    assert.deepEqual(await check(), { id, currentVersion: "0.1.0", sourceVersion: "0.2.0", available: true, outcome: "success" });
    assert.deepEqual((await host.list())[0]!.update, { currentVersion: "0.1.0", sourceVersion: "0.2.0", available: true });
    assert.equal(await read(), "first", "a pending update never changes the running copy");

    // Management requests are serialized: concurrent checks and updates observe one order.
    const [, first, second, after] = await Promise.all([host.invoke("check-updates", {}), host.invoke("update", { id }), host.invoke("update", { id }), host.invoke("check-updates", {})]) as any[];
    assert.equal(first.receipt.operation, "plugins.update"); assert.equal(second.receipt.outcome, "success");
    assert.equal(after.updates[0].available, false);
    assert.equal(await read(), "second");
    const updatedCopy = registeredCopy(state, id);
    assert.notEqual(updatedCopy, firstCopy);
    assert.ok(readFileSync(activeSkill, "utf8").endsWith(`\n${canonicalFilePath(updatedCopy)}`));
    const listed = (await host.list())[0]!;
    assert.equal(listed.version, "0.2.0"); assert.equal(listed.registrationId, registrationId); assert.equal(listed.trusted, true);
    assert.equal(record().sourceDigest, artifactDigest(directory));

    writeFileSync(path.join(directory, "host.js"), code("third"));
    assert.deepEqual(await check(), { id, currentVersion: "0.2.0", sourceVersion: "0.2.0", available: true, outcome: "success" }, "content changes count without a version change");

    const moved = path.join(root, "moved");
    fs.renameSync(directory, moved);
    assert.deepEqual(await check(), { id, currentVersion: "0.2.0", sourceVersion: null, available: false, error: "The plugin source folder is missing or unreadable.", outcome: "failure" });
    await assert.rejects(host.invoke("update", { id }));
    assert.equal(await read(), "second");
    fs.renameSync(moved, directory);

    writeFileSync(manifestFile, "{");
    assert.deepEqual(await check(), { id, currentVersion: "0.2.0", sourceVersion: null, available: true, outcome: "success" });
    await assert.rejects(host.invoke("update", { id }));
    assert.equal(await read(), "second");
    assert.equal((await host.list())[0]!.update?.available, true, "a failed update keeps the pending result");

    writeManifest("0.3.0");
    await host.invoke("disable", { id });
    await host.invoke("update", { id });
    const disabled = (await host.list())[0]!;
    assert.equal(disabled.enabled, false); assert.equal(disabled.running, false); assert.equal(disabled.version, "0.3.0");
    assert.equal(disabled.trusted, true); assert.equal(disabled.registrationId, registrationId);
    await host.invoke("enable", { id });
    assert.equal(await read(), "third");

    // A disabled update must not replace the copy with one its saved settings cannot start.
    const settingsSchema = (type: string) => ({ type: "object", properties: { label: { type } }, additionalProperties: false });
    writeFileSync(manifestFile, JSON.stringify({ ...manifest, version: "0.4.0", settingsSchema: settingsSchema("string"), operations: [{ id: "read" }] }));
    await host.invoke("update", { id });
    await host.invoke("settings", { id, settings: { label: "saved" } });
    await host.invoke("disable", { id });
    const before = record();
    writeFileSync(manifestFile, JSON.stringify({ ...manifest, version: "0.5.0", settingsSchema: settingsSchema("boolean"), operations: [{ id: "read" }] }));
    await assert.rejects(host.invoke("update", { id }), /Stored settings do not satisfy/);
    assert.deepEqual(record(), before);
    await host.invoke("enable", { id });
    assert.equal(await read(), "third");
    assert.equal((await host.list())[0]!.version, "0.4.0");
  } finally { await host.close(); rmSync(root, { recursive: true, force: true }); }
});

test("folder updates preserve release files even with a pinned GitHub source", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-folder-update-"));
  const state = path.join(root, "state.json"), id = "acme.bundle";
  const github = new FakeGitHub(), url = "https://github.com/acme/bundle";
  const logs: string[] = [];
  const options = { github: new GitHubSource(await github.start()), log: (line: string) => logs.push(line) };
  let host = new PluginHost(state, options);
  try {
    const directory = lifecycleFixture(root, id);
    const file = path.join(directory, "litzio-plugin.json");
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), version: "1.0.0", repository: url }));
    const commit = github.repository("acme", "bundle").push("main", Object.fromEntries(
      ["litzio-plugin.json", "host.js", "screen.jsx", "package.json"].map(name => [name, readFileSync(path.join(directory, name), "utf8")])
    ));
    const files = ["bin/app.exe", "examples/demo.txt"];
    for (const name of files) {
      mkdirSync(path.dirname(path.join(directory, name)));
      writeFileSync(path.join(directory, name), name);
    }
    const check = async () => ((await host.invoke("check-updates", { id })) as any).updates[0];
    const installed = (name: string) => path.join(registeredCopy(state, id), name);
    await host.start();
    assert.equal((await host.invoke("install", { directory }) as any).receipt.outcome, "success");
    const update = await check();
    await host.invoke("update", { id });
    assert.deepEqual({ update, present: files.map(name => existsSync(installed(name))) }, {
      update: { id, currentVersion: "1.0.0", sourceVersion: "1.0.0", available: false }, present: [true, true],
    });
    await host.close();
    const records = JSON.parse(readFileSync(state, "utf8"));
    records[id].github = { url, owner: "acme", repo: "bundle", path: "", track: "branch", commit, tree: "a".repeat(40) };
    writeFileSync(state, JSON.stringify(records));
    host = new PluginHost(state, options);
    await host.start();
    assert.deepEqual((await host.list())[0].source, { kind: "local" });
    assert.deepEqual(await check(), update);
    writeFileSync(path.join(directory, "extra.txt"), "local");
    assert.deepEqual(await check(), { ...update, available: true });
    await host.invoke("update", { id });
    assert.equal(readFileSync(installed("extra.txt"), "utf8"), "local");
    assert.deepEqual(await check(), update);
    assert.match(logs.at(-1)!, /plugin update ok plugin=acme.bundle source=local/);
    rmSync(directory, { recursive: true });
    assert.ok((await check()).error);
    await assert.rejects(host.invoke("update", { id }));
    assert.equal(readFileSync(installed("extra.txt"), "utf8"), "local");
    assert.deepEqual(github.requests, []);
  } finally { await host.close(); await github.close(); rmSync(root, { recursive: true, force: true }); }
});

test("GitHub sources list plugins, follow release or branch by folder tree and keep the installed copy on failure", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-github-"));
  const state = path.join(root, "state.json"), staging = `${state}.staging`;
  const github = new FakeGitHub(), repo = github.repository("acme", "tools");
  const plugin = (name: string, label: string, version: string, extra: Record<string, string> = {}, packageJson: object = { type: "module" }) => ({
    [`plugins/${name}/litzio-plugin.json`]: JSON.stringify({ id: `acme.${name}`, name, version, entry: "host.js", screen: "screen.jsx", operations: [{ id: "read" }],
      settingsSchema: { type: "object", properties: { label: { type: "string" } }, additionalProperties: false } }),
    [`plugins/${name}/package.json`]: JSON.stringify(packageJson),
    [`plugins/${name}/screen.jsx`]: "export default function Screen(){return null}",
    [`plugins/${name}/host.js`]: extra.host ?? `export function activate(c) { return { operations: { read: () => ${JSON.stringify(label)} + (c.settings.label ?? "") }, status: () => ({ available: true, message: "Ready" }), dispose() {} }; }`,
    ...Object.fromEntries(Object.entries(extra).filter(([file]) => file !== "host").map(([file, content]) => [`plugins/${name}/${file}`, content])),
  });
  const base = { "README.md": "tools", ...plugin("beta", "beta-1", "1.0.0") };
  const first = repo.push("main", { ...base, ...plugin("alpha", "alpha-1", "0.1.0") });
  const alphaUrl = "https://github.com/acme/tools/tree/main/plugins/alpha", betaUrl = "https://github.com/acme/tools/tree/main/plugins/beta";
  const credentials: NodeJS.ProcessEnv = { GH_TOKEN: "fixture-primary-token", GITHUB_TOKEN: "fixture-secondary-token" };
  const logs: string[] = [];
  let cliCalls = 0, cliFailure = false;
  const host = new PluginHost(state, { github: new GitHubSource(await github.start(), {
    env: credentials,
    async cliToken() {
      cliCalls++;
      if (cliFailure) throw new Error("simulated missing or signed-out gh");
      return "fixture-cli-token\n";
    },
  }), log: line => logs.push(line) });
  const read = async (id: string) => ((await host.invokeOperation(`${id}.read`, {})) as { result?: unknown }).result;
  const check = async () => Object.fromEntries(((await host.invoke("check-updates", {})) as any).updates.map((update: any) => [update.id, update]));
  const leftovers = () => existsSync(staging) ? fs.readdirSync(staging) : [];
  try {
    await host.start();
    // A repository address lists every plugin folder; install needs one folder.
    const listed = await host.invoke("source-plugins", { source: "https://github.com/acme/tools" }) as any;
    assert.deepEqual([...new Set(github.authorization.splice(0))], ["Bearer fixture-primary-token"]);
    assert.equal(cliCalls, 0);
    assert.doesNotMatch(JSON.stringify(listed), /fixture-primary-token/);
    delete credentials.GH_TOKEN;
    assert.deepEqual(listed.plugins.map((p: any) => [p.id, p.source, p.version, p.release]), [["acme.alpha", alphaUrl, "0.1.0", false], ["acme.beta", betaUrl, "1.0.0", false]]);
    const ambiguous = await host.invoke("install", { source: "https://github.com/acme/tools" }) as any;
    assert.deepEqual([...new Set(github.authorization.splice(0))], ["Bearer fixture-secondary-token"]);
    assert.equal(cliCalls, 0);
    delete credentials.GITHUB_TOKEN;
    assert.equal(ambiguous.receipt.outcome, "failure"); assert.equal(ambiguous.plugins.length, 2);
    await assert.rejects(host.invoke("install", { source: alphaUrl, track: "release" }).then((value: any) => { if (value.receipt.outcome !== "success") throw new Error(value.errors[0].message); }), /no formal GitHub release/);

    // Tags and prereleases are not formal releases; the default falls back to the branch.
    repo.tag("v0.1.0", first); repo.release("v0.1.0", { prerelease: true });
    assert.equal(((await host.invoke("install", { source: betaUrl })) as any).receipt.outcome, "success");
    repo.release("v0.1.0-final"); repo.tag("v0.1.0-final", first);
    assert.equal(((await host.invoke("install", { source: alphaUrl })) as any).receipt.outcome, "success");
    const sources = Object.fromEntries((await host.list()).map(p => [p.id, (p as any).source]));
    assert.deepEqual(sources["acme.alpha"], { kind: "github", url: alphaUrl, path: "plugins/alpha", track: "release", local: false });
    assert.deepEqual(sources["acme.beta"], { kind: "github", url: betaUrl, path: "plugins/beta", track: "branch", local: false });
    github.authorization.length = 0;
    const callsBeforeCheck = cliCalls;
    const checked = await host.invoke("check-updates", {}) as any;
    assert.deepEqual(checked.updates.map((update: any) => update.available), [false, false]);
    assert.equal(cliCalls, callsBeforeCheck + 1);
    assert.deepEqual([...new Set(github.authorization.splice(0))], ["Bearer fixture-cli-token"]);
    assert.doesNotMatch(JSON.stringify(checked), /fixture-cli-token/);

    // Another plugin's change and release never count for this folder.
    const second = repo.push("main", { ...base, ...plugin("alpha", "alpha-1", "0.1.0"), ...plugin("beta", "beta-2", "2.0.0") });
    repo.tag("v2", second); repo.release("v2");
    let updates = await check();
    assert.deepEqual([updates["acme.alpha"].available, updates["acme.beta"].available, updates["acme.beta"].sourceVersion], [false, true, "2.0.0"]);
    const third = repo.push("main", { ...base, ...plugin("alpha", "alpha-2", "0.2.0"), ...plugin("beta", "beta-2", "2.0.0") });
    repo.tag("v3-rc", third); repo.release("v3-rc", { prerelease: true });
    assert.equal((await check())["acme.alpha"].available, false, "a prerelease is not the latest release");
    repo.tag("v3", third); repo.release("v3");
    updates = await check();
    assert.deepEqual(updates["acme.alpha"], { id: "acme.alpha", currentVersion: "0.1.0", sourceVersion: "0.2.0", available: true, track: "release" });

    // Updating keeps trust, registration and settings without asking again.
    await host.invoke("settings", { id: "acme.alpha", settings: { label: "+kept" } });
    const before = (await host.list()).find(p => p.id === "acme.alpha")!;
    const releaseArchive = Promise.withResolvers<void>();
    github.archiveGate = { commit: third, resume: releaseArchive.promise };
    const applying = host.invoke("update", { id: "acme.alpha" });
    const updateProgress = () => host.applyProgress().find(progress => progress.action === "update" && progress.target === "acme.alpha");
    try {
      const deadline = performance.now() + 5000;
      while (!updateProgress()?.download?.received && performance.now() < deadline) await delay(10);
      const downloading = updateProgress();
      assert.deepEqual(downloading?.stages, ["checking", "downloading"]);
      assert.equal(downloading?.finishedAt, undefined);
      assert.ok(downloading!.download!.received > 0 && downloading!.download!.received < downloading!.download!.total!);
      assert.deepEqual(updateProgress(), downloading, "a new observer reads the same in-flight work");
      assert.equal(await read("acme.alpha"), "alpha-1+kept");
    } finally {
      releaseArchive.resolve();
      await applying;
      github.archiveGate = undefined;
    }
    const applied = updateProgress();
    assert.deepEqual(applied?.stages, ["checking", "downloading", "replacing", "restarting"]);
    assert.ok(applied?.finishedAt);
    assert.equal(applied?.download?.received, applied?.download?.total);
    const after = (await host.list()).find(p => p.id === "acme.alpha")!;
    assert.deepEqual([after.version, after.trusted, after.registrationId, after.settings], ["0.2.0", true, before.registrationId, { label: "+kept" }]);
    assert.equal(await read("acme.alpha"), "alpha-2+kept");
    assert.equal((await check())["acme.alpha"].available, false);

    // Download, dependency and preparation failures leave the running copy in place.
    repo.push("main", { ...base, ...plugin("alpha", "alpha-2", "0.2.0"), ...plugin("beta", "beta-3", "3.0.0", {}, { type: "module", dependencies: { "left-pad": "1.3.0" } }) });
    await assert.rejects(host.invoke("update", { id: "acme.beta" }), /without package-lock\.json/);
    assert.match(logs.at(-1)!, /stage=dependencies: GitHubSourceError: This plugin declares dependencies without package-lock\.json/);
    const privateRegistryPath = "fixture-private-registry-token";
    github.failures.set(/\/left-pad-1\.3\.0\.tgz/, { status: 503, body: privateRegistryPath });
    repo.push("main", { ...base, ...plugin("alpha", "alpha-2", "0.2.0"), ...plugin("beta", "beta-3", "3.0.0", { "package-lock.json": JSON.stringify({ name: "beta", lockfileVersion: 3, requires: true,
      packages: { "": { dependencies: { "left-pad": "1.3.0" } }, "node_modules/left-pad": { version: "1.3.0", resolved: `${github.url}/${privateRegistryPath}/left-pad-1.3.0.tgz`, integrity: "sha512-AAAA" } } }) }, { type: "module", dependencies: { "left-pad": "1.3.0" } }) });
    await assert.rejects(host.invoke("update", { id: "acme.beta" }), /Package download failed/);
    const [failed] = host.applyProgress();
    assert.deepEqual(failed?.stages, ["checking", "downloading", "dependencies"]);
    assert.ok(failed?.finishedAt);
    assert.match(failed!.error!, /^Package download failed \(E?503\)/);
    assert.doesNotMatch(JSON.stringify(failed), /fixture-private-registry-token/);
    assert.match(logs.at(-1)!, /^plugin update failed plugin=acme\.beta source=github elapsedMs=\d+ kind=other stage=dependencies: GitHubSourceError: npm registry request failed \(HTTP 503\)\.$/);
    assert.ok(github.requests.some(route => route.includes(privateRegistryPath)), "npm reached the fixture registry");
    assert.doesNotMatch(logs.join("\n"), /fixture-private-registry-token/);
    github.failures.clear();
    repo.push("main", { ...base, ...plugin("alpha", "alpha-2", "0.2.0"), ...plugin("beta", "beta-3", "3.0.0", { host: "export function activate( {" }) });
    await assert.rejects(host.invoke("update", { id: "acme.beta" }));
    github.failures.set(/\/tarball\//, { status: 500, body: "fixture-private-github-body" });
    await assert.rejects(host.invoke("update", { id: "acme.beta" }), /GitHub request failed/);
    assert.match(logs.at(-1)!, /^plugin update failed plugin=acme\.beta source=github elapsedMs=\d+ kind=other stage=artifact: GitHubSourceError: GitHub request failed \(HTTP 500\)\.$/);
    github.failures.clear();
    assert.equal(await read("acme.beta"), "beta-1");
    assert.deepEqual(leftovers(), [], "staging is removed after every attempt");

    // Shipped node_modules skip npm entirely.
    repo.push("main", { ...base, ...plugin("alpha", "alpha-2", "0.2.0"), ...plugin("beta", "beta-4", "4.0.0", {
      host: `import pad from "left-pad"; export function activate() { return { operations: { read: () => pad("beta-4", 7) }, status: () => ({ available: true, message: "Ready" }), dispose() {} }; }`,
      "node_modules/left-pad/package.json": JSON.stringify({ name: "left-pad", type: "module", main: "index.js" }),
      "node_modules/left-pad/index.js": "export default (value, length) => value.padStart(length);" }, { type: "module", dependencies: { "left-pad": "1.3.0" } }) });
    await host.invoke("update", { id: "acme.beta" });
    assert.equal(await read("acme.beta"), " beta-4");

    github.failures.set(/releases\/latest/, { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1893456000" } });
    assert.doesNotMatch((await check())["acme.alpha"].error, /GH_TOKEN/);
    cliFailure = true;
    github.authorization.length = 0;
    const limited = await host.invoke("check-updates", {}) as any;
    assert.equal(limited.receipt.outcome, "failure");
    const reset = new Date(1893456000 * 1000).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "long" });
    assert.equal(limited.updates.find((update: any) => update.id === "acme.alpha").error, `GitHub rate limit reached. Try again after ${reset}. Sign in with GitHub CLI or set GH_TOKEN to raise the limit.`);
    assert.deepEqual([...new Set(github.authorization.splice(0))], [undefined]);
    assert.doesNotMatch(JSON.stringify(limited), /fixture-\w+-token/);
    github.failures.clear();

    cliFailure = false;
    github.failures.set(/commits\//, { status: 401, body: "Bearer fixture-cli-token" });
    const rejected = await host.invoke("install", { source: alphaUrl }) as any;
    assert.equal(rejected.receipt.outcome, "failure");
    assert.match(rejected.errors[0].message, /GitHub rejected the token/);
    assert.doesNotMatch(JSON.stringify(rejected), /fixture-cli-token/);
    assert.match(logs.at(-1)!, /stage=artifact: GitHubSourceError: GitHub rejected the token \(HTTP 401\)\.$/);
    assert.doesNotMatch(logs.join("\n"), /fixture-(?:primary|secondary|cli)-token|fixture-private-github-body|Bearer/);
    github.failures.clear();

    const archive = new FakeGitHub();
    try {
      github.failures.set(/tarball\//, { status: 302, headers: { location: `${await archive.start()}/archive` } });
      github.authorization.length = 0;
      const start = cliCalls;
      await assert.rejects(host.invoke("update", { id: "acme.alpha" }), /not found/);
      assert.equal(cliCalls, start + 1);
      assert.equal(github.authorization.at(-1), "Bearer fixture-cli-token");
      assert.deepEqual(archive.authorization, [undefined]);
    } finally { github.failures.clear(); await archive.close(); }

    // A GitHub subfolder in the manifest does not redirect folder updates.
    const local = lifecycleFixture(root, "acme.gamma", `export function activate() { return { operations: { read: () => "local" }, status: () => ({ available: true, message: "Ready" }), dispose() {} }; }`);
    const manifest = JSON.parse(readFileSync(path.join(local, "litzio-plugin.json"), "utf8"));
    writeFileSync(path.join(local, "litzio-plugin.json"), JSON.stringify({ ...manifest, version: "0.0.1", operations: [{ id: "read" }], repository: "https://github.com/acme/tools/tree/main/plugins/gamma" }));
    repo.push("main", { ...base, ...plugin("alpha", "alpha-2", "0.2.0"), ...plugin("beta", "beta-4", "4.0.0"), ...plugin("gamma", "remote", "1.0.0") });
    assert.equal(((await host.invoke("install", { directory: local })) as any).receipt.outcome, "success");
    assert.deepEqual((await check())["acme.gamma"], { id: "acme.gamma", currentVersion: "0.0.1", sourceVersion: "0.0.1", available: false });
    await host.invoke("update", { id: "acme.gamma" });
    assert.equal(await read("acme.gamma"), "local");
    assert.equal((await check())["acme.gamma"].available, false);
    const gamma = JSON.parse(readFileSync(state, "utf8"))["acme.gamma"];
    assert.equal(gamma.sourceDirectory, canonicalFilePath(local)); assert.equal(gamma.github, undefined);
    await host.invoke("reload", { id: "acme.gamma" });
    assert.equal(await read("acme.gamma"), "local");
    assert.equal((await check())["acme.gamma"].available, false);
    assert.deepEqual(leftovers(), []);
  } finally { await host.close(); await github.close(); rmSync(root, { recursive: true, force: true }); }
});

test("GitHub folders resolve once by address or plugin ID, then stay pinned to that source", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-github-pin-"));
  const state = path.join(root, "state.json");
  const github = new FakeGitHub(), repo = github.repository("acme", "tools");
  const plugin = (folder: string, id: string, label: string, version = "1.0.0") => ({
    [`${folder}/litzio-plugin.json`]: JSON.stringify({ id, name: id, version, entry: "host.js", screen: "screen.jsx", operations: [{ id: "read" }] }),
    [`${folder}/screen.jsx`]: "export default function Screen(){return null}",
    [`${folder}/host.js`]: `export function activate() { return { operations: { read: () => ${JSON.stringify(label)} }, status: () => ({ available: true, message: "Ready" }), dispose() {} }; }`,
  });
  const logs: string[] = [];
  const host = new PluginHost(state, { github: new GitHubSource(await github.start()), log: line => logs.push(line) });
  const read = async (id: string) => ((await host.invokeOperation(`${id}.read`, {})) as { result?: unknown }).result;
  const check = async (id: string) => ((await host.invoke("check-updates", { id })) as any).updates[0];
  const installed = async (args: Record<string, unknown>) => { const value = await host.invoke("install", args) as any; assert.equal(value.receipt.outcome, "success", JSON.stringify(value.errors)); return value; };
  try {
    await host.start();
    // An exact folder is checked in the track's own tree: a release-only folder installs,
    // and a truncated repository listing does not matter.
    const released = repo.push("main", plugin("plugins/old", "acme.old", "old-release"));
    repo.tag("v1", released); repo.release("v1");
    repo.push("main", plugin("plugins/alpha", "acme.alpha", "alpha-1"));
    github.truncated = true;
    await installed({ source: "https://github.com/acme/tools/tree/main/plugins/old", track: "release" });
    assert.equal(await read("acme.old"), "old-release");
    await installed({ source: "https://github.com/acme/tools/tree/main/plugins/alpha" });
    const parent = await host.invoke("install", { source: "https://github.com/acme/tools" }) as any;
    assert.equal(parent.receipt.outcome, "failure"); assert.match(parent.errors[0].message, /exact plugin folder address/);
    // [Find] checks an exact folder in each track's tree, like install, and reports the tracks that can install it.
    const find = async (source: string) => ((await host.invoke("source-plugins", { source })) as any).plugins.map((p: any) => [p.id, p.release, p.branch]);
    assert.deepEqual(await find("https://github.com/acme/tools/tree/main/plugins/alpha"), [["acme.alpha", false, true]]);
    github.truncated = false;
    assert.deepEqual(await find("https://github.com/acme/tools/tree/main/plugins/old"), [["acme.old", true, false]]);
    // A repository address still lists every plugin, including one at its root.
    const atRoot = Object.fromEntries(Object.entries(plugin("", "acme.root", "root")).map(([file, content]) => [file.slice(1), content]));
    github.repository("acme", "mixed").push("main", { ...atRoot, ...plugin("plugins/nested", "acme.nested", "nested") });
    assert.deepEqual(await find("https://github.com/acme/mixed"), [["acme.root", false, true], ["acme.nested", false, true]]);
    // A broken manifest at an exact folder is refused like install would, with its reason.
    github.repository("acme", "broken").push("main", { ...plugin("plugins/bad", "acme.bad", "bad"), "plugins/bad/litzio-plugin.json": "{" });
    await assert.rejects(host.invoke("source-plugins", { source: "https://github.com/acme/broken/tree/main/plugins/bad" }), /Invalid litzio-plugin\.json: not valid JSON/);

    // Listed addresses encode the ref and folder, so each one registers the folder it named.
    repo.push("topic/work", plugin("plugins/with space #", "acme.spaced", "spaced"));
    const listed = await host.invoke("source-plugins", { source: "https://github.com/acme/tools/tree/topic/work" }) as any;
    assert.equal(listed.plugins.length, 1);
    await host.invoke("register", { source: listed.plugins[0].source });
    assert.deepEqual((await host.list()).find(p => p.id === "acme.spaced")!.source, { kind: "github", url: listed.plugins[0].source, path: "plugins/with space #", track: "branch", local: false });

    // The resolved ref and folder are pinned: a later branch named like the ref's prefix does not move the source.
    const single = github.repository("acme", "single");
    single.push("feat/x", plugin("plugins/solo", "acme.solo", "solo-1"));
    await installed({ source: "https://github.com/acme/single/tree/feat/x/plugins/solo" });
    single.push("feat", plugin("x/plugins/solo", "acme.solo", "impostor", "9.0.0"));
    single.push("feat/x", plugin("plugins/solo", "acme.solo", "solo-2", "2.0.0"));
    assert.deepEqual(await check("acme.solo"), { id: "acme.solo", currentVersion: "1.0.0", sourceVersion: "2.0.0", available: true, track: "branch" });
    await host.invoke("update", { id: "acme.solo" });
    assert.equal(await read("acme.solo"), "solo-2");

    // A mismatched installed copy lists the registered source and reloads the applied commit.
    const solo = (await host.list()).find(p => p.id === "acme.solo")!;
    assert.match(logs.find(line => line.startsWith("plugin update ok plugin=acme.solo"))!, /^plugin update ok plugin=acme\.solo source=github elapsedMs=\d+$/);
    await host.invoke("disable", { id: solo.id });
    writeFileSync(path.join(registeredCopy(state, solo.id), "changed.txt"), "changed");
    await assert.rejects(host.invoke("enable", { id: solo.id }), /Artifact changed/);
    const damaged = (await host.list()).find(p => p.id === solo.id)!;
    assert.equal(damaged.artifactChanged, true);
    assert.deepEqual(damaged.source, solo.source);
    assert.equal(damaged.name, undefined);
    assert.equal(damaged.version, undefined);
    const changeLines = () => logs.filter(line => line.startsWith("plugin artifact changed plugin=acme.solo "));
    const change = `plugin artifact changed plugin=${solo.id} recorded=${solo.digest!.slice(0, 12)} observed=${artifactDigest(registeredCopy(state, solo.id)).slice(0, 12)}`;
    await host.list();
    await host.list();
    assert.deepEqual(changeLines(), [change]);

    writeFileSync(path.join(registeredCopy(state, solo.id), "changed.txt"), "changed again");
    await assert.rejects(host.invoke("enable", { id: solo.id }), /Artifact changed/);
    const secondChange = `plugin artifact changed plugin=${solo.id} recorded=${solo.digest!.slice(0, 12)} observed=${artifactDigest(registeredCopy(state, solo.id)).slice(0, 12)}`;
    assert.deepEqual(changeLines(), [change, secondChange]);
    single.push("feat/x", plugin("plugins/solo", "acme.solo", "solo-3", "3.0.0"));
    await host.invoke("reload", { id: solo.id });
    const restored = (await host.list()).find(p => p.id === solo.id)!;
    assert.equal(restored.artifactChanged, undefined);
    assert.equal(restored.registrationId, solo.registrationId);
    assert.equal(restored.version, "2.0.0");
    assert.equal(await read(solo.id), "solo-2");
    await host.invoke("disable", { id: solo.id });
    writeFileSync(path.join(registeredCopy(state, solo.id), "changed.txt"), "changed again");
    await assert.rejects(host.invoke("enable", { id: solo.id }), /Artifact changed/);
    assert.deepEqual(changeLines(), [change, secondChange, secondChange], "reload forgets the last observed digest");
    assert.doesNotMatch(logs.join("\n"), /https?:\/\/|plugins\/solo/);

    // A repository root is descriptive even when a matching remote plugin exists.
    const shared = github.repository("acme", "shared");
    shared.push("main", { ...plugin("plugins/gamma", "acme.gamma", "remote"), ...plugin("plugins/delta", "acme.delta", "delta") });
    const local = path.join(root, "gamma"); mkdirSync(local);
    for (const [file, content] of Object.entries(plugin("", "acme.gamma", "local", "0.1.0"))) writeFileSync(path.join(local, file.slice(1)), content);
    const manifestFile = path.join(local, "litzio-plugin.json"), manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
    writeFileSync(manifestFile, JSON.stringify({ ...manifest, repository: "https://github.com/acme/shared" }));
    await installed({ directory: local });
    const unchanged = { id: "acme.gamma", currentVersion: "0.1.0", sourceVersion: "0.1.0", available: false };
    const requests = github.requests.length;
    assert.deepEqual(await check("acme.gamma"), unchanged);
    await host.invoke("update", { id: "acme.gamma" });
    assert.equal(await read("acme.gamma"), "local");

    // Changing, recasing, removing or restoring the address cannot switch the registered source.
    const otherSource = "https://github.com/acme/tools/tree/main/plugins/alpha";
    for (const repository of [otherSource, "https://github.com/Acme/Shared", undefined, otherSource]) {
      writeFileSync(manifestFile, JSON.stringify({ ...manifest, repository }));
      assert.deepEqual(await check("acme.gamma"), { ...unchanged, available: true });
      await host.invoke("reload", { id: "acme.gamma" });
      assert.deepEqual(await check("acme.gamma"), unchanged);
      await host.invoke("update", { id: "acme.gamma" });
      assert.equal(await read("acme.gamma"), "local");
      const gamma = JSON.parse(readFileSync(state, "utf8"))["acme.gamma"];
      assert.equal(gamma.sourceDirectory, canonicalFilePath(local));
      assert.equal(gamma.github, undefined);
    }

    const twice = github.repository("acme", "twice");
    twice.push("main", { ...plugin("a", "acme.twice", "a"), ...plugin("b", "acme.twice", "b") });
    const other = path.join(root, "twice"); mkdirSync(other);
    for (const [file, content] of Object.entries(plugin("", "acme.twice", "local"))) writeFileSync(path.join(other, file.slice(1)), content);
    writeFileSync(path.join(other, "litzio-plugin.json"), JSON.stringify({ ...JSON.parse(readFileSync(path.join(other, "litzio-plugin.json"), "utf8")), repository: "https://github.com/acme/twice" }));
    await installed({ directory: other });
    assert.deepEqual(await check("acme.twice"), { ...unchanged, id: "acme.twice", currentVersion: "1.0.0", sourceVersion: "1.0.0" });

    // Remote duplicate IDs and listing limits do not affect folder checks.
    const catalog = github.repository("acme", "catalog");
    catalog.push("main", Object.assign({}, ...Array.from({ length: 51 }, (_, i) => plugin(`p${String(i).padStart(2, "0")}`, `acme.c${i}`, `c${i}`))));
    const last = path.join(root, "last"); mkdirSync(last);
    for (const [file, content] of Object.entries(plugin("", "acme.c50", "local"))) writeFileSync(path.join(last, file.slice(1)), content);
    writeFileSync(path.join(last, "litzio-plugin.json"), JSON.stringify({ ...JSON.parse(readFileSync(path.join(last, "litzio-plugin.json"), "utf8")), repository: "https://github.com/acme/catalog" }));
    await installed({ directory: last });
    assert.deepEqual(await check("acme.c50"), { ...unchanged, id: "acme.c50", currentVersion: "1.0.0", sourceVersion: "1.0.0" });
    assert.equal(github.requests.length, requests);

    const limited = await host.invoke("install", { source: "https://github.com/acme/catalog" }) as any;
    assert.equal(limited.receipt.outcome, "failure");
    assert.match(limited.errors[0].message, /too many plugins to choose from/);
  } finally { await host.close(); await github.close(); rmSync(root, { recursive: true, force: true }); }
});

test("large dependency trees do not stall public operations, list, update checks or Host start", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-large-source-"));
  const id = "fixture.large", state = path.join(root, "state.json");
  const directory = lifecycleFixture(root, id, `export function activate() { return { operations: { read: () => "ready" }, status: () => ({ available: true, message: "Ready" }), dispose() {} }; }`);
  const manifestFile = path.join(directory, "litzio-plugin.json");
  writeFileSync(manifestFile, JSON.stringify({ ...JSON.parse(readFileSync(manifestFile, "utf8")), operations: [{ id: "read" }] }));
  const modules = path.join(directory, "node_modules", "large");
  for (let group = 0; group < 10; group++) {
    mkdirSync(path.join(modules, String(group)), { recursive: true });
    for (let file = 0; file < 500; file++) writeFileSync(path.join(modules, String(group), `${file}.js`), "x");
  }
  // Any synchronous walk of the installed node_modules shows up as a gap between probe ticks.
  let last = performance.now(), stall = 0;
  const probe = setInterval(() => { const now = performance.now(); stall = Math.max(stall, now - last); last = now; }, 10);
  let host = new PluginHost(state);
  try {
    await host.start();
    await host.invoke("install", { directory });
    writeFileSync(path.join(modules, "0", "added.js"), "x");
    const checking = host.invoke("check-updates", { id });
    const started = performance.now();
    const reply = await host.invokeOperation(`${id}.read`, {});
    const [listed] = await host.list();
    const elapsed = performance.now() - started;
    assert.equal((reply as { result?: unknown }).result, "ready");
    assert.equal(listed!.running, true);
    assert.equal(((await checking) as any).updates[0].available, false, "dependency folders are not source content");
    assert.ok(elapsed < 1500, `public operation and list took ${Math.round(elapsed)} ms with a large installed copy`);

    // Loading still compares the whole installed copy with the registration.
    writeFileSync(path.join(registeredCopy(state, id), "node_modules", "large", "0", "0.js"), "changed");
    await host.close();
    host = new PluginHost(state);
    await host.start();
    assert.equal((await host.list())[0]!.error, "Artifact changed; reload the plugin");
    await assert.rejects(host.invokeOperation(`${id}.read`, {}), /unavailable or plugin disabled/);
    assert.ok(stall < 1500, `Host stopped serving other work for ${Math.round(stall)} ms`);
  } finally { clearInterval(probe); await host.close(); rmSync(root, { recursive: true, force: true }); }
});

test("authoring and management actions refuse installed copies", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-installed-target-"));
  const state = path.join(root, "state.json"), id = "fixture.installed-target";
  const host = new PluginHost(state);
  const alias = path.join(root, "alias");
  try {
    await host.start();
    await host.invoke("install", { directory: lifecycleFixture(root, id) });
    const copy = registeredCopy(state, id), [before] = await host.list();
    symlinkSync(copy, alias, "junction");
    const targets = [copy, alias, ...(process.platform === "win32" ? [copy.toUpperCase()] : [])];
    for (const directory of targets) {
      for (const action of ["bundle", "dependencies"] as const) {
        await assert.rejects(host.invoke(action, { directory }), /belong to the Host/, `${action} ${directory}`);
      }
      await assert.rejects(host.invoke("scaffold", { directory: path.join(directory, "new"), id: "local.inside" }), /belong to the Host/);
      for (const action of ["validate", "install"] as const) {
        const reply = await host.invoke(action, { directory }) as any;
        assert.equal(reply.errors[0].code, "installed_copy", `${action} ${directory}`);
      }
      await assert.rejects(host.invoke("register", { directory }), /belong to the Host/);
    }
    // A target outside storage must not write into a copy through manifest paths or dependency links.
    writeFileSync(path.join(root, "litzio-plugin.json"), JSON.stringify({ screen: path.relative(root, path.join(copy, "screen.jsx")) }));
    await assert.rejects(host.invoke("bundle", { directory: root }), /belong to the Host/);
    const linkedDependencies = path.join(root, "linked-dependencies"); mkdirSync(linkedDependencies);
    writeFileSync(path.join(linkedDependencies, "package.json"), JSON.stringify({ dependencies: {} }));
    symlinkSync(copy, path.join(linkedDependencies, "node_modules"), "junction");
    await assert.rejects(host.invoke("dependencies", { directory: linkedDependencies }), /belong to the Host/);
    rmSync(path.join(linkedDependencies, "node_modules"));
    // A project npmrc cache cannot redirect npm's cache and logs into a copy; this project needs no network.
    const contents = () => fs.readdirSync(copy, { recursive: true }).map(String).sort();
    const copied = contents();
    writeFileSync(path.join(linkedDependencies, ".npmrc"), `cache=${path.join(copy, "npm-cache").replaceAll("\\", "/")}\n`);
    // npm/pnpm launchers export cache settings that would mask the project npmrc.
    const launcherEnv = Object.entries(process.env).filter(([name]) => /^npm_config_(cache|logs_dir)$/i.test(name));
    for (const [name] of launcherEnv) delete process.env[name];
    try { await host.invoke("dependencies", { directory: linkedDependencies }); }
    finally { for (const [name, value] of launcherEnv) process.env[name] = value; }
    assert.deepEqual(contents(), copied);
    // A relative Host data folder still keeps npm logs in the Host folder, not the project.
    const working = process.cwd(); process.chdir(root);
    const relativeHost = new PluginHost("relative-state.json");
    try { await relativeHost.invoke("dependencies", { directory: linkedDependencies }); }
    finally { await relativeHost.close(); process.chdir(working); }
    assert.equal(existsSync(path.join(linkedDependencies, "plugin-npm")), false);
    assert.ok(existsSync(path.join(root, "plugin-npm", "logs")));
    assert.equal(existsSync(path.join(copy, "screen.bundle.js")), false);
    const [after] = await host.list();
    assert.deepEqual([after!.digest, after!.running, after!.error], [before!.digest, true, undefined]);
  } finally { await host.close(); rmSync(alias, { force: true }); removeTestDirectory(root); }
});

// Host lifecycle and public-operation tests stay in-process.
// HTTP plugin scenarios cover browser registration/settings/secret integration.

test("the authoring references include all SDK screen guidance in the corresponding topic", () => {
  const topics = {
    "screens.md": "ui.ScreenLayout",
    "controls.md": "ui.Button",
    "files.md": "pickPath",
    "document-view.md": "ui.DocumentView",
  } as const;
  const sections = SCREEN_UI_GUIDANCE.split(/(?=^# )/m);
  const names = Object.keys(topics) as (keyof typeof topics)[];
  assert.equal(sections.length, names.length);
  for (const [index, name] of names.entries()) {
    const section = sections[index]!;
    assert.ok(section.includes(topics[name]), name);
    assert.ok(PLUGIN_AUTHORING_REFERENCES[name].startsWith(section), name);
  }
});

test("bundled job lookup example is a valid public operation and distinguishes absent records", () => {
  const operations = Array.from(PLUGIN_AUTHORING_REFERENCES["operations.md"].matchAll(/```json\n([^`]+)```/g), match => JSON.parse(match[1]))
    .find(value => Array.isArray(value) && value.some(op => op.id === "get-job"));
  assert.ok(operations);
  const manifest = validateManifest({ id: "fixture.jobs", name: "Jobs", entry: "host.mjs", screen: "screen.jsx", operations });
  const op = manifest.contributes.operations.find(op => op.id === "get-job")!;
  assert.equal(manifest.contributes.operations.find(op => op.workflow)?.status?.operation, "get-job");
  const input = compileSchema(op.inputSchema), output = compileSchema(op.outputSchema);
  assert.equal(input({ id: "job-1" }), true); assert.equal(input({}), false);
  for (const state of ["queued", "running", "succeeded", "failed", "cancelled", "not_found"]) {
    assert.equal(output({ id: "job-1", state, message: state }), true);
  }
  assert.equal(output({ id: "job-1", state: "succeeded", message: "Done", result: { path: "result.json" } }), true);
  assert.equal(output({ id: "job-1", state: "unknown", message: "Unknown" }), false);
});


















test("plugin management exposes only saved registration changes", async t => {
  const id = "fixture.registry";
  const source = testDirectory(t, "litzio-registry-source-");
  writeCodePluginManifest(source, {
    id, name: id, entry: "host.js",
    settingsSchema: { type: "object", properties: { label: { type: "string" } } },
    secrets: [{ id: "key", title: "Key", scope: "connection" }],
    operations: [{ id: "read", effect: "read", scope: "host", inputSchema: {}, outputSchema: {} }],
  });
  writeFileSync(path.join(source, "package.json"), JSON.stringify({ type: "module", version: "0.1.0" }));
  writeFileSync(path.join(source, "host.js"), `export function activate(c) {
    return { operations: { read: () => [c.settings.label ?? "old", !!c.secrets.key] },
      status: () => ({ available: true, message: "Fixture" }), dispose() {} };
  }`);

  for (const action of ["trust", "enable+trust", "enable", "disable", "unregister", "settings", "secret-set", "secret-delete"]) {
    for (const failAt of action === "settings" ? [0, 1, 2] : [0, 1]) {
      await t.test(`${action} ${failAt ? "EIO on save " + failAt : "success"}`, async t => {
        const file = path.join(testDirectory(t, "litzio-registry-"), "plugins.json");
        const hadSecret = action === "secret-delete" || action === "unregister";
        let secret = hadSecret ? "fixture-secret" : undefined;
        const host = new PluginHost(file, { secrets: {
          supported: true, async read() { return secret; }, async status() { return !!secret; },
          async set(_id, _key, value) { secret = value; }, async delete() { secret = undefined; },
        } });
        try {
          await host.invoke("register", { directory: source });
          const registrationId = (await host.list())[0]!.registrationId;
          const needsTrust = action === "trust" || action === "enable+trust";
          const running = !needsTrust && action !== "enable";
          if (running) await host.invoke("enable", { id, registrationId, trust: true });
          else if (!needsTrust) await host.invoke("trust", { id, registrationId });
          const read = async () => (await host.invokeOperation(`${id}.read`, {})).result;
          const check = async (trusted: boolean, enabled: boolean, settings: object) => {
            const plugin = (await host.list())[0]!;
            const saved = JSON.parse(readFileSync(file, "utf8"))[id];
            assert.deepEqual([saved.trusted, saved.enabled, saved.settings], [trusted, enabled, settings]);
            assert.deepEqual([plugin.trusted, plugin.enabled, plugin.settings, plugin.running], [trusted, enabled, settings, enabled]);
          };
          await check(!needsTrust, running, {});
          if (running) assert.deepEqual(await read(), ["old", hadSecret]);
          const request = () => {
            switch (action) {
              case "trust": return host.invoke("trust", { id, registrationId });
              case "enable+trust": return host.invoke("enable", { id, registrationId, trust: true });
              case "settings": return host.invoke("settings", { id, settings: { label: "new" } });
              case "secret-set": return host.setSecret(id, "key", "fixture-secret");
              case "secret-delete": return host.invoke("secret-delete", { id, name: "key" });
              default: return host.invoke(action, { id });
            }
          };
          if (failAt) {
            let writes = 0;
            const write = fs.writeFileSync;
            const fault = t.mock.method(fs, "writeFileSync", ((...args: Parameters<typeof write>) => {
              const target = args[0];
              if (typeof target === "string" && target.startsWith(file + ".") &&
                  /^\.[\da-f-]{36}\.tmp$/.test(target.slice(file.length)) && ++writes === failAt) {
                throw Object.assign(new Error("Registration write failed"), { code: "EIO" });
              }
              return write(...args);
            }));
            syncBuiltinESMExports();
            try { await assert.rejects(request(), { code: "EIO" }); }
            finally { fault.mock.restore(); syncBuiltinESMExports(); }
            assert.equal(writes, failAt);
            await check(!needsTrust, running, failAt === 2 ? { label: "new" } : {});
            if (needsTrust) await assert.rejects(host.invoke("enable", { id }), /trust/);
            // Earlier settings saves and separate secret writes still survive a later failure.
            assert.equal(!!secret, action === "secret-set" || action === "unregister");
            if (running) assert.deepEqual(await read(), ["old", hadSecret]);
            else await assert.rejects(read(), /disabled/);
          } else {
            await request();
            const enabled = !["trust", "disable", "unregister"].includes(action);
            if (action === "unregister") {
              assert.deepEqual(await host.list(), []);
              assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {});
            } else await check(true, enabled, action === "settings" ? { label: "new" } : {});
            assert.equal(!!secret, action === "secret-set");
            if (enabled) assert.deepEqual(await read(), [action === "settings" ? "new" : "old", !!secret]);
            else await assert.rejects(read(), /disabled/);
          }
        } finally { await host.close(); }
      });
    }
  }
});

test("local artifact trust, activation, admission, drain, settings persistence and assistant activity", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugins-"));
  const directory = path.join(root, "artifact"); mkdirSync(directory);
  const manifest = {id: "fixture.lifecycle",name: "Fixture",entry: "host.js",settingsSchema: { type: "object", properties: { label: { type: "string", minLength: 1 }, nested: { type: "object", properties: { value: { type: "string" } }, required: ["value"] } }, additionalProperties: false },operations: [{ id: "read", version: 1, effect: "read", scope: "host", inputSchema: { type: "object" }, outputSchema: { type: "string" } }],screen:"screen.jsx"};
  writeCodePluginManifest(directory,manifest);
  writeFileSync(path.join(directory, "package.json"), JSON.stringify({ type: "module", version: "0.1.0" }));
  writeFileSync(path.join(directory, "host.js"), `export function activate(c){return {operations:{read:async()=>{await new Promise(r=>setTimeout(r,50));return c.settings.label ?? "done"}},status:()=>({available:true,message:"Fixture"}),dispose(){}}}`);
  const host = new PluginHost(path.join(root, "state.json"), {  });
  try {
    await host.invoke("register", { directory });
    await assert.rejects(host.invoke("settings", { id: manifest.id, settings: { label: 42 } }), (error: any) => {
      assert.match(error.message, /Invalid settings/);
      assert.deepEqual(error.settingsIssues, [{ keyword: "type", path: "/label" }]);
      return true;
    });
    for (const [settings, keyword, fieldPath] of [[{ label: "" }, "minLength", "/label"], [{ nested: {} }, "required", "/nested/value"]] as const) {
      await assert.rejects(host.invoke("settings", { id: manifest.id, settings }), (error: any) => {
        assert.deepEqual(error.settingsIssues, [{ keyword, path: fieldPath }]); return true;
      });
    }
    const rejected = await executePluginTool(host, { action: "settings", id: manifest.id, settings: { label: 42 } }, () => {});
    assert.equal(rejected.error, "Plugin management failed; inspect plugin status.");
    const collision = path.join(root, "collision"); mkdirSync(collision);
    writeFileSync(path.join(collision, "package.json"), JSON.stringify({ type: "module", version: "0.1.0" }));
    writeFileSync(path.join(collision, "host.js"), "throw new Error('Must not import conflicting plugin')");
    writeCodePluginManifest(collision,{ ...manifest, id: "fixture", operations: [{ ...manifest.operations[0], id: "lifecycle.read" }] });
    await assert.rejects(host.invoke("register", { directory: collision }), /collision/);
    const registered = (await host.list())[0]!;
    assert.equal(registered.running, false);
    await assert.rejects(host.invoke("enable", { id: manifest.id }), /trust/);
    await host.invoke("trust", { id: manifest.id, registrationId: registered.registrationId });
    await host.invoke("enable", { id: manifest.id });
    const admitted = host.invokeOperation("fixture.lifecycle.read", {});
    const disabling = host.invoke("disable", { id: manifest.id });
    await new Promise(resolve => setImmediate(resolve));
    await assert.rejects(host.invokeOperation("fixture.lifecycle.read", {}), /disabled/);
    await disabling; assert.equal((await admitted).result, "done");
    await host.invoke("settings", { id: manifest.id, settings: { label: "saved" } });
    assert.deepEqual((await host.list())[0]?.settings, { label: "saved" });
    const activities: unknown[] = [];
    await executePluginTool(host, { action: "enable", id: manifest.id }, entry => { activities.push(entry); });
    assert.deepEqual(activities, [{ action: "enable", id: manifest.id, outcome: "success" }]);
    assert.equal((await host.list())[0]?.running, true);
    await executePluginTool(host, { action: "settings", id: manifest.id, settings: { label: "live" } }, () => {});
    assert.equal((await host.invokeOperation("fixture.lifecycle.read", {})).result, "live");
    writeFileSync(path.join(directory, "extra.js"), "// updated artifact");
    await host.invoke("settings", { id: manifest.id, settings: { label: "recovered" } });
    assert.equal((await host.list())[0]!.trusted, true);
    assert.equal((await host.list())[0]?.running, true);
    assert.equal((await host.invokeOperation("fixture.lifecycle.read", {})).result, "recovered");
    await host.invoke("reload", { id: manifest.id });
    assert.equal((await host.invokeOperation("fixture.lifecycle.read", {})).result, "recovered");
    await host.invoke("disable", { id: manifest.id });
    const { statSync, utimesSync } = await import("node:fs");
    const entry = path.join(directory, "host.js"), metadata = statSync(entry);
    writeFileSync(entry, readFileSync(entry, "utf8").replace('"done"', '"edit"'));
    utimesSync(entry, metadata.atime, metadata.mtime);
    assert.equal((await host.list())[0]!.trusted, true);
    writeFileSync(path.join(directory, "extra.js"), "changed");
    await host.invoke("enable", { id: manifest.id });
    assert.equal(new PluginHost(path.join(root, "state.json")) instanceof PluginHost, true);
  } finally { await host.close(); rmSync(root, { recursive: true, force: true }); }
});
import { fileURLToPath, pathToFileURL } from "node:url";
import { ASSISTANT_INSTRUCTIONS, ProviderConnections } from "../server/provider-connections.ts";
import { AssistantConversations } from "../server/assistant-conversations.ts";
import { RootAccess } from "../server/file-access.ts";
test("Codex plugin tools share Host reads, enforce turn permission and restore metadata-only activity", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-activity-"));
  const log = path.join(root, "provider.jsonl"), secret = "synthetic-plugin-tool-PAT-private";
  const connection = new ProviderConnections(path.join(root, "assistant"), { bin: process.execPath, args: [fileURLToPath(new URL("./fixtures/codex-app-server.mjs", import.meta.url)), log] }, undefined, { packaged: false, checkoutRoot: root });
  const host = new PluginHost(path.join(root, "plugins.json"), { secrets: { supported: true, async read() { return secret; }, async set() {}, async status() { return true; }, async delete() {} } });
  const conversations = new AssistantConversations(connection, new RootAccess([root]), () => host);
  try {
    const settings = { provider: "codex" as const, permissionMode: "full-access" as const, model: "gpt-6.1-sol", reasoningEffort: "medium" };
    const directory = lifecycleFixture(root, "fixture.lookup", `export function activate(c){return {operations:{
      read:({mode})=>{if(mode==='auth')throw Object.assign(Error(c.secrets.pat),{kind:'auth'});if(mode==='invalid')return 7;return mode==='empty'?[]:['output-only-marker',c.secrets.pat]},
      echo:()=>({[c.secrets.pat]:'echoed as key',value:c.secrets.pat}),
      nested:()=>[{safe:{['prefix-'+c.secrets.pat+'-suffix']:[{value:c.secrets.pat}]}}],
      connection:()=>({ok:true,message:'Connected'}), hidden:()=>{throw Error('must not run')}, write:()=>{throw Error('must not run')}
    },status:()=>({available:true,message:'Ready'}),dispose(){}}}`);
    const manifestFile = path.join(directory, "litzio-plugin.json"), manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
    const operation = { version: 1, scope: "host", effect: "read", inputSchema: { type: "object" }, outputSchema: {} };

    manifest.secrets = [{ id: "pat", title: "Access token", scope: "connection", required: true }];
    Object.assign(manifest,{ healthCheck: "connection", operations: [
      { ...operation, id: "read", assistant: true, inputSchema: { type: "object", properties: { mode: { type: "string" }, query: { type: "string" } }, required: ["mode"], additionalProperties: false }, outputSchema: { type: "array", items: { type: "string" } } },
      { ...operation, id: "connection", outputSchema: { type: "object" } }, { ...operation, id: "hidden" }, { ...operation, id: "write", effect: "write", assistant: true },
      { ...operation, id: "echo", assistant: true, outputSchema: { type: "object", additionalProperties: { type: "string" } } },
      { ...operation, id: "nested", assistant: true, outputSchema: { type: "array", items: { type: "object" } } },
    ] });
    writeFileSync(manifestFile, JSON.stringify(manifest));
    await host.invoke("register", { directory });
    await host.invoke("trust", { id: manifest.id, registrationId: (await host.list())[0]!.registrationId });
    await host.invoke("enable", { id: manifest.id });
    const conversation = await conversations.send({ message: "Inspect plugins", folders: [root], model: settings.model, reasoningEffort: settings.reasoningEffort }, settings);
    const start = readFileSync(log, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line)).find(entry => entry.method === "thread/start");
    assert.ok(start.params.dynamicTools.some((tool: any) => tool.name === "invoke_plugin_operation"));
    const invoke = async (operation: string, input: unknown, id = conversation.id) => {
      const response: any = await connection.client.request("fixture/tool", { threadId: id, tool: "invoke_plugin_operation", arguments: { operation, input } });
      return { success: response.result.success, ...JSON.parse(response.result.contentItems[0].text) };
    };
    const health = await invoke("fixture.lookup.connection", {});
    assert.equal(health.success, true); assert.deepEqual(health.result, { ok: true, message: "Connected" });
    const read = await invoke("fixture.lookup.read", { mode: "success", query: "input-only-marker" });
    assert.equal(read.success, true); assert.deepEqual(read.result, ["output-only-marker", "[secret]"]);
    assert.equal(read.receipt.scope, "host"); assert.equal(read.receipt.outcome, "success");
    const empty = await invoke("fixture.lookup.read", { mode: "empty" });
    assert.equal(empty.success, true); assert.deepEqual(empty.result, []);
    const auth = await invoke("fixture.lookup.read", { mode: "auth" });
    assert.equal(auth.recovery.action,"request_permission");
    assert.equal(auth.success, false); assert.equal(auth.errorKind, "forbidden"); assert.equal(auth.receipt.outcome, "failure");
    for (const name of ["echo", "nested"]) {
      const refused = await invoke(`fixture.lookup.${name}`, {});
      assert.equal(refused.success, false, "Secret-bearing dynamic keys must not reach the provider");
      assert.equal(refused.errorKind, "unavailable"); assert.equal(refused.receipt.outcome, "failure");
      assert.ok(!("result" in refused)); assert.equal(JSON.stringify(refused).includes(secret), false);
    }
    for (const name of ["hidden", "write"]) {
      const denied = await invoke(`fixture.lookup.${name}`, {});
      assert.equal(denied.success, false); assert.equal(denied.errorKind, "forbidden"); assert.equal(denied.activity.outcome, "refused");
    }
    for (const input of [{ mode: "invalid" }, { mode: 1 }]) {
      const invalid = await invoke("fixture.lookup.read", input);
      assert.equal(invalid.success, false); assert.equal(invalid.errorKind, typeof input.mode === "number" ? "invalid_input" : "unavailable"); assert.ok(!("result" in invalid));
    }
    for (const action of ["list", "scaffold", "reload"]) {
      const response: any = await connection.client.request("fixture/tool", { threadId: conversation.id, tool: "manage_plugins", arguments: action === "list" ? { action } : action === "scaffold" ? { action, directory: path.join(root, "scaffolded"), id: "local.fixture" } : { action, id: "missing.plugin" } });
      assert.equal(conversations.current(conversation.id).userInput, undefined);
      assert.equal(response.result.success, action !== "reload");
      assert.match(response.result.contentItems[0].text, /activity/);
      assert.ok(conversations.current(conversation.id).turns.flatMap(t => t.items).some(item => item.text.includes(`plugins.${action}`)));
    }
    await connection.client.request("fixture/finish", { threadId: conversation.id });
    const restored = await conversations.resume(conversation.id, settings);
    assert.ok(restored.turns.flatMap(t => t.items).some(item => item.text === "plugins.reload (missing.plugin): failure"));
    const activity = restored.turns.flatMap(t => t.items).filter(item => item.text.startsWith("invoke_plugin_operation"));
    assert.ok(activity.some(item => item.text.includes("fixture.lookup.read") && item.status === "failed"));
    const recorded = JSON.stringify(activity);
    assert.match(recorded, /requestId/);
    assert.ok(activity.every(item => Number.isFinite(JSON.parse(item.toolResult!.contentItems[0]!.text!).activity.at)));
    assert.doesNotMatch(recorded, /input-only-marker|output-only-marker|synthetic-plugin-tool-PAT-private/);
    assert.equal(readFileSync(log, "utf8").includes(secret), false);
    const readOnly = { ...settings, permissionMode: "read-only" as const };
    const restricted = await conversations.send({ message: "Inspect only", folders: [root], model: settings.model, reasoningEffort: settings.reasoningEffort }, readOnly);
    for (const name of ["read", "connection"]) {
      const allowed = await invoke(`fixture.lookup.${name}`, name === "read" ? { mode: "success" } : {}, restricted.id);
      assert.equal(allowed.success, true); assert.equal(allowed.receipt.outcome, "success");
    }
    for (const name of ["hidden", "write"]) {
      const denied = await invoke(`fixture.lookup.${name}`, {}, restricted.id);
      assert.equal(denied.success, false); assert.equal(denied.errorKind, "forbidden");
      assert.equal(denied.activity.outcome, "refused");
      assert.match(denied.error, /assistant:true/); assert.match(denied.error, /Broader turn permissions do not enable/);
    }
    const manage = async (args: unknown) => {
      const response: any = await connection.client.request("fixture/tool", { threadId: restricted.id, tool: "manage_plugins", arguments: args });
      return { success: response.result.success, ...JSON.parse(response.result.contentItems[0].text) };
    };
    for (const action of ["list", "validate", "settings"]) {
      const result = await manage(action === "list" ? { action } : action === "validate" ? { action, directory } : { action, id: manifest.id });
      assert.equal(result.success, true);
    }
    for (const args of [
      { action: "disable", id: manifest.id }, { action: "reload", id: manifest.id },
      { action: "enable", id: manifest.id }, { action: "unregister", id: manifest.id },
      { action: "settings", id: manifest.id, settings: {} }, { action: "register", directory },
      { action: "trust", id: manifest.id, registrationId: (await host.list())[0]!.registrationId },
      { action: "scaffold", id: "local.readonly" },
    ]) {
      const denied = await manage(args);
      assert.equal(denied.success, false, args.action);
      assert.equal(denied.activity.outcome, "failure");
      assert.match(denied.error, new RegExp(args.action));
      assert.match(denied.error, /Favorite folders only or Full access; workflow: Specified folders only or Full access/);
    }
    const redacted = await invoke("fixture.lookup.read", { mode: "success" }, restricted.id);
    assert.deepEqual(redacted.result, ["output-only-marker", "[secret]"]);
    await connection.client.request("fixture/finish", { threadId: restricted.id });
    await host.invoke("disable", { id: manifest.id });
    await assert.rejects(host.invokeAssistantOperation("fixture.lookup.read", { mode: "success" }), (error: any) => error.kind === "unavailable");
  } finally { await connection.close(); await host.close(); removeTestDirectory(root); }
});

function lifecycleFixture(root: string, id: string, code = "export function activate(){return {operations:{},status:()=>({available:true,message:'Fixture'}),dispose(){}}}") {
  const directory = path.join(root, id); mkdirSync(directory);
  writeFileSync(path.join(directory, "package.json"), JSON.stringify({ type: "module", version: "0.1.0" }));
  writeCodePluginManifest(directory,{id,name: id,entry: "host.js",screen:"screen.jsx"});
  writeFileSync(path.join(directory, "screen.jsx"), "export default function Screen(){return null}");
  writeFileSync(path.join(directory, "host.js"), code);
  return directory;
}

test("time series candidates follow the enabled installation across reload and disable", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-presets-"));
  const host = new PluginHost(path.join(root, "state.json"), {
    storageDirectory: path.join(root, "storage"), dataDirectory: path.join(root, "data"),
  });
  const id = "fixture.signals", name = id + "/start";
  const directory = lifecycleFixture(root, id);
  const write = (signals: string[]) => writeFileSync(path.join(directory, "start.json"),
    JSON.stringify({ graphs: [{ signals }] }));
  const list = async (selected?: string) => listPresets(path.join(root, "user"), ["Time", "A", "B"], selected, await host.timeseriesPresets());
  try {
    writeCodePluginManifest(directory, { id, name: "Signals", entry: "host.js", screen: "screen.jsx",
      timeseriesPresets: [{ id: "start", label: "Start", file: "start.json" }] });
    write([]);
    assert.equal((await host.invoke("validate", { directory }) as any).valid, false);
    write(["A", "missing"]);
    await host.invoke("install", { directory });
    write(["B"]);
    assert.equal(presetRequest({ action: "preset-list", path: "data.csv", name }).name, name);
    const candidate = (await list(name)).candidates[0]!;
    assert.deepEqual([candidate.source, candidate.name, candidate.matched, candidate.missing],
      ["plugin", name, ["A"], ["missing"]]);
    assert.throws(() => presetRequest({ action: "preset-delete", name }));
    assert.throws(() => presetRequest({ action: "preset-save", name, preset: candidate.preset, overwrite: true }));
    await host.invoke("reload", { id });
    assert.deepEqual((await list()).candidates[0]!.matched, ["B"]);
    await host.invoke("disable", { id });
    assert.deepEqual((await list()).candidates, []);
    await assert.rejects(list(name), /프리셋/);
    await host.invoke("register", { directory });
    assert.equal((await host.list())[0]!.trusted, false);
    assert.deepEqual((await list()).candidates, []);
  } finally {
    await host.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("screen signals retain only the newest eight for up to fifteen seconds per activation", async () => {
  const { createPluginScreenSignals } = await import("../server/plugins/plugin-screen-signals.ts");
  let time = 0;
  const signals = createPluginScreenSignals("fixture.code", "current", () => time);
  for (let seq = 1; seq <= 9; seq++) {
    time++;
    signals.post(JSON.stringify(seq));
  }
  const received = signals.read();
  assert.deepEqual(received.map(({ json }) => JSON.parse(json)), [2, 3, 4, 5, 6, 7, 8, 9]);
  assert.ok(received.every(({ plugin, revision }) => plugin === "fixture.code" && revision === "current"));
  const cursor = received.at(-2)!.cursor;
  assert.deepEqual(signals.read(cursor), received.slice(-1));
  assert.deepEqual(signals.read(cursor), received.slice(-1), "one window's reading leaves the signal available to other windows");
  time = 15_002;
  assert.deepEqual(signals.read(), received.slice(1));
  time = 15_009;
  assert.deepEqual(signals.read(), []);
  const next = createPluginScreenSignals("fixture.code", "next", () => time);
  next.post("null");
  assert.deepEqual(next.read(cursor).map(({ json, revision }) => [json, revision]), [["null", "next"]]);
  next.clear();
  assert.deepEqual(next.read(), []);
  signals.clear();
});

test("Node notifications and badges follow the committed plugin activation", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-notifications-"));
  const id = "fixture.notifications", peer = "fixture.peer-notifications";
  const secretWriteStarted = Promise.withResolvers<void>();
  const secretWrite = Promise.withResolvers<void>();
  const host = new PluginHost(path.join(root, "state.json"), {
    dataDirectory: path.join(root, "data"), assistantDirectory: path.join(root, "assistant"),
    secrets: {
      supported: true, async read() { return undefined; }, async status() { return false; }, async delete() {},
      async set() {
        secretWriteStarted.resolve();
        await secretWrite.promise;
        throw new Error("Fixture secret write failed");
      },
    },
  });
  const disposed = path.join(root, "badge-dispose.txt");
  const source = (ready: boolean) => `import { PluginPublicError } from "@litzio/plugin-sdk";
    import { writeFileSync } from "node:fs";
    export async function activate({notify, clearNotification, setBadge}) {
      await setBadge({count:3});
      await notify({id:"boot",message:"Plugin started",severity:"info"});
      return {operations:{
        publish: async ({id, message, severity}) => {
          if (id === "badge") {
            for (const input of [-1, 1.5, NaN, Infinity, "1", null, 1n].map(count => ({count})).concat([
              [], undefined, "NEW", 5, {tone:"other"}, {color:undefined}, {count:0,tone:null}
            ])) {
              try { await setBadge(input); return "accepted invalid badge"; }
              catch (error) { if (!(error instanceof PluginPublicError) || error.code !== "badge_invalid_input") throw error; }
            }
            await setBadge({tone:"warning"});
            return "ok";
          }
          try { await notify({id,message,severity}); return "ok"; }
          catch (error) { if (error instanceof PluginPublicError) return error.code; throw error; }
        },
        clear: async ({id}) => { await clearNotification(id); return "ok"; },
        fill: async () => {
          for (let i = 0; i < 20; i++) await notify({id:"item-" + i,message:"In queue",severity:"warning"});
          return "ok";
        },
      }, status: () => ({available:${ready ? 'true' : '"invalid"'}, message:"Ready"}), async dispose() {
        try { await setBadge(null); }
        catch (error) { if (error instanceof PluginPublicError) writeFileSync(${JSON.stringify(disposed)}, error.code); }
      }};
    }`;
  const scope = { access: LOCAL_FILE_ACCESS, plugins: host };
  const read = async () => (await executeViewOperation({ action: "notifications" }, scope)).notifications!;
  const publish = (notificationId: string, message: string, severity = "info") =>
    host.invokeOperation(id + ".publish", { id: notificationId, message, severity }, undefined, id);
  try {
    const directory = lifecycleFixture(root, id, source(true));
    writeCodePluginManifest(directory, { id, name: id, entry: "host.js", screen: "screen.jsx",
      secrets: [{ id: "token", title: "Fixture token", scope: "connection", required: false }],
    });
    await host.invoke("install", { directory });
    await host.invoke("install", { directory: lifecycleFixture(root, peer, source(true)) });
    const initial = (await read()).find(item => item.plugin === id)!;
    assert.equal(initial.name, id);
    const observed = await executeViewOperation({ action: "screens", screenCode: false }, scope);
    assert.deepEqual(observed.notifications, await read());
    assert.ok("badges" in observed);
    assert.deepEqual(observed.badges, { [id]: { count: 3 }, [peer]: { count: 3 } });
    assert.equal((await publish("badge", "Validate")).result, "ok");
    assert.deepEqual(host.viewBadges()[id], { tone: "warning" });
    assert.equal((await publish("boot", "Updated message", "error")).result, "ok");
    assert.deepEqual((await read()).find(item => item.plugin === id), {
      ...initial, message: "Updated message", severity: "error",
    });
    assert.equal((await publish(" ", "Message")).result, "notification_invalid_id");
    assert.equal((await publish("invalid", "  ")).result, "notification_invalid_input");
    assert.equal((await publish("invalid", "Message", "success")).result, "notification_invalid_input");
    assert.equal((await host.invokeOperation(id + ".clear", { id: "boot" }, undefined, id)).result, "ok");
    assert.equal((await read()).some(item => item.plugin === id), false);
    assert.equal((await publish("boot", "New cause")).result, "ok");
    assert.notEqual((await read()).find(item => item.plugin === id)?.occurrence, initial.occurrence);
    assert.equal((await host.invokeOperation(id + ".fill", {}, undefined, id)).result, "ok");
    const full = await read();
    assert.deepEqual(full.filter(item => item.plugin === id).map(item => item.id),
      Array.from({ length: 20 }, (_, i) => "item-" + i));
    assert.equal(full.find(item => item.plugin === peer)?.id, "boot");

    const rejectedWrite = assert.rejects(host.setSecret(id, "token", "fixture-token"), /Fixture secret write failed/);
    await Promise.race([secretWriteStarted.promise, rejectedWrite]);
    try { assert.deepEqual(await read(), full); assert.deepEqual(host.viewBadges()[id], { tone: "warning" }); }
    finally { secretWrite.resolve(); await rejectedWrite; }
    assert.deepEqual(await read(), full);

    writeFileSync(path.join(directory, "host.js"), source(false));
    await assert.rejects(host.invoke("reload", { id }));
    assert.deepEqual(await read(), full);
    assert.deepEqual(host.viewBadges()[id], { tone: "warning" });
    assert.equal(readFileSync(disposed, "utf8"), "badge_unavailable");
    writeFileSync(path.join(directory, "host.js"), source(true));
    await host.invoke("reload", { id });
    assert.deepEqual(host.viewBadges()[id], { count: 3 });
    assert.deepEqual((await read()).filter(item => item.plugin === id).map(item => item.id), ["boot"]);
    await host.invoke("disable", { id });
    assert.deepEqual(host.viewBadges(), { [peer]: { count: 3 } });
    assert.deepEqual((await read()).map(item => item.plugin), [peer]);
    await host.invoke("unregister", { id: peer });
    assert.deepEqual(await read(), []);
    assert.deepEqual(host.viewBadges(), {});
    await host.invoke("enable", { id });
    assert.deepEqual((await read()).map(item => item.plugin), [id]);
  } finally {
    try { await host.close(); } finally { removeTestDirectory(root); }
  }
  assert.deepEqual(await read(), []);
});

test("plugin data survives updates and Host restart, and unregister clears its folder and storage", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-storage-"));
  const storageDirectory = path.join(root, "plugin-storage"), state = path.join(root, "state.json");
  const dataDirectory = path.join(root, "plugin-data");
  const id = "fixture.storage", otherId = "fixture.other-storage";
  const code = `import {accessSync, readFileSync, writeFileSync} from "node:fs";
  import {join} from "node:path";
  export function activate({storage, dataDirectory}) {
    const file = join(dataDirectory, "model.bin");
    return {operations: {
      read: async () => (await storage.get("view")) ?? null,
      writeFile: ({content}) => { writeFileSync(file, content); return dataDirectory; },
      readFile: () => readFileSync(file, "utf8"),
    }, status: () => ({available:true,message:"Ready"}), dispose() { accessSync(dataDirectory); }};
  }`;
  let host = new PluginHost(state, { storageDirectory, dataDirectory });
  const screen = (method: string, key: string, value?: unknown) => host.invoke("screen-storage", { plugin: id, method, key, value }) as Promise<any>;
  const show = (id: string) => host.invoke("storage-show", { id }) as Promise<any>;
  const fileOperation = (plugin: string, operation: string, input = {}) => host.invokeOperation(plugin + "." + operation, input, undefined, plugin);
  const saved = { filter: ["open"], order: "latest" };
  try {
    const directory = lifecycleFixture(root, id, code);
    const other = lifecycleFixture(root, otherId, code);
    await host.invoke("install", { directory });
    await host.invoke("install", { directory: other });
    assert.equal((await screen("set", "view", saved)).receipt.outcome, "success");
    assert.deepEqual((await host.invokeOperation(id + ".read", {}, undefined, id)).result, saved);
    assert.equal((await host.invokeOperation(otherId + ".read", {}, undefined, otherId)).result, null);
    const firstData = (await fileOperation(id, "writeFile", { content: "first model" })).result;
    const otherData = (await fileOperation(otherId, "writeFile", { content: "other model" })).result;
    const expectedData = (plugin: string) => path.join(dataDirectory, createHash("sha256").update(plugin).digest("hex"));
    assert.equal(firstData, expectedData(id));
    assert.equal(otherData, expectedData(otherId));
    assert.notEqual(firstData, otherData);

    writeFileSync(path.join(directory, "host.js"), code.replace(
      "function activate({storage, dataDirectory}) {", 'async function activate({storage, dataDirectory}) { await storage.set("view", "failed candidate");',
    ));
    await assert.rejects(host.invoke("reload", { id }));
    assert.deepEqual((await screen("get", "view")).result, saved);
    writeFileSync(path.join(directory, "host.js"), code.replace("Ready", "Updated"));
    await host.invoke("reload", { id });
    writeFileSync(path.join(directory, "host.js"), code.replace("Ready", "New version"));
    await host.invoke("update", { id });
    assert.equal((await fileOperation(id, "readFile")).result, "first model");
    await host.invoke("disable", { id });
    assert.deepEqual((await show(id)).storage.view, saved);
    await host.invoke("enable", { id });
    await host.close();
    host = new PluginHost(state, { storageDirectory, dataDirectory });
    await host.start();
    assert.deepEqual((await screen("get", "view")).result, saved);
    assert.equal((await fileOperation(id, "readFile")).result, "first model");
    const pending = screen("set", "pending", "last write");
    const removed = await host.invoke("unregister", { id }) as any;
    assert.equal((await pending).receipt.outcome, "success");
    assert.equal(removed.receipt.outcome, "success");
    assert.equal(removed.retainedDataDirectory, undefined);
    assert.equal(removed.retainedStorageFile, undefined);
    assert.deepEqual(Object.keys((await show(id)).storage), []);
    assert.equal(existsSync(expectedData(id)), false);
    assert.equal((await fileOperation(otherId, "readFile")).result, "other model");
    await host.invoke("install", { directory });
    assert.equal((await screen("get", "view")).result, undefined);
    assert.equal(existsSync(path.join(expectedData(id), "model.bin")), false);
  } finally {
    await host.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("storage cleanup retries require a verified absence and cannot clear a new installation", async t => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-cleanup-"));
  const id = "fixture.storage", state = path.join(root, "plugins.json"), directory = lifecycleFixture(root, id);
  const storageDirectory = path.join(root, "storage"), dataDirectory = path.join(root, "data");
  const file = path.join(storageDirectory, createHash("sha256").update(id).digest("hex") + ".json");
  const open = () => new PluginHost(state, { storageDirectory, dataDirectory, warn: () => {} });
  let host = open();
  t.after(async () => { await host.close(); removeTestDirectory(root); });
  const read = async () => ((await host.invoke("storage-show", { id })) as any).storage.view;
  const retry = () => host.invoke("storage-clear", { unregisteredId: id }) as Promise<any>;
  const write = async (value: string) => {
    assert.equal((await host.invoke("screen-storage", { plugin: id, method: "set", key: "view", value }) as any).receipt.outcome, "success");
  };
  const removeLocked = async () => {
    const unlink = fs.unlinkSync;
    const lock = t.mock.method(fs, "unlinkSync", (name: fs.PathLike) => {
      if (name === file) throw Object.assign(new Error("locked"), { code: "EBUSY" });
      unlink(name);
    });
    try {
      const result = await host.invoke("unregister", { id }) as any;
      assert.equal(result.receipt.outcome, "success");
      assert.deepEqual(result.plugins, []);
      assert.equal(result.retainedStorageFile, file);
      assert.equal((await retry()).code, "storage_io");
    } finally { lock.mock.restore(); }
  };
  await host.invoke("install", { directory });
  await write("first");
  await removeLocked();
  assert.equal(await read(), "first");
  assert.equal((await retry()).receipt.outcome, "success");
  assert.equal(existsSync(file), false);

  await host.invoke("install", { directory });
  await write("second");
  await removeLocked();
  await host.close();
  fs.renameSync(state, state + ".backup");
  host = open();
  await host.start();
  assert.equal((await retry()).code, "registration_unavailable");
  writeFileSync(state, "{");
  assert.equal((await retry()).code, "registration_unavailable");
  fs.unlinkSync(state);
  const entry = path.join(directory, "host.js"), code = readFileSync(entry, "utf8");
  writeFileSync(entry, code.replace("return {operations:", 'throw new Error("failed");return {operations:'));
  assert.equal((await host.invoke("install", { directory }) as any).receipt.outcome, "failure");
  assert.equal(await read(), "second");
  writeFileSync(entry, code);
  const install = host.invoke("install", { directory }) as Promise<any>;
  const stale = retry();
  assert.equal((await install).receipt.outcome, "success");
  assert.equal((await stale).code, "plugin_already_registered");
  assert.equal(await read(), "second");
  await write("new");
  assert.equal((await retry()).code, "plugin_already_registered");
  assert.equal(await read(), "new");
});

test("unregister succeeds and reports the remaining data path when cleanup is blocked", async t => {
  for (const blocked of ["locked directory", "linked root", "linked directory"]) await t.test(blocked, async t => {
    const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-data-cleanup-"));
    const dataDirectory = path.join(root, "plugin-data"), warnings: string[] = [];
    const id = "fixture.cleanup", key = createHash("sha256").update(id).digest("hex");
    const directory = path.join(dataDirectory, key), outside = path.join(root, "outside");
    const host = new PluginHost(path.join(root, "state.json"), { dataDirectory, warn: message => warnings.push(message) });
    try {
      const source = lifecycleFixture(root, id, `import {existsSync} from "node:fs";
        import {join} from "node:path";
        export function activate({dataDirectory}) {
          const message = existsSync(join(dataDirectory, "model.bin")) ? "has model" : "empty";
          return {operations: {}, status: () => ({available: true, message}), dispose() {}};
        }`);
      await host.invoke("register", { directory: source });
      const retained = blocked === "linked root" ? path.join(outside, key) : blocked === "linked directory" ? outside : directory;
      mkdirSync(retained, { recursive: true });
      const marker = path.join(retained, "model.bin");
      writeFileSync(marker, "cache");
      if (blocked !== "locked directory") {
        if (blocked === "linked directory") mkdirSync(dataDirectory);
        symlinkSync(outside, blocked === "linked root" ? dataDirectory : directory, process.platform === "win32" ? "junction" : "dir");
      }
      const target = canonicalFilePath(retained);
      const rm = fs.promises.rm;
      const fault = t.mock.method(fs.promises, "rm", async (...args: Parameters<typeof rm>) => {
        if (args[0] === target && blocked === "locked directory") throw Object.assign(new Error("fixture lock"), { code: "EBUSY" });
        return rm(...args);
      });
      syncBuiltinESMExports();
      try {
        const removed = await host.invoke("unregister", { id }) as any;
        assert.equal(removed.receipt.outcome, "success");
        assert.equal(removed.retainedDataDirectory, directory);
        assert.deepEqual(removed.plugins, []);
        assert.ok(warnings.some(message => message.includes(JSON.stringify(directory))));
        assert.equal(readFileSync(marker, "utf8"), "cache");
        if (blocked === "locked directory") {
          warnings.length = 0;
          const registered = await host.invoke("register", { directory: source }) as any;
          assert.equal(registered.receipt.outcome, "success");
          assert.equal(registered.retainedDataDirectory, directory);
          assert.ok(warnings.some(message => message.includes(JSON.stringify(directory))));
          await host.invoke("unregister", { id });
        }
      } finally { fault.mock.restore(); syncBuiltinESMExports(); }
      if (blocked === "locked directory") {
        const installed = await host.invoke("install", { directory: source }) as any;
        assert.equal(installed.receipt.outcome, "success");
        assert.equal(installed.retainedDataDirectory, undefined);
        assert.equal(installed.plugins[0].status.message, "empty");
        assert.equal(existsSync(marker), false);
      }
    } finally {
      await host.close();
      removeTestDirectory(root);
    }
  });
});

test("a restarted Host refuses to delete through a repointed data root junction", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-moved-data-"));
  const a = path.join(root, "a"), b = path.join(root, "b"), alias = path.join(root, "data");
  const linkType = process.platform === "win32" ? "junction" : "dir";
  const id = "fixture.moved-data", key = createHash("sha256").update(id).digest("hex");
  const state = path.join(root, "state.json"), dataDirectory = path.join(alias, "plugin-data");
  const warnings: string[] = [], options = { dataDirectory, warn: (message: string) => warnings.push(message) };
  const aModel = path.join(a, "plugin-data", key, "model.bin"), bModel = path.join(b, "plugin-data", key, "model.bin");
  let host: PluginHost | undefined;
  try {
    mkdirSync(a);
    symlinkSync(a, alias, linkType);
    host = new PluginHost(state, options);
    await host.invoke("install", { directory: lifecycleFixture(root, id) });
    writeFileSync(aModel, "original model");
    await host.invoke("disable", { id });
    await host.close();
    host = new PluginHost(state, options);
    await host.start();
    assert.equal((await host.list())[0]!.enabled, false);

    mkdirSync(path.dirname(bModel), { recursive: true });
    writeFileSync(bModel, "other model");
    fs.renameSync(alias, path.join(root, "original-link"));
    symlinkSync(b, alias, linkType);
    const removed = await host.invoke("unregister", { id }) as any;
    assert.equal(removed.receipt.outcome, "success");
    assert.equal(removed.retainedDataDirectory, path.join(dataDirectory, key));
    assert.ok(warnings.some(message => message.includes(JSON.stringify(removed.retainedDataDirectory))));
    assert.equal(readFileSync(aModel, "utf8"), "original model");
    assert.equal(readFileSync(bModel, "utf8"), "other model");
  } finally {
    await host?.close();
    removeTestDirectory(root);
  }
});

test("Host storage serializes concurrent changes and preserves data on quota or corruption failures", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-storage-failure-"));
  const storageDirectory = path.join(root, "plugin-storage");
  const host = new PluginHost(path.join(root, "state.json"), { storageDirectory });
  const id = "fixture.storage";
  const screen = (method: string, key: string, value?: unknown) => host.invoke("screen-storage", { plugin: id, method, key, value }) as Promise<any>;
  const show = () => host.invoke("storage-show", { id }) as Promise<any>;
  const clear = () => host.invoke("storage-clear", { id }) as Promise<any>;
  const file = path.join(storageDirectory, createHash("sha256").update(id).digest("hex") + ".json");
  try {
    await host.invoke("install", { directory: lifecycleFixture(root, id) });
    const results = await Promise.all(Array.from({ length: 128 }, (_, index) => screen("set", `key-${index}`, index)));
    assert.ok(results.every(result => result.receipt.outcome === "success"));
    const before = await show();
    assert.equal(before.storage["key-0"], 0);
    assert.equal(before.storage["key-127"], 127);
    const extra = await screen("set", "extra", true);
    assert.equal(extra.code, "storage_limit");
    assert.match(extra.message, /key count is 129.*128/);
    assert.equal((await screen("set", "key-0", undefined)).code, "storage_invalid_value");
    assert.deepEqual((await show()).storage, before.storage);
    await Promise.all([screen("set", "key-0", "first"), screen("set", "key-0", "last"), screen("delete", "key-1")]);
    assert.equal((await screen("get", "key-0")).result, "last");
    assert.equal((await screen("get", "key-1")).result, undefined);

    await clear();
    const large = "x".repeat(64 * 1024 - 2);
    for (let index = 0; index < 15; index++) assert.equal((await screen("set", `large-${index}`, large)).receipt.outcome, "success");
    const full = await screen("set", "large-15", large);
    assert.equal(full.code, "storage_limit");
    assert.match(full.message, /total size is 1048\d+ bytes.*1048576 bytes/);
    assert.equal((await screen("get", "large-15")).result, undefined);
    assert.equal((await screen("get", "large-14")).result, large);

    writeFileSync(file, '{"incomplete":');
    assert.equal((await screen("get", "view")).code, "storage_corrupt");
    assert.equal((await screen("set", "view", "replacement")).code, "storage_corrupt");
    assert.equal(readFileSync(file, "utf8"), '{"incomplete":');
    assert.equal((await clear()).receipt.outcome, "success");
    assert.deepEqual(Object.keys((await show()).storage), []);
  } finally {
    await host.close();
    rmSync(root, { recursive: true, force: true });
  }
});
test("missing artifact affects only its registration; unregister records activity and leaves artifact files alone", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-missing-plugin-")), host = new PluginHost(path.join(root, "state.json"));
  try {
    const a = lifecycleFixture(root, "fixture.a"), b = lifecycleFixture(root, "fixture.b");
    await host.invoke("register", { directory: a });
    rmSync(registeredCopy(path.join(root, "state.json"), "fixture.a"), { recursive: true });
    await host.invoke("register", { directory: b });
    const copy = registeredCopy(path.join(root, "state.json"), "fixture.b");
    assert.match((await host.list()).find(p => p.id === "fixture.a")!.error!, /artifact missing/);
    await executePluginTool(host, { action: "unregister", id: "fixture.a" }, () => {});
    await host.invoke("unregister", { id: "fixture.b" });
    assert.equal((await host.list()).length, 0);
    assert.doesNotThrow(() => readFileSync(path.join(b, "host.js")));
    assert.equal(existsSync(copy), false);
  } finally { await host.close(); rmSync(root, { recursive: true, force: true }); }
});
test("a list waiting for secret status keeps the disabled snapshot across enable", async t => {
  const root = testDirectory(t, "litzio-list-enable-"), id = "fixture.observe";
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let hold = false;
  const host = new PluginHost(path.join(root, "plugins.json"), { secrets: {
    supported: true, async read() { return undefined; }, async set() {}, async delete() {},
    async status() {
      if (hold) {
        hold = false;
        entered.resolve();
        await release.promise;
      }
      return false;
    },
  } });
  try {
    const directory = lifecycleFixture(root, id, `export function activate() {
      return { operations: { read: () => "ok" }, status: () => ({ available: true, message: "Ready" }), dispose() {} };
    }`);
    writeCodePluginManifest(directory, { id, name: id, entry: "host.js", operations: [{ id: "read" }],
      secrets: [{ id: "key", title: "Key", scope: "connection" }] });
    await host.invoke("register", { directory });
    await host.invoke("trust", { id, registrationId: (await host.list())[0]!.registrationId });
    hold = true;
    const observation = host.list();
    await Promise.race([entered.promise, observation]);
    assert.equal(hold, false, "Secret status was not held");
    await host.invoke("enable", { id });
    assert.equal((await host.invokeOperation(id + ".read", {})).result, "ok");
    release.resolve();
    const late = (await observation)[0]!, current = (await host.list())[0]!;
    assert.deepEqual([late.enabled, late.running, late.status], [false, false, null]);
    assert.deepEqual([current.enabled, current.running, current.status?.available], [true, true, true]);
  } finally { release.resolve(); await host.close(); }
});

test("a pending list retains committed changes across plugin management", async t => {
  const id = "fixture.pending";
  const directory = lifecycleFixture(testDirectory(t, "litzio-pending-source-"), id);
  writeCodePluginManifest(directory, { id, name: id, entry: "host.js", screen: "screen.jsx",
    settingsSchema: { type: "object", properties: { label: { type: "string" } } },
    secrets: [{ id: "key", title: "Key", scope: "connection" }] });
  for (const scenario of ["trust then enable", "enable with trust", "disable then enable", "unregister",
    "settings then enable", "secret-set", "secret-delete"]) {
    await t.test(scenario, async t => {
      const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
      let hold = false, secret = scenario === "secret-delete" ? "fixture-key" : undefined;
      const host = new PluginHost(path.join(testDirectory(t, "litzio-pending-"), "plugins.json"), { secrets: {
        supported: true, async read() { return secret; }, async set(_id, _key, value) { secret = value; },
        async delete() { secret = undefined; },
        async status() {
          if (hold) { hold = false; entered.resolve(); await release.promise; }
          return !!secret;
        },
      } });
      try {
        await host.invoke("register", { directory });
        const registrationId = (await host.list())[0]!.registrationId;
        const trust = () => host.invoke("trust", { id, registrationId });
        const enable = () => host.invoke("enable", { id });
        if (scenario === "settings then enable") await trust();
        else if (scenario !== "trust then enable" && scenario !== "enable with trust") {
          await host.invoke("enable", { id, registrationId, trust: true });
        }
        hold = true;
        const pending = host.list();
        await Promise.race([entered.promise, pending]);
        assert.equal(hold, false);
        switch (scenario) {
          case "trust then enable": await Promise.all([trust(), enable()]); break;
          case "enable with trust": await host.invoke("enable", { id, registrationId, trust: true }); break;
          case "disable then enable": await Promise.all([host.invoke("disable", { id }), enable()]); break;
          case "unregister": await host.invoke("unregister", { id }); break;
          case "settings then enable": await Promise.all([host.invoke("settings", { id, settings: { label: "new" } }), enable()]); break;
          case "secret-set": await host.setSecret(id, "key", "fixture-key"); break;
          case "secret-delete": await host.invoke("secret-delete", { id, name: "key" }); break;
        }
        release.resolve();
        const late = (await pending)[0]!, current = await host.list();
        if (scenario === "unregister") assert.deepEqual(current, []);
        else {
          assert.equal(current[0]!.running, true);
          assert.equal(current[0]!.trusted, true);
          assert.deepEqual(current[0]!.settings, scenario === "settings then enable" ? { label: "new" } : {});
          assert.equal(current[0]!.secrets?.declarations[0]?.configured, scenario === "secret-set");
        }
        assert.deepEqual([late.trusted, late.enabled, late.running, late.status], [true, false, false, null]);
        assert.deepEqual(late.settings, scenario === "settings then enable" ? { label: "new" } : {});
      } finally { release.resolve(); await host.close(); }
    });
  }
});

test("disable drains admitted status observations and their late results cannot restore contributions", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-status-drain-")), host = new PluginHost(path.join(root, "state.json"));
  try {
    const marker = path.join(root, "started"), release = path.join(root, "release"), disposed = path.join(root, "disposed");
    const directory = lifecycleFixture(root, "fixture.slow", `import {existsSync,writeFileSync} from 'node:fs';
      let calls = 0;
      export function activate(){return {operations:{}, async status(){
        const call = calls++;
        if (call > 0) {
          writeFileSync(${JSON.stringify(marker)} + call, '');
          while (!existsSync(${JSON.stringify(release)})) await new Promise(r => setTimeout(r, 10));
          if (call === 2) throw new Error('Status failed');
        }
        return {available:true,message:'Fixture'};
      }, dispose(){writeFileSync(${JSON.stringify(disposed)},'')}}}`);
    await host.invoke("register", { directory });
    await host.invoke("trust", { id: "fixture.slow", registrationId: (await host.list())[0]!.registrationId });
    await host.invoke("enable", { id: "fixture.slow" });
    const holdStatus = async (call: number) => {
      for (const deadline = Date.now() + 10_000; !existsSync(marker + call);) {
        if (Date.now() > deadline) assert.fail(`Status call ${call} did not start`);
        await delay(10);
      }
    };
    const observation = host.list();
    await holdStatus(1);
    const rejected = host.list();
    await holdStatus(2);
    let disabled = false;
    const stopping = host.invoke("disable", { id: "fixture.slow" }).then(() => { disabled = true; });
    await new Promise(r => setImmediate(r));
    assert.equal(disabled, false); assert.equal(existsSync(disposed), false);
    assert.equal(JSON.parse(readFileSync(path.join(root, "state.json"), "utf8"))["fixture.slow"].enabled, false);
    assert.equal((await host.list())[0]!.status, null);
    writeFileSync(release, ''); await stopping;
    assert.equal(existsSync(disposed), true);
    const late = (await observation)[0]!;
    assert.equal(late.running, false); assert.equal(late.enabled, false); assert.equal(late.status, null);
    const failed = (await rejected)[0]!;
    assert.ok(failed.error);
    assert.deepEqual([failed.enabled, failed.running, failed.status], [false, false, null]);
  } finally { await host.close(); rmSync(root, { recursive: true, force: true }); }
});

test("Windows DPAPI uses an isolated Host/account namespace, persists ciphertext and rejects other OSes", async t => {
  const { WindowsPluginSecretStore } = await import("../server/plugins/secret-store.ts");
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-secrets-"));
  const unsupported = new WindowsPluginSecretStore(root, "linux");
  try {
    assert.equal(unsupported.supported, false);
    await assert.rejects(unsupported.set("p", "token", "value"), /unsupported/);
    await assert.rejects(unsupported.read("p", "token"), /unsupported/);
    await assert.rejects(unsupported.delete("p"), /unsupported/);
    const { createHash } = await import("node:crypto");
    const hash = (s: string) => createHash("sha256").update(s).digest("hex");
    const file = path.join(root, hash("p"), hash("token"));
    // File-only status validation is testable on every OS without DPAPI.
    const envelopeStore = new WindowsPluginSecretStore(root, "win32");
    mkdirSync(path.dirname(file), { recursive: true });
    // Exact independent-review reproduction: a header with empty mandatory fields.
    const emptyEnvelope = Buffer.alloc(84);
    emptyEnvelope.writeUInt32LE(1, 0);
    Buffer.from("d08c9ddf0115d1118c7a00c04fc297eb", "hex").copy(emptyEnvelope, 4);
    emptyEnvelope.writeUInt32LE(1, 20);
    writeFileSync(file, emptyEnvelope);
    await assert.rejects(envelopeStore.status("p", "token"), /unavailable/);
    await envelopeStore.delete("p", "token");
    if (process.platform !== "win32") return;
    const warnings: string[] = [];
    const store = new WindowsPluginSecretStore(root, "win32", message => warnings.push(message)), value = 'isolated-token-"-한글';
    const { default: processes } = await import("node:child_process");
    const { spawn } = processes;
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let scenario: "slow" | "timeout" | "missing" | "killed" = "slow";
    const fault = t.mock.method(processes, "spawn", ((...args: Parameters<typeof spawn>) => {
      if (scenario === "missing") args[0] = path.join(root, "missing.exe");
      const child = spawn(...args);
      child.once("spawn", () => {
        if (scenario === "killed") child.kill();
        else t.mock.timers.tick(scenario === "timeout" ? 60_000 : 40_000);
      });
      return child;
    }) as typeof spawn);
    syncBuiltinESMExports();
    try {
      await store.set("p", "token", value);
      scenario = "timeout";
      await assert.rejects(store.read("p", "token"), /unavailable/);
      assert.equal(await store.status("p", "token"), true);
      await assert.rejects(store.set("p", "token", "replacement"), /unavailable/);
      for (const call of fault.mock.calls.slice(1)) {
        assert.equal(call.result!.killed, true);
        assert.ok(call.result!.exitCode !== null || call.result!.signalCode !== null);
      }
      for (scenario of ["missing", "killed"] as const) {
        await assert.rejects(store.read("p", "token"), /unavailable/);
        assert.equal(await store.status("p", "token"), true);
      }
      scenario = "slow";
      assert.equal(await store.read("p", "token"), value);
    } finally {
      fault.mock.restore(); syncBuiltinESMExports(); t.mock.timers.reset();
    }
    const originalRead = store.read.bind(store);
    store.read = async () => { throw new Error("status must not decrypt"); };
    assert.equal(await store.status("p", "token"), true);
    store.read = originalRead;
    assert.equal(await store.read("p", "token"), value);
    assert.equal(await store.read("q", "token"), undefined);
    assert.equal(await new WindowsPluginSecretStore(path.join(root, "other-host")).read("p", "token"), undefined);
    assert.equal(await new WindowsPluginSecretStore(root).read("p", "token"), value);
    const { readdirSync } = await import("node:fs");
    for (const name of readdirSync(root, { recursive: true, withFileTypes: true })) if (name.isFile()) assert.equal(readFileSync(path.join(name.parentPath, name.name)).includes(Buffer.from(value)), false);
    const ciphertext = readFileSync(file);
    // Mutate the real Protect output, retaining the rest of its envelope.
    const cipherOffset = 48 + ciphertext.readUInt32LE(44);
    const saltOffset = cipherOffset + 8;
    const hmacKeyOffset = saltOffset + 4 + ciphertext.readUInt32LE(saltOffset);
    const hashOffset = hmacKeyOffset + 4 + ciphertext.readUInt32LE(hmacKeyOffset);
    const hmacOffset = hashOffset + 8;
    const dataOffset = hmacOffset + 4 + ciphertext.readUInt32LE(hmacOffset);
    const signatureOffset = dataOffset + 4 + ciphertext.readUInt32LE(dataOffset);
    for (const [offset, value] of [[cipherOffset, 0], [cipherOffset + 4, 0], [hashOffset, 0], [hashOffset + 4, 0], [saltOffset, 0], [hmacOffset, 0], [dataOffset, 0], [signatureOffset, 0], [dataOffset, 0xffffffff]]) {
      const invalid = Buffer.from(ciphertext); invalid.writeUInt32LE(value!, offset!);
      writeFileSync(file, invalid);
      await assert.rejects(store.status("p", "token"), /unavailable/);
    }
    for (const invalid of [ciphertext.subarray(0, -1), Buffer.concat([ciphertext, Buffer.from([0])])]) {
      writeFileSync(file, invalid);
      await assert.rejects(store.status("p", "token"), /unavailable/);
    }
    writeFileSync(file, ciphertext);
    assert.equal(await store.status("p", "token"), true);
    const damaged = Buffer.from(ciphertext); damaged[damaged.length - 1]! ^= 1;
    writeFileSync(file, damaged);
    assert.equal(await store.status("p", "token"), true);
    await assert.rejects(store.read("p", "token"), /unavailable/);
    await assert.rejects(store.status("p", "token"), /unavailable/);
    assert.deepEqual(warnings.map(line => line.replace(/ elapsedMs=\d+$/, "")),
      ["timeout", "timeout", "execution", "execution", "decrypt"].map(reason => `plugin secret store failure=${reason}`));
    writeFileSync(file, ciphertext);
    assert.equal(await store.status("p", "token"), true);
    writeFileSync(file, "malformed");
    await assert.rejects(store.status("p", "token"), /unavailable/);
    await store.delete("p", "token"); assert.equal(await store.status("p", "token"), false);
    await store.set("p", "token", "new-value"); await store.delete("p"); assert.equal(await store.status("p", "token"), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a running plugin uses the current Jira connection without receiving credentials", async t => {
  const { AccountConnections } = await import("../server/account-connections.ts");
  const root = testDirectory(t, "litzio-jira-"), directory = path.join(root, "source");
  const id = "fixture.jira", file = path.join(root, "connections.json"), baseUrl = "https://jira.example.test/work";
  const tokens = new Map<string, string>();
  let reads = 0;
  const store = { supported: true, async read(_: string, name: string) {
      if (++reads === 1) throw Error("temporary decryption failure");
      return tokens.get(name);
    },
    async set(_: string, name: string, value: string) { tokens.set(name, value); },
    async delete(_: string, name?: string) { tokens.delete(name!); },
    async status(_: string, name: string) { return tokens.has(name); } };
  const calls: { url: string; headers: Headers; init?: RequestInit }[] = [];
  const pat = "private-fixture-pat";
  let status = 403;
  const connections = new AccountConnections(file, store, async (url, init) => {
    calls.push({ url: String(url), headers: new Headers(init?.headers), init });
    if (String(url).endsWith("/myself")) return Response.json({ name: "tester", displayName: "Sam", emailAddress: "sam@example.test" });
    if (init?.method === "DELETE") throw Error(pat);
    return new Response("body " + pat, { status, headers: { "Set-Cookie": "private", "X-Echo": pat } });
  });
  const logs: string[] = [];
  const host = new PluginHost(path.join(root, "plugins.json"), { connections, log: text => logs.push(text) });
  t.after(() => host.close());
  mkdirSync(directory);
  writeCodePluginManifest(directory, { id, name: "Fixture", entry: "host.mjs", screen: "screen.jsx", connections: [{ id: "issues", service: "jira", required: true }],
    operations: [{ id: "read", version: 1, effect: "read", scope: "host", inputSchema: {}, outputSchema: {} }] });
  writeFileSync(path.join(directory, "host.mjs"), `export function activate({ connections }) {
    return { status: () => ({ available: true, message: "ready" }), dispose() {}, operations: {
      read: ({ path, key = "issues" }) => path ? connections.fetch(key, path, { headers: { Cookie: "forged", AUTHORIZATION: "forged", "X-Test": "ok" } })
        : connections.status(key) } };
  }`);
  await host.invoke("register", { directory });
  const [plugin] = await host.list();
  assert.equal(plugin!.connections?.[0]?.service, "jira");
  await host.invoke("trust", { id, registrationId: plugin!.registrationId });
  await host.invoke("enable", { id });
  const invoke = (path?: string, key?: string) => host.invokeOperation(id + ".read", { path, key }) as Promise<any>;
  assert.equal((await invoke()).result.status, "disconnected");
  assert.equal((await invoke("/rest")).code, "connection_not_configured");
  const input = { action: "register", revision: null, baseUrl, pat, tokenId: "123", tokenName: "Fixture", expiresAt: Date.now() };
  assert.equal((await connections.execute({ ...input, extra: false })).code, "connection_invalid_request");
  const registered = await connections.execute(input);
  assert.equal(registered.connection?.accountName, "Sam");
  assert.equal(registered.connection?.details?.email, "sam@example.test");
  assert.deepEqual((await invoke()).result, { service: "jira", configured: true, status: "connected", baseUrl, accountName: "Sam" });
  assert.equal((await invoke("/rest", "other")).code, "connection_invalid_request");
  for (const target of ["//other", "https://other", "/../other", "/\\other", "/rest/%70at/latest/tokens"]) {
    assert.equal((await invoke(target)).code, "connection_invalid_request");
  }
  assert.equal(calls.length, 1);
  assert.equal((await invoke("/rest")).code, "connection_unavailable");
  await Promise.all([1, 2].map(() => connections.plugin("fetch", { path: "/rest" })));
  const result = (await invoke("/rest/api/2/search?maxResults=1")).result;
  assert.equal(result.status, 403);
  assert.equal(result.headers["set-cookie"], undefined);
  assert.equal(result.headers["x-echo"], "[secret]");
  const last = calls.at(-1)!;
  assert.equal(last.url, baseUrl + "/rest/api/2/search?maxResults=1");
  assert.equal(last.init?.redirect, "manual");
  assert.equal(last.headers.get("authorization"), "Bearer " + pat);
  assert.equal(last.headers.get("cookie"), null);
  assert.equal(last.headers.get("x-test"), "ok");
  status = 401;
  assert.equal((await invoke("/rest")).code, "connection_expired");
  assert.equal((await invoke()).result.status, "needs_reauth");
  const revision = registered.connection!.revision;
  assert.ok(revision);
  assert.equal((await connections.execute({ action: "check", revision })).connection?.status, "connected");
  const original = tokens.get(revision)!;
  tokens.delete(revision);
  assert.equal((await invoke()).result.status, "needs_reauth");
  tokens.set(revision, original);
  const next = await connections.execute({ ...input, revision, pat: "second-private", tokenId: "456" });
  assert.equal(next.receipt.outcome, "success");
  const revoked = calls.filter(call => call.init?.method === "DELETE");
  assert.deepEqual({ reads, urls: revoked.map(call => call.url) }, { reads: 2, urls: [baseUrl + "/rest/pat/latest/tokens/123"] });
  assert.equal(revoked[0]?.headers.get("authorization"), "Bearer " + pat);
  assert.equal(tokens.has(revision), false);
  assert.equal((await connections.execute({ action: "disconnect", revision })).code, "connection_invalid_request");
  status = 200;
  assert.equal((await invoke("/rest")).result.ok, true);
  assert.equal(calls.at(-1)?.headers.get("authorization"), "Bearer second-private");
  assert.equal(JSON.stringify([result, logs, registered, readFileSync(file, "utf8")]).includes(pat), false);
  await host.invoke("unregister", { id });
  assert.equal((await host.list()).length, 0);
  assert.equal((await connections.execute({ action: "status" })).connection?.status, "connected");
  assert.equal((await connections.execute({ action: "disconnect", revision: next.connection!.revision })).connection?.configured, false);
  assert.equal(calls.at(-1)?.url, baseUrl + "/rest/pat/latest/tokens/456");
  assert.equal(reads, 3);
  assert.equal(tokens.size, 0);
  assert.ok(!existsSync(file));
});

test("Jira account details survive a restart, follow explicit checks and never outlive a replaced token", async t => {
  const { AccountConnections } = await import("../server/account-connections.ts");
  const file = path.join(testDirectory(t, "litzio-jira-details-"), "connections.json"), baseUrl = "https://jira.example.test";
  const tokens = new Map<string, string>();
  const store = { supported: true, async read(_: string, name: string) { return tokens.get(name); },
    async set(_: string, name: string, value: string) { tokens.set(name, value); },
    async delete(_: string, name?: string) { tokens.delete(name!); },
    async status(_: string, name: string) { return tokens.has(name); } };
  let account: Record<string, unknown> | undefined = { name: "sam.rivera", displayName: "Sam", emailAddress: "sam@example.test" };
  const open = () => new AccountConnections(file, store, async url => String(url).endsWith("/myself") && account
    ? Response.json(account) : new Response(null, { status: 401 }));
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const connections = open();
  const details = (value: unknown) => JSON.parse(JSON.stringify(value));
  const input = { action: "register", revision: null, baseUrl, pat: "fixture-private" };
  const issued = { tokenId: "123", tokenName: "Fixture", expiresAt: 9000 };
  for (const invalid of [{ tokenName: " " }, { tokenName: 1 }, { expiresAt: "9000" }, { expiresAt: -1 }, { expiresAt: 1.5 }, { expiresAt: 8.64e15 + 1 },
    { tokenId: undefined, tokenName: undefined }, { tokenId: undefined, expiresAt: undefined }])
    assert.equal((await connections.execute({ ...input, ...issued, ...invalid })).code, "connection_invalid_request");
  assert.equal((await connections.execute({ ...input, ...issued, tokenName: "name fixture-private" })).receipt.outcome, "failure");
  account.emailAddress = "fixture-private@example.test";
  assert.equal((await connections.execute({ ...input, ...issued })).receipt.outcome, "failure");
  assert.ok(!existsSync(file));
  account.emailAddress = "sam@example.test";
  const first = (await connections.execute({ ...input, ...issued })).connection!;
  const expected = { issued: true, login: "sam.rivera", email: "sam@example.test", tokenName: "Fixture", expiresAt: 9000, checkedAt: 1000 };
  assert.deepEqual(details(first.details), expected);
  const stored = async () => details((await open().execute({ action: "status" })).connection?.details);
  assert.deepEqual(await stored(), expected);

  // A plugin request never counts as a check, even when Jira refuses the token.
  const { revision } = first;
  t.mock.timers.setTime(2000);
  await assert.rejects(connections.plugin("fetch", { path: "/rest" }), { code: "connection_expired" });
  assert.deepEqual(await stored(), expected);
  t.mock.timers.setTime(3000);
  for (const emailAddress of [undefined, null, 7, " "]) {
    account = { name: "sam.rivera", displayName: "Sam", emailAddress };
    const checked = (await connections.execute({ action: "check", revision })).connection;
    assert.equal(checked?.status, "connected");
    assert.deepEqual(details(checked?.details), { issued: true, login: "sam.rivera", tokenName: "Fixture", expiresAt: 9000, checkedAt: 3000 });
  }
  const profile = account;
  account = undefined;
  t.mock.timers.setTime(4000);
  assert.equal((await connections.execute({ action: "check", revision })).connection?.status, "needs_reauth");
  assert.equal((await stored()).checkedAt, 4000);

  account = profile;
  const replaced = (await connections.execute({ ...input, revision })).connection!;
  assert.deepEqual(details(replaced.details), { issued: false, login: "sam.rivera", checkedAt: 4000 });

  // Files written before these details existed stay valid.
  writeFileSync(file, JSON.stringify({ baseUrl, tokenId: "123", revision: replaced.revision, accountName: "Sam", status: "connected" }));
  assert.equal((await open().execute({ action: "status" })).connection?.status, "connected");
  assert.deepEqual(await stored(), { issued: true });
});

test("secret admission, runtime plugin scope, non-disclosure and unregister cleanup", async () => {
  const { safePluginValue } = await import("../server/plugins/secret-redaction.ts");
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-secret-host-"));
  const values = new Map<string, string>(), broken = new Set<string>();
  const store = { supported: true, async read(p: string, n: string) { return values.get(`${p}/${n}`); }, async status(p: string, n: string) { if (broken.has(`${p}/${n}`)) throw new Error("raw-store-error-private"); return values.has(`${p}/${n}`); }, async set(p: string, n: string, v: string) { values.set(`${p}/${n}`, v); broken.delete(`${p}/${n}`); }, async delete(p: string, n?: string) { for (const key of values.keys()) if (n ? key === `${p}/${n}` : key.startsWith(`${p}/`)) { values.delete(key); broken.delete(key); } } };
  const logs: string[] = [];
  const host = new PluginHost(path.join(root, "state.json"), { secrets: store, log: line => logs.push(line) }), value = 'fixture-PAT-"-private';
  try {
    for (const id of ["example.first", "example.second"]) {
      const directory = path.join(root, id); mkdirSync(directory);
      writeFileSync(path.join(directory, "package.json"), JSON.stringify({ type: "module", version: "0.1.0" }));
      writeCodePluginManifest(directory,{id,name: id,entry: "host.js",secrets: [{ id: "pat", title: "Access token", scope: "connection", required: true }],operations: [{ id: "read", version: 1, effect: "read", scope: "host", inputSchema: {}, outputSchema: {} }],screen:"screen.jsx"});
      writeFileSync(path.join(directory, "host.js"), `export function activate(c){ if(Object.keys(c.secrets).join()!=='pat')throw Error('scope');return {operations:{read:(input)=>{if(input.fail)throw Error(c.secrets.pat);return {echo:c.secrets.pat}}},status:()=>({available:true,message:c.secrets.pat}),dispose(){}}}`);
      await host.invoke("register", { directory });
      await assert.rejects(host.setSecret(id, "undeclared", value), /Undeclared/);
      await host.setSecret(id, "pat", id === "example.first" ? value : "second-private-PAT");
      const plugin = (await host.list()).find(p => p.id === id)!;
      await host.invoke("trust", { id, registrationId: plugin.registrationId }); await host.invoke("enable", { id });
      assert.equal(JSON.stringify(await host.invokeOperation(`${id}.read`, {})).includes(id === "example.first" ? value : "second-private-PAT"), false);
    }
    assert.equal(JSON.stringify(await host.invokeOperation("example.first.read", { fail: true })).includes(value), false);
    assert.equal(JSON.stringify(await host.list()).includes(value), false);
    assert.deepEqual(safePluginValue({ value }, [value]), { value: "[secret]" });
    assert.equal(safePluginValue(`error ${value}`, [value]), "error [secret]");
    assert.equal(readFileSync(path.join(root, "state.json"), "utf8").includes(value), false);
    await host.setSecret("example.first", "pat", "replacement-private");
    assert.equal(values.get("example.first/pat"), "replacement-private");
    assert.equal((await host.list()).find(p => p.id === "example.first")!.running, true);
    assert.deepEqual((await host.invokeOperation("example.first.read", {})).result, { echo: "[secret]" });
    await host.invoke("disable", { id: "example.first" });
    broken.add("example.first/pat");
    const damaged = (await host.list()).find(p => p.id === "example.first")!;
    assert.equal(damaged.name, "example.first"); assert.equal(damaged.digest?.length, 64);
    assert.deepEqual(damaged.secrets?.declarations, [{ id: "pat", title: "Access token", scope: "connection", required: true, configured: false, error: "Secret unavailable or damaged" }]);
    assert.equal((await host.list()).find(p => p.id === "example.second")!.secrets?.declarations[0]?.configured, true);
    assert.equal(JSON.stringify(await host.invoke("secret-status", { id: "example.first" })).includes("raw-store-error-private"), false);
    await host.invoke("secret-delete", { id: "example.first", name: "pat" });
    assert.equal("error" in (await host.list()).find(p => p.id === "example.first")!.secrets!.declarations[0]!, false);
    await host.setSecret("example.first", "pat", value);
    assert.equal((await host.list()).find(p => p.id === "example.first")!.secrets?.declarations[0]?.configured, true);
    const privatePath = "C:\\Users\\fixture-account\\private-folder\\secret-store.json";
    const readFault = new Error(`Store failed at ${privatePath} with ${value} and fixture-private-setting`);
    const read = store.read;
    store.read = async () => { throw readFault; };
    try { await assert.rejects(host.invoke("enable", { id: "example.first" }), error => error === readFault); }
    finally { store.read = read; }
    assert.match(logs.at(-1)!, /^plugin enable failed plugin=example\.first source=local elapsedMs=\d+ kind=other stage=secrets: Error: Plugin secrets step failed$/);
    for (const privateText of [root, "fixture-account", "private-folder", value, "fixture-private-setting"]) {
      assert.equal(logs.join("\n").includes(privateText), false);
    }
    await host.invoke("secret-delete", { id: "example.first", name: "pat" });
    assert.equal(await store.status("example.first", "pat"), false);
    await assert.rejects(host.invoke("enable", { id: "example.first" }), /not configured/);
    assert.equal(await store.status("example.second", "pat"), true);
    await host.invoke("unregister", { id: "example.second" }); assert.equal(values.size, 0);
    const { WindowsPluginSecretStore } = await import("../server/plugins/secret-store.ts");
    const unsupportedHost = new PluginHost(path.join(root, "unsupported.json"), { secrets: new WindowsPluginSecretStore(path.join(root, "unsupported-secrets"), "linux") });
    try {
      await unsupportedHost.invoke("register", { directory: path.join(root, "example.first") });
      const p = (await unsupportedHost.list())[0]!;
      await unsupportedHost.invoke("trust", { id: p.id, registrationId: p.registrationId });
      await assert.rejects(unsupportedHost.setSecret(p.id, "pat", value), /unsupported/);
      await assert.rejects(unsupportedHost.invoke("enable", { id: p.id }), /unsupported/);
      assert.equal((await unsupportedHost.list())[0]!.secrets?.supported, false);
    } finally { await unsupportedHost.close(); }

  } finally { await host.close(); rmSync(root, { recursive: true, force: true }); }
});

test("Host streams stay intact while synchronous and asynchronous plugin output is discarded", async () => {
  const { spawnSync } = await import("node:child_process");
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-logs-"));
  try {
    const directory = lifecycleFixture(root, "fixture.logs", `export async function activate(){console.log('private-log');process.stderr.write('private-log');await new Promise(r=>setTimeout(r,1));console.log('private-log');return {operations:{},status:()=>({}),dispose(){console.log('private-log')}}}`);
    const redaction = new URL("../server/plugins/secret-redaction.ts", import.meta.url).href;
    const transport = new URL("../server/plugins/plugin-process.ts", import.meta.url).href;
    const script = `import assert from 'node:assert/strict'; const out=process.stdout.write, err=process.stderr.write; await import(${JSON.stringify(redaction)}); assert.equal(process.stdout.write,out); assert.equal(process.stderr.write,err); const {startPluginProcess}=await import(${JSON.stringify(transport)}); const plugin=await startPluginProcess(${JSON.stringify(path.join(directory, "host.js"))},{contributes:{operations:[]}}, ${JSON.stringify(root)}, {}, {}, {storage:async ()=>{}, notification:()=>{}, screen_channel:()=>{}}, ()=>{}); await plugin.dispose(); console.log('host-visible');`;
    const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], { encoding: "utf8", windowsHide: true });
    assert.equal(result.status, 0, result.stderr); assert.equal(result.stdout.trim(), "host-visible"); assert.equal(result.stderr, "");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("operation invoke publishes declared public rows and refuses row-type mismatches", async () => {
  const knownSecret = "row-boundary-known-private";
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-operation-rows-"));
  const directory = path.join(root, "artifact"); mkdirSync(directory);
  const manifest = {id: "fixture.rows",name: "Rows",entry: "host.js",secrets: [{ id: "pat", title: "Access token", scope: "connection", required: true }],operations: [{ id: "read", version: 1, effect: "read", scope: "host", inputSchema: { type: "object", properties: { mode: { type: "string" }, day: { type: "string", format: "date" } }, additionalProperties: false }, outputSchema: { type: "array", items: { type: "object", properties: {points:{type:"number"},caption:{type:"string"},url:{type:"string"}},required:["points","caption","url"],additionalProperties:false } },  }],screen:"screen.jsx"};
  writeCodePluginManifest(directory,manifest);
  writeFileSync(path.join(directory, "package.json"), JSON.stringify({ type: "module", version: "0.1.0" }));
  writeFileSync(path.join(directory, "host.js"), `export function activate(){return {operations:{read:({mode})=>{if(mode?.startsWith("error:")) throw Object.assign(new Error("raw-response credential-private"), {kind:mode.slice(6),response:"credential-private"}); return [{points:mode==="wrong-number"?"3":-3,caption:mode==="wrong-secret"?4:"row-boundary-known-private",url:"https://example.test/issue/1"}]} },status:()=>({available:true,message:"Rows"}),dispose(){}}}`);
  const host = new PluginHost(path.join(root, "plugins.json"), { secrets: { supported: true, async read() { return knownSecret; }, async set() {}, async status() { return true; }, async delete() {} } });
  try {
    await host.invoke("register", { directory }); const record = (await host.list())[0]!;
    await host.invoke("trust", { id: record.id, registrationId: record.registrationId }); await host.invoke("enable", { id: record.id });
    const invoke = (mode?: string, day?: string) => host.invoke("invoke", { operation: "fixture.rows.read", input: day ? { day } : mode ? { mode } : {} }) as Promise<any>;
    assert.equal((await invoke(undefined, "2024-02-29")).receipt.outcome, "success");
    const invalid = await invoke(undefined, "2025-02-29");
    assert.equal(invalid.errorKind, "invalid_input");
    assert.equal(invalid.inputIssues[0].path, "/day");
    const valid = await invoke(); assert.equal(valid.receipt.outcome, "success"); assert.deepEqual(valid.result, [{ points: -3, caption: "[secret]", url: "https://example.test/issue/1" }]);
    await host.invoke("reload", { id: record.id });
    assert.deepEqual((await invoke()).result, valid.result);
    const { PLUGIN_ERROR_KINDS, PLUGIN_ERROR_MESSAGES } = await import("@litzio/plugin-sdk");
    for (const kind of [...PLUGIN_ERROR_KINDS, "credential-private"] as const) {
      const failure = await invoke(`error:${kind}`);
      const expected = kind === "credential-private" ? "failed" : kind;
      assert.equal(failure.errorKind, expected);
      assert.equal(failure.error, PLUGIN_ERROR_MESSAGES[expected]);
      assert.equal(failure.receipt.outcome, "failure");
      assert.ok(!JSON.stringify(failure).includes("private"));
      assert.ok(!JSON.stringify(failure).includes("raw-response"));
    }
    for (const mode of ["wrong-number", "wrong-secret"]) {
      const refused = await invoke(mode); assert.equal(refused.receipt.outcome, "failure"); assert.ok(!("result" in refused)); assert.ok(!JSON.stringify(refused).includes("private")); assert.equal(refused.errorKind, "failed"); assert.ok(!refused.error.includes("retrying a write"));
    }
  } finally { await host.close(); rmSync(root, { recursive: true, force: true }); }
});



test("subprocess isolation, fresh artifact reload, trust failure recovery and crash status", async t => {
  const logs: string[] = [];
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-reload-")), host = new PluginHost(path.join(root, "state.json"), { log: line => logs.push(line) });
  const connection = new ProviderConnections(path.join(root, "assistant"));
  const skills = path.join(root, "assistant", ".agents", "skills"), installedSkill = path.join(skills, "litzio-plugin-fixture--reload---review");
  const marker = path.join(root, "disposed");
  const code = (label: string, crash = false) => `import {writeFileSync} from 'node:fs'; export function activate(){${crash ? "setTimeout(()=>process.exit(7),100);" : ""}return {operations:{read:()=> 'available'},status:()=>({available:true,message:${JSON.stringify(label)}+':'+process.pid}),dispose(){writeFileSync(${JSON.stringify(marker)},'disposed')}}}`;
  try {
    const directory = lifecycleFixture(root, "fixture.reload", code("first"));
    const manifestFile = path.join(directory, "litzio-plugin.json"), manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
     manifest.skills = [{ id: "review", directory: "skills/review" }];
    manifest.operations = [{ id: "read", version: 1, effect: "read", scope: "host", inputSchema: { type: "object" }, outputSchema: { type: "string" } }];
    writeFileSync(manifestFile, JSON.stringify(manifest));
    const skillDirectory = path.join(directory, "skills", "review"); mkdirSync(path.join(skillDirectory, "references"), { recursive: true });
    const skillText = (body: string) => `---\nname: review\ndescription: Review a converted document\n---\n${body}\n`;
    writeFileSync(path.join(skillDirectory, "SKILL.md"), skillText("First procedure"));
    writeFileSync(path.join(skillDirectory, "references", "evidence.md"), "Original evidence {{pluginDirectory}}");
    connection.pluginAuthoring = true; connection.environment();
    const userSkill = path.join(skills, "user-skill"); mkdirSync(userSkill); writeFileSync(path.join(userSkill, "SKILL.md"), "User skill");
    const stale = path.join(skills, "litzio-plugin-removed---review"); mkdirSync(stale); writeFileSync(path.join(stale, "SKILL.md"), "Stale");
    await host.start(); assert.equal(existsSync(stale), false);
    await host.invoke("register", { directory });
    assert.equal(existsSync(installedSkill), false, "registration without trust cannot publish instructions");
    const trust = async () => host.invoke("trust", { id: "fixture.reload", registrationId: (await host.list())[0]!.registrationId });
    await trust();
    const copyFault = t.mock.method(fs, "cpSync", ((_source: unknown, target: string) => {
      mkdirSync(target, { recursive: true }); writeFileSync(path.join(target, "partial.txt"), "Partial copy");
      throw Object.assign(new Error("simulated ENOSPC during skill copy"), { code: "ENOSPC" });
    }) as typeof fs.cpSync); syncBuiltinESMExports();
    try { await assert.rejects(host.invoke("enable", { id: "fixture.reload" }), /skill copy/); }
    finally { copyFault.mock.restore(); syncBuiltinESMExports(); }
    const inactive = (await host.list())[0]!;
    assert.equal(inactive.running, false); assert.match(inactive.error!, /skill/i);
    await assert.rejects(host.invokeOperation("fixture.reload.read", {}), /unavailable/);
    assert.equal(existsSync(installedSkill), false);
    await host.invoke("reload", { id: "fixture.reload" });
    assert.equal((await host.list())[0]!.error, undefined);
    const cleanupFault = t.mock.method(fs, "rmSync", (() => { throw Object.assign(new Error("simulated startup cleanup failure"), { code: "EACCES" }); }) as typeof fs.rmSync); syncBuiltinESMExports();
    try { await host.start(); } finally { cleanupFault.mock.restore(); syncBuiltinESMExports(); }
    assert.match((await host.list())[0]!.error!, /skill/i);
    assert.equal((await host.invokeOperation("fixture.reload.read", {})).result, "available");
    await host.invoke("reload", { id: "fixture.reload" });
    assert.deepEqual(readFileSync(path.join(installedSkill, "SKILL.md")),
      Buffer.from(skillText("First procedure").replace("name: review", "name: litzio-plugin-fixture--reload---review")));
    assert.equal(readFileSync(path.join(installedSkill, "references", "evidence.md"), "utf8"), "Original evidence {{pluginDirectory}}");
    const { skills: names, instructions } = connection.environment();
    assert.ok(names.includes(path.basename(installedSkill)));
    assert.ok(readFileSync(instructions, "utf8").endsWith("\n- litzio-plugin-fixture--reload---review: Review a converted document\n"));
    const first = (await host.list())[0]!.status!.message;
    assert.notEqual(first.split(':')[1], String(process.pid));
    writeFileSync(path.join(directory, "host.js"), code("second"));
    writeFileSync(path.join(skillDirectory, "SKILL.md"), skillText("Updated procedure"));
    rmSync(path.join(skillDirectory, "references"), { recursive: true });
    await host.invoke("reload", { id: "fixture.reload" });
    assert.match(readFileSync(path.join(installedSkill, "SKILL.md"), "utf8"), /Updated procedure/);
    assert.equal(existsSync(path.join(installedSkill, "references")), false, "reload removes deleted resources");
    assert.equal(readFileSync(marker, "utf8"), "disposed");
    assert.equal((await host.list())[0]!.running, true);
    await host.invoke("reload", { id: "fixture.reload" });
    const second = (await host.list())[0]!.status!.message;
    assert.match(second, /^second:/); assert.notEqual(first.split(':')[1], second.split(':')[1]);
    writeFileSync(path.join(directory, "host.js"), "throw new Error('private error')");
    await trust(); await assert.rejects(host.invoke("reload", { id: "fixture.reload" }), /request failed/);
    assert.equal((await host.list())[0]!.status!.message, second);
    assert.equal((await host.invokeOperation("fixture.reload.read", {})).result, "available");
    assert.match(readFileSync(path.join(installedSkill, "SKILL.md"), "utf8"), /Updated procedure/);
    writeFileSync(path.join(directory, "host.js"), code("recovered"));
    await trust(); await host.invoke("reload", { id: "fixture.reload" });
    assert.match((await host.list())[0]!.status!.message, /^recovered:/);
    writeFileSync(path.join(directory, "host.js"), code("crash", true));
    await trust(); await host.invoke("reload", { id: "fixture.reload" });
    // Process exit notification can follow a rejected status RPC on a busy Host.
    const deadline = Date.now() + 5000;
    let failed = (await host.list())[0]!;
    while ((!/process failed/.test(failed.error ?? "") || !logs.some(line => line.startsWith("plugin process "))) && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 25));
      failed = (await host.list())[0]!;
    }
    assert.equal(failed.running, false); assert.match(failed.error!, /process failed/);
    assert.deepEqual(logs.filter(line => line.startsWith("plugin process ")), ["plugin process exited plugin=fixture.reload exitCode=7"]);
    assert.equal(existsSync(installedSkill), false, "crashed plugin instructions are removed");
    await new Promise(r => setTimeout(r, 100)); assert.equal((await host.list())[0]!.running, false);
    writeFileSync(path.join(directory, "host.js"), code("final"));
    await trust(); await host.invoke("reload", { id: "fixture.reload" });
    assert.match((await host.list())[0]!.status!.message, /^final:/);
    await host.invoke("disable", { id: "fixture.reload" }); assert.equal(existsSync(installedSkill), false);
    assert.equal(readFileSync(connection.environment().instructions, "utf8"), ASSISTANT_INSTRUCTIONS);
    assert.equal((await host.list())[0]!.installedSkills, undefined);
    await host.invoke("enable", { id: "fixture.reload" }); assert.equal(existsSync(installedSkill), true);
    await host.invoke("unregister", { id: "fixture.reload" }); assert.equal(existsSync(installedSkill), false);
    await host.invoke("register", { directory }); await trust(); await host.invoke("enable", { id: "fixture.reload" });
    await host.close(); assert.equal(existsSync(installedSkill), false);
    assert.equal(readFileSync(path.join(userSkill, "SKILL.md"), "utf8"), "User skill");
    assert.ok(existsSync(path.join(skills, "litzio-guide", "SKILL.md")));
    assert.ok(existsSync(path.join(skills, "litzio-authoring", "SKILL.md")), "plugin skill cleanup keeps the Host's authoring skill");
  } finally { await connection.close(); await host.close(); removeTestDirectory(root); }
});

test("scaffolded skills report actionable diagnostics and accept documented YAML", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-skill-validation-"));
  const host = new PluginHost(path.join(root, "state.json"), { authoringDirectory: path.join(root, "plugins") });
  try {
    await host.invoke("scaffold", { id: "local.example", template: "screen" });
    const directory = path.join(root, "plugins", "local.example");
    const file = path.join(directory, "litzio-plugin.json");
    const manifest = JSON.parse(readFileSync(file, "utf8"));
    manifest.skills = [{ id: "generation-status", directory: "skills/status" }];
    writeFileSync(file, JSON.stringify(manifest));
    const source = path.join(directory, "skills", "status"); mkdirSync(source, { recursive: true });
    const skillFile = path.join(source, "SKILL.md");
    const missing: any = await host.invoke("validate", { directory });
    assert.equal(missing.errors[0].file, "skills/status/SKILL.md");
    assert.match(missing.errors[0].message, /Expected a readable UTF-8 SKILL.md/);
    for (const text of [
      '---\nname: "example-generation-status"\ndescription: "Read generation status."\n---\nRead the existing generation status. Do not edit documents.\r\n',
      '---\r\nname: unrelated\r\ndescription: Read status\r\n---\r\n',
      '---\nname: status\ndescription: Read status\n---\n',
    ]) {
      writeFileSync(skillFile, text);
      assert.equal((await host.invoke("validate", { directory }) as any).valid, true);
    }
    for (const [text, field] of [
      ["No frontmatter", "frontmatter"], ["---\n[]\n---\n", "frontmatter"],
      ["---\nname: [\n---\n", "frontmatter"],
      ["---\nname: 12\ndescription: Status\n---\n", "name"],
      ["---\nname: status\ndescription: ''\n---\n", "description"],
    ]) {
      writeFileSync(skillFile, text);
      const result: any = await host.invoke("validate", { directory });
      assert.equal(result.valid, false);
      assert.equal(result.errors[0].file, "skills/status/SKILL.md");
      assert.equal(result.errors[0].path, field);
      assert.match(result.errors[0].message, /Expected|Invalid YAML/);
    }
    writeFileSync(skillFile, "---\nname: status\ndescription: Status\n---\n");
    // 14 prefix + 14 encoded plugin id + 3 separator + 33 skill id = 64.
    for (const [length, valid] of [[33, true], [34, false]] as const) {
      manifest.skills[0].id = "s".repeat(length); writeFileSync(file, JSON.stringify(manifest));
      const result: any = await host.invoke("validate", { directory });
      assert.equal(result.valid, valid);
      if (!valid) assert.match(result.errors[0].message, /65 characters; maximum is 64.*Shorten/);
    }
  } finally { await host.close(); rmSync(root, { recursive: true, force: true }); }
});

test("Windows skill publication retries a brief refusal without exposing a partial replacement", { skip: process.platform !== "win32" }, async t => {
  const root = testDirectory(t, "litzio-skill-retry-");
  const directory = lifecycleFixture(root, "fixture.retry");
  const skills = ["first", "second"].map(id => ({ id, directory: id }));
  const manifest = validateManifest({ ...JSON.parse(readFileSync(path.join(directory, "litzio-plugin.json"), "utf8")), skills });
  const manager = new PluginAssistantSkills(root);
  const agents = path.join(root, ".agents"), installed = path.join(agents, "skills");
  const names = skills.map(({ id }) => `litzio-plugin-fixture--retry---${id}`);
  const contents = () => fs.readdirSync(installed).sort().map(name => readFileSync(path.join(installed, name, "SKILL.md"), "utf8"));
  for (const { id } of skills) {
    mkdirSync(path.join(directory, id));
    writeFileSync(path.join(directory, id, "SKILL.md"), `---\nname: ${id}\ndescription: Original\n---\nOld`);
  }
  await manager.install(directory, manifest);
  const original = contents(), labels = manager.installed(manifest.id);
  assert.equal(original.length, 2);
  assert.equal(labels?.length, 2);
  for (const { id } of skills) writeFileSync(path.join(directory, id, "SKILL.md"), `---\nname: New ${id}\ndescription: Changed\n---\nNew`);

  const rename = fs.renameSync;
  let failure = "", attempts = 0, commits = 0, restores = 0;
  let betweenAttempts: string[] | undefined;
  const mock = t.mock.method(fs, "renameSync", ((from, to) => {
    if (failure === "EACCES" && path.basename(path.dirname(String(from))) === "previous" &&
        to === path.join(installed, names[0]!) && ++restores === 1) {
      throw Object.assign(new Error("Backup briefly locked"), { code: "EPERM" });
    }
    if (path.basename(path.dirname(String(from))).startsWith(".litzio-plugin-skills-") &&
        to === path.join(installed, names[1]!)) {
      attempts++;
      if (failure || attempts === 1) {
        if (!failure) queueMicrotask(() => { betweenAttempts = contents(); });
        throw Object.assign(new Error("Skill folder locked"), { code: failure || "EPERM" });
      }
    }
    return rename(from, to);
  }) as typeof fs.renameSync);
  syncBuiltinESMExports();
  const install = () => manager.install(directory, manifest, () => { commits++; });
  try {
    for (failure of ["EACCES", "EPERM"]) {
      attempts = 0;
      await assert.rejects(install, { code: failure });
      assert.equal(attempts, failure === "EACCES" ? 1 : 8);
      assert.equal(commits, 0);
      assert.deepEqual(contents(), original);
      assert.deepEqual(manager.installed(manifest.id), labels);
      assert.deepEqual(fs.readdirSync(agents), ["skills"]);
    }
    assert.equal(restores, 2);
    failure = "";
    attempts = 0;
    await install();
    assert.equal(attempts, 2);
    assert.deepEqual(betweenAttempts, original);
    assert.equal(commits, 1);
    assert.deepEqual(fs.readdirSync(installed).sort(), names);
    for (const text of contents()) assert.match(text, /\nNew$/);
    assert.deepEqual(fs.readdirSync(agents), ["skills"]);
  } finally { mock.mock.restore(); syncBuiltinESMExports(); }
});

test("skill validation is nonexecuting and plugin namespaces preserve other contributions", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-skills-")), host = new PluginHost(path.join(root, "state.json"));
  try {
    const directories = ["fixture.first", "fixture.second"].map(id => lifecycleFixture(root, id, "throw new Error('must not execute')"));
    for (const [index, directory] of directories.entries()) {
      const manifestFile = path.join(directory, "litzio-plugin.json"), manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
       manifest.skills = [{ id: "review", directory: "skills/review" }];
      writeFileSync(manifestFile, JSON.stringify(manifest));
      await assert.rejects(host.invoke("register", { directory }), /Expected an existing artifact-local/);
      const source = path.join(directory, "skills", "review"); mkdirSync(source, { recursive: true });
      writeFileSync(path.join(source, "SKILL.md"), "---\nname: review\n---\nMissing description");
      await assert.rejects(host.invoke("register", { directory }), /description: Expected a non-empty YAML string/);
      writeFileSync(path.join(source, "SKILL.md"), "---\nname: review\ndescription: Review\n---\nProcedure");
      await host.invoke("register", { directory });
      const manager = new PluginAssistantSkills(path.join(root, "assistant"));
      await manager.install(directory, validateManifest(manifest));
      const copied = path.join(root, "assistant", ".agents", "skills", `litzio-plugin-${manifest.id.replaceAll(".", "--")}---review`, "SKILL.md");
      assert.equal(manager.displayName(copied), `${manifest.name} · review`);
      assert.match(readFileSync(copied, "utf8"), /name: litzio-plugin-/);
      manager.clear(manifest.id);
      assert.equal(manager.displayName(copied), undefined);
      await manager.install(directory, validateManifest(manifest));
      if (index === 1) {
        assert.ok(existsSync(path.join(root, "assistant", ".agents", "skills", "litzio-plugin-fixture--first---review", "SKILL.md")));
        const first = validateManifest(JSON.parse(readFileSync(path.join(directories[0]!, "litzio-plugin.json"), "utf8")));
        first.contributes.skills = []; await manager.install(directories[0]!, first);
        assert.equal(existsSync(path.join(root, "assistant", ".agents", "skills", "litzio-plugin-fixture--first---review")), false);
        assert.equal(existsSync(path.join(root, "assistant", ".agents", "skills", "litzio-plugin-fixture--second---review", "SKILL.md")), true);
        if (process.platform === "win32") {
          const skillPath = path.join(root, "assistant", ".agents", "skills", "litzio-plugin-fixture--second---review");
          const upperPath = path.join(path.dirname(skillPath), path.basename(skillPath).toUpperCase());
          fs.renameSync(skillPath, upperPath); manager.clear("fixture.second");
          assert.equal(existsSync(upperPath), false, "Windows cleanup matches namespace aliases without case sensitivity");
        }
      }
    }
  } finally { await host.close(); rmSync(root, { recursive: true, force: true }); }
});


test("a stalled write times out as uncertain; failed disposal can recover on the next reload", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-timeout-")), host = new PluginHost(path.join(root, "state.json"));
  try {
    const directory = lifecycleFixture(root, "fixture.timeout", `export function activate(){return {operations:{write:()=>new Promise(()=>{})},status:()=>({available:true,message:'ready'}),dispose(){throw new Error('private')}}}`);
    const file = path.join(directory, "litzio-plugin.json"), manifest = JSON.parse(readFileSync(file, 'utf8'));
    manifest.operations = [{id:'write',version:1,effect:'write',scope:'host',inputSchema:{type:'object'},outputSchema:{type:'object'}}];
    writeFileSync(file, JSON.stringify(manifest));
    await host.invoke("register", {directory});
    await host.invoke("trust", {id:'fixture.timeout',registrationId:(await host.list())[0]!.registrationId});
    await host.invoke("enable", {id:'fixture.timeout'});
    await assert.rejects(host.invoke("disable", {id:'fixture.timeout'}), /disposal failed/);
    assert.equal((await host.list())[0]!.running, false);
    await host.invoke("reload", {id:'fixture.timeout'});
    const result = await host.invokeOperation('fixture.timeout.write', {});
    assert.equal(result.receipt.outcome, 'uncertain');
    assert.equal('errorKind' in result && result.errorKind, 'timeout');
    assert.match('error' in result ? result.error ?? '' : '', /Check the target before retrying a write/);
    assert.equal((await host.list())[0]!.running, false);
    assert.match((await host.list())[0]!.error!, /process failed/);
  } finally {await host.close(); rmSync(root, {recursive:true, force:true});}
});


test("a Host stall does not time out a plugin that answered; a silent plugin still times out", async t => {
  const root = testDirectory(t, "litzio-plugin-stall-"), timeoutMs = 1_000;
  const entry = path.join(root, "host.mjs");
  writeFileSync(entry, `export function activate(){return {operations:{answer:()=>Date.now(),silent:()=>new Promise(()=>{})},status:()=>({}),dispose(){}}}`);
  let exited: Promise<{ signal: NodeJS.Signals | null } | undefined> | undefined;
  const plugin = await startPluginProcess(entry, { contributes: { operations: [{ id: "answer" }, { id: "silent" }] } } as unknown as PluginManifest, root, {}, {},
    { connection() {}, storage() {}, notification() {}, screen_channel() {}, timeseries() {} }, result => { exited = result; }, undefined, undefined, undefined, timeoutMs);
  try {
    // Block between event loop polls: the deadline timer then runs before the waiting reply is read.
    const answer = plugin.operations.answer!({});
    let resumed = 0;
    setImmediate(() => {
      const until = performance.now() + timeoutMs * 1.5;
      while (performance.now() < until) { /* synchronous work blocks the Host thread */ }
      resumed = Date.now();
    });
    assert.ok(Number(await answer) < resumed, "the plugin answered during the stall");
    assert.equal(exited, undefined);
    const started = performance.now();
    await assert.rejects(Promise.resolve(plugin.operations.silent!({})), { kind: "timeout" });
    assert.ok(performance.now() - started >= timeoutMs * 0.9);
    assert.equal((await exited!)?.signal, "SIGTERM");
  } finally { await plugin.dispose(); }
});

test("Host shutdown closes every child even when one dispose fails", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-close-")), host = new PluginHost(path.join(root, "state.json"));
  const marker = path.join(root, 'disposed');
  try {
    for (const [id, dispose] of [['fixture.bad', "throw new Error('private')"], ['fixture.good', `writeFileSync(${JSON.stringify(marker)},'done')`]]) {
      const directory = lifecycleFixture(root, id!, `import {writeFileSync} from 'node:fs'; export function activate(){return {operations:{},status:()=>({available:true,message:'ready'}),dispose(){${dispose}}}}`);
      await host.invoke('register', {directory});
      await host.invoke('trust', {id, registrationId:(await host.list()).find(p=>p.id===id)!.registrationId});
      await host.invoke('enable', {id});
    }
    await assert.rejects(host.close(), /cleanup failed/);
    assert.equal(readFileSync(marker, 'utf8'), 'done');
    assert.ok((await host.list()).every(p=>!p.running));
  } finally {await host.close(); rmSync(root, {recursive:true, force:true});}
});


test("secret IPC admission is per plugin at activation, and reload reads fresh values without exposing errors", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-secret-ipc-"));
  const values = new Map([['fixture.secret/pat', 'first-private-token'], ['fixture.other/pat', 'other-private-token']]);
  const reads: string[] = [];
  const store = { supported: true, async read(id: string, name: string) { reads.push(`${id}/${name}`); return values.get(`${id}/${name}`); }, async status(id: string, name: string) {return values.has(`${id}/${name}`);}, async set(id: string, name: string, value: string) {values.set(`${id}/${name}`,value);}, async delete() {} };
  const host = new PluginHost(path.join(root, 'state.json'), { secrets: store });
  try {
    const directory = lifecycleFixture(root, 'fixture.secret', `export function activate(c){
      console.log(c.secrets.pat); process.stderr.write(c.secrets.pat);
      if (!Object.isFrozen(c.secrets) || Object.keys(c.secrets).join() !== 'pat') throw Error('scope');
      if(c.secrets.pat === 'throw-private-token') throw Error(c.secrets.pat);
      return {operations:{read:(input)=>{if(input.fail)throw Error(c.secrets.pat);return {version:c.secrets.pat==='first-private-token'?1:c.secrets.pat==='second-private-token'?2:0}}},status:()=>({available:true,message:c.secrets.pat}),dispose(){}}}`);
    const file = path.join(directory,'litzio-plugin.json'), manifest = JSON.parse(readFileSync(file,'utf8'));

    manifest.secrets = [{id:'pat',title:'Access token',scope:'connection',required:true}];
    manifest.operations = [{id:'read',version:1,effect:'read',scope:'host',inputSchema:{},outputSchema:{}}];
    writeFileSync(file,JSON.stringify(manifest));
    await host.invoke('register',{directory});
    await assert.rejects(host.invoke('enable',{id:'fixture.secret'}),/trust/);
    await host.invoke('trust',{id:'fixture.secret',registrationId:(await host.list())[0]!.registrationId});
    assert.deepEqual(reads, []);
    await host.invoke('enable',{id:'fixture.secret'});
    assert.deepEqual((await host.invokeOperation('fixture.secret.read',{})).result,{version:1});
    assert.deepEqual(reads,['fixture.secret/pat']);
    assert.equal(JSON.stringify(await host.invokeOperation('fixture.secret.read',{fail:true})).includes('first-private-token'),false);
    assert.equal(JSON.stringify(await host.list()).includes('first-private-token'),false);
    await host.invoke('disable',{id:'fixture.secret'});
    await host.setSecret('fixture.secret','pat','second-private-token');
    await host.invoke('reload',{id:'fixture.secret'});
    assert.deepEqual((await host.invokeOperation('fixture.secret.read',{})).result,{version:2});
    assert.deepEqual(reads,['fixture.secret/pat','fixture.secret/pat']);
    await host.invoke('disable',{id:'fixture.secret'});
    await host.setSecret('fixture.secret','pat','throw-private-token');
    await assert.rejects(host.invoke('reload',{id:'fixture.secret'}), error => error instanceof Error && error.message === 'Plugin request failed');
    assert.equal(JSON.stringify(await host.list()).includes('throw-private-token'),false);
    assert.equal((await host.list())[0]!.running,false);
  } finally {await host.close();rmSync(root,{recursive:true,force:true});}
});

test("authoring: scaffold, nonexecuting validation, attach, invoke and fresh reload", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-authoring-"));
  const documents = path.join(root, "documents"); mkdirSync(documents);
  const authoringDirectory = path.join(root, "data", "plugins"), id = "local.greeting", directory = path.join(authoringDirectory, id);
  const access = new RootAccess([documents]);
  const host = new PluginHost(path.join(root, "state.json"), { access, authoringDirectory });
  const activity: any[] = [];
  const scope = { folders: null, access, permissionMode: "opened-folders" };
  try {
    const created = await executePluginTool(host, { action: "scaffold", id }, e => activity.push(e), scope);
    assert.equal(created.activity.outcome, "success");
    assert.ok("result" in created);
    assert.equal((created.result as any).directory, canonicalFilePath(directory));
    assert.equal(existsSync(path.join(directory, "OVERVIEW.md")), false);
    await assert.rejects(host.invoke("scaffold", { id }), /EEXIST/);
    const entry = path.join(directory, "host.mjs"), source = readFileSync(entry, "utf8");
    assert.equal(JSON.parse(readFileSync(path.join(directory,"litzio-plugin.json"),"utf8")).screen,"screen.jsx");
    assert.match(source, /import .* from ['"]@litzio\/plugin-sdk['"]/);
    // Even an artifact-local SDK must never replace the Host's public runtime.
    const localSdk = path.join(directory, "node_modules/@litzio/plugin-sdk");
    mkdirSync(localSdk, { recursive: true });
    writeFileSync(path.join(localSdk, "package.json"), JSON.stringify({ type: "module", exports: "./index.js" }));
    writeFileSync(path.join(localSdk, "index.js"), 'throw new Error("Artifact SDK must not load");');

    await assert.rejects(host.invoke("scaffold", { directory, id }));
    assert.equal(readFileSync(entry, "utf8"), source);
    const validate = () => host.invoke("validate", { directory }) as Promise<any>;
    assert.equal((await validate()).valid, true);
    const marker = path.join(root, "executed");
    writeFileSync(entry, `import {writeFileSync} from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, 'bad');\n` + source);
    assert.equal((await validate()).valid, true); assert.equal(existsSync(marker), false);
    writeFileSync(entry, source.replace('greet:', 'undeclared:'));
    const invalid = await executePluginTool(host, { action: "validate", directory }, e => activity.push(e));
    assert.equal(invalid.activity.outcome, "failure");
    assert.match(JSON.stringify(invalid), /Missing handler/);
    writeFileSync(entry, source.replace('greeting:"Hello, "+name+"!"', 'greeting:42'));
    assert.match(JSON.stringify(await validate()), /Output schema mismatch/);
    const manifestFile = path.join(directory, "litzio-plugin.json"), manifest = readFileSync(manifestFile, "utf8");
    writeFileSync(manifestFile, manifest.replace('"type": "string"', '"type": "invalid"'));
    assert.equal((await validate()).valid, false);

    writeFileSync(manifestFile, JSON.stringify({...JSON.parse(manifest),requiresSdk:"999.0.0"}));
    assert.equal((await validate()).valid, false);
    await assert.rejects(host.invoke("register", { directory }));
    // An unchanged pre-0.2 scaffold's exact requirement remains executable.
    writeFileSync(manifestFile, manifest); writeFileSync(entry, source);
    await executePluginTool(host, { action: "register", directory }, e => activity.push(e));
    assert.deepEqual(activity.at(-1), { action: "register", id, outcome: "success" });
    const listed = (await host.list())[0]!;
    assert.equal(listed.enabled, false);
    const [greet] = JSON.parse(manifest).operations;
    assert.deepEqual(listed.operations, [{
      id: `${id}.greet`, effect: "read", scope: "host", assistant: true, workflow: false,
      inputSchema: greet.inputSchema, outputSchema: greet.outputSchema,
    }]);
    const trust = async () => host.invoke("trust", { id, registrationId: (await host.list())[0]!.registrationId });
    await trust(); await host.invoke("enable", { id });
    assert.deepEqual((await host.invokeOperation(`${id}.greet`, { name: "World" })).result, { greeting: "Hello, World!" });
    writeFileSync(entry, source.replace('Hello, ', 'Welcome, '));
    assert.equal((await validate()).valid, true);
    await trust(); await host.invoke("reload", { id });
    assert.deepEqual((await host.invokeOperation(`${id}.greet`, { name: "World" })).result, { greeting: "Welcome, World!" });
    // Internal package imports fail even if an artifact supplies a matching package.
    const internal = path.join(directory, "node_modules/@litzio/core");
    mkdirSync(internal, { recursive: true });
    writeFileSync(path.join(internal, "package.json"), JSON.stringify({ type: "module", exports: "./index.js" }));
    writeFileSync(path.join(internal, "index.js"), 'export const forbidden = true;');
    writeFileSync(entry, 'import "@litzio/core";\n' + source);
    await trust(); await assert.rejects(host.invoke("reload", { id }), /request failed/);
    assert.equal(existsSync(marker), false);
  } finally { await host.close(); removeTestDirectory(root); }
});


test("plugin list exposes workflow step declarations with full pair operation names", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugins-"));
  const directory = path.join(root, "artifact"); mkdirSync(directory);
  const job = { type: "object", required: ["id"], properties: { id: { type: "string" } } };
  const statusOutput = { type: "object", required: ["id", "state", "message"], properties: {
    id: { type: "string" }, state: { enum: ["queued", "running", "succeeded", "failed", "cancelled", "not_found"] },
    message: { type: "string" }, result: { type: "object", properties: { path: { type: "string" } } },
  } };
  writeCodePluginManifest(directory, { id: "fixture.steps", name: "Steps", entry: "host.js", screen: "screen.jsx", operations: [
    { id: "start", title: "Start job", description: "Accept a job.", effect: "write", workflow: true, inputSchema: { type: "object" }, outputSchema: job,
      status: { operation: "job-status", input: { id: "id" } }, cancel: { operation: "job-cancel", input: { id: "id" } } },
    { id: "job-status", inputSchema: job, outputSchema: statusOutput },
    { id: "job-cancel", effect: "write", inputSchema: job, outputSchema: { type: "object" } },
  ] });
  writeFileSync(path.join(directory, "package.json"), JSON.stringify({ type: "module", version: "0.1.0" }));
  writeFileSync(path.join(directory, "host.js"), `export function activate(){return {operations:{start:()=>({id:"1"}),"job-status":()=>({id:"1",state:"queued",message:"Queued"}),"job-cancel":()=>({})},status:()=>({available:true,message:"Ready"}),dispose(){}}}`);
  const host = new PluginHost(path.join(root, "state.json"), {});
  try {
    await host.invoke("register", { directory });
    const [start, status] = (await host.list())[0]!.operations!;
    assert.deepEqual(start, { id: "fixture.steps.start", title: "Start job", description: "Accept a job.", effect: "write", scope: "host",
      assistant: false, workflow: true, inputSchema: { type: "object" }, outputSchema: job,
      status: { operation: "fixture.steps.job-status", input: { id: "id" } }, cancel: { operation: "fixture.steps.job-cancel", input: { id: "id" } } });
    assert.deepEqual(status, { id: "fixture.steps.job-status", effect: "read", scope: "host", assistant: false, workflow: false,
      inputSchema: job, outputSchema: statusOutput });
  } finally { await host.close(); removeTestDirectory(root); }
});

import { createPluginService } from "../server/plugin-service.ts";
import { pluginCli } from "../../../packages/cli/src/plugins.ts";
import { DAEMON_PROTOCOL } from "../shared/daemon-version.ts";

test("Host SDK runtime is one self-contained JavaScript module with only Node builtin imports", async () => {
  const { buildSdkRuntime } = await import("../../../packages/cli/scripts/plugin-sdk.ts");
  const { isBuiltin } = await import("node:module");
  const result = await buildSdkRuntime();
  assert.equal(result.outputFiles!.length, 1, "SDK must not emit shared chunks");
  for (const output of Object.values(result.metafile.outputs)) {
    for (const dependency of output.imports) {
      assert.ok(dependency.external && isBuiltin(dependency.path), `SDK must be self-contained: ${dependency.path}`);
    }
  }
  const runtime = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles![0]!.contents).toString("base64")}`);
  assert.equal(runtime.SDK_VERSION, SDK_VERSION);
  assert.equal(typeof runtime.insertFootnote, "function");
  assert.equal(typeof runtime.removeFootnote, "function");
  assert.equal(typeof runtime.updateDocumentStatus, "function");
  assert.equal(JSON.parse(readFileSync(new URL("../../../packages/plugin-sdk/package.json", import.meta.url), "utf8")).version, runtime.SDK_VERSION);
  assert.equal(typeof runtime.PluginOperationError, "function");
  const nodeResult = await buildSdkRuntime(undefined, true);
  const nodeRuntime = await import(`data:text/javascript;base64,${Buffer.from(nodeResult.outputFiles![0]!.contents).toString("base64")}`);
  assert.equal(typeof nodeRuntime.readDocument, "function");
  assert.equal(typeof nodeRuntime.writeDocument, "function");

});

test("runtime import boundary checks resolved real paths, including aliases into the Host checkout", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-import-boundary-"));
  const host = new PluginHost(path.join(root, "state.json")), id = "fixture.imports";
  const source = `import { SDK_VERSION } from '@litzio/plugin-sdk';
import { readDocument } from '@litzio/plugin-sdk/node';
if (typeof readDocument !== 'function') throw new Error('Missing Node SDK');
import {basename} from 'node:path'; import {message} from './local.js'; import {value} from 'fixture-dependency';
export function activate(){return {operations:{},status:()=>({available:true,message:[SDK_VERSION,basename('okay'),message,value].join('/')}),dispose(){}}}`;
  // A legitimate artifact can itself live under the checkout boundary.
  const checkoutTmp = fileURLToPath(new URL("../../../tmp/", import.meta.url));
  mkdirSync(checkoutTmp, { recursive: true });
  const checkoutScratch = mkdtempSync(path.join(checkoutTmp, "import-boundary-"));
  const directory = lifecycleFixture(checkoutScratch, id, source), entry = path.join(directory, "host.js");
  const target = fileURLToPath(new URL("../../../packages/core/src/label.ts", import.meta.url));
  try {
    writeFileSync(path.join(directory, "local.js"), "export const message = 'local';");
    const dependency = path.join(directory, "node_modules/fixture-dependency");
    mkdirSync(dependency, { recursive: true });
    writeFileSync(path.join(dependency, "package.json"), JSON.stringify({ type: "module", exports: "./index.js" }));
    writeFileSync(path.join(dependency, "index.js"), "export const value = 'dependency';");
    await host.invoke("register", { directory });
    const trust = async () => host.invoke("trust", { id, registrationId: (await host.list())[0]!.registrationId });
    await trust(); await host.invoke("enable", { id });
    assert.match((await host.list())[0]!.status!.message, /okay\/local\/dependency$/);
    // Keep the link outside the artifact: artifact admission independently rejects links.
    // This reaches the runtime resolver and proves that realpath, not lexical path, is checked.
    const alias = path.join(root, "host-source-alias");
    symlinkSync(path.dirname(target), alias, process.platform === "win32" ? "junction" : "dir");
    // The next installation uses a sibling directory at the same depth.
    const copy = registeredCopy(path.join(root, "state.json"), id);
    const attempts = [
      path.relative(copy, target).replaceAll("\\", "/"),
      pathToFileURL(target).href,
      pathToFileURL(path.join(alias, "label.ts")).href,
      path.relative(copy, path.join(alias, "label.ts")).replaceAll("\\", "/"),
      ...(process.platform === "win32" ? [pathToFileURL(target.toUpperCase()).href] : []),
    ];
    for (const specifier of attempts) {
      writeFileSync(entry, `import ${JSON.stringify(specifier)};\n` + source);
      await trust();
      await assert.rejects(host.invoke("reload", { id }), /request failed/, specifier);
      assert.match((await host.list())[0]!.status!.message, /okay\/local\/dependency$/);
    }
    writeFileSync(entry, `import {createRequire} from 'node:module'; createRequire(import.meta.url)(${JSON.stringify(target)});\n` + source);
    await trust(); await assert.rejects(host.invoke("reload", { id }), /request failed/);
    // Restore the ordinary SDK + artifact + dependency imports after all refusals.
    writeFileSync(entry, source); await trust(); await host.invoke("reload", { id });
    assert.match((await host.list())[0]!.status!.message, /okay\/local\/dependency$/);
  } finally { await host.close(); removeTestDirectory(root); removeTestDirectory(checkoutScratch); }
});

test("scaffold enforces Host roots and the active assistant turn write scope before creation", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-scaffold-access-"));
  const allowed = path.join(root, "allowed"), opened = path.join(allowed, "opened");
  mkdirSync(allowed); mkdirSync(opened);
  const access = new RootAccess([allowed]);
  const assistant = createPluginService(access, path.join(root, "plugins.json"));
  const authoringDirectory = path.join(root, "data", "plugins");
  const host = new PluginHost(path.join(root, "turn-plugins.json"), { access, authoringDirectory });
  const scope = { access, folders: new RootAccess([opened]), permissionMode: "opened-folders" };
  const activities: unknown[] = [];
  try {
    const outside = path.join(root, "outside");
    await assert.rejects(assistant.invoke("pluginsManage", { action: "scaffold", directory: outside, id: "local.outside" }), /outside/);
    assert.equal(existsSync(outside), false);
    const attempt = async (directory: string, turnScope: typeof scope | undefined) => {
      const result = await executePluginTool(host, { action: "scaffold", directory, id: "local.scope" }, e => activities.push(e), turnScope);
      assert.equal(result.activity.outcome, "failure"); assert.equal(existsSync(directory), false);
    };
    await attempt(path.join(allowed, "not-opened"), scope);
    await attempt(path.join(opened, "readonly"), { ...scope, permissionMode: "read-only" });
    await attempt(path.join(opened, "no-scope"), undefined);
    await attempt(outside, { ...scope, permissionMode: "full-access" });
    for (const turnScope of [undefined, { ...scope, folders: null, permissionMode: "read-only" }, { ...scope, folders: null, permissionMode: "full-access" }]) {
      const denied = await executePluginTool(host, { action: "scaffold", id: "local.denied" }, () => {}, turnScope);
      assert.equal(denied.activity.outcome, "failure");
      assert.equal(existsSync(path.join(authoringDirectory, "local.denied")), false);
    }
    const defaultResult = await executePluginTool(host, { action: "scaffold", id: "local.default" }, () => {}, scope);
    assert.equal(defaultResult.activity.outcome, "success");
    assert.ok("result" in defaultResult);
    assert.equal((defaultResult.result as any).directory, canonicalFilePath(path.join(authoringDirectory, "local.default")));
    await assert.rejects(host.invoke("scaffold", { directory: path.join(authoringDirectory, "explicit"), id: "local.explicit" }), /outside/);

    const directory = path.join(opened, "valid");
    const result = await executePluginTool(host, { action: "scaffold", directory, id: "local.valid" }, e => activities.push(e), scope);
    assert.equal(result.activity.outcome, "success"); assert.equal(existsSync(path.join(directory, "host.mjs")), true);
  } finally { await assistant.close(); await host.close(); rmSync(root, { recursive: true, force: true }); }
});

test("default scaffold rejects an existing plugins junction before writing outside its directory", async t => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-authoring-junction-"));
  const data = path.join(root, "data"), outside = path.join(root, "outside"), documents = path.join(root, "documents");
  for (const directory of [data, outside, documents]) mkdirSync(directory);
  const directory = path.join(data, "plugins"), id = "local.escape";
  t.after(() => {
    // Only exact fixture files and empty directories; never traverse a junction for cleanup.
    if (existsSync(directory)) rmSync(directory);
    for (const target of [data, outside]) {
      const artifact = path.join(target, id);
      if (existsSync(artifact)) {
        for (const file of ["litzio-plugin.json", "host.mjs", "screen.jsx"]) rmSync(path.join(artifact, file));
        rmdirSync(artifact);
      }
    }
    for (const folder of [documents, outside, data, root]) rmdirSync(folder);
  });
  const access = new RootAccess([documents]);
  for (const target of [data, outside]) {
    symlinkSync(target, directory, process.platform === "win32" ? "junction" : "dir");
    const host = new PluginHost(path.join(root, "state.json"), { access, authoringDirectory: directory });
    try {
      const result = await executePluginTool(host, { action: "scaffold", id }, () => {}, { access, folders: null, permissionMode: "opened-folders" });
      assert.equal(result.activity.outcome, "failure");
      assert.equal(existsSync(path.join(target, id)), false);
      await assert.rejects(host.invoke("scaffold", { id }), /link/);
    } finally { await host.close(); rmSync(directory); }
  }
  mkdirSync(directory);
  const leaf = path.join(directory, id);
  symlinkSync(outside, leaf, process.platform === "win32" ? "junction" : "dir");
  const host = new PluginHost(path.join(root, "state.json"), { access, authoringDirectory: directory });
  try {
    await assert.rejects(host.invoke("scaffold", { id }), /outside/);
    assert.equal(existsSync(path.join(outside, "host.mjs")), false);
  } finally { await host.close(); rmSync(leaf); rmdirSync(directory); }
});

test("authoring refuses deterministic junction replacements between checking and use", async t => {
  for (const phase of ["sandbox-stat", "root-adoption", "after-mkdir", "after-write"]) await t.test(phase, async t => {
    const root = canonicalFilePath(mkdtempSync(path.join(os.tmpdir(), "litzio-authoring-swap-")));
    const data = path.join(root, "data"), plugins = path.join(data, "plugins"), templates = path.join(data, "templates"), outside = path.join(root, "outside");
    for (const folder of [data, plugins, templates, outside]) mkdirSync(folder);
    const id = "local.swap", artifact = path.join(plugins, id), held = path.join(root, "held");
    const host = new PluginHost(path.join(root, "state.json"), { authoringDirectory: plugins });
    let swapped = false, rootReads = 0;
    const swap = (directory: string, target: string) => {
      fs.renameSync(directory, held);
      symlinkSync(target, directory, process.platform === "win32" ? "junction" : "dir");
      swapped = true;
    };
    const lstat = fs.lstatSync, realpath = process.platform === "win32" ? fs.realpathSync.native : fs.realpathSync, mkdir = fs.mkdirSync, write = fs.writeFileSync;
    const adoptRoot = (...args: any[]) => {
      // The first two plugin realpath reads are prechecks; the third adopts RootAccess.
      if (args[0] === plugins && ++rootReads === 3 && !swapped) swap(plugins, outside);
      return Reflect.apply(realpath, fs, args);
    };
    const replacement = phase === "sandbox-stat" ? t.mock.method(fs, "lstatSync", ((...args: any[]) => {
      const stat = Reflect.apply(lstat, fs, args);
      if (args[0] === plugins && !swapped) swap(plugins, templates);
      return stat;
    }) as typeof fs.lstatSync) : phase === "root-adoption" ? process.platform === "win32"
      ? t.mock.method(fs.realpathSync, "native", adoptRoot as typeof fs.realpathSync.native)
      : t.mock.method(fs, "realpathSync", adoptRoot as typeof fs.realpathSync)
    : phase === "after-mkdir" ? t.mock.method(fs, "mkdirSync", ((...args: any[]) => {
      const result = Reflect.apply(mkdir, fs, args);
      if (args[0] === artifact && !swapped) swap(artifact, outside);
      return result;
    }) as typeof fs.mkdirSync) : t.mock.method(fs, "writeFileSync", ((...args: any[]) => {
      const result = Reflect.apply(write, fs, args);
      if (path.dirname(String(args[0])) === artifact && !swapped) swap(artifact, outside);
      return result;
    }) as typeof fs.writeFileSync);
    syncBuiltinESMExports();
    try {
      if (phase === "sandbox-stat") assert.equal(host.authoringPath(), undefined);
      else await assert.rejects(host.invoke("scaffold", { id }));
      assert.equal(swapped, true, "the real directory must be replaced at the intended boundary");
      assert.equal(existsSync(path.join(outside, "host.mjs")), false);
      assert.equal(existsSync(path.join(outside, id, "host.mjs")), false);
      if (phase === "after-write") assert.equal(existsSync(path.join(held, "litzio-plugin.json")), true, "failure must leave the created file for inspection");
    } finally {
      replacement.mock.restore(); syncBuiltinESMExports(); await host.close();
      // Remove only this fixture's links, known files and empty directories.
      const link = phase === "sandbox-stat" || phase === "root-adoption" ? plugins : artifact;
      if (swapped) rmSync(link);
      for (const folder of [path.join(outside, id), outside, held, artifact]) {
        if (!existsSync(folder)) continue;
        for (const file of ["litzio-plugin.json", "host.mjs", "screen.jsx"]) {
          const target = path.join(folder, file); if (existsSync(target)) rmSync(target);
        }
        rmdirSync(folder);
      }
      for (const folder of [plugins, templates, data, root]) if (existsSync(folder)) rmdirSync(folder);
    }
  });
});

test("authoring aliases share canonical validation/install paths and retain write scope", async t => {
  const root = canonicalFilePath(mkdtempSync(path.join(os.tmpdir(), "litzio-authoring-parent-")));
  const data = path.join(root, "real-data"), alias = path.join(root, "data-alias"), documents = path.join(root, "documents");
  mkdirSync(data); mkdirSync(documents);
  symlinkSync(data, alias, process.platform === "win32" ? "junction" : "dir");
  const configured = path.join(process.platform === "win32" ? alias.toUpperCase() : alias, "plugins");
  const expected = path.join(canonicalFilePath(data), "plugins"), id = "local.alias", artifact = path.join(expected, id);
  const access = new RootAccess([documents]);
  const host = new PluginHost(path.join(root, "state.json"), { access, authoringDirectory: configured });
  t.after(async () => {
    await host.close(); rmSync(alias);
    if (existsSync(artifact)) {
      for (const file of ["litzio-plugin.json", "host.mjs", "screen.jsx"]) rmSync(path.join(artifact, file));
      rmdirSync(artifact);
    }
    if (existsSync(expected)) rmdirSync(expected);
    if (existsSync(path.join(root, "state.json"))) rmSync(path.join(root, "state.json"));
    const storage = path.join(root, "state.json.artifacts");
    if (existsSync(storage)) rmSync(storage, { recursive: true });
    for (const folder of [documents, data, root]) rmdirSync(folder);
  });
  assert.equal(host.authoringPath(), expected);
  assert.equal(existsSync(expected), false);
  const created = await executePluginTool(host, { action: "scaffold", id }, () => {}, { access, folders: null, permissionMode: "opened-folders" });
  assert.equal(created.activity.outcome, "success"); assert.ok("result" in created);
  assert.equal((created.result as any).directory, artifact);
  for (const directory of [artifact, path.join(configured, id)]) {
    assert.equal((await host.invoke("validate", { directory }) as any).valid, true);
    const denied: any = await host.invoke("install", { directory }, access);
    assert.equal(denied.receipt.outcome, "failure");
    assert.equal(denied.errors[0].path, "directory");
    assert.equal(denied.errors[0].code, "outside_plugin_scope");
    const installed: any = await host.invoke("install", { directory });
    assert.equal(installed.receipt.outcome, "success", JSON.stringify(installed));
    assert.equal((await host.list())[0]!.running, true);
  }
});

test("read-only validation never creates a missing plugins directory or its data parent", async t => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-authoring-readonly-"));
  const data = path.join(root, "missing-data"), directory = path.join(data, "plugins");
  const host = new PluginHost(path.join(root, "state.json"), { authoringDirectory: directory });
  t.after(async () => {
    await host.close();
    if (existsSync(directory)) rmdirSync(directory);
    if (existsSync(data)) rmdirSync(data);
    rmdirSync(root);
  });
  const result = await executePluginTool(host, { action: "validate", directory: path.join(directory, "missing") }, () => {}, { access: null, folders: null, permissionMode: "read-only" });
  assert.equal(result.activity.outcome, "failure");
  assert.ok("result" in result);
  assert.equal((result.result as any).errors[0].path, "directory");
  assert.match((result.result as any).errors[0].message, /existing plugin directory/);
  assert.equal(existsSync(directory), false);
  assert.equal(existsSync(data), false);
  mkdirSync(data);
  const existingData = await executePluginTool(host, { action: "validate", directory: path.join(directory, "missing") }, () => {}, { access: null, folders: null, permissionMode: "read-only" });
  assert.equal(existingData.activity.outcome, "failure");
  assert.equal(existsSync(directory), false);
});

test("validation diagnostics never expose source values through Host, assistant, CLI or logs", async t => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-validation-redaction-"));
  const host = new PluginHost(path.join(root, "state.json"));
  const directory = path.join(root, "artifact"), secret = "SYNTHETIC_SECRET_MUST_NOT_ESCAPE_91";
  const captured: string[] = [];
  const stdout = t.mock.method(process.stdout, "write", ((value: string) => { captured.push(String(value)); return true; }) as typeof process.stdout.write);
  const stderr = t.mock.method(process.stderr, "write", ((value: string) => { captured.push(String(value)); return true; }) as typeof process.stderr.write);
  t.mock.method(globalThis, "fetch", async (url: URL, init?: RequestInit) => {
    if (url.pathname === "/daemon/health") return new Response(JSON.stringify({ protocolVersion: DAEMON_PROTOCOL, instanceId: "instance" }));
    const { action, ...args } = JSON.parse(init!.body as string);
    return new Response(JSON.stringify(await host.invoke(action, args)));
  });
  try {
    await host.invoke("scaffold", { directory, id: "local.redaction" });
    const manifest = readFileSync(path.join(directory, "litzio-plugin.json"), "utf8");
    const source = readFileSync(path.join(directory, "host.mjs"), "utf8");
    const activities: unknown[] = [];
    const check = async (file: string, kind?: string) => {
      const result: any = await host.invoke("validate", { directory });
      assert.equal(result.valid, false); assert.ok(result.errors.length);
      if (kind) assert.equal(result.errors[0].kind, kind);
      assert.equal(result.errors[0].file, file);
      assert.ok(Object.hasOwn(result.errors[0], "line")); assert.ok(Object.hasOwn(result.errors[0], "column"));
      assert.equal(JSON.stringify(result).includes(secret), false);
      const tool = await executePluginTool(host, { action: "validate", directory }, e => activities.push(e));
      assert.equal(tool.activity.outcome, "failure"); assert.equal(JSON.stringify(tool).includes(secret), false);
      assert.deepEqual((tool as any).result.errors, result.errors);
      assert.equal(await pluginCli(["plugins", "validate", directory, "--host", "http://127.0.0.1:5180", "--json"]), 1);
      assert.deepEqual(JSON.parse(captured.at(-1)!).errors, result.errors);
      assert.equal(captured.join("").includes(secret), false); assert.equal(JSON.stringify(activities).includes(secret), false);
    };
    await host.invoke("register", { directory });
    const manifestPath = path.join(directory, "litzio-plugin.json");
    const invalid = JSON.parse(manifest);
    delete invalid.name;
    writeFileSync(manifestPath, JSON.stringify(invalid));
    await check("litzio-plugin.json");
    const diagnostics: any = await host.invoke("validate", { directory });
    const failed = await host.invoke("install", { directory }) as { errors: unknown };
    assert.deepEqual(failed.errors, diagnostics.errors);
    assert.ok(diagnostics.errors.some((e: any) => e.path === "name" && e.code === "invalid_type" && /string/.test(e.message)));
    writeFileSync(path.join(directory, "litzio-plugin.json"), `{ "token": "${secret}", broken }`);
    await check("litzio-plugin.json");
    const syntax: any = await host.invoke("validate", { directory });
    assert.equal(syntax.errors[0].kind, "JSON syntax error");
    assert.equal(syntax.errors[0].path, "$");
    assert.match(syntax.errors[0].message, /Invalid syntax/);
    assert.equal(syntax.errors[0].line, 1);
    assert.ok(syntax.errors[0].column > 1);
    writeFileSync(path.join(directory, "litzio-plugin.json"), manifest);
    writeFileSync(path.join(directory, "host.mjs"), `const ${secret} = ;`);
    const installSyntax = await host.invoke("install", { directory }) as { errors: { kind: string }[] };
    assert.equal(installSyntax.errors[0].kind, "JavaScript syntax error");
    await check("host.mjs", "JavaScript syntax error");
    const validateSyntax = await host.invoke("validate", { directory }) as { errors: unknown };
    assert.deepEqual(installSyntax.errors, validateSyntax.errors);
    writeFileSync(path.join(directory, "host.mjs"), source.replace("greet:", `"${secret}":`));
    await check("host.mjs");
  } finally { stdout.mock.restore(); stderr.mock.restore(); await host.close(); rmSync(root, { recursive: true, force: true }); }
});


test("short secrets preserve keys and leave the plugin scope on replacement, deletion and unregister", async () => {
  const { assertNoPluginSecrets, safePluginValue } = await import("../server/plugins/secret-redaction.ts");
  assert.deepEqual(safePluginValue({ id: "id", defaultCandidate: ["secret-long", "a.b"] }, ["id", "secret", "secret-long", "a.b"]), { id: "[secret]", defaultCandidate: ["[secret]", "[secret]"] });
  // Keep key names intact, but refuse publication if a key or non-string scalar
  // still contains an actual secret, including characters escaped in JSON text.
  for (const [value, secret] of [[{ id: "safe" }, "id"], [{ outer: [{ 'quoted"key': "safe" }] }, 'quoted"key'], [[123], "123"], [true, "true"], [null, "null"]] as const)
    assert.throws(() => assertNoPluginSecrets(safePluginValue(value, [secret]), [secret]), /Plugin result contains a secret/);
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-redaction-scope-")), values = new Map<string, string>();
  const store = { supported: true, async read(p: string, n: string) { return values.get(`${p}/${n}`); }, async status(p: string, n: string) { return values.has(`${p}/${n}`); }, async set(p: string, n: string, v: string) { values.set(`${p}/${n}`, v); }, async delete(p: string, n?: string) { for (const key of values.keys()) if (n ? key === `${p}/${n}` : key.startsWith(`${p}/`)) values.delete(key); } };
  const host = new PluginHost(path.join(root, "state.json"), { secrets: store });
  try {
    const dirs: string[] = [];
    for (const id of ["fixture.a", "fixture.b"]) {
      const directory = lifecycleFixture(root, id, `export function activate(){return {operations:{read:input=>{if(input.fail)throw Error('raw-log-private');return {id:input.value,defaultCandidate:true}}},status:()=>({available:true,message:'id'}),dispose(){}}}`);
      dirs.push(directory);
      const file = path.join(directory, "litzio-plugin.json"), m = JSON.parse(readFileSync(file, "utf8"));

      m.secrets = [{ id: "pat", title: "Access token", scope: "connection", required: false }, { id: "other", title: "Access token", scope: "connection", required: false }];
      m.operations = [{ id: "read", version: 1, effect: "read", scope: "host", inputSchema: {}, outputSchema: { type: "object", required: ["id", "defaultCandidate"], additionalProperties: false, properties: { id: { type: "string" }, defaultCandidate: { type: "boolean" } } } }];
      writeFileSync(file, JSON.stringify(m));
      await host.invoke("register", { directory });
      await host.invoke("trust", { id, registrationId: (await host.list()).find(p => p.id === id)!.registrationId });
    }
    await host.setSecret("fixture.a", "pat", "id"); await host.setSecret("fixture.a", "other", "raw-log-private");
    await host.invoke("enable", { id: "fixture.a" }); await host.invoke("enable", { id: "fixture.b" });
    const check = async (id: string, value: string, expected: string) => assert.deepEqual((await host.invokeOperation(`${id}.read`, { value })).result, { id: expected, defaultCandidate: true });
    await check("fixture.a", "id", "[secret]"); await check("fixture.b", "id", "id");
    assert.equal((await host.list()).find(p => p.id === "fixture.a")!.status!.message, "[secret]");
    await check("fixture.a", "raw-log-private", "[secret]");
    const activities: unknown[] = [];
    const tool = await executePluginTool(host, { action: "list" }, e => activities.push(e));
    const failure = await host.invokeOperation("fixture.a.read", { fail: true });
    assert.equal(JSON.stringify(failure).includes("raw-log-private"), false);
    assert.equal(JSON.stringify([tool, activities]).includes("raw-log-private"), false);
    await host.invoke("disable", { id: "fixture.a" }); await host.setSecret("fixture.a", "pat", "replacement"); await host.invoke("enable", { id: "fixture.a" });
    await check("fixture.a", "id", "id");
    await host.invoke("disable", { id: "fixture.a" }); await host.invoke("secret-delete", { id: "fixture.a", name: "pat" }); await host.invoke("enable", { id: "fixture.a" });
    await check("fixture.a", "replacement", "replacement");
    await host.invoke("unregister", { id: "fixture.a" });
    await host.invoke("register", { directory: dirs[0] }); await host.invoke("trust", { id: "fixture.a", registrationId: (await host.list()).find(p => p.id === "fixture.a")!.registrationId }); await host.invoke("enable", { id: "fixture.a" });
    await check("fixture.a", "raw-log-private", "raw-log-private");
  } finally { await host.close(); rmSync(root, { recursive: true, force: true }); }
});

// Host policy combinations belong here; browser coverage owns the folder picker and toggle wiring.

test("plugin service shutdown confirms both ready and loading children exit", { timeout: 30_000 }, async t => {
  const { createPluginService } = await import("../server/plugin-service.ts");
  let close: (() => Promise<void>) | undefined;
  t.after(() => close?.());
  const root = testDirectory(t, "litzio-start-close-");
  const file = path.join(root, "state.json");
  const holding = path.join(root, "hold"), childPid = path.join(root, "pid");
  const directory = lifecycleFixture(root, "fixture.start", `import {existsSync, renameSync, writeFileSync} from "node:fs";
    const pidFile = ${JSON.stringify(childPid)};
    export async function activate() {
      if (existsSync(${JSON.stringify(holding)})) {
        writeFileSync(pidFile + ".tmp", String(process.pid));
        renameSync(pidFile + ".tmp", pidFile);
        await new Promise(() => {});
      }
      return {operations:{},status:()=>({available:true,message:String(process.pid)}),dispose(){}};
    }`);
  const seed = new PluginHost(file, {  });
  try {
    await seed.invoke("register", { directory });
    await seed.invoke("trust", { id: "fixture.start", registrationId: (await seed.list())[0]!.registrationId });
    await seed.invoke("enable", { id: "fixture.start" });
  } finally { await seed.close(); }
  const service = createPluginService(null, file);
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const waiting = new Promise<void>(resolve => { entered = resolve; });
  const host = service.host;
  assert.ok(host);
  const start = host.start.bind(host);
  t.mock.method(host, "start", async () => { await start(); entered(); await gate; });
  const cleanup = t.mock.method(host, "close", host.close.bind(host));
  close = async () => { release(); await service.close(); };
  const starting = service.start();
  await waiting;
  const pid = Number((await host.list()).find(plugin => plugin.id === "fixture.start")!.status!.message);
  assert.ok(pid > 0); assert.doesNotThrow(() => process.kill(pid, 0));
  let closed = false;
  const closing = service.close();
  void closing.then(() => { closed = true; });
  assert.equal(service.close(), closing);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(closed, false, "startup owns its resources until it settles");
  await assert.rejects(service.start(), /closing/);
  release(); await starting; await closing;
  await service.close();
  assert.equal(cleanup.mock.callCount(), 1);
  assert.throws(() => process.kill(pid, 0), "shutdown confirms the exact child has exited");

  writeFileSync(holding, "");
  const pendingService = createPluginService(null, file);
  try {
    const { plugins } = await pendingService.invoke("pluginsList");
    assert.equal(plugins[0]?.activation, "loading", "catalog responds during automatic activation");
    while (!existsSync(childPid)) await delay(10);
    const loadingPid = Number(readFileSync(childPid, "utf8"));
    assert.ok(loadingPid > 0);
    const awaiting = assert.rejects(pendingService.invoke("pluginsManage", { action: "screen-invoke", plugin: "fixture.start", operation: "fixture.start.pending", input: {} }),
      { message: "Operation unavailable or plugin disabled" });
    await pendingService.close();
    await awaiting;
    assert.throws(() => process.kill(loadingPid, 0), "shutdown also confirms the loading child has exited");
  } finally { await pendingService.close(); }
});

test("auto-enable retries only an early child exit and reports the final failure", async t => {
  for (const fixture of [
    { kind: "processExit", code: "appendFileSync(marker, 'x'); process.exit(7);", outcome: " exitCode=7" },
    { kind: "other", code: "throw Object.assign(new Error('Private fixture error'), {kind:'timeout'});", outcome: "" },
  ] as const) await t.test(fixture.kind, async t => {
    const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-startup-failure-"));
    const file = path.join(root, "state.json"), id = "fixture.startup", marker = path.join(root, "fail");
    const options = { assistantDirectory: path.join(root, "assistant"), cli: null };
    let host = new PluginHost(file, options);
    t.after(async () => { await host.close(); rmSync(root, { recursive: true, force: true }); });
    const directory = lifecycleFixture(root, id, `import {existsSync, appendFileSync} from 'node:fs';
      const marker = ${JSON.stringify(marker)};
      export async function activate() {
        if (existsSync(${JSON.stringify(marker)})) {
          console.warn("Private fixture output");
          ${fixture.code}
        }
        return {operations:{},status:()=>({available:true,message:"ready"}),dispose(){}};
      }`);
    const warnings: string[] = [], logs: string[] = [];
    await host.invoke("register", { directory });
    await host.invoke("trust", { id, registrationId: (await host.list())[0]!.registrationId });
    await host.invoke("enable", { id });
    await host.close();
    writeFileSync(marker, "");
    host = new PluginHost(file, { ...options,
      log: line => logs.push(line), warn: line => warnings.push(line) });
    await host.start();
    const [failed] = await host.list();
    assert.equal(failed!.enabled, true);
    assert.equal(failed!.running, false);
    assert.equal(failed!.error, "Plugin activation failed");
    assert.equal(failed!.activationFailure, fixture.kind);
    assert.equal(failed!.activationFailedAtStartup, fixture.kind === "other" ? true : undefined);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0]!, new RegExp(`^Plugin startup activation failed: plugin=fixture\\.startup kind=${fixture.kind} elapsedMs=\\d+ stage=process${fixture.outcome}$`));
    assert.equal(readFileSync(marker, "utf8"), fixture.kind === "processExit" ? "xx" : "");
    assert.deepEqual(logs, fixture.kind === "processExit" ? ["plugin startup activation retry plugin=fixture.startup exitCode=7"] : []);

    {
      await host.invoke("disable", { id });
      await assert.rejects(host.invoke("enable", { id }), /Plugin request failed/);
      assert.match(logs.at(-1)!, new RegExp(`^plugin enable failed plugin=fixture\\.startup source=local elapsedMs=\\d+ kind=${fixture.kind} stage=process${fixture.outcome}: Error: Plugin request failed$`));
      assert.equal(readFileSync(marker, "utf8"), fixture.kind === "processExit" ? "xxx" : "", "manual enable does not retry");
      const [manualFailure] = await host.list();
      assert.equal(manualFailure!.activationFailure, fixture.kind);
      assert.equal(manualFailure!.activationFailedAtStartup, undefined);
      assert.equal(warnings.length, 1);
      rmSync(marker);
      await host.invoke("enable", { id });
      assert.match(logs.at(-1)!, /^plugin enable ok plugin=fixture\.startup source=local elapsedMs=\d+$/);
      const [recovered] = await host.list();
      assert.equal(recovered!.running, true);
      assert.equal(recovered!.activationFailure, undefined);
    }
  });
});

test("slow activation keeps operations waiting and disable releases them", { timeout: 40_000 }, async t => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-activation-wait-"));
  const file = path.join(root, "state.json"), id = "fixture.wait", gate = path.join(root, "ready"), entered = path.join(root, "entered");
  const logs: string[] = [];
  const host = new PluginHost(file, { cli: null, slowActivationMs: 50, log: line => logs.push(line) });
  t.after(async () => { await host.close(); rmSync(root, { recursive: true, force: true }); });
  const directory = lifecycleFixture(root, id, `import {existsSync, writeFileSync} from 'node:fs';
    import {setTimeout as delay} from 'node:timers/promises';
    export async function activate() {
      writeFileSync(${JSON.stringify(entered)}, "");
      while (!existsSync(${JSON.stringify(gate)})) await delay(20);
      return {operations:{read:()=>({ready:true})},status:()=>({available:true,message:"ready"}),dispose(){}};
    }`);
  const manifestFile = path.join(directory, "litzio-plugin.json"), manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  manifest.operations = [{ id: "read", version: 1, effect: "read", scope: "host", assistant: true, inputSchema: { type: "object" }, outputSchema: { type: "object" } }];
  manifest.fileActions = [{ id: "open", label: "Open", extensions: [".docx"], openByDefault: true }];
  writeFileSync(manifestFile, JSON.stringify(manifest));
  const fileActions = async () => (await executeViewOperation({ action: "file-actions", path: "C:\\sample\\File.DOCX" }, { access: LOCAL_FILE_ACCESS, plugins: host })).fileActions;
  await host.invoke("register", { directory });
  assert.deepEqual(await fileActions(), []);
  await host.invoke("trust", { id, registrationId: (await host.list())[0]!.registrationId });
  assert.deepEqual(await fileActions(), []);

  const enabling = host.invoke("enable", { id });
  void enabling.catch(() => {});
  while (!(await host.list())[0]?.activation) await delay(10);
  const waiting = host.invokeOperation(`${id}.read`, {});
  while ((await host.list())[0]?.activation !== "slow" || !host.viewScreens().length) await delay(10);
  assert.equal(host.fileActionsState(), "loading");
  assert.equal(host.viewScreens()[0]?.code, undefined);
  assert.equal(host.viewScreens(false)[0]?.fileActions[0]?.id, "open");
  assert.equal((await fileActions())?.[0]?.activation, "slow");
  const screen = host.invokeOperation(`${id}.read`, {}, undefined, id);
  const assistant = host.invokeAssistantOperation(`${id}.read`, {});
  while (!existsSync(entered)) await delay(10);
  await delay(10_050); // Cross the former activation RPC deadline after the child entered activate().
  const [slow] = await host.list();
  assert.equal(slow?.activation, "slow");
  assert.equal(slow?.running, false);
  assert.equal(slow?.error, undefined);
  assert.equal(slow?.activationFailure, undefined);
  writeFileSync(gate, "");
  await enabling;
  for (const result of await Promise.all([waiting, screen, assistant])) assert.deepEqual(result.result, { ready: true });
  assert.match(logs.find(line => line.includes("activation slow"))!, /^plugin activation slow plugin=fixture\.wait elapsedMs=\d+$/);
  assert.match(logs.find(line => line.includes("activation ended"))!, /^plugin activation ended plugin=fixture\.wait elapsedMs=\d+$/);
  assert.equal((await host.list())[0]?.activation, undefined);
  assert.equal(host.fileActionsState(), "ready");
  assert.ok(host.viewScreens()[0]?.codeRevision);
  assert.equal((await fileActions())?.[0]?.activation, undefined);
  assert.equal((await fileActions())?.[0]?.plugin, id);

  await host.invoke("disable", { id });
  rmSync(gate);
  const unavailable = { message: "Operation unavailable or plugin disabled" };
  const enablingAgain = assert.rejects(host.invoke("enable", { id }), unavailable);
  while (!host.viewScreens()[0]?.activation) await delay(10);
  const abandoned = assert.rejects(host.invokeOperation(`${id}.read`, {}), unavailable);
  const assistantAbandoned = executePluginOperationTool(host, { operation: `${id}.read`, input: {} }, { folders: null, access: null, permissionMode: "read-only" });
  await host.invoke("disable", { id });
  await Promise.all([enablingAgain, abandoned]);
  const toolFailure = await assistantAbandoned;
  assert.equal("error" in toolFailure && toolFailure.error, unavailable.message);
  assert.equal("errorKind" in toolFailure && toolFailure.errorKind, "unavailable");
  assert.equal((await host.list())[0]?.enabled, false);
  assert.deepEqual(host.viewScreens(), []);
  assert.deepEqual(await fileActions(), []);
});

test("health check publication enforces the SDK result even with a permissive plugin schema", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-health-"));
  const host = new PluginHost(path.join(root, "state.json"), {  });
  try {
    const directory = lifecycleFixture(root, "fixture.health", `export function activate(c){return {operations:{connection:()=>c.settings.invalid ? {ok:true,message:'fixed',raw:'private service response'} : {ok:false,message:'Service unavailable'}},status:()=>({available:true,message:'ready'}),dispose(){}}}`);
    const file = path.join(directory, "litzio-plugin.json"), manifest = JSON.parse(readFileSync(file, "utf8"));

    manifest.settingsSchema = { type: "object", properties: { invalid: { type: "boolean" } } };
    Object.assign(manifest,{ healthCheck: "connection", operations: [{ id: "connection", version: 1, effect: "read", scope: "host", inputSchema: { type: "object" }, outputSchema: { type: "object" } }] });
    writeFileSync(file, JSON.stringify(manifest));
    await host.invoke("register", { directory });
    await host.invoke("trust", { id: manifest.id, registrationId: (await host.list())[0]!.registrationId });
    await host.invoke("enable", { id: manifest.id });
    const valid = await host.invokeOperation("fixture.health.connection", {});
    assert.deepEqual(valid.result, { ok: false, message: "Service unavailable" });
    assert.equal(valid.receipt.outcome, "success");
    await host.invoke("settings", { id: manifest.id, settings: { invalid: true } });
    const invalid = await host.invokeOperation("fixture.health.connection", {});
    assert.equal(invalid.receipt.outcome, "failure");
    assert.equal(invalid.result, undefined);
    assert.ok(!JSON.stringify(invalid).includes("private service response"));
  } finally { await host.close(); rmSync(root, { recursive: true, force: true }); }
});

test("registered icons enforce image bounds, artifact links and digest trust", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-icons-"));
  let host = new PluginHost(path.join(root, "state.json"));
  try {
    const directory = lifecycleFixture(root, "fixture.icon");
    const manifestFile = path.join(directory, "litzio-plugin.json"), icon = path.join(directory, "icon.svg");
    const manifest = { ...JSON.parse(readFileSync(manifestFile, "utf8")), icon: "icon.svg" };
    writeFileSync(manifestFile, JSON.stringify(manifest));
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="blue"/></svg>';
    for (const invalid of [svg.replace('width="16"', 'width="257"'), svg.replace('height="16"', 'height="0"'), '<html/>', svg + ' '.repeat(65536), '<svg']) {
      writeFileSync(icon, invalid); await assert.rejects(host.invoke("register", { directory }));
    }
    writeFileSync(icon, svg);
    await host.invoke("register", { directory });
    const digest = (await host.list())[0]!.digest!;
    await assert.rejects(host.icon(manifest.id, digest), /unavailable/);
    await host.invoke("trust", { id: manifest.id, registrationId: (await host.list())[0]!.registrationId, digest });
    assert.equal((await host.icon(manifest.id, digest)).mime, "image/svg+xml");
    assert.equal((await host.icon(manifest.id, digest)).bytes.toString(), svg);
    writeFileSync(icon, svg.replace('blue', 'red'));
    assert.equal((await host.icon(manifest.id, digest)).bytes.toString(), svg);
    // The installed copy is checked when a Host loads it; requests serve the bytes checked then.
    writeFileSync(path.join(registeredCopy(path.join(root, "state.json"), manifest.id), "icon.svg"), svg.replace('blue', 'red'));
    assert.equal((await host.icon(manifest.id, digest)).bytes.toString(), svg);
    await host.close(); host = new PluginHost(path.join(root, "state.json")); await host.start();
    await assert.rejects(host.icon(manifest.id, digest), /unavailable/);
    assert.equal((await host.list())[0]!.iconDigest, undefined);
    rmSync(icon); const linked = path.join(directory, "linked");
    symlinkSync(directory, linked, "junction");
    await assert.rejects(host.invoke("register", { directory }), /linked/);
    rmSync(linked);
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aFYQAAAAASUVORK5CYII=", "base64");
    writeFileSync(manifestFile, JSON.stringify({ ...manifest, icon: "icon.png" }));
    writeFileSync(path.join(directory, "icon.png"), png); await host.invoke("register", { directory });
    png.writeUInt32BE(257, 16); writeFileSync(path.join(directory, "icon.png"), png);
    await assert.rejects(host.invoke("register", { directory }), /dimensions/);
    writeFileSync(path.join(directory, "icon.png"), "not png"); await assert.rejects(host.invoke("register", { directory }), /PNG/);
  } finally { await host.close(); removeTestDirectory(root); }
});




test("registration trust survives updates and restart, but not removal", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-registration-trust-"));
  const file = path.join(root, "state.json");
  let host = new PluginHost(file, { });
  try {
    const directory = lifecycleFixture(root, "fixture.trust"), id = "fixture.trust";
    await host.invoke("register", { directory });
    const originalRegistration = (await host.list())[0]!.registrationId;
    assert.equal((await host.list())[0]!.trusted, false);
    await assert.rejects(host.invoke("enable", { id }), /trust/);
    assert.equal((await host.list())[0]!.trusted, false);
    await host.invoke("enable", { id, registrationId: (await host.list())[0]!.registrationId, trust: true });
    assert.equal((await host.list())[0]!.trusted, true);
    assert.equal((await host.list())[0]!.running, true);
    writeFileSync(path.join(directory, "update.txt"), "updated");
    assert.equal((await host.list())[0]!.trusted, true);
    await host.invoke("reload", { id });
    await host.close(); host = new PluginHost(file, { });
    await host.start();
    assert.equal((await host.list())[0]!.running, true);
    assert.equal((await host.list())[0]!.registrationId, originalRegistration);
    await host.invoke("unregister", { id });
    await host.invoke("register", { directory });
    const approval = (await host.list())[0]!;
    assert.equal(approval.trusted, false);
    await host.invoke("unregister", { id });
    await host.invoke("register", { directory });
    assert.equal((await host.list())[0]!.trusted, false);
    await assert.rejects(host.invoke("enable", { id }), /trust/);
    const replacement = (await host.list())[0]!;
    assert.notEqual(replacement.registrationId, approval.registrationId);
    assert.equal(replacement.digest, approval.digest, "identical bytes still belong to a new registration");
    const unchanged = readFileSync(file, "utf8");
    for (const action of ["trust", "enable"]) {
      await assert.rejects(host.invoke(action, { id, registrationId: approval.registrationId, ...(action === "enable" ? { trust: true } : {}) }), /registration changed/i);
      assert.equal(readFileSync(file, "utf8"), unchanged);
    }
    await assert.rejects(host.invoke("enable", { id, trust: true }), /registration changed/i);
    assert.equal((await host.list())[0]!.trusted, false);
    assert.equal((await host.list())[0]!.running, false);
    await host.invoke("trust", { id, registrationId: (await host.list())[0]!.registrationId });
    const beforeReplacement = (await host.list())[0]!;
    const other = path.join(root, "other"); mkdirSync(other);
    const replacementDirectory = lifecycleFixture(other, id);
    await host.invoke("register", { directory: replacementDirectory });
    await assert.rejects(host.invoke("enable", { id, registrationId: beforeReplacement.registrationId, trust: true }), /registration changed/i);
    assert.equal((await host.list())[0]!.trusted, false);
    const fresh = (await host.list())[0]!;
    await host.invoke("enable", { id, registrationId: fresh.registrationId, trust: true });
    assert.equal((await host.list())[0]!.running, true);
  } finally { await host.close(); rmSync(root, { recursive: true, force: true }); }
});



// Supply/trust policy is exercised here; HTTP browser coverage owns the confirmation UI.








test("a screenless plugin validates, lists its named icon and serves its health check without a screen bundle", async t => {
  const root = testDirectory(t, "litzio-operations-");
  const host = new PluginHost(path.join(root, "state.json"), {});
  const directory = path.join(root, "plugin"), id = "fixture.operations";
  mkdirSync(directory);
  writeFileSync(path.join(directory, "litzio-plugin.json"), JSON.stringify({
    id, name: "Operations", icon: "Wrench", entry: "host.mjs", operations: [{ id: "check" }], healthCheck: "check",
  }));
  writeFileSync(path.join(directory, "host.mjs"), `export function activate() {
    return {operations:{check:()=>({ok:true,message:"Ready"})},status:()=>({available:true,message:"Ready"}),dispose(){}};
  }`);
  try {
    assert.equal((await host.invoke("validate", { directory }) as { valid: boolean }).valid, true);
    assert.deepEqual((await host.invoke("bundle", { directory }) as { files: unknown[] }).files, []);
    const source = path.join(root, "source");
    mkdirSync(source);
    const published = await host.invoke("publish", { input: directory, to: source }) as { receipt: { outcome: string } };
    assert.equal(published.receipt.outcome, "success", JSON.stringify(published));
    await host.invoke("source-add", { source });
    const shown = await host.invoke("source-show", { source }) as { plugins: { icon?: string }[] };
    assert.equal(shown.plugins[0]?.icon, "Wrench");
    await host.invoke("register", { directory });
    const [listed] = await host.list();
    assert.deepEqual([listed?.trusted, listed?.iconName], [false, "Wrench"]);
    await host.invoke("unregister", { id });
    await host.invoke("install", { directory });
    assert.deepEqual(host.viewScreens(), []);
    const reload = await host.invoke("reload", { id }) as { receipt: { outcome: string } };
    assert.equal(reload.receipt.outcome, "success");
    const reply = await host.invokeAssistantOperation(id + ".check", {});
    assert.deepEqual("result" in reply && reply.result, { ok: true, message: "Ready" });
  } finally {
    await host.close();
  }
});

test("screen code is active-only, reloads local JSX, reports compiler failures and accepts arbitrary JSON", async t => {
  const root = testDirectory(t, "litzio-screen-code-");
  const host = new PluginHost(path.join(root, "state.json"), { });
  try {
    const { scaffoldPlugin } = await import("../server/plugins/plugin-authoring.ts");
    const directory = path.join(root, "plugin"); scaffoldPlugin(directory, "fixture.screen", undefined, undefined, "chart");
    const otherDrive = process.platform === "win32" ? ["C:", "D:"].map(drive => drive + path.sep).find(drive => drive.toLowerCase() !== path.parse(root).root.toLowerCase() && existsSync(drive)) : undefined;
    if (otherDrive) {
      const { compileScreen } = await import("../server/plugins/screen-code.ts");
      const outside = testDirectory(t, "litzio-screen-boundary-", otherDrive);
      const external = path.join(outside, "outside.jsx");
      writeFileSync(external, 'export default function Screen(){return "outside-drive-marker"}');
      assert.throws(() => compileScreen(directory, external), /inside plugin folder/);
      writeFileSync(path.join(directory, "screen.jsx"), `export {default} from ${JSON.stringify(external.replaceAll("\\", "/"))};`);
      assert.throws(() => compileScreen(directory, "screen.jsx"), /local plugin files/);
    }

    writeFileSync(path.join(directory, "part.jsx"), 'export const label = "First";');
    writeFileSync(path.join(directory, "screen.jsx"), 'import {label} from "./part.jsx"; export default function Screen(){return <div>{label}</div>}');
    const manifestPath = path.join(directory, "litzio-plugin.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    manifest.fileActions = [{ id: "first", label: "First action", extensions: [".pdf"] }];
    writeFileSync(manifestPath, JSON.stringify(manifest));
    await host.start(); await host.invoke("register", { directory });
    assert.deepEqual(host.viewScreens(), []);
    await host.invoke("trust", { id: "fixture.screen", registrationId: (await host.list())[0]!.registrationId });
    await host.invoke("enable", { id: "fixture.screen" });
    const first = host.viewScreens()[0]!; assert.match(first.code!, /First/);
    await t.test("screen checks share the window lease, bind replies and expire without a second delivery", async () => {
      let now = 0;
      const windows = createWindowRequests(() => now);
      const a = "1-2-3-4", b = "1-2-3-5";
      const scope = { access: LOCAL_FILE_ACCESS, plugins: host, windows, submissionWindow: (id: string) => id === "owner" ? a : undefined };
      const check = (submissionId?: string) => executeViewOperation({ action: "check-screen", plugin: first.plugin, submissionId }, scope);
      const failureCode = async (response: ReturnType<typeof check>) => {
        const result = await response;
        assert.ok("code" in result);
        return result.code;
      };
      assert.equal(await failureCode(check()), "no_window");
      windows.poll(a, true);
      now++;
      windows.pollScreen(b, true);
      assert.equal(windows.select("file", undefined, scope.submissionWindow)?.visibleAt, 0);
      assert.equal(await failureCode(check("unknown")), "no_window");
      const allowed = testDirectory(t, "litzio-check-screen-");
      const file = path.join(allowed, "input.csv");
      writeFileSync(file, "value\n1");
      const link = path.join(allowed, "link");
      symlinkSync(directory, link, process.platform === "win32" ? "junction" : "dir");
      const restricted = { ...scope, access: new RootAccess([allowed]) };
      const checkFile = (file: string) => executeViewOperation({ action: "check-screen", plugin: first.plugin, file }, restricted);
      for (const denied of [manifestPath, path.join(link, "litzio-plugin.json"), "input.csv"]) {
        const refused = checkFile(denied);
        assert.equal(windows.pollScreen(b, true), undefined);
        assert.equal(await failureCode(refused), "invalid_request");
      }
      const terminal = checkFile(file);
      assert.equal(await failureCode(check()), "window_busy");
      assert.equal(windows.pollScreen(a, true), undefined);
      assert.equal(windows.pollScreen(b, false), undefined);
      const request = windows.pollScreen(b, true)!;
      assert.equal(windows.pollScreen(b, true), undefined);
      assert.equal(request.revision, first.codeRevision);
      assert.equal(request.file, file);
      assert.equal(request.capture, undefined);
      const answer = { windowId: b, id: request.id, revision: first.codeRevision, reply: { settled: true, errors: [] } };
      assert.equal(windows.respond({ ...answer, windowId: a }), false);
      assert.equal(windows.respond({ ...answer, id: "unknown" }), false);
      assert.equal(windows.respond({ ...answer, revision: "old" }), false);
      assert.equal(windows.respond(answer), true);
      assert.equal(windows.respond(answer), false);
      assert.equal((await terminal).receipt.outcome, "success");
      const captured = executeViewOperation({ action: "check-screen", plugin: first.plugin, submissionId: "owner", capture: true }, scope);
      const withImage = windows.pollScreen(a, true)!;
      assert.equal(withImage.capture, true);
      const errors = [{ kind: "render", message: "Cannot render" }];
      assert.equal(windows.respond({ ...answer, windowId: a, id: withImage.id, reply: {
        settled: false, errors, capture: { png: "A".repeat(SCREEN_CAPTURE_BASE64_LIMIT + 1) },
      } }), true);
      const result = await captured;
      assert.ok("capture" in result && result.capture && "unavailable" in result.capture);
      assert.equal(result.capture.unavailable, "too_large");
      assert.equal(result.receipt.outcome, "success");
      assert.deepEqual(result.errors, errors);
      assert.equal(result.settled, false);
      now++;
      windows.pollScreen(b, true);
      const assistant = check("owner");
      const owned = windows.pollScreen(a, true)!;
      now += 25_000;
      assert.equal(windows.respond({ ...answer, windowId: a, id: owned.id }), false);
      assert.equal(await failureCode(assistant), "window_timeout");
      now += 90_000;
      assert.equal(await failureCode(check()), "no_window");
    });
    assert.deepEqual(host.viewScreens().map(screen => screen.id), ["main"]);
    assert.equal(host.viewScreens(false)[0]!.code, undefined); assert.equal(host.viewScreens(false)[0]!.codeRevision, first.codeRevision);
    assert.equal(host.viewScreens(false)[0]!.fileActions[0]!.id, "first");
    assert.deepEqual((await host.invoke("screen-invoke", {plugin:"fixture.screen",operation:"fixture.screen.measurements",input:{}}) as any).result, [10,18,12,24]);
    writeFileSync(manifestPath, JSON.stringify({ ...manifest, screens: [{ id: "collision", title: "Collision", entry: "screen.js" }] }));
    const collision = await host.invoke("validate", { directory }) as { valid: boolean; errors: { message: string }[] };
    assert.equal(collision.valid, false);
    assert.match(collision.errors[0]!.message, /distinct bundle paths/);
    writeFileSync(path.join(directory, "part.jsx"), 'export const label = "Second";');
    manifest.screens = [{ id: "detail", title: "Detail", icon: "Table", entry: "detail.jsx" }];
    writeFileSync(path.join(directory, "detail.jsx"), 'export default function Detail(){return "Additional detail"}');
    manifest.fileActions = [{ id: "second", label: "Second action", extensions: [".pdf"] }];
    writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.equal(host.viewScreens(false)[0]!.fileActions[0]!.id, "first");
    const bundle = await host.invoke("bundle", { directory }) as { receipt: { outcome: string } };
    assert.equal(bundle.receipt.outcome, "success");
    assert.ok(existsSync(path.join(directory, "detail.bundle.js")));
    await host.invoke("reload", { id: "fixture.screen" });
    assert.match(host.viewScreens()[0]!.code!, /Second/); assert.notEqual(host.viewScreens()[0]!.codeRevision, first.codeRevision);
    assert.equal(host.viewScreens(false)[0]!.fileActions[0]!.id, "second");
    const [main, detail] = host.viewScreens(false);
    assert.deepEqual([main?.id, main?.primary, detail?.id, detail?.primary], ["main", true, "detail", false]);
    assert.equal(detail?.code, undefined);
    assert.equal(detail?.codeRevision, main?.codeRevision);
    assert.match(host.viewScreens()[1]!.code!, /Additional detail/);
    await host.invoke("disable", { id: "fixture.screen" }); assert.deepEqual(host.viewScreens(), []);
    const disabled = await executeViewOperation({ action: "check-screen", plugin: first.plugin, file: manifestPath },
      { access: LOCAL_FILE_ACCESS, plugins: host });
    assert.ok("code" in disabled && disabled.code === "screen_unavailable");
    fs.unlinkSync(path.join(directory, "screen.bundle.js"));
    writeFileSync(path.join(directory, "screen.jsx"), 'export default function Screen(){return <div>}');
    const validation: any = await host.invoke("validate", { directory });
    assert.equal(validation.valid, false); assert.equal(validation.errors[0].file, "screen.jsx"); assert.ok(validation.errors[0].line);
    await assert.rejects(host.invoke("reload", { id: "fixture.screen" }), /screen.jsx/);
    assert.deepEqual(host.viewScreens(), []); assert.equal((await host.list())[0]!.enabled, false);
  } finally { await host.close(); }
});


test("bundling refuses a screen output that would overwrite the Host entry before writing any files", async t => {
  const directory = testDirectory(t, "litzio-bundle-collision-");
  const host = new PluginHost(path.join(directory, "state.json"), {});
  const hostEntry = path.join(directory, "index.bundle.js");
  const source = Buffer.from('export function activate(){return {operations:{},status:()=>({available:true,message:"Ready"}),dispose(){}}}');
  writeFileSync(hostEntry, source);
  writeFileSync(path.join(directory, "index.jsx"), 'export default function Wave(){return "wave"}');
  writeCodePluginManifest(directory, { id: "fixture.collision", name: "Collision", entry: "index.bundle.js", screen: "screen.jsx",
    screens: [{ id: "wave", title: "Wave", entry: "index.jsx" }] });
  try {
    const result = await host.invoke("bundle", { directory }) as { receipt: { outcome: string }; code: string; message: string };
    assert.deepEqual(readFileSync(hostEntry), source);
    assert.equal(existsSync(path.join(directory, "screen.bundle.js")), false);
    assert.equal(result.receipt.outcome, "failure");
    assert.equal(result.code, "screen_bundle_collision");
    assert.match(result.message, /Host entry/);
  } finally { await host.close(); }
});

test("screen dependency bundle stays offline, resolves production CSS text and shares the app React instance", async t => {
  const { bundleScreens, compileScreen } = await import("../server/plugins/screen-code.ts");
  const React = await import("react"); const { renderToString } = await import("react-dom/server");
  const root = testDirectory(t, "litzio-screen-bundle-");
  writeCodePluginManifest(root,{contributes:{screens:[{entry:"screen.jsx"}]}});
  const library = path.join(root, "node_modules", "fixture-chart"); mkdirSync(path.join(library, "dist", "prod"), {recursive:true});
  writeFileSync(path.join(library, "package.json"), JSON.stringify({
    name: "fixture-chart",
    type: "module",
    exports: {
      ".": { module: "./index.js", default: "./cjs-fallback.js" },
      "./index.css": { development: "./dist/dev/index.css", production: "./dist/prod/index.css" },
    },
  }));
  writeFileSync(path.join(library, "index.js"), 'import React from "react"; export function Chart(){const [x]=React.useState(24);return React.createElement("output",null,x)}');
  writeFileSync(path.join(library, "cjs-fallback.js"), 'module.exports = { Chart(){ return "cjs-fallback"; } };');
  writeFileSync(path.join(library, "dist", "prod", "index.css"), ".fixture-chart{color:teal}");
  writeFileSync(path.join(root,"screen.jsx"),'import {Chart} from "fixture-chart"; import styles from "fixture-chart/index.css"; export default function Screen(){return <><style>{styles}</style><Chart/></>}');
  assert.throws(()=>compileScreen(root,"screen.jsx"), /npm packages/);
  assert.equal(Object.hasOwn(process.env, "ESBUILD_MAX_BUFFER"), false);
  const result = bundleScreens(root); assert.ok(result.files[0]!.bytes > 0);
  assert.equal(Object.hasOwn(process.env, "ESBUILD_MAX_BUFFER"), false);
  const bundled = readFileSync(path.join(root, "screen.bundle.js"), "utf8");
  assert.doesNotMatch(bundled, /sourceMappingURL/);
  fs.renameSync(path.join(root,"node_modules"),path.join(root,"authoring-dependencies"));
  const code=compileScreen(root,"screen.jsx");
  assert.equal(Object.hasOwn(process.env, "ESBUILD_MAX_BUFFER"), false);
  assert.doesNotMatch(code, /sourceMappingURL/);
  const module=await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
  assert.equal(renderToString(React.createElement(module.default(React))),"<style>.fixture-chart{color:teal}</style><output>24</output>");
});

test("large screen bundles over 16 MiB compile, validate and install minified and report size limits clearly", async t => {
  const { spawnSync } = await import("node:child_process");
  const { compileScreen } = await import("../server/plugins/screen-code.ts");
  const root = testDirectory(t, "litzio-large-screen-");
  const pluginDir = path.join(root, "plugin");
  const library = path.join(pluginDir, "node_modules", "fixture-large");
  mkdirSync(library, { recursive: true });
  writeFileSync(path.join(pluginDir, "litzio-plugin.json"), JSON.stringify({
    id: "fixture.large-screen",
    name: "Large screen",
    version: "0.1.0",
    entry: "host.mjs",
    screen: "screen.jsx",
  }));
  writeFileSync(path.join(pluginDir, "host.mjs"), 'export function activate(){return {status:()=>({available:true,message:"Ready"}),operations:{},dispose(){}}}');
  writeFileSync(path.join(pluginDir, "package.json"), JSON.stringify({ name: "fixture-large-screen", private: true, dependencies: { "fixture-large": "1.0.0" } }));
  writeFileSync(path.join(library, "package.json"), JSON.stringify({ name: "fixture-large", type: "module", main: "index.js" }));
  // 17 MiB of reachable payload plus ~2 MiB of comments/whitespace so unminified output exceeds 16 MiB
  // and even the minified bundle stays above esbuild's 16 MiB sync stdout buffer.
  const block = "x".repeat(64 * 1024);
  const comment = "  /* " + "c".repeat(4000) + " */\n";
  const parts = Array.from({ length: 272 }, (_, i) => `${comment}const chunkWithVerboseIdentifier_${i} = ${JSON.stringify(block + i)};\n`);
  const source = parts.join("") + `export const total = [${parts.map((_, i) => `chunkWithVerboseIdentifier_${i}`).join(",")}].reduce((n, s) => n + s.length, 0);\n`;
  writeFileSync(path.join(library, "index.js"), source);
  writeFileSync(path.join(pluginDir, "screen.jsx"), 'import {total} from "fixture-large"; export default function Screen(){return <div>{total}</div>}');

  // Exercise the packaged esbuild sync path (ESBUILD_WORKER_THREADS=0) where write:false threw ENOBUFS at 16 MiB,
  // and verify ENOBUFS is translated to a size/buffer diagnostic when the compiler buffer is exceeded.
  const screenCodeUrl = new URL("../server/plugins/screen-code.ts", import.meta.url).href;
  const syncCheck = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import { readFileSync } from "node:fs";
    import path from "node:path";
    const { bundleScreens, compileScreen } = await import(${JSON.stringify(screenCodeUrl)});
    const dir = ${JSON.stringify(pluginDir)};
    const bundled = bundleScreens(dir);
    assert.ok(bundled.files[0].bytes > 16 * 1024 * 1024, "expected >16 MiB bundle to prove buffer bypass");
    const text = readFileSync(path.join(dir, "screen.bundle.js"), "utf8");
    assert.ok(Buffer.byteLength(text) < ${Buffer.byteLength(source)}, "expected minification to shrink output");
    assert.doesNotMatch(text, /sourceMappingURL/);
    const compiled = compileScreen(dir, "screen.jsx");
    assert.ok(Buffer.byteLength(compiled) > 16 * 1024 * 1024);
    assert.doesNotMatch(compiled, /sourceMappingURL/);
    assert.equal(Object.hasOwn(process.env, "ESBUILD_MAX_BUFFER"), false);
    process.env.ESBUILD_MAX_BUFFER = "64";
    assert.throws(
      () => compileScreen(dir, "screen.jsx"),
      error => error instanceof Error && error.name === "ScreenCompileError" && /Compiled screen output exceeded.*compiler buffer limit/.test(error.message) && !/input |ENOBUFS|esbuild\\.exe/i.test(error.message),
    );
    assert.equal(process.env.ESBUILD_MAX_BUFFER, "64");
  `], { encoding: "utf8", windowsHide: true, env: { ...process.env, ESBUILD_WORKER_THREADS: "0" } });
  assert.equal(syncCheck.status, 0, syncCheck.stderr || syncCheck.stdout);

  // Verify size-cap diagnostics name the compiled file, actual size, and limit.
  assert.throws(
    () => compileScreen(pluginDir, "screen.jsx", false, 1024 * 1024),
    error => error instanceof Error && error.name === "ScreenCompileError" && /screen\.bundle\.js/.test(error.message) && /1\.0 MiB/.test(error.message) && !/ENOBUFS/.test(error.message),
  );

  // Verify Host validate (including pre-bundled without node_modules) and install succeed end-to-end.
  const host = new PluginHost(path.join(root, "state.json"), {});
  try {
    await host.start();
    const validated: any = await host.invoke("validate", { directory: pluginDir });
    assert.equal(validated.valid, true, JSON.stringify(validated));
    const installed: any = await host.invoke("install", { directory: pluginDir });
    assert.equal(installed.receipt.outcome, "success", JSON.stringify(installed));
    assert.ok(host.viewScreens()[0]!.code!.length > 16 * 1024 * 1024);

    // Pre-bundled distribution without node_modules must also validate cleanly.
    const prebundled = path.join(root, "prebundled");
    mkdirSync(prebundled, { recursive: true });
    for (const name of ["litzio-plugin.json", "host.mjs", "screen.jsx", "screen.bundle.js"]) {
      fs.copyFileSync(path.join(pluginDir, name), path.join(prebundled, name));
    }
    const preValidated: any = await host.invoke("validate", { directory: prebundled });
    assert.equal(preValidated.valid, true, JSON.stringify(preValidated));
  } finally {
    await host.close();
  }
});


test("install uses the authoring ID, preserves the active copy on failure and refuses private CLI calls", async t => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-install-"));
  const state = path.join(root, "state-$&.json");
  const logs: string[] = [];
  const options = { authoringDirectory: path.join(root, "plugins"), log: (line: string) => logs.push(line) };
  let host = new PluginHost(state, options);
  const scope = { folders: new RootAccess([root]), access: new RootAccess([root]), permissionMode: "opened-folders" };
  const id = "local.install";
  try {
    const created: any = await executePluginTool(host, {action:"scaffold",id,template:"chart"},()=>{},scope);
    assert.equal(created.error, undefined);
    const directory = created.result.directory;
    const entry = path.join(directory,"host.mjs");
    const manifestFile = path.join(directory,"litzio-plugin.json");
    const manifest = {...JSON.parse(readFileSync(manifestFile,"utf8")),icon:"icon.PNG",
      operations: [{ id: "snapshot", outputSchema: { type: "array" } }],
      skills: [{ id: "review", directory: "skills/review" }] };
    const skillSource = path.join(directory, "skills", "review");
    mkdirSync(skillSource, { recursive: true });
    const skillFile = path.join(skillSource, "SKILL.md");
    const activeSkill = path.join(root, "assistant", ".agents", "skills", "litzio-plugin-local--install---review", "SKILL.md");
    const skill = (text: string, folder = "{{pluginDirectory}}") =>
      `---\nname: Review\ndescription: Review {{pluginDirectory}}\n---\n${text}\n${folder}/bin/tool\n${folder}/data\n{{other}}\n`;
    const installedText = (text: string, folder: string) =>
      skill(text, canonicalFilePath(folder)).replace("name: Review", "name: litzio-plugin-local--install---review");
    writeFileSync(skillFile, skill("Original procedure"));
    writeFileSync(manifestFile,JSON.stringify({...manifest,icon:"icon.webp"}));
    writeFileSync(path.join(directory,"icon.webp"),Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA","base64"));
    for (const action of ["validate","install"]) {
      assert.equal((await host.invoke(action,{directory}) as any).receipt.outcome,"failure");
    }
    assert.equal(logs.length, 1);
    assert.match(logs[0]!, /^plugin install failed plugin=\(unknown\) source=local elapsedMs=\d+ kind=other stage=artifact: Error: Invalid icon path$/);
    writeFileSync(manifestFile,JSON.stringify(manifest));
    writeFileSync(path.join(directory,manifest.icon),Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aFYQAAAAASUVORK5CYII=","base64"));
    assert.equal(validateManifest(manifest).icon,"icon.PNG");
    writeFileSync(entry,readFileSync(entry,"utf8")
      .replace('message: "Ready"','message: String(process.pid)')
      .replace("measurements: ()", "snapshot: () => [10, 18, 12, 24], measurements: ()"));
    assert.equal((await host.invoke("validate",{directory}) as any).valid,true);
    mkdirSync(path.join(directory, ".git"));
    writeFileSync(path.join(directory, ".git", "config"), "Not part of the artifact");
    writeFileSync(path.join(directory, "screen.bundle.js"), "// stale local bundle");
    const installed: any = await executePluginTool(host,{action:"install",id},()=>{},scope);
    assert.equal(installed.error, undefined, JSON.stringify(installed));
    assert.match(logs.at(-1)!, /^plugin install ok plugin=local\.install source=local elapsedMs=\d+$/);
    assert.equal((await host.list())[0]!.running, true);
    assert.equal((await host.list())[0]!.version, "0.1.0");
    const originalCopy = registeredCopy(state, id);
    assert.equal(readFileSync(activeSkill, "utf8"), installedText("Original procedure", originalCopy));
    const expectedSkills = [{ id: "review", name: path.basename(path.dirname(activeSkill)), displayName: `${manifest.name} · Review` }];
    assert.deepEqual(installed.result.plugins[0].installedSkills, expectedSkills);
    const listed: any = await executePluginTool(host, { action: "list" }, () => {}, scope);
    assert.deepEqual(listed.result.plugins[0].installedSkills, expectedSkills);
    assert.equal(existsSync(path.join(originalCopy, ".git")), false);
    assert.equal(readFileSync(path.join(directory, "screen.bundle.js"), "utf8"), "// stale local bundle");
    const saved = JSON.parse(readFileSync(state, "utf8"))[id];
    assert.equal(saved.sourceDirectory, canonicalFilePath(directory));
    assert.equal(saved.sourceDigest, artifactDigest(directory, file => path.basename(file) !== ".git"));
    assert.equal(saved.digest, artifactDigest(originalCopy));
    assert.notEqual(saved.digest, saved.sourceDigest);
    assert.equal((await host.icon(id,(await host.list())[0]!.digest!)).mime,"image/png");
    const first = host.viewScreens()[0]!.codeRevision;
    await assert.rejects(host.invokeOperation(`${id}.measurements`,{}), /unavailable/);
    await assert.rejects(host.invokeAssistantOperation(`${id}.measurements`,{}));
    assert.deepEqual((await host.invoke("screen-invoke",{plugin:id,operation:`${id}.measurements`,input:{}}) as any).result,[10,18,12,24]);
    await assert.rejects(host.invoke("screen-invoke",{plugin:"other",operation:`${id}.measurements`,input:{}}));
    writeFileSync(entry,readFileSync(entry,"utf8").replaceAll("10, 18, 12, 24","20, 30"));
    assert.deepEqual((await host.invoke("screen-invoke",{plugin:id,operation:`${id}.measurements`,input:{}}) as any).result,[10,18,12,24]);
    const read = async () => {
      const result = await host.invokeOperation(`${id}.snapshot`, {});
      assert.equal(result.receipt.outcome, "success");
      return result.result;
    };
    assert.deepEqual(await read(), [10, 18, 12, 24]);
    writeFileSync(manifestFile,JSON.stringify({...manifest,icon:"icon.SVG"}));
    writeFileSync(path.join(directory,"icon.SVG"),'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>');
    assert.equal((await host.invoke("validate",{directory}) as any).valid,true);
    assert.equal((await host.invoke("reload",{id}) as any).receipt.outcome,"success");
    assert.deepEqual(await read(), [20, 30]);
    assert.equal(existsSync(originalCopy), false);
    const reloadedCopy = registeredCopy(state, id);
    assert.notEqual(reloadedCopy, originalCopy);
    const reloadedText = installedText("Original procedure", reloadedCopy);
    assert.equal(readFileSync(activeSkill, "utf8"), reloadedText);
    assert.equal((await host.icon(id,(await host.list())[0]!.digest!)).mime,"image/svg+xml");
    assert.notEqual(host.viewScreens()[0]!.codeRevision,first);
    assert.deepEqual((await host.invoke("screen-invoke",{plugin:id,operation:`${id}.measurements`,input:{}}) as any).result,[20,30]);
    await host.invoke("scaffold",{id:"local.other",template:"screen"});
    assert.equal((await host.invoke("install",{id:"local.other"}) as any).receipt.outcome,"success");
    const workingSource = readFileSync(entry,"utf8");
    const beforeInstall = await host.list();
    const beforeScreens = host.viewScreens();
    const beforeState = readFileSync(state,"utf8");
    writeFileSync(entry,workingSource.replace("export function activate(context) {", "export function activate(context) { throw new Error('Activation failed');"));
    assert.equal((await host.invoke("validate",{directory}) as any).valid,true);
    const activationFailed: any = await host.invoke("install",{id});
    assert.equal(activationFailed.receipt.outcome,"failure");
    assert.deepEqual((await host.list()).map(item=>[item.id,item.enabled,item.running,item.registrationId,item.status?.message]),beforeInstall.map(item=>[item.id,item.enabled,item.running,item.registrationId,item.status?.message]));
    assert.deepEqual(host.viewScreens(),beforeScreens);
    assert.equal(readFileSync(state,"utf8"),beforeState);
    assert.deepEqual(await read(), [20, 30]);
    writeFileSync(entry,workingSource.replaceAll("20, 30","40, 50"));
    writeFileSync(skillFile, skill("New procedure"));
    const copy = fs.cpSync;
    const failSkillCopy = t.mock.method(fs, "cpSync", ((from, to, options) => {
      if (String(to).includes(".litzio-plugin-skills-")) throw new Error("Fixture skill staging failed");
      return copy(from, to, options);
    }) as typeof fs.cpSync);
    syncBuiltinESMExports();
    try { assert.equal((await host.invoke("install", { id }) as any).receipt.outcome, "failure"); }
    finally { failSkillCopy.mock.restore(); syncBuiltinESMExports(); }
    assert.deepEqual(await read(), [20, 30]);
    assert.equal(readFileSync(activeSkill, "utf8"), reloadedText);
    assert.equal(readFileSync(state, "utf8"), beforeState);
    const rename = fs.renameSync;
    const failSave = t.mock.method(fs, "renameSync", ((from, to) => {
      if (to === state) throw new Error("Fixture registration save failed");
      return rename(from, to);
    }) as typeof fs.renameSync);
    syncBuiltinESMExports();
    try { assert.equal((await host.invoke("install", { id }) as any).receipt.outcome, "failure"); }
    finally { failSave.mock.restore(); syncBuiltinESMExports(); }
    assert.deepEqual(await read(), [20, 30]);
    assert.equal(readFileSync(activeSkill, "utf8"), reloadedText);
    assert.equal(readFileSync(state, "utf8"), beforeState);
    assert.equal((await executePluginTool(host,{action:"install",id},()=>{},scope)).activity.outcome,"success");
    assert.equal(readFileSync(activeSkill, "utf8"), installedText("New procedure", registeredCopy(state, id)));
    assert.deepEqual((await host.invoke("screen-invoke",{plugin:id,operation:`${id}.measurements`,input:{}}) as any).result,[40,50]);
    assert.notEqual(host.viewScreens().find(screen=>screen.plugin===id)!.codeRevision,beforeScreens.find(screen=>screen.plugin===id)!.codeRevision);
    assert.deepEqual(host.viewScreens().find(screen=>screen.plugin==="local.other"),beforeScreens.find(screen=>screen.plugin==="local.other"));
    writeFileSync(path.join(directory,"screen.jsx"),"export default function Screen(){return <div>}");
    const failed: any = await host.invoke("install",{id});
    assert.equal(failed.receipt.outcome,"failure");assert.equal(failed.errors[0].file,"screen.jsx");assert.ok(failed.errors[0].line);
    await assert.rejects(host.invoke("reload", { id }), /screen.jsx/);
    assert.deepEqual(await read(), [40, 50]);
    const installedCopy = registeredCopy(state, id);
    const storage = path.dirname(installedCopy);
    assert.deepEqual(new Set(fs.readdirSync(storage)), new Set([path.basename(installedCopy), path.basename(registeredCopy(state, "local.other"))]));
    const orphan = path.join(storage, randomUUID());
    mkdirSync(orphan);
    writeFileSync(path.join(orphan, "incomplete"), "Interrupted install");
    await host.close();
    host = new PluginHost(state, options);
    await host.start();
    assert.equal(existsSync(orphan), false);
    assert.deepEqual(await read(), [40, 50]);
    assert.match(readFileSync(activeSkill, "utf8"), /New procedure/);
    const refused = await executePluginTool(host,{action:"install",id},()=>{},{...scope,permissionMode:"read-only"});
    assert.equal(refused.errorKind,"forbidden");
    await host.invoke("unregister", { id });
    assert.equal(existsSync(installedCopy), false);
    assert.equal(existsSync(entry), true);
  } finally {await host.close(); rmSync(root, { recursive: true, force: true });}
});


test("bundled npm cache publishes complete archives, reuses them and retries interruption", async t => {
  const { c } = await import("tar");
  const { prepareScreenNpm } = await import("../server/plugins/screen-npm.ts");
  const root = testDirectory(t, "litzio-npm-cache-");
  const source = path.join(root,"source"), cache = path.join(root,"cache"), archive = path.join(root,"npm.tar.gz");
  mkdirSync(path.join(source,"bin"),{recursive:true});
  const entry = path.join(source,"bin/npm-cli.js");
  writeFileSync(entry,"version one");
  await c({cwd:source,file:archive,gzip:true},["."]);
  const ready = await Promise.all([prepareScreenNpm(archive,cache),prepareScreenNpm(archive,cache)]);
  assert.equal(ready[0].entry,ready[1].entry);
  assert.equal(ready.filter(result=>result.extracted).length,1);
  assert.equal(readFileSync(ready[0].entry,"utf8"),"version one");
  assert.equal((await prepareScreenNpm(archive,cache)).extracted,false);
  assert.equal(fs.readdirSync(cache).filter(name=>name.startsWith(".npm-")).length,0);
  // An abandoned staging directory is never mistaken for a completed version.
  mkdirSync(path.join(cache,".npm-interrupted","bin"),{recursive:true});
  writeFileSync(path.join(cache,".npm-interrupted","bin/npm-cli.js"),"partial");
  const bytes = readFileSync(archive);
  writeFileSync(archive,bytes.subarray(0,Math.floor(bytes.length/2)));
  await assert.rejects(prepareScreenNpm(archive,cache));
  assert.equal(readFileSync(ready[0].entry,"utf8"),"version one");
  writeFileSync(entry,"version two");
  await c({cwd:source,file:archive,gzip:true},["."]);
  const updated=await prepareScreenNpm(archive,cache);
  assert.notEqual(updated.entry,ready[0].entry);
  assert.equal(updated.extracted,true);
  assert.equal(readFileSync(updated.entry,"utf8"),"version two");
});

test("scaffolded Node plugins use the Host CLI and fail clearly without a launcher", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-cli-"));
  const host = new PluginHost(path.join(root, "state.json"), {authoringDirectory:path.join(root,"plugins")});
  const absent = new PluginHost(path.join(root, "absent.json"), {cli:null});
  try {
    assert.deepEqual(availableHostCli(), hostCli());
    assert.equal(availableHostCli({packaged:true}), undefined);
    assert.equal(availableHostCli({checkoutRoot:path.join(root,"missing")}), undefined);
    await host.invoke("scaffold", {id:"fixture.cli"});
    const directory = path.join(root,"plugins/fixture.cli");
    const file = path.join(directory,"litzio-plugin.json");
    const manifest = JSON.parse(readFileSync(file,"utf8")); manifest.operations=[PLUGIN_CLI_OPERATION];
    writeFileSync(file,JSON.stringify(manifest));writeFileSync(path.join(directory,"host.mjs"),PLUGIN_CLI_SOURCE);
    const installed: any = await host.invoke("install",{directory});
    assert.equal(installed.receipt.outcome, "success", JSON.stringify(installed));
    assert.equal((await host.list())[0]!.running, true);
    await verifyPluginCli(async args => {
      const reply = await host.invokeOperation("fixture.cli.run",{args});
      assert.equal(reply.receipt.outcome, "success", JSON.stringify(reply));
      assert.ok("result" in reply);
      return reply.result;
    }, root);
    const installedWithoutCli: any = await absent.invoke("install",{directory});
    assert.equal(installedWithoutCli.receipt.outcome, "success", JSON.stringify(installedWithoutCli));
    assert.deepEqual((await absent.list())[0]!.status, {available:false,message:"This Host has no official CLI launcher"});
    const unavailable = await absent.invokeOperation("fixture.cli.run",{args:["--version"]});
    assert.ok("errorKind" in unavailable);
    assert.equal(unavailable.errorKind, "unavailable");
    // Registration/enable and reload also transport the same optional descriptor.
    await host.invoke("disable",{id:"fixture.cli"}); await host.invoke("enable",{id:"fixture.cli"});
    assert.equal(((await host.invokeOperation("fixture.cli.run",{args:["--version"]})).result as any).status,0);
    await host.invoke("reload",{id:"fixture.cli"});
    assert.equal((await host.list())[0]!.status!.available,true);
  } finally { await Promise.all([host.close(),absent.close()]);rmSync(root,{recursive:true,force:true}); }
});

test("screen compilation refuses the Node document SDK entry", async () => {
  const { compileScreen } = await import("../server/plugins/screen-code.ts");
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-screen-node-sdk-"));
  try {
    writeFileSync(path.join(root, "screen.jsx"), "import {readDocument} from '@litzio/plugin-sdk/node'; export default readDocument;");
    assert.throws(() => compileScreen(root, "screen.jsx", true), /Could not resolve|local plugin files|unsupported/);
  } finally { rmSync(root, {recursive:true,force:true}); }
});

test("a build default is listed as official without saving or accessing the folder", async t => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-default-catalog-"));
  const settings = path.join(root, "plugins.json");
  const folder = process.platform === "win32" ? String.raw`\\server\share\plugins` : path.join(root, "offline");
  const access = new RootAccess([root]);
  const resolve = t.mock.method(access, "resolveDirectory", async () => {
    throw Object.assign(new Error("Fixture folder is inaccessible"), { code: "EACCES" });
  });
  const hosts: PluginHost[] = [];
  t.after(async () => {
    await Promise.all(hosts.map(host => host.close()));
    rmSync(root, { recursive: true, force: true });
  });
  const start = async (defaultPluginSource?: string) => {
    const host = new PluginHost(settings, { access, defaultPluginSource });
    hosts.push(host);
    await host.start();
    return host;
  };
  const list = async (host: PluginHost) => {
    const result = await host.invoke("source-list") as any;
    assert.equal(result.receipt.outcome, "success");
    return result.sources;
  };

  const unconfigured = await start();
  assert.deepEqual(await list(unconfigured), []);
  assert.equal(existsSync(settings + ".sources"), false);
  await unconfigured.close();

  const first = await start(folder);
  const [sources, concurrent] = await Promise.all([list(first), list(first)]);
  assert.deepEqual(concurrent, sources);
  assert.equal(sources.length, 1);
  const [source] = sources;
  assert.equal(source.path, folder);
  assert.equal(source.official, true);
  assert.equal(existsSync(settings + ".sources"), false);
  assert.equal(resolve.mock.callCount(), 0, "startup and the source list use only local settings");
  const show = await first.invoke("source-show", { source: source.sourceId }) as any;
  assert.equal(show.code, "source_permission");
  assert.equal(resolve.mock.callCount(), 1);
  await first.close();

  const changedFolder = path.join(root, "new-default");
  writeFileSync(settings + ".sources", "[]\n");
  const upgraded = await start(changedFolder);
  const [changed] = await list(upgraded);
  assert.equal(changed.path, changedFolder);
  const removed = await upgraded.invoke("source-remove", { source: changed.sourceId }) as any;
  assert.equal(removed.receipt.outcome, "failure");
  assert.equal(removed.code, "source_official");
  assert.equal(readFileSync(settings + ".sources", "utf8"), "[]\n");
  await upgraded.close();
  assert.deepEqual(await list(await start()), []);

  if (process.platform === "win32") {
    resolve.mock.restore();
    const actualFolder = path.join(root, "TeamPlugins");
    mkdirSync(actualFolder);
    writeFileSync(path.join(actualFolder, "plugins.json"), '{"formatVersion":1,"name":"Team plugins","plugins":[]}');
    const spelledDifferently = await start(path.join(root, "teamplugins"));
    const [official] = await list(spelledDifferently);
    await t.test("opens by official ID using the filesystem spelling", async () => {
      const shown = await spelledDifferently.invoke("source-show", { source: official.sourceId }) as any;
      assert.equal(shown.receipt.outcome, "success", JSON.stringify(shown));
      assert.equal(shown.name, "Team plugins");
      assert.equal(shown.sourceId, official.sourceId);
    });
    await t.test("rejects adding the same folder under its actual spelling", async () => {
      const added = await spelledDifferently.invoke("source-add", { source: actualFolder }) as any;
      assert.equal(added.code, "source_official");
      assert.deepEqual(await list(spelledDifferently), [official]);
      assert.equal(readFileSync(settings + ".sources", "utf8"), "[]\n");
    });
  }
});

test("an official web source hides a saved copy of its normalized address without changing the file", async t => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-web-default-"));
  const settings = path.join(root, "plugins.json");
  const url = "https://example.invalid/plugins";
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Fixture web source is inaccessible");
  });
  const host = new PluginHost(settings, { defaultPluginSource: url });
  t.after(async () => {
    await host.close();
    removeTestDirectory(root);
  });
  await host.start();
  const result = await host.invoke("source-list") as any;
  assert.equal(result.receipt.outcome, "success");
  const [official] = result.sources;
  assert.equal(official.path, url + "/");
  assert.equal(official.official, true);
  assert.equal(existsSync(settings + ".sources"), false);
  const { official: _, ...saved } = official;
  const contents = JSON.stringify([{ ...saved, name: "Saved name" }]);
  writeFileSync(settings + ".sources", contents);
  assert.deepEqual((await host.invoke("source-list") as any).sources, [official]);
  assert.equal((await host.invoke("source-add", { source: url }) as any).code, "source_official");
  assert.equal((await host.invoke("source-remove", { source: url }) as any).code, "source_official");
  assert.equal(readFileSync(settings + ".sources", "utf8"), contents);
  assert.equal(fetch.mock.callCount(), 0);

  const teamFolder = path.join(root, "team");
  mkdirSync(teamFolder);
  writeFileSync(path.join(teamFolder, "plugins.json"), '{"formatVersion":1,"name":"Team source","plugins":[]}');
  const added = await host.invoke("source-add", { source: teamFolder }) as any;
  assert.equal(added.receipt.outcome, "success", JSON.stringify(added));
  await t.test("add writes only the user-managed source", () => {
    assert.deepEqual(JSON.parse(readFileSync(settings + ".sources", "utf8")), [added.source]);
  });
  await t.test("remove also omits a saved copy of the official address", async () => {
    writeFileSync(settings + ".sources", JSON.stringify([saved, added.source]));
    const removed = await host.invoke("source-remove", { source: added.source.sourceId }) as any;
    assert.equal(removed.receipt.outcome, "success", JSON.stringify(removed));
    assert.deepEqual(JSON.parse(readFileSync(settings + ".sources", "utf8")), []);
    assert.deepEqual((await host.invoke("source-list") as any).sources, [official]);
  });
});

test("creating a folder source as the first request keeps the configured default", async t => {
  const root = testDirectory(t, "litzio-create-with-default-");
  const settings = path.join(root, "plugins.json");
  const defaultPluginSource = path.join(root, "offline");
  const source = path.join(root, "new-source");
  mkdirSync(source);
  const host = new PluginHost(settings, { defaultPluginSource });
  try {
    assert.equal(existsSync(settings + ".sources"), false);
    const created = await host.invoke("source-create", { source, name: "Team source" }) as any;
    assert.equal(created.receipt.outcome, "success", JSON.stringify(created));
    const listed = await host.invoke("source-list") as any;
    assert.deepEqual(listed.sources.map((entry: { path: string }) => entry.path), [defaultPluginSource, canonicalFilePath(source)]);
    assert.deepEqual(JSON.parse(readFileSync(settings + ".sources", "utf8")), [created.source]);
    const catalog = await host.invoke("source-show", { source: created.source.sourceId }) as any;
    assert.equal(catalog.name, "Team source");
    assert.deepEqual(catalog.plugins, []);
  } finally { await host.close(); }
});

test("introduction diagnostics identify the field without blocking installation or execution", async t => {
  const root = testDirectory(t, "litzio-intro-");
  const host = new PluginHost(path.join(root, "state.json"));
  t.after(() => host.close());
  const id = "fixture.intro", directory = lifecycleFixture(root, id), to = path.join(root, "published");
  mkdirSync(to);
  const intro = path.join(directory, "litzio-intro.json");
  const write = (file: string) => writeFileSync(intro, JSON.stringify({
    formatVersion: 1, summary: "Summary", features: ["Feature"], images: [{ file, caption: "Caption" }],
  }));
  const validate = () => host.invoke("validate", { directory }) as Promise<any>;
  writeFileSync(intro, '{\n  "summary":\n}');
  assert.equal((await validate()).errors[0].line, 3);
  writeFileSync(intro, JSON.stringify({ formatVersion: 1, summary: "s".repeat(201), features: ["Feature"] }));
  assert.equal((await validate()).errors[0].path, "summary");
  const outside = path.join(root, "outside");
  mkdirSync(outside);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aFYQAAAAASUVORK5CYII=", "base64");
  writeFileSync(path.join(outside, "image.png"), png);
  symlinkSync(outside, path.join(directory, "link"), process.platform === "win32" ? "junction" : "dir");
  write("link/image.png");
  const problem = (await validate()).errors[0];
  assert.deepEqual([problem.file, problem.path, problem.code], ["litzio-intro.json", "images[0].file", "invalid_intro"]);
  assert.equal((await host.invoke("publish", { input: directory, to }) as any).code, "invalid_intro");
  fs.unlinkSync(path.join(directory, "link"));
  write("../outside/image.png");
  assert.equal((await validate()).valid, false);
  write("fake.webp");
  writeFileSync(path.join(directory, "fake.webp"), png);
  const failed = await host.invoke("publish", { input: directory, to }) as any;
  assert.match(failed.error, /litzio-intro.json images\[0\].file/);
  assert.deepEqual(fs.readdirSync(to), []);
  fs.unlinkSync(intro);
  const overview = path.join(directory, "OVERVIEW.md");
  const readme = path.join(directory, "README.md");
  const check = async (contents: string | Buffer, line: number) => {
    writeFileSync(overview, contents);
    const issue = (await validate()).errors[0];
    assert.deepEqual([issue.file, issue.line, issue.code], ["OVERVIEW.md", line, "invalid_intro"]);
  };
  await check(Buffer.from([65, 10, 255]), 2);
  fs.linkSync(path.join(outside, "image.png"), path.join(directory, "hard.png"));
  await check("![linked](hard.png)", 1);
  fs.unlinkSync(path.join(directory, "hard.png"));
  await check("a\n" + "가".repeat(88000), 2);
  for (const src of ["../outside/image.png", "%2e%2e/outside/image.png", "https://example.invalid/image.png", "file:///image.png", "fake.webp", "missing.png"]) {
    await check("---\ntitle: test\n---\n\nFirst\n![bad](" + src + ")", 6);
  }
  const blocked = await host.invoke("publish", { input: directory, to }) as any;
  assert.equal(blocked.code, "invalid_intro");
  assert.match(blocked.error, /OVERVIEW\.md .*line 6/);
  const max = 300 * 1024;
  const jpeg = Buffer.concat([Buffer.from("ffd8ffc00008000001000100ffda0002ffd9", "hex"), Buffer.alloc(max - 18)]);
  const files = Array.from({ length: 21 }, (_, i) => i + ".png");
  for (const file of files) writeFileSync(path.join(directory, file), png);
  const references = (files: string[]) => files.map(file => "![](" + file + ")").join("\n\n");
  await check(references(files), 41);
  writeFileSync(overview, references(files.slice(0, 20)));
  assert.equal((await validate()).valid, true);
  const large = ["a.jpg", "b.jpg", "c.jpg", "d.jpg"];
  for (const file of large) writeFileSync(path.join(directory, file), jpeg);
  await check(references(large), 7);
  fs.appendFileSync(path.join(directory, "a.jpg"), "x");
  await check("![](a.jpg)", 1);
  // JSON escaping and base64 together exceed the published file limit.
  await check(references(large.slice(1)) + "\n" + "\0".repeat(160000), 1);
  // A damaged overview must not block installation or mask the usable README.
  writeFileSync(readme, "![missing](unknown.png)\n![local](0.png)");
  writeFileSync(overview, "![](missing.png)");
  write("fake.webp");
  assert.equal((await host.invoke("install", { directory }) as any).receipt.outcome, "success");
  assert.equal((await host.list())[0]!.running, true);
  const installed = (await host.invoke("about", { id }) as any).about;
  assert.equal(installed.intro, null);
  assert.equal(installed.overview.source, "readme");
  assert.deepEqual(installed.overview.images.map((image: { file: string }) => image.file), ["0.png"]);

  fs.unlinkSync(intro);
  fs.renameSync(overview, path.join(directory, "overview.md"));
  const publish = async () => {
    const result = await host.invoke("publish", { input: directory, to }) as any;
    assert.equal(result.receipt.outcome, "success", JSON.stringify(result));
    return JSON.parse(readFileSync(path.join(to, id + "--" + result.entry.sha256 + ".about.json"), "utf8"));
  };
  assert.equal((await validate()).valid, true);
  assert.deepEqual((await publish()).overview, installed.overview);
  write("0.png");
  const legacy = await publish();
  assert.equal(legacy.intro.summary, "Summary");
  assert.equal(legacy.overview, undefined);
  fs.renameSync(intro, path.join(directory, "Litzio-intro.json"));
  writeFileSync(readme, "a".repeat(256 * 1024 + 1));
  assert.equal((await publish()).overview, undefined);
  writeFileSync(readme, "ignored");
  fs.renameSync(readme, path.join(directory, "readme.md"));
  assert.equal((await publish()).overview, undefined);
});

test("web sources follow file redirects and apply verified bundles through the Host", async t => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-web-catalog-"));
  const directory = path.join(root, "plugin");
  const source = path.join(root, "source");
  mkdirSync(directory);
  mkdirSync(source);
  const id = "fixture.web-catalog";
  let hold: ((response: import("node:http").ServerResponse) => void) | undefined;
  let serveAbout: typeof hold;
  const warnings: string[] = [];
  const routes: string[] = [];
  const server = createServer((request, response) => {
    const route = request.url ?? "";
    routes.push(route);
    if (hold && route === "/assets/plugins.json") return hold(response);
    if (serveAbout && route.startsWith("/assets/") && route.endsWith(".about.json")) return serveAbout(response);
    const file = route.split("/").at(-1)!;
    if (route.startsWith("/latest/download/")) {
      response.writeHead(302, { Location: "/tag/download/" + file }).end();
    } else if (route.startsWith("/tag/download/")) {
      response.writeHead(302, { Location: "/assets/" + file }).end();
    } else if (route.startsWith("/assets/") && existsSync(path.join(source, file))) {
      const contents = readFileSync(path.join(source, file));
      response.writeHead(200, { "Content-Length": contents.byteLength }).end(contents);
    } else response.writeHead(404).end();
  });
  const host = new PluginHost(path.join(root, "settings.json"), { productVersion: "1.0.0",
    authoringDirectory: path.join(root, "authoring"), storageDirectory: path.join(root, "storage"), dataDirectory: path.join(root, "data") });
  let officialHost: PluginHost | undefined;
  t.after(async () => {
    await Promise.all([host.close(), officialHost?.close()]);
    if (server.listening) {
      const closed = once(server, "close");
      server.close();
      server.closeAllConnections();
      await closed;
    }
    removeTestDirectory(root);
  });
  await listenForFetch(server);
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = "http://127.0.0.1:" + address.port;
  const url = origin + "/latest/download";
  const invoke = async (action: string, args?: Parameters<PluginHost["invoke"]>[1]) => await host.invoke(action, args) as any;
  const publish = async (version: string, minHostVersion?: string, pluginId = id) => {
    writeCodePluginManifest(directory, { id: pluginId, name: "Web fixture", version, entry: "host.mjs", screen: "screen.jsx",
      fileActions: [{ id: "open", label: "Open", extensions: [".web.test"] }] });
    writeFileSync(path.join(directory, "host.mjs"), "export function activate() { return {operations:{},status:()=>({available:true,message:'Web fixture ready'}),dispose(){}}; }");
    const result = await invoke("publish", { input: directory, to: source, sourceName: "Web source", minHostVersion });
    assert.equal(result.receipt.outcome, "success", JSON.stringify(result));
    return result.entry;
  };

  const first = await publish("1.0.0");
  const { source: added } = await invoke("source-add", { source: url });
  assert.deepEqual(routes, ["/latest/download/plugins.json", "/tag/download/plugins.json", "/assets/plugins.json"]);
  assert.equal(added.path, url + "/");
  assert.equal(added.name, "Web source");
  assert.equal((await invoke("source-add", { source: url + "/" })).source.sourceId, added.sourceId);
  assert.deepEqual((await invoke("source-list")).sources, [added]);
  const startShow = routes.length;
  const shown = await invoke("source-show", { source: url });
  assert.equal(shown.plugins[0].sha256, first.sha256);
  assert.deepEqual(shown.plugins[0].extensions, [".web.test"]);
  assert.deepEqual(routes.slice(startShow).filter(route => route.startsWith("/assets/")), ["/assets/plugins.json", "/assets/plugins.extensions.json"]);
  const about = () => invoke("about", { source: added.sourceId, id });
  const firstAbout = path.join(source, id + "--" + first.sha256 + ".about.json");
  const details = await about();
  assert.equal(details.about.intro, null);
  assert.deepEqual(details.about.usage.fileActions[0].extensions, [".web.test"]);
  assert.ok(!routes.some(route => route.endsWith(".tgz")));
  serveAbout = response => { response.writeHead(503).end(); };
  assert.equal((await about()).code, "source_unavailable");
  // No Content-Length and no end: the client must stop reading at the limit.
  serveAbout = response => { response.writeHead(200); response.write(Buffer.alloc(2 * 1024 ** 2 + 1)); };
  assert.equal((await about()).code, "invalid_catalog");
  serveAbout = undefined;
  fs.unlinkSync(firstAbout);
  fs.unlinkSync(path.join(source, "plugins.extensions.json"));
  assert.equal((await about()).about, null);
  assert.equal((await invoke("source-show", { source: url })).plugins[0].extensions, undefined);
  assert.equal((await invoke("source-add", { source: origin + "/missing" })).code, "catalog_missing");
  const requests = routes.length;
  assert.equal((await invoke("source-writable", { source: added.sourceId })).writable, false);
  assert.equal((await invoke("source-create", { source: url, name: "New source" })).code, "source_read_only");
  assert.equal((await invoke("publish", { input: directory, to: url })).code, "source_read_only");
  assert.equal(routes.length, requests);

  const bundle = path.join(source, first.file);
  const bytes = readFileSync(bundle);
  fs.unlinkSync(bundle);
  assert.equal((await invoke("install", { id, source: url })).code, "bundle_missing");
  writeFileSync(bundle, Buffer.concat([bytes, Buffer.from("damaged")]));
  assert.equal((await invoke("install", { id, source: url })).code, "bundle_hash_mismatch");
  writeFileSync(bundle, bytes);
  const installed = await invoke("install", { id, source: url });
  assert.equal(installed.receipt.outcome, "success", JSON.stringify(installed));
  assert.deepEqual(routes.slice(-3), ["/latest/download/" + first.file, "/tag/download/" + first.file, "/assets/" + first.file]);
  assert.deepEqual(host.applyProgress()[0]!.download, { received: bytes.length, total: bytes.length });
  const afterInstall = routes.length;
  assert.deepEqual((await invoke("about", { id })).about, details.about);
  assert.equal(routes.length, afterInstall);
  assert.equal((await invoke("publish", { installed: id, to: added.sourceId })).code, "source_read_only");

  const officialSettings = path.join(root, "official", "settings.json");
  officialHost = new PluginHost(officialSettings, { warn: message => warnings.push(message), defaultPluginSource: url, productVersion: "1.0.0",
    authoringDirectory: path.join(root, "official", "authoring"),
    storageDirectory: path.join(root, "official", "storage"), dataDirectory: path.join(root, "official", "data") });
  const officialShow = await officialHost.invoke("source-show", { source: added.sourceId }) as any;
  assert.equal(officialShow.official, true);
  assert.equal(officialShow.plugins[0].sha256, first.sha256);
  // The first daemon pass has no remote targets, even with an official source configured.
  const local = lifecycleFixture(root, "fixture.local-only");
  await officialHost.invoke("register", { directory: local });
  const before = routes.length;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  officialHost.startUpdateChecks();
  officialHost.startUpdateChecks();
  t.mock.timers.tick(15_000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(routes.length, before);
  assert.equal((await officialHost.list())[0]!.update, undefined);
  await officialHost.invoke("unregister", { id: "fixture.local-only" });
  const officialInstall = await officialHost.invoke("install", { id, source: officialShow.sourceId }) as any;
  assert.equal(officialInstall.receipt.outcome, "success", JSON.stringify(officialInstall));

  const second = await publish("2.0.0");
  const waitUntil = async (condition: () => boolean) => {
    const limit = Date.now() + 5000;
    while (!condition() && Date.now() < limit) await new Promise(resolve => setImmediate(resolve));
    assert.ok(condition());
  };
  const interval = 6 * 60 * 60_000;
  const checkAt = (ms: number) => {
    routes.length = 0;
    t.mock.timers.tick(ms - 1);
    assert.equal(routes.length, 0);
    t.mock.timers.tick(1);
  };
  checkAt(interval);
  await waitUntil(() => !!officialHost!.viewUpdates().length);
  assert.deepEqual(officialHost.viewUpdates(), [{ id, name: "Web fixture", version: "2.0.0", contentId: second.sha256 }]);
  hold = response => response.writeHead(503).end();
  checkAt(interval);
  await waitUntil(() => warnings.some(message => message.includes(id)));
  assert.equal(officialHost.viewUpdates()[0]?.contentId, second.sha256);
  let pending: import("node:http").ServerResponse | undefined;
  hold = response => { pending = response; };
  checkAt(30 * 60_000);
  await waitUntil(() => !!pending);
  hold = undefined;
  const manual = await officialHost.invoke("check-updates", { id }) as any;
  assert.equal(manual.receipt.outcome, "success");
  const sent = once(pending!, "finish");
  pending!.end(JSON.stringify({ formatVersion: 1, plugins: [first] }));
  await sent;
  t.mock.timers.reset();
  const mirrorTarget = path.join(root, "mirror");
  mkdirSync(mirrorTarget);
  const unrelated = { ...JSON.parse(JSON.stringify(first)), id: "fixture.unrelated", file: first.file.replace(id, "fixture.unrelated") };
  const teamCatalog = { formatVersion: 1, name: "Team mirror", plugins: [first, unrelated] };
  const teamIndex = path.join(mirrorTarget, "plugins.json");
  writeFileSync(teamIndex, JSON.stringify(teamCatalog));
  writeFileSync(path.join(mirrorTarget, first.file), bytes);
  writeFileSync(path.join(mirrorTarget, unrelated.file), bytes);
  const mirror = async (to: string, ids: string[] | "all") => await officialHost!.invoke("mirror", { to, ids }) as any;
  assert.equal((await mirror("https://example.invalid/team", "all")).code, "source_read_only");
  assert.equal((await mirror(officialShow.sourceId, "all")).code, "source_official");
  assert.equal((await officialHost!.invoke("cleanup-bundles", { source: officialShow.sourceId, files: [first.file] }) as any).code, "source_official");
  const listed = JSON.parse(readFileSync(path.join(source, "plugins.json"), "utf8"));
  listed.plugins[0] = { ...listed.plugins[0], name: "Official name", targetPlatform: "other-arch", icon: "File" };
  writeFileSync(path.join(source, "plugins.json"), JSON.stringify(listed));
  const officialBytes = readFileSync(path.join(source, second.file));
  writeFileSync(path.join(source, second.file), Buffer.concat([officialBytes, Buffer.from("damaged")]));
  assert.equal((await mirror(mirrorTarget, [id])).code, "bundle_hash_mismatch");
  assert.equal(readFileSync(teamIndex, "utf8"), JSON.stringify(teamCatalog));
  assert.ok(existsSync(path.join(mirrorTarget, first.file)));
  writeFileSync(path.join(source, second.file), officialBytes);
  const missing = { ...unrelated, id: "fixture.missing", file: unrelated.file.replace(unrelated.id, "fixture.missing") };
  const importedFile = path.join(mirrorTarget, second.file);
  writeFileSync(path.join(source, "plugins.json"), JSON.stringify({ ...listed, plugins: [...listed.plugins, missing] }));
  const batchFailure = await mirror(mirrorTarget, "all");
  assert.equal(batchFailure.code, "bundle_missing");
  assert.equal(batchFailure.receipt.outcome, "failure");
  assert.equal(readFileSync(teamIndex, "utf8"), JSON.stringify(teamCatalog));
  assert.equal(existsSync(importedFile), false, "the failed batch must remove its newly copied bundle");
  const importedAbout = path.join(mirrorTarget, id + "--" + second.sha256 + ".about.json");
  assert.equal(existsSync(importedAbout), false);
  assert.deepEqual(readFileSync(path.join(mirrorTarget, first.file)), bytes);
  assert.deepEqual(readFileSync(path.join(mirrorTarget, unrelated.file)), bytes);

  writeFileSync(importedFile, officialBytes);
  assert.equal((await mirror(mirrorTarget, "all")).code, "bundle_missing");
  assert.deepEqual(readFileSync(importedFile), officialBytes, "a pre-existing unreferenced bundle must survive a failed batch");
  fs.unlinkSync(importedFile);

  const referencedIndex = JSON.stringify({ ...teamCatalog, plugins: [listed.plugins[0], unrelated] });
  writeFileSync(teamIndex, referencedIndex);
  assert.equal((await mirror(mirrorTarget, "all")).code, "bundle_missing");
  assert.equal(readFileSync(teamIndex, "utf8"), referencedIndex);
  assert.deepEqual(readFileSync(importedFile), officialBytes, "the existing catalog references the repaired bundle");
  fs.unlinkSync(importedFile);
  writeFileSync(teamIndex, JSON.stringify(teamCatalog));
  writeFileSync(path.join(source, "plugins.json"), JSON.stringify(listed));

  const mirrored = await mirror(mirrorTarget, "all");
  assert.equal(mirrored.receipt.outcome, "success", JSON.stringify(mirrored));
  assert.deepEqual(mirrored.importedIds, [id]);
  assert.equal(mirrored.unreferencedBundles, 0);
  assert.deepEqual(mirrored.unreferencedFiles, []);
  assert.deepEqual(JSON.parse(readFileSync(importedAbout, "utf8")), details.about);
  const mirrorIndex = path.join(mirrorTarget, "plugins.extensions.json");
  const indexed = () => JSON.parse(readFileSync(mirrorIndex, "utf8")).plugins;
  assert.deepEqual(indexed(), [{ file: second.file, extensions: [".web.test"] }, { file: unrelated.file }]);
  await invoke("source-add", { source: mirrorTarget });
  const [known, unknown] = (await invoke("source-show", { source: mirrorTarget })).plugins;
  assert.deepEqual(known.extensions, [".web.test"]);
  assert.equal(Object.hasOwn(unknown, "extensions"), false);
  assert.deepEqual(readFileSync(path.join(mirrorTarget, second.file)), officialBytes);
  assert.deepEqual(JSON.parse(readFileSync(teamIndex, "utf8")), { ...teamCatalog, plugins: [listed.plugins[0], unrelated] });
  assert.ok(!existsSync(path.join(mirrorTarget, first.file)));
  assert.deepEqual(readFileSync(path.join(mirrorTarget, unrelated.file)), bytes);
  writeFileSync(path.join(source, "plugins.json"), JSON.stringify({ ...listed, plugins: [second] }));
  const officialAbout = path.join(source, path.basename(importedAbout));
  const aboutBytes = readFileSync(officialAbout);
  fs.unlinkSync(officialAbout);
  fs.unlinkSync(importedAbout);
  assert.equal((await mirror(mirrorTarget, "all")).receipt.outcome, "success");
  assert.equal(existsSync(importedAbout), false);
  assert.deepEqual(indexed()[0].extensions, [".web.test"], "the same bundle keeps its known extensions");
  fs.unlinkSync(mirrorIndex);
  assert.equal((await mirror(mirrorTarget, [id])).receipt.outcome, "success");
  assert.deepEqual(indexed()[0], { file: second.file });
  writeFileSync(officialAbout, aboutBytes);
  assert.equal((await mirror(mirrorTarget, [id])).receipt.outcome, "success");
  assert.deepEqual(readFileSync(importedAbout), aboutBytes);
  assert.deepEqual(indexed()[0].extensions, [".web.test"]);

  const check = (await invoke("check-updates", { id })).updates[0];
  assert.equal(check.available, true);
  assert.equal(check.sourceSha256, second.sha256);
  // This web source still serves the applied bundle after publishing a new catalog entry.
  writeFileSync(bundle, bytes);
  assert.equal((await invoke("reload", { id })).receipt.outcome, "success");
  assert.equal((await host.list())[0]!.version, "1.0.0");
  assert.equal((await invoke("update", { id })).receipt.outcome, "success");
  assert.equal((await host.list())[0]!.version, "2.0.0");
  assert.equal(officialHost.viewUpdates()[0]?.contentId, second.sha256);
  const officialUpdate = await officialHost.invoke("update", { id }) as any;
  assert.equal(officialUpdate.receipt.outcome, "success", JSON.stringify(officialUpdate));
  assert.equal((await officialHost.list())[0]!.version, "2.0.0");
  assert.deepEqual(officialHost.viewUpdates(), []);
  assert.equal(existsSync(officialSettings + ".sources"), false);
  await publish("3.0.0", "9.0.0");
  assert.equal((await invoke("update", { id })).code, "host_version_required");
  const other = "fixture.web-other";
  await publish("1.0.0", undefined, other);
  assert.equal((await invoke("install", { id: other, source: url })).receipt.outcome, "success");
  routes.length = 0;
  const checked = await invoke("check-updates", {});
  assert.equal(checked.updates.find((item: any) => item.id === id).code, "host_version_required");
  assert.equal(checked.updates.find((item: any) => item.id === other).available, false);
  assert.deepEqual(host.viewUpdates(), []);
  const successfulReads = routes.filter(route => route === "/assets/plugins.json").length;
  fs.unlinkSync(path.join(source, "plugins.json"));
  routes.length = 0;
  const failed = await invoke("check-updates", {});
  assert.equal(failed.receipt.outcome, "failure");
  assert.deepEqual(failed.updates.map((item: any) => item.code), ["catalog_missing", "catalog_missing"]);
  assert.deepEqual([successfulReads, routes.filter(route => route === "/assets/plugins.json").length], [1, 1]);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  hold = response => { pending = response; };
  pending = undefined;
  host.startUpdateChecks();
  checkAt(15_000);
  await waitUntil(() => !!pending);
  t.mock.timers.reset();
  const aborted = once(pending!, "close");
  await host.close();
  await aborted;
  const closed = once(server, "close");
  server.close();
  // After observing cancellation, close any idle replacement socket opened by fetch.
  server.closeAllConnections();
  await closed;
  assert.equal((await officialHost.invoke("source-show", { source: url }) as any).code, "source_unavailable");
});

test("folder sources publish and apply immutable bundles while retaining the running registration on failure", async t => {
  const temp = mkdtempSync(path.join(os.tmpdir(), "litzio-plugin-catalog-"));
  const root = process.platform === "win32" ? path.join(temp, "alias") : temp;
  if (root !== temp) {
    const real = path.join(temp, "real");
    fs.mkdirSync(real);
    symlinkSync(real, root, "junction");
  }
  const directory = path.join(root, "plugin");
  const source = path.join(root, "source");
  fs.mkdirSync(directory);
  fs.mkdirSync(source);
  const id = "fixture.catalog";
  const options = { authoringDirectory: path.join(root, "authoring"), storageDirectory: path.join(root, "storage"), dataDirectory: path.join(root, "data") };
  const publisher = new PluginHost(path.join(root, "publisher.json"), options);
  const receiver = new PluginHost(path.join(root, "recipient.json"), options);
  t.after(async () => {
    await Promise.all([publisher.close(), receiver.close()]);
    rmSync(temp, { recursive: true, force: true });
  });
  const screen = path.join(directory, "screen.jsx");
  const writeScreen = (label: string) => writeFileSync(screen, `export default function Screen(){return <p>${label}</p>;}`);
  writeScreen("SCREEN_FIRST");
  writeCodePluginManifest(directory, { id, name: "Catalog fixture", version: "1", entry: "host.mjs", screen: "screen.jsx",
    fileActions: [{ id: "open", label: "Inspect", extensions: [".trace"], openByDefault: true }],
    secrets: [{ id: "token", title: "Token", scope: "connection", required: false }],
    settingsSchema: { type: "object", properties: { folder: { title: "Folder", type: "string", default: "private" } } },
  });
  const base64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aFYQAAAAASUVORK5CYII=";
  mkdirSync(path.join(directory, "intro"));
  writeFileSync(path.join(directory, "intro", "trace.png"), Buffer.from(base64, "base64"));
  writeFileSync(path.join(directory, "litzio-intro.json"), JSON.stringify({
    formatVersion: 1, summary: "<b>Trace</b>", features: ["Inspect traces"], notes: [],
    images: [{ file: "intro/trace.png", caption: "Example" }],
  }));
  const markdown = "![One](intro/trace.png)\n\n![Again][shot]\n\n[shot]: ./intro/trace.png";
  writeFileSync(path.join(directory, "OVERVIEW.md"), markdown);
  writeFileSync(path.join(directory, "README.md"), "Not shown");
  const writeHost = (message: string, fail = false) => {
    writeFileSync(path.join(directory, "host.mjs"), 'export function activate() {' +
      (fail ? 'throw new Error("candidate failed");' : '') +
      'return {operations:{},status:()=>({available:true,message:' + JSON.stringify(message) + '}),dispose(){}}}');
  };
  const publish = async (targetPlatform?: string) => await publisher.invoke("publish", { input: directory, to: source, ...(targetPlatform ? { targetPlatform } : {}) }) as any;
  const show = async (ref: string) => await receiver.invoke("source-show", { source: ref }) as any;
  const readInstalled = async () => (await receiver.list()).find(plugin => plugin.id === id)!;
  const readScreen = () => receiver.viewScreens().find(screen => screen.plugin === id)!;
  const apply = async (action: "update" | "reload" | "check-updates") => await receiver.invoke(action, { id }) as any;

  writeHost("first");
  assert.equal((await publisher.invoke("bundle", { directory }) as any).receipt.outcome, "success");
  const originalBundle = readFileSync(path.join(directory, "screen.bundle.js"));
  const first = await publish();
  assert.equal(first.receipt.outcome, "success", JSON.stringify(first));
  const aboutName = (sha256: string) => id + "--" + sha256 + ".about.json";
  const aboutFile = path.join(source, aboutName(first.entry.sha256));
  fs.unlinkSync(aboutFile);
  assert.equal((await publish()).changed, false);
  assert.ok(existsSync(aboutFile));
  const staleBundle = (plugin: string, digit: string) => path.join(source, plugin + "--" + digit.repeat(64) + ".litzio-plugin.tgz");
  const stale = staleBundle(id, "a");
  const foreign = staleBundle(id + "-other", "b");
  const nested = staleBundle(id, "c");
  const unrelated = path.join(source, id + "--notes.litzio-plugin.tgz");
  for (const file of [stale, foreign, unrelated]) writeFileSync(file, "fixture");
  mkdirSync(nested);
  const nestedBundle = path.join(nested, first.entry.file);
  writeFileSync(nestedBundle, "fixture");
  const repeated = await publisher.invoke("publish", { input: directory, to: source, sourceName: "Team plugins" }) as typeof first;
  assert.equal(repeated.entry.sha256, first.entry.sha256);
  assert.equal(repeated.changed, false);
  assert.equal(repeated.sourceNameChanged, true);
  assert.equal(first.entry.targetPlatform, "any");
  assert.ok(first.contents.largest.some((item: { path: string }) => item.path === "host.mjs"));
  const saved = await receiver.invoke("source-add", { source }) as any;
  const sourceId = saved.source.sourceId;
  assert.equal(saved.source.name, "Team plugins");
  assert.equal((await show(sourceId)).name, "Team plugins");
  assert.equal((await show(sourceId)).plugins[0].compatible, true);
  assert.deepEqual((await show(sourceId)).plugins[0].extensions, [".trace"]);
  const extensionsIndex = path.join(source, "plugins.extensions.json");
  const savedIndex = readFileSync(extensionsIndex);
  writeFileSync(extensionsIndex, JSON.stringify({ formatVersion: 1, plugins: [{ file: "old", extensions: [".old"] }] }));
  assert.equal((await show(sourceId)).plugins[0].extensions, undefined);
  writeFileSync(extensionsIndex, savedIndex);
  const about = () => receiver.invoke("about", { id, source: sourceId }) as Promise<any>;
  const data = JSON.parse(readFileSync(aboutFile, "utf8"));
  data.usage.screens[0].future = true;
  writeFileSync(aboutFile, JSON.stringify(data));
  const display = (await about()).about;
  assert.deepEqual(display.usage.screens, [{ id: "main", title: "Catalog fixture", primary: true }]);
  assert.deepEqual(display.usage.settings, [{ id: "folder", title: "Folder" }]);
  assert.deepEqual(display.usage.secrets, [{ id: "token", title: "Token", required: false }]);
  assert.equal(display.intro.summary, "<b>Trace</b>");
  assert.deepEqual(display.intro.images, [{ caption: "Example", mime: "image/png", base64 }]);
  assert.deepEqual(display.overview, { source: "overview", markdown, images: [{ file: "intro/trace.png", introIndex: 0 }] });
  const { overview, ...old } = display;
  assert.deepEqual(legacyAboutSchema.parse(data), old);
  writeFileSync(aboutFile, JSON.stringify(old));
  assert.deepEqual((await about()).about, old);
  writeFileSync(aboutFile, JSON.stringify({ ...old, overview: { ...overview, images: [{ file: "../out.png", introIndex: 0 }] } }));
  assert.equal((await about()).code, "invalid_catalog");
  data.intro.images[0].mime = "image/webp";
  writeFileSync(aboutFile, JSON.stringify(data));
  assert.equal((await about()).code, "invalid_catalog");
  assert.equal((await receiver.invoke("install", { id, source, sha256: "0".repeat(64) }) as any).code, "source_changed");
  assert.equal((await receiver.invoke("about", { id, source, sha256: "0".repeat(64) }) as any).code, "source_changed");
  fs.unlinkSync(aboutFile);
  fs.unlinkSync(extensionsIndex);
  assert.equal((await about()).about, null);
  assert.equal((await show(sourceId)).plugins[0].extensions, undefined);
  const installed = await receiver.invoke("install", { id, source }) as any;
  assert.equal(installed.receipt.outcome, "success", JSON.stringify(installed));
  const initial = await readInstalled();
  assert.deepEqual((await receiver.invoke("about", { id }) as any).about, display);
  assert.deepEqual(initial.extensions, [".trace"]);
  const firstScreen = readScreen();
  assert.match(firstScreen.code!, /SCREEN_FIRST/);
  assert.deepEqual(initial.source, { kind: "catalog", sourceId });
  assert.equal((await receiver.invoke("install", { directory }) as any).errors[0].code, "plugin_already_registered");

  writeHost("second");
  writeScreen("SCREEN_SECOND");
  assert.equal((await publisher.invoke("install", { directory }) as any).receipt.outcome, "success");
  const installedCopy = registeredCopy(path.join(root, "publisher.json"), id);
  writeFileSync(path.join(installedCopy, "runtime-cache.json"), "synthetic runtime data");
  writeFileSync(path.join(installedCopy, ".env.fixture"), "FIXTURE=installed-only");
  await publisher.invoke("source-add", { source });
  const status = () => publisher.invoke("source-publications", { source: sourceId }) as Promise<any>;
  const publishRegistered = (confirmEnv: string[] = []) => publisher.invoke("publish", { installed: id, to: sourceId, confirmEnv }) as Promise<typeof first>;
  const envFile = path.join(directory, ".env.fixture");
  writeFileSync(envFile, "FIXTURE=synthetic");
  reportAsCloudEntries(t, ".env.fixture");
  const beforePublish = (await status()).publications[id];
  assert.equal(beforePublish.sha256, undefined);
  assert.equal(beforePublish.originChanged, undefined);
  const env = beforePublish.env;
  assert.deepEqual(env, [".env.fixture"]);
  assert.equal((await publishRegistered()).code, "publish_env_changed");
  assert.equal((await show(sourceId)).plugins[0].sha256, first.entry.sha256);
  assert.equal((await publishRegistered(env)).receipt.outcome, "success");
  fs.unlinkSync(envFile);
  const second = await publishRegistered();
  assert.equal(second.receipt.outcome, "success", JSON.stringify(second));
  const receivedStage = path.join(root, "received-stage");
  fs.mkdirSync(receivedStage);
  const { stageBundle } = await import("../server/plugins/plugin-catalog.ts");
  const received = await stageBundle(source, second.entry, receivedStage);
  assert.equal(existsSync(path.join(received, "runtime-cache.json")), false);
  assert.equal(existsSync(path.join(received, ".env.fixture")), false);
  const published = (await status()).publications[id];
  assert.equal(published.sha256, second.entry.sha256);
  assert.equal(published.originChanged, false);
  writeScreen("LOCAL_CHANGE");
  assert.equal((await status()).publications[id].originChanged, true);
  writeScreen("SCREEN_SECOND");
  assert.equal(second.sourceName, "Team plugins");
  assert.equal(second.sourceNameChanged, false);
  assert.equal((await show(sourceId)).name, "Team plugins");
  assert.deepEqual(readFileSync(path.join(directory, "screen.bundle.js")), originalBundle);
  assert.equal(second.entry.version, first.entry.version);
  assert.notEqual(second.entry.sha256, first.entry.sha256);
  assert.equal(second.unreferencedBundles, 0);
  assert.equal(existsSync(stale), false);
  assert.equal((await apply("check-updates")).updates[0].sourceSha256, second.entry.sha256);
  const outOfDistribution = await apply("reload");
  assert.equal(outOfDistribution.receipt.outcome, "failure");
  assert.equal(outOfDistribution.code, "bundle_missing");
  assert.equal(outOfDistribution.reason, "version-unlisted");
  assert.equal((await readInstalled()).status?.message, "first");
  assert.equal(readScreen().codeRevision, firstScreen.codeRevision);
  assert.equal((await apply("update")).receipt.outcome, "success");
  assert.equal((await readInstalled()).registrationId, initial.registrationId);
  assert.equal((await readInstalled()).status?.message, "second");
  const updatedScreen = readScreen();
  assert.notEqual(updatedScreen.codeRevision, firstScreen.codeRevision);
  assert.match(updatedScreen.code!, /SCREEN_SECOND/);
  assert.doesNotMatch(updatedScreen.code!, /SCREEN_FIRST/);
  assert.equal((await apply("reload")).receipt.outcome, "success");
  assert.deepEqual(readScreen(), updatedScreen);

  writeHost("failing", true);
  const candidate = await publish();
  assert.equal(candidate.receipt.outcome, "success", "publish validates without starting the candidate");
  assert.deepEqual(fs.readdirSync(source, { withFileTypes: true })
    .filter(item => item.isFile() && item.name.startsWith(id + "--") && item.name !== path.basename(unrelated))
    .map(item => item.name).sort(), [candidate.entry.file, aboutName(candidate.entry.sha256)].sort());
  for (const file of [foreign, unrelated, nestedBundle]) assert.equal(readFileSync(file, "utf8"), "fixture");
  assert.equal((await apply("update")).receipt.outcome, "failure");
  assert.equal((await readInstalled()).status?.message, "second");

  const both = (await status()).publications[id];
  assert.equal(both.sha256, second.entry.sha256);
  assert.equal(both.originChanged, true);
  writeHost("second");
  const remote = (await status()).publications[id];
  assert.equal(remote.sha256, second.entry.sha256);
  assert.notEqual(remote.sha256, candidate.entry.sha256);
  assert.equal(remote.originChanged, false);
  assert.equal(remote.sourceChanged, true);
  assert.equal(both.sourceChanged, true);
  assert.equal(published.sourceChanged, false);
  writeHost("failing", true);
  const bundle = path.join(source, candidate.entry.file);
  fs.renameSync(bundle, bundle + ".backup");
  assert.equal((await apply("check-updates")).updates[0].code, "bundle_missing");
  fs.renameSync(bundle + ".backup", bundle);
  fs.appendFileSync(bundle, "damage");
  assert.equal((await apply("update")).code, "bundle_hash_mismatch");
  const index = path.join(source, "plugins.json");
  const snapshot = readFileSync(index);
  writeFileSync(index, "{");
  assert.equal((await show(sourceId)).code, "invalid_catalog");
  assert.equal((await publish()).code, "invalid_catalog");
  for (const file of ["../bundle.tgz", path.join(root, candidate.entry.file), "nested/" + candidate.entry.file]) {
    writeFileSync(index, JSON.stringify({ formatVersion: 1, plugins: [{ ...candidate.entry, file }] }));
    assert.equal((await show(sourceId)).code, "invalid_catalog");
    assert.equal((await apply("update")).code, "invalid_catalog");
  }
  writeFileSync(index, snapshot);
  assert.equal((await receiver.invoke("source-remove", { source }) as any).receipt.outcome, "success");
  assert.equal((await apply("check-updates")).updates[0].code, "source_not_added");
  assert.equal((await readInstalled()).status?.message, "second");
  assert.equal((await receiver.invoke("source-add", { source }) as any).source.sourceId, sourceId);

  writeHost("prepared only");
  assert.equal((await publisher.invoke("bundle", { directory }) as any).receipt.outcome, "success");
  fs.unlinkSync(screen);
  assert.equal((await publish()).receipt.outcome, "success");
  assert.equal((await apply("update")).receipt.outcome, "success");
  assert.match(readScreen().code!, /SCREEN_SECOND/);
  const renamed = path.join(root, "moved-plugin");
  fs.renameSync(directory, renamed);
  assert.equal((await status()).publications[id].available, false);
  assert.equal((await publishRegistered()).code, "publish_origin_unavailable");
  const otherId = id + "-other";
  const reader = path.join(root, otherId);
  mkdirSync(reader);
  writeSeriesReader(reader, otherId);
  const other = await publisher.invoke("publish", { input: reader, to: source }) as typeof first;
  assert.equal(other.receipt.outcome, "success", JSON.stringify(other));
  const usage = (await receiver.invoke("about", { source: sourceId, id: otherId }) as any).about.usage;
  assert.deepEqual(usage.screens, []);
  assert.deepEqual(usage.timeseriesReaders, [{ operation: "read", title: "Samples", extensions: [".test.bin", ".shared", ".csv"], definitionExtension: ".def" }]);
  writeFileSync(staleBundle(otherId, "b"), "other plugin's previous bundle");
  writeFileSync(stale, "a previous bundle from this plugin");
  const current = (await show(sourceId)).plugins.find((entry: { id: string }) => entry.id === id);
  const unpublish = (args: { id: string; source: string; sha256?: string }) => publisher.invoke("unpublish", args) as Promise<any>;
  assert.equal((await unpublish({ id, source: sourceId, sha256: first.entry.sha256 })).code, "source_changed");
  assert.equal((await unpublish({ id: "fixture.absent", source })).code, "plugin_not_listed");
  assert.equal((await unpublish({ id, source: "https://example.invalid/plugins/" })).code, "source_read_only");
  const retry = (files: string[], locator = sourceId) => publisher.invoke("cleanup-bundles", { source: locator, files }) as Promise<any>;
  const publishedIndex = readFileSync(index);
  const locked = [current.file, aboutName(current.sha256)];
  const unlink = fs.promises.unlink;
  const lock = t.mock.method(fs.promises, "unlink", async (file: fs.PathLike) => {
    if (locked.some(name => file === path.join(saved.source.path, name))) throw Object.assign(new Error("locked"), { code: "EBUSY" });
    return unlink(file);
  });
  syncBuiltinESMExports();
  let removed;
  try {
    removed = await unpublish({ id, source: sourceId, sha256: current.sha256 });
    assert.equal(removed.unreferencedBundles, 2);
    assert.deepEqual(removed.unreferencedFiles.sort(), [...locked].sort());
    assert.equal((await retry(locked)).unreferencedBundles, 2);
  } finally { lock.mock.restore(); syncBuiltinESMExports(); }
  for (const name of ["bad", "../" + current.file, "folder\\" + current.file, current.file + ".bak"]) {
    assert.equal((await retry([...locked, name])).code, "invalid_bundle_file");
  }
  assert.equal((await retry(locked, "https://example.invalid/plugins/")).code, "source_read_only");
  const unpublishedIndex = readFileSync(index);
  fs.unlinkSync(index);
  assert.equal((await retry(locked)).code, "catalog_missing");
  writeFileSync(index, "{");
  assert.equal((await retry(locked)).code, "invalid_catalog");
  for (const name of locked) assert.ok(existsSync(path.join(source, name)));
  writeFileSync(index, publishedIndex);
  assert.deepEqual((await retry(locked)).unreferencedFiles, []);
  for (const name of locked) assert.ok(existsSync(path.join(source, name)));
  writeFileSync(index, unpublishedIndex);
  assert.deepEqual((await retry([path.basename(nested)])).unreferencedFiles, [path.basename(nested)]);
  assert.equal(readFileSync(nestedBundle, "utf8"), "fixture");
  const upload = staleBundle(id, "e");
  writeFileSync(upload, "upload");
  assert.deepEqual((await retry(locked)).unreferencedFiles, []);
  assert.equal((await retry(locked)).unreferencedBundles, 0);
  assert.equal(readFileSync(upload, "utf8"), "upload");
  assert.equal(removed.receipt.outcome, "success", JSON.stringify(removed));
  assert.equal(removed.entry.id, id);
  assert.deepEqual((await show(sourceId)).plugins.map((entry: { id: string }) => entry.id), [otherId]);
  assert.deepEqual((await show(sourceId)).plugins[0].extensions, [".test.bin", ".shared", ".csv"]);
  assert.equal(existsSync(path.join(source, current.file)), false);
  assert.equal(existsSync(path.join(source, aboutName(current.sha256))), false);
  assert.equal(existsSync(stale), false);
  assert.equal(readFileSync(staleBundle(otherId, "b"), "utf8"), "other plugin's previous bundle");
  assert.equal((await receiver.invoke("install", { id: otherId, source }) as any).receipt.outcome, "success");
  assert.equal((await readInstalled()).registrationId, initial.registrationId);
  assert.match(readScreen().code!, /SCREEN_SECOND/);
  const empty = path.join(root, "new-catalog");
  fs.mkdirSync(empty);
  assert.equal((await publisher.invoke("source-add", { source: empty }) as any).code, "empty_source");
  const created = await publisher.invoke("source-create", { source: empty, name: "New team source" }) as any;
  assert.equal(created.receipt.outcome, "success");
  assert.deepEqual(JSON.parse(readFileSync(path.join(empty, "plugins.json"), "utf8")), { formatVersion: 1, name: "New team source", plugins: [] });
  assert.equal((await publisher.invoke("source-create", { source: empty, name: "Overwrite" }) as any).code, "source_not_empty");
  assert.equal((await publisher.invoke("source-show", { source: created.source.sourceId }) as any).name, "New team source");
});

test("explicit folder source replacement preserves plugin state and commits fresh trust only on success", async t => {
  const root = testDirectory(t, "litzio-catalog-replacement-");
  const directory = path.join(root, "author"), source = path.join(root, "source"), otherSource = path.join(root, "other-source");
  for (const folder of [directory, source, otherSource]) mkdirSync(folder);
  const id = "fixture.replace";
  const manifest = { id, name: "Replacement fixture", version: "1", entry: "host.mjs", screen: "screen.jsx",
    settingsSchema: { type: "object", properties: { label: { type: "string" } }, additionalProperties: false },
    secrets: [{ id: "token", title: "Token", scope: "connection" }] };
  const originalCode = 'export function activate(){return {operations:{},status:()=>({available:true,message:"original"}),dispose(){}}}';
  writeCodePluginManifest(directory, manifest);
  const entryFile = path.join(directory, "host.mjs");
  writeFileSync(entryFile, originalCode);
  const github = new FakeGitHub();
  const repo = github.repository("fixture", "replacement");
  repo.push("main", { "plugin/litzio-plugin.json": JSON.stringify(manifest), "plugin/host.mjs": originalCode,
    "plugin/screen.jsx": readFileSync(path.join(directory, "screen.jsx"), "utf8") });
  const provider = new GitHubSource(await github.start());
  const publisher = new PluginHost(path.join(root, "publisher.json"));
  t.after(async () => { await Promise.all([publisher.close(), github.close()]); });

  for (const origin of ["local", "github"]) await t.test(origin, async () => {
    const dataDirectory = path.join(root, origin + "-data");
    const storageDirectory = path.join(root, origin + "-storage");
    const settingsFile = path.join(root, origin + ".json");
    const tokens = new Map<string, string>();
    const secrets = { supported: true,
      async read(plugin: string) { return tokens.get(plugin); },
      async status(plugin: string) { return tokens.has(plugin); },
      async set(plugin: string, _name: string, value: string) { tokens.set(plugin, value); },
      async delete(plugin: string) { tokens.delete(plugin); } };
    const host = new PluginHost(settingsFile, { github: provider, dataDirectory, storageDirectory, secrets });
    const read = async () => (await host.list()).find(plugin => plugin.id === id)!;
    const settings = { label: "saved settings" }, storage = { filter: ["open"] }, token = "synthetic-token";
    const readStorage = async () => ((await host.invoke("storage-show", { id })) as any).storage;
    try {
      writeFileSync(entryFile, originalCode);
      const installed = await host.invoke("install", origin === "local" ? { directory } : {
        source: "https://github.com/fixture/replacement/tree/main/plugin",
      }) as any;
      assert.equal(installed.receipt.outcome, "success", JSON.stringify(installed));
      await host.invoke("settings", { id, settings });
      await host.setSecret(id, "token", token);
      await host.invoke("screen-storage", { plugin: id, method: "set", key: "view", value: storage });
      const model = path.join(dataDirectory, createHash("sha256").update(id).digest("hex"), "model.bin");
      writeFileSync(model, "saved model");
      const before = await read();
      assert.equal(before.source?.kind, origin);
      assert.equal(before.enabled, true);
      assert.equal(before.running, true);

      const publish = async (to: string, code: string) => {
        writeFileSync(entryFile, code);
        const result = await publisher.invoke("publish", { input: directory, to }) as any;
        assert.equal(result.receipt.outcome, "success", JSON.stringify(result));
        return result.entry.sha256;
      };
      await publish(source, originalCode.replace('()=>({available:true,message:"original"})', '()=>{throw new Error("candidate failed")}'));
      const { source: saved } = await host.invoke("source-add", { source }) as any;
      const install = (params: { replace?: boolean; sha256?: string } = {}, target = saved.sourceId) =>
        host.invoke("install", { id, source: target, ...params }) as Promise<any>;
      const refused = await install();
      assert.equal(refused.code, "plugin_already_registered");
      assert.match(refused.error, /--replace/);
      assert.equal((await install({ replace: true })).receipt.outcome, "failure");
      assert.deepEqual(await read(), before);
      assert.equal(existsSync(registeredCopy(settingsFile, id)), true);

      const candidate = 'export function activate({settings,secrets}){return {operations:{},status:()=>({available:secrets.token==="synthetic-token",message:settings.label}),dispose(){}}}';
      const sha256 = await publish(source, candidate);
      assert.equal((await install({ replace: true, sha256: "0".repeat(64) })).code, "source_changed");
      assert.deepEqual(await read(), before);
      assert.equal((await install({ replace: true, sha256 })).receipt.outcome, "success");
      const switched = await read();
      assert.deepEqual(switched.source, { kind: "catalog", sourceId: saved.sourceId });
      assert.equal(switched.catalogSha256, sha256);
      assert.notEqual(switched.registrationId, before.registrationId);
      assert.notEqual(switched.installationId, before.installationId);
      assert.equal(switched.trusted && switched.enabled && switched.running, true);
      assert.deepEqual(switched.settings, settings);
      assert.equal(switched.status?.available, true);
      assert.equal(switched.status?.message, settings.label);
      assert.equal(tokens.get(id), token);
      assert.deepEqual((await readStorage()).view, storage);
      assert.equal(readFileSync(model, "utf8"), "saved model");
      assert.equal((await install({ replace: true })).code, "plugin_already_registered");

      if (origin === "local") {
        await host.invoke("disable", { id });
        const otherSha = await publish(otherSource, candidate.replace("message:settings.label", 'message:"other source"'));
        const { source: other } = await host.invoke("source-add", { source: otherSource }) as any;
        assert.equal((await install({ replace: true, sha256: otherSha }, other.sourceId)).receipt.outcome, "success");
        const disabled = await read();
        assert.deepEqual(disabled.source, { kind: "catalog", sourceId: other.sourceId });
        assert.equal(disabled.catalogSha256, otherSha);
        assert.notEqual(disabled.registrationId, switched.registrationId);
        assert.equal(disabled.trusted, true);
        assert.equal(disabled.enabled, false);
        assert.equal(disabled.running, false);
      }
    } finally { await host.close(); }
  });
});

test("publishing an installed origin preserves the existing bundle requirements", async t => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-publish-requirements-"));
  const host = new PluginHost(path.join(root, "plugins.json"));
  t.after(async () => { await host.close(); removeTestDirectory(root); });
  const id = "fixture.publish-requirements";
  const directory = lifecycleFixture(root, id);
  const source = path.join(root, "source");
  mkdirSync(source);
  const requirements = { targetPlatform: "win32-x64", minSdkVersion: "9.1.0", minHostVersion: "9.2.0" };
  assert.equal((await host.invoke("install", { directory }) as any).receipt.outcome, "success");
  const first = await host.invoke("publish", { input: directory, to: source, ...requirements }) as any;
  assert.equal(first.receipt.outcome, "success", JSON.stringify(first));
  const { source: { sourceId } } = await host.invoke("source-add", { source }) as any;
  writeFileSync(path.join(directory, "screen.jsx"), "export default function Screen(){return 'New content'}");
  const republished = await host.invoke("publish", { installed: id, to: sourceId }) as typeof first;
  assert.equal(republished.receipt.outcome, "success", JSON.stringify(republished));
  assert.notEqual(republished.entry.sha256, first.entry.sha256);
  const { plugins: [entry] } = await host.invoke("source-show", { source: sourceId }) as any;
  assert.equal(entry.compatible, false);
  assert.equal(entry.sha256, republished.entry.sha256);
  const { stageBundle } = await import("../server/plugins/plugin-catalog.ts");
  const stage = path.join(root, "received");
  mkdirSync(stage);
  await stageBundle(source, entry, stage);
  assert.deepEqual(JSON.parse(readFileSync(path.join(stage, "litzio-bundle.json"), "utf8")), { formatVersion: 1, ...requirements });
  const override = await host.invoke("publish", {
    installed: id, to: sourceId, targetPlatform: "any", minSdkVersion: "1.0.0", minHostVersion: "2.0.0",
  }) as typeof first;
  assert.equal(override.receipt.outcome, "success");
  assert.equal(override.entry.targetPlatform, "any");
  assert.equal(override.entry.minSdkVersion, "1.0.0");
  assert.equal(override.entry.minHostVersion, "2.0.0");
});

test("folder source verifies the checksum before extracting and confines archive entries to staging", async t => {
  const { Header } = await import("tar");
  const { gzipSync } = await import("node:zlib");
  const { stageBundle } = await import("../server/plugins/plugin-catalog.ts");
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-bundle-boundary-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const listing = path.join(root, "source");
  const stage = path.join(root, "stage");
  const sentinel = path.join(root, "outside.txt");
  fs.mkdirSync(listing);
  writeFileSync(sentinel, "unchanged");
  const member = (name: string, type: "File" | "Directory" | "Link" | "SymbolicLink", contents = "", linkpath?: string) => {
    const size = Buffer.byteLength(contents);
    const block = Buffer.alloc(512 + Math.ceil(size / 512) * 512);
    new Header({ path: name, type, size, mode: 0o755, linkpath }).encode(block);
    block.write(contents, 512);
    return block;
  };
  const metadata = member("litzio-bundle.json", "File", JSON.stringify({ formatVersion: 1, targetPlatform: "any" }));
  const plugin = member("plugin/", "Directory");
  const content = member("plugin/first", "File", "payload");
  const id = "fixture.boundary";
  const cases = [
    ["path traversal", member("plugin/../../outside.txt", "File", "changed")],
    ["absolute path", member(sentinel.replaceAll("\\", "/"), "File", "changed")],
    ["hard link", member("plugin/linked", "Link", "", "plugin/first")],
    ["symbolic link", member("plugin/linked", "SymbolicLink", "", "../outside.txt")],
    ["file outside plugin", member("unexpected.txt", "File", "unexpected")],
    ["duplicate path", member("plugin/first", "File", "replacement")],
    ["wrong checksum", undefined],
  ] as const;
  for (const [name, entry] of cases) await t.test(name, async () => {
    fs.mkdirSync(stage);
    try {
      const archive = gzipSync(Buffer.concat([metadata, plugin, content, ...(entry ? [entry] : []), Buffer.alloc(1024)]));
      const sha256 = entry ? createHash("sha256").update(archive).digest("hex") : "0".repeat(64);
      const file = id + "--" + sha256 + ".litzio-plugin.tgz";
      writeFileSync(path.join(listing, file), archive);
      await assert.rejects(stageBundle(listing, { id, name, version: null, file, targetPlatform: "any", sha256 }, stage),
        { code: entry ? "invalid_bundle" : "bundle_hash_mismatch" });
      assert.equal(readFileSync(sentinel, "utf8"), "unchanged");
      assert.deepEqual(fs.readdirSync(root).sort(), ["outside.txt", "source", "stage"]);
      if (!entry) assert.deepEqual(fs.readdirSync(stage), ["bundle.tgz"]);
    } finally { rmSync(stage, { recursive: true, force: true }); }
  });
});

test("folder publication detects native files by extension and header throughout the plugin", async t => {
  const { publishBundle } = await import("../server/plugins/plugin-catalog.ts");
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-bundle-native-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const plugin = { id: "fixture.native-bundle", name: "Native fixture", version: null,
    intro: null, usage: { screens: [], settings: [], secrets: [], fileActions: [], timeseriesReaders: [] } };
  const platform = process.platform + "-" + process.arch;
  const peHeader = Buffer.alloc(68);
  peHeader.write("MZ");
  peHeader.writeUInt32LE(64, 0x3c);
  peHeader.write("PE\0\0", 64);
  const pe = process.platform === "win32" ? readFileSync(path.join(process.env.SystemRoot!, "System32", "where.exe")) : peHeader;
  const notes = "MZ Notes for this cross-platform package\n";
  const assets = [
    ["runtime/python/_asyncio.pyd", pe, platform],
    ["node_modules/addon/build/Release/addon.node", "native extension", platform],
    ["nested/bin/runner", pe, platform],
    ["nested/bin/elf", Buffer.from("7f454c4600000000", "hex"), platform],
    ["nested/bin/mach", Buffer.from("feedfacf00000000", "hex"), platform],
    ["nested/bin/portable.wasm", Buffer.from("0061736d01000000", "hex"), "any"],
    ["guide.txt", notes, "any"],
    ["guide.txt", notes, "any", "any"],
  ] as const;
  for (const [file, data, expected, targetPlatform] of assets) await t.test(targetPlatform ? file + " with explicit platform" : file, async () => {
    const source = mkdtempSync(path.join(root, "source-"));
    const stage = mkdtempSync(path.join(root, "stage-"));
    const asset = path.join(stage, "plugin", file);
    fs.mkdirSync(path.dirname(asset), { recursive: true });
    writeFileSync(asset, data);
    if (expected !== "any") {
      await assert.rejects(publishBundle(source, stage, plugin, { targetPlatform: "any" }), { code: "invalid_platform" });
    }
    const published = await publishBundle(source, stage, plugin, targetPlatform ? { targetPlatform } : {});
    assert.equal(published.entry.targetPlatform, expected);
  });
});

test("GitHub publication accepts committed native binaries and guides missing build outputs", async t => {
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-github-native-"));
  const github = new FakeGitHub(), repo = github.repository("acme", "native");
  const publisher = new PluginHost(path.join(root, "publisher.json"), { github: new GitHubSource(await github.start()) });
  t.after(async () => {
    await Promise.all([publisher.close(), github.close()]);
    rmSync(root, { recursive: true, force: true });
  });
  const to = path.join(root, "source");
  fs.mkdirSync(to);
  const address = "https://github.com/acme/native/tree/main/plugin";
  const platform = process.platform + "-" + process.arch;
  const binary = process.platform === "win32" ? readFileSync(path.join(process.env.SystemRoot!, "System32", "where.exe")) : Buffer.from("4d5a000000000000", "hex");
  const publishedFiles = {
    "plugin/litzio-plugin.json": JSON.stringify({ id: "fixture.github-native", name: "Native fixture", version: "1", entry: "host.mjs", screen: "screen.jsx" }),
    "plugin/host.mjs": "export function activate(){return {operations:{},status:()=>({available:true,message:'Ready'}),dispose(){}}}",
    "plugin/screen.jsx": "export default function Screen(){return null}",
    "plugin/bin/runner.exe": binary,
  };
  const publish = async (targetPlatform?: string) => await publisher.invoke("publish", { input: address, to, ...(targetPlatform ? { targetPlatform } : {}) }) as any;
  repo.push("main", publishedFiles);
  assert.equal((await publish("any")).code, "invalid_platform");
  const explicit = await publish(platform);
  assert.equal(explicit.receipt.outcome, "success", JSON.stringify(explicit));
  const inferred = await publish();
  assert.equal(inferred.entry.targetPlatform, platform);
  assert.equal(inferred.entry.sha256, explicit.entry.sha256);
  const { stageBundle } = await import("../server/plugins/plugin-catalog.ts");
  const stage = path.join(root, "received");
  fs.mkdirSync(stage);
  const plugin = await stageBundle(to, inferred.entry, stage);
  assert.deepEqual(readFileSync(path.join(plugin, "bin", "runner.exe")), binary);
  assert.equal((await publisher.invoke("install", { source: address }) as any).receipt.outcome, "success");

  const { "plugin/host.mjs": _entry, ...missingEntry } = publishedFiles;
  repo.push("main", missingEntry);
  const missing = await publish(platform);
  assert.equal(missing.code, "build_required");
  assert.match(missing.error, /build the plugin and publish its output folder/);
  const installed = await publisher.invoke("publish", { installed: "fixture.github-native", to }) as any;
  assert.equal(installed.receipt.outcome, "success");
  assert.equal(installed.entry.sha256, inferred.entry.sha256, "the newer branch head must never substitute for the applied commit");
  await publisher.invoke("source-add", { source: to });
  const publication = async () => (await publisher.invoke("source-publications", { source: to }) as any).publications["fixture.github-native"];
  assert.equal((await publication()).originChanged, false);
  github.failures.set(/commits\//, { status: 503 });
  assert.deepEqual(await publication(), { available: false });
});

test("a stalled source read returns within the Host deadline while the OS call is still pending", async t => {
  const { catalogDeadline, readCatalog } = await import("../server/plugins/plugin-catalog.ts");
  let finish!: (value: string) => void;
  const pending = new Promise<string>(resolve => { finish = resolve; });
  await assert.rejects(catalogDeadline(pending, 5), { code: "source_timeout" });
  finish("late");
  assert.equal(await pending, "late");

  const source = testDirectory(t, "litzio-stalled-source-");
  writeFileSync(path.join(source, "plugins.json"), JSON.stringify({ formatVersion: 1, plugins: [] }));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  // AbortSignal.timeout normally uses an internal clock outside the fake timers.
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  });
  const streams = t.mock.method(fs, "createReadStream");
  const stalled = Promise.withResolvers<() => void>();
  const read = fs.read;
  const fault = t.mock.method(fs, "read", (...args: Parameters<typeof read>) => {
    stalled.resolve(() => read(...args));
  });
  syncBuiltinESMExports();
  try {
    const result = readCatalog(source).then(() => "success", error => error.code);
    const release = await stalled.promise;
    const stream = streams.mock.calls[0]!.result!;
    const closed = new Promise<void>(resolve => stream.once("close", resolve));
    try {
      t.mock.timers.tick(15_000);
      assert.equal(await Promise.race([result, new Promise(resolve => setImmediate(resolve, "pending"))]), "source_timeout");
      assert.ok(stream.destroyed);
    } finally {
      fault.mock.restore();
      release();
      await closed;
      assert.ok(stream.closed);
    }
  } finally {
    streams.mock.restore();
    syncBuiltinESMExports();
  }
});

test("folder source readers see a complete catalog while a new bundle is being published", async t => {
  const { publishBundle, readCatalog } = await import("../server/plugins/plugin-catalog.ts");
  const root = mkdtempSync(path.join(os.tmpdir(), "litzio-bundle-catalog-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, "source");
  fs.mkdirSync(source);
  const plugin = { id: "fixture.catalog-read", name: "Catalog read fixture", version: "1",
    intro: null, usage: { screens: [], settings: [], secrets: [], fileActions: [], timeseriesReaders: [] } };
  const prepare = (name: string) => {
    const directory = path.join(root, name);
    fs.mkdirSync(path.join(directory, "plugin"), { recursive: true });
    writeFileSync(path.join(directory, "plugin", "data"), name);
    return directory;
  };
  const first = await publishBundle(source, prepare("first"), plugin, {});
  const before = fs.readdirSync(source).sort();
  const index = path.join(source, "plugins.extensions.json");
  assert.deepEqual(JSON.parse(readFileSync(index, "utf8")).plugins[0].extensions, []);
  fs.unlinkSync(index);
  mkdirSync(index);
  await assert.rejects(publishBundle(source, prepare("failed"), plugin, {}));
  assert.deepEqual(fs.readdirSync(source).sort(), before);
  assert.equal((await readCatalog(source)).plugins[0]?.sha256, first.entry.sha256);
  rmdirSync(index);
  let whileCopying: Promise<Awaited<ReturnType<typeof readCatalog>>> | undefined;
  const second = await publishBundle(source, prepare("second"), plugin, {}, undefined, bytes => {
    if (bytes === 0) whileCopying = readCatalog(source);
  });
  const observed = (await whileCopying)?.plugins[0]?.sha256;
  assert.ok(observed === first.entry.sha256 || observed === second.entry.sha256);
  assert.equal((await readCatalog(source)).plugins[0]?.sha256, second.entry.sha256);
});

test("compound file actions match full dotted suffixes and prefer the most specific default candidate", async () => {
  const { fileActionMatchDepth, matchesFileAction } = await import("../shared/plugin-file-actions.ts");
  const { defaultViewFileActions, viewFileActions } = await import("../src/views/view-file-actions.ts");
  const makeAction = (id: string, extensions: string[], openByDefault = true) => ({
    id, label: id, icon: "FileText" as const, extensions, screenId: "main" as const, openByDefault,
  });
  const excalidraw = makeAction("draw", [".excalidraw.svg"]);
  const svg = makeAction("svg", [".svg"]);
  const tarGz = makeAction("targz", [".tar.gz"]);
  const gz = makeAction("gz", [".gz"]);

  assert.equal(fileActionMatchDepth(excalidraw, "C:\\docs\\Flow.EXCALIDRAW.SVG"), 2);
  assert.equal(fileActionMatchDepth(excalidraw, "/docs/myexcalidraw.svg"), 0);
  assert.equal(fileActionMatchDepth(excalidraw, "/docs/.excalidraw.svg"), 0);
  assert.equal(fileActionMatchDepth(svg, "/docs/.svg"), 0);
  assert.equal(fileActionMatchDepth(svg, "/docs/Flow.excalidraw.svg"), 1);
  assert.equal(matchesFileAction(excalidraw, "/docs/a.b.excalidraw.svg"), true);
  assert.equal(fileActionMatchDepth(makeAction("both", [".svg", ".excalidraw.svg"]), "/docs/Flow.excalidraw.svg"), 2);
  assert.equal(fileActionMatchDepth(makeAction("both", [".svg", ".excalidraw.svg"]), "/docs/Plain.svg"), 1);

  const screen = (plugin: string, fileActions: ReturnType<typeof makeAction>[]) => ({
    id: "main", plugin, title: plugin, icon: "FileText", entry: "screen.jsx", primary: true, fileActions,
  });
  const screens = [
    screen("alpha.draw", [excalidraw]),
    screen("beta.svg", [svg]),
    screen("gamma.archive", [gz, tarGz]),
  ];

  // Context menu lists all matching actions; image default open (minDepth 2) accepts only compound extensions.
  assert.deepEqual(viewFileActions(screens, "/docs/Flow.excalidraw.svg").map(entry => entry.screen.plugin), ["alpha.draw", "beta.svg"]);
  assert.deepEqual(defaultViewFileActions(screens, "/docs/Flow.excalidraw.svg", 2).map(entry => entry.screen.plugin), ["alpha.draw"]);
  assert.deepEqual(defaultViewFileActions(screens, "/docs/Plain.svg", 2), []);
  // More specific compound extension beats less specific default for regular files.
  assert.deepEqual(defaultViewFileActions(screens, "/docs/backup.tar.gz", 1).map(entry => entry.action.id), ["targz"]);
  assert.deepEqual(defaultViewFileActions(screens, "/docs/notes.gz", 1).map(entry => entry.action.id), ["gz"]);
  // Tied specificity preserves all matching candidates for the plugin chooser.
  const tied = [...screens, screen("zeta.draw", [makeAction("draw", [".excalidraw.svg"])])];
  assert.deepEqual(defaultViewFileActions(tied, "/docs/Flow.excalidraw.svg", 2).map(entry => entry.screen.plugin), ["alpha.draw", "zeta.draw"]);
});

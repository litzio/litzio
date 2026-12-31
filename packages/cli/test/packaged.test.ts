import { listenForFetch } from "../../../test/helpers/fetch-server.ts";
import { verifyExternalPlugin } from "../../../test/helpers/external-plugin.ts";
import assert from "node:assert/strict";
import { execSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after, describe } from "node:test";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const phaseTimeout = 60_000;

// npm and the daemon can print roots, registry URLs and credentials. Keep only known markers.
function npmProgress(directory: string) {
  try {
    const latest = readdirSync(directory).filter(name => name.endsWith("-debug-0.log")).sort().at(-1);
    if (!latest) return [];
    const log = readFileSync(path.join(directory, latest), "utf8");
    return log.match(/\btiming (?:idealTree|reify|command:install|install|npm)(?::(?:#root|userRequests|unpack|build))? Completed in \d+ms\b|\berror code E[A-Z_]{2,24}\b/g)?.slice(-8) ?? [];
  } catch { return null; } // Missing or unfinished logs must not obscure the timeout.
}

async function freePort(): Promise<number> {
  const server = createServer();
  await listenForFetch(server);
  const address = server.address(); assert.ok(address && typeof address !== "string");
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return address.port;
}

async function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit"); child.kill("SIGTERM");
  const timeout = setTimeout(() => child.kill("SIGKILL"), 7_000);
  try { await exited; } finally { clearTimeout(timeout); }
}

// Installation and Host integration keep separate 60s budgets but share one install and Host.
// Queue measurements and the preserved contract: docs/reviews/windows-packed-cli-budget-2026-11.md.
describe("the packed CLI outside the checkout using Node alone", { concurrency: false }, () => {
  const started = performance.now(); let previous = started;
  let lastCompleted = "";
  const timing = (stage: string) => {
    const now = performance.now();
    console.log(JSON.stringify({ stage, milliseconds: Math.round(now - previous), totalMilliseconds: Math.round(now - started) }));
    previous = now;
    lastCompleted = stage;
  };
  const archive = readdirSync(dist).find(name => name.endsWith(".tgz"));
  assert.ok(archive, "Run pnpm --filter @litzio/cli package first");
  const scratch = mkdtempSync(path.join(tmpdir(), "litzio-packed-"));
  const install = path.join(scratch, "install"), cwd = path.join(scratch, "unrelated cwd");
  const a = path.join(scratch, "문서 A"), b = path.join(scratch, "documents B");
  for (const folder of [install, cwd, a, b]) mkdirSync(folder);
  const env: NodeJS.ProcessEnv = { ...process.env, LITZIO_DATA_DIR: path.join(scratch, "data"), LITZIO_PLUGINS_SETTINGS_FILE: path.join(scratch, "plugins.json"), LITZIO_DAEMON_DIR: path.join(scratch, "daemon"), LITZIO_ASSISTANT_CWD: path.join(scratch, "assistant"), LITZIO_ASSISTANT_SETTINGS_FILE: path.join(scratch, "assistant.json"), LITZIO_RESET_DIR: path.join(scratch, "reset-guard") };
  writeFileSync(path.join(scratch, "plugins.json"), JSON.stringify({ "fixture.isolated": {
    registrationId: randomUUID(), directory: path.join(scratch, "absent-plugin"), digest: "0".repeat(64),
    enabled: false, settings: {}, operationNames: [],
  } }));
  delete env.NODE_PATH; delete env.NODE_OPTIONS;
  env.npm_config_logs_dir = path.join(scratch, "npm-logs");
  const entry = path.join(install, "node_modules/@litzio/cli/cli.mjs");
  let installedReady = false;
  let child: ChildProcess | undefined;
  after(async () => {
    if (child) await stop(child);
    timing("host-stop");
    if (process.env.LITZIO_PACKAGED_RETAIN !== "1") rmSync(scratch, { recursive: true, force: true });
    timing("cleanup");
  }, { timeout: 15_000 });

  test("installs offline and runs the installed shim and Node document commands", { timeout: phaseTimeout }, () => {
    const installStarted = performance.now();
    let exceededAt: string | undefined;
    const installedStep = (stage: string) => {
      if (performance.now() - installStarted >= phaseTimeout) exceededAt ??= stage;
      timing(stage);
    };
    // Declare the dependency up front to avoid resolving the same tarball twice during idealTree.
    // Anchor npm here even when an ancestor of the OS temp directory is another npm project.
    writeFileSync(path.join(install, "package.json"), JSON.stringify({ name: "litzio-package-test", private: true, dependencies: { "@litzio/cli": "file:./artifact.tgz" } }));
    copyFileSync(path.join(dist, archive), path.join(install, "artifact.tgz"));
    console.log(JSON.stringify({ platform: process.platform, node: process.version, npm: execSync("npm --version", {cwd: install, env, encoding:"utf8"}).trim() }));
    installedStep("prepare-install");
    execSync("npm install --ignore-scripts --no-audit --no-fund --offline --timing", { cwd: install, env, stdio: "pipe" });
    installedStep("offline-npm-install");
    const npmTiming = readdirSync(env.npm_config_logs_dir!).find(file => file.endsWith("-timing.json"));
    assert.ok(npmTiming,"npm --timing must produce install diagnostics");
    const timers = JSON.parse(readFileSync(path.join(env.npm_config_logs_dir!,npmTiming),"utf8")).timers;
    console.log(JSON.stringify({stage:"npm-install-timers",milliseconds:Object.fromEntries(["idealTree:userRequests","idealTree:#root","reify:unpack","command:install"].map(key=>[key,timers[key]]))}));
    const bin = process.platform === "win32" ? ".\\node_modules\\.bin\\litzio.cmd" : "./node_modules/.bin/litzio";
    assert.match(execSync(`${bin} help daemon`, { cwd: install, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), /--root/);
    installedStep("installed-command-shim");
    const installed = JSON.parse(readFileSync(path.join(install, "node_modules/@litzio/cli/package.json"), "utf8"));
    assert.equal(installed.dependencies, undefined, "No runtime install should fetch dependencies");
    const version = spawnSync(process.execPath, [entry, "--version"], { cwd, env, encoding: "utf8" });
    assert.equal(version.status, 0, version.stderr);
    assert.equal(version.stderr, "");
    assert.match(version.stdout, new RegExp(`^litzio ${installed.version.replaceAll(".", "\\.")} \\((?:[a-f0-9]{12,40}|unknown)\\)\\n$`));
    for (const folder of [a, b]) writeFileSync(path.join(folder, "document.md"), "---\nlitzio: 1\n---\n\n# Title\n\nAlpha.\n");
    const checked = spawnSync(process.execPath, [entry, "check", path.join(a, "document.md")], { cwd, env, encoding: "utf8" });
    assert.equal(checked.status, 0, checked.stderr);
    const formatted = spawnSync(process.execPath, [entry, "format", path.join(a, "document.md")], { cwd, env, encoding: "utf8" });
    assert.equal(formatted.status, 0, formatted.stderr);
    installedStep("node-version-check-format");
    // Synchronous npm/CLI work can keep the watchdog timer from running before this test returns.
    assert.ok(performance.now() - installStarted < phaseTimeout,
      `Offline installation and CLI commands exceeded their 60s test budget at ${exceededAt ?? lastCompleted}`);
    installedReady = true;
  });

  test("serves both roots with the shipped plugin SDK, screen tools and Save", { timeout: phaseTimeout }, async t => {
    assert.ok(installedReady, "The offline installation and command contract must pass before starting the Host");
    const tools = path.join(scratch,"data/plugins/.npm-cache");
    let output = "", errors = "", stage = "host-start";
    // node:test cancels the pending await on timeout. Report before suite cleanup stops the Host.
    t.after(() => {
      if (!stage) return;
      let cache: string[] = [];
      try { cache = readdirSync(tools); } catch { /* not prepared yet */ }
      console.error(JSON.stringify({
        interrupted: stage, lastCompleted, millisecondsSinceCompletion: Math.round(performance.now() - previous),
        stdout: output.match(/daemon starting|Litzio HTTP:|Allowed folders:|daemon stopping|daemon stopped/g)?.slice(-8) ?? [],
        stderr: errors.match(/unhandled rejection|uncaught exception|daemon stop failed|\b(?:EACCES|EPERM|ENOENT|ETIMEDOUT|ECONNRESET|ENOSPC|EADDRINUSE)\b/g)?.slice(-8) ?? [],
        stderrBytes: Buffer.byteLength(errors),
        extractingNpm: cache.some(name => name.startsWith(".npm-")),
        preparedNpm: cache.some(name => name.startsWith("npm-")),
        pluginNpm: npmProgress(path.join(scratch, "plugin-npm/logs")),
      }));
    });
    const port = await freePort(), url = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, [entry, "daemon", "run", "--channel", "development", "--port", String(port), "--root", a, "--root", b], { cwd, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    child.stderr!.on("data", data => { errors += data; });
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`Startup timed out: ${output}\n${errors}`)), 15_000);
      child!.once("error", error => { clearTimeout(timeout); reject(error); });
      child!.once("exit", code => { clearTimeout(timeout); reject(new Error(`CLI exited ${code}: ${errors}`)); });
      child!.stdout!.on("data", data => { output += data; if (output.includes("Litzio HTTP:")) { clearTimeout(timeout); resolve(); } });
    });
    assert.equal((await fetch(url)).status, 200);
    timing("host-start");
    stage = "external-plugin";
    assert.equal(existsSync(path.join(path.dirname(entry),"npm.tar.gz")),true);
    assert.equal(existsSync(path.join(path.dirname(entry),"npm")),false);
    assert.equal(existsSync(path.join(scratch,"data/plugins/.npm-cache")),false,"Ordinary Host use must not extract npm");
    await verifyExternalPlugin(url, a, path.dirname(entry), timing);
    timing("external-plugin-complete");
    stage = "plugins-assets-roots";
    assert.equal(readdirSync(tools).filter(name=>name.startsWith("npm-")).length,1,"Dependencies must prepare the bundled npm cache");
    const plugins = (await (await fetch(url + "/api/plugins")).json()).plugins;
    assert.ok(plugins.some((p: any) => p.id === "fixture.isolated"));
    const notices = await fetch(url + "/licenses/THIRD_PARTY_LICENSES.txt");
    assert.equal(notices.status, 200);
    assert.match(notices.headers.get("content-type") ?? "", /text\/plain/);
    assert.match(await notices.text(), /Tiptap GmbH/);
    assert.deepEqual((await (await fetch(url + "/api/document")).json()).allowedRoots, [a, b]);
    // A missing native library or an incompatible bundled import fails only on first query.
    stage = "duckdb-query";
    const csv = path.join(a, "samples.csv");
    writeFileSync(csv, "Elapsed,value\n0,3\n1,5\n");
    const measured = await fetch(url + "/api/timeseries", {
      method: "POST", headers: { Origin: url, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "measure", path: csv, start: 0, end: 2, signals: ["value"] }),
    });
    assert.equal(measured.status, 200);
    assert.equal((await measured.json()).groups[0].data[0].mean, 4);
    timing("duckdb-query");
    stage = "assistant-environment";
    // The distributed daemon must regenerate the exact bundled Markdown, outside the checkout.
    const environmentResponse = await fetch(url + "/api/assistant/environment");
    assert.equal(environmentResponse.status, 200);
    const environment = await environmentResponse.json();
    assert.equal(readFileSync(environment.instructions, "utf8"), readFileSync(new URL("../../../apps/editor/server/assistant/AGENTS.md", import.meta.url), "utf8"));
    assert.equal(readFileSync(path.join(environment.cwd, ".agents/skills/litzio-guide/SKILL.md"), "utf8"), readFileSync(new URL("../../../apps/editor/server/assistant/litzio-guide/SKILL.md", import.meta.url), "utf8"));
    assert.equal(readFileSync(path.join(environment.cwd, ".agents/skills/litzio-workflows/SKILL.md"), "utf8"), readFileSync(new URL("../../../apps/editor/server/assistant/litzio-workflows/SKILL.md", import.meta.url), "utf8"));
    for (const folder of [a, b]) {
      stage = folder === a ? "save-root-a" : "save-root-b";
      const file = path.join(folder, "document.md");
      const loaded = await (await fetch(url + `/api/document?${new URLSearchParams({ path: file })}`)).json();
      const response = await fetch(url + "/api/document", { method: "POST", headers: { Origin: url, "Content-Type": "application/json" },
        body: JSON.stringify({ path: file, revision: loaded.revision, base: { source: loaded.source },
          paragraphs: [{ path: [2], content: [{ kind: "text", text: "Packed save." }] }] }) });
      assert.equal(response.status, 200, await response.text());
      assert.equal(readFileSync(file, "utf8"), "---\nlitzio: 1\n---\n\n# Title\n\nPacked save.\n");
    }
    timing("bundled-plugins-assets-environment-two-root-save");
    stage = "daemon-lock-conflict";
    const conflict = spawnSync(process.execPath, [entry, "daemon", "run", "--channel", "development", "--port", String(port), "--root", a], { cwd, env, encoding: "utf8", timeout: 10_000 });
    assert.notEqual(conflict.status, 0);
    assert.match(conflict.stderr, /Daemon lock exists/);
    timing("daemon-lock-conflict");
    stage = "host-stop";
    await stop(child);
    stage = "confirm-host-stopped";
    await assert.rejects(fetch(url), /fetch failed/);
    stage = "";
  });
});

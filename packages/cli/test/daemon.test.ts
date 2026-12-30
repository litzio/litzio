import { removeTestDirectory } from "../../../test/helpers/test-directory.ts";
import { hostIdentity } from "../../../apps/editor/server/host-identity.ts";
import { DAEMON_PROTOCOL } from "../../../apps/editor/server/daemon-protocol.ts";
import { DAEMON_INSTANCE_HEADER } from "../../../apps/editor/shared/daemon-version.ts";
import { DesktopDaemon } from "../../../apps/desktop/src/daemon-client.ts";
import { once } from "node:events";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import childProcess, { execFileSync, spawn } from "node:child_process";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import { createServer } from "node:net";
import { createServer as createHttpServer } from "node:http";
import { CliDiagnostics } from "../../../test/helpers/cli-diagnostics.ts";
import { discoverDaemonForStart, prepareDaemonStart, acquireDaemonLock, processStart, prepareDaemonDirectory, reclaimStaleDaemon, daemonPort, readDaemonRecord, stopDaemon, systemRootEnvironment, type DaemonRecord } from "../../../apps/editor/server/daemon-state.ts";

test("daemon CLI keeps one local instance, rejects occupied ports and warns for unrestricted remote mode", async t => {
  const userA = "sid:S-1-5-21-111-222-333-1001", userB = "sid:S-1-5-21-111-222-333-1002";
  const channels = ["stable", "beta", "development"] as const;
  const userPorts = [userA, userB].flatMap(user => channels.map(channel => daemonPort(channel, user)));
  assert.equal(new Set(userPorts).size, userPorts.length, "different Windows users/channels must not all use machine-wide channel ports");
  for (const channel of channels) {
    assert.ok(daemonPort(channel, userA) >= 20000 && daemonPort(channel, userA) <= 44575);
  }
  const started = Date.now(), base = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-daemon-"));
  const entry = path.join(base, "cli.mjs"), state = path.join(base, "state");
  const env = { ...process.env, LITZIO_DATA_DIR: path.join(base, "data"), LITZIO_PLUGINS_SETTINGS_FILE: path.join(base, "data", "plugins.json"), LITZIO_DAEMON_DIR: state,
    LITZIO_ASSISTANT_CWD: path.join(base, "assistant"), LITZIO_ASSISTANT_SETTINGS_FILE: path.join(base, "ai.json") };
  const execute = (args: string[], inspect?: () => Promise<void>) => new Promise<{ code: number | null; stdout: string; stderr: string; failureDiagnostics: () => string }>((resolve, reject) => {
    const diagnostics = new CliDiagnostics(args);
    const child = spawn(process.execPath, [entry, "daemon", ...args, "--channel", "development"], { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    diagnostics.observe(child);
    // A startup/inspection regression must fail rather than leave a foreground listener/test hanging.
    let timedOut = false;
    let deadlineState: unknown;
    const timer = setTimeout(() => {
      timedOut = true; diagnostics.mark("timeout", { pid: child.pid, exitCode: child.exitCode, signalCode: child.signalCode });
      deadlineState = diagnostics.snapshot(directory);
      // Emit before killing: inherited pipes may prevent close from ever arriving.
      console.error(diagnostics.format(stdout, stderr, { deadline: deadlineState, exitAndClose: "see events; absent means not observed yet" }));
      child.kill();
    }, 15_000);
    let stdout = "", stderr = "", inspection: Promise<void> | undefined, inspectionError: unknown;
    let readyOutput = false;
    child.stdout.on("data", data => {
      stdout += data;
      if (!readyOutput && (stdout.includes("Litzio HTTP:") || stdout.includes('"state":"running"'))) {
        readyOutput = true; diagnostics.mark("ready output");
      }
      if (inspect && !inspection && stdout.includes("Litzio HTTP:")) inspection = inspect().catch(error => { inspectionError = error; child.kill(); });
    });
    child.stderr.on("data", data => { stderr += data; });
    child.once("error", error => {
      clearTimeout(timer); diagnostics.mark("error", error.message);
      reject(new Error(diagnostics.format(stdout, stderr, diagnostics.snapshot(directory)), { cause: error }));
    });
    child.once("close", async code => {
      clearTimeout(timer); await inspection;
      if (inspectionError) reject(new Error(diagnostics.format(stdout, stderr, diagnostics.snapshot(directory)), { cause: inspectionError }));
      else if (timedOut) reject(new Error(`CLI did not exit: ${args.join(" ")}\n${diagnostics.format(stdout, stderr, { deadline: deadlineState, closed: diagnostics.snapshot(directory) })}`));
      else resolve({ code, stdout, stderr, failureDiagnostics: () => diagnostics.format(stdout, stderr, diagnostics.snapshot(directory)) });
    });
  });
  const previousState = process.env.LITZIO_DAEMON_DIR;
  process.env.LITZIO_DAEMON_DIR = state;
  const directory = path.join(state, "development");
  let stopped = false;
  let owned: DaemonRecord | undefined;
  try {
    // Real CLI dispatch + detached subprocess/IPC + TCP cannot be proved by in-process lock tests.
    // Use a tiny static Editor fixture; production Save/Reload remains in the existing browser test.
    fs.mkdirSync(path.join(base, "editor")); fs.writeFileSync(path.join(base, "editor/index.html"), "<!doctype html><title>Fixture</title>");
    await build({ entryPoints: [fileURLToPath(new URL("../src/cli.ts", import.meta.url))], outfile: entry, bundle: true, platform: "node", format: "esm", logLevel: "silent",
      // This lifecycle fixture uses the installed native module. The offline package test
      // separately loads the relocated addon from the real CLI distribution.
      plugins: [{
        name: "installed-duckdb",
        setup(builder) {
          const editor = createRequire(new URL("../../../apps/editor/package.json", import.meta.url));
          builder.onResolve({ filter: /^@duckdb\/node-api$/ }, ({ path }) =>
            ({ path: pathToFileURL(editor.resolve(path)).href, external: true }));
        },
      }],
      define: {
        __LITZIO_CLI_BUILD__: JSON.stringify({ version: "test-version", desktop: false, commit: "test" }),
        // Match the production CLI build: relocated bundles have no source Markdown files.
        __LITZIO_ASSISTANT_INSTRUCTIONS__: JSON.stringify(fs.readFileSync(new URL("../../../apps/editor/server/assistant/AGENTS.md", import.meta.url), "utf8")),
        __LITZIO_ASSISTANT_GUIDE__: JSON.stringify(fs.readFileSync(new URL("../../../apps/editor/server/assistant/litzio-guide/SKILL.md", import.meta.url), "utf8")),
        __LITZIO_ASSISTANT_TIMESERIES__: JSON.stringify(fs.readFileSync(new URL("../../../apps/editor/server/assistant/litzio-timeseries/SKILL.md", import.meta.url), "utf8")),
        __LITZIO_ASSISTANT_WORKFLOWS__: JSON.stringify(fs.readFileSync(new URL("../../../apps/editor/server/assistant/litzio-workflows/SKILL.md", import.meta.url), "utf8")),
      },
      banner: { js: 'import {createRequire as __testCreateRequire} from "node:module"; const require=__testCreateRequire(import.meta.url);' } });
    await t.test("status reads a missing account from the verified daemon instance", async () => {
      const runAs = "FixtureUser";
      const health = { pid: process.pid, startedAt: new Date().toISOString(), instanceId: "fixture", processStartedAt: "fixture",
        daemonHome: directory, executable: process.execPath, roots: [], nonLoopback: false, launcher: "cli-run",
        productVersion: "test-version", protocolVersion: DAEMON_PROTOCOL, screenInstanceGuard: true };
      let capabilityInstance = health.instanceId;
      const server = createHttpServer((req, res) => {
        res.setHeader("Content-Type", "application/json");
        if (req.url === "/daemon/health") { res.end(JSON.stringify(health)); return; }
        if (req.url === "/api/host-capabilities" && req.headers[DAEMON_INSTANCE_HEADER] === capabilityInstance) {
          res.end(JSON.stringify({ identity: { runAs } })); return;
        }
        res.statusCode = 409;
        res.end(JSON.stringify({ error: "Host connection changed." }));
      });
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const discovery = path.join(directory, "instance.json");
      try {
        fs.mkdirSync(directory, { recursive: true });
        fs.writeFileSync(discovery, JSON.stringify({ ...health, url: `http://127.0.0.1:${address.port}` }));
        const status = async () => {
          const result = await execute(["status", "--json"]);
          assert.equal(result.code, 0, result.stderr);
          const body = JSON.parse(result.stdout);
          assert.equal(body.state, "running");
          return body;
        };
        assert.deepEqual((await status()).identity, { runAs });
        capabilityInstance = "replacement";
        assert.equal((await status()).identity, undefined);
      } finally {
        fs.rmSync(discovery, { force: true });
        await new Promise<void>(resolve => server.close(() => resolve()));
      }
    });
    await t.test("losing Desktop while sending ready releases discovery and lock", async () => {
      // Hold the child's event loop across the parent's disconnect, as a synchronous OS lookup can.
      const gate = path.join(base, "before-ready.cjs"), disconnected = path.join(base, "disconnected");
      fs.writeFileSync(gate, `
        const send = process.send.bind(process);
        process.send = (...args) => {
          send("sending ready");
          const wait = new Int32Array(new SharedArrayBuffer(4));
          while (!require("node:fs").existsSync(${JSON.stringify(disconnected)})) Atomics.wait(wait, 0, 0, 10);
          return send(...args);
        };
      `);
      const child = spawn(process.execPath, ["--require", gate, entry, "daemon", "run", "--channel", "development"], {
        env: { ...env, LITZIO_DESKTOP_DAEMON: "1" }, windowsHide: true, stdio: ["ignore", "ignore", "pipe", "ipc"],
      });
      const timer = setTimeout(() => child.kill(), 15_000);
      let errors = "";
      child.stderr!.on("data", chunk => { errors += chunk; });
      const exit = once(child, "exit");
      try {
        const [stage] = await Promise.race([once(child, "message"), exit]);
        assert.equal(stage, "sending ready", errors);
        assert.equal(readDaemonRecord(directory)?.pid, child.pid);
        child.disconnect();
        fs.writeFileSync(disconnected, "");
        assert.equal((await exit)[0], 0, errors);
        assert.equal(readDaemonRecord(directory), undefined);
        assert.equal(fs.existsSync(path.join(directory, "daemon.lock")), false);
      } finally {
        clearTimeout(timer);
        if (child.exitCode === null && child.signalCode === null) { child.kill(); await exit; }
      }
    });
    const results = await Promise.all([execute(["start"]), execute(["start"])]);
    for (const result of results) {
      assert.equal(result.code, 0, result.code === 0 ? result.stderr : result.failureDiagnostics());
      // Outside node_modules, Node reports deprecated builtins used by the bundle.
      assert.doesNotMatch(result.stderr, /DEP0040|punycode/i);
    }
    const first = JSON.parse(results[0].stdout), second = JSON.parse(results[1].stdout);
    assert.equal(first.instanceId, second.instanceId); assert.equal(first.pid, second.pid);
    assert.equal(first.url, `http://127.0.0.1:${daemonPort("development")}`);
    assert.equal((await fetch(first.url + "/api/document")).status, 200);
    const document = path.join(base, "requirements.md"), input = path.join(base, "highlights.json");
    fs.writeFileSync(document, "# Requirements\n\nThe controller SHALL NOT trip.\n");
    fs.writeFileSync(input, JSON.stringify({ name: "Requirements", path: document,
      words: [{ text: "shall", color: "blue" }, { text: "shall not", color: "red" }] }));
    const highlightOutput = (...args: string[]) => execFileSync(process.execPath,
      [entry, "highlight-sets", ...args, "--host", first.url, "--json"], { env, encoding: "utf8", windowsHide: true, timeout: 15_000 });
    const highlights = (...args: string[]) => JSON.parse(highlightOutput(...args));
    const created = highlights("create", "--file", input).receipt;
    assert.equal(created.outcome, "success");
    assert.equal(created.after.set.words.length, 2);
    const selected = highlights("list", "--path", document);
    assert.equal(selected.document.effective, created.after.set.id);
    assert.equal(selected.revision, created.revision);
    const pdf = path.join(base, "requirements.pdf");
    const pdfBytes = Buffer.from("%PDF-1.7\n");
    fs.writeFileSync(pdf, pdfBytes);
    const applied = highlights("apply", pdf, created.after.set.id).receipt;
    assert.equal(applied.outcome, "success");
    assert.equal(applied.after.choice, created.after.set.id);
    assert.deepEqual(fs.readFileSync(pdf), pdfBytes);
    const exchange = path.join(base, "exchange.json");
    const definition = { name: created.after.set.name, words: created.after.set.words };
    assert.deepEqual(highlights("export", created.after.set.id), definition);
    assert.equal(highlightOutput("export", created.after.set.id, "--out", exchange), "");
    assert.deepEqual(JSON.parse(fs.readFileSync(exchange, "utf8")), definition);
    const fileCopy = highlights("import", "--file", exchange).receipt.after.set;
    assert.notEqual(fileCopy.id, created.after.set.id);
    assert.deepEqual(fileCopy.words, definition.words);
    const presetList = highlights("presets");
    assert.deepEqual(presetList, [{ id: "english-standards", name: "English standards" }]);
    const preset = highlights("presets", presetList[0].id);
    const { id: presetCopyId, ...presetCopy } = highlights("import", "--preset", presetList[0].id).receipt.after.set;
    assert.notEqual(presetCopyId, presetList[0].id);
    assert.deepEqual(presetCopy, preset);
    assert.equal(fs.readFileSync(document, "utf8"), "# Requirements\n\nThe controller SHALL NOT trip.\n");
    const duplicate = JSON.parse(execFileSync(process.execPath,
      [entry, "duplicate", document, "--root", base, "--host", first.url, "--json"],
      { env, encoding: "utf8", windowsHide: true, timeout: 15_000 }));
    assert.notEqual(duplicate.path, document);
    assert.deepEqual(fs.readFileSync(duplicate.path), fs.readFileSync(document));
    const sourceFolderRoute = first.url + "/daemon/plugin-source-folder";
    const protocolHeaders = { "X-Litzio-Protocol": DAEMON_PROTOCOL };
    const sourceFolder = await fetch(sourceFolderRoute, { headers: protocolHeaders });
    assert.equal(sourceFolder.status, 200);
    assert.deepEqual(await sourceFolder.json(), { directory: path.join(env.LITZIO_DATA_DIR, "plugins"), instanceId: first.instanceId });
    assert.equal(fs.existsSync(path.join(env.LITZIO_DATA_DIR, "plugins")), false, "Daemon lookup does not create the source folder");
    assert.equal((await fetch(sourceFolderRoute + "?directory=other", { headers: protocolHeaders })).status, 404);
    const status = await execute(["status", "--json"]); assert.equal(status.code, 0, status.stderr);
    assert.equal(status.stderr, "");
    assert.equal(JSON.parse(status.stdout).instanceId, first.instanceId);
    assert.equal(JSON.parse(status.stdout).launcher, "cli-start");
    const identity = await hostIdentity();
    assert.deepEqual(JSON.parse(status.stdout).identity, identity);
    assert.ok((await execute(["status"])).stdout.includes(identity.runAs));
    assert.match((await execute(["status"])).stdout, /Run as/);
    assert.match((await execute(["status"])).stdout, /Launcher\s+cli-start/);
    assert.equal((await execute(["stop"])).code, 1);
    const record = readDaemonRecord(directory)!;
    owned = record;
    fs.writeFileSync(path.join(directory, "instance.json"), JSON.stringify({ ...record, startedAt: new Date(0).toISOString() }));
    const refused = await execute(["stop", "--confirm"]);
    assert.equal(refused.code, 1); assert.match(refused.stderr, /identity changed/);
    fs.writeFileSync(path.join(directory, "instance.json"), JSON.stringify(record));
    const attached = new DesktopDaemon("development", process.execPath, entry);
    await attached.connect();
    assert.equal(attached.health.launcher, "cli-start");
    if (process.platform === "win32") {
      const timeout = async () => { throw new DOMException("Timeout", "TimeoutError"); };
      const probe = t.mock.method(globalThis, "fetch", timeout);
      try {
        await assert.rejects(attached.check(), /Timeout/);
        await assert.rejects(attached.connect(record.instanceId), /Cannot verify/, "one failed check cannot authorize a restart");
        probe.mock.mockImplementation(async () => Response.json({ error: "Daemon protocol mismatch." }, { status: 409 }));
        assert.equal(await attached.restartTarget(), undefined, "a protocol refusal is a response");
        probe.mock.mockImplementation(timeout);
        await assert.rejects(attached.check(), /Timeout/);
        assert.equal(await attached.restartTarget(), record.instanceId);
        // A healthy response withdraws the offer even if an older probe times out later.
        let expire!: () => void;
        probe.mock.mockImplementationOnce(() => new Promise<Response>((_, reject) => {
          expire = () => reject(new DOMException("Timeout", "TimeoutError"));
        }));
        const pending = attached.restartTarget();
        probe.mock.mockImplementationOnce(async () => Response.json(record));
        await attached.check();
        assert.equal(await attached.restartTarget(), undefined, "a response withdraws the offer immediately");
        expire();
        assert.equal(await pending, undefined);
        assert.equal(await attached.restartTarget(), undefined, "a late failure must not restore a withdrawn offer");

        const attempts: number[] = [];
        probe.mock.mockImplementation(async () => {
          attempts.push(performance.now());
          throw new TypeError("fetch failed", { cause: Object.assign(new Error(), { code: "ECONNREFUSED" }) });
        });
        // Reconnect reads fresh discovery objects. Periodic checks still use the last successful binding.
        await assert.rejects(attached.connect(), /fetch failed/);
        await assert.rejects(attached.connect(), /fetch failed/);
        const target = attached.restartTarget();
        await assert.rejects(attached.check(), /fetch failed/);
        assert.equal(await target, record.instanceId, "an overlapping check must not replace the stalled generation");
        assert.ok(attempts[3]! - attempts[1]! >= 10_000, "an immediate refusal must not shorten the second check interval");
        await assert.rejects(attached.check(), /fetch failed/);
        probe.mock.mockImplementation(async () => Response.json({ error: "Daemon protocol mismatch." }, { status: 409 }));
        await assert.rejects(attached.connect(record.instanceId), /no longer stalled/);
        let finishStop!: (response: Response) => void;
        probe.mock.mockImplementationOnce(() => new Promise<Response>(resolve => { finishStop = resolve; }));
        const stop = attached.stopExplicitly();
        probe.mock.mockImplementation(timeout);
        await assert.rejects(attached.check(), /Timeout/);
        assert.equal(await attached.restartTarget(), undefined, "do not offer a restart during shutdown");
        finishStop(Response.json({ error: "Stop refused" }, { status: 409 }));
        await assert.rejects(stop, /Stop refused/);
        await assert.rejects(attached.check(), /Timeout/);
        const denied = t.mock.method(process, "kill", () => { throw Object.assign(new Error(), { code: "EPERM" }); });
        try { await assert.rejects(attached.restartTarget(), { code: "EPERM" }); }
        finally { denied.mock.restore(); }
        assert.equal(await attached.restartTarget(), record.instanceId);
        const lock = path.join(directory, "daemon.lock");
        const original = fs.readFileSync(lock);
        try {
          fs.writeFileSync(lock, JSON.stringify({ ...record, instanceId: "replacement" }));
          await assert.rejects(attached.connect(record.instanceId), /Cannot verify/);
          fs.writeFileSync(lock, JSON.stringify({ ...record, processStartedAt: "reused" }));
          await assert.rejects(attached.restartTarget(), /Cannot verify/);
        } finally { fs.writeFileSync(lock, original); }
      } finally { probe.mock.restore(); }
      await attached.check();
      assert.equal(await attached.restartTarget(), undefined);
    }
    await attached.close();
    assert.equal((await execute(["status", "--json"])).code, 0, "Desktop close preserves a CLI daemon");
    await attached.stopExplicitly();
    for (let i = 0; i < 100 && fs.existsSync(path.join(directory, "daemon.lock")); i++) await new Promise(resolve => setTimeout(resolve, 100));
    stopped = true;
    assert.equal(fs.existsSync(path.join(directory, "daemon.lock")), false);
    assert.equal(fs.existsSync(path.join(directory, "instance.json")), false);
    await assert.rejects(fetch(first.url), /fetch failed/);
    const desktop = new DesktopDaemon("development", process.execPath, entry);
    // New Desktop child inherits only this test's isolated stores.
    const savedEnv = Object.fromEntries(Object.keys(env).filter(key => key.startsWith("LITZIO_")).map(key => [key, process.env[key]]));
    Object.assign(process.env, env);
    try {
      await desktop.connect();
      assert.equal(desktop.health.launcher, "desktop");
      assert.equal(readDaemonRecord(directory)!.instanceId, desktop.record.instanceId);
      await desktop.close();
      assert.equal(readDaemonRecord(directory), undefined, "normal Desktop close ends its own daemon");
      assert.notEqual(processStart(desktop.record.pid), desktop.record.processStartedAt, "close waits for process exit, not only discovery removal");
      const parentScript = path.join(base, "desktop-parent.mts");
      fs.writeFileSync(parentScript, `import { DesktopDaemon } from ${JSON.stringify(new URL("../../../apps/desktop/src/daemon-client.ts", import.meta.url).href)}; const daemon = new DesktopDaemon("development", process.execPath, ${JSON.stringify(entry)}); await daemon.connect(); process.send?.(daemon.record); setInterval(()=>{}, 1000);`);
      const parent = spawn(process.execPath, ["--import", "tsx", parentScript], { cwd: fileURLToPath(new URL("../../../", import.meta.url)), env, windowsHide: true, stdio: ["ignore", "ignore", "inherit", "ipc"] });
      try {
        const [record] = await Promise.race([once(parent, "message"), once(parent, "exit").then(([code]) => { throw new Error(`Desktop parent exited before ready: ${code}`); })]);
        assert.equal(record.launcher, "desktop");
        parent.kill(); await once(parent, "exit");
        for (let i = 0; i < 100 && readDaemonRecord(directory); i++) await new Promise(resolve => setTimeout(resolve, 100));
        assert.equal(readDaemonRecord(directory), undefined, "crashed Desktop closes its pipe and leaves no daemon orphan");
      } finally { if (parent.exitCode === null && !parent.killed) parent.kill(); }
    } finally {
      for (const [key, value] of Object.entries(savedEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    }
    // A forcibly killed CLI daemon leaves records. Explicit start reclaims that dead generation.
    const stale = await execute(["start"]); assert.equal(stale.code, 0, stale.stderr);
    const killed = readDaemonRecord(directory)!;
    process.kill(killed.pid, "SIGKILL");
    for (let i = 0; i < 100; i++) { try { process.kill(killed.pid, 0); await new Promise(resolve => setTimeout(resolve, 100)); } catch { break; } }
    const staleStatus = await execute(["status", "--json"]); assert.equal(staleStatus.code, 1); assert.equal(JSON.parse(staleStatus.stdout).state, "unreachable");
    const recovered = await execute(["start"]); assert.equal(recovered.code, 0, recovered.stderr);
    assert.notEqual(JSON.parse(recovered.stdout).instanceId, killed.instanceId);
    const repeated = await execute(["start"]); assert.match(repeated.stderr, /Already running.*cli-start/);
    assert.equal((await execute(["stop", "--confirm"])).code, 0);
    const lifecycle = fs.readFileSync(path.join(directory, "daemon.log"), "utf8");
    for (const stage of ["process start lookup begin", "process start lookup complete", "lock attempt", "lock acquired", "instance published"]) {
      assert.ok(lifecycle.includes(`candidate pid=${first.pid} ${stage}`), stage);
    }
    for (const stage of ["spawned", "ready received"]) {
      assert.match(lifecycle, new RegExp(`parent pid=\\d+ child=${first.pid} ${stage}`));
    }
    const at = String.raw`\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z `;
    for (const pid of [first.pid, desktop.record.pid]) {
      const timing = new RegExp(String.raw`^${at}candidate pid=${pid} startup timeOriginMs=\d+ bootstrapMs=\d+ afterBootstrapMs=\d+ cpuMs=\d+ uptimeSec=\d+$`, "gm");
      assert.equal(lifecycle.match(timing)?.length, 1);
    }
    for (const launcher of ["cli-start", "desktop"]) {
      assert.match(lifecycle, new RegExp(String.raw`^${at}daemon starting: version=test-version commit=test pid=\d+ instance=[\w-]+ launcher=${launcher} protocol=${DAEMON_PROTOCOL}$`, "m"));
    }
    for (const reason of ["HTTP stop request", "Desktop disconnected"]) assert.match(lifecycle, new RegExp(`^${at}daemon stopping: reason=${reason}$`, "m"));
    assert.match(lifecycle, new RegExp(`^${at}daemon stopped$`, "m"));
    assert.match(lifecycle, new RegExp(`^${at}Litzio HTTP: http://127\\.0\\.0\\.1:\\d+$`, "m"));
    assert.ok(!lifecycle.includes(base), "daemon.log never names the daemon home or executable folder");
    // startDaemonChild rotates before launching; the failed launch below writes a new generation.
    fs.appendFileSync(path.join(directory, "daemon.log"), "x".repeat(1_000_001));
    const blocker = createServer();
    await new Promise<void>((resolve, reject) => { blocker.once("error", reject); blocker.listen(daemonPort("development"), "127.0.0.1", resolve); });
    try {
      const conflict = await execute(["start"]);
      assert.equal(conflict.code, 1);
      const failed = fs.readFileSync(path.join(directory, "daemon.log"), "utf8");
      assert.match(failed, /parent pid=\d+ child=\d+ exit received code=1 signal=null/);
      assert.match(failed, /EADDRINUSE/);
      assert.match(failed, /^\S+Z daemon stopping: reason=startup failed: Error: listen EADDRINUSE/m);
      assert.ok(failed.length < 10_000, "the oversized log moved to daemon.log.old");
      assert.ok(fs.readFileSync(path.join(directory, "daemon.log.old"), "utf8").startsWith(lifecycle));
      assert.equal(readDaemonRecord(directory), undefined);
    } finally { await new Promise<void>(resolve => blocker.close(() => resolve())); }
    const remote = await execute(["run", "--host", "0.0.0.0", "--public-origin", first.url], async () => {
      assert.equal(readDaemonRecord(directory), undefined, "remote unrestricted daemon is not a Desktop discovery candidate");
      const status = await execute(["status", "--json"]);
      assert.equal(status.code, 0, status.stderr);
      const manual = JSON.parse(status.stdout).manualInstances;
      assert.equal(manual.length, 1); assert.equal(manual[0].url, first.url); assert.equal(manual[0].running, true);
      assert.match((await execute(["status"])).stdout, /Manual daemon/);
      const headers = { "X-Litzio-Protocol": DAEMON_PROTOCOL, Origin: first.url };
      const folder = first.url + "/api/folder?" + new URLSearchParams({ root: base });
      assert.equal((await fetch(folder)).status, 200);
      assert.equal((await fetch(folder, { headers: { Origin: "https://foreign.invalid" } })).status, 403);
      assert.equal((await fetch(folder, { headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
      const health = await (await fetch(first.url + "/daemon/health", { headers })).json();
      const staleLock = path.join(directory, "manual-stale.lock");
      const staleBytes = JSON.stringify({ ...health, url: first.url, instanceId: "previous-generation", processStartedAt: "previous-generation" });
      fs.writeFileSync(staleLock, staleBytes);
      try {
        const stale = await execute(["status", "--json"]);
        assert.equal(stale.code, 1);
        const entry = JSON.parse(stale.stdout).manualInstances.find((item: DaemonRecord) => item.processStartedAt === "previous-generation");
        assert.equal(entry.state, "unreachable"); assert.equal(entry.owner, "PID reused");
        assert.equal(fs.readFileSync(staleLock, "utf8"), staleBytes, "status preserves stale manual locks");
      } finally { fs.unlinkSync(staleLock); }
      await stopDaemon({ ...health, url: first.url }, "test-version");
    });
    assert.equal(remote.code, 0, remote.stderr);
    assert.match(remote.stderr, /^\S+Z WARNING: this daemon has no authentication/m);
    assert.match(remote.stdout, /^\S+Z Litzio HTTP: /m);
    // A log viewer closed before HTTP stop: logging failure must not turn a clean stop into exit 1.
    const foreground = spawn(process.execPath, [entry, "daemon", "run", "--channel", "development"], { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let foregroundErrors = "";
    foreground.stderr.on("data", data => { foregroundErrors += data; });
    const foregroundExit = once(foreground, "exit");
    await new Promise<void>((resolve, reject) => {
      let output = "";
      const timer = setTimeout(() => reject(new Error(`foreground daemon not ready: ${foregroundErrors}`)), 15_000);
      foreground.stdout.on("data", data => { output += data; if (output.includes("Litzio HTTP:")) { clearTimeout(timer); resolve(); } });
    });
    foreground.stdout.destroy();
    await stopDaemon(readDaemonRecord(directory)!, "test-version");
    const [foregroundCode] = await foregroundExit;
    assert.equal(foregroundCode, 0, foregroundErrors);
    assert.match(remote.stderr, /Anyone on the same network.*reach this port/);
    assert.match(remote.stderr, /Without --root.*entire disk.*assistant \(AI\) execution/);
  } finally {
    owned = readDaemonRecord(directory);
    if (owned) {
      fs.writeFileSync(path.join(directory, "instance.json"), JSON.stringify(owned));
      const cleanup = await execute(["stop", "--confirm"]);
      assert.equal(cleanup.code, 0, `Owned daemon cleanup failed; inspect ${base}: ${cleanup.stderr}`);
    }
    if (previousState === undefined) delete process.env.LITZIO_DAEMON_DIR; else process.env.LITZIO_DAEMON_DIR = previousState;
    removeTestDirectory(base);
    t.diagnostic(`CLI lifecycle subprocess integration: ${Date.now() - started} ms (includes bundle, concurrent start/status/stop and port conflict).`);
  }
});

test("startup preserves occupied or changing records and recovers stable damage on a free port", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-damage-"));
  t.after(() => removeTestDirectory(dir));
  const lock = path.join(dir, "daemon.lock"), file = path.join(dir, "instance.json");
  const blocker = createServer();
  blocker.listen(0, "127.0.0.1");
  await once(blocker, "listening");
  const address = blocker.address();
  assert.ok(address && typeof address !== "string");
  const { port } = address;
  fs.writeFileSync(lock, "");
  try {
    await assert.rejects(prepareDaemonStart(dir, port), /EADDRINUSE/);
    assert.equal(fs.readFileSync(lock, "utf8"), "");
  } finally { await new Promise<void>(resolve => blocker.close(() => resolve())); }
  const racing = prepareDaemonStart(dir, port);
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid }));
  await assert.rejects(racing, /changed/);
  fs.writeFileSync(file, "");
  await assert.rejects(prepareDaemonStart(dir, port), /running process/);
  assert.ok(fs.existsSync(file));
  fs.writeFileSync(lock, "");
  await prepareDaemonStart(dir, port);
  assert.ok(!fs.existsSync(lock) && !fs.existsSync(file));
  fs.writeFileSync(lock, "");
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString(), instanceId: "old",
    processStartedAt: "previous-generation", launcher: "desktop", productVersion: "test", protocolVersion: DAEMON_PROTOCOL,
    daemonHome: dir, executable: process.execPath, roots: [], nonLoopback: false, url: `http://127.0.0.1:${port}` }));
  const reused = readDaemonRecord(dir);
  assert.ok(reused);
  await prepareDaemonStart(dir, port);
  assert.ok(!fs.existsSync(lock) && !fs.existsSync(file), "a reused PID does not own an old record");
  const live = { ...reused, processStartedAt: processStart(process.pid) };
  assert.ok(live.processStartedAt);
  for (const name of [file, lock]) fs.writeFileSync(name, JSON.stringify(live));
  const denied = t.mock.method(process, "kill", () => { throw Object.assign(new Error(), { code: "EPERM" }); });
  assert.deepEqual(await prepareDaemonStart(dir, port), live);
  assert.equal(fs.readFileSync(lock, "utf8"), JSON.stringify(live));
  for (const name of [file, lock]) fs.writeFileSync(name, JSON.stringify(reused));
  const refused = t.mock.fn(async () => { throw Object.assign(new Error(), { code: "ECONNREFUSED" }); });
  const discovery = await discoverDaemonForStart(dir, port, refused);
  denied.mock.restore();
  assert.equal(refused.mock.callCount(), 1);
  assert.equal(discovery.record, undefined);
  assert.ok(!fs.existsSync(lock) && !fs.existsSync(file), "a refused connection still allows proven PID reuse cleanup");
  fs.writeFileSync(file, "{");
  await prepareDaemonStart(dir, port);
  assert.equal(fs.existsSync(file), false);
});

test("startup checks both mismatched owners and rechecks an orphaned discovery before removal", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-stale-"));
  t.after(() => removeTestDirectory(dir));
  const lock = path.join(dir, "daemon.lock"), file = path.join(dir, "instance.json");
  const port = 29993;
  const live = { pid: process.pid, processStartedAt: processStart(process.pid)!, instanceId: "live", startedAt: new Date().toISOString(),
    launcher: "desktop", productVersion: "test", protocolVersion: DAEMON_PROTOCOL, url: `http://127.0.0.1:${port}`,
    daemonHome: dir, executable: process.execPath, roots: [], nonLoopback: false } satisfies DaemonRecord;
  assert.ok(live.processStartedAt);
  const stale = { ...live, pid: process.pid + 1, instanceId: "old" };
  const other = { ...stale, pid: process.pid + 2, instanceId: "other" };
  const exited = () => { throw Object.assign(new Error(), { code: "ESRCH" }); };
  const kill = process.kill;
  const probe = t.mock.method(process, "kill", (pid: number) => pid === process.pid ? kill(pid, 0) : exited());
  const discover = () => discoverDaemonForStart(dir, port, async () => assert.fail("no matching lock"));
  fs.writeFileSync(lock, JSON.stringify(other));
  fs.writeFileSync(file, JSON.stringify(live));
  await assert.rejects(discover(), /identity differ/);
  assert.equal(fs.readFileSync(lock, "utf8"), JSON.stringify(other));
  assert.deepEqual(readDaemonRecord(dir), live);

  fs.writeFileSync(file, JSON.stringify(stale));
  const failed = () => { throw Object.assign(new Error("lookup failed"), { code: "EACCES" }); };
  probe.mock.mockImplementation((pid: number) => pid === stale.pid ? failed() : exited());
  await assert.rejects(discover(), /lookup failed/);
  assert.equal(fs.readFileSync(lock, "utf8"), JSON.stringify(other));
  assert.deepEqual(readDaemonRecord(dir), stale);
  probe.mock.mockImplementation((pid: number) => {
    if (pid === stale.pid) fs.writeFileSync(file, JSON.stringify(live));
    return exited();
  });
  await assert.rejects(discover(), /changed/);
  assert.equal(fs.readFileSync(lock, "utf8"), JSON.stringify(other));
  assert.deepEqual(readDaemonRecord(dir), live);
  fs.writeFileSync(file, JSON.stringify(stale));
  probe.mock.mockImplementation(exited);
  assert.equal((await discover()).record, undefined);
  assert.ok(!fs.existsSync(file) && !fs.existsSync(lock));

  fs.writeFileSync(file, JSON.stringify(stale));
  probe.mock.mockImplementation(failed);
  assert.deepEqual((await discover()).record, stale);
  probe.mock.mockImplementation(() => {
    fs.writeFileSync(lock, JSON.stringify(live));
    return exited();
  });
  await assert.rejects(discover(), /changed/);
  assert.equal(fs.readFileSync(lock, "utf8"), JSON.stringify(live));
  assert.deepEqual(readDaemonRecord(dir), stale);
  fs.unlinkSync(lock);
  probe.mock.mockImplementation(() => {
    fs.writeFileSync(file, JSON.stringify(live));
    return exited();
  });
  await assert.rejects(discover(), /changed/);
  assert.deepEqual(readDaemonRecord(dir), live);
  fs.writeFileSync(file, JSON.stringify(stale));
  probe.mock.mockImplementation(exited);
  assert.equal((await discover()).record, undefined);
  assert.ok(!fs.existsSync(file));
});

test("Windows EPERM requires an explicit absent PID result before reclaiming records", { skip: process.platform !== "win32" }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-probe-"));
  t.after(() => removeTestDirectory(dir));
  const lock = path.join(dir, "daemon.lock");
  const bytes = JSON.stringify({ pid: 42, instanceId: "old", startedAt: new Date().toISOString(), processStartedAt: "639000000000000000" });
  fs.writeFileSync(lock, bytes);
  t.mock.method(process, "kill", () => { throw Object.assign(new Error("kill EPERM"), { code: "EPERM" }); });
  let output: string | undefined;
  const query = t.mock.method(childProcess, "execFileSync", () => {
    if (output === undefined) throw new Error("query failed");
    return output;
  });
  syncBuiltinESMExports();
  t.after(() => { query.mock.restore(); syncBuiltinESMExports(); });
  assert.throws(() => processStart(42, "terminate"), /EPERM/);
  assert.equal(query.mock.callCount(), 0);
  await assert.rejects(prepareDaemonStart(dir, 29993), /query failed/);
  for (const result of ["", "123", "invalid"]) {
    output = result;
    await assert.rejects(prepareDaemonStart(dir, 29993), /EPERM/);
    assert.equal(fs.readFileSync(lock, "utf8"), bytes);
  }
  output = "absent\r\n";
  assert.equal(processStart(42), undefined);
  await prepareDaemonStart(dir, 29993);
  assert.ok(!fs.existsSync(lock));
});

test("Windows identity and permission setup ignore same-named tools earlier in PATH", { skip: process.platform !== "win32" }, t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-path-"));
  const previousPath = process.env.PATH;
  t.after(() => { process.env.PATH = previousPath; removeTestDirectory(base); });
  const tools = path.join(base, "tools"), directory = path.join(base, "daemon");
  fs.mkdirSync(tools);
  // Without a shell, only a real .exe shadows the tool; where.exe rejects these arguments like GNU whoami does.
  const where = path.join(process.env.WINDIR ?? "C:\\Windows", "System32", "where.exe");
  for (const name of ["whoami.exe", "icacls.exe"]) fs.copyFileSync(where, path.join(tools, name));
  process.env.PATH = `${tools}${path.delimiter}${previousPath}`;
  for (const [name, args] of [["whoami", ["/user", "/fo", "csv", "/nh"]], ["whoami", []], ["icacls", [base]]] as const) {
    assert.throws(() => execFileSync(name, args, { stdio: "pipe", windowsHide: true }), `the fake ${name} must shadow System32`);
  }
  assert.doesNotThrow(() => daemonPort("development"));
  assert.doesNotThrow(() => prepareDaemonDirectory(directory));
  fs.writeFileSync(path.join(directory, "probe"), "");
});
test("exclusive lock never reclaims a PID or releases another generation", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-lock-")), file = path.join(base, "daemon.lock");
  const identity = { pid: process.pid, startedAt: new Date().toISOString(), instanceId: "first" };
  try {
    const release = acquireDaemonLock(file, identity);
    assert.throws(() => acquireDaemonLock(file, { ...identity, instanceId: "contender" }), /lock exists/);
    const windows = process.env.WINDIR ?? "C:\\Windows";
    // An installed daemon can still hold a lock with its identity recorded by CIM.
    const recordedStart = process.platform === "win32"
      ? execFileSync(path.join(windows, "System32/WindowsPowerShell/v1.0/powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command",
        `(Get-CimInstance Win32_Process -Filter 'ProcessId = ${process.pid}' -ErrorAction Stop).CreationDate.ToUniversalTime().Ticks`],
        { encoding: "utf8", windowsHide: true, env: systemRootEnvironment(windows) }).trim()
      : processStart(process.pid);
    assert.ok(recordedStart);
    fs.writeFileSync(file, JSON.stringify({ ...identity, processStartedAt: recordedStart }));
    assert.equal(reclaimStaleDaemon(path.dirname(file)), false, "a live unresponsive owner is never reclaimed");
    fs.writeFileSync(file, JSON.stringify({ ...identity, processStartedAt: "different OS creation identity" }));
    assert.equal(reclaimStaleDaemon(path.dirname(file)), true, "PID reuse proves only the recorded generation is gone");
    fs.writeFileSync(file, JSON.stringify({ ...identity, instanceId: "replacement" }));
    assert.throws(release, /ownership changed/);
    assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).instanceId, "replacement");
  } finally { removeTestDirectory(base); }
});

test("CLI failure diagnostics retain lifecycle events and bounded log tails after cleanup", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-cli-diagnostics-"));
  try {
    fs.writeFileSync(path.join(directory, "daemon.log"), "discarded prefix" + "x".repeat(9000) + "ready tail");
    fs.writeFileSync(path.join(directory, "instance.json"), '{"pid":123}');
    const diagnostics = new CliDiagnostics(["fixture"]);
    const child = spawn(process.execPath, ["-e", 'process.stdout.write("ready"); process.stderr.write("failure"); process.exitCode = 1;'], { stdio: ["ignore", "pipe", "pipe"] });
    diagnostics.observe(child);
    let stdout = "", stderr = "";
    child.stdout.on("data", data => { stdout += data; });
    child.stderr.on("data", data => { stderr += data; });
    await once(child, "close");
    const snapshot = diagnostics.snapshot(directory);
    removeTestDirectory(directory);
    const message = diagnostics.format(stdout, stderr, snapshot);
    const result = JSON.parse(message.slice("CLI failure diagnostics: ".length));
    assert.equal(result.stdoutTail, "ready"); assert.equal(result.stderrTail, "failure");
    const events = result.events.map((event: { event: string }) => event.event);
    for (const event of ["launch requested", "spawn", "first stdout", "first stderr", "exit", "close"]) assert.ok(events.includes(event), event);
    assert.ok(events.indexOf("exit") < events.indexOf("close"));
    assert.equal(result.events.find((event: { event: string }) => event.event === "exit").detail.code, 1);
    assert.match(snapshot["daemon.lock"], /ENOENT/);
    assert.equal(snapshot["instance.json"], '{"pid":123}');
    assert.ok(Buffer.byteLength(snapshot["daemon.log"]) <= 8192);
    assert.ok(snapshot["daemon.log"].endsWith("ready tail"));
    assert.doesNotMatch(message, /discarded prefix/);
  } finally { removeTestDirectory(directory); }
});

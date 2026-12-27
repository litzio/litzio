import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { fileURLToPath } from "node:url";
import { localResetLocations, inspectAppReset } from "../../editor/server/app-reset.ts";
import { processStart } from "../../editor/server/daemon-state.ts";
import { removeResetReceipt, RESET_RECEIPT_PREFIX } from "../src/reset-receipt.ts";
import { isolatedHostEnvironment } from "../../../test/helpers/isolated-host-environment.ts";

test("an exited parent authorizes no deletion without approval and a readable cancellation check", async () => {
  const source = transformSync(fs.readFileSync(new URL("../src/reset-helper.ts", import.meta.url), "utf8"), { loader: "ts", format: "cjs" }).code;
  const receipt = path.join(os.tmpdir(), "result.json");
  async function run(decisions: ("approve" | "cancel")[], marker: "missing" | "present" | "denied") {
    const events: string[] = [];
    const parent = Object.assign(new EventEmitter(), {
      connected: true, env: {},
      send() {
        for (const decision of decisions) parent.emit("message", { [decision]: true });
        parent.connected = false;
      },
      exit() {},
    });
    const ports: Record<string, unknown> = {
      "node:path": path,
      "node:fs": {
        existsSync: () => marker === "present",
        lstatSync(file: string) {
          assert.equal(file, receipt + ".cancel");
          if (marker === "denied") throw Object.assign(new Error("denied"), { code: "EACCES" });
          return marker === "present" ? {} : undefined;
        },
        writeFileSync(file: string, data: string) {
          assert.equal(file, receipt);
          const result = JSON.parse(data);
          if (result.outcome === "failure") assert.ok(result.reason);
          events.push(result.outcome);
        },
      },
      "node:child_process": { spawn(_exe: string, args: string[]) {
        assert.ok(args.includes(`--app-reset-result=${receipt}`));
        events.push("relaunch");
        return { once() {}, unref() {} };
      } },
      "../../editor/server/app-reset.ts": { localResetLocations() {}, executeAppReset() { events.push("apply"); return { outcome: "success" }; } },
      "../../editor/server/daemon-state.ts": { processStart: () => undefined },
      "./reset-receipt.ts": {},
    };
    runInNewContext(source, { process: parent, require: (name: string) => ports[name] });
    const request = { parentPid: 123, parentStarted: "fixture", profile: os.tmpdir(), receipt, executable: path.join(os.tmpdir(), "app.exe"), args: [] };
    for (const listener of parent.rawListeners("message")) await listener.call(parent, request);
    return events;
  }
  assert.deepEqual(await run(["approve"], "missing"), ["apply", "success", "relaunch"]);
  assert.deepEqual(await run([], "missing"), []);
  assert.deepEqual(await run(["cancel"], "missing"), []);
  assert.deepEqual(await run(["approve", "cancel"], "missing"), []);
  assert.deepEqual(await run(["cancel", "approve"], "missing"), []);
  assert.deepEqual(await run(["approve"], "present"), []);
  assert.deepEqual(await run(["approve"], "denied"), ["failure", "relaunch"]);
});

test("post-exit helper waits for its exact parent, resets only fixture data and relaunches with an observable receipt", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-reset-helper-"));
  const file = (...parts: string[]) => path.join(root, ...parts);
  const previous = { ...process.env };
  const env = { ...process.env, LITZIO_DATA_DIR: file("host"), LITZIO_DAEMON_DIR: file("daemons"), LITZIO_RESET_DIR: file("guard"),
    LITZIO_ASSISTANT_CWD: file("assistant"), LITZIO_ASSISTANT_SETTINGS_FILE: file("host", "assistant.json"), LITZIO_PLUGINS_SETTINGS_FILE: file("host", "plugins.json") };
  process.env = env;
  const locations = localResetLocations(file("profile"), file("cache"), { packaged: true });
  const revision = inspectAppReset(locations).revision;
  process.env = previous;
  fs.mkdirSync(locations.userData); fs.writeFileSync(file("profile", "canary"), "private fixture data");
  fs.writeFileSync(file("external.md"), "external data");
  const parent = spawn(process.execPath, ["-e", "process.on('message',()=>process.exit(0));setInterval(()=>{},1000)"], { windowsHide: true, stdio: ["ignore", "ignore", "ignore", "ipc"] });
  const helper = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("../src/reset-helper.ts", import.meta.url))], { windowsHide: true, env, stdio: ["ignore", "ignore", "pipe", "ipc"] });
  let diagnostics = ""; helper.stderr!.on("data", chunk => { diagnostics += chunk; });
  const stop = async (child: ChildProcess) => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, "exit"); child.kill(); await exited;
  };
  t.after(async () => { await stop(helper); await stop(parent); fs.rmSync(root, { recursive: true, force: true }); });
  const relaunch = file("relaunch.cjs"), marker = file("relaunched.json");
  // Split the fixture write to expose readers that observe existence before complete JSON.
  fs.writeFileSync(relaunch, "const fs = require('node:fs'); const json = JSON.stringify(process.argv.slice(3)); fs.writeFileSync(process.argv[2], json.slice(0, 1)); setTimeout(() => fs.appendFileSync(process.argv[2], json.slice(1)), 150)");
  const waiting = once(helper, "message"), exited = once(helper, "exit");
  helper.send({ parentPid: parent.pid, parentStarted: processStart(parent.pid!), profile: locations.userData, updaterCache: locations.updaterCache,
    revision, removeFolders: true, receipt: file("result.json"), executable: process.execPath, args: [relaunch, marker] });
  assert.deepEqual((await waiting)[0], { waiting: true });
  assert.equal(fs.readFileSync(file("profile", "canary"), "utf8"), "private fixture data", "no deletion while the parent is alive");
  helper.send({ approve: true });
  const parentExited = once(parent, "exit"); parent.send({ exit: true }); await parentExited;
  assert.equal((await exited)[0], 0, diagnostics);
  assert.equal(JSON.parse(fs.readFileSync(file("result.json"), "utf8")).outcome, "success");
  assert.equal(fs.existsSync(locations.userData), false);
  assert.equal(fs.readFileSync(file("external.md"), "utf8"), "external data");
  const deadline = Date.now() + 5000;
  let relaunched: unknown;
  for (;;) {
    try {
      relaunched = JSON.parse(fs.readFileSync(marker, "utf8"));
      break;
    } catch (error) {
      if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      if (Date.now() >= deadline) throw error;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  }
  assert.deepEqual(relaunched, [`--app-reset-result=${file("result.json")}`]);
});

test("persisted cancellation prevents deletion after parent exit even when its IPC message was lost", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-reset-cancel-")), file = (...parts: string[]) => path.join(root, ...parts);
  const env = { ...process.env, LITZIO_DATA_DIR: file("host"), LITZIO_DAEMON_DIR: file("daemons"), LITZIO_RESET_DIR: file("guard"),
    LITZIO_ASSISTANT_CWD: file("assistant"), LITZIO_ASSISTANT_SETTINGS_FILE: file("host", "assistant.json"), LITZIO_PLUGINS_SETTINGS_FILE: file("host", "plugins.json") };
  const previous = process.env; process.env = env;
  const locations = localResetLocations(file("profile"), file("cache"), { packaged: true }), revision = inspectAppReset(locations).revision;
  process.env = previous;
  fs.mkdirSync(locations.userData); fs.writeFileSync(file("profile", "canary"), "keep revoked work");
  fs.writeFileSync(file("result.json.cancel"), "");
  const helper = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("../src/reset-helper.ts", import.meta.url))], { windowsHide: true, env, stdio: ["ignore", "ignore", "ignore", "ipc"] });
  t.after(async () => {
    if (helper.exitCode === null && helper.signalCode === null) { const exited = once(helper, "exit"); helper.kill(); await exited; }
    fs.rmSync(root, { recursive: true, force: true });
  });
  const exited = once(helper, "exit");
  helper.send({ parentPid: 2147483647, parentStarted: "exited-generation", profile: locations.userData, updaterCache: locations.updaterCache,
    revision, removeFolders: true, receipt: file("result.json"), executable: process.execPath, args: ["-e", ""] });
  helper.send({ approve: true });
  assert.equal((await exited)[0], 0);
  assert.equal(fs.readFileSync(file("profile", "canary"), "utf8"), "keep revoked work");
  assert.equal(fs.existsSync(file("result.json")), false);
});

test("failed Desktop relaunch discards the unclaimed reset receipt", async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), RESET_RECEIPT_PREFIX));
  const receipt = path.join(directory, "result.json");
  const helper = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("../src/reset-helper.ts", import.meta.url))],
    { windowsHide: true, stdio: ["ignore", "ignore", "pipe", "ipc"], env: { ...process.env, ...isolatedHostEnvironment(directory) } });
  const closed = once(helper, "close");
  t.after(async () => { if (helper.exitCode === null && helper.signalCode === null) helper.kill(); await closed; });
  t.after(() => removeResetReceipt(receipt));
  let stderr = "";
  helper.stderr!.on("data", chunk => { stderr += chunk; });
  // An exited parent and stale plan produce a refusal receipt without changing fixture data.
  helper.send({ parentPid: 2147483647, parentStarted: "exited-generation", profile: path.join(directory, "absent-profile"),
    updaterCache: path.join(directory, "absent-cache"), revision: "stale", removeFolders: false,
    receipt, executable: path.join(directory, "absent-desktop.exe"), args: [] });
  helper.send({ approve: true });
  assert.equal((await closed)[0], 1);
  assert.match(stderr, /Desktop relaunch failed/);
  assert.equal(fs.existsSync(directory), false);
});

test("reset receipt cleanup removes an empty handoff and preserves unexpected entries", t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), RESET_RECEIPT_PREFIX));
  const receipt = path.join(directory, "result.json"), extra = path.join(directory, "other.txt");
  t.after(() => { fs.rmSync(extra, { force: true }); removeResetReceipt(receipt); });
  fs.writeFileSync(extra, "keep");
  fs.writeFileSync(receipt, "{");
  assert.throws(() => removeResetReceipt(receipt), { code: "ENOTEMPTY" });
  assert.equal(fs.existsSync(receipt), false);
  assert.equal(fs.readFileSync(extra, "utf8"), "keep");
  fs.unlinkSync(extra);
  removeResetReceipt(receipt);
  assert.equal(fs.existsSync(directory), false);
});

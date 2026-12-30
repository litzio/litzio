import { assistantCliEnvironment } from "../../../editor/server/assistant-cli.ts";
import { brand } from "../../../../brand.ts";
// Packaged RunAsNode and the shipped CLI, with an isolated integration directory.
import { listenForFetch } from "../../../../test/helpers/fetch-server.ts";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { CliIntegration, type RegistryPath } from "../../src/cli-integration.ts";
import { windowsCommand } from "../windows-command.ts";
import { verifyPackagedCli } from "./cli-check.ts";
import { DAEMON_PROTOCOL } from "../../../editor/server/daemon-protocol.ts";
import { largeAuthoringRequest, measureAuthoringSave } from "../../../editor/test/helpers/large-authoring.ts";

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const repo = path.resolve(desktop, "../..");
const exe = path.join(desktop, "release", "win-unpacked", `${brand.executableName}.exe`);
if (process.platform !== "win32") throw new Error("Packaged CLI verification runs on Windows.");

test("packaged RunAsNode satisfies CLI engines and the shim runs version/check/help/daemon run", async () => {
  const folder = path.join(repo, "tmp", "desktop-cli");
  mkdirSync(folder, { recursive: true });
  let user: RegistryPath = { value: "", kind: null };
  const integration = new CliIntegration(exe, folder, {
    read: async () => ({ user, machine: "", inherited: "" }),
    write: async (_previous, next) => { user = next; }, expand: value => value,
  });
  try {
    const parentPath = process.env.PATH;
    const assistant = path.join(folder, "비서 path");
    const childEnv = assistantCliEnvironment(assistant, { bin: exe, args: [path.join(path.dirname(exe), "resources/cli/cli.mjs")] });
    assert.equal((await integration.state()).status, "off");
    const help = spawnSync(process.env.ComSpec ?? "cmd.exe", windowsCommand(path.join((childEnv.PATH ?? childEnv.Path)!.split(path.delimiter)[0]!, `${brand.cliCommand}.cmd`),
      ["create", "--help"]), { env: childEnv, windowsVerbatimArguments: true, windowsHide: true, encoding: "utf8" });
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /create <file>.*--input/);
    assert.equal(process.env.PATH, parentPath);
    assert.equal((await integration.setEnabled(true)).status, "installed");
    const version = JSON.parse(readFileSync(path.join(desktop, "package.json"), "utf8")).version;
    verifyPackagedCli(exe, integration.shim, folder, version);
    const portServer = createServer();
    await listenForFetch(portServer);
    const address = portServer.address(); assert.ok(address && typeof address !== "string");
    await new Promise<void>(resolve => portServer.close(() => resolve()));
    writeFileSync(path.join(folder, "plugins.json"), JSON.stringify({ "fixture.isolated": {
      registrationId: randomUUID(), directory: path.join(folder, "absent-plugin"), digest: "0".repeat(64),
      enabled: false, settings: {}, operationNames: [],
    } }));
    const child = spawn(process.env.ComSpec ?? "cmd.exe", windowsCommand(integration.shim,
      ["daemon", "run", "--channel", "development", "--root", folder, "--port", String(address.port)]), {
        env: { ...process.env, LITZIO_DATA_DIR: path.join(folder, "data"), LITZIO_PLUGINS_SETTINGS_FILE: path.join(folder, "plugins.json"), LITZIO_DAEMON_DIR: path.join(folder, "daemon"),
          LITZIO_ASSISTANT_CWD: path.join(folder, "assistant"), LITZIO_ASSISTANT_SETTINGS_FILE: path.join(folder, "ai.json") },
        windowsVerbatimArguments: true, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
      });
    let output = "", errors = "";
    child.stderr.on("data", data => { errors += data; });
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`CLI daemon run did not become ready: ${errors}`)), 20_000);
        child.once("error", error => { clearTimeout(timer); reject(error); });
        child.once("exit", code => { clearTimeout(timer); reject(new Error(`CLI daemon run exited ${code}: ${errors}`)); });
        child.stdout.on("data", data => {
          output += data;
          if (output.includes(`${brand.name.en} HTTP:`)) { clearTimeout(timer); resolve(); }
        });
      });
      const response = await fetch(`http://127.0.0.1:${address.port}/`);
      assert.equal(response.status, 200);
      // The distributed daemon must regenerate the exact bundled Markdown, outside the checkout.
      const environmentResponse = await fetch(`http://127.0.0.1:${address.port}` + "/api/assistant/environment");
      assert.equal(environmentResponse.status, 200);
      const environment = await environmentResponse.json();
      assert.equal(readFileSync(environment.instructions, "utf8"), readFileSync(new URL("../../../editor/server/assistant/AGENTS.md", import.meta.url), "utf8"));
      assert.equal(readFileSync(path.join(environment.cwd, ".agents/skills/litzio-guide/SKILL.md"), "utf8"), readFileSync(new URL("../../../editor/server/assistant/litzio-guide/SKILL.md", import.meta.url), "utf8"));
      assert.equal(readFileSync(path.join(environment.cwd, ".agents/skills/litzio-timeseries/SKILL.md"), "utf8"), readFileSync(new URL("../../../editor/server/assistant/litzio-timeseries/SKILL.md", import.meta.url), "utf8"));
      const plugins = (await (await fetch(`http://127.0.0.1:${address.port}` + "/api/plugins")).json()).plugins;
      assert.ok(plugins.some((p: any) => p.id === "fixture.isolated"));

      assert.match(await response.text(), /<html/);

      // #1763: the bundled authoring thread loads under RunAsNode and keeps the daemon
      // answering during a large save; the thread does not outlive a daemon stop.
      const host = `http://127.0.0.1:${address.port}`, small = path.join(folder, "small.md");
      writeFileSync(small, "# Small\n");
      const save = await measureAuthoringSave(host, DAEMON_PROTOCOL, path.join(folder, "large.md"), small, largeAuthoringRequest());
      console.log(`packaged authoring save: ${save.summary}`);
      save.check();
      const identity = await (await fetch(`${host}/daemon/health`, { headers: { "x-litzio-protocol": DAEMON_PROTOCOL } })).json();
      const exited = once(child, "exit");
      const stop = await fetch(`${host}/daemon/stop`, { method: "POST", headers: { Origin: host, "Content-Type": "application/json", "x-litzio-protocol": DAEMON_PROTOCOL },
        body: JSON.stringify({ pid: identity.pid, startedAt: identity.startedAt, instanceId: identity.instanceId, confirm: true }) });
      assert.equal(stop.status, 200);
      let deadline: NodeJS.Timeout | undefined;
      try { await Promise.race([exited, new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error("The daemon did not exit after stop")), 15_000); })]); }
      finally { clearTimeout(deadline); }
      assert.equal(errors, "");
    } finally {
      if (child.exitCode === null && child.pid) {
        const stopped = once(child, "exit");
        execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
        await stopped;
      }
    }
    await integration.setEnabled(false);
    assert.equal(existsSync(integration.bin), false, "disable removes an empty owned bin");
    const note = path.join(integration.bin, "user-files", "keep.txt");
    for (const uninstall of [false, true]) {
      await integration.setEnabled(true);
      mkdirSync(path.dirname(note), { recursive: true });
      writeFileSync(note, "Preserve user files.\n");
      assert.deepEqual(await integration.setEnabled(false, uninstall), { status: "off" });
      assert.equal(readFileSync(note, "utf8"), "Preserve user files.\n");
      for (const entry of [integration.shim, integration.record, integration.junction])
        assert.throws(() => lstatSync(entry), { code: "ENOENT" });
    }
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

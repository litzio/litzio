import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { DesktopDaemon } from "../src/daemon-client.ts";
import { DAEMON_PROTOCOL } from "../../editor/server/daemon-protocol.ts";
import { daemonDirectory, daemonPort, processStart, processStartAsync, type DaemonRecord } from "../../editor/server/daemon-state.ts";

test("Desktop startup inspects a matching daemon once and checks OS ownership only on failure", async t => {
  const previous = process.env.LITZIO_DAEMON_DIR;
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "litzio-connect-"));
  process.env.LITZIO_DAEMON_DIR = base;
  t.after(() => {
    if (previous === undefined) delete process.env.LITZIO_DAEMON_DIR; else process.env.LITZIO_DAEMON_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  });
  const daemon = new DesktopDaemon("development", "unused", "unused");
  const daemonHome = daemonDirectory(daemon.channel);
  const record: DaemonRecord = {
    pid: process.pid, startedAt: new Date().toISOString(), instanceId: "current", processStartedAt: processStart(process.pid)!,
    launcher: "cli-start", productVersion: daemon.version, protocolVersion: DAEMON_PROTOCOL, daemonHome,
    executable: process.execPath, nonLoopback: false, roots: [], url: `http://127.0.0.1:${daemonPort(daemon.channel)}`,
  };
  assert.equal(await processStartAsync(record.pid), record.processStartedAt);
  fs.mkdirSync(daemonHome);
  const files = ["instance.json", "daemon.lock"].map(name => path.join(daemonHome, name));
  for (const file of files) fs.writeFileSync(file, JSON.stringify(record));

  // processStart first tests the PID with signal 0 on every supported OS.
  const owner = t.mock.method(process, "kill");
  const probe = t.mock.method(globalThis, "fetch", async () => Response.json(record));
  await daemon.connect();
  assert.equal(owner.mock.callCount(), 0);
  assert.equal(probe.mock.callCount(), 1);
  assert.equal(daemon.health.instanceId, record.instanceId);

  const deadline = t.mock.method(AbortSignal, "timeout");
  probe.mock.mockImplementation(async () => { throw new DOMException("Timeout", "TimeoutError"); });
  await assert.rejects(daemon.connect(), /Timeout/);
  assert.deepEqual(deadline.mock.calls.map(call => call.arguments[0]), [10_000]);
  assert.equal(probe.mock.callCount(), 2);
  assert.equal(owner.mock.callCount(), 1);
  for (const file of files) assert.equal(fs.readFileSync(file, "utf8"), JSON.stringify(record));
});

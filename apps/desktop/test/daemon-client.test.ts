import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { testDirectory } from "../../../test/helpers/test-directory.ts";
import { DesktopDaemon } from "../src/daemon-client.ts";
import { DAEMON_PROTOCOL } from "../../editor/server/daemon-protocol.ts";
import { daemonDirectory, daemonPort, processStart, processStartAsync, type DaemonRecord } from "../../editor/server/daemon-state.ts";

async function pendingDesktop(t: TestContext) {
  const previous = process.env.LITZIO_DAEMON_DIR;
  process.env.LITZIO_DAEMON_DIR = testDirectory(t, "litzio-pending-");
  const child = Object.assign(new EventEmitter(), {
    pid: 123, connected: true, exitCode: null as number | null,
    kill: t.mock.fn(() => true),
    disconnect() { this.connected = false; },
  });
  const spawn = t.mock.method(childProcess, "spawn", () => child);
  syncBuiltinESMExports();
  t.after(() => {
    spawn.mock.restore(); syncBuiltinESMExports();
    if (previous === undefined) delete process.env.LITZIO_DAEMON_DIR; else process.env.LITZIO_DAEMON_DIR = previous;
  });
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const daemon = new DesktopDaemon("development", "unused", "unused");
  const stages: string[] = [];
  const connecting = daemon.connect(undefined, stage => stages.push(stage));
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(spawn.mock.callCount(), 1);
  return { daemon, child, connecting, spawn, stages };
}

test("Desktop keeps one slow startup until its ready message", async t => {
  const { daemon, child, connecting, spawn, stages } = await pendingDesktop(t);
  t.mock.timers.tick(42_000);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(child.connected, true);
  assert.equal(daemon.connect(), connecting);
  assert.equal(spawn.mock.callCount(), 1);
  const daemonHome = daemonDirectory(daemon.channel);
  const record: DaemonRecord = {
    pid: child.pid, startedAt: new Date().toISOString(), instanceId: "slow", processStartedAt: "fixture",
    launcher: "desktop", productVersion: daemon.version, protocolVersion: DAEMON_PROTOCOL, daemonHome,
    executable: process.execPath, nonLoopback: false, roots: [], url: `http://127.0.0.1:${daemonPort(daemon.channel)}`,
  };
  fs.writeFileSync(path.join(daemonHome, "instance.json"), JSON.stringify(record));
  t.mock.method(globalThis, "fetch", async () => Response.json(record));
  child.emit("message", { ready: true, identity: record });
  await connecting;
  assert.deepEqual(stages, ["starting", "connecting"]);
  assert.equal(daemon.health.instanceId, record.instanceId);
});

test("Desktop preserves the startup diagnosis without treating it as ready", async t => {
  const { child, connecting } = await pendingDesktop(t);
  child.emit("message", { startupError: "listen EADDRINUSE" });
  let settled = false;
  const failed = assert.rejects(connecting, /Daemon startup failed: listen EADDRINUSE/).then(() => { settled = true; });
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(settled, false);
  child.emit("exit", 1, null);
  await failed;
});

test("Desktop close cancels startup and waits for the unready child to exit", async t => {
  const { daemon, child, connecting } = await pendingDesktop(t);
  const cancelled = assert.rejects(connecting, { name: "AbortError" });
  let closed = false;
  const closing = daemon.close().then(() => { closed = true; });
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(child.connected, false);
  assert.equal(closed, false);
  child.exitCode = 0;
  child.emit("exit", 0, null);
  t.mock.timers.tick(100);
  await Promise.all([closing, cancelled]);
});

test("startup cancellation stops only the still-unresponsive child through its launch handle", async t => {
  const { daemon, child, connecting } = await pendingDesktop(t);
  const cancelled = assert.rejects(connecting, { name: "AbortError" });
  let closed = false;
  const closing = daemon.close("startup-cancel").then(() => { closed = true; });
  await cancelled;
  assert.equal(child.connected, false);
  assert.equal(child.kill.mock.callCount(), 0);
  t.mock.timers.tick(2_000);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(child.kill.mock.callCount(), 1);
  assert.equal(closed, false, "sending a signal does not confirm exit");
  child.exitCode = 1;
  child.emit("exit", 1, null);
  t.mock.timers.tick(100);
  await closing;
});

test("cancellation never reclaims a replacement lock after the child exits", async t => {
  const { daemon, child, connecting } = await pendingDesktop(t);
  const file = path.join(daemonDirectory(daemon.channel), "daemon.lock");
  const lock = { pid: child.pid, startedAt: new Date().toISOString(), instanceId: "first", processStartedAt: "fixture" };
  fs.writeFileSync(file, JSON.stringify(lock));
  const cancelled = assert.rejects(connecting, { name: "AbortError" });
  const closing = assert.rejects(daemon.close("startup-cancel"), /lock differs/);
  await cancelled;
  t.mock.timers.tick(2_000);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(child.kill.mock.callCount(), 1);
  const replacement = JSON.stringify({ ...lock, instanceId: "replacement" });
  fs.writeFileSync(file, replacement);
  child.exitCode = 1;
  child.emit("exit", 1, null);
  t.mock.timers.tick(100);
  await closing;
  assert.equal(fs.readFileSync(file, "utf8"), replacement);
});

test("startup cancellation after ready never forces exit, even before discovery is read", async t => {
  const { daemon, child, connecting } = await pendingDesktop(t);
  child.emit("message", { ready: true, identity: { pid: child.pid } });
  const cancelled = assert.rejects(connecting, { name: "AbortError" });
  const closing = assert.rejects(daemon.close("startup-cancel"), /shutdown was not confirmed/);
  await cancelled;
  t.mock.timers.tick(10_000);
  await closing;
  assert.equal(child.kill.mock.callCount(), 0);
});

test("tray exit refuses to confirm a stalled child without a ready identity", async t => {
  const { daemon, child, connecting } = await pendingDesktop(t);
  const cancelled = assert.rejects(connecting, { name: "AbortError" });
  const closing = assert.rejects(daemon.close("tray"), /shutdown was not confirmed/);
  await cancelled;
  assert.equal(child.connected, false);
  t.mock.timers.tick(10_000);
  await closing;
});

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

  probe.mock.mockImplementation(async () => Response.json({ ...record, protocolVersion: "incompatible" }));
  await assert.rejects(daemon.connect(), (error: Error) => /protocol mismatch/.test(error.message) && !("daemonFailure" in error));
  assert.equal(await daemon.restartTarget(), undefined);
  const denied = t.mock.method(fs, "readFileSync", () => {
    throw Object.assign(new Error("access denied"), { code: "EACCES", syscall: "open" });
  });
  await assert.rejects(daemon.connect(), { daemonFailure: "unconfirmed", code: "EACCES" });
  denied.mock.restore();
  const stale = { ...record, processStartedAt: "previous" };
  fs.writeFileSync(files[1]!, JSON.stringify(stale));
  await assert.rejects(daemon.connect(), { daemonFailure: "unconfirmed", message: /identity differ/ });
  fs.writeFileSync(files[0]!, JSON.stringify(stale));
  const locked = t.mock.method(fs, "unlinkSync", () => {
    throw Object.assign(new Error("busy"), { code: "EBUSY", syscall: "unlink" });
  });
  await assert.rejects(daemon.connect(), { daemonFailure: "blocked", code: "EBUSY" });
  locked.mock.restore();
  for (const file of files) assert.equal(fs.readFileSync(file, "utf8"), JSON.stringify(stale));
});

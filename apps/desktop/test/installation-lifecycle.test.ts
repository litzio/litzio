import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import childProcess, { spawn } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { once } from "node:events";
import fs, { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, rmdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkInstallation, prepareInstallation, installationPort, type InstallationPort, type InstalledProcess } from "../src/installation-lifecycle.ts";
import { daemonDirectory, processStart, type DaemonRecord } from "../../editor/server/daemon-state.ts";

const record = { pid: 42, processStartedAt: "creation", launcher: "desktop", daemonHome: "isolated/beta" } as DaemonRecord;
const daemon: InstalledProcess = { pid: 42, started: "creation", command: '"app.exe" "cli.mjs" daemon run' };
function fixture(records = [record]) {
  let processes = [daemon];
  const closed: number[][] = [];
  let queries = 0;
  const port: InstallationPort = { records: () => records, processes: () => { queries++; return processes; },
    closeWindows: owners => { closed.push(owners.map(p => p.pid)); processes = []; }, cleanUpRecords: async () => true };
  return { port, closed, queries: () => queries, setProcesses: (value: InstalledProcess[]) => { processes = value; } };
}

test("installation refuses both CLI launchers and unregistered manual daemons without closing Desktop", async () => {
  for (const launcher of ["cli-start", "cli-run"] as const) {
    const h = fixture([{ ...record, launcher }]);
    await assert.rejects(prepareInstallation(h.port), /CLI daemon.*PID 42.*matching CLI/);
    assert.deepEqual(h.closed, []);
  }
  await assert.rejects(checkInstallation(fixture([]).port), /CLI daemon.*PID 42/);
});

test("installation requests close once for the checked processes, and queries once when there are none", async () => {
  const h = fixture();
  h.setProcesses([daemon, { pid: 9, started: "desktop", command: "app.exe" }]);
  await prepareInstallation(h.port);
  assert.deepEqual(h.closed, [[42, 9]]);
  assert.equal(h.queries(), 2);

  const idle = fixture();
  idle.setProcesses([]);
  await prepareInstallation(idle.port);
  assert.deepEqual(idle.closed, []);
  assert.equal(idle.queries(), 1);
});

function daemonFiles(t: TestContext) {
  const base = mkdtempSync(path.join(os.tmpdir(), "litzio-installation-"));
  const previous = process.env.LITZIO_DAEMON_DIR;
  process.env.LITZIO_DAEMON_DIR = base;
  t.after(() => {
    if (previous === undefined) delete process.env.LITZIO_DAEMON_DIR; else process.env.LITZIO_DAEMON_DIR = previous;
    rmSync(base, { recursive: true, force: true });
  });
  // One closing process, so that a record can change during the close request.
  let processes: InstalledProcess[] = [{ pid: 9, started: "desktop", command: "app.exe" }];
  const logs: string[] = [];
  const port = { ...installationPort(process.execPath, message => logs.push(message)), closeWindows: () => {},
    processes: () => { const current = processes; processes = []; return current; } };
  return { port, logs, write: (channel: "stable" | "beta", changes: Partial<DaemonRecord> = {}, lockChanges: Partial<DaemonRecord> = {}) => {
    const daemonHome = daemonDirectory(channel);
    const discovery = path.join(daemonHome, "instance.json"), lock = path.join(daemonHome, "daemon.lock");
    const owner: DaemonRecord = {
      ...record, daemonHome, executable: process.execPath, pid: process.pid, processStartedAt: "previous OS creation identity",
      startedAt: new Date().toISOString(), instanceId: channel, url: "http://127.0.0.1:32100",
      productVersion: "0.0.4-beta.6", protocolVersion: "4", roots: [], nonLoopback: false, ...changes,
    };
    mkdirSync(daemonHome, { recursive: true });
    writeFileSync(discovery, JSON.stringify(owner));
    writeFileSync(lock, JSON.stringify({ ...owner, ...lockChanges }));
    return [discovery, lock];
  } };
}

test("installation reclaims the dead generation across channels for this executable and preserves another installation", async t => {
  const { port, write } = daemonFiles(t);
  const stale = write("beta", { productVersion: "0.0.3", launcher: "cli-start" });
  const other = write("stable", { executable: import.meta.filename });
  await prepareInstallation(port);
  assert.deepEqual(stale.map(file => existsSync(file)), [false, false]);
  assert.deepEqual(other.map(file => existsSync(file)), [true, true]);
});

test("installation stops for a live owner and preserves inconsistent records without blocking", async t => {
  const { port, write, logs } = daemonFiles(t);
  const started = processStart(process.pid);
  assert.ok(started);
  for (const [discoveryChanges, lockChanges] of [
    [{ processStartedAt: started }, {}],
    [{}, { instanceId: "another owner" }],
    [{}, { processStartedAt: "another OS creation identity" }],
  ]) {
    const files = write("beta", discoveryChanges, lockChanges);
    const before = files.map(file => readFileSync(file, "utf8"));
    if (discoveryChanges.processStartedAt) {
      await assert.rejects(prepareInstallation(port), new RegExp(`PID ${process.pid}.*restart`, "i"));
    } else {
      assert.equal(await prepareInstallation(port), "records-retained");
      assert.match(logs.at(-1)!, /beta.*daemon.lock.*differ/);
    }
    assert.deepEqual(files.map(file => readFileSync(file, "utf8")), before);
  }
});

test("invalid discovery or lock does not prevent cleanup in another channel", async t => {
  const { port, write, logs } = daemonFiles(t);
  for (const index of [0, 1]) {
    const files = write("stable");
    writeFileSync(files[index], index ? "" : "\0");
    const before = files.map(file => readFileSync(file));
    const stale = write("beta", { pid: 2147483647 });
    assert.equal(await prepareInstallation(port), "records-retained");
    assert.deepEqual(files.map(file => readFileSync(file)), before);
    assert.deepEqual(stale.map(file => existsSync(file)), [false, false]);
    assert.ok(logs.at(-1)!.includes(path.basename(files[index])));
  }
});

test("an inaccessible PID permits deletion only with matching discovery and lock", async t => {
  const { port, write, logs } = daemonFiles(t);
  const pair = write("beta", { pid: 2147483647 });
  const [single, lock] = write("stable", { pid: 2147483647 });
  unlinkSync(lock);
  t.mock.method(process, "kill", () => { throw Object.assign(new Error("kill EPERM"), { code: "EPERM" }); });
  let absent = false;
  const query = t.mock.method(childProcess, "execFileSync", () => {
    if (absent) return "absent\r\n";
    throw Object.assign(new Error("lookup failed"), { code: "EPERM" });
  });
  syncBuiltinESMExports();
  t.after(() => { query.mock.restore(); syncBuiltinESMExports(); });
  assert.equal(await prepareInstallation(port), "records-retained");
  assert.deepEqual(pair.map(file => existsSync(file)), [false, false]);
  assert.ok(existsSync(single));
  assert.match(logs.join("\n"), /beta.*EPERM/);
  assert.match(logs.join("\n"), /stable.*EPERM/);
  if (process.platform === "win32") {
    absent = true;
    assert.equal(await prepareInstallation(port), "ready");
    assert.ok(!existsSync(single));
  }
});

test("a busy file is retried and a replacement during the retry survives", async t => {
  const { port, write, logs } = daemonFiles(t);
  const files = write("beta", { pid: 2147483647 });
  let calls = 0;
  t.mock.method(fs, "unlinkSync", (file: string) => {
    if (file === files[0] && ++calls !== 2) {
      if (calls === 3) write("beta", { executable: import.meta.filename, instanceId: "replacement" });
      throw Object.assign(new Error("busy"), { code: "EBUSY" });
    }
    unlinkSync(file);
  });
  assert.equal(await prepareInstallation(port), "ready");
  assert.deepEqual(files.map(file => existsSync(file)), [false, false]);
  write("beta", { pid: 2147483647 });
  assert.equal(await prepareInstallation(port), "records-retained");
  assert.match(logs.join("\n"), /instance.json.*EBUSY/);
  assert.deepEqual(files.map(file => JSON.parse(readFileSync(file, "utf8")).instanceId), ["replacement", "replacement"]);
});

test("a persistently busy discovery leaves both files and a diagnostic", async t => {
  const { port, write, logs } = daemonFiles(t);
  const files = write("beta", { pid: 2147483647 });
  const before = files.map(file => readFileSync(file));
  t.mock.method(fs, "unlinkSync", (file: string) => {
    if (file === files[0]) throw Object.assign(new Error("busy"), { code: "EBUSY" });
    unlinkSync(file);
  });
  assert.equal(await prepareInstallation(port), "records-retained");
  assert.match(logs.at(-1)!, /beta.*instance.json.*EBUSY/);
  assert.deepEqual(files.map(file => readFileSync(file)), before);
});

test("installation preserves a replacement daemon record published by another installation during close", async t => {
  const { port, write } = daemonFiles(t);
  const files = write("beta");
  let replacement: string[] = [];
  port.closeWindows = () => {
    write("beta", { executable: import.meta.filename, instanceId: "replacement" });
    replacement = files.map(file => readFileSync(file, "utf8"));
  };
  assert.equal(await prepareInstallation(port), "records-retained");
  assert.deepEqual(files.map(file => readFileSync(file, "utf8")), replacement);
});

test("installation reclaims a matching stale lock left after discovery was removed during close", async t => {
  const { port, write } = daemonFiles(t);
  const [discovery, lock] = write("beta");
  port.closeWindows = () => unlinkSync(discovery);
  await prepareInstallation(port);
  assert.equal(existsSync(lock), false);
});

test("installation reclaims stale discovery when its lock is missing", async t => {
  const { port, write } = daemonFiles(t);
  const [discovery, lock] = write("beta");
  unlinkSync(lock);
  await prepareInstallation(port);
  assert.deepEqual([discovery, lock].map(file => existsSync(file)), [false, false]);
});

test("a reused PID never proves Desktop ownership of a CLI process", async () => {
  const h = fixture();
  h.setProcesses([{ ...daemon, started: "new creation" }]);
  await assert.rejects(checkInstallation(h.port), /CLI daemon/);
});

test("only an empty path in a known different Windows session is ignored without requery", async t => {
  daemonFiles(t);
  const port = installationPort(process.execPath);
  const self = { pid: process.pid, sessionId: 1 };
  const other = { ...daemon, pid: process.pid + 1, sessionId: 0 };
  const missing = { ...other, executable: null };
  const query = t.mock.method(childProcess, "execFileSync", () => JSON.stringify([missing, self]));
  assert.equal(await prepareInstallation(port), "ready");
  assert.equal(query.mock.callCount(), 1);

  query.mock.mockImplementation(() => JSON.stringify([{ ...other, executable: process.execPath }, self]));
  await assert.rejects(checkInstallation(port), /CLI daemon/);
  for (const rows of [[missing], [missing, { ...self, sessionId: null }], [{ ...missing, sessionId: null }, self]]) {
    query.mock.mockImplementation(() => JSON.stringify(rows));
    assert.throws(() => port.processes(), /executable path.*PID/);
  }
});

for (const closing of [false, true]) {
  test(`a missing executable path can clear but blocks at the ${closing ? "shutdown" : "initial"} deadline`, async t => {
    const { write } = daemonFiles(t);
    const closeWindows = t.mock.fn((_owners: InstalledProcess[]) => {});
    const port = { ...installationPort(process.execPath), closeWindows };
    let now = 0;
    t.mock.method(Date, "now", () => now);
    // A slow initial CIM call must still leave time to recheck its first missing path.
    const firstMissing = closing ? 4_500 : 3_000;
    const limit = closing ? 10_000 : firstMissing + 2_000;
    const pid = process.pid + 1;
    const running = [{ pid, started: "creation", command: "app.exe", executable: process.execPath }];
    const missing = [{ pid, executable: null, sessionId: 1 }];
    const snapshots = (persistent: boolean) => [
      // A readable process first consumes part of the shutdown budget.
      ...(closing ? [{ at: 0, rows: running }, { at: 4_000, rows: running }] : []),
      { at: firstMissing, rows: missing },
      { at: limit - 100, rows: missing },
      { at: limit, rows: persistent ? missing : [] },
    ];
    let pending = snapshots(false);
    t.mock.method(childProcess, "execFileSync", () => {
      const snapshot = pending.shift();
      assert.ok(snapshot, "queried past deadline");
      now = snapshot.at;
      // Same session at the first check, no helper row during the shutdown check.
      return JSON.stringify(closing ? snapshot.rows : [...snapshot.rows, { pid: process.pid, sessionId: 1 }]);
    });
    assert.equal(await prepareInstallation(port), "ready");
    assert.deepEqual(closeWindows.mock.calls.map(call => call.arguments[0]), closing ? [running] : []);
    assert.equal(pending.length, 0);

    now = 0;
    pending = snapshots(true);
    const files = write("beta");
    await assert.rejects(prepareInstallation(port), new RegExp(`executable path.*PID ${pid}.*restart`));
    assert.equal(now, limit);
    assert.deepEqual(files.map(file => existsSync(file)), [true, true]);
  });
}

test("a failed query blocks immediately before record cleanup", async t => {
  const { write } = daemonFiles(t);
  const files = write("beta");
  const port = installationPort(process.execPath);
  const query = t.mock.method(childProcess, "execFileSync", () => { throw Object.assign(new Error(), { code: "EACCES" }); });
  await assert.rejects(prepareInstallation(port), /list running processes.*EACCES.*restart/);
  assert.equal(query.mock.callCount(), 1);
  assert.deepEqual(files.map(file => existsSync(file)), [true, true]);
});

test("mandatory Windows process query survives damaged optional-cleanup environment without repairing it", { skip: process.platform !== "win32" }, () => {
  const key = Object.keys(process.env).find(name => name.toLowerCase() === "systemroot");
  const saved = key && process.env[key];
  const damaged = "C:\\missing-windows-1164";
  // Another spelling than the child's SystemRoot, as Git Bash passes it (#2704).
  if (key) delete process.env[key];
  process.env.SYSTEMROOT = damaged;
  try {
    // Read-only OS query, no record reads, window closes, user data or registry writes.
    assert.equal(installationPort(process.execPath).processes().some(p => p.pid === process.pid), false);
    assert.equal(process.env.SystemRoot, damaged, "optional cleanup must still see its own failure");
  } finally {
    delete process.env.SYSTEMROOT;
    if (key) process.env[key] = saved;
  }
});

test("Windows identifies the same executable launched through the CLI junction", { skip: process.platform !== "win32" }, async t => {
  // CIM and process.execPath preserve the junction spelling. A port-only test cannot
  // establish this OS behavior; use one owned Node child, never a packaged installation.
  const base = mkdtempSync(path.join(os.tmpdir(), "litzio-1164-alias-"));
  const link = path.join(base, "app");
  // Unrelated node.exe processes can have unreadable paths during concurrent test runs.
  const installed = path.join(base, "installed");
  const executable = path.join(installed, `junction-probe-${process.pid}.exe`);
  t.after(() => {
    if (existsSync(link)) unlinkSync(link);
    rmSync(installed, { recursive: true, force: true });
    rmdirSync(base);
  });
  mkdirSync(installed);
  copyFileSync(process.execPath, executable);
  symlinkSync(installed, link, "junction");
  const child = spawn(path.join(link, path.basename(executable)), ["-e", "process.send({ready:true});setInterval(()=>{},1000)"], {
    windowsHide: true, stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  const exited = once(child, "exit");
  const timer = setTimeout(() => child.kill(), 15_000);
  try {
    await Promise.race([once(child, "message"), exited.then(() => { throw new Error("Alias probe exited before ready"); })]);
    const port = installationPort(executable);
    const owner = port.processes().find(p => p.pid === child.pid);
    assert.ok(owner, "canonical executable query includes the junction alias");
    await assert.rejects(checkInstallation({ ...port, records: () => [{ ...record, pid: owner.pid, processStartedAt: owner.started, launcher: "cli-run" }] }), /CLI daemon/);
    unlinkSync(link); // CLI Turn off can remove its junction while the daemon is still alive.
    assert.throws(() => port.processes(), { code: "ENOENT" }, "an unresolved live image must block installation, not disappear from its process list");
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
  }
});

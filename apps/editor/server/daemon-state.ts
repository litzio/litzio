import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, type ChildProcess, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { Agent } from "undici";
import { brand } from "../../../brand.ts";
import { DAEMON_PROTOCOL, sameInstance, type DaemonHealth, type DaemonIdentity } from "./daemon-protocol.ts";
import { DAEMON_INSTANCE_HEADER } from "../shared/daemon-version.ts";
import { daemonLog, DAEMON_LOG_ROTATE_BYTES } from "./daemon-log.ts";

export type DaemonRecord = DaemonHealth & { url: string };
export type DaemonChannel = "stable" | "beta" | "development";
export function daemonChannel(version: string): DaemonChannel {
  return version === "development" ? "development" : version.includes("-") ? "beta" : "stable";
}

/** Shared launch handshake; the caller retains Desktop ownership and shutdown policy. */
export async function startDaemonChild(options: {
  directory: string; bin: string; args: string[];
  launcher: "desktop" | "cli-start";
  onChild?: (child: ChildProcess) => void;
}): Promise<{ record: DaemonRecord | undefined; identity: DaemonIdentity | undefined }> {
  const { directory, launcher } = options;
  prepareDaemonDirectory(directory);
  const log = path.join(directory, "daemon.log");
  rotateDaemonLog(log);
  const fd = fs.openSync(log, "a", 0o600);
  let identity: DaemonIdentity | undefined;
  try {
    const child = spawn(options.bin, options.args, {
      detached: true, windowsHide: true, stdio: ["ignore", fd, fd, "ipc"],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1",
        ...(launcher === "desktop" ? { LITZIO_DESKTOP_DAEMON: "1" } : { LITZIO_DAEMON_START: "1" }) },
    });
    options.onChild?.(child);
    const trace = (event: string) => daemonLog(`parent pid=${process.pid} child=${child.pid} ${event}`, {
      write: line => fs.writeSync(fd, line),
    });
    if (child.pid !== undefined) trace("spawned");
    const event = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (child.connected) child.disconnect();
        reject(new Error(`Daemon startup was not confirmed. Inspect ${log}`));
      }, 15_000);
      const done = (event: string) => { clearTimeout(timer); resolve(event); };
      child.once("error", error => { clearTimeout(timer); reject(error); });
      child.once("message", (message: any) => {
        if (message?.ready === true) identity = message.identity;
        done(message?.ready === true ? "ready received" : "message received");
      });
      child.once("exit", (code, signal) => done(`exit received code=${code} signal=${signal}`)); // A concurrent candidate may own the lock.
      if (launcher === "cli-start") child.unref();
    });
    trace(event);
  } finally { fs.closeSync(fd); }
  let record: DaemonRecord | undefined;
  for (let i = 0; i < 100; i++) {
    record = readDaemonRecord(directory);
    if (record) break;
    if (!fs.existsSync(path.join(directory, "daemon.lock"))) throw new Error(`Daemon startup failed. Inspect ${log}`);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return { record, identity };
}

/** One previous generation, like desktop.log; a running daemon keeps appending to its own file. */
export function rotateDaemonLog(log: string): void {
  try { if (fs.statSync(log).size > DAEMON_LOG_ROTATE_BYTES) fs.renameSync(log, `${log}.old`); }
  catch { /* Missing or locked: keep appending rather than block startup. */ }
}

function daemonUser(): string {
  if (process.platform !== "win32") return `uid:${os.userInfo().uid}`;
  const result = execFileSync("whoami", ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", windowsHide: true });
  const sid = result.match(/"(S-1-(?:\d+-)+\d+)"\s*$/)?.[1];
  if (!sid) throw new Error("Cannot determine the Windows user SID for the daemon origin.");
  return `sid:${sid}`;
}

/** Stable user slots below the dynamic-port range; never probe or silently select a new origin. */
export function daemonPort(channel: DaemonChannel, user = daemonUser()): number {
  const slot = createHash("sha256").update(`${brand.appId}\0${user}`).digest().readUInt32BE(0) % 8192;
  return 20000 + slot * 3 + ({ stable: 0, beta: 1, development: 2 })[channel];
}
export const daemonDirectory = (channel: DaemonChannel) => path.join(process.env.LITZIO_DAEMON_DIR ?? path.join(os.homedir(), brand.folders.shared, "daemon"), channel);

/** OS process creation identity; an HTTP timeout is never evidence of a dead owner. */
export function processStart(pid: number): string | undefined {
  try { process.kill(pid, 0); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ESRCH") return; throw error; }
  if (process.platform === "win32") {
    // Keep mandatory identity queries working when optional CLI cleanup has a damaged
    // SystemRoot; never repair the caller's own environment.
    const windows = process.env.WINDIR ?? "C:\\Windows";
    // Keep the exact microsecond identity used by existing records and the installer's CIM snapshot.
    // If the process exits during lookup or StartTime is inaccessible, retain CIM's outcome.
    const lookup = `
      $ErrorActionPreference = 'Stop'
      try {
        $ticks = (Get-Process -Id ${pid}).StartTime.ToUniversalTime().Ticks
        $ticks - ($ticks % 10)
      } catch {
        $p = Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}'
        if ($p) { $p.CreationDate.ToUniversalTime().Ticks }
      }
    `;
    const value = execFileSync(path.join(windows, "System32/WindowsPowerShell/v1.0/powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", lookup], { encoding: "utf8", windowsHide: true, env: { ...process.env, SystemRoot: windows } }).trim();
    return value || undefined;
  }
  if (process.platform === "linux") {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
      return `${fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim()}:${stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19]}`;
    } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return; throw error; }
  }
  return execFileSync("ps", ["-p", String(pid), "-o", "lstart="], { encoding: "utf8" }).trim() || undefined;
}

/** Start/reconnect or installation preparation: no background restart or process killing. */
export function reclaimStaleDaemon(directory: string, expected?: DaemonRecord): boolean {
  const lock = path.join(directory, "daemon.lock"), file = path.join(directory, "instance.json");
  const sameOwner = (a: DaemonIdentity & { processStartedAt: string }, b: DaemonIdentity & { processStartedAt: string }) =>
    sameInstance(a, b) && a.processStartedAt === b.processStartedAt;
  const readExpectedRecord = () => {
    const record = readDaemonRecord(directory);
    if (expected && record && (!sameOwner(record, expected) || record.executable !== expected.executable)) {
      throw new Error("Daemon discovery changed during installation preparation.");
    }
    return record;
  };
  let bytes: string;
  try { bytes = fs.readFileSync(lock, "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    if (!expected || !readExpectedRecord() || processStart(expected.pid) === expected.processStartedAt) return false;
    // Installation preparation has already waited for every other process using this executable to exit.
    if (!readExpectedRecord()) return false;
    fs.unlinkSync(file);
    return true;
  }
  const owner = JSON.parse(bytes) as DaemonIdentity & { processStartedAt: string };
  if (!Number.isSafeInteger(owner.pid) || owner.pid < 1 || !owner.processStartedAt) throw new Error("Invalid daemon lock; inspect it before restarting.");
  if (expected && !sameOwner(owner, expected)) throw new Error("Daemon lock differs from the discovery observed before installation.");
  if (processStart(owner.pid) === owner.processStartedAt) return false;
  const record = readExpectedRecord();
  if (record && !sameInstance(record, owner)) throw new Error("Discovery and lock identity differ; refusing cleanup.");
  if (fs.readFileSync(lock, "utf8") !== bytes) throw new Error("Daemon lock changed during stale inspection.");
  if (record) fs.unlinkSync(file);
  fs.unlinkSync(lock);
  return true;
}

/** Keep instance records and locks private to the OS user; this is not HTTP authentication. */
export function prepareDaemonDirectory(directory: string): void {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (process.platform === "win32") {
    const user = execFileSync("whoami", [], { encoding: "utf8", windowsHide: true }).trim();
    execFileSync("icacls", [directory, "/inheritance:r", "/grant:r", `${user}:(OI)(CI)F`], { stdio: "pipe", windowsHide: true });
  } else fs.chmodSync(directory, 0o700);
}

export function readDaemonRecord(directory: string): DaemonRecord | undefined {
  try {
    const record = JSON.parse(fs.readFileSync(path.join(directory, "instance.json"), "utf8"));
    if (!["desktop", "cli-start", "cli-run"].includes(record.launcher) || !Number.isSafeInteger(record.pid) || record.pid < 1 || typeof record.startedAt !== "string" || !Number.isFinite(Date.parse(record.startedAt)) ||
        typeof record.instanceId !== "string" || !record.instanceId ||
        ![record.processStartedAt, record.productVersion, record.protocolVersion, record.daemonHome, record.executable].every(value => typeof value === "string" && value.length > 0) ||
        !Array.isArray(record.roots) || !record.roots.every((root: unknown) => typeof root === "string") || typeof record.nonLoopback !== "boolean" ||
        (record.log !== undefined && typeof record.log !== "string") || !/^http:\/\/127\.0\.0\.1:\d+$/.test(record.url)) throw new Error("Invalid daemon discovery record.");
    return record;
  } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return; throw error; }
}

export function acquireDaemonLock(file: string, identity: DaemonIdentity): () => void {
  let fd: number;
  try { fd = fs.openSync(file, "wx", 0o600); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error("Daemon lock exists. Inspect status/logs; never kill a process or remove a lock based only on its PID.");
    throw error;
  }
  try { fs.writeFileSync(fd, JSON.stringify(identity)); } finally { fs.closeSync(fd); }
  return () => {
    const current = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!sameInstance(current, identity)) throw new Error("Daemon lock ownership changed; refusing cleanup.");
    fs.unlinkSync(file);
  };
}

export async function daemonRpc(record: DaemonRecord, route: string, body?: unknown, { protocol = DAEMON_PROTOCOL, instanceId }: { protocol?: string; instanceId?: string } = {}) {
  // Low-frequency control requests must not inherit an idle socket from fetch's pool.
  // In particular, synchronous installation checks can delay processing its close event.
  const dispatcher = new Agent({ pipelining: 0 });
  try {
    const options = { dispatcher, method: body === undefined ? "GET" : "POST",
      headers: { "X-Litzio-Protocol": protocol, Origin: record.url, "Content-Type": "application/json",
        ...(instanceId === undefined ? {} : { [DAEMON_INSTANCE_HEADER]: instanceId }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10_000) };
    const response = await fetch(record.url + route, options);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? `Daemon request failed (${response.status}).`);
    return result;
  } finally { await dispatcher.destroy(); }
}

export async function inspectDaemon(record: DaemonRecord, productVersion: string, warn: (message: string) => void = console.error): Promise<DaemonHealth> {
  let health: DaemonHealth;
  try { health = await daemonRpc(record, "/daemon/health") as DaemonHealth; }
  catch (error) { throw new Error(`Recorded daemon (pid ${record.pid}, ${record.url}) is not responding or incompatible: ${(error as Error).message}. Inspect its log; use the matching CLI to stop/restart it.`, { cause: error }); }
  if (!sameInstance(record, health)) throw new Error("Daemon identity changed; refusing this discovery record.");
  if (health.protocolVersion !== DAEMON_PROTOCOL) throw new Error("Daemon protocol mismatch. Use the CLI matching the running daemon to stop it, or Ctrl+C in its foreground terminal; then start the desired version.");
  if (health.productVersion !== productVersion) warn(`WARNING: daemon product ${health.productVersion}, client ${productVersion}. Connection retained; restart explicitly with daemon stop --confirm then daemon start. Other clients/jobs may be interrupted.`);
  return health;
}

export async function stopDaemon(record: DaemonRecord, productVersion: string): Promise<void> {
  await inspectDaemon(record, productVersion);
  await daemonRpc(record, "/daemon/stop", { ...record, confirm: true });
}

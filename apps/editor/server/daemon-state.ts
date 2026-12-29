import fs from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { execFile, spawn, type ChildProcess, execFileSync } from "node:child_process";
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
  signal?: AbortSignal;
}): Promise<{ record: DaemonRecord | undefined; identity: DaemonIdentity | undefined }> {
  const { directory, launcher, signal } = options;
  signal?.throwIfAborted();
  prepareDaemonDirectory(directory);
  const log = path.join(directory, "daemon.log");
  rotateDaemonLog(log);
  const fd = fs.openSync(log, "a", 0o600);
  let identity: DaemonIdentity | undefined;
  let startupError: string | undefined;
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
      const timer = launcher === "cli-start" ? setTimeout(() => {
        if (child.connected) child.disconnect();
        reject(new Error(`Daemon startup was not confirmed. Inspect ${log}`));
      }, 15_000) : undefined;
      const abort = () => reject(signal?.reason);
      signal?.addEventListener("abort", abort, { once: true });
      const cleanup = () => { clearTimeout(timer); signal?.removeEventListener("abort", abort); };
      const done = (event: string) => { cleanup(); resolve(event); };
      child.once("error", error => { cleanup(); reject(error); });
      child.once("message", (message: any) => {
        if (launcher === "desktop" && typeof message?.startupError === "string") {
          startupError = message.startupError;
          return;
        }
        if (message?.ready === true) identity = message.identity;
        done(message?.ready === true ? "ready received" : "message received");
      });
      child.once("exit", (code, signal) => done(`exit received code=${code} signal=${signal}`)); // A concurrent candidate may own the lock.
      if (launcher === "cli-start") child.unref();
    });
    trace(event);
    if (launcher === "desktop" && !identity) startupError ??= event;
  } finally { fs.closeSync(fd); }
  let record: DaemonRecord | undefined;
  for (let i = 0; i < 100; i++) {
    signal?.throwIfAborted();
    record = readDaemonRecord(directory);
    if (record) break;
    if (!fs.existsSync(path.join(directory, "daemon.lock"))) {
      throw new Error(`Daemon startup failed${startupError ? `: ${startupError}` : ""}. Inspect ${log}`);
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return { record, identity };
}

/** One previous generation, like desktop.log; a running daemon keeps appending to its own file. */
export function rotateDaemonLog(log: string): void {
  try { if (fs.statSync(log).size > DAEMON_LOG_ROTATE_BYTES) fs.renameSync(log, `${log}.old`); }
  catch { /* Missing or locked: keep appending rather than block startup. */ }
}

const windowsDirectory = () => process.env.WINDIR ?? "C:\\Windows";
/** PATH may put a same-named GNU tool first (Git for Windows, MSYS2, Cygwin). */
const system32 = (file: string) => path.join(windowsDirectory(), "System32", file);
/** Child environment with SystemRoot set once. Names are case-insensitive on Windows and
 *  Git Bash passes SYSTEMROOT, so a second spelling could reach the child instead. */
export function systemRootEnvironment(windows: string): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.toLowerCase() === "systemroot") delete env[key];
  return { ...env, SystemRoot: windows };
}

function daemonUser(): string {
  if (process.platform !== "win32") return `uid:${os.userInfo().uid}`;
  const result = execFileSync(system32("whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", windowsHide: true });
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
export function processStart(pid: number, purpose: "inspect" | "terminate" = "inspect"): string | undefined {
  const check = processProbe(pid, purpose);
  return check?.(readProcessStart(pid));
}

export async function processStartAsync(pid: number, purpose: "inspect" | "terminate" = "inspect"): Promise<string | undefined> {
  const check = processProbe(pid, purpose);
  if (!check) return;
  if (process.platform === "linux") {
    try {
      const stat = await fs.promises.readFile(`/proc/${pid}/stat`, "utf8");
      return check(linuxProcessStart(stat, await fs.promises.readFile("/proc/sys/kernel/random/boot_id", "utf8")));
    } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return check(undefined); throw error; }
  }
  const { file, args, env } = processStartCommand(pid);
  const { stdout } = await promisify(execFile)(file, args, { encoding: "utf8", windowsHide: true, env });
  return check(stdout.trim() || undefined);
}

function processProbe(pid: number, purpose: "inspect" | "terminate") {
  let denied: unknown;
  try { process.kill(pid, 0); } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return;
    // A protected PID can still have a readable creation time. Termination requires the probe to succeed.
    if (code !== "EPERM" || purpose === "terminate") throw error;
    denied = error;
  }
  return (started: string | undefined) => {
    if (process.platform === "win32") {
      // Only a completed lookup can distinguish a missing PID from a failed query.
      if (started === "absent") return;
      if (!started || !/^[1-9]\d{16,17}0$/.test(started)) throw denied ?? new Error("Invalid Windows process creation time.");
    }
    // A restricted process listing on other platforms may hide the PID altogether.
    if (denied && !started) throw denied;
    return started;
  };
}

function processStartCommand(pid: number) {
  if (process.platform === "win32") {
    // Keep mandatory identity queries working when optional CLI cleanup has a damaged
    // SystemRoot; never repair the caller's own environment.
    const windows = windowsDirectory();
    // Keep the exact microsecond identity used by existing records and the installer's CIM snapshot.
    // Require the querying shell's own row before accepting a missing PID from CIM.
    const lookup = `
      $ErrorActionPreference = 'Stop'
      try {
        $process = Get-Process -Id ${pid}
        $ticks = $process.StartTime.ToUniversalTime().Ticks
        $ticks - ($ticks % 10)
      } catch {
        $rows = @(Get-CimInstance Win32_Process -Filter "ProcessId = ${pid} OR ProcessId = $PID")
        if ($rows.ProcessId -notcontains $PID) { throw 'Incomplete process lookup' }
        $p = $rows | Where-Object { $_.ProcessId -eq ${pid} }
        if ($p) { $p.CreationDate.ToUniversalTime().Ticks }
        elseif ($process) {
          # The process may have exited between Get-Process and reading StartTime.
          try { $null = Get-Process -Id ${pid} }
          catch {
            if ($_.FullyQualifiedErrorId -ne 'NoProcessFoundForGivenId,Microsoft.PowerShell.Commands.GetProcessCommand') { throw }
            'absent'
            return
          }
          throw 'Inconsistent process lookup'
        }
        else { 'absent' }
      }
    `;
    return { file: path.join(windows, "System32/WindowsPowerShell/v1.0/powershell.exe"),
      args: ["-NoProfile", "-NonInteractive", "-Command", lookup], env: systemRootEnvironment(windows) };
  }
  return { file: "ps", args: ["-p", String(pid), "-o", "lstart="], env: process.env };
}

function linuxProcessStart(stat: string, bootId: string): string {
  return `${bootId.trim()}:${stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19]}`;
}

function readProcessStart(pid: number): string | undefined {
  if (process.platform === "linux") {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
      return linuxProcessStart(stat, fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8"));
    } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return; throw error; }
  }
  const { file, args, env } = processStartCommand(pid);
  return execFileSync(file, args, { encoding: "utf8", windowsHide: true, env }).trim() || undefined;
}

export const sameOwner = (a: DaemonIdentity & { processStartedAt: string }, b: DaemonIdentity & { processStartedAt: string }) =>
  sameInstance(a, b) && a.processStartedAt === b.processStartedAt;

/** Start/reconnect or cleanup after verified termination: no background restart or process killing. */
export function reclaimStaleDaemon(directory: string, expected?: DaemonIdentity & Pick<DaemonRecord, "processStartedAt" | "executable">): boolean {
  const lock = path.join(directory, "daemon.lock"), file = path.join(directory, "instance.json");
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
    const record = readExpectedRecord();
    if (!record) return false;
    try { if (processStart(record.pid) === record.processStartedAt) return false; }
    catch (error) {
      if (expected) throw error;
      return false; // Startup can still try the recorded endpoint.
    }
    // The expected generation has exited. Recheck discovery after the process probe.
    if (readDaemonLock(directory) || JSON.stringify(readExpectedRecord()) !== JSON.stringify(record)) {
      throw new Error("Daemon records changed during recovery.");
    }
    fs.unlinkSync(file);
    return true;
  }
  const owner = parseLock(bytes);
  if (expected && !sameOwner(owner, expected)) throw new Error("Daemon lock differs from the discovery observed before installation.");
  const record = readExpectedRecord();
  if (processStart(owner.pid) === owner.processStartedAt) return false;
  if (record && !sameOwner(record, owner) && (expected || processStart(record.pid) === record.processStartedAt)) {
    throw new Error("Discovery and lock identity differ; refusing cleanup.");
  }
  if (JSON.stringify(readExpectedRecord()) !== JSON.stringify(record)) throw new Error("Daemon records changed during recovery.");
  if (fs.readFileSync(lock, "utf8") !== bytes) throw new Error("Daemon lock changed during stale inspection.");
  if (record) fs.unlinkSync(file);
  fs.unlinkSync(lock);
  return true;
}

/** Keep instance records and locks private to the OS user; this is not HTTP authentication. */
export function prepareDaemonDirectory(directory: string): void {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (process.platform === "win32") {
    const user = execFileSync(system32("whoami.exe"), [], { encoding: "utf8", windowsHide: true }).trim();
    execFileSync(system32("icacls.exe"), [directory, "/inheritance:r", "/grant:r", `${user}:(OI)(CI)F`], { stdio: "pipe", windowsHide: true });
  } else fs.chmodSync(directory, 0o700);
}

export function readDaemonRecord(directory: string): DaemonRecord | undefined {
  try {
    const record = JSON.parse(fs.readFileSync(path.join(directory, "instance.json"), "utf8"));
    if (!record || !["desktop", "cli-start", "cli-run"].includes(record.launcher) || !Number.isSafeInteger(record.pid) || record.pid < 1 || typeof record.startedAt !== "string" || !Number.isFinite(Date.parse(record.startedAt)) ||
        typeof record.instanceId !== "string" || !record.instanceId ||
        ![record.processStartedAt, record.productVersion, record.protocolVersion, record.daemonHome, record.executable].every(value => typeof value === "string" && value.length > 0) ||
        !Array.isArray(record.roots) || !record.roots.every((root: unknown) => typeof root === "string") || typeof record.nonLoopback !== "boolean" ||
        (record.log !== undefined && typeof record.log !== "string") || !/^http:\/\/127\.0\.0\.1:\d+$/.test(record.url)) throw new SyntaxError("Invalid daemon discovery record.");
    return record;
  } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return; throw error; }
}

function parseLock(bytes: string) {
  const owner = JSON.parse(bytes) as DaemonIdentity & { processStartedAt: string };
  if (!owner || !Number.isSafeInteger(owner.pid) || owner.pid < 1 || typeof owner.processStartedAt !== "string" || !owner.processStartedAt ||
      typeof owner.startedAt !== "string" || !Number.isFinite(Date.parse(owner.startedAt)) || typeof owner.instanceId !== "string" || !owner.instanceId) {
    throw new SyntaxError("Invalid daemon lock.");
  }
  return owner;
}

export function readDaemonLock(directory: string) {
  try { return parseLock(fs.readFileSync(path.join(directory, "daemon.lock"), "utf8")); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
}

// Only record inspection/cleanup failures describe these steps. A failed port
// reservation or health check does not prove anything about the old owner.
function recordFailure(error: unknown): never {
  if (error instanceof Error && (error as NodeJS.ErrnoException).syscall !== "listen") {
    const blocked = (error as NodeJS.ErrnoException).syscall === "unlink";
    Object.assign(error, { daemonFailure: blocked ? "blocked" : "unconfirmed" });
  }
  throw error;
}

/** A verified local response needs no stale cleanup or synchronous OS creation-time lookup. */
export async function discoverDaemonForStart(directory: string, port: number,
  inspect: (record: DaemonRecord) => Promise<DaemonHealth>,
): Promise<{ record: DaemonRecord | undefined; health?: DaemonHealth }> {
  let record, lock;
  try {
    lock = readDaemonLock(directory);
    record = readDaemonRecord(directory);
  } catch (error) {
    if (!(error instanceof SyntaxError)) recordFailure(error);
  }
  if (!record || !lock || !sameOwner(record, lock) || record.url !== `http://127.0.0.1:${port}` ||
      record.protocolVersion !== DAEMON_PROTOCOL || record.nonLoopback || record.roots.length) {
    return { record: await prepareDaemonStart(directory, port).catch(recordFailure) };
  }

  const result = await inspect(record).then(health => ({ health }), error => ({ error }));
  if ("health" in result && sameOwner(result.health, record)) return { record, health: result.health };

  const current = await prepareDaemonStart(directory, port).catch(recordFailure);
  // A stalled generation has already consumed its health deadline. Only probe a replacement.
  if (!current || !sameOwner(current, record)) return { record: current };
  if ("error" in result) throw result.error;
  return { record: current, health: result.health };
}

/** Only startup can recover malformed discovery. Status and installation remain read-only for damaged data. */
export async function prepareDaemonStart(directory: string, port: number) {
  try {
    reclaimStaleDaemon(directory);
    return readDaemonRecord(directory);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  const files = ["instance.json", "daemon.lock"].map(name => path.join(directory, name));
  const snapshot = (file: string) => {
    try {
      const stat = fs.lstatSync(file, { bigint: true });
      if (!stat.isFile()) throw new Error("Unsafe daemon record.");
      return { id: [stat.dev, stat.ino, stat.mtimeNs].join(":"), bytes: fs.readFileSync(file, "utf8") };
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  };
  const before = files.map(snapshot);
  // A concurrent launcher may still be writing. Never remove a changed or live generation.
  await new Promise(resolve => setTimeout(resolve, 1000));
  for (const item of before) {
    if (!item) continue;
    let owner;
    try { owner = JSON.parse(item.bytes); } catch { continue; }
    if (!Number.isSafeInteger(owner?.pid) || owner.pid < 1) continue;
    const started = processStart(owner.pid);
    if (!started) continue;
    try { if (parseLock(item.bytes).processStartedAt !== started) continue; }
    catch { /* A PID alone cannot rule out a live owner. */ }
    throw new Error("Damaged daemon records may belong to a running process.");
  }
  const reservation = createServer(socket => socket.destroy());
  try {
    await new Promise<void>((resolve, reject) => {
      reservation.once("error", reject);
      reservation.listen({ port, host: "127.0.0.1", exclusive: true }, resolve);
    });
    if (JSON.stringify(files.map(snapshot)) !== JSON.stringify(before)) throw new Error("Daemon records changed during recovery.");
    // Revalidate the parse failure too: another launch may have replaced the files before the snapshot.
    try { readDaemonLock(directory); readDaemonRecord(directory); }
    catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      files.forEach((file, index) => { if (before[index]) fs.unlinkSync(file); });
      return;
    }
    throw new Error("Daemon records changed during recovery.");
  } finally { if (reservation.listening) await new Promise<void>(resolve => reservation.close(() => resolve())); }
}

export function acquireDaemonLock(file: string, identity: DaemonIdentity): () => void {
  // Publish a complete identity exclusively. A stalled writer never exposes an empty lock.
  const temporary = file + "." + crypto.randomUUID() + ".tmp";
  fs.writeFileSync(temporary, JSON.stringify(identity), { flag: "wx", mode: 0o600 });
  try { fs.linkSync(temporary, file); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error("Daemon lock exists. Inspect status/logs; never kill a process or remove a lock based only on its PID.");
    throw error;
  } finally { fs.unlinkSync(temporary); }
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
    // A server that sent headers has responded, even when the body stalls.
    const result = await response.json().catch(error => { throw new Error("Invalid daemon response.", { cause: options.signal.aborted ? options.signal.reason : error }); });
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

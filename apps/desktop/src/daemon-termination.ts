import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { daemonDirectory, daemonPort, processStartAsync, readDaemonLock, readDaemonRecord, reclaimStaleDaemon, systemRootEnvironment, type DaemonChannel, type DaemonRecord } from "../../editor/server/daemon-state.ts";
import { sameInstance } from "../../editor/server/daemon-protocol.ts";

export async function verifyDaemonOwner(channel: DaemonChannel, target: DaemonRecord) {
  const directory = daemonDirectory(channel);
  const record = readDaemonRecord(directory);
  const lock = readDaemonLock(directory);
  if (process.platform !== "win32" || !record || !lock || target.pid === process.pid ||
      !sameInstance(record, target) || !sameInstance(lock, target) ||
      record.processStartedAt !== target.processStartedAt || lock.processStartedAt !== target.processStartedAt ||
      record.executable !== target.executable || record.daemonHome !== directory ||
      record.url !== `http://127.0.0.1:${daemonPort(channel)}` || record.url !== target.url ||
      record.nonLoopback || record.roots.length || await processStartAsync(target.pid, "terminate") !== target.processStartedAt) {
    throw new Error("Cannot verify daemon ownership.");
  }
}

// Open the Windows handle before reading StartTime and keep it through Kill and WaitForExit.
// Re-read both identities on that side of the process boundary. Never terminate a process tree.
const terminate = `
  $ErrorActionPreference = 'Stop'
  $target = $env:LITZIO_TERMINATION_TARGET | ConvertFrom-Json
  $p = Get-Process -Id $target.pid
  try {
    $null = $p.Handle
    $ticks = $p.StartTime.ToUniversalTime().Ticks
    if (($ticks - ($ticks % 10)).ToString() -cne $target.processStartedAt -or $p.Path -ne $target.executable) { throw 'Process changed' }
    foreach ($name in 'instance.json','daemon.lock') {
      $file = [IO.Path]::Combine($target.daemonHome, $name)
      $current = [IO.File]::ReadAllText($file) | ConvertFrom-Json
      foreach ($field in 'pid','processStartedAt','startedAt','instanceId') {
        if ($current.$field -cne $target.$field) { throw 'Daemon identity changed' }
      }
    }
    $p.Kill()
    if (!$p.WaitForExit(5000)) { throw 'Daemon exit was not confirmed' }
  } finally { $p.Dispose() }
`;

export async function terminateDaemon(channel: DaemonChannel, target: DaemonRecord, reason: string, log: (message: string) => void) {
  const action = `daemon force stop pid=${target.pid} instance=${target.instanceId} reason=${reason}`;
  log(action);
  try {
    await verifyDaemonOwner(channel, target);
    const windows = process.env.WINDIR ?? "C:\\Windows";
    await promisify(execFile)(path.join(windows, "System32/WindowsPowerShell/v1.0/powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-Command", terminate], { windowsHide: true, timeout: 10_000,
        env: { ...systemRootEnvironment(windows), LITZIO_TERMINATION_TARGET: JSON.stringify(target) } });
    reclaimStaleDaemon(daemonDirectory(channel), target);
    log(action + " confirmed");
  } catch (error) {
    log(action + " failed");
    const detail = (error as { stderr?: string }).stderr?.trim() || String(error);
    throw new Error(`Cannot verify daemon termination. ${detail}`, { cause: error });
  }
}

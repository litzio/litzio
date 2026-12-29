import childProcess from "node:child_process";
import fs, { realpathSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import path from "node:path";
import { daemonDirectory, processStart, readDaemonLock, readDaemonRecord, sameOwner, systemRootEnvironment, type DaemonRecord } from "../../editor/server/daemon-state.ts";

/** Private WM_APP intent, followed by ordinary WM_CLOSE (also works with pre-tray builds). */
export const INSTALLATION_CLOSE_MESSAGE = 0x8148;

// MainWindowHandle omits hidden windows. Enumerate top-level Electron windows instead; no
// title/visibility dependency and no image-name termination. Compiled only to close windows.
const windowApi = `Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class DesktopWindows {
  delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr p);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder name, int size);
  [DllImport("user32.dll", SetLastError=true)] static extern IntPtr SendMessageTimeout(IntPtr h, uint msg, IntPtr w, IntPtr l, uint flags, uint timeout, out IntPtr result);
  [DllImport("user32.dll", SetLastError=true)] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  public static IntPtr[] Find(uint owner) {
    var found = new List<IntPtr>();
    EnumWindows((h, p) => { uint pid; GetWindowThreadProcessId(h, out pid);
      var name = new StringBuilder(256); GetClassName(h, name, name.Capacity);
      if (pid == owner && name.ToString() == "Chrome_WidgetWin_1") found.Add(h);
      return true;
    }, IntPtr.Zero);
    return found.ToArray();
  }
  public static void Close(IntPtr h) {
    IntPtr result;
    if (SendMessageTimeout(h, ${INSTALLATION_CLOSE_MESSAGE}, IntPtr.Zero, IntPtr.Zero, 2, 2000, out result) == IntPtr.Zero)
      throw new Exception("Desktop installation exit intent was not delivered.");
    if (!PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero)) throw new Exception("Desktop WM_CLOSE was not delivered.");
  }
}
'@; `;

export type InstalledProcess = { pid: number; started: string; command: string; executable?: string };
export interface InstallationPort {
  processes(): InstalledProcess[];
  records(onRetained?: () => void): DaemonRecord[];
  /** Asks the windows of these processes to close. Processes without a window are left alone. */
  closeWindows(processes: InstalledProcess[]): void;
  cleanUpRecords(records: DaemonRecord[]): Promise<boolean>;
}

type Log = (message: string) => void;
const recovery = "Save your work, restart the PC and try again.";

function reason(error: unknown) {
  // Neither malformed JSON fragments nor the PowerShell command line belong in diagnostics.
  if (error instanceof SyntaxError) return "invalid record";
  const { code, status } = (error ?? {}) as NodeJS.ErrnoException & { status?: number };
  return code ?? (status != null ? `exit ${status}` : "unknown error");
}

/** Only after the executable is idle. Startup and forced shutdown use reclaimStaleDaemon instead. */
async function cleanUpRecord(expected: DaemonRecord, log: Log): Promise<boolean> {
  const directory = expected.daemonHome, channel = path.basename(directory);
  let file = "instance.json";
  let probeFailed = false;
  let removedDiscovery = false;
  let checked = false;
  let retries = 0;
  for (;;) {
    try {
      file = "instance.json";
      const record = readDaemonRecord(directory);
      if (record && (!sameOwner(record, expected) || record.executable !== expected.executable)) {
        log(`${channel}/instance.json changed owner`);
        return false;
      }
      if (!checked) {
        if (!record) {
          file = "daemon.lock";
          const lock = readDaemonLock(directory);
          if (!lock) return true;
          if (!sameOwner(lock, expected)) {
            log(`${channel}/daemon.lock changed owner`);
            return false;
          }
        }
        let started: string | undefined;
        try { started = processStart(expected.pid); }
        catch (error) {
          probeFailed = true;
          log(`${channel}/${file} PID ${expected.pid} lookup failed (${reason(error)})`);
        }
        if (started === expected.processStartedAt) {
          throw new InstallationBlocked(`${channel}/${file} belongs to a running daemon (PID ${expected.pid}). ${recovery}`);
        }
        checked = true;
        // The OS probe can take time. Recheck ownership after it, and again after any wait.
        continue;
      }
      file = "daemon.lock";
      const lock = readDaemonLock(directory);
      if (!record && !lock) return true;
      if (lock && !sameOwner(lock, expected)) {
        log(`${channel}/daemon.lock and instance.json owners differ`);
        return false;
      }
      if (probeFailed && !(lock && (record || removedDiscovery))) return false;
      if (record) {
        file = "instance.json";
        fs.unlinkSync(path.join(directory, file));
        removedDiscovery = true;
      }
      if (lock) {
        file = "daemon.lock";
        const current = readDaemonLock(directory);
        if (!current) return true;
        if (!sameOwner(current, expected)) {
          log(`${channel}/daemon.lock changed owner`);
          return false;
        }
        fs.unlinkSync(path.join(directory, file));
      }
      return true;
    } catch (error) {
      if (error instanceof InstallationBlocked) throw error;
      const detail = reason(error);
      log(`${channel}/${file} cleanup failed (${detail})`);
      if (!["EBUSY", "EPERM", "EACCES"].includes(detail) || retries++ >= 3) return false;
      await delay(150);
    }
  }
}

class InstallationBlocked extends Error {}
class UnreadableProcessPath extends InstallationBlocked {}

/** Never use image-name taskkill: another channel/installation can use the same image name. */
export function installationPort(executable: string, log: Log = () => {}): InstallationPort {
  const windows = process.env.WINDIR ?? "C:\\Windows";
  const ps = (script: string, input = "") => childProcess.execFileSync(path.join(windows, "System32/WindowsPowerShell/v1.0/powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-Command", `$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); $inputText = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())); ${script}`],
    // PowerShell cannot even initialize with a damaged SystemRoot. Keep the OS query tied
    // to its Windows executable; do not repair the parent/optional CLI cleanup environment.
    { input: Buffer.from(input, "utf8").toString("base64"), encoding: "utf8", windowsHide: true, env: systemRootEnvironment(windows) });
  const target = realpathSync.native(executable).toLowerCase();
  const samePath = (file: string) => {
    try { return realpathSync.native(file).toLowerCase() === target; }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error; }
  };
  return {
    processes: () => {
      const rows: (InstalledProcess & { sessionId: number | null })[] = JSON.parse(ps(
        "ConvertTo-Json -Compress -InputObject @(Get-CimInstance Win32_Process -Filter $inputText | ForEach-Object { " +
        "@{ pid = $_.ProcessId; sessionId = $_.SessionId; executable = $_.ExecutablePath; started = [string]$_.CreationDate.ToUniversalTime().Ticks; command = $_.CommandLine } })", `Name = '${path.basename(executable).replaceAll("'", "\\'")}'`));
      const ownSession = rows.find(p => p.pid === process.pid)?.sessionId;
      return rows.filter(p => {
        if (p.pid === process.pid) return false;
        // A supplied path always takes precedence, even if its alias no longer resolves.
        try {
          if (p.executable) return realpathSync.native(p.executable).toLowerCase() === target;
        } catch (cause) {
          throw Object.assign(new UnreadableProcessPath(`Cannot resolve the executable path for PID ${p.pid} (${reason(cause)}). ${recovery}`, { cause }), { code: (cause as NodeJS.ErrnoException).code });
        }
        // Per-user installations can see another session's process name without its path.
        if (Number.isInteger(ownSession) && Number.isInteger(p.sessionId) && p.sessionId !== ownSession) return false;
        throw new UnreadableProcessPath(`Windows did not provide the executable path for PID ${p.pid}. ${recovery}`);
      });
    },
    records: onRetained => (["stable", "beta", "development"] as const).flatMap(channel => {
      const directory = daemonDirectory(channel);
      try {
        const record = readDaemonRecord(directory);
        return record && samePath(record.executable) ? [{ ...record, daemonHome: directory }] : [];
      } catch (error) {
        log(`${channel}/instance.json inspection failed (${reason(error)})`);
        onRetained?.();
        return [];
      }
    }),
    closeWindows: processes => { ps(
      windowApi + "$owners = ConvertFrom-Json $inputText; foreach ($owner in $owners) { " +
      "$handles = [DesktopWindows]::Find($owner.pid); if (-not $handles.Length) { continue }; " +
      "$current = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $owner.pid); " +
      "if ($current -and $current.ExecutablePath -eq $owner.executable -and [string]$current.CreationDate.ToUniversalTime().Ticks -eq $owner.started) { " +
      "foreach ($handle in $handles) { [DesktopWindows]::Close($handle) } } }", JSON.stringify(processes)); },
    cleanUpRecords: async records => {
      let clean = true;
      for (const record of records) {
        if (!await cleanUpRecord(record, log)) clean = false;
      }
      return clean;
    },
  };
}

async function queryProcesses(port: InstallationPort, deadline?: number) {
  for (;;) {
    try { return port.processes(); }
    catch (cause) {
      // CIM can lose the image path just before an exiting process disappears.
      if (!(cause instanceof UnreadableProcessPath)) {
        throw new Error(`Cannot list running processes (${cause instanceof SyntaxError ? "invalid response" : reason(cause)}). ${recovery}`, { cause });
      }
      const now = Date.now();
      deadline ??= now + 2_000;
      if (now >= deadline) throw cause;
      await delay(Math.min(100, deadline - now));
    }
  }
}

export async function checkInstallation(port: InstallationPort, onRetained?: () => void) {
  const processes = await queryProcesses(port), records = port.records(onRetained);
  for (const record of records) {
    const live = processes.find(p => p.pid === record.pid && p.started === record.processStartedAt);
    if (live && record.launcher !== "desktop") throw new Error(`A CLI daemon is using this installation (PID ${record.pid}). Stop it with the matching CLI: daemon stop --confirm --channel ${path.basename(record.daemonHome)} (or Ctrl+C for a foreground daemon), then try again.`);
  }
  // Manual CLI listeners have no discovery record. They must not be silently killed either.
  const unknown = processes.find(p => /cli\.mjs["\s]+daemon\s+run\b/i.test(p.command ?? "") && !records.some(r => r.pid === p.pid && r.processStartedAt === p.started && r.launcher === "desktop"));
  if (unknown) throw new Error(`A CLI daemon is using this installation (PID ${unknown.pid}). Stop it with Ctrl+C in its terminal or restart the PC, then try again.`);
  return { processes, records };
}

/** Installation intent + WM_CLOSE retains unsaved-work confirmation; IPC disconnect stops its daemon. */
export async function prepareInstallation(port: InstallationPort): Promise<"ready" | "records-retained"> {
  let retained = false;
  const { processes, records } = await checkInstallation(port, () => { retained = true; });
  if (processes.length) {
    try { port.closeWindows(processes); }
    catch (cause) { throw new Error(`Cannot request Desktop shutdown (${reason(cause)}). ${recovery}`, { cause }); }
    const deadline = Date.now() + 10_000;
    for (;;) {
      const [running] = await queryProcesses(port, deadline);
      if (!running) break;
      if (Date.now() >= deadline) throw new Error(`Installation is still in use (PID ${running.pid}). Save pending work and quit Desktop from the tray, or restart the PC and try again. No process was forcibly terminated.`);
      await delay(100);
    }
  }
  const clean = await port.cleanUpRecords(records);
  return clean && !retained ? "ready" : "records-retained";
}

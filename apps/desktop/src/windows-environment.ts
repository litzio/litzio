import { execFile, type ExecFileException } from "node:child_process";
import path from "node:path";
import type { EnvironmentPort, PathSnapshot, RegistryPath } from "./cli-integration.ts";

const registry = String.raw`
$ErrorActionPreference = 'Stop'
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
function Read-Path {
  $raw = $key.GetValue('Path', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  if ($null -eq $raw) { return @{value=''; kind=$null} }
  $kind = $key.GetValueKind('Path').ToString()
  if ($kind -ne 'String' -and $kind -ne 'ExpandString') { throw 'Unsupported user PATH registry type.' }
  return @{value=$raw; kind=$kind}
}
`;

type Log = (message: string) => void;

function cliPowerShellError(error: ExecFileException, stderr: string, elapsedMs: number, log: Log): Error {
  // Never forward execFile's message (encoded script) or arbitrary stderr (possibly PATH data).
  const guidance = ["User PATH changed; try again.", "Unsupported user PATH registry type."]
    .find(message => stderr.includes(message));
  const exception = stderr.match(/CLI exception: [\w.]+ -?\d+/)?.[0];
  const detail = guidance ?? exception ?? (stderr.trim() === "#< CLIXML" ? "#< CLIXML" : stderr ? "[redacted]" : "");
  log(`CLI PowerShell failed: timeout=${!!error.killed && error.signal === "SIGTERM"} code=${error.code ?? null} signal=${error.signal ?? null} elapsedMs=${elapsedMs} stderr=${detail}`);
  return Object.assign(new Error(guidance ?? "Could not access the Windows CLI environment."), { cliFailureLogged: true });
}

export async function powershell(script: string, input = "", log?: Log): Promise<string> {
  const started = Date.now();
  if (log) script = `try {
${script}
} catch {
  $cause = $_.Exception.GetBaseException()
  [Console]::Error.WriteLine("CLI exception: " + $cause.GetType().FullName + " " + $cause.HResult)
  throw
}`;
  const executable = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  return new Promise((resolve, reject) => {
    const child = execFile(executable, ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand",
      Buffer.from(`[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)\n${script}`, "utf16le").toString("base64")],
    { windowsHide: true, encoding: "utf8", timeout: 15_000 },
    (error, stdout, stderr) => {
      if (!error) return resolve(stdout.trim());
      reject(log ? cliPowerShellError(error, stderr, Date.now() - started, log) : error);
    });
    child.stdin!.on("error", reject);
    child.stdin!.end(input);
  });
}

/** No registry access occurs until an explicit read/write call. Tests inject another port. */
export function windowsEnvironment(log?: Log): EnvironmentPort {
  return {
    expand: value => value.replace(/%([^%]+)%/g, (whole, name: string) => {
      const key = Object.keys(process.env).find(key => key.toLowerCase() === name.toLowerCase());
      return key ? process.env[key] ?? whole : whole;
    }),
    async read(): Promise<PathSnapshot> {
      const result = JSON.parse(await powershell(registry + String.raw`
try {
  $machine = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\CurrentControlSet\Control\Session Manager\Environment')
  try { $machinePath = $machine.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames) }
  finally { $machine.Dispose() }
  @{user=(Read-Path); machine=$machinePath} | ConvertTo-Json -Compress
} finally { $key.Dispose() }
`, "", log));
      return { ...result, inherited: process.env.PATH ?? "" };
    },
    async write(previous: RegistryPath, next: RegistryPath): Promise<void> {
      // ASCII stdin carries UTF-8 JSON independently of code/argv size and console input encoding.
      const data = Buffer.from(JSON.stringify({ previous, next }), "utf8").toString("base64");
      await powershell(registry + String.raw`
try {
  $data = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json
  $current = Read-Path
  # Stale-snapshot check only: SetValue is not atomic with this comparison.
  if ($current.value -cne $data.previous.value -or $current.kind -cne $data.previous.kind) { throw 'User PATH changed; try again.' }
  $key.SetValue('Path', $data.next.value, [Microsoft.Win32.RegistryValueKind]$data.next.kind)
} finally { $key.Dispose() }
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class LitzioEnvironment {
  [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern IntPtr SendMessageTimeout(IntPtr h, uint m, UIntPtr w, string l, uint f, uint t, out UIntPtr r);
}
'@
$result = [UIntPtr]::Zero
[void][LitzioEnvironment]::SendMessageTimeout([IntPtr]0xffff, 0x001a, [UIntPtr]::Zero, 'Environment', 2, 5000, [ref]$result)
`, data, log);
    },
  };
}

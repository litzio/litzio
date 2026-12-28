// Match the pinned electron-builder 26.18.1 NSIS key, rather than a display-name prefix.
import { UUID } from "builder-util-runtime";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { brand } from "../../../../brand.ts";

const guid = UUID.v5(brand.appId, UUID.parse("50e065bc-3134-11e6-9bab-38c9862bdaf3"));
export function installedUninstallCommand(): string {
  const key = `HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${guid}`;
  return execFileSync("powershell.exe", ["-NoProfile", "-Command",
    // NSIS can delete the key between Test-Path and Get-ItemProperty during removal.
    // Read once; only a genuinely missing key means there is no installation.
    `$key = '${key}'; try { (Get-ItemProperty -LiteralPath $key -ErrorAction Stop).UninstallString } catch [System.Management.Automation.ItemNotFoundException] { exit 0 }`], { encoding: "utf8", windowsHide: true }).trim();
}

export function installedDirectory(): string {
  const command = installedUninstallCommand();
  const executable = /^"([^"]+)"(?:\s|$)/.exec(command)?.[1];
  return executable && path.win32.basename(executable) === `Uninstall ${brand.executableName}.exe` ? path.win32.dirname(executable) : command;
}

const menuShells = ["Directory", "Directory\\Background"].map(target => `HKCU:\\Software\\Classes\\${target}\\shell`);
/** File Explorer's folder menus of this product: on a folder, then on the empty area inside one. null when absent. */
export function folderMenus(): ({ label: string; icon: string; command: string; kind: string } | null)[] {
  return JSON.parse(execFileSync("powershell.exe", ["-NoProfile", "-Command",
    `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ConvertTo-Json -Compress -InputObject @(foreach ($shell in ${menuShells.map(shell => `'${shell}'`).join(",")}) {
      $key = Get-Item -LiteralPath "$shell\\${brand.appId}" -ErrorAction SilentlyContinue
      if (!$key) { $null; continue }
      $command = $key.OpenSubKey('command')
      @{ label = $key.GetValue(''); icon = $key.GetValue('Icon'); command = $command.GetValue('', $null, 'DoNotExpandEnvironmentNames'); kind = [string]$command.GetValueKind('') }
    })`], { encoding: "utf8", windowsHide: true }));
}

/** What an English Windows account gets from an installation in `directory`. */
export function expectedFolderMenus(directory: string): ReturnType<typeof folderMenus> {
  const executable = path.win32.join(directory, `${brand.executableName}.exe`);
  const menu = { label: `Open with ${brand.name.en}`, icon: executable, command: `"${executable}" "--open-folder=%V\\."`, kind: "String" };
  return [menu, menu];
}

/** Synthetic plugin used only by disposable installation tests. */
export const fixtureType = ".litzfixture2940";
export const fixtureVerb = `${brand.appId}.File.fixture.explorer_open_${fixtureType}`;
export function explorerRegistration(): { command: string | null; icon: string | null; open: string | null; association: string | null } {
  return JSON.parse(execFileSync("powershell.exe", ["-NoProfile", "-Command", `
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    $root = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\\Classes')
    $ErrorActionPreference = 'Stop'
    function Read-Default($key) {
      $k = $root.OpenSubKey($key)
      # Windows PowerShell serializes no pipeline output in a hashtable as {}, not null.
      if (!$k) { return $null }
      try { return $k.GetValue('') } finally { $k.Dispose() }
    }
    @{
      command = Read-Default 'SystemFileAssociations\\${fixtureType}\\shell\\${fixtureVerb}\\command'
      icon = Read-Default '${fixtureVerb}\\DefaultIcon'
      open = Read-Default '${fixtureVerb}\\shell\\open\\command'
      association = Read-Default '${fixtureType}'
    } | ConvertTo-Json -Compress`], { encoding: "utf8", windowsHide: true }));
}

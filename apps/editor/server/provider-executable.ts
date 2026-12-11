import { spawnSync } from "node:child_process";
import { existsSync, lstatSync } from "node:fs";
import path from "node:path";

/** Adjustable: one diagnostics run reads the saved Windows PATH once; a later run reads it again. */
const SAVED_PATH_CACHE_MS = 2_000;
let savedPath: { entries: string[]; readAt: number } | undefined;

/**
 * A provider CLI on this Host: the daemon's own PATH, then the PATH Windows has saved for new processes (machine, then
 * user), then winget's link folder. A CLI installed after the daemon started is found without restarting it.
 */
export function findExecutable(name: string, env: NodeJS.ProcessEnv = process.env, saved: () => string[] = () => savedWindowsPath(env)): string | null {
  const windows = process.platform === "win32";
  const search = (directories: string[]) => {
    for (const directory of directories) for (const extension of windows ? [".exe", ".cmd", ".bat", ""] : [""]) {
      const trimmed = directory.trim().replace(/^"|"$/g, "");
      if (!trimmed) continue;
      const file = path.join(trimmed, `${name}${extension}`);
      if (existsSync(file) || windows && executionAlias(file)) return file;
    }
    return null;
  };
  const found = search((env.PATH ?? "").split(path.delimiter));
  if (found || !windows) return found;
  return search(saved()) ?? (env.LOCALAPPDATA ? search([path.join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links")]) : null);
}

/** Machine and user `Path` values from the registry, `%VAR%` expanded with the daemon's environment. */
export function savedWindowsPath(env: NodeJS.ProcessEnv = process.env): string[] {
  if (process.platform !== "win32") return [];
  if (savedPath && Date.now() - savedPath.readAt < SAVED_PATH_CACHE_MS) return savedPath.entries;
  // reg.exe writes in the console code page; UTF-8 keeps non-ASCII user folders intact.
  const command = `"chcp 65001>nul & reg query "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment" /v Path & reg query HKCU\\Environment /v Path"`;
  // A missing value fails only its own query; the other one's output is still read.
  const output = spawnSync(env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", command], { encoding: "utf8", windowsHide: true, windowsVerbatimArguments: true, timeout: 5_000, stdio: ["ignore", "pipe", "ignore"] }).stdout ?? "";
  const entries = output.split(/\r?\n/).flatMap(line => {
    const value = line.match(/^\s+Path\s+REG_(?:EXPAND_)?SZ\s+(.*)$/i)?.[1];
    return value ? expand(value, env).split(";") : [];
  }).filter(entry => entry.trim());
  savedPath = { entries, readAt: Date.now() };
  return entries;
}

/** App execution aliases (winget in WindowsApps) are reparse points that stat cannot follow but a launch can. */
function executionAlias(file: string) {
  try { return !lstatSync(file).isDirectory(); } catch { return false; }
}

function expand(value: string, env: NodeJS.ProcessEnv) {
  return value.replace(/%([^%]+)%/g, (whole, name: string) => {
    const key = Object.keys(env).find(key => key.toLowerCase() === name.toLowerCase());
    return key ? env[key] ?? whole : whole;
  });
}

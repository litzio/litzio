import { execFile, spawnSync } from "node:child_process";
import { existsSync, lstatSync } from "node:fs";
import path from "node:path";

/** Adjustable: one diagnostics run reads the saved Windows PATH once; a later run reads it again. */
const SAVED_PATH_CACHE_MS = 2_000;
let savedPath: { entries: string[]; readAt: number } | undefined;

/**
 * A provider CLI on this Host: the daemon's own PATH, then the PATH Windows has saved for new processes (machine, then
 * user), then winget's link folder. A CLI installed after the daemon started is found without restarting it. VS Code's
 * Copilot launcher is taken only when no other candidate exists: it forwards to a Copilot CLI that may not be installed.
 */
export function findExecutable(name: string, env: NodeJS.ProcessEnv = process.env, saved: () => string[] = () => savedWindowsPath(env)): string | null {
  const windows = process.platform === "win32";
  let shim: string | null = null;
  const search = (directories: string[]) => {
    for (const directory of directories) for (const extension of windows ? [".exe", ".cmd", ".bat", ""] : [""]) {
      const trimmed = directory.trim().replace(/^"|"$/g, "");
      if (!trimmed) continue;
      const file = path.join(trimmed, `${name}${extension}`);
      if (!existsSync(file) && !(windows && executionAlias(file))) continue;
      if (!vsCodeCopilotShim(file)) return file;
      shim ??= file;
    }
    return null;
  };
  const found = search((env.PATH ?? "").split(path.delimiter));
  if (found || !windows) return found ?? shim;
  return search(saved()) ?? (env.LOCALAPPDATA ? search([path.join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links")]) : null) ?? shim;
}

/**
 * VS Code puts a Copilot launcher in `<install folder>\bin\copilot-shim\` on PATH; it runs a Copilot CLI it finds itself
 * (microsoft/vscode `copilot_shim/REQUIREMENTS.md`).
 */
export function vsCodeCopilotShim(file: string) { return path.basename(path.dirname(file)).toLowerCase() === "copilot-shim"; }

/**
 * Whether VS Code's launcher has no Copilot CLI behind it. Without a terminal it does not prompt: it prints a message and
 * exits 127 when no usable CLI is found (REQUIREMENTS.md, "Prompts without a terminal").
 */
export function shimWithoutCli(file: string): Promise<boolean> {
  if (!vsCodeCopilotShim(file)) return Promise.resolve(false);
  const shell = process.platform === "win32" && /\.(cmd|bat)$/i.test(file);
  return new Promise(resolve => execFile(shell ? `"${file}"` : file, ["--version"], { shell, windowsHide: true, timeout: 5000 }, error => resolve((error as { code?: unknown } | null)?.code === 127)));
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

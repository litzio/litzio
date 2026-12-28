import { execFile, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, lstatSync } from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";

/** Adjustable: one diagnostics run reads the saved Windows PATH once; a later run reads it again. */
const SAVED_PATH_CACHE_MS = 2_000;
/** Adjustable: a `--version` that has not answered by then is slow, not broken. */
const VERSION_TIMEOUT_MS = 5_000;
/** A first run is shown as one only once a usual version check would have been given up. */
export const FIRST_RUN_SHOWN_MS = VERSION_TIMEOUT_MS;
let savedPath: { entries: string[]; readAt: number } | undefined;
/**
 * What the last check found about a candidate that cannot be used: `broken` (its `--version` failed before the time
 * limit, could not start, or printed no version) or `policy` (VS Code's launcher refused by policy). Daemon memory only,
 * never saved; diagnostics and installation judge again, so a file a person repaired is used again.
 */
const judged = new Map<string, "broken" | "policy">();
const identity = (file: string) => process.platform === "win32" ? path.resolve(file).toLowerCase() : path.resolve(file);

/**
 * The provider CLIs on this Host, in search order: the daemon's own PATH, then the PATH Windows has saved for new
 * processes (machine, then user), then winget's link folder. A CLI installed after the daemon started is found without
 * restarting it. VS Code's Copilot launchers come last: one forwards to a Copilot CLI that may not be installed. Read
 * lazily, so the saved PATH is read only when the daemon's own PATH has nothing usable.
 */
export function* executableCandidates(name: string, env: NodeJS.ProcessEnv = process.env, saved: () => string[] = () => savedWindowsPath(env)): Generator<string> {
  const windows = process.platform === "win32", seen = new Set<string>(), shims: string[] = [];
  function* search(directories: string[]) {
    for (const directory of directories) for (const extension of windows ? [".exe", ".cmd", ".bat", ""] : [""]) {
      const trimmed = directory.trim().replace(/^"|"$/g, "");
      if (!trimmed) continue;
      const file = path.join(trimmed, `${name}${extension}`);
      if (seen.has(identity(file)) || !existsSync(file) && !(windows && executionAlias(file))) continue;
      seen.add(identity(file));
      if (vsCodeCopilotShim(file)) shims.push(file); else yield file;
    }
  }
  yield* search((env.PATH ?? "").split(path.delimiter));
  if (windows) {
    yield* search(saved());
    if (env.LOCALAPPDATA) yield* search([path.join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links")]);
  }
  yield* shims;
}

/** The CLI a run uses: the first candidate not found broken. Every Host run of the executable goes through here. */
export function findExecutable(name: string, candidates: Iterable<string> = executableCandidates(name)): string | null {
  for (const file of candidates) if (judged.get(identity(file)) !== "broken") return file;
  return null;
}
/** The last check found VS Code's launcher refused by policy (exit 10) with no CLI behind it. */
export function blockedByPolicy(file: string) { return judged.get(identity(file)) === "policy"; }

/** Why no candidate can be used: none found, every one found broken, VS Code's launcher refused by policy, or slow. */
export type ExecutableProblem = "missing" | "broken" | "policy" | "slow";
/** The CLI and the first line of its `--version`; `path` is the slow, refused or first broken file when one exists. */
export type InstalledCli = { path: string | null; version: string | null; problem?: ExecutableProblem };

/**
 * The CLI a run uses and its version: `--version` down the candidates, until one answers with a version. A candidate
 * whose `--version` fails before its time limit, cannot start or prints no version is broken, and the next one is
 * tried; a healthy first candidate costs one run, as before. One that does not answer in time is slow, not broken: the
 * search stops there. VS Code's launcher answers 127 when no CLI is behind it and 10 when policy turned the command off
 * (microsoft/vscode `copilot_shim/REQUIREMENTS.md`). `remembered`: skip candidates already found broken (a launch);
 * diagnostics and installation judge every candidate again. `deadline` (on `performance.now()`): one limit for all the
 * candidates together, instead of `timeoutMs` for each; `signal` ends the run in progress.
 */
export async function installedCli(candidates: Iterable<string>, { remembered = false, timeoutMs = VERSION_TIMEOUT_MS, deadline, signal }: { remembered?: boolean; timeoutMs?: number; deadline?: number; signal?: AbortSignal } = {}): Promise<InstalledCli> {
  let broken: string | undefined;
  for (const file of candidates) {
    const key = identity(file);
    if (remembered && judged.get(key) === "broken") { broken ??= file; continue; }
    const result = await runCli(file, ["--version"], deadline === undefined ? timeoutMs : Math.max(1, Math.ceil(deadline - performance.now())), signal);
    if (result.timedOut) { judged.delete(key); return { path: file, version: null, problem: "slow" }; }
    if (result.output !== undefined && /\d+\.\d+\.\d+/.test(result.output)) { judged.delete(key); return { path: file, version: result.output.trim().split(/\r?\n/)[0]! }; }
    if (vsCodeCopilotShim(file) && result.exitCode === 10) { judged.set(key, "policy"); return { path: file, version: null, problem: "policy" }; }
    if (vsCodeCopilotShim(file) && result.exitCode === 127) { judged.delete(key); return { path: broken ?? file, version: null, problem: broken ? "broken" : "missing" }; }
    judged.set(key, "broken");
    broken ??= file;
  }
  return { path: broken ?? null, version: null, problem: broken ? "broken" : "missing" };
}

/**
 * A short run of a CLI with its input closed, so a prompt reads end of input instead of waiting (an older VS Code
 * wrapper asks whether to install). `output` is standard output when it exited 0. Aborting `signal` ends the run with the
 * processes a launcher started; like a run out of time, that says nothing about the CLI.
 */
export function runCli(file: string, args: string[], timeoutMs = VERSION_TIMEOUT_MS, signal?: AbortSignal): Promise<{ output?: string; exitCode?: number; timedOut?: true }> {
  const shell = process.platform === "win32" && /\.(cmd|bat)$/i.test(file);
  return new Promise(resolve => {
    const child = execFile(shell ? `"${file}"` : file, args, { shell, windowsHide: true, timeout: timeoutMs }, (error, output) => {
      signal?.removeEventListener("abort", end);
      const failure = error as { killed?: boolean; code?: unknown } | null;
      resolve(!failure ? { output } : failure.killed || signal?.aborted ? { timedOut: true } : typeof failure.code === "number" ? { exitCode: failure.code } : {});
    });
    const end = () => {
      if (process.platform === "win32" && child.pid) execFile("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true }, error => { if (error) child.kill(); });
      else child.kill();
    };
    if (signal?.aborted) end(); else signal?.addEventListener("abort", end, { once: true });
    child.stdin?.end();
  });
}

/** Adjustable: how much of a CLI's standard error a failed connection keeps for the person, in UTF-16 code units. */
const REASON_LIMIT = 300;
/** Every CLI found does not run. */
export const CLI_BROKEN = "The CLI on the Host does not run. Install it again.";
/** A launch failure without a reason from the CLI says what to do next. */
export const CLI_ENDED = "The CLI ended before it was ready. Run diagnostics again, and install it again if this keeps happening.";
/** A launch that ended before it was ready, with the CLI's own reason when it gave one (`cliReason`). */
export function launchEnded(text: string, details: object) { return Object.assign(new Error(text || CLI_ENDED), details, text ? { cliReason: true } : {}); }
/** What a run's result keeps of an error: the CLI's own reason is read only in the response that asked for it. */
export function runError(error: Error) { return (error as { cliReason?: boolean }).cliReason ? CLI_ENDED : error.message; }
/**
 * Follows a provider process's standard error for the reason a person reads when it ends before it is ready: its last
 * lines, short. Not UTF-8 (cmd writes its own errors in the console code page) gives none. The reason goes only into
 * the response the screen reads, never into the daemon log.
 */
export function failureReason(child: ChildProcess & { stderr: Readable }) {
  let kept = Buffer.alloc(0), closed = false;
  child.stderr.on("data", (chunk: Buffer) => { kept = Buffer.concat([kept, chunk]).subarray(-4096); });
  child.once("close", () => { closed = true; });
  return async (): Promise<string> => {
    // Standard error can still be arriving when the output stream closes; wait briefly for the process's close.
    if (!closed && child.pid !== undefined) await new Promise(resolve => { const timer = setTimeout(resolve, 1000); child.once("close", () => { clearTimeout(timer); resolve(undefined); }); });
    for (let start = 0; start < 4 && start < kept.length; start++) {
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(kept.subarray(start)).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "");
        return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).slice(-3).join(" ").slice(-REASON_LIMIT);
      } catch { /* A cut character at the start: try the next byte. */ }
    }
    return "";
  };
}

/**
 * VS Code puts a Copilot launcher in `<install folder>\bin\copilot-shim\` on PATH; it runs a Copilot CLI it finds itself
 * (microsoft/vscode `copilot_shim/REQUIREMENTS.md`).
 */
export function vsCodeCopilotShim(file: string) { return path.basename(path.dirname(file)).toLowerCase() === "copilot-shim"; }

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

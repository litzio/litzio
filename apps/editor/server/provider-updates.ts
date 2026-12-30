import { spawn, execFile, type ChildProcessWithoutNullStreams } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { CLI_POLICY as POLICY, wingetInstall, type ProviderCli, type ProviderCliAction, type ProviderUpdate, type ProviderVersion } from "../shared/assistant.ts";
import { stopAgentProcess } from "./codex-app-server.ts";
import { fileIdentity } from "./copilot-first-run.ts";
import { blockedByPolicy, findExecutable, installedCli, runCli, runError, vsCodeCopilotShim, type InstalledCli } from "./provider-executable.ts";

/** Adjustable: a stalled CLI update, installation or sign-in is ended and reported as failed. */
const PROVIDER_UPDATE_TIMEOUT_MS = 10 * 60_000;
/** Adjustable: latest-release reads are reused this long; the settings screen does not poll. */
const LATEST_RELEASE_CACHE_MS = 10 * 60_000;
const OUTPUT_LIMIT = 64 * 1024;
const CLI_SLOW = "The CLI did not answer in time, so its version could not be read. Run diagnostics again.";
/** The Host installs a provider CLI with winget's official package. */
const wingetArgs = (provider: ProviderCli) => [...wingetInstall(provider), "--silent", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"];

/**
 * Executable differences. Both CLIs update themselves with `update` and resolve "latest" from these
 * public GitHub releases; the request carries no user or project data.
 */
const PROVIDERS: Record<ProviderCli, { repository: string }> = {
  codex: { repository: "openai/codex" },
  copilot: { repository: "github/copilot-cli" },
};

/**
 * The tag in the redirect of the repository's latest-release web address. Unlike the REST API, this is not held to
 * the unauthenticated per-IP request limit; the redirect is not followed. Test and isolated Hosts point the same
 * GitHub override as plugin sources at a fake, and then nothing goes to github.com.
 */
async function latestRelease(provider: ProviderCli): Promise<string> {
  const origin = process.env.LITZIO_GITHUB_API_URL || "https://github.com";
  const releases = new URL(`${origin}/${PROVIDERS[provider].repository}/releases/`);
  const response = await fetch(new URL("latest", releases), { method: "HEAD", redirect: "manual", headers: { "User-Agent": "cli-version-check" }, signal: AbortSignal.timeout(5_000) });
  // Without a formal release the address redirects to the release list: only a tag of this repository counts.
  const target = response.status >= 300 && response.status < 400 ? new URL(response.headers.get("location") ?? "", releases) : undefined;
  const tag = target?.origin === releases.origin && target.pathname.startsWith(`${releases.pathname}tag/`) ? decodeURIComponent(target.pathname.slice(releases.pathname.length + 4)) : undefined;
  const version = semver(tag);
  if (!version) throw new Error(`No release tag (HTTP ${response.status}).`);
  return version.join(".");
}

/** A pre-release (`1.2.3-rc.1`) is not compared with the stable release: its status is unknown. */
function semver(value: unknown): number[] | undefined {
  const match = typeof value === "string" ? value.match(/(\d+)\.(\d+)\.(\d+)(-)?/) : null;
  return match && !match[4] ? match.slice(1, 4).map(Number) : undefined;
}
function launcher(bin: string) {
  const shell = process.platform === "win32" && /\.(cmd|bat)$/i.test(bin);
  return { command: shell ? `"${bin}"` : bin, shell };
}
/** Older CLIs without the subcommand still print help; only a listed `update` command counts. Undefined: no answer. */
async function listsUpdate(bin: string): Promise<boolean | undefined> {
  const { output } = await runCli(bin, ["--help"]);
  return output === undefined ? undefined : /^\s+update\s/m.test(output);
}
/** What the last check read of a usable CLI: its version and, once asked, whether it has an `update` command. */
type KnownCli = { installed: Promise<InstalledCli>; file?: string; updatable?: Promise<boolean | undefined> };

/**
 * A run the Host starts for an executable: its own update, its installation or the provider's sign-in. `deviceCode`
 * asks Codex for its device code instead of the browser sign-in; Copilot always signs in with a device code.
 */
export type ProviderCliRequest = { action: ProviderCliAction; deviceCode?: boolean };
/**
 * A sign-in the provider's own connection runs instead of a CLI process. `started` receives what the person needs (an
 * address to open, or an address and a one-time code); aborting `signal` ends the sign-in.
 */
export type ProviderSignIn = (options: { deviceCode: boolean; signal: AbortSignal; started(value: Pick<ProviderUpdate, "loginUrl" | "deviceCode">): void }) => Promise<boolean>;

/**
 * Target Host owner of a provider CLI's own runs: updates, installation and sign-in share one run per executable, so
 * none of them replaces the executable while another uses it. Nothing here is persisted.
 */
export class ProviderUpdates {
  private runs = new Map<ProviderCli, ProviderUpdate>();
  private releases = new Map<ProviderCli, { version: string; checkedAt: number }>();
  private known = new Map<ProviderCli, KnownCli>();
  private children = new Map<ProviderCli, { child: ChildProcessWithoutNullStreams; timer: ReturnType<typeof setTimeout> }>();
  private signIns = new Map<ProviderCli, AbortController>();
  private closed = false;
  /**
   * `installer`: the winget the Host installs with; tests and other platforms pass their own. `signIn`: the sign-ins a
   * provider's connection runs itself (Codex, over its app-server); the others run the executable's `login`. `firstRun`: the run that gets a CLI ready for
   * the first time, which every other run of it waits for instead of ending it midway; undefined once it has been ready.
   */
  constructor(private candidates: (provider: ProviderCli) => Iterable<string>, private options: { latest?: (provider: ProviderCli) => Promise<string>; timeoutMs?: number; installer?: () => string | null; platform?: NodeJS.Platform; signIn?: Partial<Record<ProviderCli, ProviderSignIn>>; firstRun?: (provider: ProviderCli) => Promise<InstalledCli | undefined> } = {}) {}

  private get installs() { return (this.options.platform ?? process.platform) === "win32"; }
  /** The executable every run uses: the same search and the same broken candidates as the connections. */
  private executable(provider: ProviderCli) { return findExecutable(provider, this.candidates(provider)); }
  /** The CLI's first run before `state`'s own run: once it used up its limit, nothing asks the CLI again by itself. */
  private async firstRun(state: ProviderUpdate) {
    const installed = await this.options.firstRun?.(state.provider);
    if (installed?.problem === "slow") state.firstRunTimedOut = true;
    return installed;
  }
  /** Every candidate judged again, as part of the CLI's first run until it has been ready. */
  private installed(provider: ProviderCli, timeoutMs?: number) {
    const known: KnownCli = { installed: (async () => await this.options.firstRun?.(provider) ?? await installedCli(this.candidates(provider), { timeoutMs }))() };
    this.known.set(provider, known);
    const drop = () => { if (this.known.get(provider) === known) this.known.delete(provider); };
    // One that cannot be used is checked again the next time.
    void known.installed.then(({ path, problem }) => { if (problem || !path) drop(); else known.file = fileIdentity(path); }, drop);
    return known.installed;
  }
  /** A run, or a problem found elsewhere, may have changed the CLI: the next `version` reads it again. */
  forget(provider: ProviderCli) { this.known.delete(provider); }
  /**
   * The installed version against its latest public release, for a screen that shows only that. The CLI runs only when
   * nothing is known of it: the last check's findings stand until `forget`, a new check or a changed file; a check in
   * progress is joined. The release keeps its own reuse time.
   */
  async version(provider: ProviderCli, timeoutMs?: number): Promise<{ path: string | null; version: string | null } & ProviderVersion> {
    const known = this.known.get(provider);
    let installed = await known?.installed.catch(() => undefined);
    if (installed && !installed.problem) {
      if (this.known.get(provider) === known && known!.file !== fileIdentity(installed.path!)) this.forget(provider);
      // Replaced, or forgotten while it was read: it no longer says what is installed.
      if (this.known.get(provider) !== known) installed = undefined;
    }
    const { path, version, problem } = installed ?? await (this.known.get(provider)?.installed ?? this.installed(provider, timeoutMs));
    return { path, version, ...problem ? { versionStatus: "unknown", updateUnavailable: problem } as const : await this.release(provider, version) };
  }
  /**
   * Where the CLI is and its version, every candidate judged again. Without a usable CLI there is no version to compare
   * and the reason is `updateUnavailable`; the Host may install a missing or broken one, never one refused by policy.
   */
  async installation(provider: ProviderCli, timeoutMs?: number): Promise<{ path: string | null; version: string | null } & ProviderVersion> {
    const { path, version, problem } = await this.installed(provider, timeoutMs);
    if (!problem) return { path, version };
    return { path, version, versionStatus: "unknown", updateUnavailable: problem, ...(this.installs && (problem === "missing" || problem === "broken") ? { installable: true } : {}) };
  }
  /** An installed CLI against its latest public release. */
  async release(provider: ProviderCli, installed: string | null): Promise<ProviderVersion> {
    const bin = this.executable(provider);
    // The comparison serves the update command; without one, no release request is made.
    if (!bin || !await this.updatable(provider, bin)) return { versionStatus: "unknown", updateUnavailable: "unsupported" };
    const release = await this.latest(provider);
    const current = semver(installed), latest = semver(release?.version);
    const newer = current && latest ? latest.findIndex((part, index) => part !== current[index]) : -1;
    return {
      versionStatus: !current || !latest ? "unknown" : newer >= 0 && latest[newer]! > current[newer]! ? "available" : "current",
      ...(release ? { latestVersion: release.version, latestCheckedAt: release.checkedAt } : {}),
    };
  }
  private updatable(provider: ProviderCli, bin: string) {
    const known = this.known.get(provider);
    if (!known) return listsUpdate(bin);
    return known.updatable ??= listsUpdate(bin).then(listed => { if (listed === undefined) known.updatable = undefined; return listed; });
  }
  private async latest(provider: ProviderCli) {
    const cached = this.releases.get(provider);
    if (cached && Date.now() - cached.checkedAt < LATEST_RELEASE_CACHE_MS) return cached;
    try {
      const value = { version: await (this.options.latest ?? latestRelease)(provider), checkedAt: Date.now() };
      this.releases.set(provider, value);
      return value;
    } catch { return undefined; }
  }

  /**
   * The run as a caller reads it. A sign-in's address and one-time code belong to the person signing in: they travel
   * only on the sign-in's own reads (`signIn`) while that sign-in runs, never in update checks, receipts or a finished run.
   */
  state(provider: ProviderCli, signIn = false): ProviderUpdate {
    const run = this.runs.get(provider);
    if (!run) return { provider, status: "idle", output: "" };
    const { deviceCode, loginUrl, ...rest } = run;
    return signIn && run.status === "running" && !run.cancelled ? { ...rest, ...(deviceCode ? { deviceCode } : {}), ...(loginUrl ? { loginUrl } : {}) } : rest;
  }

  /**
   * Runs the executable's own `update`, installs it, or signs in (`copilot login`, or Codex over its app-server). The
   * run stays "running" until `finished` has re-read the Host state, so a screen that sees the result also sees the new
   * state. `finished` reports whether a turn deferred the relaunch.
   */
  start(provider: ProviderCli, finished: (succeeded: boolean) => Promise<boolean>, request: ProviderCliRequest = { action: "update" }): ProviderUpdate {
    if (this.closed) throw new Error("The Assistant Host is closing.");
    const { action } = request;
    if (action === "install" && !this.installs) throw new Error("Installing the CLI is not supported on this Host.");
    const current = this.runs.get(provider);
    if (current?.status === "running") throw new Error(`The ${provider} CLI is busy: its ${current.action ?? "update"} is already running.`);
    // The last check's findings; a candidate not checked yet is checked when the run starts (`command`).
    const installed = action === "install" ? this.executable(provider) : null;
    if (installed && blockedByPolicy(installed)) throw new Error(POLICY);
    if (installed && !vsCodeCopilotShim(installed)) throw new Error(`The ${provider} CLI is already installed on the Host.`);
    const state: ProviderUpdate = { provider, action, status: "running", startedAt: Date.now(), output: "" };
    // The last run stays in daemon memory: reopening the screen shows its progress or result.
    this.runs.set(provider, state);
    void (async () => {
      let succeeded = false;
      try { succeeded = await this.run(state, request); if (await finished(succeeded)) state.deferred = true; }
      catch (error) { state.error ??= runError(error as Error); }
      finally { state.finishedAt = Date.now(); state.status = succeeded ? "succeeded" : "failed"; }
    })();
    return this.state(provider, action === "login");
  }
  /** The user owns the new console. Expand the quoted path once, without cmd startup scripts or delayed expansion. */
  async openLoginTerminal(provider: ProviderCli) {
    if (this.closed) throw new Error("The Assistant Host is closing.");
    if (process.platform !== "win32") throw new Error("Terminal sign-in requires Windows.");
    if (this.runs.get(provider)?.status === "running") throw new Error(`The ${provider} CLI is busy.`);
    const bin = this.executable(provider);
    if (!bin || /["\r\n]/.test(bin)) throw new Error("The CLI was not found on the Host.");
    // A detached Node child can lack a console. Start-Process creates one with interactive standard handles.
    const script = `Start-Process -ErrorAction Stop -FilePath $env:ComSpec -ArgumentList '/d /v:off /s /k ""%LITZIO_LOGIN_BIN%" login"'`;
    await new Promise<void>((resolve, reject) => {
      execFile(process.env.SystemRoot + "\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script],
        { env: { ...process.env, LITZIO_LOGIN_BIN: bin }, windowsHide: true }, error => error ? reject(error) : resolve());
    });
    return { provider, terminalOpened: true };
  }
  /** Ends a running sign-in at a person's request; updates and installation have no cancel. */
  async cancel(provider: ProviderCli) {
    const state = this.runs.get(provider), running = this.children.get(provider);
    if (state?.status !== "running" || state.action !== "login") throw new Error("No sign-in is running.");
    state.cancelled = true;
    this.signIns.get(provider)?.abort();
    if (running) await stopAgentProcess(running.child);
    return this.state(provider);
  }
  /** The process a run starts; updates and sign-in use the executable diagnostics found, never another one. */
  private async command(state: ProviderUpdate): Promise<{ bin: string; args: string[] } | undefined> {
    if (state.action === "install") {
      // Only a missing or broken CLI is installed: a slow one is there, and VS Code's launcher answering with a version has a CLI behind it.
      const { problem } = await this.firstRun(state) ?? await installedCli(this.candidates(state.provider));
      if (problem === "policy") { state.error = POLICY; return; }
      if (problem !== "missing" && problem !== "broken") { state.error = `The ${state.provider} CLI is already installed on the Host.`; return; }
      const winget = (this.options.installer ?? (() => findExecutable("winget")))();
      if (!winget) { state.error = "winget was not found on the Host."; return; }
      return { bin: winget, args: wingetArgs(state.provider) };
    }
    if ((await this.firstRun(state))?.problem === "slow") { state.error = CLI_SLOW; return; }
    const bin = this.executable(state.provider);
    if (!bin) { state.error = "The CLI was not found on the Host."; return; }
    if (state.action === "login") return { bin, args: ["login", "--device-code"] };
    if (!await listsUpdate(bin)) { state.error = "This CLI version has no update command."; return; }
    return { bin, args: ["update"] };
  }
  /** Why a run that did not succeed ended; a person's own cancel is not an error. */
  private explain(state: ProviderUpdate, timeoutMs: number, error?: Error) {
    if (state.timedOut) state.error = `The run did not finish within ${Math.round(timeoutMs / 1000)} seconds.`;
    else if (this.closed) state.error = "The Host closed during the run.";
    else if (error && !state.cancelled) state.error = runError(error);
  }
  /** A sign-in over the provider's own connection, with the time limit, cancel and Host shutdown of a process run. */
  private async connectionSignIn(state: ProviderUpdate, signIn: ProviderSignIn, deviceCode: boolean): Promise<boolean> {
    if (this.closed) { state.error = "The Host closed before the run started."; return false; }
    const abort = new AbortController(), timeoutMs = this.options.timeoutMs ?? PROVIDER_UPDATE_TIMEOUT_MS;
    const timer = setTimeout(() => { state.timedOut = true; abort.abort(); }, timeoutMs);
    this.signIns.set(state.provider, abort);
    let failure: Error | undefined;
    try { return await signIn({ deviceCode, signal: abort.signal, started: value => { Object.assign(state, value); } }) && !abort.signal.aborted; }
    catch (error) { failure = error as Error; return false; }
    finally { clearTimeout(timer); this.signIns.delete(state.provider); this.explain(state, timeoutMs, failure); }
  }
  private async run(state: ProviderUpdate, request: ProviderCliRequest): Promise<boolean> {
    const connection = state.action === "login" ? this.options.signIn?.[state.provider] : undefined;
    if (connection) return this.connectionSignIn(state, connection, !!request.deviceCode);
    const run = await this.command(state);
    if (!run) return false;
    if (this.closed) { state.error = "The Host closed before the run started."; return false; }
    if (state.cancelled) return false;
    const { command, shell } = launcher(run.bin);
    const batchLogin = state.action === "login" && shell;
    const child = spawn(batchLogin ? process.env.ComSpec ?? "cmd.exe" : command,
      batchLogin ? ["/d", "/v:off", "/s", "/c", '""%LITZIO_LOGIN_BIN%" login --device-code"'] : run.args, {
        shell: shell && !batchLogin, windowsVerbatimArguments: batchLogin, windowsHide: true, detached: process.platform !== "win32",
        stdio: ["pipe", "pipe", "pipe"], env: batchLogin ? { ...process.env, LITZIO_LOGIN_BIN: run.bin } : process.env,
      });
    child.stdin.end();
    let signIn = "";
    const append = (decoder: StringDecoder) => (chunk: Buffer) => {
      // Progress control sequences are not readable output.
      const text = decoder.write(chunk).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "");
      if (state.action === "login") {
        // A sign-in's output carries its one-time code: it is read for that code and not kept as the run's output.
        // The device flow prints where to go and the code; the token itself stays in the CLI's own store.
        if (state.deviceCode) return;
        signIn = (signIn + text).slice(-OUTPUT_LIMIT);
        const url = signIn.match(/https:\/\/github\.com\/login\/device(?=\s|$)/)?.[0], code = signIn.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/)?.[0];
        if (url && code) state.deviceCode = { url, code };
        return;
      }
      const output = state.output + text;
      if (output.length > OUTPUT_LIMIT) { state.output = output.slice(-OUTPUT_LIMIT); state.outputTruncated = true; } else state.output = output;
    };
    child.stdout.on("data", append(new StringDecoder("utf8")));
    child.stderr.on("data", append(new StringDecoder("utf8")));
    const timeoutMs = this.options.timeoutMs ?? PROVIDER_UPDATE_TIMEOUT_MS;
    const timer = setTimeout(() => { state.timedOut = true; void stopAgentProcess(child).catch(() => {}); }, timeoutMs);
    this.children.set(state.provider, { child, timer });
    try {
      const [code, error] = await new Promise<[number | null, Error?]>(resolve => { child.once("error", error => resolve([null, error])); child.once("close", code => resolve([code])); });
      state.exitCode = code;
      this.explain(state, timeoutMs, error);
      return code === 0 && !state.timedOut && !this.closed && !state.cancelled;
    } finally { clearTimeout(timer); this.children.delete(state.provider); }
  }
  /** Host shutdown ends running runs with the owned process tree and confirms their exit. */
  async close() {
    this.closed = true;
    for (const signIn of this.signIns.values()) signIn.abort();
    const results = await Promise.allSettled([...this.children.values()].map(({ child, timer }) => { clearTimeout(timer); return stopAgentProcess(child); }));
    for (const result of results) if (result.status === "rejected") throw result.reason;
  }
}

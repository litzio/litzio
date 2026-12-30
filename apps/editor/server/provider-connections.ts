import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readSync, writeFileSync, readdirSync, existsSync, readFileSync, lstatSync, rmSync } from "node:fs";
import path from "node:path";
import { hostPaths, type HostRun } from "./host-paths.ts";
import { assistantCliEnvironment, hostCli } from "./assistant-cli.ts";
import { DEFAULT_OLLAMA_URL, type AssistantSettings, type AssistantCliVersion, type AssistantDiagnostics, type AssistantAccountUsage, type AssistantEnvironment, type AiModels, type AiModel, type AiProvider, type AssistantSkills, type ProviderCli } from "../shared/assistant.ts";
import { CodexAppServer } from "./codex-app-server.ts";
import { codexSignIn } from "./codex-login.ts";
import { ProviderUpdates, type ProviderCliRequest, type ProviderSignIn } from "./provider-updates.ts";
import { copilotModels, ollamaModel, ollamaModels } from "./acp-models.ts";
import { CopilotSdk, sdkOptions, type SdkLimits } from "./copilot-sdk.ts";
import { CopilotFirstRun, firstRunTimedOut } from "./copilot-first-run.ts";
import { COPILOT_EFFORTS, CopilotAcp, copilotOptions, type CopilotOllama } from "./copilot-acp.ts";
import { AI_PROVIDERS, providerCli } from "./provider-engine.ts";
import { PLUGIN_AUTHORING_REFERENCES, PLUGIN_AUTHORING_SKILL_FILE, PLUGIN_AUTHORING_SKILL_NAME } from "./plugins/authoring-skill.ts";
import { pluginSkillInstructions } from "./plugins/assistant-skills.ts";
import { repeatLog } from "./daemon-log.ts";
import { codexLimits, mergeCodexLimits, usageStands, type UsageRead } from "./account-usage.ts";

// Distribution builds inline the Markdown; tsx/Vite read the same source files.
declare const __LITZIO_ASSISTANT_INSTRUCTIONS__: string | undefined;
declare const __LITZIO_ASSISTANT_GUIDE__: string | undefined;
declare const __LITZIO_ASSISTANT_TIMESERIES__: string | undefined;
declare const __LITZIO_ASSISTANT_WORKFLOWS__: string | undefined;

export const ASSISTANT_INSTRUCTIONS = typeof __LITZIO_ASSISTANT_INSTRUCTIONS__ === "string"
  ? __LITZIO_ASSISTANT_INSTRUCTIONS__
  : readFileSync(new URL("./assistant/AGENTS.md", import.meta.url), "utf8");
export function assistantDirectory() {
  return hostPaths().assistant;
}

// Only retired names need a marker check. An interrupted write can leave a current file empty.
const referenceMarker = "<!-- litzio-authoring -->\n";

function prepareAuthoringSkill(directory: string, enabled: boolean) {
  const references = path.join(directory, "references");
  const entry = path.join(directory, "SKILL.md");
  if (enabled) mkdirSync(references, { recursive: true });
  else rmSync(entry, { force: true });
  for (const [name, text] of Object.entries(PLUGIN_AUTHORING_REFERENCES)) {
    const file = path.join(references, name);
    if (enabled) writeFileSync(file, referenceMarker + text);
    else rmSync(file, { force: true });
  }
  if (enabled) writeFileSync(entry, PLUGIN_AUTHORING_SKILL_FILE);

  if (!existsSync(references)) return;
  for (const item of readdirSync(references, { withFileTypes: true })) {
    if (!item.isFile() || !item.name.endsWith(".md") || Object.hasOwn(PLUGIN_AUTHORING_REFERENCES, item.name)) continue;
    const file = path.join(references, item.name);
    const prefix = Buffer.alloc(Buffer.byteLength(referenceMarker));
    const fd = openSync(file, "r");
    try { readSync(fd, prefix); }
    finally { closeSync(fd); }
    if (prefix.toString() === referenceMarker) rmSync(file);
  }
}

/** ACP's error code for a request that needs a signed-in account. */
export const ACP_AUTH_REQUIRED = -32000;
/** The diagnostics in progress, part by part. */
export type DiagnosticsParts = Record<"installation" | "connection", Promise<AssistantDiagnostics>>;
/** Provider connections share the official Assistant Host's daemon lifetime. */
export class ProviderConnections {
  readonly client: CodexAppServer;
  /** ACP connections, one Copilot CLI process each: the GitHub account and Ollama. A process starts only when used. */
  readonly copilot: CopilotAcp;
  readonly sdk?: CopilotSdk;
  readonly ollamaSdk?: CopilotSdk;
  sdkFor(provider: AiProvider) { return provider === "copilot" ? this.sdk : provider === "ollama" ? this.ollamaSdk : undefined; }
  readonly ollama: CopilotAcp;
  private usageCache?: AssistantAccountUsage;
  /** The provider's own buckets behind `usageCache`, which a later notification updates in part. */
  private usageLimits?: ReturnType<typeof codexLimits>;
  private usageRead?: Promise<AssistantAccountUsage>;
  private accountRevision = 0;
  /** Host settings owner: the Ollama provider's address. */
  ollamaUrl: () => string = () => DEFAULT_OLLAMA_URL;
  /** Host plugin owner: whether this Host offers plugins, and with them the plugin authoring skill. */
  pluginAuthoring = false;
  /** Conversation owner: whether a turn of this provider is in progress. */
  providerBusy: (provider: AiProvider) => boolean = () => false;
  /** Host owner: the daemon log. Process lines fold repeats; turn lines are written once each. */
  log: (message: string) => void = () => {};
  readonly processLog = repeatLog(message => this.log(message));
  /** Sign-ins a connection runs itself instead of a CLI process: Codex's, over the app-server its conversations use. */
  readonly signIns: Partial<Record<ProviderCli, ProviderSignIn>> = { codex: options => { this.environment(); return codexSignIn(this.client, options); } };
  readonly updates: ProviderUpdates;
  /** Providers whose CLI was updated and whose connection has not launched it yet. */
  private updated = new Set<AiProvider>();
  /** The Copilot CLI's first run, one for both of its connections, the diagnostics and the runs in `updates`. */
  readonly firstRun: CopilotFirstRun;
  /** CLIs whose sign-in a person opened in a terminal: a process launched before it may not see the account. */
  private terminalSignIns = new Set<AiProvider>();
  private relaunching = new Map<AiProvider, Promise<void>>();
  constructor(readonly cwd = assistantDirectory(), options?: ConstructorParameters<typeof CodexAppServer>[1], copilotOptions?: ConstructorParameters<typeof CopilotAcp>[1] & { firstRunTimeoutMs?: number; sdkLimits?: SdkLimits }, run: HostRun = {}, hostOrigin?: () => string | undefined) {
    this.client = new CodexAppServer(cwd, { ...options, env: () => assistantCliEnvironment(cwd, hostCli(run), options?.env?.() ?? process.env, hostOrigin?.()), log: this.processLog, busy: () => this.providerBusy("codex") }); const acpEnv = () => assistantCliEnvironment(cwd, hostCli(run), copilotOptions?.env?.() ?? process.env, hostOrigin?.()), firstRun = this.firstRun = new CopilotFirstRun(() => this.copilot.candidates(), copilotOptions?.firstRunTimeoutMs);
    this.copilot = new CopilotAcp(cwd, { ...copilotOptions, firstRun, env: acpEnv, log: this.processLog, busy: () => this.providerBusy("copilot") });
    if (process.env.LITZIO_COPILOT_ENGINE !== "acp") {
      this.sdk = new CopilotSdk(cwd, () => this.copilot.candidates(), acpEnv, firstRun, copilotOptions?.args, copilotOptions?.sdkLimits, this.processLog, () => this.providerBusy("copilot"));
    }
    this.ollama = new CopilotAcp(cwd, { ...copilotOptions, firstRun, env: acpEnv, local: true, log: this.processLog, busy: () => this.providerBusy("ollama") });
    if (process.env.LITZIO_OLLAMA_ENGINE !== "acp") {
      this.ollamaSdk = new CopilotSdk(cwd, () => this.ollama.candidates(), acpEnv, firstRun, copilotOptions?.args, copilotOptions?.sdkLimits, this.processLog, () => this.providerBusy("ollama"), "ollama");
    }
    this.client.on("notification", (method, params) => {
      if (method === "account/rateLimits/updated") this.updateUsage(params?.rateLimits);
      // A finished response used some of the limits: the next read asks the provider once.
      else if (method === "account/updated" || method === "turn/completed") this.invalidateUsage();
    });
    this.client.on("disconnected", () => this.invalidateUsage());
    this.updates = new ProviderUpdates(cli => cli === "copilot" ? this.copilot.candidates() : this.client.candidates(), this.updateOptions);
  }
  /** What `updates` needs from the connections. */
  readonly updateOptions: ConstructorParameters<typeof ProviderUpdates>[1] = { signIn: this.signIns, firstRun: async cli => cli === "copilot" ? this.firstRun.version() : undefined };
  /** The ACP connection a provider's conversations use. */
  acp(provider: AiProvider): CopilotAcp {
    if (providerCli(provider) !== "copilot") throw new Error(`AI provider ${provider} has no ACP connection.`);
    return provider === "ollama" ? this.ollama : this.copilot;
  }
  /**
   * Runs an executable's own update, its installation or the provider's sign-in on this Host, once for every connection
   * that uses it. `reread` re-reads diagnostics once each connection's relaunch decision is made.
   */
  updateCli(cli: ProviderCli, reread: () => void, request: ProviderCliRequest = { action: "update" }) {
    return this.updates.start(cli, async succeeded => {
      // A sign-in concerns the account's own connection only; Ollama runs without one.
      const providers = request.action === "login" ? [cli] : AI_PROVIDERS.filter(provider => providerCli(provider) === cli);
      // Codex signed in over its running app-server, which already holds the account: nothing to launch again.
      const relaunch = succeeded && !(cli === "codex" && request.action === "login");
      if (cli === "codex" && request.action === "login") this.invalidateUsage();
      if (cli === "copilot" && request.action === "login") this.sdk?.invalidateUsage();
      if (succeeded && cli === "copilot") this.firstRun.reset();
      if (relaunch) for (const provider of providers) this.updated.add(provider);
      // Each connection relaunches when it alone is idle; a busy one defers only itself.
      const relaunched = relaunch ? await Promise.all(providers.map(provider => this.relaunchUpdated(provider).catch(() => true))) : [];
      reread();
      return relaunched.includes(false);
    }, request);
  }
  /**
   * Gets the Copilot CLI ready. A CLI that asks for a sign-in is ready too. `running`: read over this provider's own
   * connection, which says nothing about a new version or account while its relaunch is still to come.
   */
  private getReady<T>(read: () => Promise<T>, running?: AiProvider): Promise<T> {
    const answered = () => { if (!running || !this.updated.has(running)) this.firstRun.answered(); };
    return this.firstRun.share(async () => {
      try { const value = await read(); answered(); return value; }
      catch (error) { if ((error as { providerCode?: unknown }).providerCode === ACP_AUTH_REQUIRED) answered(); throw error; }
    });
  }
  /** Opens the CLI's own sign-in in a terminal. The Host does not see it end, so checks launch the connection anew. */
  async openLoginTerminal(cli: ProviderCli) {
    const opened = await this.updates.openLoginTerminal(cli);
    if (cli === "copilot") this.sdk?.invalidateUsage();
    this.terminalSignIns.add(cli); this.updated.add(cli);
    return opened;
  }
  /** Before an account check: after a terminal sign-in, an idle connection that answered signed out is launched anew. */
  async beforeAccountCheck(provider: AiProvider) { if (this.terminalSignIns.has(provider)) await this.relaunchUpdated(provider); }
  accountChecked(provider: AiProvider, status: Pick<AssistantDiagnostics, "account" | "connected">) {
    if (!this.terminalSignIns.has(provider)) return;
    if (status.account === null) this.updated.add(provider); else if (status.connected) this.terminalSignIns.delete(provider);
  }
  /**
   * After an update, the next idle moment launches the new executable; an admitted turn or a send on its way is never
   * interrupted. A send that arrives while the relaunch runs waits for it. Rejects only when the first run this
   * connection was waiting for used up its limit: launching it again would wait as long again.
   */
  async relaunchUpdated(provider: AiProvider, busy = this.providerBusy(provider)): Promise<boolean> {
    await this.relaunching.get(provider);
    if (!this.updated.has(provider) || busy) return false;
    this.updated.delete(provider);
    // An update, installation or sign-in here reset the first run when it succeeded. The end of a sign-in in a terminal
    // is not seen: each connection launched for it may be the new account's first.
    if (provider === "copilot" && this.terminalSignIns.has(provider)) this.firstRun.reset(true);
    // An unconfirmed stop fails only callers waiting on it; the next request launches anew.
    const relaunch = (providerCli(provider) === "copilot" ? (this.sdkFor(provider) ?? this.acp(provider)).restart() : this.client.restart()).catch(error => { if (error.firstRunTimedOut) throw error; }).finally(() => this.relaunching.delete(provider));
    this.relaunching.set(provider, relaunch);
    await relaunch;
    return true;
  }
  private invalidateUsage() { this.accountRevision++; this.usageCache = this.usageLimits = undefined; }
  /** Takes the values a notification brings, without asking the provider again. */
  private updateUsage(update?: Record<string, any>) {
    // A read on its way may answer with older values than the notification.
    const limits = this.usageRead ? undefined : mergeCodexLimits(this.usageLimits, update);
    if (!limits || !this.usageCache) { this.invalidateUsage(); return; }
    this.usageLimits = limits;
    // `checkedAt` stays: the values the notification left out are as old as the last read.
    this.usageCache = { ...this.usageCache, rateLimits: usageBuckets(limits) };
  }
  async signedIn() {
    this.environment();
    const { account } = await this.client.request("account/read", { refreshToken: false });
    return account ? { type: account.type === "chatgpt" ? "chatgpt" : "apiKey" } : null;
  }
  async accountUsage(read?: UsageRead): Promise<AssistantAccountUsage> {
    if (this.usageCache && usageStands(this.usageCache, read)) return this.usageCache;
    if (this.usageRead) { await this.usageRead; return this.accountUsage(); }
    const accountRevision = this.accountRevision;
    this.usageRead = (async () => {
      this.environment();
      const [account, limits] = await Promise.allSettled([
        this.client.request("account/read", { refreshToken: false }), this.client.request("account/rateLimits/read"),
      ]);
      const result: AssistantAccountUsage = { provider: "codex", checkedAt: Date.now() };
      if (account.status === "fulfilled") {
        const value = account.value.account;
        // Never forward provider IDs, tokens or unrecognized account fields.
        result.account = value ? value.type === "chatgpt" ? { type: value.type, email: value.email, planType: value.planType } : { type: value.type } : null;
      } else result.accountError = account.reason.message;
      const buckets = limits.status === "fulfilled" ? codexLimits(limits.value) : undefined;
      if (buckets) result.rateLimits = usageBuckets(buckets);
      else result.rateLimitsError = (limits as PromiseRejectedResult).reason.message;
      if (accountRevision === this.accountRevision) { this.usageCache = result; this.usageLimits = buckets; }
      return result;
    })().finally(() => { this.usageRead = undefined; });
    const result = await this.usageRead;
    return accountRevision === this.accountRevision ? result : this.accountUsage();
  }
  environment(): AssistantEnvironment {
    mkdirSync(this.cwd, { recursive: true });
    const instructions = path.join(this.cwd, "AGENTS.md");
    const skillsDirectory = path.join(this.cwd, ".agents", "skills");
    for (const [name, content] of [["litzio-guide", LITZIO_GUIDE], ["litzio-timeseries", LITZIO_TIMESERIES], ["litzio-workflows", LITZIO_WORKFLOWS]] as const) {
      const directory = path.join(skillsDirectory, name);
      mkdirSync(directory, { recursive: true });
      writeFileSync(path.join(directory, "SKILL.md"), content);
    }
    const authoringDirectory = path.join(skillsDirectory, PLUGIN_AUTHORING_SKILL_NAME);
    prepareAuthoringSkill(authoringDirectory, this.pluginAuthoring);
    const skills = this.skillNames(skillsDirectory);
    // Product-owned instructions; user Codex home/configuration is never written.
    writeFileSync(instructions, ASSISTANT_INSTRUCTIONS + pluginSkillInstructions(skillsDirectory, skills));
    return { cwd: this.cwd, instructions, skills };
  }
  private skillNames(directory: string) {
    try { return readdirSync(directory, { withFileTypes: true }).filter(entry => entry.isDirectory() && existsSync(path.join(directory, entry.name, "SKILL.md"))).map(entry => entry.name); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
  }
  /** ACP discovers skills at session creation. Host-owned files are rewritten even when unchanged. */
  skillSnapshot() {
    const directory = path.join(this.cwd, ".agents", "skills");
    try {
      const entries = [];
      for (const name of this.skillNames(directory).sort()) {
        const files = ["SKILL.md"];
        if (name === PLUGIN_AUTHORING_SKILL_NAME) {
          for (const reference of Object.keys(PLUGIN_AUTHORING_REFERENCES)) files.push(`references/${reference}`);
        }
        for (const relative of files) {
          const file = path.join(directory, name, relative);
          if (!lstatSync(file).isFile()) return undefined;
          entries.push([name, relative, createHash("sha256").update(readFileSync(file)).digest("hex")]);
        }
      }
      return JSON.stringify(entries);
    } catch { return undefined; } // If the snapshot is uncertain, start a fresh session.
  }
  async skills(): Promise<AssistantSkills> {
    this.environment();
    const result = await this.client.request("skills/list", { cwds: [this.cwd], forceReload: true });
    const entry = result.data.find((value: any) => value.cwd === this.cwd);
    if (!entry) throw new Error("Codex returned no skills for the assistant directory.");
    return { skills: entry.skills.filter((skill: any) => skill.enabled).map(({ name, path, description }: any) => ({ name, path, description })), errors: entry.errors };
  }
  /**
   * An Ollama session lists only its launch model, so the Host reads the Ollama list itself. A probe launches with the
   * running process's model when it is still listed, otherwise the first one.
   */
  async ollamaCatalog(url: string, listed?: string[]): Promise<{ launch: CopilotOllama; models: string[] }> {
    const models = listed ?? await ollamaModels(url).catch(error => {
      throw Object.assign(error, { unavailable: "unreachable" });
    });
    if (!models.length) throw Object.assign(new Error(`No models are installed in Ollama at ${url}.`), { unavailable: "no-models" });
    const current = this.ollama.ollama;
    return { models, launch: { url, model: current?.url === url && models.includes(current.model) ? current.model : models[0]! } };
  }
  /** A panel or cold send can supply the first session. Only explicit refresh and invalidation force a new catalog. */
  async models(provider: AiProvider = "codex", read?: "fresh" | { settings: AssistantSettings; force?: boolean; prepare?(): ReturnType<CopilotAcp["catalog"]> },
    ollamaUrl = this.ollamaUrl(), selectedOllamaModel?: string): Promise<AiModels> {
    if (providerCli(provider) === "copilot") {
      this.environment();
      const sdk = this.sdkFor(provider);
      if (sdk && provider === "copilot") return this.getReady(() => sdk.models(), provider);
      const acp = this.acp(provider);
      const panel = typeof read === "object" ? read : undefined;
      const settings = panel?.settings;
      const ollama = provider === "ollama" ? await this.ollamaCatalog(ollamaUrl) : undefined;
      const names = ollama?.models.filter(name => selectedOllamaModel === undefined || name === selectedOllamaModel);
      const models = names && await Promise.all(names.map(name => ollamaModel(ollamaUrl, name)));
      if (models && !models.length) return { provider, updatedAt: Date.now(), models };
      if (sdk && models) {
        await this.getReady(() => sdk.connect(), provider);
        return { provider, updatedAt: Date.now(), copilot: sdkOptions("agent", provider), models };
      }
      const local = models?.find(model => model.model === settings?.model) ?? models?.[0];
      const effort = settings?.provider === provider && COPILOT_EFFORTS.includes(settings.reasoningEffort) ? settings.reasoningEffort : "medium";
      const launchEffort = local && !local.supportedReasoningEfforts.some(option => option.reasoningEffort === effort)
        ? local.defaultReasoningEffort : effort;
      acp.prepare(launchEffort, local && {
        url: ollamaUrl, model: local.model, supportsVision: local.supportsVision,
      });
      const session = await this.getReady(() => acp.catalog(read === "fresh" || panel?.force, panel?.prepare), provider);
      if (models) return { provider, updatedAt: Date.now(), copilot: copilotOptions(session, true), models };
      return copilotModels(provider, session);
    }
    this.environment(); const models: AiModel[] = []; let cursor: string | null = null;
    do {
      const result: { data: AiModel[]; nextCursor: string | null } = await this.client.request("model/list", { cursor, includeHidden: false });
      models.push(...result.data); cursor = result.nextCursor;
    } while (cursor);
    const fullAccessAllowed = await this.fullAccessAllowed();
    return { provider: "codex", models, updatedAt: Date.now(), ...(fullAccessAllowed !== undefined ? { fullAccessAllowed } : {}) };
  }
  async fullAccessAllowed(): Promise<boolean | undefined> {
    try {
      const result = await this.client.request("configRequirements/read", {});
      const modes = result.requirements?.allowedSandboxModes;
      return Array.isArray(modes) ? modes.includes("danger-full-access") : undefined;
    } catch (error) {
      // Older app-servers may not implement requirements discovery. Turn errors remain authoritative.
      if (/method.*not found|unknown.*method|unsupported.*method/i.test((error as Error).message)) return undefined;
      throw error;
    }
  }
  /**
   * Where the provider's CLI is and its installed version (`--version`), and why none can be used (missing, broken,
   * refused by policy or slow); no connection and no release read. Settings shows it before the rest of the diagnostics.
   */
  async installation(provider: AiProvider = "codex"): Promise<AssistantDiagnostics> {
    this.environment();
    return { provider, checkedAt: Date.now(), connected: false, ...await this.updates.installation(providerCli(provider), this.sdkFor(provider)?.startMs) };
  }
  /** Only the CLI's version and its latest release, from what the Host already knows of them where it can. */
  async version(provider: AiProvider): Promise<AssistantCliVersion> {
    const version = await this.updates.version(providerCli(provider), this.sdkFor(provider)?.startMs);
    return { provider, checkedAt: Date.now(), ...version };
  }
  /** The connection, account and server state on top of `installation`; the latest-release read stays out. */
  async connection(provider: AiProvider, installation: AssistantDiagnostics): Promise<AssistantDiagnostics> {
    this.environment();
    const { path, version, updateUnavailable, versionStatus, installable } = installation;
    const result: AssistantDiagnostics = { provider, checkedAt: Date.now(), path, version, connected: false,
      ...(updateUnavailable ? { updateUnavailable, versionStatus, ...(installable ? { installable } : {}) } : {}),
      ...(storePowerShellOnly() ? { storePowerShellOnly: true } : {}) };
    // The first run used up its limit: another process now would only wait as long again.
    const unanswered = providerCli(provider) === "copilot" && installation.updateUnavailable === "slow" && this.firstRun.limit() !== undefined;
    const failed = (error: unknown) => {
      result.error = String((error as Error).message);
      if ((error as { timedOut?: boolean }).timedOut) result.timedOut = true;
    };
    if (provider === "ollama") {
      const url = this.ollamaUrl(), acp = this.ollama, ollama: NonNullable<AssistantDiagnostics["ollama"]> = { url, models: null };
      result.ollama = ollama;
      try {
        const models = await ollamaModels(url);
        ollama.models = models.length;
        if (!models.length) { ollama.unavailable = "no-models"; throw new Error(`No models are installed in Ollama at ${url}.`); }
        if (!acp.executable) { ollama.unavailable = "cli-missing"; throw new Error("Copilot CLI is unavailable on the Host."); }
        if (unanswered) throw firstRunTimedOut();
        if (this.ollamaSdk) await this.getReady(() => this.ollamaSdk!.connect(), provider);
        else {
          const { launch } = await this.ollamaCatalog(url, models);
          await this.getReady(() => acp.diagnose(launch, version));
        }
        result.connected = true;
      } catch (error) {
        if (ollama.models === null) ollama.unavailable = "unreachable";
        failed(error);
      }
      return result;
    }
    if (provider === "copilot") {
      if (this.sdk) result.copilotAccountUsage = true;
      try { if (unanswered) throw firstRunTimedOut(); if (this.sdk) await this.getReady(() => this.sdk!.authenticated(), provider);
        else await this.getReady(() => this.copilot.diagnose(undefined, version)); result.connected = true; } catch (error) {
        failed(error);
        // ACP's auth_required: the CLI runs, but no GitHub account is signed in.
        if ((error as { providerCode?: unknown }).providerCode === ACP_AUTH_REQUIRED) {
          result.account = null;
          if (process.platform === "win32") result.terminalLogin = true;
        }
      }
      return result;
    }
    await this.beforeAccountCheck(provider);
    try { await this.client.connect(); result.connected = true; }
    catch (error) { failed(error); return result; }
    const [usage, mcp] = await Promise.all([
      this.accountUsage("fresh"), Promise.allSettled([this.mcp()]).then(([result]) => result),
    ]);
    Object.assign(result, usage);
    this.accountChecked(provider, result);
    // No account is signed in: Windows can open a console for `codex login` when the in-app sign-in does not work.
    if (usage.account === null && process.platform === "win32") result.terminalLogin = true;
    if (mcp.status === "fulfilled") result.mcp = mcp.value; else result.mcpError = mcp.reason.message;
    return result;
  }
  /**
   * The complete diagnostics: `installation`, then `connection` beside the latest-release read, so the release read
   * never holds up the connection. `observe` receives the two parts as they start, for a screen that shows them early.
   * Ollama is usable when it is reachable, has a model and the Copilot CLI that runs it is installed; no GitHub sign-in.
   */
  async diagnostics(provider: AiProvider = "codex", observe?: (parts: DiagnosticsParts) => void): Promise<AssistantDiagnostics> {
    let installation!: Promise<AssistantDiagnostics>;
    const read = () => (installation = this.installation(provider)).then(value => this.connection(provider, value));
    // Both parts wait within one first run of the CLI.
    const connecting = providerCli(provider) === "copilot" ? this.firstRun.share(read) : read();
    const parts = { installation, connection: connecting };
    void parts.connection.catch(() => {});
    observe?.(parts);
    const installed = await installation;
    const [connection, release] = await Promise.all([parts.connection,
      installed.updateUnavailable ? undefined : this.updates.release(providerCli(provider), installed.version)]);
    return { ...connection, ...release };
  }
  private async mcp() {
    const servers: NonNullable<AssistantDiagnostics["mcp"]> = []; let cursor: string | null = null;
    do {
      const result: { data: { name: string; runtimeStatus: string | null; authStatus: string }[]; nextCursor: string | null } = await this.client.request("mcpServerStatus/list", { cursor });
      servers.push(...result.data.map((item: any) => ({ name: item.name, status: item.runtimeStatus ?? "unknown", authStatus: item.authStatus })));
      cursor = result.nextCursor;
    } while (cursor);
    return servers;
  }
  async close() {
    const results = await Promise.allSettled([this.client.close(), this.sdk?.close(), this.ollamaSdk?.close(), this.copilot.close(), this.ollama.close(), this.updates.close(), this.firstRun.close()]);
    this.processLog.flush();
    for (const result of results) if (result.status === "rejected") throw result.reason;
  }
}

function usageBuckets(buckets: Record<string, any>): NonNullable<AssistantDiagnostics["rateLimits"]> {
  return Object.entries(buckets).filter(([, value]) => value).map(([name, value]) => ({ name: value.limitName ?? name,
    windows: [value.primary, value.secondary].filter(Boolean).map(window => ({ usedPercent: window.usedPercent, windowDurationMins: window.windowDurationMins, resetsAt: window.resetsAt })),
    ...(typeof value.planType === "string" ? { planType: value.planType } : {}),
    ...(value.individualLimit ? { individualLimit: {
      limit: usageNumber(value.individualLimit.limit), used: usageNumber(value.individualLimit.used),
      remainingPercent: usageNumber(value.individualLimit.remainingPercent), resetsAt: usageNumber(value.individualLimit.resetsAt),
    } } : {}),
    ...(value.credits ? { credits: { hasCredits: value.credits.hasCredits === true, unlimited: value.credits.unlimited === true, balance: usageNumber(value.credits.balance) } } : {}),
    ...(typeof value.spendControlReached === "boolean" ? { spendControlReached: value.spendControlReached } : {}),
  }));
}

function usageNumber(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export const LITZIO_GUIDE = typeof __LITZIO_ASSISTANT_GUIDE__ === "string"
  ? __LITZIO_ASSISTANT_GUIDE__
  : readFileSync(new URL("./assistant/litzio-guide/SKILL.md", import.meta.url), "utf8");
const LITZIO_TIMESERIES = typeof __LITZIO_ASSISTANT_TIMESERIES__ === "string"
  ? __LITZIO_ASSISTANT_TIMESERIES__
  : readFileSync(new URL("./assistant/litzio-timeseries/SKILL.md", import.meta.url), "utf8");
const LITZIO_WORKFLOWS = typeof __LITZIO_ASSISTANT_WORKFLOWS__ === "string"
  ? __LITZIO_ASSISTANT_WORKFLOWS__
  : readFileSync(new URL("./assistant/litzio-workflows/SKILL.md", import.meta.url), "utf8");

/** Classify existing path strings without resolving execution aliases; an empty inventory is not a warning. */
export function onlyStorePowerShell(paths: string[]): boolean {
  return paths.length > 0 && paths.every(value => /\\windowsapps\\/i.test(value.replaceAll("/", "\\")));
}

function storePowerShellOnly(): boolean {
  if (process.platform !== "win32") return false;
  const candidates: string[] = [];
  const add = (file: string) => { try { lstatSync(file); candidates.push(file); } catch { /* Missing or inaccessible candidate: no affirmative evidence. */ } };
  for (const directory of (process.env.PATH ?? "").split(path.delimiter)) add(path.join(directory, "pwsh.exe"));
  for (const root of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]]) {
    if (!root) continue;
    try { for (const version of readdirSync(path.join(root, "PowerShell"))) add(path.join(root, "PowerShell", version, "pwsh.exe")); } catch { /* Optional installation root. */ }
  }
  // Store package directories can be selected by Codex even without a PATH entry.
  if (process.env.LOCALAPPDATA) {
    const root = path.join(process.env.LOCALAPPDATA, "Microsoft", "WindowsApps");
    try { for (const entry of readdirSync(root)) if (/^Microsoft\.PowerShell_/i.test(entry)) add(path.join(root, entry, "pwsh.exe")); } catch { /* Optional Store aliases. */ }
  }
  return onlyStorePowerShell(candidates);
}

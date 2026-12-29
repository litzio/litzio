import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { Readable, Writable } from "node:stream";
import { EventEmitter } from "node:events";
import { ClientSideConnection, ndJsonStream, PROTOCOL_VERSION, type RequestPermissionRequest, type RequestPermissionResponse, type NewSessionResponse, type SessionConfigOption } from "@agentclientprotocol/sdk";
import type { AiCopilotOptions } from "../shared/assistant.ts";
import { stopAgentProcess, stoppedByHost } from "./codex-app-server.ts";
import { CLI_BROKEN, executableCandidates, failureReason, findExecutable, installedCli, launchEnded } from "./provider-executable.ts";
import { firstRunTimedOut, type CopilotFirstRun } from "./copilot-first-run.ts";
import { launch, modelToken, ollamaAddress, processLog, type Launch, type ProviderDaemonLog } from "./provider-daemon-log.ts";

/** Concrete Copilot stdio connection, following Paseo's copilot --acp integration. */
export class CopilotAcp extends EventEmitter {
  permission?: (request: RequestPermissionRequest) => RequestPermissionResponse | Promise<RequestPermissionResponse>;
  private child?: ChildProcessWithoutNullStreams;
  private ready?: Promise<ClientSideConnection>;
  private closing?: Promise<void>;
  private closed = false;
  private stopping?: Promise<void>;
  private diagnostic?: CopilotAcp;
  private diagnosis?: Promise<string | null> & { ollama?: CopilotOllama };
  private cleanup?: Promise<void>;
  private probe?: Promise<NewSessionResponse>;
  version: string | null = null;
  loadSession = false;
  reasoningEffort = "medium";
  /** Launch setting of the Ollama connection: one process serves exactly one Ollama model. */
  ollama?: CopilotOllama;
  readonly sessions = new Map<string, NewSessionResponse>();
  /**
   * `local`: the Ollama connection, which only ever launches with an Ollama model (never the GitHub account).
   * `log`: the Host's daemon log; `busy`: whether a turn of this connection is in progress; `probe`: a diagnostic process,
   * with `installed` the version diagnostics already read (then the probe does not run `--version` again).
   * `bin` or `candidates`: the executables to use instead of the Host's search. `firstRun`: the first run this
   * connection shares with the others of its CLI; until it is over, getting ready (initialize and the catalog's session)
   * has its longer limit, and other requests keep `timeoutMs`.
   */
  constructor(readonly cwd: string, private options: { bin?: string; candidates?: () => Iterable<string>; args?: string[]; timeoutMs?: number; env?: () => NodeJS.ProcessEnv; local?: boolean; log?: ProviderDaemonLog; busy?: () => boolean; probe?: boolean; installed?: string | null; firstRun?: CopilotFirstRun } = {}) { super(); }
  private get processLog() { return processLog(this.options.log, this.options.local ? "ollama" : "copilot", this.options.probe ? "probe" : "main", "acp"); }
  /** The Copilot CLIs this connection may run, in the Host's search order. */
  candidates(): Iterable<string> { return this.options.candidates?.() ?? (this.options.bin ? [this.options.bin] : executableCandidates("copilot")); }
  get executable() { return findExecutable("copilot", this.candidates()); }
  /** First line only: later lines are the CLI's own update hint, which diagnostics show as a status. */
  async installedVersion(): Promise<string | null> { return (await installedCli(this.candidates())).version; }
  async connect() {
    await this.stopping;
    if (this.closed) return Promise.reject(new Error("Copilot ACP is closed."));
    const { firstRun } = this.options;
    return this.ready ??= (firstRun ? firstRun.share(() => this.initialize()) : this.initialize()).catch(async error => { try { await this.stop(); } finally { this.ready = undefined; } throw error; });
  }
  private async initialize() {
    const state = launch(), log = this.processLog;
    // Ollama's model is logged by its name and tag; its address only as loopback or remote and the port.
    if (this.ollama) state.fields = ` model=${modelToken(this.ollama.model)} address=${ollamaAddress(this.ollama.url)}`;
    try {
      const connection = await this.launch(state);
      log.started(state);
      return connection;
    } catch (error) { log.failed(state, error); throw error; }
  }
  /**
   * Launches the first usable candidate at once. Only when it ends before it is ready does its `--version` tell whether
   * it is broken; then the next candidate is launched. A CLI that has not been ready yet finishes its first run before it.
   */
  private async launch(state: Launch) {
    if ((await this.options.firstRun?.version())?.problem === "slow") throw firstRunTimedOut();
    // A candidate launched once is not launched again in the same launch, even if a check meanwhile judged it again.
    const tried = new Set<string>();
    for (;;) {
      // No candidate left: none was found, or every one found does not run.
      const bin = state.bin = this.executable; if (!bin) throw Object.assign(new Error([...this.candidates()].length ? CLI_BROKEN : "Copilot CLI is unavailable on the Host."), { unavailable: "cli-missing" });
      try { return await this.start(state, bin); }
      catch (error) {
        if (tried.has(bin) || !(error as { exited?: boolean }).exited || this.closed || (await installedCli([bin])).problem !== "broken") throw error;
        tried.add(bin);
      }
    }
  }
  private async start(state: Launch, bin: string) {
    if (this.options.local && !this.ollama) throw new Error("No Ollama model is chosen for this connection.");
    const shell = process.platform === "win32" && /\.(cmd|bat)$/i.test(bin), command = shell ? `"${bin}"` : bin;
    // Only Settings asks for the CLI's version banner. ACP identifies the running process itself.
    if (this.options.probe) this.version = state.version = this.options.installed !== undefined ? this.options.installed : await this.installedVersion();
    state.stage = "spawn";
    if (this.closed) throw new Error("Copilot ACP is closed.");
    const child = state.child = spawn(command, [...(this.options.args ?? []), "--acp", "--allow-tool=litzio_host", ...(this.reasoningEffort ? ["--reasoning-effort", this.reasoningEffort] : [])],
      { cwd: this.cwd, env: copilotEnvironment(this.options.env?.() ?? process.env, this.ollama), shell, windowsHide: true, detached: process.platform !== "win32", stdio: ["pipe", "pipe", "pipe"] });
    this.child = child;
    const reason = failureReason(child);
    // SDK 0.17's NDJSON reader does not catch input read errors. End its input
    // after reporting the Node pipe error below, so transport loss is recoverable.
    const reader = (Readable.toWeb(child.stdout) as unknown as ReadableStream<Uint8Array>).getReader();
    const input = new ReadableStream<Uint8Array>({ async pull(controller) {
      try { const { done, value } = await reader.read(); if (done) controller.close(); else controller.enqueue(value); }
      catch { controller.close(); }
    } });
    const connection = new ClientSideConnection(() => ({
      requestPermission: async request => this.permission?.(request) ?? { outcome: { outcome: "cancelled" } },
      sessionUpdate: async params => {
        const session = this.sessions.get(params.sessionId), update = params.update;
        if (session && update.sessionUpdate === "config_option_update") this.applyConfig(session, update.configOptions);
        if (session && update.sessionUpdate === "current_mode_update") {
          if (session.modes) session.modes.currentModeId = update.currentModeId;
          const mode = session.configOptions?.find(option => option.category === "mode");
          if (mode?.type === "select") mode.currentValue = update.currentModeId;
        }
        this.emit("update", params);
      },
    }), ndJsonStream(Writable.toWeb(child.stdin) as WritableStream<Uint8Array>, input));
    let initialized = false, unexpectedExit = false, activeTurn = false;
    const disconnected = (message: string) => {
      if (this.child !== child) return;
      // Decided at the first sign of loss, before retire() stops the process and the conversations fail their turns.
      unexpectedExit = initialized && !stoppedByHost(child); activeTurn = unexpectedExit && !!this.options.busy?.();
      this.child = undefined; if (initialized) this.ready = undefined; this.probe = undefined;
      this.sessions.clear(); this.loadSession = false; this.version = null;
      this.retire(child);
      this.emit("disconnected", message);
    };
    child.on("error", error => disconnected(error.message));
    child.stdin.on("error", error => disconnected(error.message));
    child.stdout.on("error", error => disconnected(error.message));
    child.once("exit", (code, signal) => {
      disconnected(`Copilot ACP exited (code ${code}, signal ${signal}).`);
      if (unexpectedExit) this.processLog.exited(child, activeTurn);
    });
    child.once("close", (code, signal) => disconnected(`Copilot ACP exited (code ${code}, signal ${signal}).`));
    void connection.closed.then(() => disconnected(`Copilot ACP stream closed (code ${child.exitCode}, signal ${child.signalCode}).`));
    state.stage = "initialize";
    const response = await this.getReady(() => connection.initialize({ protocolVersion: PROTOCOL_VERSION, clientCapabilities: {}, clientInfo: { name: "Litzio", version: "0.0.0" } })).catch(async error => {
      // The CLI ended before it was ready (not slow, not its own error response): what it wrote last, or what to do next.
      if (error.timedOut || error.providerCode !== undefined) throw error;
      const text = await reason();
      throw child.pid === undefined || child.exitCode !== null || child.signalCode !== null ? launchEnded(text, { exited: true }) : error;
    });
    if (this.child !== child) throw new Error("Copilot ACP disconnected during initialization.");
    if (!this.options.probe) this.version = state.version = response.agentInfo?.version ?? null;
    this.loadSession = response.agentCapabilities?.loadSession ?? false;
    initialized = true;
    return connection;
  }
  /** Only a cold connection takes its launch options from the panel. A send owns any later change. */
  prepare(effort: string, ollama?: CopilotOllama) {
    if (this.ready) return;
    this.reasoningEffort = effort; this.ollama = ollama;
  }
  /** A panel read can prepare one empty session. An in-flight turn only lends its existing catalog. */
  async catalog(fresh = false, prepare?: () => Promise<NewSessionResponse>) {
    const client = await this.connect();
    if (this.options.busy?.()) {
      if (this.probe) return this.probe;
      const loaded = this.sessions.values().next().value;
      if (loaded) return loaded;
      if (fresh) throw new Error("Copilot session is being prepared.");
    }
    if (!fresh && this.probe) return this.probe;
    // A late catalog reply owns no turn. Never retire a shared transport for this RPC.
    const read = prepare ? prepare() : this.catalogSession(client, []);
    return this.shareCatalog(read);
  }
  /** The empty session a catalog is read from, within the limit for getting ready. */
  catalogSession(client: ClientSideConnection, mcpServers: Parameters<ClientSideConnection["newSession"]>[0]["mcpServers"]) {
    return this.getReady(() => client.newSession({ cwd: this.cwd, mcpServers }));
  }
  /** A request that gets the CLI ready: what is left of its first run, then the usual limit. */
  private async getReady<T>(operation: () => Promise<T>): Promise<T> {
    const limit = this.options.firstRun?.limit();
    try { return await this.call(operation, false, limit); }
    catch (error) { throw limit !== undefined && (error as { timedOut?: boolean }).timedOut ? firstRunTimedOut() : error; }
  }
  /** A session being restored supplies its own catalog, including to concurrent panel reads. */
  restore(request: Parameters<ClientSideConnection["loadSession"]>[0]) {
    return this.shareCatalog(this.connect().then(async client => {
      if (!this.loadSession) throw new Error("This Copilot CLI cannot resume sessions. Start a new conversation.");
      const session = await this.call(() => client.loadSession(request), true);
      return this.remember({ ...session, sessionId: request.sessionId });
    }));
  }
  private async shareCatalog(read: Promise<NewSessionResponse>) {
    // Later model changes can narrow one session's effort choices. Keep the original catalog independent.
    const catalog = this.probe = read.then(session => structuredClone(session));
    try { return await catalog; }
    catch (error) { if (this.probe === catalog) this.probe = undefined; throw error; }
  }
  remember(session: NewSessionResponse) { this.sessions.set(session.sessionId, session); return session; }
  private applyConfig(session: NewSessionResponse, options: SessionConfigOption[]) {
    session.configOptions = options;
    const mode = options.find(option => option.category === "mode");
    if (session.modes && mode?.type === "select") session.modes.currentModeId = mode.currentValue;
  }
  async setOption(client: ClientSideConnection, session: NewSessionResponse, configId: string, value: string) {
    const option = session.configOptions?.find(option => option.id === configId);
    if (option?.type === "select" && option.currentValue === value) return;
    // A lost reply must not leave the old value trusted, especially for a later permission downgrade.
    if (option?.type === "select") option.currentValue = "";
    const result = await this.call(() => client.setSessionConfigOption({ sessionId: session.sessionId, configId, value }));
    this.applyConfig(session, result.configOptions);
  }
  async setAllowAll(client: ClientSideConnection, session: NewSessionResponse, grant: "on" | "off") {
    const option = () => session.configOptions?.find(item => item.id === "allow_all");
    const advertised = !!option();
    try { await this.setOption(client, session, "allow_all", grant); }
    catch (error) {
      // Older CLIs have no session grant. Other invalid-parameter errors must still block the prompt.
      if (!advertised && !option() && error instanceof Error && "providerCode" in error &&
          error.providerCode === -32602 && error.message === "Unknown config option 'allow_all'.") return;
      throw error;
    }
    const applied = option();
    if (applied?.type !== "select" || applied.currentValue !== grant) throw new Error("Copilot did not confirm the requested permission mode.");
  }
  /** CLI fallback is fixed for a conversation. Caller must exclude active turns before restarting. */
  async useLaunchSettings(effort: string, ollama?: CopilotOllama) {
    if (!(ollama && effort === "") && !COPILOT_EFFORTS.includes(effort)) throw new Error("Invalid Copilot reasoning effort.");
    if (effort === this.reasoningEffort && sameOllama(ollama, this.ollama)) return;
    if (this.ready) await this.restart();
    this.reasoningEffort = effort; this.ollama = ollama;
  }
  /** The next connection launches the executable again. Caller must exclude active turns. */
  async restart() {
    const client = this.ready ? await this.ready : undefined;
    await this.stop();
    if (client) await client.closed;
    this.ready = undefined; this.probe = undefined;
  }
  async call<T>(operation: () => Promise<T>, discardOnTimeout = false, timeoutMs = this.options.timeoutMs ?? 15000): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onDisconnect: (message: string) => void = () => {};
    const disconnected = new Promise<never>((_, reject) => {
      onDisconnect = message => reject(new Error(message));
      this.once("disconnected", onDisconnect);
    });
    try {
      return await Promise.race([disconnected, operation(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(Object.assign(new Error("Copilot ACP request timed out."), { timedOut: true }));
          // Late creation/load leaves session ownership uncertain. Retire the
          // transport, including other active turns, without replaying work.
          if (discardOnTimeout) this.retire(this.child);
        }, timeoutMs);
      })]);
    }
    catch (error) {
      // ACP rejects RPC failures with plain {code, message, data} objects.
      // Host boundaries preserve Error.message; never stringify provider data.
      if (error instanceof Error) throw error;
      const message = error && typeof error === "object" && "message" in error && typeof error.message === "string" ? error.message : "Copilot ACP request failed.";
      // providerCode marks a provider's own error response for the daemon log; the message is unchanged.
      throw Object.assign(new Error(message), { providerCode: error && typeof error === "object" && "code" in error ? error.code : undefined });
    }
    finally { clearTimeout(timer); this.off("disconnected", onDisconnect); }
  }
  /** Independent probe: diagnostics must never disconnect an admitted turn. `installed`: the version already read. */
  diagnose(ollama?: CopilotOllama, installed?: string | null): Promise<string | null> {
    if (this.closed) return Promise.reject(new Error("Copilot ACP is closed."));
    if (this.diagnosis && sameOllama(this.diagnosis.ollama, ollama)) return this.diagnosis;
    const previous = this.diagnosis;
    const diagnosis: Promise<string | null> & { ollama?: CopilotOllama } = (async () => {
      await previous?.catch(() => {});
      try { await this.cleanup; }
      finally { this.cleanup = undefined; }
      if (this.closed) throw new Error("Copilot ACP is closed.");
      const probe = this.diagnostic = new CopilotAcp(this.cwd, { ...this.options, probe: true, busy: undefined, ...(installed !== undefined ? { installed } : {}) });
      probe.prepare(this.reasoningEffort, ollama);
      try { await probe.catalog(); return probe.version; }
      finally {
        // Return the result immediately. Only a later probe or daemon shutdown waits for exit.
        this.diagnostic = undefined;
        this.cleanup = probe.close();
        // Keep any failure for the next waiter, including Host shutdown.
        void this.cleanup.catch(() => {});
      }
    })().finally(() => { if (this.diagnosis === diagnosis) this.diagnosis = undefined; });
    diagnosis.ollama = ollama;
    return this.diagnosis = diagnosis;
  }
  close() {
    this.closed = true;
    return this.closing ??= (async () => {
      const results = await Promise.allSettled([this.stop(), this.diagnostic?.close(), this.cleanup]);
      for (const result of results) if (result.status === "rejected") throw result.reason;
    })();
  }
  private async stop() { await this.stopping; await stopAgentProcess(this.child); }
  private retire(child?: ChildProcessWithoutNullStreams) {
    // An unconfirmed termination fails only callers already waiting on it.
    // The next explicit attempt starts a new process instead of repeating it.
    const stopping = this.stopping = stopAgentProcess(child);
    void stopping.catch(() => { if (this.stopping === stopping) this.stopping = undefined; });
  }
}

export const COPILOT_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
/** Ollama base address (without /v1) and the one model a Copilot BYOK process serves. */
export type CopilotOllama = { url: string; model: string; supportsVision?: boolean };
export function sameOllama(left?: CopilotOllama, right?: CopilotOllama) { return left?.url === right?.url && left?.model === right?.model && !!left?.supportsVision === !!right?.supportsVision; }
/**
 * Process environment only; the user's Copilot home and configuration are never written. Model-source variables
 * inherited from the daemon's parent never reach a process: the account connection launches without them and the
 * Ollama connection with exactly its own.
 */
function copilotEnvironment(inherited: NodeJS.ProcessEnv, ollama?: CopilotOllama): NodeJS.ProcessEnv {
  const env = Object.fromEntries(Object.entries(inherited).filter(([key]) => !/^COPILOT_(PROVIDER_.*|MODEL)$/i.test(key)));
  return ollama ? { ...env, COPILOT_PROVIDER_BASE_URL: `${ollama.url}/v1`, COPILOT_PROVIDER_API_KEY: "", COPILOT_PROVIDER_WIRE_API: "responses", COPILOT_MODEL: ollama.model,
    ...(ollama.supportsVision ? { COPILOT_PROVIDER_VISION: "true" } : {}) } : env;
}
type SelectOption = Extract<SessionConfigOption, { type: "select" }>;
export function copilotReasoning(session: Pick<NewSessionResponse, "configOptions">) {
  return session.configOptions?.find((option): option is SelectOption => option.type === "select" &&
    (option.category === "thought_level" || ["reasoning_effort", "reasoning", "thought_level"].includes(option.id)));
}
export function copilotChoices(option: SelectOption) {
  return option.options.flatMap(value => "value" in value ? [value] : value.options);
}
export function copilotModelOption(session: Pick<NewSessionResponse, "configOptions">) {
  return session.configOptions?.find((option): option is SelectOption => option.type === "select" && (option.category === "model" || option.id === "model"));
}
/** `local`: an Ollama session has no reasoning option; the model catalog owns its choices. */
export function copilotOptions(session: NewSessionResponse, local = false): AiCopilotOptions {
  const mode = session.configOptions?.find((option): option is SelectOption => option.type === "select" && option.category === "mode");
  const modes = session.modes?.availableModes ?? (mode ? copilotChoices(mode).map(value => ({ id: value.value, name: value.name, description: value.description })) : []);
  // Only protocol Agent/Plan IDs (or their short forms). Names alone cannot authorize a mode.
  const safe = modes.filter(mode => /^(agent|plan)$/.test(mode.id) || /^https:\/\/agentclientprotocol.com\/protocol\/session-modes#(agent|plan)$/.test(mode.id));
  const reasoning = copilotReasoning(session);
  const config = !!reasoning || !!copilotModelOption(session) || local;
  const efforts = reasoning ? copilotChoices(reasoning).map(value => ({ reasoningEffort: value.value, description: value.description ?? "" }))
    : [];
  return { ...(config ? { reasoningEfforts: efforts } : {}), reasoningEffortSource: config ? "config" : "cli",
    modes: safe.map(mode => ({ id: mode.id, name: mode.name, description: mode.description ?? "" })),
    currentMode: session.modes?.currentModeId ?? mode?.currentValue ?? "" };
}

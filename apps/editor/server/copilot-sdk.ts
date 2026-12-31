import { CopilotClient, RuntimeConnection, type CopilotSession, type SessionEvent, type MessageOptions, type PermissionHandler, type UserInputHandler } from "@microsoft/copilot-sdk";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { AiCopilotOptions, AiModels, AssistantAccountUsage } from "../shared/assistant.ts";
import type { AssistantMcp } from "./assistant-mcp.ts";
import { usageStands, type UsageRead } from "./account-usage.ts";
import { sameOllama, type CopilotOllama } from "./copilot-acp.ts";
import { stopAgentProcess } from "./codex-app-server.ts";
import { firstRunTimedOut, type CopilotFirstRun } from "./copilot-first-run.ts";
import { launch, processLog, type ProviderDaemonLog } from "./provider-daemon-log.ts";
import { CLI_BROKEN, findExecutable, installedCli } from "./provider-executable.ts";

export type SdkLimits = { startMs?: number; controlMs?: number; stopMs?: number; graceMs?: number; silenceMs?: number };
export type Hooks = { permission: PermissionHandler; question: UserInputHandler; event(event: SessionEvent): void; waiting(): boolean };
export type OllamaSession = CopilotOllama & { effort: string };
type Binding = { compactEvent?: Hooks["event"]; session: CopilotSession; ollama?: OllamaSession; first: boolean; cancelled: Set<string>; turn?: ReturnType<typeof runTurn> };
const signIn = () => Object.assign(new Error("Sign in to GitHub Copilot to start a conversation."), { providerCode: -32000 });
const missing = (error: unknown) => /\bSession not found\b/i.test(String(error));

function deadline<T>(request: Promise<T>, ms: number) {
  let timer: NodeJS.Timeout;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error("Copilot ACP request timed out."), { timedOut: true })), ms);
  });
  return Promise.race([request, expired]).finally(() => clearTimeout(timer));
}

function runtime(bin: string, cwd: string, inherited: NodeJS.ProcessEnv, extra: string[]) {
  const env: NodeJS.ProcessEnv = {};
  const bypass = ["localhost", "127.0.0.1", "::1", "[::1]"];
  for (const [key, value] of Object.entries(inherited)) {
    if (/^NO_PROXY$/i.test(key)) { if (value) bypass.push(value); }
    else if (!/^(ELECTRON_RUN_AS_NODE|COPILOT_(ASSISTED_APPROVAL|PROVIDER_.*|MODEL))$/i.test(key)) env[key] = value;
  }
  env.no_proxy = env.NO_PROXY = bypass.join(",");
  const args = [...extra];
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(bin)) {
    const pkg = path.join(path.dirname(bin), "node_modules/@github/copilot");
    const native = path.join(pkg, "node_modules/@github/copilot-win32-" + process.arch, "copilot.exe");
    const loader = path.join(pkg, "npm-loader.js");
    if (existsSync(native)) bin = native;
    else if (existsSync(loader)) {
      args.unshift(loader);
      const adjacent = path.join(path.dirname(bin), "node.exe");
      bin = existsSync(adjacent) ? adjacent : "node.exe";
    } else {
      env.LITZIO_COPILOT_CMD = '"' + bin + '"';
      args.unshift("/d", "/v:off", "/c", "%LITZIO_COPILOT_CMD%");
      bin = process.env.ComSpec ?? "cmd.exe";
    }
  }
  return RuntimeConnection.forSpawnedStdio({ path: bin, workingDirectory: cwd, env, args });
}

function inference({ url, model, supportsVision, effort }: OllamaSession) {
  if (!model.trim() || model === "auto") throw new Error("Invalid Copilot model.");
  const selection = "ollama/" + model;
  return { model: selection, github: { capi: { enabled: false } }, policy: { allowedModels: [selection] },
    inference: { reasoningEffort: effort || undefined,
      providers: [{ name: "ollama", type: "openai" as const, baseUrl: url + "/v1", wireApi: "responses" as const }],
      models: [{ provider: "ollama", id: model, capabilities: { supports: { vision: !!supportsVision, reasoningEffort: !!effort } } }] } };
}

export function sdkOptions(mode = "agent", provider: AiModels["provider"] = "copilot"): AiCopilotOptions {
  return { ...(provider === "copilot" ? { accountUsage: true } : {}), reasoningEffortSource: "config", currentMode: mode === "plan" ? "plan" : "agent",
    modes: [{ id: "agent", name: "Agent", description: "" }, { id: "plan", name: "Plan", description: "" }] };
}

/** Each provider owns one CLI. Only transport loss or explicit restart invalidates other sessions. */
export class CopilotSdk extends EventEmitter {
  private ready?: Promise<CopilotClient>;
  private client?: CopilotClient;
  private child?: ChildProcessWithoutNullStreams;
  private closed = false;
  private account?: string;
  private usage?: { read: Promise<AssistantAccountUsage>; value?: AssistantAccountUsage };
  private stopping?: Promise<void>;
  private sessions = new Map<string, Binding>();
  private abandoned = new Set<string>();
  constructor(private cwd: string, private candidates: () => Iterable<string>, private env: () => NodeJS.ProcessEnv,
    private firstRun: CopilotFirstRun, private args: string[] = [], private limits: SdkLimits = {},
    private log?: ProviderDaemonLog, private busy?: () => boolean, private provider: "copilot" | "ollama" = "copilot") { super(); }
  get startMs() { return this.limits.startMs ?? 180_000; }
  private call<T>(request: Promise<T>) { return deadline(request, this.limits.controlMs ?? 45_000); }
  async connect() {
    await this.stopping;
    if (this.closed) throw new Error("The Assistant Host is closing.");
    return this.ready ??= this.firstRun.share(() => this.start()).catch(error => { this.ready = undefined; throw error; });
  }
  private async start() {
    if ((await this.firstRun.version())?.problem === "slow") throw firstRunTimedOut();
    const tried = new Set<string>();
    for (;;) {
      const file = findExecutable("copilot", this.candidates());
      if (!file || tried.has(file)) throw Object.assign(new Error([...this.candidates()].length ? CLI_BROKEN : "Copilot CLI is unavailable on the Host."), { unavailable: "cli-missing" });
      if (this.closed) throw new Error("The Assistant Host is closing.");
      const state = launch(), log = processLog(this.log, this.provider, "main");
      state.bin = file; state.stage = "initialize";
      const client = this.client = new CopilotClient({ mode: "coding-agent", github: this.provider === "ollama" ? { useLoggedInUser: false } : undefined, runtime: runtime(file, this.cwd, this.env(), this.args) });
      let exited = false, started = false;
      // The stdio patch reports ownership before the first handshake, including a wedged launch.
      Object.assign(client, { onSpawn: (child: ChildProcessWithoutNullStreams) => {
        state.child = this.child = child;
        const lost = () => {
          exited = true;
          if (started && this.client === client) {
            log.exited(child, !!this.busy?.());
            void this.restart().catch(() => {});
          }
        };
        child.once("exit", lost).once("error", lost);
        child.stdout.once("end", lost);
        child.stdin.once("error", lost);
      } });
      try {
        await deadline(client.start(), this.firstRun.limit() ?? this.startMs);
        if (exited || this.client !== client) throw new Error("Copilot CLI disconnected.");
        log.started(state);
        started = true;
        return client;
      } catch (error) {
        log.failed(state, error);
        const ended = exited;
        if (this.client === client) await this.dispose();
        if ((error as { timedOut?: boolean }).timedOut && this.firstRun.limit() !== undefined) throw firstRunTimedOut();
        if (!ended || this.closed || (await installedCli([file], { timeoutMs: this.startMs })).problem !== "broken") throw error;
        tried.add(file);
      }
    }
  }
  private async dispose() {
    const client = this.client, child = this.child;
    this.client = this.child = undefined;
    this.account = this.usage = undefined;
    for (const binding of this.sessions.values()) {
      binding.compactEvent = undefined;
      binding.turn?.fail(new Error("Copilot CLI disconnected."));
    }
    this.sessions.clear();
    try { await stopAgentProcess(child); } finally { await client?.forceStop(); }
  }
  restart() {
    if (!this.stopping) {
      this.ready = undefined;
      this.stopping = this.dispose().finally(() => { this.stopping = undefined; });
      this.emit("disconnected", "Copilot CLI disconnected.");
    }
    return this.stopping;
  }
  async close() { this.closed = true; await this.restart(); }
  async authenticated() {
    if (this.provider === "ollama") throw new Error("Ollama has no GitHub account.");
    const client = await this.connect();
    const account = await this.call(client.getAuthStatus());
    if (this.client !== client) throw new Error("Copilot CLI disconnected.");
    const identity = account.isAuthenticated ? JSON.stringify([account.host, account.authType, account.login]) : undefined;
    if (this.account !== identity) { this.account = identity; this.usage = undefined; }
    if (account.isAuthenticated === false) throw signIn();
    if (!account.isAuthenticated) throw new Error("Could not confirm Copilot CLI login.");
    return client;
  }
  invalidateUsage() { this.usage = undefined; }
  /** Optional, experimental RPC. Only the already signed-in CLI may serve it. */
  async accountUsage(remembered?: UsageRead): Promise<AssistantAccountUsage> {
    const unavailable = (): AssistantAccountUsage => ({ provider: "copilot", checkedAt: Date.now(), rateLimitsError: "Unavailable" });
    const client = this.client;
    if (!client || !this.account) return unavailable();
    if (!this.usage || this.usage.value && !usageStands(this.usage.value, remembered)) {
      const read = async (): Promise<AssistantAccountUsage> => {
        try {
          const { quotaSnapshots } = await deadline(client.rpc.account.getQuota({}), this.limits.controlMs ?? 5_000);
          if (!quotaSnapshots || typeof quotaSnapshots !== "object" || Array.isArray(quotaSnapshots)) return unavailable();
          const checkedAt = Date.now(), copilotLimits: NonNullable<AssistantAccountUsage["copilotLimits"]> = [];
          for (const kind of ["premium_interactions", "chat"] as const) {
            const q = quotaSnapshots[kind];
            if (!q || q.entitlementRequests === 0) continue;
            const unlimited = q.isUnlimitedEntitlement === true || q.entitlementRequests === -1;
            if (!unlimited && (!Number.isFinite(q.remainingPercentage) || q.remainingPercentage < 0 || q.remainingPercentage > 100)) continue;
            const reset = typeof q.resetDate === "string" ? Date.parse(q.resetDate) : NaN;
            copilotLimits.push({ kind, remaining: unlimited ? "unlimited" : q.remainingPercentage,
              ...(reset > checkedAt ? { resetsAt: reset / 1000 } : {}) });
          }
          return { provider: "copilot", checkedAt, copilotLimits };
        } catch { return unavailable(); }
      };
      const next: NonNullable<typeof this.usage> = this.usage = { read: read().then(value => next.value = value) };
    }
    const entry = this.usage, value = await entry.read;
    // Another account, a new connection or a finished response ended this read: it is made again.
    return this.usage === entry ? value : this.accountUsage(remembered);
  }
  async models(): Promise<AiModels> {
    const client = await this.authenticated();
    const { models } = await this.call(client.rpc.models.list({}));
    const catalog: AiModels = { provider: "copilot", updatedAt: Date.now(), copilot: sdkOptions(), models: [] };
    for (const model of models) {
      if (catalog.models.some(row => row.id === model.id)) continue;
      const efforts = model.supportedReasoningEfforts ?? [];
      catalog.models.push({ id: model.id, model: model.id, displayName: model.name, description: "",
        defaultReasoningEffort: model.defaultReasoningEffort ?? efforts[0] ?? "medium",
        supportedReasoningEfforts: efforts.map(reasoningEffort => ({ reasoningEffort, description: "" })) });
    }
    if (!catalog.models.some(row => row.id === "auto")) catalog.models.unshift({ id: "auto", model: "auto", displayName: "Auto", description: "", defaultReasoningEffort: "medium", supportedReasoningEfforts: [] });
    if (!catalog.models.some(row => row.supportedReasoningEfforts.length)) catalog.copilot!.reasoningEfforts = [];
    return catalog;
  }
  /** A persisted read never loads the old session or runs its pending tools. */
  async history(sessionId: string) {
    const client = await this.connect();
    const events: SessionEvent[] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await this.call(client.rpc.sessions.readPersistedEvents({ sessionId, cursor, binaryReferences: "keep" }));
      if (page.cursorStatus !== "ok") throw new Error("Copilot history expired.");
      events.push(...page.events);
      if (!page.hasMore) return events;
      cursor = page.cursor;
    }
  }
  /** The provider connection and model catalog are session options. Effort alone can switch in place. */
  needsReopen(id: string, local: OllamaSession) {
    const previous = this.sessions.get(id)?.ollama;
    if (!previous) throw new Error("Copilot CLI disconnected.");
    return !sameOllama(previous, local) || !!previous?.effort !== !!local.effort;
  }
  async open(previous: string | undefined, servers: ReturnType<AssistantMcp["servers"]>, hooks: Pick<Hooks, "permission" | "question">, model?: string | OllamaSession) {
    const local = typeof model === "object" ? model : undefined;
    if ((this.provider === "ollama") !== !!local) throw new Error("Invalid Copilot model.");
    const selection = local && inference(local);
    const client = local ? await this.connect() : await this.authenticated();
    const changing = local && previous ? this.sessions.get(previous) : undefined;
    if (changing) {
      if (changing.turn) throw new Error("Wait for the assistant response to finish.");
      this.sessions.delete(changing.session.sessionId);
      await this.call(changing.session.disconnect());
      if (this.client !== client) throw new Error("Copilot CLI disconnected.");
    }

    // Only the assistant's own skills. enableConfigDiscovery would also load the user's personal ones.
    const options = { ...selection, workingDirectory: this.cwd, skills: { directories: [path.join(this.cwd, ".agents", "skills")] }, permissions: { mode: "manual" as const,
      onRequest: ((request, invocation) => binding?.turn ? hooks.permission(request, invocation) : { kind: "user-not-available" }) satisfies PermissionHandler },
      interaction: { onUserInputRequest: ((request, invocation) => {
        if (!binding?.turn) throw new Error("Question expired.");
        return hooks.question(request, invocation);
      }) satisfies UserInputHandler },
      events: { streaming: true, onEvent: (event: SessionEvent) => {
        const turn = binding?.turn;
        if (!turn) {
          if (event.type === "session.compaction_start" || event.type === "session.compaction_complete" || event.type === "session.usage_info") binding?.compactEvent?.(event);
          if (event.type === "user.message" && event.data.clientTurnId && binding?.cancelled.delete(event.data.clientTurnId)) {
            void binding.session.abort().catch(() => {});
          }
          return;
        }
        try { turn.event(event); } catch (error) { turn.fail(error); }
      } },
      mcp: { servers: Object.fromEntries(servers.map(({ name, url, headers }) => [name, { type: "http" as const, url,
        headers: Object.fromEntries(headers.map(h => [h.name, h.value])), tools: ["*"], deferTools: "never" as const }])) } };
    let binding: Binding | undefined;
    const create = () => client.createSession({ ...options, sessionId: randomUUID(), model: typeof model === "string" ? model : selection?.model });
    let request = previous && !this.abandoned.has(previous) ? client.resumeSession(previous, { ...options, continuePendingWork: false }) : create();
    let session: CopilotSession;
    try {
      try { session = await this.call(request); }
      catch (error) {
        if (changing || !previous || !missing(error)) throw error;
        request = create();
        session = await this.call(request);
      }
    } catch (error) {
      if ((error as { timedOut?: boolean }).timedOut) {
        void request.then(s => s.disconnect()).catch(() => {});
      }
      throw error;
    }
    try {
      const restored = previous === session.sessionId;
      const events = restored && !changing ? await this.call(session.getEvents()) : [];
      const current = await this.call(session.rpc.model.getCurrent());
      if (selection && current.modelId !== selection.model) throw new Error("Copilot could not apply the model.");
      const mode = await this.call(session.rpc.mode.get());
      if (this.client !== client) throw new Error("Copilot CLI disconnected.");
      binding = { session, ollama: local, first: true, cancelled: changing?.cancelled ?? new Set() };
      this.sessions.set(session.sessionId, binding);
      return { id: session.sessionId, events, model: local?.model ?? current.modelId, effort: local?.effort ?? current.reasoningEffort, copilot: sdkOptions(mode, this.provider) };
    } catch (error) { void session.disconnect().catch(() => {}); throw error; }
  }
  async configure(id: string, model: string, effort: string | undefined, mode: string) {
    const binding = this.sessions.get(id);
    if (!binding) throw new Error("Copilot CLI disconnected.");
    const { session } = binding;
    const permission = await this.call(session.rpc.permissions.setMode({ mode: "manual" }));
    if (permission.mode !== "manual") throw new Error("Copilot did not confirm manual permission checks.");
    const applied = await this.call(session.rpc.mode.set({ mode: mode === "plan" ? "plan" : "interactive" }));
    if (!applied.modeApplied) throw new Error("Copilot could not apply the session mode.");
    // Omitting effort on resume preserves the old override. Explicit null restores the model default.
    const selected = binding.ollama
      ? await this.call(session.rpc.model.switchTo({ modelId: "ollama/" + model, reasoningEffort: effort || null }))
      : await this.call(session.switchModel(model, { reasoningEffort: effort }));
    if (binding.ollama && (selected.modelId !== "ollama/" + model || selected.modelState?.reasoningEffort !== (effort || undefined))) {
      throw new Error("Copilot could not apply the model.");
    }
    if (selected.deferred || (selected.status !== "applied" && selected.status !== "unchanged")) throw new Error("Copilot could not apply the model.");
  }
  release(id: string, abandon = false) {
    const binding = this.sessions.get(id);
    if (!binding) return;
    if (abandon) this.abandoned.add(id);
    binding.turn = undefined;
    binding.compactEvent = undefined;
    this.sessions.delete(id);
    void binding.session.disconnect().catch(() => {});
  }
  async compact(id: string, event: Hooks["event"]) {
    const binding = this.sessions.get(id);
    if (!binding) throw new Error("Copilot CLI disconnected.");
    binding.compactEvent = event;
    try {
      return await deadline(binding.session.rpc.history.compact(), this.limits.silenceMs ?? 15 * 60_000);
    } finally { binding.compactEvent = undefined; }
  }
  async abortCompaction(id: string) {
    const binding = this.sessions.get(id);
    if (!binding) throw new Error("Copilot CLI disconnected.");
    return this.call(binding.session.rpc.history.abortManualCompaction());
  }
  stop(id: string) { this.sessions.get(id)?.turn?.stop(); }
  steer(id: string, message: MessageOptions, dispatch: (read: Promise<boolean>) => void) {
    const turn = this.sessions.get(id)?.turn;
    if (!turn) throw new Error("Copilot CLI disconnected.");
    return turn.steer(message, dispatch);
  }
  async send(id: string, message: MessageOptions, hooks: Pick<Hooks, "event" | "waiting">) {
    const binding = this.sessions.get(id);
    if (!binding) throw new Error("Copilot CLI disconnected.");
    const timeout = binding.first ? this.startMs : this.limits.controlMs ?? 45_000;
    binding.first = false;
    // Background compaction can finish after session.idle has settled the send.
    binding.compactEvent = hooks.event;
    const turn = binding.turn = runTurn(binding, message, hooks, timeout, this.limits);
    try { return await turn.result; }
    catch (error) { if (turn.uncertain || missing(error)) this.release(id, true); throw error; }
    finally { binding.turn = undefined; this.invalidateUsage(); }
  }
  has(id: string) { return this.sessions.has(id); }
}


/** send acknowledges receipt. Only session.idle also accounts for background commands. */
function runTurn({ session, cancelled }: Binding, message: MessageOptions, hooks: Pick<Hooks, "event" | "waiting">, sendMs: number, limits: SdkLimits) {
  type Status = "completed" | "interrupted";
  let resolve!: (status: Status) => void, reject!: (error: unknown) => void;
  const completion = new Promise<Status>((ok, fail) => { resolve = ok; reject = fail; });
  let received = false, finished = false, uncertain = false;
  let stopTimer: NodeJS.Timeout | undefined, silence: NodeJS.Timeout | undefined, grace: NodeJS.Timeout | undefined;
  let failure: Error | undefined;
  const tools = new Set<string>();
  // One session.idle can precede a steer that the CLI will run as its next prompt.
  const unread = new Map<string, (read: boolean) => void>();
  let idle = false, ignoring: "idle" | "queued" | undefined;
  function discard(id: string) {
    const settle = unread.get(id);
    if (!settle) return;
    unread.delete(id);
    cancelled.add(id);
    settle(false);
  }
  async function steer(input: MessageOptions, dispatch: (read: Promise<boolean>) => void) {
    if (finished || stopTimer) throw new Error("Wait for the assistant response to finish.");
    const clientTurnId = randomUUID();
    const read = new Promise<boolean>(settle => unread.set(clientTurnId, settle));
    try {
      dispatch(read);
      const sent = session.send({ ...input, mode: "immediate", clientTurnId });
      await deadline(Promise.race([sent, read.then(received => {
        if (!received) throw new Error("Copilot did not confirm receipt of the message.");
      })]), limits.controlMs ?? 45_000);
      watch();
    } catch (error) {
      discard(clientTurnId);
      if (idle && !unread.size && !stopTimer) resolve("completed");
      throw error;
    }
  }
  const stopMs = limits.stopMs ?? 5_000;
  const tasks = async () => (await session.rpc.tasks.list()).tasks.filter(t => t.status === "running" || t.status === "idle");
  function cancel() {
    void session.abort().catch(() => {});
    void tasks().then(list => finished ? undefined : Promise.allSettled(list.map(({ id }) => session.rpc.tasks.cancel({ id })))).catch(() => {});
  }
  function stop() {
    if (stopTimer || finished) return;
    for (const id of unread.keys()) discard(id);
    stopTimer = setTimeout(() => {
      uncertain = true;
      reject(new Error("Copilot did not confirm the stop. Check whether commands are still running."));
    }, stopMs);
    cancel();
  }
  function watch() {
    clearTimeout(silence);
    if (finished || stopTimer) return;
    const timer = silence = setTimeout(async () => {
      if (tools.size || hooks.waiting()) return watch();
      const pending = await deadline(tasks(), limits.controlMs ?? 45_000).catch(() => undefined);
      if (silence !== timer || finished) return;
      if (!pending || pending.length || tools.size || hooks.waiting()) return watch();
      stop();
    }, limits.silenceMs ?? 15 * 60_000);
  }
  function event(e: SessionEvent) {
    if (finished) return;
    if (!e.agentId && e.type === "user.message") {
      const { clientTurnId: id, delivery } = e.data;
      if (id && cancelled.delete(id)) {
        if (!received || stopTimer) void session.abort().catch(() => {});
        // A separate late run owns its output. A queued run can share the final idle.
        if (delivery === "idle" || delivery === "queued") ignoring = delivery;
        return;
      }
      if (id && unread.has(id)) {
        unread.get(id)!(true);
        unread.delete(id);
        idle = false;
      } else if (id === message.clientTurnId) {
        if (!received && stopTimer) cancel();
        received = true;
        clearTimeout(sendTimer);
      } else return;
      ignoring = undefined;
    }
    if (ignoring) {
      if (e.type !== "session.idle") return;
      const separate = ignoring === "idle";
      ignoring = undefined;
      if (separate && !stopTimer) return;
    }
    if (e.type === "tool.execution_start") tools.add(e.data.toolCallId);
    if (e.type === "tool.execution_complete") tools.delete(e.data.toolCallId);
    if (e.agentId) return;
    if (e.type === "session.warning" && e.data.warningType === "policy_blocked") return reject(new Error(e.data.message));
    if (e.type === "session.error" && !stopTimer) {
      failure = e.data.errorCode === "no_account" ? signIn() : new Error(e.data.message);
      clearTimeout(grace);
      grace = setTimeout(() => reject(failure), limits.graceMs ?? 5_000);
      return;
    }
    if (e.type === "session.idle") {
      // On resume the CLI can discard the accepted prompt without echoing user.message.
      if (!received && stopTimer && e.data.aborted) {
        if (message.clientTurnId) cancelled.add(message.clientTurnId);
        return resolve("interrupted");
      }
      if (!received && !failure) return;
      if (unread.size && !stopTimer && !failure) { idle = true; return; }
      if (failure && !stopTimer) reject(failure);
      else resolve(stopTimer || e.data.aborted ? "interrupted" : "completed");
      return;
    }
    if (!received) return;
    if (/^(assistant\.(message|reasoning|turn_start)|tool\.execution_start)/.test(e.type)) {
      clearTimeout(grace); failure = undefined;
    }
    hooks.event(e);
    watch();
  }
  const sendTimer = setTimeout(() => {
    uncertain = true;
    cancel();
    reject(new Error("Copilot did not confirm receipt of the message."));
  }, sendMs);
  void session.send(message).then(watch, error => {
    if (stopTimer && !received) resolve("interrupted");
    else reject(error);
  }).finally(() => clearTimeout(sendTimer));
  const result = completion.finally(() => {
    finished = true;
    for (const id of unread.keys()) discard(id);
    clearTimeout(sendTimer); clearTimeout(stopTimer); clearTimeout(silence); clearTimeout(grace);
  });
  return { steer, stop, result, event, fail: reject, get uncertain() { return uncertain; } };
}

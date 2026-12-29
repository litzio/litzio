import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { CopilotClient, RuntimeConnection, type CopilotSession, type MessageOptions, type SessionEvent,
  type UserInputRequest, type UserInputResponse } from "@microsoft/copilot-sdk";
import type { RequestPermissionRequest, RequestPermissionResponse } from "@agentclientprotocol/sdk";
import type { AiModels, AiCopilotOptions, AssistantConversation, AssistantExecutionSettings } from "../shared/assistant.ts";
import type { AssistantMcp } from "./assistant-mcp.ts";
import type { CopilotFirstRun } from "./copilot-first-run.ts";
import { stopAgentProcess } from "./codex-app-server.ts";
import { CLI_BROKEN, findExecutable, installedCli } from "./provider-executable.ts";
import { permissionRequest, projection, resumesWork, type Show } from "./copilot-sdk-events.ts";

export const START_MS = 180_000;
type Limits = { firstSendMs?: number; controlMs?: number; interruptMs?: number; silenceMs?: number };
type Hooks = {
  candidates(): Iterable<string>; env(): NodeJS.ProcessEnv; args?: string[]; firstRun: CopilotFirstRun;
  log(line: string): void; disconnected(): void;
};
type Servers = ReturnType<AssistantMcp["servers"]>;
type Binding = { session: CopilotSession; sent?: boolean; turn?: Run };
type Run = {
  id: string; consumed: boolean; stopping: boolean; waiting: number;
  finish(reason: "end_turn" | "cancelled", error?: Error): void;
  touch(): void; cancel(): void;
};
const disconnected = () => new Error("Copilot disconnected. Check any changes before sending another message.");
const incompatible = "Incompatible Copilot CLI. Use CLI 1.0.129 with SDK 2.0.16 or start the ACP trial.";
const missing = (error: unknown) => /session (?:not found|does not exist|is missing|was deleted|.* no longer exists)|no (?:such |stored )?session|could not find session/i.test(String(error));

export function sdkLaunch(file: string, inherited: NodeJS.ProcessEnv) {
  // Preserve token-based login just like ACP. Always route the local MCP endpoint directly.
  const env = Object.fromEntries(Object.entries(inherited).filter(([key]) =>
    !/^(COPILOT_(PROVIDER_.*|MODEL|ASSISTED_APPROVAL)|ELECTRON_RUN_AS_NODE|NO_PROXY)$/i.test(key)));
  const bypass = [...Object.entries(inherited).filter(([key]) => /^no_proxy$/i.test(key)).map(([, value]) => value),
    "localhost", "127.0.0.1", "::1", "[::1]"].filter(Boolean).join(",");
  env.NO_PROXY = env.no_proxy = bypass;
  const args: string[] = [];
  if (process.platform === "win32" && !/\.exe$/i.test(file)) {
    const base = path.dirname(file), pkg = path.join(base, "node_modules", "@github", "copilot");
    const native = ["node_modules/@github", ".."].map(folder =>
      path.join(pkg, folder, "copilot-win32-" + process.arch, "copilot.exe")).find(value => existsSync(value));
    if (native) file = native;
    else if (existsSync(path.join(pkg, "npm-loader.js"))) {
      args.push(path.join(pkg, "npm-loader.js"));
      file = existsSync(path.join(base, "node.exe")) ? path.join(base, "node.exe") : findExecutable("node") ?? "";
      if (!file) throw new Error("The npm Copilot launcher requires Node.js on PATH.");
    } else if (/\.(cmd|bat)$/i.test(file)) {
      env.LITZIO_COPILOT_WRAPPER = '"' + file + '"';
      file = process.env.ComSpec ?? path.join(process.env.SystemRoot!, "System32", "cmd.exe");
      args.push("/d", "/v:off", "/c", "%LITZIO_COPILOT_WRAPPER%");
    } else throw new Error("No executable Copilot CLI. Install the Windows CLI or its npm launcher.");
  }
  return { path: file, env, args };
}

export const sdkOptions = (currentMode = "agent", hasEfforts = true): AiCopilotOptions => ({
  reasoningEffortSource: "config", currentMode, ...(!hasEfforts && { reasoningEfforts: [] }),
  modes: [{ id: "agent", name: "Agent", description: "" }, { id: "plan", name: "Plan", description: "" }],
});

/** One stdio child per daemon. Only transport loss invalidates all sessions. */
export class CopilotSdk {
  private client?: CopilotClient;
  private child?: ChildProcessWithoutNullStreams;
  private ready?: Promise<CopilotClient>;
  private closing = false;
  private cleanup = new Set<Promise<void>>();
  private bindings = new Map<string, Binding>();
  // A timed-out operation may still mutate its provider session. Never attach a later turn to it.
  private retired = new Set<string>();
  permission?: (request: RequestPermissionRequest) => RequestPermissionResponse | Promise<RequestPermissionResponse>;
  question?: (id: string, turnId: string, input: UserInputRequest) => Promise<UserInputResponse>;
  constructor(private cwd: string, private hooks: Hooks, private limits: Limits = {}) {}

  private async call<T>(stage: string, request: Promise<T>, ms = this.limits.controlMs ?? 45_000) {
    const started = performance.now();
    let timer: NodeJS.Timeout | undefined, result = "ok";
    try {
      return await Promise.race([request, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error("Copilot SDK " + stage + " timed out."), { timedOut: true })), ms);
        // An abandoned send must not keep a stopped daemon alive for the rest of its deadline.
        timer.unref();
      })]);
    } catch (error) {
      const code = (error as { code?: number }).code;
      result = (error as { timedOut?: boolean }).timedOut ? "timeout" : missing(error) ? "session-missing"
        : /protocol version mismatch/i.test(String(error)) || code === -32601 ? "incompatible"
        : /auth_required|not authenticated|sign in|login required/i.test(String(error)) ? "signed-out"
        : typeof code === "number" ? "rpc-" + code : "failed";
      if (result === "incompatible") throw new Error(incompatible);
      if (result === "signed-out") throw Object.assign(new Error("Sign in to GitHub Copilot."), { providerCode: -32000 });
      if (stage === "start" && result !== "timeout") throw new Error("Copilot SDK could not start. Check the CLI installation and version (1.0.129).");
      throw error;
    } finally {
      clearTimeout(timer);
      this.hooks.log(`assistant sdk stage=${stage} result=${result} elapsedMs=${Math.round(performance.now() - started)}`);
    }
  }

  private connect() {
    if (this.closing) throw disconnected();
    if (!this.ready) {
      const ready = this.launch().catch(async error => {
        if (this.ready === ready) await this.restart();
        throw error;
      });
      this.ready = ready;
    }
    return this.ready;
  }
  private async launch() {
    const first = await this.call("version", this.hooks.firstRun.version(), START_MS + 1000);
    if (first?.problem === "slow") throw Object.assign(new Error("Copilot CLI startup timed out."), { timedOut: true, firstRunTimedOut: true });
    const tried = new Set<string>();
    for (;;) {
      const file = findExecutable("copilot", this.hooks.candidates());
      if (!file || tried.has(file)) throw new Error([...this.hooks.candidates()].length ? CLI_BROKEN : "Copilot CLI is unavailable on the Host.");
      tried.add(file);
      if (this.closing) throw disconnected();
      const launch = sdkLaunch(file, this.hooks.env());
      const client = this.client = new CopilotClient({ mode: "coding-agent", runtime: RuntimeConnection.forSpawnedStdio({
        ...launch, args: [...launch.args, ...this.hooks.args ?? [], "--no-auto-update"], workingDirectory: this.cwd,
      }) });
      let initialized = false;
      // The pinned ESM patch reports the actual ChildProcess before the SDK handshake.
      Object.assign(client, { observeStdioChild: (child: ChildProcessWithoutNullStreams) => {
        this.child = child;
        const loss = () => {
          if (!initialized || client !== this.client) return;
          this.hooks.log(`assistant sdk stage=transport result=lost exitCode=${child.exitCode ?? "unknown"}`);
          void this.restart().catch(() => this.hooks.log("assistant sdk stage=cleanup result=failed"));
        };
        child.once("exit", loss); child.stdout.once("end", loss); child.once("error", loss); child.stdin.once("error", loss);
      } });
      try {
        await this.call("start", client.start(), START_MS);
        if (this.client !== client || !this.child?.pid || this.child.exitCode !== null || this.child.stdout.readableEnded) throw disconnected();
        initialized = true;
        this.hooks.firstRun.answered();
        return client;
      } catch (error) {
        if (this.closing || this.client !== client || this.child?.pid && this.child.exitCode === null ||
          (await installedCli([file], { timeoutMs: START_MS })).problem !== "broken") throw error;
        await client.forceStop();
      }
    }
  }
  private hasEfforts = true;
  async models(): Promise<AiModels> {
    const client = await this.connect();
    const auth = await this.call("auth", client.getAuthStatus(), START_MS);
    if (!auth.isAuthenticated) throw Object.assign(new Error("Sign in to GitHub Copilot."), { providerCode: -32000 });
    const { models } = await this.call("models", client.rpc.models.list({}), START_MS);
    const listed = models.filter((model, index) => models.findIndex(item => item.id === model.id) === index).map(model => ({
      id: model.id, model: model.id, displayName: model.name, description: "",
      defaultReasoningEffort: model.defaultReasoningEffort ?? model.supportedReasoningEfforts?.[0] ?? "medium",
      supportedReasoningEfforts: (model.supportedReasoningEfforts ?? []).map(reasoningEffort => ({ reasoningEffort, description: "" })),
    }));
    if (!listed.some(model => model.id === "auto")) listed.unshift({ id: "auto", model: "auto", displayName: "Auto", description: "", defaultReasoningEffort: "medium", supportedReasoningEfforts: [] });
    this.hasEfforts = listed.some(model => model.supportedReasoningEfforts.length > 0);
    return { provider: "copilot", updatedAt: Date.now(), copilot: sdkOptions("agent", this.hasEfforts), models: listed };
  }

  has(id: string) { return this.bindings.has(id); }
  async open(id: string, previous: string | undefined, servers: Servers, selection?: AssistantExecutionSettings) {
    const client = await this.connect();
    const active = () => this.bindings.get(id) === binding ? binding?.turn : undefined;
    let binding: Binding | undefined;
    // Durable messages are replayed exactly once via getEvents. Context usage is ephemeral.
    let initialUsage: SessionEvent | undefined;
    const options = {
      workingDirectory: this.cwd, events: { streaming: true, includeSubAgentStreamingEvents: false,
        onEvent: event => { if (!binding && event.type === "session.usage_info" && !event.agentId) initialUsage = event; } },
      mcp: { servers: Object.fromEntries(servers.map(server => [server.name, { type: "http", url: server.url, tools: ["*"],
        headers: Object.fromEntries(server.headers.map(({ name, value }) => [name, value])) }])) },
      permissions: { mode: "manual", onRequest: async request => {
        const turn = active();
        if (!turn?.consumed || turn.stopping) return { kind: "reject" };
        turn.waiting++; turn.touch();
        try {
          const response = await this.permission?.(permissionRequest(id, request));
          if (!response || active() !== turn || turn.stopping) return { kind: "reject" };
          return response.outcome.outcome === "selected" ? { kind: "approve-once" }
            : { kind: "reject", feedback: "The user declined this action." };
        } finally { turn.waiting--; turn.touch(); }
      } },
      interaction: { onUserInputRequest: async request => {
        const turn = active();
        if (!turn?.consumed || turn.stopping || !this.question) throw disconnected();
        turn.waiting++; turn.touch();
        try { return await this.question(id, turn.id, request); }
        finally { turn.waiting--; turn.touch(); }
      } },
    } satisfies Parameters<CopilotClient["createSession"]>[0];
    let session: CopilotSession | undefined;
    if (previous && !this.retired.has(previous)) {
      try { session = await this.call("resume", client.resumeSession(previous, { ...options, continuePendingWork: false })); }
      catch (error) {
        if ((error as { timedOut?: boolean }).timedOut) this.retired.add(previous);
        if (!missing(error)) throw error;
      }
    }
    const reset = !!previous && !session;
    if (!session) {
      if (this.client !== client) throw disconnected();
      session = await this.call("create", client.createSession({ ...options, sessionId: previous ? randomUUID() : id,
        model: selection?.model, inference: { reasoningEffort: selection?.reasoningEffort || undefined } }));
    }
    if (this.client !== client) throw disconnected();
    binding = { session };
    this.bindings.set(id, binding);
    try {
      const events = previous && !reset ? await this.call("history", session.getEvents()) : [];
      if (initialUsage) events.push(initialUsage);
      const current = await this.call("model", session.rpc.model.getCurrent());
      const mode = await this.call("mode", session.rpc.mode.get());
      if (this.bindings.get(id) !== binding) throw disconnected();
      return { sessionId: session.sessionId, reset, events, current, options: sdkOptions(mode === "plan" ? "plan" : "agent", this.hasEfforts) };
    } catch (error) { this.drop(id, binding, true); throw error; }
  }

  async configure(id: string, selection: AssistantExecutionSettings, mode: string) {
    const binding = this.bindings.get(id);
    if (!binding) throw disconnected();
    const { session } = binding;
    try {
      const permission = await this.call("permission", session.rpc.permissions.setMode({ mode: "manual" }));
      if (permission.mode !== "manual") throw new Error("Copilot did not confirm manual permission checks.");
      const result = await this.call("mode", session.rpc.mode.set({ mode: mode === "plan" ? "plan" : "interactive" }));
      if (result.modeApplied === false) throw new Error("Copilot did not apply the selected mode.");
      await this.call("model", session.setModel(selection.model, { reasoningEffort: selection.reasoningEffort || undefined }));
      if (this.bindings.get(id) !== binding) throw disconnected();
    } catch (error) { this.drop(id, binding, !!(error as { timedOut?: boolean }).timedOut); throw error; }
  }

  private drop(id: string, binding: Binding, retire: boolean) {
    if (this.bindings.get(id) !== binding) return;
    this.bindings.delete(id);
    if (retire) this.retired.add(binding.session.sessionId);
    void this.call("detach", binding.session.disconnect()).catch(() => {});
  }
  prompt(conversation: AssistantConversation, turnId: string, prompt: string, images: MessageOptions["attachments"], show: Show) {
    const id = conversation.id, binding = this.bindings.get(id);
    if (!binding || binding.turn) return Promise.reject(disconnected());
    const { session } = binding;
    return new Promise<{ stopReason: string }>((resolve, reject) => {
      const project = projection(conversation, show);
      const tools = new Set<string>();
      let activity = 0;
      const quiet = async (revision: number) => {
        if (turn.waiting || tools.size) return turn.touch();
        // Like ACP prompt completion, keep this turn's scope through background work.
        // An attached shell can be quiet even after assistant.idle and tool.execution_complete.
        const tasks = await this.call("tasks", session.rpc.tasks.list()).catch(() => undefined);
        if (binding.turn !== turn || revision !== activity || turn.stopping) return;
        if (!Array.isArray(tasks?.tasks) || tasks.tasks.some(task => task.status === "running" || task.status === "idle")) return turn.touch();
        this.hooks.log("assistant sdk stage=idle result=timeout");
        void this.call("abort", session.abort()).catch(() => {});
        turn.finish("cancelled", new Error("Copilot stopped reporting progress. Check changes before continuing."));
      };
      let timer: NodeJS.Timeout | undefined, stop: NodeJS.Timeout | undefined;
      let failure: Error | undefined, settle: NodeJS.Timeout | undefined;
      let messageId: string | undefined;
      const early: SessionEvent[] = [];
      const limit = this.limits.interruptMs ?? 5_000;
      let pendingStops = 0, stopped = false;
      const cancelTasks = async () => {
        const { tasks } = await this.call("stop-list", session.rpc.tasks.list(), limit);
        if (binding.turn !== turn || this.bindings.get(id) !== binding) return;
        await Promise.allSettled(tasks.filter(task => task.status === "running" || task.status === "idle").map(async task => {
          const result = await this.call("stop-task", session.rpc.tasks.cancel({ id: task.id }), limit);
          if (!result.cancelled) this.hooks.log("assistant sdk stage=stop-task result=not-confirmed");
        }));
      };
      const abort = () => {
        pendingStops++;
        void cancelTasks().catch(() => {}).finally(() => {
          pendingStops--;
          if (!pendingStops && stopped) turn.finish("cancelled");
        });
        // A pre-consumption abort may be ignored or rejected. The original stop deadline still applies.
        void this.call("abort", session.abort(), limit).catch(() => {});
      };
      const turn: Run = {
        cancel: () => cancel(), id: turnId, consumed: false, stopping: false, waiting: 0,
        touch: () => {
          if (binding.turn !== turn || turn.stopping) return;
          clearTimeout(timer);
          const revision = ++activity;
          if (!tools.size && !turn.waiting) timer = setTimeout(() => void quiet(revision), this.limits.silenceMs ?? 15 * 60_000);
        },
        finish: (reason, error) => {
          if (binding.turn !== turn) return;
          binding.turn = undefined;
          clearTimeout(timer); clearTimeout(stop); clearTimeout(settle); unsubscribe();
          if (error) this.drop(id, binding, turn.stopping || !!(error as { timedOut?: boolean }).timedOut || reason === "cancelled");
          if (error && !turn.stopping) reject(error); else resolve({ stopReason: turn.stopping ? "cancelled" : reason });
        },
      };
      binding.turn = turn;
      const receive = (event: SessionEvent) => {
        if (binding.turn !== turn) return;
        if (turn.consumed && (event.type === "tool.execution_start" || event.type === "tool.execution_complete")) {
          const key = (event.agentId ?? "") + "/" + event.data.toolCallId;
          if (event.type === "tool.execution_start") tools.add(key); else tools.delete(key);
          turn.touch();
        }
        if (event.agentId) return;
        if (event.type === "user.message") {
          if (!turn.consumed && event.data.clientTurnId === turnId) {
            turn.consumed = true;
            if (turn.stopping) abort(); else turn.touch();
          }
          return;
        }
        if (event.type === "session.warning" || event.type === "session.error") {
          const origin = event.data.originatingMessageId;
          if (origin && messageId === undefined) { early.push(event); return; }
          if (origin && origin !== messageId) return;
        }
        if (event.type === "session.warning" && event.data.warningType === "policy_blocked") {
          this.hooks.log("assistant sdk stage=response result=policy-blocked");
          turn.finish("end_turn", new Error(event.data.message)); return;
        }
        if (event.type === "session.error") {
          const kind = ["rate_limit", "authentication", "network", "quota_exceeded"].includes(event.data.errorType) ? event.data.errorType : "other";
          this.hooks.log(`assistant sdk stage=response result=error kind=${kind} status=${Number(event.data.statusCode) || "unknown"}`);
          clearTimeout(settle);
          failure = new Error(event.data.message);
          settle = setTimeout(() => turn.finish("end_turn", failure), 5_000);
          return;
        }
        if (failure && resumesWork(event)) {
          clearTimeout(settle);
          failure = undefined;
        }
        if (failure && (event.type === "session.idle" || event.type === "assistant.idle")) {
          turn.finish("end_turn", failure); return;
        }
        if (!turn.consumed) return;
        if (event.type === "assistant.idle") this.hooks.log("assistant sdk stage=main-idle result=waiting-for-session");
        if (event.type === "session.idle") {
          if (turn.stopping && pendingStops) stopped = true;
          else turn.finish(event.data.aborted ? "cancelled" : "end_turn");
          return;
        }
        if (!turn.stopping) { turn.touch(); project(event); }
      };
      const unsubscribe = session.on(event => {
        if (early.length) early.push(event); else receive(event);
      });
      turn.touch();
      // CLI may initialize every configured MCP server lazily on the first send after create/resume.
      const sendMs = binding.sent ? undefined : this.limits.firstSendMs ?? START_MS;
      binding.sent = true;
      void this.call("send", session.send({ prompt, attachments: images, mode: "immediate", clientTurnId: turnId }), sendMs)
        .then(id => {
          messageId = id;
          for (const event of early.splice(0)) receive(event);
        })
        .catch(error => { if (!error.timedOut || !turn.consumed) turn.finish("end_turn", error); });
      const cancel = () => {
        if (turn.stopping) return;
        turn.stopping = true;
        clearTimeout(timer);
        stop = setTimeout(() => {
          if (stopped) return turn.finish("cancelled");
          this.hooks.log("assistant sdk stage=abort-idle result=timeout");
          turn.finish("cancelled", new Error("Stop unconfirmed."));
        }, limit);
        abort();
      };
    });
  }
  interrupt(id: string) {
    this.bindings.get(id)?.turn?.cancel();
  }
  async restart() {
    const client = this.client, child = this.child;
    this.ready = this.client = this.child = undefined;
    if (!client) return;
    const sessions = [...this.bindings.values()];
    this.bindings.clear();
    for (const binding of sessions) binding.turn?.finish("end_turn", disconnected());
    this.hooks.disconnected();
    const pending = (async () => {
      try { if (child?.pid) await stopAgentProcess(child); }
      finally { await client.forceStop(); }
    })();
    this.cleanup.add(pending);
    try { await pending; } finally { this.cleanup.delete(pending); }
  }
  async close() {
    this.closing = true;
    await Promise.all([this.restart(), ...this.cleanup]);
  }
}

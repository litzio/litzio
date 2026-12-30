import type { IncomingMessage, ServerResponse } from "node:http";
import { ASSISTANT_TRANSPORT_LIMITS } from "../shared/assistant-limits.ts";
import type { PluginService } from "./plugin-service.ts";
import { hostPaths, type HostRun } from "./host-paths.ts";
import { type FileAccess, LOCAL_FILE_ACCESS } from "./file-access.ts";
import { ASSISTANT, DEFAULT_OLLAMA_URL, PROVIDER_CLIS, isAiProvider, providerHealthy, type AiProvider, type AssistantDiagnostics, type AssistantConversationInput, type AssistantWorkflowOrigin, type ProviderCli } from "../shared/assistant.ts";
import type { WorkflowAssistantStep } from "../shared/workflows.ts";
import { createAssistantSettings, checkedAssistantSettings } from "./assistant-settings.ts";
import { ACP_AUTH_REQUIRED, ProviderConnections, type DiagnosticsParts } from "./provider-connections.ts";
import type { ProviderCliRequest } from "./provider-updates.ts";
import { AI_PROVIDERS, providerCli } from "./provider-engine.ts";
import { AssistantConversations, AssistantModelUnavailable, conversationForDisplay } from "./assistant-conversations.ts";
import { AssistantConversationIndex } from "./assistant-conversation-index.ts";
import { conversationField } from "./provider-daemon-log.ts";
import { providerReads } from "./provider-reads.ts";

/** Official daemon feature. Connections and turns live until daemon shutdown. */
export function createAssistantHost(access: FileAccess = LOCAL_FILE_ACCESS, settingsFile?: string, options?: { agent?: ProviderConnections; run?: HostRun; plugins?: PluginService; paths?: ReturnType<typeof hostPaths>; origin?(): string | undefined; log?: (message: string) => void }) {
  const paths = options?.paths ?? hostPaths(options?.run, { ...process.env });
  const { settings, settingsForConfigure, configure } = createAssistantSettings(settingsFile ?? paths.settingsFile("assistant"), paths.assistantDefaults);
  const plugins = options?.plugins;
  let closed = false, closing: Promise<void> | undefined;
  let agent = options?.agent;
  let watched: ProviderConnections | undefined;
  const providerConnection = () => {
    if (!agent) agent = new ProviderConnections(paths.assistant, undefined, undefined, options?.run, options?.origin);
    if (watched !== agent) {
      watched = agent;
      // A lost connection is checked again at the next entry: its remembered checks no longer stand.
      for (const [provider, connection] of [["codex", agent.client], ["copilot", agent.sdk ?? agent.copilot], ["ollama", agent.ollamaSdk ?? agent.ollama]] as const) connection?.on?.("disconnected", () => { lostConnections.add(provider); forgetChecks(provider); });
    }
    // A send reads the Ollama address once. A settings change never redirects an active turn.
    agent.ollamaUrl = () => settings().ollamaUrl ?? DEFAULT_OLLAMA_URL;
    agent.pluginAuthoring = !!plugins;
    if (options?.log) agent.log = options.log;
    return agent;
  };
  const readModels = providerReads(async (selected, force) => {
    // Let resume choose the process and supply its catalog. A failed restore still needs a provider check.
    const restoring = conversations?.pendingRestore(selected);
    const read = async () => {
      // One that used up the CLI's first run is the check: the provider would only wait as long again.
      if (restoring) await restoring.catch(error => { if (error.firstRunTimedOut) throw error; });
      if (closed) throw new Error("The Assistant Host is closing.");
      return providerConnection().models(selected, { settings: settings(), force, prepare: () => history().prepareSession(selected) });
    };
    // A restore that waits for the CLI's first run and the read after it wait for the same one.
    return restoring && providerCli(selected) === "copilot" ? providerConnection().firstRun.share(read) : read();
  });
  /** Providers whose connection was lost since their last check. */
  const lostConnections = new Set<AiProvider>();
  /** The parts of the diagnostics in progress, which Settings shows before the complete result. */
  const rounds = new Map<AiProvider, DiagnosticsParts>();
  const readDiagnostics = providerReads(async selected => {
    if (closed) throw new Error("The Assistant Host is closing.");
    rounds.delete(selected);
    const value = await providerConnection().diagnostics(selected, parts => rounds.set(selected, parts));
    // Settings' check and the diagnostics speak for the same provider: a problem found by one ends the other's healthy result.
    if (!providerHealthy(value)) readReadiness.drop(selected);
    return value;
  }, providerHealthy);
  /**
   * A part of the diagnostics. A healthy remembered result answers for every part (`cache=healthy`); `cache=current`
   * joins the diagnostics in progress or returns the last result; otherwise it joins or starts the diagnostics.
   */
  const diagnosticsPart = async (selected: AiProvider, part: "installation" | "connection", cache?: string): Promise<AssistantDiagnostics> => {
    const remembered = cache === "healthy" ? readDiagnostics.healthy(selected) : undefined;
    if (remembered) return remembered;
    if (cache === "current" && !readDiagnostics.pending(selected)) return readDiagnostics.read(selected, "current");
    if (cache !== "current") void readDiagnostics.read(selected).catch(() => {});
    const round = rounds.get(selected);
    return { ...await (round ? round[part] : readDiagnostics.read(selected, "current")), summary: part };
  };
  // Panel reads share the real connection with the model list; only Settings needs a full diagnostic.
  const readiness = async (selected: AiProvider) => {
    const connection = providerConnection();
    const result: AssistantDiagnostics = { provider: selected, checkedAt: Date.now(), connected: false, path: null, version: null };
    try {
      await connection.beforeAccountCheck(selected);
      if (selected === "codex") result.account = await connection.signedIn();
      // After a lost connection the list read just before it says nothing about the provider now.
      else await readModels.read(selected, lostConnections.delete(selected) ? undefined : "revalidate");
      result.connected = true;
    } catch (error) {
      result.error = (error as Error).message;
      if ((error as { timedOut?: boolean }).timedOut) result.timedOut = true;
      // The diagnostics would only say the same, after waiting as long again.
      if ((error as { firstRunTimedOut?: boolean }).firstRunTimedOut) result.updateUnavailable = "slow";
      if (selected === "copilot" && (error as { providerCode?: number }).providerCode === ACP_AUTH_REQUIRED) result.account = null;
      if (selected === "ollama") {
        const { unavailable } = error as { unavailable?: "no-models" | "unreachable" | "cli-missing" };
        result.ollama = { url: connection.ollamaUrl(), models: unavailable === "no-models" ? 0 : null, unavailable };
      }
    }
    connection.accountChecked(selected, result);
    // As full diagnostics do: Windows can open a console for the provider's own login when the in-app sign-in does not work.
    if (result.account === null && process.platform === "win32") result.terminalLogin = true;
    return result;
  };
  /** Settings reuse a healthy readiness until something invalidates it; the panel's own reads refresh it. */
  const readReadiness = providerReads(async selected => {
    const value = await readiness(selected);
    if (!providerHealthy(value)) readDiagnostics.drop(selected);
    return value;
  }, providerHealthy);
  function forgetChecks(selected: AiProvider) {
    readReadiness.forget(selected);
    readDiagnostics.forget(selected);
    providerConnection().updates.forget(providerCli(selected));
  }
  const recheckProvider = (selected: AiProvider) => {
    if (closed) return;
    readModels.invalidate(selected);
    forgetChecks(selected);
  };
  let conversations: AssistantConversations | undefined;
  let mcpBase: string | undefined;
  const history = (initial?: ReturnType<typeof AssistantConversationIndex.open>) => {
    if (!conversations) {
      conversations = new AssistantConversations(providerConnection(), access, () => plugins?.host, recheckProvider, initial);
    }
    conversations.mcp.base = mcpBase ?? options?.origin?.();
    return conversations;
  };
  const checkHistory = () => {
    if (conversations) conversations.attachments.readIndex();
    return history();
  };
  const provider = (args?: { provider?: AiProvider | "" }): AiProvider => {
    const value = args?.provider ?? settings().provider;
    if (value === "") throw new Error("Select an AI provider.");
    if (!isAiProvider(value)) throw new Error("Invalid AI provider.");
    return value;
  };
  /** CLI updates are per executable: `codex` or `copilot` (which also runs Ollama). */
  const cli = (args?: { provider?: string }): ProviderCli => {
    const value = args?.provider ?? providerCli(provider());
    if (!PROVIDER_CLIS.includes(value as ProviderCli)) throw new Error("Invalid AI provider CLI.");
    return value as ProviderCli;
  };
  const startCli = (selected: ProviderCli, request: ProviderCliRequest) =>
    providerConnection().updateCli(selected, () => {
      const { firstRunTimedOut } = providerConnection().updates.state(selected);
      if (!firstRunTimedOut) providerConnection().updates.forget(selected);
      // A sign-in concerns the account's own provider; Ollama runs the Copilot CLI without one.
      for (const value of AI_PROVIDERS) if (request.action === "login" ? value === selected : providerCli(value) === selected) {
        // The run never started because the CLI did not answer: only a person's own check asks it again.
        if (firstRunTimedOut) { readReadiness.drop(value); readDiagnostics.drop(value); continue; }
        readModels.forget(value);
        readReadiness.forget(value);
        readDiagnostics.invalidate(value);
      }
    }, request);
  const assistantOperations = {
    assistantSkills: async (args?: { provider?: AiProvider }) => {
      const selected = provider(args);
      plugins?.begin();
      const catalog = await providerConnection().skills(selected);
      return { ...catalog, skills: catalog.skills.map(skill => {
        const displayName = plugins?.host?.skillDisplayName(skill.path);
        return displayName ? { ...skill, displayName } : skill;
      }) };
    },
    assistantModels: (args?: { provider?: AiProvider; cache?: string }) => readModels.read(provider(args), args?.cache),
    assistantDiagnostics: async (args?: { provider?: AiProvider; summary?: string; cache?: string }) => {
      const selected = provider(args);
      const connection = providerConnection();
      if (args?.summary === "readiness") return readReadiness.read(selected, args.cache === "healthy" ? "healthy" : undefined);
      // The provider list's version line: no connection, and nothing the provider's state waits for or depends on.
      if (args?.summary === "version") return connection.version(selected);
      // Running the diagnostics again is a new check of the provider: Settings' remembered check does not outlive it.
      if (!args?.cache && (args?.summary === undefined || args.summary === "installation")) readReadiness.drop(selected);
      if (args?.summary === "installation" || args?.summary === "connection") return diagnosticsPart(selected, args.summary, args.cache);
      if (args?.summary !== "account-usage") return readDiagnostics.read(selected, args?.cache);
      // `cache=current`: a screen that keeps showing the usage. Only an event the Host saw makes it ask the provider again.
      const read = args.cache === "current" ? "current" : undefined;
      if (selected === "copilot" && connection.sdk) return connection.sdk.accountUsage(read);
      if (selected !== "codex") return { provider: selected, checkedAt: Date.now() };
      // Usage is shown beside work; it never starts the provider by itself.
      if (!connection.client.started) return { provider: selected, checkedAt: Date.now(), accountError: "Unavailable", rateLimitsError: "Unavailable" };
      const value = await connection.accountUsage(read);
      return { ...value, accountError: value.accountError ? "Unavailable" : undefined, rateLimitsError: value.rateLimitsError ? "Unavailable" : undefined };
    },
    assistantEnvironment: () => providerConnection().environment(),
    /** A provider CLI's own update on this Host; the run outlives the screen and is one per executable. */
    assistantProviderUpdate: (args?: { provider?: string }) => {
      const selected = cli(args), connection = providerConnection();
      return { ...connection.updates.state(selected), ...(selected === "copilot" && connection.firstRun.preparing ? { preparing: true } : {}) };
    },
    startProviderUpdate: (args?: { provider?: string }) => startCli(cli(args), { action: "update" }),
    /** A provider CLI's installation with winget; it shares the executable's one run with updates and sign-in. */
    startProviderInstall: (args?: { provider?: string }) => startCli(cli(args), { action: "install" }),
    /**
     * The provider's own sign-in on the Host: `copilot login`, or Codex over its app-server (`deviceCode` instead of
     * the browser). The CLI keeps the token in its own store and Litzio never reads it.
     */
    startProviderLogin: (args?: { provider?: string; terminal?: unknown; deviceCode?: unknown }) => {
      for (const option of ["terminal", "deviceCode"] as const) if (args?.[option] !== undefined && typeof args[option] !== "boolean") throw new Error(`Provider login ${option}: expected true or false.`);
      return args?.terminal ? providerConnection().openLoginTerminal(cli(args)) : startCli(cli(args), { action: "login", ...(args?.deviceCode ? { deviceCode: true } : {}) });
    },
    /** The sign-in's own read: only here, and only while it runs, does the run carry the address and device code. */
    assistantProviderLogin: (args?: { provider?: string }) => providerConnection().updates.state(cli(args), true),
    cancelProviderLogin: (args?: { provider?: string }) => providerConnection().updates.cancel(cli(args)),
    assistantConversations: (args: any) => {
      // Asked by the panel after a list read; the first window to ask gets it.
      if (args.notice) return conversations?.index.takeNotice() ?? null;
      if (args.submissionId) return checkHistory().submission(args.submissionId);
      if (!args.id) {
        const selected = args.provider === undefined ? undefined : provider(args);
        if (conversations) return history().listWithActivity(selected);
        const initial = AssistantConversationIndex.open(providerConnection().cwd, providerConnection().processLog);
        return history(initial).listWithActivity(selected, initial.entries ?? []);
      }
      return checkHistory().current(args.id);
    },
    assistantConversation: async (args: any): Promise<any> => {
      if (args.action === "upload-image") {
        if (args.id) history().current(args.id);
        return history().attachments.upload(args);
      }
      if (args.action === "delete") {
        history().remove(args.id);
        return { id: args.id, outcome: "deleted" };
      }
      if (args.action === "rename") return history().rename(args.id, args.title);
      if (args.action === "archive" || args.action === "unarchive") return history().archive(args.id, args.action === "archive");
      if (args.action === "provider-log" && Object.keys(args).every(key => ["action", "id", "provider"].includes(key))) return history().providerLog(args.id, args.provider);
      if (args.action === "send" && args.submissionId !== undefined) return submitConversation(args);
      return sendConversation(args);
    },
  };
  const submitConversation = (args: AssistantConversationInput & { action: "send" }, workflow?: AssistantWorkflowOrigin) =>
    history().submit(args, () => sendConversation(args, workflow));
  const sendConversation = async (args: any, workflow?: AssistantWorkflowOrigin): Promise<any> => {
      if (args.action === "send") plugins?.begin();
      if (closed) throw new Error("The Assistant Host is closing.");
      const currentSettings = settings();
      if (args.action === "file-change-compare" || args.action === "file-change-undo") return history().fileChange(args.id, args.turnId, args.path, args.action === "file-change-undo");
      if (args.action === "resume") return history().resume(args.id, currentSettings);
      if (args.action === "send") {
        const existing = args.id ? history().current(args.id) : undefined;
        const selected = provider({ provider: existing?.provider ?? args.provider ?? currentSettings.provider });
        // Steering and cancellation retain their admitted turn and connection.
        if (selected === "codex" && !existing?.turns.some(turn => turn.status === "inProgress")) {
          // A send the provider check refuses never reaches the conversation; its line has the check's kind only.
          const refused = (kind: string) => providerConnection().log(`assistant turn failed provider=${selected} ${existing ? conversationField(existing.id) : "session=new"} stage=check ${kind}`);
          const status = await readiness(selected);
          if (!status.connected || !status.account) {
            recheckProvider(selected);
            refused(`error=${status.connected ? "signed-out" : "unavailable"}`);
            throw new Error(`AI provider ${selected} is unavailable: ${status.error ?? status.accountError ?? "Sign in on the Host."}`);
          }
          if (closed) throw new Error("The Assistant Host is closing.");
        }
        return history().send(args, currentSettings, workflow).catch(error => {
          if (error instanceof AssistantModelUnavailable) recheckProvider(selected);
          throw error;
        });
      }
      if (args.action === "answer") return history().answer(args.id, args.turnId, args.requestId, args.answers);
      if (args.action === "compact" && typeof args.id === "string" && Object.keys(args).every(key => key === "action" || key === "id")) return history().compact(args.id, currentSettings);
      if (args.action === "interrupt") return history().interrupt(args.id);
      throw new Error("Unknown conversation action.");
  };
  const submitWorkflow = async (input: Omit<WorkflowAssistantStep, "kind" | "id">, workflow: AssistantWorkflowOrigin, submissionId: string) => {
    if (closed) throw new Error("The Assistant Host is closing.");
    const defaults = settings();
    const selected = input.provider ?? defaults.provider;
    if (!selected) throw new Error("Specify a provider in the assistant step or set a default AI provider.");
    checkHistory();
    // The default model and effort belong to the default provider; another provider starts from its own catalog.
    const ownDefaults = selected === defaults.provider;
    let model = input.model ?? (ownDefaults ? defaults.model : ""), effort = input.effort ?? (ownDefaults ? defaults.reasoningEffort : "");
    if (!ownDefaults && (!model || input.effort === undefined)) {
      const catalog = await providerConnection().models(selected, { settings: defaults });
      const choice = model ? catalog.models.find(item => item.model === model) : catalog.models[0];
      if (!choice) throw new Error("Choose an available model for the assistant step.");
      model = choice.model;
      effort = input.effort ?? choice.defaultReasoningEffort;
    }
    return submitConversation({ action: "send", submissionId,
      message: `${input.prompt}\n\nWorkflow output path: ${JSON.stringify(input.output)}. Save the result at this path. `
        + "If you create the output by copying or moving a file, update the output file's modification time to the current time as your final step. "
        + "Workflow runs have no originating window. Use the file link in your final reply.",
      folders: input.folders ?? [], references: input.references, permissionMode: input.permission,
      provider: selected, model, reasoningEffort: effort,
    }, workflow);
  };
  let configurationQueue = Promise.resolve();
  const configureSettings = async (args: unknown) => {
    if (closed) throw new Error("The Assistant Host is closing.");
    const next = checkedAssistantSettings(args), current = settingsForConfigure();
    const selected = next.provider;
    const addressChanged = next.ollamaUrl !== current?.ollamaUrl;
    if (selected && (!current || selected !== current.provider || next.model !== current.model || next.reasoningEffort !== current.reasoningEffort)) {
      // Recovery has no saved address to read. An Ollama change uses the address being saved.
      const catalog = await providerConnection().models(selected, { settings: next }, next.ollamaUrl ?? DEFAULT_OLLAMA_URL);
      const model = catalog.models.find(model => model.model === next.model);
      if (!model) throw new Error(`AI model: allowed values for ${selected}: ${catalog.models.map(model => model.model).join(", ") || "none available"}.`);
      if (!model.supportedReasoningEfforts.some(effort => effort.reasoningEffort === next.reasoningEffort)) {
        if (selected === "ollama" || (selected === "copilot" && !model.supportedReasoningEfforts.length && next.reasoningEffort === model.defaultReasoningEffort)) next.reasoningEffort = model.defaultReasoningEffort;
        else throw new Error(`AI reasoningEffort: allowed values for ${next.model}: ${model.supportedReasoningEfforts.map(effort => effort.reasoningEffort).join(", ") || "none available"}.`);
      }
    }
    if (closed) throw new Error("The Assistant Host is closing.");
    if (current?.provider && selected !== current.provider) conversations?.expireProviderQuestions(current.provider);
    const saved = configure(next);
    if (addressChanged) { readModels.forget("ollama"); forgetChecks("ollama"); }
    return saved;
  };
  const invoke = async (operation: string, args: any = {}): Promise<any> => {
    if (closed) throw new Error("The Assistant Host is closing.");
    if (operation === "settings") return settings();
    if (operation === "configure") {
      const result = configurationQueue.then(() => configureSettings(args));
      // A rejected change still lets the next one read and validate against the saved snapshot.
      configurationQueue = result.then(() => undefined, () => undefined);
      return result;
    }
    if (!Object.hasOwn(assistantOperations, operation)) throw new Error("Unknown assistant operation.");
    if (operation === "assistantConversation") checkHistory();
    let result:any = await assistantOperations[operation as keyof typeof assistantOperations](args);
    const lost=(file:string)=>!!conversations?.attachments.unavailable(file);
    if(result?.turns)result=conversationForDisplay(result,lost);
    else if(result?.conversation)result={...result,conversation:conversationForDisplay(result.conversation,lost)};
    if (Buffer.byteLength(JSON.stringify(result), "utf8") > ASSISTANT_TRANSPORT_LIMITS.responseBytes) throw new Error("Assistant response exceeds byte limit.");
    return result;
  };
  const route = (url: string): Record<string, string> | undefined => {
    if (url === ASSISTANT.settingsRoute) return { GET: "settings", PUT: "configure" };
    if (url === ASSISTANT.conversationsRoute) return { GET: "assistantConversations", POST: "assistantConversation" };
    // Update, installation and sign-in share the executable's one run; each GET reads it.
    if (url === ASSISTANT.providerUpdateRoute) return { GET: "assistantProviderUpdate", POST: "startProviderUpdate" };
    if (url === ASSISTANT.providerInstallRoute) return { GET: "assistantProviderUpdate", POST: "startProviderInstall" };
    if (url === ASSISTANT.providerLoginRoute) return { GET: "assistantProviderLogin", POST: "startProviderLogin", DELETE: "cancelProviderLogin" };
    const operation = { [ASSISTANT.skillsRoute]: "assistantSkills", [ASSISTANT.modelsRoute]: "assistantModels", [ASSISTANT.diagnosticsRoute]: "assistantDiagnostics", [ASSISTANT.environmentRoute]: "assistantEnvironment" }[url];
    return operation ? { GET: operation } : undefined;
  };
  const close = () => {
    closed = true;
    return closing ??= (async () => {
      const draining = conversations?.close();
      await agent?.close();
      await draining;
    })();
  };
  const http = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "", "http://localhost");
    if (!url.pathname.startsWith("/api/assistant/")) return false;
    if (closed) throw new Error("The Assistant Host is closing.");
    const address = req.socket.localAddress;
    if (req.socket.localPort) {
      mcpBase = `http://${address?.includes(":") ? `[${address}]` : address}:${req.socket.localPort}`;
      if (conversations) conversations.mcp.base = mcpBase;
    }
    if (!url.pathname.startsWith("/api/assistant/mcp/")) return false;
    await checkHistory().mcp.handle(req, res); return true;
  };
  return { invoke, route, close, http, submitWorkflow,
    workflowConversation: (id: string) => history().current(id),
    interruptWorkflowConversation: (id: string) => history().interrupt(id),
    submissionWindow: (id: string) => conversations?.submissionWindow(id) };
}

import { canCompact, compacting, compactionOnly } from "../shared/assistant.ts";
import { AssistantConversationIndex, ConversationIndexUnavailable, type ConversationIndexEntry } from "./assistant-conversation-index.ts";
import { checkedDocument, checkedFolders, checkedReferences, checkGroupsLimit, referencePath, shownReference } from "./assistant-references.ts";
import { CONTEXT, QUESTION_ANSWER_CONTEXT, answeringModel, boundedWork, itemFrom, pluginOperationItem, questionAnswerFrom, turnFrom } from "./assistant-provider-items.ts";
import { conversationActivity } from "./assistant-conversation-display.ts";
export { conversationForDisplay } from "./assistant-conversation-display.ts";
import { AssistantAttachments } from "./assistant-attachments.ts";
import { AssistantFileChanges } from "./assistant-file-changes.ts";
import { codexApproval } from "./assistant-approvals.ts";
import { CodexReadOnly, profileRejected } from "./codex-read-only.ts";
import { assistantToolFailure, assistantToolResult } from "./assistant-tool-results.ts";
import { AssistantMcp, type HostToolCall, type HostToolResult } from "./assistant-mcp.ts";
import { copilotLogRoot, sessionIdPattern, validateProviderLog } from "./provider-session-log.ts";
import { pluginTools, executePluginTool, pluginOperationTools, executePluginOperationTool } from "./assistant-plugin-tools.ts";
import type { PluginHost } from "./plugins/plugin-host.ts";
import { lstatSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { ASSISTANT, DEFAULT_OLLAMA_URL, isAiProvider } from "../shared/assistant.ts";
import type { AssistantConversationInfo, AssistantConversationListEntry, AssistantQuestionRecord, AssistantSubmission, AssistantSubmissionResult, AssistantUserInputAnswers, AssistantSettings, AssistantConversation, AssistantConversationInput, AssistantConversationItem, AssistantConversationTurn, AssistantWorkflowOrigin, AiProvider } from "../shared/assistant.ts";
import { approval, transcript } from "./copilot-events.ts";
import type { Hooks, OllamaSession } from "./copilot-sdk.ts";
import { ACP_AUTH_REQUIRED, type ProviderConnections } from "./provider-connections.ts";
import { AI_PROVIDERS, conversationProvider, providerCli } from "./provider-engine.ts";
import { ollamaModels, ollamaModel } from "./acp-models.ts";
import { accessPath, canonicalFilePath, inside, RootAccess, type FileAccess } from "./file-access.ts";

import { documentFolders, documentTools, executeDocumentTool, type DocumentToolScope } from "./assistant-document-tools.ts";
import type { NewSessionResponse, SessionNotification, RequestPermissionRequest, RequestPermissionResponse } from "@agentclientprotocol/sdk";
import { COPILOT_EFFORTS, copilotOptions, copilotReasoning, copilotChoices, copilotModelOption, sameOllama, type CopilotOllama } from "./copilot-acp.ts";
import { codexErrorFields, conversationField, errorFields, modelToken, token } from "./provider-daemon-log.ts";

/** Ollama is reached at the address saved in settings. */
const ollamaUrl = (settings: AssistantSettings) => settings.ollamaUrl ?? DEFAULT_OLLAMA_URL;

import { questionTool } from "./assistant-question-tool.ts";

export class AssistantModelUnavailable extends Error {}
const COPILOT_SIGN_IN = "Sign in to GitHub Copilot to start a conversation.";
/** Where one send stopped if it starts no turn, for the daemon log. */
type SendAttempt = { stage: "check" | "prepare" | "resume" | "session" | "configure" | "turn"; session: "new" | "resumed" | "continued"; started: number; conversation?: string; admitted?: boolean;
  /** Runs when the message is about to reach the provider; a failure before this was never sent. */
  onDispatch?: (read?: Promise<boolean>) => void };

/** Providers own message content. Litzio's index also owns correlated question interactions. */
export class AssistantConversations {
  readonly attachments: AssistantAttachments;
  readonly index: AssistantConversationIndex;
  private readonly copilotRoot = copilotLogRoot();
  private fileChanges = new Map<string, AssistantFileChanges>();
  fileChange(id: string, turnId: string, file: string, undo = false) {
    const conversation = this.current(id);
    if (conversation.turns.some(turn => turn.status === "inProgress")) throw new Error("Wait for the assistant response to finish.");
    const changes = this.fileChanges.get(id);
    if (!changes) throw new Error("This change is unavailable in this Host session.");
    const result = undo ? changes.undo(turnId, file) : changes.compare(turnId, file);
    if (undo) for (const item of conversation.turns.find(turn => turn.id === turnId)?.items ?? []) item.fileChanges = item.fileChanges?.filter(path => path !== file);
    return result;
  }
  private changes(id: string) {
    let changes = this.fileChanges.get(id);
    if (!changes) { changes = new AssistantFileChanges(this.access); this.fileChanges.set(id, changes); }
    return changes;
  }
  private conversations = new Map<string, AssistantConversation>();
  /** Send key → its provider. */
  private pending = new Map<string, AiProvider>();
  private submissions = new Map<string, { receipt: AssistantSubmission; result: Promise<AssistantSubmissionResult>; dispatched: boolean; windowId?: string }>();
  submissionWindow(id: string): string | undefined {
    const entry = this.submissions.get(id);
    return entry?.dispatched ? entry.windowId : undefined;
  }
  submission(id: string): AssistantSubmissionResult {
    const receipt = this.submissions.get(id)?.receipt ?? { id, status: "unknown" as const };
    // Reconcile even when the provider event arrived after a failed/lost RPC response.
    for (const conversation of this.conversations.values()) {
      const turn = conversation.turns.find(turn => turn.items.some(item => item.kind === "user" && item.submissionId === id));
      const item = turn?.items.find(item => item.kind === "user" && item.submissionId === id);
      if (item) {
        receipt.conversationId = conversation.id; receipt.itemId = item.id;
        if (item.userMessageSource !== "host") { receipt.status = "accepted"; delete receipt.error; }
        break;
      }
    }
    return { submission: { ...receipt }, ...(receipt.conversationId ? { conversation: this.conversations.get(receipt.conversationId) } : {}) };
  }
  submit(input: AssistantConversationInput, send: () => Promise<AssistantConversation>): Promise<AssistantSubmissionResult> {
    const id = input.submissionId!;
    if (typeof id !== "string" || !/^[a-zA-Z0-9-]{1,128}$/.test(id)) throw new Error("Invalid submission ID.");
    const previous = this.submissions.get(id);
    if (previous && (previous.dispatched || previous.receipt.status !== "rejected")) return previous.result.then(() => this.submission(id));
    const receipt: AssistantSubmission = { id, status: "pending", ...(input.id ? { conversationId: input.id } : {}) };
    // Register before asynchronous validation. Dispatched IDs are never replayed.
    const result = Promise.resolve().then(send).then(conversation => {
      receipt.status = "accepted";
      receipt.conversationId = conversation.id;
    }, error => {
      if (receipt.status !== "accepted") receipt.status = this.submissions.get(id)?.dispatched ? "unknown" : "rejected";
      receipt.error = (error as Error).message;
      if ((error as { firstRunTimedOut?: boolean }).firstRunTimedOut) receipt.firstRunTimedOut = true;
    }).then(() => this.submission(id));
    this.submissions.set(id, { receipt, result, dispatched: false, windowId: typeof input.windowId === "string" ? input.windowId : undefined });
    return result;
  }
  private dispatch(input: AssistantConversationInput, conversation: AssistantConversation) {
    this.attachments.claim((input.references ?? []).map(referencePath), conversation.id);
    const entry = input.submissionId ? this.submissions.get(input.submissionId) : undefined;
    if (entry) { entry.dispatched = true; entry.receipt.conversationId = conversation.id; }
  }
  // Keyed by Host conversation, never by a provider session or the persisted card history.
  private shellGrants = new Map<string, string>();
  private scopes = new Map<string, DocumentToolScope & { turnId?: string }>();
  private answers = new Map<string, (answers: AssistantUserInputAnswers) => void>();
  private validators = new Map<string, (answers: AssistantUserInputAnswers) => unknown>();
  private cancellations = new Map<string, () => void>();
  private answerKey(id: string, turnId: string, requestId: string | number) { return JSON.stringify([id, turnId, typeof requestId, requestId]); }
  private closed = false;
  /** Turns admitted in this Host process until their one daemon log line at the end; send start time and provider. */
  private loggedTurns = new Map<string, { provider: AiProvider; started: number }>();
  private turnStarted(conversation: AssistantConversation, turnId: string, attempt: SendAttempt) {
    const provider = conversationProvider(conversation), mode = conversation.copilot?.currentMode?.replace(/^.*[#/]/, "");
    attempt.admitted = true;
    this.loggedTurns.set(`${conversation.id} ${turnId}`, { provider, started: attempt.started });
    this.connection.log(`assistant turn started provider=${provider} ${conversationField(conversation.id)} session=${attempt.session} model=${modelToken(conversation.model)} effort=${token(conversation.reasoningEffort, "default")} permission=${conversation.permissionMode}${mode ? ` mode=${token(mode)}` : ""}`);
    // The provider may report the end before its start response arrives.
    const status = conversation.turns.find(turn => turn.id === turnId)?.status;
    if (status && status !== "inProgress") this.turnEnded(conversation.id, turnId, status);
  }
  /** `failure`: stage and Host-classified kind; provider error text is never written. */
  private turnEnded(conversationId: string, turnId: string, status: AssistantConversationTurn["status"], failure = "stage=response error=provider") {
    const key = `${conversationId} ${turnId}`, turn = this.loggedTurns.get(key);
    if (!turn) return;
    this.loggedTurns.delete(key);
    const result = status === "completed" || status === "interrupted" ? status : "failed";
    this.connection.log(`assistant turn ${result} provider=${turn.provider} ${conversationField(conversationId)}${result === "failed" ? ` ${failure}` : ""} elapsedMs=${Math.round(performance.now() - turn.started)}`);
  }

  /** One empty catalog session per ACP connection. No tools are authorized until dispatch. */
  private prepared = new Map<AiProvider, { skills: string | undefined; session: NewSessionResponse; lease: ReturnType<AssistantMcp["create"]> }>();
  private discardPrepared(provider: AiProvider) {
    const entry = this.prepared.get(provider);
    if (entry) {
      this.connection.acp(provider).sessions.delete(entry.session.sessionId);
      this.mcp.revoke(entry.lease);
      this.prepared.delete(provider);
    }
  }
  async prepareSession(provider: AiProvider) {
    const acp = this.connection.acp(provider), client = await acp.connect();
    this.discardPrepared(provider);
    const lease = this.mcp.create();
    try {
      const skills = this.connection.skillSnapshot();
      const session = await acp.catalogSession(client, lease.servers);
      this.prepared.set(provider, { skills, session, lease });
      return acp.remember(session);
    } catch (error) { this.mcp.revoke(lease); throw error; }
  }
  private loaded = new Set<string>();
  private readonly codexReadOnly: CodexReadOnly;
  // Litzio keeps the original id (attachments, questions and receipts) across session boundaries.
  private replacements = new Map<string, string>();
  private sessionId(id: string) { return this.replacements.get(id) ?? id; }
  private conversationId(session: string) {
    for (const [id, active] of this.replacements) if (active === session) return id;
    return session;
  }
  private opening = new Map<string, Promise<AssistantConversation>>();
  /** A provider is busy with an admitted turn or a send already on its way to it; `except` is the caller's own send. */
  private busy(provider: AiProvider, except?: string) {
    return [...this.conversations.values()].some(value => conversationProvider(value) === provider && value.turns.some(turn => turn.status === "inProgress"))
      || [...this.pending].some(([key, owner]) => key !== except && owner === provider);
  }
  /** An ACP connection's launch settings are process-wide: one send at a time per connection. Codex sends are per conversation. */
  private sendKey(provider: AiProvider, id?: string) {
    if (this.connection.sdkFor(provider)) return id ?? randomUUID();
    return providerCli(provider) === "copilot" ? provider : id ?? "new";
  }
  private get plugins() { return this.pluginHost?.(); }

  constructor(private connection: ProviderConnections, private access: FileAccess, private pluginHost?: () => PluginHost | undefined, private recheck?: (provider: AiProvider) => void,
    initial = AssistantConversationIndex.open(connection.cwd, connection.processLog)) {
    this.index = initial.index;
    this.codexReadOnly = new CodexReadOnly(connection.client);
    this.attachments = new AssistantAttachments(connection.cwd, initial);
    for (const provider of AI_PROVIDERS) if (providerCli(provider) === "copilot") {
      const acp = connection.acp(provider);
      acp.on("update", (params: SessionNotification) => this.copilotUpdate(provider, { ...params, sessionId: this.conversationId(params.sessionId) }));
      (connection.sdkFor(provider) ?? acp).on("disconnected", (message: string) => {
        this.discardPrepared(provider);
        for (const conversation of this.conversations.values()) if (conversationProvider(conversation) === provider) {

          this.loaded.delete(conversation.id); this.scopes.delete(conversation.id); this.mcp.revokeConversation(conversation.id);
          this.failCompactions(conversation, message);
          for (const turn of conversation.turns) if (turn.status === "inProgress") { turn.status = "failed"; turn.error = message; this.turnEnded(conversation.id, turn.id, "failed", "stage=process error=disconnected"); }
          if (this.expireQuestion(conversation)) this.saveFromProviderEvent(conversation);
        }
      });
      acp.permission = request => this.copilotPermission(provider, { ...request, sessionId: this.conversationId(request.sessionId) });
    }
    connection.providerBusy = provider => this.busy(provider);
    connection.client.userInput = (requestId, params, respond) => {
      const conversation = this.conversations.get(params?.threadId);
      if (!conversation?.turns.some(turn => turn.id === params.turnId && turn.status === "inProgress") || this.answers.has(this.answerKey(conversation.id, params.turnId, requestId)) ||
        !Array.isArray(params.questions) || !params.questions.length || params.questions.some((q: any) =>
          typeof q.id !== "string" || typeof q.header !== "string" || typeof q.question !== "string" ||
          typeof q.isOther !== "boolean" || typeof q.isSecret !== "boolean" ||
          q.options !== null && (!Array.isArray(q.options) || q.options.some((o: any) => typeof o.label !== "string" || typeof o.description !== "string"))) ||
        new Set(params.questions.map((q: any) => q.id)).size !== params.questions.length) throw new Error("Invalid or inactive question.");
      const question: AssistantQuestionRecord = { requestId, turnId: params.turnId, questions: params.questions, delivery: "blocking", status: "pending" };
      conversation.turns.find(turn => turn.id === params.turnId)!.items.push({ id: `question-${typeof requestId}-${requestId}`, kind: "question", text: "", question });
      this.answers.set(this.answerKey(conversation.id, params.turnId, requestId), respond);
      this.refreshQuestion(conversation); this.save(conversation);
    };
    connection.client.approval = (requestId, method, params, respond) => {
      const conversation = this.current(params.threadId);
      const turnId = params.turnId ?? [...conversation.turns].reverse().find(t => t.status === "inProgress")?.id;
      const approval = codexApproval(method, params);
      this.blockingCard(conversation.id, turnId, requestId, approval.questions, answers => respond(approval.result(answers)), () => respond(approval.cancel), approval.result, approval.immediate);
    };
    connection.client.toolCall = params => this.executeTool(params);
    connection.client.on("notification", (method, params) => this.notification(method, params));
    connection.client.on("disconnected", (message: string) => {
      for (const [id, conversation] of this.conversations) if (providerCli(conversationProvider(conversation)) === "codex") { this.loaded.delete(id); this.scopes.delete(id); }
      for (const conversation of this.conversations.values()) if (providerCli(conversationProvider(conversation)) === "codex") {
        this.failCompactions(conversation, message);
        for (const turn of conversation.turns) if (turn.status === "inProgress") { turn.status = "failed"; turn.error = message; this.turnEnded(conversation.id, turn.id, "failed", "stage=process error=disconnected"); }
        if (this.expireQuestion(conversation)) this.saveFromProviderEvent(conversation);
      }
    });
  }
  private executeTool = async (params: HostToolCall): Promise<HostToolResult> => {
    try { return assistantToolResult(await this.dispatchTool(params), params); }
    catch (error) { return {success:false,contentItems:[{type:"inputText",text:JSON.stringify(assistantToolFailure(error,params))}]}; }
  };
  private dispatchTool = async (params: HostToolCall): Promise<HostToolResult> => {
      const scope = this.scopes.get(params?.threadId);
      const active = this.conversations.get(params?.threadId)?.turns.find(turn => turn.id === params.turnId && turn.status === "inProgress");
      if (this.closed || !scope || !active || scope.turnId !== params.turnId || params.namespace != null) throw Object.assign(new Error("No authorized active turn for this tool call."),{errorKind:"forbidden"});
      if (params.tool === questionTool.name) return this.requestQuestion(this.current(params.threadId), active, params.callId, params.arguments);
      if (params.tool === "invoke_plugin_operation" && this.plugins) {
        const result = await executePluginOperationTool(this.plugins, params.arguments, scope);
        const success = !("error" in result && result.error);
        active.items.push(pluginOperationItem(params.callId, !!success, result.activity));
        this.save(this.current(params.threadId));
        return { success: !!success, contentItems: [{ type: "inputText", text: JSON.stringify(result) }] };
      }

      const result = params.tool === "manage_plugins" && this.plugins
        ? await executePluginTool(this.plugins, params.arguments, entry => {
          active.items.push({ id: randomUUID(), kind: "tool", text: `plugins.${entry.action}${entry.id ? ` (${entry.id})` : ""}: ${entry.outcome}`, status: entry.outcome });
        }, scope)
        : executeDocumentTool(params.tool, params.arguments, scope);
      const text = JSON.stringify(result);
      return { contentItems: [{ type: "inputText", text }], success: !(result && typeof result === "object" && "error" in result && result.error) };
    };

  get tools() { return [...documentTools, questionTool, ...(this.plugins ? [...pluginTools, ...pluginOperationTools] : [])]; }
  readonly mcp = new AssistantMcp(() => this.tools, params => this.executeTool(params));
  // Restoring a conversation relies on preparing the provider workspace here.
  list(): ConversationIndexEntry[] {
    this.connection.environment();
    return this.attachments.readIndex() ?? [];
  }
  listWithActivity(provider?: AiProvider, entries = this.attachments.readIndex() ?? []): AssistantConversationListEntry[] {
    return entries
      .filter(info => !provider || conversationProvider(info) === provider)
      .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || a.id.localeCompare(b.id))
      .map(({ attachments: _attachments, ...info }) => {
        const live = this.conversations.get(info.id);
        const activity = live && conversationActivity(live, question => question.delivery === "async" ? !this.awaitsTurnEnd(live) : this.answers.has(this.answerKey(live.id, question.turnId, question.requestId)));
        return activity ? { ...info, activity } : info;
      });
  }
  private save(conversation: AssistantConversation, sendingSession?: string) {
    this.index.save(conversation, this.attachments.owned(conversation.id), sendingSession);
  }
  private saveFromProviderEvent(conversation: AssistantConversation) {
    try { this.save(conversation); }
    catch (error) {
      const detail = error instanceof ConversationIndexUnavailable ? "" : ` ${errorFields(error)} file=conversations.json`;
      this.connection.log(`assistant conversation index unavailable ${conversationField(conversation.id)}${detail}`);
    }
  }
  remove(id: string) {
    if (this.opening.has(id) || this.pending.has(id) || this.conversations.get(id)?.turns.some(turn => turn.status === "inProgress")) throw new Error("Stop the Assistant response before deleting the conversation.");
    this.attachments.remove(id);
    this.index.remove(id);
    this.mcp.revokeConversation(id);
    const provider = this.conversations.get(id)?.provider;
    if (provider) this.connection.sdkFor(provider)?.release(this.sessionId(id));
    this.replacements.delete(id);
    this.codexReadOnly.forget(id);
    this.shellGrants.delete(id); this.fileChanges.delete(id); this.conversations.delete(id); this.loaded.delete(id); this.scopes.delete(id);
  }
  /** Rename, archive and unarchive keep the history position and updatedAt. */
  rename(id: string, title: unknown) {
    const name = typeof title === "string" ? title.trim() : "";
    if (!name) throw new Error("Enter a conversation name.");
    if (name.length > ASSISTANT.conversationTitleLimit) throw new Error(`Conversation names are limited to ${ASSISTANT.conversationTitleLimit} characters.`);
    return this.updateInfo(id, entry => { entry.title = name; });
  }
  archive(id: string, archived: boolean) {
    if (archived && this.conversations.get(id)?.turns.some(turn => turn.status === "inProgress")) throw new Error("Stop the Assistant response before archiving the conversation.");
    return this.updateInfo(id, entry => { if (!archived) delete entry.archivedAt; else entry.archivedAt ??= Date.now(); });
  }
  /** A rename or archive during the provider wait changed only the Map entry of that time; read them back. */
  private latestInfo(conversation: AssistantConversation) {
    const latest = this.list().find(entry => entry.id === conversation.id);
    if (!latest) return;
    conversation.title = latest.title;
    if (latest.archivedAt) conversation.archivedAt = latest.archivedAt; else delete conversation.archivedAt;
  }
  private updateInfo(id: string, change: (entry: AssistantConversationInfo) => void) {
    if (typeof id !== "string") throw new Error("Invalid conversation selection.");
    const { attachments: _attachments, ...info } = this.index.update(id, change);
    const live = this.conversations.get(id);
    if (live) change(live);
    return info;
  }
  current(id: string) {
    const conversation = this.conversations.get(id);
    if (!conversation) throw new Error("Resume the conversation first.");
    this.refreshQuestion(conversation);
    return conversation;
  }
  private refreshQuestion(conversation: AssistantConversation) {
    const pending = conversation.turns.flatMap(turn => turn.items).map(item => item.question).filter(q => q?.status === "pending");
    conversation.userInput = pending.find(q => q?.delivery === "blocking") ?? pending[0];
  }
  private validateQuestionAnswer(item: AssistantConversationItem, questions: (AssistantQuestionRecord | undefined)[]) {
    const reply = item.questionAnswer;
    if (!reply) return;
    const question = questions.find(q => q?.turnId === reply.turnId && q.requestId === reply.requestId);
    if (question && validQuestionAnswers(question, reply.answers)) return question;
    delete item.questionAnswer;
  }
  private restoreQuestions(conversation: AssistantConversation, saved: ConversationIndexEntry["questions"]) {
    for (const record of saved ?? []) {
      const turn = conversation.turns.find(turn => turn.id === record.question.turnId);
      if (!turn) continue;
      let item = turn.items.find(item => item.id === record.itemId);
      if (!item) { item = { id: record.itemId, kind: "question", text: record.text, question: record.question }; turn.items.push(item); }
      else if (item.question && JSON.stringify(item.question.questions) === JSON.stringify(record.question.questions)) item.question = record.question;
      if (item.question?.delivery === "blocking" && item.question.status === "pending") item.question.status = "expired";
      if (item.question?.status === "sending") item.question.status = "unknown";
    }
    const questions = conversation.turns.flatMap(turn => turn.items.map(item => item.question));
    // ACP replay provides message content but does not retain the Host's original turn IDs.
    const copilotRecords = providerCli(conversationProvider(conversation)) === "copilot" ? saved ?? [] : [];
    for (const turn of conversation.turns) for (const item of turn.items.slice()) {
      const reply = item.questionAnswer;
      if (!reply || item.userMessageSource !== "provider-history") continue;
      const record = copilotRecords.find(({ question }) => question.turnId === reply.turnId && question.requestId === reply.requestId);
      const question = this.validateQuestionAnswer(item, [...questions, record?.question]);
      if (!question) continue;
      question.status = "answered"; question.answers = recordedAnswers(question, reply.answers); delete question.error;
      if (record && !questions.includes(question)) {
        turn.items.push({ id: record.itemId, kind: "question", text: record.text, question });
        questions.push(question);
      }
    }
    for (const turn of conversation.turns) if (turn.status !== "inProgress" || conversation.workflow) {
      this.expireQuestion(conversation, turn.id, undefined, !!conversation.workflow);
    }
    this.refreshQuestion(conversation);
    if (conversation.turns.some(turn => turn.items.some(item => item.question))) this.save(conversation);
  }
  async providerLog(id: string, provider: unknown) {
    const info = this.list().find(entry => entry.id === id);
    if (!sessionIdPattern.test(id) || !info || conversationProvider(info) !== provider) return { available: false as const, reason: "unknown" as const };
    const owner = conversationProvider(info);
    try {
      let file: string;
      if (providerCli(owner) === "codex") {
        const result = await this.connection.client.request("thread/read", { threadId: id, includeTurns: false });
        if (result.thread?.id !== id || typeof result.thread.path !== "string") throw new Error("No provider log location.");
        file = result.thread.path;
      } else file = path.join(this.copilotRoot, "session-state", id, "events.jsonl");
      return { available: true as const, id, provider, path: validateProviderLog(file, owner, id), checkedAt: Date.now() };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      return { available: false as const, reason: code === "ENOENT" ? "missing" as const : code === "EACCES" || code === "EPERM" ? "denied" as const : "unverified" as const };
    }
  }
  // A panel read can race the launch selection itself (including Ollama's model lookup).
  private restoring = new Map<AiProvider, Promise<AssistantConversation>>();
  pendingRestore(provider: AiProvider) { return this.restoring.get(provider); }
  /** A send already checked its Ollama selection. Reopening from history checks the recorded model. */
  async resume(id: string, settings: AssistantSettings, turnPermissionMode?: AssistantSettings["permissionMode"], launchModel?: OllamaSession) {
    if (typeof id !== "string") throw new Error("Invalid conversation selection.");
    const info = this.list().find(entry => entry.id === id);
    if (!info) throw new Error("Conversation was not found.");
    const provider = conversationProvider(info);
    if (this.connection.sdkFor(provider)) {
      const running = this.opening.get(id);
      if (running) return running;
      const open = this.restoreConversation(info, settings, turnPermissionMode, launchModel);
      this.opening.set(id, open);
      try { return await open; } finally { this.opening.delete(id); }
    }
    const pending = this.restoreConversation(info, settings, turnPermissionMode, launchModel);
    if (providerCli(provider) !== "copilot") return pending;
    this.restoring.set(provider, pending);
    try { return await pending; }
    finally { if (this.restoring.get(provider) === pending) this.restoring.delete(provider); }
  }
  private async restoreConversation(info: ConversationIndexEntry, settings: AssistantSettings, turnPermissionMode?: AssistantSettings["permissionMode"], launchModel?: OllamaSession) {
    const id = info.id, live = this.conversations.get(id);
    if (info.workflow && this.loaded.has(id) && live?.turns.some(turn => turn.items.some(({ question }) =>
      question?.status === "pending" || question?.status === "sending"))) return this.current(id);
    // Only this Host's memory can retain a user-approved elevation. The cwd index
    // is assistant-writable and is never authority for a stronger grant.
    const grants = ["read-only", "opened-folders", "full-access"];
    const stored = grants.indexOf(info.permissionMode ?? "");
    const restored = stored >= 0 && stored <= grants.indexOf(settings.permissionMode) ? info.permissionMode! : settings.permissionMode;
    const provider = conversationProvider(info);
    settings = { ...settings, provider, permissionMode: turnPermissionMode ?? this.conversations.get(id)?.permissionMode ?? restored };
    if (live && (compacting(live) || live.turns.some(turn => turn.status === "inProgress"))) return this.current(id);
    const acp = providerCli(provider) === "copilot" ? this.connection.acp(provider) : undefined;
    const local = provider === "ollama" ? launchModel ?? await this.ollamaLaunch(info, settings) : undefined;
    if (acp && !this.connection.sdkFor(provider) && !launchModel) {
      await this.prepareCopilotLaunch(local?.effort ?? info.copilotCliReasoningEffort ?? acp.reasoningEffort, { ...settings, provider }, local);
    }
    if (acp && this.loaded.has(id)) return this.current(id);
    const conversation: AssistantConversation = { ...info, supportsSteering: !acp || !!this.connection.sdkFor(provider), supportsCompaction: !acp || !!this.connection.sdkFor(provider), permissionMode: settings.permissionMode, turns: [], model: settings.model, reasoningEffort: settings.reasoningEffort,
      tokenUsage: this.conversations.get(id)?.tokenUsage, copilotUsage: this.conversations.get(id)?.copilotUsage };
    // Install before the RPC so token-usage notifications during resume are retained.
    const previous = this.recorded(id);
    this.reopening.set(conversation, previous);
    this.conversations.set(id, conversation);
    try {
      const loaded = await this.loadHistory(conversation, info, settings, local);
      // Codex history does not name the model of a turn: what this Host already knew stays.
      for (const turn of loaded.turns) {
        const model = turn.model ?? previous?.turns.find(known => known.id === turn.id)?.model;
        if (model) turn.model = model;
      }
      return loaded;
    }
    catch (error) {
      // Saving the empty stand-in would delete the question records Litzio owns.
      if (this.conversations.get(id) === conversation) {
        if (previous) this.conversations.set(id, previous); else this.conversations.delete(id);
      }
      throw error;
    } finally { this.reopening.delete(conversation); }
  }
  /** Empty stand-ins whose provider history is still loading → the conversation each replaces. */
  private reopening = new Map<AssistantConversation, AssistantConversation | undefined>();
  /** The conversation that holds the records, also while it is being reopened. */
  private recorded(id: string) {
    const live = this.conversations.get(id);
    return live && this.reopening.has(live) ? this.reopening.get(live) : live;
  }
  private async loadHistory(conversation: AssistantConversation, info: ConversationIndexEntry, settings: AssistantSettings, local?: OllamaSession) {
    const { id } = info, provider = conversationProvider(info);
    const acp = providerCli(provider) === "copilot" ? this.connection.acp(provider) : undefined;
    if (acp) {
      try {
        this.loaded.delete(id);
        const sessionId = info.copilotSessions?.at(-1) ?? id;
        if (sessionId !== id) this.replacements.set(id, sessionId);
        if (this.connection.sdkFor(provider)) {
          await this.loadCopilot(conversation, info, sessionId, local);
          this.loaded.add(id);
          this.latestInfo(conversation);
          this.restoreQuestions(conversation, info.questions);
          return conversation;
        }
        const session = await acp.restore({ sessionId, cwd: this.connection.cwd, mcpServers: this.mcp.servers(id) });
        conversation.model = session.models?.currentModelId ?? settings.model;
        conversation.copilot = copilotOptions(session, !!acp.ollama);
        const reasoning = copilotReasoning(session);
        if (conversation.copilot.reasoningEffortSource === "cli" && !COPILOT_EFFORTS.includes(info.copilotCliReasoningEffort ?? "")) throw new Error("This Copilot conversation has no saved CLI reasoning effort. Start a new conversation.");
        conversation.reasoningEffort = provider === "ollama" ? acp.reasoningEffort : reasoning?.currentValue ?? info.copilotCliReasoningEffort ?? settings.reasoningEffort;
        // Only a completed loadSession replay proves the CLI owns these user messages.
        for (const turn of conversation.turns) for (const item of turn.items) if (item.kind === "user") item.userMessageSource = "provider-history";
        this.loaded.add(id);
        this.latestInfo(conversation);
        this.restoreQuestions(conversation, info.questions);
        return conversation;
      } catch (error) {
        this.connection.sdkFor(provider)?.release(this.sessionId(id));
        this.loaded.delete(id);
        this.mcp.revokeConversation(id);
        if (provider === "copilot" && (error as { providerCode?: number }).providerCode === ACP_AUTH_REQUIRED) {
          this.recheck?.(provider);
          throw new Error(COPILOT_SIGN_IN);
        }
        throw error;
      }
    }
    const result = await this.codexReadOnly.open("thread/resume", { threadId: id, cwd: this.connection.cwd,
      approvalPolicy: settings.permissionMode === "full-access" ? "never" : "on-request", excludeTurns: true }, settings.permissionMode === "read-only");
    // Codex uses paginated histories; hydrate full turns rather than only the latest page.
    const turns: any[] = []; let cursor: string | null = null;
    do {
      const page: { data: any[]; nextCursor: string | null } = await this.connection.client.request("thread/turns/list", { threadId: id, cursor, sortDirection: "asc", itemsView: "full" });
      turns.push(...page.data); cursor = page.nextCursor;
    } while (cursor);
    conversation.turns = turns.map(turn => turnFrom(turn, "provider-history")); conversation.model = result.model ?? settings.model;
    conversation.reasoningEffort = result.reasoningEffort ?? settings.reasoningEffort;
    this.latestInfo(conversation);
    this.restoreQuestions(conversation, info.questions);
    this.conversations.set(id, conversation);
    this.loaded.add(id);
    return conversation;
  }
  private sdkCallbacks(provider: AiProvider, owner: () => string): Pick<Hooks, "permission" | "question"> {
    return {
      permission: async (request, invocation) => {
        const id = owner();
        if (invocation.sessionId !== this.sessionId(id)) return { kind: "user-not-available" };
        const result = await this.copilotPermission(provider, approval(id, request), invocation.requiresHumanApproval);
        return result.outcome.outcome === "selected" ? { kind: "approve-once" } : { kind: "reject", feedback: "The user did not approve this action." };
      },
      question: request => new Promise((resolve, reject) => {
        const id = owner(), turn = this.scopes.get(id)?.turnId;
        if (!turn) throw new Error("Question expired.");
        this.blockingCard(id, turn, request.requestId ?? randomUUID(), [{ id: "reply", header: "", question: request.question,
          isOther: request.allowFreeform !== false, isSecret: false, options: request.choices?.map(label => ({ label, description: "" })) ?? null }],
          answers => {
            const answer = answers.reply!.answers[0]!;
            resolve({ answer, wasFreeform: !request.choices?.includes(answer) });
          }, () => reject(new Error("Question expired.")), undefined, false);
      }),
    };
  }
  private sdkTranscript(conversation: AssistantConversation) {
    return transcript(conversation, update => this.copilotUpdate(conversationProvider(conversation), { sessionId: conversation.id, update }));
  }
  private async loadCopilot(conversation: AssistantConversation, info: ConversationIndexEntry, current: string, local?: OllamaSession) {
    const provider = conversationProvider(info), sdk = this.connection.sdkFor(provider)!, { id } = conversation;
    const session = await sdk.open(current, this.mcp.servers(id), this.sdkCallbacks(provider, () => id), local);
    const replaced = current !== session.id;
    if (replaced) this.replacements.set(id, session.id);
    const earlier = replaced ? info.copilotSessions ?? [id] : info.copilotSessions?.slice(0, -1) ?? [];
    const notice = (error: string) => conversation.turns.push({ id: randomUUID(), status: "completed", error, items: [] });
    for (const previous of earlier) {
      const events = await sdk.history(previous).catch(() => undefined);
      if (events?.length) events.forEach(this.sdkTranscript(conversation));
      else notice("Earlier messages are unavailable in Copilot.");
      notice("Copilot started a new session. It does not remember earlier messages.");
    }
    session.events.forEach(this.sdkTranscript(conversation));
    this.failCompactions(conversation, "The provider did not return a summary.");
    // A replayed summary is not a current usage report for any later exchange.
    const lastReport = [...session.events].reverse().find(event => !event.agentId &&
      (event.type === "session.compaction_complete" || event.type === "session.usage_info" || event.type === "user.message"));
    if (lastReport?.type === "user.message" && session.events.some(event => event.type === "session.compaction_complete")) delete conversation.tokenUsage;
    if (!sdk.has(session.id)) throw new Error("Copilot CLI disconnected.");
    conversation.copilot = session.copilot;
    conversation.model = session.model ?? "auto";
    conversation.reasoningEffort = session.effort ?? info.copilotCliReasoningEffort ?? "medium";
  }
  /** The conversation's model must still be in Ollama, never silently another one. */
  private async ollamaLaunch(info: ConversationIndexEntry, settings: AssistantSettings): Promise<OllamaSession> {
    const url = ollamaUrl(settings), model = info.ollamaModel ?? "";
    if (!(await ollamaModels(url)).includes(model)) throw new Error(`This conversation's model ${model} is not in Ollama.`);
    const details = await ollamaModel(url, model);
    const saved = info.copilotCliReasoningEffort;
    const effort = saved && details.supportedReasoningEfforts.some(value => value.reasoningEffort === saved) ? saved : details.defaultReasoningEffort;
    return { url, model, effort, supportsVision: details.supportsVision };
  }
  async send(input: AssistantConversationInput, defaults: AssistantSettings, workflow?: AssistantWorkflowOrigin, onDispatch?: (read?: Promise<boolean>) => void) {
    if (!input || typeof input.message !== "string" || (!input.message.trim() && !input.references?.length) ||
      typeof input.model !== "string" || typeof input.reasoningEffort !== "string" || !Array.isArray(input.folders)) throw new Error("Invalid conversation input.");
    const existing = input.id ? this.current(input.id) : undefined;
    if (input.provider !== undefined && !isAiProvider(input.provider)) throw new Error("Invalid AI provider.");
    if (input.permissionMode !== undefined && !["opened-folders", "read-only", "full-access"].includes(input.permissionMode)) throw new Error("Invalid permission mode.");
    if (existing && input.provider !== undefined && input.provider !== conversationProvider(existing)) throw new Error("Provider is locked after a conversation starts.");
    const provider = existing?.provider ?? input.provider ?? defaults.provider;
    if (!provider) throw new Error("Select an AI provider.");
    let settings = { ...defaults, provider,
      permissionMode: input.permissionMode ?? existing?.permissionMode ?? defaults.permissionMode };
    const referenceMode = existing?.turns.some(turn => turn.status === "inProgress") ? existing.permissionMode : settings.permissionMode;
    const skipped: string[] | undefined = referenceMode === "full-access" && !workflow && !existing?.workflow ? [] : undefined;
    let folders = checkedFolders(input.folders, this.access, skipped);
    const checkReferences = (mode: string | undefined, owner?: string) =>
      checkedReferences(input.references ?? [], folders, this.access, mode, this.attachments, owner, workflow);
    const initial = checkReferences(referenceMode, input.id);
    const document = checkedDocument(input.document, this.access);
    checkGroupsLimit([document, ...initial.references]);

    let conversation = input.id ? this.current(input.id) : undefined;
    const key = this.sendKey(settings.provider, input.id);
    if (conversation && compacting(conversation)) throw new Error("Wait for conversation summarization to finish.");
    if (this.pending.has(key)) throw new Error("A conversation request is already pending.");
    this.pending.set(key, settings.provider);
    // Steering an active turn starts no turn, so its failure writes no turn line.
    const steering = !!conversation?.turns.some(turn => turn.status === "inProgress");
    const attempt: SendAttempt = { stage: "prepare", session: conversation ? "continued" : "new", started: performance.now(), onDispatch };
    try {
      if (conversation && conversationProvider(conversation) !== settings.provider) throw new Error("Start a conversation with the selected provider.");
      const selected = input.skills === undefined ? [] : input.skills;
      if (!Array.isArray(selected) || selected.some(skill => !skill || typeof skill.name !== "string" || typeof skill.path !== "string")) throw new Error("Invalid skills.");
      const skills = selected.filter(skill => input.message.split(/\s+/).includes(`$${skill.name}`)).filter((skill, index, all) => all.findIndex(other => other.path === skill.path) === index).map(({ name, path }) => ({ name, path }));
      if (skills.length) {
        const catalog = await this.connection.skills(provider);
        if (skills.some(skill => !catalog.skills.some(active => active.name === skill.name && active.path === skill.path))) throw new Error("Selected skill is no longer active. Choose it again.");
      }
      if (providerCli(settings.provider) === "copilot") {
        return await this.sendCopilot({ ...input, skills }, document, settings, folders, initial.references, conversation, attempt, key, workflow, skipped);
      }
      // The ACP path already prepares the environment in models() before creating or checking a session.
      this.connection.environment();
      await this.connection.relaunchUpdated(settings.provider, this.busy(settings.provider, key));
      if (conversation && !this.loaded.has(conversation.id)) { attempt.stage = "resume"; attempt.session = "resumed"; conversation = await this.resume(conversation.id, settings, settings.permissionMode); attempt.stage = "prepare"; }
      const active = conversation?.turns.find(turn => turn.status === "inProgress");
      if (active && (input.model !== conversation!.model || input.reasoningEffort !== conversation!.reasoningEffort)) throw new Error("Model and reasoning effort are locked while running.");
      if (!active) {
        const models = await this.connection.models(settings.provider);
        const model = models.models.find(model => model.model === input.model);
        if (!model) throw new AssistantModelUnavailable("Invalid AI model or reasoning effort.");
        if (!model.supportedReasoningEfforts.some(effort => effort.reasoningEffort === input.reasoningEffort)) throw new Error("Invalid AI model or reasoning effort.");
      }
      if (!conversation) {
        attempt.stage = "session";
        const result = await this.codexReadOnly.open("thread/start", { model: input.model, cwd: this.connection.cwd,
          approvalPolicy: settings.permissionMode === "full-access" ? "never" : "on-request", ephemeral: false, dynamicTools: this.tools }, settings.permissionMode === "read-only");
        conversation = { id: result.thread.id, supportsSteering: true, supportsCompaction: true, ...(workflow ? { workflow } : {}),
          title: workflow ? workflowTitle(workflow) : (input.message.trim() || [...initial.references, ...skills].map(file => file.name).join(", ")).slice(0, ASSISTANT.conversationTitleLimit), folders, createdAt: Date.now(), updatedAt: Date.now(),
          turns: [], provider: settings.provider, permissionMode: settings.permissionMode, model: input.model, reasoningEffort: input.reasoningEffort };
        this.conversations.set(conversation.id, conversation);
        this.loaded.add(conversation.id);
        this.save(conversation);
      }
      const permissionMode = active ? conversation!.permissionMode : settings.permissionMode;
      if (permissionMode === "full-access") folders = checkedFolders(folders, this.access, skipped);
      else if (skipped) folders = checkedFolders(input.folders, this.access); // The active full-access turn ended during preparation.
      const { references } = checkReferences(permissionMode, conversation.id);
      // Keep all injected text inside the envelope: Codex may flatten text inputs in history.
      const context = { permissionMode, conversationId: conversation?.id, userMessage: input.message, ...(input.submissionId ? { submissionId: input.submissionId } : {}), document: document ?? null,
        folders: !document && permissionMode !== "read-only" ? folders : undefined, references: [...references, ...skills.map(skill => ({ ...skill, kind: "skill" }))] };
      const messages: object[] = [{ type: "text", text: input.message, text_elements: [] }, { type: "text", text: CONTEXT + JSON.stringify(context), text_elements: [] }];
      messages.push(...skills.map(skill => ({ type: "skill", name: skill.name, path: skill.path })));
      messages.push(...references.filter(file => /\.(png|jpe?g|webp|gif)$/i.test(file.path)).map(file => ({ type: "localImage", path: file.path })));
      if (active) {
        this.dispatch(input, conversation);
        onDispatch?.();
        await this.connection.client.request("turn/steer", { threadId: conversation.id, expectedTurnId: active.id, input: messages });
      } else {
        // Until Codex accepts the first turn there is no saved thread to resume.
        if (conversation.turns.length) {
          try { await this.codexReadOnly.prepare(conversation.id, permissionMode === "read-only", permissionMode === "full-access" ? "never" : "on-request"); }
          catch (error) { this.loaded.delete(conversation.id); throw error; }
        }
        if (input.permissionMode !== undefined && input.permissionMode !== conversation.permissionMode) delete conversation.permissionFallback;
        conversation.model = input.model; conversation.reasoningEffort = input.reasoningEffort; conversation.permissionMode = settings.permissionMode;
        // A writable OS temp folder keeps Windows PowerShell out of ConstrainedLanguage,
        // where Codex cannot switch shell output to UTF-8 (#2234).
        const start = (permissions?: string) => {
          const { workflowSources } = checkReferences(settings.permissionMode, conversation!.id);
          this.scopes.set(conversation!.id, { folders: documentFolders(folders, settings.permissionMode, this.access), permissionMode: settings.permissionMode, access: this.access, workflowSources });
          const writableRoots = [...folders];
          const directory = settings.permissionMode === "opened-folders" && this.plugins?.authoringPath();
          if (directory) writableRoots.push(directory);
          context.permissionMode = settings.permissionMode;
          messages[1] = { type: "text", text: CONTEXT + JSON.stringify(context), text_elements: [] };
          this.dispatch(input, conversation!);
          onDispatch?.();
          const sandboxPolicy = settings.permissionMode === "full-access" ? { type: "dangerFullAccess" } :
            settings.permissionMode === "opened-folders" ? { type: "workspaceWrite", writableRoots, networkAccess: true,
              excludeTmpdirEnvVar: false, excludeSlashTmp: true } : { type: "readOnly", networkAccess: false };
          return this.connection.client.request("turn/start", { threadId: conversation!.id, input: messages,
            cwd: this.connection.cwd, model: input.model, effort: input.reasoningEffort, summary: "auto",
            approvalPolicy: settings.permissionMode === "full-access" ? "never" : "on-request",
            ...(permissions ? { permissions } : { sandboxPolicy }) });
        };
        const turnsBeforeStart = conversation.turns.length;
        attempt.stage = "turn";
        let result;
        const permissions = permissionMode === "read-only" ? this.codexReadOnly.permission(conversation.id) : undefined;
        try { result = await start(permissions); }
        catch (error) {
          // This explicit configuration rejection means the turn was not admitted.
          if (conversation.turns.length !== turnsBeforeStart || conversation.turns.some(turn => turn.status === "inProgress")) throw error;
          const reduce = settings.permissionMode === "full-access" && fullAccessRejected((error as Error).message);
          if (!reduce && !(permissions && profileRejected(error))) throw error;
          // A failed fallback preflight is a rejection. Only the next RPC makes delivery uncertain again.
          const submission = input.submissionId && this.submissions.get(input.submissionId);
          if (submission) submission.dispatched = false;
          if (reduce) {
            settings = { ...settings, permissionMode: "opened-folders" };
            conversation.permissionMode = "opened-folders";
            conversation.permissionFallback = true;
            folders = checkedFolders(folders, this.access, skipped);
            if (context.folders) context.folders = folders;
            conversation.folders = folders;
            this.save(conversation);
          }
          result = await start();
        }
        const scope = this.scopes.get(conversation.id); if (scope) scope.turnId = result.turn.id;
        if (!conversation.turns.some(turn => turn.id === result.turn.id)) conversation.turns.push(turnFrom(result.turn));
        // A reroute can be reported before the start is answered.
        conversation.turns.find(turn => turn.id === result.turn.id)!.model ??= input.model;
        this.turnStarted(conversation, result.turn.id, attempt);
      }
      conversation.skippedFolders = skipped?.length ? skipped : undefined;
      conversation.folders = folders; conversation.updatedAt = Date.now(); delete conversation.archivedAt;
      this.save(conversation);
      return conversation;
    } catch (error) {
      const { providerCode, unavailable } = error as { providerCode?: number; unavailable?: string };
      const signedOut = settings.provider === "copilot" && providerCode === ACP_AUTH_REQUIRED;
      if (!steering && !attempt.admitted) {
        const id = conversation?.id ?? attempt.conversation;
        const reason = signedOut ? "signed-out" : settings.provider === "ollama" && unavailable && ["unreachable", "no-models", "cli-missing"].includes(unavailable) ? unavailable : "unavailable";
        const fields = attempt.stage === "check" ? `error=${reason}` : error instanceof AssistantModelUnavailable ? "error=model-unavailable" : errorFields(error);
        this.connection.log(`assistant turn failed provider=${settings.provider} ${id ? conversationField(id) : "session=new"} stage=${attempt.stage} ${fields} elapsedMs=${Math.round(performance.now() - attempt.started)}`);
      }
      if (conversation && !conversation.turns.some(turn => turn.status === "inProgress")) this.scopes.delete(conversation.id);
      if (error instanceof AssistantModelUnavailable) throw error;
      // The CLI's first run used up its limit: checking again by itself would wait as long again.
      if ((error as { firstRunTimedOut?: boolean }).firstRunTimedOut) throw error;
      if (providerCli(settings.provider) === "copilot" && !steering && (attempt.stage !== "prepare" || providerCode !== undefined)) {
        this.recheck?.(settings.provider);
      }
      if (signedOut) throw new Error(COPILOT_SIGN_IN);
      throw new Error(permissionError((error as Error).message));
    } finally { this.pending.delete(key); }
  }
  private async requestQuestion(conversation: AssistantConversation, turn: AssistantConversationTurn, callId: string, input: any) {
    const result = (accepted: boolean, error?: string) => ({ success: accepted, contentItems: [{ type: "inputText", text: JSON.stringify({ accepted, questionId: `question-${callId}`, ...(error ? { error } : {}) }) }] });
    if (typeof callId !== "string" || !callId.trim()) return result(false, "Invalid question call ID.");
    if (!input || Object.keys(input).some(key => !["questions"].includes(key)) || !Array.isArray(input.questions) || input.questions.some((q: any) => !q || Object.keys(q).some(key => !["title", "options"].includes(key)))) return result(false, "Invalid question input.");
    const item = itemFrom({ type: "agentMessage", id: `question-${callId}`, text: "", delivery: "async", questions: input.questions.map((q: any) => ({ ...q, options: q.options ?? null })) }, "provider-live", turn.id)!;
    const question = item.question!;
    if (question.status !== "pending") return result(false, "Invalid question input.");
    turn.items.push(item); this.refreshQuestion(conversation);
    try { this.save(conversation); return result(true); }
    catch (error) {
      question.status = "unknown"; question.error = (error as Error).message;
      this.refreshQuestion(conversation);
      return result(false, question.error);
    }
  }
  async close() {
    this.closed = true;
    this.fileChanges.clear();
    for (const conversation of this.conversations.values()) this.expireQuestion(conversation);
    this.attachments.discardDrafts();
    this.mcp.close();

  }
  private expireQuestion(conversation: AssistantConversation, turnId?: string, requestId?: string | number, includeAsync = false) {
    let changed = false;
    for (const item of conversation.turns.flatMap(turn => turn.items)) {
      const q = item.question;
      if (q?.status !== "pending" || !includeAsync && q.delivery !== "blocking" || turnId !== undefined && q.turnId !== turnId || requestId !== undefined && q.requestId !== requestId) continue;
      q.status = "expired"; changed = true;
      const key = this.answerKey(conversation.id, q.turnId, q.requestId);
      this.answers.delete(key);
      try { this.cancellations.get(key)?.(); } catch { /* Provider already disconnected. */ }
      this.cancellations.delete(key); this.validators.delete(key);
    }
    this.refreshQuestion(conversation);
    return changed;
  }
  expireProviderQuestions(provider: AssistantSettings["provider"]) {
    for (const conversation of this.conversations.values()) if (!conversation.workflow && conversationProvider(conversation) === provider && this.expireQuestion(conversation)) this.save(conversation);
  }
  answer(id: string, turnId: string, requestId: string | number, answers: AssistantUserInputAnswers) {
    const conversation = this.current(id), question = conversation.turns.find(turn => turn.id === turnId)?.items.find(item => item.question?.requestId === requestId)?.question;
    const key = this.answerKey(id, turnId, requestId), respond = this.answers.get(key);
    if (!question || question.status !== "pending" || question.delivery === "blocking" && !respond) throw new Error("Question expired.");
    if (!validQuestionAnswers(question, answers)) throw new Error("Invalid question answers.");
    if (question.delivery === "async") {
      if (this.awaitsTurnEnd(conversation)) throw new Error("Wait for the assistant response to finish.");
      return this.answerAsync(conversation, question, answers);
    }
    this.validators.get(key)?.(answers);
    question.status = "answered";
    question.answers = recordedAnswers(question, answers);
    this.answers.delete(key); this.cancellations.delete(key); this.validators.delete(key); this.refreshQuestion(conversation);
    try { respond!(answers); this.save(conversation); }
    catch (error) { question.status = "unknown"; question.error = (error as Error).message; throw error; }
    return conversation;
  }
  /** ACP has no steering: a follow-up message, and so an async answer, waits for the running turn to end. */
  private awaitsTurnEnd(conversation: AssistantConversation) {
    return conversation.supportsSteering === false && conversation.turns.some(turn => turn.status === "inProgress");
  }
  private async answerAsync(conversation: AssistantConversation, question: AssistantQuestionRecord, answers: AssistantUserInputAnswers) {
    const { id } = conversation, { turnId, requestId } = question;
    let dispatched = false, read: Promise<boolean> | undefined;
    const settle = (status: AssistantQuestionRecord["status"], error?: string) => {
      // The send may have reopened the conversation, which replaces its question records.
      const live = this.recorded(id) ?? conversation;
      const reopened = live.turns.find(turn => turn.id === turnId)?.items.find(item => item.question?.requestId === requestId)?.question;
      for (const record of new Set([question, reopened ?? question])) {
        record.status = status;
        if (status === "pending") delete record.answers; else record.answers = recordedAnswers(record, answers);
        if (error === undefined) delete record.error; else record.error = error;
      }
      this.refreshQuestion(live); this.save(live);
      return live;
    };
    try {
      settle("sending");
      const message = QUESTION_ANSWER_CONTEXT + JSON.stringify({ requestId, turnId, questions: question.questions, answers });
      await this.send({ id, message, folders: conversation.folders, model: conversation.model, reasoningEffort: conversation.reasoningEffort },
        { provider: conversationProvider(conversation), permissionMode: conversation.permissionMode ?? "read-only", model: conversation.model, reasoningEffort: conversation.reasoningEffort,
          ...(conversation.provider === "ollama" && !conversation.turns.some(turn => turn.status === "inProgress") ? { ollamaUrl: this.connection.ollamaUrl() } : {}) },
        undefined, receipt => { dispatched = true; read = receipt; });
      if (!read) return settle("answered");
      // An immediate send may be acknowledged before the CLI consumes it. Keep the card
      // in flight without blocking another send or the Stop button.
      void read.then(received => settle(received ? "answered" : "unknown")).catch(() => {});
      return conversation;
    } catch (error) {
      // An answer that never left the Host stays answerable. After dispatch its delivery is uncertain; never replay it.
      try { if (dispatched) settle("unknown", (error as Error).message); else settle("pending"); }
      catch { /* Keep the in-memory state. */ }
      throw error;
    }
  }
  async compact(id: string, settings: AssistantSettings) {
    if (this.pending.has(id) || this.opening.has(id)) throw new Error("A conversation request is already pending.");
    const conversation = this.loaded.has(id) ? this.current(id) : await this.resume(id, settings);
    const provider = conversationProvider(conversation), sdk = this.connection.sdkFor(provider);
    if (!canCompact(conversation) || provider !== "codex" && !sdk) throw new Error("Conversation cannot be summarized.");
    if (this.conversations.get(id) !== conversation || this.pending.has(id) || this.reopening.has(conversation) || compacting(conversation) || conversation.turns.some(turn => turn.status === "inProgress"))
      throw new Error("Wait for the assistant response to finish.");
    // Reserve the conversation before the first provider call, including before Codex assigns its turn id.
    const item: AssistantConversationItem = { id: randomUUID(), kind: "compaction", status: "inProgress", text: "" };
    const turn: AssistantConversationTurn = { id: "compact:" + item.id, status: "inProgress", items: [item] };
    conversation.turns.push(turn);
    const fail = (error: unknown) => {
      if (turn.status !== "inProgress") return;
      if (item.status === "stopping" || item.status === "interrupted") {
        item.status = turn.status = "interrupted";
        return;
      }
      item.text = error instanceof Error ? error.message : String(error);
      item.status = /nothing to compact|no (?:applicable )?history|not enough messages/i.test(item.text) ? "empty" : "failed";
      turn.status = item.status === "empty" ? "completed" : "failed";
    };
    if (sdk) {
      const before = conversation.tokenUsage;
      void sdk.compact(this.sessionId(id), this.sdkTranscript(conversation)).then(result => {
        if (turn.status !== "inProgress") return;
        if (result.success) {
          const usage = result.contextWindow;
          if (usage) conversation.tokenUsage = { used: usage.currentTokens, limit: usage.tokenLimit };
          else if (conversation.tokenUsage === before) delete conversation.tokenUsage;
          item.status = result.messagesRemoved || result.summaryContent || item.status === "completed" ? "completed" : "empty";
        } else if (item.status === "stopping") item.status = "interrupted";
        else if (item.status === "inProgress") item.status = "failed";
        turn.status = item.status === "failed" || item.status === "interrupted" ? item.status : "completed";
      }).catch(fail);
    } else {
      try { await this.connection.client.request("thread/compact/start", { threadId: id }); }
      catch (error) { fail(error); }
    }
    return conversation;
  }

  async interrupt(id: string) {
    const conversation = this.current(id), turn = conversation.turns.find(turn => turn.status === "inProgress");
    if (turn && compactionOnly(turn)) {
      const sdk = this.connection.sdkFor(conversationProvider(conversation));
      if (sdk) {
        const { aborted } = await sdk.abortCompaction(this.sessionId(id));
        if (aborted && turn.status === "inProgress") turn.items[0]!.status = "stopping";
      } else if (turn.id.startsWith("compact:")) turn.items[0]!.status = "stopping";
      else await this.connection.client.request("turn/interrupt", { threadId: id, turnId: turn.id });
      return conversation;
    }
    this.expireQuestion(conversation, undefined, undefined, !!conversation.workflow);
    this.save(conversation);

    const provider = conversationProvider(conversation);
    if (turn && providerCli(provider) === "copilot") {
      this.mcp.endTurn(id);
      const sdk = this.connection.sdkFor(provider);
      if (sdk) {
        this.scopes.delete(id);
        sdk.stop(this.sessionId(id));
      } else {
        const acp = this.connection.acp(provider), client = await acp.connect();
        await acp.call(() => client.cancel({ sessionId: this.sessionId(id) }));
      }
    } else if (turn) await this.connection.client.request("turn/interrupt", { threadId: id, turnId: turn.id });
    return conversation;
  }
  private copilotMessage(conversation: AssistantConversation, input: AssistantConversationInput, document: AssistantConversationInput["document"],
    permissionMode: AssistantSettings["permissionMode"], folders: string[], references: ReturnType<typeof checkedReferences>["references"], sdk: boolean) {
    const images = this.attachments.images(references);
    const skills = input.skills ?? [];
    references = [...references, ...skills.map(skill => ({ ...skill, kind: "skill" }))];
    const attachments = [...images.map(image => ({ ...image, type: "blob" as const })),
      ...skills.map(skill => ({ type: "file" as const, path: skill.path, displayName: skill.name }))];
    const context = { permissionMode, conversationId: conversation.id, userMessage: input.message, ...(input.submissionId ? { submissionId: input.submissionId } : {}), document: document ?? null,
      folders: !document && permissionMode !== "read-only" ? folders : undefined, references };
    const item: AssistantConversationItem = { id: randomUUID(), kind: "user", userMessageSource: "host",
      ...(input.submissionId ? { submissionId: input.submissionId } : {}), text: input.message, references: references.map(shownReference) };
    const questionAnswer = questionAnswerFrom(input.message);
    if (questionAnswer) {
      item.questionAnswer = questionAnswer;
      this.validateQuestionAnswer(item, conversation.turns.flatMap(turn => turn.items.map(item => item.question)));
    }
    const guide = "Use request_litzio_user_input through the Litzio Host MCP server for structured questions.";
    const instruction = skills.length ? " Read and follow the selected SKILL.md files listed as skill references before responding." : "";
    const prompt = guide + instruction + (sdk ? "" : " Native ACP question extensions are not supported.") + "\nUser message:\n" + input.message + "\n\n" + CONTEXT + JSON.stringify(context);
    return { item, prompt, images, attachments };
  }
  private async sendCopilot(input: AssistantConversationInput, document: AssistantConversationInput["document"], settings: AssistantSettings & { provider: AiProvider }, folders: string[], initialReferences: ReturnType<typeof checkedReferences>["references"], conversation: AssistantConversation | undefined, attempt: SendAttempt, key: string, workflow?: AssistantWorkflowOrigin, skipped?: string[]) {
    const acp = this.connection.acp(settings.provider), sdk = this.connection.sdkFor(settings.provider);
    const active = conversation?.turns.find(turn => turn.status === "inProgress");
    if (conversation && active) {
      if (!sdk) throw new Error("Stop the Copilot response before sending another message.");
      if (input.model !== conversation.model || input.reasoningEffort !== conversation.reasoningEffort) throw new Error("Model and reasoning effort are locked while running.");
      const mode = conversation.permissionMode ?? "read-only";
      const scope = checkedFolders(conversation.folders, this.access, skipped);
      const { references: files } = checkedReferences(input.references ?? [], scope, this.access, mode, this.attachments, conversation.id);
      const { item, prompt, attachments } = this.copilotMessage(conversation, input, document, mode, scope, files, true);
      await sdk.steer(this.sessionId(conversation.id), { prompt, attachments }, read => {
        this.dispatch(input, conversation!);
        attempt.onDispatch?.(read);
        active.items.push(item);
        void read.then(received => {
          if (received) item.userMessageSource = "provider-live";
          else if (item.questionAnswer) active.items = active.items.filter(row => row !== item);
        });
      }).catch(error => {
        // A rejected send returns to the composer. Keep accepted text even if stopped before read.
        active.items = active.items.filter(row => row !== item);
        throw error;
      });
      conversation.updatedAt = Date.now();
      this.save(conversation);
      return conversation;
    }
    // Read the Ollama address once: validation and launch use the address this send started with.
    const ollama = settings.provider === "ollama" ? ollamaUrl(settings) : undefined;
    attempt.stage = "check";
    const catalog = await this.connection.models(settings.provider, {
      settings: { ...settings, model: input.model, reasoningEffort: input.reasoningEffort },
      prepare: conversation ? undefined : () => this.prepareSession(settings.provider),
    }, ollama, ollama ? input.model : undefined);
    attempt.stage = "prepare";
    const selected = catalog.models.find(model => model.model === input.model);
    if (!selected) throw new AssistantModelUnavailable("Invalid Copilot model.");
    if (input.mode !== undefined && !catalog.copilot?.modes.some(mode => mode.id === input.mode)) throw new Error("Invalid Copilot session mode.");
    const source = conversation?.copilot?.reasoningEffortSource ?? catalog.copilot?.reasoningEffortSource;
    // Ollama effort choices come from /api/show, including the fixed off value.
    const launchEffort = source === "cli" || !!ollama;
    if (ollama && !selected.supportedReasoningEfforts.some(value => value.reasoningEffort === input.reasoningEffort)) input = { ...input, reasoningEffort: selected.defaultReasoningEffort };
    if (!ollama && launchEffort && !COPILOT_EFFORTS.includes(input.reasoningEffort)) throw new Error("Invalid Copilot reasoning effort.");
    if (source === "cli" && !ollama && conversation && conversation.reasoningEffort !== input.reasoningEffort) throw new Error("Start a new conversation to change Copilot reasoning effort.");
    const effort = launchEffort ? input.reasoningEffort : acp.reasoningEffort;
    const fullAccess = settings.permissionMode === "full-access";
    const local = ollama ? { url: ollama, model: input.model, supportsVision: selected.supportsVision, effort } : undefined;
    if (!sdk) await this.prepareCopilotLaunch(effort, settings, local);
    await this.connection.relaunchUpdated(settings.provider, this.busy(settings.provider, key));
    if (conversation && !this.loaded.has(conversation.id)) {
      // A running ACP process already owns the session and its MCP endpoint.
      // Retain the snapshot object held by callers while rebuilding provider-owned content.
      const previous = conversation;
      // Also after a relaunch for another model or launch setting, which unloads the conversation.
      attempt.stage = "resume"; attempt.session = "resumed";
      const restored = await this.resume(previous.id, settings, settings.permissionMode, local);
      // Some ACP implementations replay no history; retain the admitted snapshot then.
      if (!restored.turns.length) restored.turns = previous.turns;
      Object.assign(previous, restored);
      conversation = previous; this.conversations.set(previous.id, previous);
    }
    attempt.stage = "prepare";
    const client = sdk ? undefined : await acp.connect();
    let prepared = !conversation ? this.prepared.get(settings.provider) : undefined;
    if (prepared && (!prepared.skills || prepared.skills !== this.connection.skillSnapshot())) {
      this.discardPrepared(settings.provider);
      prepared = undefined;
    }
    if (prepared) this.prepared.delete(settings.provider);
    const lease = conversation ? this.mcp.lease(conversation.id) : prepared?.lease ?? this.mcp.create();
    try {
      if (!conversation) {
        attempt.stage = "session";
        const created = sdk ? await sdk.open(undefined, lease.servers, this.sdkCallbacks(settings.provider, () => conversation!.id), local ?? input.model) : undefined;
        const session = created ? undefined : prepared?.session ?? acp.remember(await acp.call(() => client!.newSession({ cwd: this.connection.cwd, mcpServers: lease.servers }), true));
        conversation = { id: created?.id ?? session!.sessionId, supportsSteering: !!sdk, supportsCompaction: !!sdk, provider: settings.provider, ...(workflow ? { workflow } : {}),
          title: workflow ? workflowTitle(workflow) : (input.message.trim() || initialReferences.map(file => file.name).join(", ")).slice(0, ASSISTANT.conversationTitleLimit),
          folders, createdAt: Date.now(), updatedAt: Date.now(), permissionMode: settings.permissionMode, turns: [], model: input.model, reasoningEffort: input.reasoningEffort, copilot: created?.copilot ?? copilotOptions(session!, !!acp.ollama) };
        this.conversations.set(conversation.id, conversation); this.loaded.add(conversation.id);
        attempt.conversation = conversation.id;
      }
      attempt.stage = "configure";
      const id = conversation.id;
      this.mcp.bind(lease, id);
      const sessionId = this.sessionId(id);
      if (sdk) {
        const mode = input.mode ?? "agent";
        if (local && sdk.needsReopen(sessionId, local)) {
          await sdk.open(sessionId, lease.servers, this.sdkCallbacks(settings.provider, () => id), local);
        }
        const effort = local?.effort ?? (selected.supportedReasoningEfforts.length ? input.reasoningEffort : undefined);
        if (!local && effort !== undefined && !selected.supportedReasoningEfforts.some(e => e.reasoningEffort === effort)) throw new Error("Invalid Copilot reasoning effort for this session.");
        await sdk.configure(sessionId, input.model, effort, mode);
        conversation.copilot = { ...catalog.copilot!, currentMode: mode };
      } else await this.configureAcp(acp, client!, conversation, input, source, fullAccess);
      if (settings.permissionMode === "full-access") folders = checkedFolders(folders, this.access, skipped);
      const { references, workflowSources } = checkedReferences(input.references ?? [], folders, this.access, settings.permissionMode, this.attachments, id, workflow);
      const { item, prompt, images, attachments } = this.copilotMessage(conversation, input, document, settings.permissionMode, folders, references, !!sdk);
      // GitHub Copilot over the SDK names the model of each answer. Elsewhere the chosen one answers.
      const model = sdk && !local ? undefined : answeringModel(input.model);
      const turn: AssistantConversationTurn = { id: randomUUID(), status: "inProgress", items: [item], ...(model ? { model } : {}) };
      this.dispatch(input, conversation);
      // From here the turn is recorded as running, so a failure no longer counts as unsent.
      attempt.onDispatch?.();
      conversation.turns.push(turn); conversation.model = input.model; conversation.reasoningEffort = sdk ? input.reasoningEffort : copilotReasoning(acp.sessions.get(sessionId)!)?.currentValue ?? input.reasoningEffort;
      conversation.skippedFolders = skipped?.length ? skipped : undefined;
      if (!input.id || this.shellGrants.get(id) !== settings.permissionMode) this.shellGrants.delete(id);
      conversation.folders = folders; conversation.updatedAt = Date.now(); conversation.permissionMode = settings.permissionMode; delete conversation.archivedAt;
      lease.turnId = turn.id;
      this.scopes.set(id, { folders: documentFolders(folders, settings.permissionMode, this.access), access: this.access, permissionMode: settings.permissionMode, turnId: turn.id, workflowSources });
      this.save(conversation, sdk ? sessionId : undefined);
      this.turnStarted(conversation, turn.id, attempt);
      // ACP prompt resolves at turn completion; return the snapshot immediately for existing panel polling.
      const failedPrompt = (message: string) => {
        turn.status = "failed"; turn.error = message;
        // Turn completion failure does not revoke admission.
      };
      const response = sdk
        ? sdk.send(sessionId, { prompt, mode: "immediate", clientTurnId: turn.id, attachments },
          { event: this.sdkTranscript(conversation), waiting: () => !!conversation!.userInput })
          .then(status => ({ stopReason: status === "completed" ? "end_turn" : "cancelled", usage: undefined }))
        : Promise.resolve().then(() => client!.prompt({ sessionId, prompt: [{ type: "text", text: prompt }, ...images] }));
      void response.then(result => {
        if (result.usage) {
          const { totalTokens, inputTokens, outputTokens, thoughtTokens, cachedReadTokens, cachedWriteTokens } = result.usage;
          conversation!.copilotUsage = { ...conversation!.copilotUsage, prompt: { totalTokens, inputTokens, outputTokens, thoughtTokens, cachedReadTokens, cachedWriteTokens } };
        }
        if (turn.status === "inProgress") {
          turn.status = result.stopReason === "cancelled" ? "interrupted" : result.stopReason === "end_turn" ? "completed" : "failed";
          if (turn.status === "failed") failedPrompt(`Copilot stopped: ${result.stopReason}`);
        }
        this.turnEnded(id, turn.id, turn.status, `stage=response error=${token(result.stopReason)}`);
      }, error => {
        failedPrompt(settings.provider === "copilot" && error?.code === ACP_AUTH_REQUIRED && /authenticat|sign in|log in/i.test(error?.message)
          ? COPILOT_SIGN_IN : typeof error?.message === "string" ? error.message : String(error));
        this.recheck?.(settings.provider);
        this.turnEnded(id, turn.id, "failed", `stage=response ${errorFields(error)}`);
      }).finally(() => {

        if (sdk && !sdk.has(sessionId) && this.sessionId(id) === sessionId) {
          this.failCompactions(conversation!, "The provider did not return a summary.");
          this.loaded.delete(id);
          this.mcp.revoke(lease);
        }
        if (lease.turnId === turn.id) lease.turnId = undefined;
        if (this.scopes.get(id)?.turnId === turn.id) this.scopes.delete(id);
        if (this.expireQuestion(conversation!, turn.id)) this.saveFromProviderEvent(conversation!);
      });
      return conversation;
    } catch (error) {
      // A failed rebind leaves no session. Keep a still-loaded endpoint idle for a corrected send.
      if (sdk && conversation && !attempt.admitted && (!input.id || !sdk.has(this.sessionId(conversation.id)) || /\bSession not found\b/i.test(String(error)))) {
        sdk.release(this.sessionId(conversation.id), !!input.id);
        this.loaded.delete(conversation.id);
        if (!input.id) this.conversations.delete(conversation.id);
        this.mcp.revoke(lease);
      } else if (!lease.conversationId) this.mcp.revoke(lease);
      else lease.turnId = undefined;
      if (/invalid model|unknown model|model (?:is )?(?:not found|unavailable)/i.test((error as Error).message)) {
        throw new AssistantModelUnavailable("Invalid Copilot model.");
      }
      throw error;
    }
  }
  private async configureAcp(acp: ReturnType<ProviderConnections["acp"]>, client: Awaited<ReturnType<typeof acp.connect>>,
    conversation: AssistantConversation, input: AssistantConversationInput, source: string | undefined, fullAccess: boolean) {
    const id = this.sessionId(conversation.id);
    const session = acp.sessions.get(id)!;
    const modelOption = copilotModelOption(session);
    try {
      if (modelOption) await acp.setOption(client, session, modelOption.id, input.model);
      else if (session.models?.currentModelId !== input.model) {
        // The legacy setter returns no model state. Do not reuse an earlier value after a change.
        if (session.models) session.models.currentModelId = "";
        await acp.call(() => client.unstable_setSessionModel({ sessionId: id, modelId: input.model }));
      }
      conversation.model = input.model;
      const reasoning = copilotReasoning(session);
      if (reasoning) {
        if (!copilotChoices(reasoning).some(value => value.value === input.reasoningEffort)) throw new Error("Invalid Copilot reasoning effort for this session.");
        await acp.setOption(client, session, reasoning.id, input.reasoningEffort);
      } else if (!modelOption && source === "cli" && acp.reasoningEffort !== input.reasoningEffort) throw new Error("Start a new conversation to change Copilot reasoning effort.");
      const options = copilotOptions(session, !!acp.ollama);
      const mode = input.mode ?? options.modes.find(mode => /(?:^|#)agent$/.test(mode.id))?.id;
      if (mode) {
        if (!options.modes.some(value => value.id === mode)) throw new Error("Invalid Copilot session mode.");
        if (options.currentMode !== mode) {
          // Only the provider's mode notification or config response supplies the current value.
          if (session.modes) session.modes.currentModeId = "";
          const modeConfig = session.configOptions?.find(option => option.category === "mode");
          if (modeConfig?.type === "select") modeConfig.currentValue = "";
          await acp.call(() => client.setSessionMode({ sessionId: id, modeId: mode }));
        }
      }
      // Paseo's Allow All is Agent/Plan plus allow_all=on, not an autopilot mode.
      await acp.setAllowAll(client, session, fullAccess ? "on" : "off");
    } finally {
      // A successful model change is real even if a later setting is rejected.
      // Keep polling truthful so the user can choose from the new model's options.
      conversation.copilot = copilotOptions(session, !!acp.ollama);
      conversation.reasoningEffort = copilotReasoning(session)?.currentValue ?? conversation.reasoningEffort;
    }
  }
  private async prepareCopilotLaunch(effort: string, settings: AssistantSettings & { provider: AiProvider }, ollama: CopilotOllama | undefined) {
    const acp = this.connection.acp(settings.provider);
    if ((acp.reasoningEffort !== effort || !sameOllama(acp.ollama, ollama)) && [...this.conversations.values()].some(value => conversationProvider(value) === settings.provider && value.turns.some(turn => turn.status === "inProgress"))) throw new Error("Stop the Copilot response before changing launch settings.");
    await acp.useLaunchSettings(effort, ollama);
  }
  private blockingCard(id: string, turnId: string, requestId: string | number, questions: AssistantQuestionRecord["questions"], respond: (answers: AssistantUserInputAnswers) => void, cancel: () => void, validate?: (answers: AssistantUserInputAnswers) => unknown, approval = true) {
    const conversation = this.current(id), turn = conversation.turns.find(t => t.id === turnId && t.status === "inProgress");
    const key = this.answerKey(id, turnId, requestId);
    if (!turn || this.answers.has(key)) throw new Error("Invalid or inactive approval request.");
    const question: AssistantQuestionRecord = { requestId, turnId, questions, delivery: "blocking", status: "pending", approval };
    turn.items.push({ id: `approval-${typeof requestId}-${requestId}`, kind: "question", text: "", question });
    this.answers.set(key, respond); this.cancellations.set(key, cancel);
    if (validate) this.validators.set(key, validate);
    this.refreshQuestion(conversation); this.save(conversation);
  }
  /** `provider` owns the CLI connection the request came from; another provider's session is never active there. */
  private copilotPermission(provider: AiProvider, request: RequestPermissionRequest, manual = false): RequestPermissionResponse | Promise<RequestPermissionResponse> {
    const scope = this.scopes.get(request.sessionId), tool = request.toolCall, conversation = this.conversations.get(request.sessionId);
    const active = !!conversation && conversationProvider(conversation) === provider && conversation.turns.some(turn => turn.id === scope?.turnId && turn.status === "inProgress");
    if (!active || !scope) return { outcome: { outcome: "cancelled" } };
    const fullAccess = scope.permissionMode === "full-access";
    const input = tool.rawInput;
    const confirm = manual || (!fullAccess && !!input && typeof input === "object" && (
      ("requiresHumanApproval" in input && !!input.requiresHumanApproval) ||
      ("managedApprovalRequired" in input && !!input.managedApprovalRequired) ||
      ("requestSandboxBypass" in input && !!input.requestSandboxBypass)));
    const shell = tool.kind === "execute";
    const once = request.options.find(option => option.kind === "allow_once");
    const always = request.options.find(option => option.kind === "allow_always");
    const network = scope.permissionMode === "opened-folders" && tool.kind === "fetch" && !tool.locations?.length;
    const allowed = fullAccess || network || (shell
      ? this.shellGrants.get(request.sessionId) === scope.permissionMode
      : this.mcp.permission(request.sessionId, input) || copilotFilesAllowed(tool, scope, this.connection.cwd, this.plugins));
    const option = once ?? (fullAccess ? always : undefined);
    if (allowed && option && !confirm) return { outcome: { outcome: "selected", optionId: option.optionId } };
    return new Promise(resolve => {
      const choices: { label: string; description: string }[] = request.options.map((option, index) => ({ label: `${index + 1}. ${option.name}`, description: "" }));
      const session = shell && !confirm && !always && once ? { label: "Allow for this session", description: "" } : undefined;
      if (session) choices.push(session);
      choices.push({ label: "Reject", description: "" });
      this.blockingCard(request.sessionId, scope.turnId!, `approval-${randomUUID()}`, [{ id: "decision", header: "Permission request", question: [tool.title, ...(tool.locations ?? []).map(location => location.path)].filter(Boolean).join("\n"), isOther: false, isSecret: false, options: choices }], answers => {
        const selected = choices.findIndex(choice => choice.label === answers.decision!.answers[0]);
        const grant = session && choices[selected] === session;
        if (grant) this.shellGrants.set(request.sessionId, scope.permissionMode);
        const option = grant ? once : request.options[selected];
        resolve(option ? { outcome: { outcome: "selected", optionId: option.optionId } } : { outcome: { outcome: "cancelled" } });
      }, () => resolve({ outcome: { outcome: "cancelled" } }));
    });
  }
  private copilotUpdate(provider: AiProvider, { sessionId, update }: SessionNotification) {
    const conversation = this.conversations.get(sessionId); if (!conversation || conversationProvider(conversation) !== provider) return;
    if (update.sessionUpdate === "usage_update") {
      conversation.tokenUsage = { used: update.used, limit: update.size };
      if (update.cost) conversation.copilotUsage = { ...conversation.copilotUsage, cost: { amount: update.cost.amount, currency: update.cost.currency } };
      return;
    }
    if (update.sessionUpdate === "config_option_update" || update.sessionUpdate === "current_mode_update") {
      const acp = this.connection.acp(provider), session = acp.sessions.get(this.sessionId(sessionId));
      if (session) { conversation.copilot = copilotOptions(session, !!acp.ollama); conversation.reasoningEffort = copilotReasoning(session)?.currentValue ?? conversation.reasoningEffort; }
      return;
    }
    // An abandoned restore can still replay content; the conversation it failed to replace already has it.
    if (!this.loaded.has(sessionId) && !this.reopening.has(conversation)) return;
    const latestTurn = conversation.turns.at(-1);
    if (update.sessionUpdate === "user_message_chunk" && update.content.type === "text") {
      if (latestTurn?.status === "inProgress") return;
      const text = update.content.text, marker = text.indexOf("User message:\n");
      const item = itemFrom({ type: "userMessage", id: randomUUID(), content: [{ type: "text", text: marker < 0 ? text : text.slice(marker + "User message:\n".length) }] });
      if (item) {
        conversation.turns.push({ id: randomUUID(), status: "completed", items: [item] });
      }
      return;
    }
    // Only updates we record as transcript items can create a fallback turn.
    const turnForContent = () => {
      if (latestTurn) return latestTurn;
      const turn: AssistantConversationTurn = { id: randomUUID(), status: "completed", items: [] };
      conversation.turns.push(turn);
      return turn;
    };
    if ((update.sessionUpdate === "agent_message_chunk" || update.sessionUpdate === "agent_thought_chunk") && update.content.type === "text") {
      const turn = turnForContent();
      const kind = update.sessionUpdate === "agent_message_chunk" ? "assistant" : "reasoning";
      let item = turn.items.at(-1);
      if (item?.kind !== kind) { item = { id: randomUUID(), kind, text: "" }; turn.items.push(item); }
      item.text += update.content.text;
    } else if (update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update") {
      const turn = turnForContent();
      let item = turn.items.find(item => item.id === update.toolCallId);
      if (!item) { item = { id: update.toolCallId, kind: "tool", text: "" }; turn.items.push(item); }
      if (update.title) item.text = update.title;
      item.work = { ...item.work, kind: update.kind ?? item.work?.kind ?? "tool" };
      if (update.content) Object.assign(item.work, boundedWork(update.content.map((part: any) => part.type === "content" && part.content?.type === "text" ? part.content.text : part.type === "diff" ? `${part.path}\n${part.newText}` : "").filter(Boolean).join("\n")));
      const paths = update.locations?.map((location: any) => location.path).filter((file: string) => !item!.text.includes(file));
      if (paths?.length) item.text += " · " + paths.join(", ");
      const scope = this.scopes.get(sessionId);
      if (turn.status === "inProgress" && scope?.turnId === turn.id && scope.folders) {
        const files = this.changes(sessionId).copilot(turn.id, item.id, update.content, update.status === "completed", scope.folders);
        if (files.length) item.fileChanges = [...new Set([...(item.fileChanges ?? []), ...files])];
      }
      if (update.status) item.status = update.status === "in_progress" ? "inProgress" : update.status;
    }
  }

  private failCompactions(conversation: AssistantConversation, message: string) {
    for (const turn of conversation.turns) for (const item of turn.items) {
      if (item.kind === "compaction" && (item.status === "inProgress" || item.status === "stopping")) {
        item.status = "failed";
        item.text = message;
      }
    }
  }

  private usageBeforeCompaction = new WeakMap<AssistantConversationItem, AssistantConversation["tokenUsage"]>();
  private notification(method: string, params: any) {
    const conversation = this.conversations.get(params.threadId);
    if (!conversation) return;
    if (method === "serverRequest/resolved") {
      for (const q of conversation.turns.flatMap(t => t.items).map(i => i.question)) if (q && q.requestId === params.requestId) this.cancellations.delete(this.answerKey(conversation.id, q.turnId, q.requestId));
      if (this.expireQuestion(conversation, undefined, params.requestId)) this.saveFromProviderEvent(conversation);
      return;
    }
    if (method === "thread/tokenUsage/updated") {
      const used = params.tokenUsage?.last?.totalTokens, limit = params.tokenUsage?.modelContextWindow;
      if (!Number.isFinite(used) || (limit !== null && !Number.isFinite(limit))) {
        this.connection.log(`assistant invalid notification method=${method} ${conversationField(conversation.id)}`);
        return;
      }
      conversation.tokenUsage = { used, limit };
      return;
    }
    const turnId = params.turnId ?? params.turn?.id;
    if (method === "turn/plan/updated" && (typeof turnId !== "string" || !turnId || !Array.isArray(params.plan) ||
      params.plan.some((step: any) => typeof step?.status !== "string" || typeof step.step !== "string"))) {
      this.connection.log(`assistant invalid notification method=${method} ${conversationField(conversation.id)}`);
      return;
    }
    if (!turnId) return;
    let turn = conversation.turns.find(turn => turn.id === turnId);
    const starting = conversation.turns.at(-1);
    if (!turn && starting?.status === "inProgress" && starting.id.startsWith("compact:")) {
      turn = starting;
      turn.id = turnId;
      if (turn.items[0]?.status === "stopping") void this.connection.client.request("turn/interrupt", { threadId: conversation.id, turnId }).catch(() => {});
    }
    if (!turn) { turn = { id: turnId, status: "inProgress", items: [] }; conversation.turns.push(turn); }
    if (method === "thread/compacted" || params.item?.type === "contextCompaction") {
      const previous = [...turn.items].reverse().find(item => item.kind === "compaction");
      const marker = previous && (method === "thread/compacted" || previous.id === params.item.id || previous.status !== "completed" || previous.id === turn.id)
        ? previous : undefined;
      const item = marker ?? { id: params.item?.id ?? turn.id, kind: "compaction" as const, status: "", text: "" };
      if (!marker) turn.items.push(item);
      if (params.item) item.id = params.item.id;
      if (method === "item/started") {
        this.usageBeforeCompaction.set(item, conversation.tokenUsage);
        item.status = "inProgress";
      } else if (item.status !== "completed") {
        item.status = "completed";
        if (!this.usageBeforeCompaction.has(item) || this.usageBeforeCompaction.get(item) === conversation.tokenUsage) delete conversation.tokenUsage;
      }
      return;
    }
    if (method === "model/rerouted") {
      if (typeof params.toModel === "string" && params.toModel) turn.model = params.toModel;
    } else if (method === "turn/started" || method === "turn/completed") {
      turn.status = params.turn.status;
      if (method === "turn/completed") for (const item of turn.items) {
        if (item.kind !== "compaction" || item.status === "completed") continue;
        item.status = turn.status;
        if (turn.status === "completed") delete conversation.tokenUsage;
      }
      if (method === "turn/started") { const scope = this.scopes.get(params.threadId); if (scope) scope.turnId = turnId; }
      else {  this.scopes.delete(params.threadId); this.expireQuestion(conversation, turnId); }
      if (params.turn.error) turn.error = permissionError(params.turn.error.message);
      if (compactionOnly(turn) && turn.error && /nothing to compact|no (?:applicable )?history|not enough messages/i.test(turn.error)) {
        turn.status = "completed";
        turn.items[0]!.status = "empty";
        delete turn.error;
      }
      if (method === "turn/completed") this.turnEnded(conversation.id, turnId, turn.status, `stage=response ${codexErrorFields(params.turn.error)}`);
    } else if (method === "item/started" || method === "item/completed") {
      const item = itemFrom(params.item, "provider-live", turn.id);
      const scope = this.scopes.get(conversation.id);
      const folders = scope?.turnId === turn.id ? scope.folders : null;
      if (item && params.item.type === "fileChange" && method === "item/completed" && params.item.status === "completed" && turn.status === "inProgress" && folders) {
        item.fileChanges = params.item.changes.flatMap((change: any) => {
          const target = this.changes(conversation.id).codex(turn.id, change, folders);
          return target ? [target] : [];
        });
      }
      if (item) {
        if (item.questionAnswer) {
          this.validateQuestionAnswer(item, conversation.turns.flatMap(turn => turn.items.map(item => item.question)));
        }
        const index = turn.items.findIndex(value => value.id === item.id);
        if (index < 0) turn.items.push(item);
        else { if (item.question && turn.items[index]!.question) item.question = turn.items[index]!.question; turn.items[index] = item; }
        if (turn.status !== "inProgress") this.expireQuestion(conversation, turnId);
        this.refreshQuestion(conversation);
        if (item.question) this.saveFromProviderEvent(conversation);
      }
    } else if (["item/agentMessage/delta", "item/reasoning/summaryTextDelta", "item/plan/delta"].includes(method)) {
      let item = turn.items.find(item => item.id === params.itemId);
      if (!item) { item = { id: params.itemId, kind: method.includes("reasoning") ? "reasoning" : method.includes("plan") ? "plan" : "assistant", text: "" }; turn.items.push(item); }
      item.text += params.delta;
    } else if (method === "item/commandExecution/outputDelta") {
      const item = turn.items.find(item => item.id === params.itemId);
      if (item?.work && !item.work.truncated) Object.assign(item.work, boundedWork((item.work.detail ?? "") + params.delta));
    } else if (method === "turn/plan/updated") {
      const item: AssistantConversationItem = { id: `${turnId}-plan`, kind: "plan", text: params.plan.map((step: any) => `${step.status}: ${step.step}`).join("\n") };
      const index = turn.items.findIndex(value => value.id === item.id); if (index < 0) turn.items.push(item); else turn.items[index] = item;
    } else if (method === "error" && !params.willRetry) { turn.error = permissionError(params.error.message); this.failCompactions(conversation, turn.error); turn.status = "failed"; this.expireQuestion(conversation, turnId); this.turnEnded(conversation.id, turnId, "failed", `stage=response ${codexErrorFields(params.error)}`); }

    if ((method === "turn/completed" || method === "error" && !params.willRetry) && conversation.turns.some(turn => turn.items.some(item => item.question))) this.saveFromProviderEvent(conversation);
  }
}
function copilotFilesAllowed(tool: RequestPermissionRequest["toolCall"], scope: DocumentToolScope, cwd: string, plugins?: PluginHost): boolean {
  const write = tool.kind !== "read" && tool.kind !== "search";
  if (!tool.locations?.length || (write && scope.permissionMode !== "opened-folders")) return false;
  try {
    const paths = tool.locations.map(location => location.path);
    const input = tool.rawInput;
    if (input && typeof input === "object" && "resolvedPath" in input && input.resolvedPath !== undefined) {
      if (typeof input.resolvedPath !== "string") return false;
      paths.push(input.resolvedPath);
    }
    return paths.every(file => {
      if (!path.isAbsolute(file) || file !== file.trim() || file.split(/[\\/]/).includes("..")) return false;
      const working = inside(cwd, file);
      const authored = plugins?.authoringDirectory && inside(plugins.authoringDirectory, file);
      if (!working && !authored && scope.folders) {
        try {
          accessPath(accessPath(file, scope.folders, write), scope.access, write);
          return !write || outsideAgentFiles(cwd, file);
        } catch { /* The canonical authoring path may be outside the document roots. */ }
      }
      const root = working ? cwd : plugins?.authoringPath();
      if (!root || !inside(root, file)) return false;
      // The first write can create the authoring directory. Do not create it during approval.
      const entry = lstatSync(root, { throwIfNoEntry: false });
      if (!entry && !working && write) {
        new RootAccess([path.dirname(root)]).resolve(file, true, true);
        return plugins?.authoringPath() === root;
      }
      if (!entry || entry.isSymbolicLink()) return false;
      new RootAccess([root]).resolve(file, write, write);
      return !write || outsideAgentFiles(cwd, file);
    });
  } catch { return false; }
}

/** A junction or short name can hide .agents even when the leaf has missing parents. */
function outsideAgentFiles(cwd: string, file: string): boolean {
  if (inside(path.join(cwd, ".agents"), file)) return false;
  let existing = file;
  while (!lstatSync(existing, { throwIfNoEntry: false })) {
    if (path.dirname(existing) === existing) return false;
    existing = path.dirname(existing);
  }
  return !inside(path.join(canonicalFilePath(cwd), ".agents"), canonicalFilePath(existing));
}

function workflowTitle(workflow: AssistantWorkflowOrigin) {
  return `${workflow.workflowName} · ${workflow.stepId}`;
}

function recordedAnswers(question: AssistantQuestionRecord, answers: AssistantUserInputAnswers): AssistantUserInputAnswers {
  return Object.fromEntries(question.questions.map(q => [q.id, { answers: q.isSecret ? ["••••"] : answers[q.id]!.answers }]));
}
function validQuestionAnswers(question: AssistantQuestionRecord, answers: AssistantUserInputAnswers) {
  return !!answers && Object.keys(answers).length === question.questions.length && question.questions.every(q => {
    if (!Object.hasOwn(answers, q.id)) return false;
    const answer = answers[q.id], values = answer && Object.hasOwn(answer, "answers") ? answer.answers : undefined;
    return Array.isArray(values) && values.length === 1 && typeof values[0] === "string" && !!values[0].trim() &&
      (!q.options?.length || q.isOther || q.options.some(option => option.label === values[0]));
  });
}
function fullAccessRejected(message: string): boolean {
  return /invalid.*sandbox_mode.*DangerFullAccess.*not in the allowed set/s.test(message);
}
function permissionError(message: string): string {
  return fullAccessRejected(message)
    ? "Your organization does not allow Full access. Choose Favorite folders only or Read-only and send again."
    : message;
}

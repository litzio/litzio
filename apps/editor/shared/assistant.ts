/** Serializable work messages. Domain validation and freshness belong to the caller. */

export type AssistantExecutionSettings = { model: string; reasoningEffort: string; responseLanguage?: AssistantResponseLanguage };
export const DEFAULT_ASSISTANT_SETTINGS: AssistantExecutionSettings = { model: "", reasoningEffort: "" };
/** Fallback for tasks started without a conversation; never a conversation override. */
type AssistantResponseLanguage = "ko" | "en" | "ja";
/** The one list of AI providers; input checks and choices read it. */
export const AI_PROVIDERS = ["codex", "copilot", "ollama"] as const;
export type AiProvider = typeof AI_PROVIDERS[number];
export function isAiProvider(value: unknown): value is AiProvider { return AI_PROVIDERS.includes(value as AiProvider); }
/** Default transport. Only the Host can select the Copilot rollback. */
export type ProviderEngine = "codex" | "acp" | "sdk";
const ENGINES: Record<AiProvider, ProviderEngine> = { codex: "codex", copilot: "sdk", ollama: "sdk" };
export function providerEngine(provider: AiProvider): ProviderEngine { return ENGINES[provider]; }
/** The executable a provider runs; CLI version checks and updates are per executable. */
export type ProviderCli = "codex" | "copilot";
export const PROVIDER_CLIS: readonly ProviderCli[] = ["codex", "copilot"];
export function providerCli(provider: AiProvider): ProviderCli { return provider === "codex" ? "codex" : "copilot"; }
/** What the Host did about unreadable or missing conversation history: earlier contents or an empty list replaced the file, or single conversations were left out. */
export type AssistantHistoryNotice = { kind: "restored" | "emptied" } | { kind: "skipped"; count: number };
export type AssistantSettings = AssistantExecutionSettings & { provider: AiProvider | ""; permissionMode: "opened-folders" | "read-only" | "full-access";
  /** Ollama provider: the Ollama server the Host reaches. */
  ollamaUrl?: string };
export const DEFAULT_OLLAMA_URL = "http://localhost:11434";
/** Host-relative base address; the Copilot provider path (/v1) is added at launch. */
export function checkedOllamaUrl(value: unknown): string {
  const invalid = () => new Error("AI ollamaUrl: expected an http:// or https:// address without credentials, query or fragment, such as http://localhost:11434.");
  if (typeof value !== "string" || /[\r\n\t\x00]/u.test(value)) throw invalid();
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw invalid(); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw invalid();
  return (url.origin + url.pathname).replace(/\/+$/u, "");
}
export const ASSISTANT = {
  settingsRoute: "/api/assistant/settings",
  skillsRoute: "/api/assistant/skills", modelsRoute: "/api/assistant/models", diagnosticsRoute: "/api/assistant/diagnostics", environmentRoute: "/api/assistant/environment",
  conversationsRoute: "/api/assistant/conversations", providerUpdateRoute: "/api/assistant/provider-update",
  providerInstallRoute: "/api/assistant/provider-install", providerLoginRoute: "/api/assistant/provider-login",
  conversationTitleLimit: 80,
} as const;
export type AssistantWorkflowOrigin = { workflowId: string; workflowName: string; runId: string; stepId: string };
export type AssistantConversationInfo = { id: string; provider?: AiProvider; permissionMode?: AssistantSettings["permissionMode"]; permissionFallback?: boolean; title: string; folders: string[]; createdAt: number; updatedAt: number;
  workflow?: AssistantWorkflowOrigin;
  /** Set while archived; history hides the conversation by default. Sending a message clears it. */
  archivedAt?: number };
export type AssistantConversationActivity = { summary: string } & (
  /** Public answerable questions carry `userInput`. Other pending requests carry only their opaque `requestId` alongside the summary. */
  | { status: "waitingForUser"; turnId?: never; userInput?: AssistantUserInput; requestId?: AssistantUserInput["requestId"] }
  | { status: "inProgress"; turnId?: never }
  | { status: "failed" | "completed"; turnId: string }
);
export type AssistantConversationListEntry = AssistantConversationInfo & { activity?: AssistantConversationActivity };
type AssistantSkill = { displayName?: string; name: string; path: string; description: string };
export type AssistantSkills = { skills: AssistantSkill[]; errors: { path: string; message: string }[] };
export type AssistantFileReference = { path: string; name: string; kind: string; pastedImage?: boolean; unavailable?: boolean };
/** What the provider says an assistant text is. Absent when it does not tell. */
export type AssistantMessagePhase = "commentary" | "partial_answer" | "final_answer";
export type AssistantConversationItem = { id: string; submissionId?: string; userMessageSource?: "host" | "provider-live" | "provider-history"; kind: "compaction" | "user" | "assistant" | "reasoning" | "tool" | "plan" | "question"; text: string; phase?: AssistantMessagePhase; fileChanges?: string[]; work?: { kind: string; detail?: string; truncated?: boolean }; question?: AssistantQuestionRecord; questionAnswer?: { requestId: string | number; turnId: string; answers: AssistantUserInputAnswers }; references?: AssistantFileReference[]; status?: string; toolResult?: { success: boolean | null; contentItems: { type: string; text?: string }[] } };
export type AssistantUserInput = { requestId: string | number; turnId: string; questions: {
  id: string; header: string; question: string; isOther: boolean; isSecret: boolean;
  options: { label: string; description: string }[] | null;
}[] };
export type AssistantUserInputAnswers = Record<string, { answers: string[] }>;
/** Conversation-owned interaction metadata. Provider message text remains provider-owned. */
export type AssistantQuestionRecord = AssistantUserInput & {
  approval?: boolean;
  delivery: "blocking" | "async";
  status: "pending" | "sending" | "answered" | "expired" | "unknown";
  sourceQuestions?: { title: string; options: string[] | null }[];
  answers?: AssistantUserInputAnswers;
  error?: string;
};
export type AssistantConversationTurn = { id: string; status: string; items: AssistantConversationItem[]; error?: string;
  /** The model of the turn's last answer, as the provider names it. Absent when the provider does not tell; never the `auto` choice. */
  model?: string };
export function compactionOnly(turn: AssistantConversationTurn) {
  return turn.items.length > 0 && turn.items.every(item => item.kind === "compaction");
}
export function compacting(conversation: AssistantConversation) {
  // A manual turn can end before its last item update. Background summaries may outlive a reply.
  return conversation.turns.some(turn => compactionOnly(turn) ? turn.status === "inProgress"
    : turn.items.some(item => item.kind === "compaction" && item.status === "inProgress"));
}
export function canCompact(conversation: AssistantConversation) {
  return conversation.supportsCompaction !== false && conversation.turns.some(turn =>
    turn.status !== "inProgress" && turn.items.some(item => item.kind === "assistant" && item.text.trim()));
}

export type AssistantConversation = AssistantConversationInfo & { supportsSteering?: boolean; supportsCompaction?: boolean; turns: AssistantConversationTurn[]; userInput?: AssistantUserInput; model: string; reasoningEffort: string;
  /** Unavailable location hints from the last send, kept only in the live conversation. */
  skippedFolders?: string[];
  copilot?: AiCopilotOptions;
  copilotUsage?: { cost?: { amount: number; currency: string }; prompt?: { totalTokens: number; inputTokens: number; outputTokens: number; thoughtTokens?: number | null; cachedReadTokens?: number | null; cachedWriteTokens?: number | null } };
  tokenUsage?: { used: number; limit: number | null } };
/** In the time series viewer, the groups of a file its signal list hides, or the only ones it shows. A number is an unnamed group's place in the file, from 1. */
export type AssistantFileGroups = { hiddenGroups?: (string | number)[]; shownGroups?: (string | number)[] };
/** A referenced file: its path, with its groups when the time series viewer hides some. */
export type AssistantReferenceInput = string | ({ path: string } & AssistantFileGroups);
export type AssistantConversationInput = Pick<AssistantExecutionSettings, "model" | "reasoningEffort"> & { submissionId?: string; id?: string; message: string; references?: AssistantReferenceInput[]; skills?: { name: string; path: string }[];
  /** In-memory destination for file open requests from this submission. */
  windowId?: string;
  /** Display identities only; checked against existing opened roots, never an access grant. */
  /** User-selected conversation overrides; never persisted as global defaults. */
  provider?: AiProvider; permissionMode?: AssistantSettings["permissionMode"];
  mode?: string;
  folders: string[];
  document?: { path: string } & AssistantFileGroups; };
export type AiModel = { id: string; model: string; displayName: string; description: string; supportsVision?: boolean;
  supportedReasoningEfforts: { reasoningEffort: string; description: string }[]; defaultReasoningEffort: string };
export type AiCopilotOptions = { accountUsage?: boolean; reasoningEfforts?: { reasoningEffort: string; description: string }[]; reasoningEffortSource: "config" | "cli"; modes: { id: string; name: string; description: string }[]; currentMode: string };
export type AiModels = { provider: AiProvider; models: AiModel[]; updatedAt: number; fullAccessAllowed?: boolean; copilot?: AiCopilotOptions };
export type AssistantEnvironment = { cwd: string; instructions: string; skills: string[] };
export type AssistantDiagnostics = {
  provider: AiProvider; checkedAt: number; path: string | null; version: string | null; connected: boolean; error?: string;
  /** Codex: the signed-in account. Copilot: null when the CLI refused a session because no one is signed in. */
  /** Ollama provider: its address, installed model count (null when unreachable) and why it cannot be used. */
  ollama?: { url: string; models: number | null; unavailable?: "unreachable" | "no-models" | "cli-missing" };
  account?: { type: string; email?: string | null; planType?: string } | null;
  copilotAccountUsage?: boolean;
  copilotLimits?: { kind: "premium_interactions" | "chat"; remaining: number | "unlimited"; resetsAt?: number }[];
  accountError?: string; rateLimitsError?: string; mcpError?: string;
  storePowerShellOnly?: boolean;
  rateLimits?: {
    name: string; windows: { usedPercent: number; windowDurationMins: number | null; resetsAt: number | null }[];
    planType?: string;
    individualLimit?: { limit: number | null; used: number | null; remainingPercent: number | null; resetsAt: number | null };
    credits?: { hasCredits: boolean; unlimited: boolean; balance: number | null };
    spendControlReached?: boolean;
  }[];
  mcp?: { name: string; status: string; authStatus: string }[];
  terminalLogin?: true;
  /** The check ended at its time limit: slow to answer rather than refused. */
  timedOut?: true;
  /** A part of the diagnostics the settings screen shows first; a complete or remembered result has none. */
  summary?: "installation" | "connection";
} & ProviderVersion;
/** A check found the provider usable: connected, without an error, and Codex with a signed-in account. */
export function providerHealthy(status: AssistantDiagnostics) {
  return status.connected && !status.error && (status.provider !== "codex" || !!status.account);
}
/** Installed CLI against its latest public release; a failed or late check is "unknown", never "current". */
export type ProviderVersion = { versionStatus?: "current" | "available" | "unknown"; latestVersion?: string; latestCheckedAt?: number;
  /**
   * Why the CLI's own update command cannot run on this Host: no CLI (`missing`), every one found does not run
   * (`broken`), VS Code's launcher refused by policy (`policy`), the CLI did not answer in time (`slow`), or no
   * `update` command (`unsupported`).
   */
  updateUnavailable?: "missing" | "broken" | "policy" | "slow" | "unsupported";
  /** The CLI is missing or broken and the Host can install it (with winget on Windows). */
  installable?: true };
/** `summary=version`: only the installed CLI against its latest release; it says nothing about the connection. */
export type AssistantCliVersion = Pick<AssistantDiagnostics, "provider" | "checkedAt" | "path" | "version"> & ProviderVersion;
/** What a provider CLI run does: the executable's own update, its installation, or the provider's sign-in. */
export type ProviderCliAction = "update" | "install" | "login";
/**
 * Why installation is refused when VS Code's Copilot launcher answers that policy turned the command off: the Host
 * neither offers nor runs another installation, and the screen shows no command to run by hand.
 */
export const CLI_POLICY = "An administrator policy (CopilotCliCommand) does not allow the Copilot CLI.";
const PROVIDER_WINGET_PACKAGES: Record<ProviderCli, string> = { codex: "OpenAI.Codex", copilot: "GitHub.Copilot" };
/**
 * The winget arguments that install each executable: the Host runs them and the screen shows them to run by hand. Only
 * winget's community source is searched; the Microsoft Store source fails on networks that inspect HTTPS.
 */
export const wingetInstall = (provider: ProviderCli) => ["install", "--id", PROVIDER_WINGET_PACKAGES[provider], "--exact", "--source", "winget"];
/** Daemon-memory state of a provider CLI run; one run per executable at a time, whatever its action. */
export type ProviderUpdate = { provider: ProviderCli; action?: ProviderCliAction; status: "idle" | "running" | "succeeded" | "failed";
  startedAt?: number; finishedAt?: number; exitCode?: number | null; timedOut?: boolean; error?: string;
  /** Combined stdout and stderr in arrival order; only the last part is kept beyond the limit. */
  output: string; outputTruncated?: boolean;
  /** The CLI has been getting ready for its first run for longer than a usual check takes. */
  preparing?: true;
  /** Failed before it started because the CLI's first run used up its limit; checking again by itself would wait as long again. */
  firstRunTimedOut?: true;
  /** A turn was in progress: the running connection is kept and replaced at the next idle send. */
  deferred?: boolean;
  /** Address and one-time code only while signing in. */
  deviceCode?: { url: string; code: string };
  /** Codex's browser sign-in: the address to open on the Host's computer, only while signing in. */
  loginUrl?: string;
  /** A person ended the sign-in. */
  cancelled?: boolean };
/** Display-only subset of provider diagnostics; owned and cached by the target Host. */
export type AssistantAccountUsage = Pick<AssistantDiagnostics, "provider" | "checkedAt" | "account" | "accountError" | "rateLimits" | "rateLimitsError" | "copilotLimits">;

export type ProviderLogFailure = { available: false; reason: "unknown" | "missing" | "denied" | "unverified" | "launch" };

/** Daemon-memory receipt; provider observation and RPC completion can arrive in either order. */
export type AssistantSubmission = { id: string; status: "pending" | "accepted" | "rejected" | "unknown"; conversationId?: string; itemId?: string; error?: string;
  /** Rejected because the CLI's first run used up its limit; checking the provider again by itself would wait as long again. */
  firstRunTimedOut?: true };
export type AssistantSubmissionResult = { submission: AssistantSubmission; conversation?: AssistantConversation };

import { useEffect, useEffectEvent, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { createAssistantRequest } from "../assistant-api.ts";
import { ASSISTANT, providerEngine, type AiModels, type AiProvider, type AssistantConversation, type AssistantConversationInfo, type AssistantConversationItem, type AssistantDiagnostics, type AssistantFileReference, type AssistantSettings, type AssistantSubmission, type AssistantSubmissionResult, type AssistantUserInput, type AssistantUserInputAnswers } from "../../shared/assistant.ts";
import { brand } from "../../../../brand.ts";
import { i18n } from "../i18n.ts";
import type { MessageGroups } from "../timeseries/shown-groups.ts";
import { providerIssue } from "./useAssistantProviderOptions.ts";

type Request = ReturnType<typeof createAssistantRequest>;
export type AssistantLocalSubmission = { fromStart?: { scope: number; choices: Choices }; waitingForResume?: boolean; posting?: boolean; provider: AssistantSettings["provider"]; conversationId?: string; receipt: AssistantSubmission; text: string; references: AssistantFileReference[] };

/** The same pending receipt owns both the Start lock and its Host observation. */
export function pendingStartSubmission(submissions: AssistantLocalSubmission[]) {
  return submissions.find(item => item.fromStart && item.receipt.status === "pending");
}

const conversationKey = `${brand.storagePrefix}.assistantConversation.v2`;
function lastConversation() { try { return localStorage.getItem(conversationKey) || undefined; } catch { return undefined; } }
function rememberConversation(id?: string) { try { if (id) localStorage.setItem(conversationKey, id); else localStorage.removeItem(conversationKey); } catch { /* In-page state remains usable. */ } }
export const errorText = (error: unknown) => i18n.t((error as Error).message, { defaultValue: (error as Error).message });
/** An Ollama conversation whose model was removed names that model. */
const resumeErrorText = (error: unknown) => {
  const model = /^This conversation's model (.*) is not in Ollama\.$/.exec((error as Error).message)?.[1];
  return model === undefined ? errorText(error) : i18n.t("This conversation's model {{model}} is not in Ollama.", { model });
};
const newSubmissionId = () => crypto.getRandomValues(new Uint32Array(4)).join("-");
const completedActivity = ({ kind, status }: AssistantConversationItem) =>
  kind === "tool" && (status === "completed" || status === "failed" || status === "success" || status === "failure");
const pluginActivityRefreshDelay = 250;

type Choices = { provider: AssistantSettings["provider"]; permissionMode: AssistantSettings["permissionMode"]; model: string; effort: string; mode: string };
const agentMode = (catalog: AiModels | undefined) => catalog?.copilot?.modes.find(mode => /(?:^|#)agent$/.test(mode.id))?.id ?? "";
/**
 * The one place that decides which provider, model, reasoning effort, mode and permission a conversation uses.
 * A new conversation takes the settings defaults. A resumed conversation keeps its own values and uses settings only
 * for a missing permission mode. Choosing another provider for a new conversation keeps the settings model and effort
 * on the settings provider, takes the first listed model elsewhere, and leaves the permission mode as chosen. A provider
 * chosen before its list arrives has no model elsewhere until the list comes.
 */
const choicesFrom = {
  settings: (settings: AssistantSettings, catalog: AiModels | undefined): Choices => ({
    provider: settings.provider, permissionMode: settings.permissionMode, model: settings.model, effort: settings.reasoningEffort, mode: agentMode(catalog) }),
  conversation: (conversation: AssistantConversation, settings: AssistantSettings): Choices => ({
    provider: conversation.provider ?? "codex", permissionMode: conversation.permissionMode ?? settings.permissionMode,
    model: conversation.model, effort: conversation.reasoningEffort, mode: conversation.copilot?.currentMode ?? "" }),
  provider: (selected: AiProvider, catalog: AiModels | undefined, settings: AssistantSettings | undefined): Omit<Choices, "permissionMode"> => {
    const saved = selected === settings?.provider;
    const first = catalog?.models.find(model => saved && model.model === settings.model) ?? catalog?.models[0];
    return { provider: selected, model: first?.model ?? (saved && !catalog ? settings.model : ""), effort: saved ? settings.reasoningEffort : first?.defaultReasoningEffort ?? "", mode: agentMode(catalog) };
  },
};

/**
 * The shown conversation and the messages sent to it: setup and resume, sending, snapshot observation and receipt
 * attribution. App owns the local submission list; this hook only reads and updates it.
 * Hiding the panel keeps observation and the submission scope; leaving the conversation or provider ends the scope.
 */
export function useAssistantConversation({ request, open, skipInitialResume, conversationId, inTab, settingsRevision, submissions, setSubmissions, onProviderRecheck, onTurnFinished, setProblem, folders, windowId, documentPath, messageGroups, catalog, onChooseProvider }: {
  request: Request; open: boolean; skipInitialResume: boolean; settingsRevision: number;
  /** The conversation a tab shows. The panel leaves it out: it resumes and remembers the window's last conversation. */
  conversationId?: string;
  /** The panel's check that a conversation is open in a tab of this window; the panel does not resume it as well. */
  inTab?(conversationId: string): boolean;
  submissions: AssistantLocalSubmission[]; setSubmissions: Dispatch<SetStateAction<AssistantLocalSubmission[]>>;
  onProviderRecheck(): void; setProblem(message: string): void; folders: string[]; windowId: string; documentPath: string; messageGroups: MessageGroups;
  onTurnFinished(): void;
  /** The model list shown in the calling render; settings defaults take its agent mode. */
  catalog(): AiModels | undefined;
  onChooseProvider(selected: Choices["provider"], changed: boolean): void;
}) {
  const [settings, setSettings] = useState<AssistantSettings>();
  const [conversation, setConversation] = useState<AssistantConversation>();
  const [provider, setProvider] = useState<Choices["provider"]>("");
  const [permissionMode, setPermissionMode] = useState<AssistantSettings["permissionMode"]>("full-access");
  const [model, setModel] = useState("");
  const [effort, setEffort] = useState("");
  const [mode, setMode] = useState("");
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [setup, setSetup] = useState("");
  const [resumeProblem, setResumeProblem] = useState<{ message: string; providerUnavailable?: boolean }>();
  const [ready, setReady] = useState(false);
  type Target = { id: string; provider?: AiProvider; promise?: Promise<AssistantConversation> };
  const [target, setTarget] = useState<Target>();
  const restoring = useRef<Target>(undefined);
  const selectTarget = (next?: Target) => { restoring.current = next; setTarget(next); };
  useEffect(() => () => { restoring.current = undefined; }, []);
  const current = useRef(conversation); current.current = conversation;
  const openInTab = useRef(inTab); openInTab.current = inTab;
  // Only the panel keeps the last conversation for the next opening; a tab's conversation is its own.
  const remember = (id?: string) => { if (conversationId === undefined) rememberConversation(id); };
  const initializedSettings = useRef(settingsRevision);
  const submissionScope = useRef(0);
  const leaveSubmissionScope = () => { submissionScope.current++; };
  // Navigation hides other owners' rows without discarding their only local copy. A tab's rows are its conversation's
  // only, also while it resumes; rows without a conversation are the panel's first sends.
  const owner = target?.id ?? conversation?.id ?? conversationId;
  const start = conversationId === undefined ? pendingStartSubmission(submissions) : undefined;
  const visibleSubmissions = submissions.filter(value => owner
    ? (value.conversationId ?? value.receipt.conversationId) === owner
    : value.provider === provider && value.conversationId === undefined);
  const submitted = useRef(visibleSubmissions); submitted.current = visibleSubmissions;
  const chooseProvider = (selected: Choices["provider"]) => {
    onChooseProvider(selected, selected !== provider);
    setProvider(selected);
  };
  const apply = (next: Partial<Choices>) => {
    if (next.provider !== undefined) chooseProvider(next.provider);
    if (next.permissionMode !== undefined) setPermissionMode(next.permissionMode);
    if (next.model !== undefined) setModel(next.model);
    if (next.effort !== undefined) setEffort(next.effort);
    if (next.mode !== undefined) setMode(next.mode);
  };
  const applySubmission = (result: AssistantSubmissionResult, { updateConversation, reportFailure = false, manualLookup = false }:
    { updateConversation: boolean; reportFailure?: boolean; manualLookup?: boolean }) => {
    if (result.submission.status === "rejected") {
      if (reportFailure) onProviderRecheck();
      if (reportFailure && result.submission.error) setProblem(result.submission.error);
    }
    setSubmissions(previous => {
      return previous.map(value => {
        if (value.receipt.id !== result.submission.id) return value;
        const status = value.receipt.status;
        // Only an explicit check may move an uncertain receipt back to pending.
        const canBePending = status === "pending" || manualLookup && status === "unknown";
        const stale = status === "accepted" || result.submission.status === "pending" && !canBePending;
        return { ...value, fromStart: result.submission.status === "pending" ? value.fromStart : undefined,
          conversationId: value.conversationId ?? result.submission.conversationId ?? result.conversation?.id,
          receipt: stale ? value.receipt : result.submission };
      });
    });
    if (result.conversation && updateConversation) { setConversation(result.conversation); setPermissionMode(result.conversation.permissionMode ?? permissionMode); remember(result.conversation.id); }
  };
  const enabled = !!settings;
  const active = conversation?.turns.some(turn => turn.status === "inProgress") ?? false;
  const unresolved = visibleSubmissions.filter(value => !conversation?.turns.some(turn => turn.items.some(item => item.submissionId === value.receipt.id)));
  const lookup = (id: string, signal = AbortSignal.timeout(10_000)) =>
    request<AssistantSubmissionResult>(`${ASSISTANT.conversationsRoute}?submissionId=${encodeURIComponent(id)}`, undefined, signal);
  // Start belongs to the window. Changing providers, hiding the panel or resuming a different
  // conversation can change where the result is shown, never which receipt we finish.
  const finishStart = (value: AssistantLocalSubmission, answer: AssistantSubmissionResult) => {
    const origin = value.fromStart;
    if (!origin || answer.submission.status === "pending") return;
    const selected = origin.scope === submissionScope.current && !current.current;
    // Keep the submitted choices on the accepted conversation or its retry row, even after a settings save.
    if (selected) apply(origin.choices);
    applySubmission(answer, { updateConversation: selected, reportFailure: selected });
  };
  const receiveStart = useEffectEvent((id: string, result?: AssistantSubmissionResult) => {
    if (!start || start.receipt.id !== id) return;
    if (start.posting && (!result || result.submission.status === "unknown")) return;
    finishStart(start, result ?? { submission: { ...start.receipt, status: "unknown", error: "Unable to confirm acceptance" } });
  });
  const startId = start?.receipt.id;
  useEffect(() => {
    if (!startId) return;
    const controller = new AbortController();
    const poll = async () => {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
      const result = await lookup(startId, signal).catch(() => undefined);
      if (controller.signal.aborted) return;
      receiveStart(startId, result);
      timer = setTimeout(poll, 100);
    };
    let timer = setTimeout(poll, 100);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [startId]);
  // Keep the same nonoverlapping observer for hidden work, then stop at rest.
  const observe = open || active || !!conversation?.userInput || unresolved.some(value => value.receipt.status === "pending");
  const observationReady = ready && !target;
  // Selection precedes restoration. A late response can still serve a queued send, never another view.
  const resume = (entry: Pick<AssistantConversationInfo, "id" | "provider">, defaults: AssistantSettings, automatic = false, onResumed?: () => void) => {
    const { id } = entry;
    const promise = request.resume(id);
    const selected = { id, provider: entry.provider, promise };
    leaveSubmissionScope();
    current.current = undefined;
    setConversation(undefined);
    selectTarget(selected);
    setResumeProblem(undefined);
    remember(id);
    if (entry.provider) chooseProvider(entry.provider);
    void promise.then(next => {
      if (restoring.current !== selected) return;
      selectTarget();
      setConversation(next);
      apply(choicesFrom.conversation(next, defaults));
      onResumed?.();
    }, async error => {
      if (restoring.current !== selected) return;
      const reason = resumeErrorText(error);
      const message = automatic ? i18n.t("Could not reopen the previous conversation. {{reason}}", { reason }) : reason;
      const failed = { id, provider: entry.provider };
      selectTarget(failed);
      setResumeProblem({ message });
      if (!entry.provider) return;
      const issue = await request<AssistantDiagnostics>(`${ASSISTANT.diagnosticsRoute}?provider=${entry.provider}&summary=readiness`)
        .then(providerIssue, () => "");
      if (issue && restoring.current === failed) setResumeProblem({ message: issue, providerUnavailable: true });
    });
    return promise;
  };
  useEffect(() => {
    if (!open) { setSettingsLoaded(false); return; }
    const refreshingSettings = initializedSettings.current !== settingsRevision;
    let alive = true;
    const last = !settings && !skipInitialResume ? conversationId ?? lastConversation() : undefined;
    if (refreshingSettings) setReady(false);
    setSetup("");
    void request<AssistantSettings>(ASSISTANT.settingsRoute).then(value => {
      if (!alive) return;
      setSettingsLoaded(true);
      initializedSettings.current = settingsRevision;
      setSettings(value);
      if (last && !openInTab.current?.(last) && !current.current && !restoring.current) {
        resume({ id: last }, value, true);
      } else if (!current.current && !restoring.current) {
        // A saved setting changes only the defaults that changed and that this draft still follows; a choice made here stays.
        const { provider: nextProvider, model: nextModel, effort: nextEffort, mode: nextMode, permissionMode: nextPermission } = choicesFrom.settings(value, catalog());
        const modelChanged = settings?.provider !== value.provider || settings.model !== value.model || settings.reasoningEffort !== value.reasoningEffort;
        apply({
          ...(!settings || modelChanged && provider === settings.provider && model === settings.model && effort === settings.reasoningEffort ? { provider: nextProvider, model: nextModel, effort: nextEffort, mode: nextMode } : {}),
          ...(!settings || settings.permissionMode !== value.permissionMode && permissionMode === settings.permissionMode ? { permissionMode: nextPermission } : {}),
        });
      }
      setReady(true);
    }).catch(error => { if (alive) { setSettingsLoaded(true); setSetup(error.message); setReady(false); } });
    return () => { alive = false; };
  }, [open, settingsRevision]);
  const previousSnapshot = useRef<AssistantConversation>(undefined);
  const pluginRefreshTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(pluginRefreshTimer.current), []);
  useEffect(() => {
    const previous = previousSnapshot.current;
    previousSnapshot.current = conversation;
    if (!conversation) return;
    const turn = conversation.turns.at(-1);
    if (!turn) return;
    const sameConversation = previous?.id === conversation.id;
    const previousTurn = sameConversation ? previous.turns.at(-1) : undefined;
    const sameTurn = previousTurn?.id === turn.id;
    // A short first turn can already be finished in the send receipt. Use its local
    // submission to distinguish it from opening an already finished history entry.
    const firstLocalTurn = !sameConversation && turn.items.some(item =>
      item.submissionId && submitted.current.some(value => value.receipt.id === item.submissionId));
    const finished = turn.status !== "inProgress" &&
      (sameTurn ? previousTurn.status === "inProgress" : sameConversation || firstLocalTurn);
    const refresh = () => window.dispatchEvent(new Event("plugins-changed"));
    if (finished) {
      clearTimeout(pluginRefreshTimer.current);
      pluginRefreshTimer.current = undefined;
      refresh();
      onTurnFinished();
    } else if (pluginRefreshTimer.current === undefined && (turn.status === "inProgress" || sameTurn)) {
      const known = new Set(sameTurn ? previousTurn.items.filter(completedActivity).map(item => item.id) : []);
      if (turn.items.some(item => completedActivity(item) && !known.has(item.id))) {
        pluginRefreshTimer.current = setTimeout(() => {
          pluginRefreshTimer.current = undefined;
          refresh();
        }, pluginActivityRefreshDelay);
      }
    }
  }, [conversation]);
  useEffect(() => {
    if (!conversation) return;
    // Admission is enough; provider history remains provider-owned.
    const observed = new Set(conversation.turns.flatMap(turn => turn.items.filter(item => item.kind === "user").map(item => item.submissionId)));
    setSubmissions(previous => {
      const retained = previous.filter(value => !observed.has(value.receipt.id));
      return retained.length === previous.length ? previous : retained;
    });
  }, [conversation, setSubmissions]);
  // A restarted Host loses its live conversations. Require a successful snapshot before another automatic restore.
  const recovering = useRef<string>(undefined);
  const snapshotPending = useRef(false), receiptsPending = useRef(false);
  useEffect(() => {
    if (!observe || !observationReady || !enabled || setup) return;
    let alive = true, timer: ReturnType<typeof setTimeout> | undefined;
    let startedAt = 0;
    const schedule = () => {
      const running = current.current?.turns.some(turn => turn.status === "inProgress") || submitted.current.some(value => value.receipt.status === "pending");
      const delay = running ? Math.max(0, 100 - (performance.now() - startedAt)) : 600;
      if (alive && timer === undefined) timer = setTimeout(poll, delay);
    };
    const poll = async () => {
      timer = undefined;
      if (!alive) return;
      if (snapshotPending.current) { startedAt = performance.now(); schedule(); return; }
      startedAt = performance.now();
      const scope = submissionScope.current;
      const valid = () => alive && scope === submissionScope.current;
      // Receipt lookup never blocks text or replaces a newer same-conversation snapshot.
      if (!receiptsPending.current) {
        receiptsPending.current = true;
        void (async () => {
          for (const value of submitted.current) {
            if (value.fromStart || value.waitingForResume || value.receipt.status !== "pending" || current.current?.turns.some(turn => turn.items.some(item => item.submissionId === value.receipt.id))) continue;
            try {
              const result = await request<AssistantSubmissionResult>(`${ASSISTANT.conversationsRoute}?submissionId=${encodeURIComponent(value.receipt.id)}`);
              if (valid() && !(value.posting && result.submission.status === "unknown")) {
                applySubmission(result, { updateConversation: !current.current, reportFailure: result.submission.status === "rejected" });
              }
            } catch { /* Acceptance stays uncertain; never replay the message. */ }
            if (!valid()) return;
          }
        })().finally(() => { receiptsPending.current = false; });
      }
      const id = current.current?.id;
      if (!id || !valid()) { schedule(); return; }
      snapshotPending.current = true;
      try {
        const next = await request<AssistantConversation>(`${ASSISTANT.conversationsRoute}?id=${encodeURIComponent(id)}`);
        if (valid()) {
          recovering.current = undefined;
          // Streaming text and questions can change without a new turn or timestamp.
          setConversation(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
        }
      } catch (error) {
        if (valid() && error instanceof Error && error.message === "Resume the conversation first." && recovering.current !== id) {
          recovering.current = id;
          setProblem("");
          resume({ id, provider: current.current?.provider }, settings);
          return;
        }
        if (valid()) setProblem(errorText(error));
      } finally { snapshotPending.current = false; }
      schedule();
    };
    schedule();
    return () => { alive = false; clearTimeout(timer); };
  }, [observe, conversation?.id, observationReady, enabled, setup, settingsRevision]);
  // Only an actual POST starts the transport deadline. A pending Host receipt means preparation is still underway.
  const deliver = async (value: AssistantLocalSubmission, isCurrent: () => boolean) => {
    const { receipt: { id: submissionId }, conversationId: id, text: message, references: files } = value;
    const opening = target && (target.promise ?? resume({ id: target.id, provider: target.provider }, settings!));
    const paths = files.filter(file => file.kind !== "skill").map(file => file.path);
    const groups = messageGroups(paths);
    const document = documentPath ? { path: documentPath, ...groups.document } : undefined;
    const attached = paths.map((path, index) => Object.keys(groups.references[index]!).length ? { path, ...groups.references[index] } : path);
    const scope = submissionScope.current;
    const selected = () => scope === submissionScope.current;
    let choices: Choices = { provider: value.provider, permissionMode, model, effort, mode };
    if (opening) {
      try {
        const restored = await opening;
        choices = choicesFrom.conversation(restored, settings!);
        if (!choices.model) throw new Error("Choose a model and reasoning effort from the available list.");
      } catch (error) {
        setSubmissions(previous => previous.map(item => item.receipt.id === submissionId ? { ...item, waitingForResume: false,
          receipt: { ...item.receipt, status: "rejected", error: resumeErrorText(error) } } : item));
        return;
      }
      setSubmissions(previous => previous.map(item => item.receipt.id === submissionId
        ? { ...item, provider: choices.provider, waitingForResume: false, posting: true } : item));
    }
    const { provider: sendProvider, mode: sendMode } = choices;
    const body = { action: "send", submissionId, windowId, id, message,
      provider: sendProvider, permissionMode: choices.permissionMode, model: choices.model, reasoningEffort: choices.effort,
      ...(sendProvider && providerEngine(sendProvider) === "acp" && sendMode ? { mode: sendMode } : {}),
      references: attached,
      skills: files.filter(file => sendProvider === "codex" && file.kind === "skill").map(({ name, path }) => ({ name, path })), folders, document };
    const signal = AbortSignal.timeout(10_000);
    try {
      const result = await request<AssistantSubmissionResult>(ASSISTANT.conversationsRoute, body, signal)
        .catch(error => { if (signal.aborted) return lookup(submissionId); throw error; });
      if (value.fromStart) { finishStart(value, result); return; }
      // Saving defaults invalidates controls, not the destination of a first send.
      applySubmission(result, { updateConversation: selected() && current.current === conversation, reportFailure: selected() && isCurrent() });
    } catch (error) {
      if (value.fromStart) {
        finishStart(value, { submission: { ...value.receipt, status: "unknown", error: errorText(error) } });
        return;
      }
      setSubmissions(previous => previous.map(item => item.receipt.id === submissionId && item.receipt.status === "pending"
        ? { ...item, receipt: { ...item.receipt, status: "unknown", error: (error as Error).message } } : item));
    } finally {
      setSubmissions(previous => previous.map(item => item.receipt.id === submissionId ? { ...item, posting: false } : item));
    }
  };
  const send = (message: string, files: AssistantFileReference[], isCurrent: () => boolean, fromStart = false) => {
    const value: AssistantLocalSubmission = { fromStart: fromStart ? {
      scope: submissionScope.current, choices: { provider, model, effort, mode, permissionMode },
    } : undefined, provider, conversationId: owner, waitingForResume: !!target, posting: !target,
      receipt: { id: newSubmissionId(), status: "pending", conversationId: owner }, text: message, references: files };
    setSubmissions(previous => [...previous, value]);
    return deliver(value, isCurrent);
  };
  const retry = async (value: AssistantLocalSubmission, sendAsNew: boolean, isCurrent: () => boolean) => {
    const before = current.current;
    if (!sendAsNew && value.receipt.status === "unknown") {
      const result = await lookup(value.receipt.id);
      if (!isCurrent()) return;
      if (result.submission.status !== "rejected") {
        if (result.submission.status === "unknown") result.submission.error = "Unable to confirm acceptance";
        applySubmission(result, { updateConversation: current.current === before, manualLookup: true });
        return;
      }
    }
    const next: AssistantLocalSubmission = { ...value, provider, posting: !target, waitingForResume: !!target,
      receipt: { id: sendAsNew ? newSubmissionId() : value.receipt.id, status: "pending", conversationId: value.conversationId } };
    setSubmissions(previous => previous.map(item => item.receipt.id === value.receipt.id ? next : item));
    await deliver(next, isCurrent);
  };
  const discard = (value: AssistantLocalSubmission) => {
    leaveSubmissionScope();
    setSubmissions(previous => previous.filter(item => item.receipt.id !== value.receipt.id));
  };
  /** The one answer delivery, for the question card and the roster alike. The Host takes one answer per request and
   * refuses later ones; the reply is the answered conversation, shown at once when it is the shown one and returned
   * for the view that shows it elsewhere. */
  const answer = async (id: string, question: Pick<AssistantUserInput, "turnId" | "requestId">, answers: AssistantUserInputAnswers) => {
    const next = await request<AssistantConversation>(ASSISTANT.conversationsRoute, { action: "answer", id, turnId: question.turnId, requestId: question.requestId, answers });
    if (current.current?.id === next.id) setConversation(next);
    return next;
  };
  /** Shows a new empty conversation; the next send starts it. */
  const leaveConversation = () => { selectTarget(); setResumeProblem(undefined); current.current = undefined; setConversation(undefined); leaveSubmissionScope(); remember(); };
  /** Settings defaults for a new conversation, with the agent mode of `catalog`. */
  const applyDefaults = (catalog: AiModels | undefined) => { if (settings) apply(choicesFrom.settings(settings, catalog)); else apply({ mode: agentMode(catalog) }); };
  const switchProvider = (selected: AiProvider) => apply(choicesFrom.provider(selected, undefined, settings));
  const latest = useRef({ provider, model, settings }); latest.current = { provider, model, settings };
  /** A new conversation keeps a chosen mode and otherwise takes the provider's agent mode once its list arrives; a
   * provider chosen without a model takes its first one. */
  const catalogArrived = (value: AiModels) => {
    if (current.current) return;
    setMode(previous => previous || agentMode(value));
    const chosen = latest.current;
    if (chosen.provider !== value.provider || chosen.model) return;
    const { model: first, effort: firstEffort } = choicesFrom.provider(value.provider, value, chosen.settings);
    if (!first) return;
    latest.current = { ...chosen, model: first };
    setModel(first); setEffort(firstEffort);
  };
  return { settings, settingsLoaded, ready, setup, target, owner, resumeProblem, clearResumeProblem: () => { if (!target) setResumeProblem(undefined); }, conversation, setConversation, current,
    provider, permissionMode, model, effort, mode, setPermissionMode, setModel, setEffort, setMode,
    active, unresolved, visibleSubmissions, leaveSubmissionScope, leaveConversation, applyDefaults, switchProvider, catalogArrived,
    send, retry, discard, resume, answer };
}

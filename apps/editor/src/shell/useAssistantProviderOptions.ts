import { useEffect, useState } from "react";
import { observeAssistantProvider, type createAssistantRequest } from "../assistant-api.ts";
import { useFirstRunPreparing } from "../AssistantCliUpdate.tsx";
import { ASSISTANT, providerCli, type AiModels, type AiProvider, type AssistantDiagnostics } from "../../shared/assistant.ts";
import { i18n } from "../i18n.ts";

type Request = ReturnType<typeof createAssistantRequest>;

/** Why Ollama cannot be used; another failure keeps the Host's own message. */
export function unavailableReason(diagnostics: AssistantDiagnostics) {
  const reason = diagnostics.ollama?.unavailable;
  return reason ? i18n.t(reason === "unreachable" ? "Ollama is unreachable. Check the address and that Ollama is running." : reason === "no-models" ? "No models are installed in Ollama." : "Copilot CLI is not installed. Ollama runs through the Copilot CLI.") : diagnostics.error ?? "";
}
export function providerIssue(status: AssistantDiagnostics) {
  if (status.provider === "ollama" && !status.connected) return unavailableReason(status) || "Ollama is unreachable. Check the address and that Ollama is running.";
  if (status.provider === "copilot" && status.account === null) return "Sign in to GitHub Copilot to start a conversation.";
  if (!status.connected) return status.error ?? (status.provider === "copilot" ? "GitHub Copilot is unavailable on the Host." : "Codex CLI is unavailable on the Host.");
  if (status.provider === "codex" && !status.account) return "Sign in to Codex to start a conversation.";
  return "";
}
/**
 * The readiness check cannot tell a missing CLI from another failure; a sign-in or an Ollama server problem it can. A CLI
 * that did not answer within its first run (`slow`) would only make the diagnostics wait as long again.
 */
export const needsDetails = (status: AssistantDiagnostics) => !status.connected && status.account !== null && status.updateUnavailable !== "slow"
  && (status.provider !== "ollama" || status.ollama?.unavailable === "cli-missing");

/** Diagnostics that reached the provider (usable, or asking for a sign-in) replace the readiness that ran out of time before them. */
export const latestAnswer = (readiness: AssistantDiagnostics, details: AssistantDiagnostics | null) =>
  readiness.timedOut && details && (details.account === null || !providerIssue(details)) ? details : readiness;

/** Why the provider is not ready: its readiness (absent when that read failed) and, once read, its diagnostics (null when that read failed). `checking`: both are being read again; `preparing`: that waits for the CLI's first run. */
export type ProviderStatus = { provider: AiProvider; readiness?: AssistantDiagnostics; details?: AssistantDiagnostics | null; checking?: boolean; preparing?: boolean };

/**
 * Revalidate the cached model list and check readiness without running Settings diagnostics. Only when the provider
 * may lack its CLI does the panel read that one provider's diagnostics, for the step that installs it.
 * Drop replies for an earlier provider, read revision or opening.
 */
export function useAssistantProviderOptions({ request, open, ready, provider, opening, providerReadRevision, onModels, onReady }: {
  request: Request; open: boolean; ready: boolean; provider: AiProvider | ""; providerReadRevision: number;
  /** The provider of the conversation being opened, which waits for the same first run. */
  opening?: AiProvider | "";
  onModels(value: AiModels): void;
  /** The readiness check found `provider` ready. */
  onReady(provider: AiProvider): void;
}) {
  const [catalog, setModels] = useState<AiModels>();
  const [modelProblem, setModelProblem] = useState("");
  const [providerProblem, setProviderProblem] = useState("");
  const [status, setStatus] = useState<ProviderStatus & { revision: number }>();
  // The provider the last readiness check found ready.
  const [confirmed, setConfirmed] = useState<AiProvider>();
  // The check that ended last; until the current one has, the provider is being checked.
  const [ended, setEnded] = useState<{ provider: AiProvider; revision: number }>();
  const checking = open && ready && !!provider && !(ended?.provider === provider && ended.revision === providerReadRevision);
  const preparing = useFirstRunPreparing(request, checking && providerCli(provider) === "copilot" || open && !!opening && providerCli(opening) === "copilot");
  const models = catalog?.provider === provider ? catalog : undefined;
  useEffect(() => {
    if (!open || !ready || !provider) return;
    let alive = true;
    setEnded(undefined);
    const loadModels = () => { setModelProblem(""); void observeAssistantProvider(request<AiModels>, ASSISTANT.modelsRoute, provider, value => {
      if (!alive) return;
      setModels(value);
      onModels(value);
    }).catch(error => { if (alive) setModelProblem(i18n.t(error.message, { defaultValue: error.message })); }); };
    loadModels();
    const end = () => { if (alive) setEnded({ provider, revision: providerReadRevision }); };
    const usable = () => {
      setProviderProblem(""); setStatus(undefined); setConfirmed(provider);
      onReady(provider);
    };
    const show = (value: Omit<ProviderStatus, "provider">) => setStatus({ provider, revision: providerReadRevision, ...value });
    const notReady = (message: string, readiness?: AssistantDiagnostics) => {
      setConfirmed(undefined);
      setProviderProblem(message);
      // Earlier diagnostics only stand while the provider may still lack its CLI; a sign-in step drops a stale install.
      setStatus(previous => ({ provider, revision: providerReadRevision, readiness, details: previous?.provider === provider && previous.revision === providerReadRevision && !(readiness && !needsDetails(readiness)) ? previous.details : undefined }));
    };
    void request<AssistantDiagnostics>(`${ASSISTANT.diagnosticsRoute}?provider=${provider}&summary=readiness`).then(value => {
      if (!alive) return;
      const issue = providerIssue(value);
      if (!issue) { usable(); return; }
      notReady(issue, value);
      if (needsDetails(value)) return request<AssistantDiagnostics>(`${ASSISTANT.diagnosticsRoute}?provider=${provider}`).then(details => {
        if (!alive) return;
        const answer = latestAnswer(value, details), problem = providerIssue(answer);
        // The model list ran out of time with the readiness: read it again now that the CLI answers.
        if (!problem) { usable(); loadModels(); return; }
        setProviderProblem(problem); show({ readiness: answer, details });
      }, () => { if (alive) show({ readiness: value, details: null }); });
    }).catch(error => { if (alive) notReady(error.message); }).finally(end);
    return () => { alive = false; };
  }, [open, ready, provider, providerReadRevision]);
  /** Another provider was chosen: its own checks follow. */
  const clearProviderProblem = () => { setProviderProblem(""); setModelProblem(""); setStatus(undefined); setConfirmed(undefined); };
  return { models, setModels, providerProblem, modelProblem: providerProblem ? "" : modelProblem, clearProviderProblem,
    /** The readiness and, when read, the diagnostics behind `providerProblem`. */
    providerStatus: preparing && provider ? { provider, checking: true, preparing } : providerProblem && status?.provider === provider ? status.revision === providerReadRevision ? status : { ...status, checking: true } : undefined,
    /** The check, or the conversation being opened, waits for the Copilot CLI's first run. */
    preparing,
    /** The last readiness check found the chosen provider ready. */
    providerConfirmed: !providerProblem && confirmed === provider };
}

import { useEffect, useRef, useState } from "react";
import { observeAssistantProvider, type createAssistantRequest } from "../assistant-api.ts";
import { ASSISTANT, type AiModels, type AiProvider, type AssistantDiagnostics } from "../../shared/assistant.ts";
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
/** The readiness check cannot tell a missing CLI from another failure; a sign-in or an Ollama server problem it can. */
export const needsDetails = (status: AssistantDiagnostics) => !status.connected && status.account !== null
  && (status.provider !== "ollama" || status.ollama?.unavailable === "cli-missing");

/** Why the provider is not ready: its readiness (absent when that read failed) and, once read, its diagnostics (null when that read failed). */
export type ProviderStatus = { provider: AiProvider; readiness?: AssistantDiagnostics; details?: AssistantDiagnostics | null };

/**
 * Revalidate the cached model list and check readiness without running Settings diagnostics. Only when the provider
 * may lack its CLI does the panel read that one provider's diagnostics, for the step that installs it.
 * Drop replies for an earlier provider, read revision or opening.
 */
export function useAssistantProviderOptions({ request, open, ready, provider, providerReadRevision, onModels }: {
  request: Request; open: boolean; ready: boolean; provider: AiProvider | ""; providerReadRevision: number;
  onModels(value: AiModels): void;
}) {
  const [catalog, setModels] = useState<AiModels>();
  const [modelProblem, setModelProblem] = useState("");
  const [providerProblem, setProviderProblem] = useState("");
  const [status, setStatus] = useState<ProviderStatus>();
  // A provider seen not ready in this view; its next ready check reports it ready once.
  const unready = useRef<AiProvider>(undefined);
  const [recovered, setRecovered] = useState<AiProvider>();
  const models = catalog?.provider === provider ? catalog : undefined;
  useEffect(() => {
    if (!open || !ready || !provider) return;
    let alive = true;
    setModelProblem("");
    void observeAssistantProvider(request<AiModels>, ASSISTANT.modelsRoute, provider, value => {
      if (!alive) return;
      setModels(value);
      onModels(value);
    }).catch(error => { if (alive) setModelProblem(error.message); });
    const notReady = (message: string, readiness?: AssistantDiagnostics) => {
      unready.current = provider;
      setProviderProblem(message);
      // Earlier diagnostics only stand while the provider may still lack its CLI; a sign-in step drops a stale install.
      setStatus(previous => ({ provider, readiness, details: previous?.provider === provider && !(readiness && !needsDetails(readiness)) ? previous.details : undefined }));
    };
    void request<AssistantDiagnostics>(`${ASSISTANT.diagnosticsRoute}?provider=${provider}&summary=readiness`).then(value => {
      if (!alive) return;
      const issue = providerIssue(value);
      if (!issue) {
        setProviderProblem(""); setStatus(undefined);
        if (unready.current === provider) { unready.current = undefined; setRecovered(provider); }
        return;
      }
      notReady(issue, value);
      if (needsDetails(value)) void request<AssistantDiagnostics>(`${ASSISTANT.diagnosticsRoute}?provider=${provider}`).then(details => {
        if (alive) setStatus({ provider, readiness: value, details });
      }, () => { if (alive) setStatus({ provider, readiness: value, details: null }); });
    }).catch(error => { if (alive) notReady(error.message); });
    return () => { alive = false; };
  }, [open, ready, provider, providerReadRevision]);
  /** Another provider was chosen: its own checks follow. */
  const clearProviderProblem = () => { setProviderProblem(""); setModelProblem(""); setStatus(undefined); setRecovered(undefined); };
  return { models, setModels, providerProblem, modelProblem: providerProblem ? "" : modelProblem, clearProviderProblem,
    /** The readiness and, when read, the diagnostics behind `providerProblem`. */
    providerStatus: providerProblem && status?.provider === provider ? status : undefined,
    /** The provider just became ready after it was not; cleared by `dismissReady`. */
    providerReady: !providerProblem && recovered === provider, dismissReady: () => setRecovered(undefined) };
}

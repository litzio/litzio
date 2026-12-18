import { useEffect, useState } from "react";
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

/**
 * Revalidate the cached model list and check readiness without running Settings diagnostics.
 * Drop replies for an earlier provider, read revision or opening.
 */
export function useAssistantProviderOptions({ request, open, ready, provider, providerReadRevision, onModels }: {
  request: Request; open: boolean; ready: boolean; provider: AiProvider | ""; providerReadRevision: number;
  onModels(value: AiModels): void;
}) {
  const [catalog, setModels] = useState<AiModels>();
  const [modelProblem, setModelProblem] = useState("");
  const [providerProblem, setProviderProblem] = useState("");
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
    void request<AssistantDiagnostics>(`${ASSISTANT.diagnosticsRoute}?provider=${provider}&summary=readiness`).then(value => {
      if (!alive) return;
      setProviderProblem(providerIssue(value));
    }).catch(error => { if (alive) setProviderProblem(error.message); });
    return () => { alive = false; };
  }, [open, ready, provider, providerReadRevision]);
  const clearProviderProblem = () => { setProviderProblem(""); setModelProblem(""); };
  return { models, setModels, providerProblem, modelProblem: providerProblem ? "" : modelProblem, clearProviderProblem };
}

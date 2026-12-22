import type { NewSessionResponse } from "@agentclientprotocol/sdk";
import type { AiModel, AiModels, AiProvider } from "../shared/assistant.ts";
import { COPILOT_EFFORTS, copilotReasoning, copilotChoices, copilotOptions } from "./copilot-acp.ts";

export function copilotModels(provider: AiProvider, session: NewSessionResponse): AiModels {
  const reasoning = copilotReasoning(session);
  const supportedReasoningEfforts = reasoning ? copilotChoices(reasoning).map(value => ({ reasoningEffort: value.value, description: value.description ?? "" }))
    : COPILOT_EFFORTS.map(reasoningEffort => ({ reasoningEffort, description: "" }));
  const available: { modelId: string; name: string; description?: string | null }[] = session.models?.availableModels ?? [];
  // Copilot may return auto twice. Retain the first provider description, and synthesize only if absent.
  // Auto is GitHub's account routing, so Ollama lists only its own models.
  const models = available.filter((model, index) => available.findIndex(value => value.modelId === model.modelId) === index);
  if (!models.some(model => model.modelId === "auto")) models.unshift({ modelId: "auto", name: "Auto", description: "Let Copilot pick the best model" });
  return { provider, updatedAt: Date.now(), copilot: copilotOptions(session), models: models.map(model => ({
    id: model.modelId, model: model.modelId, displayName: model.name, description: model.description ?? "",
    defaultReasoningEffort: reasoning?.currentValue ?? "medium", supportedReasoningEfforts,
  })) };
}

export async function ollamaModel(url: string, name: string): Promise<AiModel> {
  const model: AiModel = { id: name, model: name, displayName: name, description: "", defaultReasoningEffort: "", supportedReasoningEfforts: [] };
  try {
    const response = await fetch(`${url}/api/show`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: name }), signal: AbortSignal.timeout(5_000) });
    if (!response.ok) return model;
    const details = await response.json();
    if (Array.isArray(details?.capabilities) && details.capabilities.includes("vision")) model.supportsVision = true;
    const thinking = details?.thinking;
    const values: unknown = thinking?.values;
    if (!Array.isArray(values) || !values.length || !values.includes(thinking.default) || new Set(values).size !== values.length) return model;
    if (values.length === 1 && values[0] === false) model.defaultReasoningEffort = "none";
    else if (values.length === 2 && values.includes(false) && values.includes(true)) {
      model.defaultReasoningEffort = thinking.default ? "medium" : "none";
      model.supportedReasoningEfforts = [{ reasoningEffort: "none", description: "Thinking off" }, { reasoningEffort: "medium", description: "Thinking on" }];
    } else if (values.every(value => COPILOT_EFFORTS.includes(value))) {
      model.defaultReasoningEffort = thinking.default;
      model.supportedReasoningEfforts = values.map(reasoningEffort => ({ reasoningEffort, description: "" }));
    }
  } catch { /* A model without readable thinking information uses its own default. */ }
  return model;
}

/** Ollama's own model list; the Copilot CLI's OpenAI-compatible connection serves inference only. */
export async function ollamaModels(url: string): Promise<string[]> {
  let response: Response;
  try { response = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(5_000) }); }
  catch (error) {
    const cause = (error as Error & { cause?: { code?: string; message?: string } }).cause;
    throw Object.assign(new Error(`Ollama is unavailable at ${url} (${cause?.code ?? cause?.message ?? (error as Error).message}). Start Ollama on the Host or check the Ollama address.`),
      (error as Error).name === "TimeoutError" ? { timedOut: true } : {});
  }
  if (!response.ok) throw new Error(`Ollama at ${url} returned HTTP ${response.status} for its model list.`);
  const value = await response.json().catch(() => undefined) as { models?: { name?: unknown }[] } | undefined;
  if (!Array.isArray(value?.models)) throw new Error(`Ollama at ${url} returned an unexpected model list.`);
  return value.models.flatMap(model => typeof model?.name === "string" && model.name ? [model.name] : []);
}

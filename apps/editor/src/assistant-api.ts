import { ASSISTANT_TRANSPORT_LIMITS } from "../shared/assistant-limits.ts";
import type { HostClient } from "./host-client.ts";
import { ASSISTANT, type AssistantConversation, type AiProvider, type AssistantSettings } from "../shared/assistant.ts";

/**
 * The first default provider, or a change made before there is one (the Ollama address), saved only while the Host
 * still has none and over the Host's current settings, so a default another window or the CLI set first is never
 * replaced and the other settings stay. `saved` is false then.
 */
export async function saveFirstDefault(client: HostClient, choice: Partial<AssistantSettings>) {
  const read = async (init?: RequestInit) => {
    const response = await client.request(ASSISTANT.settingsRoute, init);
    const value = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(value.error ?? "Could not save Assistant settings.");
    return value as AssistantSettings;
  };
  const current = await read();
  if (current.provider) return { settings: current, saved: false };
  return { settings: await read({ method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...current, ...choice }) }), saved: true };
}

export async function observeAssistantProvider<T>(
  request: (url: string) => Promise<T>, route: string, provider: AiProvider, update: (value: T) => void,
) {
  const url = `${route}?provider=${provider}`;
  update(await request(`${url}&cache=prefer`));
  update(await request(`${url}&cache=revalidate`));
}

/** A conversation owns this transport for its entire lifetime. */
export function createAssistantRequest(client: HostClient) {
  async function request<T>(url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const encoded = body ? JSON.stringify(body) : undefined;
    if (encoded && new TextEncoder().encode(encoded).byteLength > ASSISTANT_TRANSPORT_LIMITS.requestBytes) throw new Error("Assistant request exceeds byte limit.");
    const response = await client.request(url, { ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: encoded } : {}), signal });
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > ASSISTANT_TRANSPORT_LIMITS.responseBytes) throw new Error("Assistant response exceeds byte limit.");
    const data = JSON.parse(text);
    if (!response.ok) {
      throw Object.assign(new Error(data.error ?? response.statusText), data.firstRunTimedOut ? { firstRunTimedOut: true } : {});
    }
    return data;
  }

  // The panel and tabs share one in-flight restore per conversation, including a move between them.
  const restoring = new Map<string, Promise<AssistantConversation>>();
  function resume(id: string) {
    const pending = restoring.get(id);
    if (pending) return pending;
    const result = request<AssistantConversation>(ASSISTANT.conversationsRoute, { action: "resume", id })
      .then(value => {
        if (value.id !== id) throw new Error("Conversation was not found.");
        return value;
      }).finally(() => restoring.delete(id));
    restoring.set(id, result);
    return result;
  }
  return Object.assign(request, { resume });
}

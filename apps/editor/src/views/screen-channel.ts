import { serializeScreenChannelMessage, type JsonValue, type ScreenChannel } from "@litzio/plugin-sdk";
import type { HostScreenSignal, ScreenSignalPoll } from "../../shared/screen-signals.ts";
import { hostConnection, type HostClient } from "../host-client.ts";
import { newRecoveryId } from "../recovery-storage.ts";

// Local delivery stays synchronous and keeps the per-renderer client boundary.
const messages = new EventTarget();
const rendererId = typeof window === "undefined" ? "" : newRecoveryId();
const maxBytes = 4 * 1024;

type SignalMessage = { owner: string; client: HostClient; revision: string | undefined; sender?: AbortSignal; postedAt?: number; json: string };
type Subscriptions = { count: number; cursor?: string };
const subscriptions = new Map<HostClient, Map<string, Subscriptions>>();

function observeHostSignals(client: HostClient, owner: string) {
  const owners = subscriptions.get(client) ?? new Map<string, Subscriptions>();
  subscriptions.set(client, owners);
  const target = owners.get(owner) ?? { count: 0 };
  owners.set(owner, target);
  target.count++;
  return () => {
    if (--target.count) return;
    owners.delete(owner);
    if (!owners.size) subscriptions.delete(client);
  };
}

/** Each window reads the Host stream for its own live subscriptions. */
export function screenSignalPoll(client: HostClient) {
  const scope = hostConnection.screenScope(client);
  const owners = subscriptions.get(client);
  if (!scope || !owners?.size) return;
  const targets = new Map(owners);
  const polls: ScreenSignalPoll[] = [...targets].map(([plugin, target]) => ({ plugin, after: target.cursor }));
  return {
    polls,
    accept(signals: HostScreenSignal[]) {
      if (hostConnection.screenScope(client) !== scope) return;
      for (const { plugin, cursor, revision, postedAt, json } of signals) {
        const target = targets.get(plugin);
        if (!target || subscriptions.get(client)?.get(plugin) !== target || target.cursor === cursor) continue;
        target.cursor = cursor;
        messages.dispatchEvent(new CustomEvent<SignalMessage>("message", { detail: { owner: plugin, client, revision, postedAt, json } }));
      }
    },
  };
}

export function createScreenChannel(owner: string, client: HostClient, signal: AbortSignal, revision: string | undefined): ScreenChannel {
  const scope = hostConnection.screenScope(client);
  const address = rendererId && scope && typeof BroadcastChannel !== "undefined"
    ? `litzio:screen-signals:${JSON.stringify([scope, owner, revision])}` : undefined;
  const current = () => hostConnection.screenScope(client) === scope;
  return Object.freeze({
    post(message: JsonValue) {
      if (signal.aborted || !current()) return;
      const json = serializeScreenChannelMessage(message);
      messages.dispatchEvent(new CustomEvent<SignalMessage>("message", { detail: { owner, client, revision, sender: signal, json } }));
      if (address && !signal.aborted && current()) {
        const channel = new BroadcastChannel(address);
        try { channel.postMessage({ rendererId, json }); }
        finally { channel.close(); }
      }
    },
    subscribe(handler: (message: JsonValue) => void) {
      if (signal.aborted) return () => {};
      const subscribedAt = Date.now();
      const stopObservingHost = scope && revision && current() ? observeHostSignals(client, owner) : undefined;
      const receive = (event: Event) => {
        const detail = (event as CustomEvent<SignalMessage>).detail;
        if (detail.sender !== signal && detail.owner === owner && detail.client === client &&
            detail.revision === revision && current() &&
            // The local Host and window use the same clock. Ambiguous same-ms signals may be missed.
            (detail.postedAt === undefined || detail.postedAt > subscribedAt)) handler(JSON.parse(detail.json));
      };
      messages.addEventListener("message", receive, { signal });
      // A subscription creates its own endpoint so earlier posts cannot queue for it.
      const channel = address ? new BroadcastChannel(address) : undefined;
      channel?.addEventListener("message", ({ data }) => {
        if (!signal.aborted && current() && typeof data?.rendererId === "string" && data.rendererId !== rendererId &&
            typeof data.json === "string" && new TextEncoder().encode(data.json).length <= maxBytes) {
          let value: JsonValue;
          try { value = JSON.parse(data.json); } catch { return; }
          handler(value);
        }
      });
      let subscribed = true;
      const unsubscribe = () => {
        if (!subscribed) return;
        subscribed = false;
        stopObservingHost?.();
        messages.removeEventListener("message", receive);
        signal.removeEventListener("abort", unsubscribe);
        channel?.close();
      };
      signal.addEventListener("abort", unsubscribe, { once: true });
      return unsubscribe;
    },
  });
}

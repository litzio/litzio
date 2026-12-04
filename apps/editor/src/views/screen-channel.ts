import { PluginPublicError, preparePluginStorageValue, type JsonValue, type ScreenChannel } from "@litzio/plugin-sdk";
import { hostConnection, type HostClient } from "../host-client.ts";
import { newRecoveryId } from "../recovery-storage.ts";

// Local delivery stays synchronous and keeps the per-renderer client boundary.
const messages = new EventTarget();
const rendererId = typeof window === "undefined" ? "" : newRecoveryId();
const maxBytes = 4 * 1024;

type SignalMessage = { owner: string; client: HostClient; revision: string | undefined; sender: AbortSignal; json: string };

export function createScreenChannel(owner: string, client: HostClient, signal: AbortSignal, revision: string | undefined): ScreenChannel {
  const scope = hostConnection.screenScope(client);
  const address = rendererId && scope && typeof BroadcastChannel !== "undefined"
    ? `litzio:screen-signals:${JSON.stringify([scope, owner, revision])}` : undefined;
  const current = () => hostConnection.screenScope(client) === scope;
  return Object.freeze({
    post(message: JsonValue) {
      if (signal.aborted || !current()) return;
      let json: string;
      try {
        json = JSON.stringify(preparePluginStorageValue(message));
      } catch (error) {
        if (error instanceof PluginPublicError && error.code === "storage_limit") {
          throw new PluginPublicError("screen_channel_limit", `Screen messages are limited to ${maxBytes} UTF-8 bytes.`);
        }
        throw new PluginPublicError("screen_channel_invalid_message", "Screen messages must be JSON values.");
      }
      if (new TextEncoder().encode(json).length > maxBytes) {
        throw new PluginPublicError("screen_channel_limit", `Screen messages are limited to ${maxBytes} UTF-8 bytes.`);
      }
      messages.dispatchEvent(new CustomEvent<SignalMessage>("message", { detail: { owner, client, revision, sender: signal, json } }));
      if (address && !signal.aborted && current()) {
        const channel = new BroadcastChannel(address);
        try { channel.postMessage({ rendererId, json }); }
        finally { channel.close(); }
      }
    },
    subscribe(handler: (message: JsonValue) => void) {
      if (signal.aborted) return () => {};
      const receive = (event: Event) => {
        const detail = (event as CustomEvent<SignalMessage>).detail;
        if (detail.sender !== signal && detail.owner === owner && detail.client === client &&
            detail.revision === revision && current()) handler(JSON.parse(detail.json));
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
      const unsubscribe = () => {
        messages.removeEventListener("message", receive);
        signal.removeEventListener("abort", unsubscribe);
        channel?.close();
      };
      signal.addEventListener("abort", unsubscribe, { once: true });
      return unsubscribe;
    },
  });
}

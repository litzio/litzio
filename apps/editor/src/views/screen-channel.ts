import { PluginPublicError, preparePluginStorageValue, type JsonValue, type ScreenChannel } from "@litzio/plugin-sdk";
import type { HostClient } from "../host-client.ts";

// One renderer per window. Listeners are owned by each mounted screen revision.
const messages = new EventTarget();
const maxBytes = 4 * 1024;

type SignalMessage = { owner: string; client: HostClient; sender: AbortSignal; json: string };

export function createScreenChannel(owner: string, client: HostClient, signal: AbortSignal): ScreenChannel {
  return Object.freeze({
    post(message: JsonValue) {
      if (signal.aborted) return;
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
      messages.dispatchEvent(new CustomEvent<SignalMessage>("message", { detail: { owner, client, sender: signal, json } }));
    },
    subscribe(handler: (message: JsonValue) => void) {
      const receive = (event: Event) => {
        const detail = (event as CustomEvent<SignalMessage>).detail;
        if (detail.sender !== signal && detail.owner === owner && detail.client === client) handler(JSON.parse(detail.json));
      };
      messages.addEventListener("message", receive, { signal });
      return () => messages.removeEventListener("message", receive);
    },
  });
}

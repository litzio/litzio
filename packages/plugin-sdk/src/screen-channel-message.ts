import { preparePluginStorageValue } from "./plugin-storage.ts";
import { PluginPublicError } from "./public-error.ts";

/** @internal Shared by the screen, plugin process and Host. */
export function serializeScreenChannelMessage(message: unknown): string {
  const maxBytes = 4 * 1024;
  const limit = () => new PluginPublicError("screen_channel_limit", `Screen messages are limited to ${maxBytes} UTF-8 bytes.`);
  let json: string;
  try {
    json = JSON.stringify(preparePluginStorageValue(message));
  } catch (error) {
    if (error instanceof PluginPublicError && error.code === "storage_limit") throw limit();
    throw new PluginPublicError("screen_channel_invalid_message", "Screen messages must be JSON values.");
  }
  if (new TextEncoder().encode(json).length > maxBytes) throw limit();
  return json;
}

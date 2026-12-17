import { randomUUID } from "node:crypto";
import { PluginPublicError, type PluginBadge, type PluginNotification } from "@litzio/plugin-sdk";
import { safePluginValue } from "./secret-redaction.ts";

export function pluginBadge(value: unknown): PluginBadge | undefined {
  if (value === null) return undefined;
  const { count, tone } = (value ?? {}) as PluginBadge;
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(key => key !== "count" && key !== "tone") ||
      (count !== undefined && (!Number.isInteger(count) || count < 0)) ||
      (tone !== undefined && tone !== "info" && tone !== "warning" && tone !== "error")) {
    throw new PluginPublicError("badge_invalid_input", "Supply a nonnegative integer count and an info, warning or error tone.");
  }
  return count === 0 ? undefined : value as PluginBadge;
}

const MAX_PLUGIN_NOTIFICATIONS = 20;
export type ActiveNotification = PluginNotification & { occurrence: string };

export function setPluginNotification(notifications: Map<string, ActiveNotification>,
  method: unknown, id: unknown, value: unknown, secrets: readonly string[]) {
  if (typeof id !== "string" || !id.trim() || safePluginValue(id, secrets) !== id) {
    throw new PluginPublicError("notification_invalid_id", "Supply a non-empty notification ID without secrets.");
  }
  if (method === "clear") { notifications.delete(id); return; }
  const { message, severity } = (value ?? {}) as { message?: unknown; severity?: unknown };
  if (method !== "notify" || typeof message !== "string" || !message.trim() ||
      (severity !== "info" && severity !== "warning" && severity !== "error")) {
    throw new PluginPublicError("notification_invalid_input", "Supply a non-empty message and an info, warning or error severity.");
  }
  // Updates retain both the occurrence and the original insertion order.
  const occurrence = notifications.get(id)?.occurrence ?? randomUUID();
  notifications.set(id, { id, message: safePluginValue(message, secrets), severity, occurrence });
  if (notifications.size > MAX_PLUGIN_NOTIFICATIONS) notifications.delete(notifications.keys().next().value!);
}

import type { ConnectionStatus } from "@litzio/plugin-sdk";

export const CONNECTIONS_API = "/api/connections";
/** For the settings screen only. Plugins and the CLI receive ConnectionStatus without these. Times are epoch milliseconds. */
export type ConnectionDetails = { issued: boolean; login?: string; email?: string; tokenName?: string; expiresAt?: number; checkedAt?: number };
export type AccountConnection = ConnectionStatus & { revision: string | null; details?: ConnectionDetails };
export type ConnectionAction = "status" | "register" | "check" | "disconnect";

export function jiraBaseUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^https?:\/\/[^/]/i.test(value) || /[\\?#\s]/.test(value)) return;
  const url = URL.parse(value);
  if (!url || url.username || url.password || !url.hostname) return;
  return url.origin + url.pathname.replace(/\/+$/, "");
}

export function jiraAccount(value: unknown) {
  if (!value || typeof value !== "object") return;
  const { name, key, displayName, emailAddress } = value as Record<string, unknown>;
  const id = key ?? name;
  const accountName = displayName ?? name;
  const text = (entry: unknown) => typeof entry === "string" && entry.trim() || undefined;
  if (typeof id === "string" && id.trim() && typeof accountName === "string" && accountName.trim())
    return { id, accountName, login: text(name), email: text(emailAddress) };
}

/** A whole number of milliseconds that Date can represent. */
export const isMoment = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 8.64e15;

function confirmedDetails(value: unknown): ConnectionDetails | undefined {
  if (!value || typeof value !== "object") return;
  const { issued, login, email, tokenName, expiresAt, checkedAt } = value as ConnectionDetails;
  if (typeof issued === "boolean" &&
      [login, email, tokenName].every(entry => entry === undefined || typeof entry === "string" && entry.trim()) &&
      [expiresAt, checkedAt].every(entry => entry === undefined || isMoment(entry)))
    return { issued, login, email, tokenName, expiresAt, checkedAt };
}

/** Validate and project only public fields before treating a write as confirmed. */
export function confirmedConnection(value: unknown, action: ConnectionAction): AccountConnection | undefined {
  if (!value || typeof value !== "object") return;
  const { receipt, connection } = value as { receipt?: Record<string, unknown>; connection?: AccountConnection };
  if (receipt?.operation !== "connections." + action || receipt.outcome !== "success" || receipt.scope !== "host" ||
      receipt.version !== 1 || typeof receipt.requestId !== "string" || !receipt.requestId || connection?.service !== "jira") return;
  const { configured, status, baseUrl, accountName, revision } = connection;
  const details = confirmedDetails(connection.details);
  if (configured === false && status === "disconnected" && revision === null && (action === "status" || action === "disconnect"))
    return { configured, service: "jira", status, revision };
  if (configured === true && (status === "connected" || status === "needs_reauth" && action !== "register") &&
      action !== "disconnect" && baseUrl && jiraBaseUrl(baseUrl) === baseUrl && typeof accountName === "string" && accountName.trim() &&
      typeof revision === "string" && revision && details) return { configured, status, service: "jira", baseUrl, accountName, revision, details };
}

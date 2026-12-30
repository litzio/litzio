import type { AssistantAccountUsage } from "../shared/assistant.ts";

/** `fresh` always asks the provider; `current` is a screen that keeps showing a value it has already read. */
export type UsageRead = "fresh" | "current";

/**
 * Whether a remembered value still answers `read`. Without `read` it stands for a minute, so screens that open together
 * share one provider read. `current` has no age: an idle screen never causes a provider read by itself. A reset that
 * has passed since the value was read ends it either way; the value read after it does not end again at the same reset.
 */
export function usageStands(value: AssistantAccountUsage, read?: UsageRead) {
  const now = Date.now();
  const resets = [...(value.rateLimits ?? []).flatMap(bucket => [...bucket.windows, bucket.individualLimit]), ...value.copilotLimits ?? []];
  return read !== "fresh" && (read === "current" || now - value.checkedAt < 60_000)
    && !resets.some(limit => limit?.resetsAt && limit.resetsAt * 1000 > value.checkedAt && limit.resetsAt * 1000 <= now);
}

type Snapshot = Record<string, any>;
const known = (value: Snapshot) => Object.fromEntries(Object.entries(value).filter(([, field]) => field !== null && field !== undefined));

/** The buckets of an `account/rateLimits/read` response, the account's ordinary one (`rateLimits`) first. */
export function codexLimits({ rateLimits, rateLimitsByLimitId }: Snapshot): Record<string, Snapshot> {
  return { [rateLimits?.limitId ?? "codex"]: rateLimits, ...rateLimitsByLimitId };
}

/**
 * `account/rateLimits/updated` carries one bucket, and a null field means "not reported", not "cleared": it is laid over
 * the last read. Undefined when there is nothing to lay it over and the limits have to be read again.
 */
export function mergeCodexLimits(limits: Record<string, Snapshot> | undefined, update: Snapshot | undefined) {
  const id = update?.limitId ?? "codex", previous = limits?.[id];
  if (!update || !previous) return undefined;
  const next = known(update);
  for (const window of ["primary", "secondary"]) if (next[window]) next[window] = { ...previous[window], ...known(next[window]) };
  return { ...limits, [id]: { ...previous, ...next } };
}

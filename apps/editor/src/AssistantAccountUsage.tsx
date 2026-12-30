import { useEffect, useState } from "react";
import { useHostClient } from "./host-context.tsx";
import { createAssistantRequest } from "./assistant-api.ts";
import { ASSISTANT, type AssistantAccountUsage } from "../shared/assistant.ts";
import { i18n } from "./i18n.ts";

/** Settings and the composer's usage line share the same account and quota wording. */
export function AssistantAccount({ value }: { value?: AssistantAccountUsage }) {
  if (value?.accountError) return <>{i18n.t("Unavailable")}</>;
  const account = value?.account;
  if (!account) return <>{i18n.t("Codex login is required on the Host.")}</>;
  if (account.type !== "chatgpt") return <>{i18n.t("API key login")}</>;
  return <>{[i18n.t("ChatGPT login"), account.email, account.planType].filter(Boolean).join(" · ")}</>;
}

function windowDuration(minutes: number | null) {
  if (minutes === null) return "—";
  if (minutes === 10_080) return i18n.t("Weekly");
  const days = Math.floor(minutes / 1440), hours = Math.floor(minutes % 1440 / 60), remainder = minutes % 60;
  return ([[days, "day"], [hours, "hour"], [remainder, "minute"]] as const)
    .filter(([value, unit]) => value || unit === "minute" && minutes === 0)
    .map(([value, unit]) => new Intl.NumberFormat(i18n.resolvedLanguage, { style: "unit", unit, unitDisplay: "long" }).format(value)).join(" ");
}

function resetTime(seconds: number) {
  const date = new Date(seconds * 1000), now = new Date();
  const today = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  return new Intl.DateTimeFormat(i18n.resolvedLanguage, {
    ...(today ? {} : { month: "numeric", day: "numeric" }), hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(date);
}

function formatUsed(percent: number | string) {
  return `${percent}% ${i18n.t("used")}`;
}

type RateLimitBucket = NonNullable<AssistantAccountUsage["rateLimits"]>[number];

function individualPercent(individual: RateLimitBucket["individualLimit"]) {
  return individual?.remainingPercent != null ? 100 - individual.remainingPercent
    : individual?.used != null && individual.limit != null && individual.limit > 0 ? individual.used / individual.limit * 100 : undefined;
}

/**
 * The account limits the provider reports as a ratio, by name; nothing for an API key, an unlimited or absent limit, or
 * a failed read. Codex may meter several buckets and does not say which one a model uses, so its ordinary one is shown.
 */
export function usedLimits(value?: AssistantAccountUsage): { name: string; percent: number; resetsAt?: number | null }[] {
  if (!value || value.rateLimitsError) return [];
  if (value.provider === "copilot") return (value.copilotLimits ?? []).flatMap(({ kind, remaining, resetsAt }) =>
    remaining === "unlimited" ? [] : [{ name: i18n.t(kind === "chat" ? "Copilot chat" : "Premium requests"), percent: 100 - remaining, resetsAt }]);
  const bucket = value.rateLimits?.[0];
  if (!bucket || value.account === null || value.account && value.account.type !== "chatgpt") return [];
  const individual = individualPercent(bucket.individualLimit);
  return [...bucket.windows.map(window => ({ name: window.windowDurationMins === null ? "" : windowDuration(window.windowDurationMins), percent: window.usedPercent, resetsAt: window.resetsAt })),
    ...(individual === undefined ? [] : [{ name: i18n.t("Individual limit"), percent: individual, resetsAt: bucket.individualLimit?.resetsAt }])];
}

/** From here a used share is a warning: an account limit also tells when it resets. */
export const NEARLY_USED = 80;

export function UsedLimit({ name, percent, resetsAt }: ReturnType<typeof usedLimits>[number]) {
  const used = Math.round(percent), value = `${name} ${used}%`.trim();
  if (used < NEARLY_USED) return <span>{value}</span>;
  return <span data-tone="warning">{resetsAt && resetsAt * 1000 > Date.now() ? i18n.t("{{value}}, resets {{time}}", { value, time: resetTime(resetsAt) }) : value}</span>;
}

export function AssistantRateLimits({ value }: { value?: AssistantAccountUsage }) {
  if (!value || value.rateLimitsError || !value.rateLimits) return <>{i18n.t("Unavailable")}</>;
  if (!value?.rateLimits?.length) return <>{i18n.t("No usage information")}</>;
  const number = (value: number | null, round = false) => value === null ? "—" : value.toLocaleString(i18n.resolvedLanguage, { maximumFractionDigits: round ? 0 : 20 });
  return <div className="grid gap-2">{value.rateLimits.map(bucket => {
    const individual = bucket.individualLimit;
    const hasIndividual = individual && Object.values(individual).some(value => value !== null);
    const usedPercent = individualPercent(individual);
    return <div key={bucket.name}><p>{[bucket.name, bucket.planType].filter(Boolean).join(" · ")}</p>
    {bucket.windows.map((window, index) => <p className="whitespace-nowrap" key={index}>{windowDuration(window.windowDurationMins)} · {formatUsed(window.usedPercent)}
      {window.resetsAt ? ` · ${i18n.t("Resets {{time}}", { time: resetTime(window.resetsAt) })}` : ""}</p>)}
    {hasIndividual ? <>
      <p className="whitespace-nowrap">{i18n.t("Individual limit")} · {number(individual.used, true)} / {number(individual.limit)}
        {usedPercent !== undefined ? ` · ${formatUsed(Math.round(usedPercent))}` : ""}
        {individual.resetsAt ? ` · ${i18n.t("Resets {{time}}", { time: resetTime(individual.resetsAt) })}` : ""}</p>
      {individual.remainingPercent !== null ? <p>{i18n.t("{{percent}}% remaining", { percent: number(individual.remainingPercent) })}</p> : null}
    </> : null}
    {bucket.credits ? <p>{i18n.t(bucket.credits.unlimited ? "Unlimited credits" : bucket.credits.hasCredits ? "Credits available" : "No credits")}
      {bucket.credits.balance !== null ? ` · ${number(bucket.credits.balance)}` : ""}</p> : null}
    {bucket.spendControlReached ? <p><strong>{i18n.t("Spending limit reached.")}</strong></p> : null}
    {!bucket.windows.length && !hasIndividual && !bucket.credits && !bucket.spendControlReached ? <p>{i18n.t("No usage information")}</p> : null}
  </div>; })}</div>;
}

/**
 * The provider's account usage while `provider` is given and the window is visible. The first read of a shown screen may
 * ask the provider; the later ones only take what the Host already knows (`cache=current`), so an idle screen never
 * makes the Host ask again. `changed` is read at once: a finished response or a provider that became ready.
 */
export function useAccountUsage(provider?: "codex" | "copilot", changed?: string) {
  const client = useHostClient();
  const [value, setValue] = useState<AssistantAccountUsage>();
  const [failed, setFailed] = useState<typeof provider>();
  useEffect(() => {
    if (!provider) return;
    const request = createAssistantRequest(client);
    let controller = new AbortController(), timer: ReturnType<typeof setTimeout> | undefined;
    const read = async (cache = "") => {
      const { signal } = controller;
      try {
        const next = await request<AssistantAccountUsage>(`${ASSISTANT.diagnosticsRoute}?provider=${provider}&summary=account-usage${cache}`, undefined, signal);
        if (!signal.aborted) { setValue(next); setFailed(undefined); }
      } catch { if (!signal.aborted) { setValue(undefined); setFailed(provider); } }
      if (!signal.aborted) timer = setTimeout(() => void read("&cache=current"), 5_000);
    };
    const follow = () => {
      controller.abort(); clearTimeout(timer);
      if (document.visibilityState === "hidden") return;
      controller = new AbortController(); void read();
    };
    follow();
    document.addEventListener("visibilitychange", follow);
    return () => { document.removeEventListener("visibilitychange", follow); controller.abort(); clearTimeout(timer); };
  }, [client, provider, changed]);
  return { value: value?.provider === provider ? value : undefined, failed: !!provider && failed === provider };
}

export function CopilotLimits({ value, failed }: ReturnType<typeof useAccountUsage>) {
  if (failed || value?.rateLimitsError) return <p>{i18n.t("Unable to check")}</p>;
  if (!value) return <p>{i18n.t("Loading…")}</p>;
  if (!value.copilotLimits?.length) return <p>{i18n.t("No usage information")}</p>;
  return <div className="grid gap-2">{value.copilotLimits.map(({ kind, remaining, resetsAt }) =>
    <div key={kind}>
      <p>{i18n.t(kind === "chat" ? "Copilot chat" : "Premium requests")}</p>
      <p>{remaining === "unlimited" ? i18n.t("Unlimited") : formatUsed((100 - remaining).toLocaleString(i18n.resolvedLanguage))}
        {resetsAt && resetsAt * 1000 > Date.now() ? ` · ${i18n.t("Resets {{time}}", { time: resetTime(resetsAt) })}` : ""}</p>
    </div>)}</div>;
}

import { type AiProvider, type AssistantConversation } from "../../shared/assistant.ts";
import { AssistantAccount, AssistantRateLimits, CopilotLimits, NEARLY_USED, UsedLimit, usedLimits, useAccountUsage } from "../AssistantAccountUsage.tsx";
import { i18n } from "../i18n.ts";
import { Tooltip, TooltipTrigger, TooltipContent } from "../components/ui/tooltip.tsx";

/**
 * What is left to work with, below the composer: the account limits the provider reports as a ratio and the
 * conversation's context. The line is one hover and keyboard stop for the details, and keeps its place without values.
 */
export function AssistantUsageLine({ provider, active, changed, usage, percent, copilotUsage, accountUsage }: {
  provider: AiProvider | ""; active: boolean;
  /** Changes when the account usage may have changed: a finished response or a provider that became ready. */
  changed: string;
  usage?: AssistantConversation["tokenUsage"]; percent: number | null; accountUsage?: boolean; copilotUsage?: AssistantConversation["copilotUsage"];
}) {
  const { value, failed } = useAccountUsage(active && (provider === "codex" || provider === "copilot" && accountUsage) ? provider : undefined, changed);
  const limits = failed ? [] : usedLimits(value);
  const context = usage ? `${usage.used.toLocaleString()} / ${usage.limit?.toLocaleString() ?? "?"} ${i18n.t("tokens")}${percent !== null ? ` · ${percent}%` : ""}` : i18n.t("Context usage is not available yet.");
  return <Tooltip>
    <TooltipTrigger render={<div className="assistant-usage type-helper" tabIndex={0} role="group" aria-label={i18n.t("Usage")} />}>
      {limits.length ? <span className="assistant-usage-limits"><span>{i18n.t("Usage")}</span>{limits.map((limit, index) => <UsedLimit key={index} {...limit} />)}</span> : null}
      <span className="assistant-usage-context" data-tone={percent !== null && percent >= NEARLY_USED ? "warning" : undefined}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" />{percent ? <circle cx="12" cy="12" r="9" pathLength="100" strokeDasharray={`${percent} 100`} /> : null}</svg>
        {i18n.t("Context")}{percent !== null ? ` ${percent}%` : ""}
      </span>
    </TooltipTrigger>
    <TooltipContent className="assistant-choice-help pointer-events-none max-w-md"><div className="min-w-0 break-words">
      <p>{context}</p>
      {provider !== "codex" ? <div className="mt-2 border-t border-current/20 pt-2">
        <strong>{i18n.t("This conversation")}</strong>
        {/* Ollama has no account, billing or limits: only the engine's session usage. */}
        {provider === "copilot" && copilotUsage?.cost ? <p>{i18n.t("Session cost")}: {String(copilotUsage.cost.amount)} {copilotUsage.cost.currency}</p> : null}
        {copilotUsage?.prompt ? <p>{i18n.t("Latest reported usage")}: {copilotUsage.prompt.totalTokens.toLocaleString()} {i18n.t("tokens")} ({i18n.t("Input tokens")}: {copilotUsage.prompt.inputTokens.toLocaleString()}, {i18n.t("Output tokens")}: {copilotUsage.prompt.outputTokens.toLocaleString()})</p> : null}
        {!(provider === "copilot" && copilotUsage?.cost) && !copilotUsage?.prompt ? <p>{i18n.t("Unavailable")}</p> : null}
        {provider === "copilot" && !accountUsage ? <p className="mt-2">{i18n.t("Copilot does not provide account limit information.")}</p> : null}
      </div> : null}
      {provider === "copilot" && accountUsage ? <div className="mt-2 border-t border-current/20 pt-2">
        <strong>{i18n.t("Usage and limits")}</strong>
        <CopilotLimits value={value} failed={failed} />
      </div> : null}
      {provider === "codex" ? <div className="mt-2 border-t border-current/20 pt-2">
        <strong>{i18n.t("Account")}</strong>
        <p className="break-all">{value ? <AssistantAccount value={value} /> : i18n.t(failed ? "Unavailable" : "Loading…")}</p>
        {value?.account?.type === "chatgpt" || failed || value?.accountError ? <div className="mt-2">
          <strong>{i18n.t("Usage and limits")}</strong>
          <div>{value ? <AssistantRateLimits value={value} /> : i18n.t("Unavailable")}</div>
        </div> : null}
      </div> : null}
    </div></TooltipContent>
  </Tooltip>;
}

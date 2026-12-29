import { useState, type ReactNode } from "react";
import { type AiProvider, type AssistantConversation } from "../../shared/assistant.ts";
import { AssistantAccount, AssistantRateLimits, CopilotLimits, useAccountUsage } from "../AssistantAccountUsage.tsx";
import { i18n } from "../i18n.ts";
import { Tooltip, TooltipTrigger, TooltipContent } from "../components/ui/tooltip.tsx";

export function AssistantUsageTooltip({ provider, active, context, copilotUsage, accountUsage, children }: { provider: AiProvider | ""; active: boolean; context: string; accountUsage?: boolean; copilotUsage?: AssistantConversation["copilotUsage"]; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { value, failed } = useAccountUsage(active && open && (provider === "codex" || provider === "copilot" && accountUsage) ? provider : undefined);
  return <Tooltip onOpenChange={setOpen}>
    <TooltipTrigger render={<span className="assistant-usage" tabIndex={0} role="img" aria-label={i18n.t("Context usage")} />}>{children}</TooltipTrigger>
    <TooltipContent className="max-w-md"><div className="min-w-0 break-words">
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

import { useMemo, useState } from "react";
import type { HostClient } from "../host-client.ts";
import { ASSISTANT, providerCli, type AiProvider } from "../../shared/assistant.ts";
import { CliActionButton, CliDeviceCode, CliUpdateResult, signInEnded, useCliUpdate, useTerminalReturn } from "../AssistantCliUpdate.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Status } from "@/components/ui/status.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip.tsx";
import { InPlaceStatus } from "../ui/primitives.tsx";
import { i18n, type MessageKey } from "../i18n.ts";
import { providerLabel } from "./AssistantHistory.tsx";
import { needsDetails, type ProviderStatus } from "./useAssistantProviderOptions.ts";

/** The CLI run routes take a method; the Assistant transport posts whenever it has a body. */
function cliRequest(client: HostClient) {
  return async function request<T>(route: string, method = "GET", body?: unknown): Promise<T> {
    const response = await client.request(route, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
    const value = await response.json();
    if (!response.ok) throw new Error(value.error ?? `HTTP ${response.status}`);
    return value;
  };
}

export const FIRST_RUN = "Preparing Copilot for its first run… This can take a few minutes." satisfies MessageKey;

/**
 * What stops the provider, from the checks already made; the Host's own reason stays in the tooltip. While those are
 * checked again they no longer say what to do: only that it is being checked (`signIn`: after a sign-in), or that the
 * CLI is getting ready for its first run.
 */
export function setupStep({ readiness, details, checking, preparing }: Partial<ProviderStatus>, signIn = false): { label: MessageKey; tone?: "progress" | "error"; action?: boolean; update?: boolean; address?: boolean; recheck?: boolean } {
  const pending = { label: preparing ? FIRST_RUN : signIn ? "Checking sign-in…" : "Checking…", tone: "progress" } as const;
  const unavailable = readiness?.ollama?.unavailable;
  if (unavailable === "unreachable") return { label: "Server connection required", address: true };
  if (unavailable === "no-models") return { label: "No models" };
  if (checking) return pending;
  if (readiness?.account === null) return { label: "Login required", action: true };
  // Every CLI found does not run: install again. VS Code's launcher refused by policy: nothing to do here.
  if (details?.updateUnavailable === "policy") return { label: "Blocked by policy", tone: "error" };
  if (details?.updateUnavailable === "broken") return { label: "Installation damaged", action: true };
  // A CLI that did not answer in time is there, whatever else is known of it.
  const slow = { label: "Slow to respond", recheck: true } as const;
  if ((details ?? readiness)?.updateUnavailable === "slow") return slow;
  if (unavailable === "cli-missing" || details?.path === null || details?.updateUnavailable === "missing") return { label: "Install required", action: true };
  if (readiness && needsDetails(readiness) && details === undefined) return pending;
  if (/Codex .+ or later is required\./.test(details?.error ?? readiness?.error ?? "")) return { label: "Update required", action: true, update: true };
  // A check that ran out of time is slow, not refused.
  if (readiness?.timedOut) return slow;
  return { label: "Unavailable", tone: "error" };
}

/**
 * The line for a chosen provider that is not ready, in the panel and in Settings' first setup: its state and the next
 * step, with the same install and sign-in parts as the diagnostics. A finished run re-reads only this provider.
 * `attached` sits under the provider's own row: it leaves out the name and fills the one next step.
 */
export function AssistantProviderSetup({ client, provider, status, reason, onSettings, settingsDisabled, onRecheck, attached = false }: {
  client: HostClient; provider: AiProvider; status?: ProviderStatus; reason: string;
  onSettings(provider: AiProvider): void; settingsDisabled?: boolean; onRecheck(): void; attached?: boolean;
}) {
  const request = useMemo(() => cliRequest(client), [client]);
  const cli = providerCli(provider);
  const run = useCliUpdate(cli, request, finished => { if (!finished.firstRunTimedOut) onRecheck(); });
  const [terminalOpened, setTerminalOpened] = useState(false), [problem, setProblem] = useState("");
  const terminal = () => void request(ASSISTANT.providerLoginRoute, "POST", { provider: cli, terminal: true })
    .then(() => setTerminalOpened(true), (error: Error) => setProblem(error.message));
  const running = run.update?.status === "running";
  const step = setupStep(status ?? {}, signInEnded(provider, run.update, terminalOpened));
  const checking = step.tone === "progress";
  // A first run that used up its limit waits for [Check again].
  useTerminalReturn(terminalOpened && !checking && !running && status?.readiness?.updateUnavailable !== "slow", onRecheck);
  const detail = i18n.t(reason, { defaultValue: reason });
  return <InPlaceStatus className="assistant-provider-status" data-testid="assistant-provider-setup">
    {attached ? null : <span className="type-item-name">{providerLabel(provider)}</span>}
    {checking ? <Status variant="plain" tone="progress" label={i18n.t(step.label)} /> : <Tooltip><TooltipTrigger render={<span tabIndex={0} aria-description={detail} />}>
      <Status variant="plain" tone={step.tone ?? "warning"} label={i18n.t(step.label)} />
    </TooltipTrigger><TooltipContent className="assistant-choice-help pointer-events-none">{detail}</TooltipContent></Tooltip>}
    {step.action || running ? <CliActionButton provider={cli} diagnostics={status?.details ?? status?.readiness} run={run.update} start={run.start} cancel={run.cancel}
      terminal={terminal} terminalOpened={terminalOpened} offerUpdate={!!step.update} primary={attached} /> : null}
    {step.recheck && !running ? <Button type="button" size="sm" variant="outline" onClick={onRecheck}>{i18n.t("Check again")}</Button> : null}
    <Button type="button" size="sm" variant="outline" disabled={settingsDisabled} onClick={() => onSettings(provider)}>{i18n.t(step.address ? "Set address" : "Diagnostics")}</Button>
    <CliDeviceCode run={run.update} />
    <CliUpdateResult update={run.update} problem={problem || run.problem} output={false} />
  </InPlaceStatus>;
}

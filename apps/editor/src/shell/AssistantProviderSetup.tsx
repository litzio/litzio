import { useMemo, useState } from "react";
import type { HostClient } from "../host-client.ts";
import { ASSISTANT, providerCli, type AiProvider } from "../../shared/assistant.ts";
import { CliActionButton, CliDeviceCode, CliUpdateResult, useCliUpdate } from "../AssistantCliUpdate.tsx";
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

/** What stops the provider, from the checks already made; the Host's own reason stays in the tooltip. */
function setupStep({ readiness, details }: Partial<ProviderStatus>): { label: MessageKey; tone?: "progress" | "error"; action?: boolean; update?: boolean; address?: boolean } {
  const unavailable = readiness?.ollama?.unavailable;
  if (unavailable === "unreachable") return { label: "Server connection required", address: true };
  if (unavailable === "no-models") return { label: "No models" };
  if (readiness?.account === null) return { label: "Login required", action: true };
  if (unavailable === "cli-missing" || details?.path === null) return { label: "Install required", action: true };
  if (readiness && needsDetails(readiness) && details === undefined) return { label: "Checking…", tone: "progress" };
  if (/Codex .+ or later is required\./.test(details?.error ?? readiness?.error ?? "")) return { label: "Update required", action: true, update: true };
  return { label: "Unavailable", tone: "error" };
}

/**
 * The panel's line for a chosen provider that is not ready: its state and the next step, with the same install and
 * sign-in parts as Assistant settings. A finished run re-reads only this provider; settings open on its diagnostics.
 */
export function AssistantProviderSetup({ client, provider, status, reason, onSettings, settingsDisabled, onRecheck }: {
  client: HostClient; provider: AiProvider; status?: ProviderStatus; reason: string;
  onSettings(provider: AiProvider): void; settingsDisabled?: boolean; onRecheck(): void;
}) {
  const request = useMemo(() => cliRequest(client), [client]);
  const cli = providerCli(provider);
  const run = useCliUpdate(cli, request, onRecheck);
  const [terminalOpened, setTerminalOpened] = useState(false), [problem, setProblem] = useState("");
  const terminal = () => void request(ASSISTANT.providerLoginRoute, "POST", { provider: cli, terminal: true })
    .then(() => setTerminalOpened(true), (error: Error) => setProblem(error.message));
  const step = setupStep(status ?? {});
  const running = run.update?.status === "running";
  const detail = i18n.t(reason, { defaultValue: reason });
  return <InPlaceStatus className="assistant-provider-status" data-testid="assistant-provider-setup">
    <span className="type-item-name">{providerLabel(provider)}</span>
    <Tooltip><TooltipTrigger render={<span tabIndex={0} aria-description={detail} />}>
      <Status variant="plain" tone={step.tone ?? "warning"} label={i18n.t(step.label)} />
    </TooltipTrigger><TooltipContent>{detail}</TooltipContent></Tooltip>
    {step.action || running ? <CliActionButton provider={cli} diagnostics={status?.details ?? status?.readiness} run={run.update} start={run.start} cancel={run.cancel}
      terminal={terminal} terminalOpened={terminalOpened} offerUpdate={!!step.update} /> : null}
    <Button type="button" size="sm" variant="outline" disabled={settingsDisabled} onClick={() => onSettings(provider)}>{i18n.t(step.address ? "Set address" : "Diagnostics")}</Button>
    <CliDeviceCode run={run.update} />
    <CliUpdateResult update={run.update} problem={problem || run.problem} output={false} />
  </InPlaceStatus>;
}

/** After the panel saw the provider not ready and then ready, while no default provider is set: offer it as the default. */
export function AssistantProviderReady({ provider, disabled, onUseDefault }: { provider: AiProvider; disabled: boolean; onUseDefault(): void }) {
  return <InPlaceStatus className="assistant-provider-status" data-testid="assistant-provider-ready">
    <span className="type-item-name">{providerLabel(provider)}</span>
    <Status variant="plain" tone="ok" label={i18n.t("Ready to use")} />
    <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={onUseDefault}>{i18n.t("Use as default")}</Button>
  </InPlaceStatus>;
}

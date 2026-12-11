import { useNotifications } from "./components/ui/notification-center.tsx";
import { useEffect, useRef, useState } from "react";
import { Status } from "./components/ui/status.tsx";
import { Button } from "./components/ui/button.tsx";
import { Row } from "./components/ui/row.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "./components/ui/tooltip.tsx";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "./components/ui/dropdown-menu.tsx";
import { CopyButton } from "./components/CopyButton.tsx";
import { ChevronDown } from "lucide-react";
import { openExternalLink } from "./link-opening.ts";
import { i18n } from "./i18n.ts";
import { ASSISTANT, type ProviderCli, type ProviderCliAction, type AssistantDiagnostics, type ProviderUpdate } from "../shared/assistant.ts";

type Request = <T>(route: string, method?: string, body?: unknown) => Promise<T>;
const POLL_MS = 1000;
/** The command a person runs themselves when the Host cannot install the CLI. */
const INSTALL_COMMAND = "winget install --id GitHub.Copilot";
const ROUTES: Record<ProviderCliAction, string> = { update: ASSISTANT.providerUpdateRoute, install: ASSISTANT.providerInstallRoute, login: ASSISTANT.providerLoginRoute };

/** Latest-release status beside the installed version; the Host owns the comparison. */
export function CliVersionStatus({ diagnostics }: { diagnostics?: AssistantDiagnostics }) {
  // A missing CLI has no version to compare; its line offers the install or the reason instead.
  if (!diagnostics?.versionStatus || diagnostics.updateUnavailable === "missing") return null;
  const status = diagnostics.versionStatus;
  const checked = diagnostics.latestCheckedAt ? new Date(diagnostics.latestCheckedAt).toLocaleString() : "";
  return <Tooltip><TooltipTrigger render={<span tabIndex={0} data-testid="assistant-cli-version-status" />}>
    <Status variant="plain" tone={status === "current" ? "ok" : status === "available" ? "warning" : "neutral"}
      label={i18n.t(status === "current" ? "Up to date" : status === "available" ? "Newer version available" : "Couldn't check")} />
  </TooltipTrigger><TooltipContent>{status === "unknown" ? i18n.t("Could not read the latest public release. Run diagnostics to check again.")
    : `${i18n.t("Latest release {{version}}", { version: diagnostics.latestVersion ?? "" })} · ${i18n.t("Last checked")}: ${checked}`}</TooltipContent></Tooltip>;
}

/**
 * Follows the executable's one run on the target Host (its update, installation or the Copilot sign-in) and starts one;
 * the run continues while this screen is closed.
 */
export function useCliUpdate(provider: ProviderCli, request: Request, finished: () => void) {
  const [update, setUpdate] = useState<ProviderUpdate>();
  const [problem, setProblem] = useState("");
  const start = useRef<(action: ProviderCliAction, deviceCode?: boolean) => Promise<void>>(async () => {});
  const cancel = useRef<() => Promise<void>>(async () => {}), onFinished = useRef(finished);
  onFinished.current = finished;
  useEffect(() => {
    let alive = true, timer: ReturnType<typeof setTimeout> | undefined, running = false, route: string = ASSISTANT.providerUpdateRoute;
    setUpdate(undefined); setProblem("");
    const show = (value: ProviderUpdate) => {
      if (!alive) return;
      // The Host re-read diagnostics before it reported the result.
      if (running && value.status !== "running") onFinished.current();
      running = value.status === "running"; setUpdate(value);
      // Only the sign-in's own read carries its device code.
      route = running && value.action === "login" ? ASSISTANT.providerLoginRoute : ASSISTANT.providerUpdateRoute;
      clearTimeout(timer);
      if (running) timer = setTimeout(() => void follow(), POLL_MS);
    };
    const fail = (error: Error) => { if (alive) setProblem(error.message); };
    const follow = () => request<ProviderUpdate>(`${route}?provider=${provider}`).then(show, fail);
    void follow();
    start.current = async (action, deviceCode) => {
      setProblem("");
      await request<ProviderUpdate>(ROUTES[action], "POST", { provider, ...(deviceCode ? { deviceCode } : {}) }).then(show, fail);
    };
    cancel.current = async () => { await request<ProviderUpdate>(ASSISTANT.providerLoginRoute, "DELETE", { provider }).then(show, fail); };
    return () => { alive = false; clearTimeout(timer); };
  }, [provider]);
  return { update, problem, start: (action: ProviderCliAction = "update", deviceCode?: boolean) => void start.current(action, deviceCode), cancel: () => void cancel.current() };
}

/**
 * The CLI line's next step: [Install] while the Host can install the missing CLI, [Sign in] while the Copilot CLI asks
 * for a sign-in, otherwise [Update]. A run in progress shows its own state whatever the diagnostics say.
 */
export function CliActionButton({ provider, diagnostics, run, start, cancel }: { provider: ProviderCli; diagnostics?: AssistantDiagnostics; run?: ProviderUpdate;
  start(action: ProviderCliAction, deviceCode?: boolean): void; cancel(): void }) {
  const running = run?.status === "running" ? run.action ?? "update" : undefined;
  // The wait and its [Cancel] wrap together, so [Cancel] never reads as a label of the next value.
  if (running === "login") return <span className="agent-cli-run" data-testid="assistant-cli-login-waiting">
    <Status variant="plain" tone="progress" label={i18n.t(run?.loginMethod === "device-code" ? "Waiting for the device code" : "Waiting for browser approval")} />
    <Button variant="ghost" size="sm" data-testid="assistant-cli-login-cancel" onClick={cancel}>{i18n.t("Cancel")}</Button>
  </span>;
  if (running === "install" || !running && diagnostics?.installable) return <Tooltip><TooltipTrigger render={<span />}>
    <Button variant="outline" size="sm" data-testid="assistant-cli-install" disabled={!!running} onClick={() => start("install")}>{i18n.t(running ? "Installing…" : "Install")}</Button>
  </TooltipTrigger><TooltipContent>{i18n.t("Runs {{command}} on the Host.", { command: INSTALL_COMMAND })}</TooltipContent></Tooltip>;
  if (!running && provider === "copilot" && diagnostics?.account === null) return <DropdownMenu><Tooltip><TooltipTrigger render={<span />}>
    <DropdownMenuTrigger render={<Button variant="outline" size="sm" data-testid="assistant-cli-login" />}>{i18n.t("Sign in")}<ChevronDown aria-hidden="true" /></DropdownMenuTrigger>
  </TooltipTrigger><TooltipContent>{i18n.t("Runs copilot login on the Host. The Copilot CLI keeps the sign-in itself.")}</TooltipContent></Tooltip>
    <DropdownMenuContent align="start">
      <DropdownMenuItem onClick={() => start("login")}>{i18n.t("Sign in with the browser")}</DropdownMenuItem>
      <DropdownMenuItem onClick={() => start("login", true)}>{i18n.t("Sign in with a device code")}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
  return <CliUpdateButton provider={provider} diagnostics={diagnostics} running={!!running} start={() => start("update")} />;
}

/** The device flow's address and one-time code while the sign-in waits for them. */
export function CliDeviceCode({ run }: { run?: ProviderUpdate }) {
  const code = run?.status === "running" ? run.deviceCode : undefined;
  if (!code) return null;
  return <Row kind="fact" label={i18n.t("Device code")} testId="assistant-cli-device-code"><span className="agent-cli-device-code">
    <code>{code.code}</code><CopyButton text={code.code} label={i18n.t("Copy code")} iconOnly />
    <Tooltip><TooltipTrigger render={<Button variant="outline" size="sm" onClick={() => openExternalLink(code.url)} />}>{i18n.t("Open address")}</TooltipTrigger><TooltipContent>{code.url}</TooltipContent></Tooltip>
  </span></Row>;
}

function CliUpdateButton({ provider, diagnostics, running, start }: { provider: ProviderCli; diagnostics?: AssistantDiagnostics; running: boolean; start(): void }) {
  const reason = diagnostics?.updateUnavailable === "missing" ? i18n.t("The CLI was not found on the Host.")
    : diagnostics?.updateUnavailable === "unsupported" ? i18n.t("This CLI version has no update command. Update it the way you installed it.")
    // The screen only: the Host operation and CLI still run the CLI's own update when it is current.
    : diagnostics?.versionStatus === "current" ? i18n.t("Already up to date.") : undefined;
  const command = provider === "copilot" ? "copilot update" : "codex update";
  return <Tooltip><TooltipTrigger render={<span tabIndex={reason ? 0 : -1} />}>
    <Button variant="outline" size="sm" data-testid="assistant-cli-update" disabled={!diagnostics || running || !!reason} onClick={start}>{i18n.t(running ? "Updating…" : "Update")}</Button>
  </TooltipTrigger><TooltipContent>{reason ?? i18n.t("Runs {{command}} on the Host.", { command })}</TooltipContent></Tooltip>;
}

const RESULTS = {
  update: { succeeded: "Updated. If a response is running, the new version is used after it finishes.", failed: "Could not update.", exit: "Could not update (exit code {{code}}).", timedOut: "The update did not finish within the time limit." },
  install: { succeeded: "Installed the Copilot CLI.", failed: "Could not install.", exit: "Could not install (exit code {{code}}).", timedOut: "It did not finish within the time limit." },
  login: { succeeded: "Signed in to GitHub Copilot.", failed: "Could not sign in.", exit: "Could not sign in (exit code {{code}}).", timedOut: "It did not finish within the time limit." },
} as const;

/** Result and output of the last run in this daemon session; a cancelled sign-in reports nothing. Without output, only the result and the manual install. */
export function CliUpdateResult({ update, problem, output: showOutput = true }: { update?: ProviderUpdate; problem: string; output?: boolean }) {
  const finished = update?.status === "succeeded" || update?.status === "failed";
  const texts = RESULTS[update?.action ?? "update"];
  const failure = update?.timedOut ? i18n.t(texts.timedOut) : update?.error ? i18n.t(update.error as never) : "";
  const result = !finished || update.cancelled ? "" : update.status === "succeeded" ? i18n.t(texts.succeeded)
    : (update.exitCode == null ? i18n.t(texts.failed) : i18n.t(texts.exit, { code: update.exitCode })) + (failure ? ` ${failure}` : "");
  const message = problem || result;
  const occurrence = problem ? "request" : update?.startedAt ?? update?.finishedAt ?? "result";
  useNotifications(message ? [{ id: `assistant-cli-update:${occurrence}:${message}`, testId: "assistant-cli-update-result", message,
    severity: !problem && update?.status === "succeeded" ? "info" : "error" }] : []);
  if (problem || update?.status === "idle") return null;
  // Without a Host install, the person runs the command themselves.
  const manual = update?.action === "install" && update.status === "failed" ? <Row kind="fact" label={i18n.t("Install manually")} testId="assistant-cli-install-command"><span className="agent-cli-device-code">
    <code>{INSTALL_COMMAND}</code><CopyButton text={INSTALL_COMMAND} label={i18n.t("Copy command")} iconOnly />
  </span></Row> : null;
  if (!update?.output || !showOutput) return manual;
  const output = <pre className="agent-cli-update-output" data-testid="assistant-cli-update-output">{update.outputTruncated ? "…\n" : ""}{update.output}</pre>;
  if (!finished) return output;
  return <>{manual}<details className="agent-cli-update-result"><summary>{i18n.t("Output")}</summary>{output}</details></>;
}

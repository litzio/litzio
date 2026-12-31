import { useNotifications } from "./components/ui/notification-center.tsx";
import { Fragment, useEffect, useRef, useState } from "react";
import { Status } from "./components/ui/status.tsx";
import { Button } from "./components/ui/button.tsx";
import { Row } from "./components/ui/row.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "./components/ui/tooltip.tsx";
import { CopyButton } from "./components/CopyButton.tsx";
import { openExternalLink } from "./link-opening.ts";
import { i18n } from "./i18n.ts";
import { formatDateTime } from "./format-time.ts";
import { ASSISTANT, CLI_POLICY, providerCli, wingetInstall, type AiProvider, type ProviderCli, type ProviderCliAction, type AssistantCliVersion, type AssistantDiagnostics, type ProviderUpdate } from "../shared/assistant.ts";

type Request = <T>(route: string, method?: string, body?: unknown) => Promise<T>;
const POLL_MS = 1000;
/** The command a person runs themselves when the Host cannot install the CLI. */
const installCommand = (provider: ProviderCli) => ["winget", ...wingetInstall(provider)].join(" ");
const ROUTES: Record<ProviderCliAction, string> = { update: ASSISTANT.providerUpdateRoute, install: ASSISTANT.providerInstallRoute, login: ASSISTANT.providerLoginRoute };

/** Why the CLI's own update cannot run, as the Host reported it. */
export const CLI_PROBLEMS = {
  missing: "The CLI was not found on the Host.",
  broken: "The CLI on the Host does not run. Install it again.",
  policy: "An administrator policy (CopilotCliCommand) does not allow the Copilot CLI.",
  slow: "The CLI did not answer in time, so its version could not be read. Run diagnostics again.",
  unsupported: "This CLI version has no update command. Update it the way you installed it.",
} as const satisfies Record<NonNullable<AssistantDiagnostics["updateUnavailable"]>, string>;

/** Latest-release status beside the installed version; the Host owns the comparison. */
export function CliVersionStatus({ diagnostics }: { diagnostics?: AssistantDiagnostics }) {
  // Without a CLI that answers its version there is nothing to compare; its line offers the install or the reason instead.
  if (!diagnostics?.versionStatus || diagnostics.updateUnavailable && diagnostics.updateUnavailable !== "unsupported") return null;
  const status = diagnostics.versionStatus;
  const checked = diagnostics.latestCheckedAt ? formatDateTime(new Date(diagnostics.latestCheckedAt)) : "";
  return <Tooltip><TooltipTrigger render={<span tabIndex={0} data-testid="assistant-cli-version-status" />}>
    <Status variant="plain" tone={status === "current" ? "ok" : status === "available" ? "warning" : "neutral"}
      label={i18n.t(status === "current" ? "Up to date" : status === "available" ? "Newer version available" : "Couldn't check")} />
  </TooltipTrigger><TooltipContent>{status === "unknown" ? i18n.t("Could not read the latest public release. Run diagnostics to check again.")
    : `${i18n.t("Latest release {{version}}", { version: diagnostics.latestVersion ?? "" })} · ${i18n.t("Last checked")}: ${checked}`}</TooltipContent></Tooltip>;
}

/**
 * The provider list's line under the name: the installed version and whether a newer one is out, or the update in
 * progress. Nothing without a CLI that answers its version. `runtime` names the CLI where the row's provider is not its own.
 */
export function cliVersionLine(version: AssistantCliVersion | undefined, updating: boolean, runtime = false) {
  const installed = versionNumber(version?.version), latest = version?.latestVersion;
  if (!version || !installed) return undefined;
  const newer = version.versionStatus === "available" && latest;
  const text = updating && newer ? `${installed} → ${latest}`
    : newer ? i18n.t("New version {{latest}} available · Now {{version}}", { latest, version: installed })
    : version.versionStatus === "current" ? i18n.t("{{version}} · Up to date", { version: installed })
    : version.updateUnavailable ? installed : i18n.t("{{version}} · Couldn't check for a new version", { version: installed });
  return <span className={newer && !updating ? "agent-provider-newer" : undefined}>{runtime ? "Copilot CLI " : ""}{text}</span>;
}
/** The CLIs print their name around the number. */
export const versionNumber = (value?: string | null) => value?.match(/\d+\.\d+\.\d+(?:-[\w.]*\w)?/)?.[0];

/**
 * Follows the executable's one run on the target Host (its update, installation or the provider's sign-in) and starts
 * one; the run continues while this screen is closed. `deviceCode` asks Codex for its device code instead of the browser.
 */
export function useCliUpdate(provider: ProviderCli, request: Request, finished: (run: ProviderUpdate) => void) {
  const [update, setUpdate] = useState<ProviderUpdate>();
  const [problem, setProblem] = useState("");
  const start = useRef<(action: ProviderCliAction, deviceCode?: boolean) => Promise<void>>(async () => {});
  const cancel = useRef<() => Promise<void>>(async () => {}), onFinished = useRef(finished);
  onFinished.current = finished;
  useEffect(() => {
    let alive = true, timer: ReturnType<typeof setTimeout> | undefined, running = false, route: string = ASSISTANT.providerUpdateRoute;
    let opening: number | undefined;
    setUpdate(undefined); setProblem("");
    const show = (value: ProviderUpdate) => {
      if (!alive) return;
      // The Host re-read diagnostics before it reported the result.
      if (running && value.status !== "running") onFinished.current(value);
      // The screen that started the sign-in opens its address once: the device page, or Codex's browser sign-in.
      const address = value.deviceCode?.url ?? value.loginUrl;
      if (opening !== undefined && value.startedAt === opening && value.status === "running" && address) {
        opening = undefined;
        openExternalLink(address);
      }
      running = value.status === "running"; setUpdate(value);
      // Only the sign-in's own read carries its address and device code.
      route = running && value.action === "login" ? ASSISTANT.providerLoginRoute : ASSISTANT.providerUpdateRoute;
      clearTimeout(timer);
      if (running) timer = setTimeout(() => void follow(), POLL_MS);
    };
    const fail = (error: Error) => { if (alive) setProblem(error.message); };
    // One read that fails does not end the follow: the run goes on at the Host, and a lost connection is reported elsewhere.
    const follow = () => request<ProviderUpdate>(`${route}?provider=${provider}`).then(show, (error: Error) => {
      if (!running) fail(error); else if (alive) { clearTimeout(timer); timer = setTimeout(() => void follow(), POLL_MS); }
    });
    void follow();
    start.current = async (action, deviceCode) => {
      setProblem("");
      await request<ProviderUpdate>(ROUTES[action], "POST", { provider, ...(deviceCode ? { deviceCode: true } : {}) }).then(value => {
        if (action === "login") opening = value.startedAt;
        show(value);
      }, fail);
    };
    cancel.current = async () => { opening = undefined; await request<ProviderUpdate>(ASSISTANT.providerLoginRoute, "DELETE", { provider }).then(show, fail); };
    return () => { alive = false; clearTimeout(timer); };
  }, [provider]);
  return { update, problem, start: (action: ProviderCliAction = "update", deviceCode?: boolean) => void start.current(action, deviceCode), cancel: () => void cancel.current() };
}

/**
 * Whether the Copilot CLI is still getting ready for its first run on the Host, asked only while a check of a provider
 * that uses it goes on.
 */
export function useFirstRunPreparing(request: <T>(route: string) => Promise<T>, checking: boolean) {
  const [preparing, setPreparing] = useState(false), latest = useRef(request);
  latest.current = request;
  useEffect(() => {
    if (!checking) return;
    let alive = true, timer: ReturnType<typeof setTimeout>;
    const follow = () => {
      timer = setTimeout(() => void latest.current<ProviderUpdate>(`${ASSISTANT.providerUpdateRoute}?provider=copilot`)
        .then(run => { if (alive) setPreparing(!!run.preparing); }, () => {}).finally(() => { if (alive) follow(); }), POLL_MS);
    };
    follow();
    return () => { alive = false; clearTimeout(timer); setPreparing(false); };
  }, [checking]);
  return checking && preparing;
}

/** The sign-in this screen ran or opened in a terminal has ended or may have: its check says so. */
export const signInEnded = (provider: AiProvider, run: ProviderUpdate | undefined, terminalOpened: boolean) =>
  provider === providerCli(provider) && (terminalOpened || run?.action === "login" && run.status === "succeeded");

/** While `waiting` for a sign-in opened in a terminal, coming back to the window checks once; a check in progress ends the wait. */
export function useTerminalReturn(waiting: boolean, recheck: () => void) {
  const latest = useRef(recheck);
  latest.current = recheck;
  useEffect(() => {
    if (!waiting) return;
    const stop = () => { window.removeEventListener("focus", returned); document.removeEventListener("visibilitychange", returned); };
    const returned = () => { if (document.hidden) return; stop(); latest.current(); };
    window.addEventListener("focus", returned); document.addEventListener("visibilitychange", returned);
    return stop;
  }, [waiting]);
}

/**
 * The CLI line's next step: [Install] while the Host can install the missing CLI, [Sign in] while the provider asks for
 * a sign-in, otherwise [Update]. A run in progress shows its own state whatever the diagnostics say. Codex signs in with
 * the browser and offers its device code beside it; the terminal is its alternative once the sign-in here has failed.
 * Copilot has the one device flow and always offers the terminal.
 * `offerUpdate={false}` (the Assistant panel's setup line) shows only a first-use step or the run, never [Update].
 */
/** `primary` fills the install or sign-in button where it is the screen's one next step. */
export function CliActionButton({ provider, diagnostics, run, start, cancel, terminal, terminalOpened, offerUpdate = true, primary = false }: { provider: ProviderCli; diagnostics?: Partial<AssistantDiagnostics>; run?: ProviderUpdate;
  start(action: ProviderCliAction, deviceCode?: boolean): void; cancel(): void; terminal(): void; terminalOpened: boolean; offerUpdate?: boolean; primary?: boolean }) {
  const running = run?.status === "running" ? run.action ?? "update" : undefined;
  // The wait and its [Cancel] wrap together, so [Cancel] never reads as a label of the next value.
  if (running === "login") {
    const address = run?.loginUrl;
    return <span className="agent-cli-run" data-testid="assistant-cli-login-waiting">
      <Status variant="plain" tone="progress" label={i18n.t(provider === "copilot" || run?.deviceCode ? "Waiting for the device code" : address ? "Waiting for the browser sign-in" : "Checking…")} />
      {address ? <Button variant="outline" size="sm" data-testid="assistant-cli-login-open" onClick={() => openExternalLink(address)}>{i18n.t("Open address")}</Button> : null}
      <Button variant="ghost" size="sm" data-testid="assistant-cli-login-cancel" onClick={cancel}>{i18n.t("Cancel")}</Button>
    </span>;
  }
  if (running === "install" || !running && diagnostics?.installable) return <Tooltip><TooltipTrigger render={<span />}>
    <Button pending={!!running} pendingLabel={i18n.t("Installing…")} variant={primary ? "default" : "outline"} size="sm" data-testid="assistant-cli-install" disabled={!!running} onClick={() => start("install")}>{i18n.t("Install")}</Button>
  </TooltipTrigger><TooltipContent className="assistant-choice-help pointer-events-none">{i18n.t("Runs {{command}} on the Host.", { command: installCommand(provider) })}</TooltipContent></Tooltip>;
  if (!running && diagnostics?.account === null) {
    const failed = run?.action === "login" && run.status === "failed" && !run.cancelled, command = `${provider} login`;
    return <>
      <Button variant={primary ? "default" : "outline"} size="sm" data-testid="assistant-cli-login" onClick={() => start("login")}>{i18n.t("Sign in")}</Button>
      {provider === "codex" ? <Tooltip><TooltipTrigger render={<Button variant="outline" size="sm" data-testid="assistant-cli-login-device" onClick={() => start("login", true)} />}>{i18n.t("Sign in with a device code")}</TooltipTrigger>
        <TooltipContent className="assistant-choice-help pointer-events-none">{i18n.t("For when the browser sign-in does not work: enter a one-time code on the sign-in page.")}</TooltipContent></Tooltip> : null}
      {terminalOpened ? <span className="type-helper">{i18n.t("Come back here after signing in in the terminal to check again.")}</span>
        : failed ? <Status variant="plain" tone="error" label={i18n.t("Could not sign in.")} /> : null}
      {provider === "codex" && !failed && !terminalOpened ? null
        : diagnostics.terminalLogin ? <Button variant="outline" size="sm" data-testid="assistant-cli-login-terminal" onClick={terminal}>{i18n.t("Sign in in a terminal")}</Button>
        : <span className="agent-cli-device-code"><code>{command}</code><CopyButton text={command} label={i18n.t("Copy command")} iconOnly /></span>}
    </>;
  }
  return offerUpdate || running ? <CliUpdateButton provider={provider} diagnostics={diagnostics} running={!!running} start={() => start("update")} /> : null;
}

/** The device flow's address and one-time code while the sign-in waits for them. */
export function CliDeviceCode({ run }: { run?: ProviderUpdate }) {
  const code = run?.status === "running" ? run.deviceCode : undefined;
  if (!code) return null;
  return <Row kind="fact" label={i18n.t("Device code")} testId="assistant-cli-device-code"><span className="agent-cli-device-code">
    <code>{code.code}</code><CopyButton text={code.code} label={i18n.t("Copy code")} iconOnly />
    <Tooltip><TooltipTrigger render={<Button variant="outline" size="sm" onClick={() => openExternalLink(code.url)} />}>{i18n.t("Open address")}</TooltipTrigger><TooltipContent className="assistant-choice-help pointer-events-none">{code.url}</TooltipContent></Tooltip>
  </span></Row>;
}

function CliUpdateButton({ provider, diagnostics, running, start }: { provider: ProviderCli; diagnostics?: Partial<AssistantDiagnostics>; running: boolean; start(): void }) {
  const reason = diagnostics?.updateUnavailable ? i18n.t(CLI_PROBLEMS[diagnostics.updateUnavailable])
    // The screen only: the Host operation and CLI still run the CLI's own update when it is current.
    : diagnostics?.versionStatus === "current" ? i18n.t("Already up to date.") : undefined;
  const command = provider === "copilot" ? "copilot update" : "codex update";
  return <Tooltip><TooltipTrigger render={<span tabIndex={reason ? 0 : -1} />}>
    <Button pending={running} pendingLabel={i18n.t("Updating…")} variant="outline" size="sm" data-testid="assistant-cli-update" disabled={!diagnostics || running || !!reason} onClick={start}>{i18n.t("Update")}</Button>
  </TooltipTrigger><TooltipContent className="assistant-choice-help pointer-events-none">{reason ?? i18n.t("Runs {{command}} on the Host.", { command })}</TooltipContent></Tooltip>;
}

const RESULTS = {
  update: { succeeded: "Updated. If a response is running, the new version is used after it finishes.", failed: "Could not update.", exit: "Could not update (exit code {{code}}).", timedOut: "The update did not finish within the time limit." },
  install: { succeeded: "Installed the Copilot CLI.", failed: "Could not install.", exit: "Could not install (exit code {{code}}).", timedOut: "It did not finish within the time limit." },
  login: { succeeded: "Signed in to GitHub Copilot.", failed: "Could not sign in.", exit: "Could not sign in (exit code {{code}}).", timedOut: "It did not finish within the time limit." },
} as const;
const CODEX_SUCCEEDED = { update: RESULTS.update.succeeded, install: "Installed the Codex CLI.", login: "Signed in to Codex." } as const;

/** Windows error codes, winget's own and those it passes through, are searched for in hexadecimal. */
const installExitCode = (code: number) => code >= 0x80000000 ? `0x${code.toString(16).toUpperCase()}` : code;

/** Result and output of the last run in this daemon session; a cancelled sign-in reports nothing. Without output, only the result and the manual install. `onRow`: the provider's row shows an update's result, so its notification does not open by itself. */
export function CliUpdateResult({ update, problem, output: showOutput = true, onRow = false }: { update?: ProviderUpdate; problem: string; output?: boolean; onRow?: boolean }) {
  const finished = update?.status === "succeeded" || update?.status === "failed";
  const texts = RESULTS[update?.action ?? "update"];
  const installing = update?.action === "install";
  // winget reports a blocked connection with many codes (its own, WinINet's and HTTP's), so every exit code gets the one hint.
  const failure = update?.timedOut ? i18n.t(texts.timedOut) : update?.error ? i18n.t(update.error as never)
    : installing && update.exitCode != null ? i18n.t("The network may be blocking winget or GitHub. If it keeps failing, contact your network administrator.") : "";
  const result = !finished || update.cancelled ? "" : update.status === "succeeded" ? i18n.t(update.provider === "codex" ? CODEX_SUCCEEDED[update.action ?? "update"] : texts.succeeded)
    : (update.exitCode == null ? i18n.t(texts.failed) : i18n.t(texts.exit, { code: installing ? installExitCode(update.exitCode) : update.exitCode })) + (failure ? ` ${failure}` : "");
  const message = problem || result;
  const occurrence = problem ? "request" : update?.startedAt ?? update?.finishedAt ?? "result";
  useNotifications(message ? [{ id: `assistant-cli-update:${occurrence}:${message}`, testId: "assistant-cli-update-result", message,
    severity: !problem && update?.status === "succeeded" ? "info" : "error", ...(onRow && !problem && (update?.action ?? "update") === "update" ? { autoExpand: false } : {}) }] : []);
  if (problem || update?.status === "idle") return null;
  // Without a Host install, the person runs the command themselves; not past an administrator policy.
  const manual = installing && update.status === "failed" && update.error !== CLI_POLICY ? <Row kind="fact" label={i18n.t("Install manually")} testId="assistant-cli-install-command"><span className="agent-cli-command">
    <code>{installCommand(update.provider).split(/ (?=--)/).map(part => <Fragment key={part}><span>{part}</span> </Fragment>)}</code><CopyButton text={installCommand(update.provider)} label={i18n.t("Copy command")} iconOnly />
  </span></Row> : null;
  if (!update?.output || !showOutput) return manual;
  const output = <pre className="agent-cli-update-output" data-testid="assistant-cli-update-output">{update.outputTruncated ? "…\n" : ""}{update.output}</pre>;
  if (!finished) return output;
  return <>{manual}<details className="agent-cli-update-result"><summary>{i18n.t("Output")}</summary>{output}</details></>;
}

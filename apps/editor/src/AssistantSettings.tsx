import { useNotifications } from "./components/ui/notification-center.tsx";
import { Row, Section, SectionCard } from "./components/ui/row.tsx";
import { Status } from "./components/ui/status.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "./components/ui/tooltip.tsx";
import { AssistantAccount, AssistantRateLimits, CopilotLimits, useAccountUsage } from "./AssistantAccountUsage.tsx";
import { CLI_PROBLEMS, CliActionButton, CliDeviceCode, CliUpdateResult, CliVersionStatus, cliVersionLine, signInEnded, versionNumber, useCliUpdate, useFirstRunPreparing, useTerminalReturn } from "./AssistantCliUpdate.tsx";
import { useHostClient } from "./host-context.tsx";
import { saveFirstDefault } from "./assistant-api.ts";
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { ASSISTANT, DEFAULT_OLLAMA_URL, PROVIDER_CLIS, checkedOllamaUrl, providerCli, providerHealthy, type AssistantSettings, type AiModels, type AssistantCliVersion, type AssistantDiagnostics, type AssistantEnvironment, type AiProvider, type ProviderCli, type ProviderUpdate } from "../shared/assistant.ts";
import { PROVIDER_CHOICES, providerDescription, providerLabel } from "./shell/AssistantHistory.tsx";
import { latestAnswer, needsDetails, providerIssue, unavailableReason, type ProviderStatus } from "./shell/useAssistantProviderOptions.ts";
import { AssistantProviderSetup, FIRST_RUN, setupStep } from "./shell/AssistantProviderSetup.tsx";
import { SettingsCategoryHeader } from "./shell/SettingsCategoryHeader.tsx";
import { formatDateTime } from "./format-time.ts";
import "./assistant-settings.css";
import { SettingsSelect } from "./components/ui/settings.tsx";
import { FieldError, InPlaceStatus } from "./ui/primitives.tsx";
import { Input } from "./components/ui/input.tsx";
import { Button } from "./components/ui/button.tsx";
import { Dialog as BaseDialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "./components/ui/dialog.tsx";
import { i18n, type MessageKey } from "./i18n.ts";
function Dialog({ open, onClose, title, description, returnFocus, children, footer, testId }: {
  open: boolean; onClose(): void; title: string; description: string; returnFocus: RefObject<HTMLElement | null>;
  children?: ReactNode; footer?: ReactNode; testId?: string;
}) {
  return <BaseDialog open={open} onOpenChange={value => { if (!value) onClose(); }}>
    <DialogContent preserveOutsideFocus finalFocus={returnFocus} data-testid={testId}>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      {children}<DialogFooter>{footer}</DialogFooter>
    </DialogContent>
  </BaseDialog>;
}
const modelsTitle = (provider: AiProvider) => provider === "ollama" ? "Ollama models" : provider === "copilot" ? "Copilot models" : "Codex models";
function createRequest(client: ReturnType<typeof useHostClient>) { return async function request<T>(route: string, method = "GET", body?: unknown): Promise<T> {
 const response = await client.request(route, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
 const value = await response.json(); if (!response.ok) throw new Error(value.error ?? `HTTP ${response.status}`); return value;
}; }

/** A provider's check in Settings: readiness, its diagnostics when readiness cannot tell a missing CLI, or the request's error. */
type SettingsCheck = Partial<ProviderStatus> & { error?: string };
type DiagnosticsPhase = "installation" | "connection" | "full";
const PHASES: DiagnosticsPhase[] = ["installation", "connection", "full"];
const statusTone = (step: ReturnType<typeof setupStep>) => step.label === "Install required" ? "neutral" as const : step.tone ?? "warning" as const;

/**
 * Without a default provider, Settings asks which AI to use and checks only the chosen one; once it is ready it
 * becomes the default. With a default, entering checks only the default; another provider only when it is opened.
 * A healthy result the Host remembers is shown again without a new check.
 * `provider` opens on that provider's diagnostics and checks only it until the person goes back to the overview.
 */
export function AssistantSettings({ onSaved, providerReadRevision, provider: target }: { onSaved(): void; providerReadRevision: number | undefined; provider?: AiProvider }) {
    const client = useHostClient();
    const request = createRequest(client);
    const [settings, setSettings] = useState<AssistantSettings>();
    const [storedSettings, setStoredSettings] = useState<AssistantSettings>();
    const [inspecting, setInspecting] = useState<AiProvider>(target ?? "codex");
    const [overview, setOverview] = useState(!target);
    const [catalogs, setCatalogs] = useState<Partial<Record<AiProvider, AiModels>>>({});
    const models = catalogs[inspecting];
    const setModels = (value: AiModels) => setCatalogs(current => (current[value.provider]?.updatedAt ?? 0) > value.updatedAt
      ? current : { ...current, [value.provider]: value });
    const [environment, setEnvironment] = useState<AssistantEnvironment>();
    const [view, setView] = useState<"settings" | "diagnostics">(target ? "diagnostics" : "settings");
    const [dialog, setDialog] = useState(false), [search, setSearch] = useState("");
    const [busy, setBusy] = useState(false), [loading, setLoading] = useState(false);
    const [selectingProvider, setSelectingProvider] = useState(false);
    const latest = useRef<AssistantSettings | undefined>(undefined), queue = useRef(Promise.resolve()), revision = useRef(0);
    const [connections, setConnections] = useState<Partial<Record<AiProvider, AssistantDiagnostics>>>({});
    // What is known of each CLI's version, whoever read it last; its providers' rows share it.
    const [versions, setVersions] = useState<Partial<Record<ProviderCli, AssistantCliVersion>>>({});
    const [versionReads, setVersionReads] = useState<Partial<Record<ProviderCli, number>>>({});
    const versionRounds = useRef<Partial<Record<ProviderCli, number>>>({});
    const diagnostics = withVersion(connections[inspecting], versions[providerCli(inspecting)]);
    // How far the diagnostics shown have arrived: the installation, then the connection, then the complete result.
    const [phases, setPhases] = useState<Partial<Record<AiProvider, DiagnosticsPhase>>>({});
    const diagnosticRounds = useRef<Partial<Record<AiProvider, { round: number; phase?: DiagnosticsPhase }>>>({});
    const [checks, setChecks] = useState<Partial<Record<AiProvider, SettingsCheck>>>({});
    const checkRounds = useRef<Partial<Record<AiProvider, number>>>({});
    /** Providers the person opened in Settings; a later re-read checks them again. */
    const opened = useRef(new Set<AiProvider>());
    /** The first setup's choice; nothing is saved until it is ready. */
    const [choice, setChoice] = useState<AiProvider>();
    const choiceRound = useRef(0);
    const [othersOpen, setOthersOpen] = useState(false);
    const othersId = useId(), chooser = useRef<HTMLElement>(null), providersSection = useRef<HTMLDivElement>(null), focusDefault = useRef(false);
    const addressInput = useRef<HTMLInputElement>(null);
    const chosenStepArea = useRef<HTMLDivElement>(null), focusStep = useRef(false), retry = useRef<AiProvider>(undefined);
    const [problem, setProblem] = useState("");
    const focus = useRef<HTMLElement | null>(null), alive = useRef(true);
    const t = (key: string) => i18n.t(key as MessageKey);
    const get = <T,>(route: string, provider?: AiProvider) => request<T>(route + (provider ? `?provider=${provider}` : ""));
    const save = (next: AssistantSettings) => {
      latest.current = next; setSettings(next); setBusy(true); setProblem("");
      const version = ++revision.current;
      return queue.current = queue.current.then(async () => {
        try {
          const stored = await request<AssistantSettings>(ASSISTANT.settingsRoute, "PUT", next);
          onSaved();
          if (alive.current && version === revision.current) setStoredSettings(stored);
        } catch { if (alive.current && version === revision.current) setProblem(t("Could not save Assistant settings.")); }
        finally { if (alive.current && version === revision.current) setBusy(false); }
      });
    };
    /** The last list the Host has (`fresh`: read the provider again). */
    const loadModels = (provider: AiProvider, fresh = false) =>
      request<AiModels>(`${ASSISTANT.modelsRoute}?provider=${provider}${fresh ? "" : "&cache=healthy"}`).then(value => { if (alive.current) setModels(value); return value; });
    const clearDiagnostics = (provider: AiProvider) => {
      setConnections(current => ({ ...current, [provider]: undefined })); setPhases(current => ({ ...current, [provider]: undefined }));
    };
    /**
     * The installation first, then the connection and the complete result, which also holds the latest-release read.
     * A healthy result the Host remembers answers at once (unless `fresh`); a check in progress is joined, not repeated.
     */
    const loadDiagnostics = async (provider: AiProvider, fresh = false) => {
      const round = (diagnosticRounds.current[provider]?.round ?? 0) + 1;
      diagnosticRounds.current[provider] = { round };
      // A result that ran out of time is no answer to keep on the screen while the provider is asked again.
      if (connections[provider]?.timedOut) clearDiagnostics(provider);
      const apply = (value: AssistantDiagnostics) => {
        const state = diagnosticRounds.current[provider];
        const phase: DiagnosticsPhase = value.summary ?? "full";
        if (!alive.current || state?.round !== round || PHASES.indexOf(phase) < PHASES.indexOf(state.phase ?? "installation")) return;
        state.phase = phase;
        setConnections(current => ({ ...current, [provider]: phase === "full" ? value : { ...current[provider], ...value } }));
        if (phase === "full") {
          checkRounds.current[provider] = (checkRounds.current[provider] ?? 0) + 1;
          setChecks(current => ({ ...current, [provider]: { provider, readiness: value, details: value } }));
          learnVersion(value);
        }
        setPhases(current => ({ ...current, [provider]: PHASES[Math.max(PHASES.indexOf(phase), PHASES.indexOf(current[provider] ?? "installation"))] }));
      };
      const route = (summary?: DiagnosticsPhase, cache = fresh ? "" : "healthy") =>
        `${ASSISTANT.diagnosticsRoute}?provider=${provider}${summary && summary !== "full" ? `&summary=${summary}` : ""}${cache ? `&cache=${cache}` : ""}`;
      const first = await request<AssistantDiagnostics>(route("installation"));
      apply(first);
      if (!first.summary) return;
      // Both join the diagnostics the first request started; neither starts another.
      const results = await Promise.allSettled([request<AssistantDiagnostics>(route("connection", "current")).then(apply), request<AssistantDiagnostics>(route("full", "current")).then(apply)]);
      const failed = results.find(result => result.status === "rejected");
      if (failed) throw failed.reason;
    };
    const report = (error: Error) => { if (alive.current) setProblem(i18n.t(error.message, { defaultValue: error.message })); };
    /** Complete diagnostics and the version read both say it; a remembered result does not replace a later one. */
    const learnVersion = (value: AssistantCliVersion) => {
      if (!value.versionStatus) return;
      const cli = providerCli(value.provider);
      setVersions(current => (current[cli]?.checkedAt ?? 0) > value.checkedAt ? current : { ...current, [cli]: value });
    };
    /** In the background: the provider's state neither waits for it nor changes with it. */
    const readVersion = async (provider: AiProvider) => {
      const cli = providerCli(provider), round = versionRounds.current[cli] = (versionRounds.current[cli] ?? 0) + 1;
      setVersionReads(current => ({ ...current, [cli]: round }));
      const value = await request<AssistantCliVersion>(`${ASSISTANT.diagnosticsRoute}?provider=${provider}&summary=version`).catch(() => undefined);
      if (!alive.current || versionRounds.current[cli] !== round) return;
      if (value) learnVersion(value);
      setVersionReads(current => ({ ...current, [cli]: undefined }));
    };
    /**
     * Readiness, and the provider's diagnostics only when readiness cannot tell a missing CLI, as the panel does.
     * A healthy readiness the Host remembers answers at once unless `fresh`.
     */
    const check = (provider: AiProvider, fresh = false): Promise<AssistantDiagnostics | undefined> => {
      const round = (checkRounds.current[provider] ?? 0) + 1;
      checkRounds.current[provider] = round;
      const current = () => alive.current && checkRounds.current[provider] === round;
      const cache = fresh ? "" : "&cache=healthy";
      setChecks(value => ({ ...value, [provider]: { ...value[provider], checking: true } }));
      return request<AssistantDiagnostics>(`${ASSISTANT.diagnosticsRoute}?provider=${provider}&summary=readiness${cache}`).then(async readiness => {
        if (!alive.current) return;
        const details = needsDetails(readiness);
        let answer = readiness, versionRead = false;
        if (current()) setChecks(value => ({ ...value, [provider]: { provider, readiness, details: details ? value[provider]?.details : undefined, checking: details } }));
        if (details) {
          const value = await request<AssistantDiagnostics>(`${ASSISTANT.diagnosticsRoute}?provider=${provider}${cache}`).catch(() => null);
          answer = latestAnswer(readiness, value);
          if (value?.versionStatus && alive.current) { versionRead = true; learnVersion(value); }
          if (current()) setChecks(previous => ({ ...previous, [provider]: { provider, readiness: answer, details: value, checking: false } }));
        }
        if (!alive.current) return answer;
        // Only the default provider's version is read by itself, and not from a CLI that has just run out of time.
        if (!versionRead && provider === latest.current?.provider && !answer.timedOut && !answer.updateUnavailable) void readVersion(provider);
        // The CLI answers: an earlier timeout no longer stands, and the model list that failed with it is read again.
        if (!answer.timedOut) setProblem(problem => problem === t("Copilot ACP request timed out.") ? "" : problem);
        if ((fresh || answer !== readiness) && providerHealthy(answer)) void loadModels(provider).catch(report);
        return answer;
      }, (error: Error) => { if (current()) setChecks(value => ({ ...value, [provider]: { error: error.message } })); return undefined; });
    };
    const refresh = async () => {
      setLoading(true); setProblem("");
      await Promise.allSettled([loadModels(inspecting, true).catch(report), loadDiagnostics(inspecting, true).catch(report)]);
      if (alive.current) setLoading(false);
    };
    const openDiagnostics = (provider: AiProvider) => {
      opened.current.add(provider);
      setInspecting(provider); setView("diagnostics");
      void loadDiagnostics(provider).catch(report);
    };
    /** The settings the Host has now become this screen's settings, as when it first read them. */
    const adopt = (next: AssistantSettings) => {
      next = { ...next, responseLanguage: next.responseLanguage ?? (navigator.language.startsWith("ko") ? "ko" : navigator.language.startsWith("ja") ? "ja" : "en") };
      latest.current = next; setSettings(next); setStoredSettings(next); setOllamaDraft(next.ollamaUrl ?? DEFAULT_OLLAMA_URL);
    };
    /**
     * The first setup: check only the chosen provider; once it is ready, save it with its first model as the default,
     * unless the Host already has a default by then. A later choice makes an earlier one's replies stale.
     */
    const confirmChoice = async (provider: AiProvider, fresh = false) => {
      const round = ++choiceRound.current;
      const current = () => alive.current && choiceRound.current === round;
      const readiness = await check(provider, fresh);
      if (!current() || !readiness || !providerHealthy(readiness)) return;
      try {
        const first = (await loadModels(provider)).models[0];
        if (!first) throw new Error();
        if (!current()) return;
        const saving = queue.current.then(() => saveFirstDefault(client, { provider, model: first.model, reasoningEffort: first.defaultReasoningEffort }));
        queue.current = saving.then(() => undefined, () => undefined);
        const result = await saving;
        if (result.saved) onSaved();
        if (!alive.current) return;
        focusDefault.current = !document.activeElement || document.activeElement === document.body || !!chooser.current?.contains(document.activeElement);
        setChoice(undefined); setInspecting(result.settings.provider || provider); adopt(result.settings);
      } catch {
        if (!current()) return;
        // Stay on the choices with this provider's [Select] back, so the person can try again.
        focusStep.current = !!chooser.current?.contains(document.activeElement);
        setProblem(t("Could not save Assistant settings.")); setChoice(undefined); retry.current = provider;
      }
    };
    // Back from the chosen provider's diagnostics: it may have become ready there.
    const backToSettings = () => {
      setView("settings"); setOverview(true);
      if (choice && savedProvider === "") void confirmChoice(choice);
    };
    const choose = (provider: AiProvider) => {
      // The pressed [Select] gives way to the step under its row; keyboard focus follows it there.
      focusStep.current = !!chooser.current?.contains(document.activeElement);
      setChoice(provider); setProblem(""); setInspecting(provider);
      void confirmChoice(provider);
    };
    const selectProvider = async (provider: AssistantSettings["provider"]) => {
      const current = latest.current!;
      if (provider === current.provider) { save({ ...current }); return; }
      if (!provider) { save({ ...current, provider, model: "", reasoningEffort: "" }); return; }
      setSelectingProvider(true); setProblem("");
      const models = get<AiModels>(ASSISTANT.modelsRoute, provider);
      // Joins the model list's own check of the provider.
      const readiness = request<AssistantDiagnostics>(`${ASSISTANT.diagnosticsRoute}?provider=${provider}&summary=readiness&cache=healthy`).catch(() => undefined);
      try {
        const catalog = await models, first = catalog.models[0];
        if (!first) throw new Error();
        if (!alive.current) return;
        save({ ...latest.current!, provider, model: first.model, reasoningEffort: first.defaultReasoningEffort });
        setModels(catalog); setInspecting(provider);
      } catch {
        // A provider without a model list is not ready: its diagnostics show the next step; the default stays.
        if (!alive.current) return;
        const answer = await readiness;
        if (!alive.current) return;
        setInspecting(provider); setView("diagnostics");
        // The CLI used up its first run's limit: that is the answer, and [Run diagnostics] waits for it again.
        if (answer?.updateUnavailable === "slow") {
          setConnections(current => ({ ...current, [provider]: answer })); setPhases(current => ({ ...current, [provider]: "full" }));
        } else void loadDiagnostics(provider, true).catch(report);
      }
      finally { if (alive.current) setSelectingProvider(false); }
    };
    const [ollamaDraft, setOllamaDraft] = useState<string>();
    const [ollamaError, setOllamaError] = useState(false);
    const ollamaId = useId();
    /** The Host applies a new Ollama address from the next Ollama launch; re-read its state and catalog now. */
    const saveOllamaUrl = async (next: AssistantSettings) => {
      setSelectingProvider(true);
      try {
        if (latest.current?.provider !== "") await save(next);
        else if (!await saveBeforeDefault({ ollamaUrl: next.ollamaUrl })) return;
        if (!alive.current) return;
        if (latest.current?.provider === "" && choice === "ollama") void confirmChoice("ollama", true);
        else { void loadDiagnostics("ollama", true).catch(report); if (opened.current.has("ollama") || latest.current?.provider === "ollama") void check("ollama"); }
        if (latest.current?.provider !== "ollama") return;
        const catalog = await get<AiModels>(ASSISTANT.modelsRoute, "ollama");
        if (!alive.current) return;
        setModels(catalog);
        const current = latest.current!, first = catalog.models[0];
        // Like a provider change: keep a still-listed model, otherwise take the first one.
        if (current.provider === "ollama" && first && !catalog.models.some(item => item.model === current.model)) save({ ...current, model: first.model, reasoningEffort: first.defaultReasoningEffort });
      } catch (error) { report(error as Error); }
      finally { if (alive.current) setSelectingProvider(false); }
    };
    /**
     * Without a default, a change goes over the Host's latest settings in the same queue. A default another window saved
     * meanwhile becomes this screen's, and the change and the first setup's own save stop. False when nothing was saved.
     */
    const saveBeforeDefault = async (change: Partial<AssistantSettings>) => {
      setProblem("");
      const saving = queue.current.then(() => saveFirstDefault(client, change));
      queue.current = saving.then(() => undefined, () => undefined);
      try {
        const result = await saving;
        if (!alive.current) return false;
        if (result.saved) onSaved();
        adopt(result.settings);
        if (result.saved) return true;
        choiceRound.current++; setChoice(undefined); setInspecting(result.settings.provider || inspecting);
        return false;
      } catch {
        if (alive.current) setProblem(t("Could not save Assistant settings."));
        return false;
      }
    };
    const commitOllamaUrl = () => {
      const current = latest.current; if (!current || ollamaDraft === undefined) return;
      let value: string;
      try { value = checkedOllamaUrl(ollamaDraft); } catch { setOllamaError(true); return; }
      setOllamaError(false); setOllamaDraft(value);
      if (value !== (current.ollamaUrl ?? DEFAULT_OLLAMA_URL)) void saveOllamaUrl({ ...current, ollamaUrl: value });
    };
    useEffect(() => {
      alive.current = true;
      void get<AssistantEnvironment>(ASSISTANT.environmentRoute).then(env => { if (alive.current) setEnvironment(env); }).catch(report);
      void get<AssistantSettings>(ASSISTANT.settingsRoute).then(next => {
        if (!alive.current) return;
        adopt(next); if (next.provider && !target) setInspecting(next.provider);
      }).catch(report);
      return () => { alive.current = false; };
    }, []);
    const savedProvider = storedSettings?.provider;
    // Entering checks only the default provider and the providers the person opened; without a default, none.
    useEffect(() => {
      if (savedProvider === undefined || providerReadRevision === undefined) return;
      if (!overview) { void loadDiagnostics(target!).catch(report); return; }
      // Back to the question: the providers opened before are not checked again.
      if (!savedProvider) { opened.current.clear(); return; }
      void check(savedProvider); void loadModels(savedProvider).catch(report);
      for (const provider of opened.current) if (provider !== savedProvider) void check(provider);
    }, [savedProvider, providerReadRevision, overview]);
    // The first setup ends on the default provider's line, so keyboard focus is not lost with the choices.
    useLayoutEffect(() => {
      if (!focusDefault.current || !savedProvider) return;
      focusDefault.current = false;
      providersSection.current?.querySelector<HTMLElement>("[data-default-provider]")?.focus();
    }, [savedProvider]);
    useLayoutEffect(() => {
      const again = retry.current; retry.current = undefined;
      if (!focusStep.current) return;
      focusStep.current = false;
      if (choice) chosenStepArea.current?.focus();
      else if (again) chooser.current?.querySelector<HTMLElement>(`[data-choice="${again}"]`)?.focus();
    }, [choice]);
    // One run per executable: the Copilot CLI's run shows in the Copilot list row and in the Copilot and Ollama diagnostics.
    const [terminalOpened, setTerminalOpened] = useState<ProviderCli>();
    const closeTerminalNote = (cli: ProviderCli) => setTerminalOpened(current => current === cli ? undefined : current);
    const terminal = (cli: ProviderCli) => () => {
      void request(ASSISTANT.providerLoginRoute, "POST", { provider: cli, terminal: true }).then(() => {
        setTerminalOpened(cli);
        if (view !== "diagnostics") openDiagnostics(cli);
      }, report);
    };
    /** Read again what this screen shows of the CLI's providers. `restart`: earlier diagnostics no longer stand meanwhile. */
    const recheckCli = (cli: ProviderCli, restart: boolean) => {
      for (const provider of PROVIDER_CHOICES) {
        if (providerCli(provider) !== cli) continue;
        if (view === "diagnostics" && inspecting === provider || provider === cli && connections[provider]) {
          if (restart) clearDiagnostics(provider);
          void loadDiagnostics(provider, true).catch(report);
        }
        if (provider === choice && savedProvider === "") void confirmChoice(provider, true);
        else if (provider === savedProvider || opened.current.has(provider)) void check(provider, true);
      }
    };
    /** A finished run: the Host forgot its providers' checks. One the CLI's first run kept from starting changed nothing. */
    const cliFinished = (cli: ProviderCli) => (run: ProviderUpdate) => {
      closeTerminalNote(cli);
      if (run.firstRunTimedOut) return;
      // The version shown is no longer the one installed. The default provider's check reads it again; another's shows what was known.
      if (run.status === "succeeded") setVersions(current => ({ ...current, [cli]: undefined }));
      if (versions[cli] && !(savedProvider && providerCli(savedProvider) === cli)) void readVersion(cli);
      recheckCli(cli, run.action !== "update" && run.status !== "failed");
    };
    const copilotRun = useCliUpdate("copilot", request, cliFinished("copilot"));
    const codexRun = useCliUpdate("codex", request, cliFinished("codex"));
    const cliRuns = { codex: codexRun, copilot: copilotRun };
    const cliUpdate = cliRuns[providerCli(inspecting)];
    const afterSignIn = (provider: AiProvider) => signInEnded(provider, cliRuns[providerCli(provider)].update, terminalOpened === provider);
    const terminalState = terminalOpened && phases[terminalOpened] === "full" ? connections[terminalOpened] : undefined;
    useTerminalReturn(!!terminalState && !providerHealthy(terminalState) && !terminalState.timedOut && cliRuns[terminalOpened!].update?.status !== "running", () => recheckCli(terminalOpened!, true));
    useNotifications(problem ? [{ id: `assistant-settings:${problem}`, message: problem, severity: "error" }] : []);
    const copilot = inspecting === "copilot", ollama = inspecting === "ollama";
    const ollamaModelCount = diagnostics?.ollama?.models ?? 0;
    const phase = phases[inspecting];
    // The Copilot CLI's first run holds up every check of the providers that use it.
    const firstRun = useFirstRunPreparing(request, view === "diagnostics" && providerCli(inspecting) === "copilot" && phase !== "full"
      || selectingProvider || PROVIDER_CHOICES.some(provider => providerCli(provider) === "copilot" && checks[provider]?.checking));
    const preparing = (provider: AiProvider) => firstRun && providerCli(provider) === "copilot";
    // Phases arrive in order: values the screen has not received yet read "Checking…", never "Unavailable".
    const installed = !!phase, linked = phase === "connection" || phase === "full", complete = phase === "full";
    const showQuota = view === "diagnostics" && copilot && linked && diagnostics?.copilotAccountUsage;
    const quota = useAccountUsage(showQuota && diagnostics?.connected ? "copilot" : undefined);
    const pendingLabel = t("Checking…");
    // The first line still awaited says that the CLI is getting ready; the ones after it wait for that line.
    const cliPending = preparing(inspecting) ? t(FIRST_RUN) : pendingLabel;
    const accountPending = installed && preparing(inspecting) ? t(FIRST_RUN) : afterSignIn(inspecting) ? t("Checking sign-in…") : pendingLabel;
    const cliProblem = diagnostics?.version ? undefined : diagnostics?.updateUnavailable;
    const ollamaCliError = ollama && diagnostics && linked
      ? diagnostics.path === null ? t("Copilot CLI is not installed. Ollama runs through the Copilot CLI.")
        : ollamaModelCount > 0 ? diagnostics.error : undefined
      : undefined;
    const cliIssue: DiagnosticStatusProps | undefined = diagnostics?.version ? ollamaCliError ? { label: t("Unavailable"), tone: "error", reason: ollamaCliError } : undefined
      : !installed ? undefined
      : cliProblem === "broken" ? { label: t("Installation damaged"), tone: "warning", reason: ollamaCliError ?? CLI_PROBLEMS.broken }
      : cliProblem === "policy" ? { label: t("Blocked by policy"), tone: "error", reason: ollamaCliError ?? CLI_PROBLEMS.policy }
      : cliProblem === "slow" ? { label: t("Slow to respond"), tone: "warning", reason: ollamaCliError ?? CLI_PROBLEMS.slow }
      : diagnostics?.path === null || cliProblem === "missing" ? { label: t("Not installed"), tone: "neutral", reason: ollamaCliError }
      : { label: t("Unavailable"), tone: "error", reason: ollamaCliError };
    const loginRequired = copilot && diagnostics?.account === null;
    const progress = (label: string) => <Status variant="plain" tone="progress" label={label} />;
    /** A failed read with its reason; without one, the value was never read because the connection failed. */
    const unread = (reason?: string) => <DiagnosticStatus label={t(reason ? "Unavailable" : "Unable to check")} tone={reason ? "error" : "neutral"} reason={reason} />;
    const defaultModels = settings?.provider ? catalogs[settings.provider] : undefined;
    const model = defaultModels?.models.find(item => item.model === settings?.model);
    const hiddenEffort = settings?.provider === "ollama" && model?.supportedReasoningEfforts.length === 0;
    const ollamaDefaults = settings?.provider === "ollama" && !!model;
    const valid = hiddenEffort || !!model && model.supportedReasoningEfforts.some(item => item.reasoningEffort === settings?.reasoningEffort);
    const selectModel = (name: string) => {
      const selected = defaultModels?.models.find(item => item.model === name); if (!settings || !selected) return;
      save({ ...settings, model: name, reasoningEffort: selected.supportedReasoningEfforts.some(item => item.reasoningEffort === settings.reasoningEffort) ? settings.reasoningEffort : selected.defaultReasoningEffort });
    };
    /** The provider's latest check: complete diagnostics replace Settings' own check when they arrive. */
    const checked = (provider: AiProvider): SettingsCheck | undefined => checks[provider]
      ?? (phases[provider] === "full" && connections[provider] ? { provider, readiness: connections[provider], details: connections[provider] } : undefined);
    /** Nothing for a provider not checked: it is not reported unavailable. A missing CLI is neutral. */
    const status = (provider: AiProvider): { label: string; tone: "ok" | "progress" | "warning" | "error" | "neutral" } | undefined => {
      const value = checked(provider);
      if (!value?.readiness) return value?.checking || !value && provider === settings?.provider ? { label: t(preparing(provider) ? FIRST_RUN : "Checking…"), tone: "progress" }
        : value?.error ? { label: t("Unavailable"), tone: "error" } : undefined;
      if (providerHealthy(value.readiness)) return { label: t("Available"), tone: "ok" };
      const step = setupStep({ ...value, preparing: preparing(provider) }, afterSignIn(provider));
      return { label: t(step.label === "Install required" ? "Not installed" : step.label), tone: statusTone(step) };
    };
    const statusReason = (provider: AiProvider) => {
      const value = checked(provider), readiness = value?.readiness;
      const reason = readiness ? providerIssue(readiness) || readiness.error : value?.error;
      return reason ? i18n.t(reason, { defaultValue: reason }) : "";
    };
    const date = (value?: number) => value ? formatDateTime(new Date(value)) : t("Not checked");
    const filteredModels = models?.models.filter(item => `${item.displayName} ${item.model}`.toLowerCase().includes(search.toLowerCase()));
    const row = (label: ReactNode, content: ReactNode) => <Row kind="fact" label={label}>{content}</Row>;
    const ollamaAddress = <Tooltip><TooltipTrigger render={<div tabIndex={0} />}>
      {row(<label htmlFor={ollamaId}>{t("Address")}</label>, <div className="agent-ollama-url">
        <Input ref={addressInput} id={ollamaId} data-testid="ollama-url" value={ollamaDraft ?? ""} disabled={selectingProvider} aria-invalid={ollamaError || undefined} aria-describedby={ollamaError ? `${ollamaId}-error` : undefined}
          onChange={event => { setOllamaDraft(event.target.value); setOllamaError(false); }} onBlur={commitOllamaUrl}
          onKeyDown={event => { if (event.key === "Enter") commitOllamaUrl(); }} />
        <FieldError id={`${ollamaId}-error`}>{ollamaError ? t("Enter an http:// or https:// address.") : null}</FieldError>
      </div>)}
    </TooltipTrigger><TooltipContent>{t("Set Ollama's context length to 64k or more.")}</TooltipContent></Tooltip>;
    const providerOpen = (provider: AiProvider) => <Tooltip disabled={provider !== "copilot"}><TooltipTrigger render={<Button variant="ghost" className="agent-provider-open justify-start" data-default-provider={provider === settings?.provider || undefined}
        onClick={event => { focus.current = event.currentTarget; opened.current.add(provider); setInspecting(provider); void loadModels(provider).catch(report); if (provider !== settings?.provider) void check(provider); setSearch(""); setDialog(true); }} aria-label={t(modelsTitle(provider))} />}>
        <span aria-hidden="true">›</span><span className="type-body">{providerLabel(provider)}</span>
      </TooltipTrigger><TooltipContent>{t("You can finish installing and signing in inside the app.")}</TooltipContent></Tooltip>;
    const providerRow = (provider: AiProvider) => {
      const value = checked(provider), current = status(provider), reason = statusReason(provider), cli = providerCli(provider);
      const step = value?.readiness && !providerHealthy(value.readiness) ? setupStep(value) : undefined;
      const run = cliRuns[cli].update, running = run?.status === "running", ownRun = (run?.action ?? "update") === "update";
      const line = step?.recheck ? undefined : cliVersionLine(versions[cli], running && ownRun, provider === "ollama");
      // The place of a line on its way is kept, so the row does not grow when it arrives.
      const awaited = !step && (versionReads[cli] !== undefined || provider === settings?.provider && (!value || !!value.checking));
      // One next step at a time: a first-use step (install, sign-in, a CLI too old to connect) goes before a newer version.
      const update = !running && !step?.action && !!line && versions[cli]?.versionStatus === "available";
      const failed = !running && run?.status === "failed" && ownRun && (step ? !!step.update : update);
      const action = running && (ownRun || provider !== "ollama") || provider !== "ollama" && !!step?.action;
      return <Row key={provider} label={providerOpen(provider)} description={line ? <span data-testid="assistant-provider-version">{line}</span> : awaited ? "\u00a0" : undefined}>
        {failed ? <Tooltip><TooltipTrigger render={<span tabIndex={0} />}><Status variant="plain" tone="error" label={t("Couldn't update")} /></TooltipTrigger>
          <TooltipContent>{t("The output is in Diagnostics.")}</TooltipContent></Tooltip> : current ? <Tooltip><TooltipTrigger render={<span tabIndex={0} />}><Status variant="plain" tone={current.tone} label={current.label} /></TooltipTrigger>
          <TooltipContent>{reason ? <p>{reason}</p> : null}{t("Last checked")}: {date((value?.readiness ?? value?.details ?? undefined)?.checkedAt)}</TooltipContent></Tooltip> : null}
        {action || update ? <CliActionButton terminal={terminal(cli)} terminalOpened={terminalOpened === cli} provider={cli} diagnostics={update ? versions[cli] : value?.details ?? value?.readiness} run={run}
          start={cliRuns[cli].start} cancel={cliRuns[cli].cancel} offerUpdate={update || !!step?.update} /> : null}
        {step?.recheck ? <Button variant="outline" size="sm" onClick={() => void check(provider, true)}>{t("Check again")}</Button> : null}
        <Button variant="ghost" onClick={() => openDiagnostics(provider)}>{t("Diagnostics")}</Button>
      </Row>;
    };
    const chosen = choice ? checks[choice] : undefined;
    const chosenReady = !!chosen?.readiness && providerHealthy(chosen.readiness);
    const chosenStep = chosen?.readiness && !chosenReady ? setupStep(chosen) : undefined;
    const chosenReason = chosen?.readiness ? providerIssue(chosen.readiness) || chosen.readiness.error || "" : chosen?.error ?? "";
    return <>
      <SettingsCategoryHeader category="assistant" {...view === "diagnostics" ? {
        title: t(ollama ? "Ollama diagnostics" : copilot ? "Copilot diagnostics" : "Codex diagnostics"),
        back: { label: t("Assistant"), onBack: backToSettings },
        details: diagnostics?.checkedAt ? `${t("Last checked")} ${date(diagnostics.checkedAt)}` : undefined,
        actions: <Button variant="outline" title={ollama ? t("Start Ollama on the Host and pull a model, then run diagnostics again.") : copilot ? t("Sign in with Copilot CLI on the Host. Connection does not verify model access or quota.") : undefined} disabled={loading} onClick={() => void refresh()}>{t("Run diagnostics")}</Button>,
      } : { title: t("Assistant") }} />
      <section className="agent-settings" aria-label={t("Assistant")}>
      {view === "diagnostics" ? <>
        <Section title={t("Installation and connection")}>
          {ollama ? <>{ollamaAddress}
            {row(t("Connection"), !linked ? progress(installed ? accountPending : pendingLabel) : ollamaModelCount > 0 ? <DiagnosticStatus label={i18n.t("Connected · Models: {{count}}", { count: ollamaModelCount })} tone="ok" />
              : <DiagnosticStatus label={t(diagnostics?.timedOut ? "Slow to respond" : "Unavailable")} reason={diagnostics?.error ? unavailableReason(diagnostics) : undefined} tone={diagnostics?.timedOut ? "warning" : "error"} />)}
            {row(t("Runtime"), t("Runs through the Copilot CLI"))}</> : null}
          {row(`${copilot || ollama ? "Copilot" : "Codex"} CLI`, <>
            {diagnostics?.version ? <span>{versionNumber(diagnostics.version) ?? diagnostics.version}</span> : !installed ? progress(cliPending) : null}
            {cliIssue ? <DiagnosticStatus {...cliIssue} /> : null}
            {complete ? <CliVersionStatus diagnostics={diagnostics} /> : null}
            {complete || diagnostics?.installable || cliUpdate.update?.status === "running" ? <CliActionButton terminal={terminal(providerCli(inspecting))} terminalOpened={terminalOpened === providerCli(inspecting)} provider={providerCli(inspecting)} diagnostics={diagnostics} run={cliUpdate.update} start={cliUpdate.start} cancel={cliUpdate.cancel} /> : null}</>)}
          {row(t("Location"), installed ? <code>{diagnostics?.path ?? "—"}</code> : progress(pendingLabel))}
          <CliDeviceCode run={cliUpdate.update} />
          <CliUpdateResult update={cliUpdate.update} problem={cliUpdate.problem} />
          {diagnostics?.storePowerShellOnly ? row("PowerShell 7", <DiagnosticStatus tone="warning" label={t("Possible shell issue · Install standard PowerShell 7")} reason="Only Microsoft Store PowerShell 7 was found. Codex may fail in restricted modes (CreateProcessAsUserW failed: 5). Replace it with the standard PowerShell 7 installer and run diagnostics again." />) : null}
          {ollama ? null : row(t("Connection"), !linked ? progress(accountPending) : <DiagnosticStatus label={t(diagnostics?.connected ? "Connected" : loginRequired ? "Login required" : diagnostics?.timedOut ? "Slow to respond" : "Unavailable")}
            tone={diagnostics?.connected && !diagnostics.error ? "ok" : loginRequired || diagnostics?.timedOut ? "warning" : "error"} reason={diagnostics?.error} />)}
        </Section>
        {inspecting === "codex" ? <Section title={t("Account and usage")}>
          {row(t("Account"), !linked ? progress(accountPending) : diagnostics?.accountError ? unread(diagnostics.accountError)
            : diagnostics?.account ? <span><AssistantAccount value={diagnostics} /></span> : diagnostics?.account === null ? <DiagnosticStatus label={t("Login required")} tone="warning" /> : unread())}
          {row(t("Usage and limits"), !linked ? progress(pendingLabel) : diagnostics?.rateLimitsError ? unread(diagnostics.rateLimitsError) : diagnostics?.rateLimits ? <AssistantRateLimits value={diagnostics} /> : unread())}
        </Section> : null}
        {showQuota ? <Section title={t("Account and usage")}>
          {row(t("Usage and limits"), !diagnostics?.connected || quota.failed || quota.value?.rateLimitsError ? unread() : quota.value ? <CopilotLimits {...quota} /> : progress(pendingLabel))}
        </Section> : null}
        {inspecting === "codex" ? <Section title={t("MCP servers")}>
          {linked && diagnostics?.mcp?.length ? diagnostics.mcp.map(server => <Fragment key={server.name}>{row(server.name, <McpStatus server={server} />)}</Fragment>)
            : <div className="type-value-name">{!linked ? progress(pendingLabel) : diagnostics?.mcpError ? unread(diagnostics.mcpError) : diagnostics?.mcp ? t("No MCP servers reported.") : unread()}</div>}
        </Section> : null}
      </> : settings?.provider === "" ? <section ref={chooser} className="agent-first-setup" aria-labelledby={`${othersId}-question`}>
        <h3 id={`${othersId}-question`} className="type-section-title">{t("Which AI would you like to use?")}</h3>
        <SectionCard>{PROVIDER_CHOICES.map(provider => <Fragment key={provider}>
          <Row label={providerLabel(provider)} description={providerDescription(provider)}>
            {provider === choice ? null : <Button variant="outline" size="sm" data-choice={provider} aria-label={i18n.t("Select {{name}}", { name: providerLabel(provider) })} onClick={() => choose(provider)}>{t("Select")}</Button>}
          </Row>
          {provider === choice ? <div ref={chosenStepArea} tabIndex={-1} className="agent-first-setup-step" data-testid="assistant-first-setup-step">
            {chosen?.checking && !chosen.readiness || chosenReady ? <Status variant="plain" tone="progress" label={t(preparing(provider) ? FIRST_RUN : "Checking…")} /> : null}
            {chosenStep ? <AssistantProviderSetup key={choice} attached client={client} provider={choice} status={{ provider: choice, readiness: chosen?.readiness, details: chosen?.details, checking: chosen?.checking, preparing: preparing(choice) }} reason={chosenReason}
              onSettings={provider => { if (chosenStep.address) addressInput.current?.focus(); else openDiagnostics(provider); }} onRecheck={() => void confirmChoice(choice, true)} /> : null}
            {chosen?.error && !chosen.readiness ? <InPlaceStatus tone="error">{i18n.t(chosen.error, { defaultValue: chosen.error })}</InPlaceStatus> : null}
            {choice === "ollama" && chosenStep?.address ? <div className="agent-diagnostics">{ollamaAddress}</div> : null}
          </div> : null}
        </Fragment>)}</SectionCard>
      </section> : <>
        <Section title={t("Providers")}>
        <div ref={providersSection} className="agent-providers">
        {settings?.provider ? providerRow(settings.provider) : null}
        <Button variant="ghost" size="sm" className="agent-provider-group type-body" aria-expanded={othersOpen} aria-controls={othersId} onClick={() => setOthersOpen(value => !value)}>
          {othersOpen ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}{t("Connect another AI")}
        </Button>
        <div id={othersId} hidden={!othersOpen}>{PROVIDER_CHOICES.filter(provider => provider !== settings?.provider).map(providerRow)}</div>
        </div>
        {PROVIDER_CLIS.map(cli => <Fragment key={cli}><CliDeviceCode run={cliRuns[cli].update} /><CliUpdateResult update={cliRuns[cli].update} problem={cliRuns[cli].problem} output={false} onRow /></Fragment>)}
        </Section>
        <Section title={t("Defaults")} description={t("Changes apply to the next task.")}>
        <SettingsSelect label={t("Default provider")} value={settings?.provider ?? ""} disabled={!settings || selectingProvider}
          options={[{ value: "", label: t("Unspecified") }, ...PROVIDER_CHOICES.map(value => ({ value, label: providerLabel(value) }))]} onChange={value => void selectProvider(value as AssistantSettings["provider"])} />
        {selectingProvider && firstRun ? <p role="status"><Status variant="plain" tone="progress" label={t(FIRST_RUN)} /></p> : null}
        {!!settings?.provider && <SettingsSelect label={t("Model")} value={settings?.model ?? ""} disabled={!defaultModels || !settings || selectingProvider} onChange={selectModel}
          options={[...(!model ? [{ value: settings?.model ?? "", label: settings?.model ?? t("Checking…") }] : []), ...(defaultModels?.models.map(item => ({ value: item.model, label: item.displayName })) ?? [])]} />}
        {!!settings?.provider && !hiddenEffort && <div title={settings && providerCli(settings.provider) === "copilot" && defaultModels?.copilot?.reasoningEffortSource === "cli" ? t("Copilot CLI reasoning effort is fixed for a conversation. Start a new conversation to change it.") : undefined}><SettingsSelect label={t("Reasoning effort")} value={ollamaDefaults && !valid ? model.defaultReasoningEffort : settings?.reasoningEffort ?? ""} disabled={!model || !settings || selectingProvider}
          onChange={value => { save({ ...latest.current!, reasoningEffort: value }); }}
          options={[...(!valid && !ollamaDefaults ? [{ value: settings?.reasoningEffort ?? "", label: settings?.reasoningEffort ?? "—" }] : []), ...(model?.supportedReasoningEfforts.map(item => ({ value: item.reasoningEffort, label: t(settings?.provider === "ollama" && item.description || item.reasoningEffort) })) ?? [])]} /></div>}
        <Tooltip><TooltipTrigger render={<div tabIndex={0} />}>
          <SettingsSelect label={t("Write access")} value={settings?.permissionMode ?? "full-access"} disabled={!settings}
            onChange={value => { save({ ...latest.current!, permissionMode: value as AssistantSettings["permissionMode"] }); }}
            options={[{ value: "read-only", label: t("Read-only") }, { value: "opened-folders", label: t("Favorite folders only") }, { value: "full-access", label: t("Full access"), disabled: defaultModels?.fullAccessAllowed === false }]} />
        </TooltipTrigger><TooltipContent>{t("Favorite folders only allows edits in the favorite folders opened in the explorer and network access; reads are the same as Read-only. Read-only allows reads. Provider requests beyond these defaults ask for approval. Full access automatically approves provider tools and allows Host tools outside favorite folders, within Host roots. Document edits apply directly; supported changes can be viewed and undone.")}{defaultModels?.fullAccessAllowed === false ? ` ${t("Your organization does not allow Full access. Choose Favorite folders only or Read-only and send again.")}` : ""}</TooltipContent></Tooltip>
        <SettingsSelect label={t("AI default language")} description={t("Used only for tasks started without a conversation.")} value={settings?.responseLanguage ?? "en"} disabled={!settings}
          onChange={value => { save({ ...latest.current!, responseLanguage: value as AssistantSettings["responseLanguage"] }); }}
          options={[{ value: "ko", label: "한국어" }, { value: "en", label: "English" }, { value: "ja", label: "日本語" }]} />

        {defaultModels && !valid && !ollamaDefaults ? <p role="status">{t("Choose a model and reasoning effort from the available list.")}</p> : null}

        </Section>
        <Section title={t("Common working environment")}>
          {row(t("Working folder"), <code>{environment?.cwd ?? "—"}</code>)}
          {row(t("Litzio instructions"), <code title={environment?.instructions}>{environment ? "AGENTS.md" : "—"}</code>)}
          {settings?.provider === "codex" ? row(t("Litzio skills"), environment?.skills.length ? environment.skills.join(", ") : t("No Litzio skills installed.")) : null}
        </Section>
      </>}
      {busy ? <p role="status">{t("Saving…")}</p> : null}
      <Dialog open={dialog} onClose={() => setDialog(false)} title={t(modelsTitle(inspecting))} description={t(ollama ? "Models installed in Ollama on the Host." : copilot ? "Models reported by Copilot CLI. Account access and quota may vary." : "Models and supported reasoning efforts reported by Codex.")} returnFocus={focus} testId="assistant-models-dialog"
        footer={<><span className="agent-updated type-helper">{t("Updated")}: {date(models?.updatedAt)}</span><Button variant="outline" onClick={() => { setDialog(false); openDiagnostics(inspecting); }}>{t("Diagnostics")}</Button><Button variant="outline" disabled={loading} onClick={() => void refresh()}>{t("Refresh")}</Button></>}>
        <div className="agent-models"><Input aria-label={t("Search models")} placeholder={t("Search models")} value={search} onChange={event => setSearch(event.target.value)} />
          <p className="type-helper">{t("Models")}: {filteredModels?.length ?? "—"}</p>
          <div className="agent-model-list">{!models ? <p>{loading ? t("Checking…") : t("Unavailable")}</p> : filteredModels?.map(item => <article key={item.id}>
            <div className="agent-model-name"><strong>{item.displayName}</strong><code>{item.model}</code>{item.model === storedSettings?.model ? <small>{t("Default")}</small> : null}</div><p>{item.description}</p><small>{t("Reasoning effort")}: {item.supportedReasoningEfforts.map(effort => t(inspecting === "ollama" && effort.description || effort.reasoningEffort)).join(" · ")}</small>
          </article>)}
          {filteredModels?.length === 0 ? <p>{t("No matching models.")}</p> : null}</div>
        </div>
      </Dialog>
      </section>
    </>;

}

/** The diagnostics and the provider list say the same of the CLI's version: the later read counts. */
function withVersion(value?: AssistantDiagnostics, known?: AssistantCliVersion) {
  if (!value?.versionStatus || !known || value.updateUnavailable || known.updateUnavailable || known.checkedAt <= value.checkedAt) return value;
  const { version, versionStatus, latestVersion, latestCheckedAt } = known;
  return { ...value, version, versionStatus, latestVersion, latestCheckedAt };
}

type DiagnosticStatusProps = { label: string; tone: "ok" | "neutral" | "warning" | "error"; reason?: string };
function DiagnosticStatus({ label, tone, reason: message }: DiagnosticStatusProps) {
  const reason = message && i18n.t(message, { defaultValue: message });
  const status = <Status variant="plain" tone={tone} label={label} />;
  return reason ? <Tooltip><TooltipTrigger render={<span tabIndex={0} aria-description={reason} />}>{status}</TooltipTrigger><TooltipContent>{reason}</TooltipContent></Tooltip> : status;
}

/** Codex's server states in words; one it adds later reads as not known here. */
const MCP_STATES: Record<string, [MessageKey, DiagnosticStatusProps["tone"] | "progress"]> = {
  connected: ["Connected", "ok"], starting: ["Starting…", "progress"], notStarted: ["Not started", "neutral"], authenticationRequired: ["Login required", "warning"],
  failed: ["Could not connect", "error"], cancelled: ["Cancelled", "neutral"], disabled: ["Off", "neutral"],
};
const MCP_AUTHENTICATION: Record<string, MessageKey> = { oAuth: "oAuth", bearerToken: "Token authentication", notLoggedIn: "Login required", unsupported: "No authentication" };
function McpStatus({ server }: { server: NonNullable<AssistantDiagnostics["mcp"]>[number] }) {
  const waitsForLogin = server.authStatus === "notLoggedIn" && !["connected", "starting", "failed", "cancelled", "disabled"].includes(server.status);
  const [label, tone] = waitsForLogin ? MCP_STATES.authenticationRequired : MCP_STATES[server.status] ?? ["Unable to check", "neutral"];
  const method = MCP_AUTHENTICATION[server.authStatus];
  if (tone === "progress") return <Status variant="plain" tone={tone} label={i18n.t(label)} />;
  return <DiagnosticStatus label={i18n.t(label)} tone={tone} reason={method && method !== label ? i18n.t("Authentication: {{method}}", { method: i18n.t(method) }) : undefined} />;
}

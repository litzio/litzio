import { PanelScroll } from "../components/ui/scrollbar.tsx";
import { Row, Section, SectionCard } from "../components/ui/row.tsx";
import { Status } from "../components/ui/status.tsx";
import { brand } from "../../../../brand.ts";
import { DangerConfirmation } from "@/components/ui/danger-confirmation.tsx";
import { ResetSettings } from "./ResetSettings.tsx";
import { SettingsCategoryHeader, settingsCategoryTitleId } from "./SettingsCategoryHeader.tsx";
import { TimeseriesCacheSettings } from "./TimeseriesCacheSettings.tsx";
import { AccountSettings } from "./AccountSettings.tsx";
import { AssistantSettings } from "../AssistantSettings.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { DaemonStatus } from "./DesktopDaemon.tsx";
import { NO_USER, type DesktopUserStore } from "./desktop-user.ts";
import { setUserMark, useUserMark } from "./user-mark.ts";
import { useTableWrapDefault, setTableWrapDefault } from "../table-wrap.ts";
import { useMessageState } from "../ui-message.ts";
import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { FileText, Highlighter, Info, Link2, Palette, History, RefreshCw } from "lucide-react";
import { HighlightSetSettings } from "./HighlightSetSettings.tsx";
import { SettingsRow, SettingsSelect, SettingsProgress } from "@/components/ui/settings.tsx";
import { ColorSwatches } from "@/components/ui/color-swatches.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip.tsx";
import type { AiProvider } from "../../shared/assistant.ts";
import type { CliIntegrationState, DesktopBridge, DesktopInfo, LoginMode, ReleaseChannel, SignedInUser, UpdateState } from "../../shared/desktop-bridge.ts";
import { RecoveryDeleteDialog } from "./Recovery.tsx";
import { NotificationProvider, SettingsNotifications, useNotifications } from "../components/ui/notification-center.tsx";
import { PAGE_BACKGROUND_KEY, ACCENT_COLOR_KEY, ACTIVITY_LABELS_KEY, UI_LANGUAGE_KEY, USER_MARK_KEY, USER_MARKS, type UserMark, PAGE_BACKGROUNDS, readPageBackground, writePageBackground, type PageBackground, ACCENT_COLORS, readAccentColor, writeAccentColor, ACTIVITY_LABELS, readActivityLabels, writeActivityLabels, type ActivityLabels, writeUiLanguage, THEME_LABELS, THEMES, type UiLanguage, type ThemePreference } from "../preferences.ts";
import { hostConnection } from "../host-client.ts";
import { applyPageBackground } from "../theme.ts";
import { FieldError } from "../ui/primitives.tsx";

/** Explanations stay reachable by hover and keyboard focus beside the row name. */
function DetailsTip({ label, children }: { label: string; children: ReactNode }) {
  return <Tooltip><TooltipTrigger render={<Button type="button" size="icon-sm" variant="ghost" className="settings-details-tip" aria-label={label} />}><Info aria-hidden="true" /></TooltipTrigger><TooltipContent className="settings-details-tip-content">{children}</TooltipContent></Tooltip>;
}

const ACCENT_LABELS = { indigo: "Indigo", blue: "Blue", violet: "Violet", plum: "Plum", teal: "Teal", green: "Green", graphite: "Graphite" } as const;
const PAGE_LABELS = { paper: "Paper", flat: "Flat" } as const;
const ACTIVITY_LABEL_CHOICES = { shown: "Show", hidden: "Hide" } as const;
const USER_MARK_LABELS = { name: "Name", surname: "Surname", person: "Person icon" } as const;

const CHANNELS: { value: ReleaseChannel; label: string; hint: string }[] = [
  { value: "stable", get label() { return i18n.t("Stable"); }, get hint() { return i18n.t("Tested releases."); } },
  { value: "beta", get label() { return i18n.t("Beta"); }, get hint() { return i18n.t("New features earlier, and every Stable release."); } },
];

/** What updating is doing, in one sentence. Every phase comes from the Desktop updater. */
function updateStatusText(info: DesktopInfo): string {
  const state: UpdateState = info.update;
  const channel = info.channel === "beta" ? i18n.t("Beta") : i18n.t("Stable");
  switch (state.phase) {
    case "idle":
      return info.updatesSupported ? i18n.t("{{product}} checks for updates automatically.") : i18n.t("Updates run in the installed app.");
    case "checking":
      return i18n.t("Checking for updates…");
    case "no-stable-release":
      return i18n.t("No Stable release has been published yet.");
    case "up-to-date":
      return state.latest && state.latest !== info.version
        ? i18n.t("You have {{version}}. The newest {{channel}} release is {{latest}}; {{product}} updates when a newer {{channel}} release is published.", { version: info.version, channel: channel, latest: state.latest })
        : i18n.t("{{product}} is up to date.");
    case "downloading":
      return i18n.t("Downloading {{product}} {{version}}… {{percent}}%", { version: state.version, percent: Math.floor(state.percent) });
    case "downloaded":
      return i18n.t("{{product}} {{version}} is downloaded and verified. Restarting closes the window and installs it. This can take about a minute, and {{product}} reopens when it is done.", { version: state.version });
    case "installing":
      return i18n.t("Restarting to install {{product}} {{version}}…", { version: state.version });
    case "error":
      return state.during === "check" ? i18n.t("Could not check for updates: {{reason}}", { reason: state.message })
        : i18n.t("Could not download the update: {{reason}}", { reason: state.message });
  }
}

function updateStatusLabel(state: UpdateState): string | undefined {
  switch (state.phase) {
    case "idle": return undefined;
    case "checking": return i18n.t("Checking…");
    case "no-stable-release": return i18n.t("No Stable release");
    case "up-to-date": return i18n.t("Up to date");
    case "downloading": return i18n.t("Downloading…");
    case "downloaded": return i18n.t("Downloaded");
    case "installing": return i18n.t("Installing…");
    case "error": return i18n.t("Update failed");
  }
}

export type SettingsCategory = "appearance" | "highlights" | "recovery" | "assistant" | "connections" | "updates" | "about";

function UserFacts({ user, children }: { user: SignedInUser; children: ReactNode }) {
  const facts = [[i18n.t("Name"), user.name], [i18n.t("Department"), user.department], [i18n.t("Job title"), user.title], [i18n.t("Email"), user.email]]
    .filter(([, value]) => value);
  const rows = facts.map(([label, value]) => <Row kind="fact" key={label} label={label}><span>{value}</span></Row>);
  return rows.length ? <Section title={i18n.t("User")}>{rows}{children}</Section> : null;
}

function WebDataSettings({ web }: { web: NonNullable<DesktopBridge["web"]> }) {
  const button = useRef<HTMLButtonElement>(null);
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  return <>
    <Row label={<>{i18n.t("Web tab sign-in data")}<DetailsTip label={i18n.t("Web tab sign-in data details")}>
      {i18n.t("Your sign-ins and site data stored on this PC by web tabs are separate from your default browser.")}
    </DetailsTip></>}>
      <Button ref={button} size="sm" variant="outline" onClick={() => { setFailed(false); setConfirm(true); }}>{i18n.t("Clear all…")}</Button>
    </Row>
    {confirm && <DangerConfirmation title={i18n.t("Clear web tab sign-in data?")}
      description={<>{i18n.t("You'll be signed out of all sites in web tabs. Open web tabs will reload.")} {i18n.t("This cannot be undone.")}</>}
      action={i18n.t("Clear")} pending={pending} returnFocus={button} onClose={() => setConfirm(false)}
      error={failed ? i18n.t("Could not clear all web tab sign-in data.") : ""}
      onConfirm={async () => {
        setPending(true);
        setFailed(false);
        try { await web.clearData(); setConfirm(false); }
        catch { setFailed(true); }
        finally { setPending(false); }
      }} />}
  </>;
}

function WindowsStartup({ desktop }: { desktop: DesktopBridge }) {
  const [mode, setMode] = useState<LoginMode | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void desktop.launchAtLogin().then(setMode).catch(() => setFailed(true));
  }, [desktop]);
  if (mode === null && !failed) return null;
  return <SettingsSelect label={i18n.t("Start automatically with Windows")}
    value={mode ?? "off"} disabled={saving || mode === null}
    options={[
      { value: "off", label: i18n.t("Startup off") },
      { value: "tray", label: i18n.t("Tray only") },
      { value: "window", label: i18n.t("Open window too") },
    ]}
    error={failed ? i18n.t("Check your Windows startup settings.") : undefined}
    onChange={value => {
      setSaving(true);
      setFailed(false);
      void desktop.setLaunchAtLogin(value as LoginMode).then(setMode).catch(() => setFailed(true)).finally(() => setSaving(false));
    }} />;
}

function CliSettings({ desktop }: { desktop: DesktopBridge }) {
  const [state, setState] = useState<CliIntegrationState | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let active = true;
    void desktop.cliIntegration().then(value => { if (active) setState(value); })
      .catch(() => { if (active) setProblem(i18n.t("Could not check CLI status.")); });
    return () => { active = false; };
  }, [desktop]);
  const [changed, setChanged] = useState(false);
  const change = async (enabled?: boolean) => {
    setBusy(true); setProblem("");
    try { setState(await (enabled === undefined ? desktop.cliIntegration() : desktop.setCliIntegration(enabled))); setChanged(enabled === true); }
    catch (error) {
      if (enabled === undefined) {
        setState(null);
        setProblem(i18n.t("Could not check CLI status."));
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      setProblem(/-EncodedCommand|CLIXML/i.test(message) ? i18n.t("Could not change CLI settings.")
        : message.replace(/^Error invoking remote method 'desktop:cli-set': (?:Error: )?/, ""));
      // A failed operation can leave an owned, repairable registration. Reflect its real state.
      try { setState(await desktop.cliIntegration()); } catch { setState(null); }
    } finally { setBusy(false); }
  };
  useNotifications([
    ...(state?.conflict ? [{ id: `cli-conflict:${state.conflict}`, severity: "error" as const,
      message: `${i18n.t("Another command or file conflicts with {{product}} CLI. Nothing was overwritten.")} ${state.conflict}` }] : []),
    ...(problem ? [{ id: `cli-operation:${problem}`, severity: "error" as const, message: problem, testId: "cli-problem" }] : []),
    ...(changed ? [{ id: "cli-path-changed", severity: "info" as const, message: i18n.t("PATH changes apply to new terminals.") }] : []),
  ]);
  return <div data-testid="cli-integration" aria-busy={busy}>
    <Row label={i18n.t("Command-line tools (CLI)")} description={<>{i18n.t("Run {{command}} commands without installing Node.js.", { command: brand.cliCommand })}{state?.unsupported ? <p>{i18n.t("Available in the installed Windows app.")}</p> : null}</>}>
      <span role="status" data-testid="cli-status"><Status variant="plain" tone={!state ? problem ? "error" : "progress" : state.status === "installed" ? "ok" : state.status === "broken" ? "error" : "neutral"} label={!state ? i18n.t(problem ? "Check failed" : "Loading…") : state.status === "installed" ? i18n.t("On") : state.status === "broken" ? i18n.t("CLI path is broken") : i18n.t("CLI off")} /></span>
      <div className="settings-actions" title={i18n.t("PATH changes apply to new terminals.")}>
      {state ? <>
        {state.status !== "installed" ? <Button size="sm" variant="outline" disabled={busy || state.unsupported || !!state.conflict}
          onClick={() => void change(true)}>{i18n.t(state.status === "broken" ? "Repair CLI" : "Turn on CLI")}</Button> : null}
        {state.status !== "off" ? <Button size="sm" variant="outline" disabled={busy || state.unsupported}
          onClick={() => void change(false)}>{i18n.t("Turn off CLI")}</Button> : null}
      </> : null}
      {problem || state?.conflict ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => void change()}>{i18n.t("Refresh CLI status")}</Button> : null}
      </div>
    </Row>
  </div>;
}

type SettingsDialogProps = {
  onAssistantSaved(): void;
  /** The recheck on close is for conversation views, not the settings still mounted during the exit. */
  assistantProviderRevision: number | undefined;
  /** Assistant settings open on this provider's diagnostics. */
  assistantProvider?: AiProvider;
  theme: ThemePreference;
  themeProblem: boolean;
  onThemeChange(theme: ThemePreference): void;
  highlightUpdate?: boolean;
  changesDisabled?: boolean;
  onShowChanges?(): void;
  accountTarget?: { connect?: boolean };
  onAccountConnected?(): void;
  onOpenAccountPlugin?(id: string): void;
  category: SettingsCategory;
  onCategoryChange(category: SettingsCategory): void;
  desktop?: DesktopBridge;
  recoveryCount?: number;
  recoveryProblem?: string;
  onClearRecovery?(): Promise<void>;
  info: DesktopInfo | null;
  /** The signed-in user for About. */
  user?: DesktopUserStore;
  onInfo(info: DesktopInfo): void;
  /** Restart to install; resolves to why not, or "" when the app is restarting. */
  onInstall(): Promise<string>;
  /** Confirmation of an update, in any category. It is nested so that Escape in it keeps Settings open. */
  updateReview?: ReactNode;
};

export function SettingsDialog({ open, onClose, finalFocus, ...settings }: SettingsDialogProps & {
  open: boolean;
  onClose(): void;
  finalFocus: ComponentProps<typeof DialogContent>["finalFocus"];
}) {
  useTranslation();
  const categoryControl = useRef<HTMLButtonElement>(null);
  return <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
    <DialogContent size="large" className="settings-modal grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden p-0"
      data-testid="settings-dialog" initialFocus={categoryControl} finalFocus={finalFocus}>
      <NotificationProvider>
        <DialogHeader className="settings-modal-header gap-0">
          <DialogTitle>{i18n.t("Settings")}</DialogTitle>
          <SettingsNotifications />
        </DialogHeader>
        <SettingsBody {...settings} categoryControl={categoryControl} />
      </NotificationProvider>
    </DialogContent>
  </Dialog>;
}

/** Shared local recovery settings; Updates and About require the Desktop bridge. */
function SettingsBody({ accountTarget, onAccountConnected, onOpenAccountPlugin, categoryControl, onAssistantSaved, assistantProviderRevision, assistantProvider, theme, themeProblem, onThemeChange, highlightUpdate = false, changesDisabled, onShowChanges, category, onCategoryChange, desktop, info, user: userStore = NO_USER, onInfo, onInstall, updateReview, recoveryCount = 0, recoveryProblem: storageProblem, onClearRecovery }: SettingsDialogProps & { categoryControl: React.RefObject<HTMLButtonElement | null> }) {
  useTranslation();
  const [clearConfirm, setClearConfirm] = useState(false);
  const clearButton = useRef<HTMLButtonElement>(null);
  const [clearing, setClearing] = useState(false);
  const [recoveryProblem, setRecoveryProblem] = useMessageState("");
  const [problem, setProblem] = useMessageState("");
  const [languageProblem, setLanguageProblem] = useState(false);
  const [accent, setAccent] = useState(() => ACCENT_COLORS.find(color => color === document.documentElement.dataset.accent) ?? readAccentColor());
  const [accentProblem, setAccentProblem] = useState(false);
  const accentErrorId = useId();
  const [page, setPage] = useState(() => PAGE_BACKGROUNDS.find(page => page === document.documentElement.dataset.page) ?? readPageBackground());
  const [pageProblem, setPageProblem] = useState(false);
  const [activityLabels, setActivityLabels] = useState(() => ACTIVITY_LABELS.find(labels => labels === document.documentElement.dataset.activityLabels) ?? readActivityLabels());
  const [activityLabelsProblem, setActivityLabelsProblem] = useState(false);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== window.localStorage) return;
      if (event.key === null || event.key === PAGE_BACKGROUND_KEY) {
        setPage(readPageBackground());
        setPageProblem(false);
      }
      if (event.key === null || event.key === ACCENT_COLOR_KEY) {
        setAccent(readAccentColor());
        setAccentProblem(false);
      }
      if (event.key === null || event.key === ACTIVITY_LABELS_KEY) {
        setActivityLabels(readActivityLabels());
        setActivityLabelsProblem(false);
      }
      if (event.key === null || event.key === UI_LANGUAGE_KEY) setLanguageProblem(false);
      if (event.key === null || event.key === USER_MARK_KEY) setUserMarkProblem(false);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const userMark = useUserMark();
  const [userMarkProblem, setUserMarkProblem] = useState(false);
  const tableWrapDefault = useTableWrapDefault();
  const [tableWrapProblem, setTableWrapProblem] = useState(false);
  const { user, loading: loadingUser } = useSyncExternalStore(userStore.subscribe, userStore.get, userStore.get);
  const [logBusy, setLogBusy] = useState(false);
  const [logProblem, setLogProblem] = useState(false);
  useNotifications([
    ...(category === "about" && logProblem ? [{ id: "open-log-folder", severity: "error" as const, message: i18n.t("Could not open the log folder.") }] : []),
    ...(category === "updates" && problem ? [{ id: `desktop-update:${problem}`, severity: "error" as const, message: problem, testId: "update-problem" }] : []),
  ]);
  useNotifications(recoveryProblem ? [{ id: "clear-recovery", severity: "error", message: recoveryProblem }] : []);
  const state = info?.update;
  const updateAction = state?.phase === "error" && state.update ? "Download update"
    : state?.phase === "downloaded" ? "Restart to update" : "Check for updates";
  const offered = state && "version" in state ? state : state?.phase === "error" ? state.update : undefined;
  const busy = state?.phase === "downloading" || state?.phase === "installing";
  const run = (action: () => Promise<unknown>) => {
    setProblem("");
    void action().catch((error: unknown) => setProblem(error instanceof Error ? error.message : String(error)));
  };
  const host = hostConnection.get();
  const pluginSdkVersion = host.state === "connected" ? host.capabilities?.pluginSdkVersion : undefined;
  const categories = [
    { id: "appearance", label: i18n.t("Appearance & language"), icon: Palette },
    { id: "highlights", label: i18n.t("Highlight sets"), icon: Highlighter },
    { id: "recovery", label: i18n.t("Saving & recovery"), icon: History },
    { id: "assistant", label: i18n.t("Assistant"), icon: FileText },
    { id: "connections", label: i18n.t("Account connections"), icon: Link2 },
    ...(desktop ? [
      { id: "updates" as const, label: i18n.t("Updates"), icon: RefreshCw },
      { id: "about" as const, label: i18n.t("Settings about"), icon: Info },
    ] : []),
  ] as const;

  return (
    <div className="settings-body">
      <PanelScroll viewport={<aside className="settings-navigation" />}>
        <nav aria-label={i18n.t("Settings categories")}>
          {categories.map(({ id, label, icon: Icon }) => <Button key={id} variant="ghost"
            ref={category === id ? categoryControl : undefined} aria-current={category === id ? "page" : undefined} onClick={() => onCategoryChange(id)}>
            <Icon aria-hidden="true" /><span data-category-label={label}>{label}</span>
          </Button>)}
        </nav>
      </PanelScroll>
      <PanelScroll key={category} viewport={<section className="settings-content" tabIndex={0} aria-labelledby={settingsCategoryTitleId(category)} />}>
        <div className="settings-content-inner">
          {category === "connections" && <AccountSettings jira={desktop?.jira} target={accountTarget}
            onConnected={onAccountConnected} onOpenPlugin={onOpenAccountPlugin} tip={(label, text) => <DetailsTip label={label}>{text}</DetailsTip>} />}
          {category === "assistant" || category === "connections" ? null : <SettingsCategoryHeader category={category} title={categories.find(item => item.id === category)?.label} />}
          {category === "highlights" ? <HighlightSetSettings /> : null}
          {category === "assistant" ? <AssistantSettings onSaved={onAssistantSaved} providerReadRevision={assistantProviderRevision} provider={assistantProvider} /> : null}
          {category === "appearance" ? <SectionCard>
            <SettingsSelect label={i18n.t("Theme")} testId="theme"
              error={themeProblem ? i18n.t("Theme could not be saved. This choice applies until you close this page.") : undefined}
              value={theme} onChange={value => {
                  onThemeChange(value as ThemePreference);
                }} options={THEMES.map(value => ({ value, label: i18n.t(THEME_LABELS[value]) }))} />

            <SettingsSelect label={i18n.t("Page style")} testId="page-background"
              error={pageProblem ? i18n.t("Page style could not be saved. This choice applies until you close this page.") : undefined}
              value={page} onChange={value => {
                  const choice = value as PageBackground;
                  applyPageBackground(choice);
                  setPage(choice);
                  setPageProblem(!writePageBackground(choice));
                }} options={PAGE_BACKGROUNDS.map(value => ({ value, label: i18n.t(PAGE_LABELS[value]) }))} />

            <SettingsSelect label={<span title={i18n.t("Default for documents without a remembered choice on this device.")}>{i18n.t("Tables in new documents")}</span>} testId="table-wrap-default"
              error={tableWrapProblem ? i18n.t("This choice could not be saved. It applies until you close this page.") : undefined}
              value={String(tableWrapDefault)} onChange={value => setTableWrapProblem(!setTableWrapDefault(value === "true"))} options={[{ value: "true", label: i18n.t("Wrap long text") }, { value: "false", label: i18n.t("Single line") }]} />

            <SettingsSelect label={<span title={i18n.t("Remembered here; never saved in the document.")}>{i18n.t("Display language")}</span>} testId="ui-language"
              error={languageProblem ? i18n.t("Language preference could not be saved. This choice applies until you close this page.") : undefined}
              value={i18n.resolvedLanguage ?? i18n.language} onChange={value => {
                  const language = value as UiLanguage;
                  void i18n.changeLanguage(language);
                  setLanguageProblem(!writeUiLanguage(language));
                }} options={[{ value: "ko", label: "한국어", lang: "ko" }, { value: "en", label: "English", lang: "en" }]} />

            <SettingsRow label={<span title={i18n.t("Remembered here; never saved in the document.")}>{i18n.t("Accent color")}</span>}>
              <div className="settings-accent-control">
                <ColorSwatches colors={ACCENT_COLORS} value={accent} label={i18n.t("Accent color")} testId="accent-color"
                  describedBy={accentProblem ? accentErrorId : undefined}
                  colorLabel={color => i18n.t(ACCENT_LABELS[color])} colorValue={color => `var(--id-color-accent-${color})`}
                  onChange={color => {
                    document.documentElement.dataset.accent = color;
                    setAccent(color);
                    setAccentProblem(!writeAccentColor(color));
                  }} />
                <span className="settings-accent-name">{i18n.t(ACCENT_LABELS[accent])}</span>
                <FieldError id={accentErrorId} side="top">{accentProblem ? i18n.t("Accent color could not be saved. This choice applies until you close this page.") : null}</FieldError>
              </div>
            </SettingsRow>

            <SettingsSelect label={i18n.t("Activity bar labels")} testId="activity-labels"
              error={activityLabelsProblem ? i18n.t("Activity bar labels could not be saved. This choice applies until you close this page.") : undefined}
              value={activityLabels} onChange={value => {
                  const choice = value as ActivityLabels;
                  document.documentElement.dataset.activityLabels = choice;
                  setActivityLabels(choice);
                  setActivityLabelsProblem(!writeActivityLabels(choice));
                }} options={ACTIVITY_LABELS.map(value => ({ value, label: i18n.t(ACTIVITY_LABEL_CHOICES[value]) }))} />

          </SectionCard> : null}
          {category === "recovery" ? <SectionCard>
            <Row label={<>{i18n.t("Recovery records")}<DetailsTip label={i18n.t("Recovery records details")}>
              <p>{i18n.t("Applied edits are recorded on this device in this browser or app profile. Records are separate from your original files and are not shared with other devices or browsers.")}</p>
              <p>{i18n.t("Records expire 10 days after the last recording, at the next startup or cleanup. Closing a window keeps them. A clean Save, a tab's Don't save, a successful Reload, or Delete record removes that session's record.")}</p>
              <p>{i18n.t("Unapplied property drafts, Undo history, selection, pending requests and image files are not backed up. Recording may fail; changes after the last record may be lost. Saving the original and recording recovery are separate operations.")}</p>
            </DetailsTip></>}>
              <span className={storageProblem ? "type-body" : "type-value-name"}>{storageProblem || i18n.t("recoveryCount", { count: recoveryCount })}</span>
              <Button ref={clearButton} size="sm" variant="outline" onClick={() => setClearConfirm(true)}>{i18n.t("Clear all…")}</Button>
            </Row>
            <RecoveryDeleteDialog open={clearConfirm} pending={clearing} finalFocus={clearButton}
              onCancel={() => setClearConfirm(false)} onDelete={() => {
                setClearing(true); setRecoveryProblem("");
                void onClearRecovery?.().then(() => setClearConfirm(false)).catch(error => setRecoveryProblem(String(error))).finally(() => { setClearConfirm(false); setClearing(false); });
              }} />
            <TimeseriesCacheSettings label={<>{i18n.t("Time series cache")}<DetailsTip label={i18n.t("Time series cache details")}>{i18n.t("Converted time series files are kept here so they open faster. After clearing, the next open converts the file again.")}</DetailsTip></>} />
            {desktop?.web && <WebDataSettings web={desktop.web} />}
            {desktop ? <ResetSettings desktop={desktop} /> : null}
          </SectionCard> : null}
          {category === "updates" && info && desktop ? (
            <SectionCard>
              <Row kind="fact" label={i18n.t("Version")}>
                <span data-testid="app-version">{info.version}</span>
                {onShowChanges && <Button size="sm" variant="outline" disabled={changesDisabled} onClick={onShowChanges}>{i18n.t("Change history")}</Button>}
              </Row>
              <div className={highlightUpdate ? "settings-update settings-update-highlight" : "settings-update"} data-testid="settings-update-section"
                ref={highlightUpdate ? node => node?.scrollIntoView({ block: "nearest" }) : undefined}>
                <Row kind="fact" label={i18n.t("Update")} description={<>
                  {updateStatusLabel(info.update) ? <><Status variant="plain" tone={state?.phase === "error" ? "error" : state?.phase === "checking" || busy ? "progress" : state?.phase === "up-to-date" || state?.phase === "downloaded" ? "ok" : "neutral"} label={updateStatusLabel(info.update)} />{" "}</> : null}
                  <span role={state?.phase === "idle" ? undefined : "status"} data-testid="update-status" data-phase={state?.phase}>{updateStatusText(info)}</span>
                </>}>
                  <Button size="sm" variant={updateAction === "Check for updates" ? "outline" : "default"}
                    disabled={updateAction === "Check for updates" && (!info.updatesSupported || state?.phase === "checking" || busy)}
                    onClick={() => run(async () => {
                      if (updateAction === "Check for updates") return desktop.checkForUpdates();
                      if (updateAction === "Download update") return desktop.downloadUpdate();
                      const reason = await onInstall();
                      if (reason) setProblem(reason);
                    })}>
                    <span className="inline-grid">
                      {(["Check for updates", "Download update", "Restart to update"] as const).map(label =>
                        <span key={label} aria-hidden={label !== updateAction} className={`col-start-1 row-start-1${label === updateAction ? "" : " invisible"}`}>{i18n.t(label)}</span>)}
                    </span>
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => run(() => desktop.openReleaseNotes(offered?.version))}>{i18n.t("Release notes")}</Button>
                </Row>
                {state?.phase === "downloading" ? (
                  <SettingsProgress max={100} value={state.percent} aria-label={i18n.t("Update download")} />
                ) : null}
              </div>
              <SettingsSelect label={i18n.t("Release channel")} testId="release-channel" disabled={busy} value={info.channel}
                description={CHANNELS.find(channel => channel.value === info.channel)?.hint}
                options={CHANNELS} onChange={value => run(async () => onInfo(await desktop.setChannel(value as ReleaseChannel)))} />
            </SectionCard>
          ) : category === "updates" && desktop ? <p className="settings-status">{i18n.t("Loading…")}</p> : null}
          {category === "about" && desktop ? (
            <>
              {loadingUser ? <SectionCard><Row kind="fact" label={i18n.t("User")}><span role="status"><Status variant="plain" tone="progress" label={i18n.t("Loading…")} /></span></Row></SectionCard> : null}
              {user ? <UserFacts user={user}>
                <SettingsSelect label={i18n.t("Start screen greeting")} testId="user-mark"
                  description={i18n.t("Choose the letters in the circle. Person icon hides both your name and the circle.")}
                  error={userMarkProblem ? i18n.t("The greeting choice could not be saved. This choice applies until you close this page.") : undefined}
                  value={userMark} onChange={value => setUserMarkProblem(!setUserMark(value as UserMark))}
                  options={USER_MARKS.map(value => ({ value, label: i18n.t(USER_MARK_LABELS[value]) }))} />
              </UserFacts> : null}
              <Section title={i18n.t("Local background service")}>
                <DaemonStatus desktop={desktop} user={user}>
                <Row label={i18n.t("Log folder")}>
                  <Button size="sm" variant="outline" disabled={logBusy} onClick={async () => {
                  setLogBusy(true); setLogProblem(false);
                  try { await desktop.openLogFolder(); }
                  catch { setLogProblem(true); }
                  finally { setLogBusy(false); }
                }}>{i18n.t("Open log folder")}</Button>

                </Row>
                </DaemonStatus>
              </Section>
              <Section title={i18n.t("App")}>
                {pluginSdkVersion ? <Row kind="fact" label={i18n.t("Plugin SDK")}><span>{pluginSdkVersion}</span></Row> : null}
                <WindowsStartup desktop={desktop} />
                <CliSettings desktop={desktop} />
              </Section>
            </>
          ) : null}
        </div>
      </PanelScroll>
      {updateReview}
    </div>
  );
}

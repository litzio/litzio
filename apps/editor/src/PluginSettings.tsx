import { flushSync } from "react-dom";
import { useNotifications } from "./components/ui/notification-center.tsx";
import { GITHUB_LOGIN_HINT, GITHUB_RATE_LIMIT, GITHUB_RETRY_AFTER, GITHUB_RETRY_LATER } from "../shared/github-source-error.ts";
import type { PluginApplyProgress } from "../shared/plugin-apply-progress.ts";
import { Tabs } from "@base-ui/react/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./components/ui/dropdown-menu.tsx";
import { PluginApplySteps as ApplySteps } from "./PluginApplySteps.tsx";
import { PluginSources } from "./PluginSources.tsx";
import { pluginSourceError, usePluginSources } from "./plugin-source-registry.ts";
import { hostConnection } from "./host-client.ts";
import { ScreenFrame } from "./components/ui/task-header.tsx";
import { EmptyState, ScreenLayout } from "./components/ui/screen-parts.tsx";
import { Row } from "./components/ui/row.tsx";
import { Status } from "./components/ui/status.tsx";
import { DangerConfirmation } from "./components/ui/danger-confirmation.tsx";
import { PluginSettingsError } from "../shared/plugin-settings-error.ts";
import { PluginArtifactChangedError } from "../shared/plugin-artifact-error.ts";
import type { DesktopBridge } from "../shared/desktop-bridge.ts";
import { PLUGIN_MANIFEST_MISSING, PLUGIN_SOURCE_READD_REQUIRED, PLUGIN_SOURCE_UNAVAILABLE } from "../shared/plugin-registration-error.ts";
import { PluginBrowser } from "./PluginBrowser.tsx";
import type { PluginNavigation } from "./PluginAbout.tsx";
import { FolderDialog } from "./shell/FolderDialog.tsx";
import { i18n } from "./i18n.ts";
import { FieldError } from "./ui/primitives.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "./components/ui/tooltip.tsx";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { PLUGIN_REGISTRATION_CHANGED, healthCheckResultSchema, parseGitHubSource, type GitHubTrack, type HealthCheckResult } from "@litzio/plugin-sdk";
import { ChoiceGroup } from "./components/ui/choice-group.tsx";
import { ChevronDown, Info } from "lucide-react";
import { useHostClient } from "./host-context.tsx";
import { Button } from "./components/ui/button.tsx";
import { Input } from "./components/ui/input.tsx";
import { SettingsSwitch, Switch } from "./components/ui/settings.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "./components/ui/dialog.tsx";
import { newPluginObservationId, PluginSourceError, usePlugins, type Plugin } from "./plugin-state.ts";

const ARTIFACT_CHANGED_HINT = "The installed files differ from when the plugin was installed. Reinstall to restore it from its source.";
const ACTIVATION_HINTS = {
  processExit: "The plugin process exited before it was ready. Turn it off and back on.",
  other: "Could not turn on the plugin. Turn it off and back on.",
} as const satisfies Record<NonNullable<Plugin["activationFailure"]>, string>;
type RowAction = "enable" | "disable" | "reload" | "update" | "restart";

export function PluginSettings({ desktop, navigation }: {
  navigation: PluginNavigation;
  desktop?: DesktopBridge;
}) {
  const { plugins, error, change, applyProgress } = usePlugins(true, true), [choosing, setChoosing] = useState(false), [problem, setProblem] = useState(""), [pending, setBusy] = useState(false), [trust, setTrust] = useState<Plugin>();
  const [removing, setRemoving] = useState<string>(), [checking, setChecking] = useState<string | true>(), [fromGitHub, setFromGitHub] = useState(false);
  const [addingFromGitHub, setAddingFromGitHub] = useState(false);
  const [listProblem, setListProblem] = useState("");
  const [openingFolder, setOpeningFolder] = useState(false);
  const [folderProblem, setFolderProblem] = useState(false);
  const [rowProblems, setRowProblems] = useState(new Map<string, { action: RowAction; message: string }>());
  const [reinstalling, setReinstalling] = useState<string>();
  const host = hostConnection.get();
  const sdk = host.state === "connected" ? host.capabilities?.pluginSdkVersion : undefined;
  const [tab, setTab] = useState<string>(navigation.destination?.tab ?? "installed");
  const [destination, setDestination] = useState(navigation.destination);
  if (destination !== navigation.destination) {
    setDestination(navigation.destination);
    setTab(navigation.destination?.tab ?? "installed");
  }
  const registry = usePluginSources();
  const official = registry.sources?.find(source => source.official);
  const installedTab = useRef<HTMLButtonElement>(null);
  const officialTab = useRef<HTMLButtonElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const client = useHostClient();
  const sourceFor = (plugin: Plugin) => {
    const id = plugin.source?.kind === "catalog" ? plugin.source.sourceId : undefined;
    return registry.sources?.find(source => source.sourceId === id);
  };
  const wasSourceRemoved = (plugin: Plugin) => plugin.source?.kind === "catalog" && !!registry.sources && !sourceFor(plugin);
  const activeApply = applyProgress.find(progress => progress.finishedAt === undefined);
  const [batch, setBatch] = useState(false);
  const busy = pending || addingFromGitHub || !!activeApply || batch;
  const registerApply = applyProgress.find(progress => progress.action === "register");
  const updateApply = (id: string) => {
    const progress = applyProgress.find(item => item.action === "update" && item.target === id);
    return progress && (progress.finishedAt === undefined || progress.error) ? progress : undefined;
  };
  const dialogError = useId();
  const canUpdate = (plugin: Plugin) => plugin.update?.available && !wasSourceRemoved(plugin) && (plugin.source?.kind !== "catalog" || !plugin.update.error);
  const updates = plugins.filter(canUpdate);
  const listError = error || listProblem;
  useNotifications([
    ...(folderProblem ? [{ id: "plugin-folder", severity: "error" as const, message: i18n.t("Could not open the plugin folder.") }] : []),
    ...(listError ? [{ id: `plugin-list:${listError}`, severity: "error" as const,
      message: githubErrorText(listError).text, render: () => <GitHubError message={listError} /> }] : []),
  ]);
  const missing = () => setListProblem(i18n.t("The selected plugin is no longer available."));
  if (!busy && !error && trust && !plugins.some(plugin => plugin.id === trust.id)) {
    setTrust(undefined); missing();
  }
  const run = async (action: string, args: Record<string, unknown>, report = setListProblem) => {
    setBusy(true);
    report("");
    try { await change(action, args); }
    catch (error) { report(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };
  const runRow = async (plugin: Plugin, action: RowAction, confirmTrust = false) => {
    const key = plugin.registrationId ?? plugin.id;
    const report = (message: string) => setRowProblems(previous => {
      const next = new Map(previous);
      if (message) next.set(key, { action, message });
      else next.delete(key);
      return next;
    });
    const enabling = action === "enable" || action === "restart";
    if (!enabling) setBusy(true);
    if (confirmTrust) setTrust(undefined);
    report("");
    if (action === "reload") setReinstalling(plugin.id);
    try {
      if (action === "restart") await change("disable", { id: plugin.id });
      await change(action === "restart" ? "enable" : action, { id: plugin.id, ...(confirmTrust ? { registrationId: plugin.registrationId, trust: true } : {}) });
    } catch (error) {
      if (enabling && error instanceof Error && error.message === "Operation unavailable or plugin disabled") return;
      if (confirmTrust && error instanceof Error && error.message === PLUGIN_REGISTRATION_CHANGED) {
        setListProblem(i18n.t(PLUGIN_REGISTRATION_CHANGED));
      } else {
        report(error instanceof PluginArtifactChangedError
          ? ARTIFACT_CHANGED_HINT
          : error instanceof PluginSourceError && error.reason ? pluginSourceError(error.code, error.reason)
            : error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (action === "reload") setReinstalling(undefined);
      if (!enabling) setBusy(false);
    }
  };
  const sourceProps = { registry, plugins, applyProgress, change, busy };
  const directAdd = <>
    <div className="settings-actions plugin-actions">
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button ref={addButton} size="sm" variant="outline" disabled={busy && !addingFromGitHub && activeApply?.action !== "register"} />}>
          {i18n.t("More ways to add")}<ChevronDown />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem disabled={busy} onClick={() => { setListProblem(""); setChoosing(true); }}>{i18n.t("Add from local folder…")}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => { setListProblem(""); setFromGitHub(true); }}>{i18n.t("Add from GitHub…")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {!fromGitHub && registerApply && (registerApply.finishedAt === undefined || registerApply.error) ?
        <div className="plugin-register-progress"><span className="type-helper">{registerApply.target.replace(/^https:\/\/github\.com\//i, "")}</span><PluginApplySteps progress={registerApply} /></div> : null}
      {desktop?.openPluginFolder ? <Tooltip>
        <TooltipTrigger render={<Button size="sm" variant="outline" disabled={openingFolder} onClick={async () => {
          setOpeningFolder(true);
          setFolderProblem(false);
          try { await desktop.openPluginFolder(); }
          catch { setFolderProblem(true); }
          finally { setOpeningFolder(false); }
        }} />}>{i18n.t("Open plugin folder")}</TooltipTrigger>
        <TooltipContent>{i18n.t("Opens the folder for plugin sources. Plugin folders stay here after removal from the list.")}</TooltipContent>
      </Tooltip> : null}
    </div>
    <FolderDialog open={choosing} client={client} title={i18n.t("Add plugin…")} initialPath=""
      returnFocus={addButton} preserveOutsideFocus pendingLabel={i18n.t("Adding…")}
      onClose={() => setChoosing(false)} onOpen={async directory => {
        try {
          await change("register", { directory });
          return "";
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return message === PLUGIN_MANIFEST_MISSING ? i18n.t(PLUGIN_MANIFEST_MISSING) : message;
        }
      }} />
    <GitHubPluginDialog open={fromGitHub} returnFocus={addButton} onClose={() => setFromGitHub(false)}
      installed={plugins} adding={addingFromGitHub} setAdding={setAddingFromGitHub} locked={busy}
      applyProgress={applyProgress} active={activeApply?.action === "register" ? activeApply : undefined}
      add={async (source, track, requestId) => { await change("register", { source, track }, requestId); }} />
  </>;
  const enable = (plugin: Plugin) => { if (!plugin.trusted) setTrust(plugin); else void runRow(plugin, "enable"); };
  const toggle = (plugin: Plugin) => <Switch aria-label={i18n.t("Enable {{name}}", { name: plugin.name ?? plugin.id })}
    checked={plugin.enabled || Boolean(plugin.activation)} disabled={busy} onCheckedChange={checked => checked ? enable(plugin) : void runRow(plugin, "disable")} />;
  const toolbar = <>
    {plugins.length ? <div className="settings-actions plugin-actions">
      <Button size="sm" variant="outline" disabled={busy} onClick={async () => { setChecking(true); await run("check-updates", {}); setChecking(undefined); }}>{i18n.t(checking === true ? "Checking…" : "Check for updates")}</Button>
      {updates.length > 1 && <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
        setBatch(true);
        try { for (const plugin of updates) await runRow(plugin, "update"); }
        finally { setBatch(false); }
      }}>{i18n.t("Update all ({{count}})", { count: updates.length })}</Button>}
      {!checking && plugins.every(plugin => plugin.update && !plugin.update.available && !plugin.update.error) ? <PluginState tone="ok" label={i18n.t("Up to date")} /> : null}
    </div> : null}
  </>;
  const empty = !error ? <EmptyState title={i18n.t("No plugins installed")}
      action={official ? <Button size="sm" onClick={() => {
        setTab("official");
        officialTab.current?.focus();
      }}>{i18n.t("Browse official plugins")}</Button> : undefined} /> : null;
  const controls = (plugin: Plugin) => {
    const progress = updateApply(plugin.id);
    const rowFailure = rowProblems.get(plugin.registrationId ?? plugin.id);
    const rowProblem = progress && rowFailure?.action !== "reload" ? undefined : rowFailure;
    const hasError = !!(rowProblem || plugin.error || plugin.activationFailure);
    const reinstallHint = plugin.artifactChanged ? i18n.t(ARTIFACT_CHANGED_HINT) : undefined;
    const kind = plugin.activationFailure;
    const processHint = !reinstallHint && kind === "processExit" ? i18n.t(ACTIVATION_HINTS[kind]) : undefined;
    const genericActivationHint = kind === "other" && (plugin.activationFailedAtStartup || !plugin.error) ? i18n.t(ACTIVATION_HINTS.other) : undefined;
    const rowDetail = rowProblem && !((rowProblem.action === "enable" || rowProblem.action === "restart") && processHint) ? githubErrorText(rowProblem.message) : undefined;
    const detail = rowDetail ? [rowDetail.text, rowDetail.hint].filter(Boolean).join(" ") : reinstallHint ?? processHint ?? genericActivationHint ??
      (plugin.error === PLUGIN_SOURCE_READD_REQUIRED ? i18n.t(PLUGIN_SOURCE_READD_REQUIRED) : plugin.error);
    const activation = plugin.activation;
    const version = plugin.artifactChanged ? undefined : plugin.version ? i18n.t("Version {{version}}", { version: plugin.version }) : i18n.t("No version");
    const origin = sourceFor(plugin);
    const sourceRemoved = wasSourceRemoved(plugin);
    return <div className="plugin-row-state">
      <div className="settings-description type-helper">
        {version ? version + " · " : null}{origin ? <span title={origin.path}>{origin.official ? i18n.t("Official source") : origin.name ?? origin.path}</span> : sourceLabel(plugin)}
      </div>
        {(progress || sourceRemoved || plugin.update?.available || plugin.update?.error) && <div className="plugin-update-state">
          {progress ? <PluginApplySteps progress={progress} /> : sourceRemoved ? <PluginSourceRemoved /> : <PluginUpdateState plugin={plugin} />}
        </div>}
        {plugin.artifactChanged ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void runRow(plugin, "reload")}>{i18n.t(reinstalling === plugin.id ? "Reinstalling…" : "Reinstall")}</Button> : null}
        {canUpdate(plugin) ? <Button size="sm" variant="outline" disabled={busy} aria-label={i18n.t("Update {{name}}", { name: plugin.name ?? plugin.id })} onClick={() => void runRow(plugin, "update")}>{i18n.t("Update")}</Button> : null}
        {activation === "slow" ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void runRow(plugin, "restart")}>{i18n.t("Restart")}</Button> : null}
        {activation ? <PluginState tone={activation === "slow" ? "warning" : "progress"} label={i18n.t(activation === "slow" ? "Not responding" : "Loading")}
          detail={i18n.t(activation === "slow" ? "The plugin is taking longer than expected. You can wait or restart it." : "Plugin features become available when loading finishes.")} /> :
        <PluginState tone={hasError ? "error" : plugin.enabled && !plugin.running ? "warning" : plugin.running ? "ok" : "neutral"} label={i18n.t(hasError ? "Plugin error" : plugin.enabled && !plugin.running ? "Plugin unavailable" : plugin.running ? "Running" : "Installed")} detail={detail} />}
    </div>;
  };
  const footer = (current: Plugin) => {
    const currentApply = updateApply(current.id);
    const failure = rowProblems.get(current.registrationId ?? current.id);
    const dialogProblem = problem || (!currentApply && failure ? failure.message : "");
    const removingCurrent = removing === (current.registrationId ?? current.id);
    const canUpdateCurrent = canUpdate(current);
    const describeUpdate = dialogProblem && failure?.action === "update" && !problem && canUpdateCurrent;
    const cancel = () => { flushSync(() => { setRemoving(undefined); setProblem(""); }); removeButton.current?.focus(); };
    return <footer key={current.id}>
      {current.source?.kind === "local" && current.hasRepository && <p className="type-helper">{i18n.t("Updates come from the original folder. To follow GitHub, add the plugin from GitHub.")}</p>}
      {current.artifactChanged && <Button size="sm" variant="outline" disabled={busy} onClick={() => void runRow(current, "reload")}>{i18n.t(reinstalling === current.id ? "Reinstalling…" : "Reinstall")}</Button>}
      {dialogProblem && <FieldError id={dialogError} side="top"><GitHubError message={dialogProblem} /></FieldError>}
      {removingCurrent ? <section className="plugin-confirm" aria-label={i18n.t("Remove {{name}}?", { name: current.name ?? current.id })}
        onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); if (!busy) cancel(); } }}>
        <h4 className="type-item-name">{i18n.t("Remove {{name}}?", { name: current.name ?? current.id })}</h4>
        <p>{i18n.t("The plugin will be disabled and its settings, secrets, and data folder deleted. Its source folder stays on disk. Adding it again requires trust confirmation.")}</p>
        <div className="settings-actions">
          <Button autoFocus variant="outline" size="sm" disabled={busy} onClick={cancel}>{i18n.t("Cancel")}</Button>
          <Button variant="destructive" size="sm" disabled={busy} aria-describedby={problem ? dialogError : undefined} onClick={async () => {
            setBusy(true); setProblem("");
            try { await change("unregister", { id: current.id }); setRemoving(undefined); installedTab.current?.focus(); }
            catch (e) { setProblem(String(e)); }
            finally { setBusy(false); }
          }}>{i18n.t("Remove")}</Button>
        </div>
      </section> : <div className="settings-actions plugin-actions">
        {currentApply ? <PluginApplySteps progress={currentApply} /> : wasSourceRemoved(current) ? <PluginSourceRemoved /> : checking !== current.id ? <PluginUpdateState plugin={current} upToDate /> : null}
        {canUpdateCurrent && <Button size="sm" variant="outline" disabled={busy} aria-describedby={describeUpdate ? dialogError : undefined} onClick={() => { setProblem(""); void runRow(current, "update"); }}>{i18n.t("Update")}</Button>}
        <Button size="sm" variant="outline" disabled={busy || wasSourceRemoved(current)} aria-describedby={dialogProblem && !describeUpdate ? dialogError : undefined} onClick={async () => { setChecking(current.id); await run("check-updates", { id: current.id }, setProblem); setChecking(undefined); }}>{i18n.t(checking === current.id ? "Checking…" : "Check for updates")}</Button>
        <Button ref={removeButton} size="sm" variant="destructive" disabled={busy} onClick={() => { setProblem(""); setRemoving(current.registrationId ?? current.id); }}>{i18n.t("Remove")}</Button>
      </div>}
      <details><summary>{i18n.t("Details")}</summary><p className="settings-description">{i18n.t(current.trusted ? "Trusted plugin" : "Trust required")}</p><p className="settings-status">{current.digest}</p></details>
    </footer>;
  };
  const browsing = tab === "official" && !!official;
  return <section className="task-surface plugin-manager" aria-label={i18n.t("Plugins")}>
    <ScreenFrame title={i18n.t("Plugins")}>
    <ScreenLayout fillHeight details={sdk ? i18n.t("Plugin SDK {{version}}", { version: sdk }) : undefined}
      description={i18n.t("Plugins run on this Host with its OS permissions. Enable only code you trust.")}>
    <Tabs.Root value={tab === "official" && !official ? "installed" : tab} onValueChange={value => { setTab(value); setRemoving(undefined); setProblem(""); }} className="plugin-settings-tabs">
    <Tabs.List className="plugin-settings-tab-list" aria-label={i18n.t("Plugins")}>
      <Tabs.Tab value="installed" render={<Button ref={installedTab} size="sm" variant="ghost" />}>{i18n.t("Installed plugins")}</Tabs.Tab>
      {official ? <Tabs.Tab value="official" render={<Button ref={officialTab} size="sm" variant="ghost" />}>{i18n.t("Official source")}</Tabs.Tab> : null}
      <Tabs.Tab value="sources" render={<Button size="sm" variant="ghost" />}>{i18n.t("Other sources")}</Tabs.Tab>
    </Tabs.List>
    <Tabs.Panel value={browsing ? "official" : "installed"} keepMounted className="plugin-browser-panel">
      <PluginBrowser {...sourceProps} setBusy={setBusy} active={tab !== "sources"} source={browsing ? official : undefined}
        onSelectionChange={() => { setRemoving(undefined); setProblem(""); }} toolbar={toolbar} empty={empty} controls={controls} toggle={toggle} navigation={navigation}
        enable={plugin => <Button variant="outline" size="sm" disabled={busy} onClick={() => enable(plugin)}>{i18n.t("Turn on")}</Button>}
        footer={footer} settings={current => plugins.map(plugin => {
          if (!plugin.healthCheck && !plugin.secrets?.declarations.length && !Object.keys(plugin.settingsSchema?.properties ?? {}).length) return null;
          return <div key={plugin.registrationId ?? plugin.id} hidden={plugin !== current} className="plugin-fields">
            <h4 className="type-item-name">{i18n.t("Settings")}</h4>
            <ConnectionSettings plugin={plugin} change={change} busy={busy} />
          </div>;
        })} />
    </Tabs.Panel>
    <Dialog open={!!trust} onOpenChange={open => { if (!open && !busy) setTrust(undefined); }}><DialogContent className="plugin-settings-dialog"><DialogHeader><DialogTitle>{i18n.t("Trust and enable {{name}}?", { name: trust?.name ?? trust?.id ?? "" })}</DialogTitle><DialogDescription>{i18n.t("This plugin runs with the Host OS permissions. Updates will not ask for trust again.")}</DialogDescription></DialogHeader><div className="settings-actions"><Button disabled={busy} onClick={() => { if (trust) void runRow(trust, "enable", true); }}>{i18n.t("Trust and enable")}</Button><Button disabled={busy} variant="outline" onClick={() => setTrust(undefined)}>{i18n.t("Cancel")}</Button></div></DialogContent></Dialog>
    <Tabs.Panel value="sources" keepMounted className="plugin-other-sources">
      <div className="plugin-direct-actions">{directAdd}</div>
      <PluginSources {...sourceProps} active={tab === "sources"} />
    </Tabs.Panel>
    </Tabs.Root>
    </ScreenLayout>
    </ScreenFrame>
  </section>;
}
function PluginSourceRemoved() {
  return <PluginState tone="warning" label={i18n.t("Source removed")} detail={i18n.t("Installed plugins keep working. Add this source again to get updates.")} />;
}
/** Show the source used by the action available in the row. */
function sourceLabel(plugin: Plugin) {
  const source = plugin.source;
  if (source?.kind === "catalog") return i18n.t("Plugin sources");
  if (source?.kind !== "github") return source ? i18n.t("Local folder") : undefined;
  const parsed = parseGitHubSource(source.url);
  const folder = source.path ?? parsed?.tree.slice(1).join("/");
  const track = source.track ?? plugin.update?.track;
  return [`GitHub ${parsed?.owner}/${parsed?.repo}${folder ? `/${folder}` : ""}`, track ? i18n.t(track === "release" ? "Release" : "Branch") : undefined].filter(Boolean).join(" · ");
}
/** Last source check; the installed copy keeps running until Update succeeds. */
function PluginUpdateState({ plugin, upToDate = false }: { plugin: Plugin; upToDate?: boolean }) {
  const update = plugin.update, github = plugin.source?.kind === "github";
  if (upToDate && update && !update.available && !update.error) return <PluginState tone="ok" label={i18n.t("Up to date")} />;
  if (update?.error) {
    const { text, hint } = plugin.source?.kind === "catalog" ? { text: pluginSourceError(update.code) } : githubErrorText(github ? update.error : PLUGIN_SOURCE_UNAVAILABLE);
    return <div><PluginState tone="error" label={i18n.t("Update check failed")} detail={hint ? `${text} ${hint}` : text} /></div>;
  }
  if (!update?.available) return null;
  const versions = update.currentVersion && update.sourceVersion ? i18n.t(github ? "Installed {{current}} → GitHub {{source}}" : "Installed {{current}} → source {{source}}", { current: update.currentVersion, source: update.sourceVersion })
    : i18n.t(github ? "GitHub has new content for this plugin folder." : "The source folder changed after this plugin was applied.");
  return <div><PluginState tone="warning" label={i18n.t(update.sourceVersion && update.sourceVersion !== update.currentVersion ? "Update available" : "New content available")} detail={versions} /></div>;
}
function PluginApplySteps({ progress }: { progress: PluginApplyProgress }) {
  return <ApplySteps progress={progress} catalog={!!progress.sourceId} errorText={progress.error
    ? progress.sourceId ? pluginSourceError(progress.code, progress.reason) : <GitHubError message={progress.error} />
    : undefined} />;
}
type GitHubPlugin = { path: string; source: string; id?: string; name?: string; version?: string | null; release: boolean; branch: boolean };
type GitHubAttempt = {
  plugin: GitHubPlugin;
  requestId: string;
  track: GitHubTrack;
  status: "waiting" | "adding" | "installed" | "failed";
  error?: string;
};
const trackLabel = { release: "Release", branch: "Branch" } as const;

function GitHubPluginDialog({
  open, returnFocus, onClose, installed, adding, setAdding, locked, add, active, applyProgress,
}: {
  open: boolean;
  returnFocus: RefObject<HTMLButtonElement | null>;
  onClose(): void;
  installed: Plugin[];
  adding: boolean;
  setAdding(adding: boolean): void;
  locked: boolean;
  add(source: string, track: GitHubTrack, requestId: string): Promise<void>;
  active?: PluginApplyProgress;
  applyProgress: PluginApplyProgress[];
}) {
  const client = useHostClient(), id = useId();
  const [address, setAddress] = useState("");
  const [found, setFound] = useState<GitHubPlugin[]>();
  const [checked, setChecked] = useState<GitHubPlugin[]>([]);
  const [track, setTrack] = useState<GitHubTrack>("branch");
  const [finding, setFinding] = useState(false);
  const [problem, setProblem] = useState("");
  const [attempts, setAttempts] = useState<GitHubAttempt[]>();
  const installedIds = new Set(installed.map(plugin => plugin.id));
  const isInstalled = (plugin: GitHubPlugin) => !!plugin.id && installedIds.has(plugin.id);
  const chosen = checked.filter(plugin => !isInstalled(plugin));
  const follows = chosen.some(plugin => plugin[track]) ? track : track === "release" ? "branch" : "release";
  const trackFor = (plugin: GitHubPlugin): GitHubTrack => plugin[follows] ? follows : follows === "release" ? "branch" : "release";
  const busy = finding || locked;
  const resetSearch = () => { setProblem(""); setFound(undefined); setChecked([]); };
  const close = () => {
    if (!adding) {
      setAddress("");
      resetSearch();
      setAttempts(undefined);
    }
    onClose();
  };
  const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error)) || "Plugin operation failed";
  const choose = (plugin: GitHubPlugin, selected: boolean) => {
    if (selected && !chosen.length) setTrack(plugin.release ? "release" : "branch");
    setChecked(selected ? [...chosen, plugin] : chosen.filter(item => item.source !== plugin.source));
  };
  const find = async () => {
    setFinding(true);
    resetSearch();
    try {
      const response = await client.request("/api/plugins", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "source-plugins", source: address.trim() }) });
      const value = await response.json();
      if (!response.ok) throw new Error(value.error ?? "Plugin operation failed");
      const plugins = (value.plugins as (GitHubPlugin & { error?: string })[]).filter(plugin => !plugin.error);
      if (!plugins.length) throw new Error("No plugins found at this address.");
      setFound(plugins);
      if (plugins.length === 1 && !isInstalled(plugins[0]!)) choose(plugins[0]!, true);
    } catch (error) { setProblem(errorMessage(error)); }
    finally { setFinding(false); }
  };
  const register = async () => {
    const queue = chosen.map((plugin): GitHubAttempt => ({
      plugin, requestId: newPluginObservationId(), track: trackFor(plugin), status: "waiting",
    }));
    const update = (attempt: GitHubAttempt) =>
      setAttempts(previous => previous?.map(item => item.requestId === attempt.requestId ? attempt : item));
    setAdding(true);
    setAttempts(queue);
    const failures: GitHubAttempt[] = [];
    for (const attempt of queue) {
      update({ ...attempt, status: "adding" });
      try {
        await add(attempt.plugin.source, attempt.track, attempt.requestId);
        update({ ...attempt, status: "installed" });
      } catch (error) {
        const failure = { ...attempt, status: "failed", error: errorMessage(error) } as const;
        failures.push(failure);
        update(failure);
      }
    }
    setAdding(false);
    setAttempts(failures.length ? failures : undefined);
    if (!failures.length) {
      setAddress("");
      resetSearch();
      onClose();
    }
  };
  return <Dialog open={open} onOpenChange={next => { if (!next && !finding) close(); }}>
    <DialogContent className="plugin-settings-dialog" preserveOutsideFocus finalFocus={returnFocus}>
      <DialogHeader>
        <DialogTitle>{i18n.t("Add plugin from GitHub")}</DialogTitle>
        {!attempts ? <DialogDescription>{i18n.t("Public repository or plugin folder address")}</DialogDescription> : null}
      </DialogHeader>
      {attempts ? <div className="plugin-github-results">
        {attempts.map(attempt => {
          const { plugin, status } = attempt;
          const name = plugin.name ?? plugin.id ?? plugin.source;
          const progress = applyProgress.find(item => item.requestId === attempt.requestId);
          const showSteps = status === "adding" && progress?.finishedAt === undefined || status === "failed" && progress?.error;
          return <section key={attempt.requestId} aria-label={name}>
            <div className="plugin-github-result-heading">
              <span className="type-item-name">{name}</span>
              <span aria-describedby={!showSteps && attempt.error ? `${id}-${attempt.requestId}` : undefined}><PluginState tone={({ waiting: "neutral", adding: "progress", installed: "ok", failed: "error" } as const)[status]}
                label={i18n.t(({ waiting: "Waiting", adding: "Adding…", installed: "Installed", failed: "Failed" } as const)[status])} /></span>
            </div>
            {progress && showSteps ? <PluginApplySteps progress={progress} /> :
              attempt.error ? <FieldError id={`${id}-${attempt.requestId}`}><GitHubError message={attempt.error} /></FieldError> : null}
          </section>;
        })}
      </div> : <>
        <form className="plugin-github-address" onSubmit={event => { event.preventDefault(); if (address.trim() && !busy) void find(); }}>
          <Input aria-label={i18n.t("GitHub address")} placeholder="https://github.com/owner/repo" value={address} disabled={busy} spellCheck={false} autoComplete="off"
            aria-invalid={!!problem} aria-describedby={problem ? `${id}-problem` : undefined} onChange={event => { setAddress(event.target.value); resetSearch(); }} />
          <Button type="submit" size="sm" variant="outline" disabled={busy || !address.trim()}>{i18n.t(finding ? "Finding…" : "Find")}</Button>
        </form>
        {problem ? <FieldError id={`${id}-problem`}><GitHubError message={problem} /></FieldError> : null}
        {found ? <fieldset className="plugin-github-choices" disabled={busy}>
          <legend className="sr-only">{i18n.t("Choose plugins")}</legend>
          {found.map(plugin => {
            const selected = chosen.includes(plugin);
            const registered = isInstalled(plugin);
            const sameIdSelected = !selected && !!plugin.id && chosen.some(item => item.id === plugin.id);
            return <label key={plugin.source} className="plugin-github-choice" title={plugin.source}>
              <input type="checkbox" checked={selected} disabled={registered || sameIdSelected} onChange={event => choose(plugin, event.target.checked)} />
              <span className="plugin-github-name">{plugin.name ?? plugin.id ?? plugin.source}</span>
              <span className="settings-description">{[plugin.version ? i18n.t("Version {{version}}", { version: plugin.version }) : undefined, plugin.path || undefined].filter(Boolean).join(" · ")}</span>
              {registered ? <Status variant="plain" tone="neutral" label={i18n.t("Installed")} /> :
                selected && !plugin[follows] ? <span className="type-helper plugin-github-track-override">{i18n.t(trackLabel[trackFor(plugin)])}</span> : null}
            </label>;
          })}
        </fieldset> : null}
        {chosen.length ? <div className="plugin-github-track">
          <Tooltip><TooltipTrigger render={<span tabIndex={0} />}>{i18n.t("Follow")}</TooltipTrigger><TooltipContent>{i18n.t("Release follows the latest formal GitHub release. Branch follows the newest commit, for testing.")}</TooltipContent></Tooltip>
          <ChoiceGroup<GitHubTrack> aria-label={i18n.t("Follow")} value={follows} onValueChange={setTrack} disabled={busy}
            options={(["release", "branch"] as const).map(value => ({
              value, label: i18n.t(trackLabel[value]), disabled: !chosen.some(plugin => plugin[value]),
            }))} />
        </div> : null}
      </>}
      <div className="settings-actions">
        {!attempts && active ? <div className="plugin-register-progress">
          <span className="type-helper">{active.target.replace(/^https:\/\/github\.com\//i, "")}</span>
          <PluginApplySteps progress={active} />
        </div> : null}
        {!attempts ? <Button disabled={busy || !chosen.length} onClick={() => void register()}>{i18n.t("Add")}</Button> : null}
        <Button variant="outline" disabled={finding} onClick={close}>{i18n.t(attempts || active ? "Close" : "Cancel")}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
function githubErrorText(message: string) {
  const npmFailure = /^Package download failed \(([\w]+)\)\. Check registry access, proxy and your existing npm configuration; lifecycle scripts and native builds are unsupported\.$/.exec(message);
  if (npmFailure) return { text: i18n.t("Package download failed ({{code}}).", { code: npmFailure[1] }),
    hint: i18n.t("Check registry access, proxy and your existing npm configuration; lifecycle scripts and native builds are unsupported.") };
  if (!message.startsWith(GITHUB_RATE_LIMIT + " ")) return { text: i18n.t(message, message) };
  const suffix = " " + GITHUB_LOGIN_HINT;
  const hasHint = message.endsWith(suffix);
  const retry = message.slice(GITHUB_RATE_LIMIT.length + 1, hasHint ? -suffix.length : undefined);
  const prefix = GITHUB_RETRY_AFTER.split("{{time}}")[0]!;
  const instruction = retry.startsWith(prefix)
    ? i18n.t(GITHUB_RETRY_AFTER, { time: retry.slice(prefix.length, -1) })
    : i18n.t(GITHUB_RETRY_LATER);
  return { text: `${i18n.t(GITHUB_RATE_LIMIT)} ${instruction}`, hint: hasHint ? i18n.t(GITHUB_LOGIN_HINT) : undefined };
}
function PluginDetail({ children }: { children: string }) {
  return <Tooltip><TooltipTrigger render={<Button type="button" size="icon-sm" variant="ghost" aria-label={i18n.t("Plugin status details")} aria-description={children} />}><Info aria-hidden="true" /></TooltipTrigger><TooltipContent side="bottom">{children}</TooltipContent></Tooltip>;
}
function GitHubError({ message }: { message: string }) {
  const { text, hint } = githubErrorText(message);
  return <>{text}{hint ? <PluginDetail>{hint}</PluginDetail> : null}</>;
}
function PluginState({ tone, label, detail }: { tone: "ok" | "error" | "warning" | "neutral" | "progress"; label: string; detail?: string }) {
  return <span className="plugin-status" role="status"><Status variant="plain" tone={tone} label={label} />{detail ? <PluginDetail>{detail}</PluginDetail> : null}</span>;
}
/** Drafts stay mounted per registration while browsing; Host remains the owner of saved settings. */
function ConnectionSettings({ plugin, change, busy }: { plugin: Plugin; change: (action: string, args: Record<string, unknown>) => Promise<unknown>; busy: boolean }) {
  const prefix = useId();
  const [draft, setDraft] = useState(plugin.settings ?? {});
  const [states, setStates] = useState<Record<string, { status?: "Saving…" | "Saved"; error?: string }>>({});
  const edits = useRef<Record<string, number>>({});
  const saved = useRef(plugin.settings ?? {});
  const dirty = useRef(new Set<string>());
  const pendingSaves = useRef(new Map<string, { value: unknown; edit: number }>());
  useEffect(() => {
    const settings = plugin.settings ?? {};
    if (!pendingSaves.current.size) saved.current = settings;
    setDraft(d => {
      const next = { ...d };
      for (const key of new Set([...Object.keys(d), ...Object.keys(settings)])) {
        if (!dirty.current.has(key)) next[key] = settings[key];
      }
      return next;
    });
  }, [plugin.settings]);
  const errors = useRef<Record<string, string>>({});
  const queue = useRef(Promise.resolve());
  const save = (key: string, value: unknown) => {
    const pending = pendingSaves.current.get(key);
    if (pending && pending.value === value) {
      pending.edit = edits.current[key];
      setStates(s => ({ ...s, [key]: { status: "Saving…" } }));
      return;
    }
    if (!pending && saved.current[key] === value && !errors.current[key]) {
      dirty.current.delete(key);
      return;
    }
    const request = { value, edit: edits.current[key] };
    pendingSaves.current.set(key, request);
    setStates(s => ({ ...s, [key]: { status: "Saving…" } }));
    queue.current = queue.current.then(async () => {
      const settings = { ...saved.current };
      if (value === undefined) delete settings[key];
      else settings[key] = value;
      try {
        await change("settings", { id: plugin.id, settings });
        saved.current = settings;
        for (const field of Object.keys(errors.current)) {
          if (field === key || !dirty.current.has(field)) delete errors.current[field];
        }
        setStates(s => Object.fromEntries(Object.entries(s).map(([field, state]) => [field, state.error && !errors.current[field] ? {} : state])));
        if (edits.current[key] === request.edit) {
          dirty.current.delete(key);
          setStates(s => ({ ...s, [key]: { status: "Saved" } }));
        }
      } catch (e) {
        const issues = e instanceof PluginSettingsError ? e.settingsIssues : [];
        const messages: Record<string, string> = {};
        for (const issue of issues) {
          const field = issue.path.split("/")[1]?.replaceAll("~1", "/").replaceAll("~0", "~");
          const target = field && Object.hasOwn(plugin.settingsSchema?.properties ?? {}, field) ? field : key;
          messages[target] ??= i18n.t(settingsErrorMessage(issue.keyword));
        }
        if (!Object.keys(messages).length) messages[key] = i18n.t(settingsErrorMessage("unknown"));
        Object.assign(errors.current, messages);
        if (edits.current[key] === request.edit) setStates(s => {
          const next = { ...s, [key]: {} };
          for (const [field, error] of Object.entries(messages)) next[field] = { error };
          return next;
        });
      } finally {
        if (pendingSaves.current.get(key) === request) pendingSaves.current.delete(key);
      }
    });
  };
  const ready = async () => { let pending; do { pending = queue.current; await pending; } while (pending !== queue.current); return Object.keys(errors.current).length ? false : JSON.stringify(saved.current); };
  return <>
    {Object.entries(plugin.settingsSchema?.properties ?? {}).map(([key, field]) => {
      const id = `${prefix}-${key}`, state = states[key];
      const common = { id, "aria-invalid": !!state?.error, "aria-describedby": state?.error ? `${id}-error` : state?.status ? `${id}-status` : undefined };
      const feedback = state?.status ? <span id={`${id}-status`} role="status">{i18n.t(state.status)}</span> : undefined;
      return <div key={key}>
        <FieldError inline id={`${id}-error`}>{state?.error ? i18n.t("Save failed") + ": " + state.error : null}</FieldError>
        {field.type === "boolean" ? <SettingsSwitch label={<SettingLabel title={field.title ?? key} description={field.description} />} description={feedback} disabled={busy} checked={draft[key] === true}
          invalid={!!state?.error} describedBy={state?.error ? `${id}-error` : undefined} onChange={value => { dirty.current.add(key); edits.current[key] = (edits.current[key] ?? 0) + 1; setDraft(d => ({ ...d, [key]: value })); save(key, value); }} /> :
          ["string", "number", "integer"].includes(field.type ?? "") ? <Row label={<label htmlFor={id}><SettingLabel title={field.title ?? key} description={field.description} /></label>} description={feedback}>
            <Input {...common} disabled={busy} type={field.type === "string" ? "text" : "number"} value={String(draft[key] ?? "")} onChange={event => { const value = event.target.value; dirty.current.add(key); edits.current[key] = (edits.current[key] ?? 0) + 1; setDraft(d => ({ ...d, [key]: value })); setStates(s => ({ ...s, [key]: {} })); }} onBlur={event => {
              if (!dirty.current.has(key)) return;
              const value = event.target.value;
              save(key, field.type === "string" ? value : value === "" ? undefined : Number(value));
            }} /></Row> : null}
      </div>;
    })}
    <PluginSecrets plugin={plugin} busy={busy} change={change} />
    <PluginHealthCheck plugin={plugin} busy={busy} ready={ready} />
  </>;
}

function PluginSecrets({ plugin, busy, change }: { plugin?: Plugin; busy: boolean; change: (action: string, args: Record<string, unknown>) => Promise<unknown> }) {
  const client = useHostClient();
  const prefix = useId();
  const [values, setValues] = useState<Record<string, string>>({}), [problems, setProblems] = useState<Record<string, string>>({}), [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<{ id: string; title: string }>(), [deletePending, setDeletePending] = useState(false), [deleteProblem, setDeleteProblem] = useState("");
  const deleteButton = useRef<HTMLButtonElement | null>(null);
  if (!plugin?.secrets?.declarations.length) return null;
  const supported = plugin.secrets.supported;
  return <section className="settings-section settings-section--stacked" aria-label={i18n.t("Plugin secrets")}>
    {!supported ? <Status variant="plain" tone="warning" label={i18n.t("Plugin secrets require a Windows Host")} /> : null}
    {plugin.secrets.declarations.map(secret => {
      const id = `${prefix}-${secret.id}`, problem = problems[secret.id];
      return <form key={secret.id} className="plugin-secret-form" onSubmit={async event => {
        event.preventDefault(); setSaving(true); setProblems(p => ({ ...p, [secret.id]: "" })); const value = values[secret.id]; setValues(v => ({ ...v, [secret.id]: "" }));
        try {
          const response = await client.request("/api/plugins/secrets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: plugin.id, name: secret.id, value }) });
          if (!response.ok) { const result = await response.json(); throw new Error(result.error ?? i18n.t("Unable to store plugin secret")); }
        } catch (error) { setProblems(p => ({ ...p, [secret.id]: error instanceof Error ? error.message : i18n.t("Unable to store plugin secret") })); } finally { window.dispatchEvent(new Event("plugins-changed")); setSaving(false); }
      }}>
        <Row label={<label htmlFor={id}><SettingLabel title={secret.title} description={secret.description} /></label>} description={<>
          <span id={`${id}-status`} role="status"><Status variant="plain" tone={secret.error ? "error" : secret.configured ? "ok" : "neutral"} label={i18n.t(secret.error ? "Unavailable or damaged" : secret.configured ? "Configured" : "Not configured")} /></span>{secret.error ? <PluginDetail>{i18n.t("Unable to read this secret. Delete or replace it.")}</PluginDetail> : null}
          <FieldError inline id={`${id}-error`}>{problem}</FieldError>
        </>}><Input id={id} type="password" aria-invalid={!!problem} aria-describedby={problem ? `${id}-status ${id}-error` : `${id}-status`} autoComplete="new-password" disabled={!supported || busy || saving} value={values[secret.id] ?? ""} onChange={e => setValues(v => ({ ...v, [secret.id]: e.target.value }))} /></Row>
        <div className="settings-actions"><Button type="submit" size="sm" variant="outline" disabled={!supported || busy || saving || !values[secret.id]}>{i18n.t("Save secret")}</Button>
        <Button type="button" size="sm" variant="destructive" disabled={!supported || busy || saving || !secret.configured && !secret.error} onClick={event => { deleteButton.current = event.currentTarget; setDeleteProblem(""); setDeleting({ id: secret.id, title: secret.title }); }}>{i18n.t("Delete secret")}</Button></div>
      </form>;
    })}
    {deleting ? <DangerConfirmation
      title={i18n.t("Delete {{name}}?", { name: deleting.title })}
      description={i18n.t("The saved secret will be deleted from this Host. Enter it again to use it.")}
      action={i18n.t("Delete")} pending={deletePending} error={deleteProblem} returnFocus={deleteButton}
      onClose={() => setDeleting(undefined)} onConfirm={async () => {
        setDeletePending(true); setDeleteProblem("");
        try { await change("secret-delete", { id: plugin.id, name: deleting.id }); setDeleting(undefined); }
        catch (e) { setDeleteProblem(e instanceof Error ? e.message : String(e)); }
        finally { setDeletePending(false); }
      }} /> : null}
  </section>;
}

function SettingLabel({ title, description }: { title: string; description?: string }) {
  return description ? <Tooltip><TooltipTrigger render={<span tabIndex={0} />}>{title}</TooltipTrigger><TooltipContent>{description}</TooltipContent></Tooltip> : <>{title}</>;
}
function PluginHealthCheck({ plugin, busy, ready }: { plugin?: Plugin; busy: boolean; ready: () => Promise<string | false> }) {
  const client = useHostClient();
  /** The running check, or the last finished one with its result. */
  const [check, setCheck] = useState<{ controller: AbortController; settings: string; result?: HealthCheckResult }>();
  const waiting = useRef(false);
  const generation = useRef(0);
  const digest = plugin?.digest, healthCheck = plugin?.healthCheck, settings = JSON.stringify(plugin?.settings), runnable = !!plugin?.enabled && plugin.running;
  const [seen, setSeen] = useState({ digest, healthCheck, settings, runnable });
  if (seen.digest !== digest || seen.healthCheck !== healthCheck || seen.settings !== settings || seen.runnable !== runnable) {
    setSeen({ digest, healthCheck, settings, runnable });
    // A check ends with its plugin build and the settings it used; a stopped plugin ends only a running check.
    const outdated = seen.digest !== digest || seen.healthCheck !== healthCheck || seen.settings !== settings && check?.settings !== settings;
    if (outdated || seen.runnable && !runnable && !check?.result) setCheck(undefined);
  }
  const running = check?.result ? undefined : check?.controller;
  useEffect(() => () => running?.abort(), [running]);
  // A click that still waits for its settings to be saved belongs to this build and dialog too.
  useEffect(() => () => { ++generation.current; }, [digest, healthCheck]);
  if (!plugin?.healthCheck) return null;
  const disabled = !plugin.enabled || !plugin.running;
  const reason = i18n.t(!plugin.enabled ? "Plugin disabled" : "Plugin unavailable");
  return <section className="settings-section settings-section--stacked" aria-label={i18n.t("Check connection")}>
    <div className="settings-actions"><Tooltip><TooltipTrigger render={<span tabIndex={disabled ? 0 : undefined} />}><Button size="sm" variant="outline" disabled={disabled || busy || !!running} onClick={async () => {
      if (waiting.current) return;
      waiting.current = true;
      const epoch = generation.current;
      const savedSettings = await ready();
      if (savedSettings === false || epoch !== generation.current) { waiting.current = false; return; }
      waiting.current = false;
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 15000);
      // A check replaced or ended meanwhile keeps no late result.
      const finish = (result: HealthCheckResult) => setCheck(current => current?.controller === controller ? { ...current, result } : current);
      setCheck({ controller, settings: savedSettings });
      try {
        const response = await client.request("/api/plugins", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "invoke", operation: `${plugin.id}.${plugin.healthCheck}`, input: {} }), signal: controller.signal });
        const value = await response.json();
        if (!response.ok || value.receipt?.outcome !== "success") throw new Error();
        finish(healthCheckResultSchema.parse(value.result));
      } catch { finish({ ok: false, message: i18n.t("Connection check failed. Check settings and try again.") }); }
      finally {
        clearTimeout(timer);
        if (!controller.signal.aborted || timedOut) window.dispatchEvent(new Event("plugins-changed"));
      }
    }}>{i18n.t(running ? "Checking…" : "Check connection")}</Button></TooltipTrigger><TooltipContent>{disabled ? reason : i18n.t("Uses saved settings")}</TooltipContent></Tooltip></div>
    {check?.result ? <><PluginState tone={check.result.ok ? "ok" : "error"} label={i18n.t(check.result.ok ? "Connected" : "Error")} /><p className="settings-description" role="status">{check.result.message}</p></> : null}
  </section>;
}

function settingsErrorMessage(keyword: string) {
  switch (keyword) {
    case "required": return "Enter a value.";
    case "minLength": return "This value is too short. Enter a longer value.";
    case "maxLength": return "This value is too long. Enter a shorter value.";
    case "format": case "pattern": return "Check the format of this value.";
    case "minimum": case "exclusiveMinimum": return "This number is too small. Enter a larger number.";
    case "maximum": case "exclusiveMaximum": return "This number is too large. Enter a smaller number.";
    case "type": return "Enter a value of the expected type.";
    case "enum": case "const": return "Choose an allowed value.";
    default: return "Could not save settings. Check the values and try again.";
  }
}

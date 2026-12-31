import { PanelScroll } from "./components/ui/scrollbar.tsx";
import { createPortal } from "react-dom";
import { useNotifications } from "./components/ui/notification-center.tsx";
import { GITHUB_LOGIN_HINT, GITHUB_RATE_LIMIT, GITHUB_RETRY_AFTER, GITHUB_RETRY_LATER } from "../shared/github-source-error.ts";
import type { PluginApplyProgress } from "../shared/plugin-apply-progress.ts";
import { Popover, PopoverContent } from "./components/ui/popover.tsx";
import { CopyButton } from "./components/CopyButton.tsx";
import { PluginHeading } from "./PluginHeading.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./components/ui/dropdown-menu.tsx";
import { PluginApplySteps as ApplySteps } from "./PluginApplySteps.tsx";
import { PluginCleanup, type CleanupNotice } from "./PluginCleanup.tsx";
import { PluginSources } from "./PluginSources.tsx";
import { compatibilityHint, pluginSourceError, sourceError, usePluginSources, useSidebarCatalogs, type Entry, type Source } from "./plugin-source-registry.ts";
import { hostConnection } from "./host-client.ts";
import { ScreenFrame } from "./components/ui/task-header.tsx";
import { ScreenLayout } from "./components/ui/screen-parts.tsx";
import { Row } from "./components/ui/row.tsx";
import { Status } from "./components/ui/status.tsx";
import { DangerConfirmation } from "./components/ui/danger-confirmation.tsx";
import { PluginSettingsError } from "../shared/plugin-settings-error.ts";
import { PluginArtifactChangedError } from "../shared/plugin-artifact-error.ts";
import type { DesktopBridge } from "../shared/desktop-bridge.ts";
import { PLUGIN_MANIFEST_MISSING, PLUGIN_SOURCE_READD_REQUIRED, PLUGIN_SOURCE_UNAVAILABLE } from "../shared/plugin-registration-error.ts";
import { PluginBrowser, sourceTitle, type Group, type Item } from "./PluginBrowser.tsx";
import { PluginGuide, PluginIntroduction, PluginOverview, usePluginAbout, type PluginDestination, type PluginNavigation } from "./PluginAbout.tsx";
import { FolderDialog } from "./shell/FolderDialog.tsx";
import { i18n } from "./i18n.ts";
import { FieldError } from "./ui/primitives.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "./components/ui/tooltip.tsx";
import { useEffect, useLayoutEffect, useId, useRef, useState, type RefObject } from "react";
import { PLUGIN_REGISTRATION_CHANGED, healthCheckResultSchema, parseGitHubSource, type GitHubTrack, type HealthCheckResult } from "@litzio/plugin-sdk";
import { ChoiceGroup } from "./components/ui/choice-group.tsx";
import { ArrowUp, Download, Ellipsis, Info, Power, Trash2, RefreshCw } from "lucide-react";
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

type Offer = { entry: Entry; source: Source };
type Confirmation = { item: Item; offer?: Offer };

function needsConnection(plugin: Plugin) {
  const secrets = plugin.secrets?.declarations ?? [];
  return secrets.some(secret => secret.required && !secret.configured) ||
    !!(plugin.enabled && plugin.healthCheck && (secrets.some(secret => !secret.configured) ||
      Object.keys(plugin.settingsSchema?.properties ?? {}).some(key => plugin.settings?.[key] == null || plugin.settings[key] === "")));
}

export function PluginSettings({ desktop, navigation, focus, detail, sources, shown, viewing, sourcesVisible, request, manage, select, close }: {
  navigation: PluginNavigation; desktop?: DesktopBridge;
  focus(id: "plugins" | "plugin-sources"): void; detail: HTMLDivElement | null; sources: HTMLDivElement | null;
  shown: boolean; viewing: boolean; sourcesVisible: boolean; request?: { official: boolean };
  manage(): void; select(target: PluginDestination, follow?: boolean): void; close(): void;
}) {
  const [problem, setProblem] = useState<{ id: string; message: string }>();
  const [choosing, setChoosing] = useState(false), [pending, setBusy] = useState(false), [trust, setTrust] = useState<Plugin>();
  const [checking, setChecking] = useState<string | true>(), [fromGitHub, setFromGitHub] = useState(false);
  const [batch, setBatch] = useState<{ index: number; count: number }>();
  const [attempt, setAttempt] = useState<{ id: string; action: "install" | "update"; requestId?: string }>();
  const [confirm, ask] = useState<Confirmation>();
  const [fresh, setFresh] = useState<string>();
  const [query, filter] = useState("");
  const [removed, setRemoved] = useState<string>();
  const { destination } = navigation;
  const active = shown || !!destination || !!sources || pending || !!batch;
  const [notices, setNotices] = useState<CleanupNotice[]>([]);
  const { plugins, loaded, error, change, applyProgress, listRead } = usePlugins(active, active);
  const currentNotices = notices.filter(notice => notice.kind === "bundles" || !plugins.some(plugin => plugin.id === notice.plugin));
  if (currentNotices.length !== notices.length) setNotices(currentNotices);
  const [addingFromGitHub, setAddingFromGitHub] = useState(false);
  const [listProblem, setListProblem] = useState("");
  const [openingFolder, setOpeningFolder] = useState(false);
  const [folderProblem, setFolderProblem] = useState(false);
  const [rowProblems, setRowProblems] = useState(new Map<string, { action: RowAction; message: string }>());
  const [reinstalling, setReinstalling] = useState<string>();
  const host = hostConnection.get();
  const sdk = host.state === "connected" ? host.capabilities?.pluginSdkVersion : undefined;
  const registry = usePluginSources(active);
  const { catalogs, reload } = useSidebarCatalogs(registry, shown || !!destination || !!attempt);
  const official = registry.sources?.find(source => source.official);
  const pane = useRef<HTMLElement>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const client = useHostClient();
  const sourceFor = (plugin: Plugin) => {
    const id = plugin.source?.kind === "catalog" ? plugin.source.sourceId : undefined;
    return registry.sources?.find(source => source.sourceId === id);
  };
  const wasSourceRemoved = (plugin: Plugin) => plugin.source?.kind === "catalog" && !!registry.sources && !sourceFor(plugin);
  const activeApply = applyProgress.find(progress => progress.finishedAt === undefined);
  const busy = pending || addingFromGitHub || !!activeApply || !!batch || !!attempt;
  const registerApply = applyProgress.find(progress => progress.action === "register");
  const dialogError = useId();
  const offerFor = (id: string, source?: Source): Offer | undefined => {
    const entry = source && catalogs.get(source.sourceId)?.entries?.find(entry => entry.id === id);
    if (source && entry) return { entry, source };
  };
  const upgrade = (plugin: Plugin) => {
    const offer = offerFor(plugin.id, sourceFor(plugin));
    return offer?.entry.compatible && plugin.catalogSha256 && offer.entry.sha256 !== plugin.catalogSha256 ? offer : undefined;
  };
  const canUpdate = (plugin: Plugin) => (plugin.update?.available || !!upgrade(plugin)) && !wasSourceRemoved(plugin) && (plugin.source?.kind !== "catalog" || !plugin.update?.error);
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
  const setRowProblem = (plugin: Plugin, problem?: { action: RowAction; message: string }) => setRowProblems(previous => {
    const key = plugin.registrationId ?? plugin.id;
    const next = new Map(previous);
    if (problem) next.set(key, problem);
    else next.delete(key);
    return next;
  });
  const runRow = async (plugin: Plugin, action: RowAction, confirmTrust = false) => {
    const report = (message: string) => setRowProblem(plugin, message ? { action, message } : undefined);
    const enabling = action === "enable" || action === "restart";
    if (!enabling) setBusy(true);
    if (action === "update") setAttempt({ id: plugin.id, action: "update" });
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
      if (action === "update") setAttempt(undefined);
      if (!enabling) setBusy(false);
    }
  };
  const menu = <>
      <Button size="icon-sm" variant="ghost" aria-label={i18n.t("Check for updates")} title={i18n.t("Check all plugins for updates")}
        disabled={busy} onClick={async () => { setChecking(true); await run("check-updates", {}); reload(); setChecking(undefined); }}>
        <RefreshCw className={checking === true ? "motion-safe:animate-spin" : undefined} />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button ref={addButton} size="icon-sm" variant="ghost" aria-label={i18n.t("More")} />}>
          <Ellipsis />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onClick={manage}>{i18n.t("Manage sources")}</DropdownMenuItem>
          <DropdownMenuItem disabled={busy} onClick={() => { setListProblem(""); setChoosing(true); }}>{i18n.t("Add from local folder…")}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => { setListProblem(""); setFromGitHub(true); }}>{i18n.t("Add from GitHub…")}</DropdownMenuItem>
          {desktop?.openPluginFolder && <Tooltip>
            <TooltipTrigger render={<DropdownMenuItem disabled={openingFolder} onClick={async () => {
              setOpeningFolder(true);
              setFolderProblem(false);
              try { await desktop.openPluginFolder!(); }
              catch { setFolderProblem(true); }
              finally { setOpeningFolder(false); }
            }} />}>{i18n.t("Open plugin folder")}</TooltipTrigger>
            <TooltipContent>{i18n.t("Opens the folder for plugin sources. Plugin folders stay here after removal from the list.")}</TooltipContent>
          </Tooltip>}
        </DropdownMenuContent>
      </DropdownMenu>
  </>;
  const dialogs = <>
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
  const installed: Item[] = plugins.map(plugin => {
    const offer = upgrade(plugin);
    return { id: plugin.id, name: plugin.name ?? plugin.id, description: plugin.description, extensions: plugin.extensions,
      installed: plugin, source: sourceFor(plugin), entry: offer?.entry,
      target: offer ? { id: plugin.id, source: offer.source.sourceId, sha256: offer.entry.sha256 }
        : !plugin.artifactChanged && plugin.installationId ? { id: plugin.id, installationId: plugin.installationId } : undefined };
  });
  const groups: Group[] = [{ id: "installed", name: i18n.t("Installed"), items: installed, loading: !loaded }];
  for (const source of [...registry.sources ?? []].sort((a, b) => Number(!!b.official) - Number(!!a.official))) {
    const sourceId = source.sourceId, catalog = catalogs.get(sourceId);
    groups.push({ id: sourceId, name: sourceTitle(source), loading: !catalog || !loaded,
      problem: catalog?.problem, retry: reload,
      items: (catalog?.entries ?? []).filter(entry => !plugins.some(p => p.id === entry.id)).map(entry => ({
        ...entry, entry, source, sourceId, target: { id: entry.id, source: sourceId, sha256: entry.sha256 },
      })) });
  }
  if (registry.error) groups.push({ id: "sources", name: i18n.t("Plugin sources"), items: [], problem: registry.error, retry: () => void registry.refresh() });
  const items = groups.flatMap(group => group.items);
  const current = destination && (installed.find(item => item.id === destination.id) ??
    items.find(item => item.id === destination.id && item.sourceId === destination.sourceId) ??
    items.find(item => item.id === destination.id));
  const plugin = current?.installed;
  const term = query.trim().toLowerCase().replace(/^\./, "");
  const { key, about, feedback, keywords } = usePluginAbout((term && shown ? items : current ? [current] : []).flatMap(item => item.target ?? []), current?.target);
  const results = groups.map(group => ({ ...group, items: group.items.filter(item => !term ||
    [item.name, item.description, ...item.extensions ?? [], ...keywords(item.target)].some(text => text?.toLowerCase().includes(term)))
    .sort((a, b) => a.name.localeCompare(b.name, i18n.language)) }))
    .filter(group => !term || group.loading || group.problem || group.items.length);
  const previous = useRef<Plugin | undefined>(undefined);
  useLayoutEffect(() => {
    if (!destination || !loaded || error) { if (!destination) previous.current = undefined; return; }
    if (previous.current?.id === destination.id && !plugin && removed !== destination.id) {
      missing();
      if (!current) close();
    }
    previous.current = plugin;
    if (current && (current.sourceId !== destination.sourceId || current.name !== destination.name)) {
      select({ id: current.id, name: current.name, sourceId: current.sourceId }, true);
    } else if (!current && removed === destination.id && registry.sources && !groups.some(group => group.loading && !group.problem)) {
      close();
    }
  }, [destination, loaded, error, plugin, current, removed]);
  useLayoutEffect(() => {
    pane.current?.scrollTo(0, 0);
    if (fresh !== destination?.id) setFresh(undefined);
    if (removed !== destination?.id || plugin) setRemoved(undefined);
    setProblem(undefined);
  }, [destination?.id, destination?.sourceId]);
  const open = (item: Item, follow = false) => {
    if (item.id !== destination?.id) setListProblem("");
    select({ id: item.id, name: item.name, sourceId: item.sourceId }, follow);
  };
  const officialOffer = plugin && offerFor(plugin.id, official);
  const replace = officialOffer?.entry.compatible && !current?.source?.official && plugin?.catalogSha256 !== officialOffer.entry.sha256 ? officialOffer : undefined;
  const offer = current?.entry && current.source && !plugin ? { entry: current.entry, source: current.source } : replace;
  const confirming = confirm && current && confirm.item.id === current.id &&
    confirm.item.installed?.registrationId === plugin?.registrationId && confirm.item.installed?.installationId === plugin?.installationId &&
    (!confirm.offer || (offer?.source.sourceId === confirm.offer.source.sourceId && offer.entry.sha256 === confirm.offer.entry.sha256));
  const liveConfirmation = useRef<Confirmation | undefined>(undefined);
  useLayoutEffect(() => {
    liveConfirmation.current = viewing && confirming ? confirm : undefined;
    if (confirm && (!confirming || !viewing)) ask(undefined);
  }, [confirm, confirming, viewing]);
  const submit = async (confirmation: Confirmation) => {
    const { item, offer } = confirmation;
    if (busy || !confirming) return;
    const { id } = item;
    setProblem(undefined); setBusy(true);
    try {
      // The existing Host removes by ID. Recheck the exact registration the user saw.
      if (item.installed) {
        const response = await client.request("/api/plugins");
        const latest = response.ok && (await response.json()).plugins?.find((p: Plugin) => p.id === id);
        if (!latest || latest.registrationId !== item.installed.registrationId || latest.installationId !== item.installed.installationId)
          throw new Error(i18n.t(PLUGIN_REGISTRATION_CHANGED));
      }
      if (liveConfirmation.current !== confirmation) return;
      ask(undefined);
      if (offer) {
        const requestId = newPluginObservationId();
        setAttempt({ action: "install", id, requestId });
        await change("install", { id, source: offer.source.sourceId, sha256: offer.entry.sha256, ...(item.installed ? { replace: true } : {}) }, requestId);
        if (item.installed) setRowProblem(item.installed);
        setFresh(id);
      } else {
        setRemoved(id);
        const { retainedStorageFile, retainedDataDirectory } = await change("unregister", { id });
        const name = item.name;
        if (retainedStorageFile || retainedDataDirectory) setNotices(previous => [
          ...previous.filter(notice => notice.kind === "bundles" || notice.plugin !== id),
          ...(retainedStorageFile ? [{ kind: "storage" as const, plugin: id, name, path: retainedStorageFile }] : []),
          ...(retainedDataDirectory ? [{ kind: "data" as const, plugin: id, name, path: retainedDataDirectory }] : []),
        ]);
        setFresh(undefined);
      }
    } catch (error) {
      setRemoved(undefined);
      const message = error instanceof PluginSourceError ? sourceError(error) : String(error);
      if ((!offer || item.installed) && previous.current?.id !== id) setListProblem(`${item.name} — ${message}`);
      else setProblem({ id, message });
    } finally { setAttempt(undefined); setBusy(false); }
  };
  const check = async (target: Plugin) => {
    setChecking(target.id);
    await run("check-updates", { id: target.id });
    reload(); setChecking(undefined);
  };
  const updateTitle = (target: Plugin) => {
    const version = upgrade(target)?.entry.version ?? target.update?.sourceVersion;
    return version && version !== target.version ? i18n.t("Update to {{version}}", { version }) : i18n.t("Update");
  };
  const stage = (item: Item) => {
    const local = attempt?.id === item.id ? attempt : undefined;
    // The Host returns newest first. A successful retry supersedes earlier failures.
    const latest = applyProgress.find(p => p.target === item.id && (!local?.requestId || p.requestId === local.requestId) &&
      (item.installed ? p.action === "update" || p.action === "reload" || p.action === "install" : p.action === "install" && p.sourceId === item.sourceId));
    // A completed install can predate the current copy, e.g. a later folder registration.
    if (item.installed && latest?.action === "install" && latest.finishedAt !== undefined) return undefined;
    return latest && (latest.finishedAt === undefined || latest.error) ? latest : undefined;
  };
  const status = (item: Item) => {
    const p = item.installed, progress = stage(item);
    const action = attempt?.id === item.id ? attempt.action : progress && !progress.finishedAt ? progress.action : undefined;
    if (action) return <PluginState tone="progress" label={i18n.t(action === "install" ? "Installing" : "Updating")} />;
    if (p?.activation) return <PluginState tone={p.activation === "slow" ? "error" : "progress"} label={i18n.t(p.activation === "slow" ? "Not responding" : "Loading")} />;
    if (progress?.error || (p && (p.activationFailure || p.error || p.artifactChanged || rowProblems.has(p.registrationId ?? p.id))))
      return <PluginState tone="error" label={i18n.t("Plugin error")} />;
    if (!p) return !item.entry?.compatible ? <PluginState tone="error" label={i18n.t("Unavailable on this PC")} /> : null;
    if (p.enabled && !p.running) return <PluginState tone="error" label={i18n.t("Plugin unavailable")} />;
    if (needsConnection(p)) return <PluginState tone="warning" label={i18n.t("Connection details needed")} />;
    const update = canUpdate(p);
    if (!update && p.enabled) return null;
    return <span role="status"><Status variant="plain" tone="neutral" hideIndicator label={<>
      {update && <span className="plugin-new-version">{i18n.t("New version")}</span>}
      {update && !p.enabled && " · "}{!p.enabled && i18n.t("Off")}
    </>} /></span>;
  };
  const upToDate = checking !== true && plugins.length > 0 && plugins.every(p => !wasSourceRemoved(p) && p.update && !p.update.available && !p.update.error);
  const batchLabel = batch && i18n.t("Updating {{index}} of {{count}}", batch);
  const browser = <PluginBrowser groups={results} current={current} request={request} official={official?.sourceId}
    viewing={viewing} query={query} filter={filter} open={open} menu={menu} status={status}
    actions={item => {
      const target = item.installed;
      if (!target) return [{ id: "install", icon: <Download />, label: i18n.t("Install"), disabled: busy || !item.entry?.compatible,
        run: () => { open(item); ask({ item, offer: { entry: item.entry!, source: item.source! } }); } }];
      const on = target.enabled || !!target.activation;
      return [
        { id: "toggle", icon: <Power />, label: i18n.t(on ? "Turn off" : "Turn on"), disabled: busy, run: () => on ? void runRow(target, "disable") : enable(target) },
        { id: "update", icon: <ArrowUp />, label: updateTitle(target), visible: !!canUpdate(target), disabled: busy, run: () => void runRow(target, "update") },
        { id: "check", icon: <RefreshCw />, label: i18n.t("Check this plugin for updates"), disabled: busy || wasSourceRemoved(target), run: () => void check(target) },
        { id: "remove", icon: <Trash2 />, label: i18n.t("Remove…"), group: "remove", danger: true, disabled: busy, run: () => { open(item); ask({ item }); } },
      ];
    }}
    batch={batch ? <Tooltip>
      <TooltipTrigger render={<span tabIndex={0} role="status" className="plugin-batch" aria-label={batchLabel} />}>
        <Status variant="plain" tone="progress" label={<>
          <span className="plugin-batch-full">{batchLabel}</span>
          <span className="plugin-batch-short">{i18n.t("{{index}} of {{count}}", batch)}</span>
        </>} />
      </TooltipTrigger>
      <TooltipContent>{batchLabel}</TooltipContent>
    </Tooltip> :
      updates.length ? <Button size="sm" variant="ghost" disabled={busy} onClick={async () => {
        try {
          for (const [index, target] of updates.entries()) {
            setBatch({ index: index + 1, count: updates.length });
            await runRow(target, "update");
          }
        } finally { setBatch(undefined); }
      }}>{i18n.t("Update all ({{count}})", { count: updates.length })}</Button> :
        upToDate ? <span className="plugin-batch" role="status"><Status variant="plain" tone="ok" label={i18n.t("Up to date")} /></span> : null}
    progress={!fromGitHub && registerApply && (registerApply.finishedAt === undefined || registerApply.error) ?
      <div className="plugin-register-progress"><span className="type-helper">{registerApply.target.replace(/^https:\/\/github\.com\//i, "")}</span><PluginApplySteps progress={registerApply} /></div> : null} />;
  const sourceManager = <PanelScroll viewport={<section onFocusCapture={() => focus("plugin-sources")} onPointerDownCapture={() => focus("plugin-sources")} className="task-surface plugin-manager" />}>
    <ScreenFrame title={i18n.t("Plugin sources")}>
      <ScreenLayout fillHeight>
        <PanelScroll viewport={<div className="plugin-other-sources" />}>
          {official && <div className="plugin-source-location type-helper">
            <span className="plugin-source-address">{sourceTitle(official)} · {official.path}</span>
            <CopyButton text={official.path} label={i18n.t("Copy source address")} iconOnly />
          </div>}
          <PluginSources registry={registry} plugins={plugins} applyProgress={applyProgress} busy={busy} active={sourcesVisible}
            change={async (...args) => {
              setBusy(true);
              try {
                const result = await change(...args);
                const source = registry.sources?.find(item => item.sourceId === (args[1].to ?? args[1].source));
                if (source && result.unreferencedBundles) {
                  const notice: CleanupNotice = { kind: "bundles", source, count: result.unreferencedBundles,
                    files: result.unreferencedFiles, key: newPluginObservationId() };
                  setNotices(previous => [...previous, notice]);
                }
                return result;
              } finally { setBusy(false); reload(); }
            }} />
        </PanelScroll>
      </ScreenLayout>
    </ScreenFrame>
  </PanelScroll>;
  const screen = plugin?.enabled && plugin.running && navigation.screens.find(s => s.plugin === plugin.id && s.primary);
  const version = plugin ? plugin.version : current?.entry?.version;
  const progress = current && stage(current);
  const applying = current && attempt?.id === current.id;
  const locked = busy || !!confirming;
  const failure = plugin && rowProblems.get(plugin.registrationId ?? plugin.id);
  const diagnostics = (plugin: Plugin) => {
    const rowFailure = rowProblems.get(plugin.registrationId ?? plugin.id);
    const rowProblem = progress && rowFailure?.action !== "reload" ? undefined : rowFailure;
    const hasError = !!(rowProblem || plugin.error || plugin.activationFailure);
    const reinstallHint = plugin.artifactChanged ? i18n.t(ARTIFACT_CHANGED_HINT) : undefined;
    const kind = plugin.activationFailure;
    const processHint = !reinstallHint && kind === "processExit" ? i18n.t(ACTIVATION_HINTS[kind]) : undefined;
    const genericActivationHint = kind === "other" && (plugin.activationFailedAtStartup || !plugin.error) ? i18n.t(ACTIVATION_HINTS.other) : undefined;
    const rowDetail = rowProblem && !((rowProblem.action === "enable" || rowProblem.action === "restart") && processHint) ? githubErrorText(rowProblem.message) : undefined;
    const explanation = rowDetail ? [rowDetail.text, rowDetail.hint].filter(Boolean).join(" ") : reinstallHint ?? processHint ?? genericActivationHint ??
      (plugin.error === PLUGIN_SOURCE_READD_REQUIRED ? i18n.t(PLUGIN_SOURCE_READD_REQUIRED) : plugin.error);
    return <>
      {plugin.activation === "slow" ? <PluginState tone="warning" label={i18n.t("Not responding")}
        detail={i18n.t("The plugin is taking longer than expected. You can wait or restart it.")} />
        : !plugin.activation && (hasError || plugin.enabled && !plugin.running) ? <PluginState tone={hasError ? "error" : "warning"} label={i18n.t(hasError ? "Plugin error" : "Plugin unavailable")} detail={explanation} /> : null}
      {plugin.artifactChanged && <Button size="sm" variant="outline" disabled={locked} onClick={() => void runRow(plugin, "reload")}>{i18n.t(reinstalling === plugin.id ? "Reinstalling…" : "Reinstall")}</Button>}
      {plugin.activation === "slow" && <Button size="sm" variant="outline" disabled={locked} onClick={() => void runRow(plugin, "restart")}>{i18n.t("Restart")}</Button>}
      {wasSourceRemoved(plugin) && <PluginSourceRemoved />}
      {plugin.source?.kind === "local" && plugin.hasRepository && <p className="type-helper">{i18n.t("Updates come from the original folder. To follow GitHub, add the plugin from GitHub.")}</p>}
    </>;
  };
  const content = <PanelScroll viewport={<article ref={pane} onFocusCapture={() => focus("plugins")} onPointerDownCapture={() => focus("plugins")} className="task-surface plugin-pane type-body" aria-label={current?.name} />}>
    {current && <header className="plugin-header">
      <div className="plugin-title">
        <h1 className="type-screen-title"><PluginHeading client={client} plugin={current.id} name={current.name}
          icon={plugin?.iconName ?? current.entry?.icon} digest={plugin?.iconDigest} /></h1>
        <span className="type-helper" title={current.source?.path}>
          {!plugin?.artifactChanged && (version ? i18n.t("Version {{version}}", { version }) : i18n.t("No version"))}
          {current.source ? (plugin?.artifactChanged ? "" : " · ") + sourceTitle(current.source) : plugin?.source ? (plugin.artifactChanged ? "" : " · ") + sourceLabel(plugin) : null}
        </span>
        {plugin && needsConnection(plugin) && <PluginState tone="warning" label={i18n.t("Connection details needed")} />}
      </div>
      <p>{about?.intro?.summary ?? current.description}</p>
      <div className="plugin-actions" aria-describedby={problem?.id === current.id ? dialogError : undefined}>
        {progress && !progress.error ? <PluginApplySteps progress={progress} /> : applying ?
          <Status variant="plain" tone="progress" label={i18n.t(attempt.action === "install" ? "Installing" : "Updating")} /> :
          plugin ? canUpdate(plugin) && <Button size="sm" variant={screen ? "outline" : "default"} disabled={locked}
            aria-description={failure?.action === "update" ? failure.message : undefined} onClick={() => void runRow(plugin, "update")}>{updateTitle(plugin)}</Button> :
            offer?.entry.compatible && <Button ref={anchor} size="sm" aria-expanded={!!confirming} disabled={locked}
              aria-label={i18n.t("Install {{name}}", { name: current.name })} onClick={() => ask({ item: current, offer })}>{i18n.t("Install")}</Button>}
        {plugin?.activation === "loading" && <PluginState tone="progress" label={i18n.t("Loading")} detail={i18n.t("Plugin features become available when loading finishes.")} />}
        {screen && <Button size="sm" disabled={locked} onClick={() => navigation.open(screen)}>{i18n.t("Open")}</Button>}
        {plugin && <>
          <label className="plugin-toggle type-helper"><Switch aria-label={i18n.t("Enable {{name}}", { name: current.name })} disabled={locked}
            checked={plugin.enabled || !!plugin.activation} onCheckedChange={checked => checked ? enable(plugin) : void runRow(plugin, "disable")} />
            {i18n.t(plugin.enabled || plugin.activation ? "On" : "Off")}</label>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button ref={anchor} size="icon-sm" variant="ghost" disabled={locked} aria-label={i18n.t("More")} />}><Ellipsis /></DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem disabled={wasSourceRemoved(plugin)} onClick={() => void check(plugin)}>{i18n.t("Check this plugin for updates")}</DropdownMenuItem>
              {replace && <DropdownMenuItem onClick={() => ask({ item: current, offer: replace })}>{i18n.t("Get from official source…")}</DropdownMenuItem>}
              <DropdownMenuItem onClick={() => ask({ item: current })}>{i18n.t("Remove…")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {!wasSourceRemoved(plugin) && (checking === plugin.id ? <PluginState tone="progress" label={i18n.t("Checking…")} /> :
            !progress && !applying && (plugin.update?.error || !canUpdate(plugin)) ? <PluginUpdateState plugin={plugin} /> : null)}
        </>}
        <Popover open={!!confirming} onOpenChange={open => { if (!open && !busy) ask(undefined); }}>
          {confirming && confirm && <PopoverContent className="plugin-confirm" anchor={anchor} align="start" initialFocus={cancel} finalFocus={anchor}
            aria-label={i18n.t(confirm.offer ? "Confirm installation" : "Remove {{name}}?", { name: current.name })}>
            <h2 className="type-item-name">{i18n.t(confirm.offer ? plugin ? "Trust and get from this source?" : "Trust and install {{name}}?" : "Remove {{name}}?", { name: current.name })}</h2>
            {confirm.offer && plugin && <p>{i18n.t("This replaces {{name}} on this PC with the copy from this source. Settings and data are kept, and future updates come from this source.", { name: current.name })}</p>}
            <p>{i18n.t(confirm.offer ? "Plugins can read and write files or run other programs on this PC. Install only from sources you trust. Updates will not ask again."
              : plugin?.source?.kind === "local"
                ? "This deletes settings, secrets, saved values and the data folder. Your documents and the original plugin folder are kept."
                : "This deletes settings, secrets, saved values and the data folder. Your documents are kept.")}</p>
            <div className="settings-actions">
              <Button variant={confirm.offer ? "default" : "destructive"} size="sm" disabled={busy} onClick={() => void submit(confirm)}>
                {i18n.t(confirm.offer ? plugin ? "Get from this source" : "Trust and install" : "Remove")}</Button>
              <Button ref={cancel} variant="outline" size="sm" disabled={busy} onClick={() => ask(undefined)}>{i18n.t("Cancel")}</Button>
            </div>
          </PopoverContent>}
        </Popover>
      </div>
      {problem?.id === current.id && <FieldError passive side="top" id={dialogError}>{problem.message}</FieldError>}
      {progress?.error && <PluginApplySteps progress={progress} />}
      {plugin ? diagnostics(plugin) : current.entry && !current.entry.compatible && <p role="status">{compatibilityHint(current.entry)}</p>}
    </header>}
    <div className="plugin-body" data-intro={!!(about?.intro || about?.overview)}>
      {about?.overview && current ? <PluginOverview key={key} overview={about.overview} intro={about.intro} name={current.name} version={plugin && current.entry?.version} />
        : about?.intro && <PluginIntroduction key={key} intro={about.intro} version={plugin && current?.entry?.version} />}
      <div className="plugin-usage">
        {feedback}
        {current && <PluginGuide usage={about?.usage} installed={plugin} navigation={navigation} fresh={fresh === current.id} />}
        {plugins.map(p => {
          if (!p.healthCheck && !p.secrets?.declarations.length && !Object.keys(p.settingsSchema?.properties ?? {}).length) return null;
          return <div key={p.registrationId ?? p.id} hidden={p !== plugin} className="plugin-fields">
            <h4 className="type-section-title">{i18n.t(p.healthCheck ? "Connection information" : "Settings")}</h4>
            <ConnectionSettings plugin={p} change={change} busy={busy} listRead={listRead} />
          </div>;
        })}
        {current && <details key={current.id}><summary>{i18n.t("Details")}</summary>
          {sdk && <p>{i18n.t("Plugin SDK {{version}}", { version: sdk })}</p>}
          {plugin && <p>{i18n.t(plugin.trusted ? "Trusted plugin" : "Trust required")}</p>}
          <p>{i18n.t("Plugins run on this Host with its OS permissions. Enable only code you trust.")}</p>
          {/* The installed files and the downloaded bundle have different hashes. */}
          {plugin?.digest ? <Row kind="fact" label={i18n.t("Installed copy checksum (SHA-256)")}><code>{plugin.digest}</code></Row>
            : !plugin && current.entry ? <Row kind="fact" label={i18n.t("Bundle checksum (SHA-256)")}><code>{current.entry.sha256}</code></Row> : null}
        </details>}
      </div>
    </div>
  </PanelScroll>;
  return <>
    {currentNotices.map(notice =>
      <PluginCleanup key={notice.kind === "bundles" ? notice.key : notice.path} notice={notice} change={change}
        resolve={() => setNotices(previous => previous.filter(item => item !== notice))} />)}
    {dialogs}
    <Dialog open={!!trust} onOpenChange={open => { if (!open && !busy) setTrust(undefined); }}><DialogContent className="plugin-settings-dialog"><DialogHeader><DialogTitle>{i18n.t("Trust and enable {{name}}?", { name: trust?.name ?? trust?.id ?? "" })}</DialogTitle><DialogDescription>{i18n.t("This plugin runs with the Host OS permissions. Updates will not ask for trust again.")}</DialogDescription></DialogHeader><div className="settings-actions"><Button disabled={busy} onClick={() => { if (trust) void runRow(trust, "enable", true); }}>{i18n.t("Trust and enable")}</Button><Button disabled={busy} variant="outline" onClick={() => setTrust(undefined)}>{i18n.t("Cancel")}</Button></div></DialogContent></Dialog>
    {browser}
    {detail && createPortal(content, detail)}
    {sources && createPortal(sourceManager, sources)}
  </>;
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
function PluginUpdateState({ plugin }: { plugin: Plugin }) {
  const update = plugin.update, github = plugin.source?.kind === "github";
  if (update && !update.available && !update.error) return <PluginState tone="ok" label={i18n.t("Up to date")} />;
  if (update?.error) {
    const { text, hint } = plugin.source?.kind === "catalog" ? { text: pluginSourceError(update.code) } : githubErrorText(github ? update.error : PLUGIN_SOURCE_UNAVAILABLE);
    return <PluginState tone="error" label={i18n.t("Update check failed")} detail={hint ? `${text} ${hint}` : text} />;
  }
  return null;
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
function ConnectionSettings({ plugin, change, busy, listRead }: { plugin: Plugin; change: (action: string, args: Record<string, unknown>) => Promise<unknown>; busy: boolean; listRead: ReturnType<typeof usePlugins>["listRead"] }) {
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
      const feedback = <span className="block min-h-lh" id={`${id}-status`} role="status">{state?.status && i18n.t(state.status)}</span>;
      return <div key={key}>
        <FieldError passive side="top" align="end" id={`${id}-error`}>{state?.error ? i18n.t("Save failed") + ": " + state.error : null}</FieldError>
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
    <PluginSecrets plugin={plugin} busy={busy} change={change} listRead={listRead} />
    <PluginHealthCheck plugin={plugin} busy={busy} ready={ready} />
  </>;
}

function PluginSecrets({ plugin, busy, change, listRead }: { plugin?: Plugin; busy: boolean; change: (action: string, args: Record<string, unknown>) => Promise<unknown>; listRead: ReturnType<typeof usePlugins>["listRead"] }) {
  const client = useHostClient();
  const prefix = useId();
  const [values, setValues] = useState<Record<string, string>>({}), [problems, setProblems] = useState<Record<string, string>>({}), [savingId, setSaving] = useState<string>();
  const [savedAfter, setSavedAfter] = useState<Record<string, number | undefined>>({});
  const [deleting, setDeleting] = useState<{ id: string; title: string }>(), [deletePending, setDeletePending] = useState(false), [deleteProblem, setDeleteProblem] = useState("");
  const deleteButton = useRef<HTMLButtonElement | null>(null);
  if (!plugin?.secrets?.declarations.length) return null;
  const supported = plugin.secrets.supported, saving = savingId !== undefined;
  return <section className="settings-section settings-section--stacked" aria-label={i18n.t("Plugin secrets")}>
    {!supported ? <Status variant="plain" tone="warning" label={i18n.t("Plugin secrets require a Windows Host")} /> : null}
    {plugin.secrets.declarations.map(secret => {
      const id = `${prefix}-${secret.id}`, problem = problems[secret.id];
      const after = savedAfter[secret.id];
      const pending = savingId === secret.id || (after !== undefined && listRead.applied <= after);
      return <form key={secret.id} className="plugin-secret-form" onSubmit={async event => {
        event.preventDefault(); setSaving(secret.id); setProblems(p => ({ ...p, [secret.id]: "" })); const value = values[secret.id]; setValues(v => ({ ...v, [secret.id]: "" }));
        try {
          const response = await client.request("/api/plugins/secrets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: plugin.id, name: secret.id, value }) });
          if (!response.ok) { const result = await response.json(); throw new Error(result.error ?? i18n.t("Unable to store plugin secret")); }
          // A poll started before the POST completed cannot confirm this save.
          const beforeRefresh = listRead.latestRequest();
          setSavedAfter(previous => ({ ...previous, [secret.id]: beforeRefresh }));
        } catch (error) {
          setSavedAfter(previous => ({ ...previous, [secret.id]: undefined }));
          setProblems(p => ({ ...p, [secret.id]: error instanceof Error ? error.message : i18n.t("Unable to store plugin secret") }));
        } finally { window.dispatchEvent(new Event("plugins-changed")); setSaving(undefined); }
      }}>
        <Row label={<label htmlFor={id}><SettingLabel title={secret.title} description={secret.description} /></label>} description={<>
          <div className="plugin-status">
            <span id={`${id}-status`} role="status">{
              pending ? <Status variant="plain" tone="progress" label={i18n.t("Saving…")} />
                : <Status variant="plain" tone={secret.error ? "error" : secret.configured ? "ok" : "neutral"} label={i18n.t(secret.error ? "Unavailable or damaged" : secret.configured ? "Configured" : "Not configured")} />
            }</span>
            {!pending && secret.error ? <PluginDetail>{i18n.t("Unable to read this secret. Delete or replace it.")}</PluginDetail> : null}
          </div>
          <FieldError passive side="top" align="end" id={`${id}-error`}>{problem}</FieldError>
        </>}><Input id={id} type="password" aria-invalid={!!problem} aria-describedby={problem ? `${id}-status ${id}-error` : `${id}-status`} autoComplete="new-password" disabled={!supported || busy || saving} value={values[secret.id] ?? ""} onChange={e => setValues(v => ({ ...v, [secret.id]: e.target.value }))} /></Row>
        <div className="settings-actions"><Button type="submit" size="sm" disabled={!supported || busy || saving || !values[secret.id]}>{i18n.t("Save secret")}</Button>
        {(secret.configured || secret.error) && <Button type="button" size="sm" variant="destructive" disabled={!supported || busy || saving} onClick={event => { deleteButton.current = event.currentTarget; setDeleteProblem(""); setDeleting({ id: secret.id, title: secret.title }); }}>{i18n.t("Delete secret")}</Button>}</div>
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
    <div className="settings-actions"><Tooltip><TooltipTrigger render={<span tabIndex={disabled ? 0 : undefined} />}><Button size="sm" variant="outline" disabled={disabled || busy || !!running}
      // Blur starts autosave. Keep its feedback from moving the button between press and release.
      onMouseDown={event => { if (event.button === 0) event.preventDefault(); }} onClick={async event => {
      event.currentTarget.focus();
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

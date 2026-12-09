import { useNotifications } from "./components/ui/notification-center.tsx";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Info, Plus } from "lucide-react";
import { CopyButton } from "./components/CopyButton.tsx";
import { Button } from "./components/ui/button.tsx";
import { DangerConfirmation } from "./components/ui/danger-confirmation.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./components/ui/dialog.tsx";
import { Input } from "./components/ui/input.tsx";
import { Row } from "./components/ui/row.tsx";
import { EmptyState } from "./components/ui/screen-parts.tsx";
import { SelectControl } from "./components/ui/settings.tsx";
import { Status } from "./components/ui/status.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "./components/ui/tooltip.tsx";
import { useHostClient } from "./host-context.tsx";
import { i18n } from "./i18n.ts";
import { FolderDialog } from "./shell/FolderDialog.tsx";
import { browseHostFolder, folderPlaces } from "./shell/folder-requests.ts";
import { newPluginObservationId, PluginSourceError, type usePlugins } from "./plugin-state.ts";
import { PluginApplySteps } from "./PluginApplySteps.tsx";
import { FieldError, InPlaceStatus } from "./ui/primitives.tsx";
import type { MissingPluginBundleReason } from "../shared/plugin-apply-progress.ts";

type Source = { sourceId: string; path: string; name?: string; official?: true };
type Entry = { id: string; name: string; description?: string; version: string | null; sha256: string; compatible: boolean; code?: string; minSdkVersion?: string; minHostVersion?: string };
type Publication = { available?: boolean; env?: string[]; sha256?: string; originChanged?: boolean };
type PublishRow = { id: string; name: string; env: string[] };

export function pluginSourceError(code?: string, reason?: MissingPluginBundleReason) {
  switch (code) {
    case "invalid_source_path":
    case "invalid_source_url": return i18n.t("Enter an absolute folder path or an HTTP(S) folder URL.");
    case "source_read_only": return i18n.t("Web plugin sources are read-only.");
    case "source_official": return i18n.t("This address is the official plugin source.");
    case "source_permission": return i18n.t("Access denied. Ask the folder owner for read access.");
    case "source_missing": return i18n.t("Folder not found. Check the path and try again.");
    case "source_timeout": return i18n.t("The source did not respond. Check the connection and refresh.");
    case "invalid_catalog": return i18n.t("The plugin list is unreadable. Ask the source owner to republish it.");
    case "catalog_missing": return i18n.t("No plugin list found. Check the address or ask the source owner.");
    case "source_not_empty": return i18n.t("Choose an empty folder to create a plugin source.");
    case "publish_origin_unavailable": return i18n.t("The original plugin folder is unavailable.");
    case "publish_env_changed": return i18n.t("The .env files changed. Refresh and confirm them again.");
    case "bundle_missing":
      if (reason === "version-unlisted") return i18n.t("This version is no longer in the source. Update the plugin.");
      if (reason === "plugin-unlisted") return i18n.t("This plugin was removed from the source. The installed copy can still be used.");
      return i18n.t("The plugin bundle is missing. Ask the source owner to republish it.");
    case "bundle_hash_mismatch": return i18n.t("The bundle differs from the list. Ask the source owner to republish it.");
    case "platform_mismatch": return i18n.t("This bundle does not run on this PC. Ask for a compatible bundle.");
    case "sdk_version_required":
    case "host_version_required": return i18n.t("This bundle requires a newer Litzio version.");
    case "plugin_not_listed":
    case "source_changed": return i18n.t("The bundle changed. Refresh the list and try again.");
    case "plugin_already_registered": return i18n.t("This plugin is already installed.");
    case "source_not_added": return i18n.t("Add this source again to get updates.");
    case "source_moved":
    case "source_unavailable": return i18n.t("Could not reach the source. Check the address and connection.");
    default: return i18n.t("The plugin operation failed. Try again.");
  }
}
const sourceError = (error: unknown) => error instanceof PluginSourceError ? pluginSourceError(error.code, error.reason) : pluginSourceError();

export function usePluginSources(enabled = true) {
  const client = useHostClient();
  const [state, setState] = useState<{ sources?: Source[]; error?: string }>({});
  const manage = useCallback(async <T,>(action: string, source?: string, signal?: AbortSignal, name?: string): Promise<T> => {
    const response = await client.request("/api/plugins", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, source, name }), signal,
    });
    const value = await response.json();
    if (!response.ok || value.receipt?.outcome !== "success") throw new PluginSourceError(value.code, value.error);
    return value;
  }, [client]);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    setState(previous => previous.error ? { sources: previous.sources } : previous);
    try {
      const result = await manage<{ sources: Source[] }>("source-list", undefined, signal);
      if (!signal?.aborted) setState(result);
    } catch (error) {
      if (!signal?.aborted) setState({ error: sourceError(error) });
    }
  }, [manage]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [enabled, refresh]);
  const rememberName = useCallback((id: string, name?: string) => {
    setState(previous => {
      if (!previous.sources?.some(source => source.sourceId === id && source.name !== name)) return previous;
      return { ...previous, sources: previous.sources.map(source => source.sourceId === id ? { ...source, name } : source) };
    });
  }, []);
  return { ...state, refresh, manage, rememberName };
}

export function PluginSources({ registry, plugins, applyProgress, change, busy, active, official = false }: {
  registry: ReturnType<typeof usePluginSources>;
  busy: boolean;
  active: boolean;
  official?: boolean;
} & Pick<ReturnType<typeof usePlugins>, "plugins" | "applyProgress" | "change">) {
  const { error, manage, refresh, rememberName } = registry;
  const sources = registry.sources?.filter(source => Boolean(source.official) === official);
  const client = useHostClient();
  // The Host's own folder picker lists any folder the Host can reach, including mapped drives and typed UNC paths.
  const browse = useCallback((folder: string) => browseHostFolder(folder, undefined, client), [client]);
  const places = useCallback(() => folderPlaces(client), [client]);
  const [choosingFolder, setChoosingFolder] = useState(false);
  const chooseFolderButton = useRef<HTMLButtonElement>(null);
  const [selected, select] = useState("");
  const applyingSourceId = applyProgress.find(item => item.sourceId && item.finishedAt === undefined)?.sourceId;
  const source = sources?.find(item => item.sourceId === (selected || applyingSourceId)) ?? sources?.[0];
  const [revision, setRevision] = useState(0);
  const [catalog, setCatalog] = useState<{ entries?: Entry[]; problem?: string }>({});
  const [sourceWriteCheck, setSourceWriteCheck] = useState<{ id: string; writable: boolean }>();
  const [publicationState, setPublicationState] = useState<{ id: string; rows: Record<string, Publication> }>();
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);
  const [address, setAddress] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<Source>();
  const removedSource = useRef(false);
  const [confirm, setConfirm] = useState<{ entry: Entry; replaceName?: string }>();
  const [publishConfirm, setPublishConfirm] = useState<PublishRow[]>();
  const [unpublishTarget, setUnpublishTarget] = useState<{ entry: Entry; sourceId: string; trigger: HTMLButtonElement }>();
  const [mirrorTarget, setMirrorTarget] = useState<{ source: Source }>();
  const mirrorCancel = useRef<HTMLButtonElement>(null);
  const mirrorTrigger = useRef<HTMLButtonElement>(null);
  const [mirrorIds, setMirrorIds] = useState<string[]>([]);
  const [officialCatalog, setOfficialCatalog] = useState<{ entries?: Entry[]; problem?: string }>({});
  const [publishing, setPublishing] = useState(false);
  const [cleanupWarning, setCleanupWarning] = useState(0);
  const [attempt, setAttempt] = useState<{ id: string; requestId: string; sourceId: string }>();
  const [failures, setFailures] = useState<Record<string, string>>({});
  const field = useId(), picker = useId(), filterId = useId();
  const addButton = useRef<HTMLButtonElement>(null), removeButton = useRef<HTMLButtonElement>(null);
  const sourceSelect = useRef<HTMLSelectElement>(null);
  const cancelInstall = useRef<HTMLButtonElement>(null), installButton = useRef<HTMLButtonElement>(null);
  const cancelPublish = useRef<HTMLButtonElement>(null), publishButton = useRef<HTMLButtonElement>(null);
  const filterInput = useRef<HTMLInputElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const sourceId = source?.sourceId;
  const officialId = registry.sources?.find(item => item.official)?.sourceId;
  const mirrorOpen = !!mirrorTarget;
  const webSource = /^https?:\/\//i.test(source?.path ?? "");
  const canCheckWrite = !official && !webSource;
  const installRevision = JSON.stringify(plugins.map(plugin => [plugin.id, plugin.installationId]));
  const reload = () => setRevision(value => value + 1);
  useEffect(() => {
    // Keep the automatically shown source available after its progress finishes.
    if (active && !selected && sourceId && sourceId === applyingSourceId) select(sourceId);
  }, [active, selected, sourceId, applyingSourceId]);
  useEffect(() => {
    // Let the refreshed toolbar or empty state mount before the dialog resolves final focus.
    if (removing && !saving && removedSource.current) setRemoving(undefined);
  }, [removing, saving]);
  useEffect(() => {
    if (!active || !sourceId) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      try {
        const { plugins: entries, name } = await manage<{ plugins: Entry[]; name?: string }>("source-show", sourceId, signal);
        if (!signal.aborted) {
          rememberName(sourceId, name);
          setCatalog({ entries });
        }
      } catch (error) {
        if (!signal.aborted) setCatalog({ problem: sourceError(error) });
      }
    })();
    return () => controller.abort();
  }, [active, sourceId, revision, manage, rememberName]);
  useEffect(() => {
    if (!active || !sourceId || !canCheckWrite) return;
    setSourceWriteCheck(undefined);
    const controller = new AbortController();
    void manage<{ writable: boolean }>("source-writable", sourceId, controller.signal).then(({ writable }) => {
      if (!controller.signal.aborted) setSourceWriteCheck({ id: sourceId, writable });
    }).catch(() => { if (!controller.signal.aborted) setSourceWriteCheck({ id: sourceId, writable: false }); });
    return () => controller.abort();
  }, [active, sourceId, canCheckWrite, manage]);
  useEffect(() => {
    if (!active || !sourceId || !canCheckWrite) return;
    const controller = new AbortController();
    void manage<{ publications: Record<string, Publication> }>("source-publications", sourceId, controller.signal).then(({ publications }) => {
      if (!controller.signal.aborted) setPublicationState({ id: sourceId, rows: publications });
    }).catch(() => { if (!controller.signal.aborted) setPublicationState(undefined); });
    return () => controller.abort();
  }, [active, sourceId, canCheckWrite, revision, installRevision, manage]);

  useEffect(() => {
    if (!active || official || !sourceId || !officialId) return;
    const controller = new AbortController();
    setOfficialCatalog({});
    void manage<{ plugins: Entry[] }>("source-show", officialId, controller.signal).then(({ plugins }) => {
      if (!controller.signal.aborted) setOfficialCatalog({ entries: plugins });
    }).catch(error => {
      if (!controller.signal.aborted) setOfficialCatalog({ problem: sourceError(error) });
    });
    return () => controller.abort();
  }, [active, official, sourceId, officialId, mirrorOpen, revision, manage]);

  const choose = (value: string) => {
    if (value !== sourceId) {
      setCatalog({});
      setSourceWriteCheck(undefined);
      setPublicationState(undefined);
    }
    select(value);
  };
  const startAdd = () => { setAddress(""); setProblem(""); setCreating(false); setName(""); setAdding(true); };
  const apply = async (entry: Entry, action: "install" | "update" | "replace" | "reload") => {
    if (!sourceId || locked) return;
    const key = sourceId + ":" + entry.id;
    const requestId = newPluginObservationId();
    setConfirm(undefined);
    setAttempt({ id: entry.id, requestId, sourceId });
    setFailures(previous => ({ ...previous, [key]: "" }));
    try {
      if (action === "update" || action === "reload") await change(action, { id: entry.id }, requestId);
      else await change("install", { id: entry.id, source: sourceId, sha256: entry.sha256, ...(action === "replace" ? { replace: true } : {}) }, requestId);
    } catch (error) {
      setFailures(previous => ({ ...previous, [key]: sourceError(error) }));
    } finally { setAttempt(undefined); }
  };

  const checkedWritable = sourceWriteCheck?.id === sourceId ? sourceWriteCheck?.writable : undefined;
  const writable = canCheckWrite && checkedWritable;
  const checkingWrite = canCheckWrite && checkedWritable === undefined;
  const writeHint = webSource ? "Web plugin sources are read-only."
    : checkingWrite ? "Checking whether this folder allows publishing and unpublishing."
      : writable ? "You can publish and unpublish plugins in this folder."
        : "You cannot publish or unpublish plugins in this folder.";
  const publications = publicationState?.id === sourceId ? publicationState?.rows : undefined;
  const rows = catalog.entries && [...new Set([
    ...catalog.entries.map(entry => entry.id), ...(official ? [] : plugins.map(plugin => plugin.id)),
  ])].map(id => {
    const entry = catalog.entries!.find(item => item.id === id);
    const installed = plugins.find(plugin => plugin.id === id);
    const publication = publications?.[id];
    const name = entry?.name ?? installed?.name ?? id;
    const sameSource = installed?.source?.kind === "catalog" && installed.source.sourceId === sourceId;
    const same = !!entry && (installed?.source?.kind === "catalog"
      ? installed.catalogSha256 === entry.sha256
      : publication?.sha256 === entry.sha256 && !publication.originChanged);
    const update = !!entry && sameSource && entry.compatible && !same;
    const replace = !!entry && entry.compatible && !!installed && !sameSource && !same;
    const canPublish = writable && publication?.available && !same;
    const reinstall = official && sameSource && installed?.artifactChanged;
    return { id, entry, installed, publication, name, same, update, replace, canPublish, reinstall };
  }).sort((a, b) => a.name.localeCompare(b.name, i18n.language));
  const query = filter.trim().toLocaleLowerCase();
  const visible = rows?.filter(({ name, entry, installed }) => [name, entry?.description ?? installed?.description]
    .some(value => value?.toLocaleLowerCase().includes(query)));
  const publishable = rows?.flatMap(({ id, name, publication, canPublish }) => canPublish ? [{ id, name, env: publication?.env ?? [] }] : []) ?? [];
  const locked = busy || !!attempt || publishing || saving;
  const writeError = (error: unknown) => error instanceof PluginSourceError && error.code === "source_permission"
    ? i18n.t("Could not write to the folder. Ask the folder owner for permission.") : sourceError(error);
  const publish = async (items: PublishRow[]) => {
    if (!sourceId || locked) return;
    setPublishConfirm(undefined);
    setPublishing(true);
    setCleanupWarning(0);
    let remainingBundles = 0;
    try {
      for (const item of items) {
        const key = sourceId + ":" + item.id;
        const requestId = newPluginObservationId();
        setAttempt({ id: item.id, requestId, sourceId });
        setFailures(previous => ({ ...previous, [key]: "" }));
        try {
          const result = await change("publish", { installed: item.id, to: sourceId, confirmEnv: item.env }, requestId);
          remainingBundles += result.unreferencedBundles ?? 0;
        } catch (error) {
          setFailures(previous => ({ ...previous, [key]: writeError(error) }));
          break;
        } finally { reload(); }
      }
    } finally {
      setCleanupWarning(remainingBundles);
      setAttempt(undefined);
      setPublishing(false);
    }
  };
  const startPublish = (items: PublishRow[], button: HTMLButtonElement) => {
    publishButton.current = button;
    if (items.some(item => item.env.length)) setPublishConfirm(items);
    else void publish(items);
  };
  const officialEntries = new Map(officialCatalog.entries?.map(entry => [entry.id, entry]));
  const mirrorEntries = officialCatalog.entries ?? [];
  const selectedMirrorIds = mirrorIds.filter(id => officialEntries.has(id));
  const allSelected = mirrorEntries.length > 0 && selectedMirrorIds.length === mirrorEntries.length;
  const openMirror = (trigger: HTMLButtonElement, id?: string) => {
    if (!source || !writable || locked) return;
    setProblem("");
    setOfficialCatalog({});
    setMirrorIds(id ? [id] : []);
    mirrorTrigger.current = trigger;
    setMirrorTarget({ source });
  };
  const mirror = async () => {
    if (!mirrorTarget || locked || !selectedMirrorIds.length) return;
    setSaving(true);
    setProblem("");
    setCleanupWarning(0);
    try {
      const result = await change("mirror", { to: mirrorTarget.source.sourceId, ids: selectedMirrorIds });
      setCleanupWarning(result.unreferencedBundles ?? 0);
      setMirrorTarget(undefined);
    } catch (error) { setProblem(writeError(error)); }
    finally { reload(); setSaving(false); }
  };
  const unpublish = async () => {
    if (!unpublishTarget || locked) return;
    const { entry, sourceId } = unpublishTarget;
    setSaving(true);
    setProblem("");
    setCleanupWarning(0);
    try {
      const result = await change("unpublish", { id: entry.id, source: sourceId, sha256: entry.sha256 });
      setCleanupWarning(result.unreferencedBundles ?? 0);
      setCatalog(previous => previous.entries ? { entries: previous.entries.filter(item => item.id !== entry.id) } : previous);
      setUnpublishTarget(undefined);
      reload();
    } catch (error) {
      setProblem(writeError(error));
      if (error instanceof PluginSourceError && ["source_changed", "plugin_not_listed"].includes(error.code ?? "")) reload();
    } finally { setSaving(false); }
  };
  useNotifications([
    ...(active && error ? [{ id: `plugin-sources:${error}`, severity: "error" as const, message: error,
      actionLabel: i18n.t("Retry"), reveal: () => void refresh() }] : []),
    ...(active && cleanupWarning ? [{ id: "plugin-bundle-cleanup", severity: "warning" as const,
      message: i18n.t("The list was updated. Bundle files still in the folder: {{count}}.", { count: cleanupWarning }) }] : []),
  ]);
  return <div className="plugin-sources">
    {!error && !sources ? <Status tone="progress" variant="plain" label={i18n.t("Loading")} /> : null}
    {sources?.length === 0 ? <EmptyState title={i18n.t("No plugin sources yet")}
      description={i18n.t("Paste the folder path or web address provided by your organization.")}
      action={<Button ref={addButton} size="sm" onClick={startAdd}><Plus />{i18n.t("Add source…")}</Button>} /> : null}
    {source ? <>
      {official ? <div className="plugin-source-toolbar plugin-source-official">
        <span className="type-helper" title={source.path}>{source.name ?? source.path}</span>
        <Button ref={refreshButton} size="sm" variant="outline" disabled={locked}
          onClick={() => { setCatalog({}); reload(); }}>{i18n.t("Refresh")}</Button>
      </div> : <div className="plugin-source-toolbar">
        <div className="plugin-source-field">
          <label className="type-helper" htmlFor={picker}>{i18n.t("Source address")}</label>
          <SelectControl ref={sourceSelect} id={picker} value={source.sourceId} title={source.path} disabled={saving || publishing}
            onValueChange={choose} aria-description={source.path} options={sources!.map(item => ({ value: item.sourceId, label: item.name ?? item.path }))} />
        </div>
        <div className="settings-actions">
          <Button ref={addButton} size="sm" variant="outline" disabled={locked} onClick={startAdd}>{i18n.t("Add source…")}</Button>
          <Button size="sm" variant="outline" disabled={locked}
            onClick={() => { setCatalog({}); reload(); }}>{i18n.t("Refresh")}</Button>
          {writable && officialId ? <Button size="sm" variant="outline" disabled={locked}
            onClick={event => openMirror(event.currentTarget)}>{i18n.t("Import from official source…")}</Button> : null}
          <Button ref={removeButton} size="sm" variant="destructive" disabled={locked} onClick={() => {
            removedSource.current = false;
            setProblem("");
            setRemoving(source);
          }}>{i18n.t("Remove…")}</Button>
        </div>
      </div>}
      <div className="plugin-source-info">
        <div className="plugin-source-location">
          <span className="type-helper plugin-source-address">{source.path}</span>
          <CopyButton key={source.sourceId} text={source.path} label={i18n.t("Copy source address")} iconOnly />
        </div>
        <span className="type-helper">{i18n.t(webSource ? "Web source" : "Folder source")}</span>
        {!official ? <span className="plugin-status">
          <Status variant="plain" tone={checkingWrite ? "progress" : writable ? "ok" : "neutral"}
            label={i18n.t(checkingWrite ? "Checking…" : writable ? "Writable" : "Read-only")} />
          <Tooltip>
            <TooltipTrigger render={<Button size="icon-sm" variant="ghost"
              aria-label={i18n.t("Source write status details")} aria-description={i18n.t(writeHint)} />}><Info /></TooltipTrigger>
            <TooltipContent>{i18n.t(writeHint)}</TooltipContent>
          </Tooltip>
        </span> : null}
      </div>
      {catalog.problem ? <InPlaceStatus tone="error">{catalog.problem}</InPlaceStatus> : null}
      {!catalog.entries && !catalog.problem ? <Status tone="progress" variant="plain" label={i18n.t("Loading")} /> : null}
      {rows?.length === 0 ? <EmptyState title={i18n.t("This source has no plugins")} /> : null}
      {rows?.length ? <>
        {!official ? <div className="plugin-source-filter plugin-source-field">
          <label className="type-helper" htmlFor={filterId}>{i18n.t("Filter plugins")}</label>
          <Input ref={filterInput} id={filterId} value={filter} onChange={event => setFilter(event.target.value)} />
        </div> : null}
        {visible?.length === 0 ? <EmptyState title={i18n.t("No plugins match the filter")} /> : null}
        <div>
          {visible?.map(({ id, entry, installed, publication, name, same, update, replace, canPublish, reinstall }) => {
            const local = attempt?.id === id && attempt.sourceId === sourceId ? attempt : undefined;
            const progress = applyProgress.find(item => item.sourceId === sourceId && item.target === id &&
              ["install", "update", "publish", "reload"].includes(item.action) && (!local || item.requestId === local.requestId));
            const progressVisible = progress && (progress.error || progress.finishedAt === undefined);
            const failure = failures[sourceId + ":" + id];
            const versionValue = !update && installed ? installed.version : entry?.version;
            const version = i18n.t(versionValue ? "Version {{version}}" : "No version", { version: versionValue ?? "" });
            const description = entry?.description ?? installed?.description;
            const canUnpublish = writable && entry && sourceId;
            const label = reinstall ? "Plugin error" : update ? "Source update available" : same ? installed?.catalogSha256 ? "Installed" : "Published" : !entry ? "Not in this source"
              : !entry.compatible ? "Unavailable on this PC"
                : installed ? publication?.sha256 || installed.catalogSha256 ? "Differs from source" : "Unverified" : "Not installed";
            const detail = reinstall ? i18n.t("The installed files differ from when the plugin was installed. Reinstall to restore it from its source.")
              : entry && !entry.compatible ? compatibilityHint(entry) : publication?.available === false
              ? i18n.t("The original plugin folder is unavailable.") : installed?.source?.kind === "catalog" && installed.source.sourceId !== sourceId
                ? i18n.t("Installed from another source.") : undefined;
            const comparisonHint = canCheckWrite && label === "Unverified" ? i18n.t("There is no publish record from this PC, so it is unclear whether the copies match. Publish to make them match.") : undefined;
            const officialEntry = !official && entry ? officialEntries.get(id) : undefined;
            const matchesOfficial = officialEntry?.sha256 === entry?.sha256;
            const mirrorHint = label === "Not in this source" && writable && officialId && installed?.source?.kind === "catalog" &&
              installed.source.sourceId === officialId ? i18n.t("Use Import from official source to add this plugin here.") : undefined;
            return <section key={id} aria-label={name}>
              <Row label={name} description={<>
                <div>{version}</div>
                {progressVisible
                  ? <PluginApplySteps progress={progress} errorText={progress.error ? failure || pluginSourceError(progress.code, progress.reason) : undefined} catalog />
                  : local ? <Status variant="plain" tone="progress" label={i18n.t(publishing ? "Publishing…" : "Applying…")} />
                    : failure ? <div className="plugin-apply-error" role="alert">{failure}</div> : null}
              </>}>
                <div className={officialEntry ? "plugin-source-comparison" : undefined}>
                  <span className="plugin-status">
                    <Status variant="plain" tone={reinstall ? "error" : update || entry && !entry.compatible ? "warning" : same ? "ok" : "neutral"}
                      label={i18n.t(label)} />
                    {detail || description || comparisonHint || mirrorHint ? <Tooltip><TooltipTrigger render={<Button size="icon-sm" variant="ghost" aria-label={i18n.t("Plugin status details")} aria-description={[detail, mirrorHint, comparisonHint, description].filter(Boolean).join(" ")} />}><Info /></TooltipTrigger>
                      <TooltipContent>{detail ? <div>{detail}</div> : null}{mirrorHint ? <div>{mirrorHint}</div> : null}{comparisonHint ? <div>{comparisonHint}</div> : null}{description ? <div>{description}</div> : null}</TooltipContent></Tooltip> : null}
                  </span>
                  {label === "Not in this source" && detail ? <div className="type-helper">{detail}</div> : null}
                  {officialEntry ? <div className="plugin-status">
                    <Status variant="plain" tone={matchesOfficial ? "ok" : "warning"}
                      label={i18n.t(matchesOfficial ? "Matches official source" : "New version in official source")} />
                    {!matchesOfficial ? <Tooltip>
                      <TooltipTrigger render={<Button size="icon-sm" variant="ghost" aria-label={i18n.t("Importing again replaces this bundle with the official version.")} />}><Info /></TooltipTrigger>
                      <TooltipContent>{i18n.t("Importing again replaces this bundle with the official version.")}</TooltipContent>
                    </Tooltip> : null}
                  </div> : null}
                </div>
                {entry && reinstall && !update ? <Button size="sm" variant="outline" disabled={locked}
                  onClick={() => void apply(entry, "reload")}>{i18n.t("Reinstall")}</Button> : null}
                {entry?.compatible && (update || replace || !installed) ?
                  <Button size="sm" variant="outline" disabled={locked}
                    aria-label={i18n.t(update ? "Update {{name}}" : replace ? "Get {{name}} from this source" : "Install {{name}}", { name: entry.name })}
                    onClick={event => {
                      if (update) void apply(entry, "update");
                      else {
                        installButton.current = event.currentTarget;
                        setConfirm({ entry, replaceName: replace ? installed?.name ?? name : undefined });
                      }
                    }}>{i18n.t(update ? "Update" : replace ? "Get from this source" : "Install")}</Button> : null}
                {writable && officialEntry && !matchesOfficial ? <Button size="sm" variant="outline" disabled={locked}
                  onClick={event => openMirror(event.currentTarget, id)}>{i18n.t("Import official version")}</Button> : null}
                {canPublish || canUnpublish ? <div className="settings-actions">
                  {canPublish ? <Button size="sm" variant="outline" disabled={locked} aria-label={i18n.t("Publish {{name}}", { name })}
                    onClick={event => startPublish([{ id, name, env: publication?.env ?? [] }], event.currentTarget)}>{i18n.t("Publish plugin")}</Button> : null}
                  {canUnpublish ? <Button size="sm" variant="destructive" disabled={locked} aria-label={i18n.t("Unpublish {{name}}…", { name })}
                    onClick={event => { setProblem(""); setUnpublishTarget({ entry, sourceId, trigger: event.currentTarget }); }}>{i18n.t("Unpublish…")}</Button> : null}
                </div> : null}
              </Row>
            </section>;
          })}
        </div>
        {publishable.length ? <div className="settings-actions plugin-source-footer">
          <Button size="sm" variant="outline" disabled={locked}
            onClick={event => startPublish(publishable, event.currentTarget)}>{i18n.t("Publish all changes")}</Button>
        </div> : null}
      </> : null}
    </> : null}
    <Dialog open={adding} onOpenChange={open => { if (!open && !saving) setAdding(false); }}>
      <DialogContent className="plugin-source-add-dialog" showCloseButton={false} preserveOutsideFocus finalFocus={addButton}>
        <DialogHeader><DialogTitle>{i18n.t(creating ? "Create a new plugin source?" : "Add plugin source")}</DialogTitle>
          <DialogDescription>{creating ? address : i18n.t("Plugins from this source run on this PC with your permissions. You will confirm each plugin when you install it.")}</DialogDescription></DialogHeader>
        <form className="plugin-source-form" onSubmit={async event => {
          event.preventDefault();
          setSaving(true); setProblem("");
          try {
            const result = await manage<{ source: Source }>(creating ? "source-create" : "source-add", address.trim(), undefined, creating ? name.trim() : undefined);
            await refresh();
            choose(result.source.sourceId); reload(); setAdding(false);
          } catch (error) {
            if (!creating && error instanceof PluginSourceError && error.code === "empty_source") setCreating(true);
            else setProblem(sourceError(error));
          }
          finally { setSaving(false); }
        }}>
          <div className="plugin-source-field">
            <label className="type-body" htmlFor={field}>{i18n.t(creating ? "Source name" : "Folder path or web address")}</label>
            <div className={creating ? undefined : "plugin-source-path"}>
              <Input key={String(creating)} id={field} value={creating ? name : address} disabled={saving} autoFocus={creating}
                maxLength={creating ? 160 : undefined} autoComplete="off" placeholder={creating ? undefined : i18n.t("Plugin source path example")}
                aria-invalid={!!problem} aria-describedby={problem ? field + "-error" : undefined}
                onChange={event => { (creating ? setName : setAddress)(event.target.value); setProblem(""); }} />
              {creating ? null : <Button ref={chooseFolderButton} type="button" variant="outline" disabled={saving}
                onClick={() => setChoosingFolder(true)}>{i18n.t("Choose…")}</Button>}
            </div>
            <FieldError id={field + "-error"}>{problem}</FieldError>
          </div>
          <DialogFooter>
            <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => setAdding(false)}>{i18n.t("Cancel")}</Button>
            <Button type="submit" size="sm" disabled={saving || !(creating ? name : address).trim()}>{i18n.t(creating ? "Create" : saving ? "Adding…" : "Add")}</Button>
          </DialogFooter>
        </form>
        <FolderDialog open={choosingFolder} title={i18n.t("Choose folder")} selectOnly initialPath={/^(?:[a-z]:[\\/]|\\\\|\/)/i.test(address.trim()) ? address.trim() : ""}
          recent={[]} browse={browse} places={places} returnFocus={chooseFolderButton} preserveOutsideFocus onClose={() => setChoosingFolder(false)}
          onOpen={async folder => { setAddress(folder); setProblem(""); return ""; }} />
      </DialogContent>
    </Dialog>
    <Dialog open={!!publishConfirm} onOpenChange={open => { if (!open) setPublishConfirm(undefined); }}>
      <DialogContent showCloseButton={false} initialFocus={cancelPublish}
        preserveOutsideFocus={() => !!publishButton.current && !publishButton.current.disabled}
        finalFocus={() => publishButton.current?.disabled ? filterInput.current ?? true : publishButton.current ?? true}>
        <DialogHeader><DialogTitle>{i18n.t("Publish with these .env files?")}</DialogTitle>
          <DialogDescription>{i18n.t("These files from the original folder will be included. Remove files containing secrets before publishing.")}</DialogDescription></DialogHeader>
        <ul>{publishConfirm?.flatMap(item => item.env.map(file => <li key={item.id + ":" + file}>{item.name} · {file}</li>))}</ul>
        <DialogFooter>
          <Button ref={cancelPublish} size="sm" variant="outline" onClick={() => setPublishConfirm(undefined)}>{i18n.t("Cancel")}</Button>
          <Button size="sm" disabled={locked} onClick={() => { if (publishConfirm) void publish(publishConfirm); }}>{i18n.t("Publish plugin")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={mirrorOpen} onOpenChange={open => { if (!open && !saving) setMirrorTarget(undefined); }}>
      <DialogContent className="plugin-source-add-dialog" showCloseButton={false} preserveOutsideFocus initialFocus={mirrorCancel} finalFocus={() => {
        const trigger = mirrorTrigger.current;
        return (trigger?.isConnected && !trigger.disabled ? trigger : filterInput.current ?? sourceSelect.current) ?? true;
      }}>
        <DialogHeader>
          <DialogTitle>{i18n.t("Import from official source…")}</DialogTitle>
          <DialogDescription className="plugin-source-address">{mirrorTarget?.source.name ?? mirrorTarget?.source.path}</DialogDescription>
        </DialogHeader>
        {officialCatalog.problem ? <InPlaceStatus tone="error">{officialCatalog.problem}</InPlaceStatus>
          : !officialCatalog.entries ? <Status tone="progress" variant="plain" label={i18n.t("Loading")} />
          : !mirrorEntries.length ? <EmptyState title={i18n.t("This source has no plugins")} />
          : <fieldset className="plugin-mirror-choices" disabled={saving}>
            <legend className="sr-only">{i18n.t("Official source")}</legend>
            <label className="plugin-mirror-choice">
              <input type="checkbox" checked={allSelected} onChange={event => setMirrorIds(event.target.checked ? mirrorEntries.map(entry => entry.id) : [])} />
              <span className="type-item-name">{i18n.t("Select all plugins")}</span>
            </label>
            {mirrorEntries.map(entry => <label key={entry.id} className="plugin-mirror-choice">
              <input type="checkbox" checked={selectedMirrorIds.includes(entry.id)} onChange={event => {
                setMirrorIds(event.target.checked ? [...selectedMirrorIds, entry.id] : selectedMirrorIds.filter(id => id !== entry.id));
              }} />
              <span>{entry.name} <span className="type-helper">{i18n.t(entry.version ? "Version {{version}}" : "No version", { version: entry.version ?? "" })}</span></span>
            </label>)}
          </fieldset>}
        <FieldError id={field + "-mirror-error"}>{problem && mirrorOpen ? problem : ""}</FieldError>
        <DialogFooter>
          <Button ref={mirrorCancel} size="sm" variant="outline" disabled={saving} onClick={() => setMirrorTarget(undefined)}>{i18n.t("Cancel")}</Button>
          <Button size="sm" disabled={locked || !selectedMirrorIds.length} aria-describedby={problem ? field + "-mirror-error" : undefined}
            onClick={() => void mirror()}>{i18n.t(saving ? "Importing…" : "Import")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {unpublishTarget ? <DangerConfirmation
      title={i18n.t("Unpublish plugin?")} description={<>{unpublishTarget.entry.name}<br />{i18n.t("Installed copies keep working. Updates and reinstallation from this source will be unavailable.")}</>}
      action={i18n.t("Unpublish")} pending={saving} error={problem} confirmDisabled={busy}
      returnFocus={() => unpublishTarget.trigger.isConnected ? unpublishTarget.trigger : filterInput.current ?? sourceSelect.current}
      onClose={() => setUnpublishTarget(undefined)} onConfirm={() => void unpublish()} /> : null}
    {removing ? <DangerConfirmation
      title={i18n.t("Remove plugin source?")} description={<><span title={removing.path}>{removing.name ?? removing.path}</span><br />{i18n.t("Installed plugins keep working. Add this source again to get updates.")}</>}
      action={i18n.t("Remove")} pending={saving} error={problem}
      returnFocus={() => removedSource.current ? sourceSelect.current ?? addButton.current : removeButton.current}
      onClose={() => setRemoving(undefined)} onConfirm={async () => {
        setSaving(true); setProblem("");
        try {
          await manage("source-remove", removing.sourceId);
          setCatalog({});
          await refresh();
          removedSource.current = true;
        }
        catch (error) { setProblem(sourceError(error)); }
        finally { setSaving(false); }
      }} /> : null}
    <Dialog open={!!confirm} onOpenChange={open => { if (!open) setConfirm(undefined); }}>
      <DialogContent showCloseButton={false} initialFocus={cancelInstall}
        preserveOutsideFocus={() => !!installButton.current?.isConnected && !installButton.current.disabled} finalFocus={() => {
        const button = installButton.current;
        return (button?.isConnected && !button.disabled ? button : filterInput.current ?? refreshButton.current) ?? true;
      }}>
        <DialogHeader>
          <DialogTitle>{i18n.t(confirm?.replaceName ? "Trust and get from this source?" : "Trust and install {{name}}?", { name: confirm?.entry.name ?? "" })}</DialogTitle>
          <DialogDescription>
            {confirm?.replaceName ? <>{i18n.t("This replaces {{name}} on this PC with the copy from this source. Settings and data are kept, and future updates come from this source.", { name: confirm.replaceName })}<br /></> : null}
            {i18n.t("This plugin runs with the Host OS permissions. Updates will not ask for trust again.")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button ref={cancelInstall} size="sm" variant="outline" onClick={() => setConfirm(undefined)}>{i18n.t("Cancel")}</Button>
          <Button size="sm" disabled={locked} onClick={() => { if (confirm) void apply(confirm.entry, confirm.replaceName ? "replace" : "install"); }}>
            {i18n.t(confirm?.replaceName ? "Get from this source" : "Trust and install")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}

function compatibilityHint(entry: Entry) {
  if (entry.code === "sdk_version_required" && entry.minSdkVersion) return i18n.t("Requires plugin SDK {{version}} or later.", { version: entry.minSdkVersion });
  if (entry.code === "host_version_required" && entry.minHostVersion) return i18n.t("Requires Litzio {{version}} or later.", { version: entry.minHostVersion });
  return i18n.t("This bundle was built for a different operating system or processor.");
}

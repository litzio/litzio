import { useNotifications } from "./components/ui/notification-center.tsx";
import { useEffect, useId, useRef, useState } from "react";
import { Ellipsis, Info, Plus } from "lucide-react";
import { CopyButton } from "./components/CopyButton.tsx";
import { Button } from "./components/ui/button.tsx";
import { DangerConfirmation } from "./components/ui/danger-confirmation.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./components/ui/dialog.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./components/ui/dropdown-menu.tsx";
import { Input } from "./components/ui/input.tsx";
import { Row, SectionCard } from "./components/ui/row.tsx";
import { EmptyState } from "./components/ui/screen-parts.tsx";
import { SelectControl } from "./components/ui/settings.tsx";
import { Status } from "./components/ui/status.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "./components/ui/tooltip.tsx";
import { useHostClient } from "./host-context.tsx";
import { i18n } from "./i18n.ts";
import { FolderDialog } from "./shell/FolderDialog.tsx";
import { newPluginObservationId, PluginSourceError, type Plugin, type usePlugins } from "./plugin-state.ts";
import { PluginHeading } from "./PluginHeading.tsx";
import { PluginApplySteps } from "./PluginApplySteps.tsx";
import { FieldError, InPlaceStatus } from "./ui/primitives.tsx";
import { pluginSourceError, sourceError, type Entry, type Source, usePluginCatalog, compatibilityHint, type usePluginSources } from "./plugin-source-registry.ts";

type Publication = { available?: boolean; env?: string[]; sha256?: string; sourceChanged?: boolean; originChanged?: boolean };
type PublishRow = {
  id: string; name: string; env: string[]; version?: string | null;
  label: ReturnType<typeof comparison> | "New to this source";
};

function comparison(entry: Entry, publication?: Publication) {
  if (!publication?.available) return "Could not check original";
  if (!publication.sha256) return "No publish record";
  // A legacy Host skipped the origin comparison on a bundle mismatch. Never infer a direction from that result.
  const changed = publication.sha256 !== entry.sha256;
  if (publication.originChanged === undefined || (publication.sourceChanged ?? false) !== changed) return "Could not check original";
  if (changed) return publication.originChanged ? "Both changed" : "Source is newer";
  return publication.originChanged ? "This PC is newer" : "In sync";
}

function sourceRow(entry: Entry, installed: Plugin | undefined, sourceId: string, publication: Publication | undefined, checking: boolean) {
  if (!entry.compatible) return { label: "Unavailable on this PC", detail: compatibilityHint(entry) } as const;
  if (!installed) return { label: "Not installed", action: "install" } as const;
  if (installed.source?.kind === "catalog") {
    if (installed.catalogSha256 === entry.sha256) return { label: "Installed" } as const;
    return installed.source.sourceId === sourceId
      ? { label: "Source update available", action: "update" } as const
      : { label: "Installed from another source", action: "get" } as const;
  }
  if (checking) return { label: "Checking…" } as const;
  const label = comparison(entry, publication);
  const action = label === "In sync" ? undefined : label === "This PC is newer" ? "publish"
    : label === "Both changed" || label === "No publish record" ? "match" : "get";
  return { label, action } as const;
}

function SourceMenu({ name, disabled, onMirror, onUnpublish }: {
  name: string; disabled: boolean; onMirror?: (trigger: HTMLButtonElement) => void; onUnpublish(trigger: HTMLButtonElement): void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  return <DropdownMenu>
    <DropdownMenuTrigger render={<Button ref={trigger} size="icon-sm" variant="ghost" disabled={disabled}
      aria-label={i18n.t("More actions for {{name}}", { name })} />}><Ellipsis /></DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      {onMirror && <DropdownMenuItem onClick={() => onMirror(trigger.current!)}>{i18n.t("Import official version")}</DropdownMenuItem>}
      <DropdownMenuItem onClick={() => onUnpublish(trigger.current!)}>{i18n.t("Unpublish…")}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

export function PluginSources({ registry, plugins, applyProgress, change, busy, active }: {
  registry: ReturnType<typeof usePluginSources>;
  busy: boolean;
  active: boolean;
} & Pick<ReturnType<typeof usePlugins>, "plugins" | "applyProgress" | "change">) {
  const { error, manage, refresh } = registry;
  const sources = registry.sources?.filter(source => !source.official);
  const client = useHostClient();
  const [choosingFolder, setChoosingFolder] = useState(false);
  const chooseFolderButton = useRef<HTMLButtonElement>(null);
  const [selected, select] = useState("");
  const applyingSourceId = applyProgress.find(item => item.sourceId && item.finishedAt === undefined)?.sourceId;
  const source = sources?.find(item => item.sourceId === (selected || applyingSourceId)) ?? sources?.[0];
  const [revision, setRevision] = useState(0);

  const [sourceWriteCheck, setSourceWriteCheck] = useState<{ id: string; writable: boolean }>();
  const [publicationState, setPublicationState] = useState<{ id: string; rows?: Record<string, Publication> }>();
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);
  const [address, setAddress] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<Source>();
  const removedSource = useRef(false);
  const [confirm, setConfirm] = useState<{ entry: Entry; installed?: Plugin; match?: PublishRow; publish?: boolean }>();
  const [selection, setSelection] = useState<string[]>();
  const [publishConfirm, setPublishConfirm] = useState<PublishRow[]>();
  const [unpublishTarget, setUnpublishTarget] = useState<{ entry: Entry; sourceId: string; trigger: HTMLButtonElement }>();
  const [mirrorTarget, setMirrorTarget] = useState<{ source: Source }>();
  const mirrorCancel = useRef<HTMLButtonElement>(null);
  const mirrorTrigger = useRef<HTMLButtonElement>(null);
  const [mirrorIds, setMirrorIds] = useState<string[]>([]);
  const [officialCatalog, setOfficialCatalog] = useState<{ entries?: Entry[]; problem?: string }>({});
  const [publishing, setPublishing] = useState(false);
  const [publishFailure, setPublishFailure] = useState<string>();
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
  const { catalog, setCatalog } = usePluginCatalog(registry, active, sourceId, revision);
  const officialId = registry.sources?.find(item => item.official)?.sourceId;
  const mirrorOpen = !!mirrorTarget;
  const webSource = /^https?:\/\//i.test(source?.path ?? "");
  const canCheckWrite = !webSource;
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
    if (!active || !sourceId || !canCheckWrite) return;
    setSourceWriteCheck(undefined);
    const controller = new AbortController();
    void manage<{ writable: boolean }>("source-writable", sourceId, controller.signal).then(({ writable }) => {
      if (!controller.signal.aborted) setSourceWriteCheck({ id: sourceId, writable });
    }).catch(() => { if (!controller.signal.aborted) setSourceWriteCheck({ id: sourceId, writable: false }); });
    return () => controller.abort();
  }, [active, sourceId, canCheckWrite, manage, revision]);
  useEffect(() => {
    if (!active || !sourceId || !canCheckWrite) return;
    const controller = new AbortController();
    setPublicationState(undefined);
    void manage<{ publications: Record<string, Publication> }>("source-publications", sourceId, controller.signal).then(({ publications }) => {
      if (!controller.signal.aborted) setPublicationState({ id: sourceId, rows: publications });
    }).catch(() => { if (!controller.signal.aborted) setPublicationState({ id: sourceId }); });
    return () => controller.abort();
  }, [active, sourceId, canCheckWrite, revision, installRevision, manage]);

  useEffect(() => {
    if (!active || !sourceId || !officialId) return;
    const controller = new AbortController();
    setOfficialCatalog({});
    void manage<{ plugins: Entry[] }>("source-show", officialId, controller.signal).then(({ plugins }) => {
      if (!controller.signal.aborted) setOfficialCatalog({ entries: plugins });
    }).catch(error => {
      if (!controller.signal.aborted) setOfficialCatalog({ problem: sourceError(error) });
    });
    return () => controller.abort();
  }, [active, sourceId, officialId, mirrorOpen, revision, manage]);

  const choose = (value: string) => {
    if (value !== sourceId) {
      setCatalog({});
      setSourceWriteCheck(undefined);
      setPublicationState(undefined);
    }
    select(value);
  };
  const startAdd = () => { setAddress(""); setProblem(""); setCreating(false); setName(""); setAdding(true); };
  const apply = async (entry: Entry, action: "install" | "update" | "replace") => {
    if (!sourceId || locked) return;
    const key = sourceId + ":" + entry.id;
    const requestId = newPluginObservationId();
    setConfirm(undefined);
    setAttempt({ id: entry.id, requestId, sourceId });
    setFailures(previous => ({ ...previous, [key]: "" }));
    try {
      if (action === "update") await change(action, { id: entry.id }, requestId);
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
  const checking = canCheckWrite && publicationState?.id !== sourceId;
  const entries = new Map(catalog.entries?.map(entry => [entry.id, entry]));
  const rows = sourceId ? catalog.entries?.map(entry => {
    const installed = plugins.find(plugin => plugin.id === entry.id);
    const publication = webSource ? { available: true } : publications?.[entry.id];
    return { entry, installed, ...sourceRow(entry, installed, sourceId, publication, checking) };
  }).sort((a, b) => a.entry.name.localeCompare(b.entry.name, i18n.language)) : undefined;
  const query = filter.trim().toLocaleLowerCase();
  const visible = rows?.filter(({ entry }) => [entry.name, entry.description].some(value => value?.toLocaleLowerCase().includes(query)));
  const publishRows = plugins.flatMap<PublishRow>(({ id, name, version, source }) => {
    const publication = publications?.[id];
    if (!writable || !catalog.entries || source?.kind === "catalog" || !publication?.available) return [];
    const entry = entries.get(id);
    const label = entry ? comparison(entry, publication) : "New to this source";
    if (label === "In sync" || label === "Source is newer" || label === "Could not check original") return [];
    return [{ id, name: name ?? id, version, label, env: publication.env ?? [] }];
  }).sort((a, b) => a.name.localeCompare(b.name, i18n.language));
  // Conflicts and missing records require a direction chosen on the individual row.
  const publishable = publishRows.filter(item => item.label === "New to this source" || item.label === "This PC is newer");
  const selectedItems = publishable.filter(item => selection?.includes(item.id));
  const pendingPublish = applyProgress.find(item => item.sourceId === sourceId && item.action === "publish" &&
    item.finishedAt === undefined && !entries.has(item.target));
  const locked = busy || !!attempt || publishing || saving;
  const writeError = (error: unknown) => error instanceof PluginSourceError && error.code === "source_permission"
    ? i18n.t("Could not write to the folder. Ask the folder owner for permission.") : sourceError(error);
  const publish = async (items: PublishRow[]) => {
    if (!sourceId || locked) return;
    setPublishConfirm(undefined);
    setPublishing(true);
    setPublishFailure(undefined);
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
          if (entries.has(item.id)) setFailures(previous => ({ ...previous, [key]: writeError(error) }));
          else setPublishFailure(item.name + " · " + writeError(error));
          break;
        }
      }
    } finally {
      // One refresh per batch so the same origins are not read again for every published plugin.
      reload();
      setCleanupWarning(remainingBundles);
      setAttempt(undefined);
      setPublishing(false);
    }
  };
  const startPublish = (items: PublishRow[], button: HTMLButtonElement) => {
    setConfirm(undefined);
    setSelection(undefined);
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
    ...(active && publishFailure ? [{ id: "plugin-publish-error", severity: "error" as const, message: publishFailure }] : []),
    ...(active && cleanupWarning ? [{ id: "plugin-bundle-cleanup", severity: "warning" as const,
      message: i18n.t("The list was updated. Bundle files still in the folder: {{count}}.", { count: cleanupWarning }) }] : []),
  ]);
  const trustHint = i18n.t("This plugin runs with the Host OS permissions. Updates will not ask for trust again.");
  const receiveHint = confirm?.installed && <>
    {i18n.t("This replaces {{name}} on this PC. Settings and data are kept. Updates come from this source.", { name: confirm.installed.name ?? confirm.entry.name })}{" "}
    {confirm.installed.source?.kind === "local" ? i18n.t("The original folder will be disconnected.")
      : confirm.installed.source?.kind === "github" ? i18n.t("The GitHub repository will be disconnected.") : null}
  </>;
  return <div className="plugin-sources">
    {!error && !sources ? <Status tone="progress" variant="plain" label={i18n.t("Loading")} /> : null}
    {sources?.length === 0 ? <EmptyState title={i18n.t("No plugin sources yet")}
      description={i18n.t("Paste the folder path or web address provided by your organization.")}
      action={<Button ref={addButton} size="sm" onClick={startAdd}><Plus />{i18n.t("Add source…")}</Button>} /> : null}
    {source ? <>
      <div className="plugin-source-toolbar">
        <div className="plugin-source-field">
          <label className="type-helper" htmlFor={picker}>{i18n.t("Source address")}</label>
          <SelectControl ref={sourceSelect} id={picker} value={source.sourceId} title={source.path} disabled={saving || publishing}
            onValueChange={choose} aria-description={source.path} options={sources!.map(item => ({ value: item.sourceId, label: item.name ?? item.path }))} />
        </div>
        <div className="settings-actions">
          <Button ref={addButton} size="sm" variant="outline" disabled={locked} onClick={startAdd}>{i18n.t("Add source…")}</Button>
          <Button ref={refreshButton} size="sm" variant="outline" disabled={locked}
            onClick={() => { setCatalog({}); reload(); }}>{i18n.t("Refresh")}</Button>
          {writable && officialId ? <Button size="sm" variant="outline" disabled={locked}
            onClick={event => openMirror(event.currentTarget)}>{i18n.t("Import from official source…")}</Button> : null}
          <Button ref={removeButton} size="sm" variant="destructive" disabled={locked} onClick={() => {
            removedSource.current = false;
            setProblem("");
            setRemoving(source);
          }}>{i18n.t("Remove…")}</Button>
        </div>
      </div>
      <div className="plugin-source-info">
        <div className="plugin-source-location">
          <span className="type-helper plugin-source-address">{source.path}</span>
          <CopyButton key={source.sourceId} text={source.path} label={i18n.t("Copy source address")} iconOnly />
        </div>
        <span className="type-helper">{i18n.t(webSource ? "Web source" : "Folder source")}</span>
        <span className="plugin-status">
          <Status variant="plain" tone={checkingWrite ? "progress" : writable ? "ok" : "neutral"}
            label={i18n.t(checkingWrite ? "Checking…" : writable ? "Writable" : "Read-only")} />
          <Tooltip>
            <TooltipTrigger render={<Button size="icon-sm" variant="ghost"
              aria-label={i18n.t("Source write status details")} aria-description={i18n.t(writeHint)} />}><Info /></TooltipTrigger>
            <TooltipContent>{i18n.t(writeHint)}</TooltipContent>
          </Tooltip>
        </span>
        {writable && <Button size="sm" variant="outline" disabled={locked} onClick={event => {
          publishButton.current = event.currentTarget;
          setSelection([]);
        }}>{i18n.t("Publish my plugins…")}</Button>}
      </div>
      {catalog.problem ? <InPlaceStatus tone="error">{catalog.problem}</InPlaceStatus> : null}
      {!catalog.entries && !catalog.problem ? <Status tone="progress" variant="plain" label={i18n.t("Loading")} /> : null}
      {rows?.length ? <div className="plugin-source-field plugin-source-filter">
        <label className="type-helper" htmlFor={filterId}>{i18n.t("Filter plugins")}</label>
        <Input ref={filterInput} id={filterId} value={filter} onChange={event => setFilter(event.target.value)} />
      </div> : null}
      {pendingPublish && <div>{plugins.find(plugin => plugin.id === pendingPublish.target)?.name ?? pendingPublish.target}
        <PluginApplySteps progress={pendingPublish} /></div>}
      {rows?.length === 0 ? <EmptyState title={i18n.t("This source has no plugins")} />
        : visible?.length === 0 ? <EmptyState title={i18n.t("No plugins match the filter")} /> : null}
      {visible?.length ? <SectionCard>
        {visible.map(({ entry, installed, label, action, detail }) => {
          const { id, name } = entry;
          const local = attempt?.id === id && attempt.sourceId === sourceId ? attempt : undefined;
          const progress = applyProgress.find(item => item.sourceId === sourceId && item.target === id &&
            ["install", "update", "publish", "reload"].includes(item.action) && (!local || item.requestId === local.requestId));
          const progressVisible = progress && (progress.error || progress.finishedAt === undefined);
          const failure = failures[sourceId + ":" + id];
          const none = i18n.t("No version");
          const version = installed ? i18n.t("Source {{source}} · This PC {{local}}", { source: entry.version ?? none, local: installed.version ?? none })
            : entry.version ? i18n.t("Version {{version}}", { version: entry.version }) : none;
          const officialEntry = officialEntries.get(id);
          const differs = officialEntry && officialEntry.sha256 !== entry.sha256;
          const hints = [detail, entry.description, officialEntry && i18n.t(differs ? "New version in official source" : "Matches official source"),
            differs && writable && i18n.t("Importing again replaces this bundle with the official version."),
            action === "publish" && writable && i18n.t("This replaces the copy in the source. Others will get this version.")].filter(Boolean);
          const item = publishRows.find(item => item.id === id);
          const primary = action === "match" && !item ? (checkingWrite ? undefined : "get")
            : action === "publish" && !item ? undefined : action;
          const tone = label === "Checking…" ? "progress" : label === "Installed" || label === "In sync" ? "ok"
            : label === "Not installed" || label === "No publish record" ? "neutral" : "warning";
          return <section key={id} aria-label={name}>
            <Row label={<PluginHeading client={client} plugin={id} name={name} icon={entry.icon} />} description={<>
              <div>{version}</div>
              {progressVisible
                ? <PluginApplySteps progress={progress} errorText={progress.error ? failure || pluginSourceError(progress.code, progress.reason) : undefined} catalog />
                : local ? <Status variant="plain" tone="progress" label={i18n.t(publishing ? "Publishing…" : "Applying…")} />
                  : failure ? <div className="plugin-apply-error" role="alert">{failure}</div> : null}
            </>}>
              {hints.length ? <Tooltip>
                <TooltipTrigger render={<span tabIndex={0} aria-description={hints.join(" ")} />}>
                  <Status variant="plain" tone={tone} label={i18n.t(label)} />
                </TooltipTrigger>
                <TooltipContent><span>{hints.join(" ")}</span></TooltipContent>
              </Tooltip> : <Status variant="plain" tone={tone} label={i18n.t(label)} />}
              {primary && <Button size="sm" variant="outline" disabled={locked}
                aria-description={primary === "publish" ? i18n.t("This replaces the copy in the source. Others will get this version.") : undefined}
                aria-label={i18n.t(primary === "update" ? "Update {{name}}" : primary === "get" ? "Get {{name}} from this source"
                  : primary === "match" ? "Sync {{name}}…" : primary === "publish" ? "Publish {{name}}" : "Install {{name}}", { name })}
                onClick={event => {
                  if (primary === "update") void apply(entry, "update");
                  else if (primary === "publish" && item) startPublish([item], event.currentTarget);
                  else {
                    installButton.current = event.currentTarget;
                    setConfirm({ entry, installed, match: primary === "match" ? item : undefined });
                  }
                }}>{i18n.t(primary === "update" ? "Update" : primary === "get" ? "Get…" : primary === "match" ? "Sync…"
                  : primary === "publish" ? "Publish plugin" : "Install")}</Button>}
              {writable && <SourceMenu name={name} disabled={locked}
                onMirror={differs ? trigger => openMirror(trigger, id) : undefined}
                onUnpublish={trigger => { setProblem(""); setUnpublishTarget({ entry, sourceId: source.sourceId, trigger }); }} />}
            </Row>
          </section>;
        })}
      </SectionCard> : null}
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
        {/* The Host's own folder picker lists any folder the Host can reach, including mapped drives and typed UNC paths. */}
        <FolderDialog open={choosingFolder} client={client} title={i18n.t("Choose folder")} selectOnly initialPath={/^(?:[a-z]:[\\/]|\\\\|\/)/i.test(address.trim()) ? address.trim() : ""}
          returnFocus={chooseFolderButton} preserveOutsideFocus onClose={() => setChoosingFolder(false)}
          onOpen={async folder => { setAddress(folder); setProblem(""); return ""; }} />
      </DialogContent>
    </Dialog>
    <Dialog open={!!selection} onOpenChange={open => { if (!open) setSelection(undefined); }}>
      <DialogContent className="plugin-source-add-dialog" showCloseButton={false} initialFocus={cancelPublish} finalFocus={publishButton}>
        <DialogHeader><DialogTitle>{i18n.t("Publish my plugins")}</DialogTitle>
          <DialogDescription className="plugin-source-address">{i18n.t("Publishing to {{source}} replaces listed copies. Others can install this version.", { source: source?.name ?? source?.path ?? "" })}</DialogDescription>
        </DialogHeader>
        {checking || !catalog.entries && !catalog.problem ? <Status variant="plain" tone="progress" label={i18n.t("Checking…")} />
          : !publications || catalog.problem ? <InPlaceStatus tone="error">{catalog.problem ?? i18n.t("Could not check original")}</InPlaceStatus>
          : !publishable.length ? <EmptyState title={i18n.t("No new or locally changed plugins to publish")} />
          : <fieldset className="plugin-mirror-choices">
            <legend className="sr-only">{i18n.t("Publish my plugins")}</legend>
            <label className="plugin-mirror-choice">
              <input type="checkbox" checked={selectedItems.length === publishable.length}
                onChange={event => setSelection(event.target.checked ? publishable.map(item => item.id) : [])} />
              {i18n.t("Select all plugins")}
            </label>
            <SectionCard>
              {publishable.map(item => <label className="plugin-mirror-choice plugin-publish-choice" key={item.id}>
                <input type="checkbox" checked={selection?.includes(item.id) ?? false} onChange={event => {
                  setSelection(event.target.checked ? [...selection!, item.id] : selection!.filter(id => id !== item.id));
                }} />
                <span>{item.name} <span className="type-helper">{item.version}</span></span>
                <span className="type-helper">{i18n.t(item.label)}</span>
              </label>)}
            </SectionCard>
          </fieldset>}
        <DialogFooter>
          <Button ref={cancelPublish} size="sm" variant="outline" onClick={() => setSelection(undefined)}>{i18n.t("Cancel")}</Button>
          <Button size="sm" disabled={locked || !selectedItems.length}
            onClick={() => startPublish(selectedItems, publishButton.current!)}>{i18n.t("Publish selected ({{count}})", { count: selectedItems.length })}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={!!publishConfirm} onOpenChange={open => { if (!open) setPublishConfirm(undefined); }}>
      <DialogContent showCloseButton={false} initialFocus={cancelPublish}
        preserveOutsideFocus={() => !!publishButton.current && !publishButton.current.disabled}
        finalFocus={() => publishButton.current?.isConnected && !publishButton.current.disabled ? publishButton.current : filterInput.current ?? refreshButton.current ?? true}>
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
      <DialogContent className="plugin-source-add-dialog" showCloseButton={false} initialFocus={cancelInstall}
        preserveOutsideFocus={() => !!installButton.current?.isConnected && !installButton.current.disabled} finalFocus={() => {
        const button = installButton.current;
        return (button?.isConnected && !button.disabled ? button : filterInput.current ?? refreshButton.current) ?? true;
      }}>
        <DialogHeader>
          <DialogTitle>{i18n.t(confirm?.match ? "Which copy of {{name}} should you keep?" : confirm?.installed
            ? "Trust and get from this source?" : "Trust and install {{name}}?", { name: confirm?.entry.name ?? "" })}</DialogTitle>
          <DialogDescription>
            {confirm?.match ? i18n.t(confirm.match.label === "Both changed" ? "Both copies changed since you last published."
              : "There is no publish record on this PC to compare with.") : confirm?.installed
              ? <>{receiveHint}<br />{trustHint}</> : trustHint}
          </DialogDescription>
        </DialogHeader>
        {confirm?.match && <SectionCard>
          <label className="plugin-mirror-choice plugin-sync-choice">
            <input type="radio" name="sync" checked={!confirm.publish} onChange={() => setConfirm({ ...confirm, publish: false })} />
            <span>{i18n.t("Get from this source")}<span className="block type-helper">{receiveHint}</span></span>
          </label>
          <label className="plugin-mirror-choice plugin-sync-choice">
            <input type="radio" name="sync" checked={!!confirm.publish} onChange={() => setConfirm({ ...confirm, publish: true })} />
            <span>{i18n.t("Publish my copy")}<span className="block type-helper">{i18n.t("This replaces the copy in the source. Others will get this version.")}</span></span>
          </label>
        </SectionCard>}
        {confirm?.match && <div className="type-helper">{i18n.t("If you get this plugin, it runs with the Host OS permissions. Updates will not ask for trust again.")}</div>}
        <DialogFooter>
          <Button ref={cancelInstall} size="sm" variant="outline" onClick={() => setConfirm(undefined)}>{i18n.t("Cancel")}</Button>
          <Button size="sm" disabled={locked} onClick={() => {
            if (confirm?.publish && confirm.match) startPublish([confirm.match], installButton.current!);
            else if (confirm) void apply(confirm.entry, confirm.installed ? "replace" : "install");
          }}>
            {i18n.t(confirm?.publish ? "Publish plugin" : confirm?.installed ? "Get from this source" : "Trust and install")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}

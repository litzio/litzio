import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Info, Plus } from "lucide-react";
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
import { PluginSourceError, type Plugin, type usePlugins } from "./plugin-state.ts";
import { PluginApplySteps } from "./PluginApplySteps.tsx";
import { FieldError, Notice } from "./ui/primitives.tsx";

type Source = { sourceId: string; path: string };
type Entry = { id: string; name: string; description?: string; version: string | null; sha256: string; compatible: boolean; code?: string; minSdkVersion?: string; minHostVersion?: string };

export function sourceName(path: string, sources: Source[]) {
  const folderName = (value: string) => value.split(/[\\/]/).filter(Boolean).at(-1) ?? value;
  const name = folderName(path);
  return sources.some(source => source.path !== path && folderName(source.path) === name) ? path : name;
}

function sourceError(error: unknown) {
  switch (error instanceof PluginSourceError ? error.code : undefined) {
    case "invalid_source_path": return i18n.t("Enter an absolute folder path.");
    case "source_permission": return i18n.t("Access denied. Check your permissions for the folder.");
    case "source_timeout": return i18n.t("The source took too long to respond.");
    case "invalid_catalog": return i18n.t("The plugin list is damaged or uses an unsupported format.");
    case "catalog_missing": return i18n.t("The folder does not contain a plugin list.");
    case "bundle_missing": return i18n.t("The plugin bundle is missing from the source.");
    case "bundle_hash_mismatch": return i18n.t("The bundle does not match the source list.");
    case "platform_mismatch":
    case "sdk_version_required":
    case "host_version_required": return i18n.t("The bundle is incompatible with this PC.");
    case "source_changed": return i18n.t("The bundle changed. Refresh the list and try again.");
    case "plugin_already_registered": return i18n.t("This plugin is already installed.");
    case "source_unavailable":
    case "source_not_added": return i18n.t("Could not reach the source. Check the folder connection.");
    default: return i18n.t("The plugin operation failed. Try again.");
  }
}

export function usePluginSources() {
  const client = useHostClient();
  const [state, setState] = useState<{ sources?: Source[]; error?: string }>({});
  const manage = useCallback(async <T,>(action: string, source?: string, signal?: AbortSignal): Promise<T> => {
    const response = await client.request("/api/plugins", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, source }), signal,
    });
    const value = await response.json();
    if (!response.ok || value.receipt?.outcome !== "success") throw new PluginSourceError(value.code, value.error);
    return value;
  }, [client]);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await manage<{ sources: Source[] }>("source-list", undefined, signal);
      if (!signal?.aborted) setState(result);
    } catch (error) {
      if (!signal?.aborted) setState({ error: sourceError(error) });
    }
  }, [manage]);
  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);
  return { ...state, refresh, manage };
}

export function PluginSources({ registry, plugins, applyProgress, change, busy }: {
  registry: ReturnType<typeof usePluginSources>;
  busy: boolean;
} & Pick<ReturnType<typeof usePlugins>, "plugins" | "applyProgress" | "change">) {
  const { sources, error, manage, refresh } = registry;
  const [selected, select] = useState("");
  const source = sources?.find(item => item.sourceId === selected) ?? sources?.[0];
  const [revision, setRevision] = useState(0);
  const [catalog, setCatalog] = useState<{ entries?: Entry[]; problem?: string }>({});
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);
  const [address, setAddress] = useState("");
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirm, setConfirm] = useState<Entry>();
  const [applying, setApplying] = useState(false);
  const [attempt, setAttempt] = useState<{ id: string; requestId: string; sourceId: string; problem?: string }>();
  const field = useId(), picker = useId(), filterId = useId();
  const addButton = useRef<HTMLButtonElement>(null), removeButton = useRef<HTMLButtonElement>(null);
  const cancelInstall = useRef<HTMLButtonElement>(null), installButton = useRef<HTMLButtonElement>(null);
  const sourceId = source?.sourceId;
  const check = useRef(change);
  check.current = change;
  const installedForSource = JSON.stringify(plugins.filter(p => p.source?.kind === "catalog" && p.source.sourceId === sourceId).map(p => p.id));
  const reload = () => setRevision(value => value + 1);
  useEffect(() => {
    setCatalog({});
    if (!sourceId) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      try {
        const { plugins: entries } = await manage<{ plugins: Entry[] }>("source-show", sourceId, signal);
        const ids: string[] = JSON.parse(installedForSource);
        for (const id of ids) {
          if (signal.aborted) return;
          await check.current("check-updates", { id });
        }
        if (!signal.aborted) setCatalog({ entries });
      } catch (error) {
        if (!signal.aborted) setCatalog({ problem: sourceError(error) });
      }
    })();
    return () => controller.abort();
  }, [sourceId, revision, manage, installedForSource]);

  const choose = (value: string) => { setCatalog({}); select(value); };
  const startAdd = () => { setAddress(""); setProblem(""); setAdding(true); };
  const apply = async (entry: Entry, installed?: Plugin) => {
    if (!sourceId) return;
    const requestId = crypto.randomUUID();
    setConfirm(undefined);
    setAttempt({ id: entry.id, requestId, sourceId });
    setApplying(true);
    try {
      await change(installed ? "update" : "install", installed
        ? { id: installed.id }
        : { id: entry.id, source: sourceId, sha256: entry.sha256 }, requestId);
      setAttempt(undefined);
      if (installed) reload();
    } catch (error) {
      setAttempt({ id: entry.id, requestId, sourceId, problem: sourceError(error) });
    } finally { setApplying(false); }
  };

  const query = filter.trim().toLocaleLowerCase();
  const visible = catalog.entries?.filter(entry => [entry.name, entry.description].some(value => value?.toLocaleLowerCase().includes(query)))
    .sort((a, b) => a.name.localeCompare(b.name, i18n.language));
  const locked = busy || applying;
  return <div className="plugin-sources">
    {error ? <Notice tone="error">{error} <Button size="sm" variant="outline" onClick={() => void refresh()}>{i18n.t("Retry")}</Button></Notice> :
      !sources ? <Status tone="progress" variant="plain" label={i18n.t("Loading")} /> : null}
    {sources?.length === 0 ? <EmptyState title={i18n.t("No plugin sources yet")}
      description={i18n.t("Paste the folder path provided by your organization.")}
      action={<Button ref={addButton} size="sm" onClick={startAdd}><Plus />{i18n.t("Add source…")}</Button>} /> : null}
    {source ? <>
      <div className="plugin-source-toolbar">
        <div className="plugin-source-field">
          <label className="type-helper" htmlFor={picker}>{i18n.t("Source folder")}</label>
          <SelectControl id={picker} value={source.sourceId} title={source.path} disabled={locked}
            onValueChange={choose} options={sources!.map(item => ({ value: item.sourceId, label: sourceName(item.path, sources!) }))} />
        </div>
        <div className="settings-actions">
          <Button ref={addButton} size="sm" variant="outline" disabled={locked} onClick={startAdd}>{i18n.t("Add source…")}</Button>
          <Button size="sm" variant="outline" disabled={locked} onClick={() => { setCatalog({}); reload(); }}>{i18n.t("Refresh")}</Button>
          <Button ref={removeButton} size="sm" variant="destructive" disabled={locked} onClick={() => { setProblem(""); setRemoving(true); }}>{i18n.t("Remove source…")}</Button>
        </div>
      </div>
      {catalog.problem ? <Notice tone="error">{catalog.problem}</Notice> : null}
      {!catalog.entries && !catalog.problem ? <Status tone="progress" variant="plain" label={i18n.t("Loading")} /> : null}
      {catalog.entries?.length === 0 ? <EmptyState title={i18n.t("This source has no plugins")} /> : null}
      {catalog.entries?.length ? <>
        <div className="plugin-source-filter plugin-source-field">
          <label className="type-helper" htmlFor={filterId}>{i18n.t("Filter plugins")}</label>
          <Input id={filterId} value={filter} onChange={event => setFilter(event.target.value)} />
        </div>
        {visible?.length === 0 ? <EmptyState title={i18n.t("No plugins match the filter")} /> : null}
        <div>
          {visible?.map(entry => {
            const installed = plugins.find(plugin => plugin.id === entry.id);
            const sameSource = installed?.source?.kind === "catalog" && installed.source.sourceId === sourceId;
            const update = sameSource && installed.update?.available && !installed.update.error;
            const relevant = attempt?.id === entry.id && attempt.sourceId === sourceId ? attempt : undefined;
            const progress = relevant && applyProgress.find(item => item.requestId === relevant.requestId);
            const detail = !entry.compatible ? compatibilityHint(entry) : installed && !sameSource ? i18n.t("Installed from another source.") : undefined;
            const version = i18n.t(entry.version ? "Version {{version}}" : "No version", { version: entry.version ?? "" });
            return <section key={entry.id} aria-label={entry.name}>
              <Row label={entry.name} description={<>
                <div className="plugin-source-meta">
                  <span>{version}</span>
                  {entry.description ? <>
                    <span aria-hidden="true">·</span>
                    <Tooltip><TooltipTrigger render={<span className="plugin-source-description" tabIndex={0} />}>{entry.description}</TooltipTrigger>
                      <TooltipContent>{entry.description}</TooltipContent></Tooltip>
                  </> : null}
                </div>
                {progress && (progress.error || progress.finishedAt === undefined)
                  ? <PluginApplySteps progress={progress} errorText={relevant?.problem ?? (progress.error ? i18n.t("The plugin operation failed. Try again.") : undefined)} catalog />
                  : relevant?.problem ? <div className="plugin-apply-error" role="alert">{relevant.problem}</div>
                    : relevant && applying ? <Status variant="plain" tone="progress" label={i18n.t("Applying…")} /> : null}
              </>}>
                <span className="plugin-status">
                  <Status variant="plain" tone={!entry.compatible || update ? "warning" : installed ? "ok" : "neutral"}
                    label={i18n.t(!entry.compatible ? "Unavailable on this PC" : update ? "Update available" : installed ? "Installed" : "Not installed")} />
                  {detail ? <Tooltip><TooltipTrigger render={<Button size="icon-sm" variant="ghost" aria-label={i18n.t("Plugin status details")} aria-description={detail} />}><Info /></TooltipTrigger>
                    <TooltipContent>{detail}</TooltipContent></Tooltip> : null}
                </span>
                {entry.compatible && (update || !installed) ?
                  <Button size="sm" variant="outline" disabled={locked}
                    aria-label={i18n.t(update ? "Update {{name}}" : "Install {{name}}", { name: entry.name })}
                    onClick={event => {
                      if (installed) void apply(entry, installed);
                      else { installButton.current = event.currentTarget; setConfirm(entry); }
                    }}>{i18n.t(update ? "Update" : "Install")}</Button> : null}
              </Row>
            </section>;
          })}
        </div>
      </> : null}
    </> : null}
    <Dialog open={adding} onOpenChange={open => { if (!open && !saving) setAdding(false); }}>
      <DialogContent className="plugin-source-add-dialog" showCloseButton={false} finalFocus={addButton}>
        <DialogHeader><DialogTitle>{i18n.t("Add plugin source")}</DialogTitle>
          <DialogDescription>{i18n.t("Plugins from this source run on this PC with your permissions. You will confirm each plugin when you install it.")}</DialogDescription></DialogHeader>
        <form className="plugin-source-form" onSubmit={async event => {
          event.preventDefault();
          setSaving(true); setProblem("");
          try {
            const result = await manage<{ source: Source }>("source-add", address.trim());
            await refresh();
            choose(result.source.sourceId); reload(); setAdding(false);
          } catch (error) { setProblem(sourceError(error)); }
          finally { setSaving(false); }
        }}>
          <div className="plugin-source-field">
            <label className="type-body" htmlFor={field}>{i18n.t("Folder path")}</label>
            <Input id={field} value={address} disabled={saving} autoComplete="off" placeholder={String.raw`\\서버\공유\plugins`}
              aria-invalid={!!problem} aria-describedby={problem ? field + "-error" : undefined}
              onChange={event => { setAddress(event.target.value); setProblem(""); }} />
            <FieldError id={field + "-error"}>{problem}</FieldError>
          </div>
          <DialogFooter>
            <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => setAdding(false)}>{i18n.t("Cancel")}</Button>
            <Button type="submit" size="sm" disabled={saving || !address.trim()}>{i18n.t(saving ? "Adding…" : "Add")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    {removing && source ? <DangerConfirmation
      title={i18n.t("Remove plugin source?")} description={<>{source.path}<br />{i18n.t("Installed plugins keep working. Add this source again to get updates.")}</>}
      action={i18n.t("Remove")} pending={saving} error={problem} returnFocus={removeButton}
      onClose={() => setRemoving(false)} onConfirm={async () => {
        setSaving(true); setProblem("");
        try { await manage("source-remove", source.sourceId); setCatalog({}); await refresh(); setRemoving(false); }
        catch (error) { setProblem(sourceError(error)); }
        finally { setSaving(false); }
      }} /> : null}
    <Dialog open={!!confirm} onOpenChange={open => { if (!open) setConfirm(undefined); }}>
      <DialogContent showCloseButton={false} initialFocus={cancelInstall} finalFocus={() => installButton.current?.disabled ? false : installButton.current ?? true}>
        <DialogHeader><DialogTitle>{i18n.t("Trust and install {{name}}?", { name: confirm?.name ?? "" })}</DialogTitle>
          <DialogDescription>{i18n.t("This plugin runs with the Host OS permissions. Updates will not ask for trust again.")}</DialogDescription></DialogHeader>
        <DialogFooter>
          <Button ref={cancelInstall} size="sm" variant="outline" onClick={() => setConfirm(undefined)}>{i18n.t("Cancel")}</Button>
          <Button size="sm" disabled={locked} onClick={() => { if (confirm) void apply(confirm); }}>{i18n.t("Trust and install")}</Button>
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

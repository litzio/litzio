import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Ellipsis, Info, Plus } from "lucide-react";
import { Button } from "./components/ui/button.tsx";
import { DangerConfirmation } from "./components/ui/danger-confirmation.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./components/ui/dialog.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./components/ui/dropdown-menu.tsx";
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

type Source = { sourceId: string; path: string; name?: string };
type Entry = { id: string; name: string; description?: string; version: string | null; sha256: string; compatible: boolean; code?: string; minSdkVersion?: string; minHostVersion?: string };

export function pluginSourceError(code?: string) {
  switch (code) {
    case "invalid_source_path": return i18n.t("Enter an absolute folder path.");
    case "source_permission": return i18n.t("Access denied. Ask the folder owner for read access.");
    case "source_missing": return i18n.t("Folder not found. Check the path and try again.");
    case "source_timeout": return i18n.t("The source did not respond. Check the connection and refresh.");
    case "invalid_catalog": return i18n.t("The plugin list is unreadable. Ask the source owner to republish it.");
    case "catalog_missing": return i18n.t("No plugin list found. Check the folder or ask the source owner.");
    case "bundle_missing": return i18n.t("The plugin bundle is missing. Ask the source owner to republish it.");
    case "bundle_hash_mismatch": return i18n.t("The bundle differs from the list. Ask the source owner to republish it.");
    case "platform_mismatch": return i18n.t("This bundle does not run on this PC. Ask for a compatible bundle.");
    case "sdk_version_required":
    case "host_version_required": return i18n.t("This bundle requires a newer Litzio version.");
    case "plugin_not_listed":
    case "source_changed": return i18n.t("The bundle changed. Refresh the list and try again.");
    case "plugin_already_registered": return i18n.t("This plugin is already installed.");
    case "source_not_added": return i18n.t("Add this source again to get updates.");
    case "source_moved":
    case "source_unavailable": return i18n.t("Could not reach the source. Check the folder path and connection.");
    default: return i18n.t("The plugin operation failed. Try again.");
  }
}
const sourceError = (error: unknown) => pluginSourceError(error instanceof PluginSourceError ? error.code : undefined);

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
  const rememberName = useCallback((id: string, name?: string) => {
    setState(previous => {
      if (!previous.sources?.some(source => source.sourceId === id && source.name !== name)) return previous;
      return { ...previous, sources: previous.sources.map(source => source.sourceId === id ? { ...source, name } : source) };
    });
  }, []);
  return { ...state, refresh, manage, rememberName };
}

export function PluginSources({ registry, plugins, applyProgress, change, busy, active }: {
  registry: ReturnType<typeof usePluginSources>;
  busy: boolean;
  active: boolean;
} & Pick<ReturnType<typeof usePlugins>, "plugins" | "applyProgress" | "change">) {
  const { sources, error, manage, refresh, rememberName } = registry;
  const [selected, select] = useState("");
  const applyingSourceId = applyProgress.find(item => item.sourceId && item.finishedAt === undefined)?.sourceId;
  const source = sources?.find(item => item.sourceId === (selected || applyingSourceId)) ?? sources?.[0];
  const [revision, setRevision] = useState(0);
  const [catalog, setCatalog] = useState<{ entries?: Entry[]; problem?: string }>({});
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);
  const [address, setAddress] = useState("");
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirm, setConfirm] = useState<Entry>();
  const [attempt, setAttempt] = useState<{ id: string; requestId: string; sourceId: string }>();
  const [failures, setFailures] = useState<Record<string, string>>({});
  const field = useId(), picker = useId(), filterId = useId();
  const addButton = useRef<HTMLButtonElement>(null), sourceMenu = useRef<HTMLButtonElement>(null);
  const cancelInstall = useRef<HTMLButtonElement>(null), installButton = useRef<HTMLButtonElement>(null);
  const filterInput = useRef<HTMLInputElement>(null);
  const sourceId = source?.sourceId;
  const reload = () => setRevision(value => value + 1);
  useEffect(() => {
    // Keep the automatically shown source available after its progress finishes.
    if (active && !selected && sourceId && sourceId === applyingSourceId) select(sourceId);
  }, [active, selected, sourceId, applyingSourceId]);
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

  const choose = (value: string) => {
    if (value !== sourceId) setCatalog({});
    select(value);
  };
  const startAdd = () => { setAddress(""); setProblem(""); setAdding(true); };
  const apply = async (entry: Entry, installed?: Plugin) => {
    if (!sourceId || locked) return;
    const key = sourceId + ":" + entry.id;
    const requestId = crypto.randomUUID();
    setConfirm(undefined);
    setAttempt({ id: entry.id, requestId, sourceId });
    setFailures(previous => ({ ...previous, [key]: "" }));
    try {
      await change(installed ? "update" : "install", installed
        ? { id: installed.id }
        : { id: entry.id, source: sourceId, sha256: entry.sha256 }, requestId);

    } catch (error) {
      setFailures(previous => ({ ...previous, [key]: sourceError(error) }));
    } finally { setAttempt(undefined); }
  };

  const query = filter.trim().toLocaleLowerCase();
  const visible = catalog.entries?.filter(entry => [entry.name, entry.description].some(value => value?.toLocaleLowerCase().includes(query)))
    .sort((a, b) => a.name.localeCompare(b.name, i18n.language));
  const locked = busy || !!attempt;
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
          <SelectControl id={picker} value={source.sourceId} title={source.path} disabled={saving}
            onValueChange={choose} aria-description={source.path} options={sources!.map(item => ({ value: item.sourceId, label: item.name ?? item.path }))} />
        </div>
        <div className="settings-actions">
          <Button ref={addButton} size="sm" variant="outline" disabled={locked} onClick={startAdd}>{i18n.t("Add source…")}</Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button ref={sourceMenu} size="icon-sm" variant="ghost" disabled={locked}
              aria-label={i18n.t("Plugin source actions")} />}><Ellipsis aria-hidden="true" /></DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onClick={() => { setCatalog({}); reload(); }}>{i18n.t("Refresh")}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => { setProblem(""); setRemoving(true); }}>{i18n.t("Remove source…")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {catalog.problem ? <Notice tone="error">{catalog.problem}</Notice> : null}
      {!catalog.entries && !catalog.problem ? <Status tone="progress" variant="plain" label={i18n.t("Loading")} /> : null}
      {catalog.entries?.length === 0 ? <EmptyState title={i18n.t("This source has no plugins")} /> : null}
      {catalog.entries?.length ? <>
        <div className="plugin-source-filter plugin-source-field">
          <label className="type-helper" htmlFor={filterId}>{i18n.t("Filter plugins")}</label>
          <Input ref={filterInput} id={filterId} value={filter} onChange={event => setFilter(event.target.value)} />
        </div>
        {visible?.length === 0 ? <EmptyState title={i18n.t("No plugins match the filter")} /> : null}
        <div>
          {visible?.map(entry => {
            const installed = plugins.find(plugin => plugin.id === entry.id);
            const sameSource = installed?.source?.kind === "catalog" && installed.source.sourceId === sourceId;
            const update = sameSource && entry.compatible && !!installed.catalogSha256 && installed.catalogSha256 !== entry.sha256;
            const local = attempt?.id === entry.id && attempt.sourceId === sourceId ? attempt : undefined;
            const progress = applyProgress.find(item => item.sourceId === sourceId && item.target === entry.id &&
              (item.action === "install" || item.action === "update") && (!local || item.requestId === local.requestId));
            const progressVisible = progress && (progress.error || progress.finishedAt === undefined);
            const failure = failures[sourceId + ":" + entry.id];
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
                {progressVisible
                  ? <PluginApplySteps progress={progress} errorText={progress.error ? pluginSourceError(progress.code) : undefined} catalog />
                  : local ? <Status variant="plain" tone="progress" label={i18n.t("Applying…")} />
                    : failure && !progress ? <div className="plugin-apply-error" role="alert">{failure}</div> : null}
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
            <Input id={field} value={address} disabled={saving} autoComplete="off" placeholder={i18n.t("Plugin source path example")}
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
      title={i18n.t("Remove plugin source?")} description={<><span title={source.path}>{source.name ?? source.path}</span><br />{i18n.t("Installed plugins keep working. Add this source again to get updates.")}</>}
      action={i18n.t("Remove")} pending={saving} error={problem} returnFocus={sourceMenu}
      onClose={() => setRemoving(false)} onConfirm={async () => {
        setSaving(true); setProblem("");
        try { await manage("source-remove", source.sourceId); setCatalog({}); await refresh(); setRemoving(false); }
        catch (error) { setProblem(sourceError(error)); }
        finally { setSaving(false); }
      }} /> : null}
    <Dialog open={!!confirm} onOpenChange={open => { if (!open) setConfirm(undefined); }}>
      <DialogContent showCloseButton={false} initialFocus={cancelInstall} finalFocus={() => installButton.current?.disabled ? filterInput.current ?? true : installButton.current ?? true}>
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

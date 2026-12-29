import { useCallback, useEffect, useState } from "react";
import type { MissingPluginBundleReason } from "../shared/plugin-apply-progress.ts";
import { useHostClient } from "./host-context.tsx";
import { i18n } from "./i18n.ts";
import { PluginSourceError } from "./plugin-state.ts";

export type Source = { sourceId: string; path: string; name?: string; official?: true };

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
export const sourceError = (error: unknown) => error instanceof PluginSourceError ? pluginSourceError(error.code, error.reason) : pluginSourceError();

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

export type Entry = { extensions?: string[]; id: string; name: string; description?: string; icon?: string; version: string | null; sha256: string; compatible: boolean; code?: string; minSdkVersion?: string; minHostVersion?: string };

export function compatibilityHint(entry: Entry) {
  if (entry.code === "sdk_version_required" && entry.minSdkVersion) return i18n.t("Requires plugin SDK {{version}} or later.", { version: entry.minSdkVersion });
  if (entry.code === "host_version_required" && entry.minHostVersion) return i18n.t("Requires Litzio {{version}} or later.", { version: entry.minHostVersion });
  return i18n.t("This bundle was built for a different operating system or processor.");
}

type Catalog = { entries?: Entry[]; problem?: string };
type Registry = ReturnType<typeof usePluginSources>;

/** Read each source independently, both for the sidebar and for the selected source in management. */
function useReadCatalogs({ manage, rememberName }: Registry, sourceIds: string[], revision: number, receive: (id: string, catalog: Catalog) => void) {
  const ids = JSON.stringify(sourceIds);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    for (const id of JSON.parse(ids) as string[]) {
      void manage<{ plugins: Entry[]; name?: string }>("source-show", id, signal).then(({ plugins, name }) => {
        if (signal.aborted) return;
        rememberName(id, name);
        receive(id, { entries: plugins });
      }, error => { if (!signal.aborted) receive(id, { problem: sourceError(error) }); });
    }
    return () => controller.abort();
  }, [ids, revision, manage, rememberName, receive]);
}

export function usePluginCatalog(registry: Registry, active: boolean, sourceId?: string, revision = 0) {
  const [catalog, setCatalog] = useState<Catalog>({});
  const receive = useCallback((_id: string, next: Catalog) => setCatalog(next), []);
  useReadCatalogs(registry, active && sourceId ? [sourceId] : [], revision, receive);
  return { catalog, setCatalog };
}

export function useSidebarCatalogs(registry: Registry, active: boolean) {
  const [catalogs, setCatalogs] = useState(new Map<string, Catalog>());
  const [revision, reload] = useState(0);
  const receive = useCallback((id: string, next: Catalog) => setCatalogs(previous => new Map(previous).set(id, next)), []);
  useReadCatalogs(registry, active ? registry.sources?.map(source => source.sourceId) ?? [] : [], revision, receive);
  return { catalogs, reload: () => reload(value => value + 1) };
}

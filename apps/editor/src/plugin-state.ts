import { PluginSettingsError } from "../shared/plugin-settings-error.ts";
import { PluginArtifactChangedError } from "../shared/plugin-artifact-error.ts";
import type { PluginActivation, PluginActivationFailure } from "../shared/plugin-activation.ts";
import type { MissingPluginBundleReason, PluginApplyProgress } from "../shared/plugin-apply-progress.ts";
import { useEffect, useRef, useState } from "react";
import { useHostClient } from "./host-context.tsx";
import type { PluginStatus } from "@litzio/plugin-sdk";
type SecretStatus = { supported: boolean; declarations: { id: string; title: string; description?: string; configured: boolean; error?: string }[] };
export type Plugin = { installationId?: string; catalogSha256?: string; registrationId?: string; iconDigest?: string; iconName?: string; healthCheck?: string; secrets?: SecretStatus; id: string; name?: string; version?: string | null; description?: string; digest?: string; trusted?: boolean; enabled: boolean; running: boolean; error?: string; artifactChanged?: true; activation?: PluginActivation; activationFailure?: PluginActivationFailure; activationFailedAtStartup?: true; update?: { currentVersion: string | null; sourceVersion: string | null; available: boolean; track?: "release" | "branch"; error?: string; code?: string }; source?: { kind: "catalog"; sourceId: string } | { kind: "local" } | { kind: "github"; url: string; path?: string; track?: "release" | "branch"; local: boolean }; status?: PluginStatus | null; settings?: Record<string, unknown>; settingsSchema?: { properties?: Record<string, { type?: string; title?: string; description?: string }> } };

export function newPluginObservationId(): string {
  // The Host expects a UUID, including when the browser is on non-loopback HTTP.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // Version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC variant
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export function usePlugins(active = true, observeApply = false) {
  const client = useHostClient(), [plugins, setPlugins] = useState<Plugin[]>([]), [error, setError] = useState("");
  const [applyProgress, setApplyProgress] = useState<PluginApplyProgress[]>([]);
  const latestRequest = useRef(0), refreshing = useRef(0);
  const settingsWrites = useRef(0);
  const refresh = async () => {
    const request = ++latestRequest.current;
    refreshing.current = request;
    try {
      const response = await client.request("/api/plugins");
      const value = await response.json();
      // The settings response includes the list after the Host finishes restarting the plugin.
      if (request !== latestRequest.current || settingsWrites.current) return;
      if (!response.ok) throw new Error(value.error);
      setPlugins(value.plugins); setError("");
    } catch (e) { if (request === latestRequest.current && !settingsWrites.current) setError(e instanceof Error ? e.message : String(e)); }
    finally { if (refreshing.current === request) refreshing.current = 0; }
  };
  useEffect(() => { if (!active) return; void refresh(); const listener = (event: Event) => {
    const result = (event as CustomEvent<{ client: typeof client; plugins: Plugin[] }>).detail;
    if (result?.client === client) { ++latestRequest.current; setPlugins(result.plugins); setError(""); }
    else void refresh();
  }; window.addEventListener("plugins-changed", listener);
    const observer = setInterval(() => { if (!refreshing.current && document.visibilityState === "visible") void refresh(); }, 2000);
    return () => { clearInterval(observer); ++latestRequest.current; window.removeEventListener("plugins-changed", listener); }; }, [client, active]);
  useEffect(() => {
    setApplyProgress([]);
    if (!active || !observeApply) return;
    const lifetime = new AbortController();
    let reading = false;
    const observe = async () => {
      if (reading || document.visibilityState !== "visible") return;
      reading = true;
      try {
        const response = await client.request("/api/plugins?progress=1", { signal: lifetime.signal });
        if (!response.ok) return;
        const value = await response.json();
        if (!lifetime.signal.aborted) setApplyProgress(value.applyProgress ?? []);
      } catch { /* The normal list and action results report Host errors. */ }
      finally { reading = false; }
    };
    void observe();
    const observer = setInterval(observe, 1000);
    window.addEventListener("plugins-changed", observe);
    return () => {
      clearInterval(observer);
      lifetime.abort();
      window.removeEventListener("plugins-changed", observe);
    };
  }, [client, active, observeApply]);
  return { plugins, error, applyProgress, async change(action: string, args: Record<string, unknown>, observationId?: string) {
    ++latestRequest.current;
    const writingSettings = action === "settings" && args.settings !== undefined;
    if (writingSettings) ++settingsWrites.current;
    try {
      const response = await client.request(observationId ? `/api/plugins?observationId=${encodeURIComponent(observationId)}` : "/api/plugins", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...args }) });
      const value = await response.json();
      if (!response.ok) {
        if (["enable", "settings", "secret-delete", "update", "register"].includes(action)) window.dispatchEvent(new Event("plugins-changed"));
        if (Array.isArray(value.settingsIssues)) throw new PluginSettingsError(value.error, value.settingsIssues);
        if (value.artifactChanged === true) throw new PluginArtifactChangedError();
        throw new Error(value.error ?? "Plugin operation failed");
      }
      if (Array.isArray(value.plugins)) window.dispatchEvent(new CustomEvent("plugins-changed", { detail: { client, plugins: value.plugins } }));
      else window.dispatchEvent(new Event("plugins-changed"));
      if (value.receipt?.outcome === "failure" && action !== "check-updates") throw new PluginSourceError(value.code, value.error, value.reason);
      return value as { unreferencedBundles?: number };
    } finally {
      if (writingSettings) --settingsWrites.current;
    }
  } };
}

export class PluginSourceError extends Error {
  constructor(readonly code?: string, message?: string, readonly reason?: MissingPluginBundleReason) { super(message ?? "Plugin operation failed"); }
}

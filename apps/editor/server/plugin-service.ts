import { randomUUID } from "node:crypto";
import type { OperationReceipt } from "@litzio/plugin-sdk";
import { PluginHost, type PluginHostLogging } from "./plugins/plugin-host.ts";
import { PluginRegistrationReadError } from "./plugins/plugin-registrations.ts";
import { type FileAccess, LOCAL_FILE_ACCESS } from "./file-access.ts";
import { hostPaths } from "./host-paths.ts";
import { brand } from "../../../brand.ts";

/** Host-owned plugin lifetime and management API, independent of AI providers. */
export function createPluginService(access: FileAccess = LOCAL_FILE_ACCESS, settingsFile = hostPaths().settingsFile("plugins"), assistantDirectory = hostPaths().assistant, logging?: PluginHostLogging, storageDirectory = hostPaths().pluginStorage, dataDirectory = hostPaths().pluginData, productVersion?: string, connections?: import("./account-connections.ts").AccountConnections) {
  let host: PluginHost | undefined, registrationError: PluginRegistrationReadError | undefined;
  const isolateRegistrationFailure = (error: unknown) => {
    if (!(error instanceof PluginRegistrationReadError)) throw error;
    registrationError = error;
    // Registration is read before startup acquires resources. Closing this
    // unstarted runtime would remove skills left by the previous Host.
    host = undefined;
    (logging?.warn ?? console.warn)(error.message);
  };
  try {
    host = new PluginHost(settingsFile, { connections, access, assistantDirectory, storageDirectory, dataDirectory, productVersion,
      defaultPluginSource: brand.defaultPluginSource, log: logging?.log, warn: logging?.warn });
  } catch (error) { isolateRegistrationFailure(error); }
  let ready: Promise<void> | undefined, closing: Promise<void> | undefined;
  let closed = false;
  // Catalogs and management can respond as soon as registered activations have been scheduled.
  const begin = () => {
    if (closed) throw new Error("The Plugin Host is closing.");
    if (registrationError || !host) return;
    try { return ready ??= host.start(); }
    catch (error) { isolateRegistrationFailure(error); }
  };
  const start = async () => begin();
  /** For queries that keep their usual answer while the Host closes. */
  const startedHost = () => {
    if (!closed) begin();
    return host;
  };
  const invoke = async (operation: string, args: any = {}, observationId?: string): Promise<any> => {
    begin();
    if (registrationError) {
      if (operation !== "pluginsManage") throw registrationError;
      const receipt: OperationReceipt = {
        requestId: randomUUID(), operation: `plugins.${args?.action}`, version: 1, scope: "host", outcome: "failure",
      };
      return { error: registrationError.message, receipt };
    }
    if (!host) throw new Error("The Plugin Host is unavailable.");
    if (operation === "pluginSecretSet") {
      try { return await host.setSecret(args.id, args.name, args.value); }
      catch (error) {
        throw new Error("Unable to store plugin secret. Check plugin status and Windows store support.");
      }
    }
    if (operation === "pluginsList") return args.progress === "1" ? { applyProgress: host.applyProgress() } : { plugins: await host.list() };
    if (operation === "pluginsManage") {
      const { action, ...input } = args;
      if (observationId !== undefined && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(observationId)) {
        throw new Error("Invalid plugin observation ID.");
      }
      return host.invoke(action, input, undefined, observationId);
    }
    throw new Error("Unknown plugin operation.");
  };
  const route = (url: string): Record<string, string> | undefined => {
    if (url === "/api/plugins/secrets") return { POST: "pluginSecretSet" };
    if (url === "/api/plugins") return { GET: "pluginsList", POST: "pluginsManage" };
  };
  const close = () => {
    closed = true;
    host?.stopActivations();
    return closing ??= (async () => { try { await ready; } finally { await host?.close(); } })();
  };
  return { get host() { return host; }, start, begin, startedHost, invoke, route, close };
}
export type PluginService = ReturnType<typeof createPluginService>;

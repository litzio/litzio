import { AccountConnections } from "./account-connections.ts";
import { createSeriesCache } from "./timeseries-cache.ts";
import { hostPaths } from "./host-paths.ts";
import { createAssistantHost } from "./assistant-host.ts";
import { createPluginService } from "./plugin-service.ts";
import type { PluginHostLogging } from "./plugins/plugin-host.ts";
import { createViewService } from "./view-service.ts";
import { LOCAL_FILE_ACCESS, type FileAccess } from "./file-access.ts";
import { resetHostPaths } from "./app-reset.ts";
import { DocumentThread } from "./document-thread.ts";
import { HighlightSetsStore } from "./highlight-sets.ts";
import { createOpenFileOperation } from "./open-file.ts";
import { createWorkflowService, workflowPlugins } from "./workflows/service.ts";

export type HostServices = {
  connections?: AccountConnections;
  timeseries?: ReturnType<typeof createSeriesCache>;
  timeseriesPresets?: string;
  documents?: DocumentThread;
  assistant?: ReturnType<typeof createAssistantHost>;
  plugins?: ReturnType<typeof createPluginService>;
  views?: ReturnType<typeof createViewService>;
  highlights?: HighlightSetsStore;
  openFile?: ReturnType<typeof createOpenFileOperation>;
  workflows?: ReturnType<typeof createWorkflowService>;
};

/** Compose once per Host. Assistant initialization cannot block plugin/view requests. */
export function createHostServices(access: FileAccess = LOCAL_FILE_ACCESS, options?: PluginHostLogging & { origin(): string | undefined; productVersion?: string }) {
  const paths = hostPaths(undefined, { ...process.env });
  const connections = new AccountConnections(paths.settingsFile("connections"));
  const plugins = createPluginService(access, paths.settingsFile("plugins"), paths.assistant, options, paths.pluginStorage, paths.pluginData, options?.productVersion, connections);
  const openFile = createOpenFileOperation(access);
  const views = createViewService(access, plugins, openFile, id => getAssistant().submissionWindow(id), () => closed);
  const timeseries = createSeriesCache(paths.timeseriesCache);
  const documents = new DocumentThread(options, paths.settingsFile("local-write-statistics"));
  const highlights = new HighlightSetsStore(paths.highlightSets, access);
  let assistant: ReturnType<typeof createAssistantHost> | undefined;
  let closed = false;
  let closing: Promise<void> | undefined;
  const getAssistant = () => {
    if (closed) throw new Error("The Host is closing.");
    return assistant ??= createAssistantHost(access, undefined, { plugins, paths, origin: options?.origin, log: options?.log });
  };
  const workflows = createWorkflowService(paths.workflows, workflowPlugins(plugins), { access, assistant: getAssistant, warn: options?.warn });
  return {
    resetPaths: resetHostPaths(paths),
    timeseries, timeseriesPresets: paths.timeseriesPresets, documents, highlights, openFile, workflows,
    connections, plugins, views,
    get assistant() { return getAssistant(); },
    close() {
      closed = true;
      return closing ??= (async () => {
        openFile.finishScreenChecks();
        // Stop workflow runs first so a step cut off by plugin shutdown is recorded as interrupted.
        const results = await Promise.allSettled([timeseries.close(), workflows.close(), documents.close(), Promise.resolve().then(() => assistant?.close()), Promise.resolve().then(() => plugins.close())]);
        const errors = results.flatMap(result => result.status === "rejected" ? [result.reason] : []);
        if (errors.length) throw new AggregateError(errors, "Host services could not close.");
      })();
    },
  };
}

import type { createWindowRequests } from "./window-requests.ts";
import { executeViewOperation } from "./views.ts";
import type { FileAccess } from "./file-access.ts";
import type { PluginService } from "./plugin-service.ts";

/** Stateless view execution; plugin runtime lifetime belongs to the plugin service. */
export function createViewService(access: FileAccess, plugins: PluginService, windows: ReturnType<typeof createWindowRequests>,
  submissionWindow: (id: string) => string | undefined) {
  return { execute: async (input: unknown) => {
    plugins.begin();
    return executeViewOperation(input, { access, plugins: plugins.host, windows, submissionWindow });
  } };
}

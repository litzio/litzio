import type { createWindowRequests } from "./window-requests.ts";
import { randomUUID } from "node:crypto";
import type { PluginHost } from "./plugins/plugin-host.ts";
import { statSync } from "node:fs";
import path from "node:path";
import { accessPath, type FileAccess } from "./file-access.ts";
import { matchesFileAction } from "../shared/plugin-file-actions.ts";
export type ViewScope = {
  access: FileAccess;
  plugins?: PluginHost;
  isClosing?: () => boolean;
  windows?: Pick<ReturnType<typeof createWindowRequests>, "select" | "checkScreen" | "pollScreen">;
  submissionWindow?: (id: string) => string | undefined;
};

async function checkScreen(input: Record<string, unknown>, scope: ViewScope) {
  const id = randomUUID();
  const receipt = { requestId: id, operation: "plugins.check-screen", version: 1, scope: "host" };
  const closing = () => ({ code: "host_closing", error: "The Host is closing.", receipt: { ...receipt, outcome: "failure" } });
  if (scope.isClosing?.()) return closing();
  const refuse = (code: string, error: string) => ({ code, error, receipt: { ...receipt, outcome: "refused" } });
  const { plugin, screen = "main", file, submissionId, capture } = input;
  if (Object.keys(input).some(key => !["action", "plugin", "screen", "file", "submissionId", "capture"].includes(key)) ||
      capture !== undefined && typeof capture !== "boolean" ||
      typeof plugin !== "string" || !plugin.trim() || typeof screen !== "string" || !screen.trim() ||
      file !== undefined && (typeof file !== "string" || !file.trim() || file.includes("\0")) ||
      submissionId !== undefined && (typeof submissionId !== "string" || !/^[a-zA-Z0-9-]{1,128}$/.test(submissionId))) {
    return refuse("invalid_request", "Expected a plugin ID, optional screen ID and file path.");
  }
  const revision = scope.plugins?.screenRevision(plugin, screen);
  if (!revision) return refuse("screen_unavailable", "The plugin or screen is missing, disabled or not ready.");
  const window = scope.windows?.select("screen", submissionId, id => scope.submissionWindow?.(id));
  if (!window || !scope.windows) return refuse("no_window", "No target Litzio window is available.");
  let target: string | undefined;
  if (file !== undefined) {
    const invalidFile = () => refuse("invalid_request", "Expected an accessible absolute file path on this Host.");
    if (!path.isAbsolute(file) || file.split(/[\\/]/).some(part => part === "." || part === "..")) return invalidFile();
    try {
      target = accessPath(path.resolve(file), scope.access);
      if (!statSync(target).isFile()) return invalidFile();
    } catch { return invalidFile(); }
  }
  const waiting = scope.windows.checkScreen(window, { id, plugin, screen, revision, file: target, ...(capture ? { capture } : {}) });
  if (!waiting) return refuse("window_busy", "This window is already checking a screen.");
  const reply = await waiting;
  if (!reply && scope.isClosing?.()) return closing();
  if (!reply) return { code: "window_timeout", error: "The window did not respond in time. It may be hidden or minimized.",
    receipt: { ...receipt, outcome: "failure" } };
  if ("code" in reply) return refuse(reply.code, reply.error);
  return { plugin, screen, revision, ...reply, receipt: { ...receipt, outcome: "success" } };
}

export async function executeViewOperation(input:unknown,scope:ViewScope) {
 const value=input as {action?:string;screenCode?:boolean;path?:unknown;openWindow?:unknown;openTake?:boolean};
 if (value?.action === "check-screen") return { ...await checkScreen(value, scope) };
 if (value?.action === "file-actions") {
   const path = value.path;
   if (Object.keys(value).some(key => !["action", "path"].includes(key)) || typeof path !== "string" || !path.trim() || /[/\\]$/.test(path) || path.includes("\0")) {
     return { error: "Expected a file path", receipt: { requestId: randomUUID(), operation: "plugins.file-actions", version: 1, scope: "host", outcome: "refused" } };
   }
   const screens = scope.plugins?.viewScreens(false) ?? [];
   const fileActions = screens.sort((a, b) => a.plugin.localeCompare(b.plugin)).flatMap(screen =>
     screen.fileActions.filter(action => matchesFileAction(action, path)).map(action => ({
       ...action, plugin: screen.plugin, screenTitle: screen.title, activation: screen.activation,
     })));
   return { fileActions, receipt: { requestId: randomUUID(), operation: "plugins.file-actions", version: 1, scope: "host", outcome: "success" } };
 }
 if (value?.action === "notifications" && Object.keys(value).length === 1) {
   return { notifications: scope.plugins?.viewNotifications() ?? [],
     receipt: { requestId: randomUUID(), operation: "plugins.notifications", version: 1, scope: "host", outcome: "success" } };
 }
 if (value?.action !== "screens" || Object.keys(value).some(key => !["action","screenCode","openWindow","openTake"].includes(key)) ||
     (value.openWindow !== undefined || value.openTake !== undefined) &&
       (value.screenCode !== false || typeof value.openWindow !== "string" || typeof value.openTake !== "boolean")) throw new Error("Invalid screen request");
 const check = value.openWindow !== undefined ? scope.windows?.pollScreen(value.openWindow, value.openTake === true) : undefined;
 return {...(check ? { check } : {}), screens:scope.plugins?.viewScreens(value.screenCode!==false)??[],...(value.screenCode === false ? {
   fileActionsState: scope.plugins?.fileActionsState() ?? "unavailable",
   badges: scope.plugins?.viewBadges() ?? {}, updates: scope.plugins?.viewUpdates() ?? [], notifications: scope.plugins?.viewNotifications() ?? []} : {}),receipt:{requestId:randomUUID(),operation:"plugins.screens",version:1,scope:"host",outcome:"success"}};
}

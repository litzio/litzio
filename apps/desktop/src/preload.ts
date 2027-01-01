// The Desktop bridge in the sandboxed page: typed calls to the main process, nothing else.
// No Node.js API or document content is exposed. OS folder actions are validated in main.
import { contextBridge, ipcRenderer, webUtils } from "electron";
import { webBridge } from "./web-preload.ts";
import type { DesktopBridge, RestartCheck, UpdateState } from "../../editor/shared/desktop-bridge.ts";

let restartCheck: (() => RestartCheck) | null = null;

ipcRenderer.on("desktop:restart-check", (_event, id: number) => {
  let answer: RestartCheck;
  try {
    answer = restartCheck ? restartCheck() : { ok: false, reason: "The editor is not ready to restart." };
  } catch {
    answer = { ok: false, reason: "Could not confirm that your work is saved." };
  }
  ipcRenderer.send("desktop:restart-check-result", id, answer);
});

// The event is a hint only. Main reads the local daemon itself, including for CLI changes.
window.addEventListener("plugins-changed", () => ipcRenderer.send("desktop:plugins-changed"));

const bridge: DesktopBridge = {
  jira: {
    login: baseUrl => ipcRenderer.invoke("desktop:jira-login", baseUrl),
    issue: input => ipcRenderer.invoke("desktop:jira-issue", input),
    cancel: () => { void ipcRenderer.invoke("desktop:jira-cancel"); },
  },
  web: webBridge,
  capturePluginScreen: bounds => ipcRenderer.invoke("desktop:capture-plugin-screen", bounds),
  resetPlan: () => ipcRenderer.invoke("desktop:reset-plan"),
  resetApp: (removeFolders, revision) => ipcRenderer.invoke("desktop:reset-app", removeFolders, revision),
  // Only on protection-state transitions; main must have the value before Windows queries it.
  reportPendingWork: pending => { ipcRenderer.sendSync("desktop:pending-work", pending); },
  hostConnection: () => ipcRenderer.invoke("desktop:host-connection"),
  startup: () => ipcRenderer.invoke("desktop:startup"),
  changesHandled: () => ipcRenderer.invoke("desktop:changes-handled"),
  openInBrowser: () => ipcRenderer.invoke("desktop:browser"),
  daemonInfo: () => ipcRenderer.invoke("desktop:daemon-info"),
  stopDaemon: () => ipcRenderer.invoke("desktop:daemon-stop"),
  reportLateHealth: () => ipcRenderer.invoke("desktop:late-health"),
  checkDaemon: () => ipcRenderer.invoke("desktop:daemon-check"),
  onReopen(listener) {
    const handler = () => listener();
    ipcRenderer.on("desktop:reopened", handler);
    return () => { ipcRenderer.removeListener("desktop:reopened", handler); };
  },
  nextExplorerRequest: filesReady => ipcRenderer.invoke("desktop:next-explorer-request", filesReady),
  onExplorerRequest(listener) {
    const handler = () => listener();
    ipcRenderer.on("desktop:explorer-request", handler);
    return () => { ipcRenderer.removeListener("desktop:explorer-request", handler); };
  },
  daemonRestartTarget: () => ipcRenderer.invoke("desktop:daemon-restart-target"),
  reconnectDaemon: instance => ipcRenderer.invoke("desktop:daemon-reconnect", instance),
  providerSessionLog: (id, provider, action) => ipcRenderer.invoke("desktop:provider-session-log", id, provider, action),
  openFolderInExplorer: folder => ipcRenderer.invoke("desktop:open-folder", folder),
  showFileInExplorer: file => ipcRenderer.invoke("desktop:show-file", file),
  pathForFile: file => webUtils.getPathForFile(file),
  openLogFolder: () => ipcRenderer.invoke("desktop:open-log-folder"),
  openPluginFolder: () => ipcRenderer.invoke("desktop:open-plugin-folder"),
  setTheme: (theme) => ipcRenderer.invoke("desktop:set-theme", theme),
  setWindowBackground: (color, overlay) => ipcRenderer.invoke("desktop:set-window-background", color, overlay),
  info: () => ipcRenderer.invoke("desktop:info"),
  signedInUser: () => ipcRenderer.invoke("desktop:signed-in-user"),
  cliIntegration: () => ipcRenderer.invoke("desktop:cli-state"),
  setCliIntegration: (enabled) => ipcRenderer.invoke("desktop:cli-set", enabled),
  launchAtLogin: () => ipcRenderer.invoke("desktop:launch-at-login"),
  setLaunchAtLogin: mode => ipcRenderer.invoke("desktop:set-launch-at-login", mode),
  setChannel: (channel) => ipcRenderer.invoke("desktop:set-channel", channel),
  checkForUpdates: () => ipcRenderer.invoke("desktop:check"),
  downloadUpdate: () => ipcRenderer.invoke("desktop:download"),
  installUpdate: () => ipcRenderer.invoke("desktop:install"),
  openReleaseNotes: (version) => ipcRenderer.invoke("desktop:release-notes", version),
  onUpdateState(listener) {
    const handler = (_event: unknown, state: UpdateState) => listener(state);
    ipcRenderer.on("desktop:update-state", handler);
    return () => { ipcRenderer.removeListener("desktop:update-state", handler); };
  },
  onRestartCheck(check) {
    restartCheck = check;
    return () => { if (restartCheck === check) restartCheck = null; };
  },
  onPreserveDetachedTab(listener) {
    const handle = (_event: unknown, preserve: boolean) => listener(preserve);
    ipcRenderer.on("desktop:preserve-detached-tab", handle);
    return () => { ipcRenderer.removeListener("desktop:preserve-detached-tab", handle); };
  },
};

contextBridge.exposeInMainWorld("litzioDesktop", bridge);

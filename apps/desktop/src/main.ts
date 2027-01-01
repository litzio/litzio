import { BootWindow } from "./boot-window.ts";
import { capturePluginScreen } from "./screen-capture.ts";
import { openProviderSessionLog } from "./provider-session-log.ts";
import { brand } from "../../../brand.ts";
// Litzio Desktop: one window with the bundled Editor, the shared daemon HTTP Host, preferences
// and updates. Documents are read and written only through the existing Host handlers.
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { loginSettings } from "./login-settings.ts";
import os from "node:os";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { stopAgentProcess } from "../../editor/server/codex-app-server.ts";
import { removeResetReceipt, resetReceiptDirectory, RESET_RECEIPT_PREFIX } from "./reset-receipt.ts";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, protocol, session, shell, Tray, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from "electron";
import { closeDetachedWindows, isDetachedWindowRequest } from "./detached-windows.ts";
import electronUpdater from "electron-updater";
import { getAppCacheDir } from "electron-updater/out/AppAdapter.js";
import { load as loadYaml } from "js-yaml";
import type { DaemonFailure, DesktopInfo, ExplorerRequest, RestartCheck } from "../../editor/shared/desktop-bridge.ts";
import { DesktopDaemon } from "./daemon-client.ts";
import { webTabs } from "./web-tabs.ts";
import { DESKTOP_ENTRY, trustedDesktopUrl } from "../../editor/shared/desktop-origin.ts";
import { bundledUiResponse } from "./bundled-ui.ts";
import { daemonPort, daemonRpc, processStart, processStartAsync } from "../../editor/server/daemon-state.ts";
import { repeatLog, shortenPaths } from "../../editor/server/daemon-log.ts";
import { ResetGuard } from "../../editor/server/reset-guard.ts";
import { inspectAppReset, localResetLocations, resetHostPaths } from "../../editor/server/app-reset.ts";
import { explorerSync, registerExplorerFiles } from "./explorer-files.ts";
import { revealInExplorer } from "./explorer.ts";
import { firstDocument, explorerArguments, isExplorerRequest } from "./first-document.ts";
import { readPreferences, versionChange, writePreferences, type Preferences } from "./preferences.ts";
import { parseChannel, releaseNotesUrl, RELEASE_REPOSITORY, RESTART_CHECK_TIMEOUT_MS } from "./update-policy.ts";
import { UpdateController, type UpdaterPort } from "./updates.ts";
import { verifyUpdateSignature } from "./signatures.ts";
import { IeumGitHubProvider } from "./github-provider.ts";
import { CliIntegration } from "./cli-integration.ts";
import { windowsEnvironment } from "./windows-environment.ts";
import { signedInUser } from "./signed-in-user.ts";
import { checkInstallation, installationPort, INSTALLATION_CLOSE_MESSAGE } from "./installation-lifecycle.ts";

/** Set by the release build: an update must carry the publisher signature the installed app names. */
declare const __LITZIO_REQUIRE_SIGNED_UPDATES__: boolean;
declare const __LITZIO_CHANGES__: string;


protocol.registerSchemesAsPrivileged([{ scheme: "litzio", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);
app.setAppUserModelId(brand.appId);
const releaseResetGuard = new ResetGuard().actor("desktop");
process.once("exit", releaseResetGuard);
// Explicit automation/operator profile overrides remain authoritative.
if (!process.argv.some(arg => arg === "--user-data-dir" || arg.startsWith("--user-data-dir="))) {
  const directory = path.join(app.getPath("appData"), brand.folders.desktopData);
  mkdirSync(directory, { recursive: true });
  app.setPath("userData", directory);
}

const appRoot = path.dirname(fileURLToPath(import.meta.url));
const preferencesFile = () => path.join(app.getPath("userData"), "preferences.json");
const login = loginSettings(app, process);
let window: BrowserWindow | null = null;
type DetachedWindow = { window: BrowserWindow; pending: boolean; veto?: () => void };
const detachedWindows = new Map<WebContents, DetachedWindow>();
let closingDetached = false;
let readyToShow = false;
let appearanceReady = false;
let startupPending = false;
let startHidden = login.startHidden;
let appearanceTimer: ReturnType<typeof setTimeout> | undefined;
let startupTimer: ReturnType<typeof setTimeout> | undefined;
// Local CSS/IPC normally finishes before mounting. Bound the cosmetic wait after first paint.
const APPEARANCE_TIMEOUT_MS = 5_000;
// Bound the cosmetic wait and provide a fallback if no startup window is visible.
const STARTUP_TIMEOUT_MS = 15_000;

let boot: BootWindow;
let connecting = true;
let startupProbe: ReturnType<typeof restartTarget> | undefined;

function clearStartup() {
  startupPending = false;
  clearTimeout(appearanceTimer);
  clearTimeout(startupTimer);
}

function showStartupWindow(reason?: string): void {
  if (!startupPending || !window || window.isDestroyed()) return;
  clearStartup();
  if (reason) log(`window startup fallback: ${reason}`);
  if (startHidden) boot?.dispose();
  else boot.reveal(window, !!reason || !daemonConnected);
}

function showWhenReady(): void {
  if (!startupPending || exiting) return;
  if (!readyToShow) {
    // The deadline can pass before a boot failure or an explicit open from the tray.
    if (startupTimer === undefined && !startHidden && !boot.visible) {
      showStartupWindow(`startup timed out after ${STARTUP_TIMEOUT_MS}ms`);
    }
    return;
  }
  if (!appearanceReady) return;
  // Neither renderer deadline can expire while only the service is outstanding.
  clearTimeout(appearanceTimer);
  clearTimeout(startupTimer);
  if (!boot.shouldWait(connecting, daemonConnected)) showStartupWindow();
}

function cancelStartup() {
  if (!startupPending || !window) return;
  log("boot cancelled");
  boot?.dispose();
  exiting = "startup-cancel";
  window.close();
}

function restartTarget() {
  return daemon.restartTarget().catch(error => {
    const failure = connectionFailure(error);
    log(`daemon restart check failed: ${failure.problem}`);
    return failure;
  });
}

let preferences: Preferences;
let updates: UpdateController;
let cliIntegration: CliIntegration | undefined;
let daemon: DesktopDaemon;
let initialConnection: Promise<void>;
let first: ReturnType<typeof firstDocument>;
let rememberVersion: (() => void) | undefined;
let explorerRequest = 0;
/** Paths File Explorer asked to open. Each stays here until the ready Editor takes it, once. */
const explorerQueue: ExplorerRequest[] = [];
/** Set after the Editor agreed to restart for an update; the installer starts once the window closed. */
let installing = false;
let resetting = false;
// App-owned exit intent: ordinary window close must never destroy the editing session.
let exiting: boolean | "tray" | "startup-cancel" = false;
let tray: Tray | undefined;
let daemonConnected = false;
let daemonShutdown: Promise<void> | undefined;
// The native Windows query cannot await renderer IPC. Unknown/loading work is protected.
let pendingWindowWork = true;

function openWindow(): void {
  const fromTray = startHidden;
  startHidden = false;
  if (!window || window.isDestroyed()) return;
  if (startupPending && !exiting && !installing && !resetting) {
    if (!fromTray) boot?.focus();
    else if (connecting) boot?.open();
    else showWhenReady();
    return;
  }
  if (window.isMinimized()) window.restore();
  if (startupPending) showStartupWindow("exit requested the hidden window");
  else window.show();
  window.focus();
}

let explicitlyStopped = false;
function reopenWindow() {
  openWindow();
  if (!startupPending && !explicitlyStopped && !exiting && window && !window.isDestroyed()) window.webContents.send("desktop:reopened");
}

/** Another launch reached this one. It resolved its own path arguments, which Chromium may reorder in argv. */
function secondInstance(data: unknown): void {
  const requests = (data as { requests?: unknown } | null | undefined)?.requests;
  const requested = Array.isArray(requests) ? requests.filter(isExplorerRequest) : [];
  if (!exiting && !installing && !resetting) explorerQueue.push(...requested);
  reopenWindow();
  if (explorerQueue.length && window && !window.isDestroyed()) window.webContents.send("desktop:explorer-request");
}

// The existing health checks also observe changes made through the CLI or while hidden.
let refreshExplorer: (() => Promise<void>) | undefined;
function trayStatus(connected: boolean): void {
  daemonConnected = connected;
  if (connected) void refreshExplorer?.();
  lateHealth = false;
  tray?.setToolTip(`${brand.name.ko}: ${connected ? "백그라운드 실행 중" : "연결 끊김"}`);
}

// Pairs with daemon.log's `daemon starting` line of the same instance.
const daemonName = (record: { pid: number; instanceId: string } | undefined) => `pid=${record?.pid} instance=${record?.instanceId}`;
const connectionLog = repeatLog(log);
let lateHealth = false;

function healthTimeout(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : undefined;
  return cause instanceof Error && (cause.name === "TimeoutError" ||
    (cause.cause instanceof Error && cause.cause.name === "TimeoutError"));
}

async function checkDaemon(): Promise<void> {
  const connection = initialConnection;
  const reconnectError = await connection.catch((error: unknown) => error);
  try {
    await daemon.check();
    // A reconnect may have superseded this probe while it was in flight.
    if (connection !== initialConnection) return initialConnection;
    if (reconnectError) initialConnection = Promise.resolve();
    connectionLog.end("delay");
    connectionLog.end("window-delay");
    trayStatus(true);
    if (connectionLog.end("health")) log(`daemon connection restored: same instance ${daemonName(daemon.record)}`);
  } catch (error) {
    if (connection !== initialConnection) return initialConnection;
    if (daemonConnected && !reconnectError && healthTimeout(error) && !lateHealth) {
      lateHealth = true;
      connectionLog.report("delay", "daemon health delayed", `daemon health delayed: ${daemonName(daemon.record)}`);
      return;
    }
    trayStatus(false);
    connectionLog.report("health", "daemon connection lost", `daemon connection lost: ${daemonName(daemon.record)}: ${shortenPaths(String(error))}`);
    // Keep the discovery failure visible until this instance responds again.
    throw reconnectError ?? error;
  }
}

function connectionFailure(error: unknown): DaemonFailure {
  const step = (error as { daemonFailure?: unknown } | null)?.daemonFailure;
  return { kind: step === "blocked" || step === "unconfirmed" ? step : "other", problem: shortenPaths(String(error)) };
}

async function observeDaemon() {
  const record = daemon.record;
  try { await checkDaemon(); }
  catch (error) {
    let ended = false;
    try { ended = !!record && !healthTimeout(error) && await processStartAsync(record.pid) !== record.processStartedAt; }
    catch { /* An inconclusive OS check does not end the screen connection. */ }
    return { ...connectionFailure(error), ended };
  }
}

function closeDaemon(): Promise<void> {
  updates?.stop();
  return daemonShutdown ??= daemon?.close(typeof exiting === "string" ? exiting : undefined) ?? Promise.resolve();
}

function createTray(): void {
  tray = new Tray(path.join(appRoot, "icon.ico"));
  trayStatus(daemonConnected);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "열기", click: reopenWindow },
    { label: "종료", click: () => {
      if (!window || installing || resetting || restartAnswers.size) return;
      openWindow();
      if (dialog.showMessageBoxSync(window, { type: "warning", title: brand.name.ko,
        message: `${brand.name.ko}를 종료할까요?`,
        detail: "Desktop이 시작한 로컬 daemon과 진행 중인 비서·플러그인 작업이 종료됩니다. CLI로 시작한 daemon은 계속 실행됩니다.",
        buttons: ["취소", "종료"], defaultId: 0, cancelId: 0, noLink: true }) !== 1) return;
      exiting = "tray";
      window.close();
    } },
  ]));
  tray.on("double-click", reopenWindow);
}

function log(message: string): void {
  try {
    const directory = path.join(app.getPath("userData"), "logs");
    const file = path.join(directory, "desktop.log");
    mkdirSync(directory, { recursive: true });
    if (existsSync(file) && statSync(file).size > 1_000_000) renameSync(file, `${file}.old`);
    appendFileSync(file, `${new Date().toISOString()} ${message}\n`);
  } catch (error) {
    // Logging never stops the app, but a missing file must not erase its diagnostic too.
    console.error("Could not write Desktop log:", error, message);
  }
}

// Observe without handling: keep Electron/Node's existing exception and rejection behavior.
// With Node's default rejection mode, unhandled rejections arrive with that origin too.
// Error messages, stacks and rejection values can contain document text or full paths.
process.on("uncaughtExceptionMonitor", (_error, origin) => log(`main ${origin}`));
app.on("child-process-gone", (_event, details) => {
  log(`child process exited: type=${details.type} reason=${details.reason} exitCode=${details.exitCode}`);
});

/** Why this build does not update itself, or undefined when it can. */
function updatesUnsupported(updater: typeof electronUpdater.autoUpdater): string | undefined {
  if (!app.isPackaged) return "Updates run in the installed app.";
  const config = path.join(process.resourcesPath, "app-update.yml");
  if (!existsSync(config)) return "This build has no update configuration.";
  try {
    const parsed = loadYaml(readFileSync(config, "utf8")) as Record<string, unknown> | null;
    if (!parsed || Array.isArray(parsed) || parsed.provider !== "github" || parsed.owner !== RELEASE_REPOSITORY.owner || parsed.repo !== RELEASE_REPOSITORY.repo) {
      return "This build has an invalid update configuration.";
    }
    if (__LITZIO_REQUIRE_SIGNED_UPDATES__) {
      const names = typeof parsed?.publisherName === "string" ? [parsed.publisherName] : parsed?.publisherName;
      if (!Array.isArray(names) || !names.length || !names.every((name) => typeof name === "string" && name.trim())) {
        return "This build cannot verify who published an update, so it does not update itself.";
      }
    }
    updater.setFeedURL({ ...parsed, provider: "custom", updateProvider: IeumGitHubProvider });
  } catch {
    return "This build has an invalid update configuration.";
  }
  return undefined;
}

/** Only the app's own page may call the Desktop bridge. */
function trusted(event: IpcMainInvokeEvent | IpcMainEvent, allowDetached = false): boolean {
  return (event.sender === window?.webContents || allowDetached && detachedWindows.has(event.sender)) &&
    event.senderFrame === event.sender.mainFrame &&
    trustedDesktopUrl(event.senderFrame?.url ?? "");
}

function canWriteClipboard(contents: WebContents | null, permission: string, details: {
  isMainFrame: boolean;
  requestingUrl?: string;
}): boolean {
  return permission === "clipboard-sanitized-write" && contents !== null &&
    (contents === window?.webContents || detachedWindows.has(contents)) &&
    details.isMainFrame && trustedDesktopUrl(details.requestingUrl ?? "");
}

function info(): DesktopInfo {
  return { version: app.getVersion(), channel: updates.channel, updatesSupported: updates.supported, update: updates.state };
}

/** Links leave through the system browser, and only as http(s). */
function openExternal(url: string): void {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") void shell.openExternal(parsed.href);
  } catch {
    // Not a URL: ignored.
  }
}

let restartRequest = 0;
const restartAnswers = new Map<number, (check: RestartCheck) => void>();

/** Ask the Editor whether it may restart. No answer, a malformed one or a closed window is a no. */
function askEditorToRestart(target: BrowserWindow): Promise<RestartCheck> {
  const id = ++restartRequest;
  return new Promise((resolve, reject) => {
    const refuse = (reason: string) => finish({ ok: false, reason });
    const timer = setTimeout(() => refuse("Could not confirm that your work is saved."), RESTART_CHECK_TIMEOUT_MS);
    const gone = () => refuse("The editor closed before it answered.");
    function cleanup() {
      clearTimeout(timer);
      restartAnswers.delete(id);
      if (!target.isDestroyed()) target.webContents.removeListener("render-process-gone", gone);
    }
    function finish(check: RestartCheck) {
      cleanup();
      resolve(check);
    }
    try {
      target.webContents.once("render-process-gone", gone);
      restartAnswers.set(id, finish);
      target.webContents.send("desktop:restart-check", id);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

async function installUpdate(): Promise<RestartCheck> {
  const target = window;
  if (!target || updates.state.phase !== "downloaded") return { ok: false, reason: "No downloaded update is ready to install." };
  if (resetting || restartAnswers.size || closingDetached) return { ok: false, reason: "Already checking whether the app may restart." };
  if ([...detachedWindows.values()].some(item => item.pending)) return { ok: false, reason: "Save your changes in the detached windows before restarting." };
  // No input reaches the Editor between its answer and the window closing.
  target.setEnabled(false);
  const check = await askEditorToRestart(target).catch(error => {
    if (!target.isDestroyed()) target.setEnabled(true);
    throw error;
  });
  if (check.ok && app.isPackaged && process.platform === "win32") {
    try { await checkInstallation(installationPort(process.execPath, log)); }
    catch (error) {
      log(`Update preparation failed: ${(error as Error).message}`);
      if (!target.isDestroyed()) target.setEnabled(true);
      return { ok: false, reason: (error as Error).message };
    }
  }
  const update = check.ok && !target.isDestroyed() ? updates.beginInstall() : null;
  if (!update) {
    if (!target.isDestroyed()) target.setEnabled(true);
    log(`update restart refused: ${check.ok ? "no update" : check.reason}`);
    return check.ok ? { ok: false, reason: "No downloaded update is ready to install." } : check;
  }
  installing = true;
  log(`restarting to install ${update.version}`);
  // The page unloads first; the installer starts only after the window has closed (window-all-closed).
  target.close();
  return { ok: true };
}

async function hostConnection() {
  await initialConnection;
  const { instanceId, productVersion, screenInstanceGuard } = daemon.health;
  return { url: daemon.record.url, instanceId, productVersion, screenInstanceGuard, desktopVersion: app.getVersion() };
}

async function resetPlan() {
  await initialConnection;
  // An attached daemon may have been started by a different shell with different overrides.
  const actual = await daemonRpc(daemon.record, "/api/app-reset/paths");
  const locations = localResetLocations(app.getPath("userData"), path.join(getAppCacheDir(), `${brand.appName}-updater`), { packaged: true });
  if (JSON.stringify(actual) !== JSON.stringify(resetHostPaths(locations.host))) throw new Error("The local daemon uses different data locations. Stop it and use its matching environment to inspect/reset data with the CLI.");
  return inspectAppReset(locations);
}

async function resetApp(removeFolders: unknown, revision: unknown): Promise<RestartCheck> {
  const target = window;
  if (!target || typeof removeFolders !== "boolean" || typeof revision !== "string") return { ok: false, reason: "Invalid reset request." };
  if (resetting || restartAnswers.size || installing || updates.state.phase === "downloading") return { ok: false, reason: "Finish the current restart or update before resetting." };
  const detached = [...detachedWindows.values()];
  if (closingDetached || detached.some(item => item.pending)) return { ok: false, reason: "Save your changes in the detached windows before resetting." };
  resetting = true;
  const locked: BrowserWindow[] = [];
  let temporary: string | undefined;
  let child: ChildProcessWithoutNullStreams | undefined;
  const cancelHelper = async (child: ChildProcessWithoutNullStreams) => {
    // Persist revocation before returning control: a synchronous OS identity query in
    // the helper must not overtake an IPC cancellation when the parent later exits.
    try { if (temporary) writeFileSync(path.join(temporary, "result.json.cancel"), ""); }
    catch { log("reset cancellation record failed"); }
    try {
      if (child.connected) child.send({ cancel: true }, error => { if (error) log("reset cancellation IPC failed"); });
    } catch { log("reset cancellation IPC failed"); }
    try { await stopAgentProcess(child); }
    catch {
      log("reset helper stop not confirmed");
      if (child.exitCode === null && child.signalCode === null) {
        const exited = new Promise<void>(resolve => child.once("exit", () => resolve()));
        try {
          const ko = app.getLocale().startsWith("ko");
          dialog.showErrorBox(ko ? brand.name.ko : brand.name.en, ko
            ? "초기화 도우미가 종료됐는지 확인할 수 없어 편집을 잠시 막았습니다. 창을 닫지 말고 편집할 수 있을 때까지 기다린 뒤 작업을 저장하세요."
            : "Editing is paused because the reset helper may still be running. Keep this window open, wait for editing to resume, then save your work.");
        } finally { await exited; }
      }
    }
  };
  try {
    // New detached windows are blocked while resetting. Keep existing editors locked through helper cancellation.
    for (const editor of [target, ...detached.map(item => item.window)]) {
      if (editor.isDestroyed() || !editor.isEnabled()) continue;
      editor.setEnabled(false);
      locked.push(editor);
    }
    const plan = await resetPlan();
    if (plan.revision !== revision) throw new Error("The reset plan changed. Review it again.");
    const check = await askEditorToRestart(target);
    if (!check.ok || target.isDestroyed()) return check.ok ? { ok: false, reason: "The editor closed." } : check;
    const parentStarted = processStart(process.pid);
    if (!parentStarted) throw new Error("Could not identify the Desktop process.");
    const helper = path.join(app.isPackaged ? process.resourcesPath : path.dirname(appRoot), "reset-helper.cjs");
    if (!existsSync(helper)) throw new Error("The reset helper is missing. Rebuild or reinstall this version.");
    temporary = mkdtempSync(path.join(os.tmpdir(), RESET_RECEIPT_PREFIX));
    child = spawn(process.execPath, [helper], { detached: true, windowsHide: true, stdio: ["pipe", "pipe", "pipe", "ipc"], env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } }) as ChildProcessWithoutNullStreams;
    child.stdout.resume(); child.stderr.resume();
    const helperChild = child;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Reset helper startup was not confirmed.")), 10_000);
      const failed = (error: Error) => { clearTimeout(timer); reject(error); };
      helperChild.once("error", failed);
      helperChild.once("exit", () => failed(new Error("Reset helper exited before it was ready.")));
      helperChild.once("message", message => { if ((message as { waiting?: boolean })?.waiting) { clearTimeout(timer); resolve(); } });
      helperChild.send({ parentPid: process.pid, parentStarted, profile: app.getPath("userData"),
        updaterCache: path.join(getAppCacheDir(), `${brand.appName}-updater`), revision, removeFolders,
        receipt: path.join(temporary!, "result.json"), executable: process.execPath,
        args: [...(app.isPackaged ? [] : [appRoot]), `--user-data-dir=${app.getPath("userData")}`] });
    });
    child.unref();
    await new Promise<void>((resolve, reject) => {
      const contents = target.webContents;
      const finish = (error?: Error) => {
        clearTimeout(timer); target.removeListener("closed", closed); contents.removeListener("will-prevent-unload", prevented);
        if (error) reject(error);
        else resolve();
      };
      const closed = () => finish();
      const prevented = () => finish(new Error("Work appeared before closing. Save it and review reset again."));
      const timer = setTimeout(() => finish(new Error("Desktop close was not confirmed; no data was deleted.")), 10_000);
      target.once("closed", closed);
      contents.once("will-prevent-unload", prevented);
      target.close();
    });
    await new Promise<void>((resolve, reject) => {
      helperChild.send({ approve: true }, error => error ? reject(error) : resolve());
    });
    return { ok: true };
  } catch (error) {
    if (child) await cancelHelper(child);
    if (temporary) {
      try { rmSync(temporary, { recursive: true, force: true }); }
      catch { log("reset cancellation cleanup failed"); }
    }
    return { ok: false, reason: (error as Error).message };
  } finally {
    if (!target.isDestroyed()) resetting = false;
    for (const editor of locked) if (!editor.isDestroyed()) editor.setEnabled(true);
  }
}

function registerIpc(): void {
  const handle = (channel: string, run: (...args: unknown[]) => unknown, allowDetached = false) => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!trusted(event, allowDetached)) throw new Error("Untrusted sender.");
      return run(...args);
    });
  };
  handle("desktop:capture-plugin-screen", bounds => capturePluginScreen(window!, bounds));
  const web = webTabs(() => window!, () => daemon.record && Number(new URL(daemon.record.url).port || 80));
  handle("desktop:web", web);
  const jira = web.jira(input => {
    const record = daemon.record;
    return daemonRpc(record, "/api/connections", input, { instanceId: record.instanceId });
  });
  handle("desktop:jira-login", url => typeof url === "string" ? jira.login(url) : undefined);
  handle("desktop:jira-issue", input => jira.issue(input as Parameters<typeof jira.issue>[0]));
  handle("desktop:jira-cancel", () => jira.cancel());
  const version = app.getVersion();
  handle("desktop:startup", () => ({ ...first, changes: __LITZIO_CHANGES__ ? {
    version, markdown: __LITZIO_CHANGES__, url: releaseNotesUrl(version), automatic: !!rememberVersion,
  } : undefined }));
  // The live Editor may finish restoration while login is still tray-only. A session that ends
  // without showing the window leaves the update pending; tray Quit shows the window to confirm.
  function rememberShownVersion() {
    if (!rememberVersion || exiting || resetting || installing) return;
    const remember = rememberVersion;
    rememberVersion = undefined;
    try { remember(); }
    catch (error) { log(`Could not remember the installed version: ${error}`); }
  }
  handle("desktop:changes-handled", () => {
    if (!rememberVersion || !window) return;
    if (window.isVisible()) rememberShownVersion();
    else window.once("show", rememberShownVersion);
  });
  ipcMain.on("desktop:plugins-changed", event => {
    if (trusted(event) && daemonConnected) void refreshExplorer?.();
  });
  handle("desktop:next-explorer-request", filesReady => {
    if (exiting || installing || resetting) explorerQueue.length = 0;
    if (typeof explorerQueue[0] === "string" || filesReady === true) return explorerQueue.shift();
  });
  handle("desktop:reset-plan", () => resetPlan());
  handle("desktop:reset-app", (removeFolders, revision) => resetApp(removeFolders, revision));
  handle("desktop:host-connection", () => hostConnection().catch(connectionFailure), true);
  handle("desktop:browser", () => shell.openExternal(daemon.record.url));
  handle("desktop:daemon-info", async () => {
    await initialConnection;
    // Settings reads the tray observation. Another poll here would count overlapping deadlines twice.
    const state = daemonConnected ? "running" : "unreachable";
    return { ...daemon.health, url: daemon.record.url, state };
  });
  handle("desktop:daemon-stop", async () => {
    if (!window || dialog.showMessageBoxSync(window, { type: "warning", message: "Stop daemon?", detail: "Connected tabs will disconnect and ongoing work will stop.", buttons: ["Cancel", "Stop"], defaultId: 0, cancelId: 0, noLink: true }) !== 1) return false;
    await daemon.stopExplicitly(); explicitlyStopped = true; trayStatus(false); return true;
  });
  handle("desktop:late-health", () => {
    connectionLog.report("window-delay", "window health delayed", `window health delayed: ${daemonName(daemon.record)}`);
  }, true);
  handle("desktop:daemon-check", () => observeDaemon(), true);
  handle("desktop:daemon-restart-target", () => {
    // The hidden renderer and first reveal share the same nonresponse check.
    const probe = startupProbe;
    startupProbe = undefined;
    return probe ?? restartTarget();
  });
  handle("desktop:daemon-reconnect", async restartInstance => {
    if (restartInstance !== undefined && typeof restartInstance !== "string") throw new Error("Invalid daemon instance.");
    explicitlyStopped = false;
    startupProbe = undefined;
    const previous = daemon.record;
    connectionLog.end("delay");
    connectionLog.end("window-delay");
    initialConnection = daemon.connect(restartInstance);
    try {
      const connection = await hostConnection(); trayStatus(true);
      connectionLog.end("health");
      const same = previous?.instanceId === daemon.record.instanceId;
      log(`daemon reconnected: ${same ? "same" : "new"} instance ${daemonName(daemon.record)} version=${daemon.health.productVersion} launcher=${daemon.health.launcher}${previous && !same ? ` (previous ${daemonName(previous)})` : ""}`);
      return connection;
    } catch (error) {
      trayStatus(false);
      const failure = connectionFailure(error);
      log(`daemon reconnect failed: ${failure.problem}`);
      return failure;
    }
  });
  handle("desktop:provider-session-log", async (id, provider, action) => {
    await daemon.check();
    return openProviderSessionLog({ id, provider, action },
      (id, provider) => daemonRpc(daemon.record, "/api/assistant/conversations", { action: "provider-log", id, provider }),
      shell.showItemInFolder);
  });
  const explorer = (kind: "file" | "folder") => (event: IpcMainInvokeEvent, value: unknown) => {
    if (!trusted(event)) throw new Error("Untrusted sender.");
    const request = ++explorerRequest;
    const connection = initialConnection;
    const record = daemon.record;
    const frame = event.senderFrame;
    const current = () => {
      if (!record?.instanceId || request !== explorerRequest || connection !== initialConnection || record !== daemon.record ||
          explicitlyStopped || !window || window.isDestroyed() || frame !== event.sender.mainFrame || !trusted(event)) {
        throw new Error("Stale Explorer request.");
      }
      return shell;
    };
    return revealInExplorer(value, kind, async root => {
      await connection;
      current();
      const query = new URLSearchParams({ root, metadata: "0" });
      return daemonRpc(record, `/api/folder?${query}`, undefined, { instanceId: record.instanceId });
    }, current);
  };
  ipcMain.handle("desktop:open-folder", explorer("folder"));
  ipcMain.handle("desktop:show-file", explorer("file"));
  handle("desktop:open-log-folder", async () => {
    const directory = path.join(app.getPath("userData"), "logs");
    mkdirSync(directory, { recursive: true });
    const error = await shell.openPath(directory);
    if (error) throw new Error("Could not open the log folder.");
  });
  handle("desktop:open-plugin-folder", async () => {
    await initialConnection;
    const record = daemon.record;
    const { directory, instanceId } = await daemonRpc(record, "/daemon/plugin-source-folder");
    if (instanceId !== record.instanceId || instanceId !== daemon.record.instanceId ||
        typeof directory !== "string" || !path.isAbsolute(directory)) {
      throw new Error("Could not open the plugin folder.");
    }
    mkdirSync(directory, { recursive: true });
    const error = await shell.openPath(directory);
    if (error) throw new Error("Could not open the plugin folder.");
  });
  handle("desktop:info", () => info());
  handle("desktop:signed-in-user", signedInUser(log));
  handle("desktop:launch-at-login", login.read);
  handle("desktop:set-launch-at-login", login.write);
  handle("desktop:cli-state", () => cliIntegration?.state(log) ?? { status: "off", unsupported: true });
  handle("desktop:cli-set", (enabled) => {
    if (typeof enabled !== "boolean") throw new Error("Invalid CLI integration choice.");
    if (!cliIntegration) throw new Error("CLI integration is available in the installed Windows app.");
    return cliIntegration.setEnabled(enabled);
  });
  handle("desktop:set-theme", (value) => {
    if (value !== "system" && value !== "light" && value !== "dark") throw new Error("Unknown theme.");
    nativeTheme.themeSource = value;
    return nativeTheme.shouldUseDarkColors;
  }, true);
  ipcMain.handle("desktop:set-window-background", (event, color: unknown, overlay: unknown) => {
    if (!trusted(event, true)) throw new Error("Untrusted sender.");
    try {
      const colors = overlay as { color?: unknown; symbolColor?: unknown } | null;
      const valid = (value: unknown): value is string => typeof value === "string" && /^#[\da-f]{6}$/i.test(value);
      if (!valid(color) || !valid(colors?.color) || !valid(colors?.symbolColor)) throw new Error("Invalid window appearance.");
      const detached = detachedWindows.get(event.sender);
      if (detached) {
        detached.window.setBackgroundColor(color);
        return;
      }
      window?.setBackgroundColor(color);
      window?.setTitleBarOverlay({ color: colors.color, symbolColor: colors.symbolColor });
      appearanceReady = true;
      showWhenReady();
    } catch (error) {
      log(`window appearance failed: ${String(error)}`);
      if (connecting) { appearanceReady = true; showWhenReady(); }
      else showStartupWindow("window appearance failed");
      throw error;
    }
  });
  handle("desktop:set-channel", async (value) => {
    if (value !== "stable" && value !== "beta") throw new Error("Unknown release channel.");
    await updates.setChannel(parseChannel(value));
    return info();
  });
  handle("desktop:check", () => updates.check());
  handle("desktop:download", () => updates.download());
  handle("desktop:install", () => installUpdate());
  handle("desktop:release-notes", (version) => openExternal(releaseNotesUrl(typeof version === "string" ? version : undefined)));
  ipcMain.on("desktop:pending-work", (event, pending: unknown) => {
    event.returnValue = false;
    if (!trusted(event, true) || typeof pending !== "boolean") return;
    const detached = detachedWindows.get(event.sender);
    if (detached) detached.pending = pending;
    else pendingWindowWork = pending;
    event.returnValue = true;
  });
  ipcMain.on("desktop:restart-check-result", (event, id: unknown, check: unknown) => {
    if (!trusted(event) || typeof id !== "number") return;
    const record = typeof check === "object" && check !== null ? check as Record<string, unknown> : {};
    const answer: RestartCheck = record.ok === true ? { ok: true }
      : { ok: false, reason: typeof record.reason === "string" && record.reason ? record.reason : "The editor did not allow restarting." };
    restartAnswers.get(id)?.(answer);
  });
}

function confirmWindowUnload(target: BrowserWindow): boolean {
  return dialog.showMessageBoxSync(target, {
    type: "warning", buttons: ["Close without saving", "Keep editing"], defaultId: 1, cancelId: 1, noLink: true,
    title: brand.name.en, message: "Open tabs have unsaved changes or work in progress.",
    detail: "Closing can discard unsaved changes. Local document recovery keeps only the last successfully recorded applied edits. Keep editing to finish and save your work.",
  }) === 0;
}

function trackDetachedWindow(child: BrowserWindow): void {
  const contents = child.webContents;
  const state: DetachedWindow = { window: child, pending: true };
  detachedWindows.set(contents, state);
  child.once("closed", () => detachedWindows.delete(contents));
  if (process.platform === "win32") {
    child.on("query-session-end", event => {
      if (state.pending) event.preventDefault();
    });
  }
  contents.on("render-process-gone", () => { state.pending = true; });
  contents.on("will-prevent-unload", event => {
    if (!installing && !resetting && confirmWindowUnload(child)) event.preventDefault();
    else state.veto?.();
  });
  contents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });
  guardWindowNavigation(contents);
}

/** App windows never leave the bundled UI. A clicked link continues in the system browser; a redirect only stops. */
function guardWindowNavigation(contents: WebContents): void {
  contents.on("will-navigate", (event, url) => {
    if (trustedDesktopUrl(url)) return;
    event.preventDefault();
    openExternal(url);
  });
  contents.on("will-redirect", (event, url) => {
    if (!trustedDesktopUrl(url)) event.preventDefault();
  });
}

async function closeChildrenThenPrimary(primary: BrowserWindow): Promise<void> {
  closingDetached = true;
  const closed = await closeDetachedWindows([...detachedWindows.values()], child => {
    if (child.window.isDestroyed()) return Promise.resolve(true);
    return new Promise<boolean>(resolve => {
      const onClosed = () => finish(true);
      const finish = (closed: boolean) => {
        child.veto = undefined;
        child.window.removeListener("closed", onClosed);
        if (!closed) child.window.webContents.send("desktop:preserve-detached-tab", false);
        resolve(closed);
      };
      child.veto = () => finish(false);
      child.window.once("closed", onClosed);
      child.window.webContents.send("desktop:preserve-detached-tab", true);
      child.window.close();
    });
  });
  closingDetached = false;
  if (!closed) {
    exiting = false;
    if (installing) { installing = false; updates.cancelInstall(); }
    if (!primary.isDestroyed() && !resetting) primary.setEnabled(true);
  } else if (!primary.isDestroyed()) primary.close();
}

function createWindow(): void {
  readyToShow = false;
  appearanceReady = false;
  startupPending = true;
  const created = new BrowserWindow({
    width: 1400, height: 900, minWidth: 640, minHeight: 480, title: brand.name.en, show: false,
    // --layout-header-row (40px) minus --border-width (1px): native opaque paint must
    // stop before the web separator. Packaged tests check these tokens and OS pixels.
    titleBarStyle: "hidden", titleBarOverlay: { height: 39 },
    icon: path.join(appRoot, "icon.ico"),
    webPreferences: {
      preload: path.join(appRoot, "preload.cjs"),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false,
      devTools: !app.isPackaged,
    },
  });
  window = created;
  created.on("close", event => {
    if (detachedWindows.size) {
      event.preventDefault();
      if (!closingDetached) void closeChildrenThenPrimary(created);
      return;
    }
    if (exiting || installing || resetting) {
      // A native unsaved-work dialog must be visible even when removal starts in the tray.
      if (!startupPending) openWindow();
      return;
    }
    event.preventDefault();
    clearStartup();
    boot?.dispose();
    created.hide();
    if (!preferences.backgroundNoticeShown) {
      tray?.displayBalloon({ iconType: "info", title: `${brand.name.ko}가 백그라운드에서 실행 중입니다.`,
        content: "창을 닫아도 작업은 계속됩니다. 트레이의 '열기'로 돌아오고, '종료'로 앱과 Desktop이 시작한 daemon을 종료할 수 있습니다." });
      const next = { ...preferences, backgroundNoticeShown: true };
      preferences = next;
      try { writePreferences(preferencesFile(), next); }
      catch (error) { log(`Could not save background notice preference: ${String(error)}`); }
    }
  });
  if (process.platform === "win32") {
    // The installation helper sends this intent before WM_CLOSE, including to hidden windows.
    created.hookWindowMessage(INSTALLATION_CLOSE_MESSAGE, () => { exiting = true; });
    created.on("query-session-end", event => {
      // Cancel the OS query synchronously, before the asynchronous renderer unload guard.
      // Keep editing can then preserve both the window and the daemon, even from the tray.
      if (pendingWindowWork || [...detachedWindows.values()].some(item => item.pending)) event.preventDefault();
      exiting = true;
      created.close();
    });
    // Confirmed Windows shutdown may omit normal quit events. Use the same cleanup;
    // do not disconnect during the cancellable query before the unsaved-work guard.
    created.on("session-end", () => {
      exiting = true;
      void closeDaemon().catch(error => log(`session daemon shutdown failed: ${String(error)}`));
    });
  }
  const appearanceTimeout = (reason: string) => {
    if (!connecting) return showStartupWindow(reason);
    log(`window startup fallback: ${reason}`);
    appearanceReady = true;
    showWhenReady();
  };
  startupTimer = setTimeout(() => {
    startupTimer = undefined;
    if (readyToShow) return appearanceTimeout(`startup timed out after ${STARTUP_TIMEOUT_MS}ms`);
    appearanceReady = true; // Release only the cosmetic wait. Paint still requires ready-to-show.
    showWhenReady();
  }, STARTUP_TIMEOUT_MS);
  created.once("ready-to-show", () => {
    readyToShow = true;
    showWhenReady();
    if (startupPending && !appearanceReady) appearanceTimer = setTimeout(() => appearanceTimeout("appearance timed out after 5000ms"), APPEARANCE_TIMEOUT_MS);
  });
  const failed = (reason: string) => {
    if (!startupPending || exiting) return;
    showStartupWindow(reason);
    dialog.showErrorBox(brand.name.en, `The editor could not start.\n${reason}`);
  };
  created.webContents.on("did-fail-load", (_event, code, description, _url, isMainFrame) => {
    if (isMainFrame) failed(`renderer load failed (${code}): ${description}`);
  });
  created.webContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) { pendingWindowWork = true; explorerRequest++; }
  });
  created.webContents.on("render-process-gone", (_event, details) => {
    explorerRequest++;
    pendingWindowWork = true;
    const reason = `renderer exited: ${details.reason} (${details.exitCode})`;
    log(reason);
    failed(reason);
  });
  // The Editor's beforeunload asks before losing work; Electron needs the question shown here.
  created.webContents.on("will-prevent-unload", (event) => {
    if (resetting) {
      // The reset caller persists cancellation and confirms its helper has stopped
      // before enabling the window again.
      return;
    }
    if (installing) {
      // Work appeared after the Editor allowed the restart: keep the window and the update.
      installing = false;
      updates.cancelInstall();
      created.setEnabled(true);
      return;
    }
    if (startupPending) openWindow();
    if (confirmWindowUnload(created)) event.preventDefault();
    else exiting = false;
  });
  created.webContents.setWindowOpenHandler(({ url, disposition }) => {
    if (!closingDetached && !installing && !resetting && !exiting && isDetachedWindowRequest(url, disposition)) {
      return { action: "allow", outlivesOpener: true, overrideBrowserWindowOptions: {
        width: 1440, height: 900, minWidth: 640, minHeight: 480, title: brand.name.en, icon: path.join(appRoot, "icon.ico"),
        webPreferences: {
          preload: path.join(appRoot, "preload.cjs"),
          contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false,
          devTools: !app.isPackaged,
        },
      } };
    }
    openExternal(url);
    return { action: "deny" };
  });
  created.webContents.on("did-create-window", trackDetachedWindow);
  guardWindowNavigation(created.webContents);
  created.on("closed", () => {
    clearStartup();
    boot?.dispose();
    if (window === created) window = null;
  });
  void created.loadURL(DESKTOP_ENTRY).catch(error => failed(`renderer load failed: ${String(error)}`));
}

const requestedPaths = explorerArguments(process.argv, process.cwd(), log);
if (login.removing) {
  // NSIS calls the installed Electron app on removal only. Never start a daemon or Editor.
  app.whenReady().then(() => { login.write("off"); app.exit(0); }).catch(() => app.exit(1));
} else if (!app.requestSingleInstanceLock({ requests: requestedPaths })) {
  app.quit();
} else {
  if (app.isPackaged && __LITZIO_CHANGES__) {
    try { rememberVersion = versionChange(app.getPath("userData"), app.getVersion(), process.argv.includes("--updated")); }
    catch (error) { log(`Could not check the installed version: ${error}`); }
  }
  // No application menu: its Reload and DevTools shortcuts are not part of the Editor.
  Menu.setApplicationMenu(null);
  explorerQueue.push(...requestedPaths);
  app.on("second-instance", (_event, _argv, _directory, data) => secondInstance(data));
  app.on("before-quit", () => { exiting = true; });
  app.on("will-quit", () => { tray?.destroy(); tray = undefined; });
  app.on("web-contents-created", (_event, contents) => {
    contents.on("will-attach-webview", (event) => event.preventDefault());
  });
  app.whenReady().then(async () => {
    const resetResult = process.argv.find(arg => arg.startsWith("--app-reset-result="))?.slice("--app-reset-result=".length);
    if (resetResult) {
      try {
        if (!lstatSync(resetReceiptDirectory(resetResult)).isDirectory() || !lstatSync(resetResult).isFile()) throw new Error("Reset receipts must be local regular files.");
        const result = JSON.parse(readFileSync(resetResult, "utf8"));
        if (result.outcome !== "success") dialog.showMessageBoxSync({ type: "warning", message: "App reset was not completed.",
          detail: `${result.reason ?? "Some data could not be deleted."}\n${JSON.stringify(result.receipt?.results ?? [])}`, buttons: ["OK"] });
      } catch { dialog.showErrorBox(brand.name.en, "The app reset result could not be read. Inspect local data before trying again."); }
      finally {
        try { removeResetReceipt(resetResult); }
        catch (error) { log(`reset receipt cleanup failed: ${(error as NodeJS.ErrnoException).code ?? "invalid receipt path"}`); }
      }
    }
    log(`starting ${app.getVersion()}`);
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
      callback(canWriteClipboard(contents, permission, details));
    });
    session.defaultSession.setPermissionCheckHandler((contents, permission, origin, details) =>
      canWriteClipboard(contents, permission, details) && trustedDesktopUrl(origin));
    preferences = readPreferences(preferencesFile(), app.getVersion());
    const cliRoot = path.join(app.isPackaged ? process.resourcesPath : path.dirname(appRoot), "cli");
    first = firstDocument(process.argv.slice(app.isPackaged ? 1 : 2), app.getPath("userData"), appRoot, log, app.getVersion());
    // Explorer can start the app inside the chosen folder. Windows would not let that folder be
    // renamed or deleted while this process, or the daemon that inherits it, runs there.
    if (requestedPaths.length) process.chdir(path.dirname(process.execPath));
    daemon = new DesktopDaemon(app.getVersion(), process.execPath, path.join(cliRoot, "cli.mjs"), log);
    const target = `http://127.0.0.1:${daemonPort(daemon.channel)}`;
    protocol.handle("litzio", request => bundledUiResponse(path.join(appRoot, "ui"), request, target));
    if (app.isPackaged && process.platform === "win32" && process.env.LOCALAPPDATA) {
      // An unpacked package used for testing must never replace an installed app's registrations.
      if (existsSync(path.join(path.dirname(process.execPath), `Uninstall ${brand.executableName}.exe`))) {
        let source: DesktopDaemon["record"];
        const current = () => daemonConnected && source === daemon.record && !exiting && !installing && !resetting;
        refreshExplorer = explorerSync(async () => {
          source = daemon.record;
          return daemonRpc(source, "/api/plugin-screens", { action: "screens", screenCode: false }, { instanceId: source.instanceId });
        }, actions => registerExplorerFiles(actions, window!.webContents, appRoot, current, log), log, () => daemon.record.instanceId);
      }
      cliIntegration = new CliIntegration(process.execPath, process.env.LOCALAPPDATA, windowsEnvironment(log));
    }
    const { autoUpdater } = electronUpdater;
    if (__LITZIO_REQUIRE_SIGNED_UPDATES__ && autoUpdater instanceof electronUpdater.NsisUpdater) {
      autoUpdater.verifyUpdateCodeSignature = verifyUpdateSignature;
    }
    autoUpdater.logger = { info: (m: unknown) => log(`updater: ${String(m)}`), warn: (m: unknown) => log(`updater warning: ${String(m)}`),
      error: (m: unknown) => log(`updater error: ${String(m)}`), debug: () => {} };
    const unsupported = updatesUnsupported(autoUpdater);
    const announcedVersions = new Set<string>();
    updates = new UpdateController(autoUpdater as unknown as UpdaterPort, {
      installed: app.getVersion(),
      channel: preferences.channel,
      ...(unsupported ? { unsupported } : {}),
      emit: (state) => {
        if (window && !window.isDestroyed()) window.webContents.send("desktop:update-state", state);
        if (startHidden && tray && state.phase === "downloaded" && !announcedVersions.has(state.version)) {
          announcedVersions.add(state.version);
          tray.displayBalloon({ iconType: "info", title: brand.name.ko,
            content: `새 버전 ${state.version} 설치 준비가 끝났습니다. 트레이에서 ‘열기’를 선택한 뒤 제목 줄의 [업데이트]를 누르세요.` });
        }
      },
      saveChannel: (channel) => {
        const next = { ...preferences, channel };
        writePreferences(preferencesFile(), next);
        preferences = next;
      },
      ...(__LITZIO_REQUIRE_SIGNED_UPDATES__ ? { verifyDownloaded: async (files: unknown) => {
        if (!Array.isArray(files) || files.length !== 1 || typeof files[0] !== "string") throw new Error("No verified installer was downloaded.");
        const config = loadYaml(readFileSync(path.join(process.resourcesPath, "app-update.yml"), "utf8")) as { publisherName?: unknown };
        const names = typeof config.publisherName === "string" ? [config.publisherName] : config.publisherName;
        if (!Array.isArray(names) || !names.length || !names.every((name) => typeof name === "string" && name.trim())) throw new Error("No update publisher is configured.");
        const problem = await verifyUpdateSignature(names, files[0]);
        if (problem) throw new Error(problem);
      } } : {}),
      log,
    });
    registerIpc();
    log(`started ${app.getVersion()} (${preferences.channel}); ${unsupported ?? "updates on"}`);
    createWindow();
    createTray();
    boot = new BootWindow(appRoot, startHidden, log, cancelStartup, showWhenReady);
    initialConnection = daemon.connect(undefined, stage => boot?.progress(stage));
    // The renderer reports connection/protocol errors; the bundled window stays usable.
    void initialConnection.then(() => {
      trayStatus(true);
      connecting = false;
      boot.settled(!readyToShow || !appearanceReady);
      showWhenReady();
    }, async error => {
      if (daemonShutdown && error?.name === "AbortError") return;
      trayStatus(false);
      log(`daemon connection failed: ${shortenPaths(String(error))}`);
      if (daemon.needsRestartProbe && connectionFailure(error).kind === "other") {
        startupProbe = restartTarget();
        await startupProbe;
      }
      connecting = false;
      boot.settled(false);
      showWhenReady();
      if (startHidden) tray?.displayBalloon({ iconType: "error", title: brand.name.ko,
        content: "로컬 daemon에 연결하지 못했습니다. 트레이에서 ‘열기’를 선택해 다시 연결하세요." });
    });
    updates.start();
  }).catch(error => {
    void daemon?.close().catch(error => log(`daemon cleanup failed: ${String(error)}`));
    log(`startup failed: ${String(error)}`);
    try {
      dialog.showErrorBox(brand.name.en, `${brand.name.en} could not start.\n${String(error)}`);
    } finally {
      app.exit(1);
    }
  });
  app.on("window-all-closed", async () => {
    try { await closeDaemon(); } catch (error) {
      if (resetting) new ResetGuard().blockAfterFailedShutdown();
      log(`daemon shutdown failed: ${String(error)}`);
      dialog.showErrorBox(brand.name.en, "백그라운드 서비스가 종료됐는지 확인할 수 없습니다. 다시 실행한 뒤 로그를 확인하세요.");
      // A timeout is not proof that the installed executable is no longer in use.
      if (installing) { installing = false; updates.cancelInstall(); }
    }
    // Only the restart the Editor allowed installs an update; quitting the app never does.
    if (installing) {
      updates.finishInstall();
      // quitAndInstall quits after starting the installer; if it could not, the saved work is safe
      // and the app still ends rather than staying without a window.
      setTimeout(() => app.quit(), 5_000);
    } else {
      app.quit();
    }
  });
}

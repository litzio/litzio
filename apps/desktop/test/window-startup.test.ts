// Execute main's actual wiring with in-memory Electron/filesystem ports. Never launch the app.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { spawnSync } from "node:child_process";
import { realpathSync, readFileSync } from "node:fs";


import { createRequire } from "node:module";
import path from "node:path";
import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import { transformSync } from "esbuild";
import { DESKTOP_ENTRY, DESKTOP_ORIGIN, trustedDesktopUrl } from "../../editor/shared/desktop-origin.ts";
import { bundledUiResponse } from "../src/bundled-ui.ts";
import * as detachedWindows from "../src/detached-windows.ts";
import { daemonPort } from "../../editor/server/daemon-state.ts";
import * as daemonLog from "../../editor/server/daemon-log.ts";
import { loginSettings } from "../src/login-settings.ts";
import { releaseNotesUrl } from "../src/update-policy.ts";
import { explorerArguments, isExplorerRequest } from "../src/first-document.ts";
import { listFolder } from "../../editor/server/document-reader.ts";
import { revealInExplorer } from "../src/explorer.ts";
import { INSTALLATION_CLOSE_MESSAGE } from "../src/installation-lifecycle.ts";
import { brand } from "../../../brand.ts";

import type { UpdateState } from "../../editor/shared/desktop-bridge.ts";
import type { Session, WebContents } from "electron";

const main = new URL("../src/main.ts", import.meta.url);
const source = transformSync(readFileSync(main, "utf8"), {
  loader: "ts", format: "cjs", define: { "import.meta.url": JSON.stringify(main.href), __LITZIO_REQUIRE_SIGNED_UPDATES__: "false" },
}).code;

const bootSource = transformSync(readFileSync(new URL("../src/boot-window.ts", import.meta.url), "utf8"), {
  loader: "ts", format: "cjs",
}).code;

const pluginSourceFolder = path.resolve("/fixture-daemon-data/plugins");

async function start(options: { args?: string[]; loginWriteFails?: boolean; backgroundNoticeShown?: boolean; restartAllowed?: boolean; startupError?: boolean; logError?: boolean; openError?: string; loadError?: boolean; lock?: boolean; update?: UpdateState; daemonVersion?: string; daemonError?: string; daemonPending?: boolean; stopChoice?: number; closeError?: string; installationError?: string; packaged?: boolean; resetCloseRefused?: boolean;
  resetFailures?: ("startup" | "write" | "notify" | "stop")[]; locale?: string;
  listFolder?: (root: string) => Promise<void>; pluginFolderInstance?: string } = {}) {
  const preferences: unknown[] = [];
  const versions: string[] = [];
  const logs: string[] = [], errors: unknown[][] = [], alerts: string[] = [];
  const shown: string[] = [];
  const directories: string[] = [], opened: string[] = [], external: string[] = [];
  const daemonCalls: string[] = [], confirmations: any[] = [];
  const resetCalls: any[] = [];
  const helper = new EventEmitter();
  const daemons: any[] = [];
  const mainProcess = Object.assign(new EventEmitter(), { argv: ["/fake-app.exe", ...options.args ?? []], platform: "win32", env: {}, resourcesPath: "/fake-resources", pid: 123, execPath: "/fake-app.exe",
    cwd: () => path.resolve("/launch"), chdir: (directory: string) => { directories.push(`chdir ${directory}`); } });
  const timers = new Map<number, { run: () => void; ms: number }>();
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const listeners = new Map<string, (event: any, ...args: unknown[]) => void>();
  let finishConnection!: () => void;
  let timerId = 0, exits = 0, quits = 0;
  const trays: Tray[] = [];
  let menu: any[] = [];
  class Tray extends EventEmitter {
    tooltip = ""; balloons: any[] = []; destroyed = false;
    constructor(readonly icon: string) { super(); trays.push(this); }
    setToolTip(value: string) { this.tooltip = value; }
    setContextMenu(value: any[]) { menu = value; }
    displayBalloon(value: any) { this.balloons.push(value); }
    destroy() { this.destroyed = true; }
  }
  let restartAnswer: ((...args: any[]) => void) | undefined;
  class Window extends EventEmitter {
    visible = false; minimized = false; shows = 0; focused = false; destroyed = false;
    closeRefused = false;
    hooks = new Map<number, () => void>();
    loaded = "";
    background = ""; overlay: unknown;
    windowOpenHandler?: (details: { url: string; disposition: string }) => {
      action: "allow" | "deny"; outlivesOpener?: boolean; overrideBrowserWindowOptions?: unknown;
    };
    webContents = Object.assign(new EventEmitter(), {
      mainFrame: { url: DESKTOP_ENTRY }, ipc: new EventEmitter(),
      steps: [] as string[],
      setWindowOpenHandler: (handler: Window["windowOpenHandler"]) => { this.windowOpenHandler = handler; },
      reopened: 0, folderRequests: 0,
      send(channel: string, id: number | string) {
        if (channel === "boot:stage") this.steps.push(String(id));
        if (channel === "desktop:reopened") this.reopened++;
        if (channel === "desktop:explorer-request") this.folderRequests++;
        if (channel === "desktop:restart-check") restartAnswer?.({ sender: this, senderFrame: this.mainFrame }, id, options.restartAllowed === false ? { ok: false, reason: "Unsaved draft" } : { ok: true });
      },
    });
    constructor(readonly options: unknown) { super(); windows.push(this); }
    openPopup(url: string, disposition = "new-window") {
      const result = this.windowOpenHandler?.({ url, disposition });
      if (result?.action !== "allow") return;
      const child = new Window(result.overrideBrowserWindowOptions);
      child.webContents.mainFrame.url = url;
      this.webContents.emit("did-create-window", child);
      return { child, outlivesOpener: result.outlivesOpener };
    }
    isDestroyed() { return this.destroyed; }
    isVisible() { return this.visible; }
    isMinimized() { return this.minimized; }
    restore() { this.minimized = false; }
    focus() { this.focused = true; }
    show() { this.visible = true; this.shows++; this.emit("show"); }
    isFocused() { return this.focused; }
    showInactive() { this.show(); }
    destroy() { this.destroyed = true; this.emit("closed"); }
    hide() { this.visible = false; }
    hookWindowMessage(message: number, callback: () => void) { this.hooks.set(message, callback); }
    enabled = true;
    isEnabled() { return this.enabled; }
    setEnabled(enabled: boolean) { this.enabled = enabled; }
    close() {
      if (this.destroyed) return;
      let prevented = false;
      this.emit("close", { preventDefault() { prevented = true; } });
      if (prevented) return;
      if (this.closeRefused || options.resetCloseRefused) {
        let leave = false;
        this.webContents.emit("will-prevent-unload", { preventDefault() { leave = true; } });
        if (!leave) return;
      }
      this.destroyed = true; this.emit("closed");
      if (windows.every(window => window.destroyed)) app.emit("window-all-closed");
    }
    setBackgroundColor(color: string) { this.background = color; }
    setTitleBarOverlay(overlay: unknown) { this.overlay = overlay; }
    loadURL(url: string) { this.loaded = this.webContents.mainFrame.url = url; return options.loadError ? Promise.reject(new Error("load rejected")) : Promise.resolve(); }
  }
  let applicationMenu: unknown;
  const windows: Window[] = [];
  const loginWrites: boolean[] = [];
  const lockData: unknown[] = [];
  const loginItems: Electron.LaunchItems[] = [];
  const app = Object.assign(new EventEmitter(), {
    getLocale: () => options.locale ?? "en-US",
    getLoginItemSettings: () => ({ launchItems: loginItems }),
    setLoginItemSettings: (item: Required<Electron.Settings>) => {
      loginWrites.push(item.openAtLogin);
      if (options.loginWriteFails) return;
      const existing = loginItems.findIndex(entry => entry.name === item.name);
      if (existing >= 0) loginItems.splice(existing, 1);
      if (item.openAtLogin) loginItems.push({ name: item.name, path: item.path, args: item.args, scope: "user", enabled: item.enabled });
    },
    isPackaged: options.packaged ?? false, requestSingleInstanceLock: (data: unknown) => { lockData.push(data); return options.lock !== false; },
    relaunch: () => daemonCalls.push("relaunch"),
    quit: () => { quits++; app.emit("before-quit"); if (windows[0] && !windows[0].destroyed) windows[0].close(); }, exit: (code: number) => { assert.equal(code, options.args?.[0] === "--remove-login-item" ? 0 : 1); exits++; },
    setAppUserModelId() {}, setPath() {}, whenReady: () => Promise.resolve(), getPath: () => "/fake-user-data", getVersion: () => "0.0.3-beta.1",
  });
  const permissions: {
    request: Parameters<Session["setPermissionRequestHandler"]>[0];
    check: Parameters<Session["setPermissionCheckHandler"]>[0];
  } = { request: null, check: null };
  const require = createRequire(import.meta.url);
  let emitUpdate!: (state: UpdateState) => void;
  const dependencies: Record<string, unknown> = {
    "./detached-windows.ts": detachedWindows,
    "./provider-session-log.ts": { openProviderSessionLog: async () => assert.fail("Provider logs must not open during startup.") },
    "../../../brand.ts": { brand },
    "electron": {
      app, BrowserWindow: Window, Tray, dialog: { showMessageBoxSync: (_target: unknown, details: any) => { confirmations.push(details); return options.stopChoice ?? 0; }, showErrorBox: (_title: string, message: string) => alerts.push(message) },
      ipcMain: { handle: (name: string, handler: (event: unknown, ...args: unknown[]) => unknown) => handlers.set(name, handler), on: (name: string, handler: (...args: any[]) => void) => { listeners.set(name, handler); if (name === "desktop:restart-check-result") restartAnswer = handler; } },
      systemPreferences: { getAnimationSettings: () => ({ prefersReducedMotion: true }) },
      Menu: { setApplicationMenu(value: unknown) { applicationMenu = value; }, buildFromTemplate: (items: any[]) => items }, nativeTheme: {}, protocol: { registerSchemesAsPrivileged() {}, handle() {} },
      session: { defaultSession: {
        setPermissionRequestHandler(handler: typeof permissions.request) {
          if (options.startupError) throw new Error("permission setup failed");
          permissions.request = handler;
        },
        setPermissionCheckHandler(handler: typeof permissions.check) { permissions.check = handler; },
      } },
      shell: { openExternal: async (url: string) => { external.push(url); }, showItemInFolder: (file: string) => shown.push(file), openPath: async (directory: string) => { opened.push(directory); return options.openError ?? ""; } },
    },
    "node:fs": {
      mkdirSync(directory: string) { if (options.logError && directory.endsWith("logs")) throw new Error("log directory denied"); directories.push(directory); },
      appendFileSync: (_file: string, message: string) => logs.push(message), existsSync: (file: string) => file.endsWith("reset-helper.cjs"),
      mkdtempSync: () => "/fake-temp/litzio-reset-result-fixture", rmSync() { resetCalls.push({ cleanup: true }); },
      writeFileSync(file: string) {
        resetCalls.push({ write: file });
        if (options.resetFailures?.includes("write")) throw new Error("write denied");
        resetCalls.push({ cancelledFile: file });
      },
    },
    "node:os": { tmpdir: () => "/fake-temp" },
    "./reset-receipt.ts": { RESET_RECEIPT_PREFIX: "litzio-reset-result-" },
    "node:child_process": { spawn: (_exe: string, args: string[], settings: unknown) => {
      resetCalls.push({ spawn: args, settings });
      const child = Object.assign(helper, { connected: true, exitCode: null, signalCode: null, stdout: { resume() {} }, stderr: { resume() {} }, unref() {}, send(request: any, sent?: () => void) {
        resetCalls.push(request);
        if (request.cancel && options.resetFailures?.includes("notify")) throw new Error("IPC closed");
        if (request.approve) assert.ok(windows[0].destroyed, "only approve after close");
        sent?.();
        if (request.parentPid) void setImmediate().then(() => options.resetFailures?.includes("startup")
          ? child.emit("error", new Error("startup failed")) : child.emit("message", { waiting: true }));
      } });
      return child;
    } },
    "../../editor/server/codex-app-server.ts": { stopAgentProcess: async () => {
      resetCalls.push({ stopRequested: true });
      if (options.resetFailures?.includes("stop")) throw new Error("stop failed");
      resetCalls.push({ stopped: true });
    } },
    "electron-updater/out/AppAdapter.js": { getAppCacheDir: () => "/fake-cache" },
    "../../editor/server/reset-guard.ts": { ResetGuard: class { actor() { return () => {}; } blockAfterFailedShutdown() { resetCalls.push({ uncertainWriter: true }); } } },
    "../../editor/server/app-reset.ts": { localResetLocations: () => ({ host: "fixture-host" }), resetHostPaths: () => ({ same: true }),
      inspectAppReset: () => ({ revision: "reviewed-fixture", targets: [], retained: [] }) },
    "electron-updater": { autoUpdater: {} }, "js-yaml": {},
    "../../editor/shared/desktop-origin.ts": { DESKTOP_ENTRY, DESKTOP_ORIGIN, trustedDesktopUrl },
    "./bundled-ui.ts": { bundledUiResponse },
    "./daemon-client.ts": { DesktopDaemon: class {
      channel = "beta";
      record = { url: "http://127.0.0.1:23456", pid: 4321, instanceId: "first-instance" };
      get health() { return { instanceId: this.record.instanceId, productVersion: options.daemonVersion ?? "0.0.3-beta.1", launcher: "cli-start" }; }
      next?: { url: string; pid: number; instanceId: string }; checkError?: string; connectError?: string;
      constructor() { daemons.push(this); }
      needsRestartProbe = false;
      closeReason?: string;
      async connect(_restart?: string, stage?: (value: string) => void) { daemonCalls.push("connect"); Object.assign(this, { stage }); if (options.daemonPending) await new Promise<void>(resolve => { finishConnection = resolve; }); if (options.daemonError) throw new Error(options.daemonError);
        if (this.connectError) throw new Error(this.connectError); if (this.next) this.record = this.next; } async close(reason?: string) { this.closeReason = reason; daemonCalls.push("close"); if (options.closeError) throw new Error(options.closeError); }
      async check() { daemonCalls.push("check"); if (this.checkError) throw new Error(this.checkError); } async stopExplicitly() { daemonCalls.push("stop"); }
    } },
    "../../editor/server/daemon-log.ts": daemonLog,
    "../../editor/server/daemon-state.ts": { daemonPort, async daemonRpc(record: { instanceId: string }, route: string, _body?: unknown, headers?: { instanceId?: string }) {
      if (route.startsWith("/api/folder?")) {
        assert.equal(headers?.instanceId, record.instanceId);
        const root = new URL(route, "http://localhost").searchParams.get("root")!;
        const result = listFolder(root);
        await options.listFolder?.(root);
        return result;
      }
      if (route === "/daemon/plugin-source-folder") return { directory: pluginSourceFolder, instanceId: options.pluginFolderInstance ?? record.instanceId };
      return { same: true };
    }, processStart: () => "fixture-parent", processStartAsync: async () => "fixture-parent" },
    "./login-settings.ts": { loginSettings },
    "./explorer-files.ts": { explorerSync: () => async () => {} },
    "./explorer.ts": { revealInExplorer },
    "./screen-capture.ts": { capturePluginScreen: (target: Window, bounds: unknown) => ({ target, bounds }) },
    "./web-tabs.ts": { webTabs: (primary: () => Window, connectedPort: () => number | undefined) =>
      Object.assign((id: string, action: string) => ({ target: primary(), port: connectedPort(), id, action }), { jira: () => ({}) }) },
    "./first-document.ts": { firstDocument() {}, explorerArguments, isExplorerRequest },
    "./preferences.ts": {
      versionChange: (_directory: string, version: string, updated: boolean) => () => versions.push(updated ? `updated:${version}` : version),
      readPreferences: () => ({ channel: "beta", backgroundNoticeShown: options.backgroundNoticeShown ?? false }),
      writePreferences: (_file: string, value: unknown) => preferences.push(JSON.parse(JSON.stringify(value))),
    },
    "./installation-lifecycle.ts": { INSTALLATION_CLOSE_MESSAGE, installationPort() {}, async checkInstallation() { if (options.installationError) throw new Error(options.installationError); } },
    "./updates.ts": { UpdateController: class { channel = "beta"; state = options.update ?? { phase: "idle" };
      constructor(_updater: unknown, config: { emit(state: UpdateState): void }) { emitUpdate = config.emit; }
      start() { if (options.update?.phase === "downloaded") emitUpdate(options.update); }
      stop() {}
      beginInstall() { return { version: "0.3.0-beta.1" }; }
      cancelInstall() { daemonCalls.push("cancel-install"); }
      finishInstall() { daemonCalls.push("install"); }
    } },
    "./update-policy.ts": { releaseNotesUrl }, "./signatures.ts": {}, "./github-provider.ts": {}, "./cli-integration.ts": {}, "./windows-environment.ts": {}, "./signed-in-user.ts": { signedInUser: () => async () => null },
  };
  const context = {
    __LITZIO_CHANGES__: "### Changes",
    require: (name: string) => {
      if (name in dependencies) return dependencies[name];
      if (name === "node:path" || name === "node:url") return require(name);
      throw new Error(`Unmocked main dependency: ${name}. Inject an isolated test port.`);
    },
    process: mainProcess, URL, URLSearchParams, Error,
    console: { error: (...args: unknown[]) => errors.push(args) },
    setTimeout: (run: () => void, ms: number) => { timers.set(++timerId, { run, ms }); return timerId; },
    clearTimeout: (id: number) => timers.delete(id),
  };
  const bootModule = { exports: {} };
  runInNewContext(bootSource, { ...context, module: bootModule });
  dependencies["./boot-window.ts"] = bootModule.exports;
  runInNewContext(source, context);
  await setImmediate();
  const window = windows[0]!;
  const reportPendingWork = (pending: unknown, trusted = true, source = window) => {
    const event = { sender: source.webContents, senderFrame: trusted ? source.webContents.mainFrame : {}, returnValue: undefined as unknown };
    listeners.get("desktop:pending-work")!(event, pending);
    return event.returnValue;
  };
  if (window) reportPendingWork(false); // The mounted stand-in Editor has no pending work.
  const appearance = (color: unknown = "#ffffff", overlay: unknown = { color: "#f6f7f9", symbolColor: "#20242c" }, trusted = true) =>
    handlers.get("desktop:set-window-background")!({ sender: window.webContents, senderFrame: trusted ? window.webContents.mainFrame : {} }, color, overlay);
  const timeout = (ms = 5_000) => {
    const pending = [...timers.entries()].find(([, timer]) => timer.ms === ms);
    assert.ok(pending, `a ${ms}ms recovery timer must exist`);
    const [id, { run }] = pending;
    timers.delete(id);
    run();
  };
  const invoke = (channel: string, args: unknown[], trusted = true, source = window) => handlers.get(channel)!({
    sender: source.webContents, senderFrame: trusted ? source.webContents.mainFrame : {},
  }, ...args);
  return { windows, finishConnection: () => finishConnection(), lockData, loginWrites, loginItems, applicationMenu, daemons, reportPendingWork, trays, menu, daemonCalls, resetCalls, helper, confirmations, app, mainProcess, directories, opened, external, shown, window, logs, errors, alerts, timers, appearance, timeout, preferences, invoke,
    versions, permissions, emitUpdate, exits: () => exits, quits: () => quits };
}

test("Desktop grants only sanitized clipboard writes from its own top-level bundled UI", async () => {
  const { window, permissions: { request, check } } = await start();
  assert.ok(request);
  assert.ok(check);
  const appContents = window.webContents as unknown as WebContents;
  const otherContents = {} as WebContents;
  const mainFrame = { isMainFrame: true, requestingUrl: DESKTOP_ENTRY };
  const foreignFrame = { ...mainFrame, requestingUrl: "https://app/index.html" };
  const subframe = { ...mainFrame, isMainFrame: false };
  const write = "clipboard-sanitized-write";
  const cases: [WebContents, Parameters<typeof request>[1], typeof mainFrame, boolean][] = [
    [appContents, write, mainFrame, true],
    [appContents, "clipboard-read", mainFrame, false],
    [appContents, "deprecated-sync-clipboard-read", mainFrame, false],
    [appContents, "notifications", mainFrame, false],
    [appContents, write, foreignFrame, false],
    [appContents, write, subframe, false],
    [otherContents, write, mainFrame, false],
  ];
  for (const [contents, permission, details, allowed] of cases) {
    const replies: boolean[] = [];
    request(contents, permission, result => replies.push(result), details);
    assert.deepEqual(replies, [allowed]);
    assert.equal(check(contents, permission, DESKTOP_ORIGIN, details), allowed);
  }
  assert.equal(check(null, write, DESKTOP_ORIGIN, mainFrame), false);
  assert.equal(check(appContents, write, "https://app", mainFrame), false);
});

test("reset handoff requires a reviewed plan, trusted sender and clean work; late unload refusal cancels its helper", async () => {
  const dirty = await start({ restartAllowed: false });
  assert.equal((await dirty.invoke("desktop:reset-app", [true, "reviewed-fixture"]) as any).ok, false);
  assert.deepEqual(dirty.resetCalls, []);
  assert.equal(dirty.window.destroyed, false);
  const stale = await start();
  assert.equal((await stale.invoke("desktop:reset-app", [false, "stale"]) as any).ok, false);
  assert.deepEqual(stale.resetCalls, []);
  assert.throws(() => stale.invoke("desktop:reset-app", [false, "reviewed-fixture"], false), /Untrusted/);
  const allowed = await start();
  const detached = allowed.window.openPopup(`${DESKTOP_ENTRY}?detachedTab=de70e213-2bbe-4326-998a-af9d721b5b5f`)!.child;
  assert.equal((await allowed.invoke("desktop:reset-app", [true, "reviewed-fixture"]) as any).ok, false);
  assert.equal(allowed.resetCalls.length, 0);
  assert.equal(detached.enabled, true);
  assert.equal(allowed.reportPendingWork(false, true, detached), true);
  assert.equal((await allowed.invoke("desktop:reset-app", [true, "reviewed-fixture"]) as any).ok, true);
  assert.equal(detached.destroyed, true);
  assert.equal(allowed.window.destroyed, true);
  assert.equal(allowed.resetCalls[1].parentStarted, "fixture-parent");
  assert.equal(allowed.resetCalls[1].removeFolders, true);
  assert.equal(allowed.resetCalls[0].settings.windowsHide, true);
  assert.ok(allowed.resetCalls.some(call => call.approve === true));
  const late = await start({ resetCloseRefused: true });
  assert.equal((await late.invoke("desktop:reset-app", [false, "reviewed-fixture"]) as any).ok, false);
  assert.equal(late.window.destroyed, false);
  assert.ok(late.resetCalls.some(call => call.cancel));
  const recorded = late.resetCalls.findIndex(call => call.cancelledFile === late.resetCalls[1].receipt + ".cancel");
  assert.ok(recorded >= 0 && recorded < late.resetCalls.findIndex(call => call.stopped), "revoke on disk before confirming helper stop");
  assert.equal(late.window.enabled, true);
  assert.ok(!late.resetCalls.some(call => call.approve));
  const unconfirmed = await start({ closeError: "Daemon exit was not confirmed" });
  await unconfirmed.invoke("desktop:reset-app", [false, "reviewed-fixture"]);
  await setImmediate();
  assert.ok(unconfirmed.resetCalls.some(call => call.uncertainWriter), "unconfirmed daemon exit blocks the post-exit helper from deleting data");
});

for (const failures of [["write"], ["startup", "write"], ["notify"], ["stop"], ["write", "notify", "stop"]] as const) {
  test(`reset cancellation attempts all safeguards despite failure of ${failures.join(", ")}`, async () => {
    const locale = failures.length === 1 ? "ko-KR" : "en-US";
    const h = await start({ resetCloseRefused: true, resetFailures: [...failures], locale });
    const result = h.invoke("desktop:reset-app", [false, "reviewed-fixture"]);
    await setImmediate();
    await setImmediate(); // Deliver the helper's readiness or startup error.
    assert.ok(h.resetCalls.some(call => call.write === h.resetCalls[1].receipt + ".cancel"));
    assert.ok(h.resetCalls.some(call => call.cancel));
    assert.ok(h.resetCalls.some(call => call.stopRequested));
    assert.ok(!h.resetCalls.some(call => call.approve));
    if (failures.some(failure => failure === "stop")) {
      assert.equal(h.window.enabled, false);
      assert.ok(!h.resetCalls.some(call => call.cleanup));
      assert.equal(h.alerts.length, 1);
      assert.match(h.alerts[0], locale === "ko-KR" ? /기다/ : /wait/i);
      h.helper.emit("exit", 0);
    }
    assert.equal((await result as any).ok, false);
    assert.equal(h.window.enabled, true);
    assert.ok(h.resetCalls.some(call => call.cleanup));
  });
}

test("reset locks existing detached windows until the cancelled helper exits", async () => {
  const h = await start({ resetFailures: ["startup", "stop"] });
  const first = h.window.openPopup(`${DESKTOP_ENTRY}?detachedTab=de70e213-2bbe-4326-998a-af9d721b5b5f`)!.child;
  const second = h.window.openPopup(`${DESKTOP_ENTRY}?detachedTab=51a6179b-118d-4cb0-92a4-fd417f4b8401`)!.child;
  const disabled = h.window.openPopup(`${DESKTOP_ENTRY}?detachedTab=4b831182-cd60-4c38-9f31-939774e147fa`)!.child;
  disabled.setEnabled(false);
  for (const child of [first, second, disabled]) assert.equal(h.reportPendingWork(false, true, child), true);
  const reset = h.invoke("desktop:reset-app", [false, "reviewed-fixture"]);
  assert.deepEqual([h.window.enabled, first.enabled, second.enabled], [false, false, false]);
  second.destroy();
  await setImmediate();
  await setImmediate();
  assert.equal(h.alerts.length, 1);
  assert.equal(first.enabled, false);
  h.helper.emit("exit", 0);
  assert.equal((await reset as any).ok, false);
  assert.ok(!h.resetCalls.some(call => call.approve));
  assert.deepEqual([h.window.enabled, first.enabled, second.enabled, disabled.enabled], [true, true, false, false]);
});

test("a late install request cannot enable the window before the cancelled reset helper exits", async () => {
  const h = await start({
    packaged: true, installationError: "Stop CLI daemon first",
    update: { phase: "downloaded", version: "0.3.0-beta.1", prerelease: true },
    resetCloseRefused: true, resetFailures: ["write", "notify", "stop"],
  });
  const reset = h.invoke("desktop:reset-app", [false, "reviewed-fixture"]);
  await setImmediate(); // The request has been sent, but the helper has not replied yet.
  assert.ok(h.resetCalls.some(call => call.parentPid));
  assert.equal(h.window.enabled, false);
  assert.equal((await h.invoke("desktop:install", []) as any).ok, false);
  assert.equal(h.window.enabled, false);
  await setImmediate();
  assert.equal(h.alerts.length, 1);
  assert.equal(h.window.enabled, false);
  assert.ok(!h.resetCalls.some(call => call.approve));
  h.helper.emit("exit", 0);
  assert.equal((await reset as any).ok, false);
  assert.equal(h.window.enabled, true);
});

test("Windows startup uses the current user's enabled registration and checks writes", async () => {
  const h = await start({ packaged: true });
  const read = () => h.invoke("desktop:launch-at-login", []);
  assert.equal(read(), "off");
  assert.throws(() => h.invoke("desktop:set-launch-at-login", [false]));
  assert.equal(h.invoke("desktop:set-launch-at-login", ["tray"]), "tray");
  const item = h.loginItems[0];
  assert.equal(item.path, h.mainProcess.execPath);
  assert.equal(item.args.join(" "), "litzio-launch-at-login");
  assert.equal(read(), "tray");
  item.enabled = false;
  assert.equal(read(), "off");
  assert.equal(h.invoke("desktop:set-launch-at-login", ["window"]), "window");
  assert.equal(h.loginItems.length, 1);
  assert.equal(read(), "window");
  const visible = await start({ packaged: true, args: h.loginItems[0].args });
  visible.window.emit("ready-to-show");
  assert.equal(visible.window.visible, false);
  visible.appearance();
  assert.equal(visible.window.visible, true);
  assert.equal(h.invoke("desktop:set-launch-at-login", ["off"]), "off");
  assert.equal(h.loginItems.length, 0);
  const removal = await start({ packaged: true, args: ["--remove-login-item"] });
  assert.deepEqual(removal.loginWrites, [false]);
  assert.equal(removal.exits(), 1);
  assert.deepEqual(removal.daemonCalls, []);
  assert.equal(removal.trays.length, 0);
  const denied = await start({ packaged: true, loginWriteFails: true });
  assert.throws(() => denied.invoke("desktop:set-launch-at-login", ["tray"]), /Could not change/);
  const dev = await start({ args: item.args });
  assert.equal(dev.invoke("desktop:launch-at-login", []), null);
  assert.throws(() => dev.invoke("desktop:set-launch-at-login", ["tray"]));
  dev.timeout(15000);
  assert.equal(dev.window.visible, true);
});

test("only the visible primary Editor consumes the installed changes after startup", async () => {
  const h = await start({ packaged: true, args: ["--updated"] });
  const changes = () => (h.invoke("desktop:startup", []) as { changes: { automatic: boolean; url: string } }).changes;
  assert.equal(changes().url, releaseNotesUrl("0.0.3-beta.1"));
  h.appearance(); h.window.emit("ready-to-show");
  assert.equal(changes().automatic, true);
  assert.throws(() => h.invoke("desktop:changes-handled", [], false), /Untrusted/);
  h.invoke("desktop:changes-handled", []);
  assert.equal(changes().automatic, false);
  assert.deepEqual(h.versions, ["updated:0.0.3-beta.1"]);
});

test("login keeps the live Editor hidden until an explicit open or quit", async () => {
  const login = { packaged: true, args: ["litzio-launch-at-login"] };
  const h = await start({ ...login, update: { phase: "downloaded", version: "0.3.0", prerelease: false } });
  assert.match(h.trays[0].balloons[0].content, /0\.3\.0/);
  for (const version of ["0.3.0", "0.4.0", "0.3.0"]) {
    h.emitUpdate({ phase: "checking" });
    h.emitUpdate({ phase: "downloading", version, prerelease: false, percent: 0, transferred: 0, total: 0 });
    h.emitUpdate({ phase: "downloaded", version, prerelease: false });
  }
  assert.equal(h.trays[0].balloons.length, 2, "each downloaded version is announced once per run");
  assert.match(h.trays[0].balloons[1].content, /0\.4\.0/);
  h.appearance();
  h.window.emit("ready-to-show");
  assert.equal(h.window.shows, 0);
  assert.equal(h.timers.size, 0);
  assert.deepEqual(h.daemonCalls, ["connect"]);
  h.invoke("desktop:changes-handled", []);
  assert.deepEqual(h.versions, []);
  h.app.emit("second-instance");
  assert.equal(h.window.visible, true);
  assert.deepEqual(h.versions, ["0.0.3-beta.1"]);
  const failed = await start({ ...login, daemonError: "offline" });
  failed.timeout(15000);
  assert.equal(failed.window.shows, 0);
  assert.equal(failed.trays[0].balloons[0].iconType, "error");
  failed.menu.find(item => item.label === "열기").click();
  assert.equal(failed.window.visible, true);
  const quit = await start({ ...login, stopChoice: 1 });
  quit.menu.find(item => item.label === "종료").click();
  await setImmediate();
  assert.equal(quit.confirmations.length, 1);
  assert.deepEqual(quit.daemonCalls, ["connect", "close"]);
  assert.equal(quit.daemons[0].closeReason, "tray");
});

test("folder requests wait for the Editor, open once in order and reveal a hidden window", async () => {
  const folder = (name: string) => path.resolve("/launch", name);
  const h = await start({ packaged: true, args: ["--open-folder=first"] });
  const next = () => h.invoke("desktop:next-explorer-request", []);
  const launch = (folders: unknown) => h.app.emit("second-instance", {}, ["--open-folder=ignored-argv"], "/elsewhere", { requests: folders });
  // The process leaves the chosen folder so that Windows can still rename or delete it.
  assert.ok(h.directories.includes(`chdir ${path.dirname("/fake-app.exe")}`));
  h.appearance(); h.window.emit("ready-to-show");
  launch([folder("second"), folder("third")]);
  launch(["relative", 7, null]);
  h.app.emit("second-instance", {}, [], "", undefined);
  assert.throws(() => h.invoke("desktop:next-explorer-request", [], false), /Untrusted sender/);
  assert.deepEqual([next(), next(), next(), next()], [folder("first"), folder("second"), folder("third"), undefined]);

  h.window.close();
  assert.equal(h.window.isVisible(), false);
  const notified = h.window.webContents.folderRequests;
  launch([folder("tray")]);
  assert.equal(h.window.isVisible(), true);
  assert.equal(h.window.webContents.folderRequests, notified + 1);
  assert.equal(next(), folder("tray"));

  launch([folder("pending at quit")]);
  h.app.emit("before-quit");
  launch([folder("during quit")]);
  assert.equal(next(), undefined, "an exiting app opens nothing");

  const login = await start({ packaged: true, args: ["litzio-launch-at-login"] });
  login.app.emit("second-instance", {}, [], "", { requests: [folder("login")] });
  assert.equal(login.window.isVisible(), false);
  login.appearance(); login.window.emit("ready-to-show");
  assert.equal(login.window.isVisible(), true);
  assert.equal(login.invoke("desktop:next-explorer-request", []), folder("login"));

  const file = { plugin: "fixture.sim", actionId: "read", path: folder("한글 & ^ %TEMP%.litzsim") };
  const arg = `--open-plugin-file=fixture.sim:read:${file.path}`;
  const first = await start({ packaged: true, args: [arg] });
  const second = await start({ lock: false, args: ["--open-folder=from second", arg] });
  assert.ok(first.directories.includes(`chdir ${path.dirname("/fake-app.exe")}`));
  first.app.emit("second-instance", {}, [], "", second.lockData[0]);
  const take = (ready: boolean) => first.invoke("desktop:next-explorer-request", [ready]);
  assert.equal(take(false), undefined, "a loading plugin holds later folders in order");
  assert.deepEqual([take(true), take(false), take(true), take(true)], [file, folder("from second"), file, undefined]);
  assert.equal(JSON.stringify(second.lockData), JSON.stringify([{ requests: [folder("from second"), file] }]));
});

test("startup waits for paint and appearance in either order; later updates never reveal a hidden window", async () => {
  for (const paintFirst of [true, false]) {
    const h = await start();
    if (paintFirst) h.window.emit("ready-to-show"); else h.appearance();
    assert.equal(h.window.visible, false);
    if (paintFirst) h.appearance(); else h.window.emit("ready-to-show");
    assert.equal(h.window.visible, true);
    assert.equal(h.window.background, "#ffffff");
    assert.equal(h.timers.size, 0);
    h.window.visible = false;
    h.appearance("#123456");
    assert.equal(h.window.visible, false);
  }
});

test("startup deadline reveals once without first paint; late signals cannot reveal again", async t => {
  for (const appearanceFirst of [false, true]) {
    await t.test(`appearance ${appearanceFirst ? "received" : "missing"}`, async () => {
      const h = await start();
      if (appearanceFirst) h.appearance();
      assert.equal(h.window.shows, 0);
      h.timeout(15_000);
      assert.equal(h.window.shows, 1);
      assert.equal(h.timers.size, 0);
      assert.match(h.logs.join(""), /startup timed out after 15000ms/);
      h.window.visible = false;
      h.window.emit("ready-to-show");
      h.appearance();
      assert.equal(h.window.shows, 1);
      assert.equal(h.window.visible, false);
      assert.equal(h.timers.size, 0);
    });
  }
});

test("first paint does not extend the absolute startup deadline", async () => {
  const h = await start();
  const deadline = [...h.timers.entries()].find(([, timer]) => timer.ms === 15_000);
  assert.ok(deadline, "the deadline starts before first paint");
  h.window.emit("ready-to-show");
  assert.equal(h.timers.get(deadline[0]), deadline[1], "first paint must not replace or restart the deadline");
  h.timeout(15_000);
  assert.equal(h.window.shows, 1);
  assert.equal(h.timers.size, 0, "the fallback also cancels the cosmetic appearance wait");
});

test("missing or rejected appearance shows the window once and records why, without weakening IPC validation", async () => {
  const missing = await start();
  missing.window.emit("ready-to-show");
  missing.timeout();
  assert.equal(missing.window.shows, 1);
  assert.equal(missing.timers.size, 0, "the appearance fallback also cancels the absolute deadline");
  assert.match(missing.logs.join(""), /appearance timed out/);
  missing.window.visible = false;
  missing.appearance();
  assert.equal(missing.window.shows, 1);
  for (const [color, overlay] of [["#fff", { color: "#f6f7f9", symbolColor: "#20242c" }],
    ["#ffffff", { color: "red", symbolColor: "#20242c" }], ["#ffffff", { color: "#f6f7f9", symbolColor: null }], ["#ffffff", null]]) {
    const h = await start();
    assert.throws(() => h.appearance(color, overlay), /Invalid window appearance/);
    assert.equal(h.window.shows, 1);
    assert.equal(h.window.background, "");
    h.window.emit("ready-to-show");
    assert.equal(h.timers.size, 0);
    assert.match(h.logs.join(""), /window appearance failed/);
  }
  const foreign = await start();
  assert.throws(() => foreign.appearance("#ffffff", undefined, false), /Untrusted sender/);
  assert.equal(foreign.window.shows, 0);
});

test("renderer startup failures notify and reveal before paint; subframe failures are ignored", async () => {
  for (const kind of ["did-fail-load", "render-process-gone", "load-rejection"]) {
    const h = await start({ loadError: kind === "load-rejection" });
    if (kind === "did-fail-load") {
      h.window.webContents.emit(kind, {}, -105, "missing resource", "http://127.0.0.1:23456/frame", false);
      assert.equal(h.window.shows, 0);
      h.window.webContents.emit(kind, {}, -105, "missing page", "http://127.0.0.1:23456/index.html", true);
    } else if (kind === "render-process-gone") h.window.webContents.emit(kind, {}, { reason: "crashed", exitCode: 1 });
    assert.equal(h.window.shows, 1, kind);
    assert.equal(h.alerts.length, 1, kind);
    assert.match(h.logs.join(""), /renderer (load failed|exited)/);
    h.window.webContents.emit("render-process-gone", {}, { reason: "crashed", exitCode: 1 });
    assert.equal(h.alerts.length, 1, "the startup failure is consumed once");
  }
});

test("close cancels both timers; second launch reveals, restores and focuses the existing window", async () => {
  const h = await start();
  assert.equal(h.applicationMenu, null, "The native Close Window accelerator must leave Ctrl+W to the Editor");
  h.appearance(); h.window.emit("ready-to-show");
  h.window.minimized = true;
  h.app.emit("second-instance");
  assert.equal(h.window.visible, true);
  assert.equal(h.window.minimized, false);
  assert.equal(h.window.focused, true);
  assert.equal(h.timers.size, 0);
  h.window.visible = false;
  h.window.emit("ready-to-show");
  h.appearance();
  assert.equal(h.window.shows, 2, "late signals after second launch must not reveal again");
  assert.equal(h.timers.size, 0);
  h.app.emit("second-instance");
  assert.equal(h.window.shows, 3, "also reveal after the startup gate was consumed");
  for (const paintFirst of [false, true]) {
    const closed = await start();
    if (paintFirst) closed.window.emit("ready-to-show");
    closed.window.destroyed = true;
    closed.window.emit("closed");
    assert.equal(closed.timers.size, 0);
  }
});

test("close hides without unloading or daemon shutdown; tray restores the same window and persists one notice", async () => {
  const h = await start();
  h.window.close();
  assert.equal(h.window.destroyed, false);
  assert.equal(h.window.visible, false);
  assert.deepEqual(h.daemonCalls, ["connect"]);
  assert.equal(h.timers.size, 0);
  assert.equal(h.trays[0].balloons.length, 1);
  assert.equal((h.preferences[0] as any).backgroundNoticeShown, true);
  assert.match(h.trays[0].tooltip, /백그라운드 실행 중/);
  h.menu.find(item => item.label === "열기").click();
  assert.equal(h.window.visible, true);
  assert.equal(h.window.focused, true);
  h.window.close();
  assert.equal(h.trays[0].balloons.length, 1);
  h.trays[0].emit("double-click");
  assert.equal(h.window.visible, true);
  const seen = await start({ backgroundNoticeShown: true });
  seen.window.close();
  assert.equal(seen.trays[0].balloons.length, 0);
  await h.invoke("desktop:daemon-stop", []); // Cancel leaves connection untouched.
  assert.match(h.trays[0].tooltip, /백그라운드 실행 중/);
});

test("closing the primary Desktop window goes through each detached window's own unload guard", async () => {
  const h = await start({ stopChoice: 1 });
  h.appearance(); h.window.emit("ready-to-show");
  h.app.emit("second-instance");
  const first = `${DESKTOP_ENTRY}?detachedTab=de70e213-2bbe-4326-998a-af9d721b5b5f`;
  const second = `${DESKTOP_ENTRY}?detachedTab=51a6179b-118d-4cb0-92a4-fd417f4b8401`;
  assert.equal(h.window.openPopup(DESKTOP_ENTRY), undefined);
  assert.equal(h.window.openPopup(first, "foreground-tab"), undefined);
  assert.equal(h.window.openPopup(first + "&path=a.md"), undefined);
  assert.equal(h.window.openPopup(first.replace("index.html", "preview.html")), undefined);
  const popup = h.window.openPopup(first);
  const next = h.window.openPopup(second);
  assert.ok(popup && next);
  assert.equal(popup.outlivesOpener, true);
  assert.equal(popup.child.openPopup(second), undefined);
  popup.child.closeRefused = true;
  h.window.close();
  await setImmediate();
  assert.equal(h.window.visible, true);
  assert.equal(popup.child.destroyed, false);
  assert.equal(next.child.destroyed, false);
  popup.child.closeRefused = false;
  h.window.close();
  await setImmediate();
  assert.equal(popup.child.destroyed, true);
  assert.equal(next.child.destroyed, true);
  assert.equal(h.window.visible, false);
  assert.equal(h.window.destroyed, false);
  assert.deepEqual(h.daemonCalls, ["connect"]);
});

test("tray quit confirms interruption, cancellation keeps running, and accepted quit cleans up", async () => {
  const cancel = await start();
  cancel.window.close();
  cancel.menu.find(item => item.label === "종료").click();
  assert.equal(cancel.window.destroyed, false);
  assert.deepEqual(cancel.daemonCalls, ["connect"]);
  assert.match(cancel.confirmations[0].detail, /CLI로 시작한 daemon은 계속 실행됩니다\./);
  assert.doesNotMatch(cancel.confirmations[0].detail, /원격 Host/);
  assert.equal(cancel.confirmations[0].cancelId, 0);
  const quit = await start({ stopChoice: 1 });
  quit.window.close();
  quit.menu.find(item => item.label === "종료").click();
  await setImmediate();
  assert.equal(quit.window.destroyed, true);
  assert.deepEqual(quit.daemonCalls, ["connect", "close"]);
  assert.ok(quit.quits());
  quit.app.emit("will-quit");
  assert.equal(quit.trays[0].destroyed, true);
});

test("installation WM_CLOSE and OS session end do not hide; a refused native close clears exit intent", async () => {
  for (const reason of ["installation", "query-session-end", "session-end", "before-quit"]) {
    const h = await start();
    h.window.close();
    if (reason === "installation") h.window.hooks.get(INSTALLATION_CLOSE_MESSAGE)!();
    else if (reason === "before-quit") h.app.emit(reason);
    else h.window.emit(reason, { preventDefault() { assert.fail("clean work must not block Windows session end"); } });
    h.window.close();
    await setImmediate();
    assert.equal(h.window.destroyed, true, reason);
    assert.deepEqual(h.daemonCalls, ["connect", "close"], reason);
    assert.ok(h.quits(), reason);
  }
  const refused = await start({ resetCloseRefused: true, stopChoice: 1 });
  refused.window.hooks.get(INSTALLATION_CLOSE_MESSAGE)!();
  refused.window.close();
  assert.equal(refused.window.destroyed, false);
  assert.equal(refused.window.visible, true, "removal's unsaved-work question is visible");
  refused.window.close();
  assert.equal(refused.window.visible, false, "a later ordinary close returns to tray");
  assert.deepEqual(refused.daemonCalls, ["connect"]);
  const cancelledSession = await start({ resetCloseRefused: true, stopChoice: 1 });
  cancelledSession.reportPendingWork(true);
  cancelledSession.window.close();
  let sessionPrevented = false;
  cancelledSession.window.emit("query-session-end", { preventDefault() { sessionPrevented = true; } });
  assert.equal(sessionPrevented, true, "Keep editing must block the OS session, not only window close");
  assert.equal(cancelledSession.window.destroyed, false);
  assert.equal(cancelledSession.window.visible, true);
  assert.equal(cancelledSession.window.focused, true);
  assert.deepEqual(cancelledSession.daemonCalls, ["connect"], "a cancellable query does not stop work before the native guard");
  cancelledSession.window.close();
  assert.equal(cancelledSession.window.visible, false, "Keep editing clears actual-exit intent");
  cancelledSession.window.emit("session-end", { preventDefault() { assert.fail("confirmed OS session end must never be blocked"); } });
  await setImmediate();
  assert.deepEqual(cancelledSession.daemonCalls, ["connect", "close"], "forced session end still cleans up owned work");
});

test("native session protection accepts only trusted booleans, refreshes after Save and protects an unready renderer", async () => {
  const work = { resetCloseRefused: true, stopChoice: 1 };
  const h = await start(work);
  assert.equal(h.reportPendingWork(true), true);
  assert.equal(h.reportPendingWork(false, false), false);
  assert.equal(h.reportPendingWork("false"), false);
  let blocked = false;
  h.window.emit("query-session-end", { preventDefault() { blocked = true; } });
  assert.equal(blocked, true, "invalid/untrusted reports cannot erase pending work");
  assert.equal(h.window.destroyed, false);
  work.resetCloseRefused = false; // The Editor saved/discarded its work.
  assert.equal(h.reportPendingWork(false), true);
  h.window.emit("query-session-end", { preventDefault() { assert.fail("clean work must not defer logout"); } });
  await setImmediate();
  assert.equal(h.window.destroyed, true);
  assert.deepEqual(h.daemonCalls, ["connect", "close"]);
  const unready = await start({ resetCloseRefused: true, stopChoice: 1 });
  unready.window.webContents.emit("did-start-navigation", {}, DESKTOP_ENTRY, false, true);
  let unknownBlocked = false;
  unready.window.emit("query-session-end", { preventDefault() { unknownBlocked = true; } });
  assert.equal(unknownBlocked, true, "loading state cannot reuse a previous clean report");
});

test("startup exceptions are logged, reported and exit; logging failure remains observable on stderr", async () => {
  const h = await start({ startupError: true });
  assert.match(h.logs.join(""), /starting 0.0.3-beta.1[\s\S]*startup failed: Error: permission setup failed/);
  assert.match(h.alerts[0]!, /permission setup failed/);
  assert.equal(h.exits(), 1);
  const denied = await start({ logError: true, startupError: true });
  assert.ok(denied.errors.some(args => args.join(" ").includes("log directory denied")));
  assert.equal(denied.exits(), 1);
  const second = await start({ lock: false });
  assert.equal(second.quits(), 1);
  assert.equal(second.logs.length, 0, "a secondary process exits before startup/log creation");
});


test("only the primary window's own main frame can request a plugin screen capture", async () => {
  const h = await start();
  const channel = "desktop:capture-plugin-screen";
  const bounds = { x: 30, y: 50, width: 400, height: 300 };
  const popup = h.window.openPopup(`${DESKTOP_ENTRY}?detachedTab=de70e213-2bbe-4326-998a-af9d721b5b5f`)!;
  assert.throws(() => h.invoke(channel, [bounds], true, popup.child), /Untrusted sender/);
  assert.throws(() => h.invoke(channel, [bounds], false), /Untrusted sender/);
  assert.deepEqual(await h.invoke(channel, [bounds]), { target: h.window, bounds });
});

test("web tab IPC requires the primary main frame and reads the current daemon port", async () => {
  const h = await start();
  const popup = h.window.openPopup(`${DESKTOP_ENTRY}?detachedTab=de70e213-2bbe-4326-998a-af9d721b5b5f`)!;
  const args = ["web-1", "create"];
  assert.throws(() => h.invoke("desktop:web", args, false), /Untrusted sender/);
  assert.throws(() => h.invoke("desktop:web", args, true, popup.child), /Untrusted sender/);
  h.daemons[0].record = { ...h.daemons[0].record, url: "http://127.0.0.1:23457" };
  assert.deepEqual(h.invoke("desktop:web", args), { target: h.window, port: 23457, id: "web-1", action: "create" });
});

test("Explorer IPC accepts a document without favorites only from the primary main frame", async () => {
  const h = await start();
  const popup = h.window.openPopup(`${DESKTOP_ENTRY}?detachedTab=de70e213-2bbe-4326-998a-af9d721b5b5f`)!;
  const file = realpathSync.native(main);
  const root = path.dirname(file);
  for (const channel of ["desktop:open-folder", "desktop:show-file"]) {
    assert.throws(() => h.invoke(channel, [file], false), /Untrusted sender/);
    assert.throws(() => h.invoke(channel, [file], true, popup.child), /Untrusted sender/);
  }
  await assert.rejects(async () => h.invoke("desktop:open-folder", [null]), /Invalid local folder path/);
  const show = async (value: unknown) => h.invoke("desktop:show-file", [value]);
  for (const invalid of [null, "relative", "//server/share/file", root, file + ":stream"]) {
    await assert.rejects(show(invalid));
  }
  await show(file);
  assert.deepEqual(h.shown, [file]);
  assert.deepEqual(h.opened, []);
});

test("Explorer never dispatches a stale listing after a newer request, navigation or daemon change", async () => {
  const file = realpathSync.native(main);
  const root = path.dirname(file);
  let begin!: () => void, finish!: () => void;
  const started = new Promise<void>(resolve => { begin = resolve; });
  const release = new Promise<void>(resolve => { finish = resolve; });
  let first = true;
  const h = await start({ async listFolder(folder) {
    assert.equal(folder, root);
    if (first) { first = false; begin(); await release; }
  } });
  const pending = Promise.resolve(h.invoke("desktop:show-file", [file]));
  await started;
  await h.invoke("desktop:open-folder", [root]);
  finish();
  await assert.rejects(pending, /Stale/);
  assert.deepEqual(h.opened, [root]);
  assert.deepEqual(h.shown, []);

  for (const change of ["navigate", "reconnect", "refuse"]) {
    const other = await start({ async listFolder() {
      if (change === "refuse") throw new Error("Listing failed");
      if (change === "navigate") other.window.webContents.emit("did-start-navigation", {}, DESKTOP_ENTRY, false, true);
      else other.daemons[0].record = { ...other.daemons[0].record, instanceId: "new" };
    } });
    await assert.rejects(async () => other.invoke("desktop:show-file", [file]), change === "refuse" ? /Listing failed/ : /Stale/);
    assert.deepEqual(other.shown, []);
  }
});

test("log folder IPC creates and opens only main's fixed directory and reports failure", async () => {
  const h = await start();
  assert.throws(() => h.invoke("desktop:open-log-folder", [], false), /Untrusted sender/);
  assert.equal(h.opened.length, 0);
  h.directories.length = 0;
  await h.invoke("desktop:open-log-folder", ["C:\\private-document"]);
  assert.deepEqual(h.opened, h.directories);
  assert.equal(h.opened.length, 1);
  assert.match(h.opened[0]!, /fake-user-data[/\\]logs$/);
  const failed = await start({ openError: "OS failed" });
  await assert.rejects(async () => failed.invoke("desktop:open-log-folder", []), /Could not open the log folder/);
  const denied = await start({ logError: true });
  await assert.rejects(async () => denied.invoke("desktop:open-log-folder", []), /log directory denied/);
  assert.equal(denied.opened.length, 0);
});

test("plugin folder IPC creates and opens only the connected daemon's source folder", async () => {
  const h = await start();
  assert.throws(() => h.invoke("desktop:open-plugin-folder", [], false), /Untrusted sender/);
  assert.deepEqual(h.opened, []);
  h.directories.length = 0;
  await h.invoke("desktop:open-plugin-folder", [path.resolve("/fixture-other-folder")]);
  assert.deepEqual(h.directories, [pluginSourceFolder]);
  assert.deepEqual(h.opened, [pluginSourceFolder]);

  const failed = await start({ openError: "OS failed" });
  await assert.rejects(async () => failed.invoke("desktop:open-plugin-folder", []), /Could not open the plugin folder/);
  const stale = await start({ pluginFolderInstance: "other-daemon-instance" });
  stale.directories.length = 0;
  await assert.rejects(async () => stale.invoke("desktop:open-plugin-folder", []), /Could not open the plugin folder/);
  assert.deepEqual(stale.directories, []);
  assert.deepEqual(stale.opened, []);
});

test("process diagnostics omit error content and preserve existing exception/rejection handlers", async () => {
  const h = await start();
  assert.equal(h.mainProcess.listenerCount("uncaughtException"), 0);
  assert.equal(h.mainProcess.listenerCount("unhandledRejection"), 0);
  for (const origin of ["uncaughtException", "unhandledRejection"]) {
    h.mainProcess.emit("uncaughtExceptionMonitor", new Error("private document C:\\private.md"), origin);
    assert.ok(h.logs.at(-1)?.includes(`main ${origin}`));
  }
  h.app.emit("child-process-gone", {}, { type: "GPU", reason: "crashed", exitCode: 7, name: "private", serviceName: "private" });
  assert.match(h.logs.at(-1)!, /type=GPU reason=crashed exitCode=7/);
  h.window.emit("ready-to-show"); h.appearance();
  h.window.webContents.emit("render-process-gone", {}, { reason: "crashed", exitCode: 9 });
  assert.match(h.logs.at(-1)!, /renderer exited: crashed \(9\)/);
  assert.equal(h.alerts.length, 0, "post-start crash keeps existing UI behavior");
  assert.ok(!h.logs.join("").includes("private"));
});

test("main's monitor observes real uncaught exceptions and default rejections without suppressing exit", async () => {
  const h = await start();
  const monitor = h.mainProcess.listeners("uncaughtExceptionMonitor")[0]!;
  for (const [origin, trigger] of [
    ["uncaughtException", 'throw new Error("private document")'],
    ["unhandledRejection", 'Promise.reject(new Error("private document"))'],
  ]) {
    const result = spawnSync(process.execPath, ["-e", `
      const log = message => process.stdout.write(message);
      process.on("uncaughtExceptionMonitor", ${monitor.toString()});
      ${trigger};
    `], { encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "" } });
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, `main ${origin}`);
    assert.match(result.stderr, /private document/);
  }
});

test("daemon controls require trusted bundled main frame, always confirm stop and keep product mismatches connected", async () => {
  for (const stopChoice of [0, 1]) {
    const h = await start({ stopChoice, daemonVersion: "0.0.1" });
    assert.deepEqual(h.daemonCalls, ["connect"]);
    assert.equal(h.window.loaded, DESKTOP_ENTRY);
    assert.equal((await h.invoke("desktop:host-connection", []) as any).productVersion, "0.0.1");
    h.appearance(); h.window.emit("ready-to-show");
    assert.equal(await h.invoke("desktop:daemon-stop", []), stopChoice === 1);
    assert.equal(h.confirmations[0].cancelId, 0);
    assert.match(h.confirmations[0].detail, /Connected tabs.*ongoing work/);
    assert.equal(h.daemonCalls.includes("stop"), stopChoice === 1);
    h.app.emit("second-instance");
    assert.equal(h.window.webContents.reopened, stopChoice === 1 ? 0 : 1, "explicit stop suppresses reopen recovery");
    assert.match(h.trays[0].tooltip, stopChoice === 1 ? /연결 끊김/ : /백그라운드 실행 중/);
    for (const event of ["will-navigate", "will-redirect"]) {
      let refused = false;
      h.window.webContents.emit(event, { preventDefault() { refused = true; } }, "https://foreign.invalid/");
      assert.equal(refused, true);
    }
    h.window.webContents.mainFrame.url = "http://127.0.0.1:23457/index.html";
    assert.throws(() => h.invoke("desktop:daemon-reconnect", []), /Untrusted/);
    h.window.webContents.mainFrame.url = DESKTOP_ENTRY;
    await h.invoke("desktop:daemon-reconnect", []);
    assert.match(h.trays[0].tooltip, /백그라운드 실행 중/);
    assert.equal(h.daemonCalls.filter(call => call === "connect").length, 2);
    h.app.emit("window-all-closed");
    await setImmediate();
    assert.equal(h.daemonCalls.at(-1), "close");
  }
});

test("app windows refuse to leave the bundled UI and hand a clicked http(s) link to the system browser once", async () => {
  const h = await start();
  const popup = h.window.openPopup(`${DESKTOP_ENTRY}?detachedTab=de70e213-2bbe-4326-998a-af9d721b5b5f`)!;
  for (const window of [h.window, popup.child]) {
    const navigate = (event: string, url: string) => {
      let refused = false;
      window.webContents.emit(event, { preventDefault() { refused = true; } }, url);
      return { refused, external: h.external.splice(0) };
    };
    for (const url of ["https://example.invalid/a?b=1#c", "http://example.invalid/"]) {
      assert.deepEqual(navigate("will-navigate", url), { refused: true, external: [url] });
      assert.deepEqual(navigate("will-redirect", url), { refused: true, external: [] });
    }
    for (const url of ["file:///C:/a.html", "mailto:a@example.invalid", "javascript:void 0", "litzio://other/", "not a URL"]) {
      assert.deepEqual(navigate("will-navigate", url), { refused: true, external: [] }, url);
    }
    assert.deepEqual(navigate("will-navigate", DESKTOP_ENTRY), { refused: false, external: [] });
  }
});

test("tray and settings share the periodic check and tolerate one late response", async () => {
  const h = await start();
  const daemon = h.daemons[0];
  const check = () => h.invoke("desktop:daemon-check", []);
  const late = async () => { throw new Error("not responding", { cause: new DOMException("late", "TimeoutError") }); };
  daemon.check = late;
  assert.equal(await check(), undefined);
  assert.match(h.trays[0].tooltip, /백그라운드 실행 중/);
  assert.equal((await h.invoke("desktop:daemon-info", []) as any).state, "running");
  assert.ok(h.logs.some(line => line.includes("daemon health delayed")));
  assert.ok(!h.logs.some(line => line.includes("daemon connection lost")));
  daemon.check = async () => {};
  await check();
  daemon.check = late;
  assert.equal(await check(), undefined);
  const failure = await check() as any;
  assert.match(failure.problem, /not responding/);
  assert.equal(failure.ended, false, "a timeout cannot establish process exit");
  assert.match(h.trays[0].tooltip, /연결 끊김/);
  assert.equal((await h.invoke("desktop:daemon-info", []) as any).state, "unreachable");
  daemon.check = async () => {};
  await check();
  daemon.check = async () => { throw new Error("connection refused", { cause: new TypeError("fetch failed") }); };
  assert.equal((await check() as any).ended, true);
  assert.match(h.trays[0].tooltip, /연결 끊김/);
});

test("desktop.log records a lost daemon once, then whether the restored or reconnected daemon is the same instance", async () => {
  const h = await start();
  const daemon = h.daemons[0];
  const lines = () => h.logs.filter(line => / daemon (connection|reconnect)|repeated/.test(line));
  assert.deepEqual(lines(), [], "startup emits no reconnection diagnostics");
  daemon.checkError = "Recorded daemon (pid 4321) is not responding: fetch failed. Inspect C:\\Users\\private-user\\daemon.log";
  for (let i = 0; i < 3; i++) assert.match((await h.invoke("desktop:daemon-check", []) as any).problem, /not responding/);
  assert.equal(lines().length, 1, "repeated health failures add no lines while they last");
  daemon.checkError = undefined;
  assert.equal(await h.invoke("desktop:daemon-check", []), undefined);
  daemon.checkError = "fetch failed";
  await h.invoke("desktop:daemon-check", []);
  daemon.connectError = "Daemon startup was not confirmed. Inspect C:\\Users\\private-user\\daemon.log";
  const failure = await h.invoke("desktop:daemon-reconnect", []) as any;
  assert.equal(failure.kind, "other");
  assert.equal(failure.problem, "Error: Daemon startup was not confirmed. Inspect daemon.log");
  assert.match((await h.invoke("desktop:daemon-check", []) as any).problem, /not confirmed/, "a failed probe must preserve the reconnect diagnosis");
  daemon.connectError = undefined; daemon.checkError = undefined;
  daemon.next = { url: "http://127.0.0.1:23456", pid: 5678, instanceId: "second-instance" };
  await h.invoke("desktop:daemon-reconnect", []);
  await h.invoke("desktop:daemon-reconnect", []);
  assert.ok(lines().every(line => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z \S.*\n$/.test(line)));
  assert.deepEqual(lines().map(line => line.replace(/^\S+ /, "").trimEnd()), [
    "daemon connection lost: pid=4321 instance=first-instance: Error: Recorded daemon (pid 4321) is not responding: fetch failed. Inspect daemon.log",
    "repeated 2 more times: daemon connection lost",
    "daemon connection restored: same instance pid=4321 instance=first-instance",
    "daemon connection lost: pid=4321 instance=first-instance: Error: fetch failed",
    "daemon reconnect failed: Error: Daemon startup was not confirmed. Inspect daemon.log",
    "repeated 1 more time: daemon connection lost",
    "daemon reconnected: new instance pid=5678 instance=second-instance version=0.0.3-beta.1 launcher=cli-start (previous pid=4321 instance=first-instance)",
    "daemon reconnected: same instance pid=5678 instance=second-instance version=0.0.3-beta.1 launcher=cli-start",
  ]);
});

test("bundled window and IPC remain available while daemon is pending or rejected", async () => {
  for (const options of [{ daemonPending: true }, { daemonError: "Protocol mismatch. Restart with CLI." }]) {
    const h = await start(options);
    assert.equal(h.window.loaded, DESKTOP_ENTRY);
    h.window.emit("ready-to-show"); h.appearance();
    assert.equal(h.window.visible, !!options.daemonError);
    assert.equal(h.exits(), 0);
    if (options.daemonError) {
      const failure = await h.invoke("desktop:host-connection", []) as any;
      assert.equal(failure.kind, "other");
      assert.match(failure.problem, /Protocol mismatch.*CLI/);
      assert.ok(h.logs.some(line => line.includes(`daemon connection failed: ${failure.problem}`)));
    }
    for (const url of ["http://127.0.0.1:23456/index.html", "litzio://foreign/index.html", "litzio://app.evil/index.html", "litzio://user@app/index.html"]) {
      h.window.webContents.mainFrame.url = url;
      assert.throws(() => h.invoke("desktop:info", []), /Untrusted sender/);
    }
    h.window.webContents.mainFrame.url = DESKTOP_ENTRY;
    assert.throws(() => h.invoke("desktop:info", [], false), /Untrusted sender/);
  }

  const h = await start();
  const daemon = h.daemons[0];
  const check = daemon.check;
  let finish!: () => void;
  daemon.check = () => new Promise<void>(resolve => { finish = resolve; });
  const older = h.invoke("desktop:daemon-check", []);
  await setImmediate();
  daemon.connectError = "Reconnect failed";
  assert.match((await h.invoke("desktop:daemon-reconnect", []) as any).problem, /Reconnect failed/);
  finish();
  assert.match((await older as any).problem, /Reconnect failed/);
  assert.match((await h.invoke("desktop:host-connection", []) as any).problem, /Reconnect failed/, "an older check cannot undo a later failure");
  assert.match(h.trays[0].tooltip, /연결 끊김/);

  daemon.check = check;
  assert.equal(await h.invoke("desktop:daemon-check", []), undefined);
  const popup = h.window.openPopup(`${DESKTOP_ENTRY}?detachedTab=de70e213-2bbe-4326-998a-af9d721b5b5f`)!;
  const connection = await h.invoke("desktop:host-connection", [], true, popup.child) as any;
  assert.equal(connection.instanceId, daemon.record.instanceId);
  assert.equal(connection.url, daemon.record.url);
  assert.equal((await h.invoke("desktop:daemon-info", []) as any).state, "running");
  assert.equal((await h.invoke("desktop:reset-plan", []) as any).revision, "reviewed-fixture");
  await h.invoke("desktop:open-plugin-folder", []);
  assert.deepEqual(h.opened, [pluginSourceFolder]);
});


test("a failed restart check send releases input and lets the next update ask the Editor again", async () => {
  const h = await start({ restartAllowed: false, update: { phase: "downloaded", version: "0.3.0-beta.1", prerelease: true } });
  const contents = h.window.webContents;
  const listeners = contents.listenerCount("render-process-gone");
  const timers = [...h.timers.keys()];
  const send = contents.send;
  contents.send = channel => {
    assert.equal(channel, "desktop:restart-check");
    assert.equal(h.window.enabled, false);
    throw new Error("Restart check send failed");
  };
  await assert.rejects(async () => h.invoke("desktop:install", []), /Restart check send failed/);
  assert.equal(h.window.enabled, true);
  assert.equal(contents.listenerCount("render-process-gone"), listeners);
  assert.deepEqual([...h.timers.keys()], timers);

  contents.send = send;
  assert.equal((await h.invoke("desktop:install", []) as any).reason, "Unsaved draft");
  assert.equal(h.window.enabled, true);
  assert.equal(h.window.destroyed, false);
  assert.equal(h.daemonCalls.includes("install"), false);
});

test("update installation requires confirmed daemon exit; CLI refusal keeps the window open", async () => {
  for (const closeError of [undefined, "daemon still running"]) {
    const h = await start({ closeError, update: { phase: "downloaded", version: "0.3.0-beta.1", prerelease: true } });
    h.window.close(); // A downloaded update never installs just because the app enters the tray.
    assert.equal(h.daemonCalls.includes("close"), false);
    assert.equal(h.daemonCalls.includes("install"), false);
    await h.invoke("desktop:install", []);
    assert.equal(h.window.destroyed, true);
    await setImmediate();
    assert.equal(h.daemons[0].closeReason, undefined);
    assert.equal(h.daemonCalls.includes("install"), !closeError);
    assert.equal(h.daemonCalls.includes("cancel-install"), Boolean(closeError));
    assert.ok(h.daemonCalls.indexOf("close") < (h.daemonCalls.indexOf("install") === -1 ? Infinity : h.daemonCalls.indexOf("install")));
  }
  const h = await start({ packaged: true, installationError: "Stop CLI daemon first", update: { phase: "downloaded", version: "0.3.0-beta.1", prerelease: true } });
  assert.equal((await h.invoke("desktop:install", []) as any).reason, "Stop CLI daemon first");
  assert.equal(h.window.destroyed, false);
  assert.equal(h.daemonCalls.includes("close"), false);
  const late = await start({ resetCloseRefused: true, update: { phase: "downloaded", version: "0.3.0-beta.1", prerelease: true } });
  await late.invoke("desktop:install", []);
  assert.equal(late.window.destroyed, false);
  assert.deepEqual(late.daemonCalls, ["connect", "cancel-install"]);
  late.window.close();
  assert.equal(late.window.visible, false, "late work veto returns update close to ordinary tray behavior");
});

test("the first connection alone decides whether to skip boot, then both windows respect paint and minimum display", async () => {
  const fast = await start({ daemonPending: true });
  fast.finishConnection(); await setImmediate();
  fast.app.emit("second-instance");
  assert.equal(fast.windows.length, 1);
  assert.equal(fast.window.visible, false);
  assert.ok(![...fast.timers.values()].some(t => t.ms === 300));
  fast.window.emit("ready-to-show"); fast.appearance();
  assert.equal(fast.window.visible, true);

  const h = await start({ daemonPending: true });
  h.timeout(300);
  const boot = h.windows[1]!;
  assert.match(boot.loaded, /^litzio:\/\/app\/boot.html/);
  boot.webContents.emit("did-finish-load");
  boot.emit("ready-to-show");
  assert.equal(boot.visible, true);
  assert.throws(() => h.invoke("desktop:info", [], true, boot), /Untrusted/);
  h.daemons[0].stage("starting");
  const file = { plugin: "fixture.sim", actionId: "read", path: path.resolve("/launch/file.sim") };
  h.app.emit("second-instance", {}, [], "", { requests: [file] });
  assert.equal(boot.focused, true);
  assert.equal(h.window.visible, false);
  h.daemons[0].stage("connecting");
  h.finishConnection(); await setImmediate();
  assert.deepEqual(boot.webContents.steps, ["checking", "starting", "connecting", "opening"]);
  h.window.emit("ready-to-show"); h.appearance();
  assert.equal(h.window.visible, false);
  h.timeout(700);
  assert.equal(boot.destroyed, true);
  assert.equal(h.window.shows, 1);
  assert.equal(h.invoke("desktop:next-explorer-request", [true]), file);
  assert.equal(h.timers.size, 0);
});

test("the Editor deadline keeps a visible boot window through late paint and a pending connection", async () => {
  const h = await start({ daemonPending: true });
  h.timeout(300);
  const boot = h.windows[1]!;
  boot.emit("ready-to-show"); h.timeout(700);
  h.timeout(15_000);
  assert.equal(h.window.shows, 0);
  assert.equal(boot.destroyed, false);
  h.window.emit("ready-to-show"); h.appearance();
  assert.equal(h.window.shows, 0);
  h.finishConnection(); await setImmediate();
  assert.equal(h.window.shows, 1);
  assert.equal(boot.destroyed, true);
});

test("a connected service keeps the opening step until actual Editor paint across the deadline", async () => {
  for (const connectedFirst of [true, false]) {
    const h = await start({ daemonPending: true });
    h.timeout(300);
    const boot = h.windows[1]!;
    boot.emit("ready-to-show"); h.timeout(700);
    h.appearance();
    if (!connectedFirst) h.timeout(15_000);
    h.finishConnection(); await setImmediate();
    if (connectedFirst) h.timeout(15_000);
    assert.equal(h.window.shows, 0);
    assert.equal(boot.destroyed, false);
    assert.equal(boot.webContents.steps.at(-1), "opening");
    h.window.emit("ready-to-show");
    assert.equal(h.window.shows, 1);
    assert.equal(boot.destroyed, true);
    assert.equal(h.timers.size, 0);
  }
});

test("boot failure and the Editor deadline reveal once when both have occurred in either order", async () => {
  for (const failedFirst of [true, false]) {
    const h = await start({ daemonPending: true });
    h.timeout(300);
    const boot = h.windows[1]!;
    boot.emit("ready-to-show"); h.timeout(700);
    const fail = () => boot.webContents.emit("render-process-gone", {}, { reason: "crashed" });
    if (failedFirst) fail(); else h.timeout(15_000);
    assert.equal(h.window.shows, 0);
    if (failedFirst) h.timeout(15_000); else fail();
    assert.equal(boot.destroyed, true);
    assert.equal(h.window.shows, 1);
    assert.deepEqual(h.alerts, []);
    h.window.emit("ready-to-show"); h.appearance();
    h.finishConnection(); await setImmediate();
    assert.equal(h.window.shows, 1);
  }
});

test("opening from the tray after the Editor deadline still starts boot during connection", async () => {
  const h = await start({ packaged: true, args: ["litzio-launch-at-login"], daemonPending: true });
  h.timeout(15_000);
  assert.equal(h.windows.length, 1);
  assert.equal(h.window.shows, 0);
  h.menu.find(item => item.label === "열기").click();
  assert.equal(h.windows.length, 2);
  const boot = h.windows[1]!;
  boot.emit("ready-to-show"); h.timeout(700);
  assert.equal(boot.visible, true);
  h.finishConnection(); await setImmediate();
  assert.equal(h.window.shows, 0);
  h.window.emit("ready-to-show");
  assert.equal(h.window.shows, 1);
  assert.equal(boot.destroyed, true);
});

test("a slow boot paint has no deadline while the service is pending", async () => {
  const h = await start({ daemonPending: true });
  h.timeout(300);
  const boot = h.windows[1]!;
  h.window.emit("ready-to-show"); h.appearance();
  assert.equal(h.timers.size, 0, "waiting for boot paint must not time out");
  boot.emit("ready-to-show");
  assert.equal(boot.visible, true);
  assert.equal(h.window.visible, false);
  assert.deepEqual(h.alerts, []);
});

test("an unpainted boot window is discarded immediately when both prerequisites arrive", async () => {
  const h = await start({ daemonPending: true });
  h.timeout(300);
  const boot = h.windows[1]!;
  h.window.emit("ready-to-show"); h.appearance();
  h.finishConnection(); await setImmediate();
  assert.equal(h.window.shows, 1);
  assert.equal(boot.destroyed, true);
  boot.emit("ready-to-show");
  assert.equal(boot.shows, 0);
  assert.equal(h.timers.size, 0);
});

test("a failed boot window logs and releases only the service wait, before or after Editor paint", async () => {
  for (const painted of [false, true]) {
    const h = await start({ daemonPending: true });
    h.timeout(300);
    const boot = h.windows[1]!;
    if (painted) {
      boot.emit("ready-to-show");
      h.window.emit("ready-to-show"); h.appearance();
      boot.webContents.emit("render-process-gone", {}, { reason: "crashed" });
    } else {
      boot.webContents.emit("preload-error", {}, "preload", new Error("missing"));
    }
    assert.deepEqual(h.alerts, []);
    assert.ok(h.logs.some(line => line.includes("boot window failed") && line.includes(painted ? "crashed" : "missing")));
    assert.equal(boot.destroyed, true);
    assert.equal(h.window.visible, painted);
    if (!painted) { h.window.emit("ready-to-show"); h.appearance(); }
    assert.equal(h.window.shows, 1);
    assert.deepEqual(h.daemonCalls, ["connect"]);
    h.finishConnection(); await setImmediate();
    assert.equal(h.window.shows, 1);
    assert.equal(h.timers.size, 0);
  }
});

test("a painted Editor never times out waiting for the service, including on first tray open", async () => {
  const h = await start({ packaged: true, args: ["litzio-launch-at-login"], daemonPending: true, daemonError: "offline" });
  h.appearance(); h.window.emit("ready-to-show");
  assert.equal(h.windows.length, 1);
  assert.equal(h.timers.size, 0);
  h.menu.find(item => item.label === "열기").click();
  const boot = h.windows[1]!;
  boot.emit("ready-to-show");
  assert.equal(boot.visible, true);
  assert.equal(h.window.visible, false);
  h.finishConnection(); await setImmediate();
  assert.equal(h.window.visible, true);
  assert.equal(boot.destroyed, true);
  assert.equal(h.timers.size, 0);
});

test("boot cancel, native close, installation and session end all close the owned connection once", async () => {
  for (const kind of ["cancel", "close", "installation", "session"]) {
    const h = await start({ daemonPending: true });
    h.timeout(300);
    const boot = h.windows[1]!;
    boot.emit("ready-to-show");
    const cancel = (source: typeof boot, frame: unknown) =>
      boot.webContents.ipc.emit("boot:cancel", { sender: source.webContents, senderFrame: frame });
    cancel(h.window, h.window.webContents.mainFrame);
    cancel(boot, {});
    assert.equal(boot.destroyed, false);
    if (kind === "cancel") cancel(boot, boot.webContents.mainFrame);
    if (kind === "close") boot.close();
    if (kind === "installation") {
      boot.hooks.get(INSTALLATION_CLOSE_MESSAGE)!(); boot.close();
      h.window.hooks.get(INSTALLATION_CLOSE_MESSAGE)!(); h.window.close();
    }
    if (kind === "session") h.window.emit("query-session-end", { preventDefault() { assert.fail(); } });
    await setImmediate();
    assert.equal(boot.destroyed, true, kind);
    assert.equal(h.window.destroyed, true, kind);
    assert.equal(h.window.shows, 0, kind);
    assert.equal(h.daemons[0].closeReason, kind === "cancel" || kind === "close" ? "startup-cancel" : undefined);
    assert.deepEqual(h.daemonCalls, ["connect", "close"]);
    assert.equal(h.timers.size, 0);
  }
});

test("a refused initial connection shares the recovery probe and reveals only when it settles", async () => {
  const h = await start({ daemonPending: true, daemonError: "connection refused" });
  const daemon = h.daemons[0];
  daemon.needsRestartProbe = true;
  let answer!: () => void;
  let probes = 0;
  daemon.restartTarget = () => {
    probes++;
    return new Promise(resolve => { answer = () => resolve("stalled"); });
  };
  h.timeout(300);
  h.windows[1]!.emit("ready-to-show");
  h.window.emit("ready-to-show"); h.appearance();
  h.finishConnection(); await setImmediate();
  const recovery = h.invoke("desktop:daemon-restart-target", []);
  h.timeout(700);
  assert.equal(probes, 1);
  assert.equal(h.window.visible, false);
  answer();
  assert.equal(await recovery, "stalled");
  await setImmediate(); // Flush the main VM’s continuation of the shared promise.
  assert.equal(h.window.visible, true);
  assert.equal(h.windows[1]!.destroyed, true);
});

test("renderer failure during slow connection reveals the error even after appearance, while a missing theme never bypasses connection", async () => {
  const h = await start({ daemonPending: true });
  h.timeout(300);
  h.windows[1]!.emit("ready-to-show");
  h.window.emit("ready-to-show");
  h.timeout(5000);
  assert.equal(h.window.visible, false);
  h.window.webContents.emit("render-process-gone", {}, { reason: "crashed", exitCode: 1 });
  assert.equal(h.alerts.length, 1);
  assert.equal(h.window.visible, true);
  assert.equal(h.windows[1]!.destroyed, true);
  assert.equal(h.timers.size, 0);
});

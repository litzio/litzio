import { startOwnedDaemon } from "./owned-daemon.ts";
import { test as base, expect, chromium, type BrowserContext, type Page } from "@playwright/test";
import { execFile } from "node:child_process";
import { reserveFetchPort } from "../../../../test/helpers/fetch-server.ts";
import { DAEMON_PROTOCOL } from "../../server/daemon-protocol.ts";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { prepareBrowserFixtures, REPOSITORY_ROOT } from "./fixtures.ts";
import { browserProfilePath } from "./profile-path.ts";
import { openPath, reloadDocument } from "./navigation.ts";
import { recoveryRecords, resetRecovery } from "./recovery-records.ts";
import type { Editor } from "@tiptap/core";
import { ownedBrowserDirectory } from "./host-environment.ts";

// Same checkout-owned persistent Chrome profile as the serial HTTP harness.
const profile = browserProfilePath(REPOSITORY_ROOT);
const ready = (page: Page) => page.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({ state: "attached" });
const execFileAsync = promisify(execFile);

async function summarizeSurvivingChromeProcesses(processes: readonly { id: number; type: string }[]) {
  const filter = processes.map(({ id }) => `ProcessId = ${id}`).join(" OR ");
  const snapshot = await execFileAsync("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-Command",
    `$ErrorActionPreference = 'Stop'; ConvertTo-Json -Compress -InputObject @(` +
      `Get-CimInstance Win32_Process -Filter "Name = 'chrome.exe' AND (${filter})" | ` +
      "Select-Object ProcessId, ParentProcessId, CommandLine)",
  ], { timeout: 5_000, windowsHide: true }).then(({ stdout }) => {
    return JSON.parse(stdout) as { ProcessId: number; ParentProcessId: number; CommandLine: string | null }[];
  }).catch(() => []);

  return processes.map(({ id, type }) => {
    const entry = snapshot.find(process => process.ProcessId === id);
    const identity = `PID ${id} (CDP type: ${type})`;
    if (!entry) return `${identity}, Windows process details unavailable`;
    // Keep only role switches. The executable, profile and other arguments may contain local paths.
    const roleSwitches = [...(entry.CommandLine ?? "").matchAll(
      /(?:^|\s)(--(?:type|utility-sub-type|service-sandbox-type)=[a-zA-Z0-9_.-]+)(?=\s|$)/g,
    )].map(match => match[1]);
    return `${identity}, parent PID ${entry.ParentProcessId}, ${roleSwitches.join(" ") || "no Chrome role switches available"}`;
  }).join("\n");
}

const test = base.extend<{ data: string }>({
  data: async ({}, use) => {
    const runDirectory = process.env.LITZIO_BROWSER_RUN_DIR;
    if (!runDirectory) throw new Error("Run recovery through pnpm browser:test to allocate the daemon fixture.");
    const scratch = ownedBrowserDirectory("litzio-reconnect-", runDirectory);
    try { await use(scratch.directory); }
    finally { scratch.cleanup(); }
  },
});

test("HTTP recovery survives browser crash and daemon reconnect, then Save/Reload and conflict", async ({ data }, info) => {
  prepareBrowserFixtures();
  // Own a production CLI daemon so stop/restart preserves the existing packaged
  // Host recovery coverage. Only the native bridge is a stand-in.
  const port = await reserveFetchPort();
  const origin = `http://127.0.0.1:${port}`;
  const start = () => startOwnedDaemon(data,["a","b"].map(name=>path.join(REPOSITORY_ROOT,`tmp/http-host-${name}`)),port);
  let host = await start(), stopped = false;
  let closing: Promise<void> | undefined;
  const stop = () => closing ??= (async () => {
    if (stopped) return;
    const response = await fetch(origin + "/daemon/stop", { method: "POST", signal: AbortSignal.timeout(15_000), headers: { Origin: origin, "Content-Type": "application/json", "X-Litzio-Protocol": DAEMON_PROTOCOL }, body: JSON.stringify({ ...host.identity, confirm: true }) });
    expect(response.status).toBe(200);
    await response.json();
    await expect.poll(() => host.child.exitCode, { timeout: 15_000, message: "Owned daemon must finish shutdown" }).not.toBeNull();
    await host.exited; stopped = true;
  })();
  const nativeStopFinished = Promise.withResolvers<{ error?: unknown }>();
  const nativeReconnectFinished = Promise.withResolvers<{ error?: unknown }>();
  const file = path.join(REPOSITORY_ROOT, "tmp/http-host-a/fixture/a.md");
  let context: BrowserContext | undefined;
  const processes: number[] = [];
  const launch = async (startupPath?: string) => {
    // crash() releases the context only after both close and the owned process exit checks.
    expect(context).toBeUndefined();
    context = await chromium.launchPersistentContext(profile, {
      ...(process.platform === "win32" ? { channel: "chrome" } : {}), headless: true, reducedMotion: info.project.use.reducedMotion,
    });
    // Apply to every persistent context, including the ones recreated after a crash.
    context.setDefaultTimeout(info.project.use.actionTimeout!);
    context.setDefaultNavigationTimeout(info.project.use.navigationTimeout!);
    await context.exposeFunction("testStopDaemon", async () => {
      try { await stop(); nativeStopFinished.resolve({}); return true; }
      catch (error) { nativeStopFinished.resolve({ error }); throw error; }
    });
    await context.exposeFunction("testReconnectDaemon", async () => {
      try { host = await start(); stopped = false; closing = undefined; nativeReconnectFinished.resolve({}); }
      catch (error) { nativeReconnectFinished.resolve({ error }); throw error; }
    });
    await context.exposeFunction("testCheckDaemon", async () => {
      const response = await fetch(origin + "/daemon/health", { headers: { "X-Litzio-Protocol": DAEMON_PROTOCOL }, signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error("Disconnected");
      await response.json();
    });
    await context.addInitScript(() => {
      const bridge = window as unknown as { testStopDaemon(): Promise<boolean>; testReconnectDaemon(): Promise<void>; testCheckDaemon(): Promise<void> };
      window.litzioDesktop = {
        reportPendingWork: () => {},
        startup: async () => ({}), setTheme: async () => false, setWindowBackground: async () => {},
        info: async () => ({ version: "test", channel: "stable", updatesSupported: false, update: { phase: "idle" } }),
        onUpdateState: () => () => {}, onRestartCheck: () => () => {},
        stopDaemon: () => bridge.testStopDaemon(), hostConnection: async () => ({url:location.origin, productVersion:"test", desktopVersion:"test"}), reconnectDaemon: async () => { await bridge.testReconnectDaemon(); return {url:location.origin, productVersion:"test", desktopVersion:"test"}; }, checkDaemon: () => bridge.testCheckDaemon(),
      } as unknown as NonNullable<Window["litzioDesktop"]>;
    });
    const cdp = await context.browser()!.newBrowserCDPSession();
    const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
    const pid = processInfo.find(p => p.type === "browser")!.id;
    expect(pid).toBeGreaterThan(0);
    // Require a new PID on each restart. Windows can recycle the first PID on the third launch.
    expect(pid).not.toBe(processes.at(-1));
    processes.push(pid);
    await cdp.detach();
    const page = await context.newPage();
    const url = new URL(origin);
    if (startupPath) url.searchParams.set("path", startupPath);
    await page.goto(url.href); await ready(page);
    expect(new URL(page.url()).origin).toBe(new URL(origin).origin);
    return page;
  };
  const crash = async () => {
    const owned = context!;
    const pid = processes.at(-1)!;
    let ownedProcesses: { id: number; type: string }[] = [{ id: pid, type: "browser" }];
    if (process.platform === "win32") {
      const cdp = await owned.browser()!.newBrowserCDPSession();
      try {
        const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
        expect(processInfo.find(entry => entry.type === "browser")?.id).toBe(pid);
        // This startup service gathers machine metrics through WMI and owns no profile storage.
        // A pending WMI call can outlive the browser, so it cannot gate profile reuse.
        ownedProcesses = processInfo.filter(({ type }) => type !== "chrome.mojom.ProcessorMetrics");
      } finally {
        await cdp.detach();
      }
    }
    const closed = owned.waitForEvent("close", { timeout: info.project.use.actionTimeout! });
    // Kill the browser before its services. On Windows a tree kill can terminate a service
    // while the browser is still alive and capable of spawning a replacement in this profile.
    await Promise.all([
      closed,
      (async () => {
        process.kill(pid, "SIGKILL");
        let survivingProcesses: typeof ownedProcesses = [];
        try {
          await expect.poll(() => {
            survivingProcesses = ownedProcesses.filter(({ id }) => {
              try { process.kill(id, 0); return true; }
              catch (error) { if ((error as NodeJS.ErrnoException).code === "ESRCH") return false; throw error; }
            });
            return survivingProcesses.map(({ id }) => id);
          }, {
            timeout: info.project.use.actionTimeout,
            message: `Owned browser processes must exit before reusing the profile after killing PID ${pid}`,
          }).toEqual([]);
        } catch (error) {
          if (process.platform !== "win32" || !survivingProcesses.length) throw error;
          const details = await summarizeSurvivingChromeProcesses(survivingProcesses);
          throw new Error(`Windows Chrome processes still present at the last exit poll:\n${details}`, { cause: error });
        }
      })(),
    ]);
    context = undefined;
  };
  try {
    writeFileSync(file, "---\nlitzio: 1\n---\n");
    const original = readFileSync(file, "utf8");
    let page = await launch();
    await resetRecovery(page);
    await openPath(page, file);
    await page.getByRole("textbox", { name: "Title", exact: true }).click();
    await page.keyboard.type("HTTP recovery paper");
    await page.keyboard.press("Enter");
    await page.keyboard.type("HTTP body.");
    await page.locator(".document-editor").evaluate(element => {
      const editor = (element as HTMLElement & {editor: Editor}).editor;
      editor.commands.insertContentAt(editor.state.doc.content.size, [
        {type:"equation",attrs:{latex:"x^2 + y^2 = z^2"}},
        {type:"table",content:[
          {type:"tableGrid",content:[
            {type:"tableRow",content:[{type:"tableCell",attrs:{header:true},content:[{type:"paragraph",content:[{type:"text",text:"Header"}]}]}]},
            {type:"tableRow",content:[{type:"tableCell",attrs:{header:false},content:[{type:"paragraph",content:[{type:"text",text:"Measured cell"}]}]}]},
          ]},
          {type:"tableCaption",content:[{type:"text",text:"HTTP table caption"}]},
        ]},
        {type:"figure",content:[{type:"text",text:"HTTP pending figure caption"}]},
      ]);
    });
    const structured = await page.locator(".document-editor").evaluate(element => (element as HTMLElement & {editor:Editor}).editor.getJSON());
    const edit = async (text: string) => {
      await page.locator(".document-editor p").first().click();
      await page.keyboard.press("End"); await page.keyboard.insertText(text);
      await expect.poll(async () => (await recoveryRecords(page)).some(r => r.path === file && r.recoveryText.includes(text)), { timeout: 15_000 }).toBe(true);
    };
    await edit(" HTTP crash recorded.");
    const recorded = await recoveryRecords(page);
    expect(readFileSync(file, "utf8")).toBe(original);
    await crash();
    // Navigation preferences may revert to older clean tabs after a process kill. An explicit
    // startup path offers this record in the review dialog regardless of that separate memory.
    page = await launch(file);
    expect(await recoveryRecords(page)).toEqual(recorded);
    await expect(page.getByTestId("recovery-prompt")).toBeVisible();
    await expect(page.getByTestId("recovery-prompt")).toContainText(file);
    // Both the shared Visual editors and built Source worker must load under production CSP.
    await page.getByRole("button", { name: "Compare", exact: true }).click();
    const comparison = page.getByTestId("recovery-prompt").getByTestId("visual-comparison");
    await expect(comparison.locator(".document-editor")).toHaveCount(2);
    await expect(comparison.getByRole("region", { name: "Recovery preview", exact: true })).toContainText("HTTP crash recorded.");
    await page.getByTestId("recovery-prompt").getByRole("button", { name: "Source", exact: true }).click();
    await expect(page.getByRole("region", { name: "Source differences", exact: true })).toContainText("HTTP crash recorded.");
    expect(await recoveryRecords(page)).toEqual(recorded);
    await page.getByRole("button", { name: "Restore work", exact: true }).click();
    await expect(page.getByRole("tab", { name: "a.md, Unsaved changes", exact: true })).toBeVisible();
    await expect(page.locator(".document-editor")).toContainText("HTTP crash recorded.");
    const restored = await page.locator(".document-editor").evaluate(element => (element as HTMLElement & {editor:Editor}).editor.getJSON());
    expect(restored.attrs?.title).toBe("HTTP recovery paper");
    // The prose changed after the structural capture; all inserted atoms and table content must match.
    expect(restored.content?.filter(node => ["equation","table","figure"].includes(node.type!)))
      .toEqual(structured.content?.filter(node => ["equation","table","figure"].includes(node.type!)));
    expect(readFileSync(file, "utf8")).toBe(original);
    await page.getByTestId("save").click();
    await page.locator('[data-testid="status"][data-operation="saved"]').waitFor();
    await expect.poll(() => recoveryRecords(page)).toEqual([]);
    const saved = readFileSync(file, "utf8");
    expect(saved).toContain("HTTP crash recorded.");
    expect(saved).toContain("title: HTTP recovery paper");
    for (const text of ["HTTP recovery paper","x^2 + y^2 = z^2","Header","Measured cell","HTTP table caption","HTTP pending figure caption"]) expect(saved).toContain(text);
    await reloadDocument(page); await ready(page);
    await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("HTTP recovery paper");
    await expect(page.locator(".document-editor")).toContainText("HTTP crash recorded.");
    await expect(page.locator(".document-editor")).toContainText("Measured cell");
    await expect(page.locator(".document-editor")).toContainText("HTTP pending figure caption");

    const timeOrigin = await page.evaluate(() => performance.timeOrigin);
    const beforeReconnect = await page.locator(".document-editor").innerText();
    await page.locator(".document-editor p").first().click();
    await page.keyboard.press("End"); await page.keyboard.insertText(" Unsaved across daemon reconnect.");
    await page.getByRole("button", { name: /^Background service/ }).click();
    await page.getByRole("button", { name: "Stop background service", exact: true }).click();
    // A health tick can display disconnection before the native stop promise
    // finishes. Await that operation's completion, not the earlier notice.
    expect((await nativeStopFinished.promise).error).toBeUndefined();
    await expect(page.getByTestId("daemon-disconnected")).toBeVisible();
    expect(stopped).toBe(true); expect(host.child.exitCode).toBe(0);
    const recovery = page.getByRole("dialog", { name: "Cannot open or save documents" });
    await expect(recovery).toHaveCount(0);
    await page.getByTestId("daemon-disconnected").getByRole("button", { name: "Troubleshoot…" }).click();
    await recovery.getByRole("button", { name: "Retry" }).click();
    // The dialog stays while the stand-in starts a new daemon process. The product sets no
    // deadline for that. Await the native reconnect, then its acknowledgement in the window.
    expect((await nativeReconnectFinished.promise).error).toBeUndefined();
    await expect(recovery).toHaveCount(0);
    await expect(page.getByTestId("daemon-disconnected")).toHaveCount(0);
    expect(host.child.exitCode).toBe(null);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(timeOrigin);
    await expect(page.locator(".document-editor")).toContainText("Unsaved across daemon reconnect.");
    expect(readFileSync(file, "utf8")).toBe(saved);
    await page.locator(".document-editor p").first().click();
    await page.keyboard.press("ControlOrMeta+z");
    expect(await page.locator(".document-editor").innerText()).toBe(beforeReconnect);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(page.locator(".document-editor")).toContainText("Unsaved across daemon reconnect.");
    await page.getByTestId("save").click();
    await page.locator('[data-testid="status"][data-operation="saved"]').waitFor();
    expect(readFileSync(file, "utf8")).toContain("Unsaved across daemon reconnect.");

    await edit(" HTTP conflict recorded.");
    const conflictRecord = await recoveryRecords(page);
    await crash();
    const outside = readFileSync(file, "utf8") + "\nChanged outside before restore.\n";
    writeFileSync(file, outside);
    page = await launch(file);
    expect(await recoveryRecords(page)).toEqual(conflictRecord);
    await expect(page.getByTestId("recovery-prompt")).toBeVisible();
    await expect(page.getByTestId("recovery-prompt")).toContainText(file);
    await page.getByRole("button", { name: "Restore work", exact: true }).click();
    await expect(page.getByRole("tab", { name: "a.md, Unsaved changes", exact: true })).toBeVisible();
    expect(readFileSync(file, "utf8")).toBe(outside);
    const response = page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/document");
    await page.getByTestId("save").click();
    expect((await response).status()).toBe(409);
    await page.locator('[data-testid="status"][data-operation="save-conflict"]').waitFor();
    await expect(page.locator(".document-editor")).toContainText("HTTP conflict recorded.");
    expect(readFileSync(file, "utf8")).toBe(outside);
    expect((await recoveryRecords(page)).some(r => r.recoveryText.includes("HTTP conflict recorded."))).toBe(true);
    const proof = info.outputPath("host-recovery-proof.json");
    writeFileSync(proof, JSON.stringify({ platform: process.platform, origin, profile, processes, forcedBrowserRestarts: 2, serverRestarted: true, reconnectPreservesUnsavedUndoSave: true, committedRecordSurvived: true, restoreDirty: true, originalUnchangedUntilSave: true, saveReload: true, externalConflict409: true }, null, 2));
    await info.attach("host-recovery-proof", { path: proof, contentType: "application/json" });
  } finally {
    try { await context?.close(); }
    finally {
      try { await stop(); }
      finally {
        if (host.child.exitCode === null && host.child.signalCode === null) host.child.kill();
        await host.exited;
        prepareBrowserFixtures();
      }
    }
  }
});

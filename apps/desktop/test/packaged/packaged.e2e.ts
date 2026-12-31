import { editorPage, editorShown } from "./editor-page.ts";
import { DESKTOP_ENTRY, DESKTOP_ORIGIN } from "../../../editor/shared/desktop-origin.ts";
import { daemonPort, processStart } from "../../../editor/server/daemon-state.ts";
import { brand } from "../../../../brand.ts";
import { installationPort } from "../../src/installation-lifecycle.ts";
import { createRequire } from "node:module";
// The packaged Windows app (release/win-unpacked, or LITZIO_DESKTOP_EXE for an installed copy)
// under Playwright: app-owned bundled origin and a shared HTTP Host, without Vite.
//   pnpm --filter @litzio/desktop package && pnpm --filter @litzio/desktop test:packaged
// Files live in the repository's ignored tmp/desktop-e2e; each test uses its own fixed profile there.
import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";
import { listenForFetch } from "../../../../test/helpers/fetch-server.ts";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { _electron as electron, expect, type ElectronApplication, type Page } from "@playwright/test";
import { openDocument, openFolderPicker, reloadDocument } from "../../../editor/test/browser/navigation.ts";
import { recoveryRecords, resetRecovery } from "../../../editor/test/browser/recovery-records.ts";
import { processTree } from "./process-tree.ts";
import { captionPixels } from "./caption-pixels.ts";
import { verifyExternalPlugin } from "../../../../test/helpers/external-plugin.ts";
import { writeHtmlPreviewFixture } from "../../../../test/helpers/html-preview-fixture.ts";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const repo = path.resolve(desktop, "../..");
const exe = process.env.LITZIO_DESKTOP_EXE ?? path.join(desktop, "release", "win-unpacked", `${brand.executableName}.exe`);
const work = path.join(repo, "tmp", "desktop-e2e");
const appVersion = JSON.parse(readFileSync(path.join(desktop, "package.json"), "utf8")).version as string;
const origin = `http://127.0.0.1:${daemonPort(appVersion.includes("-") ? "beta" : "stable")}`;
const resetProfiles = new Set<string>();
if (process.platform !== "win32") throw new Error("The packaged app tests run on Windows.");
if (!existsSync(exe)) throw new Error(`Package the app first: ${exe} is missing.`);

/** Preserve Chromium's profile across runs; reset only the app's own test state. */
function profile(name: string): string {
  const folder = path.join(work, "profiles", name);
  resetProfiles.add(folder);
  mkdirSync(folder, { recursive: true });
  for (const file of ["preferences.json", "last-version", "logs/desktop.log", "logs/desktop.log.old", "samples-0.0.2-beta.6"]) {
    rmSync(path.join(folder, file), { force: true, recursive: true });
  }
  return folder;
}

/** A writable copy of the technical document with its figure. */
function documentFolder(name: string): { folder: string; file: string } {
  const folder = path.join(work, "documents", name);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const file = path.join(folder, "doc.md");
  copyFileSync(path.join(repo, "apps/editor/document/technical-document.md"), file);
  copyFileSync(path.join(repo, "apps/editor/document/diagram.svg"), path.join(folder, "diagram.svg"));
  return { folder, file };
}

async function launch(userData: string, args: string[] = [], environment: Record<string, string> = {}): Promise<{ app: ElectronApplication; page: Page; requests: string[] }> {
  const env = Object.fromEntries(Object.entries({ ...process.env, LITZIO_DAEMON_DIR: path.join(work, "daemon"), LITZIO_DATA_DIR: path.join(work, "data"), LITZIO_PLUGINS_SETTINGS_FILE: path.join(work, "data", "plugins.json"), ...environment }).filter((entry): entry is [string, string] => entry[1] !== undefined));
  const app = await electron.launch({ executablePath: exe, args: ["--lang=en-US", `--user-data-dir=${userData}`, ...args], env, timeout: 60_000 });
  const page = await editorPage(app);
  await page.emulateMedia({ reducedMotion: "reduce" });
  // The app, not Playwright, answers beforeunload (will-prevent-unload); a listener stops Playwright's auto-dismiss.
  page.on("dialog", () => {});
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await ready(page);
  const editor = await app.browserWindow(page);
  await expect.poll(() => editor.evaluate(window => window.isVisible() && window.getOpacity() === 1), { timeout: 30_000 }).toBe(true);
  // Reset once per test, never on its restart. Prior successful close tests intentionally
  // leave records; those must not open a recovery modal in the next suite invocation.
  if (resetProfiles.has(userData)) {
    await resetRecovery(page);
    resetProfiles.delete(userData);
  }
  return { app, page, requests };
}

const ready = (page: Page) => page.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({ state: "attached", timeout: 30_000 });
const saved = (page: Page) => page.waitForFunction(() => document.querySelector('[data-testid="status"]')?.textContent === "Saved", null, { timeout: 15_000 });

test("packaged HTML preview keeps script execution outside the Desktop bridge", { timeout: 90_000 }, async () => {
  const capture = process.env.LITZIO_HTML_PREVIEW_SCREENSHOT === "1";
  const fixture = writeHtmlPreviewFixture(path.join(work, "html-preview"), capture);
  const userData = profile("html-preview");
  const { app, page } = await launch(userData);
  let favorite: string;
  try {
    await openFolderPicker(page);
    await page.getByTestId("folder-path").fill(fixture.folder);
    await page.getByTestId("folder-open").click();
    await page.getByRole("treeitem", { name: "converter-report.html", exact: true }).click();
    const report = page.frameLocator('iframe[title="converter-report.html"]');
    await expect(report.getByRole("heading", { name: "Converter validation" })).toBeVisible();
    assert.equal(await page.evaluate(() => typeof window.litzioDesktop), "object");
    assert.deepEqual(await report.locator("body").evaluate(() => {
      let parentAccessible = true;
      try { void parent.document.body; } catch { parentAccessible = false; }
      return { parentAccessible, bridge: typeof window.litzioDesktop,
        node: typeof (window as Window & { require?: unknown }).require, process: typeof (window as Window & { process?: unknown }).process };
    }), { parentAccessible: false, bridge: "undefined", node: "undefined", process: "undefined" });
    await report.getByRole("tab", { name: "Test method" }).click();
    await expect(report.getByRole("heading", { name: "Test method" })).toBeVisible();
    const previewOrigin = new URL((await page.locator('iframe[title="converter-report.html"]').getAttribute("src"))!).origin;
    assert.match(previewOrigin, /^http:\/\/[0-9a-f]{32}\.localhost:/);
    for (const [route, options] of [
      ["/api/host-capabilities", {}],
      ["/api/document", { method: "POST", body: "" }],
    ] as const) {
      const response = await fetch(origin + route, { ...options, headers: { Origin: previewOrigin } });
      assert.equal(response.status, 403);
      await response.arrayBuffer();
    }
    if (capture) {
      await report.getByRole("tab", { name: "Efficiency" }).click();
      await expect(report.locator("body")).toHaveAttribute("data-chart", "true");
      await report.locator("body").evaluate(() => document.fonts.ready);
      await page.mouse.move(1080, 50);
      await page.screenshot({ path: path.join(repo, "tmp", "2115-html-preview", "desktop-unpacked.png") });
    }
    favorite = await verifyWebTab(app, page);
  } finally { await closeApp(app); }
  const restarted = await launch(userData);
  try {
    await restarted.page.locator(".command-center-trigger").click();
    await restarted.page.locator(".command-center-search input").fill("> Open web page");
    await restarted.page.getByRole("option", { name: "Open web page" }).click();
    const entry = restarted.page.locator(`.web-start [title="${favorite}"]`);
    await expect(entry).toContainText("Fixture");
    await entry.click({ button: "right" });
    await expect(restarted.page.getByRole("menuitem", { name: "Remove from favorites" })).toBeVisible();
  } finally { await closeApp(restarted.app); }
});

// Reuse the packaged preview window. Only a real native child exercises the separate session,
// same-site navigation without Origin, adopted windows, page search and removal on tab close.
async function verifyWebTab(app: ElectronApplication, page: Page) {
  let renewal: ServerResponse | undefined;
  const server = createServer((request, response) => {
    if (request.url === "/worker.js") {
      response.writeHead(200, { "Content-Type": "application/javascript" });
      response.end("onactivate = e => e.waitUntil(clients.claim()); onfetch = e => e.respondWith(fetch(e.request))");
      return;
    }
    if (request.url === "/renew" && request.headers.cookie?.includes("login=yes")) {
      response.setHeader("Set-Cookie", "login=yes; Path=/");
      response.setHeader("Connection", "close");
      renewal = response;
      return;
    }
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end(request.url === "/next" ? "<title>Next</title>" : `<title>Fixture</title><a href="${origin}/api/document">Host</a>
      <style>button { position: fixed; top: 4px; width: 80px }</style>
      <button style="left: 200px" onclick="for (const name of ['a', 'b']) window.open('/', name, 'width=400,height=300')">Popup</button>
      <button style="left: 300px" onclick="window.open('/next')">Tab</button>`);
  });
  await listenForFetch(server);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const win = await app.browserWindow(page);
    const count = () => win.evaluate(window => window.contentView.children.length);
    const before = await count();
    await page.locator(".command-center-trigger").click();
    const search = page.locator(".command-center-search input");
    await search.fill(`http://127.0.0.1:${address.port}/`);
    await expect(page.getByRole("option", { name: "Open web page" })).toBeVisible();
    await search.press("Enter");
    const tab = page.getByRole("tab", { name: "Fixture", exact: true });
    await expect(tab).toBeVisible();
    await expect.poll(count).toBe(before + 1);
    const isolation = await win.evaluate(window => {
      const view = window.contentView.children.at(-1) as Electron.WebContentsView;
      return view.webContents.executeJavaScript("[typeof window.litzioDesktop, typeof window.require, typeof window.process, Notification.permission]");
    });
    assert.deepEqual(isolation, ["undefined", "undefined", "undefined", "denied"]);
    await tab.click({ button: "right" });
    await expect(page.getByRole("menu")).toBeVisible();
    const visible = () => win.evaluate(window => window.contentView.children.at(-1)?.getVisible());
    await expect.poll(visible).toBe(false);
    await page.keyboard.press("Escape");
    await expect.poll(visible).toBe(true);
    const clickPage = (x: number) => win.evaluate((window, x) => {
      const view = window.contentView.children.at(-1) as Electron.WebContentsView;
      for (const type of ["mouseDown", "mouseUp"] as const) {
        view.webContents.sendInputEvent({ type, x, y: 14, button: "left", clickCount: 1 });
      }
    }, x);
    // An unchanged title need not emit page-title-updated again.
    await win.evaluate(window => new Promise<void>(resolve => {
      const view = window.contentView.children.at(-1) as Electron.WebContentsView;
      view.webContents.once("did-stop-loading", () => resolve());
      view.webContents.reload();
    }));
    await expect(tab).toBeVisible();
    const field = page.getByRole("combobox", { name: "Search or enter a web address" });
    const favorite = `http://127.0.0.1:${address.port}/`;
    const star = page.locator(".web-toolbar [aria-pressed]");
    await expect(star).toBeEnabled();
    if (await star.getAttribute("aria-pressed") === "false") await star.click();
    await expect(star).toHaveAccessibleName("Remove from favorites");
    await field.fill(String(address.port));
    await expect(page.getByRole("option", { name: new RegExp("Fixture.*" + address.port) })).toBeVisible();
    await expect.poll(visible).toBe(false);
    await expect.poll(() => page.locator(".web-area canvas").evaluate(canvas => (canvas as HTMLCanvasElement).width)).toBeGreaterThan(0);
    await field.press("Escape");
    await expect.poll(visible).toBe(true);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(String(address.port));
    await field.fill("");
    // This short menu ends above the native page. The shell never receives its outside press.
    await page.getByRole("button", { name: "Tab actions", exact: true }).click();
    await expect(page.getByRole("menu")).toBeVisible();
    await expect(field).toHaveValue(`http://127.0.0.1:${address.port}/`);
    await expect.poll(visible).toBe(true);
    await clickPage(90);
    await expect(page.getByRole("menu")).toBeHidden();
    // Hold a signed-in worker fetch until after the clear. A late response must not restore the cookie.
    const oldPage = await win.evaluate(async window => {
      const { webContents } = window.contentView.children.at(-1) as Electron.WebContentsView;
      await webContents.executeJavaScript(`(async () => {
        localStorage.signIn = 'fixture';
        document.cookie = 'login=yes; path=/';
        await navigator.serviceWorker.register('/worker.js');
        await navigator.serviceWorker.ready;
        if (!navigator.serviceWorker.controller) await new Promise(resolve => navigator.serviceWorker.oncontrollerchange = resolve);
        void fetch('/renew').catch(() => {});
      })()`);
      return webContents.id;
    });
    await expect.poll(() => !!renewal).toBe(true);
    assert.ok(renewal && !renewal.destroyed);
    await page.evaluate(() => window.litzioDesktop!.web!.clearData());
    const socket = renewal.req.socket;
    renewal.end("renewed");
    await expect.poll(() => socket.destroyed).toBe(true);
    await expect(tab).toBeVisible();
    await expect.poll(visible).toBe(true);
    assert.deepEqual(await win.evaluate(async (window, oldPage) => {
      const { webContents } = window.contentView.children.at(-1) as Electron.WebContentsView;
      return [webContents.id !== oldPage, ...await webContents.executeJavaScript("[localStorage.getItem('signIn'), document.cookie]")];
    }, oldPage), [true, null, ""]);
    // The opener receives a new tab's page, and gets the selection back when that page closes itself.
    await clickPage(310);
    await expect(page.getByRole("tab", { name: "Next", exact: true })).toHaveAttribute("aria-selected", "true");
    assert.equal(await count(), before + 2);
    await win.evaluate(window => {
      const view = window.contentView.children.at(-1) as Electron.WebContentsView;
      void view.webContents.executeJavaScript("window.close()").catch(() => {});
    });
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await expect.poll(count).toBe(before + 1);
    await expect.poll(visible).toBe(true);
    // The view stays visible while its window is hidden. A request that arrives then opens nothing.
    await clickPage(90);
    assert.equal(await win.evaluate(async window => {
      const view = window.contentView.children.at(-1) as Electron.WebContentsView;
      window.hide();
      try { return await view.webContents.executeJavaScript("window.open('/', 'late', 'width=400,height=300') === null"); }
      finally { window.show(); }
    }), true);
    // One press opens one popup, with the site first in its title and the same isolation.
    await clickPage(210);
    const popups = () => win.evaluate(window => window.getChildWindows().map((child: Electron.BrowserWindow) => child.getTitle()));
    await expect.poll(popups).toEqual([`127.0.0.1:${address.port} — Fixture`]);
    assert.deepEqual(await win.evaluate(window => window.getChildWindows()[0]!.webContents.executeJavaScript(
      "[typeof window.litzioDesktop, typeof window.require, typeof window.process, Boolean(window.opener)]")),
    ["undefined", "undefined", "undefined", true]);
    await win.evaluate(window => {
      const view = window.contentView.children.at(-1) as Electron.WebContentsView;
      view.webContents.sendInputEvent({ type: "keyDown", keyCode: "f", modifiers: ["control"] });
    });
    const find = page.getByRole("textbox", { name: "Find in page" });
    await expect(find).toBeFocused();
    await find.fill("Host");
    await expect(page.getByTestId("document-find-count")).toHaveText("1 / 1");
    await clickPage(14);
    await expect(page.locator(".web-area [role=alert]")).toHaveText("This address cannot be opened.");
    await expect(page.getByTestId("document-find-count")).toHaveText("");
    await find.press("Escape");
    await expect(find).toBeHidden();
    // Playwright locators wait for a navigation that Electron cancels. Locate the close button first.
    const close = await page.locator('[data-tab-id^="web-"] .document-tab-close').boundingBox();
    assert.ok(close);
    // Main refuses a navigation the Editor leaves to the page and hands its address to the system browser.
    await app.evaluate(({ shell }) => {
      const opened: string[] = [];
      Object.assign(globalThis, { litzioOpenedLinks: opened });
      shell.openExternal = async url => { opened.push(url); };
    });
    await win.evaluate(window => new Promise<void>(resolve => {
      window.webContents.once("will-navigate", () => resolve());
      void window.webContents.executeJavaScript("location.assign('https://example.invalid/')");
    }));
    assert.deepEqual(await app.evaluate(() => (globalThis as { litzioOpenedLinks?: string[] }).litzioOpenedLinks), ["https://example.invalid/"]);
    assert.equal(await count(), before + 1);
    await page.mouse.click(close.x + close.width / 2, close.y + close.height / 2);
    await expect.poll(count).toBe(before);
    await expect.poll(popups).toEqual([]);
    return favorite;
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}
const figuresLoaded = (page: Page) => page.waitForFunction(() => {
  const images = [...document.querySelectorAll<HTMLImageElement>('[data-testid="figure-image"]')];
  return images.length > 0 && images.every((image) => image.complete && image.naturalWidth > 0);
}, null, { timeout: 15_000 }).then(() => true, () => false);

async function openFile(page: Page, file: string): Promise<void> {
  await openDocument(page, file);
  await ready(page);
  await page.getByRole("dialog").waitFor({ state: "detached" });
}

async function typeAtStart(page: Page, text: string): Promise<void> {
  await page.locator(".ProseMirror p").first().click();
  await page.keyboard.press("Home");
  await page.keyboard.type(text);
}

/** The close question's answer, given in the main process instead of a native dialog. */
const answerClose = (app: ElectronApplication, button: 0 | 1) =>
  app.evaluate(({ dialog }, answer) => { dialog.showMessageBoxSync = (() => answer) as typeof dialog.showMessageBoxSync; }, button);

/** A close regression must fail and clean up its own process, rather than hang on a native prompt. */
async function closeApp(app: ElectronApplication): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([app.close(), new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("The test app did not close within 15 seconds")), 15_000);
    })]);
  } catch (error) {
    const child = app.process();
    if (child.pid && child.exitCode === null) execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}


test("started without a document, it opens none; the sample opens with its figure from the app origin when chosen", async () => {
  const userData = profile("sample");
  const oldSample = path.join(userData, "sample", "technical-document.md");
  mkdirSync(path.dirname(oldSample), { recursive: true });
  writeFileSync(oldSample, "User-modified legacy sample.\n");
  const { app, page, requests } = await launch(userData);
  const editor = await app.browserWindow(page);
  const external = mkdtempSync(path.join(tmpdir(), "litzio-desktop-sdk-"));
  try { await verifyExternalPlugin(origin, external, path.join(path.dirname(exe), "resources/cli")); }
  catch (error) { await closeApp(app); throw error; }
  finally { rmSync(external, { recursive: true, force: true }); }

  try {
    const locations = await app.evaluate(({ app }) => ({ archive: app.getAppPath(), resources: process.resourcesPath }));
    const require = createRequire(import.meta.url);
    const builder = createRequire(require.resolve("electron-builder"));
    const appBuilder = createRequire(builder.resolve("app-builder-lib"));
    const asar = appBuilder("@electron/asar") as { extractFile(archive: string, file: string): Buffer };
    const notices = {
      main: asar.extractFile(locations.archive, "THIRD_PARTY_LICENSES.txt").toString("utf8"),
      cli: readFileSync(path.join(locations.resources, "cli/THIRD_PARTY_LICENSES.txt"), "utf8"),
    };
    assert.match(notices.main, /electron-updater@6\.8\.12/);
    assert.match(notices.main, /Copyright \(c\) 2015 Loopline Systems/);
    assert.match(notices.cli, /Tiptap GmbH/);
    assert.equal(page.url(), DESKTOP_ENTRY);
    assert.deepEqual(await editor.evaluate((window) => window.getMinimumSize()), [640, 480], "native minimum size follows ADR-0010");
    const expectedVersion = process.env.LITZIO_TEST_VERSION ?? JSON.parse(readFileSync(path.join(desktop, "package.json"), "utf8")).version;
    assert.equal(await page.evaluate(async () => (await window.litzioDesktop!.info()).version), expectedVersion, "the packaged version matches its source");
    await page.getByTestId("document-start").waitFor();
    await expect(page).toHaveTitle(brand.name.en);
    await expect.poll(() => page.evaluate(() => (navigator as Navigator & { windowControlsOverlay: { visible: boolean } }).windowControlsOverlay.visible),
      { message: "native caption buttons are exposed through Window Controls Overlay" }).toBe(true);
    assert.equal(await page.getByRole("button", { name: "Open file…", exact: true }).count(), 0);
    assert.equal(await page.getByTestId("current-file").innerText(), "No file opened");
    assert.equal(await page.locator(".ProseMirror").count(), 0, "nothing opens until the user chooses");
    await page.getByRole("button", { name: "Open sample document", exact: true }).click();
    await page.locator(".ProseMirror h1").first().waitFor();
    await expect(page).toHaveTitle(`converter-control.md — ${brand.name.en}`);
    await expect.poll(() => editor.evaluate((window) => window.getTitle()),
      { message: "native taskbar title follows the active file" }).toBe(`converter-control.md — ${brand.name.en}`);
    assert.equal(await figuresLoaded(page), true);
    await page.evaluate(async () => { await document.fonts.ready; });
    for (const width of [1440, 640]) {
      await editor.evaluate((window, width) => window.setContentSize(width, 900), width);
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
      // Native env(titlebar-area-*) is the unique packaged risk; the browser matrix uses a stand-in.
      const outlineToggle = page.getByRole("button", { name: "Outline", exact: true });
      if (await outlineToggle.getAttribute("aria-pressed") === "true") await outlineToggle.click();
      const geometry = await page.evaluate(() => {
        const overlay = (navigator as Navigator & { windowControlsOverlay: { getTitlebarAreaRect(): DOMRect } }).windowControlsOverlay.getTitlebarAreaRect();
        const controls = [...document.querySelectorAll<HTMLElement>('.top-bar button, .document-tab-row button, .activity-bar button')];
        const titleStrip = document.querySelector('.app-titlebar')!;
        const header = titleStrip.getBoundingClientRect();
        // Resolve the same CSS-token relationship as captionPixels, retaining #711's
        // fixed 40px title strip while native paint ends before its bottom border.
        const probe = document.createElement('div');
        probe.style.position = 'fixed';
        probe.style.height = 'calc(var(--layout-header-row) - var(--border-width))';
        document.body.append(probe);
        const expectedOverlay = probe.getBoundingClientRect().height;
        probe.remove();
        const borderWidth = parseFloat(getComputedStyle(titleStrip).borderBottomWidth);
        const tabs = document.querySelector('.document-tabs')!.getBoundingClientRect();
        const captionEdgeLines = [...document.querySelectorAll('.app-titlebar, .app-titlebar *')].filter(element => {
          const r = element.getBoundingClientRect(), style = getComputedStyle(element);
          return r.left <= header.right - 0.5 && r.right >= header.right && r.bottom === tabs.top &&
            style.borderBottomStyle === 'solid' && parseFloat(style.borderBottomWidth) === 1;
        }).length;
        return { reserved: innerWidth - overlay.right, height: overlay.height, headerHeight: header.height, borderWidth, expectedOverlay, captionEdgeLines,
          blocked: controls.filter(element => {
            const r = element.getBoundingClientRect();
            return r.width && (r.right > innerWidth || (r.top < overlay.bottom && r.right > overlay.right) || getComputedStyle(element).getPropertyValue('app-region') !== 'no-drag');
          }).map(element => element.getAttribute('aria-label') || element.textContent) };
      });
      assert.ok(geometry.reserved > 0 && geometry.headerHeight === 40 && geometry.height === geometry.expectedOverlay &&
        geometry.headerHeight - geometry.borderWidth === geometry.expectedOverlay, JSON.stringify(geometry));
      assert.equal(geometry.captionEdgeLines, 1, "one separator reaches the actual native caption edge with Outline closed");
      assert.deepEqual(geometry.blocked, [], "controls clear native caption buttons at each supported width");
    }
    // #694: DOM geometry cannot see the native opaque overlay covering a web border.
    // Keep the caption edge on-screen even if a CI monitor is narrower than 1440px.
    // #647 places docked Outline below the full-width strip; cover both docked states.
    const captionFailures: Error[] = [];
    const inspectCaption = async (name: string, oldHeight = false) => {
      try { await captionPixels(app, page, path.join(work, "caption-pixels", name), oldHeight); }
      catch (error) { captionFailures.push(new Error(`${name}: ${String(error)}`, { cause: error })); }
    };
    // Keep the native negative control and check modal bounds on live maximize/restore.
    const assertSettingsBounds = async () => {
      const modal = page.getByTestId("settings-dialog");
      const close = modal.locator('[data-slot="dialog-close"]');
      await expect(close).toBeInViewport();
      const bounds = await modal.boundingBox();
      const viewport = await page.evaluate(() => ({
        width: innerWidth,
        height: innerHeight,
        captionHeight: parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--window-controls-height")),
      }));
      assert.ok(bounds && bounds.x > 0 && bounds.y > viewport.captionHeight &&
        bounds.x + bounds.width < viewport.width && bounds.y + bounds.height < viewport.height,
        "Settings fits within the viewport and caption area");
    };
    const fullLayout = process.env.LITZIO_TEST_LAYOUT_SCOPE !== "representative";
    const captionStates = fullLayout
      ? [{ width: 1440, outline: false }, { width: 1440, outline: true },
        { width: 640, outline: false }, { width: 0, outline: true }]
      : [{ width: 1440, outline: false }, { width: 640, outline: false }];
    for (const state of captionStates) {
      await app.evaluate(({ screen }, { window, width }) => {
        if (!width) { window.maximize(); return; }
        window.unmaximize();
        window.setContentSize(width, width === 640 ? 720 : 900);
        const area = screen.getPrimaryDisplay().workArea, bounds = window.getBounds();
        window.setPosition(area.x + area.width - bounds.width - 16, area.y + 16);
      }, { window: editor, width: state.width });
      await expect.poll(() => editor.evaluate((window) => window.isMaximized())).toBe(state.width === 0);
      if (state.width) await expect.poll(() => page.evaluate(() => innerWidth)).toBe(state.width);
      const toggle = page.getByRole("button", { name: "Outline", exact: true });
      if (await toggle.getAttribute("aria-pressed") !== String(state.outline)) await toggle.click();
      for (const theme of (fullLayout ? ["light", "dark"] : ["light"])) {
        await page.evaluate(() => {
          const viewport = document.querySelector<HTMLElement>('.document-scroll[data-active="true"]')!;
          viewport.scrollTop = Math.min(200, Math.max(0, viewport.scrollHeight - viewport.clientHeight));
        });
        await page.getByRole("button", { name: "Settings", exact: true }).click();
        await expect(page.getByTestId("settings-dialog").locator("nav button[aria-current=page]")).toBeFocused();
        await page.getByTestId("theme").selectOption(theme);
        await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe(theme);
        // Wait for the appearance IPC, including the native color update, before OS sampling.
        await page.evaluate(() => {
          const style = getComputedStyle(document.documentElement);
          return window.litzioDesktop!.setWindowBackground(style.getPropertyValue("--id-color-canvas").trim(), {
            color: style.getPropertyValue("--id-color-surface-subtle").trim(), symbolColor: style.getPropertyValue("--id-color-text").trim(),
          });
        });
        const name = `${state.width || "maximized"}-${theme}-${state.outline ? "open" : "closed"}`;
        await assertSettingsBounds();
        const scrollBeforeWheel = await page.evaluate(() => document.querySelector<HTMLElement>('.document-scroll[data-active="true"]')!.scrollTop);
        await page.mouse.wheel(0, 300);
        await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        assert.equal(await page.evaluate(() => document.querySelector<HTMLElement>('.document-scroll[data-active="true"]')!.scrollTop), scrollBeforeWheel, "Settings wheel input does not scroll the document behind it");
        if (state.width === 1440 && theme === "light" && !state.outline) {
          // Exercise the native inset change while the Settings surface stays open.
          await editor.evaluate((window) => window.maximize());
          await expect.poll(() => editor.evaluate((window) => window.isMaximized())).toBe(true);
          await assertSettingsBounds();
          await app.evaluate(({ screen }, window) => {
            window.unmaximize(); window.setContentSize(1440, 900);
            const area = screen.getPrimaryDisplay().workArea, bounds = window.getBounds();
            window.setPosition(area.x + area.width - bounds.width - 16, area.y + 16);
          }, editor);
          await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1440);
          await assertSettingsBounds();
        }
        await page.keyboard.press("Escape");
        await page.getByTestId("settings-dialog").waitFor({ state: "detached" });
        await inspectCaption(`${name}-document`, state.width === 1440 && theme === "light" && !state.outline);
      }
    }
    if (captionFailures.length) throw new AggregateError(captionFailures, "Native caption pixel regressions (all captures retained)");
    assert.match(await page.getByTestId("current-file").getAttribute("title") ?? "", new RegExp(`[\\\\/]samples-${appVersion.replaceAll(".", "\\.")}[\\\\/]en[\\\\/]converter-control\\.md$`));
    assert.equal(await page.locator(".ProseMirror h1").first().innerText(), "Current control for a 48 V converter");
    assert.equal(readFileSync(oldSample, "utf8"), "User-modified legacy sample.\n", "unrelated legacy sample directory is outside the versioned copy");
    assert.equal(await page.evaluate(() => typeof (globalThis as { process?: unknown }).process), "undefined", "the page has no Node.js");
    const foreign = requests.filter((url) => !url.startsWith(`${origin}/`) && !url.startsWith(`${DESKTOP_ORIGIN}/`) && !/^(data:|blob:)/.test(url));
    assert.deepEqual(foreign, [], "every request stays inside the app or its local Host");
  } finally {
    await closeApp(app);
  }
});

test("tab full screen preserves the native window state", async () => {
  const { folder, file } = documentFolder("tab-full-screen");
  const second = path.join(folder, "second.md");
  writeFileSync(second, "# Second full-screen tab\n");
  const { app, page } = await launch(profile("tab-full-screen"), [file]);
  const editor = await app.browserWindow(page);
  try {
    await openFile(page, second);
    const nativeState = () => editor.evaluate(window => {
      return { fullscreen: window.isFullScreen(), maximized: window.isMaximized(), bounds: window.getBounds() };
    });
    const overlayVisible = () => page.evaluate(() => (navigator as Navigator & { windowControlsOverlay: { visible: boolean } }).windowControlsOverlay.visible);
    assert.equal(await overlayVisible(), true);
    const normal = await nativeState();
    assert.equal(normal.fullscreen, false);
    assert.equal(normal.maximized, false);
    const active = page.locator('[data-document-tab][data-active="true"]');
    const titleBounds = () => page.locator(".title-actions button").evaluateAll(buttons =>
      buttons.map(button => button.getBoundingClientRect().toJSON()));
    const normalBounds = await titleBounds();
    await page.keyboard.press("F11");
    await expect(page.getByRole("button", { name: "Exit full screen" })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(titleBounds).toEqual(normalBounds);
    await expect.poll(nativeState).toEqual(normal);
    assert.equal(await overlayVisible(), true);
    await expect(page.locator(".command-center-trigger")).toBeHidden();
    const geometry = await page.evaluate(() => {
      const overlay = (navigator as Navigator & { windowControlsOverlay: { getTitlebarAreaRect(): DOMRect } }).windowControlsOverlay.getTitlebarAreaRect();
      const drag = document.querySelector(".app-titlebar")!;
      const actions = document.querySelector(".title-actions")!.getBoundingClientRect();
      const content = document.querySelector('[data-document-tab][data-active="true"]')!.getBoundingClientRect();
      return {
        draggable: drag.getBoundingClientRect().height > 0 && getComputedStyle(drag).getPropertyValue("app-region") === "drag",
        actionsClearCaption: actions.right <= overlay.right,
        tabClearsCaption: content.top >= overlay.bottom,
      };
    });
    assert.deepEqual(geometry, { draggable: true, actionsClearCaption: true, tabClearsCaption: true });
    await expect(active).toContainText("Second full-screen tab");
    await page.keyboard.press("Control+Tab");
    await expect(active).not.toContainText("Second full-screen tab");
    await page.keyboard.press("Control+Shift+Tab");
    await expect(active).toContainText("Second full-screen tab");
    await page.keyboard.press("F11");
    await expect.poll(nativeState).toEqual(normal);
    await expect(page.locator(".app-titlebar")).toBeVisible();
    await expect.poll(overlayVisible).toBe(true);

    await editor.evaluate((window) => window.maximize());
    await expect.poll(async () => (await nativeState()).maximized).toBe(true);
    const maximized = await nativeState();
    await page.getByRole("button", { name: "File actions", exact: true }).click();
    await page.getByRole("menuitem", { name: "View full screen" }).click();
    await expect(page.locator(".command-center-trigger")).toBeHidden();
    await expect.poll(nativeState).toEqual(maximized);
    await page.getByRole("button", { name: "Exit full screen" }).click();
    await expect(page.locator(".app-titlebar")).toBeVisible();
    await expect.poll(nativeState).toEqual(maximized);
    await expect.poll(overlayVisible).toBe(true);

    await page.keyboard.press("F11");
    await expect(page.locator(".command-center-trigger")).toBeHidden();
    await page.keyboard.press("Control+w");
    await expect(active).not.toContainText("Second full-screen tab");
    await expect(page.locator(".command-center-trigger")).toBeHidden();
    await page.keyboard.press("Control+Shift+T");
    await expect(active).toContainText("Second full-screen tab");
    await expect(page.locator(".command-center-trigger")).toBeHidden();
    await page.keyboard.press("Control+w");
    await expect(active).not.toContainText("Second full-screen tab");
    await page.keyboard.press("Control+w");
    await expect(page.getByTestId("document-start")).toBeVisible();
    await expect.poll(nativeState).toEqual(maximized);
    await expect(page.locator(".app-titlebar")).toBeVisible();
  } finally {
    await closeApp(app);
  }
});

test("a .md argument opens; edits save to disk and reopen", async () => {
  const { file } = documentFolder("argument");
  const userData = profile("argument");
  let { app, page } = await launch(userData, [file]);
  try {
    const editor = await app.browserWindow(page);
    assert.equal(await page.getByTestId("current-file").getAttribute("title"), file);
    assert.equal(await figuresLoaded(page), true);
    await typeAtStart(page, "DESKTOP ");
    await page.keyboard.press("Control+S");
    await saved(page);
    assert.match(readFileSync(file, "utf8"), /DESKTOP /);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    for (const theme of ["dark", "light", "dark"] as const) {
      await page.getByTestId("theme").selectOption(theme);
      await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe(theme);
      const dark = await app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors);
      await expect(page.locator("html")).toHaveAttribute("data-theme", dark ? "dark" : "light");
      // Chromium 156 preserves short CSS hex tokens (#fff); Electron returns #ffffff.
      // Compare the parsed opaque color, retaining the exact native appearance contract.
      const background = await page.evaluate(() => {
        const context = document.createElement("canvas").getContext("2d")!;
        context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--id-color-canvas").trim();
        return context.fillStyle;
      });
      await expect.poll(() => editor.evaluate((window) => window.getBackgroundColor().toLowerCase())).toBe(background);
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), dark ? "dark" : "light");
    }
    await editor.evaluate((window) => window.hide());
    await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return window.litzioDesktop!.setWindowBackground(style.getPropertyValue("--id-color-canvas").trim(), {
        color: style.getPropertyValue("--id-color-surface-subtle").trim(), symbolColor: style.getPropertyValue("--id-color-text").trim(),
      });
    });
    assert.equal(await editor.evaluate((window) => window.isVisible()), false, "later appearance updates must not show a hidden window");
    await editor.evaluate((window) => window.show());
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(prefix => localStorage.getItem(`${prefix}.theme`), brand.storagePrefix), "dark");
    // Persist the production-shortened #fff combination that used to leave the next launch hidden.
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByTestId("theme").selectOption("light");
    await page.getByTestId("page-background").selectOption("flat");
    await expect.poll(() => editor.evaluate((window) => window.getBackgroundColor().toLowerCase())).toBe("#ffffff");
    await page.keyboard.press("Escape");
    const preferencesFile = path.join(userData, "preferences.json");
    assert.ok(!existsSync(preferencesFile) || !readFileSync(preferencesFile, "utf8").includes('"theme"'), "the Host must not persist appearance");
  } finally {
    await closeApp(app);
  }
  ({ app, page } = await launch(userData, [file]));
  try {
    const editor = await app.browserWindow(page);
    assert.match(await page.locator(".ProseMirror").innerText(), /DESKTOP /);
    assert.equal(await page.locator("html").getAttribute("data-theme"), "light", "saved appearance is ready when the Editor mounts");
    assert.equal(await page.locator("html").getAttribute("data-page"), "flat");
    assert.equal(await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource), "light");
    await expect.poll(() => editor.evaluate((window) => window.isVisible())).toBe(true);
    assert.equal(await editor.evaluate((window) => window.getBackgroundColor().toLowerCase()), "#ffffff");
    assert.doesNotMatch(readFileSync(path.join(userData, "logs/desktop.log"), "utf8"), /window startup fallback|window appearance failed/);
  } finally {
    await closeApp(app);
  }
});

test("local recovery survives a packaged app crash and normal close, with real Save/Reload and conflict", async () => {
  const { file } = documentFolder("recovery");
  const original = readFileSync(file, "utf8");
  const userData = profile("recovery");
  const processes: number[] = [];
  let app: ElectronApplication | undefined;
  let page: Page;
  const start = async () => {
    const launched = await launch(userData);
    app = launched.app; page = launched.page;
    const pid = app.process().pid!;
    assert.ok(pid > 0 && !processes.includes(pid), "restart must create a new owned app process");
    processes.push(pid);
    assert.equal(page.url(), DESKTOP_ENTRY);
    assert.equal(await app.evaluate(({ app }) => app.getPath("userData")), userData);
    assert.equal(await app.evaluate(({ app }) => app.getPath("sessionData")), userData);
  };
  try {
    await start();
    await openFile(page!, file);
    await typeAtStart(page!, "DESKTOP CRASH RECORDED ");
    // One representative pending Figure, inserted through the existing UI.
    await page!.locator(".document-editor p").first().hover();
    await page!.getByRole("button", { name: /Insert block after paragraph block/ }).first().click();
    await page!.getByRole("menuitem", { name: "Paragraph", exact: true }).click();
    await page!.keyboard.type("/figure");
    await page!.getByRole("menuitem", { name: "Figure", exact: true }).click();
    await expect.poll(async () => {
      const records = await recoveryRecords(page!);
      return records.some(r => r.path === file && r.recoveryText.includes("DESKTOP CRASH RECORDED") && JSON.stringify(r.snapshot).includes('"imageUrl":""'));
    }, { timeout: 15_000 }).toBe(true);
    const recorded = await recoveryRecords(page!);
    assert.equal(readFileSync(file, "utf8"), original);
    const stopped = app!.waitForEvent("close");
    execFileSync("taskkill", ["/PID", String(app!.process().pid), "/T", "/F"], { stdio: "ignore" });
    await stopped;
    app = undefined;
    await start();
    assert.deepEqual(await recoveryRecords(page!), recorded);
    await page!.getByRole("button", { name: "Review recovery", exact: true }).waitFor();
    // Opening the matching file must propose recovery, not silently replace it.
    await openDocument(page!, file); await ready(page!);
    await page!.getByTestId("recovery-prompt").waitFor();
    await page!.getByRole("button", { name: "Restore work", exact: true }).click();
    await page!.getByRole("tab", { name: "doc.md, Unsaved changes", exact: true }).waitFor();
    await expect(page!.locator(".document-editor")).toContainText("DESKTOP CRASH RECORDED");
    await expect(page!.locator('[data-block="figure"]')).toHaveCount(2);
    assert.equal(readFileSync(file, "utf8"), original);
    await page!.getByTestId("save").click(); await saved(page!);
    await expect.poll(() => recoveryRecords(page!)).toEqual([]);
    const savedSource = readFileSync(file, "utf8");
    assert.match(savedSource, /DESKTOP CRASH RECORDED/);
    assert.ok(savedSource.includes(":::{figure}\n:::\n"), "the restored pending Figure reaches canonical disk output");
    await reloadDocument(page!); await ready(page!);
    await expect(page!.locator(".document-editor")).toContainText("DESKTOP CRASH RECORDED");
    await expect(page!.locator('[data-block="figure"]')).toHaveCount(2);

    await typeAtStart(page!, "NORMAL CLOSE RECORDED ");
    await expect.poll(async () => (await recoveryRecords(page!)).some(r => r.recoveryText.includes("NORMAL CLOSE RECORDED")), { timeout: 15_000 }).toBe(true);
    const beforeClose = await recoveryRecords(page!);
    // Existing native-dialog seam answers the real beforeunload/main close guard.
    // Assert the offered semantics, rather than merely app.close() or a renderer reload.
    let closeQuestion = "";
    app!.on("console", message => { if (message.text().startsWith("recovery-close:")) closeQuestion = message.text(); });
    await app!.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = ((_window: unknown, options: { buttons: string[] }) => {
        if (options.buttons[0] !== "Close without saving") throw new Error("Wrong close semantics");
        console.log("recovery-close:" + JSON.stringify(options.buttons));
        return 0;
      }) as typeof dialog.showMessageBoxSync;
    });
    const closed = app!.waitForEvent("close");
    await app!.evaluate(({ app }) => app.quit());
    await closed;
    app = undefined;
    assert.equal(closeQuestion, 'recovery-close:["Close without saving","Keep editing"]');
    assert.equal(readFileSync(file, "utf8"), savedSource);
    const outside = savedSource + "\nChanged outside before restore.\n";
    writeFileSync(file, outside);
    await start();
    assert.deepEqual(await recoveryRecords(page!), beforeClose);
    await page!.getByRole("button", { name: "Review recovery", exact: true }).click();
    await page!.getByRole("button", { name: "Restore work", exact: true }).click();
    await page!.getByRole("tab", { name: "doc.md, Unsaved changes", exact: true }).waitFor();
    assert.equal(readFileSync(file, "utf8"), outside);
    const response = page!.waitForResponse(r => r.request().method() === "POST" && r.url() === `${origin}/api/document`);
    await page!.getByTestId("save").click();
    assert.equal((await response).status(), 409);
    await page!.getByText("Save conflict", { exact: true }).waitFor();
    await expect(page!.locator(".document-editor")).toContainText("NORMAL CLOSE RECORDED");
    assert.equal(readFileSync(file, "utf8"), outside);
    assert.ok((await recoveryRecords(page!)).some(r => r.recoveryText.includes("NORMAL CLOSE RECORDED")));
    writeFileSync(path.join(work, "recovery-proof.json"), JSON.stringify({ platform: process.platform, exe, userData, origin: DESKTOP_ORIGIN, hostOrigin: origin, processes, forcedAppRestarts: 1, normalWindowClose: true, nativeDialogAnswerStub: true, committedRecordsSurvived: true, pendingFigure: true, restoreDirty: true, originalUnchangedUntilSave: true, saveReload: true, externalConflict409: true }, null, 2));
  } finally {
    if (app && app.process().exitCode === null && app.process().signalCode === null) {
      await answerClose(app, 0);
      await closeApp(app);
    }
  }
});

test("pasting an image writes an asset; Open folder lists the folder and New creates a file", async () => {
  const { folder, file } = documentFolder("assets");
  const { app, page } = await launch(profile("assets"));
  try {
    await openFile(page, file);
    await page.locator(".ProseMirror p").first().click();
    await page.locator(".document-editor").evaluate(async (element) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 8;
      canvas.getContext("2d")!.fillRect(0, 0, 8, 8);
      const png = await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!), "image/png"));
      const data = new DataTransfer();
      data.items.add(new File([png], "paste.png", { type: "image/png" }));
      element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="figure-image"]').length >= 2, null, { timeout: 15_000 });
    assert.equal(await figuresLoaded(page), true);
    assert.equal(readdirSync(path.join(folder, "assets")).filter((name) => name.endsWith(".png")).length, 1);
    await page.keyboard.press("Control+S");
    await saved(page);
    assert.match(readFileSync(file, "utf8"), /\.\/assets\/paste\.png/);

    await openFolderPicker(page);
    await page.getByTestId("folder-path").fill(folder);
    await page.getByTestId("folder-open").click();
    const section = page.getByTestId("folder");
    await section.getByRole("treeitem", { name: "doc.md" }).waitFor();
    await section.getByRole("button", { name: "New document…", exact: true }).click();
    const name = section.getByRole("textbox", { name: "New document name", exact: true });
    await expect(name).toBeFocused();
    await name.fill("created");
    await name.press("Enter");
    await name.waitFor({ state: "detached" });
    await ready(page);
    assert.equal(existsSync(path.join(folder, "created.md")), true);
    assert.equal(await page.getByTestId("current-file").getAttribute("title"), path.join(folder, "created.md"));
  } finally {
    await closeApp(app);
  }
});

test("a file dropped from another program is added to the Assistant by its path", async () => {
  const { folder, file } = documentFolder("assistant-drop");
  const { app, page } = await launch(profile("assistant-drop"));
  try {
    await openFile(page, file);
    await page.locator(".title-actions .assistant-trigger").click();
    const panel = page.getByTestId("assistant-panel");
    await panel.waitFor();
    const box = (await panel.boundingBox())!;
    // CDP drags real files: only Electron's File objects carry the path the chip needs.
    const cdp = await page.context().newCDPSession(page);
    const data = { items: [], files: [file, folder], dragOperationsMask: 1 };
    for (const type of ["dragEnter", "dragOver", "dragOver", "drop"] as const) {
      await cdp.send("Input.dispatchDragEvent", { type, x: box.x + box.width / 2, y: box.y + box.height / 2, data });
    }
    await expect(panel.locator(".assistant-composer .assistant-reference")).toHaveText(["doc.md"]);
    await expect(panel.getByRole("alert").filter({ hasText: "assistant-drop: Folders cannot be added." })).toBeVisible();
  } finally {
    await closeApp(app);
  }
});

test("a file changed outside the app is a Save conflict and is not overwritten", async () => {
  const { file } = documentFolder("conflict");
  const { app, page } = await launch(profile("conflict"), [file]);
  try {
    await typeAtStart(page, "MINE ");
    const outside = `${readFileSync(file, "utf8")}\nChanged outside.\n`;
    writeFileSync(file, outside);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Save conflict", { exact: true }).waitFor({ timeout: 15_000 });
    assert.equal(readFileSync(file, "utf8"), outside);
    assert.match(await page.locator(".ProseMirror").innerText(), /MINE /);
  } finally {
    await answerClose(app, 0);
    await closeApp(app);
  }
});

test("close hides the same editing session; actual quit still protects unsaved work", async () => {
  const { file } = documentFolder("close");
  const { app, page } = await launch(profile("close"), [file]);
  const editor = await app.browserWindow(page);
  try {
    await typeAtStart(page, "UNSAVED ");
    await answerClose(app, 1);
    await editor.evaluate((window) => window.close());
    assert.equal(await editor.evaluate((window) => window.isVisible()), false);
    // Same page and daemon survive hiding; reopening preserves Undo without recovery/reload.
    const daemonBefore = await page.evaluate(() => window.litzioDesktop!.daemonInfo());
    await app.evaluate(({ app }) => app.emit("second-instance", {}, [], ""));
    await expect.poll(() => editor.evaluate((window) => window.isVisible())).toBe(true);
    assert.deepEqual(await page.evaluate(() => window.litzioDesktop!.daemonInfo()), daemonBefore);
    await page.locator(".ProseMirror").press("Control+z");
    await expect(page.locator(".ProseMirror")).not.toContainText("UNSAVED ");
    await page.locator(".ProseMirror").press("Control+y");
    await expect(page.locator(".ProseMirror")).toContainText("UNSAVED ");
    await app.evaluate(({ app }, window) => new Promise<void>(resolve => {
      window.webContents.once("will-prevent-unload", () => resolve());
      app.quit();
    }), editor);
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
    assert.match(await page.locator(".ProseMirror").innerText(), /UNSAVED /);
    assert.doesNotMatch(readFileSync(file, "utf8"), /UNSAVED /);
  } finally {
    await answerClose(app, 0);
    await closeApp(app);
  }
});

test("a folder argument opens at first launch and from a second launch, keeping open work", async () => {
  const { folder, file } = documentFolder("folder-argument");
  // A folder named like a document still opens as a folder.
  const chosen = path.join(folder, "R&D 자료 100%.md"), child = path.join(chosen, "하위 폴더");
  mkdirSync(child, { recursive: true });
  const userData = profile("folder-argument");
  // The shared reset reloads the page, which could drop the folder it is opening. The document argument wins over old tabs.
  resetProfiles.delete(userData);
  const { app, page } = await launch(userData, [file, `--open-folder=${chosen}\\.`]);
  const editor = await app.browserWindow(page);
  const section = page.locator('[data-testid="folder"]');
  const secondLaunch = (argument: string) => new Promise<void>((resolve, reject) => {
    const second = spawn(exe, [`--user-data-dir=${userData}`, argument], { cwd: chosen, stdio: "ignore", timeout: 30_000,
      env: { ...process.env, LITZIO_DAEMON_DIR: path.join(work, "daemon"), LITZIO_DATA_DIR: path.join(work, "data") } });
    second.once("error", reject);
    second.once("exit", code => code === 0 ? resolve() : reject(new Error(`The second launch exited with ${code}`)));
  });
  try {
    await expect(section).toHaveCount(1);
    await expect(section).toHaveAttribute("data-root", chosen);
    await expect(section.locator(".sidebar-folder-toggle")).toBeFocused();
    assert.equal(await page.getByTestId("current-file").getAttribute("title"), file);
    assert.equal(await app.evaluate(() => process.cwd()), path.dirname(exe), "the app does not hold the chosen folder");
    await typeAtStart(page, "UNSAVED ");
    await editor.evaluate((window) => window.close());
    // A relative folder belongs to the second process's directory.
    await secondLaunch("--open-folder=하위 폴더");
    await expect.poll(() => editor.evaluate((window) => window.isVisible())).toBe(true);
    await expect(section.getByRole("treeitem", { name: "하위 폴더", exact: true })).toBeFocused();
    await expect(section).toHaveCount(1);
    await secondLaunch(`--open-folder=${path.join(folder, "missing")}`);
    await expect(page.getByText("folder does not exist", { exact: true })).toBeVisible();
    await expect(section).toHaveCount(1);
    await expect(page.locator(".ProseMirror")).toContainText("UNSAVED ");
    assert.doesNotMatch(readFileSync(file, "utf8"), /UNSAVED /);
  } finally {
    await answerClose(app, 0);
    await closeApp(app);
  }
});

test("the release channel persists across restarts; an update check never blocks editing", async () => {
  const userData = profile("settings");
  const version = process.env.LITZIO_TEST_VERSION ?? JSON.parse(readFileSync(path.join(desktop, "package.json"), "utf8")).version as string;
  const initialChannel = version.includes("-beta.") ? "beta" : "stable";
  const selectedChannel = initialChannel === "beta" ? "stable" : "beta";
  const { file } = documentFolder("settings");
  let { app, page } = await launch(userData, [file]);
  try {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const dialog = page.getByTestId("settings-dialog");
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "Updates", exact: true }).click();
    assert.equal(await page.getByTestId("app-version").innerText(), version);
    const releaseChannel = page.getByRole("combobox", { name: "Release channel", exact: true });
    await expect(releaseChannel, "first launch uses the installed version's channel").toHaveValue(initialChannel);
    // The choice shows once the Desktop app has saved it.
    await releaseChannel.selectOption(selectedChannel);
    await expect(releaseChannel).toHaveValue(selectedChannel, { timeout: 30_000 });
    // GitHub answers for real; the selected channel may have no release, or the machine may be offline.
    await page.getByRole("button", { name: "Check for updates" }).click();
    await page.waitForFunction(() => ["error", "up-to-date", "downloading", "downloaded", "no-stable-release"].includes(document.querySelector('[data-testid="update-status"]')?.getAttribute("data-phase") ?? ""), null, { timeout: 30_000 });
    console.log(`update check: ${await page.getByTestId("update-status").innerText()}`);
    await page.keyboard.press("Escape");
    await typeAtStart(page, "STILL EDITING ");
    assert.match(await page.locator(".ProseMirror").innerText(), /STILL EDITING /);
  } finally {
    await answerClose(app, 0);
    await closeApp(app);
  }
  assert.deepEqual(JSON.parse(readFileSync(path.join(userData, "preferences.json"), "utf8")), { channel: selectedChannel, backgroundNoticeShown: false });
  ({ app, page } = await launch(userData));
  try {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByTestId("settings-dialog").waitFor();
    await page.getByRole("button", { name: "Updates", exact: true }).click();
    await expect(page.getByRole("combobox", { name: "Release channel", exact: true }), "the user's choice survives a restart instead of reverting to the build's default").toHaveValue(selectedChannel);
  } finally {
    await closeApp(app);
  }
});

test("a damaged update configuration leaves the Editor and Settings usable", {
  skip: Boolean(process.env.LITZIO_DESKTOP_EXE) && "Fault injection is confined to the generated package",
}, async () => {
  // Only mutate this task's generated package, never an LITZIO_DESKTOP_EXE user installation.
  const generated = path.join(desktop, "release", "win-unpacked", `${brand.executableName}.exe`);
  assert.equal(path.resolve(exe), generated, "configuration fault injection requires the generated test package");
  const config = path.join(path.dirname(exe), "resources", "app-update.yml");
  const original = readFileSync(config);
  let app: ElectronApplication | undefined;
  try {
    writeFileSync(config, "provider: [broken");
    const launched = await launch(profile("invalid-updates"));
    app = launched.app;
    const { page } = launched;
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Updates", exact: true }).click();
    assert.equal(await page.getByTestId("app-version").isVisible(), true);
    assert.equal(await page.evaluate(async () => (await window.litzioDesktop!.info()).updatesSupported), false);
    await page.keyboard.press("Escape");
    assert.equal(await page.getByTestId("document-start").isVisible(), true);
  } finally {
    if (app) await closeApp(app);
    writeFileSync(config, original);
  }
});

test("started directly, the app owns one loopback daemon; start time and memory are measured", async () => {
  const userData = profile("direct");
  const log = path.join(userData, "logs", "desktop.log");
  const started = Date.now();
  const child = spawn(exe, ["--lang=en-US", `--user-data-dir=${userData}`], { stdio: "ignore", env: { ...process.env, LITZIO_DAEMON_DIR: path.join(work, "daemon"), LITZIO_DATA_DIR: path.join(work, "data") } });
  try {
    while (!(existsSync(log) && editorShown(readFileSync(log, "utf8"), appVersion))) {
      if (Date.now() - started > 30_000) throw new Error("The window did not show within 30 seconds");
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const shown = Date.now() - started;
    const initial = await processTree(child, exe);
    assert.equal(initial.listening.length, 1);
    assert.equal(initial.listening[0], new URL(origin).host);
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const tree = await processTree(child, exe, initial.identities);
    console.log(`direct start identities: ${JSON.stringify(tree.identities)}`);
    console.log(`direct start: window shown after ${shown} ms; ${tree.processes} processes; ${tree.workingSetMb} MB working set; listening: ${JSON.stringify(tree.listening)}`);
    assert.deepEqual(tree.listening, initial.listening);
  } finally {
    execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  }
});

test("bundled screen survives absent daemon and reconnects explicitly", async () => {
  // The direct-start test intentionally kills its process tree; do not replace its discovery record.
  const daemonDirectory = path.join(work, "offline-daemon");
  const record = path.join(daemonDirectory,appVersion.includes("-") ? "beta" : "stable","instance.json");
  mkdirSync(path.dirname(record),{recursive:true});
  // A damaged record with a live PID blocks automatic recovery until the fixture removes it.
  writeFileSync(record, JSON.stringify({ pid: process.pid }));
  const userData = profile("offline");
  let fake = true;
  let app: ElectronApplication | undefined;
  try {
    app = await electron.launch({executablePath:exe,args:["--lang=en-US",`--user-data-dir=${userData}`],env:{...process.env,LITZIO_DAEMON_DIR:daemonDirectory,LITZIO_DATA_DIR:path.join(work,"data")}});
    const page = await editorPage(app);
    await page.emulateMedia({ reducedMotion: "reduce" });
    page.on("dialog",()=>{});
    await page.waitForURL(DESKTOP_ENTRY);
    assert.equal(page.url(),DESKTOP_ENTRY);
    const recovery = page.getByRole("dialog", { name: "Cannot open or save documents" });
    const retry = recovery.getByRole("button", { name: "Check again", exact: true });
    await retry.waitFor();
    await expect(retry).toBeEnabled();
    await expect(recovery).toContainText("We couldn’t confirm that the previous session ended");
    const diagnosis = "Damaged daemon records may belong to a running process.";
    await recovery.getByText("Details", { exact: true }).click();
    await expect(recovery).toContainText(diagnosis);
    assert.ok(readFileSync(path.join(userData, "logs/desktop.log"), "utf8").includes(diagnosis));
    rmSync(record); fake = false;
    await retry.click();
    await ready(page);
    await expect(recovery).toHaveCount(0);
    await expect(page.getByTestId("daemon-disconnected")).toHaveCount(0);
    assert.equal(page.url(),DESKTOP_ENTRY);
  } finally { if (fake) rmSync(record,{force:true}); if (app) await closeApp(app); }
});

// Reported data traverses real IndexedDB, App, preload and Electron IPC.
// One representative packaged reset is needed: source mocks cannot prove that RunAsNode
// can delete Chromium's profile AFTER the real Electron process releases its handles.
test("complete reset closes the packaged app, deletes isolated owned data and restarts with clean samples and work", async () => {
  const root = path.join(work, "complete-reset"), userData = profile("complete-reset");
  const data = path.join(root, "data"), assistant = path.join(root, "assistant");
  const environment = { LITZIO_DATA_DIR: data, LITZIO_DAEMON_DIR: path.join(root, "daemon"), LITZIO_RESET_DIR: path.join(root, "guard"),
    LITZIO_ASSISTANT_CWD: assistant, LITZIO_ASSISTANT_SETTINGS_FILE: path.join(data, "assistant.json"), LITZIO_PLUGINS_SETTINGS_FILE: path.join(data, "plugins.json"),
    LOCALAPPDATA: path.join(root, "local-app-data") };
  mkdirSync(environment.LOCALAPPDATA, { recursive: true });
  const { app, page } = await launch(userData, [], environment);
  // On Windows Playwright launches through cmd.exe: app.process() is the launcher,
  // not the Electron main whose exit releases Chromium's profile handles.
  // Retain the ChildProcess while the application is live: reset disposes the
  // Playwright application, so process() cannot be queried again during cleanup.
  const launcher = app.process();
  const originalPid = await app.evaluate(() => process.pid);
  const originalStarted = processStart(originalPid);
  const proof: Record<string, unknown> = { stage: "launched", originalPid, launcherPid: launcher.pid };
  let bodyFailure: unknown;
  let restarted: { pid: number; processStartedAt: string } | undefined;
  const workOwners = environment.LITZIO_RESET_DIR;
  // A live Desktop holds its reset lease open without sharing, so its record cannot be read.
  // Identify it as the product reset does: the locked record's filename PID, then its OS identity.
  const currentOwner = () => {
    for (const name of existsSync(workOwners) ? readdirSync(workOwners) : []) {
      const pid = Number(/^actor-(\d+)-desktop-.+\.json$/.exec(name)?.[1]);
      if (!pid) continue;
      try { readFileSync(path.join(workOwners, name)); continue; } // Readable: not (yet) held open by a live writer.
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "EBUSY") continue; }
      const started = processStart(pid);
      if (started && (pid !== originalPid || started !== originalStarted)) return { pid, processStartedAt: started };
    }
    return undefined;
  };
  // Fallback for cleanup only: the relaunched main process of this fixture executable and profile.
  const relaunchedOwner = () => {
    const owner = installationPort(exe).processes().find(owner => owner.executable?.toLowerCase() === exe.toLowerCase() &&
      owner.command.includes(userData) && !owner.command.includes("--type=") && (owner.pid !== originalPid || owner.started !== originalStarted));
    return owner && { pid: owner.pid, processStartedAt: owner.started };
  };
  let resetRequested = false;
  try {
    const startup = await page.evaluate(() => window.litzioDesktop!.startup());
    assert.ok(startup.samples);
    const sample = startup.samples.en, pristineSample = readFileSync(sample, "utf8");
    writeFileSync(sample, pristineSample + "\nUser sample edits\n");
    for (const file of [path.join(userData, "owned-canary"),
      path.join(assistant, ".agents", "skills", "custom", "SKILL.md"),
      path.join(assistant, "conversations.json"), path.join(data, "plugins.json.secrets", "synthetic-secret"),
      path.join(environment.LOCALAPPDATA, `${brand.appName}-updater`, "cached-update")]) {
      mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, "isolated user data");
    }
    const external = path.join(root, "external-document.md"); writeFileSync(external, "external document must remain");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Saving & recovery", exact: true }).click();
    await page.getByRole("button", { name: "Review app reset…", exact: true }).click();
    const confirmation = page.getByRole("dialog", { name: "Reset app?", exact: true });
    await expect(confirmation.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await confirmation.getByRole("checkbox", { name: "Also remove empty settings folders", exact: true }).check();
    await confirmation.getByRole("button", { name: "Delete data and restart", exact: true }).click();
    resetRequested = true;
    await expect.poll(() => processStart(originalPid), { timeout: 30_000 }).not.toBe(originalStarted);
    proof.stage = "parent-closed";
    await expect.poll(() => { restarted = currentOwner(); return !!restarted; }, { timeout: 60_000 }).toBe(true);
    proof.restartedPid = restarted!.pid;
    // The native handle may still belong to the boot window.
    const restartedLog = path.join(userData, "logs", "desktop.log");
    await expect.poll(() => existsSync(restartedLog) && editorShown(readFileSync(restartedLog, "utf8"), appVersion), { timeout: 15_000 }).toBe(true);
    await expect.poll(() => Number(execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `(Get-Process -Id ${restarted!.pid} -ErrorAction Stop).MainWindowHandle.ToInt64()`], { windowsHide: true, encoding: "utf8" }).trim()), { timeout: 15_000 }).not.toBe(0);
    proof.stage = "visible-restart";
    assert.equal(existsSync(path.join(userData, "owned-canary")), false);
    assert.equal(existsSync(path.join(assistant, "conversations.json")), false);
    assert.equal(existsSync(path.join(assistant, ".agents", "skills", "custom")), false);
    assert.equal(existsSync(path.join(data, "plugins.json.secrets")), false);
    assert.equal(existsSync(path.join(environment.LOCALAPPDATA, `${brand.appName}-updater`, "cached-update")), false);
    assert.equal(readFileSync(sample, "utf8"), pristineSample);
    assert.equal(readFileSync(external, "utf8"), "external document must remain");
    // A fresh process, cleared profile and blank document title establish clean restart without remote owner summaries.
    await expect.poll(() => {
      const title=execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `(Get-Process -Id ${restarted!.pid} -ErrorAction Stop).MainWindowTitle`], {windowsHide:true,encoding:"utf8"}).trim();
      return title===brand.name.en || title===brand.name.ko;
    }, {timeout:15_000}).toBe(true);
    proof.dataVerified = true;
  } catch (error) {
    bodyFailure = error; proof.bodyFailure = error instanceof Error ? error.message : String(error); throw error;
  } finally {
    // Every step runs even after an earlier one fails, so a failed assertion cannot leave the
    // fixture app or its launcher running. Forced termination still fails the test.
    const cleanupErrors: unknown[] = [];
    const step = async (run: () => unknown) => { try { await run(); } catch (error) { cleanupErrors.push(error); } };
    await step(async () => { if (processStart(originalPid) === originalStarted) { await answerClose(app, 0); await closeApp(app); } });
    // A startup failure before actor publication must not orphan our relaunch.
    await step(async () => {
      try { restarted ??= currentOwner(); }
      finally {
        // The helper relaunches asynchronously after the original exits. A relaunch left running keeps
        // the inherited test pipes open, so wait for it instead of finishing before it appears.
        if (!restarted && resetRequested) await expect.poll(() => !!(restarted ??= relaunchedOwner()), { timeout: 30_000 }).toBe(true);
      }
    });
    if (restarted && processStart(restarted.pid) === restarted.processStartedAt) await step(async () => {
      // Bare WM_CLOSE now hides to tray. Reuse the installer's explicit exit intent +
      // WM_CLOSE, limited to this fixture's exact executable/PID/creation identity.
      // This also exercises the bundled intent hook in the reset-relaunched process.
      const port = installationPort(exe);
      const owner = port.processes().find(owner => owner.pid === restarted!.pid && owner.started === restarted!.processStartedAt);
      assert.ok(owner, "The reset-relaunched Desktop must be identifiable for explicit exit");
      port.closeWindows([owner]);
      proof.exitRequest = "installation-intent-and-wm-close";
      await expect.poll(() => processStart(restarted!.pid), { timeout: 15_000 }).not.toBe(restarted!.processStartedAt);
    });
    await step(() => expect.poll(() => launcher.exitCode !== null || launcher.signalCode !== null, { timeout: 15_000 }).toBe(true));
    for (const owner of [restarted, { pid: originalPid, processStartedAt: originalStarted }]) await step(() => {
      if (!owner || processStart(owner.pid) !== owner.processStartedAt) return;
      execFileSync("taskkill.exe", ["/PID", String(owner.pid), "/T", "/F"], { windowsHide: true });
      throw new Error(`Forced termination of fixture Desktop PID ${owner.pid}`);
    });
    await step(() => {
      if (launcher.exitCode !== null || launcher.signalCode !== null) return;
      launcher.kill(); throw new Error("Forced termination of the fixture launcher");
    });
    try {
      if (!cleanupErrors.length) proof.cleanup = "confirmed";
      else {
        proof.cleanupFailure = cleanupErrors.map(error => error instanceof Error ? error.message : String(error)).join("; ");
        if (!bodyFailure) throw cleanupErrors[0];
        console.error("Reset cleanup also failed; preserving the original assertion:", ...cleanupErrors);
      }
    } finally {
      writeFileSync(path.join(work, "reset-proof.json"), JSON.stringify(proof, null, 2));
      console.log(`Complete reset proof: ${JSON.stringify(proof)}`);
    }
  }
});

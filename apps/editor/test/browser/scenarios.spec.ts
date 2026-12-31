import { expectSteadyLayout } from "./steady.ts";
import { writeHtmlPreviewFixture } from "../../../../test/helpers/html-preview-fixture.ts";
import { listenForFetch } from "../../../../test/helpers/fetch-server.ts";
import { writeSeriesReader } from "../../../../test/helpers/series-reader.ts";
import {writeCodePluginManifest} from "../../../../test/helpers/code-plugin.ts";




import { executeFolderTrash } from "../../server/file-operations.ts";


import { execFile, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import { promisify } from "node:util";
import { brand } from "../../../../brand.ts";

import { citationReport, parse } from "@litzio/core";
import * as pluginSdk from "@litzio/plugin-sdk";
import { readDocument, writeDocument } from "@litzio/plugin-sdk/node";
import { test as base, expect, chromium, type BrowserContext, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, renameSync, unlinkSync, writeFileSync, rmSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { collectScenarioErrors } from "./console-errors.ts";
import { finishScenarioDiagnostics, savedSourceAssertion } from "./diagnostics.ts";
import { hideFloatingNotifications, prepareBrowserFixtures, REPOSITORY_ROOT, SOURCE_DIRS } from "./fixtures.ts";
import { browserProfilePath } from "./profile-path.ts";
import { NOTIFICATION_SCENARIOS, STABLE_SCENARIOS } from "./scenarios.ts";
import { clickAndWaitForPageClose, closeSettingsDialog, modelMenu, showNotifications, activeDocument, waitForExplorerLayout, openFolderPicker, openDocument, openPath, reloadDocument, waitForActivePath, waitForEditorFocus } from "./navigation.ts";
import { assertTableToolGeometry } from "./table-tool-geometry.ts";
import { withBlockHover } from "./hover.ts";
import { recoveryRecords } from "./recovery-records.ts";
import { inputEventScript } from "./input-event-script.ts";
import { catalogAccessPath } from "./host-environment.ts";
import { verifyBuiltAppearance } from "./desktop-appearance.ts";

const url = process.env.LITZIO_BROWSER_URL ?? process.env.LITZIO_BROWSER_SERVER_URL;
if (!url) throw new Error("Run scenarios through pnpm browser:test to start an owned server.");
const runDirectory = process.env.LITZIO_BROWSER_RUN_DIR;
if (!runDirectory) throw new Error("Run scenarios through pnpm browser:test to allocate the file actions fixture.");
const fileActionsRoot = path.join(runDirectory, "file-actions");
const execFileAsync = promisify(execFile);
const scenarios: string[] = process.env.LITZIO_BROWSER_SCENARIOS ? JSON.parse(process.env.LITZIO_BROWSER_SCENARIOS) : [...STABLE_SCENARIOS];
const screenshots = process.env.LITZIO_BROWSER_SCREENSHOTS === "true";
const channel = process.env.LITZIO_BROWSER_CHANNEL ?? (process.platform === "win32" ? "chrome" : undefined);
if (channel && channel !== "chrome" && channel !== "msedge") throw new Error("Unsupported browser channel");
const profile = browserProfilePath(REPOSITORY_ROOT, channel);

function sourceDigest(): string {
  const hash = createHash("sha256");
  for (const directory of SOURCE_DIRS) {
    for (const name of readdirSync(directory, { recursive: true, encoding: "utf8" }).sort()) {
      const file = path.join(directory, name);
      if (statSync(file).isFile()) hash.update(name).update(readFileSync(file));
    }
  }
  return hash.digest("hex");
}

const test = base.extend<{ childErrorUrls: Map<Page, string> }, { session: BrowserContext; inputEvents: string }>({
  childErrorUrls: async ({}, use) => { await use(new Map()); },
  inputEvents: [async ({}, use) => { await use(await inputEventScript()); }, { scope: "worker" }],
  session: [async ({}, use, workerInfo) => {
    const before = sourceDigest();
    const context = await chromium.launchPersistentContext(profile, {
      ...(channel ? { channel } : {}),
      headless: true,
      reducedMotion: workerInfo.project.use.reducedMotion,
      // Visual review and the linked ribbon's native scrollbar drag need visible scrollbars.
      // Playwright otherwise adds --hide-scrollbars in headless Chromium.
      ...(screenshots || scenarios.includes("linked-document-view") ? { ignoreDefaultArgs: ["--hide-scrollbars"] } : {}),
      locale: "en-US",
      timezoneId: "UTC",
      viewport: { width: 1280, height: 720 },
      // Chromium reuses connections; only Node request calls close them (#658, #1361).
    });
    try {
      // This worker-owned persistent context also creates startup and secondary-tab pages.
      context.setDefaultTimeout(workerInfo.project.use.actionTimeout!);
      context.setDefaultNavigationTimeout(workerInfo.project.use.navigationTimeout!);
      await context.clearCookies();
      const scratchRoots = [path.join(REPOSITORY_ROOT, "tmp"), fileActionsRoot].map(root => root.replaceAll("\\", "/"));
      const withinScratch = (file: string, root: string) => {
        if (file.split("/").includes("..")) return false;
        const relative = path.relative(root, file);
        return !relative || relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
      };
      const writableScratch = (file: string) => scratchRoots.some(root => withinScratch(file, root));
      await context.route(/\/api\/(?:file|file-duplicate|file-save-as|folder-trash)$/, route => {
        if (route.request().method() === "GET") return route.continue();
        const body = route.request().postDataJSON();
        const saveAs = new URL(route.request().url()).pathname === "/api/file-save-as";
        const paths = [body?.root, body?.path, ...(body?.figureDocument ? [body.figureDocument.path] : []),
          ...(body?.destinationFolder !== undefined ? [body.destinationFolder] : [])].map(value => String(value ?? "").replaceAll("\\", "/"));
        const fileRoots = [scratchRoots[1]!, ...["image-assets/fresh", "http-host-a/fixture", "http-host-a/file-actions", "http-host-b/fixture"].map(folder => path.join(REPOSITORY_ROOT, "tmp", folder).replaceAll("\\", "/"))];
        const inScratchRoot = (files: string[]) => fileRoots.some(root => files.every(file => withinScratch(file, root)));
        const destination = [body?.targetRoot ?? body?.root, body?.target].map(value => String(value ?? "").replaceAll("\\", "/"));
        if (!inScratchRoot(paths) || saveAs && !inScratchRoot(destination)) {
          return route.fulfill({ status: 403, json: { error: "Browser tests may mutate scratch files only." } });
        }
        return route.continue();
      });
      await context.route("**/api/document**", route => {
        if (route.request().method() === "GET" || new URL(route.request().url()).pathname === "/api/document-compare") return route.continue();
        const file = String(route.request().postDataJSON()?.path ?? "").replaceAll("\\", "/");
        if (!writableScratch(file)) {
          return route.fulfill({ status: 403, json: { error: "Browser tests may write scratch files only." } });
        }
        return route.continue();
      });
      const initial = await context.newPage();
      await initial.goto(url);
      await initial.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({ state: "attached" });
      await initial.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
      const rejected = await initial.evaluate(async file => {
        const response = await fetch("/api/document", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: file, revision: "invalid-guard-probe" }) });
        return response.status;
      }, path.join(REPOSITORY_ROOT, "apps/editor/document/technical-document.md"));
      expect(rejected).toBe(403);
      const fileRejected = await initial.evaluate(async root => {
        const response = await fetch("/api/file", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ root, path: root + "/forbidden.md" }) });
        return response.status;
      }, path.join(REPOSITORY_ROOT, "tmp"));
      expect(fileRejected, "File mutations inside the repository must never reach the Host").toBe(403);
      await initial.close();
      await use(context);
    } finally {
      try {
        await context.close();
      } finally {
        try {
          expect(sourceDigest(), "Committed source fixtures changed").toBe(before);
        } finally {
          prepareBrowserFixtures(undefined, fileActionsRoot);
        }
      }
    }
  }, { scope: "worker" }],
  page: async ({ session, inputEvents, childErrorUrls }, use, testInfo) => {
    prepareBrowserFixtures(undefined, fileActionsRoot);
    // Keep action history cheap; capture UI state/ARIA/PNG separately on failure.
    await session.tracing.start({ screenshots: false, snapshots: false, sources: true });
    const page = await session.newPage();
    await page.addInitScript({ content: inputEvents });
    if (!NOTIFICATION_SCENARIOS.includes(testInfo.title)) await page.addInitScript(hideFloatingNotifications);
    const stopCollecting = collectScenarioErrors(page, testInfo.title, childErrorUrls);
    try {
      // Establish this origin without mounting App against the previous scenario's paths.
      // Scratch preparation may already have removed those files. The route is consumed once;
      // the real startup below, and all reloads inside the scenario, use the actual Editor.
      await page.route("**/*", route => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }), { times: 1 });
      await page.goto(url);
      // Keep the persistent browser profile, but isolate recovery records, opened folders and the last
      // conversation between fixture Hosts. Reloads within a scenario retain them for persistence checks.
      await page.evaluate(prefix => {
        localStorage.removeItem(prefix + ".assistantConversation.v2");
        localStorage.removeItem("litzio.openFolders.v2");
        localStorage.removeItem("litzio.collapsedFolderSections.v2");
        localStorage.removeItem("litzio.explorerSort");
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith("litzio.signals.")) localStorage.removeItem(key);
        }
        localStorage.removeItem("litzio.openTabs.v2");
        localStorage.removeItem(prefix + ".recentDocuments.v1");
        localStorage.removeItem("litzio.detachedScreenTargets");
        localStorage.removeItem("litzio.uiLanguage");
        localStorage.removeItem("litzio.accentColor");
        localStorage.removeItem("litzio.theme");
        localStorage.removeItem("litzio.pageBackground");
        localStorage.removeItem("litzio.activityLabels");
        localStorage.removeItem("litzio.userMark");

        localStorage.removeItem("litzio.tableWrapDefault");
        localStorage.removeItem("litzio.tableWrapDocuments.v2");
        localStorage.removeItem("litzio.highlightSets.v1");
      }, brand.storagePrefix);
      await page.evaluate(() => new Promise<void>((resolve, reject) => {
        const request = indexedDB.deleteDatabase("litzio-recovery-v3");
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      }));
      await page.reload();
      await page.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({ state: "attached" });
      await page.mouse.move(0, 0);
      await page.evaluate(() => { document.querySelector<HTMLElement>('.document-scroll[data-active="true"]')?.scrollTo(0, 0); document.activeElement instanceof HTMLElement && document.activeElement.blur(); });
      await use(page);
    } finally {
      const classification = stopCollecting();
      try {
        await finishScenarioDiagnostics(session, page, testInfo, classification);
      } finally {
        // Closing the scenario's page removes its routes without waiting on a failed delayed mock.
        await page.close();
      }
      await testInfo.attach("console-errors", { body: JSON.stringify(classification), contentType: "application/json" });
      expect(classification.unexpected, "Unexpected console/page errors").toEqual([]);
      expect(classification.missing, "Missing expected HTTP failures").toEqual([]);
    }
  },
});

for (const name of scenarios) {
  test(name, async ({ page, childErrorUrls }) => {
    // 8s deadline probes and settings health checks. Keep per-action/product limits.
    if (name === "http-plugins") test.setTimeout(180_000);
    if (name === "desktop-updates") await verifyBuiltAppearance(page);
    const source = readFileSync(path.join(REPOSITORY_ROOT, "apps/editor/test", `${name}.browser.js`), "utf8");
    const scenario = runInNewContext(`(${source})`, { expectSteadyLayout }) as (page: Page, options: { expectChildErrors(child: Page, url: string): void; htmlPreviewFixture: { folder: string; change(next?: string): void } | undefined; fullLayout: boolean; brand: typeof brand; assistantFixture: { document: string }; assertSavedSource: ReturnType<typeof savedSourceAssertion>; screenshots: boolean; enableFolderTrash(): Promise<void>; changeFolderContents(): void; folderAliasRoot: string; pluginFixture: { sdkVersion: string; githubOrigin?: string; catalog: { directory: string; source: string; editScreen(): void }; fileActions: { folder: string; plugins: { id: string; name: string; directory: string }[]; outsideRoot: string }; document: string; directory: string; folder: string; otherFolder: string; otherJobInput: string; measurementPath: string; installMeasurementScreen(code: string): any; updateMeasurementView(range: number): any; measurementRevision(file: string, source?: string): string; editSource(): void; cli(args: string[]): any; corruptSecret(): void; changeInstalledCopy(): void; }; clickAndWaitForPageClose: typeof clickAndWaitForPageClose; closeSettingsDialog: typeof closeSettingsDialog; modelMenu: typeof modelMenu; showNotifications: typeof showNotifications; fileActionsRoot: string; expect: typeof expect; recoveryRecords: typeof recoveryRecords; waitForExplorerLayout: typeof waitForExplorerLayout; openFolderPicker: typeof openFolderPicker; openDocument: typeof openDocument; openPath: typeof openPath; waitForActivePath: typeof waitForActivePath; reloadDocument: typeof reloadDocument; waitForEditorFocus: typeof waitForEditorFocus; activeDocument: typeof activeDocument; assertTableToolGeometry: typeof assertTableToolGeometry; withBlockHover: typeof withBlockHover; removeTabFixture: (source?: string) => void; folderFixture: { change(mode: string): void }; viewChange(file: string, edit: (sdk: any, document: any) => any): { revision: string; change: unknown; write(): string }; textFixture: { replaceNative(source: string): void }; bibliographyFixture: unknown; httpHostFixture: { moveDocument(away: boolean): void } }) => Promise<unknown>;
    const bibliographyPath = path.join(REPOSITORY_ROOT, "tmp", name === "http-host" ? "http-host-a" : "bibliography", "refs.bib");
    const initialBibliography = ["bibliography", "http-host"].includes(name) ? readFileSync(bibliographyPath, "utf8") : "";
    const bibliographyFixture = {
      read: () => readFileSync(bibliographyPath, "utf8"),
      hash: () => createHash("sha256").update(readFileSync(bibliographyPath)).digest("hex"),
      change: (mode: "updated" | "invalid" | "restore") => writeFileSync(bibliographyPath,
        mode === "updated" ? initialBibliography.replace("Control Study", "Updated Study") : mode === "invalid" ? "@article{broken" : initialBibliography),
      report: (markdown: string, text: string) => citationReport(parse(markdown), [{ source: "../refs.bib", status: "ok", text }]),
    };
    const pluginDirectory = path.join(REPOSITORY_ROOT, "tmp", name === "timeseries-readers" ? "recordings" : name === "timeseries-presets" ? "samples" : "http-host-a", "plugin-artifact");
    const catalogRoot = process.env.LITZIO_BROWSER_CATALOG_DIR ?? path.join(runDirectory, "plugin-catalog");
    const catalogAccess = catalogAccessPath(catalogRoot, process.env.LITZIO_BROWSER_CATALOG_UNC === "1");
    const catalogPlugin = path.join(catalogRoot, "author");
    const catalogSource = path.join(catalogRoot, "source");
    const catalogEmpty = path.join(catalogRoot, "empty");
    const catalogNew = path.join(catalogRoot, "new");
    const activationGate = path.join(catalogRoot, "activate");
    const settingsRestartGate = path.join(runDirectory, "vite-plugin-settings-restart");
    const otherCatalogPlugins = [
      { id: "fixture.catalog-notes", name: "Notes export", description: "Save a shareable copy of your review notes." },
      { id: "fixture.catalog-layout", name: "Layout preview", description: "Preview document styles on supported PCs." },
      { id: "fixture.catalog-checklist", name: "Document checklist", description: "Collect open questions, review criteria, and decisions for the next reviewer in one place." },
    ];
    const writeCatalogScreen = (label: string) => writeFileSync(path.join(catalogPlugin, "screen.jsx"),
      `export default function Screen(){return <p>${label}</p>;}`);
    const pluginFolder = path.join(REPOSITORY_ROOT, "tmp", "http-host-a", "fixture");
    const otherPluginFolder = path.join(REPOSITORY_ROOT, "tmp", "http-host-b", "fixture");
    const otherJobInput = path.join(REPOSITORY_ROOT, "tmp", "other-root-request.json");
    const fileActionFolder = path.join(REPOSITORY_ROOT, "tmp", "http-host-a", "file-actions");
    // An existing file outside the HTTP Host's --root folders.
    const fileActionOutsideRoot = path.join(REPOSITORY_ROOT, "package.json");
    const fileActionPlugins = [
      { id: "fixture.convert", name: "Document tools", label: "Convert document", icon: "NoSuchIcon", extensions: [".docx", ".eml", ".pdf", ".md", ".excalidraw.svg"] },
      { id: "fixture.mail", name: "Mail tools", label: "Inspect message", icon: "MailOpen", extensions: [".eml", ".svg"] },
    ].map(plugin => ({ ...plugin, directory: path.join(REPOSITORY_ROOT, "tmp", "http-host-a", plugin.id) }));
    if (name === "workflows") {
      mkdirSync(pluginDirectory, { recursive: true });
      mkdirSync(pluginFolder, { recursive: true });
      writeFileSync(path.join(pluginFolder, "sample.wav"), "Synthetic recording.");
      const workflowOutput = path.join(pluginFolder, "meeting-notes.md");
      writeFileSync(workflowOutput, "# Meeting notes\n\nSynthetic workflow output.\n");
      writeCodePluginManifest(pluginDirectory, {
        id: "fixture.workflow", name: "Workflow fixture", entry: "host.mjs", screen: "screen.jsx",
        operations: [{ id: "draft", title: "Draft notes", workflow: true,
          inputSchema: { type: "object", properties: { draftPath: { type: "string", description: "Draft location" } } }, outputSchema: { type: "object" } },
        { id: "prepare", title: "Prepare recording", description: "Normalize the meeting input.", effect: "read", scope: "host", workflow: true,
          inputSchema: { type: "object", required: ["name"], properties: { name: { type: "string", title: "Recording name" }, file: { type: "string", description: "Recording file" } }, additionalProperties: false },
          outputSchema: { type: "object", required: ["name"], properties: { name: { type: "string" }, report: { type: "string" } } } }],
      });
      writeFileSync(path.join(pluginDirectory, "host.mjs"), `export function activate() {
        return { operations: { draft: () => ({}), prepare({name}) {
          if (name === "Unavailable recording") throw new Error("The recording could not be read.");
          return name === "Monday" ? { name, report: ${JSON.stringify(workflowOutput)} } : { name };
        } }, status: () => ({ available: true, message: "Ready" }), dispose() {} };
      }`);
    }
    if (name === "timeseries-readers") {
      mkdirSync(pluginDirectory, { recursive: true });
      mkdirSync(pluginDirectory + "-second", { recursive: true });
      writeSeriesReader(pluginDirectory, "fixture.stream");
      writeSeriesReader(pluginDirectory + "-second", "fixture.scope", true);
    }
    if (name === "timeseries-presets") {
      mkdirSync(pluginDirectory, { recursive: true });
      writeCodePluginManifest(pluginDirectory, {
        id: "fixture.signals", name: "Signals", entry: "host.mjs", screen: "screen.jsx",
        timeseriesPresets: [
          { id: "voltage", label: "Voltage trace", file: "voltage.json" },
          { id: "timing", label: "Timing trace", file: "timing.json" },
        ],
      });
      writeFileSync(path.join(pluginDirectory, "host.mjs"), 'export function activate(){return {operations:{},status:()=>({available:true,message:"Ready"}),dispose(){}}}');
      writeFileSync(path.join(pluginDirectory, "voltage.json"), JSON.stringify({ graphs: [{ signals: ["Voltage"] }], colors: { Voltage: "red" } }));
      writeFileSync(path.join(pluginDirectory, "timing.json"), JSON.stringify({ graphs: [{ signals: ["Seconds"] }] }));
    }
    if (name === "plugin-multi-screens") {
      mkdirSync(pluginDirectory, { recursive: true });
      mkdirSync(pluginFolder, { recursive: true });
      writeFileSync(path.join(pluginFolder, "pfc.sim.circuit"), "PFC circuit");
      writeFileSync(path.join(pluginFolder, "llc.circuit"), "LLC circuit");
      writeFileSync(path.join(pluginFolder, "sample.trace"), "Synthetic waveform result");
      writeFileSync(path.join(pluginDirectory, "host.mjs"), 'export function activate(){return {operations:{},status:()=>({available:true,message:"Ready"}),dispose(){}}}');
      writeCodePluginManifest(pluginDirectory, {
        id: "fixture.circuit", name: "회로", icon: "LayoutDashboard", entry: "host.mjs", screen: "screen.jsx",
        screens: [{ id: "waveform", title: "파형", icon: "ChartColumn", entry: "waveform.jsx" }],
        fileActions: [
          { id: "open", label: "Open circuit", extensions: [".circuit"], openByDefault: true },
          { id: "open-trace", label: "Open trace", extensions: [".trace"], screenId: "waveform", openByDefault: true },
          { id: "open-waveform", label: "파형으로 열기", extensions: [".sim.circuit"], screenId: "waveform" },
        ],
      });
      writeFileSync(path.join(pluginDirectory, "screen.jsx"), `export default function Screen({ React, ui, storage, openScreen, channel, fileOpen, currentFileRevision }) {
        const instance = React.useId();
        const [runs, setRuns] = React.useState(0);
        const [accepted, setAccepted] = React.useState();
        const key = fileOpen ? fileOpen.path.replaceAll(String.fromCharCode(92), "/").split("/").at(-1) : "voltage";
        const calculate = async () => {
          await storage.set(key, (runs + 1) * 5);
          channel.post({ type: "updated" });
          setRuns(runs + 1);
        };
        return <ui.ScreenLayout status={<ui.Status tone={runs ? "ok" : "neutral"} variant="plain" label={runs ? "실행 " + runs + "회 완료" : "실행 대기 중"} />}
          actions={<>
            <ui.Button onClick={() => openScreen("waveform", { beside: true, file: fileOpen?.path })}>파형 열기</ui.Button>
            <ui.Button onClick={() => setAccepted(openScreen("waveform", { beside: true, file: fileOpen?.path, ifAbsent: true }))}>파형이 없으면 열기</ui.Button>
            <ui.Button onClick={() => setAccepted(openScreen("waveform", { file: fileOpen?.path, preserveFocus: true }))}>회로에 초점을 두고 파형 열기</ui.Button>
          </>}>
          <ui.Section title="R1 · 1 kΩ">
            <ui.Button variant="default" onClick={calculate}>시뮬레이션 실행</ui.Button>
            <output data-testid="conditional-open-result">{String(accepted)}</output>
          </ui.Section>
          {fileOpen && <span hidden data-testid="circuit-file" data-entry-path={fileOpen.path}
            data-request={fileOpen.request} data-revision-path={currentFileRevision?.path} data-instance={instance} />}
        </ui.ScreenLayout>;
      }`);
      writeFileSync(path.join(pluginDirectory, "waveform.jsx"), `export default function Screen({ React, ui, storage, channel, openScreen, openDocument, fileOpen, currentFileRevision }) {
        const instance = React.useId();
        const [voltage, setVoltage] = React.useState();
        const fileName = fileOpen?.path.replaceAll(String.fromCharCode(92), "/").split("/").at(-1);
        const key = fileName ?? "voltage";
        React.useEffect(() => {
          const read = () => storage.get(key).then(setVoltage).catch(error => {
            // Closing the tab can cancel this screen's pending read.
            if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
          });
          const stop = channel.subscribe(message => { if (message.type === "updated") void read(); });
          void read();
          return stop;
        }, [storage, channel, key]);
        return <ui.ScreenLayout actions={<>
          <ui.Button onClick={() => openScreen("main", { beside: true, file: fileOpen?.path })}>회로 열기</ui.Button>
          <ui.Button onClick={() => openScreen("main", { beside: true, file: fileOpen?.path, ifAbsent: true })}>회로가 없으면 열기</ui.Button>
          <ui.Button onClick={() => openDocument({ path: ${JSON.stringify(path.join(pluginFolder, "a.md"))} })}>시험 문서 열기</ui.Button>
        </>}>
          <ui.Section title="출력 전압">
            <ui.Input aria-label="Filter waveforms" autoFocus />
            <output>{voltage === undefined ? "측정값 없음" : voltage + " V"}</output>
          </ui.Section>
          {fileOpen && <output data-testid="waveform-file" data-action={fileOpen.actionId} data-request={fileOpen.request}
            data-entry-path={fileOpen.path} data-revision-path={currentFileRevision?.path} data-instance={instance}>
            {fileName}
          </output>}
        </ui.ScreenLayout>;
      }`);
    }
    if (name === "plugin-file-actions" || name === "assistant-result") {
      const plugins = name === "assistant-result" ? fileActionPlugins.slice(0, 1) : fileActionPlugins;
      for (const { id, name, label, icon, extensions, directory } of plugins) {
        mkdirSync(directory, { recursive: true });
        writeFileSync(path.join(directory, "host.mjs"), 'export function activate(){return {operations:{},status:()=>({available:true,message:"Ready"}),dispose(){}}}');
        writeFileSync(path.join(directory, "screen.jsx"), `export default function Screen({ React, ui, fileOpen, setCurrentFile }) {
          const [count, setCount] = React.useState(0);
          const [refusal, setRefusal] = React.useState("");
          const choose = file => { try { setCurrentFile(file); setRefusal(""); } catch (error) { setRefusal(error.message); } };
          return <><ui.Button onClick={() => setCount(value => value + 1)}>Count: {count}</ui.Button>
            <ui.Button onClick={() => choose(${JSON.stringify(path.join(fileActionFolder, "Preview.pdf").replaceAll("\\", "/"))})}>Work on preview</ui.Button>
            <ui.Button onClick={() => choose("Preview.pdf")}>Work on relative path</ui.Button>
            <ui.Button onClick={() => choose(${JSON.stringify(fileActionOutsideRoot)})}>Work outside the Host root</ui.Button>
            <p data-testid="current-file-refusal">{refusal}</p>
            <output title={fileOpen?.path} data-request={fileOpen?.request} data-action={fileOpen?.actionId}>{fileOpen?.path?.split(/[/\\\\]/).at(-1) ?? "No file"}</output></>;
        }`);
        const mailScreen = id === "fixture.mail" ? { id: "message", title: "Message viewer", entry: "screen.jsx" } : undefined;
        writeCodePluginManifest(directory, { id, name, icon, entry: "host.mjs", screen: "screen.jsx",
          ...(mailScreen && { screens: [mailScreen] }),
          fileActions: [{ id: "open", label, icon, extensions, openByDefault: true, screenId: mailScreen?.id }] });
      }
    }
    if (name === "vite-plugins") {
      mkdirSync(pluginDirectory, { recursive: true });
      mkdirSync(path.join(pluginFolder, "circuits", "examples"), { recursive: true });
      writeFileSync(path.join(pluginFolder, "circuits", "circuit.litzsim"), "existing circuit");
      writeFileSync(path.join(pluginFolder, "circuits", "examples", "notes.md"), "# Circuit notes\n");
      writeFileSync(path.join(pluginDirectory, "screen.jsx"), `export default function Screen({React, ui, pickPath}) {
        const [count, setCount] = React.useState(0);
        const [picked, setPicked] = React.useState("");
        const choose = async (retry = false) => {
          setPicked("");
          const options = {kind:"newFile", extension:".litzsim", defaultName:"circuit", title:"New circuit"};
          try {
            let value = await pickPath(options);
            if (retry && value) {
              const separator = Math.max(value.path.lastIndexOf("/"), value.path.lastIndexOf("\\\\"));
              value = await pickPath({...options, initialPath:value.path.slice(0, separator + 1).replace(/[/\\\\]$/, ""), defaultName:value.path.slice(separator + 1)});
            }
            setPicked(JSON.stringify(value));
          } catch (error) { setPicked(error.message); }
        };
        return <><ui.Button onClick={() => setCount(previous => previous + 1)}>Count: {count}</ui.Button>
          <ui.Button onClick={() => choose()}>New circuit…</ui.Button>
          <ui.Button onClick={() => choose(true)}>Choose circuit twice</ui.Button><output>{picked}</output></>;
      }`);
      writeCodePluginManifest(pluginDirectory,{id: "fixture.vite",name: "Vite fixture",repository: "https://github.com/acme/tools",version: "0.1.0",entry: "host.mjs",description: "Connection settings fixture",settingsSchema: { type: "object", properties: { serverUrl: { type: "string", title: "Service URL", minLength: 1, description: "HTTP(S) service URL" }, limit: { type: "integer", title: "Limit" }, failure: { type: "boolean", title: "Simulate failure", description: "Simulates service availability" } }, additionalProperties: false },secrets: [{ id: "api-key", title: "Access token", scope: "connection", required: false }],operations: [
        { id: "connection", version: 1, effect: "read", scope: "host", inputSchema: { type: "object", additionalProperties: false }, outputSchema: { type: "object" } },
        { id: "badge", version: 1, effect: "read", scope: "host", inputSchema: { type: "object", properties: { count: { type: "integer" } } }, outputSchema: { type: "object" } },
      ],healthCheck: "connection",screen:"screen.jsx"});
      writeFileSync(path.join(pluginDirectory, "host.mjs"), `import { SDK_VERSION } from '@litzio/plugin-sdk';
import { existsSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
export async function activate(context){
  while (existsSync(${JSON.stringify(settingsRestartGate)})) await setTimeout(20);
  return {operations:{
    badge: async ({count}) => { await context.setBadge(count === undefined ? null : {count}); return {}; },
    connection:()=>({ok:context.settings.failure !== true,message:context.settings.failure !== true ? "Fixture connected" : "연결하지 못했습니다. 저장된 서버 주소와 자격 증명을 확인한 뒤 다시 시도하세요."})},status:()=>({available:true,message:SDK_VERSION}),dispose(){}};
}`);
    }
    if (name === "http-plugins") {
      mkdirSync(pluginDirectory, { recursive: true });
      mkdirSync(catalogPlugin, { recursive: true });
      mkdirSync(catalogSource, { recursive: true });
      mkdirSync(catalogEmpty, { recursive: true });
      mkdirSync(catalogNew, { recursive: true });
      mkdirSync(path.join(catalogRoot, "official"), { recursive: true });
      writeFileSync(path.join(catalogEmpty, "plugins.json"), '{"formatVersion":1,"plugins":[]}');
      writeCodePluginManifest(catalogPlugin, { id: "fixture.catalog-screen", name: "Catalog screen fixture", version: "1.0.0", entry: "host.mjs",
        description: "Review the document and its source side by side.", screen: "screen.jsx" });
      const simpleHost = "return {operations:{},status:()=>({available:true,message:'Ready'}),dispose(){}}";
      writeFileSync(path.join(catalogPlugin, "host.mjs"), "import { existsSync } from 'node:fs'; import { setTimeout } from 'node:timers/promises';\nexport async function activate(){" +
        "const deadline=Date.now()+90000; while(!existsSync(" + JSON.stringify(activationGate) + ")){if(Date.now()>deadline)throw new Error('Activation gate expired'); await setTimeout(50);}" + simpleHost + "}");
      for (const plugin of screenshots ? otherCatalogPlugins : otherCatalogPlugins.slice(0, 2)) {
        const directory = path.join(catalogRoot, plugin.id);
        mkdirSync(directory, { recursive: true });
        writeCodePluginManifest(directory, { ...plugin, entry: "host.mjs", version: "1.0.0", screen: "screen.jsx" });
        writeFileSync(path.join(directory, "host.mjs"), "export function activate(){" + simpleHost + "}");
      }
      writeCatalogScreen("Catalog screen first");
      writeFileSync(otherJobInput, JSON.stringify({ label: "CLI connection" }));
      writeCodePluginManifest(pluginDirectory,{id: "fixture.drive",name: "Drive fixture",version: "1.2.3",entry: "host.mjs",description: "Isolated folder fixture",operations: [{ id: "snapshot", outputSchema: { type: "string" } }],settingsSchema: { type: "object", properties: { label: { type: "string", title: "Connection label" } }, additionalProperties: false },secrets: [{ id: "pat", title: "Access token", scope: "connection", required: false }],screen:"screen.jsx"});
      writeFileSync(path.join(pluginDirectory, "host.mjs"), `import { existsSync, writeFileSync } from 'node:fs';
      import { join } from 'node:path';
      export function activate(c){
        const marker = join(c.dataDirectory, "notice-sent");
        const timer = existsSync(marker) ? undefined : setTimeout(async () => {
          try {
            await c.notify({id:"report-ready",message:"새 보고서가 준비되었습니다.",severity:"info"});
            writeFileSync(marker, "");
          } catch {}
        }, 100);
        return {operations:{
        snapshot:()=>"Original value",
        warnFixture:async()=>{await c.notify({id:"check-report",message:"보고서의 검토 항목을 확인하세요.",severity:"warning"});return null;},
        clearFixtureNotices:async()=>{await c.clearNotification("report-ready");await c.clearNotification("check-report");return null;},
        prepareStorage:async()=>{await c.storage.set("draft","Handler draft");return null;},
        readStorage:async()=>(await c.storage.get("view")) ?? null,
      },dispose(){clearTimeout(timer);},status:()=>({available:true,message:c.secrets.pat ? "Secret applied" : c.settings.label ?? "Fixture ready"})}}`);
    }
    const writeDriveScreen = (label: string) => writeFileSync(path.join(pluginDirectory, "screen.jsx"), `export default function Screen({React,ui,invoke,storage,notificationOpen}) {
      const [result,setResult] = React.useState("Ready");
      const [notifications,setNotifications] = React.useState([]);
      const [cleared,setCleared] = React.useState(false);
      const refusal = React.useRef(0), run = React.useRef(0);
      const rejectEdit = () => {
        const sequence = ++refusal.current;
        setNotifications(items => [...items.filter(item => !item.id.startsWith("reject:wire:")),
          {id:"reject:wire:" + sequence, message:"Wire edit rejected (" + sequence + ")", severity:"error"}]);
      };
      const startRun = () => {
        const id = ++run.current;
        setNotifications(items => [...items, {id:"start:" + id, message:"Run " + id + " uses default settings", severity:"warning"}]);
        setResult("Run " + id + " started");
      };
      const failRun = () => {
        const id = run.current;
        setNotifications(items => items.some(item => item.id === "fail:" + id) ? items :
          [...items, {id:"fail:" + id, message:"Run " + id + " failed", severity:"error"}]);
      };
      const sendMalformed = () => setNotifications(items => [...items,
        {id:"bad:object", message:{text:"Object message"}, severity:"error"}, {id:"", message:"Empty id", severity:"error"},
        {id:"bad:severity", message:"Unknown severity", severity:"success"}, {id:"ok:mixed", message:"Valid among malformed", severity:"warning"},
        {id:"ok:info", message:"Screen information", severity:"info"}]);
      const saveOnClose = React.useRef(false);
      React.useEffect(() => () => {
        if (saveOnClose.current) {
          void storage.set("view","Saved on close").catch(()=>{});
          void storage.delete("draft").catch(()=>{});
        }
      }, [storage]);
      const prepare = async () => {
        await invoke("prepareStorage");
        setResult(await storage.get("draft"));
        saveOnClose.current = true;
      };
      return <><p>{${JSON.stringify(label)}}</p>
        <ui.Notifications items={notifications} />
        {notificationOpen && !cleared && <div>
          <p>Notification: {notificationOpen.id}</p>
          <ui.Button onClick={()=>invoke("warnFixture").catch(error=>setResult(error.message))}>Send fixture warning</ui.Button>
          <ui.Button onClick={()=>invoke("clearFixtureNotices").then(()=>setCleared(true)).catch(error=>setResult(error.message))}>Clear fixture notifications</ui.Button>
        </div>}
        <ui.Button onClick={rejectEdit}>Reject edit</ui.Button>
        <ui.Button onClick={startRun}>Start run</ui.Button>
        <ui.Button onClick={failRun}>Fail run</ui.Button>
        <ui.Button onClick={sendMalformed}>Send malformed</ui.Button>
        <ui.Button onClick={()=>invoke("snapshot",{}).then(setResult).catch(error=>setResult(error.message))}>Read installed value</ui.Button>
        <ui.Button onClick={()=>prepare().catch(error=>setResult(error.message))}>Prepare storage</ui.Button>
        <ui.Button onClick={()=>invoke("readStorage").then(setResult).catch(error=>setResult(error.message))}>Read saved view</ui.Button>
        <output>{result}</output></>;
    }`);
    if (name === "http-plugins") writeDriveScreen("Runtime fixture");
    if (name === "plugin-settings-tabs" && !screenshots) {
      mkdirSync(catalogPlugin, { recursive: true });
      mkdirSync(catalogSource, { recursive: true });
      writeFileSync(path.join(catalogPlugin, "litzio-plugin.json"), JSON.stringify({
        id: "fixture.official", name: "Official fixture", icon: "Wrench", version: "1.0.0", entry: "host.mjs", operations: [{ id: "read" }],
      }));
      writeFileSync(path.join(catalogPlugin, "host.mjs"), "export function activate() { return {operations:{read:()=>({})},status:()=>({available:true,message:'Ready'}),dispose(){}}; }");
    }
    const cliArgs = (args: string[]) => {
      const command = [path.join(REPOSITORY_ROOT, "packages/cli/dist/cli.mjs"), ...args];
      if (args[0] === "inspect") return [...command, "--format", "json"];
      command.push("--host", url);
      if (args[0] !== "open") command.push("--json");
      return command;
    };
    const cli = (args: string[]) => JSON.parse(execFileSync(process.execPath, cliArgs(args), { encoding: "utf8", windowsHide: true }));
    const pluginFixture = { sdkVersion: pluginSdk.SDK_VERSION, document: path.join(pluginFolder, "a.md"), directory: pluginDirectory, folder: pluginFolder, otherFolder: otherPluginFolder, otherJobInput,
      measurementPath: path.join(pluginFolder, "measurements.CSV"),
      registerWorkflow: process.env.LITZIO_BROWSER_HOST === "http" ? (definition: unknown) => {
        const file = path.join(runDirectory, "workflow.json");
        writeFileSync(file, JSON.stringify(definition));
        return cli(["workflows", "register", file]);
      } : undefined,
      installMeasurementScreen(code: string) {
        mkdirSync(pluginDirectory, { recursive: true });
        writeFileSync(path.join(pluginDirectory, "screen.jsx"), code);
        writeCodePluginManifest(pluginDirectory, {
          id: "fixture.code", name: "Measurements", icon: "ChartColumn", entry: "host.mjs", screen: "screen.jsx",
          fileActions: [{ id: "review", label: "Review measurement", extensions: [".csv"], openByDefault: true }],
          operations: [{ id: "update-view", effect: "write", inputSchema: { type: "object", required: ["range"], properties: { range: { type: "number" } } } }],
        });
        writeFileSync(path.join(pluginDirectory, "host.mjs"), `export function activate(context) {
          return { operations: { async "update-view"({range}) {
            await context.storage.set("view-range", range);
            await context.postScreenSignal?.({ type: "view-changed" });
            return range;
          } }, status: () => ({ available: true, message: "Ready" }), dispose() {} };
        }`);
        return cli(["plugins", "install", pluginDirectory]);
      },
      updateMeasurementView(range: number) {
        const input = path.join(runDirectory, "measurement-view.json");
        writeFileSync(input, JSON.stringify({ range }));
        return cli(["operation", "invoke", "fixture.code.update-view", "--input", input]);
      },
      measurementRevision(file: string, source?: string) {
        if (file !== path.join(pluginFolder, "measurements.CSV") && file !== path.join(pluginFolder, "unsaved-review", "review.csv")) {
          throw new Error("Unexpected measurement fixture path");
        }
        if (source !== undefined) writeFileSync(file, source);
        return createHash("sha256").update(readFileSync(file)).digest("hex");
      },
      holdSettingsRestart() {
        writeFileSync(settingsRestartGate, "");
        return () => rmSync(settingsRestartGate, { force: true });
      },
      catalog: {
        official: path.join(catalogAccess, "official"),
        directory: path.join(catalogAccess, "author"), source: path.join(catalogAccess, "source"), empty: path.join(catalogAccess, "empty"), newSource: path.join(catalogAccess, "new"),
        async web() {
          const catalog = JSON.parse(readFileSync(path.join(catalogSource, "plugins.json"), "utf8"));
          const bundles = new Map<string, Buffer>(catalog.plugins.map(({ file }: { file: string }) =>
            ["/" + file, readFileSync(path.join(catalogSource, file))]));
          let finishDownload: (() => void) | undefined;
          const server = createServer((request, response: ServerResponse) => {
            if (request.url === "/plugins.json") {
              response.end(JSON.stringify({ ...catalog, name: "Team web source" }));
              return;
            }
            const bytes = bundles.get(request.url ?? "");
            if (!bytes) { response.writeHead(404).end(); return; }
            response.writeHead(200, { "Content-Length": bytes.length });
            if (!screenshots) { response.end(bytes); return; }
            const middle = Math.floor(bytes.length / 2);
            response.write(bytes.subarray(0, middle));
            finishDownload = () => { response.end(bytes.subarray(middle)); };
          });
          await listenForFetch(server);
          const address = server.address();
          if (!address || typeof address === "string") throw new Error("Expected a loopback web source port");
          const origin = "http://127.0.0.1:" + address.port;
          return {
            address: origin,
            async addThroughCli() {
              // The request must leave the worker free to serve the catalog.
              const { stdout } = await execFileAsync(process.execPath, cliArgs(["plugins", "sources", "add", origin + "/"]),
                { encoding: "utf8", windowsHide: true });
              return JSON.parse(stdout);
            },
            finishDownload() { finishDownload?.(); },
            async close() {
              const closed = once(server, "close");
              server.close();
              server.closeAllConnections();
              await closed;
            },
          };
        },
        editScreen: (label = "Catalog screen second") => writeCatalogScreen(label),
        releaseActivation: () => writeFileSync(activationGate, ""),
        moveBundle(file: string, away: boolean) {
          if (!/^fixture\.catalog-screen--[a-f0-9]{64}\.litzio-plugin\.tgz$/.test(file)) throw new Error("Expected this fixture's catalog bundle");
          const target = path.join(catalogSource, file);
          renameSync(away ? target : target + ".hidden", away ? target + ".hidden" : target);
        },
        other: otherCatalogPlugins.map(plugin => ({ ...plugin, directory: path.join(catalogAccess, plugin.id) })),
      },
      // An outside edit of a content-editing fixture (#1976), as another program would write it.
      fileActions: { folder: fileActionFolder, plugins: fileActionPlugins, outsideRoot: fileActionOutsideRoot },
      writeContentEditDocument(name: string, source: string) {
        if (name.includes("/") || name.includes("\\")) throw new Error("Content edit fixture names are file names");
        writeFileSync(path.join(REPOSITORY_ROOT, "tmp", "http-host-a", "content-edit", name), source);
      }, editScreenForReload() {
        if (name === "plugin-multi-screens") {
          const waveform = path.join(pluginDirectory, "waveform.jsx");
          writeFileSync(waveform, readFileSync(waveform, "utf8").replace("출력 전압", "출력 전압 (다시 읽음)"));
        } else writeDriveScreen("Reloaded runtime fixture");
      }, changeSeriesLog() {
        appendFileSync(path.join(REPOSITORY_ROOT, "tmp", "recordings", "Samples.csv"), "2,2\n");
      }, editSource() {
      const file = path.join(pluginDirectory, "host.mjs");
      writeFileSync(file, readFileSync(file, "utf8").replace("Original value", "Updated value"));
      writeDriveScreen("Updated runtime fixture");
    }, changeInstalledCopy() {
      if (!process.env.LITZIO_BROWSER_DAEMON_DIR) throw new Error("Installed copy changes require a runner-owned isolated Host");
      const settings = process.env.LITZIO_PLUGINS_SETTINGS_FILE!;
      const record = JSON.parse(readFileSync(settings, "utf8"))["fixture.drive"];
      writeFileSync(path.join(settings + ".artifacts", record.installationId, "changed.txt"), "Fixture changed");
    }, corruptSecret() {
      const owned = process.env.LITZIO_BROWSER_DAEMON_DIR;
      if (!owned) throw new Error("Secret corruption requires a runner-owned isolated Host");
      const hash = (value: string) => createHash("sha256").update(value).digest("hex");
      writeFileSync(path.join(process.env.LITZIO_PLUGINS_SETTINGS_FILE! + ".secrets", hash("fixture.drive"), hash("pat")), "invalid DPAPI ciphertext");
    }, cli };
    let result;
    const folderAliasRoot = path.join(fileActionsRoot, "trash-alias");
    const enableFolderTrash = async () => {
      const screenReview = name === "plugin-screen-lifecycle";
      const root = screenReview ? pluginFolder : fileActionsRoot;
      const folder = screenReview ? "unsaved-review" : "trash-target";
      const target = path.join(root, folder);
      const recoveryTarget = path.join(root, "trash-recovery");
      if (!screenReview) {
        symlinkSync(target, folderAliasRoot, process.platform === "win32" ? "junction" : "dir");
        mkdirSync(recoveryTarget);
        const files = name === "recovery-reload" ? ["lost-save.md", "lost-folder.md"] : ["restored.md", "returned.md"];
        for (const file of files) copyFileSync(path.join(target, "inside.md"), path.join(recoveryTarget, file));
      }
      await page.route("**/api/host-capabilities", async route => {
        const response = await route.fetch({ headers: { Connection: "close" } });
        await route.fulfill({ response, json: { ...await response.json(), fileDeletion: "trash" } });
      });
      await page.route("**/api/folder-trash", async route => {
        const input = route.request().postDataJSON();
        // This test adapter owns only the designated fixture; never invokes OS trash.
        if (input.root !== root || (input.path !== target && (screenReview || input.path !== recoveryTarget))) throw new Error("Folder trash fixture scope violation");
        const result = await executeFolderTrash(input, { remove: source => {
          if (screenReview) throw new Error("The unsaved folder reached the trash adapter.");
          renameSync(source, path.join(root, input.path === recoveryTarget ? ".trashed-recovery" : ".trashed-folder"));
        } });
        await route.fulfill({ status: result.receipt.outcome === "success" ? 200 : 400, json: result });
      });
      await page.reload();
      await page.getByRole("treeitem", { name: folder, exact: true }).waitFor();
    };
    const githubFixture = name === "vite-plugins" && process.env.LITZIO_BROWSER_DAEMON_DIR
      ? readFileSync(path.join(process.env.LITZIO_BROWSER_DAEMON_DIR, "fixture-github-origin"), "utf8") : undefined;
    const htmlFixture = name === "html-preview" ? writeHtmlPreviewFixture(path.join(REPOSITORY_ROOT, "tmp", "http-host-a", "html-preview"), screenshots) : undefined;
    if (htmlFixture) {
      copyFileSync(path.join(REPOSITORY_ROOT, "apps/editor/node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf"), path.join(htmlFixture.folder, "local.ttf"));
      writeFileSync(path.join(htmlFixture.folder, "data.json"), JSON.stringify({ label: "Local JSON" }));
      writeFileSync(path.join(htmlFixture.folder, "local-data.mjs"), 'const data = await (await fetch("./data.json")).json(); document.body.dataset.localData = data.label;');
      writeFileSync(path.join(htmlFixture.folder, "worker.js"), 'self.addEventListener("install", () => {});');
      appendFileSync(path.join(htmlFixture.folder, "wiring.html"), '<script type="module" src="./local-data.mjs"></script>');
      appendFileSync(path.join(htmlFixture.folder, "layout.css"), '@font-face{font-family:PreviewFixture;src:url("./local.ttf")} main{font-family:PreviewFixture,sans-serif}');
    }
    let htmlHeading = "Converter validation";
    const htmlPreviewFixture = htmlFixture && { folder: htmlFixture.folder, change: (next = "Updated converter validation") => {
      const source = readFileSync(htmlFixture.report, "utf8");
      writeFileSync(htmlFixture.report, source.replaceAll(htmlHeading, next));
      htmlHeading = next;
    } };
    try { result = await scenario(page, { htmlPreviewFixture, folderAliasRoot, changeFolderContents: () => appendFileSync(path.join(fileActionsRoot, "trash-target", "inside.md"), "\nExternal folder change.\n"), enableFolderTrash, pluginFixture: { ...pluginFixture, githubOrigin: githubFixture }, fullLayout: process.env.LITZIO_TEST_LAYOUT_SCOPE !== "representative", brand, assistantFixture: { document: path.join(REPOSITORY_ROOT, "tmp/assistant/document.md") }, assertSavedSource: savedSourceAssertion(test.info()), screenshots, clickAndWaitForPageClose, closeSettingsDialog, modelMenu, showNotifications, fileActionsRoot: fileActionsRoot, expect, recoveryRecords, openFolderPicker, openDocument, openPath, waitForActivePath, reloadDocument, waitForEditorFocus, activeDocument, waitForExplorerLayout, withBlockHover, assertTableToolGeometry, bibliographyFixture,
      // Screen code correcting a document (#1995): Core operations in memory, the change shown first, then the official write.
      viewChange: (file: string, edit: (sdk: typeof pluginSdk, document: pluginSdk.Document) => pluginSdk.Document) => {
        const { revision, document } = readDocument(file);
        const after = edit(pluginSdk, document);
        return { revision, change: pluginSdk.documentViewChange(document, after), write: () => writeDocument(file, after, revision).revision };
      },
      folderFixture: {
        change: (mode: string) => {
          const dir = path.join(REPOSITORY_ROOT, "tmp/folder-navigation/guides");
          const file = path.join(dir, "external.txt");
          if (mode === "add") {
            writeFileSync(file, "external"); mkdirSync(path.join(dir, "external-folder"), { recursive: true });
          } else if (mode === "rename") {
            renameSync(file, path.join(dir, "renamed.txt"));
            renameSync(path.join(dir, "external-folder"), path.join(dir, "renamed-folder"));
          } else for (const name of ["external.txt", "renamed.txt", "external-folder", "renamed-folder"]) {
            rmSync(path.join(dir, name), { force: true, recursive: true });
          }
        },
      },
      httpHostFixture: {
        moveDocument: (away: boolean) => {
          const file = path.join(REPOSITORY_ROOT, "tmp/http-host-a/fixture/a.md");
          const aside = `${file}.aside`;
          renameSync(away ? file : aside, away ? aside : file);
        },
      },
      expectChildErrors: (child, url) => { childErrorUrls.set(child, url); },
      textFixture: { replaceNative: source => writeFileSync(path.join(REPOSITORY_ROOT, "tmp/text-mode/native.md"), source) },
      // Simulate an external deletion of this one disposable file. The fixture resets it afterward.
      removeTabFixture: source => { const file = path.join(REPOSITORY_ROOT, "tmp/document-tabs/technical-1.md"); if (source === undefined) unlinkSync(file); else writeFileSync(file, source); },
    });
    } finally { /* Worker fixture owns the browser and Host lifetime. */ }
    if (result !== undefined) {
      const resultPath = test.info().outputPath("scenario-result.json");
      writeFileSync(resultPath, JSON.stringify(result, null, 2));
      await test.info().attach("scenario-result", { path: resultPath, contentType: "application/json" });
    }
  });
}

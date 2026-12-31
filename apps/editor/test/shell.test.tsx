import { recentCommands, rememberCommand, readOpenFolders, writeOpenFolders, readRecentFolders, rememberRecentFolder } from "../src/preferences.ts";
import { readTableWrapDefault, readTableWrapDocuments, writeTableWrapPreferences, TABLE_WRAP_DEFAULT_KEY, TABLE_WRAP_DOCUMENTS_KEY } from "../src/preferences.ts";
import { setTableWrap, setTableWrapDefault, relocateTableWrap } from "../src/table-wrap.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { DOMImplementation } from "@xmldom/xmldom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { captureScreen } from "../src/views/screen-capture.ts";
import { ScreenDiagnostics } from "../src/views/screen-diagnostics.ts";
import { getHostClient, type HostClient } from "../src/host-client.ts";
import { buttonStatusOf, conversationState, conversationsWorking, mostUrgent, mostUrgentStatus, switchableConversations, windowButtonStatus } from "../src/shell/useAssistantConversationList.ts";
import { assistantNotifications } from "../src/shell/assistant-notifications.ts";
import { currentOutlineTick, outlineRanges } from "../src/shell/TranscriptOutline.tsx";
import { answerCards, answerText, commentaryRow, responseRows, workCounts } from "../src/shell/assistant-transcript.ts";
import type { AssistantConversationItem, AssistantConversationListEntry, AssistantQuestionRecord } from "../shared/assistant.ts";
import { rosterChoices } from "../src/shell/AssistantRoster.tsx";
import { screenPopoverReason } from "../src/views/screen-popover-reason.ts";
import { editorGroups, initialEditorGroups, activeAfterClose, allTabsPendingWork, openedTab, tabLabels, tabNames } from "../src/document-tabs.ts";
import { findScreenTab, SCREEN_OPEN_WITHOUT_ACTION, screenFileTabTitle, screenTarget } from "../src/views/view-page.ts";

import { renderToStaticMarkup } from "react-dom/server";
import type { FolderEntry } from "../shared/document-protocol.ts";
import { CommandMenu } from "../src/CommandMenu.tsx";
import { TooltipProvider } from "../src/components/ui/tooltip.tsx";
import { createOutlineStore } from "../src/outline.ts";
import { createDocumentSessionLifetime } from "../src/document-session.ts";
import { readCollapsedFolderSections, readOpenTabs, visibleRecentFolders, writeCollapsedFolderSections, writeOpenTabs } from "../src/preferences.ts";
import { DocumentPanel } from "../src/shell/DocumentPanel.tsx";
import { DocumentSettings } from "../src/shell/DocumentSettings.tsx";
import { childPath, documentLocation, splitDocumentPath, unquotePath } from "../src/shell/document-path.ts";
import { countsAsPress, webAddress, webUrl, forwardsWebKey } from "../shared/web-tab.ts";
import { overlaps, watchWebArea } from "../src/shell/web-area.ts";

import { connectionMessage, recoveryState } from "../src/shell/DaemonRecoveryDialog.tsx";
import { MessageArea, SaveErrorContent } from "../src/shell/MessageArea.tsx";
import { droppedOutsideWindow } from "../src/shell/useEditorTabDrag.ts";
import { detachedWindowPosition } from "../src/shell/detached-documents.ts";
import { PluginGuide } from "../src/PluginAbout.tsx";
import { nextPluginNews, pluginNewsCard, pluginNewsRow } from "../src/components/ui/plugin-news.ts";
import { NotificationCenter } from "../src/components/ui/notification-center.tsx";
import { SaveDisplayError } from "../src/save-error.ts";
import { SaveContentError } from "../shared/save-error.ts";
import { NewDialog } from "../src/shell/NewDialog.tsx";
import { folderPath, useFolderBrowser, type FolderBrowserOptions } from "../src/shell/folder-browser.tsx";
import { PickerFoldersContext, pickerFavorites, type PickerFolders } from "../src/shell/picker-folders.ts";
import { RecoveryList } from "../src/shell/Recovery.tsx";
import { Sidebar } from "../src/shell/Sidebar.tsx";
import { ActivityBar, activityOrder } from "../src/shell/ActivityBar.tsx";
import { DocumentActions } from "../src/shell/DocumentActions.tsx";
import { DocumentTabs } from "../src/shell/DocumentTabs.tsx";
import { TopBar } from "../src/shell/TopBar.tsx";
import { i18n } from "../src/i18n.ts";
import { AssistantAccount, AssistantRateLimits, UsedLimit, usedLimits } from "../src/AssistantAccountUsage.tsx";
import { MissingFileNotice, type Comparison } from "../src/shell/SourceCompare.tsx";
import type { RecoveryDiff } from "../src/recovery-diff.ts";
import { DocumentDiagnosticError } from "@litzio/core";
import { labelPropertyError } from "../src/label-rename.ts";
import { labelError, targetLabelError } from "@litzio/core/label";
import { fieldErrorText } from "../src/ui/primitives.tsx";
import { en, ko } from "../src/locales.ts";

import { readWebLibrary, writeWebLibrary, type WebLibrary } from "../src/preferences.ts";
import { updateWebLibrary, webRows, webSuggestions } from "../src/shell/web-library.ts";

test("web tabs share normalized favorites and the last 100 displayed pages", async t => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let saved = "{";
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: () => saved, setItem: (_key: string, value: string) => { saved = value; },
  } });
  t.after(() => {
    if (storage) Object.defineProperty(globalThis, "localStorage", storage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  let library: WebLibrary = readWebLibrary();
  assert.deepEqual(library, { favorites: [], recent: [], icons: {} });
  const page = { url: "https://user:secret@EXAMPLE.org:443/1", title: "Guide", icon: "data:image/png;base64,AAAA",
    shown: true, loading: false, back: false, forward: false };
  for (const patch of [{ loading: true }, { shown: false }, { error: "connection" as const }]) {
    assert.equal(updateWebLibrary(library, { type: "visit", page: { ...page, ...patch }, refresh: false }), library);
  }
  for (let i = 0; i <= 100; i++) {
    library = updateWebLibrary(library, { type: "visit", page: { ...page, url: "https://example.org/" + i }, refresh: false });
  }
  library = updateWebLibrary(library, { type: "visit", page, refresh: false });
  library = updateWebLibrary(library, { type: "add", entry: page });
  library = updateWebLibrary(library, { type: "rename", url: "https://example.org/1", title: "My guide" });
  writeWebLibrary(library);
  assert.doesNotMatch(saved, /secret/);
  assert.equal(saved.split("base64").length, 2);
  assert.deepEqual(readWebLibrary(), library);
  assert.equal(library.recent.length, 100);
  assert.equal(library.recent.at(-1)?.url, "https://example.org/2");
  const rows = webRows(library, "GUIDE");
  assert.equal(rows.favorites[0]?.title, "My guide");
  assert.equal(rows.recent.length, 99);
  assert.equal(rows.recent[0]?.url, "https://example.org/100");
  assert.equal(webRows(library, "org/100").recent.length, 1);
  assert.deepEqual(webSuggestions(library, "guide"), [...rows.favorites, ...rows.recent.slice(0, 5)]);
  assert.deepEqual(webSuggestions(library, " "), []);
  assert.deepEqual(webSuggestions(library, "missing"), []);
  saved = JSON.stringify({ favorites: [null, page, { ...page, url: "file:///bad" }, page], recent: "bad" });
  assert.deepEqual(readWebLibrary().favorites, [{ title: "Guide", url: "https://example.org/1" }]);

  const hooks = registerHooks({ load: (url, context, next) => url.endsWith(".css")
    ? { format: "module", source: "", shortCircuit: true } : next(url, context) });
  t.after(() => hooks.deregister());
  const { WebViewer } = await import("../src/shell/WebViewer.tsx");
  const render = (loaded: boolean) => renderToStaticMarkup(<TooltipProvider>
    <WebViewer id="web" active visible lists={{ library, dispatch() {} }} onChange={() => {}} onFocus={() => {}}
      web={{ async clearData() {}, async run() {}, subscribe: () => () => {} }}
      tab={{ initial: "", page: loaded ? { ...page, url: "https://example.org/1" } : undefined }} />
  </TooltipProvider>);
  assert.equal(render(false).match(/class="web-entry"/g)?.length, 9);
  assert.match(render(true), /aria-pressed="true"/);
  library = updateWebLibrary(library, { type: "forget" });
  library = updateWebLibrary(library, { type: "visit", page, refresh: true });
  assert.equal(library.recent.length, 0);
  assert.match(render(false), /My guide/);
  library = updateWebLibrary(library, { type: "remove", url: "https://example.org/1" });
  assert.match(render(true), /aria-pressed="false"/);
  assert.doesNotMatch(render(false), /class="web-entry"/);
});

test("explicit web addresses, local paths and queries stay distinct", () => {
  for (const [value, url] of [
    ["parts.example.com/data", "https://parts.example.com/data"],
    ["https://id:password@example.org", "https://example.org/"],
    ["localhost:3000", "http://localhost:3000/"], ["127.0.0.1", "http://127.0.0.1/"],
    ["localhost:443", "http://localhost:443/"],
    ["[::1]:8080", "http://[::1]:8080/"], ["https://localhost", "https://localhost/"],
  ] as const) assert.deepEqual(webAddress(value), { kind: "url", url });
  for (const text of ["v1.2", "파일.md", "hello world", "자료.보기", "도면.pdf", "config.yaml", "회의록.hwp", "보고서.hwpx"]) {
    const target = webAddress(text);
    assert.equal(target.kind, "search");
    assert.ok("url" in target);
    assert.equal(target.url, "https://www.google.com/search?" + new URLSearchParams({ q: text }));
  }
  for (const file of ["C:\\Folder\\File.md", "D:/work", "\\\\server\\doc", "file:///C:/work"]) {
    assert.deepEqual(webAddress(file), { kind: "file" });
  }
  for (const value of ["javascript:alert(1)", "javascript:123", "mailto:a@example.org", "litzio://app/", "data:text/html,test"]) {
    assert.deepEqual(webAddress(value), { kind: "invalid" });
    assert.equal(webUrl(value), undefined);
  }
  for (const invalid of [null, 123, {}, "file:///test", "//example.org", "http://"]) assert.equal(webUrl(invalid), undefined);
});

test("panel motion keeps the live page until its replacement has had a paint", async t => {
  const frames: FrameRequestCallback[] = [];
  const paint = () => frames.splice(0).forEach(callback => callback(0));
  class Observer { observe() {} disconnect() {} }
  const document = Object.assign(new EventTarget(), { querySelectorAll: () => [] });
  const globals = {
    document, window: new EventTarget(), devicePixelRatio: 1, ResizeObserver: Observer, MutationObserver: Observer,
    requestAnimationFrame: (callback: FrameRequestCallback) => frames.push(callback), cancelAnimationFrame() {},
  };
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => { for (const name of Object.keys(globals)) Reflect.deleteProperty(globalThis, name); });
  let moving = false;
  const shell = { hasAttribute: (name: string) => moving && name === "data-panel-motion", classList: { contains: () => false } };
  const canvas = { closest: () => shell, dataset: {}, width: 0,
    getBoundingClientRect: () => ({ x: 0, y: 0, width: 800, height: 600 }) };
  const actions: string[] = [];
  const capture = Promise.withResolvers<void>();
  const stop = watchWebArea({
    async clearData() {}, subscribe: () => () => {},
    run(_id, action) {
      actions.push(action);
      return action === "capture" ? capture.promise : Promise.resolve();
    },
  }, "page", canvas as unknown as HTMLCanvasElement);
  try {
    moving = true;
    document.dispatchEvent(new Event("scroll"));
    paint();
    document.dispatchEvent(new Event("scroll"));
    paint();
    assert.deepEqual(actions, ["show", "capture"]);
    canvas.width = 800;
    capture.resolve();
    await new Promise(resolve => setImmediate(resolve));
    paint();
    assert.deepEqual(actions, ["show", "capture"]);
    paint();
    assert.deepEqual(actions, ["show", "capture", "hide"]);
  } finally { stop(); }
});

test("only a shared painted area covers a web tab, including fractional layout edges", () => {
  const area = { x: 5, y: 30, width: 100, height: 70 };
  for (const other of [{ x: 105 }, { y: 100 }, { x: -95 }, { y: -40 }, { width: 0 }, { height: 0 }]) {
    assert.equal(overlaps(area, { ...area, ...other }), false);
  }
  assert.ok(overlaps(area, { ...area, y: -39.75 }));
});

test("web focus keeps page editing keys and IME; tab switching follows shell full screen", () => {
  for (const key of ["c", "v", "z", "y", "p", "g", "a"]) assert.equal(forwardsWebKey({ ctrlKey: true, key }, false), false);
  for (const key of ["/", "f"]) assert.ok(forwardsWebKey({ ctrlKey: true, key }, false));
  // F3 belongs to the page until the shell has a search to continue.
  for (const finding of [true, false]) assert.equal(forwardsWebKey({ shiftKey: true, key: "F3" }, false, finding), finding);
  for (const key of ["Control", "Shift", "Alt", "Meta"]) assert.equal(countsAsPress(key), false);
  for (const key of ["Enter", " ", "s"]) assert.ok(countsAsPress(key));
  assert.equal(forwardsWebKey({ shiftKey: true, key: "Tab" }, false), false);
  assert.equal(forwardsWebKey({ ctrlKey: true, key: "l", isComposing: true }, false), false);
  for (const full of [true, false]) assert.equal(forwardsWebKey({ ctrlKey: true, key: "Tab" }, full), full);
});

test("plugin usage distinguishes file precedence and gives one connection hint before and after installation", async () => {
  const language = i18n.language;
  try {
    await i18n.changeLanguage("en");
    const navigation = { screens: [], open: () => assert.fail("No active screen") };
    const usage = {
      screens: [], settings: [], secrets: [{ title: "Access token", required: true }],
      fileActions: [{ id: "preview", label: "Preview", openByDefault: true, extensions: [".raw", ".pdf", ".png", ".chart.png"] }],
      timeseriesReaders: [{ operation: "read", title: "Log", extensions: [".raw", ".txt", ".blf", ".csv"], definitionExtension: ".dbc" }],
    };
    const guide = renderToStaticMarkup(<PluginGuide usage={usage} navigation={navigation} fresh={false} />);
    assert.equal(guide.split("Enter connection details after installation.").length, 2);
    assert.match(guide, /Click a .raw · .chart.png file/);
    assert.match(guide, /Right-click a .pdf · .png file in the explorer and choose Preview/);
    assert.match(guide, /Click a .blf file/);
    assert.match(guide, /Right-click a .raw · .txt file in the explorer and choose Time series viewer\./);
    assert.match(guide, /Right-click a .csv file in the explorer and choose Time series viewer → Log/);
    assert.match(guide, /matching .dbc definition file/);
    const installed = { id: "fixture", enabled: false, running: false,
      settingsSchema: { properties: { url: { type: "string", title: "Service URL" } } }, secrets: { supported: true,
      declarations: [{ id: "pat", title: "Access token", required: true, configured: false }] } };
    const start = renderToStaticMarkup(<PluginGuide installed={installed} navigation={navigation} fresh />);
    assert.equal(start.split("Enter connection details below.").length, 2);
    assert.doesNotMatch(start, /Enable now|First enter|Save Access token/);
  } finally { await i18n.changeLanguage(language); }
});

test("screen popovers translate Base UI events into SDK reasons", () => {
  assert.equal(screenPopoverReason(false, "escape-key"), "escape");
  assert.equal(screenPopoverReason(false, "outside-press"), "outside");
  assert.equal(screenPopoverReason(false, "focus-out"), "focus");
  assert.equal(screenPopoverReason(false, "close-press"), "other");
  assert.equal(screenPopoverReason(true, "trigger-press"), "other");
});

test("screen capture distinguishes an old Desktop, a hidden tab, and a failed capture", async t => {
  const timeouts: AbortController[] = [];
  t.mock.method(AbortSignal, "timeout", () => { const timer = new AbortController(); timeouts.push(timer); return timer.signal; });
  const desktop = { capturePluginScreen: async () => { throw new Error("capture failed"); } };
  const box = () => ({ left: 30, top: 60, width: 150, height: 100, right: 180, bottom: 160 });
  const surface = (role: string) => ({
    role, getBoundingClientRect: box, matches: (selector: string): boolean => role === "dialog" && selector === ":modal",
  });
  const menu = surface("menu"), dialog = surface("dialog");
  const surfaces: ReturnType<typeof surface>[] = [];
  const globals = {
    window: { litzioDesktop: {} },
    document: { hidden: false, querySelectorAll: () => surfaces, documentElement: { dataset: { theme: "light" } } },
    innerWidth: 800, innerHeight: 600, requestAnimationFrame: (callback: () => void) => callback(),
  };
  const tab = { isConnected: true, closest: () => null,
    contains: (node: unknown) => node === menu || node === dialog,
    getBoundingClientRect: () => ({ x: 0, y: 40, width: 800, height: 560, right: 800, bottom: 600 }) } as unknown as HTMLElement;
  const reason = async () => {
    const result = await captureScreen(tab);
    assert.ok("unavailable" in result);
    return result.unavailable;
  };
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { configurable: true, value });
  try {
    assert.equal(await reason(), "not_desktop");
    globals.window.litzioDesktop = desktop;
    globals.document.hidden = true;
    assert.equal(await reason(), "obscured");
    globals.document.hidden = false;
    assert.equal(await reason(), "capture_failed");
    const image = { png: "fixture", width: 800, height: 560 };
    globals.window.litzioDesktop = { capturePluginScreen: async () => image };
    surfaces.push(menu, dialog);
    assert.deepEqual(await captureScreen(tab), { ...image, theme: "light" });
    surfaces.push(surface("alert"));
    assert.equal(await reason(), "obscured");
  } finally {
    for (const name of Object.keys(globals)) Reflect.deleteProperty(globalThis, name);
  }
  // A finished capture no longer reads the page when its time limit passes.
  assert.ok(timeouts.length);
  for (const timer of timeouts) timer.abort();
});

test("screen checks wait for quiet, bound history and finish even while invoke is pending", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const diagnostics = new ScreenDiagnostics();
  const request = { id: "check", revision: "fixture", plugin: "fixture.screen", screen: "main" };
  const observe = () => new Promise(resolve => diagnostics.observe({ request, deadline: performance.now() + 15_000, finish: resolve }));
  const quiet = observe();
  let done = false;
  void quiet.then(() => { done = true; });
  t.mock.timers.tick(500);
  diagnostics.ready();
  t.mock.timers.tick(450);
  await diagnostics.invoke("read", async () => {});
  t.mock.timers.tick(499);
  await Promise.resolve();
  assert.equal(done, false);
  t.mock.timers.tick(1);
  assert.deepEqual(await quiet, { settled: true, errors: [] });
  const lifetime = new AbortController();
  const interrupted = diagnostics.invoke("read", async () => {
    await Promise.resolve();
    lifetime.signal.throwIfAborted();
  }, lifetime.signal);
  lifetime.abort();
  await assert.rejects(interrupted, { name: "AbortError" });
  await assert.rejects(diagnostics.invoke("lookup", async () => { throw new Error("offline"); }), /offline/);
  const afterFailure = observe();
  t.mock.timers.tick(500);
  assert.deepEqual(await afterFailure, { settled: true, errors: [{ kind: "invoke", operation: "lookup", message: "Screen operation failed." }] });
  void diagnostics.invoke("read", () => new Promise(() => {}));
  const limit = observe();
  diagnostics.record({ kind: "load", message: "old" });
  for (let i = 0; i < 20; i++) diagnostics.record({ kind: "uncaught", message: "a".repeat(2100) });
  t.mock.timers.tick(15_000);
  assert.deepEqual(await limit, { settled: false, errors: Array(20).fill({ kind: "uncaught", message: "a".repeat(2000) }) });
});

test("an open plugin screen receives the window language and keeps its draft when it changes", async t => {
  const hooks = registerHooks({
    load: (url, context, nextLoad) => url.endsWith(".css")
      ? { format: "module", source: "", shortCircuit: true }
      : nextLoad(url, context),
  });
  t.after(() => hooks.deregister());
  const diagnostics = new ScreenDiagnostics();
  const { PluginScreenCode } = await import("../src/views/PluginScreenCode.tsx");
  const document = new DOMImplementation().createDocument("http://www.w3.org/1999/xhtml", "html");
  const container = document.documentElement!;
  // React DOM needs event registration and focus lookup even for this text-only screen.
  Object.assign(document, { addEventListener() {} });
  Object.assign(container, { addEventListener() {} });
  const globals = { document, window: Object.assign(new EventTarget(), { HTMLIFrameElement: class {} }), IS_REACT_ACT_ENVIRONMENT: true };
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  t.after(() => {
    for (const name of Object.keys(globals)) Reflect.deleteProperty(globalThis, name);
  });
  const code = `
    let nextDraft = 0;
    export default React => function Screen({ language }) {
      const [draft] = React.useState(() => ++nextDraft);
      return language + ":" + draft;
    };
  `;
  const moduleUrl = `data:text/javascript,${encodeURIComponent(code)}`;
  t.mock.method(URL, "createObjectURL", () => moduleUrl);
  const root = createRoot(container as unknown as HTMLElement);
  const previousLanguage = i18n.language;
  try {
    await i18n.changeLanguage("ko");
    await act(async () => {
      root.render(<PluginScreenCode diagnostics={diagnostics} code={code} owner="fixture.language"
        client={getHostClient()} roots={[]} onOpenScreen={() => false} />);
    });
    await act(async () => { await import(moduleUrl); });
    assert.equal(container.textContent, "ko:1");
    await act(async () => { await i18n.changeLanguage("en"); });
    assert.equal(container.textContent, "en:1");
  } finally {
    await act(async () => root.unmount());
    await i18n.changeLanguage(previousLanguage);
  }
});

test("a steer splits consecutive work steps and question replies stay out of the transcript", () => {
  const first = { id: "first", kind: "user", text: "Read" } as const;
  const step = { id: "step", kind: "tool", text: "Read file" } as const;
  const thought = { id: "thought", kind: "reasoning", text: "Checking" } as const;
  const steer = { ...first, id: "steer", text: "Compare" };
  const next = { ...step, id: "next", text: "Compare files" };
  const reply = { ...first, id: "reply", questionAnswer: { turnId: "turn", requestId: 1, answers: {} } };
  const items = [first, step, thought, steer, next, reply];
  assert.deepEqual(responseRows(items, answerCards([{ id: "turn", status: "completed", items }])), [
    { user: first }, { id: step.id, rows: [{ kind: "work", id: step.id, items: [step, thought] }] }, { user: steer }, { id: next.id, rows: [{ kind: "work", id: next.id, items: [next] }] },
  ]);
});

test("async cards follow reply order across turns and ACP replay, using only recorded answers", () => {
  const ask = (turnId: string, requestId: string | number, overrides: Partial<AssistantQuestionRecord> = {}): AssistantConversationItem => ({
    id: `ask-${turnId}-${requestId}`, kind: "question", text: "", question: {
      turnId, requestId, delivery: "async", status: "answered", answers: { token: { answers: ["••••"] } },
      questions: [{ id: "token", header: "", question: "Token?", isSecret: true, isOther: false, options: null }], ...overrides,
    },
  });
  const reply = (id: string, turnId: string, requestId: string | number): AssistantConversationItem => ({
    id, kind: "user", text: "raw secret", questionAnswer: { turnId, requestId, answers: { token: { answers: ["raw secret"] } } },
  });
  const first = ask("a", 1), second = ask("a", 2), missing = ask("b", 1), blocking = ask("b", 3, { delivery: "blocking" });
  const uncertain = ask("b", 4, { status: "unknown" }), replayed = ask("original", "1");
  const step: AssistantConversationItem = { id: "step", kind: "tool", text: "Checking" };
  const next: AssistantConversationItem = { id: "next", kind: "assistant", text: "Done" };
  const turns = [
    { id: "a", status: "completed", items: [first, second, step, reply("r2", "a", 2), next] },
    { id: "b", status: "completed", items: [missing, blocking, uncertain, step, reply("other", "b", "1"), reply("blocked", "b", 3), reply("unknown", "b", 4)] },
    { id: "c", status: "completed", items: [reply("r1", "a", 1), reply("duplicate", "a", 1)] },
    { id: "replay", status: "completed", items: [reply("r3", "original", "1"), next, replayed] },
  ];
  const cards = answerCards(turns);
  const work = { kind: "work", id: step.id, items: [step] }, answer = { kind: "answer", item: next };
  const card = (item: AssistantConversationItem) => ({ kind: "question", item });
  assert.deepEqual(turns.map(turn => responseRows(turn.items, cards)), [
    [{ id: first.id, rows: [work, card({ ...second, id: "r2" }), answer] }],
    [{ id: missing.id, rows: [card(missing), card(blocking), card(uncertain), work] }],
    [{ id: "r1", rows: [card({ ...first, id: "r1" })] }],
    [{ id: "r3", rows: [card({ ...replayed, id: "r3" }), answer] }],
  ]);
});

test("a turn tells its answer from commentary by phase, then by position, and never loses text (#3028)", () => {
  type Phase = AssistantConversationItem["phase"];
  const user = (id: string): AssistantConversationItem => ({ id, kind: "user", text: id });
  const tool = (id: string): AssistantConversationItem => ({ id, kind: "tool", text: id, status: "completed" });
  const say = (id: string, phase?: Phase): AssistantConversationItem => ({ id, kind: "assistant", text: id, ...(phase ? { phase } : {}) });
  const ask: AssistantConversationItem = { id: "ask", kind: "question", text: "", question: { turnId: "t", requestId: "ask", delivery: "blocking", status: "answered", questions: [] } };
  // `work-ID(items)`, `answer`, `answer?` while provisional and `[question]`, one string per response.
  const shape = (items: AssistantConversationItem[], running = false) => {
    const parts = responseRows(items, answerCards([{ id: "t", status: "", items }]), running);
    return { copied: answerText(parts), rows: parts.map(part => "user" in part ? part.user.id : part.rows.map(row => row.kind === "work" ? `${row.id}(${row.items.map(item => item.id).join(" ")})`
      : row.kind === "question" ? `[${row.item.id}]` : row.item.id + (row.kind === "answer" && row.provisional ? "?" : "")).join(" ")) };
  };
  const cases: [string, AssistantConversationItem[], boolean, string[], string][] = [
    ["automatic compaction stays between steps and out of the answer", [tool("1"), { id: "summary", kind: "compaction", text: "" }, tool("2"), say("a")], false, ["1(1) summary 2(2) a"], "a"],
    ["phases decide, also between steps", [say("a", "commentary"), tool("1"), say("b", "partial_answer"), tool("2"), say("c", "final_answer")], false, ["1(a 1) b 2(2) c"], "b\n\nc"],
    ["trailing commentary is not the answer", [say("a", "final_answer"), say("b", "commentary")], false, ["a b(b)"], "a"],
    ["without phases the text after the last step answers", [say("a"), tool("1"), say("b"), tool("2"), say("c"), say("d")], false, ["1(a 1 b 2) c d"], "c\n\nd"],
    ["only work", [tool("1"), tool("2")], false, ["1(1 2)"], ""],
    ["no text after the work: the last text answers and the group stays whole", [say("a"), tool("1"), say("b"), tool("2")], false, ["1(a 1 2) b"], "b"],
    ["stopped while commenting", [say("a", "commentary"), tool("1"), say("b", "commentary")], false, ["1(a 1) b"], "b"],
    ["running text may become commentary", [tool("1"), say("a")], true, ["1(1) a?"], ""],
    ["it did", [tool("1"), say("a"), tool("2")], true, ["1(1 a 2)"], ""],
    ["a running answer the provider names is settled", [tool("1"), say("a", "final_answer")], true, ["1(1) a"], "a"],
    ["a steer splits responses; only the open one is provisional", [say("a"), tool("1"), say("b"), user("steer"), tool("2"), say("c")], true, ["1(a 1) b", "steer", "2(2) c?"], "b"],
    ["an answered turn keeps an earlier response folded", [say("a"), tool("1"), user("steer"), tool("2"), say("c")], false, ["1(a 1)", "steer", "2(2) c"], "c"],
    ["work on both sides of a question folds separately", [say("a"), tool("1"), ask, tool("2"), say("c")], false, ["1(a 1) [ask] 2(2) c"], "c"],
    ["text before a question may still be followed by work", [say("a"), ask], true, ["a? [ask]"], ""],
    ["blank text is not shown", [tool("1"), { ...say("a"), text: " " }], true, ["1(1)"], ""],
  ];
  for (const [name, items, running, rows, copied] of cases) assert.deepEqual(shape(items, running), { copied, rows }, name);
});

test("the commentary a waiting question follows stays findable, wherever the question sits (#3028)", () => {
  const tool: AssistantConversationItem = { id: "1", kind: "tool", text: "1", status: "inProgress" };
  const say = (id: string, phase?: AssistantConversationItem["phase"]): AssistantConversationItem => ({ id, kind: "assistant", text: id, ...(phase ? { phase } : {}) });
  const ask = (delivery: "async" | "blocking", approval?: true): AssistantConversationItem => ({ id: "ask", kind: "question", text: "", question: { turnId: "t", requestId: "ask", delivery, status: "pending", questions: [], ...(approval ? { approval } : {}) } });
  const why = say("why", "commentary");
  const cases: [string, AssistantConversationItem[], string | undefined][] = [
    ["blocking question", [tool, why, ask("blocking")], "1"],
    ["permission during a command", [why, tool, ask("blocking", true)], "1"],
    ["permission outside the transcript", [why, tool], "1"],
    ["work goes on after an async question", [why, ask("async"), tool], "why"],
    ["the latest text is an answer", [why, tool, say("a", "final_answer"), ask("async")], undefined],
    ["text without a phase already stands in the answer's place", [tool, say("a"), ask("blocking")], undefined],
    ["no text", [tool, ask("blocking")], undefined],
  ];
  for (const [name, items, id] of cases) assert.equal(commentaryRow(responseRows(items, answerCards([{ id: "t", status: "", items }]), true))?.id, id, name);
});

test("a folded work line counts changed files, or edits while the files are unknown (#3028)", () => {
  const edit = (id: string, fileChanges?: string[], status = "completed"): AssistantConversationItem => ({ id, kind: "tool", text: id, status, work: { kind: "edit" }, ...(fileChanges ? { fileChanges } : {}) });
  const run = (id: string, status = "completed"): AssistantConversationItem => ({ id, kind: "tool", text: id, status, work: { kind: "execute" } });
  const none = { commands: 0, tools: 0, files: 0, edits: 0, failed: 0, declined: 0 };
  assert.deepEqual(workCounts([edit("1", ["a.md"]), edit("2", ["a.md"]), run("3"), run("4", "failed")]), { ...none, commands: 2, files: 1, failed: 1 });
  assert.deepEqual(workCounts([edit("1", ["a.md"]), edit("2")]), { ...none, edits: 2 });
  assert.deepEqual(workCounts([edit("1", ["a.md", "b.md"]), edit("2", undefined, "declined")]), { ...none, files: 2, declined: 1 });
  assert.deepEqual(workCounts([{ id: "1", kind: "tool", text: "read" }, { id: "2", kind: "reasoning", text: "Checking" }]), { ...none, tools: 1 });
});

test("the transcript outline partitions every message and tracks the top through long replies", () => {
  assert.deepEqual(outlineRanges(1, 10), []);
  assert.deepEqual(outlineRanges(5, 0), []);
  assert.deepEqual(outlineRanges(2, 10), [{ start: 0, more: 0 }, { start: 1, more: 0 }]);
  const ranges = outlineRanges(8, 3);
  assert.deepEqual(ranges, [{ start: 0, more: 1 }, { start: 2, more: 2 }, { start: 5, more: 2 }]);
  const tops = ranges.map(({ start }) => [16, 200, 400.3, 600, 800, 3000, 3200, 3400][start]!);
  assert.equal(currentOutlineTick(tops, 0), 0);
  assert.equal(currentOutlineTick(tops, 400), 1);
  assert.equal(currentOutlineTick(tops, 2800), 1);
  assert.equal(currentOutlineTick(tops, 3000), 2);
});

test("the composer shows only account limits the provider reports as a ratio, and the reset time once nearly used", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 10, 12, 0).getTime() });
  const resetsAt = new Date(2026, 10, 10, 14, 30).getTime() / 1000;
  const windows = (first: number) => [{ usedPercent: first, windowDurationMins: 300, resetsAt }, { usedPercent: 41, windowDurationMins: 10080, resetsAt }];
  const codex = { provider: "codex" as const, checkedAt: 0, account: { type: "chatgpt" }, rateLimits: [{ name: "Codex", windows: windows(23) }, { name: "Other", windows: windows(99) }] };
  const text = (value: Parameters<typeof usedLimits>[0]) => usedLimits(value).map(limit => renderToStaticMarkup(<UsedLimit {...limit} />).replace(/<\/?span>/g, ""));
  await i18n.changeLanguage("ko");
  try {
    assert.deepEqual(text(codex), ["5시간 23%", "주간 41%"], "the ordinary bucket only");
    const near = (percent: number) => text({ ...codex, rateLimits: [{ name: "Codex", windows: windows(percent) }] })[0];
    assert.equal(near(79.4), "5시간 79%");
    assert.equal(near(79.5), '<span data-tone="warning">5시간 80%, 14:30 초기화');
    t.mock.timers.setTime(resetsAt * 1000);
    assert.equal(near(86), '<span data-tone="warning">5시간 86%', "a reset that has passed is not announced");
    assert.deepEqual(text({ ...codex, rateLimits: [{ name: "Codex", windows: [], individualLimit: { limit: 500, used: 210, remainingPercent: null, resetsAt } }] }), ["개별 한도 42%"]);
    assert.deepEqual(text({ provider: "copilot", checkedAt: 0, copilotLimits: [{ kind: "premium_interactions", remaining: 65 }, { kind: "chat", remaining: "unlimited" }] }), ["프리미엄 요청 35%"]);
    for (const value of [undefined, { ...codex, account: { type: "apiKey" } }, { ...codex, account: null }, { ...codex, rateLimitsError: "Unavailable" }, { ...codex, rateLimits: [] }]) assert.deepEqual(text(value), []);
  } finally { await i18n.changeLanguage("en"); }
});

test("assistant account and quota use readable localized units, login labels and compact reset times", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 10, 12, 0).getTime() });
  const value = { provider: "codex" as const, checkedAt: Date.now(), account: { type: "chatgpt", email: "demo@example.invalid", planType: "plus" },
    rateLimits: [{ name: "Codex", windows: [
      { usedPercent: 28, windowDurationMins: 300, resetsAt: new Date(2026, 10, 10, 14, 0).getTime() / 1000 },
      { usedPercent: 12, windowDurationMins: 10080, resetsAt: new Date(2026, 10, 17, 9, 0).getTime() / 1000 },
      { usedPercent: 1, windowDurationMins: 1501, resetsAt: null },
    ] }] };
  try {
    await i18n.changeLanguage("en");
    assert.match(renderToStaticMarkup(<AssistantAccount value={value} />), /ChatGPT login · demo@example.invalid · plus/);
    let usage = renderToStaticMarkup(<AssistantRateLimits value={value} />);
    assert.match(usage, /5 hours · 28% used · Resets 14:00/);
    assert.match(usage, /Weekly · 12% used · Resets 11\/17, 09:00/);
    assert.match(usage, /1 day 1 hour 1 minute/);
    await i18n.changeLanguage("ko");
    assert.match(renderToStaticMarkup(<AssistantAccount value={value} />), /ChatGPT 로그인/);
    assert.equal(renderToStaticMarkup(<AssistantAccount value={{ ...value, account: { type: "apiKey" } }} />), "API 키 로그인");
    usage = renderToStaticMarkup(<AssistantRateLimits value={value} />);
    assert.match(usage, /5시간 · 28% 사용 · 14:00 초기화/);
    assert.match(usage, /주간 · 12% 사용 · 11\. 17\. 09:00 초기화/);
    assert.match(usage, /1일 1시간 1분/);
    assert.doesNotMatch(usage, /2026|09:00:|14:00:/);
    const business = { ...value, rateLimits: [{ name: "Codex", windows: [], planType: "business",
      individualLimit: { limit: 500, used: 208.24, remainingPercent: 58, resetsAt: new Date(2026, 10, 24, 9, 0).getTime() / 1000 },
      credits: { hasCredits: true, unlimited: false, balance: null }, spendControlReached: true }] };
    const businessText = renderToStaticMarkup(<AssistantRateLimits value={business} />);
    assert.match(businessText, /개별 한도 · 208 \/ 500 · 42% 사용 · 11\. 24\. 09:00 초기화/);
    assert.match(businessText, /남은 58%/);
    assert.match(businessText, /크레딧 있음/);
    assert.match(businessText, /지출 한도에 도달했습니다/);
    assert.match(renderToStaticMarkup(<AssistantRateLimits value={{ ...business, rateLimits: [{ ...business.rateLimits[0], individualLimit: { ...business.rateLimits[0].individualLimit, used: 208.8 } }] }} />), /209 \/ 500/);
    assert.match(renderToStaticMarkup(<AssistantRateLimits value={{ ...value, rateLimits: [{ name: "codex", windows: [] }] }} />), /사용량 정보 없음/);
    for (const [credits, expected] of [
      [{ hasCredits: false, unlimited: false, balance: null }, "크레딧 없음"],
      [{ hasCredits: true, unlimited: true, balance: null }, "크레딧 무제한"],
      [{ hasCredits: true, unlimited: false, balance: 125.5 }, "크레딧 있음 · 125.5"],
    ] as const) {
      assert.ok(renderToStaticMarkup(<AssistantRateLimits value={{ ...value, rateLimits: [{ name: "Codex", windows: [], credits }] }} />).includes(expected));
    }
  } finally { await i18n.changeLanguage("en"); }
});
import { messageText, type UiMessage } from "../src/ui-message.ts";
import { ACCENT_COLORS, ACCENT_COLOR_KEY, readAccentColor, writeAccentColor, readUiLanguage, writeUiLanguage, UI_LANGUAGE_KEY } from "../src/preferences.ts";
import { filterInsertCommands } from "../src/block-commands.ts";
import { FileText } from "lucide-react";
import { commandCenterResults, type CommandCenterItem } from "../src/shell/command-center.ts";
import { ASSISTANT_SHORTCUT, ASSISTANT_SWITCH_SHORTCUT, CLOSE_TAB_SHORTCUT, COMMAND_CENTER_SHORTCUT, EDITOR_SHORTCUTS, FIND_NEXT_SHORTCUT, FIND_PREVIOUS_SHORTCUT, FIND_SHORTCUT, LINK_SHORTCUT, PROPERTY_APPLY_SHORTCUT, REPLACE_SHORTCUT, SAVE_SHORTCUT, UNDO_SHORTCUT, REDO_SHORTCUT, shortcutLabel } from "../src/shortcuts.ts";
import { KeyboardShortcutGroups, keyboardShortcutGroups } from "../src/shell/KeyboardShortcutsDialog.tsx";
import { SelectionToolbar } from "../src/SelectionToolbar.tsx";
import { extensions, flattenExtensions, getExtensionField, type Editor } from "@tiptap/core";
import { createEditorExtensions } from "../src/editor-schema.tsx";

const normalizeBinding = (binding: string) => binding.toLowerCase().split("-").sort().join("-");

test("assistant conversation states: read marks clear only finished turns, and the most urgent state wins", () => {
  const entry = (id: string, activity?: AssistantConversationListEntry["activity"]): AssistantConversationListEntry => ({ id, title: id, folders: [], createdAt: 1, updatedAt: 1, ...(activity ? { activity } : {}) });
  const seen = { done: "turn-2", broken: "turn-5", asked: "turn-9", busy: "turn-9" };
  assert.equal(conversationState(entry("quiet"), seen), undefined);
  assert.equal(conversationState(entry("asked", { status: "waitingForUser", summary: "" }), seen), "waiting", "answering, not seeing, ends waiting");
  assert.equal(conversationState(entry("busy", { status: "inProgress", summary: "" }), seen), "working");
  assert.equal(conversationState(entry("done", { status: "completed", turnId: "turn-2", summary: "" }), seen), undefined);
  assert.equal(conversationState(entry("done", { status: "completed", turnId: "turn-3", summary: "" }), seen), "unread", "a newer finished turn is unseen");
  assert.equal(conversationState(entry("broken", { status: "failed", turnId: "turn-5", summary: "" }), seen), undefined);
  assert.equal(conversationState(entry("other", { status: "failed", turnId: "turn-5", summary: "" }), seen), "failed", "read marks belong to one conversation");
  assert.equal(mostUrgent(["unread", "working", undefined, "failed"]), "failed");
  assert.equal(mostUrgent(["failed", "waiting", "working"]), "waiting");
  assert.equal(mostUrgent(["unread", "working"]), "working");
  assert.equal(mostUrgent([undefined]), undefined);
  // The button keeps its three shapes: an unseen failure asks for the user like waiting.
  assert.deepEqual((["waiting", "failed", "working", "unread", undefined] as const).map(buttonStatusOf), ["attention", "attention", "working", "completed", undefined]);
  assert.equal(mostUrgentStatus("completed", "working"), "working");
  assert.equal(mostUrgentStatus(undefined, "attention", "working"), "attention");
  assert.equal(mostUrgentStatus(undefined, undefined), undefined);
});

test("the window's Assistant status counts what its placed views do not show", () => {
  const entry = (id: string, activity?: AssistantConversationListEntry["activity"]): AssistantConversationListEntry =>
    ({ id, title: id, folders: [], createdAt: 1, updatedAt: 1, activity });
  const entries = [entry("shown", { status: "waitingForUser", summary: "" }), entry("other", { status: "inProgress", summary: "" })];
  assert.equal(windowButtonStatus(entries, {}, [{ id: "shown", visible: true, status: "attention" }], false), "working", "a visible view shows its own state");
  assert.equal(windowButtonStatus(entries, {}, [{ id: "shown", visible: false, status: "completed" }], false), "working", "a hidden view counts with its own status, not the list's");
  assert.equal(windowButtonStatus(entries, {}, [{ id: "shown", visible: false, status: "attention" }, { id: "other", visible: true, status: "working" }], false), "attention");
  assert.equal(windowButtonStatus(entries, {}, [{ visible: true, status: undefined }], false), "attention", "a new conversation hides no listed one");
  assert.equal(windowButtonStatus(entries, {}, [{ id: "shown", visible: true, status: undefined }], true), undefined, "an open list shows every state");
});

test("an update asks about a conversation that works or waits, whether or not the window shows it", () => {
  const entry = (id: string, status?: "waitingForUser" | "inProgress", archivedAt?: number): AssistantConversationListEntry =>
    ({ id, title: id, folders: [], createdAt: 1, updatedAt: 1, archivedAt, ...(status ? { activity: { status, summary: "" } } : {}) });
  assert.equal(conversationsWorking([entry("a", "inProgress")], {}, []), true);
  assert.equal(conversationsWorking([entry("a", "waitingForUser")], {}, [{ id: "a", visible: true, status: "attention" }]), true);
  assert.equal(conversationsWorking([], {}, [{ visible: true, status: "working" }]), true, "a message just sent, before the list has its conversation");
  assert.equal(conversationsWorking([entry("a", "inProgress")], {}, [{ id: "a", visible: true, status: undefined }]), false, "a view that saw its turn end is newer than the list");
  assert.equal(conversationsWorking([entry("a", "inProgress")], {}, [{ visible: false, status: undefined }]), true, "a fresh list counts a placed conversation another window continued");
  assert.equal(conversationsWorking([entry("a"), entry("b", "inProgress", 2)], {}, [{ id: "a", visible: false, status: "completed" }]), false);
});

test("quick switch ranks every active conversation and preserves Host order for ties", () => {
  const entry = (id: string, activity?: AssistantConversationListEntry["activity"]): AssistantConversationListEntry =>
    ({ id, title: id, folders: [], createdAt: 1, updatedAt: 1, activity });
  const waiting = { status: "waitingForUser", summary: "" } as const;
  const failed = { status: "failed", turnId: "turn", summary: "" } as const;
  const completed = { status: "completed", turnId: "turn", summary: "" } as const;
  const entries = [
    entry("quiet-1"), entry("failed-1", failed), entry("working", { status: "inProgress", summary: "" }),
    entry("seen-completion", completed), entry("waiting-1", waiting), entry("seen-failure", failed),
    { ...entry("archived", waiting), archivedAt: 1 }, entry("waiting-2", waiting),
    entry("unread", completed), entry("failed-2", failed), ...["quiet-2", "quiet-3", "quiet-4", "quiet-5"].map(id => entry(id)),
  ];
  assert.deepEqual(switchableConversations(entries, { "seen-failure": "turn", "seen-completion": "turn" }).map(({ entry }) => entry.id), [
    "waiting-1", "waiting-2", "failed-1", "failed-2", "working", "unread",
    "quiet-1", "seen-completion", "seen-failure", "quiet-2", "quiet-3", "quiet-4", "quiet-5",
  ]);
});

test("a roster row answers only one plain choice question with two to four choices", () => {
  type Question = NonNullable<Extract<NonNullable<AssistantConversationListEntry["activity"]>, { status: "waitingForUser" }>["userInput"]>["questions"][number];
  const options = (count: number) => Array.from({ length: count }, (_, index) => ({ label: `Choice ${index}`, description: "" }));
  const question = (change: Partial<Question> = {}): Question => ({ id: "q", header: "", question: "Two header rows?", isOther: false, isSecret: false, options: options(2), ...change });
  const entry = (questions: Question[]): AssistantConversationListEntry => ({ id: "c", title: "c", folders: [], createdAt: 1, updatedAt: 1,
    activity: { status: "waitingForUser", summary: "", userInput: { requestId: 1, turnId: "t", questions } } });
  assert.deepEqual(rosterChoices(entry([question()]))?.options.map(option => option.label), ["Choice 0", "Choice 1"]);
  assert.equal(rosterChoices(entry([question({ options: options(4), isOther: true })]))?.options.length, 4, "a free answer stays available in the conversation");
  for (const [reason, value] of [
    ["one choice", entry([question({ options: options(1) })])], ["five choices", entry([question({ options: options(5) })])],
    ["free text only", entry([question({ options: null })])], ["a secret", entry([question({ isSecret: true })])],
    ["two questions", entry([question(), question({ id: "r" })])],
    ["no listed request", { id: "c", title: "c", folders: [], createdAt: 1, updatedAt: 1, activity: { status: "waitingForUser", summary: "" } }],
  ] satisfies [string, AssistantConversationListEntry][]) assert.equal(rosterChoices(value), undefined, reason);
});

test("assistant notifications project unseen failures and background questions using stable occurrences", () => {
  const entry = (id: string, activity: AssistantConversationListEntry["activity"]): AssistantConversationListEntry =>
    ({ id, title: id, folders: [], createdAt: 1, updatedAt: 1, activity });
  const waiting = entry("question", { status: "waitingForUser", summary: "Which file?" });
  const failed = entry("failed", { status: "failed", turnId: "turn-1", summary: "Disconnected" });
  const entries = [
    waiting, failed, entry("viewing", waiting.activity), entry("seen", failed.activity),
    { ...entry("archived", failed.activity), archivedAt: 1 },
    entry("done", { status: "completed", turnId: "turn-2", summary: "" }),
    entry("working", { status: "inProgress", summary: "" }),
  ];
  const notices = (entries: AssistantConversationListEntry[]) =>
    assistantNotifications(entries, { seen: "turn-1" }, [{ id: "viewing" }], () => {}).map(({ item }) => item);
  const [question, failure] = notices(entries);
  assert.deepEqual(notices(entries).map(({ context, severity }) => [context, severity]),
    [["question", "warning"], ["failed", "error"]]);
  assert.equal(notices([{ ...waiting, title: "Renamed" }])[0]?.id, question?.id);
  assert.equal(notices([entry("failed", { status: "failed", turnId: "turn-1", summary: "Updated detail" })])[0]?.id, failure?.id);
  assert.notEqual(notices([entry("question", { status: "waitingForUser", summary: "Which folder?" })])[0]?.id, question?.id);
  const firstRequest = { status: "waitingForUser", summary: "Approve this command?", requestId: "approval-1" } as const;
  const secondRequest = { ...firstRequest, requestId: "approval-2" };
  const firstNotice = notices([entry("question", firstRequest)])[0]!;
  const secondNotice = notices([entry("question", secondRequest)])[0]!;
  assert.notEqual(secondNotice.id, firstNotice.id, "closing the first request must not hide the next request with the same text");
  assert.equal(notices([entry("question", {
    status: "waitingForUser", summary: "Updated detail", userInput: { requestId: firstRequest.requestId, turnId: "turn-1", questions: [] },
  })])[0]?.id, firstNotice.id, "the same request keeps its identity when the list includes its questions");
  assert.notEqual(notices([entry("failed", { status: "failed", turnId: "turn-2", summary: "Disconnected" })])[0]?.id, failure?.id);
});

test("group Open moves a document once, selects it, and closes an emptied group", () => {
  let state = editorGroups(initialEditorGroups, { type: "reset", tabs: ["a", "b", "c"], active: "b" });
  state = editorGroups(state, { type: "open", id: "b", group: 1 });
  assert.deepEqual(state, { groups: [{ id: 0, tabs: ["a", "c"], active: "c" }, { id: 1, tabs: ["b"], active: "b" }], focused: 1 });
  assert.equal(editorGroups(state, { type: "open", id: "x", group: 2 }), state, "Cannot create a third group");
  state = editorGroups(state, { type: "open", id: "b", group: 0 });
  assert.deepEqual(state, { groups: [{ id: 0, tabs: ["a", "c", "b"], active: "b" }], focused: 0 });
  const restored = editorGroups(state, { type: "open", id: "restored", background: true });
  assert.deepEqual(restored.groups[0], { id: 0, tabs: ["a", "c", "b", "restored"], active: "b" }, "Startup admission preserves the user's selected tab");
  assert.equal(editorGroups(restored, { type: "open", id: "a", background: true }), restored, "Existing startup tabs are not reselected");
});

test("closing a group tab chooses its own neighbour and retains another group's active tab", () => {
  let state = editorGroups(initialEditorGroups, { type: "reset", tabs: ["a", "b", "c"], active: "a" });
  state = editorGroups(state, { type: "open", id: "c", group: 1 });
  state = editorGroups(state, { type: "close", id: "a" });
  assert.deepEqual(state.groups.map(group => group.active), ["b", "c"]);
  assert.equal(state.focused, 1);
  state = editorGroups(state, { type: "close", id: "c" });
  assert.deepEqual(state, { groups: [{ id: 0, tabs: ["b"], active: "b" }], focused: 0 });
  assert.deepEqual(editorGroups(state, { type: "close", id: "b" }), initialEditorGroups);
});

test("narrow-area merging retains flattened order and the focused active document", () => {
  let state = editorGroups(initialEditorGroups, { type: "reset", tabs: ["a", "b", "c"], active: "a" });
  state = editorGroups(state, { type: "open", id: "b", group: 1 });
  state = editorGroups(state, { type: "open", id: "d" });
  state = editorGroups(state, { type: "merge" });
  assert.deepEqual(state, { groups: [{ id: 0, tabs: ["a", "c", "b", "d"], active: "d" }], focused: 0 });
  assert.equal(editorGroups(state, { type: "merge" }), state);
});
function registeredBindings() {
  // Core enables these exported extensions; exclude the exported PluginKey, which has no type.
  // Include createEditorExtensions so application keymaps such as documentInteraction are audited.
  const core = Object.values(extensions).filter(extension => "type" in extension) as typeof extensions.Keymap[];
  return new Set(flattenExtensions([...core, ...createEditorExtensions({type:"doc",content:[]}, () => {})]).flatMap(extension => {
    const keymap = getExtensionField<() => Record<string, unknown>>(extension, "addKeyboardShortcuts", {
      name: extension.name, options: extension.options, storage: extension.storage,
    });
    return keymap ? Object.keys(keymap()).map(normalizeBinding) : [];
  }));
}

test("displayed shortcuts match existing bindings on Windows and macOS", () => {
  const navigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  try {
    for (const mac of [false, true]) {
      Object.defineProperty(globalThis, "navigator", {configurable:true, value:{platform:mac ? "MacIntel" : "Win32", userAgent:"test"}});
      const registered = registeredBindings();
      assert.ok(!registered.has(normalizeBinding(ASSISTANT_SWITCH_SHORTCUT.binding)), "Quick switch conflicts with an editor binding");
      // Shell handlers use these shared definitions outside the engine keymap.
      for (const shortcut of [CLOSE_TAB_SHORTCUT, COMMAND_CENTER_SHORTCUT, SAVE_SHORTCUT, LINK_SHORTCUT, PROPERTY_APPLY_SHORTCUT,
        FIND_SHORTCUT, REPLACE_SHORTCUT, FIND_NEXT_SHORTCUT, FIND_PREVIOUS_SHORTCUT, ASSISTANT_SHORTCUT, ASSISTANT_SWITCH_SHORTCUT]) registered.add(normalizeBinding(shortcut.binding));
      for (const group of keyboardShortcutGroups()) for (const entry of group.entries) for (const shortcut of entry.shortcuts) {
        assert.equal(shortcut.label, shortcutLabel(shortcut.binding, mac));
        assert.ok(registered.has(normalizeBinding(shortcut.binding)), `Unregistered ${mac ? "macOS" : "Windows"} guide binding: ${shortcut.binding}`);
      }
    }
  } finally {
    if (navigator) Object.defineProperty(globalThis, "navigator", navigator); else Reflect.deleteProperty(globalThis, "navigator");
  }
});

test("the guide retains the curated Litzio editing commands", () => {
  const labels = new Set(keyboardShortcutGroups().flatMap(group => group.entries.map(entry => entry.label)));
  for (const label of ["Command center", "Assistant", "Switch Assistant", "Save", "Find in document", "Replace in document", "Undo", "Redo", "New block", "Apply properties", "Line break",
    "Heading level / list indent", "Bullet list", "Numbered list", "Code block", "Go to document end",
    "Bold", "Italic", "Strikethrough", "Inline code", "Link", "Subscript", "Superscript", "Next / previous cell"] as const) {
    assert.ok(labels.has(label), `Missing curated command: ${label}`);
  }
  assert.ok(keyboardShortcutGroups(false).every(group => group.entries.every(entry => entry.label !== "Assistant" && entry.label !== "Switch Assistant")));
});

test("shortcut guide and formatting tooltips display shared labels for existing bindings", async () => {
  const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("'", "&#x27;").replaceAll('"', "&quot;");
  const toolbar = renderToStaticMarkup(<SelectionToolbar editor={{ isActive: () => false } as unknown as Editor}
    style={{}} anchor={{side:"top", rect: () => ({top:0,bottom:0,left:0,right:0})}} toolbarRef={{current:null}} onLeave={() => {}} onReject={() => {}} onEditLink={() => {}} onEditReference={() => {}} />);
  for (const shortcut of Object.values(EDITOR_SHORTCUTS)) {
    assert.equal(shortcut.label, shortcutLabel(shortcut.binding));
  }
  for (const key of ["bold", "italic", "strike", "code", "subscript", "superscript"] as const) {
    assert.ok(toolbar.includes(escape(`(${EDITOR_SHORTCUTS[key].label})`)));
    assert.ok(toolbar.includes(EDITOR_SHORTCUTS[key].aria));
  }
  try {
    for (const language of ["en", "ko"]) {
      await i18n.changeLanguage(language);
      const guide = renderToStaticMarkup(<KeyboardShortcutGroups />);
      for (const shortcut of keyboardShortcutGroups().flatMap(group => group.entries.flatMap(entry => entry.shortcuts))) {
        assert.ok(guide.includes(escape(shortcut.label)), `${language}: missing ${shortcut.label}`);
      }
      assert.ok(guide.includes(i18n.t("Line break")));
    }
  } finally { await i18n.changeLanguage("en"); }
  // A changed shared label must reach both surfaces; equal hand-written strings would fail.
  const shortcuts = [ASSISTANT_SHORTCUT, ASSISTANT_SWITCH_SHORTCUT, CLOSE_TAB_SHORTCUT, COMMAND_CENTER_SHORTCUT, SAVE_SHORTCUT, LINK_SHORTCUT, ...Object.values(EDITOR_SHORTCUTS)];
  const descriptors = shortcuts.map(shortcut => Object.getOwnPropertyDescriptor(shortcut, "label")!);
  try {
    shortcuts.forEach((shortcut, index) => Object.defineProperty(shortcut, "label", { configurable: true, value: `shared label ${index}` }));
    const guide = renderToStaticMarkup(<KeyboardShortcutGroups />);
    const sharedToolbar = renderToStaticMarkup(<SelectionToolbar editor={{ isActive: () => false } as unknown as Editor}
      style={{}} anchor={{side:"top", rect: () => ({top:0,bottom:0,left:0,right:0})}} toolbarRef={{current:null}} onLeave={() => {}} onReject={() => {}} onEditLink={() => {}} onEditReference={() => {}} />);
    for (const shortcut of keyboardShortcutGroups().flatMap(group => group.entries.flatMap(entry => entry.shortcuts))) assert.ok(guide.includes(shortcut.label));
    for (const key of ["bold", "italic", "strike", "code", "subscript", "superscript"] as const) {
      assert.ok(sharedToolbar.includes(EDITOR_SHORTCUTS[key].label), `${key} tooltip must read the shared label`);
    }
  } finally { shortcuts.forEach((shortcut, index) => Object.defineProperty(shortcut, "label", descriptors[index]!)); }
  assert.equal(shortcutLabel(EDITOR_SHORTCUTS.undo.binding, false), "Ctrl+Z");
  assert.equal(shortcutLabel(EDITOR_SHORTCUTS.redoAlternative.binding, true), "⌘Shift+Z");
  assert.equal(shortcutLabel("Mod-'", true), "⌘'");
});

test("property Apply uses the platform modifier and excludes composition and extra modifiers", () => {
  for (const mac of [false, true]) {
    const key = (overrides: Partial<KeyboardEvent>) => ({ key: "Enter", ctrlKey: !mac, metaKey: mac,
      shiftKey: false, altKey: false, isComposing: false, ...overrides }) as KeyboardEvent;
    assert.equal(PROPERTY_APPLY_SHORTCUT.matches(key({}), mac), true);
    for (const overrides of [{isComposing:true}, {shiftKey:true}, {altKey:true}, {ctrlKey:mac,metaKey:!mac},
      {ctrlKey:true,metaKey:true}, {ctrlKey:false,metaKey:false}, {key:"Process"}]) {
      assert.equal(PROPERTY_APPLY_SHORTCUT.matches(key(overrides), mac), false);
    }
    assert.equal(shortcutLabel(PROPERTY_APPLY_SHORTCUT.binding, mac), mac ? "⌘Enter" : "Ctrl+Enter");
  }
});

test("shell shortcuts follow characters and preserve layout-specific browser accelerators", () => {
  const key = (overrides: Partial<KeyboardEvent>) => ({ code: "Slash", key: "/", keyCode: 191, ctrlKey: true,
    metaKey: false, altKey: false, shiftKey: false, isComposing: false, ...overrides }) as KeyboardEvent;
  assert.equal(COMMAND_CENTER_SHORTCUT.matches(key({})), true);
  assert.equal(COMMAND_CENTER_SHORTCUT.matches(key({ ctrlKey: false, metaKey: true })), true);
  for (const modifiers of [{ctrlKey:true,metaKey:false}, {ctrlKey:false,metaKey:true}]) {
    const redo = (overrides: Partial<KeyboardEvent>) => EDITOR_SHORTCUTS.redoAlternative.matches(
      key({key:'Z',code:'KeyZ',keyCode:90,shiftKey:true,...modifiers,...overrides}));
    assert.equal(redo({}), true);
    for (const guard of [{shiftKey:false}, {isComposing:true}, {altKey:true}, {key:'q'}, {keyCode:81}]) {
      assert.equal(redo(guard), false);
    }
  }
  assert.equal(LINK_SHORTCUT.matches(key({ code: "Quote", key: "'", keyCode: 222 })), true);
  assert.equal(LINK_SHORTCUT.matches(key({ code: "Quote", key: "'", keyCode: 222, ctrlKey: false, metaKey: true })), true);
  assert.equal(COMMAND_CENTER_SHORTCUT.matches(key({ key: "-", keyCode: 189 })), false, "German zoom out");
  assert.equal(LINK_SHORTCUT.matches(key({ code: "Quote", key: "ä", keyCode: 222 })), false, "German umlaut");
  assert.equal(LINK_SHORTCUT.matches(key({ code: "Digit4", key: "'", keyCode: 52 })), false, "French tab 4");
  assert.equal(COMMAND_CENTER_SHORTCUT.matches(key({ code: "Digit7", shiftKey: true })), false, "German shifted slash");
  assert.equal(LINK_SHORTCUT.matches(key({ code: "Backslash", key: "'", keyCode: 220, shiftKey: true })), false, "German shifted apostrophe");
  assert.equal(COMMAND_CENTER_SHORTCUT.matches(key({ key: "／" })), false, "Full-width punctuation is a different character");
  for (const shortcut of [COMMAND_CENTER_SHORTCUT, LINK_SHORTCUT]) {
    const code = shortcut === COMMAND_CENTER_SHORTCUT ? "Slash" : "Quote";
    const character = code === "Slash" ? "/" : "'";
    const keyCode = code === "Slash" ? 191 : 222;
    const event = { code, key: character, keyCode };
    assert.equal(shortcut.matches(key({ ...event, isComposing: true })), false);
    assert.equal(shortcut.matches(key({ ...event, altKey: true })), false);
    assert.equal(shortcut.matches(key({ ...event, shiftKey: true })), false);
    assert.equal(shortcut.matches(key({ ...event, ctrlKey: false })), false);
    assert.equal(shortcut.matches(key({ ...event, code: "KeyL" })), true, "Visible character owns the binding");
    for (const opaque of ["Process", "Unidentified"]) {
      for (const imeCode of [0, 229, keyCode]) {
        assert.equal(shortcut.matches(key({ code, key: opaque, keyCode: imeCode })), true);
      }
      for (const reserved of [189, 187, 109, 107, 48, 52, 75, 76, 80]) {
        assert.equal(shortcut.matches(key({ code, key: opaque, keyCode: reserved })), false, "IME cannot mask a browser accelerator");
      }
      assert.equal(shortcut.matches(key({ code: "KeyL", key: opaque, keyCode: 229 })), false);
    }
  }
  for (const [shortcut, code, character, virtualKey] of [
    [REDO_SHORTCUT, "KeyY", "y", 89], [UNDO_SHORTCUT, "KeyZ", "z", 90],
  ] as const) {
    const matches = (overrides: Partial<KeyboardEvent>) => shortcut.matches(
      key({ code, key: "Process", keyCode: 229, ...overrides }), { opaqueOnly: true });
    for (const opaque of ["Process", "Unidentified"]) {
      for (const keyCode of [0, 229]) assert.equal(matches({ key: opaque, keyCode }), true);
    }
    for (const guard of [
      { key: character }, { key: "q" }, { keyCode: virtualKey }, { keyCode: 81 },
      { code: "KeyQ" }, { isComposing: true }, { altKey: true }, { shiftKey: true },
      { ctrlKey: false },
    ]) assert.equal(matches(guard), false, JSON.stringify(guard));
  }
});

test("tab preferences distinguish absent/empty memory and tolerate malformed or unavailable storage", () => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let saved: string | null = null;
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
      getItem: () => saved, setItem: (_key: string, value: string) => { saved = value; },
    } });
    assert.equal(readOpenTabs(), null);
    writeOpenTabs({ paths: [], activePath: null });
    assert.deepEqual(readOpenTabs(), { paths: [], activePath: null });
    for (const invalid of ["{broken", "[]", "null", '{"paths":false}']) {
      saved = invalid; assert.equal(readOpenTabs(), null);
    }
    saved = JSON.stringify({ paths: ["/a.md", 42, "", "/a.md", "/b.md"], activePath: "/missing.md" });
    assert.deepEqual(readOpenTabs(), { paths: ["/a.md", "/b.md"], activePath: null });
    writeOpenTabs({ paths: ["/a.md"], activePath: null, web: [
      { after: 0, url: "https://user:secret@example.org/" }, { after: 1, url: "https://example.org/", active: true },
    ] });
    assert.doesNotMatch(saved!, /user|secret/);
    const mixed = JSON.parse(saved!);
    saved = JSON.stringify({ ...mixed, web: [...mixed.web, null, { after: 1, url: "file:///doc" }, { after: -1, url: "https://example.org" }] });
    assert.deepEqual(readOpenTabs(), { paths: ["/a.md"], activePath: null, web: [
      { after: 0, url: "https://example.org/" }, { after: 1, url: "https://example.org/", active: true },
    ] });
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw Error("blocked"); } });
    assert.equal(readOpenTabs(), null);
    assert.doesNotThrow(() => writeOpenTabs({ paths: ["/a.md"], activePath: "/a.md" }));
  } finally {
    if (storage) Object.defineProperty(globalThis, "localStorage", storage); else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("collapsed section preferences contain only root paths and tolerate malformed or unavailable storage", () => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let saved: string | null = null;
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
      getItem: () => saved, setItem: (key: string, value: string) => {
        assert.equal(key, "litzio.collapsedFolderSections.v2"); saved = value;
      },
    } });
    assert.deepEqual(readCollapsedFolderSections(), []);
    writeCollapsedFolderSections(["/r", "C:\\docs"]);
    assert.deepEqual(JSON.parse(saved!), ["/r", "C:\\docs"]);
    assert.deepEqual(readCollapsedFolderSections(), ["/r", "C:\\docs"]);
    for (const invalid of ["{broken", "{}", "null"]) {
      saved = invalid; assert.deepEqual(readCollapsedFolderSections(), []);
    }
    saved = JSON.stringify(["/r", 42, "", "/r"]);
    assert.deepEqual(readCollapsedFolderSections(), ["/r"]);
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw Error("blocked"); } });
    assert.deepEqual(readCollapsedFolderSections(), []);
    assert.doesNotThrow(() => writeCollapsedFolderSections(["/r"]));
  } finally {
    if (storage) Object.defineProperty(globalThis, "localStorage", storage); else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("recent commands store only distinct command IDs and tolerate unavailable storage", () => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let saved = "{broken";
  let blocked = false;
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
      getItem: () => saved, setItem: (_: string, value: string) => {
        if (blocked) throw Error("blocked");
        saved = value;
      },
    } });
    assert.deepEqual(recentCommands(), []);
    for (const id of ["read", "save", "undo", "redo", "settings", "screen:example:home", "undo", "file:/docs/sample.md"]) rememberCommand(id);
    assert.deepEqual(JSON.parse(saved), ["undo", "screen:example:home", "settings", "redo", "save"]);
    blocked = true;
    rememberCommand("reload");
    assert.deepEqual(recentCommands(), []);
    blocked = false;
    rememberCommand("reload");
    assert.equal(recentCommands()[0], "reload");
  } finally {
    if (storage) Object.defineProperty(globalThis, "localStorage", storage); else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

const visibleItems = (items: CommandCenterItem[], query: string) =>
  commandCenterResults(items, query).groups.flatMap(group => group.items);

test("command center searches document paths and translated commands, with an explicit command-only prefix", () => {
  const items: CommandCenterItem[] = [
    { id: "document", kind: "document", label: "save-guide.md", detail: "C:/guides/문서/save-guide.md", icon: FileText, run() {} },
    { id: "save", kind: "command", label: "저장", keywords: ["save"], disabled: true, icon: FileText, run() {} },
    { id: "copy", kind: "command", label: "Copy path", keywords: ["경로 복사"], icon: FileText, run() {} },
  ];
  const ids = (query: string) => visibleItems(items, query).map(item => item.id);
  const pages: CommandCenterItem[] = [{ id: "guide", kind: "web", label: "저장", icon: FileText, run() {} }];
  const withPages = (query: string) => commandCenterResults(items, query, { pages }).groups.flatMap(g => g.items.map(item => item.id));
  assert.deepEqual(withPages(""), ids(""));
  assert.deepEqual(withPages("> 저장"), ["save"]);
  assert.deepEqual(withPages("wjwkd"), ["save", "guide"]);
  assert.deepEqual(withPages("저자"), ["save", "guide"]);
  assert.deepEqual(ids("SAVE"), ["document", "save"]);
  assert.deepEqual(ids("> SAVE"), ["save"]);
  assert.deepEqual(ids("저장"), ["save"]);
  assert.deepEqual(ids("문서 GUIDE"), ["document"]);
  assert.deepEqual(ids("> 경로 복사"), ["copy"]);
  assert.deepEqual(ids("unknown"), []);
  assert.equal(visibleItems(items, "> save")[0]?.disabled, true);
  // Hangul typed in English mode matches by jamo anywhere, only when the query finds nothing.
  assert.deepEqual(ids("wjwkd"), ["save"]);
  assert.deepEqual(ids("> qhr"), ["copy"]);
  assert.deepEqual(ids("anstj"), ["document"]);
  assert.deepEqual(ids("Qhr"), []);
  assert.deepEqual(ids("copy"), ["copy"]);
  // Hangul still being composed matches by jamo the same way.
  assert.deepEqual(ids("저자"), ["save"]);
  assert.deepEqual(ids("> 경로 보"), ["copy"]);
  assert.deepEqual(ids("저"), ["save"]);
  // A lone jamo is a compatibility letter, which NFKC would turn into a different (conjoining) one.
  const web: CommandCenterItem[] = [{ id: "web", kind: "command", label: "웹 페이지 열기", icon: FileText, run() {} }];
  for (const query of ["ㅇ", "우", "웨", "웹", "웹 ㅍ", "> ㅇ", "dnpq", "ｄｎｐｑ"]) {
    assert.deepEqual(visibleItems(web, query).map(item => item.id), ["web"], query);
  }
  const ranked: CommandCenterItem[] = [
    { id: "path", kind: "file", label: "guide.md", detail: "C:/settings/guide.md", icon: FileText, run() {} },
    { id: "refresh", kind: "command", label: "Refresh all folders", detail: "C:/settings", icon: FileText, run() {} },
    { id: "alias", kind: "command", label: "설정", keywords: ["settings"], icon: FileText, run() {} },
    { id: "settings", kind: "command", label: "Settings", icon: FileText, run() {} },
    { id: "document-settings", kind: "command", label: "Document settings…", icon: FileText, run() {} },
    { id: "named-file", kind: "document", label: "settings.md", icon: FileText, run() {} },
  ];
  const order = (query: string) => visibleItems(ranked, query).map(item => item.id);
  assert.deepEqual(order("ＳＥＴＴＩＮＧＳ"), ["named-file", "settings", "document-settings", "alias", "refresh", "path"]);
  assert.deepEqual(order("> settings"), ["settings", "document-settings", "alias", "refresh"]);
  assert.deepEqual(order(""), ["refresh", "alias", "settings", "document-settings"]);
  const korean: CommandCenterItem[] = [
    ...Array.from({ length: 52 }, (_, n) => ({ ...items[0]!, id: String(n), label: n + ".md", detail: "설정 자료" })),
    { ...items[1]!, id: "as", label: "다른 이름으로 저장…" }, items[1]!,
    { ...items[1]!, id: "prefix", label: "저장 전 변경" },
    { ...items[1]!, id: "settings", label: "설정…" },
  ];
  const found = commandCenterResults(korean, "설정");
  assert.equal(found.total, 53);
  assert.deepEqual(found.groups.map(g => [g.kind, g.items.length]), [["command", 1], ["path", 49]]);
  for (const query of ["저장", "wjwkd"]) {
    assert.deepEqual(visibleItems(korean, query).map(item => item.id), ["save", "prefix", "as"]);
  }
  const docs = korean.slice(0, 52).map(item => ({ ...item, label: "설정 계획.md" }));
  docs[51]!.openTab = true;
  const limited = commandCenterResults([...docs, ...korean.slice(52)], "설정");
  assert.deepEqual(limited.groups.map(g => [g.kind, g.items[0]!.id, g.items.length]), [["command", "settings", 1], ["document", "51", 49]]);
  docs[0]!.label = "설정.md";
  const tied = commandCenterResults([...docs, ...korean.slice(52)], "설정");
  assert.deepEqual(tied.groups.map(g => [g.kind, g.items.length]), [["document", 50]]);
  assert.deepEqual(tied.groups[0]!.items.slice(0, 2).map(item => item.id), ["0", "51"]);
  assert.deepEqual(commandCenterResults(items, ">", { recent: ["missing", "save", "copy"] }).groups.map(g => [g.kind, g.items[0]!.id]),
    [["recent", "copy"], ["command", "save"]]);
  assert.equal(commandCenterResults(docs.map(item => ({ ...item, kind: "command", icon: FileText })), "").groups[0]!.items.length, 52);
  assert.deepEqual(order(">"), ["refresh", "alias", "settings", "document-settings"]);
});

test("the command center matches conversations by name and excludes them from command-only results", () => {
  const items: CommandCenterItem[] = [
    { id: "review", kind: "conversation", label: "문서 검토", state: "working", detail: "Copy path", run() {} },
    { id: "copy", kind: "command", label: "Copy path", icon: FileText, run() {} },
  ];
  const ids = (query: string) => visibleItems(items, query).map(item => item.id);
  assert.deepEqual(ids("rjaxh"), ["review"]);
  assert.deepEqual(ids("Copy path"), ["copy"]);
  assert.deepEqual(ids("> 문서 검토"), []);
});

test("bundled languages cover keys and interpolation parameters without relying on fallback", () => {
  assert.equal(i18n.getResource("en", "translation", "ultra"), "ultra");
  assert.equal(i18n.getResource("ko", "translation", "ultra"), "극히 높음");
  assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort());
  const parameters = (text: string) => [...new Set([...text.matchAll(/{{([^}]+)}}/g)].map(match => match[1]))].sort();
  for (const key of Object.keys(en) as (keyof typeof en)[]) {
    assert.ok(ko[key].trim(), key);
    assert.deepEqual(parameters(ko[key]), parameters(en[key]), key);
    assert.equal(i18n.getResource("ko", "translation", key), ko[key], key);
  }
});

test("field errors translate Core label syntax while preserving unknown details", async () => {
  const examples = [
    [labelError(" bad"), "레이블 앞뒤에 공백을 넣을 수 없습니다."],
    [labelError("bad\nlabel"), "레이블에 줄바꿈을 넣을 수 없습니다."],
    [targetLabelError("절"), "절 레이블은 영문자, 숫자 또는 | @ < > * . / _ - + : 문자 1~100자로 입력하세요."],
    ["External validation detail", "External validation detail"],
  ];
  const refusals = [
    ["label-conflict", "이 레이블은 이미 다른 대상에 사용 중입니다. 제목의 자동 ID도 중복될 수 없습니다."],
    ["invalid-label", "이 레이블은 참조 대상을 지정할 수 없습니다. 다른 레이블을 입력하세요."],
    ["invalid-reference", "레이블과 참조의 연결을 보존할 수 없습니다. 레이블과 참조 대상을 확인하세요."],
  ] as const;
  // Select messages by the existing Core code even when the technical reason changes.
  const messages = refusals.map(([code]) => labelPropertyError(new DocumentDiagnosticError(code, "technical detail")));
  try {
    for (const language of ["ko", "en"]) {
      await i18n.changeLanguage(language);
      for (const [index, message] of messages.entries()) {
        const text = messageText(message);
        assert.notEqual(text, "technical detail");
        if (language === "ko") assert.equal(text, refusals[index][1]);
      }
      assert.equal(labelPropertyError(new Error("Unknown refusal")), "Unknown refusal");
      for (const [message, korean] of examples) {
        assert.ok(message);
        assert.equal(fieldErrorText(message), language === "ko" ? korean : message);
      }
    }
  } finally { await i18n.changeLanguage("en"); }
});

test("accent preference defaults safely and remembers only a validated preset", () => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map<string, string>();
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
      getItem: (key: string) => values.get(key), setItem: (key: string, value: string) => values.set(key, value),
    } });
    assert.equal(readAccentColor(), "indigo");
    for (const color of ACCENT_COLORS) {
      assert.equal(writeAccentColor(color), true);
      assert.equal(values.get(ACCENT_COLOR_KEY), color);
      assert.equal(readAccentColor(), color);
    }
    values.set(ACCENT_COLOR_KEY, "unrecognized");
    assert.equal(readAccentColor(), "indigo");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw Error("blocked"); } });
    assert.equal(readAccentColor(), "indigo");
    assert.equal(writeAccentColor("teal"), false);
  } finally {
    if (storage) Object.defineProperty(globalThis, "localStorage", storage); else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("language preference uses an explicit choice before the preferred language and tolerates unavailable storage", () => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const navigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const values = new Map<string, string>();
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
      getItem: (key: string) => values.get(key), setItem: (key: string, value: string) => values.set(key, value),
    } });
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { languages: ["ko-KR", "en-US"] } });
    assert.equal(readUiLanguage(), "ko");
    assert.equal(writeUiLanguage("en"), true);
    assert.equal(readUiLanguage(), "en");
    values.set(UI_LANGUAGE_KEY, "invalid");
    assert.equal(readUiLanguage(), "ko");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw Error("blocked"); } });
    assert.equal(readUiLanguage(), "ko");
    assert.equal(writeUiLanguage("en"), false);
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { languages: ["fr-FR", "ko-KR"] } });
    assert.equal(readUiLanguage(), "en");
  } finally {
    if (storage) Object.defineProperty(globalThis, "localStorage", storage); else Reflect.deleteProperty(globalThis, "localStorage");
    if (navigator) Object.defineProperty(globalThis, "navigator", navigator); else Reflect.deleteProperty(globalThis, "navigator");
  }
});

test("translated messages and commands follow language changes while operation identities stay stable", async () => {
  const message: UiMessage = { key: "Source view unavailable: {{reason}}", values: { reason: "RAW <detail>" } };
  try {
    await i18n.changeLanguage("ko");
    assert.equal(messageText(message), "소스 보기를 사용할 수 없습니다: RAW <detail>");
    assert.equal(i18n.t("recoveryCount", { count: 2 }), "2개 · 10일 보관");
    for (const query of ["제목", "heading"]) assert.ok(filterInsertCommands(query).some(item => item.id === "heading-2"));
    assert.equal(filterInsertCommands("heading").find(item => item.id === "heading-2")?.label, "제목 2");
    const html = renderToStaticMarkup(<TooltipProvider><DocumentActions documentPath="test.md" status="saving" unsaved
      view="visual" onViewChange={() => {}} saveDisabled onSave={() => {}} /></TooltipProvider>);
    assert.match(html, /data-operation="saving"/);
    assert.match(html, /저장 중…/);
    assert.match(html, /data-testid="save"/);
    await i18n.changeLanguage("en");
    assert.equal(messageText(message), "Source view unavailable: RAW <detail>");
    assert.equal(i18n.t("recoveryCount", { count: 1 }), "1 record · Kept for 10 days");
    assert.equal(i18n.t("recoveryCount", { count: 2 }), "2 records · Kept for 10 days");
    assert.ok(filterInsertCommands("그림").some(item => item.id === "figure"));
  } finally { await i18n.changeLanguage("en"); }
});

const noop = () => {};
const pinnedItem = { id: "workflows", label: "Workflows", icon: null, active: true, run: noop };
const PATH = String.raw`C:\docs\guide.md`;

test("tabs use Host paths, choose the right then left neighbour, and leave an inactive close alone", () => {
  const tabs = [{ id: "a", path: "C:/a/guide.md" }, { id: "b", path: "C:/b/guide.md" }, { id: "c", path: "C:/c/readme.md" }];
  assert.equal(openedTab(tabs, "C:/b/guide.md"), tabs[1]);
  assert.equal(openedTab(tabs, "C:/b/../b/guide.md"), undefined, "normalization is the Host's job");
  assert.equal(activeAfterClose(tabs, "b", "b"), "c");
  assert.equal(activeAfterClose(tabs, "c", "c"), "b");
  assert.equal(activeAfterClose(tabs, "a", "b"), "a");
  assert.equal(activeAfterClose([tabs[0]!], "a", "a"), null);
});

test("screen tabs match the screen and entry path regardless of how the file was opened", () => {
  const main = { plugin: "fixture.circuit", id: "main", title: "회로" } as const;
  const waveform = { ...main, id: "waveform", title: "파형" };
  const file = { path: "/pfc/buck.circuit", actionId: SCREEN_OPEN_WITHOUT_ACTION };
  const tabs = [
    { screen: main },
    { screen: main, fileTarget: { ...file, actionId: "open" } },
    { screen: waveform, fileTarget: { ...file, path: "/llc/buck.circuit" } },
    { screen: { ...waveform, plugin: "fixture.other" }, fileTarget: file },
    { screen: waveform, fileTarget: file },
  ];
  assert.equal(findScreenTab(tabs, screenTarget(main)), tabs[0]);
  assert.equal(findScreenTab(tabs, screenTarget(main, file)), tabs[1]);
  assert.equal(findScreenTab(tabs, screenTarget(waveform, file)), tabs[4]);
  assert.equal(findScreenTab(tabs, screenTarget(waveform, { ...file, path: "/missing/buck.circuit" })), undefined);
});

test("same-named files use enough of their parent folders to distinguish them", () => {
  assert.deepEqual(tabNames([{ path: "C:\\one\\guide.md" }, { path: "C:\\two\\guide.md" }, { path: "/readme.md" }]),
    ["guide.md — one", "guide.md — two", "readme.md"]);
  assert.deepEqual(tabNames([{ path: "/a/docs/guide.md" }, { path: "/b/docs/guide.md" }]),
    ["guide.md — a/docs", "guide.md — b/docs"]);
  const [fileName] = tabNames([{ path: "/pfc/buck.circuit" }, { path: "/llc/buck.circuit" }]);
  assert.equal(screenFileTabTitle({ id: "main", title: "회로" }, fileName!), "buck.circuit — pfc");
  assert.equal(screenFileTabTitle({ id: "waveform", title: "파형" }, fileName!), "파형 · buck.circuit — pfc");
  // The label keeps the folder apart from the name, so the name can give way to it.
  assert.deepEqual(tabLabels([{ path: "C:\\one\\guide.md" }, { path: "C:\\two\\guide.md" }, { path: "/readme.md" }]),
    [{ name: "guide.md", folder: "one" }, { name: "guide.md", folder: "two" }, { name: "readme.md" }]);
  const allTabs = [{ id: "a", path: "/one/guide.md", dirty: false }, { id: "b", path: "/two/guide.md", dirty: false }];
  for (const tab of allTabs) {
    const group = renderToStaticMarkup(<DocumentTabs tabs={[tab]} allTabs={allTabs} active={tab.id} disabled={false} onActivate={() => {}} onClose={() => {}} />);
    assert.ok(group.includes(`aria-label="guide.md — ${tab.id === "a" ? "one" : "two"}"`), "Same-named files remain distinguishable across groups");
  }
});

test("the TopBar location names folders from the chosen folder down, else only the document's own", () => {
  assert.deepEqual(documentLocation(String.raw`C:\work\docs\guides\guide.md`, String.raw`C:\work\docs`), ["docs", "guides"]);
  assert.deepEqual(documentLocation(String.raw`C:\work\docs\index.md`, String.raw`C:\work\docs\\`), ["docs"]);
  assert.deepEqual(documentLocation(String.raw`C:\work\docs-old\index.md`, String.raw`C:\work\docs`), ["docs-old"]);
  assert.deepEqual(documentLocation("/srv/notes/a.md"), ["notes"]);
  assert.deepEqual(documentLocation(""), []);
});

test("pending work includes every tab and opening before a tab exists", () => {
  const clean = { pendingWork: () => null };
  for (const reason of ["unsaved", "draft", "saving", "source", "asset", "opening"]) {
    assert.equal(allTabsPendingWork([clean, { pendingWork: () => reason }, clean], false), reason);
  }
  assert.equal(allTabsPendingWork([clean, clean], false), null);
  assert.equal(allTabsPendingWork([], false), null);
  assert.match(allTabsPendingWork([], true)!, /opening/);
});
test("document session lifetime rejects delayed completions after replacement or disposal, independently of other sessions", async () => {
  const first = createDocumentSessionLifetime();
  const second = createDocumentSessionLifetime();
  const oldEditor = first.capture();
  const otherEditor = second.capture();
  let complete!: () => void;
  const response = new Promise<void>(resolve => { complete = resolve; });
  const completed: string[] = [];
  const oldCompletion = response.then(() => { if (oldEditor()) completed.push("old"); });
  const otherCompletion = response.then(() => { if (otherEditor()) completed.push("other"); });
  first.replace();
  const replacement = first.capture();
  complete();
  await Promise.all([oldCompletion, otherCompletion]);
  assert.deepEqual(completed, ["other"]);
  assert.equal(replacement(), true);

  first.dispose();
  assert.equal(replacement(), false);
  // React StrictMode may set the hook up again; retired callbacks stay retired.
  first.activate();
  assert.equal(oldEditor(), false);
  assert.equal(replacement(), false);
  assert.equal(first.capture()(), true);
  assert.equal(otherEditor(), true);
});

test("only the latest document read can open a session, without retiring its current editor on failure", () => {
  const session = createDocumentSessionLifetime();
  const editor = session.capture();
  const olderRead = session.beginOpen();
  const newerRead = session.beginOpen();
  assert.equal(olderRead(), false);
  assert.equal(newerRead(), true);
  // A failed Open leaves the current editor, its callbacks and drafts usable.
  assert.equal(editor(), true);
  session.replace();
  assert.equal(newerRead(), false);
  assert.equal(editor(), false);
});

test("restricted Host recent folders hide other roots, parent traversal and prefix siblings", () => {
  const recent = ["C:\\docs", "c:/DOCS/sub", "C:\\docs-other", "C:\\docs\\..\\private", "/srv/docs/a", "/srv/Docs/b"];
  assert.deepEqual(visibleRecentFolders(recent), recent);
  assert.deepEqual(visibleRecentFolders(recent, ["C:\\docs", "/srv/docs"]), ["C:\\docs", "/srv/docs/a"]);
  assert.deepEqual(visibleRecentFolders(recent, []), []);
});

test("document path splits for display without changing the address", () => {
  assert.deepEqual(splitDocumentPath("C:\\docs\\guide.md"), { directory: "C:\\docs\\", name: "guide.md" });
  assert.deepEqual(splitDocumentPath("/tmp/a/b.md"), { directory: "/tmp/a/", name: "b.md" });
  assert.deepEqual(splitDocumentPath("b.md"), { directory: "", name: "b.md" });
  assert.equal(unquotePath('  "C:\\문서\\가이드.md"  '), "C:\\문서\\가이드.md");
  assert.equal(unquotePath(" /tmp/my docs/ "), "/tmp/my docs/");
  assert.equal(unquotePath('"unfinished'), '"unfinished');
});

test("a child stays in the selected Host folder when its POSIX name contains a backslash", () => {
  const file = "draft.md";
  assert.equal(childPath("/work/docs/", file), "/work/docs/draft.md");
  assert.equal(childPath("C:\\work", file), "C:\\work\\draft.md");
  assert.equal(childPath("\\\\server\\share\\", file), "\\\\server\\share\\draft.md");
  assert.equal(childPath("//server/share\\docs", file), "//server/share\\docs\\draft.md");
  for (const folder of ["/work/run\\new", "/work/run\\"]) {
    assert.equal(childPath(folder, file), folder + "/" + file);
    assert.equal(childPath(folder, ""), folder + "/");
    assert.equal(childPath(folder + "/", file), folder + "/" + file);
    assert.equal(folderPath(folder + "/"), folder);
  }
});

test("Activity order appends new screens and preserves disabled plugin slots across moves", () => {
  const saved = ["b", "missing", "a"];
  const screens = ["a", "b", "d", "c"];
  assert.deepEqual(activityOrder(saved, screens).visible, ["b", "a", "d", "c"]);
  const moved = activityOrder(saved, screens, { from: 0, to: 2 });
  assert.deepEqual(moved.visible, ["a", "d", "b", "c"]);
  assert.deepEqual(activityOrder(moved.saved, [...screens, "missing"]).visible, ["a", "missing", "d", "b", "c"]);
});

test("an unreadable recovery store still shows guidance without records", () => {
  const list = renderToStaticMarkup(<RecoveryList records={[]} unavailable onReview={noop} />);
  assert.match(list, /Local recovery records could not be read/);
  assert.doesNotMatch(list, /<ul/);
});

test("Desktop recovery opens once at startup, waits for a diagnosis and closes on connection", () => {
  const failure = { kind: "blocked" } as const;
  assert.equal(recoveryState("startup", undefined, false), "startup");
  assert.equal(recoveryState("startup", failure, false), failure);
  assert.equal(recoveryState("closed", failure, false), "closed");
  assert.equal(recoveryState("startup", failure, true), "closed");
  assert.equal(recoveryState("requested", undefined, true), "requested");
  assert.equal(recoveryState("requested", failure, true), failure);
  assert.equal(recoveryState(failure, undefined, false), failure);
  assert.equal(recoveryState(failure, null, true), "closed");
  const pending = () => true;
  assert.equal(connectionMessage(failure, () => false).showCopyAdvice, false);
  assert.equal(connectionMessage(failure, pending).showCopyAdvice, true);
  assert.equal(connectionMessage({ kind: "unconfirmed" }, pending).showCopyAdvice, true);
  for (const [problem, explanation] of [
    ["Daemon startup failed: listen EADDRINUSE", "port that"],
    ["Daemon startup failed", "could not be started"],
    ["Daemon protocol mismatch", "incompatible"],
    ["fetch failed", "Could not connect"],
    ["Cannot verify daemon ownership.", "Could not connect"],
    ["Daemon records changed", "Could not connect"],
    ["", "Could not connect"],
  ] as const) {
    const other = { kind: "other", problem } as const;
    const message = connectionMessage(other, pending);
    assert.ok(en[message.key].includes(explanation));
    assert.ok(ko[message.key].includes("PC를 다시 시작"));
    assert.equal(message.showCopyAdvice, true);
    assert.equal(connectionMessage(other, () => false).showCopyAdvice, false);
  }
  assert.equal(connectionMessage({ kind: "other", problem: "Daemon no longer stalled." }, pending).showCopyAdvice, false);
  assert.equal(connectionMessage({ kind: "other", instance: "stalled" }, pending).showCopyAdvice, false);
});

test("sidebar without a folder offers only Open folder, and the Activity bar toggles it", () => {
  const open = renderToStaticMarkup(<Sidebar onCreate={async () => undefined} onWidth={() => {}} onRenameFile={async () => ""} onDeleteItem={async () => {}} fileActionsDisabled={false} isFileDirty={() => false} open documentPath={PATH} onOpenFolder={noop} />);
  assert.match(open, />Explorer</);
  assert.match(open, /<button\b(?=[^>]*aria-label="Open folder…")(?=[^>]*title="Open folder…")/);
  assert.doesNotMatch(open, /Open file…/);
  assert.doesNotMatch(open, /data-testid="folder"/);
  // No app-level full-path New and no second listing of the open document; TopBar names it.
  assert.doesNotMatch(open, />New</);
  assert.doesNotMatch(open, /aria-current/);
  assert.doesNotMatch(open, /sidebar-tools|sidebar-display|aria-label="Display"/);
  // The Explorer panel has no toggle or footer of its own; the Activity bar owns them.
  assert.doesNotMatch(open, /Collapse Explorer|Expand Explorer|aria-label="Settings"/);
  const collapsed = renderToStaticMarkup(<Sidebar onCreate={async () => undefined} onWidth={() => {}} onRenameFile={async () => ""} onDeleteItem={async () => {}} fileActionsDisabled={false} isFileDirty={() => false} open={false} documentPath={PATH} onOpenFolder={noop} />);
  assert.doesNotMatch(collapsed, /Open file…|Litzio/);
  assert.match(collapsed, /id="sidebar-files"[^>]*hidden/);
  assert.doesNotMatch(collapsed, /sidebar-tools|sidebar-display|aria-label="Display"/);
  const bar = (explorerOpen: boolean, withScreen = false) => renderToStaticMarkup(<ActivityBar hasUnsavedWork={() => false} explorerOpen={explorerOpen} onExplorer={noop} explorerRef={{ current: null }} plugins={{ open: false, ref: { current: null }, onToggle: noop }} pinnedItems={[pinnedItem]}
    items={withScreen ? [{ plugin: "sample", id: "sample", label: "Sample", icon: null, active: false, run: noop }] : []}
    theme="light" onThemeChange={noop} onSettings={noop} settingsActive={false} />);
  assert.match(bar(true), /activity-bar-separator/);
  const top = bar(true, true).split('class="activity-bar-separator"')[0]!;
  assert.deepEqual([...top.matchAll(/data-activity-id="([^"]+)"/g)].map(match => match[1]), ["explorer", "plugins"]);
  assert.match(bar(true), /<button\b(?=[^>]*aria-label="Workflows")(?=[^>]*aria-current="page")(?![^>]*aria-(expanded|controls)=)/);
  assert.match(bar(true), /<button\b(?=[^>]*aria-label="Collapse Explorer")(?=[^>]*aria-controls="sidebar-files")(?=[^>]*aria-expanded="true")/);
  assert.match(bar(false), /<button\b(?=[^>]*aria-label="Expand Explorer")(?=[^>]*aria-controls="sidebar-files")(?=[^>]*aria-expanded="false")/);
  assert.match(bar(false), /<button\b(?=[^>]*aria-label="Settings")/);
});

test("sidebar folder is a tree under the chosen folder that marks the open document once", () => {
  const listing = (path: string, entries: FolderEntry[]) => ({ root: String.raw`C:\docs`, path, entries });
  const root = listing(String.raw`C:\docs`, [
    { name: "guides", kind: "folder", path: String.raw`C:\docs\guides` },
    { name: "specs", kind: "folder", path: String.raw`C:\docs\specs` },
    { name: "guide.md", kind: "document", path: String.raw`C:\docs\guide.md` },
  ]);
  const guides = listing(String.raw`C:\docs\guides`, [
    { name: "guide.md", kind: "document", path: String.raw`C:\docs\guides\guide.md` },
  ]);
  const folder = {
    root: String.raw`C:\docs`,
    sectionExpanded: true,
    nodes: new Map([[root.path, root], [guides.path, guides]]),
    expanded: new Set([guides.path]),
    pending: new Map(),
  };
  const html = renderToStaticMarkup(
    <Sidebar onCreate={async () => undefined} onWidth={() => {}} onRenameFile={async () => ""} onDeleteItem={async () => {}} fileActionsDisabled={false} isFileDirty={() => false} open documentPath={String.raw`C:\docs\guides\guide.md`} folders={[folder]} onOpenFolder={noop} onNewDocument={noop} />,
  );
  assert.match(html, /title="C:\\docs"/);
  assert.match(html, />docs</);
  assert.match(html, /role="tree"/);
  assert.doesNotMatch(html, />New document…<\/button>/, "Opened folders have no duplicate New document row");
  assert.match(html, /<button\b(?=[^>]*aria-label="Collapse folder docs")(?=[^>]*aria-expanded="true")(?=[^>]*aria-controls="[^"]+")/);
  assert.match(html, /<li\b(?=[^>]*role="treeitem")(?=[^>]*aria-level="1")(?=[^>]*aria-expanded="true")[^>]*title="C:\\docs\\guides"/);
  assert.match(html, /<li\b(?=[^>]*role="treeitem")(?=[^>]*aria-level="2")(?=[^>]*aria-current="page")[^>]*title="C:\\docs\\guides\\guide.md"/);
  assert.match(html, /<li\b(?=[^>]*aria-expanded="false")[^>]*title="C:\\docs\\specs"/);
  assert.equal(html.match(/aria-current="page"/g)?.length, 1, "the open document, not the other guide.md");
  // One tab stop, on the open document.
  assert.equal(html.match(/<li\b(?=[^>]*role="treeitem")(?=[^>]*tabindex="0")/g)?.length, 1);
  assert.doesNotMatch(html, /Up to/);
  // The heading action uses this opened folder.
  assert.match(html, /<button\b(?=[^>]*aria-label="New document…")(?=[^>]*title="New document…")[^>]*>/);
  assert.doesNotMatch(html, /<button\b[^>]*aria-label="New folder"/, "New folder belongs in the menu, leaving more root-name space");
  // More actions collects folder creation/opening/refresh/close; no duplicate Open button is shown.
  assert.match(html, /<button\b(?=[^>]*aria-label="More actions")(?=[^>]*aria-haspopup="menu")[^>]*>/);
  assert.doesNotMatch(html, /data-testid="sidebar-empty"|>Open file…<|>Close folder</);
  const empty = listing(String.raw`C:\docs`, []);
  const top = renderToStaticMarkup(
    <Sidebar onCreate={async () => undefined} onWidth={() => {}} onRenameFile={async () => ""} onDeleteItem={async () => {}} fileActionsDisabled={false} isFileDirty={() => false} open documentPath={PATH} folders={[{ ...folder, nodes: new Map([[empty.path, empty]]), expanded: new Set() }]}
      onOpenFolder={noop} />,
  );
  assert.match(top, /No files or folders/);
  const collapsed = renderToStaticMarkup(
    <Sidebar onCreate={async () => undefined} onWidth={() => {}} onRenameFile={async () => ""} onDeleteItem={async () => {}} fileActionsDisabled={false} isFileDirty={() => false} open documentPath={PATH} folders={[{ ...folder, sectionExpanded: false }]}
      onOpenFolder={noop} />,
  );
  assert.match(collapsed, /<ul\b(?=[^>]*role="tree")(?=[^>]*hidden)/);
  assert.match(collapsed, /aria-label="Expand folder docs"/);

  // Files are listed by name without a document admission hint.
  const mixed = listing(String.raw`C:\docs`, [
    { name: "plain.txt", kind: "document", path: String.raw`C:\docs\plain.txt` },
    { name: "plain.md", kind: "document", path: String.raw`C:\docs\plain.md` },
    { name: "note.md", kind: "document", path: String.raw`C:\docs\note.md` },
    ...["a.json", "b.YAML", "c.yml", "d.xml", "e.toml", "f.ini", "g.log"].map(name => ({ name, kind: "document" as const, path: String.raw`C:\docs` + "\\" + name })),
  ]);
  const marked = renderToStaticMarkup(
    <Sidebar onCreate={async () => undefined} onWidth={() => {}} onRenameFile={async () => ""} onDeleteItem={async () => {}} fileActionsDisabled={false} isFileDirty={() => false} open documentPath={PATH} folders={[{ ...folder, nodes: new Map([[mixed.path, mixed]]), expanded: new Set() }]}
      onOpenFolder={noop} />,
  );
  assert.match(marked, /plain\.txt/);
  assert.match(marked, /plain\.md/);
  assert.match(marked, /note\.md/);
  const icons = [...marked.matchAll(/--tree-file-color:var\(--id-color-explorer-file-(\w+)\)[^>]*>.*?sidebar-tree-name">([^<]+)</g)].map(match => `${match[2]}:${match[1]}`);
  assert.deepEqual(icons.toSorted(), ["a.json:code", "b.YAML:code", "c.yml:code", "d.xml:code", "e.toml:other", "f.ini:other", "g.log:other", "note.md:document", "plain.md:document", "plain.txt:other"]);
  assert.doesNotMatch(marked, /data-foreign|Not a Litzio document/);
  try {
    void i18n.changeLanguage("ko");
    const localized = renderToStaticMarkup(
      <Sidebar onCreate={async () => undefined} onWidth={() => {}} onRenameFile={async () => ""} onDeleteItem={async () => {}} fileActionsDisabled={false} isFileDirty={() => false} open documentPath={PATH} folders={[{ ...folder, nodes: new Map([[mixed.path, mixed]]), expanded: new Set() }]}
        onOpenFolder={noop} />,
    );
    assert.match(localized, /title="C:\\docs\\plain.txt"/);
    assert.doesNotMatch(localized, /Litzio 문서가 아님/);
    assert.match(localized, /aria-label="docs 폴더 접기"/);
  } finally { void i18n.changeLanguage("en"); }
});

test("without a chosen folder, recent folders list again with one click", () => {
  const recent = [String.raw`C:\work\docs`, "/srv/notes/"];
  const html = renderToStaticMarkup(
    <Sidebar onCreate={async () => undefined} onWidth={() => {}} onRenameFile={async () => ""} onDeleteItem={async () => {}} fileActionsDisabled={false} isFileDirty={() => false} open documentPath={PATH} onOpenFolder={noop} recent={recent} onOpenRecent={noop} />,
  );
  assert.match(html, /<button\b(?=[^>]*title="C:\\work\\docs")[^>]*>.*?>docs</);
  assert.match(html, /<button\b(?=[^>]*title="\/srv\/notes\/")[^>]*>.*?>notes</);
  // No recent list without a way to open one.
  assert.doesNotMatch(renderToStaticMarkup(<Sidebar onCreate={async () => undefined} onWidth={() => {}} onRenameFile={async () => ""} onDeleteItem={async () => {}} fileActionsDisabled={false} isFileDirty={() => false} open documentPath={PATH} onOpenFolder={noop} recent={recent} />), /Recent/);
});

test("document panel offers navigation lists, and the TopBar Outline toggle shows whether it is open", () => {
  const outline = createOutlineStore();
  outline.set({ items: [{ index: 0, level: 1, text: "Intro" }, { index: 2, level: 2, text: "Detail" }], current: 1, tables: { items: [], current: -1 }, figures: { items: [], current: -1 } });
  const panel = renderToStaticMarkup(<DocumentPanel onWidth={() => {}} overlay={false} outline={outline} onSelectItem={noop} onClose={noop} />);
  assert.match(panel, />Outline</);
  assert.doesNotMatch(panel, /aria-label="Hide outline"/);
  assert.match(panel, /data-testid="outline"/);
  const currentText = panel.match(/<button\b[^>]*aria-current="location"[^>]*>([\s\S]*?)<\/button>/)?.[1];
  assert.equal(currentText?.replace(/<[^>]+>/g, ""), "Detail");
  assert.match(panel, /role="tablist"/);
  assert.match(panel, /aria-controls="document-panel-list-tables"/);
  assert.match(panel, />Tables</);
  assert.match(panel, />Figures</);
  for (const open of [true, false]) {
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <DocumentActions documentPath={PATH} status="ready" view="visual" onViewChange={noop} saveDisabled={false} onSave={noop}
          outline={open} onToggleOutline={noop} />
      </TooltipProvider>,
    );
    assert.match(html, new RegExp(`<button\\b(?=[^>]*aria-label="Outline")(?=[^>]*aria-pressed="${open}")[^>]*>`));
  }
});

test("document settings summarizes current values and readonly has no editable controls", () => {
  const props = {status: null, onStatusChange: noop, expanded: false, onExpandedChange: noop, readOnly: false, disabled: false, headingNumbering: true,
    referenceTemplates: {figure: "Fig. %s", table: "Table %s", equation: "(%s)"}, bibliography: ["refs.bib"],
    onToggleHeadingNumbering: noop, onReferenceStyleChange: noop, onConnectBibliography: noop};
  const html = renderToStaticMarkup(<DocumentSettings numberingMode="automatic" onNumberingModeChange={() => {}} {...props} />);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /Numbered headings · Automatic captions · Concise references · refs.bib/);
  const readonly = renderToStaticMarkup(<DocumentSettings numberingMode="automatic" onNumberingModeChange={() => {}} {...props} readOnly />);
  assert.doesNotMatch(readonly, /aria-expanded=|<input|<button|<select/);
  const reviewed = renderToStaticMarkup(<DocumentSettings {...props} status="review" readOnly numberingMode="automatic" onNumberingModeChange={noop} />);
  assert.match(reviewed, /In review/);
  assert.match(readonly, /Numbered headings · Automatic captions · Concise references · refs.bib/);
  const unconnected = renderToStaticMarkup(<DocumentSettings numberingMode="automatic" onNumberingModeChange={() => {}} {...props} bibliography={[]} />);
  assert.match(unconnected, /Numbered headings · Automatic captions · Concise references/);
  assert.doesNotMatch(unconnected, /Bibliography|Connect bibliography|No bibliography connected/);
});

test("top bar shows filename while keeping the complete path in its title", () => {
  const html = renderToStaticMarkup(
    <TooltipProvider>
      <TopBar fullscreen={false} fullscreenDisabled={false} onFullscreen={() => {}} documentPath={PATH} />
    </TooltipProvider>,
  );
  assert.match(html, /title="C:\\docs\\guide.md"/);
  assert.match(html, />guide\.md</);
  assert.doesNotMatch(html, /aria-disabled="true"/);
  // Without a document, Save is disabled.
  const blocked = renderToStaticMarkup(
    <TooltipProvider>
      <TopBar fullscreen={false} fullscreenDisabled={false} onFullscreen={() => {}} documentPath="" /><DocumentActions documentPath="" status="ready" view="visual" onViewChange={noop} saveDisabled onSave={noop} />
    </TooltipProvider>,
  );
  assert.match(blocked, /No file opened/);
  assert.match(blocked, /<button\b(?=[^>]*data-testid="save")(?=[^>]*disabled="")[^>]*>/);
});

test("status presentation distinguishes loaded, dirty, confirmed save and in-flight/error states", () => {
  for (const [status, unsaved, expected] of [
    ["ready", false, ""], ["ready", true, "Unsaved changes"],
    ["saved", false, "Saved"], ["saved", true, "Unsaved changes"],
    ["saved-pending", true, "Unsaved changes"],
    ["saved-pending", false, "Saved"], // Newer edits undone back to the saved baseline.
    ["saving", true, "Saving…"], ["save-conflict", true, "Save conflict"],
    ["save-failed", true, "Save failed"], ["open-failed", false, "Open failed"],
  ] as const) {
    const html = renderToStaticMarkup(<TooltipProvider><DocumentActions documentPath={PATH} status={status} unsaved={unsaved}
      view="visual" onViewChange={noop} saveDisabled={false} onSave={noop} /></TooltipProvider>);
    if (expected) assert.ok(html.includes(`title="${expected}"`));
    assert.match(html, /role="status"/);
    assert.ok(expected ? html.includes(`class="sr-only">${expected}</span>`) : /<p\b(?=[^>]*role="status")[^>]*><\/p>/.test(html), `${status}, dirty=${unsaved}`);
  }
});

test("top bar exposes the active document view and disables all views during unavailable work", () => {
  const html = renderToStaticMarkup(
    <TooltipProvider>
      <DocumentActions documentPath={PATH} status="ready" saveDisabled={false} onSave={noop} view="source" onViewChange={noop} />
    </TooltipProvider>,
  );
  assert.match(html, /<[^>]+\b(?=[^>]*role="group")(?=[^>]*aria-label="Document view")[^>]*>/);
  assert.match(html, /<button\b(?=[^>]*data-testid="view-visual")(?=[^>]*aria-pressed="false")[^>]*>/);
  assert.match(html, /<button\b(?=[^>]*data-testid="view-source")(?=[^>]*aria-pressed="true")[^>]*>/);
  assert.match(html, />Read</);
  assert.match(html, />Edit</);
  assert.match(html, />Source</);
  const blocked = renderToStaticMarkup(
    <TooltipProvider>
      <DocumentActions documentPath={PATH} status="loading" saveDisabled onSave={noop} view="visual" onViewChange={noop} viewDisabled />
    </TooltipProvider>,
  );
  for (const view of ["read", "visual", "source"]) {
    assert.match(blocked, new RegExp(`<button\\b(?=[^>]*data-testid="view-${view}")(?=[^>]*disabled)[^>]*>`));
  }
});

test("message producers have no duplicate shell banners", () => {
  assert.equal(renderToStaticMarkup(<MessageArea error="Save failed" notice="Table deleted" warnings={[{ id: "sample", message: "Cannot save" }]}
    onNoticeExpired={noop} />), "");
});

test("plugin news uses new causes and checks surviving entries and visible screens on return", () => {
  const mail = { id: "a", severity: "info" as const, plugin: "mail", message: "New mail" };
  const calendar = { ...mail, id: "b", plugin: "calendar" };
  const other = { ...mail, id: "c" };
  const current = [mail, calendar, other];
  const ids = current.map(item => item.id);
  assert.deepEqual(nextPluginNews([{ ...mail, initial: true }, { ...calendar, plugin: undefined }], [], [], false, false, []), []);
  assert.deepEqual(nextPluginNews([{ ...mail, message: "Edited" }], ["a"], [], false, false, []), []);
  const pending = nextPluginNews(current, [], [], false, true, ["mail"]);
  assert.deepEqual(pending, ids);
  assert.deepEqual(nextPluginNews([mail, calendar], ids, pending, false, false, ["other", "calendar"]), ["a"]);
  assert.deepEqual(nextPluginNews(current, [], [], true, false, []), []);
  assert.deepEqual(nextPluginNews(current, ids, pending, true, false, []), []);
});

test("plugin news links to the latest source or opens the list for multiple plugins", () => {
  const first = { id: "a", severity: "info" as const, plugin: "mail", context: "Mail", message: "First" };
  const open = () => {};
  const last = { ...first, id: "b", message: "Second", openScreen: open };
  assert.deepEqual(nextPluginNews([last, first], ["a"], ["a"], false, false, []), ["a", "b"]);
  const summary = pluginNewsRow([first, last], noop);
  assert.equal(summary.message, "2 new notifications");
  assert.equal(summary.context, "Mail");
  assert.equal(summary.reveal, open);
  const same = pluginNewsCard([first, last], noop);
  assert.equal(same.context, "Mail · 2 new notifications");
  assert.equal(same.message, "Second");
  assert.equal(same.plugin, "mail");
  const calendar = { ...last, plugin: "calendar", context: "Calendar" };
  assert.equal(pluginNewsRow([first, calendar], noop).context, undefined);
  const mixed = pluginNewsCard([first, calendar], noop);
  assert.equal(mixed.context, "2 new notifications");
  assert.equal(mixed.message, "Calendar: Second");
  assert.equal(mixed.plugin, undefined);
  assert.equal(mixed.actionLabel, "Show notifications");
  assert.equal(mixed.reveal, noop);
});

test("window center reports severity and count, with optional location navigation", () => {
  const html = renderToStaticMarkup(<NotificationCenter items={[
    { id: "number", severity: "warning", message: "Missing number", reveal: noop },
    { id: "host", severity: "error", message: "Host failed" },
  ]} />);
  assert.match(html, /data-severity="error"/);
  assert.match(html, /notification-count[^>]*>2</);
  assert.match(html, /Missing number/);
  assert.equal((html.match(/>Go to problem</g) ?? []).length, 1);
  assert.doesNotMatch(html, /role="dialog"/);
  const info = renderToStaticMarkup(<NotificationCenter items={[{ id: "copy", severity: "info", message: "Path copied" }]} />);
  assert.match(info, /aria-expanded="false"/);
  assert.match(info, /<ul[^>]*hidden/);
  const empty = renderToStaticMarkup(<NotificationCenter items={[]} />);
  assert.match(empty, /<aside/);
  assert.match(empty, /aria-label="Notifications"/);
  assert.match(empty, /aria-description="Notifications: none"/);
  assert.match(empty, /aria-expanded="false"/);
  assert.match(empty, />No notifications</);
  assert.doesNotMatch(empty, /data-severity=| · 0/);
  assert.match(html, /aria-description="Notifications: Error, 2"/);
  // Manual popup navigation is exercised by notification-center browser tests.

});

test("save failures expose a list of navigation targets and collapsed unchanged technical details", async () => {
  const failure = new SaveDisplayError([
    new SaveContentError("Original Core reason.", undefined, { block: { index: 0, type: "table" }, action: "Original action." }),
    new SaveContentError("Another reason.", undefined, { block: { index: 2, type: "heading" } }),
  ]);
  try {
    await i18n.changeLanguage("ko");
    const html = renderToStaticMarkup(<SaveErrorContent failure={failure} locations={failure.locations} onReveal={noop} />);
    assert.match(html, /\(표\)/);
    assert.match(html, /\(제목\)/);
    assert.match(html, /문제 위치로 이동/);
    assert.match(html, /aria-label="이전 문제"/);
    assert.match(html, /aria-label="다음 문제"/);
    assert.match(html, /<details[^>]*><summary>기술적 세부 정보<\/summary><p>Original Core reason\. Original action\./);
    assert.doesNotMatch(html, /<details[^>]*\bopen/);
    const stale = renderToStaticMarkup(<SaveErrorContent failure={failure} locations={[]} onReveal={noop} />);
    assert.match(stale, /문서가 변경되었습니다/);
    assert.doesNotMatch(stale, /문제 위치로 이동|aria-label="다음 문제"/);
  } finally { await i18n.changeLanguage("en"); }
});

test("New dialog renders nothing while closed", () => {
  const html = renderToStaticMarkup(<NewDialog open={false} busy={false} directory={String.raw`C:\docs`} onCreate={async () => ""} onClose={noop} />);
  assert.equal(html, "");
});

test("a folder window lists the favorites and recent folders of its own Host", async () => {
  await i18n.changeLanguage("en");
  const at = (origin: string): HostClient => ({ url: path => origin + path, crossOrigin: undefined, assertCurrent() {}, request: async () => { throw new Error("unused"); } });
  const folders: PickerFolders = { host: at("http://a").url("/"), favorites: pickerFavorites([{ root: "/work/plans" }, { root: "/work/plans" }]), recent: ["/work/archive"] };
  function Column(options: Partial<FolderBrowserOptions>) {
    return useFolderBrowser({ open: true, client: at("http://a"), initialPath: "", ...options }).view;
  }
  const places = (options: Partial<FolderBrowserOptions> = {}, provided: PickerFolders | undefined = folders) => {
    const html = renderToStaticMarkup(<PickerFoldersContext.Provider value={provided}><Column {...options} /></PickerFoldersContext.Provider>);
    return [...html.matchAll(/<section aria-label="([^"]+)"| title="([^"]+)"/g)].map(match => match[1] ?? match[2]);
  };
  const both = ["Favorites", "/work/plans", "Recent folders", "/work/archive"];
  for (const choose of ["folder", "file", "image", "pdf", "document"] as const) assert.deepEqual(places({ choose }), both, choose);
  assert.deepEqual(places({ showFiles: true }), both, "save window");
  assert.deepEqual(places({ client: at("http://b") }), [], "another Host");
  // An opened folder is also the latest recent one. It shows once, and again as recent after it leaves the favorites.
  const opened = { ...folders, recent: ["/work/plans", "/work/archive"] };
  assert.deepEqual(places({}, opened), both, "favorite and recent");
  assert.deepEqual(places({}, { ...opened, recent: ["/work/plans"] }), ["Favorites", "/work/plans"], "only favorites are recent");
  assert.deepEqual(places({}, { ...opened, favorites: [] }), ["Recent folders", "/work/plans", "/work/archive"], "favorite removed");
  // A narrowed window lists its own folders as starting places only.
  assert.deepEqual(places({ choose: "file", limitedTo: ["/work/plans"] }), []);
  assert.deepEqual(places({ choose: "file", browseOnly: true }), []);
  assert.throws(() => renderToStaticMarkup(<Column />), /PickerFoldersContext/);
});

test("command menu exposes disabled actions and an empty state", () => {
  const html = renderToStaticMarkup(
    <CommandMenu
      label="Block actions"
      items={[{ id: "delete", label: "Delete", disabled: true }]}
      style={{}}
      onSelect={noop}
      onClose={noop}
    />,
  );
  assert.match(html, /<[^>]+\b(?=[^>]*role="menu")(?=[^>]*aria-label="Block actions")[^>]*>/);
  assert.match(html, /<button\b(?=[^>]*role="menuitem")(?=[^>]*\sdisabled="")[^>]*>/);
  assert.match(html, />Delete</);
  const empty = renderToStaticMarkup(<CommandMenu label="Insert block" items={[]} style={{}} onSelect={noop} onClose={noop} />);
  assert.match(empty, /No matches/);
});


test("missing-file notice only claims additions after a successful comparison", () => {
  const language = i18n.resolvedLanguage ?? "en";
  const completed: RecoveryDiff = { groups: [], count: 0, wordsOmitted: false };
  const missing: Comparison = { before: "", after: "", changed: false, missing: true };
  const render = (result?: Comparison, diff?: RecoveryDiff, recovery = false) =>
    renderToStaticMarkup(<MissingFileNotice result={result} diff={diff} recovery={recovery} />);
  try {
    for (const locale of ["en", "ko"]) {
      i18n.changeLanguage(locale);
      for (const recovery of [false, true]) {
        const added = i18n.t(recovery ? "File missing. All recovered content is shown as added." : "File missing. All content Save would write is shown as added.");
        const failed = { ...missing, failure: new Error("Save preview refused") };
        // Pending calculation, preview refusal, and any stale completed diff all retain only the missing fact.
        for (const markup of [render(missing, undefined, recovery), render(failed, undefined, recovery), render(failed, completed, recovery)]) {
          assert.ok(markup.includes(i18n.t("File missing.")), markup);
          assert.ok(!markup.includes(added), markup);
        }
        assert.ok(render(missing, completed, recovery).includes(added));
        assert.equal(render({ ...missing, missing: false }, completed, recovery), "");
      }
      assert.equal(render(), "");
    }
  } finally { i18n.changeLanguage(language); }
});

test("table presentation is path-scoped, removes default choices and relocates device memory", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map<string, string>();
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    } });
    assert.equal(readTableWrapDefault(), true);
    // Another window saves after this window has initialized its live choices.
    values.set(TABLE_WRAP_DEFAULT_KEY, "true");
    values.set(TABLE_WRAP_DOCUMENTS_KEY, '{"/other.md":false}');
    setTableWrap("/a.md", false);
    assert.deepEqual(readTableWrapDocuments(), {"/other.md": false, "/a.md": false});
    relocateTableWrap("/a.md", "/renamed.md");
    assert.deepEqual(readTableWrapDocuments(), {"/other.md": false, "/renamed.md": false});
    setTableWrap("/renamed.md", true);
    assert.deepEqual(readTableWrapDocuments(), {"/other.md": false});
    relocateTableWrap("/other.md", "/moved.md");
    assert.deepEqual(readTableWrapDocuments(), {"/moved.md": false});
    setTableWrap("/b.md", false);
    setTableWrapDefault(false);
    assert.equal(values.get(TABLE_WRAP_DEFAULT_KEY), "false");
    assert.deepEqual(readTableWrapDocuments(), {});
    values.set(TABLE_WRAP_DEFAULT_KEY, "true");
    values.set(TABLE_WRAP_DOCUMENTS_KEY, '{"/other.md":false}');
    setTableWrap("/b.md", false);
    assert.equal(readTableWrapDefault(), true);
    assert.deepEqual(readTableWrapDocuments(), {"/other.md": false, "/b.md": false});
    values.set(TABLE_WRAP_DOCUMENTS_KEY, '{"/valid.md":true,"/bad.md":42}');
    assert.deepEqual(readTableWrapDocuments(), {"/valid.md":true});
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
      getItem() { throw Error("blocked"); },
      setItem: (key: string, value: string) => values.set(key, value),
    } });
    assert.equal(setTableWrap("/a.md", true), false);
    assert.equal(values.get(TABLE_WRAP_DOCUMENTS_KEY), '{"/valid.md":true,"/bad.md":42}');
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw Error("blocked"); } });
    assert.equal(setTableWrap("/a.md", true), false);
    assert.equal(readTableWrapDefault(), true);
    assert.deepEqual(readTableWrapDocuments(), {});
  } finally {
    setTableWrapDefault(true);
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor); else Reflect.deleteProperty(globalThis, "localStorage");
  }
});


test("versioned single-connection memory ignores and preserves old navigation and presentation keys", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const old = new Map<string, string>();
  for (const host of ["local", "remote"]) {
    for (const name of ["openTabs", "openFolders", "recentFolders", "collapsedFolderSections", "tableWrapDocuments"]) {
      old.set(JSON.stringify([host, `litzio.${name}`]), JSON.stringify(name === "openTabs" ? {paths:["/same.md"],activePath:"/same.md"} : name === "tableWrapDocuments" ? {[JSON.stringify([host,"/same.md"])]:false} : ["/same"]));
    }
  }
  old.set("litzio.openTabs", JSON.stringify({paths:["/old.md"],activePath:"/old.md"}));
  const values = new Map(old);
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    } });
    assert.equal(readOpenTabs(), null);
    assert.deepEqual(readOpenFolders(), []);
    assert.deepEqual(readCollapsedFolderSections(), []);
    assert.deepEqual(readRecentFolders(), []);
    assert.deepEqual(readTableWrapDocuments(), {});
    writeOpenTabs({ paths: ["/same.md"], activePath: "/same.md" });
    writeCollapsedFolderSections(["/same"]);
    writeOpenFolders(["/same"]);
    rememberRecentFolder("/same");
    writeTableWrapPreferences(choices => { choices["/same.md"] = false; }, true);
    assert.deepEqual(readOpenTabs(), {paths:["/same.md"],activePath:"/same.md"});
    assert.deepEqual(readCollapsedFolderSections(), ["/same"]);
    assert.deepEqual(readOpenFolders(), ["/same"]);
    assert.deepEqual(readRecentFolders(), ["/same"]);
    assert.deepEqual(readTableWrapDocuments(), {"/same.md":false});
    for (const [key,value] of old) assert.equal(values.get(key), value, "old writers and memories remain separate");
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor); else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("a tab drag moves out only when nothing accepted it beyond the window frame", () => {
  const frame = { screenX: 192, screenY: 120, outerWidth: 1116, outerHeight: 768 };
  assert.equal(droppedOutsideWindow({ x: 1451, y: 420 }, "none", frame), true, "right of the window");
  assert.equal(droppedOutsideWindow({ x: 500, y: 60 }, "none", frame), true, "above the title bar");
  assert.equal(droppedOutsideWindow({ x: 1308, y: 420 }, "none", frame), true, "the frame's right edge is outside");
  assert.equal(droppedOutsideWindow({ x: 192, y: 120 }, "none", frame), false, "the frame's corner is inside");
  assert.equal(droppedOutsideWindow({ x: 601, y: 620 }, "none", frame), false, "cancelled or refused inside the window");
  assert.equal(droppedOutsideWindow({ x: 1451, y: 420 }, "move", frame), false, "another target accepted the drop");
});

test("a window opened at a drop point fits the screen that point is on", () => {
  const area = { availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1032 };
  assert.deepEqual(detachedWindowPosition({ x: 100, y: 80 }, area), { x: 100, y: 80 });
  assert.deepEqual(detachedWindowPosition({ x: 1700, y: 900 }, area), { x: 480, y: 132 });
  assert.deepEqual(detachedWindowPosition({ x: 300, y: 200 }, { ...area, availWidth: 1280, availHeight: 720 }), { x: 0, y: 0 }, "a screen smaller than the window");
  assert.deepEqual(detachedWindowPosition({ x: 2200, y: 300 }, area), { x: 2200, y: 300 }, "another screen keeps the point");
  assert.deepEqual(detachedWindowPosition({ x: -1000, y: 300 }, { ...area, availLeft: -1920 }), { x: -1440, y: 132 }, "a screen left of the primary");
});

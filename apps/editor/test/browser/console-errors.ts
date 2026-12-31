import path from "node:path";
import type { ConsoleMessage, Page, WebError } from "@playwright/test";
import { REPOSITORY_ROOT } from "./fixtures.ts";

export function collectScenarioErrors(page: Page, scenario: string, childErrorUrls: ReadonlyMap<Page, string> = new Map()) {
  // The worker reuses one context. Only the main page and pages created during this
  // scenario belong to it. Keep their identity through close and observe each event once.
  const context = page.context();
  const pages = new Set([page]);
  const onPage = (child: Page) => { pages.add(child); };
  const mainErrors: string[] = [];
  const childErrors: string[] = [];
  const unexpected: string[] = [];
  const recordConsole = (source: Page, message: ConsoleMessage) => {
    if (message.type() !== "error") return;
    const { url } = message.location();
    const error = message.text() + (url ? " @ " + url : "");
    if (source === page) mainErrors.push(error);
    // Match the actual source at emission time, before a later page can register its request.
    else if (url && childErrorUrls.get(source) === url) childErrors.push(error);
    else unexpected.push(error);
  };
  // Playwright also forwards service worker messages to the main page with message.page() === null.
  const mainConsoleListener = (message: ConsoleMessage) => recordConsole(page, message);
  const childConsoleListener = (message: ConsoleMessage) => {
    const source = message.page();
    if (source && source !== page && pages.has(source)) recordConsole(source, message);
  };
  const pageErrorListener = (event: WebError) => {
    const source = event.page();
    if (source && pages.has(source)) unexpected.push("Uncaught page error: " + event.error().message);
  };
  context.on("page", onPage);
  page.on("console", mainConsoleListener);
  context.on("console", childConsoleListener);
  context.on("weberror", pageErrorListener);
  return () => {
    context.off("page", onPage);
    page.off("console", mainConsoleListener);
    context.off("console", childConsoleListener);
    context.off("weberror", pageErrorListener);
    const main = classifyConsoleErrors(scenario, mainErrors);
    const child = classifyConsoleErrors(scenario, childErrors, "child");
    return {
      errors: [...mainErrors, ...childErrors, ...unexpected],
      expected: [...main.expected, ...child.expected],
      unexpected: [...main.unexpected, ...child.unexpected, ...unexpected],
      missing: [...main.missing, ...child.missing],
    };
  };
}

type ExpectedConsoleErrorRule = {
  text?: string;
  status?: number;
  networkError?: string;
  pathname: string;
  minimum: number;
  /** Defaults to the minimum. Reserve Infinity for variable counts explained at the rule. */
  maximum?: number;
  /** Exact URL search. Only runtime-generated IDs need a pattern. */
  search?: string | RegExp;
  queryPath?: string;
  /** The request's JSON `paths` query lists this path, as a batched Host check does. */
  pathsInclude?: string;
  description: string;
};

const screenshots = process.env.LITZIO_BROWSER_SCREENSHOTS === "true";
const missingFolderSearch = "?" + new URLSearchParams({
  root: path.join(REPOSITORY_ROOT, "tmp", "folder-navigation", "missing-folder"), metadata: "0",
});
const pluginFolder = path.join(REPOSITORY_ROOT, "tmp", "http-host-a", "fixture");
const EXPECTED_CONSOLE_ERRORS: Record<string, ExpectedConsoleErrorRule[]> = {
  "timeseries-presets": [{ status: 400, pathname: "/api/timeseries", minimum: 4, maximum: 4, description: "two ambiguous opens, one explicit reading preview and a rejected preset save" }],
  "timeseries": [{ status: 400, pathname: "/api/timeseries", minimum: 5, maximum: 5, description: "missing headers, unsafe time, rejected axis, its settings preview and a partial measurement" }],
  "timeseries-readers": [{ status: 400, pathname: "/api/timeseries", minimum: 3, maximum: 3, description: "missing headers, unsafe time and its settings preview with a matching reader" }],
  "html-preview": [
    { text: "The frame attempting navigation of the top-level window is sandboxed", pathname: "", minimum: 0, maximum: 1, description: "preview navigation cannot move the app" },
    { text: "A bad HTTP response code (404) was received when fetching the script.", pathname: "", minimum: 0, maximum: 1, description: "service worker registration script is denied" },
    { status: 403, pathname: "/api/host-capabilities", minimum: 0, maximum: 1, description: "preview cannot read the Host API" },
    { text: "has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present on the requested resource. @", pathname: "", minimum: 0, maximum: 2, description: "other preview and Host origins do not allow access" },
    { networkError: "net::ERR_FAILED", pathname: "/wiring.html", minimum: 0, maximum: 1, description: "foreign preview fetch is blocked" },
    { networkError: "net::ERR_FAILED", pathname: "/api/host-capabilities", minimum: 0, maximum: 1, description: "cross-origin Host refusal is blocked by CORS" },
    { status: 404, pathname: "/api/html-preview", search: /^\?id=[0-9a-f]{32}$/, minimum: 1, maximum: 1, description: "renewal finds the expired scope and opens a new one" },
  ],
  // Each of the two outages lasts until the UI notices it. Polls can repeat before recovery.
  "local-host": [{status:503,pathname:"/api/host-capabilities",search: "",minimum:1,maximum:Infinity,description:"local observation recovers after outage"}],
  "vite-plugins": [
    { status: 503, pathname: "/api/plugins", minimum: 1, maximum: 1, description: "Update fails before a progress record and describes its own button" },
    { status: 400, pathname: "/api/folder-browse", minimum: 1,
      queryPath: path.join(REPOSITORY_ROOT, "tmp", "http-host-a", "plugin-artifact-missing") + path.sep, description: "A missing folder is rejected during explicit address navigation" },
    { status: 400, pathname: "/api/plugins", minimum: 1, maximum: screenshots ? 7 : 6,
      description: "local registration, GitHub rate limit (also legacy in captures), failed update and three invalid settings saves" },
    { status: 400, pathname: "/api/plugins", search: /^\?observationId=[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, minimum: 1,
      description: "GitHub registration fails for the broken plugin" },
    ...(process.platform === "win32" ? [{ status: 400, pathname: "/api/file-target", minimum: 1, maximum: 1,
      search: "?" + new URLSearchParams({ directory: path.join(pluginFolder, "circuits"), name: "회로?.litzsim" }),
      description: "An invalid Windows file name keeps the new-file form open" }] : []),
  ],
  "new-document": [{ status: 400, pathname: "/api/folder-browse", minimum: 1, maximum: 1,
    queryPath: path.join(REPOSITORY_ROOT, "tmp", "new-document", "missing-folder") + path.sep, description: "a typed folder that cannot be listed is no location in the save window" }],
  "save-as": [{ status: 400, pathname: "/api/file-save-as", minimum: 1, maximum: 1, description: "a name taken by a pressed file keeps the save window open for another name" }],
  "plugin-file-actions": [{ status: 404, pathname: "/api/file-preview", minimum: 1, maximum: 1,
    queryPath: path.join(REPOSITORY_ROOT, "tmp", "http-host-a", "file-actions", "Preview.pdf"),
    description: "a missing PDF is refused before its tab is recreated" },
    // The screen polls while the outside path is selected. Only batches containing that path may fail.
    { status: 403, pathname: "/api/folder-version", minimum: 1, maximum: Infinity, pathsInclude: path.join(REPOSITORY_ROOT, "package.json"),
      description: "the Host refuses to observe a screen file outside its --root" }],
  "http-plugins": [{ status: 400, pathname: "/api/plugins", minimum: 5, maximum: 5, description: "Rejected enable after artifact change, child exit or secret store failure, list-wide update check and reinstall" }],
  "workflows": [{ status: 400, pathname: "/api/workflows", minimum: 3, maximum: 3, description: "Enable refuses duplicate folders and registration refuses empty fields then a blank approval title" }],
  "assistant-cli-update": [
    // Panel and diagnostics for each of three CLI states, then the install, login, first-run and recheck reads.
    { status: 503, pathname: "/api/assistant/models", search: "?provider=copilot&cache=prefer", minimum: 3, maximum: 14,
      description: "Copilot failures during provider selection, installation, sign-in, retry and terminal checks" },
    { status: 503, pathname: "/api/assistant/models", search: "?provider=copilot&cache=healthy", minimum: 0, maximum: 1, description: "settings opens the unavailable Copilot model list" },
    { status: 503, pathname: "/api/assistant/provider-login", search: "?provider=copilot", minimum: 1, maximum: 1, description: "one failed read of a running sign-in does not end the follow (#2763)" },
    { status: 400, pathname: "/api/assistant/conversations", minimum: 1, maximum: 1, description: "a reopened conversation used up the CLI's first run" }],
  "assistant-question": [{ status: 400, pathname: "/api/assistant/conversations", minimum: 1, maximum: 1, description: "a roster answer the Host refuses shows its reason at the row" }],
  "assistant": [
    { status: 503, pathname: "/api/assistant/diagnostics", search: /^\?provider=codex&summary=account-usage(?:&cache=current)?$/, minimum: 1, description: "usage failure remains local and does not block chat" },
    { status: 503, pathname: "/api/assistant/conversations", search: "", minimum: 1, maximum: 3, description: "lost rejection and two lost submissions with and without a surviving receipt" },
    { status: 503, pathname: "/api/assistant/skills", search: "?provider=codex", minimum: 1, description: "skill catalog failure is shown in the candidate list" },
    { status: 503, pathname: "/api/assistant/models", search: "?provider=codex&cache=prefer", minimum: 1, description: "an unavailable provider rejects the model list with the diagnostic reason, shown once" },
  ],
  "assistant-settings": [{ status: 503, pathname: "/api/assistant/settings", search: "", minimum: 1, maximum: 4, description: "queued snapshot, permission, question and first provider saves fail" },
    { status: 503, pathname: "/api/assistant/models", search: "?provider=copilot", minimum: 1, description: "settings cannot load the uninstalled Copilot provider" },
    { status: 503, pathname: "/api/assistant/models", search: "?provider=copilot&cache=prefer", minimum: 2, description: "the panel checks the uninstalled Copilot provider twice" }],
  "assistant-ready": [
    { status: 404, pathname: "/api/assistant/conversations", minimum: 3, maximum: 3, description: "failed restores retain a queued send or an editable draft" },
    { status: 400, pathname: "/api/assistant/conversations", search: "?id=new", minimum: 1, description: "the panel must resume the new conversation" },
    { status: 400, pathname: "/api/assistant/conversations", search: "?id=c", minimum: 2, description: "the Host closes and the tab must resume after restart" },
    { status: 503, pathname: "/api/assistant/models", search: "?provider=copilot&cache=prefer", minimum: 1, maximum: 1, description: "a sign-in failure reports the readiness guidance once" },
  ],
  "assistant-history": [
    { status: 404, pathname: "/api/assistant/conversations", minimum: 1, description: "a deliberately unavailable last conversation keeps its target for retry" },
    { status: 503, pathname: "/api/assistant/conversations", minimum: 1, description: "the selected provider is unavailable when resuming a conversation" },
    { status: 503, pathname: "/api/assistant/models", search: "?provider=codex&cache=prefer", minimum: 1, description: "the default provider model list is unavailable after archiving" },
  ],
  "clipboard-label-paste": [{ status: 400, pathname: "/api/document", minimum: 1, maximum: 1, description: "the one places.md Save of a pasted Table label equal to a heading ID, which Save refuses as on master" }],
  "assistant-result": [{ status: 403, pathname: "/api/document", minimum: 1, maximum: 1,
    queryPath: path.join(REPOSITORY_ROOT, "tmp", "assistant", "document.md"),
    description: "a denied assistant answer link reports the Host reason in the notification center" },
    { status: 503, pathname: "/api/assistant/conversations", minimum: 1, maximum: 1, description: "a temporary comparison failure offers retry" }],
  "external-change": [{ status: 409, pathname: "/api/document", search: "", minimum: 1, description: "a real external write refuses Save and offers comparison and confirmed Reload" }],
  "document-view-editing": [
    { status: 409, pathname: "/api/document", minimum: 2, maximum: 2, description: "a content-editing view keeps its edits when another program changed the file, also after its folder is closed" },
    { status: 400, pathname: "/api/document", minimum: 1, maximum: 1, description: "full verification rejected a candidate and the next Save receives the same diagnostic" },
  ],
  "text-mode": [
    {status:413, pathname:"/api/document", queryPath: path.join(REPOSITORY_ROOT, "tmp", "text-mode", "server.log"), minimum:1, description:"plain text over 2 MiB is refused on Open"},
    {status:413, pathname:"/api/document", search: "", minimum:1, description:"plain text over 2 MiB is refused on Save"},
    {status:409, pathname:"/api/document", search: "", minimum:1, description:"recovered text refuses an external revision without losing local input"},
  ],
  "reference-save-reload": [
    {status:400, pathname:"/api/document", search: "", minimum:1, description:"final Save refuses a fixed number on an empty equation"},
  ],
  "pre-save-diff": [
    {status:503, pathname:"/api/document-compare", search: "", minimum:1, description:"an explicitly refused Visual request explains fallback to Source"},
    {status:409, pathname:"/api/document", search: "", minimum:1, description:"comparison preserves the acknowledged revision and Save still conflicts"},
  ],
  "plugin-screen-lifecycle": [
    // Two observation windows poll until the other screen updates. Only review.csv is refused.
    {status:403,pathname:"/api/folder-version",minimum:0,maximum:Infinity,
      pathsInclude: path.join(REPOSITORY_ROOT, "tmp", "http-host-a", "fixture", "unsaved-review", "review.csv"),
      description:"the screen revision checks wait for the injected policy refusal"},
    {pathname:"",text:"Fixture screen failure after install",minimum:1,description:"the screen check reports a render error caught by its boundary"},
  ],
  "plugin-screen-code": [
    {status:403,pathname:"/api/document",minimum:1,queryPath:path.join(pluginFolder, "output", "new", "nested", "screen-child.md"),
      description:"opening refusal remains separate from a successful document creation"},
    {status:403,pathname:"/api/document",minimum:1,queryPath:"/outside/not-open.md",
      description:"a document view path outside the Host roots shows the Host refusal"},
    {status:403,pathname:"/api/folder-browse",minimum:1,maximum:1,queryPath:path.join(REPOSITORY_ROOT, "tmp") + path.sep,
      description:"the Host refuses an initial folder outside its roots; a typed one is not requested"},
    {status:400,pathname:"/api/folder-browse",minimum:1,maximum:1,queryPath:path.join(pluginFolder, "missing-picker-folder") + "/",
      description:"a stale file-picker listing fails after a newer listing succeeds"},
    {status:503,pathname:"/api/folder-browse",minimum:1,queryPath:pluginFolder + path.sep,
      description:"the active picker listing shows the read failure in the dialog"},
    {status:400,pathname:"/api/document",search:"",minimum:1,description:"a duplicate screen document name is rejected without replacing tabs"},
    {status:400,pathname:"/api/document",minimum:1,
      queryPath: path.join(REPOSITORY_ROOT, "tmp", "http-host-a", "fixture", "screen-result-preview.md.missing.md"),
      description:"a missing preview document is rejected without replacing tabs"},
    {pathname:"",text:"Fixture cleanup failure",minimum:1,maximum:3,description:"screen cleanup fails on disable, replacement and close"},
    {pathname:"",text:"Fixture screen failure",minimum:1,description:"screen render error is caught by its boundary"},
  ],
  "save-error": [
    {status:400, pathname:"/api/document", search: "", minimum:5, description:"Core refuses unpreservable table-cell inline math at the current submitted location"},
  ],
  "recovery-reload": [
    { networkError: "net::ERR_CONNECTION_RESET", pathname: "/api/local-write-status", minimum: 2,
      search: /^\?path=[^&]+trash-recovery%(?:5C|2F)lost-(?:save|folder)\.md&revision=[a-f0-9]{64}$/,
      description: "the first verification request is reset once per rejected quick save" },
  ],
  "file-actions": [
    { status:500, pathname:"/api/file", search: "", minimum:1, description:"failed deletion preserves its tab and recovery without replay" },
    { status:400, pathname:"/api/folder-trash", search:"", minimum:1, maximum:3, description:"changed contents, unsaved work under an alias and one held deletion fail" },
    { status:400, pathname:"/api/file", search:"", minimum:2, maximum:4, description:"a duplicate name, two dirty image renames and one held deletion fail" },
  ],
  "file-move": [
    { status:400, pathname:"/api/file", minimum:3, maximum:3, description:"unsaved edits, unreachable moved image and unreachable image in moved document" },
  ],
  "save-before-update": [
    // The Korean failure capture explicitly clicks Save all a second time before removing the route.
    { status:500, pathname:"/api/document", search: "", minimum:1, maximum:screenshots ? 2 : 1, description:"a failed save before the update keeps the app running" },
  ],
  "ui-language": [
    {status: 409, pathname: "/api/document", search: "", minimum: 1, description: "conflict guidance follows language changes while preserving edits"},
  ],
  "recovery": [
    {status: 500, pathname: "/api/document-source", search: "?recovery=1", minimum: 1, description: "comparison transport failure keeps recovery actions available"},
    {status: 409, pathname: "/api/document", search: "", minimum: 1, description: "restored work retains its acknowledged revision against another window's Save"},
    {status: 400, pathname: "/api/document", minimum: 1, queryPath: path.join(REPOSITORY_ROOT, "tmp", "document-tabs", "technical-1.md"),
      description: "failed Reload retains its local recovery record"},
  ],
  "writeability-preflight": [
    {status: 400, pathname: "/api/document", minimum: 2, queryPath: path.join(REPOSITORY_ROOT, "tmp", "writeability-preflight", "blocked-markdown.md"),
      description: "injected failures on Open and sample opening"},
    {status: 400, pathname: "/api/document", minimum: 1, queryPath: path.join(REPOSITORY_ROOT, "apps", "editor", "document", "technical-document.md"),
      description: "injected Reload failure"},
    {status: 400, pathname: "/api/document", minimum: 1, search: "", description: "injected startup failure"},
    {status: 403, pathname: "/api/document", minimum: 1, queryPath: path.join(REPOSITORY_ROOT, "tmp", "writeability-preflight", "blocked-markdown.md"),
      description: "non-native Open permission failure"},
  ],
  "http-host": [
    { status: 400, pathname: "/api/document", queryPath: path.join(REPOSITORY_ROOT, "tmp", "http-host-a", "missing.md"), minimum: 1, maximum: 1, description: "opening the missing recent document reports the failure and preserves its entry" },
    { status: 409, pathname: "/api/document", search: "", minimum: 1, description: "HTTP Save preserves local input after another writer commits" },
  ],
  "image-assets": [
    { status: 400, pathname: "/api/file", search: "", minimum: 1, description: "mocked Figure rename rejection preserves all form fields" },
    { status: 404, pathname: "/document/assets/missing.png", queryPath: path.join(REPOSITORY_ROOT, "tmp", "image-assets", "paths.md"), minimum: 1, maximum: 2, description: "a missing Figure image fails on Open and Reload" },
    { status: 400, pathname: "/api/asset", minimum: 1,
      search: `?path=${encodeURIComponent(path.join(REPOSITORY_ROOT, "tmp", "image-assets", "fresh", "images.md"))}&name=${encodeURIComponent("../../filename-injection.svg")}&source=paste`,
      description: "mocked Host write rejection keeps the document unchanged" },
    { status: 403, pathname: "/api/asset", search: "", minimum: 1, description: "mocked rollback failure exposes the remaining asset path" },
  ],
  "save-session": [
    {status: 409, pathname: "/api/document", search: "", minimum: 1, description: "external edit conflicts with the retained session"},
    {status: 400, pathname: "/api/document", search: "", minimum: 2, maximum: 3, description: "invalid content, a mocked failure and a rejected verification retry retain pending work"},
  ],
  "editor-shell": [
    {status: 400, pathname: "/api/document", search: "", minimum: 1, description: "mocked save rejection"},
    {status: 409, pathname: "/api/document", search: "", minimum: 1, description: "mocked save conflict"},
  ],
  "open-files": [
    {status: 400, pathname: "/api/document", search: "", minimum: 1, maximum: 3, description: "failed saves keep the active and inactive tabs open"},
    {status: 400, pathname: "/api/document", minimum: 1,
      queryPath: path.join(REPOSITORY_ROOT, "tmp", "open-files", "긴파일이름" + "unbrokendocumentname".repeat(7) + ".md"), description: "opening the long file name is refused"},
    // A and B reuse a document with a missing diagram. Reloads and tab remounts can cause
    // the browser to fetch it again or coalesce loads. Keep each 404 tied to its source file.
    {
      status: 404,
      pathname: "/document/diagram.svg",
      queryPath: path.join(REPOSITORY_ROOT, "tmp", "open-files", "litzio-a.md"),
      minimum: 1,
      maximum: Infinity,
      description: "missing diagram for mocked file A",
    },
    {
      status: 404,
      pathname: "/document/diagram.svg",
      queryPath: path.join(REPOSITORY_ROOT, "tmp", "open-files", "litzio-b.md"),
      minimum: 1,
      maximum: Infinity,
      description: "missing diagram for mocked file B",
    },
    {status: 409, pathname: "/api/document", search: "", minimum: 1, description: "mocked save conflict"},
  ],
  "save-during-edit": [
    {status: 409, pathname: "/api/document", search: "", minimum: 1, description: "mocked save conflict"},
  ],
  "link-authoring": [
    {status: 400, pathname: "/api/document", search: "", minimum: 1, description: "rejected unpreservable link save"},
  ],
  "image-link-preview": [
    { status: 404, pathname: "/document/missing.png", queryPath: path.join(REPOSITORY_ROOT, "tmp", "image-link-preview", "links.md"), minimum: 1, maximum: 2, description: "missing linked image is previewed on hover and click" },
  ],
  "inline-math-authoring": [
    {status: 400, pathname: "/api/document", search: "", minimum: 1, description: "rejected unpreservable inline math save"},
  ],
  "admonition-authoring": [
    {status: 400, pathname: "/api/document", search: "", minimum: 1, description: "rejected unpreservable admonition edit"},
  ],
  "folder-navigation": [
    {status: 400, pathname: "/api/document", search: "", minimum: 1, description: "folder New refuses to overwrite an existing document"},
    {status: 400, pathname: "/api/folder", search: "", minimum: 1, maximum: 3, description: "New folder rejects a reserved name and two collisions"},
    {status: 400, pathname: "/api/folder-browse", minimum: 1, queryPath: path.join(REPOSITORY_ROOT, "tmp", "folder-navigation", "missing") + path.sep,
      description: "a missing folder cannot be browsed"},
    {status: 400, pathname: "/api/folder-browse", minimum: 1, queryPath: path.join(REPOSITORY_ROOT, "tmp", "folder-navigation", "index.md") + path.sep,
      description: "a file cannot be browsed as a folder"},
  ],
  "folder-memory": [
    {status: 400, pathname: "/api/folder", search: missingFolderSearch, minimum: 1, description: "a remembered missing folder is quietly skipped during restoration"},
  ],
  "folder-memory-restoration": [
    {status: 400, pathname: "/api/folder", search: missingFolderSearch, minimum: 1, description: "a remembered missing folder is quietly skipped during restoration"},
  ],
  "document-tab-startup": [
    // The remembered duplicate uses the other platform's separators. Only Windows resolves both spellings.
    ...(process.platform !== "win32" ? [{status: 400, pathname: "/api/document", minimum: 1, maximum: 1,
      queryPath: path.join(REPOSITORY_ROOT, "tmp", "document-tabs", "technical-1.md").replaceAll("/", "\\"),
      description: "the backslash spelling of the remembered document cannot be opened"}] : []),
    {status: 400, pathname: "/api/document", search: "", minimum: 1, maximum: 3, description: "default reads fail on remembered, explicit and fallback startup"},
    {status: 400, pathname: "/api/document", queryPath: path.join(REPOSITORY_ROOT, "tmp", "document-tabs", "missing.md"), minimum: 1, description: "a remembered document is missing"},
    {status: 403, pathname: "/api/document", queryPath: path.join(REPOSITORY_ROOT, "tmp", "document-tabs", "denied.md"), minimum: 1, description: "a remembered path denied by the Host is quietly excluded"},
  ],
};

const sandboxBlock = "because the document's frame is sandboxed and the 'allow-scripts' permission is not set.";
const previewRoot = path.join(REPOSITORY_ROOT, "tmp", "file-preview");
const activeSvgSearch = "?root=" + encodeURIComponent(previewRoot) + "&path=" + encodeURIComponent(path.join(previewRoot, "active.svg"));

// Child requests must neither satisfy nor expand the main page's fault injections.
const EXPECTED_CHILD_CONSOLE_ERRORS: Record<string, ExpectedConsoleErrorRule[]> = {
  "html-preview": [
    // The child asserts the 404 response even when Chromium emits no console message.
    { status: 404, pathname: "/converter-report.html", minimum: 0, maximum: 1, description: "a closed tab's preview address is released" },
  ],
  "document-tab-startup": [
    { status: 400, pathname: "/api/document", search: "", minimum: 2, maximum: 2,
      description: "desktopPage injects failedDefault on launch and again with an explicit URL" },
  ],
  "file-actions": [
    { status: 409, pathname: "/api/document", search: "", minimum: 1,
      description: "the second window saves a stale reference after the image rename" },
  ],
  "highlight-sets": [
    { status: 409, pathname: "/api/highlight-sets", search: "", minimum: 1,
      description: "the second window submits a rename based on the previous revision" },
  ],
  "http-host": [
    { text: sandboxBlock, pathname: "/document/unsafe.svg", search: "?path=" + encodeURIComponent(path.join(pluginFolder, "a.md")),
      minimum: 1, description: "direct navigation blocks the script in unsafe.svg" },
  ],
  "file-preview": [
    { text: sandboxBlock, pathname: "/api/file-preview", search: activeSvgSearch,
      minimum: 2, description: "the active.svg sandbox blocks both its script and onload handler" },
    { text: "Loading the image 'https://example.invalid/preview-leak' violates the following Content Security Policy directive",
      pathname: "/api/file-preview", search: activeSvgSearch, minimum: 1, description: "active.svg cannot load its external image" },
  ],
};

export function classifyConsoleErrors(scenario: string, messages: string[], scope: "main" | "child" = "main") {
  const rules = (scope === "child" ? EXPECTED_CHILD_CONSOLE_ERRORS : EXPECTED_CONSOLE_ERRORS)[scenario] ?? [];
  const matched = rules.map(() => 0);
  const unexpected: string[] = [];

  for (const message of messages) {
    const status = Number(message.match(/status of (\d{3}) \(/)?.[1]);
    const location = message.match(/ @ (https?:\/\/\S+)$/)?.[1];
    let url: URL | undefined;
    try {
      if (location) url = new globalThis.URL(location);
    } catch {
      // A malformed or non-HTTP console location cannot match an expected response.
    }
    const ruleIndex = rules.findIndex((rule) => {
      // Keep the console text exclusion even when a script logs the error itself.
      if (rule.text) return !message.startsWith("Uncaught page error:") && message.includes(rule.text) &&
        (!rule.pathname || url?.pathname === rule.pathname && matchesQuery(rule, url));
      return (rule.networkError ? message.includes(rule.networkError) : status === rule.status) &&
        url?.pathname === rule.pathname && matchesQuery(rule, url);
    });
    if (ruleIndex < 0 || matched[ruleIndex] >= (rules[ruleIndex].maximum ?? rules[ruleIndex].minimum)) {
      unexpected.push(message);
    } else {
      matched[ruleIndex] += 1;
    }
  }

  const missing = rules.flatMap((rule, index) =>
    matched[index] < rule.minimum ? [`${rule.minimum - matched[index]} × ${rule.description} (${rule.status ?? rule.networkError} ${rule.pathname})`] : []);
  const expected = rules.flatMap((rule, index) =>
    matched[index] > 0 ? [`${rule.status ?? rule.networkError} ${rule.pathname} × ${matched[index]} (${rule.description})`] : []);
  return {expected, unexpected, missing};
}

function matchesQuery(rule: ExpectedConsoleErrorRule, url: URL): boolean {
  if (rule.queryPath !== undefined) {
    const paths = url.searchParams.getAll("path");
    return paths.length === 1 && paths[0] === rule.queryPath;
  }
  if (rule.pathsInclude !== undefined) {
    return url.searchParams.getAll("paths").length === 1 && queryPaths(url).includes(rule.pathsInclude);
  }
  // A bare endpoint must not consume errors from requests for other targets.
  return rule.search instanceof RegExp ? rule.search.test(url.search) : url.search === (rule.search ?? "");
}

function queryPaths(url: URL): unknown[] {
  try {
    const paths: unknown = JSON.parse(url.searchParams.get("paths") ?? "[]");
    return Array.isArray(paths) ? paths : [];
  } catch { return []; }
}

import { recordRecentDocument, relocateRecentDocument } from "./recent-documents.ts";
import { OpenRefusalDialog, ReloadChangesDialog } from "./shell/DocumentOperationDialogs.tsx";
import { requestFolder, requestCreateFolder, requestLinkedFile, screenFileExists } from "./shell/folder-requests.ts";
import { fileActionFailure, requestFileAction, requestFileDuplicate, requestSaveAs, requestSaveAsName, saveFirstRefusal } from "./shell/file-actions.ts";
import { createFileDeletion } from "./shell/file-deletion.ts";
import { useDeletions } from "./shell/deletions.ts";
import { ScreenBoundary } from "./views/PluginScreenCode.tsx";
import { PluginIcon, PluginScreenIcon } from "./PluginIcon.tsx";
import { PluginUpdateNotice } from "./views/PluginUpdateNotice.tsx";
import { PluginNotificationSource } from "./views/PluginNotificationSource.tsx";
import { WorkflowNotifications } from "./workflows/WorkflowNotifications.tsx";
import { useWorkflowRuns } from "./workflows/useWorkflowRuns.ts";
import { captureTooLarge, SCREEN_CHECK_RESULT_ROUTE, type ScreenReply, type ScreenCheck } from "../shared/screen-check.ts";
import type { PendingScreenCheck } from "./views/screen-diagnostics.ts";
import { fileActionsPending, ScreenCatalogContext, useViewScreens } from "./views/view-screens.ts";
import { viewScreenIcon } from "./views/view-screen-icon.ts";
import { viewFileActions, type ViewFileAction } from "./views/view-file-actions.ts";
import { useOpenSeries } from "./timeseries/useOpenSeries.tsx";
import { isHtmlPreviewFile } from "../shared/html-preview.ts";
import { isEditorFile, PLAIN_TEXT_EXTENSIONS } from "../shared/text-files.ts";
import type { OpenFileDelivery } from "../shared/open-file.ts";
import { HtmlViewer, type HtmlViewerHandle } from "./shell/HtmlViewer.tsx";
import { useWebLibrary } from "./shell/web-library.ts";
import { useWebWindows, WebViewer, WebIcon, webTitle } from "./shell/WebViewer.tsx";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu.tsx";
import { fileActionMatchDepth, matchesFileAction } from "../shared/plugin-file-actions.ts";
import { ViewWorkspace } from "./views/ViewWorkspace.tsx";
import { screenTabId, type ViewScreen } from "./views/view-api.ts";
import { DocumentCharacterCountDialog, type DocumentCharacterCountHandle } from "./shell/DocumentCharacterCountDialog.tsx";
import type { ScreenFileOpen, ScreenNotificationOpen, ScreenOpenScreen, ScreenSetUnsaved } from "@litzio/plugin-sdk";
import { switchableConversations } from "./shell/useAssistantConversationList.ts";
import { assistantFile, useAssistantWindow } from "./shell/useAssistantWindow.ts";
import { findScreenTab, SCREEN_OPEN_WITHOUT_ACTION, screenFileTabTitle, screenTarget, screenTargetKey, withScreenCurrentFile, type ScreenTarget, type ScreenTab, type ViewTab } from "./views/view-page.ts";
import { useHostTabRestore, useTabNavigationMemory } from "./host-tab-restore.ts";
import { childPendingWork, childScreenFile, detachedToken, editorWindow, findDetachedDocument, findDetachedScreen, holdDetachedTab, mainWindow, newDetachedToken, openDetachedWindow, supportsDetachedDocuments, type DetachedTab, type DetachedTarget, type DocumentHandoff, type ScreenFolderContext, type ScreenHandoff, type ScreenPoint } from "./shell/detached-documents.ts";
import { createTabAdmission, recordReopenedDocument, type Tab } from "./tab-admission.ts";
import { HostClientContext } from "./host-context.tsx";
import { getHostClient, hostConnection, sameHostAddress, waitingForDesktopHost, type HostClient } from "./host-client.ts";
import { bindDesktopConnection, disconnectDesktop } from "./desktop-connection.ts";
import { createDesktopUser } from "./shell/desktop-user.ts";
import { createDesktopRuntime, monitorDetachedScreenHost, updateButton } from "./shell/desktop-runtime.ts";
import { createOutsideFolderRevisionMonitor } from "./shell/outside-folder-revisions.ts";
import { narrowWindow } from "./shell/media-query.ts";
import type { RenameFileRequest } from "../shared/file-operations.ts";
import { DangerConfirmation } from "./components/ui/danger-confirmation.tsx";
import { useTableWrap, setTableWrap, relocateTableWrap } from "./table-wrap.ts";
import { activeHighlightSet, chooseHighlightSet, HIGHLIGHT_CONFLICT, observeHighlightSets, refreshHighlightSets, useHighlightSaveProblem, useHighlightState } from "./highlight-sets.ts";
import { HighlightSetMenu } from "./shell/HighlightSetMenu.tsx";
import { productName } from "../../../brand.ts";
import { ASSISTANT_SHORTCUT, ASSISTANT_SWITCH_SHORTCUT, EDITOR_SHORTCUTS, FIND_SHORTCUT, REOPEN_TAB_SHORTCUT, SAVE_SHORTCUT } from "./shortcuts.ts";
import { PanelResize } from "./shell/PanelResize.tsx";
import { SPLIT_DIVIDER_WIDTH, SPLIT_GROUP_MIN_WIDTH, useShellLayout } from "./shell/useShellLayout.ts";
import { modalOpen, useShellShortcuts } from "./shell/useShellShortcuts.ts";
import { usePendingOpens } from "./shell/usePendingOpens.ts";
import { useScreenTabSync, type CheckingScreen } from "./shell/useScreenTabSync.ts";
import { useSplitPanelGroup } from "./shell/useSplitPanelGroup.ts";
import { AssistantPanel, rememberAssistantWidth } from "./shell/AssistantPanel.tsx";
import { AssistantConversationTab, conversationTabItems } from "./shell/AssistantConversationTab.tsx";
import { tabConversation, useAssistantReadTab } from "./shell/conversation-tabs.ts";
import type { AiProvider, AssistantConversationInfo } from "../shared/assistant.ts";
import { NotificationProvider, NotificationSource, ShellNotificationCenter } from "./components/ui/notification-center.tsx";
import { UiError } from "./ui-message.ts";
import { useMessageState, type PlainMessageKey } from "./ui-message.ts";
import { useTranslation } from "react-i18next";
import { i18n } from "./i18n.ts";
import { type Operation } from "./operation.ts";
import { newRecoveryId, recoveryStorage, watchRecoveryChanges, type RecoveryRecord } from "./recovery-storage.ts";
import { discardConfirmedRecovery, prepareRecovery } from "./recovery-restore.ts";
import type { SaveComparison } from "./shell/SaveCompare.tsx";
import { SaveDisplayError } from "./save-error.ts";
import { SaveContentError } from "../shared/save-error.ts";
import { RecoveryList, RecoveryPrompt } from "./shell/Recovery.tsx";
import { flushSync } from "react-dom";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import type { DocumentEditorHandle } from "./DocumentEditor.tsx";
import { DocumentTab, type EditorSession } from "./DocumentTab.tsx";
import { DocumentScroll } from "./DocumentScroll.tsx";
import { ChangesTab } from "./shell/ChangesTab.tsx";
import { DocumentTabs } from "./shell/DocumentTabs.tsx";
import { editorGroups, initialEditorGroups, allTabsPendingWork, openedTab, tabNames, type TabPlacement, type TabPosition } from "./document-tabs.ts";
import { useEditorTabDrag } from "./shell/useEditorTabDrag.ts";
import { messageOf, NativeOpenError, createDocumentRequests } from "./document-session.ts";
import { DOCUMENT_WIDTH_KEY, THEME_KEY, UI_LANGUAGE_KEY, THEME_LABELS, THEMES, readTheme, readUiLanguage, writeTheme, type ThemePreference, readDetachedScreens, readDocumentWidth, readRecentFolders, rememberRecentFolder, visibleRecentFolders, writeDetachedScreens, writeDocumentWidth, type DocumentWidth } from "./preferences.ts";
import { applyTheme, currentTheme } from "./theme.ts";
import { DocumentPanel } from "./shell/DocumentPanel.tsx";
import { DocumentStart } from "./shell/DocumentStart.tsx";
import { MessageArea } from "./shell/MessageArea.tsx";
import { PickerFoldersContext, pickerFavorites, type PickerFolders } from "./shell/picker-folders.ts";
import { NewDialog } from "./shell/NewDialog.tsx";
import { FolderDialog } from "./shell/FolderDialog.tsx";
import { SettingsDialog, type SettingsCategory } from "./shell/SettingsDialog.tsx";
import { UnsavedChangesDialog } from "./shell/UnsavedChangesDialog.tsx";
import { AssistantWorkingDialog, SaveBeforeUpdateDialog, type UnsavedTab } from "./shell/SaveBeforeUpdateDialog.tsx";
import type { DuplicateFileHandler } from "./shell/FileActionDialog.tsx";
import type { CreateExplorerItem } from "./shell/ExplorerNameInput.tsx";
import { ImageRenameCancelled, type ImageRenamer } from "./image-rename.ts";
import { Sidebar } from "./shell/Sidebar.tsx";
import { ActivityBar, moveActivityFocus, type ActivityItem } from "./shell/ActivityBar.tsx";
import { containingRoot, containsFolder, folderChain, knownFolders, useFolderTrees } from "./shell/folder-tree.ts";
import { detachedReferenceDraft, normalizeHostPath, referenceFolderChoices } from "./shell/image-reference-scope.ts";
import { ImageRenameReview, type ImageRenameReviewState } from "./shell/ImageRenameReview.tsx";
import { useOpenRequests } from "./shell/open-requests.ts";
import { useExplorerRequests } from "./shell/useExplorerRequests.ts";
import { hostFilePath, openedFolderSpelling, openTabSpelling } from "./views/screen-path.ts";
import { childPath, documentLocation, splitDocumentPath, unquotePath } from "./shell/document-path.ts";
import { relativeFileLink, resolveRelativeFileLink } from "./link-opening.ts";
import { defaultFilePluginActions, FileOpenDialogs, opensFileTab, type FileOpenDialog } from "./shell/FileOpenDialogs.tsx";
import { DocumentActions, TabFileMenu } from "./shell/DocumentActions.tsx";
import { TopBar } from "./shell/TopBar.tsx";
import appIcon from "@brand-icon";
import darkIcon from "@brand-dark-icon";
import { CommandCenter, type CommandCenterMode } from "./shell/CommandCenter.tsx";
import { activityLine } from "./shell/AssistantHistory.tsx";
import { KeyboardShortcutsDialog } from "./shell/KeyboardShortcutsDialog.tsx";
import type { CommandCenterItem } from "./shell/command-center.ts";
import { ChevronsDown, ChevronsUp, CaseSensitive, MessageSquare, MessagesSquare, Maximize, Minimize, Monitor, Bookmark, Quote, Columns3, Copy, FileDiff, FileText, FolderOpen, Highlighter, History, Keyboard, PanelLeft, PanelRight, PanelRightOpen, ArrowLeftRight, RotateCcw, RotateCw, Save, Search, Settings2, SlidersHorizontal, SquareCode, StretchHorizontal, Blocks, Workflow, X } from "lucide-react";
import type {
  EditorFileResponse,
  DocumentStartResponse,
  FolderEntry,
  FolderResponse,
} from "../shared/document-protocol.ts";
import type { PluginDestination } from "./PluginAbout.tsx";
import { withoutCredentials } from "../shared/web-tab.ts";
import type { RestartCheck } from "../shared/desktop-bridge.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog.tsx";

const SeriesViewer = lazy(() => import("./timeseries/Viewer.tsx"));
const PdfViewer = lazy(() => import("./shell/PdfViewer.tsx").then(module => ({ default: module.PdfViewer })));
const PluginManager = lazy(() => import("./PluginSettings.tsx").then(module => ({ default: module.PluginSettings })));
const WorkflowScreen = lazy(() => import("./workflows/WorkflowScreen.tsx").then(module => ({ default: module.WorkflowScreen })));
const SaveCompare = lazy(() => import("./shell/SaveCompare.tsx"));

// Two groups plus their boundary. 432px per group keeps the split in the default 1440px window
// (1440 - 72px Activity bar - 240px Explorer - 256px docked Outline = 872px of document area).
const SPLIT_MIN_WIDTH = SPLIT_GROUP_MIN_WIDTH * 2 + SPLIT_DIVIDER_WIDTH;


/** The Desktop app's bridge; the browser Editor has none and shows no Desktop UI. */
const desktop = typeof window === "undefined" ? undefined : window.litzioDesktop;
const noDesktopInfo = () => null;
const noSubscription = () => () => {};

type ClosedTab =
  | { kind: "web"; url: string }
  | { kind: "file"; path: string; series?: boolean }
  | ({ kind: "screen" } & ScreenTarget)
  | { kind: "conversation"; entry: AssistantConversationInfo; draft?: string }
  | { kind: "workflows" | "plugin-sources" }
  | { kind: "plugins"; destination?: PluginDestination };

const CLOSED_TAB_LIMIT = 10;

type SaveAsSource = { id: string; client: HostClient; path: string; extension: string; sameFolderOnly?: boolean; pluginFile?: ViewFileAction };
type SaveAsForm = SaveAsSource & { root: string; directory: string; name: string };
type CloseRequest = { id: string; kind: "document"; session: EditorSession }
  | { id: string; kind: "screen"; title: string; lifetime: AbortSignal };
type ScreenUnsaved = { lifetime: AbortSignal } & NonNullable<Parameters<ScreenSetUnsaved>[1]>;

/** Runs a screen's registered Save once. Unmounting ends the wait, even if the plugin never settles its save. */
async function saveScreen(lifetime: AbortSignal, save: NonNullable<ScreenUnsaved["save"]>): Promise<boolean> {
  let abort!: () => void;
  const unmounted = new Promise<false>(resolve => { abort = () => resolve(false); });
  lifetime.addEventListener("abort", abort, { once: true });
  try { return await Promise.race([unmounted, save()]) === true; }
  finally { lifetime.removeEventListener("abort", abort); }
}

function viewerPath(tab: ViewTab) {
  return tab.series?.path ?? tab.pdf ?? tab.html;
}

export function App() {
  return <NotificationProvider><EditorApp /></NotificationProvider>;
}

function EditorApp() {
  const detached = Boolean(detachedToken);
  const [windowId] = useState(() => crypto.getRandomValues(new Uint32Array(4)).join("-"));
  const windowMoveUnavailable = !detached && !supportsDetachedDocuments();
  useSyncExternalStore(hostConnection.subscribe, hostConnection.snapshot, hostConnection.snapshot);
  useEffect(observeHighlightSets, []);
  useTranslation();
  const [fileOperationPending, setFileOperationPending] = useState(false);
  const [fileMovePending, setFileMovePending] = useState(false);
  const deletions = useDeletions();
  const [error, setError, errorCause] = useMessageState("");
  const [tabFullscreen, setTabFullscreen] = useState(false);
  const [navigation, navigate] = useReducer(editorGroups, initialEditorGroups);
  const focusedGroupIndex = navigation.groups.findIndex(group => group.id === navigation.focused);
  const focusedGroup = navigation.groups[focusedGroupIndex]!;
  const activeId = focusedGroup.active;
  const fullscreen = tabFullscreen && Boolean(activeId);
  // Forget full screen once no tab is left, so the next opened tab starts in the normal layout.
  // Decide on the settled navigation, because replacing the only tab closes and opens it in one update.
  if (tabFullscreen && !fullscreen) setTabFullscreen(false);
  const split = navigation.groups.length === 2;
  const {
    assistantModal, keepAssistantFocus, assistantOpen, setAssistantOpen, chooseAssistantOpen, assistantOverlay, assistantSize, setAssistantSize, assistantReturn, closeAssistant, toggleAssistant,
    sidebarSize, setSidebarSize, sidebarOverlay, sidebarOpen, chooseSidebarOpen, closeSidebar, dismissSidebar, sidebarToggle,
    sidebarView, showSidebarView, toggleSidebarView, assistantToggle, pluginToggle,
    documentPanelSize, setDocumentPanelSize, panelOverlay, panelOpen, choosePanelOpen, toggleOutline, outlineToggle,
    splitRatio, setSplitRatio, shell, header, main, titlebar, notifications, notificationSlot, shellReturnFocus,
  } = useShellLayout({ fileOperationPending, fullscreen, detached });
  const newFileButton = useRef<HTMLElement | null>(null);
  // Open folder… returns focus to the control that opened it.
  const dialogReturnFocus = useRef<HTMLElement | null>(null);
  // Retain Host start information when the last tab closes.
  const [start, setStart] = useState<DocumentStartResponse | null>(null);
  const fileActionsToggle = useRef<HTMLButtonElement>(null);
  const [documentWidth, setDocumentWidth] = useState<DocumentWidth>(readDocumentWidth);
  const [folderDialog, setFolderDialog] = useState(false);
  const [saveComparison, setSaveComparison] = useState<SaveComparison | null>(null);
  const saveComparisonReturnFocus = useRef<HTMLElement | null>(null);
  const [theme, setTheme] = useState(currentTheme);
  const [themeProblem, setThemeProblem] = useState(false);
  const changeTheme = (choice: ThemePreference) => {
    void applyTheme(choice);
    setTheme(choice);
    setThemeProblem(!writeTheme(choice));
  };
  useLayoutEffect(() => {
    const sync = (key: string | null, animateTheme: boolean) => {
      if (key === null || key === THEME_KEY) {
        const choice = readTheme();
        if (currentTheme() !== choice) void applyTheme(choice, animateTheme);
        setTheme(choice);
        setThemeProblem(false);
      }
      if (key === null || key === DOCUMENT_WIDTH_KEY) setDocumentWidth(readDocumentWidth());
      if (key === null || key === UI_LANGUAGE_KEY) {
        const language = readUiLanguage();
        if (i18n.resolvedLanguage !== language) void i18n.changeLanguage(language);
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea === window.localStorage) sync(event.key, true);
    };
    window.addEventListener("storage", onStorage);
    sync(null, false);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const [commandMode, setCommandMode] = useState<CommandCenterMode | null>(null);
  const commandOpen = commandMode !== null;
  const commandReturnFocus = useRef<HTMLElement | null>(null);
  const characterCountDialog = useRef<DocumentCharacterCountHandle>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [accountTarget, setAccountTarget] = useState<{ connect?: boolean }>();
  const [settingsCategory, setSettingsCategory] = useState<SettingsCategory>("appearance");
  const [assistantSettingsProvider, setAssistantSettingsProvider] = useState<AiProvider>();
  const [pluginDetail, setPluginDetail] = useState<HTMLDivElement | null>(null);
  const [pluginSources, setPluginSources] = useState<HTMLDivElement | null>(null);
  const [pluginRequest, requestPlugins] = useState<{ official: boolean }>();
  const [pluginDestination, setPluginDestination] = useState<PluginDestination>();
  const shortcutsReturnFocus = useRef<HTMLElement | null>(null);
  const [commandFileFocus, setCommandFileFocus] = useState<string | { id: string; section?: string; checking?: boolean } | null>(null);
  const resume = typeof commandFileFocus === "string" ? null : commandFileFocus;
  const [folderFocus, setFolderFocus] = useState<string | null>(null);
  const pendingFolderFocus = useRef<string | null>(null);
  // Keep the handoff through finalFocus as well as onClosed: the dialog may call them in either
  // order. Reset only for the next picker, so a late default return cannot steal the tree focus.
  function openFolderDialog(): void {
    pendingFolderFocus.current = null;
    setFolderDialog(true);
  }
  const [recentFolders, setRecentFolders] = useState(readRecentFolders);
  const recentFoldersRef = useRef(recentFolders);
  const [allowedRoots, setAllowedRoots] = useState<string[] | undefined>(undefined);
  const visibleRecent = useMemo(() => visibleRecentFolders(recentFolders, allowedRoots), [recentFolders, allowedRoots]);
  const [newDialog, setNewDialog] = useState(false);
  const [saveAsForm, setSaveAsForm] = useState<SaveAsForm>();
  const saveAsReturn = useRef<HTMLElement | null>(null);
  const saveAsFocus = useRef<string | null>(null);
  const pendingScreenCopy = useRef<{ path: string; client: HostClient; file: ViewFileAction } | null>(null);
  const [newDirectory, setNewDirectory] = useState("");
  const [undoConfirmation, setUndoConfirmation] = useState<{ name: string; resolve(value: boolean): void }>();
  const undoFocus = useRef<HTMLElement | null>(null);
  const [figureRenamePending, setFigureRenamePending] = useState(false);
  const [imageRenameReview, setImageRenameReview] = useState<ImageRenameReviewState>();
  const renameImageRef = useRef<ImageRenamer | undefined>(undefined);
  const renameImage = useCallback<ImageRenamer>((...args) => renameImageRef.current!(...args), []);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const detachedTabs = useRef(new Map<string, DetachedTab>());
  const preservedPaths = useRef(new Set<string>());
  const [detachedScreenFolders, setDetachedScreenFolders] = useState<ScreenFolderContext>();
  const handoffReceived = useRef(false);
  const transferred = useRef(false);
  const closingDetachedTab = useRef(false);
  const preserveDetachedTab = useRef(false);
  const closingPrimary = useRef(false);
  const latestTabs = useRef(tabs); latestTabs.current = tabs;
  const assistantAvailable = !detached;
  const htmlViewers = useRef(new Map<string, HtmlViewerHandle>());
  const [viewTabs, setViewTabs] = useState<ViewTab[]>([]);
  const web = !detached && desktop?.web;
  const webLists = useWebLibrary(!!web);
  function addWeb(initial: string, deferred = false) {
    const id = `web-${++nextId.current}`;
    setViewTabs(previous => [...previous, { id, client: getHostClient(), root: "", web: { initial, deferred } }]);
    return id;
  }
  const openWeb = web ? (initial = "") => {
    placeTab(addWeb(initial));
  } : undefined;
  useWebWindows(web || undefined, (id, opener, background) => {
    const group = navigation.groups.find(group => group.tabs.includes(opener));
    setViewTabs(previous => [...previous, { id, client: getHostClient(), root: "", web: { initial: "", opener } }]);
    placeTab(id, group?.id, { before: group?.tabs[group.tabs.indexOf(opener) + 1], background, preserveFocus: background });
  }, id => {
    rememberTabs();
    if (id === activeId) {
      const opener = viewTabs.find(tab => tab.id === id)?.web?.opener;
      if (opener) navigate({ type: "select", id: opener });
      focusAfterClose.current = true;
    }
    setViewTabs(previous => previous.filter(tab => tab.id !== id));
    navigate({ type: "close", id });
  });
  const latestViewTabs = useRef(viewTabs);
  const admittedScreenOpens = useRef(new Set<string>());
  const openingScreenFocus = useRef(new Map<string, Element | null>());
  const finishOpeningScreen = useCallback((id: string) => { openingScreenFocus.current.delete(id); }, []);
  useLayoutEffect(() => {
    latestViewTabs.current = viewTabs;
    admittedScreenOpens.current.clear();
    for (const id of openingScreenFocus.current.keys()) {
      if (!viewTabs.some(tab => tab.id === id)) openingScreenFocus.current.delete(id);
    }
  }, [viewTabs]);
  const detachedScreenFile = useRef<string>(undefined);
  detachedScreenFile.current = detached ? viewTabs.find(tab => tab.screen)?.currentFile : undefined;
  const [checking, setChecking] = useState<CheckingScreen>();
  const { screenCatalog, pluginBadges, pluginUpdates, pluginNotifications, initialNotifications } = useViewScreens(detached ? undefined : windowId, checkScreen);
  const screens = screenCatalog?.screens ?? [];
  const screenClient = hostConnection.getScreenClient();
  const nextScreenOpen = useRef(0);
  useScreenTabSync({ viewTabs, setViewTabs, checking, catalog: screenCatalog, client: screenClient, openScreen });
  function findDetachedScreenTab(key: string) {
    return [...detachedTabs.current.values()].find(item => item.target.kind === "screen" &&
      screenTargetKey(item.target) === key && item.moved && !item.child.closed);
  }

  function checkScreen(request: ScreenCheck, screens: ViewScreen[], client: HostClient) {
    let answered = false;
    const check: PendingScreenCheck = {
      request, deadline: performance.now() + 15_000,
      finish(reply) {
        if (answered) return;
        answered = true;
        setChecking(current => current?.check === check ? undefined : current);
        const send = (result: ScreenReply) => client.request(SCREEN_CHECK_RESULT_ROUTE, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ windowId, id: request.id, revision: request.revision, reply: result }),
        });
        void send(reply).then(async response => {
          if (response.status === 413 && "capture" in reply && reply.capture && "png" in reply.capture) {
            await send({ ...reply, capture: captureTooLarge() });
          }
        }).catch(() => { /* The Host owns the response deadline. */ });
      },
    };
    const screen = screens.find(item => item.plugin === request.plugin && item.id === request.screen);
    if (!screen || screen.codeRevision !== request.revision || client !== hostConnection.getScreenClient()) {
      return check.finish({ code: "screen_unavailable", error: "The requested screen revision is no longer available." });
    }
    const file = request.file;
    const fileOpen = file === undefined ? undefined : { request: ++nextScreenOpen.current,
      actionId: SCREEN_OPEN_WITHOUT_ACTION, path: file };
    const { placement } = queuedPlacement(false);
    if (operationRef.current || fileOperationPending || continuation ||
        !openScreen(screen, { fileOpen, placement, check })) {
      check.finish({ code: "window_refused", error: "The window is busy and cannot open the screen." });
    }
  }

  function openScreen(screen: ViewScreen, options: {
    check?: PendingScreenCheck;
    waitForAdmission?: (pending: Promise<void>) => void;
    fileOpen?: ScreenFileOpen; notificationOpen?: ScreenNotificationOpen; placement?: TabPlacement; focusTab?: boolean; restore?: boolean;
    ifAbsent?: boolean; focusMainOnOpen?: boolean; preserveFocus?: boolean;
  } = {}) {
    const { check, fileOpen, notificationOpen, placement, focusTab, restore, ifAbsent, focusMainOnOpen, preserveFocus } = options;
    const deleting = () => Boolean(fileOpen && deletions.blocks(fileOpen.path));
    if (detached || deleting()) return false;
    const targeted = !!(fileOpen || notificationOpen);
    const client = hostConnection.getScreenClient();
    if (!client) return false;
    const target = screenTarget(screen, fileOpen);
    const key = screenTargetKey(target);
    const existing = findScreenTab(viewTabs, target);
    const child = findDetachedScreenTab(key);
    if ((ifAbsent || preserveFocus && !existing) && admittedScreenOpens.current.has(key)) return true;
    const baseId = fileOpen ? `screen-file:${encodeURIComponent(key)}` : key;
    let id = existing?.id ?? child?.tabId ?? baseId;
    if (fileOpen && !existing && !child) {
      // A rename preserves the mounted tab's ID. Reusing the old filename can open another tab.
      const occupied = new Set([...viewTabs.map(tab => tab.id), ...[...detachedTabs.current.values()]
        .filter(item => !item.child.closed).map(item => item.tabId)]);
      for (let suffix = 1; occupied.has(id); suffix++) id = `${baseId}:${suffix}`;
    }
    const next: ScreenTab = { id, client, screen, fileTarget: target.file, fileOpen, notificationOpen,
      currentFile: fileOpen?.path, root: openedFolderPaths[0] ?? "", label: screen.title };
    // Keep an already focused result in place, including a file-specific tab.
    if (check && existing?.id === activeId && existing?.client === client) {
      setChecking({ tab: id, client, check });
      return true;
    }
    const detachedReply = () => check?.finish({ code: "screen_detached", error: "This screen is in a detached window." });
    if (child) {
      if (check) { detachedReply(); return true; }
      if (preserveFocus) return true;
      const scope = hostConnection.screenScope(client);
      if (!scope) return false;
      if (targeted || child.screenClient !== client) {
        const { client: _client, ...tab } = next;
        child.child.litzioChildWindow?.updateScreen?.(tab, scope);
        child.screenClient = client;
        if (fileOpen) {
          child.target = { kind: "screen", ...target };
          rememberDetachedScreen(target, true);
        }
      }
      if (!placement?.preserveFocus && !(fileOpen && modalOpen())) child.child.focus();
      return true;
    }
    const existingGroup = navigation.groups.find(group => group.tabs.includes(id));
    const group = !placement || targeted ? existingGroup : undefined;
    const destination = placement ? navigation.groups.find(group => group.id === placement.group) : group ?? focusedGroup;
    const destinationBusy = () => destination?.active && destination.active !== id && sessions.current.get(destination.active)?.busyRef.current;
    if (destinationBusy()) return false;
    const admit = () => {
      // The ownership lookup can finish after another request admitted this tab.
      if ((ifAbsent || preserveFocus && !existingGroup) &&
          (admittedScreenOpens.current.has(key) || findScreenTab(latestViewTabs.current, target) || findDetachedScreenTab(key))) return;
      if (preserveFocus && !existingGroup && !splitAvailable.current) return;
      if (!existing) admittedScreenOpens.current.add(key);
      if (check) setChecking({ tab: id, client, check });
      if ((preserveFocus || check || fileOpen && modalOpen()) && !existing) openingScreenFocus.current.set(id, globalThis.document.activeElement);
      if (focusMainOnOpen) window.focus();
      setViewTabs(previous => {
        const existing = previous.find(tab => tab.id === id);
        if (!existing) return [...previous, next];
        if (existing.client === client && !targeted) return previous;
        return previous.map(tab => tab === existing ? (tab.client === client ? {
          ...withScreenCurrentFile(tab, fileOpen?.path ?? tab.currentFile), fileTarget: target.file, fileOpen, notificationOpen,
        } : next) : tab);
      });
      if (sidebarOverlay && !preserveFocus && !(check && placement?.preserveFocus)) closeSidebar();
      if (focusTab) focusAfterClose.current = true;
      if (placement) placeTab(id, placement.group, placement);
      else if (group) activateTab(id);
      else placeTab(id);
      if (restore) rememberDetachedScreen(target, false);
      if (!check && !placement?.preserveFocus && !focusTab && (targeted || group)) requestAnimationFrame(() => {
        if (!fileOpen || !modalOpen()) globalThis.document.getElementById(`tab-${id}`)?.focus({ preventScroll: true });
      });
    };
    if (existingGroup && !fileOpen && !restore) admit();
    else {
      // Another main window can detach this screen after this window has finished restoring.
      const refuse = () => check?.finish({ code: "window_refused", error: "The window could not open the screen." });
      const admission = findDetachedScreen(key, !check && !preserveFocus && !ifAbsent && !restore && !fileOpen).then(async held => {
        if (client !== hostConnection.getScreenClient() || closingPrimary.current) { refuse(); return; }
        if (held && check) { detachedReply(); return; }
        if (held && !preserveFocus && !ifAbsent && fileOpen && !restore) {
          setError({ key: "This screen is open in another window. Open the file from the main window this screen came from." });
          if (!modalOpen()) await findDetachedScreen(key, true);
          return;
        }
        if (!held && !operationRef.current && !deleting() && !destinationBusy()) admit();
        else refuse();
      }).catch(cause => check ? refuse() : setError(messageOf(cause)));
      options.waitForAdmission?.(admission);
    }
    return true;
  }

  function openSiblingScreen(tab: ViewTab, id: string, options?: Parameters<ScreenOpenScreen>[1]): boolean {
    if (detachedToken) return mainWindow()?.litzioMainWindow?.openScreen(detachedToken, window, hostConnection.screenScope(tab.client), id, options) ?? false;
    if (tab.client !== hostConnection.getScreenClient()) return false;
    return openScreenInGroup(tab.screen?.plugin, id, navigation.groups.find(group => group.tabs.includes(tab.id))?.id, options);
  }

  function openScreenInGroup(plugin: string | undefined, id: string, source: number | undefined,
    options?: Parameters<ScreenOpenScreen>[1], focusMainOnOpen?: boolean): boolean {
    if (screenCatalog?.client !== hostConnection.getScreenClient()) return false;
    const screen = screens.find(screen => screen.plugin === plugin && screen.id === id);
    if (!screen || source === undefined) return false;
    const file = options?.file;
    const filePath = file === undefined ? undefined : hostFilePath(file);
    if (file !== undefined && !filePath) return false;
    const openFiles = [...viewTabs.flatMap(tab => tab.screen?.plugin === plugin && tab.screen?.id === id ? [tab.fileTarget?.path] : []),
      ...[...detachedTabs.current.values()].flatMap(({ target, child }) =>
        target.kind === "screen" && !child.closed && target.plugin === plugin && target.screenId === id ? [target.file?.path] : [])];
    const fileTarget = filePath === undefined ? undefined : { actionId: SCREEN_OPEN_WITHOUT_ACTION, path: openTabSpelling(filePath, openFiles) };
    const target = screenTarget(screen, fileTarget);
    const key = screenTargetKey(target);
    const existingTab = findScreenTab(viewTabs, target);
    const ifAbsent = options?.ifAbsent === true;
    const preserveFocus = options?.preserveFocus === true;
    if (ifAbsent && existingTab || (ifAbsent || preserveFocus) && findDetachedScreenTab(key)) return true;
    const targetId = existingTab?.id ?? (fileTarget ? undefined : screenTabId(screen));
    const existing = targetId === undefined ? undefined : navigation.groups.find(group => group.tabs.includes(targetId));
    if (preserveFocus && (existing?.id === source || !existing && admittedScreenOpens.current.has(key))) return true;
    if (operationRef.current || fileOperationPending || continuation) return false;
    if (preserveFocus && !existing && (!canSplit || fullscreen)) return false;
    const group = existing?.id ?? ((options?.beside || preserveFocus) && canSplit && !fullscreen
      ? navigation.groups.find(group => group.id !== source)?.id ?? rightGroup
      : source);
    const active = navigation.groups.find(candidate => candidate.id === group)?.active;
    if (!ifAbsent && active && active !== targetId && sessions.current.get(active)?.busyRef.current) return false;
    return openScreen(screen, {
      fileOpen: fileTarget && { ...fileTarget, request: ++nextScreenOpen.current },
      placement: fileTarget && existing && !preserveFocus ? undefined : { group, preserveFocus },
      focusTab: !preserveFocus && targetId !== activeId,
      ifAbsent, focusMainOnOpen, preserveFocus,
    });
  }

  const openPluginFile = (entry: ViewFileAction, path: string, placement?: TabPlacement, focusTab?: boolean,
    waitForAdmission?: (pending: Promise<void>) => void) => {
    if (busy || operationRef.current || continuation || !screenCatalog ||
        hostConnection.get().state !== "connected" || hostConnection.getScreenClient() !== screenCatalog.client) return false;
    if (deletions.blocks(path)) { setError({ key: "Wait for the current file operation to finish." }); return false; }
    const current = viewFileActions(screens, path).find(candidate => candidate.key === entry.key && candidate.screen.id === entry.screen.id);
    if (!current || (placement && !acceptsTabDrop(placement))) return false;
    cancelPendingFile();
    return openScreen(current.screen, {
      fileOpen: { request: ++nextScreenOpen.current, actionId: current.action.id, path }, placement, focusTab, waitForAdmission,
    });
  };

  const [fileOpenDialog, setFileOpenDialog] = useState<FileOpenDialog>();
  function cancelPendingFile() {
    setFileOpenDialog(dialog => dialog?.kind === "preview" && dialog.pending ? undefined : dialog);
  }
  const screenOpens = { screenCatalog, openScreen, openPluginFile, fileOpenDialog };
  const latestScreenOpens = useRef(screenOpens);
  latestScreenOpens.current = screenOpens;

  async function openChosenFile(choice: ViewFileAction) {
    if (fileOpenDialog?.kind !== "plugin") return false;
    const { entry, client, placement } = fileOpenDialog;
    try {
      const checked = await requestLinkedFile(entry.path, client);
      const latest = latestScreenOpens.current;
      if (latest.fileOpenDialog !== fileOpenDialog || latest.screenCatalog?.client !== client) return false;
      if (checked?.kind === entry.kind) return latest.openPluginFile(choice, entry.path, placement);
      setError({ key: "The file is missing or unavailable: {{path}}", values: { path: entry.path } });
    } catch (cause) {
      if (latestScreenOpens.current.fileOpenDialog === fileOpenDialog) setError(messageOf(cause));
    }
    return false;
  }

  const builtInTasks = [
    { id: "changes", label: i18n.t("Change history"), icon: <History aria-hidden="true" /> },
    { id: "workflows", label: i18n.t("Workflows"), icon: <Workflow aria-hidden="true" /> },
    { id: "plugins", label: i18n.t("Plugin: {{name}}", { name: pluginDestination?.name ?? "" }), icon: <Blocks aria-hidden="true" /> },
    { id: "plugin-sources", label: i18n.t("Plugin sources"), icon: <Blocks aria-hidden="true" /> },
  ] as const;
  const openTasks = builtInTasks.flatMap(task => {
    const group = navigation.groups.find(group => group.tabs.includes(task.id));
    return group ? [{ ...task, group }] : [];
  });
  const activeViewTab = viewTabs.find(tab => tab.id === activeId);
  const activeViewPath = activeViewTab?.fileTarget?.path ?? activeViewTab?.series?.path ?? activeViewTab?.pdf ?? activeViewTab?.html;
  const screenFiles = [...new Set(viewTabs.flatMap(tab => tab.fileTarget ? [tab.fileTarget.path] : []))];
  const screenFileNames = new Map(tabNames(screenFiles.map(path => ({ path }))).map((name, index) => [screenFiles[index]!, name]));
  const screenTabTitle = (tab: ViewTab) => tab.fileTarget && tab.screen
    ? screenFileTabTitle(tab.screen, screenFileNames.get(tab.fileTarget.path)!)
    : tab.label ?? tab.screen?.title ?? "";
  const taskTabs = [...viewTabs.map(tab => ({
    id: tab.id, path: tab.web?.page?.url || tab.web?.initial || (tab.fileTarget?.path ?? viewerPath(tab) ?? tab.root),
    icon: tab.web ? <WebIcon page={tab.web.page} /> : tab.screen ? <PluginIcon client={tab.client} plugin={tab.screen.plugin}
      digest={tab.screen.primary ? screens.find(screen => screen.plugin === tab.screen!.plugin)?.iconDigest : undefined}
      fallback={(() => { const Icon = viewScreenIcon(tab.screen.icon); return <Icon aria-hidden="true" />; })()} /> : undefined,
    title: tab.web ? webTitle(tab.web.page, tab.web.initial) || i18n.t("New web tab") : screenTabTitle(tab),
  })),
    ...openTasks.map(({ id, label, icon }) => ({ id, path: id, title: label, icon }))];
  const narrow = useSyncExternalStore(narrowWindow.subscribe, narrowWindow.get, narrowWindow.get);
  const [mainWidth, setMainWidth] = useState(0);
  // Docked panels can leave a narrow tab row even when the window is wide.
  const compactTabActions = split || narrow || (mainWidth > 0 && mainWidth < 512);
  const canSplit = mainWidth >= SPLIT_MIN_WIDTH;
  const showSplit = split && canSplit;
  const focusOnly = fullscreen && !showSplit;
  const visiblePlugins = viewTabs.flatMap(tab => {
    const visible = focusOnly ? activeId === tab.id : navigation.groups.some(group => group.active === tab.id);
    return visible && tab.screen ? [tab.screen.plugin] : [];
  });
  const taskVisible = (id: string) => focusOnly ? activeId === id : navigation.groups.some(group => group.active === id);
  const pluginsShown = !fullscreen && sidebarOpen && sidebarView === "plugins";
  const [visitedPlugins, setVisitedPlugins] = useState(false);
  if (!visitedPlugins && (pluginsShown || pluginDestination || pluginSources)) setVisitedPlugins(true);
  const workflowsVisible = taskVisible("workflows");
  const workflowClient = getHostClient();
  const workflowData = useWorkflowRuns(workflowClient, hostConnection.get().state === "connected" && (!detached || workflowsVisible), workflowsVisible);
  const splitWidth = mainWidth - SPLIT_DIVIDER_WIDTH;
  const maxLeftWidth = splitWidth - SPLIT_GROUP_MIN_WIDTH;
  const leftWidth = Math.max(SPLIT_GROUP_MIN_WIDTH, Math.min(maxLeftWidth, splitRatio * splitWidth));
  const splitAvailable = useRef(false);
  const tabMemory = useTabNavigationMemory(tabs, viewTabs, navigation, activeId,
    [...preservedPaths.current, ...[...detachedTabs.current.values()].flatMap(item => item.moved && item.target.kind === "document" ? [item.target.path] : [])], detached);
  const { tabsRestored, rememberTabs, startupOverrides, markStartupOverride } = tabMemory;
  const sessions = useRef(new Map<string, EditorSession>());
  const [, refreshShell] = useReducer(value => value + 1, 0);
  const reportSession = useCallback((id: string, next: EditorSession | null) => {
    if (next) sessions.current.set(id, next);
    else sessions.current.delete(id);
    refreshShell();
  }, []);
  const [recoveryRecords, setRecoveryRecords] = useState<RecoveryRecord[]>([]);
  const [recoveryProblem, setRecoveryProblem] = useMessageState("");
  const [recoveryReview, setRecoveryReview] = useState<{ record: RecoveryRecord; reason: string } | null>(null);
  const refreshRecovery = useCallback(async (client?: HostClient, reopening?: ReadonlySet<string> | { id: string }) => {
    const retained = latestTabs.current.flatMap(tab => tab.retainedRecoveryIds ?? []);
    try {
      let records = await recoveryStorage.list();
      if (client && reopening) {
        const discarded = await Promise.all(records.filter(record => "id" in reopening ? record.id === reopening.id : reopening.has(record.path))
          .map(record => discardConfirmedRecovery(record, client)));
        if (discarded.some(Boolean)) records = await recoveryStorage.list();
      }
      // Only retire IDs known before this read. Another Reload may have retained a newer copy.
      const gone = retained.filter(id => !records.some(record => record.id === id));
      if (gone.length) setTabs(previous => previous.map(tab => tab.retainedRecoveryIds?.some(id => gone.includes(id))
        ? { ...tab, retainedRecoveryIds: tab.retainedRecoveryIds.filter(id => !gone.includes(id)) } : tab));
      setRecoveryRecords(records.filter(record => ![...detachedTabs.current.values()].some(
        item => item.moved && !item.child.closed && item.target.kind === "document" && item.target.path === record.path)));
      setRecoveryProblem("");
      return records;
    } catch (cause) {
      setRecoveryProblem({ key: "Local recovery is unavailable: {{reason}}. Save or copy your work before closing.", values: { reason: messageOf(cause) } });
      return null;
    }
  }, []);
  const retainRecovery = useCallback((id: string, recoveryId: string) => {
    const owner = latestTabs.current.find(tab => tab.id === id && tab.recoveryId === recoveryId);
    if (!owner) return;
    const next = newRecoveryId();
    setTabs(previous => previous.map(tab => tab.id === id && tab.recoveryId === recoveryId
      ? { ...tab, recoveryId: next, retainedRecoveryIds: [...(tab.retainedRecoveryIds ?? []), recoveryId] } : tab));
    // Reuse the reopen check for this copy only, including a Save that settled during Reload.
    void refreshRecovery(owner.client, { id: recoveryId });
  }, [refreshRecovery]);
  function reviewRecovery(record: RecoveryRecord, preserveCurrent = false): void {
    let reason = "";
    try { prepareRecovery(record); } catch (cause) { reason = messageOf(cause); }
    setRecoveryReview(previous => preserveCurrent && previous ? previous : { record, reason });
  }
  async function offerRecovery(file: EditorFileResponse, client: HostClient): Promise<void> {
    const records = await refreshRecovery(client, new Set([file.path]));
    const matching = records?.find(record => record.path === file.path && !latestTabs.current.some(tab => tab.recoveryId === record.id));
    if (matching) reviewRecovery(matching, true);
  }
  async function deleteRecovery(record?: RecoveryRecord): Promise<void> {
    let changed: RecoveryRecord | undefined;
    try { changed = await recoveryStorage.delete(record); await refreshRecovery(); }
    catch (cause) { setRecoveryProblem({ key: "Could not delete local recovery: {{reason}}", values: { reason: messageOf(cause) } }); throw cause; }
    if (changed) {
      reviewRecovery(changed);
      throw new UiError({ key: "The record changed and was not deleted. Review the latest copy." });
    }
    if (record) setRecoveryReview(null);
  }
  const nextId = useRef(0);
  const focusAfterClose = useRef(false);
  const closedTabs = useRef<ClosedTab[]>([]);
  const reopeningTab = useRef(false);
  function rememberClosedTab(tab: ClosedTab): void {
    closedTabs.current.push(tab);
    if (closedTabs.current.length > CLOSED_TAB_LIMIT) closedTabs.current.shift();
  }
  const [operation, setOperation] = useState<Operation | "">("loading");
  const operationRef = useRef(true);
  // Pending reads belong to their destination group and captured Host, not the window lock.
  const { opens, pending: pendingOpens } = usePendingOpens(navigation);

  const queuedOpens = useRef(Promise.resolve());
  const openQueuedFileRef = useRef(openQueuedFile);
  openQueuedFileRef.current = openQueuedFile;
  // The window receives `litzio open` requests with or without opened folders. Detached tabs do not.
  useOpenRequests(detached ? undefined : windowId, (files, client) => {
    for (const file of files) queuedOpens.current = queuedOpens.current.then(() => openQueuedFileRef.current(file, client));
  });
  const revisionChecks = () => [...sessions.current.values()].filter(owner => !owner.busyRef.current && !deletions.holds(owner.openedPath)).map(owner => {
    const path = owner.openedPath, expected = owner.acknowledgedRevision;
    return { path, accept: (revision: string | null) => owner.observeRevision(revision, expected) };
  });
  // HTML tabs keep their own entry check; favorites only decide whether it rides Explorer polling or window activation.
  const htmlRevisionChecks = () => viewTabs.flatMap(({ id, html }) => html ? [{ path: html,
    accept: (revision: string | null) => { if (!operationRef.current && !deletions.holds(html)) htmlViewers.current.get(id)?.observe(revision); } }] : []);
  // Opened folders are checked every 2 seconds. A file operation's own disk change can land there
  // before its reply updates the tabs, so those checks wait for the next one. A deletion pauses only its own files.
  const folders = useFolderTrees(async (...args) => deletions.keepListed(await requestFolder(...args)), setError, () => [
    ...revisionChecks(),
    ...htmlRevisionChecks(),
    ...viewTabs.flatMap(tab => {
      const path = tab.currentFile;
      // The Host applies its file policy to each path; a refused path is never observed.
      if (!path || tab.client !== hostConnection.getScreenClient()) return [];
      return [{ path, client: tab.client, accept: (revision: string | null) => {
        if (tab.currentFileRevision?.revision === revision || hostConnection.getScreenClient() !== tab.client) return;
        // The tab can be closed, replaced or retargeted while this request is in flight.
        setViewTabs(previous => previous.includes(tab)
          ? previous.map(current => current === tab ? { ...tab, currentFileRevision: { path, revision } } : current)
          : previous);
      } }];
    }),
  ].map(check => ({ ...check, accept: (revision: string | null) => { if (!operationRef.current && !deletions.holds(check.path)) check.accept(revision); } })),
  viewTabs.some(tab => !!tab.screen));
  const openedFolderPaths = useMemo(() => folders.trees.map(tree => tree.root), [folders.trees]);
  const screenRoots = detachedScreenFolders?.roots ?? openedFolderPaths;
  const favoriteFolders = useMemo(() => pickerFavorites(folders.trees), [folders.trees]);
  const hostUrl = getHostClient().url("/");
  const windowPickerFolders = useMemo<PickerFolders>(() => ({ host: hostUrl, favorites: favoriteFolders, recent: visibleRecent, allowedRoots }),
    [hostUrl, favoriteFolders, visibleRecent, allowedRoots]);
  const pickerFolders = detachedScreenFolders?.picker ?? windowPickerFolders;
  const onAssistantTurnFinished = () => {
    folders.checkRevisions();
    for (const { moved, child } of detachedTabs.current.values()) {
      try { if (moved && !child.closed) child.litzioChildWindow?.checkRevisions(); }
      catch { /* The child can navigate away independently. */ }
    }
  };
  const revealFile = !detached && desktop?.showFileInExplorer ? async (path: string) => {
    try { await desktop.showFileInExplorer(path); }
    catch { setError({ key: "Could not show the file in File Explorer. Check that it still exists and is accessible." }); }
  } : undefined;

  const openedRoots: {path:string;id:string}[] = folders.trees.flatMap(tree => {
    const id = tree.nodes.get(tree.root)?.rootId;
    return id ? [{path:tree.root,id}] : [];
  });
  // Only detached Save As still requires the original Explorer root.
  const openViewDocument = async (path: string, client: HostClient, signal: AbortSignal, source: "screen" | "saved-copy" = "saved-copy"): Promise<import("@litzio/plugin-sdk").ScreenOpenDocumentResult> => {
    const root = source === "saved-copy" ? openedRoots.find(root => folderChain(root.path,path).length > 0) : undefined;
    const check = (resolved?: string) => {
      signal.throwIfAborted(); client.assertCurrent();
      if (root && !foldersRef.current.trees.some(tree => tree.root === root.path && tree.nodes.get(tree.root)?.rootId === root.id)) throw new Error(i18n.t("Unavailable"));
      if (source === "screen" && resolved !== undefined && resolved.replaceAll("\\", "/") !== path.replaceAll("\\", "/")) throw new Error(i18n.t("Unavailable"));
    };
    try {
      check();
      if (source === "saved-copy") {
        if (!root) throw new Error(i18n.t("Unavailable"));
        const response = await client.request(`/api/folder?root=${encodeURIComponent(root.path)}`, {cache:"no-store", signal});
        const listing = await response.json() as Partial<FolderResponse>;
        check();
        if (!response.ok || listing.rootId !== root.id) throw new Error(i18n.t("Unavailable"));
      }
      const problem = await openFile(path,"",navigation.focused,client,{signal,check});
      signal.throwIfAborted();
      if (problem === null) throw new Error(i18n.t("Unavailable"));
      if (problem) throw new Error(problem);
      return {status:"opened",path};
    } catch (cause) {
      signal.throwIfAborted();
      return {status:"refused",path,message:messageOf(cause)};
    }
  };
  const foldersRef = useRef(folders);
  foldersRef.current = folders;
  const revisionChecksRef = useRef(revisionChecks);
  revisionChecksRef.current = () => [...revisionChecks(), ...htmlRevisionChecks()];
  useEffect(() => {
    const monitor = createOutsideFolderRevisionMonitor({
      checks: () => revisionChecksRef.current(),
      inOpenedFolder: path => !!foldersRef.current.rootOf(path),
      visible: () => globalThis.document.visibilityState === "visible",
      request: (path, init) => getHostClient().request(path, init),
    });
    window.addEventListener("focus", monitor.resume);
    globalThis.document.addEventListener("visibilitychange", monitor.resume);
    return () => {
      monitor.dispose();
      window.removeEventListener("focus", monitor.resume);
      globalThis.document.removeEventListener("visibilitychange", monitor.resume);
    };
  }, []);
  // Tab reporting rerenders the shell; keep this memoized tab prop stable and read live trees.
  const onAssetChange = useCallback((documentPath: string, assetPath: string) => {
    const { directory } = splitDocumentPath(documentPath);
    const separator = documentPath.includes("\\") ? "\\" : "/";
    foldersRef.current.refreshParents(directory + assetPath.replace(/^\.\//, "").replaceAll("/", separator));
  }, []);
  const [notice, setNotice, noticeCause] = useMessageState("");
  const [openRefusal, setOpenRefusal] = useState<{ path: string; reason: string; action: string; code?: string } | null>(null);
  const openRefusalReturnFocus = useRef<HTMLElement | null>(null);
  const [continuation, setContinuation] = useState<(CloseRequest & { batch?: boolean }) | null>(null);
  const documentClose = continuation?.kind === "document" ? continuation.session : undefined;
  const [continuationPending, setContinuationPending] = useState(false);
  const continuationRunning = useRef(false);
  const continuationReturnFocus = useRef<HTMLElement | null>(null);
  // Close handlers read the latest report, including reports made before React renders the indicator.
  const screenUnsavedRef = useRef(new Map<string, ScreenUnsaved>());
  const screenUnsaved = screenUnsavedRef.current;
  function reportScreenUnsaved(id: string, unsaved: boolean, lifetime: AbortSignal, options?: Parameters<ScreenSetUnsaved>[1]): void {
    const previous = screenUnsavedRef.current;
    const report = previous.get(id);
    const save = options?.save;
    if (unsaved ? report?.lifetime === lifetime && report.save === save : report?.lifetime !== lifetime) return;
    const next = new Map(previous);
    if (unsaved) next.set(id, { lifetime, save });
    else next.delete(id);
    screenUnsavedRef.current = next;
    // Screens can register a fresh callback on every render. Only dirty state, lifetime and
    // Save availability change the shell, so a callback replacement cannot trigger another render.
    if (!unsaved || report?.lifetime !== lifetime || Boolean(report.save) !== Boolean(save)) refreshShell();
  }
  const emptyEditorRef = useRef<DocumentEditorHandle>(null);
  const emptyImageRef = useRef<HTMLElement | null>(null);
  const session = activeId ? sessions.current.get(activeId) : undefined;
  const assistantReadId = useAssistantReadTab(activeId, navigation);
  const assistant = useAssistantWindow({ available: assistantAvailable, windowId, open: assistantOpen, setOpen: chooseAssistantOpen,
    returnFocus: assistantReturn, toggle: assistantToggle, commandOpen,
    sidebar: { rosterShown: !fullscreen && sidebarOpen && sidebarView === "assistant", overlay: sidebarOverlay, close: closeSidebar, dismiss: dismissSidebar },
    folders: openedFolderPaths, activeView: viewTabs.find(tab => tab.id === assistantReadId),
    session: assistantReadId ? sessions.current.get(assistantReadId) : undefined,
    notificationButton: () => notifications.current?.querySelector<HTMLButtonElement>(".notification-center > button") ?? null,
    tabs: { navigation, focusOnly, besideDisabled: !canSplit || fullscreen, select: id => activateTab(id), place: (id, beside) => {
      if (sidebarOverlay) closeSidebar();
      if (assistantOverlay) setAssistantOpen(false);
      focusAfterClose.current = true;
      placeTab(id, beside && canSplit && !fullscreen ? navigation.groups.find(group => group.id !== navigation.focused)?.id ?? rightGroup : navigation.focused);
    } } });
  const allTabs = [...taskTabs, ...conversationTabItems(assistant.tabs.open, assistant.list), ...tabs];
  // Show Outline only beside a native document while retaining the user's docking choice.
  const documentPanelOpen = panelOpen && !activeViewTab && session?.kind === "native";
  const { splitLeftFocus, splitLeftDockedPanel, panelHeld } = useSplitPanelGroup({
    showSplit, focusedGroupIndex, documentPanelOpen, assistantOpen, panelOverlay, fullscreen,
  });
  const documentPanelShown = documentPanelOpen || panelHeld;
  const nativeSession = session?.kind === "native" ? session : undefined;
  // A fresh editor action replaces an older shell notice such as Copy path.
  useLayoutEffect(() => { if (nativeSession?.noticeAction) setNotice(""); }, [nativeSession?.noticeAction]);
  const {
    editorRef = emptyEditorRef, document, outlineStore, view = "visual",
    imageChoice = null, imageReturnFocus = emptyImageRef,
  } = nativeSession ?? {};
  // A panel held through a press keeps the outline it showed.
  const shownOutline = useRef(outlineStore);
  if (documentPanelOpen) shownOutline.current = document ? outlineStore : undefined;
  const imageClient = imageChoice?.client ?? getHostClient();
  const { openedPath = "", draftActive = false, documentDirty = false, reloadDialog = false } = session ?? {};
  const visibleDocumentPath = openedPath || (!focusOnly ? navigation.groups.map(group =>
    group.active ? sessions.current.get(group.active)?.openedPath : undefined).find(Boolean) : undefined);
  const screenNewDirectory = visibleDocumentPath
    ? openedFolderPaths.map(root => folderChain(root, visibleDocumentPath).at(-1)).find(Boolean) : undefined;
  /** What a detached window needs from this one, sent again when it changes. */
  const screenFolders: ScreenFolderContext = { roots: openedFolderPaths, picker: windowPickerFolders, directory: screenNewDirectory };
  const tableWrapPath = nativeSession ? openedPath : "";
  const tableWrap = useTableWrap(tableWrapPath);
  const highlightState = useHighlightState();
  const highlightProblem = useHighlightSaveProblem();
  useEffect(() => {
    if (settingsOpen) return;
    if (highlightProblem === "conflict") setError({ key: HIGHLIGHT_CONFLICT });
    if (highlightProblem === "rejected") setError({ key: "The Host rejected the highlight change. Refresh the settings and try again." });
    if (highlightProblem === "uncertain") setError({ key: "The highlight change could not be confirmed. Check the settings before trying again." });
  }, [settingsOpen, highlightProblem, setError]);
  const highlightPath = activeViewTab?.pdf ?? tableWrapPath;
  const activeHighlight = activeHighlightSet(highlightPath, highlightState);
  const busy = Boolean(operation || fileOperationPending || session?.busy || continuationPending);
  // Match the window-level navigation guard; a tab-owned Save still permits Settings diagnostics.
  const settingsDisabled = Boolean(operation || fileOperationPending || continuation);
  const switching = Boolean(operation || session?.switching);
  // Commands on the active document also wait while the Host deletes that file.
  const documentBusy = busy || Boolean(session && deletions.holds(session.openedPath));
  function compareBeforeSave(returnFocus: HTMLElement | null, owner = session, reason: "save" | "external" | "normalization" = "save"): void {
    if (!owner || operationRef.current || owner.busy || deletions.holds(owner.openedPath)) return;
    const edited = owner.documentDirty || owner.draftActive;
    if (reason !== "external" && !edited && !(owner.kind === "native" && owner.normalizationPending)) return;
    saveComparisonReturnFocus.current = returnFocus;
    if (owner.kind === "text") {
      const snapshot = owner.getSnapshot();
      setSaveComparison({ client: owner.client, path: snapshot.file.path, revision: snapshot.file.revision, text: snapshot.text });
      return;
    }
    const submitted = owner.editorRef.current?.getDocument();
    const initialView = reason === "normalization" || (reason === "save" && !edited) ? "source" : undefined;
    try { setSaveComparison({ client: owner.client, path: owner.openedPath, revision: owner.acknowledgedRevision, bibliography: structuredClone(owner.bibliography), submitted, initialView, request: owner.savePreviewRequest() }); }
    catch (cause) {
      const failure = cause instanceof SaveContentError ? cause : new SaveContentError(messageOf(cause), undefined, { phase: "collect", cause });
      setSaveComparison({ client: owner.client, path: owner.openedPath, revision: owner.acknowledgedRevision, bibliography: structuredClone(owner.bibliography), submitted, failure: new SaveDisplayError([failure], submitted) });
    }
  }
  const save = () => session?.save();
  const compareExternal = useCallback((owner: EditorSession) => {
    compareBeforeSave(globalThis.document.activeElement as HTMLElement, owner, "external");
  }, []);
  const showSource = () => nativeSession?.showSource();
  const setView = (next: "read" | "visual" | "source") => nativeSession?.setView(next);
  const reload = () => session?.reload();
  const reloadFromDisk = () => session?.reloadFromDisk();
  const setReloadDialog = (open: boolean) => session?.setReloadDialog(open);
  const closeImageChoice = () => nativeSession?.closeImageChoice();
  const selectImage = async (source: string) => nativeSession ? nativeSession.selectImage(source) : "";

  useEffect(() => {
    globalThis.document.title = openedPath ? `${splitDocumentPath(openedPath).name} — ${productName(i18n.language)}` : productName(i18n.language);
  }, [openedPath, i18n.language]);

  useEffect(() => {
    if (!commandFileFocus) return;
    if (resume) {
      // Recovery may replace the admitted tab. A user switch cancels the jump.
      if (resume.id !== activeId) { setCommandFileFocus(null); return; }
      if (resume.checking || recoveryReview) return;
    } else {
      if (openRefusal || recoveryReview) { setCommandFileFocus(null); return; }
      if (session?.openedPath !== commandFileFocus) return;
    }
    if (!session || busy) return;
    if (resume && session.view !== "visual") { session.setView("visual"); return; }
    // Tiptap's EditorContent reattaches its DOM during Strict Mode's mount replay. Focus after
    // that commit, before the next input event; a later tab/modal change cancels this handoff.
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const target = session.editorRef.current?.getFocusTarget();
      if (!target?.isConnected) return;
      if (resume && session.kind === "native") session.revealItem({ section: resume.section });
      else {
        if (resume && session.kind === "text" && session.input.current) {
          session.input.current.setSelectionRange(0, 0);
          session.input.current.scrollTop = 0;
        }
        target.focus({ preventScroll: true });
      }
      setCommandFileFocus(null);
    });
    return () => { cancelled = true; };
  }, [commandFileFocus, resume, activeId, busy, session, openRefusal, recoveryReview]);

  function activateTab(id: string, explicit = true): void {
    const group = navigation.groups.find(group => group.tabs.includes(id));
    if (!group || explicit && (operationRef.current || continuation)) return;
    if (explicit) opens.cancel(group.id);
    // Actual focus always follows a visible document, even while Open/Save is pending.
    // Switching a group's hidden tab still waits for that group's current operation.
    if (group.active !== id && (!explicit || group.active && sessions.current.get(group.active)?.busyRef.current)) return;
    openingScreenFocus.current.delete(id);
    if (id !== "changes" && (explicit || id !== activeId)) rememberTabs();
    if (id === activeId) return;
    navigate({ type: "select", id });
    setError("");
    setNotice("");
  }
  // DocumentTab reports session changes to the shell. Keep its callback prop stable so
  // that report alone cannot cause another memoized tab render/report cycle.
  const activateTabRef = useRef(activateTab);
  activateTabRef.current = activateTab;
  const focusDocument = useCallback((id: string) => activateTabRef.current(id, false), []);
  const revealDocument = useCallback((id: string) => activateTabRef.current(id), []);
  function focusViewTab(id: string, event: React.FocusEvent<HTMLDivElement>): void {
    const openingFocus = openingScreenFocus.current.get(id);
    if (openingFocus === undefined) {
      focusDocument(id);
      return;
    }
    // Screen code loads after the panel appears. Respect focus the user moved while it loaded.
    const previous = event.relatedTarget ?? openingFocus;
    const doc = event.currentTarget.ownerDocument;
    if (doc.hasFocus() && (previous instanceof HTMLElement || previous instanceof SVGElement) &&
        previous.isConnected && !event.currentTarget.contains(previous)) previous.focus({ preventScroll: true });
    const focused = doc.activeElement;
    if ((focused instanceof HTMLElement || focused instanceof SVGElement) && event.currentTarget.contains(focused)) focused.blur();
  }
  useLayoutEffect(() => {
    if (focusAfterClose.current) {
      focusAfterClose.current = false;
      const target = activeId ? globalThis.document.getElementById(`${fullscreen ? "panel" : "tab"}-${activeId}`)
        : globalThis.document.querySelector<HTMLElement>('.document-start-actions button');
      target?.focus({ preventScroll: true });
    }
  }, [activeId, tabs.length, navigation, fullscreen]);

  function enterFullscreen(groupActive = activeId): void {
    if (!groupActive || fullscreen) return;
    if (groupActive !== activeId) activateTab(groupActive);
    setTabFullscreen(true);
  }

  const wasFullscreen = useRef(false);
  useLayoutEffect(() => {
    if (wasFullscreen.current === fullscreen) return;
    wasFullscreen.current = fullscreen;
    const frame = requestAnimationFrame(() => {
      const doc = globalThis.document;
      if (doc.activeElement !== doc.body) return;
      const target = activeId ? doc.getElementById(`${fullscreen ? "panel" : "tab"}-${activeId}`)
        : doc.querySelector<HTMLElement>('.document-start-actions button');
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [fullscreen, activeId]);

  function placeTab(id: string, group = navigation.focused, position?: TabPosition): void {
    opens.cancel(group);
    navigate({ ...position, type: "open", id, group });
    rememberTabs();
  }
  const rightGroup = navigation.groups[1]?.id ?? 1 - navigation.groups[0]!.id;
  const openWebBeside = useRef<(id: string, url: string) => void>(() => {});
  openWebBeside.current = (id, url) => {
    const source = navigation.groups.find(group => group.active === id);
    if (!web || !source || !canSplit || operationRef.current || continuation || sessions.current.get(id)?.busyRef.current) return;
    placeTab(addWeb(withoutCredentials(url)), navigation.groups.find(group => group !== source)?.id ?? rightGroup);
  };
  const followWebLink = useCallback((id: string, url: string) => openWebBeside.current(id, url), []);
  function moveTab(id: string, right = false, placement?: TabPlacement): void {
    if (operationRef.current || continuation || (!placement && !canSplit) || sessions.current.get(id)?.busyRef.current) return;
    const owner = navigation.groups.find(group => group.tabs.includes(id));
    const target = placement?.group ?? (right ? rightGroup : navigation.groups.find(group => group !== owner)?.id);
    if (target === undefined) return;
    if (placement && owner?.id === target && owner.active === id && navigation.focused === target &&
        (placement.before === undefined || placement.before === id)) return;
    focusAfterClose.current = true;
    placeTab(id, target, placement);
  }

  function acceptsTabDrop(placement: TabPlacement, id?: string): boolean {
    if (fullscreen || operationRef.current || fileOperationPending || continuation) return false;
    const target = navigation.groups.find(group => group.id === placement.group);
    if (!target && (!canSplit || split)) return false;
    if (target?.active && sessions.current.get(target.active)?.busyRef.current) return false;
    return id === undefined || (navigation.groups.some(group => group.tabs.includes(id)) && !sessions.current.get(id)?.busyRef.current);
  }
  /** The file "Add to chat" attaches from a tab: the one the Assistant reads while that tab is active. */
  const chatFile = (id: string) => assistantFile(viewTabs.find(tab => tab.id === id), sessions.current.get(id));
  const tabDrag = useEditorTabDrag({
    enabled: !fullscreen && !operation && !fileOperationPending && !continuation,
    canSplit, accepts: acceptsTabDrop,
    move: (id, placement) => moveTab(id, false, placement),
    moveOut: detached ? undefined : moveOutOfWindow,
    canMoveFile: (entry, root, folder) => {
      if (operationRef.current || deletions.blocks(entry.path) || deletions.blocks(folder) || [...sessions.current.values()].some(owner => owner.busyRef.current)) return;
      const tree = folders.trees.find(tree => tree.root === root);
      if (tree) return tree.nodes.get(folder)?.entries.some(item => item.name === entry.name) ? "collision" : "allowed";
    },
    moveFile: (entry, root, folder, destinationRoot) => {
      void renameFile(root, entry, undefined, undefined, getHostClient(), folder, destinationRoot)
        .catch(cause => setError(cause instanceof Error ? cause : messageOf(cause)));
    },
    chat: assistantAvailable ? { file: chatFile, add: assistant.dropToChat } : undefined,
  });

  useLayoutEffect(() => {
    const area = main.current;
    if (!area) return;
    const shellElement = area.closest(".app-shell");
    const panel = shellElement?.querySelector<HTMLElement>(":scope > .document-panel");
    const measure = () => {
      const reservedLeftPanel = shellElement?.classList.contains("app-shell--split-left-panel") && panel
        ? panel.getBoundingClientRect().width : 0;
      const width = Math.max(0, area.getBoundingClientRect().width - reservedLeftPanel);
      splitAvailable.current = width >= SPLIT_MIN_WIDTH;
      setMainWidth(width);
      if (!fullscreen && !splitAvailable.current) navigate({ type: "merge" });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    if (panel) observer.observe(panel);
    measure();
    return () => observer.disconnect();
  }, [split, fullscreen, splitLeftDockedPanel]);

  const { acceptFile, reopenDocument, restoreRecovery, addInitial } = createTabAdmission({
    tabs, latestTabs, nextId, startupOverrides, splitAvailable, focused: navigation.focused,
    sessions, setTabs, navigate, placeTab, rememberTabs, setRecoveryReview, refreshRecovery,
  });
  const [desktopUser] = useState(() => desktop && !detached ? createDesktopUser(desktop) : undefined);
  const changes = useHostTabRestore({
    memory: tabMemory, desktop, addInitial, detached, restoreWeb: url => addWeb(url, true),
    refreshRecovery, reviewRecovery, setStart, setAllowedRoots, setTabs, navigate,
    setError, operationRef, setOperation,
    // The window and its documents come first; until the answer the user button shows a person.
    onRestored: () => desktopUser?.read(),
  });

  function focusDetached(path: string, focus = true, openClient?: HostClient): boolean {
    const item = [...detachedTabs.current.values()].find(item => item.moved && item.target.kind === "document" && item.target.path === path && !item.child.closed);
    if (!item) return false;
    if (focus) item.child.focus();
    if (openClient && item.target.kind === "document") {
      const target = item.target;
      void recordReopenedDocument(openClient, target, canonicalPath => {
        if (item.child.closed || ![...detachedTabs.current.values()].includes(item) || item.target !== target) return false;
        target.canonicalPath = canonicalPath;
        return true;
      });
    }
    return true;
  }

  async function focusDetachedDocument(client: HostClient, path: string, focus = true): Promise<boolean> {
    return focusDetached(path, focus) || await findDetachedDocument(client.url("/"), path, focus);
  }

  function canHandoff(owner?: EditorSession): owner is EditorSession {
    return Boolean(!windowMoveUnavailable && owner?.editorRef.current && sameHostAddress(owner.client, getHostClient()) && !operationRef.current &&
      !owner.busyRef.current && !deletions.holds(owner.openedPath) && !owner.draftActive && !continuation &&
      (owner.kind !== "native" || !owner.pendingRevision("awaiting")));
  }

  function captureHandoff(id: string): DocumentHandoff | undefined {
    const tab = latestTabs.current.find(tab => tab.id === id);
    const owner = sessions.current.get(id);
    if (!tab || !canHandoff(owner)) return;
    return { kind: "document", canonicalPath: tab.file.canonicalPath, snapshot: owner.getSnapshot(), recoveryId: tab.recoveryId, retainedRecoveryIds: tab.retainedRecoveryIds };
  }

  function addHandoff({ snapshot, recoveryId, retainedRecoveryIds, canonicalPath }: DocumentHandoff): void {
    const id = `document-${++nextId.current}`;
    const file = { ...snapshot.file, canonicalPath };
    const tab = { id, client: getHostClient(), path: file.path, file, recoveryId, retainedRecoveryIds, restored: snapshot };
    setTabs(previous => [...previous, tab]);
    placeTab(id);
    if (!detached) rememberTabs();
  }

  function moveToWindow(id: string, at?: ScreenPoint): void {
    const screen = viewTabs.find(tab => tab.id === id && tab.screen);
    const file = latestTabs.current.find(tab => tab.id === id)?.file;
    const path = file?.path;
    let target: DetachedTarget;
    if (screen?.screen) {
      if (!canMoveScreen(screen)) return;
      target = { kind: "screen", ...screenTarget(screen.screen, screen.fileTarget) };
    } else {
      if (!path || !canHandoff(sessions.current.get(id)) || focusDetached(path)) return;
      target = { kind: "document", path, canonicalPath: file.canonicalPath };
    }
    if ([...detachedTabs.current.values()].some(item => !item.child.closed &&
        (target.kind === "document" && item.target.kind === "document" ? item.target.path === target.path : item.tabId === id))) return;
    const token = newDetachedToken();
    const child = openDetachedWindow(token, at);
    if (child) detachedTabs.current.set(token, { child, target, tabId: id, moved: false, screenClient: screen?.client });
    else setError({ key: "Allow pop-ups to move this tab into a new window." });
  }

  function returnToMain(id: string): void {
    const primary = mainWindow();
    const handoff = captureScreenHandoff(id) ?? captureHandoff(id);
    if (detachedToken && primary && handoff &&
        primary.litzioMainWindow?.receive(detachedToken, window, getHostClient().url("/"), handoff)) {
      sessions.current.get(id)?.suspendRecovery();
      transferred.current = true;
      primary.focus();
      window.close();
    } else setError({ key: "Could not move the tab. Finish the current edit or operation and check that the other window is open." });
  }

  /** Whether the tab menu offers a window move for this tab, and why it is unavailable. */
  function windowMove(id: string): { blocked: boolean; reason?: PlainMessageKey } | undefined {
    const screen = viewTabs.find(tab => tab.id === id && tab.screen);
    if (!screen && !tabs.some(tab => tab.id === id)) return;
    return {
      blocked: screen ? !canMoveScreen(screen) : !canHandoff(sessions.current.get(id)),
      reason: windowMoveUnavailable ? "This browser does not support moving tabs to another window."
        : screen && screenUnsaved.has(id) ? "Save or discard changes before moving." : undefined,
    };
  }

  /** Dropping a tab outside the window acts like the tab menu's Move to new window. */
  function moveOutOfWindow(id: string, at: ScreenPoint): void {
    const move = windowMove(id);
    if (!move) return;
    if (!move.blocked) moveToWindow(id, at);
    else if (move.reason) setError({ key: move.reason });
  }

  function canMoveScreen(tab: ViewTab): boolean {
    return !windowMoveUnavailable && !busy && !operationRef.current && !continuation && !screenUnsavedRef.current.has(tab.id) &&
      !(tab.fileTarget && deletions.holds(tab.fileTarget.path)) &&
      (detached || tab.client === hostConnection.getScreenClient());
  }

  function captureScreenHandoff(id: string): ScreenHandoff | undefined {
    const tab = viewTabs.find((tab): tab is ScreenTab => tab.id === id && !!tab.screen);
    if (!tab || !canMoveScreen(tab)) return;
    const { client: _client, ...screenTab } = tab;
    return { kind: "screen", tab: { ...screenTab, currentFileRevision: undefined } };
  }

  function rememberDetachedScreen(target: ScreenTarget, remember: boolean, relocated?: ScreenTarget): void {
    // Other main windows write to the same preference.
    const remembered = new Map(readDetachedScreens().map(target => [screenTargetKey(target), target]));
    const key = screenTargetKey(target);
    if (remember) remembered.set(key, screenTarget({ plugin: target.plugin, id: target.screenId }, target.file));
    else if (!remembered.delete(key)) return;
    if (relocated) remembered.set(screenTargetKey(relocated), relocated);
    writeDetachedScreens(remembered.values());
  }

  useLayoutEffect(() => {
    if (detached) return;
    const screenSource = (token: string, child: Window, scope: string | undefined) => {
      const item = detachedTabs.current.get(token);
      return item?.child === child && item.moved && item.target.kind === "screen" && item.screenClient && scope &&
        !closingPrimary.current && hostConnection.screenScope(item.screenClient) === scope ? item.screenClient : undefined;
    };
    editorWindow.litzioMainWindow = {
      target(token, child) {
        const item = detachedTabs.current.get(token);
        return item?.child === child && !item.moved ? item.target : undefined;
      },
      take(token, child, host, scope) {
        const item = detachedTabs.current.get(token);
        if (item?.child !== child || item.moved || getHostClient().url("/") !== host) return;
        if (item.target.kind === "screen") {
          if (!scope || !item.screenClient || hostConnection.screenScope(item.screenClient) !== scope) return;
          const handoff = captureScreenHandoff(item.tabId);
          if (!handoff) return;
          item.moved = true;
          rememberDetachedScreen(item.target, true);
          item.child.litzioChildWindow?.setScreenFolders?.(screenFolders);
          setViewTabs(previous => previous.filter(tab => tab.id !== item.tabId));
          navigate({ type: "close", id: item.tabId });
          return handoff;
        }
        const handoff = captureHandoff(item.tabId);
        if (!handoff || handoff.snapshot.file.path !== item.target.path) {
          setError({ key: "Could not move the tab. Finish the current edit or operation and check that the other window is open." });
          return;
        }
        item.moved = true;
        item.child.litzioChildWindow?.setScreenFolders?.(screenFolders);
        sessions.current.get(item.tabId)?.suspendRecovery();
        sessions.current.delete(item.tabId);
        setTabs(previous => previous.filter(tab => tab.id !== item.tabId));
        navigate({ type: "close", id: item.tabId });
        rememberTabs();
        return handoff;
      },
      receive(token, child, host, handoff) {
        const item = detachedTabs.current.get(token);
        if (item?.child !== child || !item.moved || closingPrimary.current || operationRef.current || continuation ||
            (activeId && sessions.current.get(activeId)?.busyRef.current)) return false;
        if (handoff.kind === "screen") {
          const client = item.screenClient;
          if (!client || item.target.kind !== "screen" || handoff.tab.id !== item.tabId || viewTabs.some(tab => tab.id === item.tabId)) return false;
          detachedTabs.current.delete(token);
          setViewTabs(previous => [...previous, { ...handoff.tab, client }]);
          placeTab(item.tabId);
          rememberDetachedScreen(item.target, false);
          return true;
        }
        if (item.target.kind !== "document" || getHostClient().url("/") !== host ||
            item.target.path !== handoff.snapshot.file.path || openedTab(latestTabs.current, item.target.path)) return false;
        detachedTabs.current.delete(token);
        // The child closes as soon as receive returns. Publish the new owner's guard first.
        if (desktop) flushSync(() => addHandoff(handoff));
        else addHandoff(handoff);
        return true;
      },
      closed(token, child, preserve) {
        const item = detachedTabs.current.get(token);
        if (item?.child !== child || closingPrimary.current) return;
        detachedTabs.current.delete(token);
        if (!item.moved) return;
        if (item.target.kind === "screen") {
          if (!preserve) rememberDetachedScreen(item.target, false);
        } else {
          if (preserve) preservedPaths.current.add(item.target.path);
          rememberTabs();
        }
      },
      followFileLink(token, child, host, href, path) {
        const item = detachedTabs.current.get(token);
        const client = getHostClient();
        if (item?.child !== child || !item.moved || item.target.kind !== "document" || item.target.path !== path || client.url("/") !== host) return false;
        void openRelativeFileLinkRef.current(href, path, client);
        return true;
      },
      openScreen(token, child, scope, id, options) {
        if (!screenSource(token, child, scope)) return false;
        const source = detachedTabs.current.get(token)?.target;
        if (source?.kind !== "screen") return false;
        const preserveFocus = options?.preserveFocus === true;
        if (!preserveFocus && options?.ifAbsent !== true) window.focus();
        return openScreenInGroup(source.plugin, id, navigation.focused, options, !preserveFocus && options?.ifAbsent === true);
      },
      async openDocument(token, child, scope, path, signal) {
        const client = screenSource(token, child, scope);
        if (!client) return { status: "refused", path, message: i18n.t("Unavailable") };
        const result = await openViewDocument(path, client, signal, "screen");
        if (result.status === "opened") window.focus();
        return result;
      },
      async openSavedCopy(token, child, host, path) {
        const item = detachedTabs.current.get(token);
        const client = getHostClient();
        if (item?.child !== child || !item.moved || item.target.kind !== "document" || closingPrimary.current ||
            client.url("/") !== host) return i18n.t("Unavailable");
        const problem = await openFile(path, "", navigation.focused, client, undefined, false, undefined, true).catch(messageOf);
        if (problem === "") {
          folders.reveal(path);
          requestAnimationFrame(() => savedTabElement(path)?.focus({ preventScroll: true }));
          window.focus();
        }
        return problem;
      },
      openSavedScreenCopy(token, child, scope, actionId, path) {
        const client = screenSource(token, child, scope);
        const source = detachedTabs.current.get(token)?.target;
        if (!client || client !== hostConnection.getScreenClient() || source?.kind !== "screen") return false;
        const action = viewFileActions(screens, path).find(entry =>
          entry.screen.plugin === source.plugin && entry.screen.id === source.screenId && entry.action.id === actionId);
        if (!action || !openPluginFile(action, path)) return false;
        folders.reveal(path);
        window.focus();
        return true;
      },
    };
    return () => { delete editorWindow.litzioMainWindow; };
  });

  useLayoutEffect(() => {
    for (const item of detachedTabs.current.values()) {
      if (item.moved && !item.child.closed) {
        item.child.litzioChildWindow?.setScreenFolders?.(screenFolders);
      }
    }
  }, [windowPickerFolders, screenNewDirectory]);

  useEffect(() => {
    const token = detachedToken;
    if (!token || handoffReceived.current || hostConnection.get().state !== "connected") return;
    handoffReceived.current = true;
    const primary = mainWindow();
    const host = getHostClient().url("/");
    const target = primary?.litzioMainWindow?.target(token, window);
    const unavailable = () => {
      setError({ key: "This window has no document. Open the document from the main window." });
      if (primary) window.close();
    };
    if (!target) { unavailable(); return; }
    const client = hostConnection.getScreenClient();
    if (target.kind === "screen" && !client) { handoffReceived.current = false; return; }
    void holdDetachedTab(host, target, () => {
      const handoff = primary?.litzioMainWindow?.take(token, window, host, client && hostConnection.screenScope(client));
      if (!handoff) return false;
      if (handoff.kind === "document") addHandoff(handoff);
      else {
        setViewTabs([{ ...handoff.tab, client: client! }]);
        placeTab(handoff.tab.id);
      }
      tabMemory.setTabsRestored(true);
      operationRef.current = false;
      setOperation("");
      return true;
    }).then(moved => { if (!moved) unavailable(); }, unavailable);
  }, [hostConnection.get().state, screenClient]);

  function removeTab(id: string): void {
    if (detached) {
      const owner = sessions.current.get(id);
      if (!owner || closingDetachedTab.current) return;
      closingDetachedTab.current = true;
      const stage = main.current?.querySelector("main");
      if (stage) stage.inert = true;
      void (async () => {
        if (await owner.discardRecovery() === false) {
          if (stage) stage.inert = false;
          closingDetachedTab.current = false;
          setError({ key: "The tab is still open because its local recovery record could not be deleted." });
          return;
        }
        transferred.current = true;
        window.close();
      })();
      return;
    }
    const closingGroup = navigation.groups.find(group => group.tabs.includes(id));
    if (closingGroup) opens.cancel(closingGroup.id);
    const closing = latestTabs.current.find(tab => tab.id === id);
    if (closing && closingGroup) {
      rememberClosedTab({ kind: "file", path: closing.path });
      markStartupOverride(closing.path);
    }
    void sessions.current.get(id)?.discardRecovery()?.then(deleted => {
      if (!deleted) setError({ key: "The tab closed, but its local recovery record could not be deleted. Review it on the start screen and try Delete record again." });
    });
    sessions.current.delete(id);
    focusAfterClose.current = true;
    setTabs(previous => previous.filter(tab => tab.id !== id));
    navigate({ type: "close", id });
    rememberTabs();
  }
  /** Files that documents and screens in other windows of this one hold. */
  function detachedFiles(): string[] {
    return [...detachedTabs.current.values()].filter(item => item.moved && !item.child.closed).flatMap(item =>
      item.target.kind === "document" ? [item.target.path] : [item.target.file?.path, childScreenFile(item.child)].flatMap(path => path || []));
  }
  /** Another window's document or screen for this item, or inside this folder, must come back first. */
  function assertNotDetached(entry: FolderEntry): void {
    if (detachedFiles().some(path => containsFolder(entry.path, path))) {
      throw new UiError({ key: "Return the document to the main window before moving or deleting it." });
    }
  }
  /** Whether a tab belongs to the connection `client` names, also after that connection's reply arrives. */
  function onConnection(client: HostClient): (tab: ViewTab) => boolean {
    // Desktop binds screen tabs to the daemon instance; that bound client is this connection's screen client.
    // A reply applies to those tabs only while the captured instance is still the active one.
    const screenClient = hostConnection.getScreenClient();
    return tab => viewerPath(tab) ? sameHostAddress(tab.client, client) :
      tab.client === client || tab.client === screenClient && screenClient === hostConnection.getScreenClient() &&
        sameHostAddress(screenClient, client);
  }
  const renameFile = async (chosenRoot: string, entry: FolderEntry, name?: string, figure?: { documentPath: string; imageUrl: string }, capturedClient?: HostClient, destinationFolder?: string, destinationRoot?: string) => {
    if (operationRef.current || [...sessions.current.values()].some(owner => owner.busyRef.current)) throw new Error(i18n.t("Wait for the current file operation to finish."));
    const { directory, name: currentName } = splitDocumentPath(entry.path);
    const targets = destinationFolder ? [childPath(destinationFolder, currentName)]
      : name ? [name, name + (currentName.match(/\.[^.]+$/)?.[0] ?? "")].map(name => childPath(directory, name)) : [];
    if ([entry.path, ...targets].some(deletions.blocks)) throw new Error(i18n.t("Wait for the current file operation to finish."));
    assertNotDetached(entry);
    // Invalidate before any await: the read may already contain the pre-mutation file.
    opens.cancelWhere(open => open.path === entry.path ||
      !!destinationFolder && open.path === childPath(destinationFolder, entry.name));
    operationRef.current = true; setFileOperationPending(true);
    if (destinationFolder) {
      setError("");
      setFileMovePending(true);
    }
    if (figure) setFigureRenamePending(true);
    const openSessions = () => tabs.flatMap(tab => { const session = sessions.current.get(tab.id); return session ? [session] : []; });
    const affected = tabs.filter(tab => tab.path === entry.path);
    const affectedSessions = affected.flatMap(tab => { const session = sessions.current.get(tab.id); return session ? [session] : []; });
    const formSession = figure && openSessions().filter(owner => owner.kind === "native").find(owner => owner.openedPath === figure.documentPath);
    const tab = tabs.find(tab => tab.path === entry.path);
    const owner = tab && sessions.current.get(tab.id);
    const client = formSession ? formSession.client : owner?.client ?? capturedClient ?? getHostClient();
    const sameConnection = onConnection(client);
    const affectedScreens = viewTabs.filter((tab): tab is ScreenTab & { fileTarget: NonNullable<ScreenTab["fileTarget"]> } =>
      !!tab.screen && tab.fileTarget?.path === entry.path);
    // Targets are fixed here, before the first await. Replies apply to these tabs and sessions,
    // never to whichever tab is active when they arrive.
    owner?.suspendRecovery();
    let completed = false;
    try {
      capturedClient?.assertCurrent();
      client.assertCurrent();
      affectedSessions.forEach(session => session.client.assertCurrent());
      if (figure && !formSession) throw new Error("Editor is not ready");
      const root = chosenRoot;
      const openDocuments: NonNullable<RenameFileRequest["openDocuments"]> = [];
      // Image rename and move look for references below one folder: the document's (Figure) or the image's (Explorer)
      // by default, or a folder holding the image that the user picks for this operation only.
      const referenceChoices = entry.kind === "image"
        ? referenceFolderChoices(splitDocumentPath(figure?.documentPath ?? entry.path).directory, entry.path, allowedRoots) : [];
      let referenceFolder = referenceChoices[0];
      if (entry.kind === "image") {
        for (const current of openSessions()) {
          if (current.kind !== "native" || current.openedPath === figure?.documentPath || !current.editorRef.current?.hasUnsavedChanges()) continue;
          // Every applied draft goes along; the Host decides by folder identity which ones are in the checked folder.
          try {
            openDocuments.push({ path: current.openedPath,
              ...(current.editorRef.current.hasDocumentChanges() ? { source: await current.appliedSource() } : {}) });
          } catch (cause) {
            if (destinationFolder) {
              openDocuments.push({ path: current.openedPath });
              continue;
            }
            throw new Error(`${i18n.t("Save these documents before renaming the image: {{documents}}", { documents: splitDocumentPath(current.openedPath).name })}\n${messageOf(cause)}`);
          }
        }
      }
      if (destinationFolder && tab && (owner?.editorRef.current ? owner.editorRef.current.hasUnsavedChanges() : tab.restored)) {
        openDocuments.push({ path: entry.path });
      }
      // Renames and moves alike: another window's draft cannot be skipped or rewritten from here.
      const detachedDraftIn = (folder: string) => detachedReferenceDraft(folder, [...detachedTabs.current.values()].map(item => ({
        moved: item.moved, path: item.target.kind === "document" ? item.target.path : undefined, pending: () => !!childPendingWork(item.child) })));
      const detachedRefusal = () => new UiError({ key: destinationFolder
        ? "Save the document in the other window or return it to the main window before moving the image."
        : "Save the document in the other window or return it to the main window before renaming the image." });
      if (referenceFolder && detachedDraftIn(referenceFolder)) throw detachedRefusal();
      const figureDocument = async () => figure && formSession ? { figureDocument: { path: figure.documentPath, imageUrl: figure.imageUrl,
        historicalSources: formSession.imageRenameSources(),
        revision: formSession.imageRenameRevision(), source: await formSession.appliedSource() } } : {};
      let review: Pick<RenameFileRequest, "referenceRoot" | "confirmedDocuments" | "confirmedIncomplete"> = {};
      if (referenceFolder) {
        // Review the folder and the documents the operation would rewrite; the Host then writes exactly that list.
        const check = async (folder: string) => {
          if (detachedDraftIn(folder)) throw detachedRefusal();
          const reply = await requestFileAction(client, { action: "rename", root, path: entry.path,
            rename: { name, openDocuments, destinationFolder, destinationRoot, checkOnly: true, ...(folder !== referenceChoices[0] ? { referenceRoot: folder } : {}) }, ...await figureDocument() });
          const refused = saveFirstRefusal(reply.result, false, []) ?? fileActionFailure(reply);
          if (refused) throw refused;
          if (reply.result.updatedDocuments?.some(deletions.blocks)) throw new Error(i18n.t("Wait for the current file operation to finish."));
          return reply.result;
        };
        let checked = await check(referenceFolder);
        const returnFocus = globalThis.document.activeElement instanceof HTMLElement ? globalThis.document.activeElement : null;
        const confirmed = await new Promise<boolean>(resolve => {
          const show = (pending: boolean, error: string) => setImageRenameReview({ name: entry.name, move: !!destinationFolder, choices: referenceChoices,
            folder: referenceFolder!, documents: (checked.updatedDocuments ?? []).filter(path => path !== figure?.documentPath),
            complete: checked.referencesComplete !== false, pending, error, returnFocus, resolve,
            choose: folder => {
              show(true, "");
              check(folder).then(result => { checked = result; referenceFolder = folder; show(false, ""); },
                cause => show(false, messageOf(cause)));
            } });
          show(false, "");
        });
        setImageRenameReview(undefined);
        if (!confirmed) {
          if (figure) throw new ImageRenameCancelled();
          return entry.path;
        }
        // A detached window may have applied a reference while the review was open.
        if (detachedDraftIn(referenceFolder)) throw detachedRefusal();
        const revisions = checked.documentRevisions ?? [];
        review = { ...(referenceFolder !== referenceChoices[0] ? { referenceRoot: referenceFolder } : {}),
          confirmedDocuments: (checked.updatedDocuments ?? []).map((path, index) => ({ path, revision: revisions[index] ?? "" })),
          ...(checked.referencesComplete === false ? { confirmedIncomplete: true } : {}) };
      }
      const reply = await requestFileAction(client, { action: "rename", root, path: entry.path,
        rename: { name, openDocuments, destinationFolder, destinationRoot, ...review, ...(destinationFolder && owner ? { expectedRevision: owner.acknowledgedRevision } : {}) },
        ...await figureDocument() });
      const { result } = reply;
      if (reply.ok && formSession && result.figureDocument) formSession.acceptImageRename(result.figureDocument);
      const refusal = saveFirstRefusal(result, false, []);
      if (refusal) throw refusal;
      // The operation guard remains in place throughout the request and reloads. No tab can
      // accept new input between the dirty check and installing the new disk checkpoint.
      const reloadErrors: string[] = [];
      for (const current of openSessions()) {
        if (current.openedPath === figure?.documentPath && reply.ok) continue;
        if (!result.updatedDocuments?.includes(current.openedPath)) continue;
        const message = await current.load(current.openedPath);
        if (message) reloadErrors.push(`${splitDocumentPath(current.openedPath).name}: ${message}`);
      }
      if (reloadErrors.length) setError({ key: "The files changed, but these tabs could not be reloaded: {{documents}}", values: { documents: reloadErrors.join(", ") } });
      if (!destinationFolder && result.skippedDocuments?.length) setNotice({ key: "Skipped unreadable or non-{{product}} documents: {{documents}}", values: { documents: result.skippedDocuments.join(", ") } });
      const failure = fileActionFailure(reply);
      if (failure) { folders.refreshParents(entry.path); throw failure; }
      const path = result.path as string;
      completed = true;
      try { await recoveryStorage.changePath(entry.path, path); }
      catch { setError({ key: "The file changed, but local recovery could not be updated. Review local recovery in Settings." }); }
      relocateTableWrap(entry.path, path);
      void relocateRecentDocument(result.previousCanonicalPath ?? entry.path, result.canonicalPath ?? path);
      refreshHighlightSets();
      if (result.highlightChoiceWarning) setError({ key: "The file was renamed, but its highlight choice could not be moved." });
      if (owner && destinationFolder && result.updatedDocuments?.includes(path)) {
        const message = await owner.load(path);
        if (message !== "") owner.relocate(path);
        if (message) setError({ key: "The files changed, but these tabs could not be reloaded: {{documents}}", values: { documents: `${entry.name}: ${message}` } });
      } else owner?.relocate(path);
      setTabs(previous => previous.map(tab => {
        if (tab.path !== entry.path) return tab;
        const restored = tab.restored && structuredClone(tab.restored);
        if (restored) restored.file.path = path;
        return { ...tab, path, file: { ...tab.file, path, canonicalPath: result.canonicalPath }, ...(restored ? { restored } : {}) };
      }));
      for (const tab of affectedScreens) {
        if (!sameConnection(tab)) continue;
        const target = screenTarget(tab.screen, tab.fileTarget);
        rememberDetachedScreen(target, false, screenTarget(tab.screen, { ...tab.fileTarget, path }));
      }
      setViewTabs(previous => previous.map(tab => {
        if (!sameConnection(tab)) return tab;
        // A screen's current file follows every rename, so the assistant never reads whatever later takes the old name.
        let current = tab.currentFile === entry.path ? withScreenCurrentFile(tab, path) : tab;
        if (tab.fileTarget?.path === entry.path) {
          current = { ...current, fileTarget: { ...tab.fileTarget, path },
            fileOpen: tab.fileOpen && { ...tab.fileOpen, path } };
        }
        if (viewerPath(tab) !== entry.path) return current;
        const moved = { ...current, root: destinationRoot ?? root, label: splitDocumentPath(path).name };
        if (tab.series) return { ...moved, series: { ...tab.series, path } };
        return tab.pdf ? { ...moved, pdf: path } : { ...moved, html: path };
      }));
      if (destinationFolder) {
        folders.refreshParents(path);
        folders.reveal(path);
        const moved = i18n.t("Moved {{name}}.", { name: entry.name });
        const updated = result.updatedDocuments?.length ?? 0;
        const skipped = result.skippedDocuments?.map(path => path.replaceAll("\\", "/")).join(", ");
        setNotice([moved,
          updated ? i18n.t("Updated documents: {{count}}.", { count: updated }) : "",
          skipped ? i18n.t("Skipped reference updates in {{skipped}}.", { skipped }) : "",
          result.referencesComplete === false ? i18n.t("The check stopped early. Other documents may still use the old name.") : "",
        ].filter(Boolean).join(" "));
      }
      rememberTabs();
      folders.refreshParents(figure ? path : entry.path);
      await refreshRecovery();
      if (figure) return result.figureDocument?.replacements.find(item => item.from === figure.imageUrl)?.to ?? figure.imageUrl;
      return path;
    } finally {
      if (!completed) owner?.resumeRecovery();
      operationRef.current = false; setFileOperationPending(false); setFigureRenamePending(false); setFileMovePending(false);
    }
  };
  const deleteItem = createFileDeletion({ deletions, latestTabs, latestViewTabs, sessions, screenUnsaved: screenUnsavedRef, operationRef, opens, folders,
    assertNotDetached, detachedFiles, viewerPath, onConnection, setTabs, setViewTabs, navigate, focusAfterClose, rememberTabs, rememberDetachedScreen, refreshRecovery, setError });
  /** Saved bytes only: open tabs and their drafts stay as they are. */
  const duplicateFile: DuplicateFileHandler = async (chosenRoot, entry, client) => {
    if (operationRef.current || deletions.blocks(entry.path)) { setError({ key: "Wait for the current file operation to finish." }); return undefined; }
    operationRef.current = true; setFileOperationPending(true);
    try {
      client.assertCurrent();
      const path = await requestFileDuplicate(client, chosenRoot, entry.path);
      folders.reveal(path);
      return path;
    } catch (cause) {
      folders.refreshParents(entry.path);
      setError(cause instanceof Error ? cause : messageOf(cause));
      return undefined;
    } finally { operationRef.current = false; setFileOperationPending(false); }
  };
  const saveAsRoots = detachedScreenFolders?.roots ?? openedFolderPaths;
  const saveAsClient = saveAsForm && !saveAsForm.sameFolderOnly ? saveAsForm.client : undefined;
  const documentHasDrafts = (id: string) => {
    const owner = sessions.current.get(id);
    return Boolean(owner?.documentDirty || owner?.draftActive || owner?.editorRef.current?.hasUnsavedChanges());
  };
  function saveAsSource(id: string): SaveAsSource | undefined {
    const tab = tabs.find(tab => tab.id === id);
    const owner = sessions.current.get(id);
    if (tab && owner?.openedPath) {
      const path = owner.openedPath;
      const extension = splitDocumentPath(path).name.match(/\.[^.]+$/)?.[0] ?? "";
      return { id, client: tab.client, path, extension, sameFolderOnly: owner.kind === "text" && extension.toLowerCase() === ".md" };
    }
    const tabScreen = viewTabs.find(tab => tab.id === id);
    const path = tabScreen?.currentFile;
    const screen = tabScreen?.screen;
    if (!tabScreen || !screen || !path || /\.bib$/i.test(path)) return;
    const actions = viewFileActions(screens, path).filter(entry => entry.screen.plugin === screen.plugin && entry.screen.id === screen.id);
    const depth = (entry: ViewFileAction) => fileActionMatchDepth(entry.action, path);
    const pluginFile = actions.sort((a, b) => depth(b) - depth(a))[0];
    if (!pluginFile) return;
    const extension = "." + splitDocumentPath(path).name.split(".").slice(-depth(pluginFile)).join(".");
    return { id, client: tabScreen.client, path, extension, pluginFile };
  }

  function saveAsAction(id: string) {
    const source = saveAsSource(id);
    if (!source) return;
    // Opened folders only suggest locations; a file outside them uses its own folder.
    const root = containingRoot(saveAsRoots, source.path) ?? splitDocumentPath(source.path).directory;
    const disabledReason = deletions.holds(source.path) ? i18n.t("Wait for the current file operation to finish.") : documentHasDrafts(id) ? i18n.t("Save your changes before using Save as.") : undefined;
    return { id: "save-as", label: i18n.t("Save as…"), group: "file", icon: <Copy aria-hidden="true" />,
      disabled: Boolean(disabledReason), disabledReason,
      hint: source.pluginFile ? i18n.t("Creates a copy from the saved contents and opens it in a new tab.") : undefined,
      run: () => { if (!disabledReason) void startSaveAs(source, root); },
    };
  }

  async function startSaveAs(source: SaveAsSource, root: string) {
    if (operationRef.current || busy || continuation || saveAsForm) return;
    saveAsReturn.current = globalThis.document.getElementById(`tab-${source.id}`);
    saveAsFocus.current = null;
    operationRef.current = true;
    setFileOperationPending(true);
    try {
      const suggestion = await requestSaveAsName(source.client, root, source.path, source.extension);
      source.client.assertCurrent();
      const directory = splitDocumentPath(source.path).directory.replace(/[\\/]+$/, "");
      const location = pickerFolders.favorites.find(option => option.path.replace(/[\\/]+$/, "") === directory);
      setSaveAsForm({ ...source, root, directory: location?.path ?? splitDocumentPath(source.path).directory, name: suggestion });
    } catch (cause) {
      setError(messageOf(cause));
      saveAsReturn.current?.focus();
    } finally { operationRef.current = false; setFileOperationPending(false); }
  }

  function savedTabElement(path: string | null) {
    const id = path && openedTab(latestTabs.current, path)?.id;
    return id ? globalThis.document.getElementById(`tab-${id}`) : null;
  }

  async function submitSaveAs(form: SaveAsForm, directory: string, name: string): Promise<string> {
    const source = saveAsSource(form.id);
    const target = childPath(directory, name);
    // This scopes creation. The Host checks references from each document location.
    const targetRoot = containingRoot(saveAsRoots, target) ?? directory;
    if (operationRef.current || busy || continuation || !source || source.path !== form.path || source.client !== form.client) return i18n.t("Unavailable");
    if (deletions.blocks(form.path) || deletions.blocks(target)) return i18n.t("Wait for the current file operation to finish.");
    if (documentHasDrafts(form.id)) return i18n.t("Save your changes before using Save as.");
    const pluginFile = source.pluginFile;
    if (pluginFile && !matchesFileAction(pluginFile.action, target)) return i18n.t("The file extension must stay the same.");
    operationRef.current = true;
    setFileOperationPending(true);
    let path: string;
    try {
      const copy = await requestSaveAs(form.client, { root: form.root, path: form.path, target, targetRoot, bytes: !!pluginFile });
      path = copy.path;
      if (!pluginFile) void recordRecentDocument(copy.canonicalPath ?? path, "save");
    } catch (cause) {
      folders.refreshParents(target);
      return messageOf(cause);
    } finally { operationRef.current = false; setFileOperationPending(false); }
    folders.reveal(path);
    try {
      form.client.assertCurrent();
      const group = navigation.groups.find(group => group.tabs.includes(form.id));
      if (pluginFile) {
        if (detachedToken) {
          if (!mainWindow()?.litzioMainWindow?.openSavedScreenCopy(detachedToken, window, hostConnection.screenScope(form.client), pluginFile.action.id, path)) {
            throw new Error(i18n.t("Unavailable"));
          }
        } else {
          pendingScreenCopy.current = { path, client: form.client, file: pluginFile };
        }
        return "";
      }
      const problem = detachedToken ? await mainWindow()?.litzioMainWindow?.openSavedCopy(detachedToken, window, form.client.url("/"), path)
        : await openFile(path, "", group?.id, form.client, undefined, false, undefined, true);
      if (problem !== "") throw new Error(problem || i18n.t("Unavailable"));
      saveAsFocus.current = path;
    } catch (cause) {
      setError(i18n.t("Saved {{name}}. Could not open it: {{reason}}", { name: splitDocumentPath(path).name, reason: messageOf(cause) }));
    }
    return "";
  }
  renameImageRef.current = async (documentPath, imageUrl, name) => {
    const { directory } = splitDocumentPath(documentPath);
    const separator = documentPath.includes("\\") ? "\\" : "/";
    const path = normalizeHostPath(directory + imageUrl.replace(/^\.\//, "").replaceAll("/", separator));
    const root = folders.rootOf(documentPath) ?? directory.replace(/[\\/]$/, "");
    return renameFile(root, { path, name: imageUrl.split("/").pop()!, kind: "image" }, name, { documentPath, imageUrl });
  };
  function closeViewTab(tab: ViewTab): void {
    if (detached) {
      transferred.current = true;
      window.close();
      return;
    }
    const readOnlyPath = viewerPath(tab);
    if (tab.web) {
      const url = tab.web.page?.url ?? tab.web.initial;
      if (url) rememberClosedTab({ kind: "web", url });
      rememberTabs();
    }
    if (readOnlyPath) rememberClosedTab({ kind: "file", path: readOnlyPath, series: !!tab.series });
    if (tab.screen) rememberClosedTab({ kind: "screen", ...screenTarget(tab.screen, tab.fileTarget) });
    setViewTabs(previous => previous.filter(current => current.id !== tab.id));
    navigate({ type: "close", id: tab.id });
    focusAfterClose.current = true;
  }
  function requestClose(request: CloseRequest, protectedTabs?: CloseRequest[]): false {
    continuationReturnFocus.current = globalThis.document.activeElement instanceof HTMLElement ? globalThis.document.activeElement : null;
    if (protectedTabs) protectedTabs.push(request);
    else setContinuation(request);
    return false;
  }
  function closeTab(id: string, protectedTabs?: CloseRequest[]): boolean {
    if (!navigation.groups.some(group => group.tabs.includes(id))) return false;
    const viewTab = viewTabs.find(tab => tab.id === id);
    if (viewTab) {
      if (busy || continuation) return false;
      const lifetime = screenUnsavedRef.current.get(id)?.lifetime;
      if (lifetime && viewTab.screen) {
        return requestClose({ id, kind: "screen", title: taskTabs.find(tab => tab.id === id)?.title ?? viewTab.screen.title, lifetime }, protectedTabs);
      }
      closeViewTab(viewTab);
      return true;
    }
    if (tabConversation(id)) {
      if (busy || continuation) return false;
      // The conversation keeps working on the Host; only this view closes, without asking. Its unsent text comes back
      // when the tab is reopened.
      const closed = assistant.tabs.close(id);
      if (closed) rememberClosedTab({ kind: "conversation", ...closed });
      navigate({ type: "close", id }); focusAfterClose.current = true; return true;
    }
    if (id === "workflows" || id === "plugins" || id === "plugin-sources" || id === "changes") {
      if (busy || continuation) return false;
      if (id === "plugins") {
        // Unmounting a focused settings field does not trigger its blur save.
        globalThis.document.querySelector<HTMLElement>("#panel-plugins :focus")?.blur();
        setPluginDestination(undefined);
      }
      if (id !== "changes") rememberClosedTab(id === "plugins" ? { kind: id, destination: pluginDestination } : { kind: id });
      navigate({ type: "close", id }); focusAfterClose.current = true; return true;
    }
    const owner = sessions.current.get(id);
    if (!owner || busy || owner.busyRef.current || continuation) return false;
    if (owner.editorRef.current?.hasUnsavedChanges()) {
      return requestClose({ id, kind: "document", session: owner }, protectedTabs);
    }
    removeTab(id);
    return true;
  }
  const remainingCloseRequests = useRef<CloseRequest[]>([]);
  function closeTabs(ids: string[]): void {
    const protectedTabs: typeof remainingCloseRequests.current = [];
    for (const id of ids) closeTab(id, protectedTabs);
    remainingCloseRequests.current = protectedTabs;
    advanceCloseRequest(protectedTabs.length > 1);
  }
  function advanceCloseRequest(batch = continuation?.batch): void {
    remainingCloseRequests.current = remainingCloseRequests.current.filter(request =>
      request.kind === "document" ? latestTabs.current.some(tab => tab.id === request.id) : screenUnsavedRef.current.get(request.id)?.lifetime === request.lifetime);
    const next = remainingCloseRequests.current.shift();
    setContinuation(next ? { ...next, batch } : null);
  }
  useLayoutEffect(() => {
    if (continuationRunning.current || !continuation) return;
    // A finished deletion closes a document tab while its Save question is open.
    if (continuation.kind === "document" ? !tabs.some(tab => tab.id === continuation.id)
      : screenUnsaved.get(continuation.id)?.lifetime !== continuation.lifetime) advanceCloseRequest();
  }, [continuation, screenUnsaved, tabs]);
  /** The question the update restart waits for, and the button that asked for the restart. */
  const [updateReview, setUpdateReview] = useState<{ kind: "assistant"; close(update: boolean): void } | { kind: "save"; close(problem: string): void } | null>(null);
  const updateReturnFocus = useRef<HTMLElement | null>(null);
  const settingsReturnFocus = useRef<HTMLElement | null>(null);
  /** `assistantProvider` opens Assistant settings on that provider's diagnostics, without checking the other providers. */
  function openSettings(category: SettingsCategory, returnFocus: HTMLElement | null, options?: { highlightUpdate?: boolean; assistantProvider?: AiProvider; account?: { connect?: boolean } }): void {
    if (operationRef.current || settingsDisabled) return;
    if (!settingsOpen) settingsReturnFocus.current = returnFocus;
    setAccountTarget(options?.account);
    setSettingsCategory(category);
    setHighlightUpdate(options?.highlightUpdate ?? false);
    setAssistantSettingsProvider(options?.assistantProvider);
    setSettingsOpen(true);
    viewSettingsCategory(category);
    if (category === "appearance" || category === "updates") void refreshRecovery();
  }
  function viewSettingsCategory(category: SettingsCategory): void {
    if (category === "about") desktopUser?.read();
  }
  function openHighlightSettings(returnFocus: HTMLElement | null): void {
    openSettings("highlights", returnFocus);
  }

  async function openFile(path: string, openedNotice = "", group = navigation.focused, client = getHostClient(), guard?: {signal: AbortSignal; check(resolved?: string): void}, reopening = false, position?: TabPosition, reportRefusal = false, resumeAt?: { section?: string }): Promise<string | null> {
    guard?.check();
    client.assertCurrent();
    const requestedPath = unquotePath(path);
    if (!requestedPath) return i18n.t("Enter a Markdown file path.");
    cancelPendingFile();
    if (deletions.blocks(requestedPath)) return i18n.t("Wait for the current file operation to finish.");
    if (focusDetached(requestedPath, !position?.preserveFocus, client)) return "";
    if (reopening && /\.csv$/i.test(requestedPath)) {
      const root = folders.rootOf(requestedPath) ?? splitDocumentPath(requestedPath).directory;
      await openSeries(requestedPath, root, client, { group, ...position });
      focusAfterClose.current = true;
      return "";
    }
    if (isHtmlPreviewFile(requestedPath)) {
      if (busy || continuation) return i18n.t("Wait for the current operation to finish.");
      const { directory, name } = splitDocumentPath(requestedPath);
      // The Host also checks the resolved parent before issuing a preview scope.
      if (/^(?:\/|[a-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+[\\/])$/i.test(directory)) {
        return i18n.t("Move the HTML file into a folder, then open it again.");
      }
      const root = folders.rootOf(openedFolderSpelling(requestedPath, folders.roots)) ?? directory;
      const id = viewTabs.find(tab => tab.html === requestedPath)?.id ?? `html-${++nextId.current}`;
      setViewTabs(previous => previous.some(tab => tab.id === id) ? previous
        : [...previous, { id, client, root, html: requestedPath, label: name }]);
      placeTab(id, group, position);
      if (reopening) focusAfterClose.current = true;
      return "";
    }
    const pdf = /\.pdf$/i.test(requestedPath);
    const pdfRoot = pdf ? splitDocumentPath(requestedPath).directory : undefined;
    const openPdf = (root: string) => {
      const id = viewTabs.find(tab => tab.pdf === requestedPath)?.id ?? `pdf-${++nextId.current}`;
      setViewTabs(previous => previous.some(tab => tab.id === id) ? previous : [...previous, { id, client, root, pdf: requestedPath, label: splitDocumentPath(requestedPath).name }]);
      placeTab(id, group, position);
    };
    if (pdf) {
      if (busy || continuation) return i18n.t("Wait for the current operation to finish.");
      if (!pdfRoot) return i18n.t("The PDF is missing or unavailable: {{path}}", { path: requestedPath });
      if (!reopening) { openPdf(pdfRoot); return ""; }
    } else if (!isEditorFile(requestedPath)) return i18n.t("Only Markdown (.md) and text files ({{extensions}}) can be opened.", { extensions: PLAIN_TEXT_EXTENSIONS.join(", ") });
    if (operationRef.current || fileOperationPending || sessions.current.get(navigation.groups.find(item => item.id === group)?.active ?? "")?.busyRef.current || continuation) return i18n.t("Wait for the current operation to finish.");
    if (!pdf) markStartupOverride(requestedPath);
    const existing = openedTab(tabs, requestedPath);
    if (existing) {
      if (reopening) focusAfterClose.current = true;
      placeTab(existing.id, group, position);
      reopenDocument(existing);
      if (resumeAt) setCommandFileFocus({ id: existing.id, section: resumeAt.section });
      setError("");
      setNotice(openedNotice);
      return "";
    }
    const returnFocus = globalThis.document.activeElement instanceof HTMLElement ? globalThis.document.activeElement : null;
    const request = opens.begin(group, requestedPath, navigation.groups.find(item => item.id === group)?.active ?? null);
    const abort = () => request.controller.abort();
    guard?.signal.addEventListener("abort", abort, {once:true});
    setError("");
    try {
      if (pdfRoot) {
        const response = await client.request(`/api/file-preview?${new URLSearchParams({ root: pdfRoot, path: requestedPath })}`, {
          method: "HEAD", signal: request.controller.signal,
        });
        if (!opens.isCurrent(request)) return null;
        client.assertCurrent();
        if (!response.ok) return i18n.t("The PDF is missing or unavailable: {{path}}", { path: requestedPath });
        focusAfterClose.current = true;
        openPdf(pdfRoot);
        return "";
      }
      const next = await createDocumentRequests(client).requestDocument("GET", requestedPath, request.controller.signal);
      if (!opens.isCurrent(request)) return null;
      if ("start" in next) throw new UiError({ key: "The Host did not return a document." });
      guard?.check(next.path);
      if (deletions.blocks(next.path)) return i18n.t("Wait for the current file operation to finish.");
      if (await focusDetachedDocument(client, next.path, !position?.preserveFocus)) {
        if (next.canonicalPath) void recordRecentDocument(next.canonicalPath, "open");
        return "";
      }
      if (!opens.isCurrent(request)) return null;
      guard?.check();
      preservedPaths.current.delete(next.path);
      if (reopening) focusAfterClose.current = true;
      const { id, recentPath } = acceptFile(next, client, group, position);
      if (recentPath) void recordRecentDocument(recentPath, "open");
      if (resumeAt) setCommandFileFocus({ id, section: resumeAt.section, checking: true });
      void offerRecovery(next, client).then(() => {
        if (resumeAt) setCommandFileFocus(current => typeof current !== "string" && current?.id === id ? { ...current, checking: false } : current);
      });
      setNotice(openedNotice);
      return "";
    } catch (cause) {
      if (!opens.isCurrent(request)) return null;
      if (cause instanceof NativeOpenError && !reportRefusal) {
        openRefusalReturnFocus.current = returnFocus;
        setOpenRefusal({ path: requestedPath, reason: cause.reason, action: cause.action, code: cause.code });
        return null;
      }
      return messageOf(cause);
    } finally { guard?.signal.removeEventListener("abort", abort); opens.finish(request); }
  }
  function showPlugins(official = false) {
    if (detached || busy || continuation) return;
    setTabFullscreen(false);
    if (assistantOverlay) setAssistantOpen(false);
    showSidebarView("plugins");
    requestPlugins({ official });
  }
  function openTask(id: typeof builtInTasks[number]["id"], destination?: PluginDestination): void {
    if (busy || continuation) return;
    if (sidebarOverlay) closeSidebar();
    if (assistantOverlay) setAssistantOpen(false);
    focusAfterClose.current = true;
    if (destination) setPluginDestination(destination);
    const group = openTasks.find(task => task.id === id)?.group.id ?? navigation.focused;
    if (id === "changes") navigate({ type: "open", id, group });
    else placeTab(id, group);
  }
  async function reopenScreen(target: ScreenTarget, restore = false): Promise<void> {
    const screen = screens.find(screen => screen.plugin === target.plugin && screen.id === target.screenId);
    const unavailable = { key: "The plugin screen is unavailable. Check that its plugin is enabled." } as const;
    const report = (message: Parameters<typeof setError>[0]) => { if (!restore) setError(message); };
    if (!screen || !screenCatalog || hostConnection.getScreenClient() !== screenCatalog.client) {
      report(unavailable);
      return;
    }
    if (!target.file) {
      if (!openScreen(screen, { focusTab: !restore, restore })) report(unavailable);
      return;
    }
    const { actionId, path } = target.file;
    const action = viewFileActions([screen], path).find(entry => entry.action.id === actionId);
    if (action || actionId === SCREEN_OPEN_WITHOUT_ACTION) {
      try {
        if (!await screenFileExists(path, screenCatalog.client)) {
          report({ key: "The file is missing or unavailable: {{path}}", values: { path } });
          return;
        }
        const latest = latestScreenOpens.current;
        const current = latest.screenCatalog?.screens.find(item => item.plugin === target.plugin && item.id === target.screenId);
        if (!current || latest.screenCatalog?.client !== screenCatalog.client || operationRef.current ||
            (action && !viewFileActions([current], path).some(entry => entry.action.id === actionId))) {
          report(unavailable);
          return;
        }
        if (restore || !action) {
          if (latest.openScreen(current, { fileOpen: { request: ++nextScreenOpen.current, actionId, path }, focusTab: !restore, restore })) return;
          report(unavailable);
          return;
        }
        focusAfterClose.current = true;
        if (latest.openPluginFile(action, path)) return;
        focusAfterClose.current = false;
      } catch (cause) {
        report(messageOf(cause));
        return;
      }
    }
    report({ key: "The plugin file action is unavailable: {{path}}", values: { path } });
  }

  async function reopenClosedTab(): Promise<void> {
    if (busy || operationRef.current || continuation || reopeningTab.current) return;
    const tab = closedTabs.current.at(-1);
    if (!tab) return;
    const file = tab.kind === "file" ? tab.path : tab.kind === "screen" ? tab.file?.path : undefined;
    if (file && deletions.blocks(file)) { setError({ key: "Wait for the current file operation to finish." }); return; }
    closedTabs.current.pop();
    reopeningTab.current = true;
    setError("");
    try {
      if (tab.kind === "file" && tab.series && !/\.csv$/i.test(tab.path)) {
        const root = folders.rootOf(tab.path) ?? splitDocumentPath(tab.path).directory;
        await openSeries(tab.path, root, getHostClient(), undefined, () => setError(i18n.t("Check the reader and input files.")));
      } else if (tab.kind === "file") {
        const message = await openFile(tab.path, "", navigation.focused, getHostClient(), undefined, true);
        if (message) setError(message);
      } else if (tab.kind === "web") {
        openWeb?.(tab.url);
      } else if (tab.kind === "screen") {
        await reopenScreen(tab);
      } else if (tab.kind === "conversation") {
        // An open tab of the conversation is chosen; its composer takes the kept text only while empty. Text it could not
        // take stays in the history below the next record, so it neither replaces typing nor blocks older records.
        if (assistant.tabs.reveal(tab.entry.id)) {
          if (tab.draft && !assistant.tabs.restoreDraft(tab.entry.id, tab.draft)) closedTabs.current.splice(Math.max(0, closedTabs.current.length - 1), 0, tab);
        } else if (!assistant.tabs.openTab(tab.entry, false, tab.draft)) {
          closedTabs.current.push(tab);
          setError({ key: "Wait for the current operation to finish." });
        }
      } else openTask(tab.kind, tab.kind === "plugins" ? tab.destination : undefined);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      reopeningTab.current = false;
      refreshShell();
    }
  }

  async function createFile(path: string, explorer?: { client: HostClient; root: string }): Promise<string> {
    if (operationRef.current || busy || continuation) return i18n.t("Wait for the current operation to finish.");
    if (deletions.blocks(path)) return i18n.t("Wait for the current file operation to finish.");
    operationRef.current = true;
    setOperation("creating");
    if (!explorer) setError("");
    setNotice("");
    try {
      const client = explorer?.client ?? getHostClient();
      client.assertCurrent();
      if (await focusDetachedDocument(client, path)) return i18n.t("This document is already open in another window.");
      const file = await createDocumentRequests(client).requestDocument("PUT", path);
      void recordRecentDocument(file.canonicalPath ?? file.path, "create");
      if (!await focusDetachedDocument(client, file.path)) {
        acceptFile(file, client, navigation.focused);
        if (explorer) {
          if (sidebarOverlay) closeSidebar();
          setCommandFileFocus(file.path);
        }
      }
      return "";
    } catch (cause) { const message = messageOf(cause); if (!explorer) setError(message); return message; }
    finally { operationRef.current = false; setOperation(""); }
  }
  /** New in an opened folder starts at the open document's folder when it is inside, else at the folder. */
  function newDirectoryIn(root: string): string {
    return folderChain(root, openedPath).at(-1) ?? root;
  }
  function newDocument(returnFocus: HTMLElement | null): void {
    if (busy || continuation) return;
    newFileButton.current = returnFocus;
    const roots = folders.roots;
    const root = roots.find(root => folderChain(root, openedPath).length > 0) ?? roots[0];
    setNewDirectory(root ? newDirectoryIn(root) : "");
    setNewDialog(true);
  }
  async function continueSession(shouldSave: boolean): Promise<void> {
    if (!continuation || continuationRunning.current || busy) return;
    if (continuation.kind === "screen") {
      const tab = viewTabs.find(tab => tab.id === continuation.id);
      const report = screenUnsavedRef.current.get(continuation.id);
      const { lifetime } = continuation;
      if (!tab || lifetime.aborted || report?.lifetime !== lifetime) {
        advanceCloseRequest();
        return;
      }
      if (!shouldSave) {
        closeViewTab(tab);
        advanceCloseRequest();
        return;
      }
      if (!report.save) return;
      continuationRunning.current = true;
      setContinuationPending(true);
      try {
        const saved = await saveScreen(lifetime, report.save);
        if (saved && !lifetime.aborted) closeViewTab(tab);
      } catch (cause) {
        if (!lifetime.aborted) setError(messageOf(cause) || { key: "Save failed" });
      } finally {
        advanceCloseRequest();
        setContinuationPending(false);
        continuationRunning.current = false;
      }
      return;
    }
    const owner = sessions.current.get(continuation.id);
    if (!owner || !owner.isCurrent()) return;
    continuationRunning.current = true;
    setContinuationPending(true);
    try {
      if (shouldSave && !await owner.save()) {
        if (continuation.id !== activeId) setError({ key: "Could not save “{{name}}”. The tab remains open; select it to review the error.", values: { name: splitDocumentPath(owner.openedPath).name } });
        return;
      }
      if (!owner.isCurrent()) return;
      // Save acknowledges its snapshot, not newer applied transactions. Draft loss was explicit.
      if (shouldSave && owner.editorRef.current?.hasDocumentChanges() !== false) {
        owner.setStatus("saved-pending");
        if (continuation.id !== activeId) setNotice({ key: "“{{name}}” stays open because it has newer edits.", values: { name: splitDocumentPath(owner.openedPath).name } });
        return;
      }
      removeTab(continuation.id);
    } finally {
      advanceCloseRequest();
      setContinuationPending(false);
      continuationRunning.current = false;
    }
  }

  /** Lists the folder the user chose; it becomes the sidebar folder on success. `reveal` also moves there. */
  async function openFolder(path: string, reveal = false): Promise<string> {
    const root = unquotePath(path);
    if (!root) return i18n.t("Enter a folder path.");
    try {
      const listed = await requestFolder(root);
      const parent = folders.open(listed, openedPath);
      if (parent) setNotice({ key: "Already inside the opened folder {{name}}.", values: { name: splitDocumentPath(parent).name || parent } });
      if (parent || reveal) {
        if (reveal) setTabFullscreen(false);
        showSidebarView("explorer");
        if (folderDialog) pendingFolderFocus.current = listed.root;
        else if (!modalOpen()) setFolderFocus(listed.root);
      }
      // Responses can overlap; advance the list before another completion or render.
      recentFoldersRef.current = rememberRecentFolder(listed.root, recentFoldersRef.current);
      setRecentFolders(recentFoldersRef.current);
      return "";
    } catch (cause) {
      return messageOf(cause);
    }
  }

  // After startup restoration, so a folder inside a remembered one is recognized as already open.
  useExplorerRequests(desktop, !detached && tabsRestored && folders.restored && hostConnection.get().state === "connected",
    !fileActionsPending(screenCatalog) && !busy && !continuation, async request => {
      if (typeof request === "string") {
        const message = await openFolder(request, true);
        if (message) setError(message);
        return;
      }
      const { path, plugin, actionId } = request;
      const unavailable = { key: "The plugin file action is unavailable: {{path}}", values: { path } } as const;
      const client = screenCatalog?.client;
      if (!client) return setError(unavailable);
      try {
        if (!await requestLinkedFile(path, client)) return setError({ key: "The file is missing or unavailable: {{path}}", values: { path } });
        const latest = latestScreenOpens.current;
        const action = latest.screenCatalog?.client === client && viewFileActions(latest.screenCatalog.screens, path)
          .find(entry => entry.screen.plugin === plugin && entry.action.id === actionId && entry.action.openByDefault);
        let admission: Promise<void> | undefined;
        if (!action || !latest.openPluginFile(action, path, undefined, false, pending => { admission = pending; })) return setError(unavailable);
        await admission;
      } catch (cause) { setError(messageOf(cause)); }
    });

  const createExplorerItem: CreateExplorerItem = async (kind, root, parent, name, client) => {
    if (kind === "file") {
      const error = await createFile(childPath(parent, name), { root, client });
      if (error) throw new Error(error);
      return;
    }
    if (operationRef.current || busy || continuation) throw new Error(i18n.t("Wait for the current operation to finish."));
    if (deletions.blocks(childPath(parent, name))) throw new Error(i18n.t("Wait for the current file operation to finish."));
    operationRef.current = true;
    setFileOperationPending(true);
    try {
      client.assertCurrent();
      const { path } = await requestCreateFolder(parent, name, client);
      client.assertCurrent();
      folders.reveal(path);
      return path;
    } finally { operationRef.current = false; setFileOperationPending(false); }
  };

  async function openFolderDocument(path: string, group = navigation.focused, position?: TabPosition, linkClient?: HostClient, resumeAt?: { section?: string }): Promise<boolean> {
    const message = await openFile(path, "", group, linkClient, undefined, false, position, !!linkClient, resumeAt);
    if (message) setError(message);
    return message === "";
  }

  function seriesClient(path: string) {
    return tabs.find(tab => tab.path === path)?.client ??
      viewTabs.find(tab => viewerPath(tab) === path)?.client ?? getHostClient();
  }

  const { openSeries, invalidateOpenSeries, dialog: seriesDialog } = useOpenSeries({
    roots: folders.roots,
    disabled: busy || !!continuation, blocked: deletions.blocks, latestViewTabs, fail: message => setError(message),
    activate(id, placement) {
      placeTab(id, placement?.group, placement);
      if (sidebarOverlay) closeSidebar();
    },
    create(client, root, path, initial, existing) {
      if (existing) {
        setViewTabs(tabs => tabs.map(tab => tab.id === existing ? { ...tab, series: { path, initial, generation: (tab.series?.generation ?? 0) + 1 } } : tab));
        return existing;
      }
      const id = "series-" + ++nextId.current;
      setViewTabs(previous => [...previous, { id, client, root, label: splitDocumentPath(path).name, series: { path, initial } }]);
      return id;
    },
  });

  function openDefaultFile(entry: FolderEntry, root: string, returnFocus: HTMLElement | null, placement?: TabPlacement, linkClient?: HostClient, tabsOnly = false) {
    cancelPendingFile();
    if (deletions.blocks(entry.path)) return setError({ key: "Wait for the current file operation to finish." });
    invalidateOpenSeries();
    if (opensFileTab(entry)) {
      if (sidebarOverlay) closeSidebar();
      return openFolderDocument(entry.path, placement?.group, placement, linkClient).catch(cause => setError(messageOf(cause)));
    }
    const candidates = defaultFilePluginActions(screens, entry);
    if (!candidates.length && entry.kind !== "image") {
      // Only defer the unsupported-file fallback. Readers and built-in previews can open immediately.
      const pending = screenClient && fileActionsPending(screenCatalog)
        ? { client: screenClient, roots: openedFolderPaths, placement, linkClient } : undefined;
      return openSeries(entry.path, root, linkClient ?? getHostClient(), placement,
        tabsOnly ? "tabsOnly" : csvFailure => setFileOpenDialog({ kind: "preview", entry, root, returnFocus, csvFailure,
          pending: csvFailure ? undefined : pending }));
    }
    if (tabsOnly && candidates.length !== 1) return;
    if (!candidates.length) setFileOpenDialog({ kind: "preview", entry, root, returnFocus });
    else if (busy || continuation || candidates.length === 1 && !openPluginFile(candidates[0]!, entry.path, placement)) {
      if (linkClient) setError({ key: "The linked file could not be opened: {{path}}", values: { path: entry.name } });
    } else if (candidates.length > 1 && screenCatalog) setFileOpenDialog({ kind: "plugin", entry, root, client: screenCatalog.client, returnFocus, placement });
  }

  function resumePendingFile() {
    if (fileOpenDialog?.kind !== "preview" || !fileOpenDialog.pending) return;
    const { entry, root, returnFocus, pending } = fileOpenDialog;
    if (pending.client !== screenClient || hostConnection.get().state !== "connected" ||
        pending.roots.length !== openedFolderPaths.length || pending.roots.some((path, i) => path !== openedFolderPaths[i])) {
      cancelPendingFile();
      return;
    }
    if (fileActionsPending(screenCatalog)) return;
    if (!defaultFilePluginActions(screens, entry).length) {
      setFileOpenDialog({ kind: "preview", entry, root, returnFocus });
    } else if (!busy && !continuation) {
      openDefaultFile(entry, root, returnFocus, pending.placement, pending.linkClient);
    }
  }

  // Resume screen opens waiting on the Host catalog. Restoration needs the screen list;
  // a file with no known default needs the completed action list.
  const restoredScreens = useRef(false);
  useEffect(() => {
    if (!detached && tabsRestored && screenCatalog && !restoredScreens.current) {
      restoredScreens.current = true;
      // A surviving child keeps ownership after the primary window is reopened.
      for (const target of readDetachedScreens()) void reopenScreen(target, true);
    }
    resumePendingFile();
  }, [tabsRestored, screenCatalog, fileOpenDialog, screenClient, openedFolderPaths, busy, continuation]);

  const openDefaultFileRef = useRef(openDefaultFile);
  openDefaultFileRef.current = openDefaultFile;
  const openRelativeFileLinkRef = useRef(openRelativeFileLink);
  openRelativeFileLinkRef.current = openRelativeFileLink;
  const followFileLink = useCallback((href: string, documentPath: string, client: HostClient) => {
    if (detachedToken) {
      const primary = mainWindow();
      if (primary?.litzioMainWindow?.followFileLink(detachedToken, window, client.url("/"), href, documentPath)) primary.focus();
      else setError({ key: "Open the main window to follow this file link." });
      return;
    }
    void openRelativeFileLinkRef.current(href, documentPath, client);
  }, [setError]);
  async function openRelativeFileLink(href: string, documentPath: string, client: HostClient) {
    const target = relativeFileLink(href) ?? href;
    if (!documentPath) return setError({ key: "Save this document before opening a relative file link." });
    const path = resolveRelativeFileLink(href, documentPath);
    if (!path) return setError({ key: "The linked file could not be opened: {{path}}", values: { path: target } });
    return openAbsoluteFileLink(path, target, client);
  }

  async function openAbsoluteFileLink(path: string, target: string, client: HostClient) {
    const returnFocus = globalThis.document.activeElement instanceof HTMLElement ? globalThis.document.activeElement : null;
    try {
      const entry = await requestLinkedFile(path, client);
      if (!entry) {
        throw new UiError({ key: "The linked file is missing or unavailable: {{path}}", values: { path: target } });
      }
      await openDefaultFileRef.current(entry, folders.rootOf(path) ?? splitDocumentPath(path).directory, returnFocus, undefined, client);
    } catch (cause) {
      setError(cause instanceof UiError ? cause.detail : { key: "The linked file is missing or unavailable: {{path}}", values: { path: target } });
    }
  }

  // The Host checked the file when this window took the request; opened folders do not bound it. The Host sends the
  // canonical path, so spell it under a favorite opened with another letter case to keep that folder's context.
  async function openQueuedFile(file: OpenFileDelivery, client: HostClient) {
    if (client !== getHostClient()) return;
    const path = openedFolderSpelling(file.path, folders.roots);
    try {
      await placeQueuedFileRef.current({ name: splitDocumentPath(path).name, kind: file.kind, path }, client, file.beside);
    } catch (cause) { setError(messageOf(cause)); }
  }

  const placeQueuedFileRef = useRef(placeQueuedFile);
  placeQueuedFileRef.current = placeQueuedFile;
  function placeQueuedFile(entry: FolderEntry, client: HostClient, beside: boolean) {
    if (client !== getHostClient()) return;
    const root = folders.rootOf(entry.path) ?? splitDocumentPath(entry.path).directory;
    const { focus, editing, placement } = queuedPlacement(beside);
    if (editing && (session?.openedPath === entry.path || viewTabs.some(tab => tab.id === activeId && (tab.series?.path === entry.path || tab.html === entry.path || tab.pdf === entry.path || tab.screen && tab.fileTarget?.path === entry.path)))) return;
    return openDefaultFileRef.current(entry, root, focus instanceof HTMLElement ? focus : null, placement, client, editing);
  }

  function queuedPlacement(beside: boolean) {
    const focus = globalThis.document.activeElement;
    const editing = Boolean(activeId && focus?.closest("[data-document-tab], [data-editor-group]"));
    const otherGroup = navigation.groups.find(group => group.id !== navigation.focused)?.id ?? rightGroup;
    const placement = (beside || editing) && activeId && canSplit && !fullscreen
      ? { group: otherGroup, preserveFocus: editing }
      : editing ? { group: navigation.focused, preserveFocus: true, background: true } : undefined;
    return { focus, editing, placement };
  }

  // Startup tab restoration lists/reveals child folders but respects remembered section collapse.
  // Only an explicit navigation expands and remembers containing sections.
  useEffect(() => {
    if (openedPath) folders.reveal(openedPath, tabMemory.hasExplicitNavigation);
  }, [openedPath]);

  const dialogDecision = Boolean(folderDialog || newDialog || reloadDialog || openRefusal || continuation || recoveryReview || saveComparison);
  useShellShortcuts({
    desktop: Boolean(desktop), detached, fullscreen, settingsOpen, fileOperationPending, assistantAvailable, activeId, groups: navigation.groups,
    decisionPending: dialogDecision || Boolean(updateReview),
    shell, editor: editorRef, historyAvailable: !documentBusy && Boolean(document) && view === "visual",
    enterFullscreen: () => enterFullscreen(), exitFullscreen: () => setTabFullscreen(false),
    activateTab, closeTab, reopenClosedTab: () => void reopenClosedTab(),
    toggleAssistant: () => toggleAssistant(true), openCommandCenter, save: () => void save(),
  });

  const restartCheck = useRef<() => RestartCheck>(() => ({ ok: false, reason: i18n.t("The editor is not ready.") }));
  // Discovery can wait indefinitely. Only the initial read, once it can start, is work.
  const waitingForAddress = () => !detached && !tabsRestored && operation === "loading" && waitingForDesktopHost();
  function localPendingWork(): string | null {
    if (deletions.pending().length) return i18n.t("Wait for the current file operation to finish.");
    return allTabsPendingWork(sessions.current.values(), operationRef.current && !waitingForAddress()) ??
      (screenUnsavedRef.current.size ? i18n.t("Save or discard changes in open plugin screens before continuing.") : null);
  }
  const awaitingRestore = () => !tabsRestored && !waitingForAddress();
  restartCheck.current = () => {
    if (awaitingRestore()) return { ok: false, reason: i18n.t("The editor is not ready.") };
    const reason = localPendingWork() ??
      [...detachedTabs.current.values()].map(item => childPendingWork(item.child)).find(Boolean);
    return reason ? { ok: false, reason } : { ok: true };
  };
  const reportedPendingWork = useRef<boolean | null>(null);
  useLayoutEffect(() => {
    if (!desktop) return;
    // Desktop combines window reports. A detached tab can save or close without rendering here.
    const pending = awaitingRestore() || Boolean(localPendingWork());
    if (reportedPendingWork.current === pending) return;
    desktop.reportPendingWork(pending);
    reportedPendingWork.current = pending;
  });
  const [desktopRuntime] = useState(() => desktop && !detached ? createDesktopRuntime(desktop, {
    problem: setError,
    restartCheck: () => restartCheck.current(),
    connection: version => {
      for (const item of detachedTabs.current.values()) {
        if (item.moved && item.target.kind === "screen" && !item.child.closed) {
          item.child.litzioChildWindow?.syncConnection?.(version);
        }
      }
    },
  }) : undefined);
  const detachedScreen = detached && viewTabs.some(tab => tab.screen);
  const readDesktopInfo = desktopRuntime?.get ?? noDesktopInfo;
  const desktopInfo = useSyncExternalStore(
    desktopRuntime?.subscribe ?? (desktop && detachedScreen ? monitorDetachedScreenHost : noSubscription), readDesktopInfo, readDesktopInfo);

  /** Every tab with unsaved work, in tab order, then the tabs in other windows. */
  function unsavedTabs(): UnsavedTab[] {
    const documentNames = tabNames(tabs);
    const here = navigation.groups.flatMap(group => group.tabs).flatMap((id): UnsavedTab[] => {
      const report = screenUnsavedRef.current.get(id);
      if (report) return [{
        id, name: taskTabs.find(tab => tab.id === id)?.title ?? "",
        blocked: report.save ? undefined : i18n.t("This screen cannot be saved from here. Save or discard its changes in the tab."),
        async save() {
          try {
            if (report.save && await saveScreen(report.lifetime, report.save)) return "";
          } catch (cause) { return messageOf(cause) || i18n.t("Save failed"); }
          return i18n.t("Saving did not finish. Check the tab.");
        },
      }];
      const owner = sessions.current.get(id);
      const editor = owner?.editorRef.current;
      if (!owner || !editor?.hasUnsavedChanges()) return [];
      return [{
        id, name: documentNames[tabs.findIndex(tab => tab.id === id)] ?? splitDocumentPath(owner.openedPath).name,
        blocked: owner.draftActive || !editor.hasDocumentChanges() ? i18n.t("Apply or cancel the open edits in the tab.")
          : owner.kind === "native" && owner.view === "read" ? i18n.t("Switch to Edit to save.") : undefined,
        async save() {
          if (await owner.save()) return "";
          // The session reports its error when it renders.
          flushSync(refreshShell);
          return sessions.current.get(id)?.error || i18n.t("Save failed");
        },
      }];
    });
    const elsewhere = [...detachedTabs.current].flatMap(([token, { child, target }]): UnsavedTab[] => {
      const work = childPendingWork(child);
      if (!work) return [];
      const screen = target.kind === "screen" ? screens.find(screen => screen.plugin === target.plugin && screen.id === target.screenId) : undefined;
      const file = target.kind === "screen" ? target.file?.path : target.path;
      const fileName = file && splitDocumentPath(file).name;
      return [{
        id: token, name: screen && fileName ? screenFileTabTitle(screen, fileName) : screen?.title ?? fileName ?? "",
        blocked: i18n.t("Open in another window. {{reason}}", { reason: work }), save: async () => work,
      }];
    });
    return [...here, ...elsewhere];
  }

  async function restartToUpdate(): Promise<string> {
    if (!desktop) return "";
    // Commit what the saves just changed, including effects where screens report it, before Desktop asks.
    flushSync(refreshShell);
    const result = await desktop.installUpdate();
    return result.ok ? "" : result.reason;
  }

  /**
   * The restart of the title-strip button and of Settings → Updates. Resolves to why the app did not restart, or ""
   * when it is restarting to install or the user cancelled. A press during a running request joins it.
   */
  function installUpdate(): Promise<string> {
    updateReturnFocus.current = globalThis.document.activeElement as HTMLElement | null;
    return updateRequest.current ??= continueUpdate("assistant").finally(() => { updateRequest.current = undefined; });
  }
  const updateRequest = useRef<Promise<string>>(undefined);
  /** One step of `installUpdate`. The window stays usable while the list is read, so each step starts from the refusals. */
  async function continueUpdate(step: "assistant" | "ask" | "save"): Promise<string> {
    if (awaitingRestore() || operationRef.current || deletions.pending().length) return restartToUpdate();
    // Work in progress refuses without a question; it finishes on its own.
    for (const [id, owner] of sessions.current) {
      const reason = owner.pendingWork();
      if (!reason || !owner.busyRef.current && owner.editorRef.current?.hasUnsavedChanges()) continue;
      return i18n.t("“{{name}}”: {{reason}}", { name: tabNames(tabs)[tabs.findIndex(tab => tab.id === id)] ?? splitDocumentPath(owner.openedPath).name, reason });
    }
    if (dialogDecision) return i18n.t("Wait for the current operation to finish.");
    if (step === "assistant" && !assistant.working) {
      const working = await assistant.readWorking();
      flushSync(refreshShell);
      return latestContinueUpdate.current(working ? "ask" : "save");
    }
    if (step !== "save") {
      const update = await new Promise<boolean>(resolve => setUpdateReview({ kind: "assistant", close(update) { setUpdateReview(null); resolve(update); } }));
      return update ? latestContinueUpdate.current("save") : "";
    }
    if (!unsavedTabs().length) return restartToUpdate();
    return new Promise(resolve => setUpdateReview({ kind: "save", close(problem) { setUpdateReview(null); resolve(problem); } }));
  }
  /** Tabs can change while a step waits; the next one reads the current ones. */
  const latestContinueUpdate = useRef(continueUpdate); latestContinueUpdate.current = continueUpdate;
  /** Opens over Settings while they are open. */
  const updateDialog = updateReview?.kind === "assistant" ? <AssistantWorkingDialog returnFocus={updateReturnFocus.current} onClose={updateReview.close} />
    : updateReview ? <SaveBeforeUpdateDialog returnFocus={updateReturnFocus.current} unsavedTabs={unsavedTabs} restart={restartToUpdate}
      onSaveFailed={id => activateTab(id)} onClose={updateReview.close} /> : null;

  const [highlightUpdate, setHighlightUpdate] = useState(false);
  const newVersion = updateButton(desktopInfo);
  const [updatePending, setUpdatePending] = useState(false);
  const [updateProblem, setUpdateProblem] = useState("");
  async function updateFromTitle(): Promise<void> {
    setUpdateProblem("");
    setUpdatePending(true);
    try { setUpdateProblem(await installUpdate()); }
    catch (cause) { setUpdateProblem(messageOf(cause)); }
    finally { setUpdatePending(false); }
  }

  useLayoutEffect(() => {
    editorWindow.litzioChildWindow = detached ? {
      pendingWork: localPendingWork,
      currentScreenFile: () => detachedScreenFile.current,
      updateScreen: (tab, scope) => {
        const client = hostConnection.getScreenClient();
        if (client && hostConnection.screenScope(client) === scope) {
          setViewTabs(previous => previous.map(current => current.id === tab.id ? { ...tab, client } : current));
        }
      },
      syncConnection: version => {
        if (version) bindDesktopConnection(version);
        else disconnectDesktop(undefined, true);
      },
      setScreenFolders: setDetachedScreenFolders,
      checkRevisions: folders.checkRevisions,
    } : undefined;
    const protect = (event: BeforeUnloadEvent) => {
      if (transferred.current) return;
      const work = localPendingWork();
      if (!work && ![...detachedTabs.current.values()].some(item => childPendingWork(item.child))) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const stopPreserve = desktop?.onPreserveDetachedTab?.(preserve => { preserveDetachedTab.current = preserve; });
    const leaving = () => {
      if (detachedToken) {
        mainWindow()?.litzioMainWindow?.closed(detachedToken, window, preserveDetachedTab.current && !transferred.current);
      }
      else {
        closingPrimary.current = true;
        for (const { child } of detachedTabs.current.values()) {
          child.close();
        }
      }
    };
    window.addEventListener("beforeunload", protect);
    window.addEventListener("pagehide", leaving);
    return () => {
      delete editorWindow.litzioChildWindow;
      stopPreserve?.();
      window.removeEventListener("beforeunload", protect);
      window.removeEventListener("pagehide", leaving);
    };
  }, []);

  /** Browsers expose the Clipboard API only on secure (HTTPS or local) pages; elsewhere, say so. */
  async function copyPath(path = openedPath): Promise<void> {
    if (!navigator.clipboard?.writeText) {
      setError({ key: "Copy path needs clipboard access, which this browser allows only on HTTPS or local pages. The full path is in the filename's tooltip." });
      return;
    }
    try {
      await navigator.clipboard.writeText(path);
      setError("");
      setNotice({ key: "Copied the file path." });
    } catch (cause) {
      setError({ key: "Could not copy the file path: {{reason}}", values: { reason: messageOf(cause) } });
    }
  }

  function toggleDocumentWidth(): void {
    const next = documentWidth === "wide" ? "standard" : "wide";
    setDocumentWidth(next);
    writeDocumentWidth(next);
  }

  function openCommandCenter(mode: CommandCenterMode = "all"): void {
    if (!commandOpen) {
      commandReturnFocus.current = globalThis.document.activeElement instanceof HTMLElement ? globalThis.document.activeElement : null;
    }
    setCommandMode(mode);
  }

  // The center is another entry to the same handlers and availability conditions as the shell.
  // It owns no document operation, indexing or persistent command registry.
  const commandDocumentNames = tabNames(tabs);
  const listedDocuments = useMemo(() => {
    if (!commandOpen) return [];
    const listed = new Map<string, FolderEntry>();
    // Follow current parent listings, regardless of expansion. Disconnected caches stay in the
    // sidebar for reuse but do not contribute search results. No Host discovery is involved.
    for (const tree of folders.trees) for (const path of knownFolders(tree)) {
      for (const entry of tree.nodes.get(path)?.entries ?? []) if (entry.kind === "document" || isHtmlPreviewFile(entry.path)) listed.set(entry.path, entry);
    }
    return [...listed.values()].sort((a, b) => a.path.localeCompare(b.path));
  }, [commandOpen, folders.trees]);
  const openedPaths = new Set([...tabs.map(tab => tab.path), ...viewTabs.map(tab => tab.fileTarget?.path ?? viewerPath(tab))]);
  const inlineInsertionDisabled = !document || documentBusy || view !== "visual" ||
    !editorRef.current?.canInsertInline() || commandReturnFocus.current !== editorRef.current?.getFocusTarget();
  const historyDisabled = !document || documentBusy || view !== "visual";
  const showStart = tabs.length === 0 && !openTasks.length && !viewTabs.length && !assistant.tabs.open.length && start !== null;
  const retainedRecoveryIds = tabs.flatMap(tab => tab.retainedRecoveryIds ?? []);
  const recoveryVisible = showStart || (settingsOpen && settingsCategory === "recovery") || retainedRecoveryIds.length > 0;
  useEffect(() => {
    // A burst during a read needs only one more snapshot after that read.
    let reading = false, pending = false, closed = false;
    const refresh = async () => {
      if (closed) return;
      if (reading) { pending = true; return; }
      reading = true;
      try {
        do {
          pending = false;
          await refreshRecovery();
        } while (pending && !closed);
      } finally { reading = false; }
    };
    const stop = recoveryVisible ? watchRecoveryChanges(refresh) : undefined;
    window.addEventListener("focus", refresh);
    void refresh();
    return () => {
      closed = true;
      stop?.();
      window.removeEventListener("focus", refresh);
    };
  }, [refreshRecovery, tabs.length, recoveryVisible]);
  const sampleWarning = start?.sampleProblem
    ? i18n.t("Sample documents could not be prepared. You can still open your documents.") : "";
  const samplePath = start?.samples?.[i18n.language === "ko" ? "ko" : "en"];
  const openSample = () => {
    if (samplePath) void openFile(samplePath, i18n.t(window.litzioDesktop ? "This is a writable sample copy. Changes are kept after restarting Desktop. A new sample folder is created only when the app version changes." : "This is a writable sample copy. Changes are reset the next time the app starts.")).then(message => {
      if (message) setError(message);
      else if (message === "") setCommandFileFocus(samplePath);
    });
  };
  const activeSaveAs = activeId ? saveAsAction(activeId) : undefined;
  const commandItems: CommandCenterItem[] = [
    ...(activeSaveAs ? [{ id: activeSaveAs.id, kind: "command" as const, label: activeSaveAs.label, icon: Copy,
      takesFocus: true, disabled: busy || Boolean(continuation) || activeSaveAs.disabled, detail: activeSaveAs.disabledReason, run: activeSaveAs.run }] : []),
    ...(nativeSession ? [{ id: "character-count", kind: "command" as const, label: i18n.t("Character count"),
      icon: CaseSensitive, takesFocus: true, disabled: busy || Boolean(continuation),
      keywords: ["characters", "글자 수"], run: () => characterCountDialog.current?.show(nativeSession.appliedSource, commandReturnFocus.current) }] : []),
    { id: "reopen-closed-tab", kind: "command", label: i18n.t("Reopen closed tab"), icon: RotateCcw,
      shortcut: desktop ? REOPEN_TAB_SHORTCUT.label : undefined, takesFocus: true,
      disabled: busy || Boolean(continuation) || reopeningTab.current || !closedTabs.current.length,
      keywords: ["restore tab", "닫은 탭"], run: () => void reopenClosedTab() },
    { id: "fullscreen", kind: "command", label: i18n.t(fullscreen ? "Exit full screen" : "View full screen"),
      icon: fullscreen ? Minimize : Maximize, shortcut: "F11", disabled: !fullscreen && (!activeId || fileOperationPending),
      keywords: ["fullscreen", "전체화면"], run: () => { if (fullscreen) setTabFullscreen(false); else enterFullscreen(); } },
    ...(fullscreen && activeId ? [{ id: "close-active-tab", kind: "command" as const, label: i18n.t("Close tab"), icon: X,
      disabled: busy || Boolean(continuation), run: () => closeTab(activeId) }] : []),
    ...screens.filter((screen,index,all)=>all.findIndex(s=>s.plugin===screen.plugin&&s.id===screen.id)===index).map(screen => {
      // The Host lists every screen of a plugin together; the primary screen's title is the plugin name.
      const plugin = screens.find(item => item.primary && item.plugin === screen.plugin)?.title ?? screen.title;
      return { id: `screen:${screen.plugin}:${screen.id}`, kind: "command" as const,
        label: screen.primary ? i18n.t("{{plugin}}: Open", { plugin }) : i18n.t("{{plugin}}: Open {{title}}", { plugin, title: screen.title }),
        keywords: [screen.plugin], icon: viewScreenIcon(screen.icon), takesFocus: true, run: () => openScreen(screen) };
    }),
    ...(assistantAvailable ? [{ id: "assistant", kind: "command" as const, label: i18n.t("Assistant"), icon: MessageSquare, takesFocus: true,
      shortcut: ASSISTANT_SHORTCUT.label, keywords: ["assistant", "비서"], run: () => {
        if (fullscreen && assistantOpen) closeAssistant();
        else { assistantReturn.current = commandReturnFocus.current; chooseAssistantOpen(true); }
      } }, {
      id: "switch-assistant", kind: "command" as const, label: i18n.t("Switch Assistant"), icon: ArrowLeftRight, takesFocus: true,
      shortcut: ASSISTANT_SWITCH_SHORTCUT.label, ariaShortcut: ASSISTANT_SWITCH_SHORTCUT.aria,
      keywords: ["conversation", "대화"], run: () => setCommandMode("assistant"),
    }] : []),
    ...(assistantAvailable && commandOpen ? switchableConversations(assistant.list.entries ?? [], assistant.list.seen).map(({ entry, state }) => ({
      id: `conversation:${entry.id}`, kind: "conversation" as const, label: entry.title, state,
      detail: state && entry.activity ? activityLine(state, entry.activity.summary) : undefined,
      takesFocus: true, run: () => assistant.openConversation(entry, commandReturnFocus.current),
    })) : []),
    ...(samplePath ? [{ id: "open-sample", kind: "command" as const, label: i18n.t("Open sample document"), icon: FileText, takesFocus: true, disabled: busy || Boolean(continuation),
      keywords: ["sample", "샘플"], run: openSample }] : []),
    ...tabs.map((tab, index) => ({
      id: `tab:${tab.id}`, kind: /\.md$/i.test(tab.path) ? "document" as const : "file" as const, openTab: true,
      label: commandDocumentNames[index]!, fileName: splitDocumentPath(tab.path).name,
      detail: `${i18n.t("Open tab status")} · ${tab.path}`, icon: FileText, disabled: busy || Boolean(continuation),
      run: () => {
        activateTab(tab.id);
        const owner = sessions.current.get(tab.id);
        // The retained target can still be hidden here; Dialog focuses it after activation/dismissal.
        commandReturnFocus.current = (owner?.kind === "text" || owner?.view === "visual") ? owner.editorRef.current?.getFocusTarget() ?? null
          : globalThis.document.getElementById(`${fullscreen ? "panel" : "tab"}-${tab.id}`);
      },
    })),
    ...taskTabs.flatMap(tab => {
      const view = viewTabs.find(candidate => candidate.id === tab.id);
      const path = view?.fileTarget?.path ?? (view && viewerPath(view));
      if (!fullscreen && !path && !view?.web) return [];
      return [{
        id: `tab:${tab.id}`, openTab: true, label: tab.title, icon: FileText,
        kind: view?.web ? "web" as const : path ? "file" as const : "tab" as const,
        webUrl: view?.web && (view.web.page?.url ?? view.web.initial),
        detail: [i18n.t("Open tab status"), path].filter(Boolean).join(" · "),
        disabled: busy || Boolean(continuation), run: () => {
          activateTab(tab.id);
          commandReturnFocus.current = globalThis.document.getElementById(`${fullscreen ? "panel" : "tab"}-${tab.id}`);
        },
      }];
    }),
    ...listedDocuments.filter(entry => !openedPaths.has(entry.path)).map(entry => ({
      id: `file:${entry.path}`, kind: /\.md$/i.test(entry.name) ? "document" as const : "file" as const, label: entry.name,
      detail: `${i18n.t("Explorer")} · ${entry.path}`,
      icon: FileText,
      disabled: busy || Boolean(continuation), takesFocus: true,
      run: () => {
        // Run after dismissal so an admission/recovery dialog can own focus. Keep a live return
        // target for refusals, then focus a successful open only after its editor has mounted.
        commandReturnFocus.current?.focus({ preventScroll: true });
        void openFolderDocument(entry.path).then(opened => {
          if (opened && !isHtmlPreviewFile(entry.path)) setCommandFileFocus(entry.path);
        });
      },
    })),
    { id: "workflows", kind: "command", label: i18n.t("Workflows"), icon: Workflow, takesFocus: true,
      disabled: busy || Boolean(continuation), keywords: ["workflow", "업무 흐름"], run: () => openTask("workflows") },
    { id: "plugins", kind: "command", label: i18n.t("Plugins"), icon: Blocks, takesFocus: true,
      disabled: fullscreen || detached || busy || Boolean(continuation), keywords: ["plugins", "플러그인"], run: () => showPlugins() },
    { id: "new-document", kind: "command", label: i18n.t("New document…"), icon: FileText, takesFocus: true,
      disabled: busy || Boolean(continuation), keywords: ["new document", "new file", "새 문서", "새 파일"],
      run: () => newDocument(commandReturnFocus.current) },
    { id: "open-right", kind: "command", label: i18n.t("Open to the right"), icon: PanelRightOpen,
      disabled: fullscreen || !activeId || !canSplit || busy || Boolean(continuation), takesFocus: true,
      keywords: ["split editor group", "오른쪽 그룹 분할", "나란히"], run: () => { if (activeId) moveTab(activeId, true); } },
    { id: "move-group", kind: "command", label: i18n.t("Move to other group"), icon: ArrowLeftRight,
      disabled: fullscreen || !activeId || !split || busy || Boolean(continuation), takesFocus: true,
      keywords: ["move tab group", "탭 그룹 이동"], run: () => { if (activeId) moveTab(activeId); } },
    { id: "open-folder", kind: "command", label: i18n.t("Open folder…"), icon: FolderOpen, takesFocus: true,
      keywords: ["open folder", "폴더 열기"], run: () => { dialogReturnFocus.current = commandReturnFocus.current; openFolderDialog(); } },
    ...(folders.trees.length ? [{ id: "refresh-all-folders", kind: "command" as const,
      label: i18n.t("Refresh all folders"), icon: RotateCw,
      keywords: ["refresh folder", "폴더 새로고침"], run: () => folders.trees.forEach(tree => folders.refreshRoot(tree.root)) }] : []),
    { id: "save", kind: "command", label: i18n.t("Save"), icon: Save, disabled: !session || documentBusy || view === "read",
      keywords: ["save", "저장"], shortcut: SAVE_SHORTCUT.label, run: () => void save() },
    { id: "save-comparison", kind: "command", label: i18n.t("Changes before saving"), icon: FileDiff,
      disabled: !document || !(documentDirty || draftActive || nativeSession?.normalizationPending) || documentBusy, takesFocus: true, keywords: ["diff compare save preview", "저장 전 변경 내용 보기"],
      run: () => compareBeforeSave(commandReturnFocus.current) },
    { id: "reload", kind: "command", label: i18n.t("Reload"), icon: RotateCcw, disabled: !session || documentBusy, takesFocus: true,
      keywords: ["reload", "다시 불러오기", "새로고침"], run: () => { void reload(); } },
    { id: "copy-path", kind: "command", label: i18n.t("Copy path"), icon: Copy, disabled: !session || busy,
      keywords: ["copy path", "경로 복사"], run: () => { void copyPath(); } },
    { id: "find-in-document", kind: "command", label: i18n.t("Find in document"), icon: Search, takesFocus: true,
      disabled: !document || documentBusy || view === "source", keywords: ["find", "search", "찾기", "검색"], shortcut: FIND_SHORTCUT.label,
      run: () => editorRef.current?.openFind() },
    ...(session?.kind === "text" ? [] : [{ id: "read", kind: "command" as const, label: i18n.t("View: Read"), icon: FileText, disabled: !document || documentBusy, takesFocus: true,
      keywords: ["read view", "읽기 보기"], run: () => { globalThis.document.querySelector<HTMLElement>(`[data-editor-group="${navigation.focused}"] [data-testid="view-read"]`)?.focus(); setView("read"); } },
    { id: "visual", kind: "command" as const, label: i18n.t("View: Edit"), icon: FileText, disabled: !document || documentBusy, takesFocus: true,
      keywords: ["visual view", "비주얼 보기"], run: () => { globalThis.document.querySelector<HTMLElement>(`[data-editor-group="${navigation.focused}"] [data-testid="view-visual"]`)?.focus(); setView("visual"); } },
    { id: "source", kind: "command" as const, label: i18n.t("View: Source"), icon: SquareCode, disabled: !document || documentBusy, takesFocus: true,
      keywords: ["source markdown", "소스 보기"], run: () => { globalThis.document.querySelector<HTMLElement>(`[data-editor-group="${navigation.focused}"] [data-testid="view-source"]`)?.focus(); void showSource(); } }]),
    { id: "fold-all", kind: "command", label: i18n.t("Fold all sections"), icon: ChevronsUp,
      disabled: !document || view === "source" || busy, run: () => editorRef.current?.foldHeadings(true) },
    { id: "expand-all", kind: "command", label: i18n.t("Expand all sections"), icon: ChevronsDown,
      disabled: !document || view === "source" || busy, run: () => editorRef.current?.foldHeadings(false) },
    { id: "outline", kind: "command", label: i18n.t(panelOpen && !assistantOpen ? "Hide outline" : "Show outline"), icon: PanelRight, takesFocus: true, disabled: fullscreen || session?.kind === "text",
      keywords: ["outline", "개요"], run: () => { outlineToggle.current?.focus(); toggleOutline(); } },
    { id: "sidebar", kind: "command", label: i18n.t(sidebarOpen && sidebarView === "explorer" ? "Collapse Explorer" : "Expand Explorer"), icon: PanelLeft,
      keywords: ["sidebar", "사이드바"], takesFocus: true, disabled: fullscreen,
      run: () => { sidebarToggle.current?.focus(); toggleSidebarView("explorer"); } },
    ...(assistantAvailable ? [{ id: "assistant-roster", kind: "command" as const, label: i18n.t(sidebarOpen && sidebarView === "assistant" ? "Collapse Assistant roster" : "Expand Assistant roster"), icon: MessagesSquare,
      keywords: ["sidebar", "사이드바", "assistant", "비서"], takesFocus: true, disabled: fullscreen,
      run: () => { assistantToggle.current?.focus(); toggleSidebarView("assistant"); } }] : []),
    { id: "table-wrap", kind: "command", label: i18n.t("This document’s tables: wrap long text"), icon: FileText,
      detail: i18n.t(tableWrap ? "Current: wrap" : "Current: single line"), disabled: !tableWrapPath || busy,
      run: () => { setTableWrap(tableWrapPath, !tableWrap); } },
    ...highlightState.sets.map(set => ({ id: `highlight-set:${set.id}`, kind: "command" as const,
      label: i18n.t("Highlight set: {{name}}", { name: set.name }), icon: Highlighter, disabled: !highlightPath || busy,
      detail: activeHighlight?.set.id === set.id ? i18n.t("Current") : undefined, keywords: ["highlight", "강조"],
      run: () => { chooseHighlightSet(highlightPath, set.id, highlightState.revision); } })),
    { id: "highlight-off", kind: "command", label: i18n.t("Turn off highlights"), icon: Highlighter,
      disabled: !highlightPath || busy || !activeHighlight, keywords: ["highlight", "강조"],
      run: () => { chooseHighlightSet(highlightPath, "off", highlightState.revision); } },
    { id: "highlight-settings", kind: "command", label: i18n.t("Manage highlight sets"), icon: Highlighter, takesFocus: true,
      disabled: settingsDisabled, keywords: ["highlight", "강조", "settings", "설정"],
      run: () => openHighlightSettings(commandReturnFocus.current) },
    { id: "width", kind: "command", label: i18n.t(documentWidth === "wide" ? "Standard document width" : "Wide document"), icon: documentWidth === "wide" ? Columns3 : StretchHorizontal, disabled: session?.kind === "text",
      keywords: ["document width", "문서 너비"], run: toggleDocumentWidth },
    ...THEMES.map(value => ({ id: `theme-${value}`, kind: "command" as const,
      label: i18n.t(`Color mode: ${THEME_LABELS[value]}`), icon: Monitor,
      keywords: ["color mode", "theme", "색상 모드", "테마", THEME_LABELS[value], { light: "라이트", dark: "다크" }[value]],
      run: () => changeTheme(value) })),
    { id: "settings", kind: "command", label: i18n.t("Settings"), icon: Settings2, takesFocus: true, disabled: settingsDisabled,
      keywords: ["settings", "설정"], run: () => openSettings("appearance", commandReturnFocus.current) },
    { id: "document-settings", kind: "command", label: i18n.t("Document settings…"), icon: SlidersHorizontal,
      disabled: historyDisabled, takesFocus: true, keywords: ["document settings", "문서 설정"],
      run: () => editorRef.current?.openDocumentSettings() },
    { id: "insert-citation", kind: "command", label: i18n.t("Insert citation…"), icon: Quote,
      disabled: inlineInsertionDisabled, takesFocus: true, keywords: ["insert citation", "인용 삽입"],
      run: () => editorRef.current?.openInlineInsertion("citation") },
    { id: "connect-bibliography", kind: "command", label: i18n.t("Connect bibliography…"), icon: Quote,
      disabled: !document || documentBusy || view !== "visual", takesFocus: true, keywords: ["connect bibliography", "참고문헌 파일 연결"],
      run: () => editorRef.current?.openBibliographyConnection(commandReturnFocus.current) },
    { id: "insert-reference", kind: "command", label: i18n.t("Insert cross-reference…"), icon: Bookmark,
      disabled: inlineInsertionDisabled, takesFocus: true, keywords: ["insert cross-reference", "상호 참조 삽입"],
      run: () => editorRef.current?.openInlineInsertion("reference") },
    { id: "undo", kind: "command", label: i18n.t("Undo"), icon: RotateCcw,
      disabled: historyDisabled || !editorRef.current?.canUndo(), takesFocus: true,
      keywords: ["undo", "실행 취소"], shortcut: EDITOR_SHORTCUTS.undo.label, run: () => editorRef.current?.undo() },
    { id: "redo", kind: "command", label: i18n.t("Redo"), icon: RotateCw,
      disabled: historyDisabled || !editorRef.current?.canRedo(), takesFocus: true,
      keywords: ["redo", "다시 실행"], shortcut: EDITOR_SHORTCUTS.redo.label, run: () => editorRef.current?.redo() },
    { id: "keyboard-shortcuts", kind: "command", label: i18n.t("Keyboard shortcuts"), icon: Keyboard, takesFocus: true,
      keywords: ["keyboard shortcuts", "키보드 단축키"],
      run: () => { shortcutsReturnFocus.current = commandReturnFocus.current; setShortcutsOpen(true); } },
  ];

  const pinnedItems: ActivityItem[] = builtInTasks.filter(task => task.id === "workflows").map(task => ({ ...task, active: activeId === task.id, run: () => openTask(task.id) }));
  const mainScreens = screens
    .filter((screen, index, all) => screen.primary && all.findIndex(s => s.primary && s.plugin === screen.plugin) === index);
  const activityItems = mainScreens.map(screen => ({ badge: pluginBadges?.[screen.plugin], plugin: screen.plugin, id: `screen-${screen.plugin}`, label: screen.title, loading: Boolean(screen.activation), active: activeId === screenTabId(screen), run: () => openScreen(screen),
    icon: <PluginScreenIcon client={getHostClient()} screen={screen} /> }));

  /** What the window does for an Assistant view, the panel or a conversation tab. */
  const assistantActions = {
    settingsDisabled, onTurnFinished: onAssistantTurnFinished,
    onOpen: (path: string, client: HostClient) => openAbsoluteFileLink(path, path, client),
    onUndoChange: async (path: string, undo: () => Promise<unknown>) => {
      if (operationRef.current || busy || continuation || [...sessions.current.values()].some(owner => owner.busyRef.current)) throw new Error(i18n.t("Wait for the current file operation to finish."));
      if (deletions.blocks(path)) throw new Error(i18n.t("Wait for the current file operation to finish."));
      const affected = tabs.filter(tab => tab.path === path);
      opens.cancelWhere(open => open.path === path);
      operationRef.current = true; setFileOperationPending(true);
      const owners = affected.flatMap(tab => { const owner = sessions.current.get(tab.id); return owner ? [owner] : []; });
      owners.forEach(owner => owner.suspendRecovery());
      try {
        const snapshots = () => JSON.stringify(affected.map(tab => [sessions.current.get(tab.id)?.getSnapshot(), sessions.current.get(tab.id)?.editorRef.current?.hasUnsavedChanges()]));
        const recovery = async () => (await recoveryStorage.list()).filter(record => record.path === path).sort((a,b) => a.id.localeCompare(b.id));
        const before = snapshots(), records = await recovery();
        if (affected.some(tab => sessions.current.get(tab.id)?.editorRef.current?.hasUnsavedChanges()) || records.length) {
          undoFocus.current = globalThis.document.activeElement as HTMLElement;
          const confirmed = await new Promise<boolean>(resolve => setUndoConfirmation({ name: splitDocumentPath(path).name, resolve }));
          setUndoConfirmation(undefined);
          if (!confirmed) return false;
        }
        if (before !== snapshots() || JSON.stringify(records) !== JSON.stringify(await recovery())) throw new Error(i18n.t("The file changed during the operation. Review it and try again."));
        await undo();
        for (const record of records) await recoveryStorage.delete(record);
        await Promise.all(affected.map(tab => sessions.current.get(tab.id)?.reloadFromDisk()));
        return true;
      } finally { owners.forEach(owner => owner.resumeRecovery()); operationRef.current = false; setFileOperationPending(false); }
    },
    onSettings: (provider?: AiProvider) => openSettings("assistant", globalThis.document.activeElement as HTMLElement, { assistantProvider: provider }),
  };

  // A tab whose file is being deleted can still close, but not save.
  const closingPath = documentClose?.openedPath ?? viewTabs.find(tab => tab.id === continuation?.id)?.fileTarget?.path;
  const closingDeleted = Boolean(closingPath && deletions.holds(closingPath));

  return (<ScreenCatalogContext.Provider value={screenCatalog}><PickerFoldersContext.Provider value={pickerFolders}>
    <div ref={shell} role={assistantModal ? "dialog" : undefined} aria-modal={assistantModal || undefined}
      aria-label={assistantModal ? i18n.t("Assistant") : undefined} onKeyDown={keepAssistantFocus}
      {...tabDrag.handlers} data-tab-dragging={tabDrag.dragging || undefined}
      style={{ "--assistant-width": assistantSize ? `${assistantSize}px` : undefined, "--sidebar-width": sidebarSize ? `${sidebarSize}px` : undefined, "--document-panel-width": documentPanelSize ? `${documentPanelSize}px` : undefined, "--split-ratio": splitRatio, "--split-min-width": `${SPLIT_GROUP_MIN_WIDTH}px`, "--split-divider-width": `${SPLIT_DIVIDER_WIDTH}px` } as React.CSSProperties} data-desktop={Boolean(desktop) || undefined} data-detached={detached || undefined} className={`app-shell${fullscreen ? " app-shell--fullscreen" : ""}${!detached && assistantOpen ? " app-shell--assistant" : ""}${!detached && sidebarOverlay ? " app-shell--navigation-overlay" : ""}${sidebarOpen ? "" : " app-shell--collapsed"}${documentPanelShown ? "" : " app-shell--panel-closed"}${documentWidth === "wide" ? " app-shell--wide" : ""}${showSplit ? " app-shell--split" : ""}${splitLeftFocus ? " app-shell--split-left-focus" : ""}${splitLeftDockedPanel ? " app-shell--split-left-panel" : ""}`}>
      {!detached && <><ActivityBar hasUnsavedWork={() => unsavedTabs().length > 0} explorerOpen={sidebarOpen && sidebarView === "explorer"} explorerRef={sidebarToggle} onExplorer={() => toggleSidebarView("explorer")}
        assistant={assistantAvailable ? { open: sidebarOpen && sidebarView === "assistant", status: assistant.status, onToggle: () => toggleSidebarView("assistant"), ref: assistantToggle } : undefined}
        plugins={{ open: pluginsShown, ref: pluginToggle, onToggle: () => toggleSidebarView("plugins") }}
        pinnedItems={pinnedItems} items={activityItems} itemsDisabled={busy || Boolean(continuation)}
        theme={theme} onThemeChange={changeTheme}
        settingsActive={settingsOpen} settingsDisabled={settingsDisabled}
        notificationSlot={notificationSlot}
        onSettings={returnFocus => openSettings("appearance", returnFocus)} />
      <Sidebar view={sidebarView} pluginSlot={visitedPlugins && <Suspense fallback={null}>
        <PluginManager desktop={desktop} focus={focusDocument} detail={pluginDetail} sources={pluginSources}
          shown={pluginsShown} viewing={taskVisible("plugins")} request={pluginRequest}
          sourcesVisible={taskVisible("plugin-sources")} manage={() => openTask("plugin-sources")}
          select={(target, follow) => follow ? setPluginDestination(target) : openTask("plugins", target)}
          close={() => { setPluginDestination(undefined); navigate({ type: "close", id: "plugins" }); }}
          navigation={{ destination: pluginDestination, screens, open: screen => { if (screens.includes(screen)) openScreen(screen); } }} />
      </Suspense>}
        assistantRosterSlot={assistant.setRosterSlot} onCopyPath={path => void copyPath(path)}
        onAddToChat={assistantAvailable ? assistant.addToChat : undefined}
        pluginScreens={screens} onOpenPluginFile={openPluginFile}
        onRenameFile={(root, entry, name, client) => renameFile(root, entry, name, undefined, client)} onDeleteItem={deleteItem} deletions={deletions.pending()} onDuplicateFile={duplicateFile} fileActionsDisabled={busy || Boolean(continuation)}
        isFileDirty={path => {
          const tab = tabs.find(tab => tab.path === path);
          const screenClient = hostConnection.getScreenClient();
          return Boolean(tab && sessions.current.get(tab.id)?.editorRef.current?.hasUnsavedChanges()) ||
            viewTabs.some(tab => tab.client === screenClient && tab.fileTarget?.path === path && screenUnsavedRef.current.has(tab.id));
        }}
        onWidth={setSidebarSize}
        open={sidebarOpen}
        overlay={sidebarOverlay}
        onClose={dismissSidebar}
        documentPath={activeViewPath ?? openedPath}
        onOpenFolder={(returnFocus) => {
          dialogReturnFocus.current = returnFocus;
          openFolderDialog();
        }}
        recent={visibleRecent}
        onNewDocument={showStart ? undefined : newDocument}
        onOpenRecent={(folder) => void openFolder(folder).then((message) => { if (message) setError(message); })}
        onCreate={createExplorerItem}
        folders={folders.trees}
        focusFolder={folderFocus}
        onFolderFocused={() => setFolderFocus(null)}
        onToggleFolder={folders.toggle}
        onExpandForCreation={folders.expandForCreation}
        onToggleSection={folders.toggleSection}
        onDragFile={tabDrag.startFile}
        fileDrop={tabDrag.explorerPreview}
        onOpenFile={openDefaultFile}
        seriesClient={seriesClient}
        onOpenSeries={(path, root, mode) => void openSeries(path, root, seriesClient(path), undefined, undefined, mode)}
        onPreviewFile={(entry, root, returnFocus) => setFileOpenDialog({ kind: "preview", entry, root, returnFocus })}
        onOpenRight={path => { if (canSplit) { if (sidebarOverlay) closeSidebar(); void openFolderDocument(path, rightGroup).then(opened => { if (opened) setCommandFileFocus(path); }); } }}
        openRightDisabled={!canSplit || busy || Boolean(continuation)}
        onRevealFolder={desktop?.openFolderInExplorer ? async path => {
          try { await desktop.openFolderInExplorer(path); }
          catch { setError({ key: "Could not open the folder in File Explorer. Check that it still exists and is accessible." }); }
        } : undefined}
        onRevealFile={revealFile}
        onRefreshFolder={folders.refreshRoot}
        onCloseFolder={folders.close}
      />
      <div className="app-titlebar" ref={titlebar}>
        <div className="app-brand">
          <img data-brand-light="" src={appIcon} alt={productName(i18n.language)} /><img data-brand-dark="" src={darkIcon} alt={productName(i18n.language)} />
          {sidebarOpen && !sidebarOverlay ? <span aria-hidden="true">{productName(i18n.language)}</span> : null}
        </div>
        <div className="top-bar-container">
          <TopBar onOpenCommandCenter={() => openCommandCenter()} documentPath={activeViewTab?.web
            ? webTitle(activeViewTab.web.page, activeViewTab.web.initial) || i18n.t("New web tab") : activeViewPath ?? openedPath}
            fullscreen={fullscreen} fullscreenDisabled={!activeId || fileOperationPending}
            onFullscreen={() => { if (fullscreen) setTabFullscreen(false); else enterFullscreen(); }}
            onAssistant={assistantAvailable ? () => toggleAssistant() : undefined} assistantOpen={assistantOpen} assistantStatus={assistant.status}
            update={newVersion && { ...newVersion, disabled: newVersion.failed ? settingsDisabled : updatePending || newVersion.installing,
              onPress: button => newVersion.failed ? openSettings("updates", button, { highlightUpdate: true }) : void updateFromTitle() }}
            location={documentLocation(activeViewPath ?? openedPath, folders.rootOf(activeViewPath ?? openedPath) ?? (activeViewPath ? activeViewTab?.root : undefined))} />
        </div>
      </div></>}
      <div className="app-main" ref={main}>
        <div className="app-header" ref={header}>
          <div className="editor-group-headers">
          {navigation.groups.map((group, index) => {
            const owner = group.active ? sessions.current.get(group.active) : undefined;
            const fileTab = tabs.find(tab => tab.id === group.active);
            const pdfTab = viewTabs.find(tab => tab.id === group.active && tab.pdf);
            const htmlTab = viewTabs.find(tab => tab.id === group.active && tab.html);
            const seriesTab = viewTabs.find(tab => tab.id === group.active && tab.series);
            const path = owner?.openedPath ?? pdfTab?.pdf ?? seriesTab?.series?.path;
            const pluginActions = path && sameHostAddress(fileTab?.client ?? pdfTab?.client ?? seriesTab?.client, getHostClient()) ? viewFileActions(screens, path) : [];
            const groupBusy = Boolean(operation || fileOperationPending || owner?.busy || continuationPending);
            const deleting = Boolean(owner && deletions.holds(owner.openedPath));
            return <section key={group.id} data-editor-group={group.id} data-focused={group.id === navigation.focused}
              aria-label={i18n.t("Editor group {{number}}", { number: index + 1 })}
              onFocusCapture={() => { if (group.active) activateTab(group.active, false); }}
              onPointerDownCapture={() => { if (group.active) activateTab(group.active, false); }}>
          <DocumentTabs allTabs={allTabs} tabs={group.tabs.flatMap(id => allTabs.filter(tab => tab.id === id)).map(tab => ({ ...tab,
            dirty: screenUnsaved.has(tab.id) || Boolean(sessions.current.get(tab.id)?.documentDirty || sessions.current.get(tab.id)?.draftActive),
          }))} active={group.active} disabled={groupBusy || Boolean(continuation)} onActivate={activateTab} onClose={closeTab} onCloseMany={closeTabs}
            onDragTab={detached ? undefined : tabDrag.startTab}
            saveAsAction={saveAsAction}
            chatAction={id => {
              const path = assistantAvailable ? chatFile(id) : undefined;
              return path === undefined ? undefined : { id: "add-to-chat", group: "info", label: i18n.t("Add to chat"), icon: <FileText aria-hidden="true" />,
                run: () => assistant.addToChat(path, globalThis.document.getElementById(`tab-${id}`)) };
            }}
            windowAction={id => {
              const move = windowMove(id);
              return move && {
                returning: detached, disabled: move.blocked, disabledReason: move.reason && i18n.t(move.reason),
                run: () => detached ? returnToMain(id) : moveToWindow(id),
              };
            }}
            onOpenRight={detached ? undefined : id => moveTab(id, true)} onMove={detached ? undefined : id => moveTab(id)} openRightDisabled={!canSplit || groupBusy} moveDisabled={!split || groupBusy} actions={fileTab ?
            <DocumentActions
              documentPath={owner?.openedPath ?? ""}
              pluginActions={detached ? undefined : pluginActions} onOpenPluginFile={openPluginFile}
              wide={documentWidth === "wide"}
              onToggleWide={owner?.kind === "text" ? undefined : toggleDocumentWidth}
              compact={compactTabActions}
              status={operation || (deleting ? "deleting" : owner?.assetPending ? "adding-image" : owner?.busy ? owner.status : pendingOpens.some(open => open.group === group.id) ? "opening" : owner?.status ?? "ready")}
              unsaved={owner?.documentDirty || owner?.draftActive}
              draftNotice={owner?.draftNotice}
              textMode={owner?.kind === "text"}
              markdownText={owner?.kind === "text" && owner.markdown}
              view={owner?.view ?? "visual"}
              viewDisabled={!owner || groupBusy || deleting}
              onViewChange={(next) => { if (owner?.kind === "text" && next !== "source") owner.setView(next); if (owner?.kind === "native") { if (next === "source") void owner.showSource(); else owner.setView(next); } }}
              saveDisabled={!owner || groupBusy || deleting || owner.kind === "native" && owner.view === "read"}
              onSave={() => void owner?.save()}
              onCompare={owner?.kind === "native" ? trigger => compareBeforeSave(trigger ?? fileActionsToggle.current, owner, trigger ? "normalization" : "save") : undefined}
              compareDisabled={!(owner?.documentDirty || owner?.draftActive || (owner?.kind === "native" && owner.normalizationPending)) || groupBusy || deleting}
              normalizationPending={owner?.kind === "native" && owner.normalizationPending}
              normalizedLineCount={owner?.kind === "native" ? owner.normalizedLineCount : undefined}
              normalizationDetail={owner?.kind === "native" ? owner.normalizationDetail : undefined}
              onReload={() => void owner?.reload()}
              reloadDisabled={!owner || groupBusy || deleting}
              onRevealFile={revealFile}
              onCopyPath={() => void copyPath(owner?.openedPath)}
              fileActionsRef={group.id === navigation.focused ? fileActionsToggle : undefined}
              onOpenRight={detached ? undefined : () => { if (group.active) moveTab(group.active, true); }}
              onMove={detached ? undefined : () => { if (group.active) moveTab(group.active); }}
              onMoveToWindow={detached || !group.active ? undefined : () => moveToWindow(group.active!)}
              onReturnToMain={detached && group.active ? () => returnToMain(group.active!) : undefined}
              windowMoveDisabled={!canHandoff(owner)}
              openRightDisabled={!owner || !canSplit || groupBusy}
              moveDisabled={!owner || !split || groupBusy}
              outline={panelOpen && !assistantOpen}
              onToggleOutline={owner?.kind === "text" ? undefined : toggleOutline}
              outlineToggleRef={group.id === navigation.focused ? outlineToggle : undefined}
              onManageHighlights={!detached && owner?.kind === "native" ? openHighlightSettings : undefined}
              onFullscreen={detached ? undefined : () => enterFullscreen(group.active)}
            /> : group.active ? <div className="top-bar-actions">
              {pdfTab?.pdf ? <HighlightSetMenu path={pdfTab.pdf} compact={compactTabActions} onManage={openHighlightSettings} /> : null}
              <TabFileMenu documentPath={pdfTab?.pdf ?? seriesTab?.series?.path} pluginActions={pluginActions} onOpenPluginFile={openPluginFile} onFullscreen={() => enterFullscreen(group.active)}
                disabled={groupBusy || Boolean(continuation)} fileActionsRef={group.id === navigation.focused ? fileActionsToggle : undefined}>
                {htmlTab ? <>
                  <DropdownMenuItem onClick={() => htmlViewers.current.get(htmlTab.id)?.reload()}>
                    <RotateCw aria-hidden="true" />{i18n.t("Reload")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => htmlViewers.current.get(htmlTab.id)?.openInBrowser()}>
                    <Monitor aria-hidden="true" />{i18n.t("Open in browser")}
                  </DropdownMenuItem>
                </> : null}
              </TabFileMenu>
            </div> : null
          } />
          </section>;
          })}
          </div>
          <MessageArea
            warnings={[...(recoveryProblem ? [{ id: "recovery-storage", message: recoveryProblem }] : []),
              ...(sampleWarning ? [{ id: `sample-preparation:${start?.sampleProblem}`, message: sampleWarning }] : [])]}
            error={error} errorCause={errorCause}
            notice={notice} noticeCause={noticeCause}
            onNoticeExpired={() => setNotice("")}
          />
        </div>
        {tabDrag.preview ? <div aria-hidden="true" className="editor-tab-drop-indicator" data-drop-kind={tabDrag.preview.kind}
          style={{ left: tabDrag.preview.left, top: tabDrag.preview.top, width: tabDrag.preview.width, height: tabDrag.preview.height }} /> : null}
        <main className="document-stage" inert={fileMovePending} onMouseDown={(event) => {
          // The empty area below the document places the caret at its end.
          const id = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-document-tab]")?.dataset.documentTab : undefined;
          const owner = id ? sessions.current.get(id) : undefined;
          if (event.button === 0 && event.target instanceof HTMLElement && event.target.classList.contains("document-column") && (owner?.kind === "text" || owner?.view === "visual") &&
            owner.editorRef.current?.focusEnd(event.clientY)) event.preventDefault();
        }}>
          {showStart ? (
            <DocumentScroll data-active="true"><div className="document-column"><DocumentStart
              user={desktopUser} settingsDisabled={settingsDisabled}
              onUserSettings={returnFocus => openSettings("about", returnFocus)}
              recovery={<RecoveryList records={recoveryRecords.filter(record => !tabs.some(tab => tab.recoveryId === record.id))} unavailable={Boolean(recoveryProblem)} onReview={reviewRecovery} />}
              recent={visibleRecent}
              allowedRoots={start ? allowedRoots : []}
              onOpenDocument={(path, resumeAt) => void openFolderDocument(path, navigation.focused, undefined, undefined, resumeAt)}
              sample={samplePath}
              busy={busy}
              onNewDocument={newDocument}
              onOpenFolder={(returnFocus) => {
                dialogReturnFocus.current = returnFocus;
                openFolderDialog();
              }}
              onOpenRecent={(folder) => void openFolder(folder).then((message) => { if (message) setError(message); })}
              onOpenSample={openSample}
            /></div></DocumentScroll>
          ) : null}
          {showSplit ? <PanelResize label={i18n.t("Editor group width")} className="editor-group-resize"
            side="left" preview min={SPLIT_GROUP_MIN_WIDTH} max={maxLeftWidth} width={leftWidth}
            onWidth={width => { if (width !== leftWidth) setSplitRatio(width / splitWidth); }}
            onReset={() => setSplitRatio(0.5)} /> : null}
          {tabs.map(tab => {
            const groupIndex = navigation.groups.findIndex(group => group.tabs.includes(tab.id));
            const group = navigation.groups[groupIndex];
            return <DocumentTab client={tab.client} settingsDisabled={Boolean(operation || fileOperationPending || continuationPending)} key={tab.id} id={tab.id} file={tab.file} restored={tab.restored} recoveryId={tab.recoveryId}
              active={focusOnly ? activeId === tab.id : group?.active === tab.id} focused={tab.id === activeId} groupIndex={groupIndex} locked={deletions.holds(tab.path)} onFocus={focusDocument}
              report={reportSession} retainRecovery={retainRecovery} onAssetChange={onAssetChange} renameImage={renameImage} onReveal={revealDocument}
              onOpenFileLink={followFileLink} onOpenWebLink={web ? followWebLink : undefined}
              webLinkDisabled={!canSplit || Boolean(operation || fileOperationPending || continuationPending || sessions.current.get(tab.id)?.busy)}
              onCompare={compareExternal} />;
          })}
          {/* Keep a boundary outside removable work tabs; document sessions remain siblings. */}
          <ScreenBoundary closing={!viewTabs.some(tab => tab.id === activeId)} resetKey={activeId ?? undefined}>{viewTabs.map(tab => {
            const groupIndex = navigation.groups.findIndex(group => group.tabs.includes(tab.id));
            const group = navigation.groups[groupIndex];
            const visible = focusOnly ? activeId === tab.id : group?.active === tab.id;
            return <div key={tab.id} className="shell-tab" role="tabpanel" tabIndex={-1} id={`panel-${tab.id}`} aria-labelledby={`tab-${tab.id}`}
              hidden={!visible} inert={!visible || Boolean(tab.fileTarget && deletions.holds(tab.fileTarget.path))} data-document-tab={tab.id} data-active={activeId === tab.id ? "true" : "false"}
              data-group-index={groupIndex}
              onFocusCapture={event => focusViewTab(tab.id, event)} onPointerDownCapture={() => focusDocument(tab.id)}>
              {tab.web && web ? <WebViewer lists={webLists} web={web} id={tab.id} tab={tab.web} visible={visible} active={activeId === tab.id}
                onFocus={() => focusDocument(tab.id)} onChange={page => {
                  if (page.url !== (tab.web!.page?.url ?? tab.web!.initial)) rememberTabs();
                  setViewTabs(previous => previous.map(current =>
                    current.id === tab.id && current.web ? { ...current, web: { ...current.web, page } } : current));
                }} />
                : tab.series ? <Suspense fallback={null}><SeriesViewer key={tab.series.generation} changeDefinition={() => void openSeries(tab.series!.path, tab.root, tab.client, undefined, undefined, "change")} client={tab.client} {...tab.series} /></Suspense> : tab.html ? <HtmlViewer client={tab.client} root={tab.root} path={tab.html} label={tab.label ?? ""}
                ref={viewer => { if (viewer) htmlViewers.current.set(tab.id, viewer); else htmlViewers.current.delete(tab.id); }} /> : tab.pdf ? <Suspense fallback={null}><PdfViewer client={tab.client} root={tab.root} path={tab.pdf} active={visible}
                words={activeHighlightSet(tab.pdf, highlightState)?.set.words} /></Suspense> : tab.screen ?
                <ViewWorkspace windowScreens={screenCatalog?.client === tab.client ? screenCatalog : undefined} check={checking?.tab === tab.id && checking.client === tab.client ? checking.check : undefined}
                  onReveal={revealDocument} visible={visible} client={tab.client} roots={screenRoots} key={`${tab.id}:local`} id={tab.id} root={tab.root} owner={tab.screen.plugin} screen={tab.screen} fileOpen={tab.fileOpen} notificationOpen={tab.notificationOpen}
                  onInitialDisplay={finishOpeningScreen}
                  currentFileRevision={tab.currentFileRevision}
                  tabTitle={tab.fileTarget && screenTabTitle(tab)}
                  newFileDirectory={detachedScreenFolders ? detachedScreenFolders.directory : screenNewDirectory}
                  onOpenDocument={(path, signal) => detachedToken
                    ? mainWindow()?.litzioMainWindow?.openDocument(detachedToken, window, hostConnection.screenScope(tab.client), path, signal)
                      ?? Promise.resolve({ status: "refused", path, message: i18n.t("Unavailable") })
                    : openViewDocument(path, tab.client, signal, "screen")}
                  onOpenAccountConnections={detached ? undefined : options => {
                    if (tab.client === hostConnection.getScreenClient())
                      openSettings("connections", globalThis.document.activeElement as HTMLElement, { account: { connect: options?.connect === true } });
                  }}
                  onOpenScreen={(id, options) => openSiblingScreen(tab, id, options)}
                  onUnsaved={(unsaved, lifetime, options) => reportScreenUnsaved(tab.id, unsaved, lifetime, options)}
                  onCurrentFile={path => setViewTabs(previous => previous.map(current =>
                    current.id === tab.id && current.client === tab.client
                      ? withScreenCurrentFile(current, path === null ? undefined : openTabSpelling(path, [current.currentFile, current.fileTarget?.path])) : current))} /> : null}

            </div>;
          })}
          </ScreenBoundary>
          {assistant.tabs.open.map(tab => {
            const props = assistant.tabProps(tab);
            return <AssistantConversationTab key={tab.id} {...props} {...assistantActions} active={activeId === tab.id}
              onFocus={() => { focusDocument(tab.id); props.onFocus(); }}
              onUnavailable={(id, message) => { assistant.tabs.close(id); navigate({ type: "close", id }); setError(message); }} />;
          })}
          {openTasks.map(({ id, group }) => id === "changes" ? changes && openWeb &&
            <DocumentScroll key={id} role="tabpanel" tabIndex={-1} id={`panel-${id}`} aria-labelledby={`tab-${id}`}
              hidden={!taskVisible(id)} inert={!taskVisible(id)} data-document-tab={id} data-active={activeId === id}
              data-group-index={navigation.groups.indexOf(group)} onFocusCapture={() => focusDocument(id)} onPointerDownCapture={() => focusDocument(id)}>
              <ChangesTab changes={changes} openWeb={openWeb} disabled={busy || !!continuation} />
            </DocumentScroll> : <div key={id} className="shell-tab" role="tabpanel" tabIndex={-1} id={`panel-${id}`} aria-labelledby={`tab-${id}`}
            hidden={!taskVisible(id)} inert={!taskVisible(id)}
            data-document-tab={id} data-active={activeId === id ? "true" : "false"} data-group-index={navigation.groups.indexOf(group)}
            onFocusCapture={() => focusDocument(id)} onPointerDownCapture={() => focusDocument(id)}>
            <Suspense fallback={null}>{id !== "workflows" ? <div className="plugin-task" ref={id === "plugins" ? setPluginDetail : setPluginSources} /> : <WorkflowScreen client={workflowClient} data={workflowData}
              active={workflowsVisible}
              openOutput={path => {
                const existing = openedTab(tabs, path) ?? viewTabs.find(tab => tab.pdf === path || tab.html === path);
                const owner = existing && navigation.groups.find(group => group.tabs.includes(existing.id));
                const target = owner?.id ?? (canSplit && !fullscreen
                  ? navigation.groups.find(other => other.id !== group.id)?.id ?? rightGroup
                  : group.id);
                void openFolderDocument(path, target, undefined, workflowClient).catch(cause => setError(messageOf(cause)));
              }}
                openConversation={assistantAvailable ? (id, control) =>
                  assistant.openConversation(assistant.list.entries?.find(entry => entry.id === id) ?? { id }, control) : undefined}
              openAssistant={assistantAvailable ? control => { assistantReturn.current = control; chooseAssistantOpen(true); } : undefined} />}</Suspense>
          </div>)}
        </main>
      </div>

        <DocumentPanel
          visible={documentPanelShown && !assistantOpen}
          onWidth={setDocumentPanelSize}
          overlay={panelOverlay}
          outline={shownOutline.current}
          onSelectItem={item => nativeSession?.revealItem(item)}
          onClose={() => {
            choosePanelOpen(false);
            // Escape dismisses the overlay; its toggle keeps the focus.
            outlineToggle.current?.focus();
          }}
        />
      <SettingsDialog open={settingsOpen} onClose={() => {
          setSettingsOpen(false);
          // An install or sign-in finished in Assistant settings: each Assistant view checks its own provider again.
          if (settingsCategory === "assistant") assistant.recheckProviders();
        }}
        finalFocus={() => shellReturnFocus(settingsReturnFocus.current)}
        onAssistantSaved={assistant.settingsSaved} assistantProviderRevision={settingsOpen ? assistant.providerRevision : undefined} assistantProvider={assistantSettingsProvider}
        theme={theme} themeProblem={themeProblem} onThemeChange={changeTheme}
        accountTarget={accountTarget} onAccountConnected={() => setSettingsOpen(false)}
        onOpenAccountPlugin={id => {
          const screen = mainScreens.find(item => item.plugin === id);
          if (screen && openScreen(screen)) setSettingsOpen(false);
        }}
        category={settingsCategory}
        highlightUpdate={highlightUpdate}
        onCategoryChange={category => { setAccountTarget(undefined); setSettingsCategory(category); setHighlightUpdate(false); setAssistantSettingsProvider(undefined); viewSettingsCategory(category); }}
        recoveryCount={recoveryRecords.length}
        recoveryProblem={recoveryProblem}
        onClearRecovery={() => deleteRecovery()}
        desktop={desktop}
        info={desktopInfo}
        changesDisabled={busy || !!continuation}
        onShowChanges={changes && openWeb ? () => { setSettingsOpen(false); openTask("changes"); } : undefined}
        user={desktopUser}
        onInfo={info => desktopRuntime?.setInfo(info)}
        onInstall={installUpdate}
        updateReview={settingsOpen && updateDialog}
      />
      {settingsOpen ? null : updateDialog}
      {seriesDialog}
      {fileOpenDialog ? <FileOpenDialogs dialog={fileOpenDialog} screens={screens} disabled={busy || Boolean(continuation)}
        onOpenPluginFile={openChosenFile} onBrowseOfficialPlugins={detached ? undefined : () => {
          if (operationRef.current || settingsDisabled) return;
          showPlugins(true);
          setFileOpenDialog(undefined);
        }} onClose={() => setFileOpenDialog(undefined)} /> : null}
      {undoConfirmation ? <DangerConfirmation title={i18n.t("Undo change?")} description={i18n.t("Restore “{{name}}” and discard unsaved changes and recovery records?", { name: undoConfirmation.name })}
        action={i18n.t("Restore and discard changes")} pending={false} error="" returnFocus={undoFocus}
        onConfirm={() => undoConfirmation.resolve(true)} onClose={() => undoConfirmation.resolve(false)} /> : null}
      {assistantAvailable ? <AssistantPanel key="local" {...assistant.panel} {...assistantActions} overlay={assistantOverlay} width={assistantSize}
        onWidth={value => { setAssistantSize(value); rememberAssistantWidth(value); }} onClose={closeAssistant} /> : null}
      <NotificationSource items={pendingOpens.map(({ group, path }) => ({ id: `open-${group}`, severity: "info" as const, message: `${i18n.t("Opening…")} ${path}`, render: () => <><p>{i18n.t("Opening…")} {path}</p><Button variant="ghost" size="sm" onClick={() => opens.cancel(group)}>{i18n.t("Cancel")}</Button></> }))} />
      <NotificationSource items={deletions.failures().map(({ id, name, message }) => ({ id: `delete-${id}`, testId: "delete-error",
        severity: "error" as const, context: name, message, dismissLabel: i18n.t("Dismiss error") }))} />
      <NotificationSource items={recoveryRecords.filter(record => retainedRecoveryIds.includes(record.id)).map(record => ({
        id: `retained-recovery:${record.id}`, severity: "warning", context: splitDocumentPath(record.path).name,
        message: i18n.t("A recovery copy of your edits from before Reload is available."),
        actionLabel: i18n.t("Review recovery"), reveal: () => reviewRecovery(record),
      }))} />
      <NotificationSource items={updateProblem ? [{ id: `desktop-update:${updateProblem}`, severity: "error", message: updateProblem }] : []} />
      {!detached && <PluginUpdateNotice updates={pluginUpdates} viewing={pluginsShown || taskVisible("plugins")}
        onOpen={id => id ? openTask("plugins", { id, name: pluginUpdates.find(item => item.id === id)?.name ?? id }) : showPlugins()} />}
      <PluginNotificationSource initial={initialNotifications} items={detached ? [] : pluginNotifications} screens={screens} onOpen={(screen, id) => {
        if (screenCatalog?.client && hostConnection.getScreenClient() === screenCatalog.client &&
            hostConnection.get().state === "connected") {
          openScreen(screen, { notificationOpen: { request: ++nextScreenOpen.current, id } });
        }
      }} />
      {assistant.notifications.map(({ conversationId, item }) => <NotificationSource key={conversationId} items={[item]} />)}
      <WorkflowNotifications runs={detached ? undefined : workflowData.runs} problem={workflowData.problem}
        saveNotice={workflowData.saveNotice} open={() => openTask("workflows")} />
      <NotificationSource items={themeProblem && !settingsOpen ? [{ id: "theme-storage", severity: "error", message: i18n.t("Theme could not be saved. This choice applies until you close this page.") }] : []} />
      <DocumentCharacterCountDialog ref={characterCountDialog} />
      <CommandCenter fullscreen={fullscreen} mode={commandMode} items={commandItems}
        library={webLists.library} openWeb={openWeb} webDisabled={busy || Boolean(continuation)}
        returnFocus={commandReturnFocus} onClose={() => setCommandMode(null)} />
      <KeyboardShortcutsDialog open={shortcutsOpen} assistantAvailable={assistantAvailable}
        returnFocus={shortcutsReturnFocus} onClose={() => setShortcutsOpen(false)} />
      {saveComparison ? <Suspense fallback={null}><SaveCompare comparison={saveComparison}
        returnFocus={saveComparisonReturnFocus} onClose={() => setSaveComparison(null)} /></Suspense> : null}
      <RecoveryPrompt key={recoveryReview?.record.id ?? "closed"} record={recoveryReview?.record ?? null} reason={recoveryReview?.reason ?? ""}
        onRestore={async () => {
          if (!recoveryReview) return;
          const path = recoveryReview.record.path;
          if (deletions.blocks(path)) throw new Error(i18n.t("Wait for the current file operation to finish."));
          // The detached window's own lock is visible to the cross-window lookup.
          const ownsDetachedDocument = detached && openedTab(latestTabs.current, path);
          if (!ownsDetachedDocument && await focusDetachedDocument(getHostClient(), path)) setRecoveryReview(null);
          else await restoreRecovery(recoveryReview.record, id => {
            if (resume && session?.openedPath === path) {
              setCommandFileFocus(current => typeof current !== "string" && current?.id === resume.id ? { id, section: current.section } : current);
            }
          });
        }} onDelete={async () => { if (recoveryReview) await deleteRecovery(recoveryReview.record); }}
        onClose={() => setRecoveryReview(null)} />
      <FolderDialog
        open={folderDialog}
        client={getHostClient()}
        initialPath={folders.rootOf(openedPath) ?? folders.roots.at(-1) ?? splitDocumentPath(openedPath).directory}
        onOpen={openFolder}
        onClosed={() => {
          if (pendingFolderFocus.current) setFolderFocus(pendingFolderFocus.current);
        }}
        returnFocus={dialogReturnFocus}
        preserveOutsideFocus
        finalFocus={() => pendingFolderFocus.current ? false : shellReturnFocus(dialogReturnFocus.current)}
        onClose={() => setFolderDialog(false)}
      />
      <HostClientContext.Provider value={imageClient}><FolderDialog
        open={imageChoice !== null}
        client={imageClient}
        choose="image"
        initialPath={imageChoice ? splitDocumentPath(imageChoice.documentPath).directory : ""}
        onOpen={selectImage}
        returnFocus={imageReturnFocus}
        preserveOutsideFocus
        onClose={closeImageChoice}
      /></HostClientContext.Provider>
      <NewDialog open={!!saveAsForm} busy={busy}
        newFile={{ extension: saveAsForm?.extension ?? "", defaultName: saveAsForm?.name, title: i18n.t("Save as…"), submitLabel: i18n.t("Save") }}
        directory={saveAsForm?.directory ?? ""}
        fixedDirectory={saveAsForm?.sameFolderOnly ? { label: documentLocation(saveAsForm.path, saveAsForm.root).join("/") } : undefined}
        folders={saveAsClient && { client: saveAsClient }}
        onCreate={(directory, name) => saveAsForm ? submitSaveAs(saveAsForm, directory, name) : Promise.resolve(i18n.t("Unavailable"))}
        createdFocusTarget={() => savedTabElement(saveAsFocus.current)}
        finalFocus={() => shellReturnFocus(saveAsReturn.current)}
        onClosed={() => {
          // The dialog restores focus during teardown. Open the copy afterward
          // so the tab's commit owns the keyboard focus handoff.
          const copy = pendingScreenCopy.current;
          pendingScreenCopy.current = null;
          if (copy && (copy.client !== hostConnection.getScreenClient() || !openPluginFile(copy.file, copy.path, undefined, true))) {
            setError(i18n.t("Saved {{name}}. Could not open it: {{reason}}", { name: splitDocumentPath(copy.path).name, reason: i18n.t("Unavailable") }));
          }
        }}
        onClose={() => { if (!operationRef.current) setSaveAsForm(undefined); }} />
      <NewDialog
        open={newDialog}
        directory={newDirectory}
        folders={{ client: getHostClient() }}
        busy={busy}
        onCreate={(directory, name) => createFile(childPath(directory, name))}
        createdFocusTarget={() => editorRef.current?.getFocusTarget() ?? null}
        finalFocus={() => shellReturnFocus(newFileButton.current)}
        returnFocus={newFileButton}
        onClose={() => { if (!switching) setNewDialog(false); }}
      />
      {imageRenameReview && <ImageRenameReview review={imageRenameReview} />}
      <Dialog open={figureRenamePending && !imageRenameReview}>
        <DialogContent showCloseButton={false} finalFocus={false}>
          <DialogTitle>{i18n.t("Rename file")}</DialogTitle>
          <DialogDescription>{i18n.t("Wait for the current file operation to finish.")}</DialogDescription>
        </DialogContent>
      </Dialog>
      <UnsavedChangesDialog
        open={continuation !== null}
        anchorId={continuation?.batch ? undefined : continuation?.id}
        remaining={remainingCloseRequests.current.length}
        pending={continuationPending}
        tabName={continuation?.kind === "screen" ? continuation.title : splitDocumentPath(documentClose?.openedPath ?? "").name}
        hasDrafts={documentClose?.draftActive ?? false}
        readOnly={documentClose?.kind === "native" && documentClose.view === "read"}
        finalFocus={() => continuationReturnFocus.current?.isConnected ? continuationReturnFocus.current
          : (activeId ? globalThis.document.getElementById(`tab-${activeId}`) : globalThis.document.querySelector<HTMLElement>('.document-start-actions button')) ?? true}
        onSave={closingDeleted || continuation?.kind === "screen" && !screenUnsaved.get(continuation.id)?.save && !continuationPending
          ? undefined : () => void continueSession(true)}
        onDiscard={() => void continueSession(false)}
        onCancel={() => { if (!continuationRunning.current) advanceCloseRequest(); }}
      />
      <OpenRefusalDialog openRefusal={openRefusal} setOpenRefusal={setOpenRefusal} openRefusalReturnFocus={openRefusalReturnFocus} document={document} />
      <ReloadChangesDialog reloadDialog={reloadDialog} switching={switching} setReloadDialog={setReloadDialog} fileActionsToggle={fileActionsToggle} reloadFromDisk={reloadFromDisk} />
    </div>
    <ShellNotificationCenter ref={notifications} settingsOpen={settingsOpen} visiblePlugins={visiblePlugins}
      pluginIcon={plugin => {
        const screen = mainScreens.find(screen => screen.plugin === plugin);
        return screen && <PluginScreenIcon client={getHostClient()} screen={screen} />;
      }}
      fullscreen={fullscreen || detached} onKeyDown={fullscreen || detached ? undefined : moveActivityFocus} documentPanelWidth={documentPanelSize} panelWidth={!detached && assistantOpen
      ? (assistantSize ? `${assistantSize}px` : "var(--layout-assistant-width)")
      : !fullscreen && documentPanelShown && !splitLeftFocus ? "var(--document-panel-effective-width)" : "0px"} />
  </PickerFoldersContext.Provider></ScreenCatalogContext.Provider>);
}

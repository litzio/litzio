import { webUrl, withoutCredentials } from "../shared/web-tab.ts";
import { brand } from "../../../brand.ts";
import { EXPLORER_SORTS, type ExplorerSort } from "./shell/explorer-sort.ts";
/**
 * User display and navigation preferences. They belong to this browser, never to a document: nothing here is
 * written to Markdown. Their visual values live in `styles/tokens.css`.
 */
export type DocumentWidth = "standard" | "wide";

export const PAGE_BACKGROUNDS = ["paper", "flat"] as const;
export type PageBackground = typeof PAGE_BACKGROUNDS[number];
export const PAGE_BACKGROUND_KEY = `${brand.storagePrefix}.pageBackground`;

export function readPageBackground(): PageBackground {
  try {
    return globalThis.localStorage?.getItem(PAGE_BACKGROUND_KEY) === "flat" ? "flat" : "paper";
  } catch { return "paper"; }
}

export function writePageBackground(page: PageBackground): boolean {
  try {
    if (!globalThis.localStorage) return false;
    globalThis.localStorage.setItem(PAGE_BACKGROUND_KEY, page);
    return true;
  } catch { return false; }
}

export const THEME_LABELS = { light: "Light", dark: "Dark" } as const;
export const THEMES = ["light", "dark"] as const;
export type ThemePreference = typeof THEMES[number];
export const THEME_KEY = `${brand.storagePrefix}.theme`;

export function readTheme(): ThemePreference {
  try {
    const saved = globalThis.localStorage?.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") return saved;
    const initial = saved == null && globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    writeTheme(initial);
    return initial;
  } catch { return globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"; }
}

export function writeTheme(theme: ThemePreference): boolean {
  try {
    if (!globalThis.localStorage) return false;
    globalThis.localStorage.setItem(THEME_KEY, theme);
    return true;
  } catch { return false; }
}

export const ACCENT_COLORS = ["indigo", "blue", "violet", "plum", "teal", "green", "graphite"] as const;
type AccentColor = typeof ACCENT_COLORS[number];
export const ACCENT_COLOR_KEY = `${brand.storagePrefix}.accentColor`;

export function readAccentColor(): AccentColor {
  try {
    const saved = globalThis.localStorage?.getItem(ACCENT_COLOR_KEY);
    return ACCENT_COLORS.find(color => color === saved) ?? "indigo";
  } catch { return "indigo"; }
}

/** The live choice still applies when preference persistence is unavailable. */
export function writeAccentColor(color: AccentColor): boolean {
  try {
    if (!globalThis.localStorage) return false;
    globalThis.localStorage.setItem(ACCENT_COLOR_KEY, color);
    return true;
  } catch { return false; }
}

export const ACTIVITY_ORDER_KEY = `${brand.storagePrefix}.activityOrder`;

export function readActivityOrder(): string[] {
  try {
    const ids: unknown = JSON.parse(globalThis.localStorage?.getItem(ACTIVITY_ORDER_KEY) ?? "[]");
    return Array.isArray(ids) && ids.every(id => typeof id === "string" && id.trim()) && new Set(ids).size === ids.length ? ids : [];
  } catch { return []; }
}

export function writeActivityOrder(ids: string[]) {
  try { globalThis.localStorage?.setItem(ACTIVITY_ORDER_KEY, JSON.stringify(ids)); }
  catch { /* The current window keeps its order even if storage is disabled. */ }
}

/** Names under the Activity bar icons; hidden leaves icons whose names stay in tooltips and accessible names. */
export const ACTIVITY_LABELS = ["shown", "hidden"] as const;
export type ActivityLabels = typeof ACTIVITY_LABELS[number];
export const ACTIVITY_LABELS_KEY = `${brand.storagePrefix}.activityLabels`;

export function readActivityLabels(): ActivityLabels {
  try { return globalThis.localStorage?.getItem(ACTIVITY_LABELS_KEY) === "hidden" ? "hidden" : "shown"; }
  catch { return "shown"; }
}

/** The live choice still applies when preference persistence is unavailable. */
export function writeActivityLabels(labels: ActivityLabels): boolean {
  try {
    if (!globalThis.localStorage) return false;
    globalThis.localStorage.setItem(ACTIVITY_LABELS_KEY, labels);
    return true;
  } catch { return false; }
}

/** What the user button shows for a signed-in user; "person" also keeps the name off the start screen. */
export const USER_MARKS = ["name", "surname", "person"] as const;
export type UserMark = typeof USER_MARKS[number];
export const USER_MARK_KEY = `${brand.storagePrefix}.userMark`;

export function readUserMark(): UserMark {
  try {
    const saved = globalThis.localStorage?.getItem(USER_MARK_KEY);
    return USER_MARKS.find(mark => mark === saved) ?? "name";
  } catch { return "name"; }
}

/** The live choice still applies when preference persistence is unavailable. */
export function writeUserMark(mark: UserMark): boolean {
  try {
    if (!globalThis.localStorage) return false;
    globalThis.localStorage.setItem(USER_MARK_KEY, mark);
    return true;
  } catch { return false; }
}

export type UiLanguage = "ko" | "en";
export const UI_LANGUAGE_KEY = `${brand.storagePrefix}.uiLanguage`;

export function readUiLanguage(): UiLanguage {
  try {
    const saved = globalThis.localStorage?.getItem(UI_LANGUAGE_KEY);
    if (saved === "ko" || saved === "en") return saved;
  } catch { /* A disabled preference store does not prevent opening the Editor. */ }
  const preferred = globalThis.navigator?.languages?.[0] || globalThis.navigator?.language || "en";
  return /^ko(?:-|$)/i.test(preferred) ? "ko" : "en";
}

/** The live choice still applies when preference persistence is unavailable. */
export function writeUiLanguage(language: UiLanguage): boolean {
  try {
    if (!globalThis.localStorage) return false;
    globalThis.localStorage.setItem(UI_LANGUAGE_KEY, language);
    return true;
  } catch { return false; }
}

export const DOCUMENT_WIDTH_KEY = `${brand.storagePrefix}.documentWidth`;

export function readDocumentWidth(): DocumentWidth {
  try {
    return globalThis.localStorage?.getItem(DOCUMENT_WIDTH_KEY) === "wide" ? "wide" : "standard";
  } catch {
    return "standard";
  }
}

/** Remembers the preference when storage is available; the current page applies it either way. */
export function writeDocumentWidth(width: DocumentWidth): boolean {
  try {
    if (!globalThis.localStorage) return false;
    globalThis.localStorage.setItem(DOCUMENT_WIDTH_KEY, width);
    return true;
  } catch {
    // Storage can be disabled; the preference then lasts for this page only.
    return false;
  }
}

const RECENT_COMMANDS_KEY = `${brand.storagePrefix}.recentCommands.v1`;
const commandId = (id: unknown): id is string => typeof id === "string" && /^[\w.-]+(?::[\w.-]+)*$/.test(id);
let commandStorageFailed = false;

export function recentCommands(): string[] {
  if (commandStorageFailed) return [];
  try {
    const ids: unknown = JSON.parse(globalThis.localStorage?.getItem(RECENT_COMMANDS_KEY) ?? "[]");
    return Array.isArray(ids) ? [...new Set(ids.filter(commandId))].slice(0, 5) : [];
  } catch { return []; }
}

export function rememberCommand(id: string): void {
  if (!commandId(id)) return;
  try {
    const ids = [id, ...recentCommands().filter(previous => previous !== id)].slice(0, 5);
    globalThis.localStorage?.setItem(RECENT_COMMANDS_KEY, JSON.stringify(ids));
    commandStorageFailed = false;
  } catch { commandStorageFailed = true; }
}

const RECENT_FOLDERS_KEY = `${brand.storagePrefix}.recentFolders.v2`;
const RECENT_FOLDER_LIMIT = 5;

/** Display filtering only; the Host still authorizes each filesystem request. */
export function visibleRecentFolders(recent: string[], roots?: readonly string[]): string[] {
  if (!roots) return recent;
  return recent.filter(folder => !folder.split(/[\\/]/).some(part => part === "." || part === "..") && roots.some(root => folder === root ||
    folder.startsWith(root.endsWith("/") || root.endsWith("\\") ? root : root + (root.includes("\\") ? "\\" : "/"))));
}

/** Folders opened in this browser, newest first. */
export function readRecentFolders(): string[] {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(RECENT_FOLDERS_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, RECENT_FOLDER_LIMIT) : [];
  } catch {
    return [];
  }
}

const OPEN_FOLDERS_KEY = `${brand.storagePrefix}.openFolders.v2`;
const EXPLORER_SORT_KEY = `${brand.storagePrefix}.explorerSort`;

export function readExplorerSort(): ExplorerSort {
  try {
    const saved = globalThis.localStorage?.getItem(EXPLORER_SORT_KEY);
    return EXPLORER_SORTS.find(sort => sort === saved) ?? "name";
  } catch { return "name"; }
}

export function writeExplorerSort(sort: ExplorerSort): void {
  try { globalThis.localStorage?.setItem(EXPLORER_SORT_KEY, sort); }
  catch { /* The live choice still applies. */ }
}

/**
 * The sidebar's opened folders, in order, for this browser origin. The versioned key ignores older Host-scoped memory;
 * each is listed again through the Host on start, which still authorizes it.
 */
export function readOpenFolders(): string[] {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(OPEN_FOLDERS_KEY) ?? "[]");
    return Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && item.length > 0))] : [];
  } catch {
    return [];
  }
}

export function writeOpenFolders(folders: readonly string[]): void {
  try {
    globalThis.localStorage?.setItem(OPEN_FOLDERS_KEY, JSON.stringify(folders));
  } catch {
    // Storage can be disabled; the folders then stay open for this page only.
  }
}

const COLLAPSED_FOLDER_SECTIONS_KEY = `${brand.storagePrefix}.collapsedFolderSections.v2`;

/** Collapsed opened roots only, in the same browser/origin boundary as openFolders. */
export function readCollapsedFolderSections(): string[] {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(COLLAPSED_FOLDER_SECTIONS_KEY) ?? "[]");
    return Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && item.length > 0))] : [];
  } catch { return []; }
}

export function writeCollapsedFolderSections(roots: readonly string[]): void {
  try { globalThis.localStorage?.setItem(COLLAPSED_FOLDER_SECTIONS_KEY, JSON.stringify(roots)); }
  catch { /* Disabled storage leaves section visibility usable for this page. */ }
}

const OPEN_TABS_KEY = `${brand.storagePrefix}.openTabs.v2`;
type WebPosition = { after: number; url: string; active?: true };
type OpenTabsPreference = { paths: string[]; activePath: string | null; web?: WebPosition[] };

function webPositions(paths: string[], web?: WebPosition[]) {
  if (!Array.isArray(web)) return;
  const positions: WebPosition[] = [];
  for (const item of web) {
    const url = typeof item?.url === "string" && webUrl(withoutCredentials(item.url));
    if (!url || !Number.isInteger(item.after) || item.after < 0 || item.after > paths.length) continue;
    positions.push({ after: item.after, url: url.href, ...(item.active === true && { active: true }) });
  }
  return positions.length ? positions : undefined;
}

/** null means no usable preference; an empty list deliberately starts without a document. */
export function readOpenTabs(): OpenTabsPreference | null {
  try {
    const value = JSON.parse(globalThis.localStorage?.getItem(OPEN_TABS_KEY) ?? "null") as OpenTabsPreference | null;
    if (!value || !Array.isArray(value.paths)) return null;
    const paths = [...new Set(value.paths.filter((item): item is string => typeof item === "string" && item.length > 0))];
    const web = webPositions(paths, value.web);
    return { paths, ...(web && { web }), activePath: typeof value.activePath === "string" && paths.includes(value.activePath) ? value.activePath : null };
  } catch { return null; }
}

/** Navigation only: never content, editor snapshots, or Host authorization. */
export function writeOpenTabs(tabs: OpenTabsPreference): void {
  try { globalThis.localStorage?.setItem(OPEN_TABS_KEY, JSON.stringify({ ...tabs, web: webPositions(tabs.paths, tabs.web) })); }
  catch { /* Disabled storage leaves the current page's tabs usable. */ }
}

const DETACHED_SCREENS_KEY = `${brand.storagePrefix}.detachedScreenTargets`;

type ScreenTarget = import("./views/view-page.ts").ScreenTarget;

function isScreenTarget(value: unknown): value is ScreenTarget {
  if (!value || typeof value !== "object" || !("plugin" in value) || typeof value.plugin !== "string" ||
      !("screenId" in value) || typeof value.screenId !== "string") return false;
  if (!("file" in value) || value.file === undefined) return true;
  const file = value.file;
  return !!file && typeof file === "object" && "path" in file && typeof file.path === "string" &&
    "actionId" in file && typeof file.actionId === "string";
}

export function readDetachedScreens(): ScreenTarget[] {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(DETACHED_SCREENS_KEY) ?? "null");
    return Array.isArray(value) ? value.filter(isScreenTarget) : [];
  } catch { return []; }
}

export function writeDetachedScreens(targets: Iterable<ScreenTarget>): void {
  try { globalThis.localStorage?.setItem(DETACHED_SCREENS_KEY, JSON.stringify([...targets])); }
  catch { /* Disabled storage leaves the current page's tabs usable. */ }
}

/** Puts a folder first in the recent list; returns the new list. */
export function rememberRecentFolder(folder: string, previous: string[] | undefined = undefined): string[] {
  previous ??= readRecentFolders();
  const recent = [folder, ...previous.filter(item => item !== folder)].slice(0, RECENT_FOLDER_LIMIT);
  try {
    globalThis.localStorage?.setItem(RECENT_FOLDERS_KEY, JSON.stringify(recent));
  } catch {
    // Storage can be disabled; the list then lasts for this page only.
  }
  return recent;
}

// Path-scoped presentation only. No Markdown, Host writes or editor transactions.
export const TABLE_WRAP_DEFAULT_KEY = `${brand.storagePrefix}.tableWrapDefault`;
export const TABLE_WRAP_DOCUMENTS_KEY = `${brand.storagePrefix}.tableWrapDocuments.v2`;
export function readTableWrapDefault(): boolean {
  try { return globalThis.localStorage?.getItem(TABLE_WRAP_DEFAULT_KEY) !== "false"; }
  catch { return true; }
}
function storedTableWrapDocuments(): Record<string, boolean> {
  const value: unknown = JSON.parse(globalThis.localStorage?.getItem(TABLE_WRAP_DOCUMENTS_KEY) ?? "{}");
  return value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).filter(([, v]) => typeof v === "boolean")) : {};
}
export function readTableWrapDocuments(): Record<string, boolean> {
  try { return storedTableWrapDocuments(); }
  catch { return {}; }
}
export type TableWrapChange = (documents: Record<string, boolean>, defaultValue: boolean) => void;
export function writeTableWrapPreferences(change: TableWrapChange, newDefault?: boolean): boolean {
  try {
    if (!globalThis.localStorage) return false;
    // Never use the startup fallback as the basis for a write if reading fails.
    const documents = storedTableWrapDocuments();
    change(documents, newDefault ?? (globalThis.localStorage.getItem(TABLE_WRAP_DEFAULT_KEY) !== "false"));
    if (newDefault !== undefined) globalThis.localStorage.setItem(TABLE_WRAP_DEFAULT_KEY, String(newDefault));
    globalThis.localStorage.setItem(TABLE_WRAP_DOCUMENTS_KEY, JSON.stringify(documents));
    return true;
  } catch { return false; }
}

// Read the old profile's set definitions only when the user chooses to import them.
const HIGHLIGHT_SETS_KEY = `${brand.storagePrefix}.highlightSets.v1`;
export function readHighlightSets(): unknown {
  try { return JSON.parse(globalThis.localStorage?.getItem(HIGHLIGHT_SETS_KEY) ?? "null"); }
  catch { return null; }
}
export function deviceHighlightSetsImported(target: string): boolean {
  try { return globalThis.localStorage?.getItem(`${HIGHLIGHT_SETS_KEY}.imported:${target}`) === "yes"; }
  catch { return false; }
}
export function rememberDeviceHighlightImport(target: string): void {
  try {
    globalThis.localStorage?.setItem(`${HIGHLIGHT_SETS_KEY}.imported:${target}`, "yes");
  } catch { /* The current window still remembers its confirmed import. */ }
}

export type WebEntry = { url: string; title: string };
export type WebLibrary = { favorites: WebEntry[]; recent: WebEntry[]; icons: Record<string, string> };
const WEB_LIBRARY_KEY = `${brand.storagePrefix}.webLibrary.v1`;

export function readWebLibrary(): WebLibrary {
  const empty = { favorites: [], recent: [], icons: {} };
  try {
    const value = JSON.parse(globalThis.localStorage?.getItem(WEB_LIBRARY_KEY) ?? "null");
    const icons: Record<string, string> = {};
    const entries = (items: unknown, limit = Infinity) => {
      const rows = new Map<string, WebEntry>();
      if (Array.isArray(items)) for (const item of items) {
        const url = webUrl(item?.url);
        if (!url || typeof item.title !== "string" || rows.has(url.href)) continue;
        rows.set(url.href, { url: url.href, title: withoutCredentials(item.title.trim()) || url.host });
        const icon = value.icons?.[url.origin];
        if (typeof icon === "string" && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(icon)) icons[url.origin] = icon;
        if (rows.size === limit) break;
      }
      return [...rows.values()];
    };
    return { favorites: entries(value?.favorites), recent: entries(value?.recent, 100), icons };
  } catch { return empty; }
}

export function writeWebLibrary(library: WebLibrary) {
  try { globalThis.localStorage?.setItem(WEB_LIBRARY_KEY, JSON.stringify(library)); }
  catch {
    // Prefer retaining the lists if the profile has no space for site images.
    try { globalThis.localStorage?.setItem(WEB_LIBRARY_KEY, JSON.stringify({ ...library, icons: {} })); }
    catch { /* Storage unavailable. Keep the window's list. */ }
  }
}

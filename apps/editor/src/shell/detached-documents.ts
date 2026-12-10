import { DETACHED_TAB_PARAMETER, detachedTabToken } from "../../shared/detached-window.ts";
import type { SessionSnapshot } from "../DocumentTab.tsx";
import { newRecoveryId } from "../recovery-storage.ts";
import type { OwnershipRequest } from "./detached-ownership.worker.ts";
import { screenTargetKey, type ScreenTab, type ScreenTarget } from "../views/view-page.ts";
import type { HostConnection } from "../../shared/desktop-bridge.ts";
import type { HostClient } from "../host-client.ts";
import type { ScreenOpenDocumentResult, ScreenOpenScreen } from "@litzio/plugin-sdk";
import type { NewDestination } from "./NewDialog.tsx";

export type DocumentHandoff = { kind: "document"; snapshot: SessionSnapshot; recoveryId: string; root?: string };
export type ScreenHandoff = { kind: "screen"; tab: Omit<ScreenTab, "client"> };
export type ScreenFolderContext = { roots: string[]; destinations: NewDestination[]; directory?: string };
export type DetachedTarget = { kind: "document"; path: string } | ({ kind: "screen" } & ScreenTarget);
export type DetachedTab = { child: EditorWindow; target: DetachedTarget; tabId: string; moved: boolean; screenClient?: HostClient };
type Handoff = DocumentHandoff | ScreenHandoff;

type MainWindow = {
  target(token: string, child: Window): DetachedTarget | undefined;
  take(token: string, child: Window, host: string, scope: string | undefined): Handoff | undefined;
  receive(token: string, child: Window, host: string, handoff: Handoff): boolean;
  closed(token: string, child: Window, preserve: boolean): void;
  followFileLink(token: string, child: Window, host: string, href: string, path: string): boolean;
  openScreen(token: string, child: Window, scope: string | undefined, id: string, options?: Parameters<ScreenOpenScreen>[1]): boolean;
  openDocument(token: string, child: Window, scope: string | undefined, path: string, signal: AbortSignal): Promise<ScreenOpenDocumentResult>;
  openSavedCopy(token: string, child: Window, host: string, path: string): Promise<string | null>;
  openSavedScreenCopy(token: string, child: Window, scope: string | undefined, actionId: string, path: string): boolean;
  openFolder(token: string, child: Window, scope: string | undefined, signal: AbortSignal): Promise<string | null>;
};
type ChildWindow = {
  pendingWork(): string | null;
  currentScreenFile?(): string | undefined;
  checkRevisions(): void;
  updateScreen?(tab: ScreenHandoff["tab"], scope: string): void;
  syncConnection?(connection: HostConnection | undefined): void;
  setScreenFolders?(folders: ScreenFolderContext): void;
};
type EditorWindow = Window & { litzioMainWindow?: MainWindow; litzioChildWindow?: ChildWindow };

export const editorWindow = globalThis.window as EditorWindow;
export const detachedToken = editorWindow ? detachedTabToken(editorWindow.location.href) : null;

export function newDetachedToken(): string {
  const token = newRecoveryId();
  return `${token.slice(0, 8)}-${token.slice(8, 12)}-${token.slice(12, 16)}-${token.slice(16, 20)}-${token.slice(20)}`;
}

export function mainWindow(): EditorWindow | undefined {
  const opener = window.opener as EditorWindow | null;
  try {
    if (opener && !opener.closed && opener.litzioMainWindow) return opener;
  } catch { /* The opener can navigate away independently. */ }
}

const DETACHED_WIDTH = 1440;
const DETACHED_HEIGHT = 900;
export type ScreenPoint = { x: number; y: number };
type ScreenArea = { availLeft?: number; availTop?: number; availWidth: number; availHeight: number };

/** Opens the window at `at`, shifted to fit when `at` is on this window's screen. Desktop does not
 * fit a requested position to the screen, and the other screens are unknown here. */
export function detachedWindowPosition(at: ScreenPoint, area: ScreenArea): ScreenPoint {
  const { availLeft: left = 0, availTop: top = 0, availWidth: width, availHeight: height } = area;
  if (at.x < left || at.y < top || at.x >= left + width || at.y >= top + height) return at;
  return {
    x: Math.max(left, Math.min(at.x, left + width - DETACHED_WIDTH)),
    y: Math.max(top, Math.min(at.y, top + height - DETACHED_HEIGHT)),
  };
}

/** `at` is a screen point, such as where a tab was dropped outside the window. */
export function openDetachedWindow(token: string, at?: ScreenPoint): EditorWindow | null {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set(DETACHED_TAB_PARAMETER, token);
  const place = at && detachedWindowPosition(at, window.screen);
  const position = place ? `,left=${Math.round(place.x)},top=${Math.round(place.y)}` : "";
  return window.open(url, "_blank", `popup,width=${DETACHED_WIDTH},height=${DETACHED_HEIGHT}${position}`) as EditorWindow | null;
}

export function childPendingWork(child: EditorWindow): string | null {
  if (child.closed) return null;
  try { return child.litzioChildWindow?.pendingWork() ?? null; }
  catch { return null; }
}

export function childScreenFile(child: EditorWindow): string | undefined {
  try { return child.litzioChildWindow?.currentScreenFile?.(); }
  catch { return undefined; }
}

const lockPrefix = "litzio:detached-document:";
const lockName = (host: string, path: string) => lockPrefix + JSON.stringify([host, path]);
const screenLock = (id: string) => `litzio:detached-screen:${id}`;
const focusChannel = "litzio:detached-document:focus";

export function supportsDetachedDocuments(): boolean {
  return Boolean(navigator.locks || typeof SharedWorker !== "undefined");
}

// Plain HTTP lacks Web Locks. The worker tracks live ports without guessing that
// a slow background window has closed or leaving a claim in persistent storage.
function askOwnershipWorker(request: OwnershipRequest): Promise<{ found: boolean; port: MessagePort }> {
  const worker = new SharedWorker(new URL("./detached-ownership.worker.ts", import.meta.url), { type: "module" });
  return new Promise((resolve, reject) => {
    worker.onerror = () => {
      worker.port.close();
      reject(new Error("Could not check detached document ownership."));
    };
    worker.port.onmessage = ({ data }) => resolve({ found: data, port: worker.port });
    worker.port.postMessage(request);
  });
}

/** Keep an orphaned window visible to a newly opened main window. The browser releases the
 * lock when the document window unloads, so a crash cannot leave a stale owner marker. */
export async function holdDetachedTab(host: string, target: DetachedTarget, take: () => boolean): Promise<boolean> {
  if (!supportsDetachedDocuments()) return false;
  const key = target.kind === "screen" ? screenLock(screenTargetKey(target)) : lockName(host, target.path);
  if (!navigator.locks) {
    const { found, port } = await askOwnershipWorker({ action: "hold", key });
    const release = () => {
      port.postMessage({ action: "release" });
      port.close();
    };
    let moved = false;
    try {
      if (found) moved = take();
      if (moved) {
        port.onmessage = () => window.focus();
        window.addEventListener("pagehide", release, { once: true });
      }
      return moved;
    } finally { if (!moved) release(); }
  }
  return new Promise((resolve, reject) => {
    void navigator.locks.request(key, { ifAvailable: true }, async lock => {
      if (!lock) { resolve(false); return; }
      const focus = new BroadcastChannel(focusChannel);
      focus.onmessage = event => { if (event.data === lock.name) window.focus(); };
      try {
        const moved = take();
        resolve(moved);
        if (moved) await new Promise<void>(release => window.addEventListener("pagehide", () => release(), { once: true }));
      } finally { focus.close(); }
    }).catch(reject);
  });
}

export async function findDetachedDocument(host: string, path: string, focus = false): Promise<boolean> {
  return findDetachedTab(lockName(host, path), focus);
}

export async function findDetachedScreen(id: string, focus = false): Promise<boolean> {
  return findDetachedTab(screenLock(id), focus);
}

async function findDetachedTab(key: string, focus: boolean): Promise<boolean> {
  if (!supportsDetachedDocuments()) return false;
  if (!navigator.locks) {
    const { found, port } = await askOwnershipWorker({ action: "find", key, focus });
    port.close();
    return found;
  }
  const { held } = await navigator.locks.query();
  if (!held?.some(lock => lock.name === key)) return false;
  if (focus) {
    const channel = new BroadcastChannel(focusChannel);
    channel.postMessage(key);
    channel.close();
  }
  return true;
}

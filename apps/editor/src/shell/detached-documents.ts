import { DETACHED_TAB_PARAMETER, detachedTabToken } from "../../shared/detached-window.ts";
import type { SessionSnapshot } from "../DocumentTab.tsx";
import { newRecoveryId } from "../recovery-storage.ts";
import type { OwnershipRequest } from "./detached-ownership.worker.ts";

export type DocumentHandoff = { snapshot: SessionSnapshot; recoveryId: string; root?: string };
export type DetachedDocument = { child: Window; path: string; tabId: string; moved: boolean };

type MainWindow = {
  path(token: string, child: Window): string | undefined;
  take(token: string, child: Window, host: string): DocumentHandoff | undefined;
  receive(token: string, child: Window, host: string, handoff: DocumentHandoff): boolean;
  closed(token: string, child: Window, preserve: boolean): void;
  followFileLink(token: string, child: Window, host: string, href: string, path: string): boolean;
};
type ChildWindow = {
  pendingWork(): string | null;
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

export function openDetachedWindow(token: string): Window | null {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set(DETACHED_TAB_PARAMETER, token);
  return window.open(url, "_blank", "popup,width=1440,height=900");
}

export function childPendingWork(child: EditorWindow): string | null {
  if (child.closed) return null;
  try { return child.litzioChildWindow?.pendingWork() ?? null; }
  catch { return null; }
}

const lockPrefix = "litzio:detached-document:";
const lockName = (host: string, path: string) => lockPrefix + JSON.stringify([host, path]);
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
export async function holdDetachedDocument(host: string, path: string, take: () => boolean): Promise<boolean> {
  if (!supportsDetachedDocuments()) return false;
  if (!navigator.locks) {
    const { found, port } = await askOwnershipWorker({ action: "hold", key: lockName(host, path) });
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
    void navigator.locks.request(lockName(host, path), { ifAvailable: true }, async lock => {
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
  if (!supportsDetachedDocuments()) return false;
  const key = lockName(host, path);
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

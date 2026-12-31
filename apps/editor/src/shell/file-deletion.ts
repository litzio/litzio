import { removeRecentDocuments } from "../recent-documents.ts";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { FolderEntry } from "../../shared/document-protocol.ts";
import type { EditorSession } from "../DocumentTab.tsx";
import type { GroupAction } from "../document-tabs.ts";
import { fileDeletion } from "../host-capabilities.ts";
import { i18n } from "../i18n.ts";
import { recoveryStorage, unacknowledgedRecovery, type FolderRecoverySnapshot } from "../recovery-storage.ts";
import type { Tab } from "../tab-admission.ts";
import type { UiMessage } from "../ui-message.ts";
import { screenTarget, withScreenCurrentFile, type ScreenTarget, type ViewTab } from "../views/view-page.ts";
import { spelledDifferently, type Deletions } from "./deletions.ts";
import { splitDocumentPath } from "./document-path.ts";
import { fileActionFailure, requestFileAction, saveFirstRefusal, trashedPaths } from "./file-actions.ts";
import type { DeleteItemHandler } from "./FileActionDialog.tsx";
import { containsFolder } from "./folder-tree.ts";
import type { PendingOpen } from "./pending-opens.ts";

type FileDeletionShell = {
  deletions: Deletions;
  /** Tabs can close, open or move while the Host works, so the reply reads the current ones. */
  latestTabs: MutableRefObject<Tab[]>;
  latestViewTabs: MutableRefObject<ViewTab[]>;
  sessions: MutableRefObject<Map<string, EditorSession>>;
  screenUnsaved: MutableRefObject<ReadonlyMap<string, unknown>>;
  operationRef: MutableRefObject<boolean>;
  opens: { cancelWhere(matches: (open: PendingOpen) => boolean): void };
  folders: { refreshParents(path: string): void; removeEntry(path: string): void };
  /** Refuses while another window holds a document or screen for the item. */
  assertNotDetached(entry: FolderEntry): void;
  /** Files open in other windows of this one. */
  detachedFiles(): string[];
  viewerPath(tab: ViewTab): string | undefined;
  onConnection(client: EditorSession["client"]): (tab: ViewTab) => boolean;
  setTabs: Dispatch<SetStateAction<Tab[]>>;
  setViewTabs: Dispatch<SetStateAction<ViewTab[]>>;
  navigate: Dispatch<GroupAction>;
  focusAfterClose: MutableRefObject<boolean>;
  rememberTabs(): void;
  rememberDetachedScreen(target: ScreenTarget, remember: boolean): void;
  refreshRecovery(): Promise<unknown>;
  setError(message: UiMessage): void;
};

/**
 * Deletes one Explorer file or folder. The handler settles when the Host request is on its way: a refusal this window
 * already knows rejects it, and everything later is shown on the item, its tabs and the notification center.
 */
export function createFileDeletion({ deletions, latestTabs, latestViewTabs, sessions, screenUnsaved, operationRef, opens, folders,
  assertNotDetached, detachedFiles, viewerPath, onConnection, setTabs, setViewTabs, navigate, focusAfterClose, rememberTabs, rememberDetachedScreen,
  refreshRecovery, setError }: FileDeletionShell): DeleteItemHandler {
  const anySessionBusy = () => [...sessions.current.values()].some(owner => owner.busyRef.current);
  const wait = () => new Error(i18n.t("Wait for the current file operation to finish."));

  return async (root, entry, confirmation, capturedClient, beforeRemove) => {
    if (operationRef.current || anySessionBusy() || deletions.overlaps(entry.path)) throw wait();
    const isFolder = entry.kind === "folder";
    const isUnsaved = (tab: Tab) => {
      const session = sessions.current.get(tab.id);
      const pending = isFolder && session?.kind === "native" ? session.pendingRevision("unconfirmed") : undefined;
      return Boolean(session?.editorRef.current?.hasUnsavedChanges(pending) ?? (pending || tab.restored));
    };
    const inside = (path: string) => containsFolder(entry.path, path);
    assertNotDetached(entry);
    const mode = fileDeletion();
    if (mode === "unavailable" || (isFolder && mode !== "trash")) throw new Error(i18n.t("The Host trash is unavailable."));
    const held = latestTabs.current.filter(tab => inside(tab.path)).map(tab => tab.id);
    const heldSessions = held.flatMap(id => sessions.current.get(id) ?? []);
    const client = heldSessions.find(session => session.openedPath === entry.path)?.client ?? capturedClient;
    const sameConnection = onConnection(client);
    const viewPath = (tab: ViewTab) => tab.screen ? tab.fileTarget?.path : viewerPath(tab);
    const views = () => latestViewTabs.current.flatMap(tab => {
      const path = viewPath(tab);
      return path && sameConnection(tab) ? [{ tab, path }] : [];
    });
    const unsavedScreens = () => views().filter(({ tab }) => screenUnsaved.current.has(tab.id)).map(({ path }) => path);
    // These tabs are neither locked nor closed with the item, so they must not outlive its deletion.
    const respelled = [...latestTabs.current.map(tab => tab.path), ...views().map(view => view.path), ...detachedFiles()]
      .filter(path => spelledDifferently(entry.path, path));
    if (respelled.length) throw new Error(i18n.t("Close the tabs opened with a different path spelling, then delete again: {{names}}",
      { names: [...new Set(respelled.map(path => splitDocumentPath(path).name))].join(", ") }));
    if (isFolder) {
      // The Host still judges tabs whose path only its filesystem places inside, such as through a junction.
      const screens = unsavedScreens();
      const unsavedDocuments = [...new Set([...latestTabs.current.filter(isUnsaved).map(tab => tab.path), ...screens])].filter(inside);
      const refusal = saveFirstRefusal({ unsavedDocuments }, true, screens);
      if (refusal) throw refusal;
    }
    capturedClient.assertCurrent();
    client.assertCurrent();
    heldSessions.forEach(session => session.client.assertCurrent());
    // Invalidate before any await: the read may already contain the pre-mutation file.
    // Folder membership needs Host filesystem identity, so cancel all this Host's pending reads.
    deletions.start(entry);
    opens.cancelWhere(open => isFolder || deletions.blocks(open.path));
    heldSessions.forEach(session => session.suspendRecovery());
    // A session is reported anew on every render; its tab identifies it.
    const resumeRecovery = () => { for (const id of held) sessions.current.get(id)?.resumeRecovery(); };
    const release = (failure?: string) => {
      deletions.finish(entry, failure);
      resumeRecovery();
    };

    let folderRecovery: FolderRecoverySnapshot | undefined;
    let openDocuments: string[] = [], cleanupPaths: string[] = [], screens: string[] = [];
    const retainedPaths: string[] = [];
    if (isFolder) {
      try {
        folderRecovery = await recoveryStorage.folderTrashSnapshot();
        if (operationRef.current || anySessionBusy()) throw wait();
        client.assertCurrent();
        // Reload can clear the pending save while leaving its only recovery copy behind.
        const tabs = new Map(latestTabs.current.flatMap(tab =>
          [tab.recoveryId, ...(tab.retainedRecoveryIds ?? [])].map(id => [id, tab] as const)));
        const protectedPaths = unacknowledgedRecovery(folderRecovery.records).flatMap(record => {
          const tab = tabs.get(record.id);
          if (tab && tab.recoveryId !== record.id) retainedPaths.push(tab.path, record.path);
          return tab ? [tab.path, record.path] : [];
        });
        screens = unsavedScreens();
        openDocuments = [...new Set([...latestTabs.current.filter(isUnsaved).map(tab => tab.path), ...protectedPaths, ...screens])];
        const refusal = saveFirstRefusal({ unsavedDocuments: openDocuments.filter(inside) }, true, screens, retainedPaths);
        if (refusal) throw refusal;
      } catch (cause) { release(); throw cause; }
      cleanupPaths = [...new Set([...latestTabs.current.map(tab => tab.path), ...views().map(view => view.path),
        ...folderRecovery.records.map(record => record.path), ...folderRecovery.writers.map(writer => writer.barrier.path)])];
    }
    void (async () => {
      let confirmedPaths = [entry.path];
      try {
        const reply = await deletions.send(() => requestFileAction(client, { action: "delete", root, path: entry.path, confirmation,
          ...(isFolder ? { folder: { openDocuments, cleanupPaths } } : {}) }));
        const failure = saveFirstRefusal(reply.result, isFolder, screens, retainedPaths) ?? fileActionFailure(reply);
        if (failure) throw failure;
        if (isFolder) confirmedPaths = trashedPaths(reply.result);
        const deleted = reply.result.canonicalPath ?? entry.path;
        void removeRecentDocuments(path => confirmedPaths.includes(path) || (isFolder ? containsFolder(deleted, path) : path === deleted));
      } catch (cause) {
        release(cause instanceof Error ? cause.message : String(cause));
        folders.refreshParents(entry.path);
        return;
      }
      try {
        if (folderRecovery) await recoveryStorage.discardFolderSnapshot(folderRecovery, confirmedPaths);
        else await recoveryStorage.changePath(entry.path, null);
      }
      catch { setError({ key: "The file changed, but local recovery could not be updated. Review local recovery in Settings." }); }

      // A tab the lock did not cover, open through another path to the same folder, may have new work.
      const closes = (path: string, unsaved: boolean) => confirmedPaths.includes(path) && (inside(path) || !unsaved);
      const closingTabs = latestTabs.current.filter(tab => closes(tab.path, isUnsaved(tab) || Boolean(sessions.current.get(tab.id)?.busyRef.current)));
      const closingViews = views().filter(({ tab, path }) => closes(path, screenUnsaved.current.has(tab.id))).map(({ tab }) => tab);
      const closing = new Set([...closingTabs, ...closingViews].map(tab => tab.id));
      const focused = document.activeElement?.closest<HTMLElement>("[data-tab-id], [data-document-tab]")?.dataset;
      if (closing.has(focused?.tabId ?? focused?.documentTab ?? "")) focusAfterClose.current = true;
      beforeRemove();
      // One update removes the row, its tabs and the lock, so nothing can act on the item in between.
      deletions.finish(entry);
      folders.removeEntry(entry.path);
      for (const { id } of closingTabs) sessions.current.delete(id);
      // A tab the Host did not confirm stays open with its work.
      resumeRecovery();
      for (const { screen, fileTarget } of closingViews) if (screen) rememberDetachedScreen(screenTarget(screen, fileTarget), false);
      for (const id of closing) navigate({ type: "close", id });
      setTabs(previous => previous.filter(tab => !closing.has(tab.id)));
      setViewTabs(previous => previous.filter(tab => !closing.has(tab.id)).map(tab =>
        sameConnection(tab) && tab.currentFile && inside(tab.currentFile) ? withScreenCurrentFile(tab) : tab));
      rememberTabs();
      folders.refreshParents(entry.path);
      await refreshRecovery();
    })();
  };
}

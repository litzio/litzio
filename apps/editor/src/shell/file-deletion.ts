import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { FolderEntry } from "../../shared/document-protocol.ts";
import type { EditorSession } from "../DocumentTab.tsx";
import type { GroupAction } from "../document-tabs.ts";
import { hostConnection } from "../host-client.ts";
import { i18n } from "../i18n.ts";
import { recoveryStorage, type FolderRecoverySnapshot } from "../recovery-storage.ts";
import type { Tab } from "../tab-admission.ts";
import type { UiMessage } from "../ui-message.ts";
import { screenTarget, withScreenCurrentFile, type ScreenTab, type ScreenTarget, type ViewTab } from "../views/view-page.ts";
import { fileActionFailure, requestFileAction, saveFirstRefusal, trashedPaths } from "./file-actions.ts";
import type { DeleteItemHandler } from "./FileActionDialog.tsx";
import { containsFolder } from "./folder-tree.ts";
import type { OpenRequest, PendingOpen } from "./pending-opens.ts";

type FileDeletionShell = {
  tabs: Tab[];
  viewTabs: ViewTab[];
  sessions: MutableRefObject<Map<string, EditorSession>>;
  screenUnsaved: MutableRefObject<ReadonlyMap<string, unknown>>;
  operationRef: MutableRefObject<boolean>;
  setFileOperationPending(pending: boolean): void;
  opens: { cancelWhere(matches: (open: PendingOpen | OpenRequest) => boolean): void };
  folders: { refreshParents(path: string): void };
  /** Refuses while another window holds a document or screen for the item. */
  assertNotDetached(entry: FolderEntry): void;
  viewerPath(tab: ViewTab): string | undefined;
  onConnection(client: EditorSession["client"]): (tab: ViewTab) => boolean;
  setTabs: Dispatch<SetStateAction<Tab[]>>;
  setViewTabs: Dispatch<SetStateAction<ViewTab[]>>;
  navigate: Dispatch<GroupAction>;
  rememberTabs(): void;
  rememberDetachedScreen(target: ScreenTarget, remember: boolean): void;
  refreshRecovery(): Promise<unknown>;
  setError(message: UiMessage): void;
};

/** Deletes one Explorer file or folder, then closes the tabs and recovery records that belonged to it. */
export function createFileDeletion({ tabs, viewTabs, sessions, screenUnsaved, operationRef, setFileOperationPending, opens, folders,
  assertNotDetached, viewerPath, onConnection, setTabs, setViewTabs, navigate, rememberTabs, rememberDetachedScreen, refreshRecovery, setError }: FileDeletionShell): DeleteItemHandler {
  return async (root, entry, confirmation, capturedClient) => {
    if (operationRef.current || [...sessions.current.values()].some(owner => owner.busyRef.current)) throw new Error(i18n.t("Wait for the current file operation to finish."));
    const isFolder = entry.kind === "folder";
    assertNotDetached(entry);
    if (isFolder && hostConnection.get().capabilities?.fileDeletion !== "trash") throw new Error(i18n.t("The Host trash is unavailable."));
    // Invalidate before any await: the read may already contain the pre-mutation file.
    // Folder membership needs Host filesystem identity, so cancel all this Host's pending reads.
    opens.cancelWhere(open => isFolder || open.path === entry.path);
    operationRef.current = true; setFileOperationPending(true);
    const openSessions = () => tabs.flatMap(tab => { const session = sessions.current.get(tab.id); return session ? [session] : []; });
    let affected = tabs.filter(tab => isFolder || tab.path === entry.path);
    const affectedSessions = affected.flatMap(tab => { const session = sessions.current.get(tab.id); return session ? [session] : []; });
    const tab = tabs.find(tab => tab.path === entry.path);
    const owner = tab && sessions.current.get(tab.id);
    const client = owner?.client ?? capturedClient;
    const sameConnection = onConnection(client);
    const affectedScreens = viewTabs.filter((tab): tab is ScreenTab & { fileTarget: NonNullable<ScreenTab["fileTarget"]> } =>
      !!tab.screen && !!tab.fileTarget && (isFolder || tab.fileTarget.path === entry.path));
    const affectedViewers = viewTabs.flatMap(tab => {
      const path = viewerPath(tab);
      return path && sameConnection(tab) && (isFolder || path === entry.path) ? [{ tab, path }] : [];
    });
    // Targets are fixed here, before the first await. Replies apply to these tabs and sessions,
    // never to whichever tab is active when they arrive.
    owner?.suspendRecovery();
    if (isFolder) affectedSessions.forEach(session => session.suspendRecovery());
    let completed = false;
    try {
      capturedClient.assertCurrent();
      client.assertCurrent();
      affectedSessions.forEach(session => session.client.assertCurrent());
      let folderRecovery: FolderRecoverySnapshot | undefined;
      let cleanupPaths: string[] = [], protectedPaths: string[] = [];
      let unsavedScreenPaths: string[] = [];
      if (isFolder) {
        folderRecovery = await recoveryStorage.folderTrashSnapshot();
        if (openSessions().some(session => session.busyRef.current)) throw new Error(i18n.t("Wait for the current file operation to finish."));
        const unsaved = affected.filter(tab => {
          const session = sessions.current.get(tab.id);
          return session?.editorRef.current?.hasUnsavedChanges() || tab.restored;
        });
        unsavedScreenPaths = affectedScreens.filter(tab => sameConnection(tab) && screenUnsaved.current.has(tab.id))
          .map(tab => tab.fileTarget.path);
        protectedPaths = [...new Set([...unsaved.map(tab => tab.path), ...unsavedScreenPaths])];
        cleanupPaths = [...new Set([...affected.map(tab => tab.path), ...affectedScreens.map(tab => tab.fileTarget.path), ...affectedViewers.map(view => view.path),
          ...folderRecovery.records.map(record => record.path), ...folderRecovery.writers.map(writer => writer.barrier.path)])];
      }
      const reply = await requestFileAction(client, { action: "delete", root, path: entry.path, confirmation,
        ...(isFolder ? { folder: { openDocuments: protectedPaths, cleanupPaths } } : {}) });
      const refusal = saveFirstRefusal(reply.result, isFolder, unsavedScreenPaths);
      if (refusal) throw refusal;
      const failure = fileActionFailure(reply);
      if (failure) { folders.refreshParents(entry.path); throw failure; }
      completed = true;
      const confirmedPaths = isFolder ? trashedPaths(reply.result) : [];
      if (isFolder) affected = affected.filter(tab => confirmedPaths.includes(tab.path));
      try {
        if (isFolder && folderRecovery) await recoveryStorage.discardFolderSnapshot(folderRecovery, confirmedPaths);
        else await recoveryStorage.changePath(entry.path, null);
      }
      catch { setError({ key: "The file changed, but local recovery could not be updated. Review local recovery in Settings." }); }
      for (const closed of affected) { sessions.current.delete(closed.id); navigate({ type: "close", id: closed.id }); }
      setTabs(previous => previous.filter(item => !affected.some(closed => closed.id === item.id)));
      const closedScreens = new Set(affectedScreens.filter(tab => sameConnection(tab) &&
        (!isFolder || confirmedPaths.includes(tab.fileTarget.path))).map(tab => {
        rememberDetachedScreen(screenTarget(tab.screen, tab.fileTarget), false);
        navigate({ type: "close", id: tab.id });
        return tab.id;
      }));
      for (const { tab, path } of affectedViewers) {
        if (!sameConnection(tab) || isFolder && !confirmedPaths.includes(path)) continue;
        navigate({ type: "close", id: tab.id });
        closedScreens.add(tab.id);
      }
      setViewTabs(previous => previous.filter(tab => !closedScreens.has(tab.id)).map(tab => sameConnection(tab) && tab.currentFile &&
        (isFolder ? containsFolder(entry.path, tab.currentFile) : tab.currentFile === entry.path) ? withScreenCurrentFile(tab) : tab));
      rememberTabs();
      folders.refreshParents(entry.path);
      await refreshRecovery();
    } finally {
      if (!completed) owner?.resumeRecovery();
      if (isFolder) {
        const live = new Set(sessions.current.values());
        affectedSessions.forEach(session => { if (live.has(session)) session.resumeRecovery(); });
      }
      operationRef.current = false; setFileOperationPending(false);
    }
  };
}

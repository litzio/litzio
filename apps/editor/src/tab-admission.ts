import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { EditorFileResponse } from "../shared/document-protocol.ts";
import type { EditorSession, SessionSnapshot } from "./DocumentTab.tsx";
import { type HostClient, getHostClient } from "./host-client.ts";
import { openedTab, type GroupAction, type TabPosition } from "./document-tabs.ts";
import { newRecoveryId, recoveryStorage, type RecoveryRecord } from "./recovery-storage.ts";
import { prepareRecovery } from "./recovery-restore.ts";
import { UiError } from "./ui-message.ts";

export type Tab = { client: HostClient; id: string; path: string; file: EditorFileResponse; recoveryId: string; restored?: SessionSnapshot };

/** Shell admission; callers retain operation UI and Host restoration lifetimes. */
export function createTabAdmission({ tabs, latestTabs, nextId, startupOverrides, splitAvailable, focused,
  sessions, setTabs, navigate, placeTab, rememberTabs, setRecoveryReview, refreshRecovery }: {
  tabs: Tab[];
  latestTabs: MutableRefObject<Tab[]>;
  nextId: MutableRefObject<number>;
  startupOverrides: MutableRefObject<Set<string>>;
  splitAvailable: MutableRefObject<boolean>;
  focused: number;
  sessions: MutableRefObject<Map<string, EditorSession>>;
  setTabs: Dispatch<SetStateAction<Tab[]>>;
  navigate: Dispatch<GroupAction>;
  placeTab: (id: string, group?: number, position?: TabPosition) => void;
  rememberTabs: () => void;
  setRecoveryReview: (value: null) => void;
  refreshRecovery: () => Promise<RecoveryRecord[] | null>;
}) {
  function acceptFile(file: EditorFileResponse, client: HostClient, group = focused, position?: TabPosition): void {
    client.assertCurrent();
    startupOverrides.current.add(file.path);
    const existing = openedTab(latestTabs.current, file.path);
    const target = splitAvailable.current ? group : focused;
    const placement = position?.preserveFocus && target !== group ? { ...position, background: true } : position;
    if (existing) placeTab(existing.id, target, placement);
    else {
      const id = `document-${++nextId.current}`;
      const recoveryId = newRecoveryId();
      setTabs(previous => [...previous, { client, id, path: file.path, file, recoveryId }]);
      placeTab(id, target, placement);
    }
  }
  async function restoreRecovery(record: RecoveryRecord): Promise<void> {
    const client = getHostClient();
    client.assertCurrent();
    const restored = prepareRecovery(record);
    const existing = openedTab(tabs, record.path);
    const owner = existing && sessions.current.get(existing.id);
    if (owner && (owner.busyRef.current || owner.editorRef.current?.hasUnsavedChanges())) {
      throw new UiError({ key: "This document already has open work. Close its tab before restoring a recovery record." });
    }
    const recoveryId = newRecoveryId();
    startupOverrides.current.add(record.path);
    await recoveryStorage.restore(record, recoveryId);
    try { client.assertCurrent(); }
    catch (cause) {
      // restore only transfers the durable record to recoveryId; preserve it for review.
      setRecoveryReview(null);
      await refreshRecovery();
      throw cause;
    }
    const id = `document-${++nextId.current}`;
    setTabs(previous => [...previous.filter(tab => tab.id !== existing?.id), { client, id, path: record.path, file: restored.file, recoveryId, restored }]);
    if (existing) navigate({ type: "close", id: existing.id });
    navigate({ type: "open", id });
    rememberTabs();
    setRecoveryReview(null);
    await refreshRecovery();
  }
  function addInitial(initialTabs: Tab[], file: EditorFileResponse, client: HostClient): void {
    client.assertCurrent();
    if (startupOverrides.current.has(file.path)) return;
    if (!openedTab(initialTabs, file.path)) initialTabs.push({ client, id: `document-${++nextId.current}`, path: file.path, file, recoveryId: newRecoveryId() });
  }
  return { acceptFile, restoreRecovery, addInitial };
}

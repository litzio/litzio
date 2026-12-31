import type { ViewTab } from "./views/view-page.ts";
import { recordRecentDocument } from "./recent-documents.ts";
import { useEffect, useReducer, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { DesktopBridge, InstalledChanges } from "../shared/desktop-bridge.ts";
import type { DocumentStartResponse, EditorFileResponse } from "../shared/document-protocol.ts";
import { desktopReady, getHostClient, type HostClient } from "./host-client.ts";
import { openedTab, type EditorGroups, type GroupAction } from "./document-tabs.ts";
import { createDocumentRequests } from "./document-session.ts";
import { readOpenTabs, writeOpenTabs } from "./preferences.ts";
import type { RecoveryRecord } from "./recovery-storage.ts";
import type { createTabAdmission, Tab } from "./tab-admission.ts";
import type { Operation } from "./operation.ts";
import { findDetachedDocument } from "./shell/detached-documents.ts";

/** Kept separate from restoration so the existing memory effect runs before shell effects. */
export function useTabNavigationMemory(tabs: Tab[], views: ViewTab[], navigation: EditorGroups, activeId: string | null, detachedPaths: string[], readOnly: boolean) {
  const startupOverrides = useRef(new Set<string>());
  const [tabsRestored, setTabsRestored] = useState(false);
  // A startup failure protects old memory until the user navigates this Host explicitly.
  const explicitNavigation = useRef(false);
  const [rememberVersion, advanceTabMemory] = useReducer(version => version + 1, 0);
  function rememberTabs(): void {
    explicitNavigation.current = true;
    advanceTabMemory();
  }
  const paths: string[] = [];
  const web: { after: number; url: string; active?: true }[] = [];
  for (const id of navigation.groups.flatMap(group => group.tabs)) {
    const tab = tabs.find(tab => tab.id === id);
    if (tab) paths.push(tab.path);
    else {
      const page = views.find(view => view.id === id)?.web;
      const url = page?.page?.url ?? page?.initial;
      if (url) web.push({ after: paths.length, url, ...(activeId === id && { active: true }) });
    }
  }
  const serializedTabs = JSON.stringify({ paths: [...paths, ...detachedPaths], web,
    activePath: tabs.find(tab => tab.id === activeId)?.path ?? null });
  // Like folder memory, explicit actions remember the live list, even after another tab wrote it.
  // Session reports, Save and restoration alone never write navigation preferences.
  useEffect(() => {
    if (!readOnly && tabsRestored && rememberVersion > 0) {
      writeOpenTabs(JSON.parse(serializedTabs));
    }
  }, [serializedTabs, tabsRestored, rememberVersion, readOnly]);
  function markStartupOverride(path: string): void {
    startupOverrides.current.add(path);
  }
  return { tabsRestored, setTabsRestored, startupOverrides, rememberTabs, markStartupOverride, explicitNavigation, hasExplicitNavigation: rememberVersion > 0 };
}

/** Restore local navigation; admission owns registration and rejects late results. */
export function useHostTabRestore({ memory, desktop, addInitial, restoreWeb, detached,
  refreshRecovery, reviewRecovery, setStart, setAllowedRoots, setTabs, navigate, setError, operationRef, setOperation, onRestored }: {
  memory: ReturnType<typeof useTabNavigationMemory>;
  desktop: DesktopBridge | undefined;
  addInitial: ReturnType<typeof createTabAdmission>["addInitial"];
  restoreWeb: (url: string) => string;
  detached: boolean;
  refreshRecovery: (client: HostClient, reopening: ReadonlySet<string>) => Promise<RecoveryRecord[] | null>;
  reviewRecovery: (record: RecoveryRecord, preserveCurrent?: boolean) => void;
  setStart: Dispatch<SetStateAction<DocumentStartResponse | null>>;
  setAllowedRoots: Dispatch<SetStateAction<string[] | undefined>>;
  setTabs: Dispatch<SetStateAction<Tab[]>>;
  navigate: Dispatch<GroupAction>;
  setError: (cause: Error | string) => void;
  operationRef: MutableRefObject<boolean>;
  setOperation: Dispatch<SetStateAction<Operation | "">>;
  /** Runs once the startup tabs are settled, whether or not they could be opened. */
  onRestored: () => void;
}) {
  const { tabsRestored, setTabsRestored } = memory;
  const [changes, setChanges] = useState<InstalledChanges>();
  useEffect(() => {
    // Tabs do not wait for opened folders: each document's read boundary is its own.
    if (detached || tabsRestored) return;
    let current = true;
    const client = getHostClient();
    const { requestDocument, cancelReads } = createDocumentRequests(client);
    void (async () => {
      const path = new URLSearchParams(window.location.search).get("path")?.trim() || undefined;
      const saved = readOpenTabs();
      // Keep Host metadata and Desktop launch-file precedence. A browser default that
      // will not be used is optional; its failure cannot block the higher-priority route.
      let first: EditorFileResponse | DocumentStartResponse;
      let automatic = false;
      try {
        const startup = await desktop?.startup?.();
        if (!current) return;
        if (startup?.changes && desktop?.web) {
          setChanges(startup.changes);
          automatic = startup.changes.automatic;
        }
        // Start the read deadline only after Desktop has verified the first address.
        if (desktop) await desktopReady;
        if (!current) return;
        first = await requestDocument("GET", startup?.document);
        if (startup) first = { ...first, samples: startup.samples, sampleProblem: startup.sampleProblem };
      }
      catch (cause) {
        if (!path && (desktop || !saved)) throw cause;
        first = { start: true };
      }
      if (!current) return;
      const next = path ? await requestDocument("GET", path) : first;
      if (!current) return;
      const reopening = new Set(saved?.paths);
      if (!("start" in next)) reopening.add(next.path);
      const records = await refreshRecovery(client, reopening);
      if (!current) return;
      const initialTabs: Tab[] = [];
      const add = (file: EditorFileResponse) => addInitial(initialTabs, file, client);
      // Explicit URL/ Desktop launch documents win over navigation memory. The Vite default
      // is only a fallback when no preference exists; an empty preference keeps the start screen.
      const explicit = Boolean(path || desktop && !("start" in next));
      const positions: number[] = [];
      let activePath: string | null = null;
      let recovery: RecoveryRecord | undefined;
      if (explicit || !saved) {
        if (!("start" in next) && !await findDetachedDocument(client.url("/"), next.path, explicit)) {
          add(next);
          activePath = next.path;
          recovery = records?.find(record => record.path === next.path);
        }
      } else if (records) {
        for (const remembered of saved.paths) {
          if (!current) return;
          positions.push(initialTabs.length);
          // Even malformed/unsupported recovery records retain their existing review flow.
          if (records.some(record => record.path === remembered)) continue;
          try {
            const file = await requestDocument("GET", remembered);
            if (!current) return;
            if (!("start" in file) && !records.some(record => record.path === file.path) &&
                !await findDetachedDocument(client.url("/"), file.path)) add(file);
          } catch { /* Missing, refused and non-native documents are quietly left out. */ }
        }
        positions.push(initialTabs.length);
        activePath = saved.activePath;
        recovery = records.find(record => saved.paths.includes(record.path));
      }
      if (!current) return;
      client.assertCurrent();
      setStart("start" in first ? first : { start: true, samples: first.samples, sampleProblem: first.sampleProblem });
      if ("start" in first) setAllowedRoots(first.allowedRoots);
      if (memory.explicitNavigation.current) return;
      if (explicit && !("start" in next)) void recordRecentDocument(next.canonicalPath ?? next.path, "open");
      setTabs(initialTabs);
      const order = initialTabs.map(tab => tab.id);
      let active = openedTab(initialTabs, activePath ?? "")?.id;
      if (!explicit && desktop?.web && records && saved?.web) {
        // Count surviving documents before each address, even if a path was refused or needs recovery.
        let inserted = 0;
        for (const item of saved.web) {
          const id = restoreWeb(item.url);
          order.splice(positions[item.after]! + inserted++, 0, id);
          if (item.active) active = id;
        }
      }
      active ??= order[0];
      if (automatic && !explicit && records && !recovery && (order.length || !records.length)) {
        // Close selects the next tab, then the previous one. Return to the restored selection.
        const index = active ? order.indexOf(active) : -1;
        order.splice(index >= 0 && index < order.length - 1 ? index : order.length, 0, "changes");
        active = "changes";
      }
      navigate({ type: "reset", tabs: order, active: active ?? null });
      if (automatic) void desktop!.changesHandled().catch(() => { /* Keep the current navigation. */ });
      // With no clean tabs, the existing start-screen list already offers every record.
      // If clean tabs hide that list, surface the newest matching record in its usual dialog.
      if (recovery && (explicit || !saved || order.length > 0)) reviewRecovery(recovery);
    })().catch(cause => { if (current) setError(cause instanceof Error ? cause : String(cause)); }).finally(() => {
      if (current) { operationRef.current = false; setOperation(""); setTabsRestored(true); onRestored(); }
    });
    return () => { current = false; cancelReads(); };
  }, []);

  return changes;
}

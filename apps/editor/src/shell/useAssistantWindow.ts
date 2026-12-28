import { useCallback, useMemo, useRef, useState, type ComponentProps, type MutableRefObject, type RefObject } from "react";
import { useHostClient } from "../host-context.tsx";
import { createAssistantRequest } from "../assistant-api.ts";
import { useAssistantReferenceHandoff, type ChatFiles, type ReferenceRequest } from "../assistant-reference-handoff.ts";
import { messageGroups } from "../timeseries/shown-groups.ts";
import type { ViewTab } from "../views/view-page.ts";
import type { AssistantConversationInfo } from "../../shared/assistant.ts";
import type { EditorGroups } from "../document-tabs.ts";
import type { AssistantPanel, AssistantLocalSubmission } from "./AssistantPanel.tsx";
import type { AssistantConversationTab } from "./AssistantConversationTab.tsx";
import { conversationsWorking, useAssistantConversationList, windowButtonStatus, type ShownConversation, type ViewedConversation } from "./useAssistantConversationList.ts";
import { pendingStartSubmission } from "./useAssistantConversation.ts";
import { assistantNotifications } from "./assistant-notifications.ts";
import { useConversationTabs, type ConversationTab } from "./conversation-tabs.ts";

type PanelProps = ComponentProps<typeof AssistantPanel>;
type TabProps = ComponentProps<typeof AssistantConversationTab>;

/** How long an action waits for the Host's conversation list before it goes by what the window knows. */
const LIST_ANSWER_TIME = 3000;

/**
 * The window's Assistant assembly: the conversation list and read marks, local submissions, settings revisions,
 * where each conversation is open (the panel or an editor-group tab), requests to open a conversation (roster, quick
 * switch, notifications), "Add to chat", the active file the Assistant reads and the Activity bar status (the
 * title-strip button's in full screen). The window layout keeps the panel's opening, size and focus return, and the
 * editor groups keep tab navigation.
 */
export function useAssistantWindow({ available, windowId, open, setOpen, returnFocus, toggle, commandOpen, sidebar, folders, activeView, session, notificationButton, tabs: tabPlaces }: {
  available: boolean; windowId: string;
  /** The Assistant panel's opening and where closing it returns focus. */
  open: boolean; setOpen(open: boolean): void; returnFocus: MutableRefObject<HTMLElement | null>;
  /** The activity bar's Assistant item. */
  toggle: RefObject<HTMLButtonElement | null>;
  commandOpen: boolean;
  /** The sidebar shows the roster view; an overlay sidebar closes once a row opens the panel. */
  sidebar: { rosterShown: boolean; overlay: boolean; close(): void; dismiss(): void };
  folders: string[];
  /** The plugin screen or built-in viewer the Assistant reads. */
  activeView?: ViewTab;
  /** The document session of the tab the Assistant reads. */
  session?: { openedPath: string; documentDirty: boolean; draftActive: boolean };
  /** Where focus returns after a notification opens a conversation. */
  notificationButton(): HTMLButtonElement | null;
  /** The editor groups that hold conversation tabs; `besideDisabled` when no second group fits. */
  tabs: { navigation: EditorGroups; focusOnly: boolean; besideDisabled: boolean; place(tabId: string, beside: boolean): void; select(tabId: string): void };
}) {
  const client = useHostClient();
  const request = useMemo(() => createAssistantRequest(client), [client]);
  const conversationTabs = useConversationTabs(tabPlaces);
  const [panelViewing, setPanelViewing] = useState<ViewedConversation>();
  const [tabReports, setTabReports] = useState<Readonly<Record<string, { viewing?: ViewedConversation; shown?: ShownConversation }>>>({});
  const report = useCallback((tabId: string, change: { viewing?: ViewedConversation; shown?: ShownConversation }) =>
    setTabReports(previous => ({ ...previous, [tabId]: { ...previous[tabId], ...change } })), []);
  const forget = useCallback((tabId: string) => setTabReports(({ [tabId]: _, ...rest }) => rest), []);
  const tabReported = conversationTabs.open.flatMap(tab => tabReports[tab.id] ? [tabReports[tab.id]!] : []);
  // The transcripts this window shows to their end; read marks and notifications both use them.
  const viewing = [...panelViewing ? [panelViewing] : [], ...tabReported.flatMap(tab => tab.viewing ? [tab.viewing] : [])];
  const [conversationRequest, setConversationRequest] = useState<PanelProps["conversationRequest"]>();
  const [rosterSlot, setRosterSlot] = useState<HTMLDivElement | null>(null);
  const rosterVisible = available && sidebar.rosterShown;
  const list = useAssistantConversationList({ request, enabled: available,
    open: open || commandOpen || rosterVisible, viewing });
  const [submissions, setSubmissions] = useState<AssistantLocalSubmission[]>([]);
  const [settingsRevision, setSettingsRevision] = useState(0);
  const [providerRevision, setProviderRevision] = useState(0);
  const [panelShown, setPanelShown] = useState<{ view: ShownConversation; history: boolean }>();
  /** The Activity bar Assistant item, or the title-strip button in full screen: what the window's placed views do not show. */
  const views = [...panelShown ? [panelShown.view] : [], ...tabReported.flatMap(tab => tab.shown ? [tab.shown] : [])];
  const status = panelShown ? windowButtonStatus(list.entries ?? [], list.seen, views, panelShown.history) : undefined;
  const working = conversationsWorking(list.entries ?? [], list.seen, views);
  // A list read just now is not older than the views, so a conversation another window continued counts even where it is placed.
  const workingIn = useRef<(read?: Awaited<ReturnType<typeof list.load>>) => boolean>(() => false);
  workingIn.current = read => read ? conversationsWorking(read, list.seen, views.map(({ visible, status }) => ({ visible, status }))) : working;
  /**
   * `working` from one more read of the list, for an action that would end that work: a quiet window does not follow
   * conversations started elsewhere on the Host. Without an answer in time, what the window knows by then counts.
   */
  const readWorking = async (): Promise<boolean> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), LIST_ANSWER_TIME); });
    const read = await Promise.race([list.load().catch(() => undefined), late]).finally(() => clearTimeout(timer));
    return workingIn.current(read);
  };
  const handoff = useAssistantReferenceHandoff({ assistantReturn: returnFocus, setAssistantOpen: setOpen });
  // "Add to chat" goes to the conversation tab that last had the focus while it is visible, otherwise to the panel.
  const [tabReference, setTabReference] = useState<ReferenceRequest & { tab: string }>();
  const addToChat = (path: string, returnTo: HTMLElement | null) => {
    const tab = conversationTabs.focusedTab;
    if (!tab) { handoff.addToChat({ path }, returnTo); return; }
    setTabReference({ path, tab: tab.id });
    conversationTabs.focusView(tab.entry.id);
  };
  /** Attaches files dropped on a conversation view: a conversation tab, or the open panel without one. */
  const dropToChat = (files: ChatFiles, tab?: string) => {
    if (tab) setTabReference({ ...files, tab, focus: true });
    else handoff.addToChat(files, returnFocus.current, true);
  };
  /** Opens `entry` where it is: its tab, or the panel; focus returns to `control` when the panel closes. */
  const openConversation = (entry: Pick<AssistantConversationInfo, "id" | "provider">, control: HTMLElement | null) => {
    if (!conversationTabs.reveal(entry.id)) setConversationRequest({ entry, control });
  };
  const documentPath = assistantFile(activeView, session) ?? "";
  const series = activeView?.series?.path;
  const shared = {
    messageGroups: (references: string[]) => messageGroups(client, series, references),
    client, request, list, submissions, setSubmissions, settingsRevision, onSettingsSaved: () => setSettingsRevision(value => value + 1),
    providerReadRevision: providerRevision, onProviderRecheck: () => setProviderRevision(value => value + 1), windowId, documentPath, folders,
    documentDirty: Boolean(session?.documentDirty || session?.draftActive),
  };
  const [firstMessage, setFirstMessage] = useState<PanelProps["firstMessage"] & { taken?: boolean }>();
  const start = {
    request, settingsRevision, starting: !!firstMessage || !!pendingStartSubmission(submissions),
    start(text: string, control: HTMLElement | null, transferred: () => void) {
      if (!open) { returnFocus.current = control; setOpen(true); }
      setFirstMessage({ text, control, take() {
        setFirstMessage(current => current && { ...current, taken: true });
      }, done(accepted) {
        if (accepted) transferred();
        setFirstMessage(undefined);
      } });
    },
  };
  const panel = {
    firstMessage: firstMessage?.taken ? undefined : firstMessage,
    ...shared, onViewing: setPanelViewing,
    conversationRequest, onConversationRequestConsumed: (control: HTMLElement | null) => {
      setConversationRequest(undefined);
      if (!open) { returnFocus.current = control; setOpen(true); }
    },
    roster: rosterSlot && { slot: rosterSlot, visible: rosterVisible,
      onDismiss: sidebar.overlay ? sidebar.dismiss : undefined,
      onOpen: (control: HTMLButtonElement) => {
        if (sidebar.overlay) sidebar.close();
        if (!open) {
          returnFocus.current = sidebar.overlay ? toggle.current : control;
          setOpen(true);
        }
      },
    },
    tabs: {
      release: conversationTabs.panelRelease,
      reveal: (id: string) => {
        if (!conversationTabs.tabOf(id)) return false;
        if (sidebar.overlay) sidebar.close();
        return conversationTabs.reveal(id);
      },
      has: (id: string) => !!conversationTabs.tabOf(id),
      open: (entry: AssistantConversationInfo, beside: boolean) => conversationTabs.openTab(entry, beside),
      besideDisabled: tabPlaces.besideDisabled,
      selected: conversationTabs.focusedTab?.entry.id,
      showAnswered: conversationTabs.showAnswered,
      onFocus: () => conversationTabs.focus("panel"),
    },
    onShown: setPanelShown, referenceRequest: handoff.referenceRequest, onReferenceConsumed: handoff.consumeReference, open,
  } satisfies Partial<PanelProps>;
  /** The window's part of a conversation tab's props. */
  const tabProps = (tab: ConversationTab & { visible: boolean; groupIndex: number }) => ({
    ...shared, tab, visible: tab.visible, groupIndex: tab.groupIndex,
    report, forget, register: conversationTabs.register,
    onFocus: () => conversationTabs.focus(tab.id),
    referenceRequest: tabReference?.tab === tab.id ? tabReference : undefined,
    onReferenceConsumed: (request: ReferenceRequest) => setTabReference(previous => previous === request ? undefined : previous),
  }) satisfies Partial<TabProps>;
  const notifications = available ? assistantNotifications(list.entries ?? [], list.seen, viewing,
    entry => openConversation(entry, notificationButton())) : [];
  return { start, list, status, working, readWorking, panel, notifications, openConversation, addToChat, dropToChat, setRosterSlot,
    tabs: conversationTabs, tabProps,
    providerRevision, settingsSaved: () => setSettingsRevision(value => value + 1),
    /** Each view checks its own provider again, as after Assistant settings closed. */
    recheckProviders: () => setProviderRevision(value => value + 1) };
}

/** The saved file the Assistant reads from a tab: a built-in viewer's or plugin screen's file, otherwise its document. */
export function assistantFile(view: ViewTab | undefined, session: { openedPath: string } | undefined): string | undefined {
  return (view ? checkedViewFile(view) : session?.openedPath) || undefined;
}

/**
 * The file of a view tab once a Host has checked it, wherever the file is: a plugin screen's file after its Host
 * observed it under the file policy, a built-in viewer's file because the viewer opened it through the Host.
 * The Host checks the path again when the message is sent.
 */
function checkedViewFile(view: ViewTab): string | undefined {
  if (!view.screen) return view.series?.path ?? view.pdf ?? view.html;
  const observed = view.currentFileRevision;
  return view.currentFile && observed?.path === view.currentFile && observed.revision !== null ? view.currentFile : undefined;
}

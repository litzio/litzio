import { useState, type ComponentProps, type MutableRefObject, type RefObject } from "react";
import { useHostClient } from "../host-context.tsx";
import { createAssistantRequest } from "../assistant-api.ts";
import { useAssistantReferenceHandoff } from "../assistant-reference-handoff.ts";
import { isScreenPath } from "../views/screen-path.ts";
import type { AssistantConversationInfo } from "../../shared/assistant.ts";
import type { AssistantPanel, AssistantLocalSubmission } from "./AssistantPanel.tsx";
import { useAssistantConversationList, windowButtonStatus, type ShownConversation, type ViewedConversation } from "./useAssistantConversationList.ts";
import { assistantNotifications } from "./assistant-notifications.ts";

type PanelProps = ComponentProps<typeof AssistantPanel>;

/**
 * The window's Assistant assembly: the conversation list and read marks, local submissions, settings revisions,
 * requests to open a conversation (roster, quick switch, notifications), "Add to chat", the active file the
 * Assistant reads and the Activity bar status (the title-strip button's in full screen). The window layout keeps the panel's opening, size and focus return.
 */
export function useAssistantWindow({ available, windowId, open, setOpen, returnFocus, toggle, commandOpen, sidebar, folders, activeScreen, session, notificationButton }: {
  available: boolean; windowId: string;
  /** The Assistant panel's opening and where closing it returns focus. */
  open: boolean; setOpen(open: boolean): void; returnFocus: MutableRefObject<HTMLElement | null>;
  /** The activity bar's Assistant item. */
  toggle: RefObject<HTMLButtonElement | null>;
  commandOpen: boolean;
  /** The sidebar shows the roster view; an overlay sidebar closes once a row opens the panel. */
  sidebar: { rosterShown: boolean; overlay: boolean; close(): void };
  folders: string[];
  /** The active tab's screen, when it is one. */
  activeScreen?: { currentFile?: string };
  /** The active tab's document session. */
  session?: { openedPath: string; documentDirty: boolean; draftActive: boolean };
  /** Where focus returns after a notification opens a conversation. */
  notificationButton(): HTMLButtonElement | null;
}) {
  const client = useHostClient();
  const request = createAssistantRequest(client);
  const [panelViewing, setPanelViewing] = useState<ViewedConversation>();
  // The transcripts this window shows to their end; read marks and notifications both use them.
  const viewing = panelViewing ? [panelViewing] : [];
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
  const status = panelShown ? windowButtonStatus(list.entries ?? [], list.seen, [panelShown.view], panelShown.history) : undefined;
  const { referenceRequest, addToChat, consumeReference } =
    useAssistantReferenceHandoff({ assistantReturn: returnFocus, setAssistantOpen: setOpen });
  /** Opens `entry` in the panel; focus returns to `control` when the panel closes. */
  const openConversation = (entry: AssistantConversationInfo, control: HTMLElement | null) => setConversationRequest({ entry, control });
  // A screen's file reaches the assistant only while one of the opened folders contains it.
  const screenFileInFolders = (path?: string) => path && isScreenPath(path, folders) ? path : undefined;
  const panel = {
    client, request, list, onViewing: setPanelViewing,
    conversationRequest, onConversationRequestConsumed: (control: HTMLElement | null) => {
      setConversationRequest(undefined);
      if (!open) { returnFocus.current = control; setOpen(true); }
    },
    roster: rosterSlot && { slot: rosterSlot, visible: rosterVisible,
      onDismiss: sidebar.overlay ? sidebar.close : undefined,
      onOpen: (control: HTMLButtonElement) => {
        if (sidebar.overlay) sidebar.close();
        if (!open) {
          returnFocus.current = sidebar.overlay ? toggle.current : control;
          setOpen(true);
        }
      },
    },
    windowId, onShown: setPanelShown, submissions, setSubmissions, settingsRevision, providerReadRevision: providerRevision,
    onProviderRecheck: () => setProviderRevision(value => value + 1), referenceRequest, onReferenceConsumed: consumeReference, open,
    documentPath: (activeScreen ? screenFileInFolders(activeScreen.currentFile) : session?.openedPath) ?? "", folders,
    documentDirty: Boolean(session?.documentDirty || session?.draftActive),
  } satisfies Partial<PanelProps>;
  const notifications = available ? assistantNotifications(list.entries ?? [], list.seen, viewing,
    entry => openConversation(entry, notificationButton())) : [];
  return { list, status, panel, notifications, openConversation, addToChat, setRosterSlot,
    providerRevision, settingsSaved: () => setSettingsRevision(value => value + 1) };
}

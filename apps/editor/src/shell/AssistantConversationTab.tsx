import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { MessageSquare } from "lucide-react";
import type { HostClient } from "../host-client.ts";
import type { createAssistantRequest } from "../assistant-api.ts";
import type { AssistantLocalSubmission } from "./useAssistantConversation.ts";
import type { useAssistantConversationList } from "./useAssistantConversationList.ts";
import type { ConversationTab, ConversationTabView } from "./conversation-tabs.ts";
import { AssistantActionError, AssistantConversationView, useAssistantConversationView } from "./AssistantConversationView.tsx";
import "./assistant.css";

/**
 * One conversation as an editor-group tab: the tab panel and its own conversation view. The tab has no header, history
 * list or width of its own; the editor group's tab row names it and closes, moves or shows it in full screen.
 */
export function AssistantConversationTab({ tab, visible, active, groupIndex, onFocus, register, onUnavailable, ...props }: {
  tab: ConversationTab; visible: boolean; active: boolean; groupIndex: number;
  onFocus(): void;
  register(conversationId: string, view: ConversationTabView): () => void;
  /** The conversation could not be resumed; the window closes the tab and shows `message`. */
  onUnavailable(tabId: string, message: string): void;
  client: HostClient; request: ReturnType<typeof createAssistantRequest>; list: ReturnType<typeof useAssistantConversationList>;
  submissions: AssistantLocalSubmission[]; setSubmissions: React.Dispatch<React.SetStateAction<AssistantLocalSubmission[]>>; settingsRevision: number;
  providerReadRevision: number; onProviderRecheck(): void; onTurnFinished(): void;
  onUndoChange(path: string, undo: () => Promise<unknown>): Promise<boolean>;
  onOpen(path: string, client: HostClient): Promise<void>;
  referenceRequest?: { path: string }; onReferenceConsumed(request: { path: string }): void;
  onSettings(): void; settingsDisabled?: boolean;
  windowId: string; documentPath: string; folders: string[];
}) {
  useTranslation();
  const container = useRef<HTMLDivElement>(null);
  const conversationId = tab.entry.id;
  const view = useAssistantConversationView({ ...props, open: visible, conversationId, onViewing: () => {}, container });
  const { conversation, setConversation, input, ready, resumeProblem } = view;
  useEffect(() => register(conversationId, {
    show: next => setConversation(previous => previous?.id === next.id ? next : previous),
    focus: () => input.current?.focus(),
  }), [register, conversationId, setConversation, input]);
  // A tab shows only its own conversation: when it cannot be resumed, the tab ends with the reason.
  useEffect(() => {
    if (ready && !conversation && resumeProblem) onUnavailable(tab.id, resumeProblem.message);
  }, [ready, conversation, resumeProblem]);
  return <div ref={container} className="shell-tab assistant-tab type-body" role="tabpanel" tabIndex={-1} id={`panel-${tab.id}`} aria-labelledby={`tab-${tab.id}`}
    hidden={!visible} inert={!visible} data-document-tab={tab.id} data-active={active ? "true" : "false"} data-group-index={groupIndex}
    data-testid="assistant-tab"
    onFocusCapture={onFocus} onPointerDownCapture={onFocus}
    onKeyDown={event => {
      if (event.defaultPrevented || view.comparing) return;
      // Focus can still be on a chip before the portalled popup autofocus runs.
      if (event.key === "Escape" && !event.nativeEvent.isComposing && view.choicesOpen) {
        event.preventDefault(); event.stopPropagation(); view.setChoicesOpen(null);
      }
    }}>
    <AssistantConversationView view={view} />
    {visible && view.errorNotice !== view.providerNotice ? <AssistantActionError view={view} portalContainer={container.current} /> : null}
  </div>;
}

/** Tab-row items for conversation tabs: the conversation's current title. */
export function conversationTabItems(tabs: readonly ConversationTab[], list: ReturnType<typeof useAssistantConversationList>) {
  return tabs.map(tab => {
    const title = list.entries?.find(candidate => candidate.id === tab.entry.id)?.title ?? tab.entry.title;
    return { id: tab.id, path: title, title, icon: <MessageSquare aria-hidden="true" /> };
  });
}

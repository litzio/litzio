import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { HostClient } from "../host-client.ts";
import type { createAssistantRequest } from "../assistant-api.ts";
import type { AiProvider } from "../../shared/assistant.ts";
import type { AssistantLocalSubmission } from "./useAssistantConversation.ts";
import type { MessageGroups } from "../timeseries/shown-groups.ts";
import type { ReferenceRequest } from "../assistant-reference-handoff.ts";
import { conversationState, type useAssistantConversationList, type ShownConversation, type ViewedConversation } from "./useAssistantConversationList.ts";
import { conversationStateLabel, StateMark } from "./AssistantHistory.tsx";
import type { ConversationTab, ConversationTabView } from "./conversation-tabs.ts";
import { AssistantActionError, AssistantConversationView, useAssistantConversationView } from "./AssistantConversationView.tsx";
import { AssistantContextLine } from "./AssistantContextLine.tsx";
import "./assistant.css";

/**
 * One conversation as an editor-group tab: the tab panel and its own conversation view. The tab has no header, history
 * list or width of its own; the editor group's tab row names it and closes, moves or shows it in full screen.
 */
export function AssistantConversationTab({ tab, visible, active, groupIndex, onFocus, report, forget, register, onUnavailable, documentDirty, ...props }: {
  tab: ConversationTab; visible: boolean; active: boolean; groupIndex: number;
  onFocus(): void;
  report(tabId: string, change: { viewing?: ViewedConversation; shown?: ShownConversation }): void;
  forget(tabId: string): void;
  register(conversationId: string, view: ConversationTabView): () => void;
  /** The conversation could not be resumed; the window closes the tab and shows `message`. */
  onUnavailable(tabId: string, message: string): void;
  client: HostClient; request: ReturnType<typeof createAssistantRequest>; list: ReturnType<typeof useAssistantConversationList>;
  submissions: AssistantLocalSubmission[]; setSubmissions: React.Dispatch<React.SetStateAction<AssistantLocalSubmission[]>>; settingsRevision: number;
  onSettingsSaved(): void; providerReadRevision: number; onProviderRecheck(): void; onTurnFinished(): void;
  onUndoChange(path: string, undo: () => Promise<unknown>): Promise<boolean>;
  onOpen(path: string, client: HostClient): Promise<void>;
  referenceRequest?: ReferenceRequest; onReferenceConsumed(request: ReferenceRequest): void;
  onSettings(provider?: AiProvider): void; settingsDisabled?: boolean;
  windowId: string; documentPath: string; messageGroups: MessageGroups; folders: string[]; documentDirty: boolean;
}) {
  useTranslation();
  const container = useRef<HTMLDivElement>(null);
  const conversationId = tab.entry.id;
  const onViewing = useCallback((viewing: ViewedConversation | undefined) => report(tab.id, { viewing }), [report, tab.id]);
  // A reopened tab starts with the text it had when it was closed.
  const view = useAssistantConversationView({ ...props, open: visible, conversationId, initialMessage: tab.draft, onViewing, container });
  const { conversation, setConversation, input, status, ready, resumeProblem, draft, message } = view;
  const unsent = useRef(message); unsent.current = message;
  const composer = useRef(draft); composer.current = draft;
  useEffect(() => { report(tab.id, { shown: { id: conversationId, visible, status } }); }, [report, tab.id, conversationId, visible, status]);
  useEffect(() => () => forget(tab.id), [forget, tab.id]);
  useEffect(() => register(conversationId, {
    show: next => setConversation(previous => previous?.id === next.id ? next : previous),
    focus: () => input.current?.focus(),
    draft: () => unsent.current,
    restore: text => {
      if (unsent.current.trim()) return false;
      composer.current.change(text, 0);
      return true;
    },
  }), [register, conversationId, setConversation, input]);
  // A failed tab with a draft or local send is still the only place to edit or retry it, as one that offers [Check again].
  useEffect(() => {
    if (ready && !conversation && resumeProblem && !resumeProblem.firstRunTimedOut && !message && !draft.references.length && !view.unresolved.length && !view.uploadingImages) onUnavailable(tab.id, resumeProblem.message);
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
    {/* The file this tab's messages carry: the document the window showed last. */}
    <AssistantContextLine documentPath={props.documentPath} folders={props.folders} documentDirty={documentDirty} />
    <AssistantConversationView view={view} />
    {visible && view.errorNotice !== view.providerNotice ? <AssistantActionError view={view} portalContainer={container.current} /> : null}
  </div>;
}

/** Tab-row items for conversation tabs: the conversation's current title and, in the icon slot, its roster state. */
export function conversationTabItems(tabs: readonly ConversationTab[], list: ReturnType<typeof useAssistantConversationList>) {
  return tabs.map(tab => {
    const entry = list.entries?.find(candidate => candidate.id === tab.entry.id);
    const state = entry ? conversationState(entry, list.seen) : undefined;
    const title = entry?.title ?? tab.entry.title;
    return { id: tab.id, path: title, title, state: state && conversationStateLabel(state),
      icon: <StateMark state={state} /> };
  });
}

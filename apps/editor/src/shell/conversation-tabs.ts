import { useCallback, useRef, useState } from "react";
import type { AssistantConversation, AssistantConversationInfo } from "../../shared/assistant.ts";
import type { EditorGroups } from "../document-tabs.ts";

const PREFIX = "conversation:";
/** The editor-group tab ID of a conversation. */
export const conversationTabId = (conversationId: string) => PREFIX + conversationId;
/** The conversation a tab ID names, when it is a conversation tab. */
export const tabConversation = (tabId: string | null | undefined) => tabId?.startsWith(PREFIX) ? tabId.slice(PREFIX.length) : undefined;

/**
 * A conversation opened as an editor-group tab; `entry` is how it was opened, the list keeps its current title.
 * `draft` is the unsent text a reopened tab starts with.
 */
export type ConversationTab = { id: string; entry: AssistantConversationInfo; draft?: string };
/**
 * What a mounted tab view offers the window: show a reply delivered elsewhere, take the keyboard focus, its unsent
 * text, and put kept text into its composer while that is empty (false when it already has text).
 */
export type ConversationTabView = { show(conversation: AssistantConversation): void; focus(): void; draft(): string; restore(text: string): boolean };

/**
 * Where the window's conversations are open. A conversation is open in one place only: the Assistant panel or one
 * editor-group tab. Choosing a conversation goes to its tab when it has one; opening it as a tab takes it from the
 * panel first. Tab navigation (groups, order, focus, full screen) stays with the window's editor groups.
 */
export function useConversationTabs({ navigation, focusOnly, place, select }: {
  navigation: EditorGroups;
  /** Full screen shows only the focused tab. */
  focusOnly: boolean;
  /** Places a tab in the focused group, or beside it; an open tab moves there. */
  place(tabId: string, beside: boolean): void;
  /** Activates an open tab. */
  select(tabId: string): void;
}) {
  const [tabs, setTabs] = useState<ConversationTab[]>([]);
  const views = useRef(new Map<string, ConversationTabView>());
  /** The panel lets go of a conversation; false while it cannot (an action of the panel is running). */
  const panelRelease = useRef<(conversationId: string) => boolean>(() => true);
  const [lastFocused, setLastFocused] = useState<"panel" | string>("panel");
  const placed = new Set(navigation.groups.flatMap(group => group.tabs));
  const focusedGroup = navigation.groups.find(group => group.id === navigation.focused);
  const open = tabs.filter(tab => placed.has(tab.id)).map(tab => {
    const groupIndex = navigation.groups.findIndex(group => group.tabs.includes(tab.id));
    const visible = focusOnly ? focusedGroup?.active === tab.id : navigation.groups[groupIndex]?.active === tab.id;
    return { ...tab, groupIndex, visible };
  });
  const tabOf = (conversationId: string) => open.find(tab => tab.entry.id === conversationId);
  const focusView = (conversationId: string) => requestAnimationFrame(() => views.current.get(conversationId)?.focus());
  /** Goes to the conversation's tab when it has one. */
  const reveal = (conversationId: string): boolean => {
    const tab = tabOf(conversationId);
    if (!tab) return false;
    select(tab.id);
    setLastFocused(tab.id);
    focusView(conversationId);
    return true;
  };
  /** Opens `entry` as a tab in the focused group or beside it. False when the panel cannot let go of it yet. */
  const openTab = (entry: AssistantConversationInfo, beside: boolean, draft?: string): boolean => {
    // An open tab is where the conversation is; "beside" moves it to the other group.
    if (!beside && reveal(entry.id)) return true;
    if (!panelRelease.current(entry.id)) return false;
    const id = conversationTabId(entry.id);
    const { title, provider, folders, createdAt, updatedAt } = entry;
    setTabs(previous => previous.some(tab => tab.id === id) ? previous
      : [...previous, { id, entry: { id: entry.id, title, provider, folders, createdAt, updatedAt }, draft }]);
    place(id, beside);
    setLastFocused(id);
    return true;
  };
  /** Forgets a tab the window closes; returns its conversation and unsent text for the closed-tab history. */
  const close = (tabId: string) => {
    const tab = tabs.find(candidate => candidate.id === tabId);
    setTabs(previous => previous.filter(candidate => candidate.id !== tabId));
    return tab && { entry: tab.entry, draft: views.current.get(tab.entry.id)?.draft() || undefined };
  };
  const register = useCallback((conversationId: string, view: ConversationTabView) => {
    views.current.set(conversationId, view);
    return () => { if (views.current.get(conversationId) === view) views.current.delete(conversationId); };
  }, []);
  /** The visible conversation view that last had the focus: a tab, or the panel. */
  const focusedTab = open.find(tab => tab.id === lastFocused && tab.visible);
  return {
    open, tabOf, reveal, openTab, close, register, panelRelease, focusedTab,
    /** Shows a reply that another view delivered (a roster answer) in the conversation's tab. */
    showAnswered: (conversation: AssistantConversation) => views.current.get(conversation.id)?.show(conversation),
    focus: (target: "panel" | string) => setLastFocused(target),
    focusView,
    /** Puts a closed tab's kept text into the open tab of its conversation; false when that composer has text. */
    restoreDraft: (conversationId: string, text: string) => views.current.get(conversationId)?.restore(text) ?? false,
  };
}

/**
 * The tab whose file the Assistant reads: the active tab, or while a conversation tab is active, the last other tab
 * that was active and is still open. A conversation beside a document therefore sends that document.
 */
export function useAssistantReadTab(activeId: string | null, navigation: EditorGroups): string | null {
  const last = useRef<string | null>(null);
  if (!tabConversation(activeId)) last.current = activeId;
  const id = last.current;
  return id && navigation.groups.some(group => group.tabs.includes(id)) ? id : null;
}

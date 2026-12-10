import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import type { AssistantConversationInfo, AssistantConversationListEntry } from "../../shared/assistant.ts";
import { Button } from "@/components/ui/button.tsx";
import { ContextMenu } from "@/components/ui/context-menu.tsx";
import { PanelHeader } from "@/components/ui/panel-header.tsx";
import { i18n } from "../i18n.ts";
import { activityLine, conversationActions, ConversationMenu, RenameConversation, StateMark } from "./AssistantHistory.tsx";
import { conversationState, type SeenTurns } from "./useAssistantConversationList.ts";

/** The Sidebar's Assistant view: every conversation not archived, in Host order, each row showing its own state. */
export function AssistantRoster({ entries, seen, selected, pending, onDismiss, onNew, onResume, archiveUnavailable, onRename, onArchive }: {
  entries: AssistantConversationListEntry[] | null; seen: SeenTurns; selected?: string;
  pending: boolean;
  onDismiss?(): void;
  onNew(control: HTMLButtonElement): void;
  onResume(entry: AssistantConversationInfo, control: HTMLButtonElement): void;
  archiveUnavailable(entry: AssistantConversationListEntry): string | undefined;
  onRename(entry: AssistantConversationInfo, title: string): Promise<void>;
  onArchive(entry: AssistantConversationInfo, archived: boolean, control: HTMLElement | null): Promise<void>;
}) {
  const newButton = useRef<HTMLButtonElement>(null);
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const [renaming, setRenaming] = useState<AssistantConversationInfo>();
  const renameReturn = useRef<HTMLElement | null>(null);
  const pendingFocus = useRef<{ moved: string; neighbors: AssistantConversationListEntry[] }>(undefined);
  const listed = (entries ?? []).filter(entry => !entry.archivedAt);
  useEffect(() => {
    const focus = pendingFocus.current;
    if (!focus || pending) return;
    pendingFocus.current = undefined;
    if (rows.current.has(focus.moved)) return;
    const neighbor = focus.neighbors.find(entry => rows.current.has(entry.id));
    (neighbor ? rows.current.get(neighbor.id) : newButton.current)?.focus();
  });
  const newTitle = i18n.t("New conversation");
  return <div className="assistant-roster" data-testid="assistant-roster"
    onKeyDown={event => {
      if (onDismiss && event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing &&
          event.currentTarget.contains(event.target as Node)) {
        event.preventDefault(); event.stopPropagation(); onDismiss();
      }
    }}>
    <PanelHeader title={i18n.t("Assistant")} actions={<Button ref={newButton} variant="ghost" size="icon-sm" title={newTitle} aria-label={newTitle}
      disabled={pending} onClick={event => onNew(event.currentTarget)}><Plus aria-hidden="true" /></Button>} />
    <div className="assistant-roster-list">
      {entries && !listed.length ? <p className="type-helper">{i18n.t("No conversations yet.")}</p> : null}
      {listed.map((entry, index) => {
        const state = conversationState(entry, seen);
        const activity = state && entry.activity ? activityLine(state, entry.activity.summary) : "";
        const actions = conversationActions(false, archiveUnavailable(entry), () => {
          renameReturn.current = rows.current.get(entry.id) ?? null;
          setRenaming(entry);
        }, () => {
          pendingFocus.current = { moved: entry.id, neighbors: [...listed.slice(index + 1), ...listed.slice(0, index).reverse()] };
          void onArchive(entry, true, rows.current.get(entry.id) ?? null);
        });
        return <ContextMenu key={entry.id} actions={actions} disabled={pending} trigger={<div className="assistant-history-row">
          <Button ref={row => { if (row) rows.current.set(entry.id, row); else rows.current.delete(entry.id); }}
            className="sidebar-tree-item assistant-roster-open" variant="ghost" disabled={pending}
            aria-current={selected === entry.id ? "page" : undefined} onClick={event => onResume(entry, event.currentTarget)}>
            <StateMark state={state} />
            <span className="sidebar-tree-name" title={entry.title}>{entry.title}</span>
            {activity ? <span className="assistant-history-activity type-helper" title={activity}>{activity}</span> : null}
          </Button>
          <ConversationMenu title={entry.title} actions={actions} pending={pending} />
        </div>} />;
      })}
    </div>
    {renaming ? <RenameConversation entry={renaming} returnFocus={renameReturn}
      onRename={title => onRename(renaming, title)} onClose={() => setRenaming(undefined)} /> : null}
  </div>;
}

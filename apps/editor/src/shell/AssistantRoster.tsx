import { useEffect, useId, useRef, useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import type { AssistantConversationInfo, AssistantConversationListEntry } from "../../shared/assistant.ts";
import { Button } from "@/components/ui/button.tsx";
import { ContextMenu } from "@/components/ui/context-menu.tsx";
import { i18n } from "../i18n.ts";
import { activityLine, conversationActions, ConversationMenu, RenameConversation, StateMark } from "./AssistantHistory.tsx";
import { conversationState, type SeenTurns } from "./useAssistantConversationList.ts";

export function groupAssistantRoster(entries: readonly AssistantConversationListEntry[], seen: SeenTurns) {
  const waiting: AssistantConversationListEntry[] = [], failed: AssistantConversationListEntry[] = [];
  const working: AssistantConversationListEntry[] = [], recent: AssistantConversationListEntry[] = [];
  for (const entry of entries) {
    if (entry.archivedAt) continue;
    switch (conversationState(entry, seen)) {
      case "waiting": waiting.push(entry); break;
      case "failed": failed.push(entry); break;
      case "working": working.push(entry); break;
      default: if (recent.length < 5) recent.push(entry);
    }
  }
  return [
    { label: "Waiting for you", entries: [...waiting, ...failed] },
    { label: "Assistant work in progress", entries: working },
    { label: "Recent", entries: recent },
  ] as const;
}

export function AssistantRoster({ entries, seen, selected, expanded, pending, onToggle, onDismiss, onNew, onResume, archiveUnavailable, onRename, onArchive }: {
  entries: AssistantConversationListEntry[] | null; seen: SeenTurns; selected?: string;
  expanded: boolean; pending: boolean;
  onToggle(): void; onDismiss?(): void;
  onNew(control: HTMLButtonElement): void;
  onResume(entry: AssistantConversationInfo, control: HTMLButtonElement): void;
  archiveUnavailable(entry: AssistantConversationListEntry): string | undefined;
  onRename(entry: AssistantConversationInfo, title: string): Promise<void>;
  onArchive(entry: AssistantConversationInfo, archived: boolean, control: HTMLElement | null): Promise<void>;
}) {
  const id = useId();
  const disclosure = useRef<HTMLButtonElement>(null);
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const [renaming, setRenaming] = useState<AssistantConversationInfo>();
  const renameReturn = useRef<HTMLElement | null>(null);
  const pendingFocus = useRef<{ moved: string; neighbors: AssistantConversationListEntry[] }>(undefined);
  const groups = groupAssistantRoster(entries ?? [], seen);
  const listed = groups.flatMap(group => group.entries);
  useEffect(() => {
    const focus = pendingFocus.current;
    if (!focus || pending) return;
    pendingFocus.current = undefined;
    if (rows.current.has(focus.moved)) return;
    const neighbor = focus.neighbors.find(entry => rows.current.has(entry.id));
    (neighbor ? rows.current.get(neighbor.id) : disclosure.current)?.focus();
  });
  const title = i18n.t("Assistant");
  const newTitle = i18n.t("New conversation");
  const toggleTitle = i18n.t(expanded ? "Collapse Assistant roster" : "Expand Assistant roster");
  return <section className="assistant-roster" aria-labelledby={id + "-title"} data-testid="assistant-roster"
    onKeyDown={event => {
      if (onDismiss && event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing &&
          event.currentTarget.contains(event.target as Node)) {
        event.preventDefault(); event.stopPropagation(); onDismiss();
      }
    }}>
    <div className="sidebar-folder-header">
      <div className="sidebar-folder-name assistant-roster-title">
        <span className="sidebar-tree-chevron">
          <Button ref={disclosure} variant="ghost" size="icon-xs" className="sidebar-folder-toggle"
            aria-label={toggleTitle} title={toggleTitle} aria-expanded={expanded} aria-controls={id}
            onClick={onToggle}><ChevronRight aria-hidden="true" /></Button>
        </span>
        <h2 id={id + "-title"} className="sidebar-tree-name type-section-title" onClick={event => {
          if (event.detail <= 1) onToggle();
        }}>{title}</h2>
      </div>
      <Button variant="ghost" size="icon-xs" title={newTitle} aria-label={newTitle} disabled={pending}
        onClick={event => onNew(event.currentTarget)}><Plus aria-hidden="true" /></Button>
    </div>
    <div className="assistant-roster-list" id={id} hidden={!expanded}>
      {entries && !listed.length ? <p className="type-helper">{i18n.t("No conversations yet.")}</p> : null}
      {groups.flatMap(group => !group.entries.length ? [] : [
        <h3 className="type-group-title assistant-roster-group" key={group.label}>{i18n.t(group.label)}</h3>,
        ...group.entries.map(entry => {
          const state = conversationState(entry, seen);
          const activity = state && entry.activity ? activityLine(state, entry.activity.summary) : "";
          const actions = conversationActions(false, archiveUnavailable(entry), () => {
            renameReturn.current = rows.current.get(entry.id) ?? null;
            setRenaming(entry);
          }, () => {
            const index = listed.indexOf(entry);
            pendingFocus.current = { moved: entry.id, neighbors: [...listed.slice(index + 1), ...listed.slice(0, index).reverse()] };
            void onArchive(entry, true, rows.current.get(entry.id) ?? null);
          });
          // Keep one keyed row across group changes so the menu retains its React state.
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
        }),
      ])}
    </div>
    {renaming ? <RenameConversation entry={renaming} returnFocus={renameReturn}
      onRename={title => onRename(renaming, title)} onClose={() => setRenaming(undefined)} /> : null}
  </section>;
}

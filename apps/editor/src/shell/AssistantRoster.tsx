import { PanelScroll } from "../components/ui/scrollbar.tsx";
import { useEffect, useRef, useState } from "react";
import { AppWindow, PanelRightOpen, Plus } from "lucide-react";
import type { AssistantConversationInfo, AssistantConversationListEntry, AssistantUserInput, AssistantUserInputAnswers } from "../../shared/assistant.ts";
import { Button } from "@/components/ui/button.tsx";
import { ContextMenu } from "@/components/ui/context-menu.tsx";
import { PanelHeader } from "@/components/ui/panel-header.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip.tsx";
import { i18n } from "../i18n.ts";
import { activityLine, conversationActions, ConversationMenu, RenameConversation, StateMark, WorkflowConversationTooltip } from "./AssistantHistory.tsx";
import { conversationState, type SeenTurns } from "./useAssistantConversationList.ts";

/** A listed request the row answers with one press: one question with two to four choices, not secret (the Host lists no permissions).
 * Anything else is answered in the conversation. */
export function rosterChoices(entry: AssistantConversationListEntry) {
  const input = entry.activity?.status === "waitingForUser" ? entry.activity.userInput : undefined;
  const question = input?.questions.length === 1 ? input.questions[0]! : undefined;
  if (!input || !question || question.isSecret || !question.options || question.options.length < 2 || question.options.length > 4) return;
  return { input, question, options: question.options };
}

/** The Sidebar's Assistant view: every conversation not archived, in Host order, each row showing its own state. */
export function AssistantRoster({ entries, seen, selected, pending, onDismiss, onNew, onResume, archiveUnavailable, onRename, onArchive, onAnswer, onOpenTab, besideDisabled }: {
  entries: AssistantConversationListEntry[] | null; seen: SeenTurns; selected?: string;
  pending: boolean;
  onDismiss?(): void;
  onNew(control: HTMLButtonElement): void;
  onResume(entry: AssistantConversationInfo, control: HTMLButtonElement): void;
  archiveUnavailable(entry: AssistantConversationListEntry): string | undefined;
  onRename(entry: AssistantConversationInfo, title: string): Promise<void>;
  onArchive(entry: AssistantConversationInfo, archived: boolean, control: HTMLElement | null): Promise<void>;
  /** Delivers the answer and reads the list again; a refusal shows its reason at `row`. */
  onAnswer(entry: AssistantConversationInfo, question: AssistantUserInput, answers: AssistantUserInputAnswers, row: HTMLElement | null): Promise<void>;
  /** Opens the conversation as an editor-group tab, in the focused group or beside it. */
  onOpenTab(entry: AssistantConversationInfo, beside: boolean): void;
  besideDisabled: boolean;
}) {
  const newButton = useRef<HTMLButtonElement>(null);
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const [renaming, setRenaming] = useState<AssistantConversationInfo>();
  const renameReturn = useRef<HTMLElement | null>(null);
  const pendingFocus = useRef<{ moved: string; neighbors: AssistantConversationListEntry[]; stay?: boolean }>(undefined);
  // Conversations whose answer is on its way; their choices wait for the Host's reply.
  const [answering, setAnswering] = useState<ReadonlySet<string>>(() => new Set());
  const answerLock = useRef(new Set<string>());
  const listed = (entries ?? []).filter(entry => !entry.archivedAt);
  useEffect(() => {
    const focus = pendingFocus.current;
    if (!focus || pending && !focus.stay) return;
    pendingFocus.current = undefined;
    // An answered row stays listed and takes the focus its pressed choice had.
    if (rows.current.has(focus.moved)) { if (focus.stay) rows.current.get(focus.moved)!.focus(); return; }
    const neighbor = focus.neighbors.find(entry => rows.current.has(entry.id));
    (neighbor ? rows.current.get(neighbor.id) : newButton.current)?.focus();
  });
  const answerWith = (entry: AssistantConversationListEntry, index: number, input: AssistantUserInput, answers: AssistantUserInputAnswers, control: HTMLElement) => {
    if (answerLock.current.has(entry.id)) return;
    answerLock.current.add(entry.id);
    // A pointer press leaves focus where the user was working; a keyboard press moves on from the vanishing choice.
    const focused = control.ownerDocument.activeElement === control, roster = control.closest(".assistant-roster");
    setAnswering(previous => new Set(previous).add(entry.id));
    void onAnswer(entry, input, answers, rows.current.get(entry.id) ?? null).finally(() => {
      answerLock.current.delete(entry.id);
      // Focus the user moved elsewhere while waiting stays there.
      const active = control.ownerDocument.activeElement;
      if (focused && (!active || active === control.ownerDocument.body || roster?.contains(active))) pendingFocus.current = { moved: entry.id, neighbors: [...listed.slice(index + 1), ...listed.slice(0, index).reverse()], stay: true };
      setAnswering(previous => { const next = new Set(previous); next.delete(entry.id); return next; });
    });
  };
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
    <PanelScroll viewport={<div className="assistant-roster-list" />}>
      {entries && !listed.length ? <p className="type-helper">{i18n.t("No conversations yet.")}</p> : null}
      {listed.map((entry, index) => {
        const state = conversationState(entry, seen);
        const activity = state && entry.activity ? activityLine(state, entry.activity.summary) : "";
        const choices = rosterChoices(entry);
        const actions = [
          { id: "open-tab", group: "open", label: i18n.t("Open as tab"), icon: <AppWindow aria-hidden="true" />, run: () => onOpenTab(entry, false) },
          { id: "open-beside", group: "open", label: i18n.t("Open to the side"), icon: <PanelRightOpen aria-hidden="true" />, disabled: besideDisabled, run: () => onOpenTab(entry, true) },
          ...conversationActions(false, archiveUnavailable(entry), () => {
          renameReturn.current = rows.current.get(entry.id) ?? null;
          setRenaming(entry);
        }, () => {
          pendingFocus.current = { moved: entry.id, neighbors: [...listed.slice(index + 1), ...listed.slice(0, index).reverse()] };
          void onArchive(entry, true, rows.current.get(entry.id) ?? null);
        }).map(action => ({ ...action, group: "edit" }))];
        return <ContextMenu key={entry.id} actions={actions} disabled={pending} trigger={<div className="assistant-history-row">
          <WorkflowConversationTooltip entry={entry} side="right">
            <Button ref={row => { if (row) rows.current.set(entry.id, row); else rows.current.delete(entry.id); }}
              className="sidebar-tree-item assistant-roster-open" variant="ghost" disabled={pending}
              aria-current={selected === entry.id ? "page" : undefined} onClick={event => onResume(entry, event.currentTarget)}>
              <StateMark state={state} />
              <span className="sidebar-tree-name" title={entry.workflow ? undefined : entry.title}>{entry.title}</span>
              {activity ? <span className="assistant-history-activity type-helper" title={activity}>{activity}</span> : null}
            </Button>
          </WorkflowConversationTooltip>
          <ConversationMenu title={entry.title} actions={actions} pending={pending} />
          {choices ? <div className="assistant-roster-answers" role="group" aria-label={choices.question.question}>
            {choices.options.map((option, choice) => {
              const button = <Button key={choice} type="button" variant="outline" size="sm" disabled={answering.has(entry.id)}
                aria-label={i18n.t("{{answer}} (answer {{conversation}})", { answer: option.label, conversation: entry.title })}
                onMouseDown={event => { if (event.button === 0) event.preventDefault(); }}
                onClick={event => answerWith(entry, index, choices.input, { [choices.question.id]: { answers: [option.label] } }, event.currentTarget)}>
                {option.label}
              </Button>;
              return option.description ? <Tooltip key={choice}><TooltipTrigger render={button} /><TooltipContent>{option.description}</TooltipContent></Tooltip> : button;
            })}
          </div> : null}
        </div>} />;
      })}
    </PanelScroll>
    {renaming ? <RenameConversation entry={renaming} returnFocus={renameReturn}
      onRename={title => onRename(renaming, title)} onClose={() => setRenaming(undefined)} /> : null}
  </div>;
}

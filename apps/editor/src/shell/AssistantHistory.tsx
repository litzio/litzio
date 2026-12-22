import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { Archive, ArchiveRestore, Ellipsis, MessageSquare, Pencil } from "lucide-react";
import { ASSISTANT, type AiProvider, type AssistantConversationInfo, type AssistantConversationListEntry } from "../../shared/assistant.ts";
import { Status } from "@/components/ui/status.tsx";
import type { ConversationState } from "./useAssistantConversationList.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { ContextMenu, type ContextMenuAction } from "@/components/ui/context-menu.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { FieldError } from "../ui/primitives.tsx";
import { i18n } from "../i18n.ts";

export const pathName = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).at(-1) || path;
/** Product names, not translated; a stored record without a provider is Codex. */
export const providerLabel = (provider: AiProvider | undefined) => provider === "copilot" ? "GitHub Copilot" : provider === "ollama" ? "Ollama" : "Codex";
/** The order a person chooses a provider in, in Settings and the panel. */
export const PROVIDER_CHOICES: readonly AiProvider[] = ["copilot", "codex", "ollama"];
/** One line that tells the providers apart where a person chooses one. */
export const providerDescription = (provider: AiProvider) => i18n.t(provider === "copilot" ? "Uses your GitHub account."
  : provider === "codex" ? "Uses your ChatGPT account." : "Uses models pulled into Ollama. For advanced users.");

const STATE_LABEL = { waiting: "Needs your attention", failed: "Failed", working: "Working…", unread: "Completed (unread)" } as const;
export const conversationStateLabel = (state: ConversationState) => i18n.t(STATE_LABEL[state]);
export function WorkflowConversationTooltip({ entry, side = "left", children }: {
  entry: AssistantConversationInfo; side?: "left" | "right"; children: ReactElement;
}) {
  if (!entry.workflow) return children;
  const { workflowName, stepId, runId } = entry.workflow;
  return <Tooltip><TooltipTrigger render={children} />
    <TooltipContent side={side}>{i18n.t("Workflow {{name}} · step {{step}} · run {{run}}", { name: workflowName, step: stepId, run: runId })}</TooltipContent>
  </Tooltip>;
}
/** Host work names in the activity line; other activity text (questions, answers, errors, tool names) shows as received. */
const WORK_NAMES = new Set(["Run command", "Edit files", "Search", "Tool", "Plan"]);
export function activityLine(state: ConversationState, summary: string) {
  if (state === "failed") return summary ? i18n.t("Failed · {{reason}}", { reason: summary }) : i18n.t("Failed");
  return state === "working" && WORK_NAMES.has(summary) ? i18n.t(summary, { defaultValue: summary }) : summary;
}
/** One slot for the conversation icon or its current status. */
export function StateMark({ state }: { state: ConversationState | undefined }) {
  if (!state) return <span className="assistant-history-mark" aria-hidden="true"><MessageSquare aria-hidden="true" /></span>;
  const label = conversationStateLabel(state);
  // A failed row names the state in its visible activity line.
  return <Tooltip><TooltipTrigger render={<span className="assistant-history-mark" data-state={state} />}>
    <Status variant="plain" tone={state === "waiting" ? "warning" : state === "failed" ? "error" : state === "working" ? "progress" : "neutral"}
      label={state === "failed" ? null : <span className="sr-only">{label}</span>} />
  </TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>;
}

/** The history list the Assistant panel shows instead of the transcript; the panel owns the Host requests. */
export function AssistantHistory({ entries, state, pending, archiveUnavailable, onResume, onRename, onArchive }: {
  entries: AssistantConversationListEntry[]; pending: boolean;
  /** The row's shown state; the list stays in the Host order. */
  state(entry: AssistantConversationListEntry): ConversationState | undefined;
  /** Why the row cannot be archived now; the Host makes the same check. */
  archiveUnavailable(entry: AssistantConversationListEntry): string | undefined;
  onResume(entry: AssistantConversationInfo, control: HTMLButtonElement): void;
  /** Rejects with the Host reason so the rename form can keep the entered name. */
  onRename(entry: AssistantConversationInfo, title: string): Promise<void>;
  onArchive(entry: AssistantConversationInfo, archived: boolean, control: HTMLElement | null): Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const [renaming, setRenaming] = useState<AssistantConversationInfo>();
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const searchInput = useRef<HTMLInputElement>(null);
  const renameReturn = useRef<HTMLElement | null>(null);
  const pendingFocus = useRef<{ moved: string; next?: string }>(undefined);
  const query = search.trim().toLocaleLowerCase();
  const listed = entries.filter(entry => !!entry.archivedAt === archived);
  const matches = listed.filter(entry => !query || entry.title.toLocaleLowerCase().includes(query) ||
    entry.folders.some(folder => pathName(folder).toLocaleLowerCase().includes(query)));
  useEffect(() => {
    const focus = pendingFocus.current;
    if (!focus || pending) return;
    pendingFocus.current = undefined;
    // A failed request keeps the row; otherwise its menu trigger is gone, so keep keyboard users in the list.
    if (matches.some(entry => entry.id === focus.moved)) return;
    const target = (focus.next ? rows.current.get(focus.next) : undefined) ?? searchInput.current;
    target?.focus();
  });
  const empty = query && listed.length ? "No matching conversations" : archived ? "No archived conversations" : "No conversations yet.";
  return <div className="assistant-history">
    <div className="assistant-history-header">
      <h3 className="type-item-name">{i18n.t("Conversation history")}</h3>
      <Button type="button" variant="ghost" size="sm" className="top-bar-toggle" aria-pressed={archived} disabled={pending} onClick={() => setArchived(value => !value)}>
        <Archive aria-hidden="true" />{i18n.t("Archived")}</Button>
    </div>
    <Input ref={searchInput} aria-label={i18n.t("Search conversation history")} className="assistant-history-search" placeholder={i18n.t("Title or folder name")} value={search} disabled={pending} onChange={event => setSearch(event.target.value)} />
    {!matches.length ? <p>{i18n.t(empty)}</p> : matches.map((entry, index) => {
      const unavailable = archiveUnavailable(entry);
      const shown = state(entry), activity = shown && entry.activity ? activityLine(shown, entry.activity.summary) : "";
      const move = () => {
        pendingFocus.current = { moved: entry.id, next: (matches[index + 1] ?? matches[index - 1])?.id };
        void onArchive(entry, !archived, rows.current.get(entry.id) ?? null);
      };
      const actions = conversationActions(archived, unavailable, () => {
        renameReturn.current = rows.current.get(entry.id) ?? null;
        setRenaming(entry);
      }, move);
      return <ContextMenu key={entry.id} actions={actions} disabled={pending} trigger={<div className="assistant-history-row">
        <WorkflowConversationTooltip entry={entry}>
          <Button ref={row => { if (row) rows.current.set(entry.id, row); else rows.current.delete(entry.id); }} className="assistant-history-open" variant="ghost" disabled={pending} onClick={event => onResume(entry, event.currentTarget)}>
            <StateMark state={shown} />
            <strong className="type-item-name">{entry.title}</strong>
            {activity ? <span className="assistant-history-activity type-helper" title={activity}>{activity}</span> : null}
            <span className="type-helper"><time dateTime={new Date(entry.updatedAt).toISOString()}>{new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" }).format(entry.updatedAt)}</time>{" · "}{providerLabel(entry.provider)}</span>
            {entry.folders.length ? <small className="type-helper" title={entry.folders.join("\n")}>{entry.folders.map(pathName).join(" · ")}</small> : null}
          </Button>
        </WorkflowConversationTooltip>
        <ConversationMenu title={entry.title} actions={actions} pending={pending} />
      </div>} />;
    })}
    {renaming ? <RenameConversation entry={renaming} returnFocus={renameReturn} onRename={title => onRename(renaming, title)} onClose={() => setRenaming(undefined)} /> : null}
  </div>;
}

export function conversationActions(archived: boolean, unavailable: string | undefined, rename: () => void, move: () => void): ContextMenuAction[] {
  return [
    { id: "rename", label: i18n.t("Rename…"), icon: <Pencil aria-hidden="true" />, run: rename },
    archived ? { id: "unarchive", label: i18n.t("Unarchive"), icon: <ArchiveRestore aria-hidden="true" />, run: move }
      : { id: "archive", label: i18n.t("Archive"), icon: <Archive aria-hidden="true" />, disabled: !!unavailable, disabledReason: unavailable, run: move },
  ];
}

export function ConversationMenu({ title, actions, pending }: { title: string; actions: ContextMenuAction[]; pending: boolean }) {
  return <DropdownMenu>
    <DropdownMenuTrigger disabled={pending} render={<Button className="assistant-history-menu" variant="ghost" size="icon-xs" aria-label={i18n.t("More actions for {{name}}", { name: title })} />}><Ellipsis /></DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      {actions.map((action, index) => {
        // Groups are separated as in the row's ContextMenu.
        const separator = index > 0 && action.group !== actions[index - 1]!.group ? <DropdownMenuSeparator key={`${action.id}-separator`} /> : null;
        const item = <DropdownMenuItem key={action.id} aria-disabled={action.disabled || undefined}
          disabled={action.disabled && !action.disabledReason} closeOnClick={!action.disabled}
          className={action.disabledReason ? "opacity-50" : undefined}
          onClick={() => { if (!action.disabled) action.run?.(); }}>{action.icon}{action.label}</DropdownMenuItem>;
        return [separator, action.disabledReason ? <Tooltip key={action.id}><TooltipTrigger render={item} /><TooltipContent>{action.disabledReason}</TooltipContent></Tooltip> : item];
      })}
    </DropdownMenuContent>
  </DropdownMenu>;
}

/** Follows the Explorer file rename form; the Host trims and checks the same limit. */
export function RenameConversation({ entry, returnFocus, onRename, onClose }: {
  entry: AssistantConversationInfo; returnFocus: { current: HTMLElement | null }; onRename(title: string): Promise<void>; onClose(): void;
}) {
  const [name, setName] = useState(entry.title);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const submit = async () => {
    if (pending || !name.trim()) return;
    setPending(true); setError("");
    try { await onRename(name); onClose(); }
    catch (cause) { setError(i18n.t((cause as Error).message, { defaultValue: (cause as Error).message })); }
    finally { setPending(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
    <DialogContent showCloseButton={false} initialFocus={input} finalFocus={() => returnFocus.current ?? true} aria-busy={pending || undefined}>
      <form className="grid gap-3" onSubmit={event => { event.preventDefault(); void submit(); }}>
        <DialogHeader><DialogTitle>{i18n.t("Rename conversation")}</DialogTitle></DialogHeader>
        <label className="form-field"><span>{i18n.t("Conversation name")}</span>
          <Input ref={input} aria-invalid={!!error} aria-describedby={error ? errorId : undefined}
            value={name} maxLength={ASSISTANT.conversationTitleLimit} onFocus={event => event.currentTarget.select()} disabled={pending}
            onChange={event => { setName(event.target.value); setError(""); }} /></label>
        <FieldError id={errorId}>{error}</FieldError>
        <DialogFooter><Button type="button" size="sm" variant="outline" disabled={pending} onClick={onClose}>{i18n.t("Cancel")}</Button>
          <Button type="submit" size="sm" disabled={pending || !name.trim()}>{i18n.t("Rename")}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

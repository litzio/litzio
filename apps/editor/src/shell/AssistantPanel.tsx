import { createPortal } from "react-dom";
import { useNotifications } from "@/components/ui/notification-center.tsx";
import { AssistantRoster } from "./AssistantRoster.tsx";
import type { HostClient } from "../host-client.ts";
import type { createAssistantRequest } from "../assistant-api.ts";
import { PanelResize } from "./PanelResize.tsx";
import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { Plus, History, ExternalLink, FolderOpen, Ellipsis, X, AppWindow, PanelRightOpen } from "lucide-react";
import type { AiProvider, AssistantConversation, AssistantConversationInfo, AssistantHistoryNotice, AssistantUserInput, AssistantUserInputAnswers } from "../../shared/assistant.ts";
import { Button } from "@/components/ui/button.tsx";
import { PanelHeader } from "@/components/ui/panel-header.tsx";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip.tsx";
import { i18n } from "../i18n.ts";
import { brand } from "../../../../brand.ts";
import "./assistant.css";
import { AssistantHistory } from "./AssistantHistory.tsx";
import { AssistantContextLine } from "./AssistantContextLine.tsx";
import { errorText, type AssistantLocalSubmission } from "./useAssistantConversation.ts";
import type { MessageGroups } from "../timeseries/shown-groups.ts";
import type { ReferenceRequest } from "../assistant-reference-handoff.ts";
import { AssistantActionError, AssistantConversationView, useAssistantConversationView } from "./AssistantConversationView.tsx";
import { conversationState, type useAssistantConversationList, type ViewedConversation, type AssistantButtonStatus, type ShownConversation } from "./useAssistantConversationList.ts";

const widthKey = `${brand.storagePrefix}.assistantWidth`;
export function assistantWidth() { try { const value = Number(localStorage.getItem(widthKey)); return value >= 340 && value <= 560 ? value : undefined; } catch { return undefined; } }
export function rememberAssistantWidth(value: number) { try { localStorage.setItem(widthKey, String(value)); } catch { /* Width remains usable for this page. */ } }

export type { AssistantLocalSubmission };
export type { AssistantButtonStatus };

function historyNoticeText(notice: AssistantHistoryNotice) {
  switch (notice.kind) {
    case "restored": return i18n.t("There was a problem with the Assistant conversation list file, so the earlier list was restored. Recent changes may be missing.");
    case "emptied": return i18n.t("The Assistant conversation list file was damaged, so the list starts empty. The damaged file was kept.");
    case "skipped": return i18n.t("{{count}} unreadable conversations were left out of the list. The original records are kept.", { count: notice.count });
  }
}

type Props = {
  client: HostClient; request: ReturnType<typeof createAssistantRequest>; list: ReturnType<typeof useAssistantConversationList>;
  onViewing(viewing: ViewedConversation | undefined): void;
  roster: { slot: HTMLDivElement; visible: boolean; onDismiss?(): void; onOpen(control: HTMLButtonElement): void } | null;
  submissions: AssistantLocalSubmission[]; setSubmissions: Dispatch<SetStateAction<AssistantLocalSubmission[]>>; settingsRevision: number; open: boolean; overlay: boolean; width: number | undefined; onWidth(value: number): void; onClose(byKey?: boolean): void; onSettings(provider?: AiProvider): void; settingsDisabled?: boolean;
  onSettingsSaved(): void; providerReadRevision: number; onProviderRecheck(): void;
  onTurnFinished(): void;
  /** What the panel shows, for the window's Assistant status; `history` while the history list covers the transcript. */
  onShown(shown: { view: ShownConversation; history: boolean } | undefined): void;
  onUndoChange(path: string, undo: () => Promise<unknown>): Promise<boolean>;
  onOpen(path: string, client: HostClient): Promise<void>;
  referenceRequest?: ReferenceRequest;
  onReferenceConsumed(request: ReferenceRequest): void;
  firstMessage?: { text: string; done(accepted: boolean): void };
  conversationRequest?: { entry: Pick<AssistantConversationInfo, "id" | "provider">; control: HTMLElement | null };
  onConversationRequestConsumed(control: HTMLElement | null): void;
  /** The window's conversation tabs: a conversation open in a tab is chosen there, and opening one as a tab takes it from the panel. */
  tabs: {
    /** Set by the panel: lets go of the conversation it shows; false while one of its actions runs. */
    release: MutableRefObject<(conversationId: string) => boolean>;
    reveal(conversationId: string): boolean;
    /** The conversation is open in a tab of this window. */
    has(conversationId: string): boolean;
    open(entry: AssistantConversationInfo, beside: boolean): boolean;
    besideDisabled: boolean;
    /** The roster's selection when a tab view had the focus last. */
    selected?: string;
    showAnswered(conversation: AssistantConversation): void;
    onFocus(): void;
  };
  windowId: string; documentPath: string; messageGroups: MessageGroups; folders: string[]; documentDirty: boolean };

/**
 * A concrete shell surface; it does not introduce a plugin contribution API. The panel owns its frame (header, width,
 * context line), the conversation history list and the roster, and which conversation its one view shows.
 */
export function AssistantPanel({ client, request, list, onViewing, roster, onUndoChange, submissions, setSubmissions, onShown, settingsRevision, onSettingsSaved, providerReadRevision, onProviderRecheck, onTurnFinished, open, overlay, width, onWidth, onClose, onSettings, settingsDisabled, windowId, documentPath, messageGroups, folders, documentDirty, onOpen, referenceRequest, onReferenceConsumed, firstMessage, conversationRequest, onConversationRequestConsumed, tabs }: Props) {
  useTranslation();

  const [historyOpen, setHistoryOpen] = useState(false);
  // Each opening or settings refresh shows the conversation, not the history list.
  const [opening, setOpening] = useState({ open, settingsRevision });
  if (opening.open !== open || opening.settingsRevision !== settingsRevision) {
    setOpening({ open, settingsRevision });
    if (open) setHistoryOpen(false);
  }
  const [rosterNavigation, setRosterNavigation] = useState<{ entry?: Pick<AssistantConversationInfo, "id" | "provider">; control: HTMLElement | null }>();
  const historyControl = useRef<HTMLButtonElement>(null);
  const moreControl = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const view = useAssistantConversationView({ client, request, list, open, inTab: tabs.has, historyOpen, closeHistory: () => setHistoryOpen(false), navigating: !!rosterNavigation || !!firstMessage, onViewing,
    submissions, setSubmissions, settingsRevision, onSettingsSaved, providerReadRevision, onProviderRecheck, onTurnFinished, onUndoChange, onOpen, referenceRequest, onReferenceConsumed,
    onSettings, settingsDisabled, windowId, documentPath, messageGroups, folders, container: panel, historyControl });
  const { ready, setup, pending, busy, conversation, run, setProblem } = view;
  // One place per conversation: the panel leaves the conversation a tab takes, in the same update.
  tabs.release.current = conversationId => {
    if (view.owner !== conversationId) return true;
    if (busy.current) return false;
    void view.releaseConversation();
    return true;
  };
  // The shown conversation is observed directly; while open, its transcript or the history list shows its state.
  const shownId = view.owner, history = open && historyOpen;
  useEffect(() => { onShown({ view: { id: shownId, visible: open, status: view.status }, history }); }, [onShown, shownId, open, view.status, history]);
  useEffect(() => () => { onShown(undefined); }, [onShown]);
  const rosterError = !!view.problemControl?.closest(".assistant-roster");
  const visibleRosterAnchor = rosterError && view.problemControl?.isConnected && roster?.visible;
  useNotifications(rosterError && !visibleRosterAnchor && view.errorNotice ? [{
    id: view.problemId, severity: "error", message: i18n.t(view.errorNotice, { defaultValue: view.errorNotice }),
  }] : []);
  useNotifications(list.notice ? [{ id: list.notice.id, severity: "warning", testId: "assistant-history-notice", message: historyNoticeText(list.notice.value) }] : []);
  const activateRoster = (control: HTMLButtonElement, entry?: AssistantConversationInfo) => {
    if (entry && tabs.reveal(entry.id)) return;
    if (pending || busy.current || rosterNavigation || open && !ready) return;
    roster?.onOpen(control);
    navigateToConversation(control, entry);
  };
  const navigateToConversation = (control: HTMLElement | null, entry?: Pick<AssistantConversationInfo, "id" | "provider">) => {
    if (open) void (entry ? view.resumeHistory(entry, control, true) : view.newConversation(control));
    else setRosterNavigation({ entry, control });
  };
  useEffect(() => {
    if (firstMessage) {
      if (!open) return firstMessage.done(false);
      if (!view.settingsLoaded) return;
      if (setup) return firstMessage.done(false);
      if (!ready || pending || busy.current || view.attaching || rosterNavigation) return;
      void view.newConversation(null, firstMessage.text);
      firstMessage.done(true);
      return;
    }
    if (!conversationRequest || pending || busy.current || rosterNavigation || open && !ready && !setup) return;
    onConversationRequestConsumed(conversationRequest.control);
    if (open && !ready) return;
    navigateToConversation(conversationRequest.control, conversationRequest.entry);
  }, [firstMessage, view.settingsLoaded, view.attaching, conversationRequest, open, ready, setup, pending, rosterNavigation]);
  useEffect(() => {
    if (!rosterNavigation) return;
    if (!open || setup) {
      if (setup && open) view.showProblem(rosterNavigation.control, setup);
      setRosterNavigation(undefined);
      return;
    }
    if (!ready || pending) return;
    const { entry, control } = rosterNavigation;
    void (entry ? view.resumeHistory(entry, control, true) : view.newConversation(control)).finally(() => setRosterNavigation(undefined));
  }, [open, ready, setup, rosterNavigation]);
  /** A roster answer does not wait for the panel's own request; the reason of a refusal shows on the row. */
  const answerFromRoster = async (entry: AssistantConversationInfo, question: AssistantUserInput, answers: AssistantUserInputAnswers, row: HTMLElement | null) => {
    if (view.problemControl?.closest(".assistant-roster")) setProblem("");
    try { tabs.showAnswered(await view.answer(entry.id, question, answers)); }
    catch (error) { view.showProblem(row, errorText(error), false); }
    await list.load().catch(() => undefined);
  };
  const actionError = <AssistantActionError view={view} portalContainer={rosterError ? undefined : panel.current} />;
  return <><aside ref={panel} hidden={!open} inert={!open} className={`assistant-panel type-body${overlay ? " assistant-panel--overlay" : ""}`} aria-label={i18n.t("Assistant")}
    data-testid="assistant-panel" onFocusCapture={tabs.onFocus} onPointerDownCapture={tabs.onFocus}
    onKeyDown={event => {
      if (event.defaultPrevented) return;
      // Dialog owns these keys, including document-level Escape before its queued initial focus.
      if (view.comparing) return;
      if (event.key === "Escape" && !event.nativeEvent.isComposing) {
        event.preventDefault();
        // Focus can still be on a chip before the portalled popup autofocus runs.
        if (view.choicesOpen) { event.stopPropagation(); view.setChoicesOpen(null); }
        else onClose(true);
      }
    }}>
    {!overlay ? <PanelResize label={i18n.t("Assistant width")} onWidth={onWidth} /> : null}
    <PanelHeader title={i18n.t("Assistant")} actions={<>
      <Button variant="ghost" size="icon-sm" title={i18n.t("New conversation")} aria-label={i18n.t("New conversation")} disabled={pending || !ready} onClick={event => void view.newConversation(event.currentTarget)}><Plus /></Button>
      <Button ref={historyControl} variant="ghost" size="icon-sm" title={i18n.t("Conversation history")} aria-label={i18n.t("Conversation history")} disabled={!ready || pending} onClick={() => void run(async isCurrent => {
        // The list follows the Host while the panel is open; read it first only when it is missing or failed.
        if (!historyOpen && (!list.entries || list.loadFailed())) await list.load();
        if (isCurrent()) setHistoryOpen(value => !value);
      }, historyControl.current)}><History /></Button>
      {(() => {
        const label = i18n.t("More actions"), unavailable = !conversation || pending;
        const logUnavailable = !window.litzioDesktop?.providerSessionLog;
        const openLog = (action: "open" | "reveal") => void run(async () => {
          try {
            const result = await window.litzioDesktop!.providerSessionLog(conversation!.id, conversation!.provider ?? "codex", action);
            if (result) setProblem(i18n.t(result.reason === "missing" ? "Provider log is absent or has been removed." : result.reason === "denied" ? "Provider log access was denied." : result.reason === "launch" ? "Could not open provider log. Try showing its location." : "Provider log is absent, inaccessible or could not be verified."));
          }
          catch { setProblem(i18n.t(action === "open" ? "Could not open provider log. Try showing its location." : "Provider log is absent, inaccessible or could not be verified.")); }
        }, moreControl.current);
        // A log item without Desktop stays readable: its reason is the item's Tooltip, as in the history row menu.
        const logItem = (action: "open" | "reveal") => {
          const item = <DropdownMenuItem key={action} aria-disabled={logUnavailable || undefined} closeOnClick={!logUnavailable}
            className={logUnavailable ? "opacity-50" : undefined} onClick={() => { if (!logUnavailable) openLog(action); }}>
            {action === "open" ? <ExternalLink aria-hidden="true" /> : <FolderOpen aria-hidden="true" />}
            {i18n.t(action === "open" ? "Open provider log in Notepad" : "Show provider log location")}</DropdownMenuItem>;
          return logUnavailable ? <Tooltip key={action}><TooltipTrigger render={item} /><TooltipContent>{i18n.t("Provider log opening requires Windows Desktop.")}</TooltipContent></Tooltip> : item;
        };
        // Only a disabled trigger needs its wrapper as the named keyboard stop for the reason.
        return <DropdownMenu><Tooltip><TooltipTrigger render={unavailable ? <span tabIndex={0} aria-label={label} /> : <span />}>
          <DropdownMenuTrigger disabled={unavailable} render={<Button ref={moreControl} variant="ghost" size="icon-sm" aria-label={label} />}><Ellipsis /></DropdownMenuTrigger>
        </TooltipTrigger><TooltipContent>{i18n.t(!conversation ? "Available once the conversation starts." : "More actions")}</TooltipContent></Tooltip>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => { if (conversation) tabs.open(conversation, false); }}><AppWindow aria-hidden="true" />{i18n.t("Open as tab")}</DropdownMenuItem>
            <DropdownMenuItem disabled={tabs.besideDisabled} onClick={() => { if (conversation) tabs.open(conversation, true); }}><PanelRightOpen aria-hidden="true" />{i18n.t("Open to the side")}</DropdownMenuItem>
            <DropdownMenuSeparator />
            {logItem("open")}
            {logItem("reveal")}
          </DropdownMenuContent>
        </DropdownMenu>;
      })()}
      <Button variant="ghost" size="icon-sm" aria-label={i18n.t("Close assistant")} onClick={() => onClose()}><X /></Button>
    </>} />
    <AssistantContextLine documentPath={documentPath} folders={folders} documentDirty={documentDirty} />
    <AssistantConversationView view={view} history={historyOpen && list.entries ? <AssistantHistory entries={list.entries} state={entry => conversationState(entry, list.seen)} pending={pending}
        onResume={(entry, control) => { if (tabs.reveal(entry.id)) setHistoryOpen(false); else void view.resumeHistory(entry, control); }}
        archiveUnavailable={view.archiveUnavailable}
        onRename={view.renameHistory} onArchive={view.archiveHistory} /> : undefined} />
    {open && !rosterError && view.errorNotice !== view.providerNotice ? actionError : null}
    </aside>
    {visibleRosterAnchor ? actionError : null}
    {roster ? createPortal(<AssistantRoster entries={list.entries} seen={list.seen} selected={tabs.selected ?? (open ? view.owner : undefined)}
      pending={pending || !!rosterNavigation || open && !ready}
      onDismiss={roster.onDismiss} onNew={activateRoster}
      onResume={(entry, control) => activateRoster(control, entry)}
      archiveUnavailable={view.archiveUnavailable} onRename={view.renameHistory} onArchive={view.archiveHistory} onAnswer={answerFromRoster}
      onOpenTab={tabs.open} besideDisabled={tabs.besideDisabled} />, roster.slot) : null}
  </>;
}

import { createPortal } from "react-dom";
import { useNotifications } from "@/components/ui/notification-center.tsx";
import { AssistantRoster } from "./AssistantRoster.tsx";
import type { HostClient } from "../host-client.ts";
import type { createAssistantRequest } from "../assistant-api.ts";
import { PanelResize } from "./PanelResize.tsx";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { Plus, History, ExternalLink, FolderOpen, Ellipsis, X } from "lucide-react";
import type { AssistantConversationInfo, AssistantUserInput, AssistantUserInputAnswers } from "../../shared/assistant.ts";
import { Button } from "@/components/ui/button.tsx";
import { PanelHeader } from "@/components/ui/panel-header.tsx";
import { Status } from "@/components/ui/status.tsx";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip.tsx";
import { i18n } from "../i18n.ts";
import { brand } from "../../../../brand.ts";
import "./assistant.css";
import { AssistantHistory } from "./AssistantHistory.tsx";
import { errorText, type AssistantLocalSubmission } from "./useAssistantConversation.ts";
import { AssistantActionError, AssistantConversationView, useAssistantConversationView } from "./AssistantConversationView.tsx";
import { conversationState, type useAssistantConversationList, type ViewedConversation, type AssistantButtonStatus, type ShownConversation } from "./useAssistantConversationList.ts";

const widthKey = `${brand.storagePrefix}.assistantWidth`;
export function assistantWidth() { try { const value = Number(localStorage.getItem(widthKey)); return value >= 340 && value <= 560 ? value : undefined; } catch { return undefined; } }
export function rememberAssistantWidth(value: number) { try { localStorage.setItem(widthKey, String(value)); } catch { /* Width remains usable for this page. */ } }

export type { AssistantLocalSubmission };
export type { AssistantButtonStatus };

type Props = {
  client: HostClient; request: ReturnType<typeof createAssistantRequest>; list: ReturnType<typeof useAssistantConversationList>;
  onViewing(viewing: ViewedConversation | undefined): void;
  roster: { slot: HTMLDivElement; visible: boolean; onDismiss?(): void; onOpen(control: HTMLButtonElement): void } | null;
  submissions: AssistantLocalSubmission[]; setSubmissions: Dispatch<SetStateAction<AssistantLocalSubmission[]>>; settingsRevision: number; open: boolean; overlay: boolean; width: number | undefined; onWidth(value: number): void; onClose(): void; onSettings(): void; settingsDisabled?: boolean;
  providerReadRevision: number; onProviderRecheck(): void;
  onTurnFinished(): void;
  /** What the panel shows, for the window's Assistant status; `history` while the history list covers the transcript. */
  onShown(shown: { view: ShownConversation; history: boolean } | undefined): void;
  onUndoChange(path: string, undo: () => Promise<unknown>): Promise<boolean>;
  onOpen(path: string, client: HostClient): Promise<void>;
  referenceRequest?: { path: string };
  onReferenceConsumed(request: { path: string }): void;
  conversationRequest?: { entry: AssistantConversationInfo; control: HTMLElement | null };
  onConversationRequestConsumed(control: HTMLElement | null): void;
  windowId: string; documentPath: string; folders: string[]; documentDirty: boolean };

/**
 * A concrete shell surface; it does not introduce a plugin contribution API. The panel owns its frame (header, width,
 * context line), the conversation history list and the roster, and which conversation its one view shows.
 */
export function AssistantPanel({ client, request, list, onViewing, roster, onUndoChange, submissions, setSubmissions, onShown, settingsRevision, providerReadRevision, onProviderRecheck, onTurnFinished, open, overlay, width, onWidth, onClose, onSettings, settingsDisabled, windowId, documentPath, folders, documentDirty, onOpen, referenceRequest, onReferenceConsumed, conversationRequest, onConversationRequestConsumed }: Props) {
  useTranslation();

  const [historyOpen, setHistoryOpen] = useState(false);
  const [rosterNavigation, setRosterNavigation] = useState<{ entry?: AssistantConversationInfo; control: HTMLElement | null }>();
  const historyControl = useRef<HTMLButtonElement>(null);
  const logControl = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const view = useAssistantConversationView({ client, request, list, open, historyOpen, closeHistory: () => setHistoryOpen(false), navigating: !!rosterNavigation, onViewing,
    submissions, setSubmissions, settingsRevision, providerReadRevision, onProviderRecheck, onTurnFinished, onUndoChange, onOpen, referenceRequest, onReferenceConsumed,
    onSettings, settingsDisabled, windowId, documentPath, folders, container: panel, historyControl });
  const { ready, setup, pending, busy, conversation, run, setProblem } = view;
  // The shown conversation is observed directly; while open, its transcript or the history list shows its state.
  const shownId = conversation?.id, history = open && historyOpen;
  useEffect(() => { onShown({ view: { id: shownId, visible: open, status: view.status }, history }); }, [onShown, shownId, open, view.status, history]);
  useEffect(() => () => { onShown(undefined); }, [onShown]);
  // Each opening or settings refresh shows the conversation, not the history list.
  useEffect(() => { if (open) setHistoryOpen(false); }, [open, settingsRevision]);
  const rosterError = !!view.problemControl?.closest(".assistant-roster");
  const visibleRosterAnchor = rosterError && view.problemControl?.isConnected && roster?.visible;
  useNotifications(rosterError && !visibleRosterAnchor && view.errorNotice ? [{
    id: view.problemId, severity: "error", message: i18n.t(view.errorNotice, { defaultValue: view.errorNotice }),
  }] : []);
  const activateRoster = (control: HTMLButtonElement, entry?: AssistantConversationInfo) => {
    if (pending || busy.current || rosterNavigation || open && !ready) return;
    roster?.onOpen(control);
    navigateToConversation(control, entry);
  };
  const navigateToConversation = (control: HTMLElement | null, entry?: AssistantConversationInfo) => {
    if (open) void (entry ? view.resumeHistory(entry, control, true) : view.newConversation(control));
    else setRosterNavigation({ entry, control });
  };
  useEffect(() => {
    if (!conversationRequest || pending || busy.current || rosterNavigation || open && !ready && !setup) return;
    onConversationRequestConsumed(conversationRequest.control);
    if (open && !ready) return;
    navigateToConversation(conversationRequest.control, conversationRequest.entry);
  }, [conversationRequest, open, ready, setup, pending, rosterNavigation]);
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
    try { await view.answer(entry.id, question, answers); }
    catch (error) { view.showProblem(row, errorText(error), false); }
    await list.load().catch(() => undefined);
  };
  const actionError = <AssistantActionError view={view} portalContainer={rosterError ? undefined : panel.current} />;
  return <><aside ref={panel} hidden={!open} className={`assistant-panel type-body${overlay ? " assistant-panel--overlay" : ""}`} aria-label={i18n.t("Assistant")}
    data-testid="assistant-panel"
    onKeyDown={event => {
      if (event.defaultPrevented) return;
      // Dialog owns these keys, including document-level Escape before its queued initial focus.
      if (view.comparing) return;
      if (event.key === "Escape" && !event.nativeEvent.isComposing) {
        event.preventDefault();
        // Focus can still be on a chip before the portalled popup autofocus runs.
        if (view.choicesOpen) { event.stopPropagation(); view.setChoicesOpen(null); }
        else onClose();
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
        const label = i18n.t("Provider log"), unavailable = !conversation || pending || !window.litzioDesktop?.providerSessionLog;
        const openLog = (action: "open" | "reveal") => void run(async () => {
          try {
            const result = await window.litzioDesktop!.providerSessionLog(conversation!.id, conversation!.provider ?? "codex", action);
            if (result) setProblem(i18n.t(result.reason === "missing" ? "Provider log is absent or has been removed." : result.reason === "denied" ? "Provider log access was denied." : result.reason === "launch" ? "Could not open provider log. Try showing its location." : "Provider log is absent, inaccessible or could not be verified."));
          }
          catch { setProblem(i18n.t(action === "open" ? "Could not open provider log. Try showing its location." : "Provider log is absent, inaccessible or could not be verified.")); }
        }, logControl.current);
        // Only a disabled trigger needs its wrapper as the named keyboard stop for the reason.
        return <DropdownMenu><Tooltip><TooltipTrigger render={unavailable ? <span tabIndex={0} aria-label={label} /> : <span />}>
          <DropdownMenuTrigger disabled={unavailable} render={<Button ref={logControl} variant="ghost" size="icon-sm" aria-label={label} />}><Ellipsis /></DropdownMenuTrigger>
        </TooltipTrigger><TooltipContent>{i18n.t(!window.litzioDesktop?.providerSessionLog ? "Provider log opening requires Windows Desktop." : !conversation ? "Send a message to create a provider session first." : "Provider log")}</TooltipContent></Tooltip>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => openLog("open")}><ExternalLink aria-hidden="true" />{i18n.t("Open provider log in Notepad")}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => openLog("reveal")}><FolderOpen aria-hidden="true" />{i18n.t("Show provider log location")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>;
      })()}
      <Button variant="ghost" size="icon-sm" aria-label={i18n.t("Close assistant")} onClick={onClose}><X /></Button>
    </>} />
    <div className="assistant-context type-helper" title={[documentPath, ...folders].filter(Boolean).join("\n")}>

      <span className="assistant-context-file"><span>{documentPath.split(/[\\/]/).at(-1) || i18n.t("No file opened")}</span>
        {documentPath && documentDirty ? <Tooltip><TooltipTrigger render={<span tabIndex={0} role="status" aria-label={`${i18n.t("Saved version")}: ${i18n.t("The assistant reads the saved file. Unsaved changes are not included.")}`} />}>
          <Status variant="plain" tone="warning" label={i18n.t("Saved version")} />
        </TooltipTrigger><TooltipContent><span><span className="break-all">{documentPath}</span><br />{i18n.t("The assistant reads the saved file. Unsaved changes are not included.")}</span></TooltipContent></Tooltip> : null}</span><span>{i18n.t("Opened folders: {{count}}", { count: folders.length })}</span>
    </div>
    <AssistantConversationView view={view} history={historyOpen && list.entries ? <AssistantHistory entries={list.entries} state={entry => conversationState(entry, list.seen)} pending={pending} onResume={(entry, control) => void view.resumeHistory(entry, control)}
        archiveUnavailable={view.archiveUnavailable}
        onRename={view.renameHistory} onArchive={view.archiveHistory} /> : undefined} />
    {open && !rosterError && view.errorNotice !== view.providerNotice ? actionError : null}
    </aside>
    {visibleRosterAnchor ? actionError : null}
    {roster ? createPortal(<AssistantRoster entries={list.entries} seen={list.seen} selected={open ? conversation?.id : undefined}
      pending={pending || !!rosterNavigation || open && !ready}
      onDismiss={roster.onDismiss} onNew={activateRoster}
      onResume={(entry, control) => activateRoster(control, entry)}
      archiveUnavailable={view.archiveUnavailable} onRename={view.renameHistory} onArchive={view.archiveHistory} onAnswer={answerFromRoster} />, roster.slot) : null}
  </>;
}

import { createPortal } from "react-dom";
import { useNotifications } from "@/components/ui/notification-center.tsx";
import { AssistantRoster } from "./AssistantRoster.tsx";
import type { HostClient } from "../host-client.ts";
import SourceCompare, { type Comparison } from "./SourceCompare.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import type { createAssistantRequest } from "../assistant-api.ts";
import { tabNames } from "../document-tabs.ts";
import { PanelResize } from "./PanelResize.tsx";
import { AssistantQuestion } from "./AssistantQuestion.tsx";
import { AssistantUsageTooltip } from "./AssistantUsageTooltip.tsx";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { Plus, History, ExternalLink, FolderOpen, Ellipsis, Paperclip, TextCursorInput, X, ArrowUp, ArrowDown, Square, Check, Brain, Terminal, FilePen, Wrench, ListChecks } from "lucide-react";
import { AI_PROVIDERS, ASSISTANT, providerEngine, type AiProvider, type AssistantUserInput, type AssistantUserInputAnswers, type AssistantSettings, type AssistantConversation, type AssistantConversationInfo, type AssistantConversationListEntry, type AiModels, type AssistantFileReference } from "../../shared/assistant.ts";
import { Button } from "@/components/ui/button.tsx";
import { PanelHeader } from "@/components/ui/panel-header.tsx";
import { EmptyState } from "@/components/ui/screen-parts.tsx";
import { Status } from "@/components/ui/status.tsx";
import { FieldError, InPlaceStatus } from "../ui/primitives.tsx";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip.tsx";
import { i18n, type MessageKey } from "../i18n.ts";
import { brand } from "../../../../brand.ts";
import "./assistant.css";
import { CopyButton } from "../components/CopyButton.tsx";
import { AssistantAnswer } from "./AssistantAnswer.tsx";
import { FolderDialog } from "./FolderDialog.tsx";
import { browseInsideRoots } from "./folder-requests.ts";
import { splitDocumentPath } from "./document-path.ts";
import { isScreenPath } from "../views/screen-path.ts";
import type { FolderPlace } from "../../shared/document-protocol.ts";
import { AssistantHistory, pathName, providerLabel } from "./AssistantHistory.tsx";
import { AssistantComposer, ReferenceChips, hasSkillToken, useComposerDraft } from "./AssistantComposer.tsx";
import { useTranscriptScroll } from "./useTranscriptScroll.ts";
import { errorText, useAssistantConversation, type AssistantLocalSubmission } from "./useAssistantConversation.ts";
import { useAssistantProviderOptions } from "./useAssistantProviderOptions.ts";
import { buttonStatusOf, conversationState, mostUrgent, mostUrgentStatus, type useAssistantConversationList, type ViewedConversation, type AssistantButtonStatus } from "./useAssistantConversationList.ts";

const widthKey = `${brand.storagePrefix}.assistantWidth`;
export function assistantWidth() { try { const value = Number(localStorage.getItem(widthKey)); return value >= 340 && value <= 560 ? value : undefined; } catch { return undefined; } }
export function rememberAssistantWidth(value: number) { try { localStorage.setItem(widthKey, String(value)); } catch { /* Width remains usable for this page. */ } }

export type { AssistantLocalSubmission };
export type { AssistantButtonStatus };

type Props = {
  client: HostClient; request: ReturnType<typeof createAssistantRequest>; list: ReturnType<typeof useAssistantConversationList>;
  onViewing(viewing: ViewedConversation | undefined): void;
  roster: { slot: HTMLDivElement; visible: boolean; onDismiss?(): void; onOpen(control: HTMLButtonElement): void } | null;
  submissions: AssistantLocalSubmission[]; setSubmissions: Dispatch<SetStateAction<AssistantLocalSubmission[]>>; onStatus: Dispatch<SetStateAction<AssistantButtonStatus>>; settingsRevision: number; open: boolean; overlay: boolean; width: number | undefined; onWidth(value: number): void; onClose(): void; onSettings(): void; settingsDisabled?: boolean;
  providerReadRevision: number; onProviderRecheck(): void;
  onTurnFinished(): void;
  onUndoChange(path: string, undo: () => Promise<unknown>): Promise<boolean>;
  onOpen(path: string, client: HostClient): Promise<void>;
  referenceRequest?: { path: string };
  onReferenceConsumed(request: { path: string }): void;
  conversationRequest?: { entry: AssistantConversationInfo; control: HTMLElement | null };
  onConversationRequestConsumed(control: HTMLElement | null): void;
  windowId: string; documentPath: string; folders: string[]; documentDirty: boolean };

/** A concrete shell surface; it does not introduce a plugin contribution API. */
export function AssistantPanel({ client, request, list, onViewing, roster, onUndoChange, submissions, setSubmissions, onStatus, settingsRevision, providerReadRevision, onProviderRecheck, onTurnFinished, open, overlay, width, onWidth, onClose, onSettings, settingsDisabled, windowId, documentPath, folders, documentDirty, onOpen, referenceRequest, onReferenceConsumed, conversationRequest, onConversationRequestConsumed }: Props) {
  useTranslation();

  const changeFocus = useRef<HTMLElement | null>(null);
  const [changeComparison, setChangeComparison] = useState<{ path: string; label: string; load(signal: AbortSignal): Promise<Comparison> }>();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [rosterNavigation, setRosterNavigation] = useState<{ entry?: AssistantConversationInfo; control: HTMLElement | null }>();
  const [imagePreviews, setImagePreviews] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState("");
  const [problemControl, setProblemControl] = useState<HTMLElement | null>(null);
  const [historyAction, setHistoryAction] = useState(false);
  const problemId = useId();
  const sendControl = useRef<HTMLButtonElement>(null);
  const historyControl = useRef<HTMLButtonElement>(null);
  const logControl = useRef<HTMLButtonElement>(null);
  const providerControl = useRef<HTMLButtonElement>(null);
  const [actionPending, setPending] = useState(false);
  const [uploadingImages, setUploadingImages] = useState(false);
  const pending = actionPending || uploadingImages;
  const imageUploads = useRef(Promise.resolve());
  const pendingImageUploads = useRef(0);
  const busy = useRef(false);
  // `models`, `clearProviderProblem` and `draft` come from the hooks below; these callbacks run only after this render.
  const { settings, ready, setup, resumeProblem, clearResumeProblem, conversation, setConversation, current, provider, permissionMode, model, effort, mode,
    setPermissionMode, setModel, setEffort, setMode, active, unresolved, visibleSubmissions, leaveSubmissionScope, leaveConversation, applyDefaults, switchProvider,
    catalogArrived, send: sendMessage, retry, discard, resume, answer } = useAssistantConversation({ request, open, skipInitialResume: !!rosterNavigation, settingsRevision, submissions, setSubmissions, onProviderRecheck, onTurnFinished, setProblem,
    folders, windowId, documentPath, catalog: () => models, onChooseProvider: (selected, changed) => { if (changed) clearProviderProblem(); if (providerEngine(selected) !== "codex") draft.dropSkills(); } });
  const { models, setModels, providerProblem, clearProviderProblem } = useAssistantProviderOptions({ request, open, ready, provider, providerReadRevision, setProblem: message => { setProblemControl(providerControl.current); setHistoryAction(false); setProblem(message); }, onModels: catalogArrived });
  const [choicesOpen, setChoicesOpen] = useState<string | null>(null);
  const panel = useRef<HTMLElement>(null);
  const { transcript, transcriptContent, away, unread, jumpToBottom, readPosition, holdDisclosure, followLayout, releaseOnWheel } =
    useTranscriptScroll({ open, historyOpen, conversationId: conversation?.id, content: [conversation?.turns, conversation?.userInput, visibleSubmissions] });
  const draft = useComposerDraft({ request, open, provider });
  const { input, message, references } = draft;
  const initialFocus = useRef(false);
  const openedSettings = useRef(settingsRevision), providerVersion = useRef(0);
  const enabled = !!settings;
  const acp = providerEngine(provider) === "acp";
  const showStop = active && (acp || (!message.trim() && !references.length));
  const composerAction = i18n.t(showStop ? "Stop response" : active ? "Steer conversation" : "Send message");
  // Read acknowledgement is local presentation state; conversation/submission owners stay unchanged.
  const lastTurn = conversation?.turns.at(-1);
  const changePaths = [...new Set(conversation?.turns.flatMap(turn => turn.items.flatMap(item => item.fileChanges ?? [])))];
  const changeLabels = new Map(tabNames(changePaths.map(path => ({ path }))).map((label, index) => [changePaths[index]!, label]));
  // A reader scrolled up has not seen what arrives below; reaching the bottom reads it. `unread` follows one commit
  // after the content that sets it, so `away` alone keeps a turn that finishes below the reader from being read.
  const viewingId = open && !historyOpen && !rosterNavigation && !away ? conversation?.id : undefined;
  const turnId = lastTurn?.id, turnStatus = lastTurn?.status;
  useLayoutEffect(() => {
    onViewing(viewingId ? { id: viewingId, turn: turnId && turnStatus ? { id: turnId, status: turnStatus } : undefined } : undefined);
  }, [onViewing, viewingId, turnId, turnStatus]);
  const unseenTurn = !!conversation && !!lastTurn && list.seen[conversation.id] !== lastTurn.id;
  const needsAttention = !!conversation?.userInput || conversation?.turns.some(turn => turn.items.some(item => item.question?.status === "unknown")) || lastTurn?.status === "failed" && unseenTurn || unresolved.some(value => ["rejected", "unknown"].includes(value.receipt.status));
  const working = active || unresolved.some(value => value.receipt.status === "pending");
  const shownStatus: AssistantButtonStatus = needsAttention ? "attention" : working ? "working" : lastTurn?.status === "completed" && unseenTurn ? "completed" : undefined;
  // Other conversations: the shown one is observed directly; archived ones are set aside by the user.
  const otherStatus = buttonStatusOf(mostUrgent((list.entries ?? []).filter(entry => !entry.archivedAt && entry.id !== conversation?.id).map(entry => conversationState(entry, list.seen))));
  // While open, the shown transcript and an open history list already show their own states.
  const buttonStatus: AssistantButtonStatus = open ? historyOpen ? undefined : otherStatus : mostUrgentStatus(shownStatus, otherStatus);
  useEffect(() => { onStatus(buttonStatus); }, [buttonStatus, onStatus]);
  useEffect(() => () => { onStatus(undefined); }, [onStatus]);
  // Each opening or settings refresh starts a fresh setup in `useAssistantConversation`; the panel surface resets with it.
  useEffect(() => {
    const refreshingSettings = openedSettings.current !== settingsRevision;
    openedSettings.current = settingsRevision;
    if (!open) return;
    initialFocus.current = !refreshingSettings && !rosterNavigation;
    // A later focus move belongs to the user or another UI, even if setup is slow.
    const cancelInitialFocus = () => { initialFocus.current = false; };
    document.addEventListener("focusin", cancelInitialFocus);
    setProblem(""); setProblemControl(null); setHistoryAction(false); setHistoryOpen(false);
    return () => {
      initialFocus.current = false;
      document.removeEventListener("focusin", cancelInitialFocus);
    };
  }, [open, settingsRevision]);
  // Hiding the panel is not a provider/scope change: a late send reply still belongs here.
  useEffect(() => () => {
    providerVersion.current++; busy.current = false; setPending(false);
    imageUploads.current = Promise.resolve(); pendingImageUploads.current = 0; setUploadingImages(false);
    setSubmissions(previous => previous.map(value => value.receipt.status === "pending" ? { ...value, receipt: { ...value.receipt, status: "unknown" } } : value));
  }, [settingsRevision]);
  // The upload queue and its provider-change invalidation stay together with `providerVersion`.
  const pasteImages = (images: File[]) => {
    const version = providerVersion.current, isCurrent = () => version === providerVersion.current;
    pendingImageUploads.current++;
    setUploadingImages(true); setProblem("");
    // Chain paste batches separately from other actions; never discard an accepted paste.
    imageUploads.current = imageUploads.current.then(async () => {
      for (const image of images) {
        if (!isCurrent()) return;
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(image);
        });
        const file = await request<AssistantFileReference>(ASSISTANT.conversationsRoute, { action: "upload-image", mime: image.type, data });
        if (isCurrent()) {
          setImagePreviews(previous => ({ ...previous, [file.path]: `data:${image.type};base64,${data}` }));
          draft.addReference(file);
        }
      }
    }).catch(error => {
      if (isCurrent()) { setProblemControl(input.current); setHistoryAction(false); setProblem(i18n.t(error.message, { defaultValue: error.message })); }
    }).finally(() => {
      if (isCurrent() && --pendingImageUploads.current === 0) setUploadingImages(false);
    });
  };
  useLayoutEffect(() => {
    if (open && ready && enabled && !setup && initialFocus.current) {
      initialFocus.current = false;
      input.current?.focus();
    }
  }, [open, ready, enabled, setup]);
  const run = async (action: (isCurrent: () => boolean) => Promise<void>, control: HTMLElement | null = sendControl.current, fromHistory = false) => {
    if (busy.current) return;
    busy.current = true;
    const version = providerVersion.current, isCurrent = () => version === providerVersion.current;
    setPending(true); setProblem(""); setProblemControl(control); setHistoryAction(fromHistory); clearResumeProblem();
    try { await action(isCurrent); }
    catch (error) {
      if (isCurrent()) {
        setProblemControl(control);
        setHistoryAction(fromHistory);
        setProblem(errorText(error));
      }
    } finally {
      if (isCurrent()) { busy.current = false; setPending(false); }
    }
  };
  const send = () => run(async isCurrent => {
    if (pendingImageUploads.current || !ready || !catalogModel || active && acp) return;
    const value = message.trim(); if (!value && !references.length) return;
    const files = references.filter(file => file.kind !== "skill" || provider === "codex" && hasSkillToken(value, file.name));
    draft.clear(); setHistoryOpen(false); input.current?.focus();
    jumpToBottom();
    await sendMessage(value, files, isCurrent);
    void list.load().catch(() => undefined);
  });
  // Explorer "Add to chat" and the composer file picker attach the same explicit file chip.
  const addFileReference = (path: string) => { draft.addReference({ path, name: pathName(path), kind: "file" }); setHistoryOpen(false); };
  useEffect(() => {
    if (!referenceRequest) return;
    addFileReference(referenceRequest.path);
    onReferenceConsumed(referenceRequest);
  }, [referenceRequest, onReferenceConsumed]);
  const [choosingFile, setChoosingFile] = useState(false);
  const fileButton = useRef<HTMLButtonElement>(null), filePicked = useRef(false);
  const folderKey = folders.join("\n");
  // Same range as the explorer: files inside the opened folders, never another place on the Host.
  const browseFiles = useCallback((path: string) => browseInsideRoots(folders, path, client), [folderKey, client]);
  const fileRoots = useCallback(async (): Promise<FolderPlace[]> => folders.map(path => ({ kind: "root", name: pathName(path), path })), [folderKey]);
  const fileStart = documentPath && isScreenPath(documentPath, folders) ? splitDocumentPath(documentPath).directory : folders[0] ?? "";
  const chooseFile = async (path: string) => {
    const listing = await browseFiles(splitDocumentPath(path).directory);
    const entry = listing.entries.find(value => value.path === path);
    if (!entry || entry.kind === "folder") return i18n.t("Unavailable");
    filePicked.current = true; addFileReference(entry.path);
    return "";
  };
  const copilot = conversation?.copilot ?? models?.copilot;
  const effortHelp = copilot?.reasoningEffortSource === "cli"
    ? "Copilot CLI reasoning effort is fixed for a conversation. Start a new conversation to change it."
    : "Model, reasoning effort and mode changes apply to the next message.";
  const currentEffortHelp = copilot?.reasoningEffortSource === "config" && copilot.reasoningEfforts?.length && conversation?.model === model
    ? i18n.t("Current model reasoning effort: {{value}}.", { value: i18n.t(conversation.reasoningEffort as MessageKey) }) : "";
  const catalogModel = models?.models.find(value => value.model === model);
  const efforts = provider === "ollama" ? catalogModel?.supportedReasoningEfforts : copilot?.reasoningEfforts ?? catalogModel?.supportedReasoningEfforts;
  const effectiveEffort = provider === "ollama" && catalogModel && !efforts?.some(value => value.reasoningEffort === effort) ? catalogModel.defaultReasoningEffort : effort;
  useEffect(() => { if (effort !== effectiveEffort) setEffort(effectiveEffort); }, [effort, effectiveEffort, setEffort]);
  const effortLabel = (value: string) => i18n.t((provider === "ollama" && efforts?.find(option => option.reasoningEffort === value)?.description || value) as MessageKey);
  // A provider failure reaches both the diagnostic and the model list; report that reason once.
  const providerNotice = setup || providerProblem;
  const errorNotice = resumeProblem?.message || problem;
  const rosterError = !!problemControl?.closest(".assistant-roster");
  const errorAnchor = problemControl?.isConnected ? problemControl
    : resumeProblem || historyAction ? historyControl.current : sendControl.current;
  const visibleRosterAnchor = rosterError && problemControl?.isConnected && roster?.visible;
  useNotifications(rosterError && !visibleRosterAnchor && errorNotice ? [{
    id: problemId, severity: "error", message: i18n.t(errorNotice, { defaultValue: errorNotice }),
  }] : []);
  /** Leaves the shown conversation for a new empty one; the draft and its attachments stay. */
  const startConversation = async (isCurrent: () => boolean) => {
    let catalog = models;
    if (settings && provider !== settings.provider) catalog = await request<AiModels>(`${ASSISTANT.modelsRoute}?provider=${settings.provider}`);
    if (!isCurrent()) return false;
    leaveConversation(); draft.closeMention();
    setModels(catalog); applyDefaults(catalog);
    return true;
  };
  const newConversation = (control: HTMLElement | null) => run(async isCurrent => {
    if (!await startConversation(isCurrent)) return;
    setHistoryOpen(false); input.current?.focus();
  }, control);
  const renameHistory = async (entry: AssistantConversationInfo, title: string) => {
    const info = await request<AssistantConversationInfo>(ASSISTANT.conversationsRoute, { action: "rename", id: entry.id, title });
    list.update(info);
    setConversation(previous => previous?.id === info.id ? { ...previous, title: info.title } : previous);
  };
  const archiveUnavailable = (entry: AssistantConversationListEntry) =>
    entry.id === conversation?.id && active || entry.activity?.status === "inProgress"
      ? i18n.t("Stop the Assistant response before archiving the conversation.") : undefined;
  const archiveHistory = (entry: AssistantConversationInfo, archived: boolean, control: HTMLElement | null) => run(async isCurrent => {
    const info = await request<AssistantConversationInfo>(ASSISTANT.conversationsRoute, { action: archived ? "archive" : "unarchive", id: entry.id });
    if (!isCurrent()) return;
    list.update(info);
    if (!archived || current.current?.id !== info.id) return;
    // Leave the archived conversation before reading the default catalog, which may fail.
    leaveConversation();
    await startConversation(isCurrent);
  }, control ?? historyControl.current, true);
  const resumeHistory = (entry: AssistantConversationInfo, control: HTMLElement | null, fromOutsidePanel = false) => run(async isCurrent => {
    const result = fromOutsidePanel && current.current?.id === entry.id ? "resumed" : await resume(entry, isCurrent);
    if (result === "failed") transcript.current?.scrollTo(0, 0);
    if (result !== "resumed") return;
    setHistoryOpen(false); input.current?.focus();
  }, control, true);
  const activateRoster = (control: HTMLButtonElement, entry?: AssistantConversationInfo) => {
    if (pending || busy.current || rosterNavigation || open && !ready) return;
    roster?.onOpen(control);
    navigateToConversation(control, entry);
  };
  const navigateToConversation = (control: HTMLElement | null, entry?: AssistantConversationInfo) => {
    if (open) void (entry ? resumeHistory(entry, control, true) : newConversation(control));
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
      if (setup && open) { setProblemControl(rosterNavigation.control); setProblem(setup); }
      setRosterNavigation(undefined);
      return;
    }
    if (!ready || pending) return;
    const { entry, control } = rosterNavigation;
    void (entry ? resumeHistory(entry, control, true) : newConversation(control)).finally(() => setRosterNavigation(undefined));
  }, [open, ready, setup, rosterNavigation]);
  const usage = conversation?.tokenUsage, percent = usage?.limit ? Math.min(100, Math.round(usage.used / usage.limit * 100)) : null;
  const submitAnswer = (question: AssistantUserInput, answers: AssistantUserInputAnswers, control: HTMLElement | null) => run(() => answer(conversation!.id, question, answers), control);
  /** A roster answer does not wait for the panel's own request; the reason of a refusal shows on the row. */
  const answerFromRoster = async (entry: AssistantConversationInfo, question: AssistantUserInput, answers: AssistantUserInputAnswers, row: HTMLElement | null) => {
    if (problemControl?.closest(".assistant-roster")) setProblem("");
    try { await answer(entry.id, question, answers); }
    catch (error) { setProblemControl(row); setHistoryAction(false); setProblem(errorText(error)); }
    await list.load().catch(() => undefined);
  };
  const retrySubmission = (value: AssistantLocalSubmission, control: HTMLElement, sendAsNew = false) => run(isCurrent => retry(value, sendAsNew, isCurrent), control);
  const submissionActions = (value: AssistantLocalSubmission) => {
    const status = value.receipt.status;
    if (status === "accepted") return null;
    return <div className="assistant-submission-status type-helper">
      <span role="status"><Status variant="plain" tone={status === "pending" ? "progress" : status === "rejected" ? "error" : "warning"} label={i18n.t(status === "pending" ? "Sending…" : status === "rejected" ? "Failed" : "Needs confirmation")} /></span>
      {value.receipt.error && status !== "rejected" ? <span>{i18n.t(value.receipt.error, { defaultValue: value.receipt.error })}</span> : null}
      {status !== "pending" ? <Button variant="outline" size="sm" disabled={pending}
        aria-description={status === "rejected" && value.receipt.error ? i18n.t(value.receipt.error, { defaultValue: value.receipt.error }) : undefined}
        title={status === "rejected" && value.receipt.error ? i18n.t(value.receipt.error, { defaultValue: value.receipt.error }) : undefined}
        onClick={event => void retrySubmission(value, event.currentTarget)}>{i18n.t("Retry")}</Button> : null}
      {status === "unknown" && value.receipt.error === "Unable to confirm acceptance" ? <Tooltip><TooltipTrigger
        render={<Button variant="outline" size="sm" disabled={pending} />} onClick={event => void retrySubmission(value, event.currentTarget, true)}>{i18n.t("Send as new")}</TooltipTrigger>
        <TooltipContent>{i18n.t("Send the original message as a new request. The previous request may already have run.")}</TooltipContent>
      </Tooltip> : null}
      {status !== "pending" ? <Button variant="ghost" size="sm" disabled={pending} onClick={() => discard(value)}>{i18n.t("Discard message")}</Button> : null}
    </div>;
  };
  const actionError = errorAnchor && errorNotice ? <FieldError
      id={problemId} anchor={errorAnchor} portalContainer={rosterError ? undefined : panel.current}>
      <div className="grid justify-items-start gap-2">
        <span>{i18n.t(errorNotice, { defaultValue: errorNotice })}</span>
        {resumeProblem?.providerUnavailable ? <Button type="button" size="sm" variant="outline" disabled={settingsDisabled} onClick={onSettings}>{i18n.t("Open Assistant settings")}</Button> : null}
      </div>
    </FieldError> : null;
  return <><aside ref={panel} hidden={!open} className={`assistant-panel type-body${overlay ? " assistant-panel--overlay" : ""}`} aria-label={i18n.t("Assistant")}
    data-testid="assistant-panel"
    onKeyDown={event => {
      if (event.defaultPrevented) return;
      // Dialog owns these keys, including document-level Escape before its queued initial focus.
      if (changeComparison) return;
      if (event.key === "Escape" && !event.nativeEvent.isComposing) {
        event.preventDefault();
        // Focus can still be on a chip before the portalled popup autofocus runs.
        if (choicesOpen) { event.stopPropagation(); setChoicesOpen(null); }
        else onClose();
      }
    }}>
    {!overlay ? <PanelResize label={i18n.t("Assistant width")} onWidth={onWidth} /> : null}
    <PanelHeader title={i18n.t("Assistant")} actions={<>
      <Button variant="ghost" size="icon-sm" title={i18n.t("New conversation")} aria-label={i18n.t("New conversation")} disabled={pending || !ready} onClick={event => void newConversation(event.currentTarget)}><Plus /></Button>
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
    {changeComparison ? <Dialog open onOpenChange={value => { if (!value) setChangeComparison(undefined); }}>
      <DialogContent className="recovery-prompt-comparing" finalFocus={changeFocus}><DialogHeader><DialogTitle>{i18n.t("View changes")}: {changeComparison.label}</DialogTitle></DialogHeader>
        <SourceCompare load={changeComparison.load} assistant visual={{ client, path: changeComparison.path }} />
      </DialogContent>
    </Dialog> : null}
    <div className="assistant-reading">
    <div ref={transcript} className="assistant-transcript" aria-label={i18n.t("Conversation")} onScroll={readPosition}
      onWheel={releaseOnWheel}>
    <div ref={transcriptContent}>
      {historyOpen && list.entries ? <AssistantHistory entries={list.entries} state={entry => conversationState(entry, list.seen)} pending={pending} onResume={(entry, control) => void resumeHistory(entry, control)}
        archiveUnavailable={archiveUnavailable}
        onRename={renameHistory} onArchive={archiveHistory} />
        : conversation?.turns.map(turn => <section key={`${conversation.id}:${turn.id}`} className="assistant-turn" data-status={turn.status}>
          {turn.items.filter(item => item.kind === "user" && !item.questionAnswer).map(item => <div key={item.id}>
            <UserMessage text={item.text} references={item.references ?? []} previews={imagePreviews} portalContainer={panel.current} reuseDisabled={!ready || !enabled || !!setup} onReuse={draft.reuse} />
          </div>)}
          <div role="group" aria-label={i18n.t("Assistant response")}>
            {turn.items.map(item => item.question && !isQuestionInProgress(item.question) ? <AssistantQuestion key={item.id} question={item.question} />
              : item.kind === "assistant" ? <AssistantAnswer key={item.id} source={item.text} streaming={turn.status === "inProgress"} portalContainer={panel.current} onLayout={followLayout} onOpen={path => void onOpen(path, client)} /> : isWorkDetail(item) ? <AssistantWorkStep key={item.id} item={item} running={turn.status === "inProgress"} active={turn.status === "inProgress" && (item.status === "inProgress" || item.status === "pending" || !item.status && item === turn.items.at(-1))} onDisclosure={holdDisclosure} actions={item.fileChanges?.map(path => {
              const name = pathName(path);
              const label = changeLabels.get(path) ?? name;
              const target = label === name ? "" : `: ${label}`;
              return <div className="flex flex-wrap items-center gap-2" data-testid="assistant-file-change" data-path={path} key={path}>
                <span className="min-w-0 break-all flex-1" title={path}>{label}</span>
                <Tooltip><TooltipTrigger render={<Button size="sm" variant="outline" aria-label={target ? i18n.t("View changes") + target : undefined} disabled={pending || turn.status === "inProgress"} />} onClick={event => {
                  changeFocus.current = event.currentTarget;
                  const body = { action: "file-change-compare", id: conversation.id, turnId: turn.id, path, folders };
                  setChangeComparison({ path, label, load: signal => request<Comparison>(ASSISTANT.conversationsRoute, body, signal) });
                }}>{i18n.t("View changes")}</TooltipTrigger><TooltipContent>{i18n.t("Compare the content before this turn with the current disk file.")}</TooltipContent></Tooltip>
                <Tooltip><TooltipTrigger render={<Button size="sm" variant="outline" aria-label={target ? i18n.t("Undo change") + target : undefined} disabled={pending || turn.status === "inProgress"} />} onClick={event => void run(async () => {
                  await onUndoChange(path, () => request(ASSISTANT.conversationsRoute, { action: "file-change-undo", id: conversation.id, turnId: turn.id, path, folders }));
                }, event.currentTarget)}>{i18n.t("Undo change")}</TooltipTrigger><TooltipContent>{i18n.t("Restore the content before this turn only if the file has not changed since the assistant edit.")}</TooltipContent></Tooltip>
              </div>;
            })} /> : null)}
          </div>
          {turn.items.map(({ id, question }) => question && isQuestionInProgress(question) ? <AssistantQuestion key={id} question={question} disabled={pending || !ready || !enabled || !!setup} composer={input} submit={(answers, control) => submitAnswer(question, answers, control)} /> : null)}
          {conversation.userInput?.turnId === turn.id && !turn.items.some(item => item.question?.requestId === conversation.userInput?.requestId && item.question?.turnId === conversation.userInput?.turnId) ? <AssistantQuestion key={`${conversation.id}:${conversation.userInput.turnId}:${typeof conversation.userInput.requestId}:${conversation.userInput.requestId}`} question={conversation.userInput} disabled={pending || !ready || !enabled || !!setup}
            composer={input} submit={(answers, control) => submitAnswer(conversation.userInput!, answers, control)} /> : null}
          {turn.status === "inProgress" ? <p className="assistant-progress type-helper" role="status">{i18n.t(conversation.userInput?.turnId === turn.id ? "Needs your attention" : turn.items.at(-1)?.kind === "assistant" ? "Writing answer…" : "Thinking…")}</p> : null}
          {turn.status === "interrupted" ? <p>{i18n.t("Stopped")}</p> : null}
          {turn.error ? <p role="alert">{i18n.t(turn.error, { defaultValue: turn.error })}</p> : null}
          {turn.items.some(item => item.kind === "assistant" && item.text.trim()) ? <div className="assistant-turn-actions">
            <CopyButton iconOnly text={turn.items.filter(item => item.kind === "assistant").map(item => item.text).join("\n\n")} label={i18n.t("Copy answer")} portalContainer={panel.current} />
          </div> : null}
        </section>)}
      {!historyOpen && visibleSubmissions.filter(value => !conversation?.turns.some(turn => turn.items.some(item => item.submissionId === value.receipt.id))).map(value =>
        <div key={value.receipt.id} className="assistant-submission">
          <UserMessage text={value.text} references={value.references} previews={imagePreviews} portalContainer={panel.current} reuseDisabled={!ready || !enabled || !!setup} onReuse={draft.reuse} />
          {submissionActions(value)}
        </div>)}
      {!historyOpen && !conversation && !visibleSubmissions.length ? <div className="assistant-welcome"><EmptyState title={i18n.t("What would you like me to work on?")} description={i18n.t("With edit access, documents are edited directly.")} /></div> : null}
      {conversation?.permissionFallback ? <Tooltip><TooltipTrigger render={<span tabIndex={0} role="status" />}>{i18n.t("Opened folders")}</TooltipTrigger><TooltipContent>{i18n.t("Full access is not allowed in this environment. Continuing with Opened folders.")}</TooltipContent></Tooltip> : null}
    </div>
    </div>
    {!historyOpen && away ? <Button className="assistant-jump" variant="outline" size="sm" onClick={jumpToBottom}><ArrowDown />{i18n.t(unread ? "New content · Jump to bottom" : "Jump to bottom")}</Button> : null}
    </div>
    <form className="assistant-composer" onSubmit={event => { event.preventDefault(); void send(); }}>
      {percent !== null && percent >= 80 ? <p className="assistant-warning type-helper">{i18n.t("Context is nearly full. Start a new conversation soon.")}</p> : null}
      {models && !catalogModel ? <p role="status">{i18n.t("Choose a model and reasoning effort from the available list.")}</p> : null}
      <AssistantComposer draft={draft} previews={imagePreviews} uploading={uploadingImages} disabled={!ready || !enabled || !!setup} portalContainer={panel.current}
        placeholder={i18n.t(active ? "Send a message to steer the current work…" : "Ask a question…")} onSend={() => void send()} onPasteImages={pasteImages} />
      <div className="assistant-controls">
        <AssistantChoice triggerRef={providerControl} label={i18n.t("Provider")} value={providerLabel(provider)}
          help={i18n.t(conversation ? "Provider is fixed after a conversation starts. Start a new conversation to change it." : "These choices apply only to this conversation. Defaults are in Assistant settings.")}
          disabled={!!conversation || active || pending || !ready} onOpenChange={setChoicesOpen} choiceOpen={choicesOpen} visible={open} selected={provider}
          options={AI_PROVIDERS.map(value => ({ value, label: providerLabel(value) }))}
          onSelect={selection => {
            const selected = selection as AiProvider;
            void run(async isCurrent => {
              const catalog = await request<AiModels>(`${ASSISTANT.modelsRoute}?provider=${selected}&cache=prefer`);
              if (!isCurrent()) return;
              leaveSubmissionScope(); switchProvider(selected, catalog); setModels(catalog);
              draft.closeMention(); setHistoryOpen(false);
            }, providerControl.current);
          }} />

        {providerNotice ? <InPlaceStatus tone="error" className="assistant-provider-status">
          <p>{i18n.t(providerNotice, { defaultValue: providerNotice })}</p>
          <Button type="button" size="sm" variant="outline" disabled={settingsDisabled} onClick={onSettings}>{i18n.t("Open Assistant settings")}</Button>
        </InPlaceStatus> : <AssistantChoice label={i18n.t("Model")} value={catalogModel?.displayName ?? model} help={catalogModel?.description || i18n.t(effortHelp)} disabled={active || pending || !models} onOpenChange={setChoicesOpen} choiceOpen={choicesOpen} visible={open} selected={model} options={models?.models.map(value => ({ value: value.model, label: value.displayName })) ?? []}
          onSelect={selection => { const value = models!.models.find(model => model.model === selection)!; setModel(value.model); if (provider === "ollama" ? !value.supportedReasoningEfforts.some(option => option.reasoningEffort === effort) : !conversation || provider === "codex") setEffort(value.defaultReasoningEffort); }} />}

        {(provider === "ollama" ? !!efforts?.length : copilot?.reasoningEfforts?.length !== 0) && <AssistantChoice label={i18n.t("Reasoning effort")} value={effortLabel(effectiveEffort)} help={[i18n.t(effortHelp), currentEffortHelp].filter(Boolean).join(" ")} disabled={active || pending || !catalogModel || !!conversation && copilot?.reasoningEffortSource === "cli"} onOpenChange={setChoicesOpen} choiceOpen={choicesOpen} visible={open} selected={effectiveEffort} options={efforts?.map(value => ({ value: value.reasoningEffort, label: effortLabel(value.reasoningEffort) })) ?? []} onSelect={setEffort} />}

        <AssistantChoice label={i18n.t("Write access")} value={i18n.t(permissionMode === "full-access" ? "Full access" : permissionMode === "read-only" ? "Read-only" : "Opened folders")}
          help={i18n.t("Opened folders allows folder edits and network access; Read-only allows reads. Provider requests beyond these defaults ask for approval. Full access automatically approves provider tools and allows Host tools outside opened folders, within Host roots. Document edits apply directly; supported changes can be viewed and undone.") + (models?.fullAccessAllowed === false ? ` ${i18n.t("Your organization does not allow Full access. Choose Opened folders or Read-only and send again.")}` : "")} disabled={active || pending || !settings} onOpenChange={setChoicesOpen} choiceOpen={choicesOpen} visible={open} selected={permissionMode} options={[
            { value: "opened-folders", label: i18n.t("Opened folders") }, { value: "read-only", label: i18n.t("Read-only") }, { value: "full-access", label: i18n.t("Full access"), disabled: models?.fullAccessAllowed === false },
          ]} onSelect={value => setPermissionMode(value as AssistantSettings["permissionMode"])} />

        {acp && copilot?.modes.length ? <AssistantChoice label={i18n.t("Session mode")} value={copilot.modes.find(value => value.id === mode)?.name ?? mode} help={i18n.t("Model, reasoning effort and mode changes apply to the next message.")} disabled={active || pending} onOpenChange={setChoicesOpen} choiceOpen={choicesOpen} visible={open} selected={mode} options={copilot.modes.map(value => ({ value: value.id, label: value.name }))} onSelect={setMode} /> : null}
      </div>
      <div className="assistant-footer">
        {(() => {
          const unavailable = !folders.length, label = i18n.t("Add file");
          return <Tooltip><TooltipTrigger render={unavailable ? <span tabIndex={0} aria-label={label} /> : <span />}>
            <Button ref={fileButton} type="button" variant="ghost" size="icon-sm" aria-label={label} disabled={unavailable} onClick={() => { filePicked.current = false; setChoosingFile(true); }}><Paperclip /></Button>
          </TooltipTrigger><TooltipContent>{i18n.t(unavailable ? "Open a folder to add its files." : "Add file")}</TooltipContent></Tooltip>;
        })()}
        <AssistantUsageTooltip copilotUsage={conversation?.copilotUsage} provider={provider} active={open} context={usage ? `${usage.used.toLocaleString()} / ${usage.limit?.toLocaleString() ?? "?"} ${i18n.t("tokens")}${percent !== null ? ` · ${percent}%` : ""}` : i18n.t("Context usage is not available yet.")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="9" pathLength="100" strokeDasharray={`${percent ?? 0} 100`} /></svg>
        </AssistantUsageTooltip>
        <Tooltip><TooltipTrigger render={<Button ref={sendControl} type={showStop ? "button" : "submit"} variant={showStop ? "outline" : "default"} size="icon-sm" aria-label={composerAction}
          disabled={pending || !showStop && (!ready || (!message.trim() && !references.length) || !catalogModel || !enabled || !!setup)} />}
          onClick={showStop ? () => void run(async isCurrent => { const next = await request<AssistantConversation>(ASSISTANT.conversationsRoute, { action: "interrupt", id: conversation!.id }); if (isCurrent()) setConversation(next); }, sendControl.current) : undefined}>
          {showStop ? <Square /> : <ArrowUp />}
        </TooltipTrigger><TooltipContent>{showStop ? composerAction : i18n.t("{{action}} (Enter) · New line Shift+Enter", { action: composerAction })}</TooltipContent></Tooltip>
      </div>
    </form>
    <FolderDialog open={choosingFile} choose="file" selectOnly title={i18n.t("Add file")} initialPath={fileStart} recent={[]} allowedRoots={folders}
      browse={browseFiles} places={fileRoots} onOpen={chooseFile} onClose={() => setChoosingFile(false)}
      preserveOutsideFocus={() => !filePicked.current}
      finalFocus={() => (filePicked.current ? input.current : fileButton.current) ?? true} />
    {open && !rosterError && errorNotice !== providerNotice ? actionError : null}
    </aside>
    {visibleRosterAnchor ? actionError : null}
    {roster ? createPortal(<AssistantRoster entries={list.entries} seen={list.seen} selected={open ? conversation?.id : undefined}
      pending={pending || !!rosterNavigation || open && !ready}
      onDismiss={roster.onDismiss} onNew={activateRoster}
      onResume={(entry, control) => activateRoster(control, entry)}
      archiveUnavailable={archiveUnavailable} onRename={renameHistory} onArchive={archiveHistory} onAnswer={answerFromRoster} />, roster.slot) : null}
  </>;
}
function AssistantWorkStep({ item, active, running, onDisclosure, actions }: { actions?: import("react").ReactNode; running: boolean; item: AssistantConversation["turns"][number]["items"][number]; active: boolean; onDisclosure(): void }) {
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => { if (!running) setExpanded(false); }, [running]);
  const failed = ["failed", "declined"].includes(item.status ?? "");
  const shell = item.work?.kind === "execute";
  const Icon = item.kind === "reasoning" ? Brain : shell ? Terminal : item.work?.kind === "edit" ? FilePen : item.kind === "plan" ? ListChecks : Wrench;
  const status = active ? "inProgress" : !running && ["inProgress", "pending"].includes(item.status ?? "") ? "interrupted" : item.status ?? "completed";
  const label = item.kind === "reasoning" ? i18n.t(active ? "Thinking…" : "Thinking") : shell ? "Shell" : item.kind === "plan" ? i18n.t("Steps") : i18n.t("Tool");
  return <><details className="assistant-steps type-helper" data-kind={item.kind} data-status={status} open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary onClick={onDisclosure}><Icon aria-hidden="true" /><span className="type-helper" title={item.text}><span>{label}</span> {item.text.replace(/\s+/g, " ")}</span><Status variant="plain" tone={["inProgress", "pending", "running"].includes(status) ? "progress" : failed ? "error" : "neutral"} hideIndicator={!["inProgress", "pending", "running"].includes(status) && !failed} label={activityStatus(status)} /></summary>
    {item.kind === "tool" ? <pre>{shell ? "$ " : ""}{item.text}{item.work?.detail ? `\n${item.work.detail}` : ""}</pre> : <p>{item.text}</p>}
    {item.work?.truncated ? <p>{i18n.t("Output truncated.")}</p> : null}
  </details>{actions ? <div className="grid gap-2 mb-3">{actions}</div> : null}</>;
}
function activityStatus(value: string) {
  return value === "interrupted" ? i18n.t("Stopped") : ["inProgress", "pending", "running"].includes(value) ? i18n.t("In progress") : ["completed", "success"].includes(value) ? i18n.t("Completed") : value === "failed" ? i18n.t("Failed") : value === "declined" ? i18n.t("Declined") : i18n.t("Unknown status");
}

function isWorkDetail(item: AssistantConversation["turns"][number]["items"][number]) {
  return !["user", "assistant", "question"].includes(item.kind) && (item.kind !== "reasoning" || item.text.trim().length > 0);
}

function isQuestionInProgress(question: import("../../shared/assistant.ts").AssistantQuestionRecord) {
  return question.status === "pending" || question.status === "sending";
}

/** A sent message can be copied or reused as new composer text; it is never edited in place. */
function UserMessage({ text, references, previews, portalContainer, reuseDisabled, onReuse }: {
  text: string; references: AssistantFileReference[]; previews: Record<string, string>; portalContainer: HTMLElement | null; reuseDisabled: boolean; onReuse(text: string): void;
}) {
  return <div className="assistant-user-message">
    <p className="assistant-user" role="group" aria-label={i18n.t("Your message")}><span>{text}</span><ReferenceChips previews={previews} references={references} /></p>
    {text.trim() ? <div className="assistant-user-actions">
      <CopyButton iconOnly text={text} label={i18n.t("Copy message")} portalContainer={portalContainer} />
      <Tooltip><TooltipTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label={i18n.t("Reuse message")} disabled={reuseDisabled} />} onClick={() => onReuse(text)}><TextCursorInput /></TooltipTrigger>
        <TooltipContent>{i18n.t("Reuse message")}</TooltipContent></Tooltip>
    </div> : null}
  </div>;
}

/** Direct choices reuse the existing menu and item interaction. */
function AssistantChoice({ triggerRef, label, value, help, disabled, visible, choiceOpen, onOpenChange, selected, options, onSelect }: {
  triggerRef?: React.Ref<HTMLButtonElement>; label: string; value: string; help: string; disabled: boolean; visible: boolean; choiceOpen: string | null; onOpenChange(open: string | null): void;
  selected: string; options: { value: string; label: string; disabled?: boolean }[]; onSelect(value: string): void;
}) {
  const open = choiceOpen === label, name = i18n.t("{{name}} settings", { name: label });
  const change = (value: boolean) => onOpenChange(value ? label : null);
  useEffect(() => { if (!visible) change(false); }, [visible]);
  return <DropdownMenu open={open && visible && !disabled} onOpenChange={change}>
    {/* A locked choice keeps its reason readable: the wrapper becomes the named keyboard stop. */}
    <Tooltip disabled={open}><TooltipTrigger render={disabled ? <span tabIndex={0} aria-label={name} /> : <span />}>
      <DropdownMenuTrigger disabled={disabled} render={<Button ref={triggerRef} type="button" variant="outline" size="sm" aria-label={name} />}>{value || label}</DropdownMenuTrigger>
    </TooltipTrigger><TooltipContent className="assistant-choice-help pointer-events-none">{label}: {help}</TooltipContent></Tooltip>
    <DropdownMenuContent side="top" align="start" aria-label={label} className="assistant-choices">
      {options.map(option => <DropdownMenuItem disabled={option.disabled} key={option.value} aria-current={selected === option.value ? "true" : undefined} onClick={() => onSelect(option.value)}>
        <Check aria-hidden="true" style={{ visibility: selected === option.value ? "visible" : "hidden" }} />{option.label}
      </DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}

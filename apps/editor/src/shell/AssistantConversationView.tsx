import { PanelScroll } from "../components/ui/scrollbar.tsx";
import type { HostClient } from "../host-client.ts";
import SourceCompare, { type Comparison } from "./SourceCompare.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { saveFirstDefault, type createAssistantRequest } from "../assistant-api.ts";
import { tabNames } from "../document-tabs.ts";
import { AssistantQuestion } from "./AssistantQuestion.tsx";
import { AssistantUsageLine } from "./AssistantUsageLine.tsx";
import { ProviderIcon } from "./ProviderIcon.tsx";
import { AssistantModelMenu, type ModelMenuGroup } from "./AssistantModelMenu.tsx";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type RefObject, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { Paperclip, TextCursorInput, ArrowUp, ArrowDown, Square, Check, Brain, ChevronRight, Terminal, FilePen, Wrench, ListChecks, Shield } from "lucide-react";
import { ASSISTANT, canCompact, compacting, compactionOnly, providerCli, type AiProvider, type AssistantUserInput, type AssistantUserInputAnswers, type AssistantSettings, type AssistantConversation, type AssistantConversationItem, type AssistantConversationInfo, type AssistantConversationListEntry, type AiModels, type AssistantFileReference } from "../../shared/assistant.ts";
import { Button } from "@/components/ui/button.tsx";
import { EmptyState } from "@/components/ui/screen-parts.tsx";
import { Status } from "@/components/ui/status.tsx";
import { FieldError, InPlaceStatus } from "../ui/primitives.tsx";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip.tsx";
import { i18n, type MessageKey } from "../i18n.ts";
import "./assistant.css";
import { CopyButton } from "../components/CopyButton.tsx";
import { AssistantAnswer } from "./AssistantAnswer.tsx";
import { FolderDialog } from "./FolderDialog.tsx";
import { browseHostFolder, browseInsideRoots, folderPlaces } from "./folder-requests.ts";
import { splitDocumentPath } from "./document-path.ts";
import { isScreenPath } from "../views/screen-path.ts";
import type { FolderPlace } from "../../shared/document-protocol.ts";
import { PROVIDER_CHOICES, pathName, providerDescription, providerLabel } from "./AssistantHistory.tsx";
import { AssistantComposer, ReferenceChips, hasSkillToken, useComposerDraft } from "./AssistantComposer.tsx";
import { answerCards, answerText, commentaryRow, responseRows, workCounts } from "./assistant-transcript.ts";
import { TranscriptOutline } from "./TranscriptOutline.tsx";
import { useTranscriptScroll } from "./useTranscriptScroll.ts";
import { errorText, useAssistantConversation, type AssistantLocalSubmission } from "./useAssistantConversation.ts";
import type { MessageGroups } from "../timeseries/shown-groups.ts";
import type { ReferenceRequest } from "../assistant-reference-handoff.ts";
import { listedFile, refusedFilesText, type DroppedFile } from "./dropped-files.ts";
import { useAssistantProviderOptions } from "./useAssistantProviderOptions.ts";
import { AssistantProviderSetup, FIRST_RUN } from "./AssistantProviderSetup.tsx";
import type { useAssistantConversationList, ViewedConversation, AssistantButtonStatus } from "./useAssistantConversationList.ts";

type AssistantConversationViewState = ReturnType<typeof useAssistantConversationView>;

/**
 * One conversation as a view: the conversation's state and observation, its local submissions, the action lock and
 * its error, the composer draft, the choice menus and the transcript position. The surface that places the view
 * calls this hook, renders `AssistantConversationView` and decides which conversation it shows through the returned
 * actions; the action lock and error are shared with that surface's own actions.
 */
export function useAssistantConversationView({ client, request, list, open, conversationId, initialMessage, inTab, historyOpen = false, closeHistory = () => {}, navigating = false, onViewing, submissions, setSubmissions, settingsRevision, onSettingsSaved, providerReadRevision, onProviderRecheck, onTurnFinished, onUndoChange, onOpen, referenceRequest, onReferenceConsumed, onSettings, settingsDisabled, windowId, documentPath, messageGroups, folders, container, historyControl }: {
  client: HostClient; request: ReturnType<typeof createAssistantRequest>; list: ReturnType<typeof useAssistantConversationList>;
  /** The place shows this view. A hidden view keeps observing admitted work. */
  open: boolean;
  /** The conversation a tab shows; the panel leaves it out and chooses through the returned actions. */
  conversationId?: string;
  /** The text the composer starts with. */
  initialMessage?: string;
  /** The panel's check that a conversation is open in a tab; its remembered conversation is not resumed there too. */
  inTab?(conversationId: string): boolean;
  /** A conversation list covers the transcript; the view's own actions close it. */
  historyOpen?: boolean; closeHistory?(): void;
  /** The place is about to choose the conversation: no remembered resume and no opening focus. */
  navigating?: boolean;
  onViewing(viewing: ViewedConversation | undefined): void;
  submissions: AssistantLocalSubmission[]; setSubmissions: Dispatch<SetStateAction<AssistantLocalSubmission[]>>; settingsRevision: number;
  /** The view saved the Assistant settings defaults. */
  onSettingsSaved(): void;
  providerReadRevision: number; onProviderRecheck(): void;
  onTurnFinished(): void;
  onUndoChange(path: string, undo: () => Promise<unknown>): Promise<boolean>;
  onOpen(path: string, client: HostClient): Promise<void>;
  referenceRequest?: ReferenceRequest;
  onReferenceConsumed(request: ReferenceRequest): void;
  /** Opens Assistant settings, on `provider`'s diagnostics when given. */
  onSettings(provider?: AiProvider): void; settingsDisabled?: boolean;
  windowId: string; documentPath: string; messageGroups: MessageGroups; folders: string[];
  /** Where the view's popups and errors render. */
  container: RefObject<HTMLElement | null>;
  /** Where resume and history errors point once their own control is gone; without it, the send button. */
  historyControl?: RefObject<HTMLButtonElement | null>;
}) {
  useTranslation();

  const changeFocus = useRef<HTMLElement | null>(null);
  const [changeComparison, setChangeComparison] = useState<{ path: string; label: string; load(signal: AbortSignal): Promise<Comparison> }>();
  const [imagePreviews, setImagePreviews] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState("");
  const [problemControl, setProblemControl] = useState<HTMLElement | null>(null);
  const [historyAction, setHistoryAction] = useState(false);
  const problemId = useId();
  const sendControl = useRef<HTMLButtonElement>(null);
  const providerControl = useRef<HTMLButtonElement>(null);
  /** The provider the person chose in this view's provider choice while there was no default, until it is saved. */
  const chosen = useRef<AiProvider>(undefined);
  const [actionPending, setPending] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [uploadingImages, setUploadingImages] = useState(false);
  const attachments = useRef(Promise.resolve());
  const pendingAttachments = useRef(0);
  const busy = useRef(false);
  // `models`, `clearProviderProblem` and `draft` come from the hooks below; these callbacks run only after this render.
  const { settings, ready, setup, target, owner, resumeProblem, clearResumeProblem, conversation, setConversation, current, provider, permissionMode, model, effort, mode,
    setPermissionMode, setModel, setEffort, setMode, active, unresolved, visibleSubmissions, leaveSubmissionScope, leaveConversation, applyDefaults, switchProvider,
    catalogArrived, send: sendMessage, retry, discard, resume, answer } = useAssistantConversation({ request, open, skipInitialResume: navigating, conversationId, inTab, settingsRevision, submissions, setSubmissions, onProviderRecheck, onTurnFinished, setProblem,
    folders, windowId, documentPath, messageGroups, catalog: () => models, onChooseProvider: (_, changed) => { if (changed) { clearProviderProblem(); draft.dropSkills(); } } });
  const awaitingReceipt = unresolved.some(value => value.receipt.status === "pending");
  const pending = actionPending || uploadingImages || (!owner && awaitingReceipt);
  const { models, setModels, providerProblem, modelProblem, clearProviderProblem, providerStatus, preparing, providerConfirmed } = useAssistantProviderOptions({
    request, open, ready: ready && !target && !navigating, provider, opening: target?.promise && (target.provider ?? list.entries?.find(entry => entry.id === target.id)?.provider ?? provider), providerReadRevision, onModels: catalogArrived, onReady: ready => offerFirstDefault(ready) });
  const [choicesOpen, setChoicesOpen] = useState<string | null>(null);
  if (!open && choicesOpen !== null) setChoicesOpen(null);
  const { transcript, transcriptContent, away, unread, jumpToBottom, readPosition, holdDisclosure, followLayout, releaseOnWheel } =
    useTranscriptScroll({ open, historyOpen, conversationId: conversation?.id, content: [conversation?.turns, conversation?.userInput, visibleSubmissions] });
  const draft = useComposerDraft({ request, open, provider, initialMessage });
  const { input, message, references } = draft;
  const initialFocus = useRef(false);
  const openedSettings = useRef(settingsRevision), providerVersion = useRef(0);
  const enabled = !!settings;
  const usesCopilotCli = !!provider && providerCli(provider) === "copilot";
  const supportsSteering = conversation?.supportsSteering !== false && !(conversation && compacting(conversation));
  const showStop = active && (!supportsSteering || (!message.trim() && !references.length));
  const composerAction = i18n.t(showStop ? "Stop response" : active ? "Steer conversation" : "Send message");
  // Read acknowledgement is local presentation state; conversation/submission owners stay unchanged.
  const lastTurn = conversation?.turns.findLast(turn => !compactionOnly(turn));
  const changePaths = [...new Set(conversation?.turns.flatMap(turn => turn.items.flatMap(item => item.fileChanges ?? [])))];
  const changeLabels = new Map(tabNames(changePaths.map(path => ({ path }))).map((label, index) => [changePaths[index]!, label]));
  // A reader scrolled up has not seen what arrives below; reaching the bottom reads it. `unread` follows one commit
  // after the content that sets it, so `away` alone keeps a turn that finishes below the reader from being read.
  const viewingId = open && !historyOpen && !navigating && !away ? conversation?.id : undefined;
  const turnId = lastTurn?.id, turnStatus = lastTurn?.status;
  useLayoutEffect(() => {
    onViewing(viewingId ? { id: viewingId, turn: turnId && turnStatus ? { id: turnId, status: turnStatus } : undefined } : undefined);
  }, [onViewing, viewingId, turnId, turnStatus]);
  const unseenTurn = !!conversation && !!lastTurn && list.seen[conversation.id] !== lastTurn.id;
  const needsAttention = !!conversation?.userInput || conversation?.turns.some(turn => turn.items.some(item => item.question?.status === "unknown")) || lastTurn?.status === "failed" && unseenTurn || unresolved.some(value => ["rejected", "unknown"].includes(value.receipt.status));
  const working = active || awaitingReceipt;
  /** This view's own conversation, including local sends the Host list does not know yet. */
  const status: AssistantButtonStatus = needsAttention ? "attention" : working ? "working" : lastTurn?.status === "completed" && unseenTurn ? "completed" : undefined;
  // A reopen focuses the existing draft immediately. Only a first opening waits for settings.
  useEffect(() => {
    const refreshingSettings = openedSettings.current !== settingsRevision;
    openedSettings.current = settingsRevision;
    if (!open) return;
    initialFocus.current = !refreshingSettings && !navigating;
    if (initialFocus.current && ready && !setup) {
      initialFocus.current = false;
      input.current?.focus();
    }
    // A later focus move belongs to the user or another UI, even if setup is slow.
    const cancelInitialFocus = () => { initialFocus.current = false; };
    document.addEventListener("focusin", cancelInitialFocus);
    setProblem(""); setProblemControl(null); setHistoryAction(false);
    return () => {
      initialFocus.current = false;
      document.removeEventListener("focusin", cancelInitialFocus);
    };
  }, [open, settingsRevision]);
  // Hiding the view is not a provider/scope change: a late send reply still belongs here.
  useEffect(() => () => {
    providerVersion.current++; busy.current = false; setPending(false);
    attachments.current = Promise.resolve(); pendingAttachments.current = 0; setAttaching(false); setUploadingImages(false);
  }, [settingsRevision]);
  // The attachment queue and its provider-change invalidation stay together with `providerVersion`.
  const attach = (work: (isCurrent: () => boolean) => Promise<void>, images: boolean) => {
    const version = providerVersion.current, isCurrent = () => version === providerVersion.current;
    pendingAttachments.current++;
    setAttaching(true); if (images) setUploadingImages(true); setProblem("");
    // Chain batches separately from other actions; never discard an accepted paste.
    attachments.current = attachments.current.then(() => work(isCurrent)).catch(error => {
      if (isCurrent()) { setProblemControl(input.current); setHistoryAction(false); setProblem(i18n.t(error.message, { defaultValue: error.message })); }
    }).finally(() => {
      if (isCurrent() && --pendingAttachments.current === 0) { setAttaching(false); setUploadingImages(false); }
    });
  };
  const uploadImage = async (image: File, isCurrent: () => boolean) => {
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
  };
  const pasteImages = (images: File[]) => attach(async isCurrent => {
    for (const image of images) {
      if (!isCurrent()) return;
      await uploadImage(image, isCurrent);
    }
  }, true);
  useLayoutEffect(() => {
    if (open && ready && enabled && !setup && initialFocus.current) {
      initialFocus.current = false;
      input.current?.focus();
    }
  }, [open, ready, enabled, setup]);
  /** One action at a time across the view and its place; a provider change makes a late reply stale. */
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
  const canSend = !(conversation && compacting(conversation)) && ready && enabled && !setup && !navigating && (!!target || !!provider && !!model) && !awaitingReceipt;
  const compact = conversation && canCompact(conversation) ? {
    disabled: active || pending || awaitingReceipt || compacting(conversation),
    run: () => void run(async isCurrent => {
      closeHistory();
      jumpToBottom();
      const next = await request<AssistantConversation>(ASSISTANT.conversationsRoute, { action: "compact", id: conversation.id });
      if (isCurrent() && current.current?.id === conversation.id) setConversation(next);
    }),
  } : undefined;
  const send = async () => {
    if (busy.current || pendingAttachments.current || !canSend || active && !supportsSteering) return;
    const value = message.trim(); if (!value && !references.length) return;
    if (value === "/compact") {
      if (compact && !compact.disabled) { draft.change("", 0); compact.run(); }
      return;
    }
    const files = references.filter(file => file.kind !== "skill" || hasSkillToken(value, file.name));
    draft.clear(); closeHistory(); input.current?.focus();
    jumpToBottom();
    if (target) {
      // Waiting for a particular conversation does not lock navigation to other conversations.
      setProblem(""); setProblemControl(sendControl.current); setHistoryAction(false);
      const version = providerVersion.current;
      await sendMessage(value, files, () => version === providerVersion.current);
    } else await run(isCurrent => sendMessage(value, files, isCurrent));
    void list.load().catch(() => undefined);
  };
  // "Add to chat", a dropped file or tab and the composer file picker attach the same explicit file chip.
  const addFileReference = (path: string) => { draft.addReference({ path, name: pathName(path), kind: "file" }); closeHistory(); };
  useEffect(() => {
    if (!referenceRequest) return;
    if ("path" in referenceRequest) addFileReference(referenceRequest.path);
    else addDropped(referenceRequest.dropped);
    if (referenceRequest.focus) input.current?.focus();
    onReferenceConsumed(referenceRequest);
  }, [referenceRequest, onReferenceConsumed]);
  const [choosingFile, setChoosingFile] = useState(false);
  const fileButton = useRef<HTMLButtonElement>(null), filePicked = useRef(false);
  const fileLimits = ready && !target && permissionMode === "full-access" ? undefined : folders;
  const folderKey = fileLimits?.join("\n");
  const browseFiles = useCallback((path: string, client: HostClient) => fileLimits
    ? browseInsideRoots(fileLimits, path, client) : browseHostFolder(path, "all", client), [folderKey]);
  const fileRoots = useCallback(async (client: HostClient): Promise<FolderPlace[]> => fileLimits
    ? fileLimits.map(path => ({ kind: "root", name: pathName(path), path })) : folderPlaces(client), [folderKey]);
  const fileStart = documentPath && (!fileLimits || isScreenPath(documentPath, fileLimits))
    ? splitDocumentPath(documentPath).directory : fileLimits?.[0] ?? "";
  const chooseFile = async (path: string) => {
    const listing = await browseFiles(splitDocumentPath(path).directory, client);
    const entry = listing.entries.find(value => value.path === path);
    if (!entry || entry.kind === "folder") return i18n.t("Unavailable");
    filePicked.current = true; addFileReference(entry.path);
    return "";
  };
  /** Adds what "Add file" would, or a pasted image when the path is unknown, and reports the rest together. */
  const addDropped = (dropped: DroppedFile[]) => {
    const image = ({ folder, path, file }: DroppedFile) => !folder && !path && file.type.startsWith("image/");
    const place = draft.place.current;
    attach(async sameSettings => {
      // A result must not follow the composer to another conversation.
      const isCurrent = () => sameSettings() && place === draft.place.current;
      const refused: { name: string; reason: string }[] = [];
      const listings = new Map<string, ReturnType<typeof browseFiles>>();
      const browse = (folder: string) => {
        if (!listings.has(folder)) listings.set(folder, browseFiles(folder, client));
        return listings.get(folder)!;
      };
      for (const item of dropped) {
        if (!isCurrent()) return;
        try {
          if (item.folder) throw new Error("Folders cannot be added.");
          if (image(item)) await uploadImage(item.file, isCurrent);
          else if (item.path) {
            const path = await listedFile(item.path, fileLimits, browse);
            if (isCurrent()) addFileReference(path);
          } else throw new Error(window.litzioDesktop ? "The file is not saved on this PC. Save it first, then add it."
            : "The browser does not share the file’s location. Use Add file.");
        } catch (error) { refused.push({ name: item.file.name, reason: errorText(error) }); }
      }
      // The whole composer is the anchor: the list opens above it and leaves the added chips, Add file and Send visible.
      if (refused.length && isCurrent()) showProblem(input.current?.form ?? null, refusedFilesText(refused), false);
    }, dropped.some(image));
  };
  const copilot = conversation?.copilot ?? models?.copilot;
  const effortHelp: MessageKey = copilot?.reasoningEffortSource === "cli"
    ? "Copilot CLI reasoning effort is fixed for a conversation. Start a new conversation to change it."
    : "Model, reasoning effort and mode changes apply to the next message.";
  const currentEffortHelp = copilot?.reasoningEffortSource === "config" && copilot.reasoningEfforts?.length && conversation?.model === model
    ? i18n.t("Current model reasoning effort: {{value}}.", { value: i18n.t(conversation.reasoningEffort as MessageKey) }) : "";
  const catalogModel = models?.models.find(value => value.model === model);
  const efforts = provider === "ollama" ? catalogModel?.supportedReasoningEfforts : copilot?.reasoningEfforts ?? catalogModel?.supportedReasoningEfforts;
  const effectiveEffort = provider === "ollama" && catalogModel && !efforts?.some(value => value.reasoningEffort === effort) ? catalogModel.defaultReasoningEffort : effort;
  // The next message sends the effort the choice shows.
  if (effort !== effectiveEffort) setEffort(effectiveEffort);
  const effortLabel = (value: string) => i18n.t((provider === "ollama" && efforts?.find(option => option.reasoningEffort === value)?.description || value) as MessageKey);
  // A provider failure reaches both the diagnostic and the model list; report that reason once.
  const providerNotice = setup || (!target ? providerProblem : "");
  const errorNotice = resumeProblem?.message || problem || (!target ? modelProblem : "");
  const errorAnchor = !resumeProblem && !problem && modelProblem && !historyAction ? providerControl.current : problemControl?.isConnected ? problemControl
    : (resumeProblem || historyAction) && historyControl?.current || sendControl.current;
  /** Shows a problem that did not come from an action, beside `control`; `fromHistory` also sets where a lost control's error points. */
  const showProblem = (control: HTMLElement | null, message: string, fromHistory?: boolean) => {
    setProblemControl(control); if (fromHistory !== undefined) setHistoryAction(fromHistory); setProblem(message);
  };
  const startConversation = (movingToTab = false) => {
    // Opening a tab leaves the unsent draft in the panel, just as for a fully opened conversation.
    chosen.current = undefined;
    draft.switchDraft(owner, !!target?.promise && !movingToTab);
    leaveConversation();
    applyDefaults(provider === settings?.provider ? models : undefined);
  };
  const newConversation = (control: HTMLElement | null) => run(async () => {
    startConversation();
    closeHistory(); input.current?.focus();
  }, control);
  const releaseConversation = () => run(async () => startConversation(true));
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
    if (!archived || owner !== info.id) return;
    startConversation();
  }, control ?? historyControl?.current ?? null, true);
  const resumeHistory = async (entry: Pick<AssistantConversationInfo, "id" | "provider">, control: HTMLElement | null, fromOutsidePanel = false) => {
    if (busy.current || !settings) return;
    setProblem(""); setProblemControl(control); setHistoryAction(true);
    if (fromOutsidePanel) closeHistory();
    // An earlier conversation's provider is not a choice made here.
    chosen.current = undefined;
    draft.switchDraft(owner, !!target?.promise, entry.id);
    if (!fromOutsidePanel || current.current?.id !== entry.id) resume(entry, settings, false, fromOutsidePanel ? undefined : closeHistory);
    input.current?.focus();
  };
  /**
   * Without a default provider, the provider the person chose here becomes the default once it is ready, with this
   * view's model and reasoning effort (the first model's before its list arrives); the view's own choices and draft
   * stay. A later choice makes the save stale. Replies call this after later renders, so it reads `firstDefaultView`.
   */
  const firstDefaultView = useRef({ settings, conversation, target, provider, model, effort: effectiveEffort, onSettingsSaved });
  firstDefaultView.current = { settings, conversation, target, provider, model, effort: effectiveEffort, onSettingsSaved };
  const savingDefault = useRef(false);
  const offerFirstDefault = (ready: AiProvider) => {
    const view = firstDefaultView.current;
    if (chosen.current !== ready || view.settings?.provider !== "" || view.conversation || view.target || savingDefault.current) return;
    savingDefault.current = true;
    const shown = view.provider === ready && view.model ? { model: view.model, reasoningEffort: view.effort } : undefined;
    void (shown ? Promise.resolve(shown) : request<AiModels>(`${ASSISTANT.modelsRoute}?provider=${ready}&cache=prefer`).then(catalog => {
      const first = catalog.models[0];
      if (!first) throw new Error("Could not save Assistant settings.");
      return { model: first.model, reasoningEffort: first.defaultReasoningEffort };
    })).then(choice => chosen.current === ready ? saveFirstDefault(client, { provider: ready, ...choice }) : undefined).then(result => {
      if (!result) return;
      if (chosen.current === ready) chosen.current = undefined;
      if (result.saved) firstDefaultView.current.onSettingsSaved();
    }, (error: Error) => { if (chosen.current === ready) showProblem(providerControl.current, error.message); })
      .finally(() => { savingDefault.current = false; });
  };
  /** The person chose `selected` in this view; choosing the ready provider again retries a failed save. */
  const chooseProvider = (selected: AiProvider) => {
    chosen.current = settings?.provider === "" ? selected : undefined;
    if (selected !== provider || !providerConfirmed) return;
    setProblem(""); offerFirstDefault(selected);
  };
  const usage = conversation?.tokenUsage, percent = usage?.limit ? Math.min(100, Math.round(usage.used / usage.limit * 100)) : null;
  const submitAnswer = (question: AssistantUserInput, answers: AssistantUserInputAnswers, control: HTMLElement | null) => run(async () => { await answer(conversation!.id, question, answers); }, control);
  const retrySubmission = (value: AssistantLocalSubmission, control: HTMLElement, sendAsNew = false) => run(isCurrent => retry(value, sendAsNew, isCurrent), control);
  return {
    // For the place: what it shows and the actions it starts through this view.
    ready, setup, target, owner, canSend, modelProblem, awaitingReceipt, pending, busy, conversation, status, run, setProblem, showProblem, answer, problemId, problemControl, errorNotice, errorAnchor, resumeProblem, providerNotice,
    providerStatus, providerProblem, providerConfirmed, preparing, onProviderRecheck, reopen: () => { if (target && settings) resume(target, settings); },
    newConversation, releaseConversation, resumeHistory, renameHistory, archiveHistory, archiveUnavailable,
    comparing: !!changeComparison, choicesOpen, setChoicesOpen, onSettings, settingsDisabled, chooseProvider,
    // For `AssistantConversationView`.
    conversationId, client, request, fileLimits, open, historyOpen, closeHistory, onOpen, onUndoChange, container, changeFocus, changeComparison, setChangeComparison, imagePreviews,
    transcript, transcriptContent, away, unread, jumpToBottom, readPosition, holdDisclosure, followLayout, releaseOnWheel,
    setConversation, enabled, draft, input, message, references, changeLabels, unresolved, submitAnswer, retrySubmission, discard, send, pasteImages,
    attaching, uploadingImages, models, setModels, catalogModel, provider, providerControl, leaveSubmissionScope, switchProvider, active, usesCopilotCli, supportsSteering, copilot, effortHelp, currentEffortHelp,
    efforts, effectiveEffort, effortLabel, model, setModel, effort, setEffort, permissionMode, setPermissionMode, settings, mode, setMode,
    compact, fileButton, filePicked, choosingFile, setChoosingFile, fileStart, browseFiles, fileRoots, chooseFile, usage, percent, sendControl, showStop, composerAction,
  };
}

/** The last action's error beside the control that started it. */
export function AssistantActionError({ view, portalContainer }: { view: AssistantConversationViewState; portalContainer: HTMLElement | null | undefined }) {
  const { errorAnchor, errorNotice, problemId, resumeProblem, settingsDisabled, onSettings, target } = view;
  return errorAnchor && errorNotice ? <FieldError
      id={problemId} anchor={errorAnchor} portalContainer={portalContainer}>
      <div className="grid justify-items-start gap-2">
        <span className="whitespace-pre-line">{i18n.t(errorNotice, { defaultValue: errorNotice })}</span>
        {resumeProblem?.providerUnavailable ? <Button type="button" size="sm" variant="outline" disabled={settingsDisabled} onClick={() => onSettings(target?.provider)}>{i18n.t("Open Assistant settings")}</Button> : null}
      </div>
    </FieldError> : null;
}

/** Transcript, local submission rows, composer and choices of one conversation view. `history` replaces the turns while shown. */
export function AssistantConversationView({ view, history }: { view: AssistantConversationViewState; history?: ReactNode }) {
  const { conversationId, client, request, fileLimits, open, historyOpen, closeHistory, onOpen, onUndoChange, container, changeFocus, changeComparison, setChangeComparison, imagePreviews,
    transcript, transcriptContent, away, unread, jumpToBottom, readPosition, holdDisclosure, followLayout, releaseOnWheel,
    conversation, setConversation, ready, enabled, setup, target, canSend, modelProblem, awaitingReceipt, pending, run, draft, input, message, references, changeLabels, unresolved, submitAnswer, retrySubmission, discard,
    send, pasteImages, attaching, uploadingImages, models, setModels, catalogModel, provider, providerControl, leaveSubmissionScope, switchProvider, active, usesCopilotCli, supportsSteering, copilot,
    effortHelp, currentEffortHelp, efforts, effectiveEffort, effortLabel, model, setModel, effort, setEffort, permissionMode, setPermissionMode, settings, mode, setMode,
    choicesOpen, setChoicesOpen, providerNotice, onSettings, settingsDisabled, providerStatus, providerProblem, providerConfirmed, preparing, onProviderRecheck, resumeProblem, reopen, chooseProvider,
    compact, fileButton, filePicked, choosingFile, setChoosingFile, fileStart, browseFiles, fileRoots, chooseFile, usage, percent, sendControl, showStop, composerAction } = view;
  const panel = container;
  // Reaching the bottom removes the jump, also while it has focus; the composer is its next Tab stop.
  const jumpFocus = useCallback((button: HTMLButtonElement | null) => {
    if (button) return () => { if (button.contains(button.ownerDocument.activeElement)) input.current?.focus({ preventScroll: true }); };
  }, [input]);
  const submissionActions = (value: AssistantLocalSubmission) => {
    const status = value.receipt.status;
    if (status === "accepted") return null;
    return <div className="assistant-submission-status type-helper">
      <span role="status"><Status variant="plain" tone={status === "pending" ? "progress" : status === "rejected" ? "error" : "warning"} label={i18n.t(value.waitingForResume ? "Waiting to send…" : status === "pending" ? "Sending…" : status === "rejected" ? "Failed" : "Needs confirmation")} /></span>
      {value.receipt.error && status !== "rejected" ? <span>{i18n.t(value.receipt.error, { defaultValue: value.receipt.error })}</span> : null}
      {status !== "pending" ? <Button variant="outline" size="sm" disabled={pending || awaitingReceipt}
        aria-description={status === "rejected" && value.receipt.error ? i18n.t(value.receipt.error, { defaultValue: value.receipt.error }) : undefined}
        title={status === "rejected" && value.receipt.error ? i18n.t(value.receipt.error, { defaultValue: value.receipt.error }) : undefined}
        onClick={event => void retrySubmission(value, event.currentTarget)}>{i18n.t("Retry")}</Button> : null}
      {status === "unknown" && value.receipt.error === "Unable to confirm acceptance" ? <Tooltip><TooltipTrigger
        render={<Button variant="outline" size="sm" disabled={pending || awaitingReceipt} />} onClick={event => void retrySubmission(value, event.currentTarget, true)}>{i18n.t("Send as new")}</TooltipTrigger>
        <TooltipContent>{i18n.t("Send the original message as a new request. The previous request may already have run.")}</TooltipContent>
      </Tooltip> : null}
      {status !== "pending" ? <Button variant="ghost" size="sm" disabled={pending} onClick={() => discard(value)}>{i18n.t("Discard message")}</Button> : null}
    </div>;
  };
  // A provider that is not ready offers no model; its setup line says what to do.
  const modelName = provider && !providerNotice ? catalogModel?.displayName ?? model : "";
  const effortName = modelName && efforts?.length ? effortLabel(effectiveEffort) : undefined;
  const choiceLocked = active || pending || awaitingReceipt;
  const modelGroups: ModelMenuGroup[] = [{
    label: i18n.t("Provider"), value: provider, disabled: !!conversation || active || pending || !ready,
    options: PROVIDER_CHOICES.map(value => ({ value, label: providerLabel(value), description: providerDescription(value), icon: <ProviderIcon provider={value} /> })),
    help: i18n.t("These choices apply only to this conversation. Defaults are in Assistant settings."),
    locked: conversation ? i18n.t("Provider is fixed after a conversation starts. Start a new conversation to change it.") : undefined,
    onSelect: selection => {
      // The choice holds whether or not the provider is ready; its model list and readiness follow.
      const selected = selection as AiProvider;
      chooseProvider(selected);
      if (selected === provider) return;
      leaveSubmissionScope(); switchProvider(selected);
      draft.closeMention(); closeHistory();
    },
  }];
  if (modelName && models) modelGroups.push({
    label: i18n.t("Model"), value: model, list: true, disabled: choiceLocked, help: catalogModel?.description || i18n.t(effortHelp),
    options: models.models.map(value => ({ value: value.model, label: value.displayName })),
    onSelect: selection => { const value = models.models.find(model => model.model === selection)!; setModel(value.model); if (provider === "ollama" ? !value.supportedReasoningEfforts.some(option => option.reasoningEffort === effort) : !conversation || provider === "codex") setEffort(value.defaultReasoningEffort); },
  });
  if (modelName && efforts?.length) {
    const fixed = !!conversation && copilot?.reasoningEffortSource === "cli";
    modelGroups.push({
      label: i18n.t("Reasoning effort"), value: effectiveEffort, disabled: choiceLocked || !catalogModel || fixed, onSelect: setEffort,
      help: [i18n.t(effortHelp), currentEffortHelp].filter(Boolean).join(" "), locked: fixed ? i18n.t(effortHelp) : undefined,
      scale: effortLabel(effectiveEffort),
      options: efforts.map(value => ({ value: value.reasoningEffort, label: effortLabel(value.reasoningEffort) })),
    });
  }
  if (usesCopilotCli && copilot?.modes.length) modelGroups.push({
    label: i18n.t("Session mode"), value: mode, disabled: choiceLocked, help: i18n.t("Model, reasoning effort and mode changes apply to the next message."),
    options: copilot.modes.map(value => ({ value: value.id, label: value.name })), onSelect: setMode,
  });
  const steerTurn = supportsSteering && conversation?.turns.find(turn => turn.status === "inProgress");
  const cards = answerCards(conversation?.turns ?? []);
  const localRows = unresolved.map(value =>
        <div key={value.receipt.id} className="assistant-submission">
          <UserMessage text={value.text} references={value.references} previews={imagePreviews} portalContainer={panel.current} reuseDisabled={!ready || !enabled || !!setup} onReuse={draft.reuse} />
          {submissionActions(value)}
        </div>);
  return <>
    {changeComparison ? <Dialog open onOpenChange={value => { if (!value) setChangeComparison(undefined); }}>
      <DialogContent className="recovery-prompt-comparing" finalFocus={changeFocus}><DialogHeader><DialogTitle>{i18n.t("View changes")}: {changeComparison.label}</DialogTitle></DialogHeader>
        <SourceCompare load={changeComparison.load} assistant visual={{ client, path: changeComparison.path }} />
      </DialogContent>
    </Dialog> : null}
    <div className={history ? "assistant-reading" : "assistant-reading assistant-reading--conversation"}>
    <PanelScroll viewport={<div ref={transcript} className="assistant-transcript" aria-label={i18n.t("Conversation")} onScroll={readPosition}
      onWheel={releaseOnWheel} />}>
    <div ref={transcriptContent}>
      {history ?? conversation?.turns.map(turn => {
        const running = turn.status === "inProgress", waiting = conversation.userInput?.turnId === turn.id;
        const parts = responseRows(turn.items, cards, running), copied = answerText(parts);
        const last = parts.at(-1), lastRow = last && !("user" in last) ? last.rows.at(-1) : undefined;
        // The current step takes the status text's place, so the status itself is then only read aloud.
        const live = running && !waiting && lastRow?.kind === "work" ? lastRow : undefined;
        const asked = running && (waiting || turn.items.some(item => item.question && isQuestionInProgress(item.question))) ? commentaryRow(parts) : undefined;
        const changed = running ? [] : [...new Set(turn.items.flatMap(item => item.fileChanges ?? []))];
        return <section key={`${conversation.id}:${turn.id}`} className="assistant-turn" data-status={turn.status}>
          {parts.map(part => "user" in part ? <div key={part.user.id} data-outline-message={part.user.text.trim().split(/[\r\n\u2028\u2029]/, 1)[0]}>
            <UserMessage text={part.user.text} references={part.user.references ?? []} previews={imagePreviews} portalContainer={panel.current} reuseDisabled={!ready || !enabled || !!setup} onReuse={draft.reuse} />
          </div> : <div key={part.id} className="assistant-response" role={compactionOnly(turn) ? undefined : "group"} aria-label={compactionOnly(turn) ? undefined : i18n.t("Assistant response")}>
            {part.rows.map(row => {
              const text = (item: AssistantConversationItem, streaming: boolean) => <AssistantAnswer key={item.id} source={item.text} streaming={streaming} portalContainer={panel.current} onLayout={followLayout} onOpen={path => void onOpen(path, client)} />;
              if (row.kind === "compaction") {
                const state = compactionOnly(turn) && turn.status !== "completed" ? turn.status : row.item.status;
                const failed = state === "failed", reason = row.item.text || turn.error;
                return state === "interrupted" ? null : <div className="assistant-compaction type-helper" role={failed ? "alert" : "status"} key={row.item.id}>
                  {failed ? <span>{i18n.t("Could not summarize the conversation")} · {reason ? i18n.t(reason, { defaultValue: reason }) : i18n.t("The provider did not return a summary.")}
                    {compact && <Button type="button" size="sm" variant="ghost" disabled={compact.disabled} onClick={compact.run}>{i18n.t("Retry")}</Button>}</span>
                    : i18n.t(state === "inProgress" ? "Summarizing the conversation…" : state === "empty" ? "Nothing to summarize." : "Earlier conversation summarized")}
                </div>;
              }
              if (row.kind === "question") return isQuestionInProgress(row.item.question!) ? null : <AssistantQuestion key={row.item.id} question={row.item.question!} />;
              if (row.kind === "answer") return <div key={row.item.id} className="assistant-reply">{text(row.item, running)}</div>;
              return <AssistantWork key={row.id} items={row.items} live={row === live} asked={row === asked} running={running} last={turn.items.at(-1)} onDisclosure={holdDisclosure} text={text} />;
            })}
          </div>)}
          {changed.length || copied.trim() ? <div className="assistant-turn-foot">
            {/* The rows are one line apart: a description must not take the clicks meant for the row it covers. */}
            {changed.map(path => {
              const name = pathName(path);
              const label = changeLabels.get(path) ?? name;
              const target = label === name ? "" : `: ${label}`;
              return <div className="assistant-file-change" data-testid="assistant-file-change" data-path={path} key={path}>
                <span title={path}>{label}</span>
                <Tooltip disableHoverablePopup><TooltipTrigger render={<Button size="sm" variant="ghost" aria-label={target ? i18n.t("View changes") + target : undefined} disabled={pending} />} onClick={event => {
                  changeFocus.current = event.currentTarget;
                  const body = { action: "file-change-compare", id: conversation.id, turnId: turn.id, path };
                  setChangeComparison({ path, label, load: signal => request<Comparison>(ASSISTANT.conversationsRoute, body, signal) });
                }}>{i18n.t("View changes")}</TooltipTrigger><TooltipContent>{i18n.t("Compare the content before this turn with the current disk file.")}</TooltipContent></Tooltip>
                <Tooltip disableHoverablePopup><TooltipTrigger render={<Button size="sm" variant="ghost" aria-label={target ? i18n.t("Undo change") + target : undefined} disabled={pending} />} onClick={event => void run(async () => {
                  await onUndoChange(path, () => request(ASSISTANT.conversationsRoute, { action: "file-change-undo", id: conversation.id, turnId: turn.id, path }));
                }, event.currentTarget)}>{i18n.t("Undo change")}</TooltipTrigger><TooltipContent>{i18n.t("Restore the content before this turn only if the file has not changed since the assistant edit.")}</TooltipContent></Tooltip>
              </div>;
            })}
            {copied.trim() ? <div className="assistant-turn-actions">
              <CopyButton iconOnly text={copied} label={i18n.t("Copy answer")} portalContainer={panel.current} />
              {turn.model && !running ? <AnsweringModel name={models?.models.find(value => value.model === turn.model)?.displayName ?? turn.model} /> : null}
            </div> : null}
          </div> : null}
          {turn === steerTurn && localRows}
          {turn.items.map(({ id, question }) => question && isQuestionInProgress(question) ? <AssistantQuestion key={id} question={question} disabled={pending || !ready || !enabled || !!setup} awaitingTurn={!supportsSteering && active && question.delivery === "async"} composer={input} submit={(answers, control) => submitAnswer(question, answers, control)} /> : null)}
          {conversation.userInput?.turnId === turn.id && !turn.items.some(item => item.question?.requestId === conversation.userInput?.requestId && item.question?.turnId === conversation.userInput?.turnId) ? <AssistantQuestion key={`${conversation.id}:${conversation.userInput.turnId}:${typeof conversation.userInput.requestId}:${conversation.userInput.requestId}`} question={conversation.userInput} disabled={pending || !ready || !enabled || !!setup}
            composer={input} submit={(answers, control) => submitAnswer(conversation.userInput!, answers, control)} /> : null}
          {running && !compactionOnly(turn) ? <p className={live ? "assistant-progress sr-only" : "assistant-progress type-helper"} role="status">{i18n.t(waiting ? "Needs your attention" : lastRow?.kind === "answer" ? "Writing answer…" : "Thinking…")}</p> : null}
          {turn.status === "interrupted" ? <p>{i18n.t("Stopped")}</p> : null}
          {turn.error && !compactionOnly(turn) ? <p role="alert">{i18n.t(turn.error, { defaultValue: turn.error })}</p> : null}
        </section>;
      })}
      {!historyOpen && !steerTurn && localRows}
      {!historyOpen && conversation?.skippedFolders?.length ? <Tooltip>
        <TooltipTrigger render={<div tabIndex={0} role="status" />}>
          <Status variant="plain" tone="warning" label={i18n.t("Skipped unavailable folders ({{count}})", { count: conversation.skippedFolders.length })} />
        </TooltipTrigger>
        <TooltipContent><span className="break-all whitespace-pre-line">{conversation.skippedFolders.join("\n")}</span></TooltipContent>
      </Tooltip> : null}
      {/* A tab's conversation is on its way; only the panel starts an empty one. */}
      {!historyOpen && !conversation && !conversationId && !target && !unresolved.length ? <div className="assistant-welcome"><EmptyState title={i18n.t("What would you like me to work on?")} description={i18n.t("With edit access, documents are edited directly.")} /></div> : null}
      {conversation?.permissionFallback ? <Tooltip><TooltipTrigger render={<span tabIndex={0} role="status" />}>{i18n.t("Favorite folders only")}</TooltipTrigger><TooltipContent>{i18n.t("Full access is not allowed in this environment. Continuing with Favorite folders only.")}</TooltipContent></Tooltip> : null}
    </div>
    </PanelScroll>
    {open && !historyOpen && conversation && <TranscriptOutline key={conversation.id} turns={conversation.turns}
      transcript={transcript} content={transcriptContent} readPosition={readPosition} />}
    {!historyOpen && away ? <Button ref={jumpFocus} className="assistant-jump" variant="outline" size="sm" onClick={jumpToBottom}><ArrowDown />{i18n.t(unread ? "New content · Jump to bottom" : "Jump to bottom")}</Button> : null}
    </div>
    <form className="assistant-composer" onSubmit={event => { event.preventDefault(); void send(); }}>
      {percent !== null && percent >= 80 ? <p className="assistant-warning type-helper">{i18n.t("Context is nearly full. Start a new conversation soon.")}</p> : null}
      {!target && models && !catalogModel ? <p role="status">{i18n.t("Choose a model and reasoning effort from the available list.")}</p> : null}
      <AssistantComposer compact={compact} draft={draft} previews={imagePreviews} uploading={uploadingImages} disabled={!ready || !enabled || !!setup} portalContainer={panel.current}
        placeholder={i18n.t(active ? "Send a message to steer the current work…" : "Ask a question…")} onSend={() => void send()} onPasteImages={pasteImages} controls={<div className="assistant-controls">
        {(() => {
          const unavailable = fileLimits?.length === 0, label = i18n.t("Add file");
          return <Tooltip><TooltipTrigger render={unavailable ? <span tabIndex={0} aria-label={label} /> : <span />}>
            <Button ref={fileButton} type="button" variant="ghost" size="icon-sm" aria-label={label} disabled={unavailable} onClick={() => { filePicked.current = false; setChoosingFile(true); }}><Paperclip /></Button>
          </TooltipTrigger><TooltipContent>{i18n.t(unavailable ? "Open a folder to add its files." : "Add file")}</TooltipContent></Tooltip>;
        })()}
        {target ? null : <>
          <AssistantModelMenu triggerRef={providerControl} icon={<ProviderIcon provider={provider} />} name={modelName || (provider ? providerLabel(provider) : i18n.t("Select a provider"))} detail={effortName}
            summary={[provider ? providerLabel(provider) : i18n.t("Select a provider"), modelName, effortName].filter(Boolean).join(" · ")}
            groups={modelGroups} busy={active || pending} reason={active ? i18n.t("Wait for the assistant response to finish.") : i18n.t(effortHelp)}
            visible={open} open={choicesOpen === "model"} onOpenChange={value => setChoicesOpen(value ? "model" : null)} />
          <AssistantChoice label={i18n.t("Write access")} value={i18n.t(permissionMode === "full-access" ? "Full access" : permissionMode === "read-only" ? "Read-only" : "Favorite folders only")} warning={permissionMode === "full-access"}
            help={i18n.t("Favorite folders only allows edits in the favorite folders opened in the explorer and network access; reads are the same as Read-only. Read-only allows reads. Provider requests beyond these defaults ask for approval. Full access automatically approves provider tools and allows Host tools outside favorite folders, within Host roots. Document edits apply directly; supported changes can be viewed and undone.") + (models?.fullAccessAllowed === false ? ` ${i18n.t("Your organization does not allow Full access. Choose Favorite folders only or Read-only and send again.")}` : "")} disabled={active || pending || awaitingReceipt || !settings} onOpenChange={setChoicesOpen} choiceOpen={choicesOpen} visible={open} selected={permissionMode} options={[
              { value: "opened-folders", label: i18n.t("Favorite folders only") }, { value: "read-only", label: i18n.t("Read-only") }, { value: "full-access", label: i18n.t("Full access"), disabled: models?.fullAccessAllowed === false },
            ]} onSelect={value => setPermissionMode(value as AssistantSettings["permissionMode"])} />
        </>}
        <Tooltip><TooltipTrigger render={<Button ref={sendControl} type={showStop ? "button" : "submit"} variant={showStop ? "outline" : "default"} size="icon-sm" aria-label={composerAction}
          disabled={pending || awaitingReceipt || !showStop && (attaching || !canSend || (!message.trim() && !references.length))} />}
          onClick={showStop ? () => void run(async isCurrent => { const next = await request<AssistantConversation>(ASSISTANT.conversationsRoute, { action: "interrupt", id: conversation!.id }); if (isCurrent()) setConversation(next); }, sendControl.current) : undefined}>
          {showStop ? <Square /> : <ArrowUp />}
        </TooltipTrigger><TooltipContent>{showStop ? composerAction : i18n.t("{{action}} (Enter) · New line Shift+Enter", { action: composerAction })}</TooltipContent></Tooltip>
      </div>} />
      <div className="assistant-composer-status">
        {target ? <><span role="status"><Status variant="plain" tone={target.promise ? "progress" : resumeProblem?.firstRunTimedOut ? "warning" : "error"}
          label={i18n.t(target.promise ? preparing ? FIRST_RUN : "Opening conversation…" : resumeProblem?.firstRunTimedOut ? "Slow to respond" : "Could not open conversation.")} /></span>
          {!target.promise && resumeProblem?.firstRunTimedOut ? <Button type="button" size="sm" variant="outline" onClick={reopen}>{i18n.t("Check again")}</Button> : null}</> : <>
        {setup ? <InPlaceStatus tone="error" className="assistant-provider-status">
          <p>{i18n.t(setup, { defaultValue: setup })}</p>
          <Button type="button" size="sm" variant="outline" disabled={settingsDisabled} onClick={() => onSettings()}>{i18n.t("Open Assistant settings")}</Button>
        </InPlaceStatus> : null}
        {open && ready && !!provider && !models && !modelProblem && !providerNotice && !preparing ? <span role="status"><Status variant="plain" tone="progress" label={i18n.t("Loading models…")} /></span> : null}
        {!setup && (providerProblem || preparing) && provider ? <AssistantProviderSetup key={provider} client={client} provider={provider} status={providerStatus} reason={providerProblem}
          onSettings={onSettings} settingsDisabled={settingsDisabled} onRecheck={onProviderRecheck} /> : null}
        </>}
      </div>
      <AssistantUsageLine accountUsage={copilot?.accountUsage} copilotUsage={conversation?.copilotUsage} provider={provider} active={open} usage={usage} percent={percent}
        changed={`${providerConfirmed}:${conversation?.turns.findLast(turn => turn.status !== "inProgress")?.id ?? ""}`} />
    </form>
    <FolderDialog open={choosingFile} client={client} choose="file" selectOnly title={i18n.t("Add file")} initialPath={fileStart} limitedTo={fileLimits}
      browse={browseFiles} places={fileRoots} onOpen={chooseFile} onClose={() => setChoosingFile(false)}
      preserveOutsideFocus={() => !filePicked.current}
      finalFocus={() => (filePicked.current ? input.current : fileButton.current) ?? true} />
  </>;
}
/** The Host's record of the turn, not the current choice. A narrow panel shortens the name and hovering shows it whole. */
function AnsweringModel({ name }: { name: string }) {
  return <span className="assistant-turn-model type-helper" title={name}><span className="sr-only">{i18n.t("Answered by")}: </span>{name}</span>;
}
/** What the ticks mean, in words. Failures stay readable on the folded line. */
function WorkSummary({ items }: { items: AssistantConversationItem[] }) {
  const { commands, tools, files, edits, failed, declined } = workCounts(items);
  const done = [
    commands && i18n.t("Ran {{count}} commands", { count: commands }),
    tools && i18n.t("{{count}} tool calls", { count: tools }),
    files && i18n.t("Edited {{count}} files", { count: files }),
    edits && i18n.t("{{count}} edits", { count: edits }),
  ].filter(Boolean).join(" · ") || i18n.t(items.some(item => item.kind === "plan") ? "Steps" : items.some(item => item.kind === "reasoning") ? "Thinking" : "Progress notes");
  const bad = [failed && i18n.t("{{count}} failed", { count: failed }), declined && i18n.t("{{count}} declined", { count: declined })].filter(Boolean).join(" · ");
  return <>{done}{bad ? <> · <span className="assistant-work-failed">{bad}</span></> : null}</>;
}

const isRunningStatus = (status: string | undefined) => status === "inProgress" || status === "pending" || status === "running";
const TICKS = 24;

/**
 * Consecutive work as one line that opens into its steps and commentary in order. While `live`, the latest commentary
 * and the current step replace each other in place; while `asked`, the commentary stays above the summary. The person's choice to open it outlives the turn.
 */
function AssistantWork({ items, live, asked, running, last, onDisclosure, text }: {
  items: AssistantConversationItem[]; live: boolean; asked: boolean; running: boolean; last?: AssistantConversationItem; onDisclosure(): void;
  text(item: AssistantConversationItem, streaming: boolean): ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const isActive = (step: AssistantConversationItem) => running && (isRunningStatus(step.status) || !step.status && step === last);
  const said = live || asked ? items.findLast(item => item.kind === "assistant") : undefined;
  const steps = items.filter(item => item.kind !== "assistant");
  const newest = items.at(-1)!;
  // Parallel calls can finish out of order: name the one still running.
  const current = live && newest.kind !== "assistant" ? items.findLast(item => item.kind === "tool" && isRunningStatus(item.status)) ?? newest : undefined;
  return <div className="assistant-work">
    {live || asked ? <div className="assistant-say" key={said?.id ?? ""}>{said ? text(said, said === newest) : <span aria-hidden="true">{i18n.t("Thinking…")}</span>}</div> : null}
    {steps.length || !live ? <details className="assistant-step-group type-helper" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary onClick={onDisclosure}>
        <span className="assistant-ticks" aria-hidden="true">{steps.filter(step => step.kind === "tool").slice(-TICKS).map(step => <i key={step.id}
          data-edit={step.work?.kind === "edit" || !!step.fileChanges?.length || undefined}
          data-state={isActive(step) ? "active" : step.status === "failed" || step.status === "declined" ? "failed" : undefined} />)}</span>
        <span className={current ? "sr-only" : "assistant-work-label"}><WorkSummary items={items} /></span>
        {current ? <span className="assistant-work-label" data-code={current.work?.kind === "execute" || undefined} title={current.text}>{current.kind === "plan" ? i18n.t("Steps") : current.text.replace(/\s+/g, " ")}</span> : null}
        <ChevronRight aria-hidden="true" />
      </summary>
      <div className="assistant-story">{items.map(item => item.kind === "assistant" ? <div className="assistant-note" key={item.id}>{text(item, false)}</div>
        : <AssistantWorkStep key={item.id} item={item} active={isActive(item)} running={running} onDisclosure={onDisclosure} />)}</div>
    </details> : null}
  </div>;
}

function AssistantWorkStep({ item, active, running, onDisclosure }: { item: AssistantConversationItem; active: boolean; running: boolean; onDisclosure(): void }) {
  const failed = item.status === "failed" || item.status === "declined";
  const shell = item.work?.kind === "execute", edit = item.work?.kind === "edit";
  const Icon = item.kind === "reasoning" ? Brain : shell ? Terminal : edit ? FilePen : item.kind === "plan" ? ListChecks : Wrench;
  const status = active ? "inProgress" : !running && ["inProgress", "pending"].includes(item.status ?? "") ? "interrupted" : item.status ?? "completed";
  const progress = isRunningStatus(status);
  const label = item.kind === "reasoning" ? i18n.t(active ? "Thinking…" : "Thinking") : shell ? i18n.t("Command") : edit ? i18n.t("Edit") : item.kind === "plan" ? i18n.t("Steps") : i18n.t("Tool");
  return <details className="assistant-steps type-helper" data-kind={item.kind} data-status={status} data-edit={edit || undefined}>
    <summary onClick={onDisclosure}><Icon aria-hidden="true" /><span className="type-helper" title={item.text}><span>{label}</span> {item.text.replace(/\s+/g, " ")}</span>
      {["completed", "success"].includes(status) ? null : <Status variant="plain" tone={progress ? "progress" : failed ? "error" : "neutral"} hideIndicator={!progress && !failed} label={activityStatus(status)} />}</summary>
    {item.kind === "tool" ? <pre>{shell ? "$ " : ""}{item.text}{item.work?.detail ? `\n${item.work.detail}` : ""}</pre> : <p>{item.text}</p>}
    {item.work?.truncated ? <p>{i18n.t("Output truncated.")}</p> : null}
  </details>;
}
function activityStatus(value: string) {
  return value === "interrupted" ? i18n.t("Stopped") : ["inProgress", "pending", "running"].includes(value) ? i18n.t("In progress") : value === "failed" ? i18n.t("Failed") : value === "declined" ? i18n.t("Declined") : i18n.t("Unknown status");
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
function AssistantChoice({ label, value, help, warning, disabled, visible, choiceOpen, onOpenChange, selected, options, onSelect }: {
  label: string; value: string; help: string; warning: boolean; disabled: boolean; visible: boolean; choiceOpen: string | null; onOpenChange(open: string | null): void;
  selected: string; options: { value: string; label: string; disabled?: boolean }[]; onSelect(value: string): void;
}) {
  const open = choiceOpen === label, name = i18n.t("{{name}} settings", { name: label });
  const change = (value: boolean) => onOpenChange(value ? label : null);
  return <DropdownMenu open={open && visible && !disabled} onOpenChange={change}>
    {/* A locked choice keeps its reason readable: the wrapper becomes the named keyboard stop. */}
    <Tooltip disabled={open}><TooltipTrigger render={disabled ? <span tabIndex={0} aria-label={name} /> : <span />}>
      <DropdownMenuTrigger disabled={disabled} render={<Button type="button" variant="ghost" size="sm" className="assistant-choice" data-tone={warning ? "warning" : undefined} aria-label={name} />}><Shield aria-hidden="true" />{value}</DropdownMenuTrigger>
    </TooltipTrigger><TooltipContent className="assistant-choice-help pointer-events-none">{label}: {help}</TooltipContent></Tooltip>
    <DropdownMenuContent side="top" align="start" aria-label={label} className="assistant-choices">
      {options.map(option => <DropdownMenuItem disabled={option.disabled} key={option.value} aria-current={selected === option.value ? "true" : undefined} onClick={() => onSelect(option.value)}>
        <Check aria-hidden="true" style={{ visibility: selected === option.value ? "visible" : "hidden" }} />
        {option.label}
      </DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}

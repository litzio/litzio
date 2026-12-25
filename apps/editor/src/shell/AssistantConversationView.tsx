import type { HostClient } from "../host-client.ts";
import SourceCompare, { type Comparison } from "./SourceCompare.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { saveFirstDefault, type createAssistantRequest } from "../assistant-api.ts";
import { tabNames } from "../document-tabs.ts";
import { AssistantQuestion } from "./AssistantQuestion.tsx";
import { AssistantUsageTooltip } from "./AssistantUsageTooltip.tsx";
import { useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type RefObject, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { Paperclip, TextCursorInput, ArrowUp, ArrowDown, Square, Check, Brain, ChevronRight, Terminal, FilePen, Wrench, ListChecks } from "lucide-react";
import { ASSISTANT, providerEngine, type AiProvider, type AssistantUserInput, type AssistantUserInputAnswers, type AssistantSettings, type AssistantConversation, type AssistantConversationItem, type AssistantConversationInfo, type AssistantConversationListEntry, type AiModels, type AssistantFileReference } from "../../shared/assistant.ts";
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
import { responseRows } from "./assistant-transcript.ts";
import { TranscriptOutline } from "./TranscriptOutline.tsx";
import { useTranscriptScroll } from "./useTranscriptScroll.ts";
import { errorText, useAssistantConversation, type AssistantLocalSubmission } from "./useAssistantConversation.ts";
import type { MessageGroups } from "../timeseries/shown-groups.ts";
import type { ReferenceRequest } from "../assistant-reference-handoff.ts";
import { listedFile, refusedFilesText, type DroppedFile } from "./dropped-files.ts";
import { useAssistantProviderOptions } from "./useAssistantProviderOptions.ts";
import { AssistantProviderSetup } from "./AssistantProviderSetup.tsx";
import type { useAssistantConversationList, ViewedConversation, AssistantButtonStatus } from "./useAssistantConversationList.ts";

export type FirstMessage = { text: string; control: HTMLElement | null; take(): void; done(accepted: boolean): void };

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
  const { settings, settingsLoaded, ready, setup, target, owner, resumeProblem, clearResumeProblem, conversation, setConversation, current, provider, permissionMode, model, effort, mode,
    setPermissionMode, setModel, setEffort, setMode, active, unresolved, visibleSubmissions, leaveSubmissionScope, leaveConversation, applyDefaults, switchProvider,
    catalogArrived, send: sendMessage, retry, discard, resume, answer } = useAssistantConversation({ request, open, skipInitialResume: navigating, conversationId, inTab, settingsRevision, submissions, setSubmissions, onProviderRecheck, onTurnFinished, setProblem,
    folders, windowId, documentPath, messageGroups, catalog: () => models, onChooseProvider: (selected, changed) => { if (changed) clearProviderProblem(); if (selected !== "codex") draft.dropSkills(); } });
  const awaitingReceipt = unresolved.some(value => value.receipt.status === "pending");
  const pending = actionPending || uploadingImages || (!owner && awaitingReceipt);
  // Only the readiness reply for this opening may send the unchanged first draft.
  const firstSend = useRef<(FirstMessage & { place: number; defaults: AssistantSettings })>(undefined);
  const finishFirst = (returnToStart = false) => {
    const first = firstSend.current;
    if (!first) return false;
    firstSend.current = undefined;
    const restore = returnToStart && !!first.control?.isConnected && message === first.text && !references.length;
    if (restore) draft.clear();
    first.done(!restore);
    return restore;
  };
  const sendFirst = useEffectEvent(() => {
    const first = firstSend.current;
    if (!first) return;
    if (!open || owner || busy.current || pendingAttachments.current || !canSend || first.place !== draft.place.current || message !== first.text || references.length) {
      finishFirst(!open);
      return;
    }
    const defaults = first.defaults;
    if (provider === defaults.provider && model === defaults.model && permissionMode === defaults.permissionMode && effort === defaults.reasoningEffort) void send();
    else finishFirst();
  });
  const { models, setModels, providerProblem, modelProblem, clearProviderProblem, providerStatus, providerConfirmed } = useAssistantProviderOptions({
    request, open, ready: ready && !target && !navigating, provider, providerReadRevision, onModels: catalogArrived, onReady: ready => { offerFirstDefault(ready); sendFirst(); },
    onUnavailable: () => finishFirst() });
  const [choicesOpen, setChoicesOpen] = useState<string | null>(null);
  if (!open && choicesOpen !== null) setChoicesOpen(null);
  const { transcript, transcriptContent, away, unread, jumpToBottom, readPosition, holdDisclosure, followLayout, releaseOnWheel } =
    useTranscriptScroll({ open, historyOpen, conversationId: conversation?.id, content: [conversation?.turns, conversation?.userInput, visibleSubmissions] });
  const draft = useComposerDraft({ request, open, provider, initialMessage });
  const { input, message, references } = draft;
  const initialFocus = useRef(false);
  const openedSettings = useRef(settingsRevision), providerVersion = useRef(0);
  const enabled = !!settings;
  const acp = !!provider && providerEngine(provider) === "acp";
  const showStop = active && (acp || (!message.trim() && !references.length));
  const composerAction = i18n.t(showStop ? "Stop response" : active ? "Steer conversation" : "Send message");
  // Read acknowledgement is local presentation state; conversation/submission owners stay unchanged.
  const lastTurn = conversation?.turns.at(-1);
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
    if (!open || refreshingSettings) finishFirst(!open);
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
  const canSend = ready && enabled && !setup && !navigating && (!!target || !!provider && !!model) && !awaitingReceipt;
  const send = async () => {
    if (busy.current || pendingAttachments.current || !canSend || active && acp) return;
    const value = message.trim(); if (!value && !references.length) return;
    const files = references.filter(file => file.kind !== "skill" || provider === "codex" && hasSkillToken(value, file.name));
    const fromStart = !!firstSend.current;
    finishFirst();
    draft.clear(); closeHistory(); input.current?.focus();
    jumpToBottom();
    if (target) {
      // Waiting for a particular conversation does not lock navigation to other conversations.
      setProblem(""); setProblemControl(sendControl.current); setHistoryAction(false);
      const version = providerVersion.current;
      await sendMessage(value, files, () => version === providerVersion.current);
    } else await run(isCurrent => sendMessage(value, files, isCurrent, fromStart));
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
  const startConversation = (movingToTab = false, first?: FirstMessage) => {
    // Opening a tab leaves the unsent draft in the panel, just as for a fully opened conversation.
    chosen.current = undefined;
    if (first && settings) {
      draft.startDraft(owner, first.text);
      clearProviderProblem();
      if (settings.provider) firstSend.current = { ...first, defaults: settings, place: draft.place.current };
      else first.done(true);
    } else {
      finishFirst();
      draft.switchDraft(owner, !!target?.promise && !movingToTab);
    }
    leaveConversation();
    applyDefaults(provider === settings?.provider ? models : undefined);
  };
  const newConversation = (control: HTMLElement | null, first?: FirstMessage) => run(async () => {
    startConversation(false, first);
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
    const returnedToStart = finishFirst(true);
    draft.switchDraft(owner, !!target?.promise, entry.id, returnedToStart);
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
    settingsLoaded, ready, setup, target, owner, canSend, modelProblem, awaitingReceipt, pending, busy, conversation, status, run, setProblem, showProblem, answer, problemId, problemControl, errorNotice, errorAnchor, resumeProblem, providerNotice,
    providerStatus, providerProblem, onProviderRecheck,
    newConversation, releaseConversation, resumeHistory, renameHistory, archiveHistory, archiveUnavailable,
    comparing: !!changeComparison, choicesOpen, setChoicesOpen, onSettings, settingsDisabled, chooseProvider,
    // For `AssistantConversationView`.
    conversationId, client, request, fileLimits, open, historyOpen, closeHistory, onOpen, onUndoChange, container, changeFocus, changeComparison, setChangeComparison, imagePreviews,
    transcript, transcriptContent, away, unread, jumpToBottom, readPosition, holdDisclosure, followLayout, releaseOnWheel,
    setConversation, enabled, draft, input, message, references, changeLabels, unresolved, submitAnswer, retrySubmission, discard, send, pasteImages,
    attaching, uploadingImages, models, setModels, catalogModel, provider, providerControl, leaveSubmissionScope, switchProvider, active, acp, copilot, effortHelp, currentEffortHelp,
    efforts, effectiveEffort, effortLabel, model, setModel, effort, setEffort, permissionMode, setPermissionMode, settings, mode, setMode,
    fileButton, filePicked, choosingFile, setChoosingFile, fileStart, browseFiles, fileRoots, chooseFile, usage, percent, sendControl, showStop, composerAction,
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
    send, pasteImages, attaching, uploadingImages, models, setModels, catalogModel, provider, providerControl, leaveSubmissionScope, switchProvider, active, acp, copilot,
    effortHelp, currentEffortHelp, efforts, effectiveEffort, effortLabel, model, setModel, effort, setEffort, permissionMode, setPermissionMode, settings, mode, setMode,
    choicesOpen, setChoicesOpen, providerNotice, onSettings, settingsDisabled, providerStatus, providerProblem, onProviderRecheck, chooseProvider,
    fileButton, filePicked, choosingFile, setChoosingFile, fileStart, browseFiles, fileRoots, chooseFile, usage, percent, sendControl, showStop, composerAction } = view;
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
  const steerTurn = !acp && conversation?.turns.find(turn => turn.status === "inProgress");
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
    <div className="assistant-reading">
    <div ref={transcript} className="assistant-transcript" aria-label={i18n.t("Conversation")} onScroll={readPosition}
      onWheel={releaseOnWheel}>
    <div ref={transcriptContent}>
      {history ?? conversation?.turns.map(turn => <section key={`${conversation.id}:${turn.id}`} className="assistant-turn" data-status={turn.status}>
          {responseRows(turn.items).map(part => "user" in part ? <div key={part.user.id} data-outline-message={part.user.text.trim().split(/[\r\n\u2028\u2029]/, 1)[0]}>
            <UserMessage text={part.user.text} references={part.user.references ?? []} previews={imagePreviews} portalContainer={panel.current} reuseDisabled={!ready || !enabled || !!setup} onReuse={draft.reuse} />
          </div> : <div key={part.id} role="group" aria-label={i18n.t("Assistant response")}>
            {part.rows.map(([item, ...rest]) => item.question && !isQuestionInProgress(item.question) ? <AssistantQuestion key={item.id} question={item.question} />
              : item.kind === "assistant" ? <AssistantAnswer key={item.id} source={item.text} streaming={turn.status === "inProgress"} portalContainer={panel.current} onLayout={followLayout} onOpen={path => void onOpen(path, client)} /> : isWorkDetail(item) ? <AssistantWorkStep key={item.id} item={item} rest={rest} running={turn.status === "inProgress"} last={turn.items.at(-1)} onDisclosure={holdDisclosure} actions={paths => paths.map(path => {
              const name = pathName(path);
              const label = changeLabels.get(path) ?? name;
              const target = label === name ? "" : `: ${label}`;
              return <div className="flex flex-wrap items-center gap-2" data-testid="assistant-file-change" data-path={path} key={path}>
                <span className="min-w-0 break-all flex-1" title={path}>{label}</span>
                <Tooltip><TooltipTrigger render={<Button size="sm" variant="outline" aria-label={target ? i18n.t("View changes") + target : undefined} disabled={pending || turn.status === "inProgress"} />} onClick={event => {
                  changeFocus.current = event.currentTarget;
                  const body = { action: "file-change-compare", id: conversation.id, turnId: turn.id, path };
                  setChangeComparison({ path, label, load: signal => request<Comparison>(ASSISTANT.conversationsRoute, body, signal) });
                }}>{i18n.t("View changes")}</TooltipTrigger><TooltipContent>{i18n.t("Compare the content before this turn with the current disk file.")}</TooltipContent></Tooltip>
                <Tooltip><TooltipTrigger render={<Button size="sm" variant="outline" aria-label={target ? i18n.t("Undo change") + target : undefined} disabled={pending || turn.status === "inProgress"} />} onClick={event => void run(async () => {
                  await onUndoChange(path, () => request(ASSISTANT.conversationsRoute, { action: "file-change-undo", id: conversation.id, turnId: turn.id, path }));
                }, event.currentTarget)}>{i18n.t("Undo change")}</TooltipTrigger><TooltipContent>{i18n.t("Restore the content before this turn only if the file has not changed since the assistant edit.")}</TooltipContent></Tooltip>
              </div>;
            })} /> : null)}
          </div>)}
          {turn === steerTurn && localRows}
          {turn.items.map(({ id, question }) => question && isQuestionInProgress(question) ? <AssistantQuestion key={id} question={question} disabled={pending || !ready || !enabled || !!setup} awaitingTurn={acp && active && question.delivery === "async"} composer={input} submit={(answers, control) => submitAnswer(question, answers, control)} /> : null)}
          {conversation.userInput?.turnId === turn.id && !turn.items.some(item => item.question?.requestId === conversation.userInput?.requestId && item.question?.turnId === conversation.userInput?.turnId) ? <AssistantQuestion key={`${conversation.id}:${conversation.userInput.turnId}:${typeof conversation.userInput.requestId}:${conversation.userInput.requestId}`} question={conversation.userInput} disabled={pending || !ready || !enabled || !!setup}
            composer={input} submit={(answers, control) => submitAnswer(conversation.userInput!, answers, control)} /> : null}
          {turn.status === "inProgress" ? <p className="assistant-progress type-helper" role="status">{i18n.t(conversation.userInput?.turnId === turn.id ? "Needs your attention" : turn.items.at(-1)?.kind === "assistant" ? "Writing answer…" : "Thinking…")}</p> : null}
          {turn.status === "interrupted" ? <p>{i18n.t("Stopped")}</p> : null}
          {turn.error ? <p role="alert">{i18n.t(turn.error, { defaultValue: turn.error })}</p> : null}
          {turn.items.some(item => item.kind === "assistant" && item.text.trim()) ? <div className="assistant-turn-actions">
            <CopyButton iconOnly text={turn.items.filter(item => item.kind === "assistant").map(item => item.text).join("\n\n")} label={i18n.t("Copy answer")} portalContainer={panel.current} />
          </div> : null}
        </section>)}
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
    </div>
    {open && !historyOpen && conversation && <TranscriptOutline key={conversation.id} turns={conversation.turns}
      transcript={transcript} content={transcriptContent} readPosition={readPosition} />}
    {!historyOpen && away ? <Button ref={jumpFocus} className="assistant-jump" variant="outline" size="sm" onClick={jumpToBottom}><ArrowDown />{i18n.t(unread ? "New content · Jump to bottom" : "Jump to bottom")}</Button> : null}
    </div>
    <form className="assistant-composer" onSubmit={event => { event.preventDefault(); void send(); }}>
      {percent !== null && percent >= 80 ? <p className="assistant-warning type-helper">{i18n.t("Context is nearly full. Start a new conversation soon.")}</p> : null}
      {!target && models && !catalogModel ? <p role="status">{i18n.t("Choose a model and reasoning effort from the available list.")}</p> : null}
      <AssistantComposer draft={draft} previews={imagePreviews} uploading={uploadingImages} disabled={!ready || !enabled || !!setup} portalContainer={panel.current}
        placeholder={i18n.t(active ? "Send a message to steer the current work…" : "Ask a question…")} onSend={() => void send()} onPasteImages={pasteImages} />
      <div className="assistant-controls">
        {target ? <span role="status"><Status variant="plain" tone={target.promise ? "progress" : "error"}
          label={i18n.t(target.promise ? "Opening conversation…" : "Could not open conversation.")} /></span> : <>
        <AssistantChoice triggerRef={providerControl} label={i18n.t("Provider")} value={provider ? providerLabel(provider) : i18n.t("Select a provider")}
          help={i18n.t(conversation ? "Provider is fixed after a conversation starts. Start a new conversation to change it." : "These choices apply only to this conversation. Defaults are in Assistant settings.")}
          disabled={!!conversation || active || pending || !ready} onOpenChange={setChoicesOpen} choiceOpen={choicesOpen} visible={open} selected={provider}
          options={PROVIDER_CHOICES.map(value => ({ value, label: providerLabel(value), description: providerDescription(value) }))}
          onSelect={selection => {
            // The choice holds whether or not the provider is ready; its model list and readiness follow.
            const selected = selection as AiProvider;
            chooseProvider(selected);
            if (selected === provider) return;
            leaveSubmissionScope(); switchProvider(selected);
            draft.closeMention(); closeHistory();
          }} />

        {setup ? <InPlaceStatus tone="error" className="assistant-provider-status">
          <p>{i18n.t(setup, { defaultValue: setup })}</p>
          <Button type="button" size="sm" variant="outline" disabled={settingsDisabled} onClick={() => onSettings()}>{i18n.t("Open Assistant settings")}</Button>
        </InPlaceStatus> : providerNotice ? null : provider ? <AssistantChoice label={i18n.t("Model")} value={catalogModel?.displayName ?? model} help={catalogModel?.description || i18n.t(effortHelp)} disabled={active || pending || awaitingReceipt || !models} onOpenChange={setChoicesOpen} choiceOpen={choicesOpen} visible={open} selected={model} options={models?.models.map(value => ({ value: value.model, label: value.displayName })) ?? []}
          onSelect={selection => { const value = models!.models.find(model => model.model === selection)!; setModel(value.model); if (provider === "ollama" ? !value.supportedReasoningEfforts.some(option => option.reasoningEffort === effort) : !conversation || provider === "codex") setEffort(value.defaultReasoningEffort); }} /> : null}

        {!!provider && (provider === "ollama" ? !!efforts?.length : copilot?.reasoningEfforts?.length !== 0) && <AssistantChoice label={i18n.t("Reasoning effort")} value={effortLabel(effectiveEffort)} help={[i18n.t(effortHelp), currentEffortHelp].filter(Boolean).join(" ")} disabled={active || pending || awaitingReceipt || !catalogModel || !!conversation && copilot?.reasoningEffortSource === "cli"} onOpenChange={setChoicesOpen} choiceOpen={choicesOpen} visible={open} selected={effectiveEffort} options={efforts?.map(value => ({ value: value.reasoningEffort, label: effortLabel(value.reasoningEffort) })) ?? []} onSelect={setEffort} />}

        <AssistantChoice label={i18n.t("Write access")} value={i18n.t(permissionMode === "full-access" ? "Full access" : permissionMode === "read-only" ? "Read-only" : "Favorite folders only")}
          help={i18n.t("Favorite folders only allows edits in the favorite folders opened in the explorer and network access; reads are the same as Read-only. Read-only allows reads. Provider requests beyond these defaults ask for approval. Full access automatically approves provider tools and allows Host tools outside favorite folders, within Host roots. Document edits apply directly; supported changes can be viewed and undone.") + (models?.fullAccessAllowed === false ? ` ${i18n.t("Your organization does not allow Full access. Choose Favorite folders only or Read-only and send again.")}` : "")} disabled={active || pending || awaitingReceipt || !settings} onOpenChange={setChoicesOpen} choiceOpen={choicesOpen} visible={open} selected={permissionMode} options={[
            { value: "opened-folders", label: i18n.t("Favorite folders only") }, { value: "read-only", label: i18n.t("Read-only") }, { value: "full-access", label: i18n.t("Full access"), disabled: models?.fullAccessAllowed === false },
          ]} onSelect={value => setPermissionMode(value as AssistantSettings["permissionMode"])} />

        {acp && copilot?.modes.length ? <AssistantChoice label={i18n.t("Session mode")} value={copilot.modes.find(value => value.id === mode)?.name ?? mode} help={i18n.t("Model, reasoning effort and mode changes apply to the next message.")} disabled={active || pending || awaitingReceipt} onOpenChange={setChoicesOpen} choiceOpen={choicesOpen} visible={open} selected={mode} options={copilot.modes.map(value => ({ value: value.id, label: value.name }))} onSelect={setMode} /> : null}
        {open && ready && !!provider && !models && !modelProblem && !providerNotice ? <span role="status"><Status variant="plain" tone="progress" label={i18n.t("Loading models…")} /></span> : null}
        {!setup && providerProblem && provider ? <AssistantProviderSetup key={provider} client={client} provider={provider} status={providerStatus} reason={providerProblem}
          onSettings={onSettings} settingsDisabled={settingsDisabled} onRecheck={onProviderRecheck} /> : null}
        </>}
      </div>
      <div className="assistant-footer">
        {(() => {
          const unavailable = fileLimits?.length === 0, label = i18n.t("Add file");
          return <Tooltip><TooltipTrigger render={unavailable ? <span tabIndex={0} aria-label={label} /> : <span />}>
            <Button ref={fileButton} type="button" variant="ghost" size="icon-sm" aria-label={label} disabled={unavailable} onClick={() => { filePicked.current = false; setChoosingFile(true); }}><Paperclip /></Button>
          </TooltipTrigger><TooltipContent>{i18n.t(unavailable ? "Open a folder to add its files." : "Add file")}</TooltipContent></Tooltip>;
        })()}
        <AssistantUsageTooltip copilotUsage={conversation?.copilotUsage} provider={provider} active={open} context={usage ? `${usage.used.toLocaleString()} / ${usage.limit?.toLocaleString() ?? "?"} ${i18n.t("tokens")}${percent !== null ? ` · ${percent}%` : ""}` : i18n.t("Context usage is not available yet.")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="9" pathLength="100" strokeDasharray={`${percent ?? 0} 100`} /></svg>
        </AssistantUsageTooltip>
        <Tooltip><TooltipTrigger render={<Button ref={sendControl} type={showStop ? "button" : "submit"} variant={showStop ? "outline" : "default"} size="icon-sm" aria-label={composerAction}
          disabled={pending || awaitingReceipt || !showStop && (attaching || !canSend || (!message.trim() && !references.length))} />}
          onClick={showStop ? () => void run(async isCurrent => { const next = await request<AssistantConversation>(ASSISTANT.conversationsRoute, { action: "interrupt", id: conversation!.id }); if (isCurrent()) setConversation(next); }, sendControl.current) : undefined}>
          {showStop ? <Square /> : <ArrowUp />}
        </TooltipTrigger><TooltipContent>{showStop ? composerAction : i18n.t("{{action}} (Enter) · New line Shift+Enter", { action: composerAction })}</TooltipContent></Tooltip>
      </div>
    </form>
    <FolderDialog open={choosingFile} client={client} choose="file" selectOnly title={i18n.t("Add file")} initialPath={fileStart} limitedTo={fileLimits}
      browse={browseFiles} places={fileRoots} onOpen={chooseFile} onClose={() => setChoosingFile(false)}
      preserveOutsideFocus={() => !filePicked.current}
      finalFocus={() => (filePicked.current ? input.current : fileButton.current) ?? true} />
  </>;
}
function workSummary(items: AssistantConversationItem[]) {
  let edits = 0, commands = 0, tools = 0;
  for (const item of items) {
    if (item.kind !== "tool") continue;
    if (item.work?.kind === "edit") edits++;
    else if (item.work?.kind === "execute") commands++;
    else tools++;
  }
  return [
    edits && i18n.t("{{count}} edits", { count: edits }),
    commands && i18n.t("Ran {{count}} commands", { count: commands }),
    tools && i18n.t("{{count}} tool calls", { count: tools }),
  ].filter(Boolean).join(" · ") || i18n.t("Thinking");
}

function AssistantWorkStep({ item, rest, initiallyOpen = false, actions, ...props }: {
  item: AssistantConversationItem; rest?: AssistantConversationItem[]; initiallyOpen?: boolean;
  actions?(paths: string[]): ReactNode; running: boolean; last?: AssistantConversationItem; onDisclosure(): void;
}) {
  const { running, last, onDisclosure } = props;
  const [expanded, setExpanded] = useState(initiallyOpen);
  const grouped = !!rest?.length;
  useLayoutEffect(() => { if (!running && !grouped) setExpanded(false); }, [running, grouped]);
  const isActive = (step: AssistantConversationItem) => running && (step.status === "inProgress" || step.status === "pending" || step.status === "running" || !step.status && step === last);
  const items = grouped ? [item, ...rest] : [item];
  const paths = grouped ? [...new Set(items.flatMap(step => step.fileChanges ?? []))] : item.fileChanges;
  const changes = actions && paths?.length ? <div className="grid gap-2 mb-3">{actions(paths)}</div> : null;
  if (grouped) {
    const label = workSummary(items);
    const status = items.some(isActive) ? "inProgress" : items.some(step => step.status === "failed") ? "failed"
      : items.some(step => step.status === "declined") ? "declined" : null;
    return <><details className="assistant-steps assistant-step-group type-helper" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary onClick={onDisclosure}><ChevronRight aria-hidden="true" /><span title={label}>{label}</span>
        {status ? <Status variant="plain" tone={status === "inProgress" ? "progress" : "error"} label={activityStatus(status)} /> : null}
      </summary>
      <div className="pl-4">{items.map(step => <AssistantWorkStep key={step.id} item={step} initiallyOpen={step === item && expanded} {...props} />)}</div>
    </details>{changes}</>;
  }
  const active = isActive(item);
  const failed = ["failed", "declined"].includes(item.status ?? "");
  const shell = item.work?.kind === "execute";
  const Icon = item.kind === "reasoning" ? Brain : shell ? Terminal : item.work?.kind === "edit" ? FilePen : item.kind === "plan" ? ListChecks : Wrench;
  const status = active ? "inProgress" : !running && ["inProgress", "pending"].includes(item.status ?? "") ? "interrupted" : item.status ?? "completed";
  const label = item.kind === "reasoning" ? i18n.t(active ? "Thinking…" : "Thinking") : shell ? "Shell" : item.kind === "plan" ? i18n.t("Steps") : i18n.t("Tool");
  return <><details className="assistant-steps type-helper" data-kind={item.kind} data-status={status} open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary onClick={onDisclosure}><Icon aria-hidden="true" /><span className="type-helper" title={item.text}><span>{label}</span> {item.text.replace(/\s+/g, " ")}</span><Status variant="plain" tone={["inProgress", "pending", "running"].includes(status) ? "progress" : failed ? "error" : "neutral"} hideIndicator={!["inProgress", "pending", "running"].includes(status) && !failed} label={activityStatus(status)} /></summary>
    {item.kind === "tool" ? <pre>{shell ? "$ " : ""}{item.text}{item.work?.detail ? `\n${item.work.detail}` : ""}</pre> : <p>{item.text}</p>}
    {item.work?.truncated ? <p>{i18n.t("Output truncated.")}</p> : null}
  </details>{changes}</>;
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
  selected: string; options: { value: string; label: string; description?: string; disabled?: boolean }[]; onSelect(value: string): void;
}) {
  const open = choiceOpen === label, name = i18n.t("{{name}} settings", { name: label });
  const change = (value: boolean) => onOpenChange(value ? label : null);
  return <DropdownMenu open={open && visible && !disabled} onOpenChange={change}>
    {/* A locked choice keeps its reason readable: the wrapper becomes the named keyboard stop. */}
    <Tooltip disabled={open}><TooltipTrigger render={disabled ? <span tabIndex={0} aria-label={name} /> : <span />}>
      <DropdownMenuTrigger disabled={disabled} render={<Button ref={triggerRef} type="button" variant="outline" size="sm" aria-label={name} />}>{value || label}</DropdownMenuTrigger>
    </TooltipTrigger><TooltipContent className="assistant-choice-help pointer-events-none">{label}: {help}</TooltipContent></Tooltip>
    <DropdownMenuContent side="top" align="start" aria-label={label} className="assistant-choices">
      {options.map(option => <DropdownMenuItem disabled={option.disabled} key={option.value} aria-current={selected === option.value ? "true" : undefined} onClick={() => onSelect(option.value)}
        aria-label={option.description ? option.label : undefined} aria-description={option.description}>
        <Check aria-hidden="true" className="assistant-choice-check" style={{ visibility: selected === option.value ? "visible" : "hidden" }} />
        {option.description ? <span className="assistant-choice-option"><span>{option.label}</span><span className="type-helper">{option.description}</span></span> : option.label}
      </DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}

import { useCallback, useEffect, useRef, useState } from "react";
import type { createAssistantRequest } from "../assistant-api.ts";
import { ASSISTANT, type AssistantConversationInfo, type AssistantConversationListEntry, type AssistantHistoryNotice } from "../../shared/assistant.ts";
import { brand } from "../../../../brand.ts";

type Request = ReturnType<typeof createAssistantRequest>;
/** What a conversation shows besides quiet (`undefined`): waiting for the user, failed or finished and not seen, working. */
export type ConversationState = "waiting" | "failed" | "working" | "unread";
/** The last finished turn this browser showed, by conversation ID. */
export type SeenTurns = Readonly<Record<string, string>>;
export type ViewedConversation = { id: string; turn?: { id: string; status: string } };

/** Most urgent first. */
const PRIORITY: readonly ConversationState[] = ["waiting", "failed", "working", "unread"];
const POLL_INTERVAL = 1000;
const seenKey = `${brand.storagePrefix}.assistantConversationSeen.v1`;

function readSeen(): SeenTurns {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(seenKey) ?? "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([, turn]) => typeof turn === "string"));
  } catch { return {}; }
}
function writeSeen(value: SeenTurns) {
  try { if (Object.keys(value).length) localStorage.setItem(seenKey, JSON.stringify(value)); else localStorage.removeItem(seenKey); }
  catch { /* Read marks stay for this page. */ }
}

/** Waiting and working show until they end; a finished turn shows until this browser has shown it. */
export function conversationState(entry: AssistantConversationListEntry, seen: SeenTurns): ConversationState | undefined {
  const activity = entry.activity;
  switch (activity?.status) {
    case "waitingForUser": return "waiting";
    case "inProgress": return "working";
    case "failed": return seen[entry.id] === activity.turnId ? undefined : "failed";
    case "completed": return seen[entry.id] === activity.turnId ? undefined : "unread";
    default: return undefined;
  }
}

export function mostUrgent(states: Iterable<ConversationState | undefined>): ConversationState | undefined {
  let urgent: ConversationState | undefined;
  for (const state of states) if (state && (!urgent || PRIORITY.indexOf(state) < PRIORITY.indexOf(urgent))) urgent = state;
  return urgent;
}

/** Ties keep the Host's order, including quiet conversations. */
export function switchableConversations(entries: readonly AssistantConversationListEntry[], seen: SeenTurns) {
  const rank = (state: ConversationState | undefined) => state ? PRIORITY.indexOf(state) : PRIORITY.length;
  return entries.filter(entry => !entry.archivedAt).map(entry => ({ entry, state: conversationState(entry, seen) }))
    .sort((a, b) => rank(a.state) - rank(b.state));
}

/** The three shapes of the Assistant status (the Activity bar item, or the title-strip button in full screen). */
export type AssistantButtonStatus = "working" | "completed" | "attention" | undefined;
/** Waiting and an unseen failure both ask for the user; the status keeps its three shapes. */
export function buttonStatusOf(state: ConversationState | undefined): AssistantButtonStatus {
  return state === "waiting" || state === "failed" ? "attention" : state === "working" ? "working" : state === "unread" ? "completed" : undefined;
}
const BUTTON_PRIORITY: readonly AssistantButtonStatus[] = ["attention", "working", "completed"];
export function mostUrgentStatus(...values: AssistantButtonStatus[]): AssistantButtonStatus {
  return BUTTON_PRIORITY.find(status => values.includes(status));
}
/** A conversation view placed in the window: its conversation, whether it is on screen, and its own status. */
export type ShownConversation = { id?: string; visible: boolean; status: AssistantButtonStatus };
/**
 * The window's Assistant status: the most urgent conversation the window does not show. A placed view's conversation
 * counts with the view's own status, which also knows local sends, and only while the view is not visible. Archived
 * conversations are set aside by the user. An open conversation list already shows every state.
 */
export function windowButtonStatus(entries: readonly AssistantConversationListEntry[], seen: SeenTurns,
  views: readonly ShownConversation[], listShown: boolean): AssistantButtonStatus {
  if (listShown) return undefined;
  const placed = new Set(views.map(view => view.id));
  const others = buttonStatusOf(mostUrgent(entries.filter(entry => !entry.archivedAt && !placed.has(entry.id)).map(entry => conversationState(entry, seen))));
  return mostUrgentStatus(...views.filter(view => !view.visible).map(view => view.status), others);
}

/**
 * Whether a conversation works or waits for the user, on the same states as `windowButtonStatus` but wherever it is
 * shown. The list does not tell a question that holds a turn from one left after its turn, so every waiting one counts.
 */
export function conversationsWorking(entries: readonly AssistantConversationListEntry[], seen: SeenTurns, views: readonly ShownConversation[]): boolean {
  const placed = new Set(views.map(view => view.id));
  return views.some(view => view.status === "working") || entries.some(entry => {
    const state = entry.archivedAt ? undefined : conversationState(entry, seen);
    return state === "waiting" || state === "working" && !placed.has(entry.id);
  });
}

/**
 * The Host conversation list with each conversation's activity, and which finished turns this browser has shown.
 * Reads repeat while the panel, roster or command center is visible, or a listed conversation waits or works, and once
 * when a shown transcript has a finished turn the list does not know; never more than once a second and never overlapping. Read marks are this browser's display state: they are not sent to the Host.
 */
export function useAssistantConversationList({ request, enabled, open, viewing }: {
  request: Request; enabled: boolean; open: boolean;
  /** The conversations whose transcripts show their end, each with its newest turn as last observed there. */
  viewing: readonly ViewedConversation[];
}) {
  const [entries, setEntries] = useState<AssistantConversationListEntry[] | null>(null);
  const [notice, setNotice] = useState<{ id: string; value: AssistantHistoryNotice }>();
  const lastRead = useRef<string>(undefined);
  const [seen, setSeen] = useState(readSeen);
  const seenNow = useRef(seen);
  const latestRequest = useRef(request); latestRequest.current = request;
  const loading = useRef<Promise<AssistantConversationListEntry[]>>(undefined), queued = useRef<Promise<AssistantConversationListEntry[]>>(undefined);
  const lastStart = useRef(-Infinity), edits = useRef(0), failed = useRef(false);
  const changeSeen = useCallback((change: (previous: SeenTurns) => SeenTurns) => {
    const next = change(seenNow.current);
    if (next === seenNow.current) return;
    seenNow.current = next; writeSeen(next); setSeen(next);
  }, []);
  const fetchList = async () => {
    const wait = lastStart.current + POLL_INTERVAL - performance.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    lastStart.current = performance.now();
    const edit = edits.current;
    let next: AssistantConversationListEntry[];
    try { next = await latestRequest.current<AssistantConversationListEntry[]>(ASSISTANT.conversationsRoute); }
    catch (error) { failed.current = true; throw error; }
    if (!Array.isArray(next)) { failed.current = true; throw new Error("Unavailable"); }
    failed.current = false;
    const read = JSON.stringify(next);
    if (read !== lastRead.current) {
      lastRead.current = read;
      // The Host hands out once what it recovered or left out of the list.
      void latestRequest.current<AssistantHistoryNotice | null>(`${ASSISTANT.conversationsRoute}?notice=take`)
        .then(value => { if (value?.kind) setNotice({ id: `assistant-history:${Date.now()}`, value }); }, () => undefined);
    }
    // A rename or archive answered during this read is newer than the read; the next read carries both.
    if (edit !== edits.current) return next;
    setEntries(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    const listed = new Set(next.map(entry => entry.id));
    changeSeen(previous => Object.keys(previous).every(id => listed.has(id)) ? previous
      : Object.fromEntries(Object.entries(previous).filter(([id]) => listed.has(id))));
    return next;
  };
  /** Reads the list and resolves to it; a call during a read waits for it and reads once more, so the result is not older than the call. */
  const load = useCallback((): Promise<AssistantConversationListEntry[]> => {
    if (queued.current) return queued.current;
    if (loading.current) {
      const after = loading.current.catch(() => undefined).then(() => { queued.current = undefined; return load(); });
      queued.current = after;
      return after;
    }
    const current = fetchList().finally(() => { if (loading.current === current) loading.current = undefined; });
    loading.current = current;
    return current;
  }, []);
  /** Applies a Host reply for one conversation's metadata, keeping its last known activity. */
  const update = useCallback((info: AssistantConversationInfo) => {
    edits.current++;
    setEntries(previous => previous?.map(entry => entry.id === info.id ? { ...info, ...(entry.activity ? { activity: entry.activity } : {}) } : entry) ?? null);
  }, []);
  const busy = entries?.some(entry => entry.activity?.status === "waitingForUser" || entry.activity?.status === "inProgress") ?? false;
  // Once when the window opens; afterwards only while there is something to follow.
  useEffect(() => { if (enabled) void load().catch(() => undefined); }, [enabled, load]);
  useEffect(() => {
    if (!enabled || !open && !busy) return;
    let alive = true, timer: ReturnType<typeof setTimeout> | undefined;
    const next = () => { void load().catch(() => undefined).finally(() => { if (alive) timer = setTimeout(next); }); };
    next();
    return () => { alive = false; clearTimeout(timer); };
  }, [enabled, open, busy, load]);
  useEffect(() => {
    if (!enabled) return;
    const follow = (event: StorageEvent) => {
      if (event.key !== seenKey && event.key !== null) return;
      const next = readSeen();
      seenNow.current = next; setSeen(next);
    };
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }, [enabled]);
  // Only a finished turn a shown transcript has observed is read; the list alone never proves it was shown.
  const shownTurns = viewing.flatMap(({ id, turn }) => turn && ["completed", "failed"].includes(turn.status) ? [[id, turn.id] as const] : []);
  const shownKey = JSON.stringify(shownTurns);
  useEffect(() => {
    const unseen = shownTurns.filter(([id, turn]) => seen[id] !== turn);
    if (!enabled || !unseen.length) return;
    changeSeen(previous => ({ ...previous, ...Object.fromEntries(unseen) }));
  }, [enabled, shownKey, seen, changeSeen]);
  // A shown turn the list does not know yet would keep the conversation's mark until the next read, and a tab alone
  // does not keep the list reading: read it once more.
  const newerKey = JSON.stringify(shownTurns.filter(([id, turn]) => {
    const activity = entries?.find(entry => entry.id === id)?.activity;
    return activity && activity.status !== "inProgress" && activity.status !== "waitingForUser" && activity.turnId !== turn;
  }));
  useEffect(() => {
    if (enabled && newerKey !== "[]") void load().catch(() => undefined);
  }, [enabled, newerKey, load]);
  return { entries, notice, seen, load, update, loadFailed: () => failed.current };
}

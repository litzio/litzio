import type { AssistantConversationItem, AssistantConversationTurn, AssistantQuestionRecord } from "../../shared/assistant.ts";

/** `work` keeps commentary and steps in order. Its ID is the first step's, so an opened group stays open as text joins or leaves it. */
export type TranscriptRow = { kind: "work"; id: string; items: AssistantConversationItem[] }
  /** `provisional`: work may still follow this text and turn it into commentary. */
  | { kind: "answer"; item: AssistantConversationItem; provisional?: true }
  | { kind: "compaction"; item: AssistantConversationItem }
  | { kind: "question"; item: AssistantConversationItem };
type Response = { id: string; rows: TranscriptRow[] };

const requestKey = ({ turnId, requestId }: Pick<AssistantQuestionRecord, "turnId" | "requestId">) => JSON.stringify([turnId, requestId]);

// Replies can start a later turn. ACP replay can even append the question after its reply.
export function answerCards(turns: AssistantConversationTurn[]) {
  const replies = new Map<string, AssistantConversationItem>();
  const moved = new Set<AssistantConversationItem>();
  const atReply = new Map<AssistantConversationItem, AssistantQuestionRecord>();
  for (const turn of turns) for (const item of turn.items) {
    if (!item.questionAnswer) continue;
    const key = requestKey(item.questionAnswer);
    if (!replies.has(key)) replies.set(key, item);
  }
  if (replies.size) for (const turn of turns) for (const item of turn.items) {
    const question = item.question;
    if (question?.delivery !== "async" || question.status !== "answered") continue;
    const reply = replies.get(requestKey(question));
    if (!reply) continue;
    moved.add(item);
    atReply.set(reply, question);
  }
  return { moved, atReply };
}

const isStep = (item: AssistantConversationItem) => item.kind === "tool" || item.kind === "plan" || item.kind === "reasoning";
const isBlank = (item: AssistantConversationItem) => (item.kind === "reasoning" || item.kind === "assistant") && !item.text.trim();

/**
 * One turn as messages and the responses between them, and the only place that tells an answer from commentary.
 * The provider's phase decides. Without one, text that a later step of the same response follows is commentary and
 * the rest is the answer. An ended turn without any answer shows its last text as the answer, below its own group.
 */
export function responseRows(items: AssistantConversationItem[], cards: ReturnType<typeof answerCards>, running = false) {
  const parts: ({ user: AssistantConversationItem } | Response)[] = [];
  let response: (Response & { groups: AssistantConversationItem[][] }) | undefined;
  let group: AssistantConversationItem[] | undefined;
  const responses: NonNullable<typeof response>[] = [];
  for (let item of items) {
    if (item.questionAnswer) {
      // The raw reply can contain secrets. Only the question record has display-safe answers.
      const question = cards.atReply.get(item);
      if (!question) continue;
      item = { id: item.id, kind: "question", text: "", question };
    }
    if (item.kind === "user") {
      parts.push({ user: item });
      response = group = undefined;
      continue;
    }
    if (isBlank(item)) continue;
    // Keep the response key and work group boundary when the first question moves.
    response ??= { id: item.id, rows: [], groups: [] };
    if (item.question && cards.moved.has(item)) {
      group = undefined;
      continue;
    }
    if (!response.groups.length) { parts.push(response); responses.push(response); }
    if (item.question) {
      group = undefined;
      response.groups.push([item]);
    } else {
      if (!group) response.groups.push(group = []);
      group.push(item);
    }
  }
  const answers = new Set<AssistantConversationItem>();
  let lastText: AssistantConversationItem | undefined;
  for (const { groups } of responses) {
    const all = groups.flat(), lastStep = all.findLastIndex(isStep);
    all.forEach((item, index) => {
      if (item.kind !== "assistant") return;
      lastText = item;
      if (item.phase ? item.phase !== "commentary" : index > lastStep) answers.add(item);
    });
  }
  const promoted = running || answers.size ? undefined : lastText;
  for (const response of responses) for (const items of response.groups) {
    const { rows } = response, open = running && parts.at(-1) === response;
    let work: AssistantConversationItem[] = [];
    const endWork = () => {
      if (work.length) rows.push({ kind: "work", id: (work.find(isStep) ?? work[0]!).id, items: work });
      work = [];
    };
    for (const item of items) {
      if (item.kind === "compaction") { endWork(); rows.push({ kind: "compaction", item }); }
      else if (item.question) rows.push({ kind: "question", item });
      else if (answers.has(item)) {
        endWork();
        rows.push({ kind: "answer", item, ...(open && !item.phase ? { provisional: true } : {}) });
      } else if (item !== promoted) work.push(item);
    }
    endWork();
    if (promoted && items.includes(promoted)) rows.push({ kind: "answer", item: promoted });
  }
  return parts.map(part => "user" in part ? part : { id: part.id, rows: part.rows });
}

/** The work whose latest commentary is the turn's latest text. It stays readable while a question waits for an answer. */
export function commentaryRow(parts: ReturnType<typeof responseRows>) {
  const row = parts.flatMap(part => "user" in part ? [] : part.rows)
    .findLast(row => row.kind === "answer" || row.kind === "work" && row.items.some(item => item.kind === "assistant"));
  return row?.kind === "work" ? row : undefined;
}

/** The text "Copy answer" copies: settled answers only. */
export function answerText(parts: ReturnType<typeof responseRows>) {
  return parts.flatMap(part => "user" in part ? [] : part.rows.flatMap(row => row.kind === "answer" && !row.provisional ? [row.item.text] : [])).join("\n\n");
}

/** What a folded work line counts. Files are the changed ones; an edit whose files are unknown counts edits instead. */
export function workCounts(items: AssistantConversationItem[]) {
  const steps = items.filter(item => item.kind === "tool");
  const edits = steps.filter(item => item.work?.kind === "edit" || item.fileChanges?.length);
  const commands = steps.filter(item => item.work?.kind === "execute" && !edits.includes(item)).length;
  const files = new Set(edits.flatMap(item => item.fileChanges ?? [])).size;
  const known = files > 0 && edits.every(item => item.fileChanges?.length || !["completed", "success", undefined].includes(item.status));
  return { commands, tools: steps.length - edits.length - commands, files: known ? files : 0, edits: known ? 0 : edits.length,
    failed: steps.filter(item => item.status === "failed").length, declined: steps.filter(item => item.status === "declined").length };
}

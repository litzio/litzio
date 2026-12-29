import type { AssistantConversationItem, AssistantConversationTurn, AssistantQuestionRecord } from "../../shared/assistant.ts";

type Response = { id: string; rows: AssistantConversationItem[][] };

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

export function responseRows(items: AssistantConversationItem[], cards: ReturnType<typeof answerCards>) {
  const parts: ({ user: AssistantConversationItem } | Response)[] = [];
  let response: Response | undefined;
  let group: AssistantConversationItem[] | undefined;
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
    if (item.kind === "reasoning" && !item.text.trim()) continue;
    // Keep the response key and work group boundary when the first question moves.
    response ??= { id: item.id, rows: [] };
    if (item.question && cards.moved.has(item)) {
      group = undefined;
      continue;
    }
    if (!response.rows.length) parts.push(response);
    if (!item.question && (item.kind === "tool" || item.kind === "reasoning")) {
      if (!group) response.rows.push(group = []);
      group.push(item);
    } else {
      group = undefined;
      response.rows.push([item]);
    }
  }
  return parts;
}

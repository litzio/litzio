import type { AssistantConversationItem } from "../../shared/assistant.ts";

type Response = { id: string; rows: AssistantConversationItem[][] };

export function responseRows(items: AssistantConversationItem[]) {
  const parts: ({ user: AssistantConversationItem } | Response)[] = [];
  let response: Response | undefined;
  let group: AssistantConversationItem[] | undefined;
  for (const item of items) {
    if (item.kind === "user") {
      if (item.questionAnswer) continue;
      parts.push({ user: item });
      response = group = undefined;
      continue;
    }
    if (item.kind === "reasoning" && !item.text.trim()) continue;
    if (!response) parts.push(response = { id: item.id, rows: [] });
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

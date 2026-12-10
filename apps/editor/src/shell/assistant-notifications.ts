import type { AssistantConversationInfo, AssistantConversationListEntry } from "../../shared/assistant.ts";
import type { Notification } from "../components/ui/notification-center.tsx";
import { i18n } from "../i18n.ts";
import { activityLine, conversationStateLabel } from "./AssistantHistory.tsx";
import { conversationState, type SeenTurns, type ViewedConversation } from "./useAssistantConversationList.ts";

export function assistantNotifications(entries: readonly AssistantConversationListEntry[], seen: SeenTurns,
  viewing: readonly ViewedConversation[], onOpen: (entry: AssistantConversationInfo) => void): { conversationId: string; item: Notification }[] {
  return entries.flatMap(entry => {
    const activity = entry.activity;
    if (entry.archivedAt || viewing.some(view => view.id === entry.id) || !activity) return [];
    const state = conversationState(entry, seen);
    if (state !== "waiting" && state !== "failed") return [];
    const requestId = activity.status === "waitingForUser" ? activity.userInput?.requestId ?? activity.requestId : undefined;
    return [{ conversationId: entry.id, item: {
      id: JSON.stringify(requestId === undefined ? [state, activity.turnId ?? activity.summary] : [state, "request", requestId]),
      context: entry.title,
      message: activityLine(state, activity.summary) || conversationStateLabel(state),
      severity: state === "waiting" ? "warning" : "error",
      actionLabel: i18n.t("Open conversation"),
      reveal: () => onOpen(entry),
    } }];
  });
}

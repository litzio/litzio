import type { WorkflowRunSummary } from "../../shared/workflows.ts";
import { NotificationSource } from "../components/ui/notification-center.tsx";
import { i18n } from "../i18n.ts";
import { messageText, type UiMessage } from "../ui-message.ts";

export function WorkflowNotifications({ runs, problem, open }: {
  runs?: WorkflowRunSummary[]; problem?: { id: number; message: UiMessage }; open(): void;
}) {
  return <><NotificationSource items={(runs ?? []).flatMap(run => run.state === "waiting" ? [{
    id: JSON.stringify([run.id, run.step, run.startedAt]),
    context: run.name,
    message: run.title?.replace(/\s+/g, " ").trim() || i18n.t("Waiting for approval"),
    severity: "warning",
    actionLabel: i18n.t("Open Workflows"),
    reveal: open,
  }] : [])} /><NotificationSource items={problem
    ? [{ id: String(problem.id), severity: "error", message: messageText(problem.message) }] : []} /></>;
}

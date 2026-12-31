import { ChevronRight } from "lucide-react";
import { useId, useState } from "react";
import { WORKFLOW_WEEKDAYS, type WorkflowSummary } from "../../shared/workflows.ts";
import { Button } from "../components/ui/button.tsx";
import { Row } from "../components/ui/row.tsx";
import { Switch } from "../components/ui/settings.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip.tsx";
import { i18n } from "../i18n.ts";
import { messageText, type UiMessage } from "../ui-message.ts";
import { FieldError } from "../ui/primitives.tsx";
import { WorkflowRefusal } from "./workflow-requests.ts";
import { formatDateTime } from "../format-time.ts";

type Trigger = WorkflowSummary["triggers"][number];
const weekdays = [...WORKFLOW_WEEKDAYS.slice(1), WORKFLOW_WEEKDAYS[0]];

export function triggerText(trigger: Trigger, fullPath = false): string {
  if (trigger.kind === "folder") {
    const name = trigger.folder.replace(/[\\/]+$/, "").split(/[\\/]/).at(-1) || trigger.folder;
    return i18n.t("On arrival in {{folder}} ({{extensions}})", {
      folder: fullPath ? trigger.folder : name, extensions: trigger.extensions.join(", "),
    });
  }
  if (trigger.kind === "interval") return i18n.t("Every {{count}} minutes", { count: trigger.minutes });
  const daily = i18n.t("Daily at {{time}}", { time: trigger.time });
  if (!trigger.days?.length || trigger.days.length === weekdays.length) return daily;
  const days = trigger.days;
  const selected = weekdays.filter(day => days.includes(day));
  const formatter = new Intl.DateTimeFormat(i18n.language, { weekday: "short", timeZone: "UTC" });
  // January 7, 2024 was a Sunday.
  const dayText = (day: typeof weekdays[number]) => formatter.format(Date.UTC(2024, 0, 7 + WORKFLOW_WEEKDAYS.indexOf(day)));
  const first = selected[0]!;
  const last = selected.at(-1)!;
  const labels = selected.length > 2 && weekdays.indexOf(last) - weekdays.indexOf(first) === selected.length - 1
    ? `${dayText(first)}–${dayText(last)}` : selected.map(dayText).join(", ");
  return `${daily} (${labels})`;
}

function enablementIssue(cause: unknown): UiMessage {
  if (cause instanceof WorkflowRefusal) {
    if (cause.code === "duplicate_trigger_folder") return { key: "Multiple triggers in this workflow point to the same folder." };
    if (cause.code === "folder_unavailable") return { key: "A trigger folder is missing or unreadable." };
  }
  return cause instanceof Error ? cause : String(cause);
}

export function WorkflowDefinitionRow({ workflow, runDisabled, switchDisabled, onRun, onEnablement, onEdit, editId }: {
  workflow: WorkflowSummary;
  runDisabled: boolean;
  switchDisabled: boolean;
  onRun: (control: HTMLElement) => void;
  onEnablement: (id: string, enabled: boolean) => Promise<void>;
  onEdit(): void;
  editId: string;
}) {
  const [requested, setRequested] = useState<boolean>();
  const [issue, setIssue] = useState<UiMessage>();
  const issueId = useId();
  const { name, triggers, nextRunAt } = workflow;
  const enabled = requested ?? workflow.enabled;
  const [first, ...others] = triggers;
  const steps = i18n.t("{{count}} steps", { count: workflow.steps.length });

  async function toggle(next: boolean) {
    setIssue(undefined);
    setRequested(next);
    try {
      await onEnablement(workflow.id, next);
    } catch (cause) {
      setIssue(enablementIssue(cause));
    } finally {
      setRequested(undefined);
    }
  }

  return <section className="workflow-definition" aria-label={name}>
    <Row label={<Button id={editId} type="button" variant="ghost" size="sm" className="workflow-run-link"
      onClick={onEdit}><span>{name}</span><ChevronRight /></Button>} description={<div className="workflow-definition-meta">
      <span>{steps}</span>
      {first && <><span aria-hidden="true">·</span><Tooltip>
        <TooltipTrigger render={<span className="workflow-clip" tabIndex={0} />}>
          {others.length ? i18n.t("{{trigger}} and {{count}} more", { trigger: triggerText(first), count: others.length }) : triggerText(first)}
        </TooltipTrigger>
        <TooltipContent align="start" className="workflow-trigger-tooltip">
          <ul>{triggers.map((trigger, index) => <li key={index}>{triggerText(trigger, true)}</li>)}</ul>
        </TooltipContent>
      </Tooltip></>}
      {enabled && nextRunAt && <><span aria-hidden="true">·</span>
        <time dateTime={nextRunAt}>{i18n.t("Next run {{time}}", { time: formatDateTime(new Date(nextRunAt)) })}</time>
      </>}
    </div>}>
      {first && <div className="workflow-actions type-helper">{i18n.t("Automatic start")}<Switch checked={enabled} disabled={switchDisabled || requested !== undefined}
        aria-label={i18n.t("Automatic start for {{name}}", { name })} onCheckedChange={next => void toggle(next)}
        aria-invalid={issue ? true : undefined} aria-describedby={issue ? issueId : undefined} /></div>}
      <Button variant="outline" size="sm" aria-label={i18n.t("Run {{name}}", { name })}
        disabled={runDisabled} onClick={event => onRun(event.currentTarget)}>{i18n.t("Run")}</Button>
    </Row>
    {issue && <FieldError passive side="top" align="end" id={issueId}>{messageText(issue)}</FieldError>}
  </section>;
}

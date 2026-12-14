import type { OperationReceipt } from "@litzio/plugin-sdk";
import type { AiProvider, AssistantSettings } from "./assistant.ts";

/** Host operations `workflows.<action>`; one JSON route shared by the CLI and Editor. */
export const WORKFLOWS_API = "/api/workflows";
export const WORKFLOW_REQUEST_BYTES = 1024 * 1024;
export const WORKFLOW_ACTIONS = ["register", "list", "show", "remove", "enable", "disable", "start", "runs", "run-show", "approve", "reject", "cancel", "retry"] as const;
export type WorkflowAction = typeof WORKFLOW_ACTIONS[number];

export type WorkflowPluginStep = { id: string; kind: "plugin"; operation: string; input?: Record<string, unknown> };
export type WorkflowApprovalStep = { id: string; kind: "approval"; title: string; message?: string };
export type WorkflowAssistantStep = { id: string; kind: "assistant"; prompt: string; output: string; permission: AssistantSettings["permissionMode"];
  folders?: string[]; references?: string[]; provider?: AiProvider; model?: string; effort?: string };
export type WorkflowFolderTrigger = { kind: "folder"; folder: string; extensions: string[] };
export const WORKFLOW_WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export type WorkflowScheduleTrigger = { kind: "interval"; minutes: number }
  | { kind: "daily"; time: string; days?: (typeof WORKFLOW_WEEKDAYS[number])[] };
export type WorkflowDefinition = { id: string; name: string; triggers?: (WorkflowFolderTrigger | WorkflowScheduleTrigger)[]; steps: (WorkflowPluginStep | WorkflowApprovalStep | WorkflowAssistantStep)[] };
export type WorkflowSummary = Pick<WorkflowDefinition, "id" | "name"> & {
  steps: string[]; triggers: NonNullable<WorkflowDefinition["triggers"]>; enabled: boolean; nextRunAt?: string; triggerInputs: string[];
};

/** Words of ADR-0025 and the plugin job lookup convention; `queued` also marks a step not yet started. */
export type WorkflowRunState = "queued" | "running" | "waiting" | "succeeded" | "failed" | "cancelled" | "interrupted";
export type WorkflowFailure = { code: string; message: string };
export type WorkflowStepRecord = {
  id: string;
  operation?: string;
  state: WorkflowRunState;
  startedAt?: string;
  endedAt?: string;
  /** Resolved approval text, stored when the run reaches the approval step. */
  title?: string;
  message?: string;
  /** Input after `{{…}}` substitution, as sent to the operation. */
  input?: unknown;
  /** Output of a starting operation that declares a `status` pair. */
  job?: unknown;
  /** The value later steps read with `{{steps.<id>.<name>}}`. */
  result?: unknown;
  receipt?: OperationReceipt;
  cancelReceipt?: OperationReceipt;
  assistant?: { conversationId: string; waitingFor?: "question" | "permission" };
  error?: WorkflowFailure;
};
export type WorkflowRun = {
  id: string;
  workflow: string;
  /** The definition as it was when the run started; later edits and removal do not change it. */
  definition: WorkflowDefinition;
  trigger: Record<string, unknown>;
  triggerKind?: "manual" | "folder" | "schedule";
  state: WorkflowRunState;
  createdAt: string;
  queuedAt: string;
  endedAt?: string;
  steps: WorkflowStepRecord[];
};
/** The list and detail use the run's original definition, even after it is edited or removed. */
export function workflowStepNameSource(step: WorkflowDefinition["steps"][number], recordedTitle?: string): Pick<WorkflowStepRecord, "title" | "operation"> {
  if (recordedTitle?.trim()) return { title: recordedTitle };
  if (step.kind === "plugin") return { operation: step.operation };
  return { title: step.kind === "approval" ? step.title : step.prompt.trim().split(/\r?\n/u, 1)[0] };
}

export type WorkflowRunSummary = Pick<WorkflowRun, "id" | "workflow" | "state" | "createdAt" | "queuedAt" | "endedAt" | "triggerKind">
  & Pick<WorkflowStepRecord, "operation" | "title" | "message" | "startedAt" | "assistant"> & {
  name: string;
  triggerLabel?: string;
  stepCount: number;
  stepNumber: number;
  /** The step that is running, waiting for approval or ended the run. */
  step?: string;
};
export type WorkflowIssue = { code?: string; path: string; message: string };

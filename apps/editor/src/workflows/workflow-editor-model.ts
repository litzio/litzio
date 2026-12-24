import { newBrowserUuid } from "../browser-uuid.ts";
import { workflowStepNameSource, type WorkflowDefinition, type WorkflowIssue, type WorkflowStepRecord } from "../../shared/workflows.ts";
import type { HostClient } from "../host-client.ts";
import { i18n } from "../i18n.ts";
import { splitDocumentPath } from "../shell/document-path.ts";
import { isScreenDocumentPath } from "../views/screen-document.ts";

export type Step = WorkflowDefinition["steps"][number];
export type Trigger = NonNullable<WorkflowDefinition["triggers"]>[number];
export type Schema = {
  type?: string | string[];
  title?: string;
  description?: string;
  enum?: unknown[];
  properties?: Record<string, Schema>;
  additionalProperties?: unknown;
};
type Operation = {
  id: string;
  title?: string;
  description?: string;
  inputSchema: Schema;
  outputSchema: Schema;
  workflow: boolean;
  scope: "host" | "folder";
  status?: { operation: string };
  cancel?: { operation: string };
};
export type WorkflowOperation = Operation & { resultNames: string[] };
export type WorkflowOperationName = Pick<Operation, "id" | "title">;
export type ValueOption = { token: string; label: string; source: number };
export const valueChipColors = ["blue", "violet", "plum", "teal", "green", "graphite"];

export function valueSource(token: string, steps: Step[], before: number) {
  const match = /^\{\{(?:(trigger)|steps\.([^.{}\s]+))\.[^.{}\s]+\}\}$/u.exec(token);
  if (!match) return undefined;
  if (match[1]) return 0;
  const index = steps.findIndex(step => step.id === match[2]);
  return index >= 0 && index < before ? index + 1 : undefined;
}

export function valueConnections(steps: Step[]) {
  return steps.flatMap((step, index) => {
    const value = step.kind === "plugin" ? step.input : step.kind === "approval" ? [step.title, step.message]
      : [step.prompt, step.output, step.references];
    const tokens = new Set<string>();
    function collect(input: unknown) {
      if (typeof input === "string") {
        for (const match of input.matchAll(/\{\{[^{}]*\}\}/gu)) tokens.add(match[0]);
      } else if (input && typeof input === "object") Object.values(input).forEach(collect);
    }
    collect(value);
    return [...tokens].flatMap(token => {
      const source = valueSource(token, steps, index);
      return source !== undefined ? [{ token, source, target: index + 1 }] : [];
    });
  });
}

async function readWorkflowPlugins(client: HostClient, signal: AbortSignal) {
  const response = await client.request("/api/plugins", { signal });
  if (!response.ok) throw new Error("Plugin list unavailable");
  const { plugins }: { plugins: { enabled: boolean; operations?: Operation[] }[] } = await response.json();
  return plugins;
}

export async function readWorkflowOperationNames(client: HostClient, signal: AbortSignal): Promise<WorkflowOperationName[]> {
  const plugins = await readWorkflowPlugins(client, signal);
  return plugins.flatMap(plugin => plugin.operations ?? []);
}

export async function readWorkflowOperations(client: HostClient, signal: AbortSignal): Promise<WorkflowOperation[]> {
  const plugins = await readWorkflowPlugins(client, signal);
  return plugins.flatMap(plugin => {
    if (!plugin.enabled) return [];
    const operations = plugin.operations ?? [];
    const byId = new Map(operations.map(item => [item.id, item]));
    return operations.flatMap(operation => {
      const status = operation.status && byId.get(operation.status.operation);
      const cancel = operation.cancel && byId.get(operation.cancel.operation);
      if (!operation.workflow || operation.scope === "folder" || (operation.status && !status)
        || status?.scope === "folder" || cancel?.scope === "folder") return [];
      const result = status ? status.outputSchema?.properties?.result : operation.outputSchema;
      return [{ ...operation, resultNames: Object.keys(result?.properties ?? {}).filter(name => /^[^.{}\s]+$/u.test(name)) }];
    });
  });
}

export const stepKindLabel = (kind: Step["kind"]) => ({
  plugin: i18n.t("Plugin operation"), approval: i18n.t("Approval step"), assistant: i18n.t("Assistant step"),
})[kind];

export function displayStepName({ title, operation }: Pick<WorkflowStepRecord, "title" | "operation">, operations: WorkflowOperationName[], fallback: string) {
  return title?.trim() || (operation && operations.find(item => item.id === operation)?.title?.trim()) || fallback;
}

export function stepName(step: Step, operations: WorkflowOperationName[], fallback = step.kind === "plugin" ? step.operation : "", recordedTitle?: string) {
  return displayStepName(workflowStepNameSource(step, recordedTitle), operations, fallback || stepKindLabel(step.kind));
}

export function valueOptions(definition: WorkflowDefinition, operations: WorkflowOperation[], before: number): ValueOption[] {
  const startValues = definition.triggers?.some(trigger => trigger.kind === "folder") ? ["file", "name"] : [];
  return [
    ...startValues.map(name => ({ token: "{{trigger." + name + "}}", label: i18n.t("Start · {{value}}", { value: name }), source: 0 })),
    ...definition.steps.slice(0, before).flatMap((step, index) => {
      const names = step.kind === "assistant" ? ["output"] : step.kind === "plugin"
        ? operations.find(item => item.id === step.operation)?.resultNames ?? [] : [];
      return names.map(name => ({
        token: "{{steps." + step.id + "." + name + "}}",
        label: (index + 1) + ". " + stepName(step, operations) + " · " + name,
        source: index + 1,
      }));
    }),
  ];
}

export function workflowIssueText({ code, path }: WorkflowIssue) {
  switch (code) {
    case "invalid_reference": return i18n.t("Check the value reference.");
    case "not_earlier_step": return i18n.t("Choose a value from an earlier step.");
    case "unknown_result": return i18n.t("This result is unavailable.");
    case "operation_unavailable":
    case "operation_not_offered": return i18n.t("Choose an available workflow operation.");
    case "duplicate_step": return i18n.t("Step IDs must be unique.");
    case "invalid_field":
      switch (path.split(".").at(-1)?.split("[")[0]) {
        case "name": return i18n.t("Enter a name on one line.");
        case "title": return i18n.t("Expected a non-empty single-line title");
        case "steps": return i18n.t("Add at least one step.");
        case "folder":
        case "folders": return i18n.t("Enter an absolute folder path.");
        case "extensions": return i18n.t("Enter extensions starting with a dot.");
        case "minutes": return i18n.t("Enter a whole number from 5 to 1440.");
        case "time": return i18n.t("Enter a time in HH:MM format.");
        case "days": return i18n.t("Select at least one weekday.");
        case "operation": return i18n.t("Choose plugin operation");
        default: return i18n.t("Enter a value.");
      }
    default: return i18n.t("Check the workflow definition.");
  }
}

export function newStep(kind: Step["kind"]): Step {
  const id = "step-" + newBrowserUuid();
  if (kind === "plugin") return { id, kind, operation: "" };
  if (kind === "approval") return { id, kind, title: "" };
  return { id, kind, permission: "read-only", prompt: "", output: "" };
}

export function newTrigger(kind: Trigger["kind"]): Trigger {
  if (kind === "folder") return { kind, folder: "", extensions: [] };
  if (kind === "interval") return { kind, minutes: 30 };
  return { kind, time: "09:00" };
}

/** Where choosing an output path starts: its name, and the real folder before any `{{…}}` ("" when there is none). */
export function outputStart(output: string): { directory: string; name: string } {
  const { directory, name } = splitDocumentPath(output);
  const folder = splitDocumentPath(directory.split("{{")[0]!).directory;
  return { directory: isScreenDocumentPath(folder) ? folder : "", name };
}

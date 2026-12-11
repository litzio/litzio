import type { WorkflowDefinition } from "../../shared/workflows.ts";
import type { HostClient } from "../host-client.ts";
import { i18n } from "../i18n.ts";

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
export type ValueOption = { token: string; label: string; source: number };

export async function readWorkflowOperations(client: HostClient, signal: AbortSignal): Promise<WorkflowOperation[]> {
  const response = await client.request("/api/plugins", { signal });
  if (!response.ok) throw new Error("Plugin list unavailable");
  const { plugins }: { plugins: { enabled: boolean; operations?: Operation[] }[] } = await response.json();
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

export function stepName(step: Step, operations: WorkflowOperation[]) {
  if (step.kind === "plugin") return operations.find(item => item.id === step.operation)?.title || step.operation || stepKindLabel(step.kind);
  if (step.kind === "approval") return step.title.trim() || stepKindLabel(step.kind);
  return stepKindLabel(step.kind);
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

export function newStep(kind: Step["kind"]): Step {
  const id = "step-" + crypto.randomUUID();
  if (kind === "plugin") return { id, kind, operation: "" };
  if (kind === "approval") return { id, kind, title: "" };
  return { id, kind, permission: "read-only", prompt: "", output: "" };
}

export function newTrigger(kind: Trigger["kind"]): Trigger {
  if (kind === "folder") return { kind, folder: "", extensions: [] };
  if (kind === "interval") return { kind, minutes: 30 };
  return { kind, time: "09:00" };
}

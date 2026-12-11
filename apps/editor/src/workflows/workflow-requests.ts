import type { OperationReceipt } from "@litzio/plugin-sdk";
import { WORKFLOWS_API, type WorkflowRun, type WorkflowRunSummary, type WorkflowSummary } from "../../shared/workflows.ts";
import type { HostClient } from "../host-client.ts";
import { UiError } from "../ui-message.ts";

type Start = { action: "start"; id: string; input?: Record<string, string> };
type Decision = { action: "approve" | "reject"; run: string; step: string };
export type WorkflowChange = Start | Decision | { action: "cancel" | "retry"; run: string };
type WorkflowEnablement = { action: "enable" | "disable"; id: string };
type WorkflowRead =
  | [{ action: "list" }, { workflows: WorkflowSummary[] }]
  | [{ action: "runs" }, { runs: WorkflowRunSummary[] }]
  | [{ action: "run-show"; run: string }, { run: WorkflowRun }];

export class WorkflowRefusal extends Error {
  constructor(message: string, readonly code?: string) { super(message); }
}

export function readWorkflows<Action extends WorkflowRead[0]>(client: HostClient, action: Action, signal: AbortSignal) {
  return requestWorkflow(client, action, signal) as Promise<Extract<WorkflowRead, [{ action: Action["action"] }, unknown]>[1]>;
}

export function changeWorkflow(client: HostClient, change: WorkflowChange | WorkflowEnablement) {
  return requestWorkflow(client, change);
}

async function requestWorkflow(client: HostClient, input: WorkflowRead[0] | WorkflowChange | WorkflowEnablement, signal?: AbortSignal): Promise<unknown> {
  let response: Response, result: { error?: string; code?: string; receipt?: OperationReceipt } | null;
  try {
    response = await client.request(WORKFLOWS_API, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal,
    });
    result = await response.json();
  } catch {
    if (signal) throw new UiError({ key: "Workflow information is unavailable." });
    if (input.action === "enable" || input.action === "disable") throw new UiError({ key: "The workflow setting could not be confirmed." });
    throw new UiError({ key: "The workflow action could not be confirmed. Check the run list before trying again." });
  }
  if (response.ok && result?.receipt?.outcome === "success") return result;
  if (result?.code === "storage_failed") throw new UiError({ key: "The Host could not save the workflow change." });
  throw new WorkflowRefusal(result?.error ?? `HTTP ${response.status}`, result?.code);
}

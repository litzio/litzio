import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { OperationReceipt } from "@litzio/plugin-sdk";
import { WORKFLOW_ACTIONS, workflowStepNameSource, type WorkflowAction, type WorkflowDefinition, type WorkflowIssue, type WorkflowRun, type WorkflowRunSummary } from "../../shared/workflows.ts";
import { checkDefinition, workflowTriggerInputs } from "./definition.ts";
import { WorkflowRunError, WorkflowRunner, type WorkflowPlugins } from "./runner.ts";
import { WorkflowStore, type WorkflowTriggerState } from "./store.ts";
import { WorkflowFolderArrivals } from "./folder-arrivals.ts";
import { scheduleTriggers, WorkflowSchedule } from "./schedule.ts";
import type { PluginService } from "../plugin-service.ts";
import type { FileAccess } from "../file-access.ts";
import type { WorkflowAssistant } from "./assistant-step.ts";

const id = z.string().min(1);
const actionInputs = {
  register: z.strictObject({ definition: z.unknown() }),
  list: z.strictObject({}),
  show: z.strictObject({ id }),
  remove: z.strictObject({ id }),
  enable: z.strictObject({ id }),
  disable: z.strictObject({ id }),
  start: z.strictObject({ id, input: z.record(z.string(), z.unknown()).optional() }),
  runs: z.strictObject({ id: id.optional() }),
  "run-show": z.strictObject({ run: id }),
  approve: z.strictObject({ run: id, step: id }),
  reject: z.strictObject({ run: id, step: id }),
  cancel: z.strictObject({ run: id }),
  retry: z.strictObject({ run: id }),
} satisfies Record<WorkflowAction, z.ZodType>;

type Reply = { status: number; body: Record<string, unknown> };
class Refusal extends Error {
  constructor(readonly code: string, message: string, readonly status: number, readonly issues?: WorkflowIssue[]) { super(message); }
}

function triggerLabel(trigger: WorkflowRun["trigger"]) {
  const value = typeof trigger.file === "string" && trigger.file
    ? trigger.file.split(/[\\/]/).at(-1) : Object.values(trigger)[0];
  if (value == null) return undefined;
  const text = typeof value === "object" ? Object.keys(trigger)[0]! : String(value);
  return shortLabel(text);
}

function shortLabel(text: string) {
  const limit = 80;
  const prefix = Array.from(text.slice(0, limit * 2)).slice(0, limit).join("");
  return prefix.length < text.length ? prefix + "…" : prefix || undefined;
}

function summary(run: WorkflowRun): WorkflowRunSummary {
  const index = run.steps.findIndex(step => step.state !== "succeeded");
  const step = run.steps[index];
  const current = step && step.state !== "queued" ? run.definition.steps[index] : undefined;
  const { title, operation } = current ? workflowStepNameSource(current, step?.title) : {};
  return { id: run.id, workflow: run.workflow, name: run.definition.name, state: run.state, createdAt: run.createdAt, queuedAt: run.queuedAt,
    triggerKind: run.triggerKind ?? "manual", triggerLabel: triggerLabel(run.trigger),
    stepCount: run.steps.length, stepNumber: index < 0 ? run.steps.length : index + 1,
    ...(step?.state === "running" ? { startedAt: step.startedAt } : {}),
    ...(run.endedAt ? { endedAt: run.endedAt } : {}), ...(current ? { step: current.id } : {}),
    ...(operation ? { operation } : {}),
    ...(title ? { title: current?.kind === "assistant" ? shortLabel(title) : title } : {}),
    ...(step?.assistant ? { assistant: step.assistant } : {}),
    ...(step?.state === "waiting" ? { message: step.message, startedAt: step.startedAt } : {}) };
}

/** Steps call public plugin operations through the same path, checks and receipts as `operation invoke`. */
export function workflowPlugins(plugins: PluginService): WorkflowPlugins {
  return {
    declaration: async operation => { plugins.begin(); return plugins.host?.operationDeclaration(operation); },
    invoke: (operation, input) => plugins.invoke("pluginsManage", { action: "invoke", operation, input }),
  };
}

/** Host operations `workflows.*` for definitions, runs and approval decisions. */
export function createWorkflowService(directory: string, plugins: WorkflowPlugins,
  options: { access?: FileAccess; pollMs?: number; folderPollMs?: number | false; schedulePollMs?: number | false;
    now?: () => number; warn?: (message: string) => void; assistant?: () => WorkflowAssistant } = {}) {
  const store = new WorkflowStore(directory, options.warn);
  const definitions = new Map(store.readDefinitions().map(definition => [definition.id, definition]));
  const runner = new WorkflowRunner(store, plugins, options);
  runner.recover(store.readRuns());
  const warn = options.warn ?? console.warn;
  const now = options.now ?? Date.now;
  // Each trigger updates its own memory using the last successfully saved state of the others.
  const enabled = new Map<string, WorkflowTriggerState>();
  const saveState = (id: string, state: WorkflowTriggerState) => {
    store.saveTriggerState(id, state);
    if (state.enabled) enabled.set(id, state);
    else enabled.delete(id);
  };
  const arrivals = new WorkflowFolderArrivals(
    (id, state) => saveState(id, { ...enabled.get(id), ...state }),
    (definition, file, name) => runner.start(definition, { file, name }, "folder"),
    async folder => options.access ? options.access.resolveDirectory(folder) : folder,
    warn,
  );
  const schedule = new WorkflowSchedule(now,
    (id, schedule) => saveState(id, { ...enabled.get(id)!, schedule }),
    (definition, occurrenceAt) => runner.startScheduled(definition, occurrenceAt),
    warn,
  );
  const restoreTriggers = (definition: WorkflowDefinition, state: WorkflowTriggerState) => {
    enabled.set(definition.id, state);
    arrivals.restore(definition, state.processed);
    if (state.schedule) schedule.restore(definition, state.schedule);
  };
  const forgetTriggers = (id: string) => {
    enabled.delete(id);
    arrivals.forget(id);
    schedule.forget(id);
  };
  for (const definition of definitions.values()) {
    const saved = store.readTriggerState(definition.id);
    if (saved?.enabled) restoreTriggers(definition, saved);
  }
  if (options.folderPollMs !== false) arrivals.startPolling(options.folderPollMs);
  if (options.schedulePollMs !== false) schedule.startPolling(options.schedulePollMs);
  let closed = false;
  const assertOpen = () => {
    if (closed) throw new WorkflowRunError("host_closing", "The Host is closing.", 503);
  };
  // Serialize definition and enablement changes, including the asynchronous enable baseline.
  let pending: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>) => {
    const next = pending.then(() => { assertOpen(); return work(); });
    pending = next.catch(() => {});
    return next;
  };

  const definition = (workflow: string) => {
    const found = definitions.get(workflow);
    if (!found) throw new Refusal("workflow_not_found", `No workflow "${workflow}" is registered.`, 404);
    return found;
  };
  const listed = ({ id, name, steps }: WorkflowDefinition) => ({ id, name, steps: steps.map(step => step.id) });
  const triggerStatus = (id: string) => {
    const nextRunAt = schedule.nextRunAt(id);
    return { enabled: enabled.has(id), ...(nextRunAt === undefined ? {} : { nextRunAt }) };
  };

  async function run(action: WorkflowAction, input: any): Promise<Record<string, unknown>> {
    switch (action) {
      case "register": return serial(async () => {
        const checked = await checkDefinition(input.definition, plugins.declaration);
        if ("issues" in checked) throw new Refusal("invalid_workflow", "The workflow file was refused. See issues.", 400, checked.issues);
        assertOpen();
        const replaced = definitions.has(checked.definition.id);
        store.saveDefinition(checked.definition);
        definitions.set(checked.definition.id, checked.definition);
        forgetTriggers(checked.definition.id);
        return { workflow: listed(checked.definition), replaced };
      });
      case "list": return { workflows: [...definitions.values()].sort((a, b) => a.id.localeCompare(b.id))
        .map(item => ({ ...listed(item), triggers: item.triggers ?? [], ...triggerStatus(item.id),
          triggerInputs: workflowTriggerInputs(item) })) };
      case "show": {
        const workflow = definition(input.id);
        return { workflow, ...triggerStatus(workflow.id), triggerInputs: workflowTriggerInputs(workflow) };
      }
      case "remove": return serial(async () => {
        definition(input.id);
        store.removeDefinition(input.id);
        definitions.delete(input.id);
        forgetTriggers(input.id);
        return { id: input.id };
      });
      case "enable": return serial(async () => {
        const found = definition(input.id);
        if (!enabled.has(found.id)) {
          let processed: string[] | undefined;
          try { processed = await arrivals.baseline(found); }
          catch { throw new Refusal("folder_unavailable", "A workflow trigger folder does not exist or could not be read.", 400); }
          if (!processed) throw new Refusal("duplicate_trigger_folder", "Two or more triggers in this workflow point to the same folder.", 400);
          assertOpen();
          const at = now();
          const state = { enabled: true, processed,
            ...(scheduleTriggers(found).length ? { schedule: { enabledAt: at, lastHandledAt: at } } : {}) };
          saveState(found.id, state);
          restoreTriggers(found, state);
        }
        return { id: found.id, enabled: true };
      });
      case "disable": return serial(async () => {
        const found = definition(input.id);
        arrivals.disable(found.id);
        schedule.forget(found.id);
        return { id: found.id, enabled: false };
      });
      case "start": return { run: runner.start(definition(input.id), input.input ?? {}) };
      case "runs": return { runs: runner.list(input.id).map(summary) };
      case "run-show": {
        const found = runner.get(input.run);
        if (!found) throw new WorkflowRunError("run_not_found", "The workflow run was not found.", 404);
        return { run: found };
      }
      case "approve":
      case "reject": return { run: runner.decideApproval(input.run, input.step, action) };
      case "cancel": return { run: await runner.cancel(input.run) };
      case "retry": return { run: runner.retry(input.run) };
    }
  }

  return {
    async execute(value: unknown): Promise<Reply> {
      const raw = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
      const action = WORKFLOW_ACTIONS.find(action => action === raw.action);
      const receipt = (outcome: OperationReceipt["outcome"]): OperationReceipt =>
        ({ requestId: randomUUID(), operation: `workflows.${action ?? "unknown"}`, version: 1, scope: "host", outcome });
      try {
        if (!action) throw new Refusal("invalid_action", `Use one of: ${WORKFLOW_ACTIONS.join(", ")}.`, 400);
        const { action: _, ...rest } = raw;
        const parsed = actionInputs[action].safeParse(rest);
        if (!parsed.success) throw new Refusal("invalid_input", parsed.error.issues.map(issue => `${issue.path.join(".") || "$"}: ${issue.message}`).join(" "), 400);
        runner.flushPendingRuns();
        return { status: 200, body: { ...await run(action, parsed.data), receipt: receipt("success") } };
      } catch (error) {
        if (error instanceof Refusal || error instanceof WorkflowRunError) {
          return { status: error.status, body: { error: error.message, code: error.code,
            ...(error instanceof Refusal && error.issues ? { issues: error.issues } : {}), receipt: receipt(error.status >= 500 ? "failure" : "refused") } };
        }
        (options.warn ?? console.warn)(`Workflow operation ${action} failed: ${(error as Error).message}`);
        return { status: 500, body: { error: "The workflow operation could not be completed. Check the Host data folder.", code: "storage_failed", receipt: receipt("failure") } };
      }
    },
    pollFolderArrivals: () => arrivals.poll(),
    pollSchedule: () => schedule.poll(),
    close() {
      if (!closed) {
        closed = true;
        arrivals.close();
        schedule.close();
      }
      return runner.close();
    },
  };
}
export type WorkflowService = ReturnType<typeof createWorkflowService>;

import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import type { OperationReceipt } from "@litzio/plugin-sdk";
import type { WorkflowApprovalStep, WorkflowDefinition, WorkflowFailure, WorkflowPluginStep, WorkflowRun, WorkflowStepRecord } from "../../shared/workflows.ts";
import { approvalTextSchema, stepRefusal, substitute, type WorkflowOperationDeclaration, type WorkflowOperationLookup } from "./definition.ts";
import type { WorkflowStore } from "./store.ts";
import type { FileAccess } from "../file-access.ts";
import { runAssistantStep, type WorkflowAssistant } from "./assistant-step.ts";

/** How often a running step asks its declared `status` operation whether the job ended. */
export const WORKFLOW_STATUS_POLL_MS = 2000;

/** The Host's public plugin operation path: the same input/output checks and receipts as `operation invoke`. */
export type WorkflowPlugins = {
  declaration: WorkflowOperationLookup;
  invoke(operation: string, input: unknown): Promise<unknown>;
};

type Reply = { result: unknown; receipt?: OperationReceipt } | { error: WorkflowFailure; receipt?: OperationReceipt };
type Stop = "cancel" | "close";
type Active = { run: string; controller: AbortController; done: Promise<void> };
const JOB_ENDS = new Set(["failed", "cancelled", "not_found"]);
const ENDED = new Set(["succeeded", "failed", "cancelled", "interrupted"]);
const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

export class WorkflowRunError extends Error {
  constructor(readonly code: string, message: string, readonly status: number) { super(message); }
}

/**
 * Runs workflow steps in order. Within one workflow only one run executes at a time;
 * the others wait in arrival order. Runs live only while the Host does.
 */
export class WorkflowRunner {
  private readonly runs = new Map<string, WorkflowRun>();
  private readonly lanes = new Map<string, { active?: Active; queue: string[] }>();
  private readonly unsavedRuns = new Set<string>();
  private closing?: Promise<void>;

  constructor(private readonly store: WorkflowStore, private readonly plugins: WorkflowPlugins,
    private readonly options: { pollMs?: number; now?: () => number; warn?: (message: string) => void;
      access?: FileAccess; assistant?: () => WorkflowAssistant } = {}) {}

  private now() { return new Date(this.options.now?.() ?? Date.now()).toISOString(); }

  /** Restore queued runs to their lanes and leave pending approvals outside those lanes. */
  recover(runs: WorkflowRun[]) {
    for (const run of runs) {
      this.runs.set(run.id, run);
      if (run.state === "running") this.interrupt(run);
    }
    for (const run of [...this.runs.values()].filter(run => run.state === "queued").sort((a, b) => a.queuedAt.localeCompare(b.queuedAt))) this.enqueue(run);
  }

  get(id: string) { return this.runs.get(id); }
  list(workflow?: string) {
    return [...this.runs.values()].filter(run => workflow === undefined || run.workflow === workflow)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  startScheduled(definition: WorkflowDefinition, occurrenceAt: number) {
    for (const run of this.runs.values()) {
      if (run.workflow === definition.id && Date.parse(run.createdAt) <= occurrenceAt
        && (run.endedAt === undefined || Date.parse(run.endedAt) > occurrenceAt)) return;
    }
    this.start(definition, {}, "schedule");
  }

  start(definition: WorkflowDefinition, trigger: Record<string, unknown>, triggerKind: WorkflowRun["triggerKind"] = "manual"): WorkflowRun {
    this.assertOpen();
    const at = this.now();
    const run: WorkflowRun = { id: randomUUID(), workflow: definition.id, definition: structuredClone(definition), trigger: structuredClone(trigger), triggerKind,
      state: "queued", createdAt: at, queuedAt: at,
      steps: definition.steps.map(step => ({ id: step.id, ...(step.kind === "plugin" ? { operation: step.operation } : {}), state: "queued" })) };
    this.persist(run);
    this.runs.set(run.id, run);
    this.enqueue(run);
    return run;
  }

  /** Continues from the first step that did not succeed, keeping earlier results. */
  retry(id: string): WorkflowRun {
    this.assertOpen();
    const run = this.find(id);
    if (!["failed", "interrupted", "cancelled"].includes(run.state)) {
      throw new WorkflowRunError("run_not_retryable", `Only a failed, interrupted or cancelled run can be retried; this run is ${run.state}.`, 409);
    }
    const from = run.steps.findIndex(step => step.state !== "succeeded");
    if (from < 0) throw new WorkflowRunError("run_not_retryable", "Every step of this run already succeeded.", 409);
    const queued: WorkflowRun = { ...run, state: "queued", queuedAt: this.now(), endedAt: undefined,
      steps: run.steps.map((step, index) => index < from ? step : { id: step.id, operation: step.operation, state: "queued" }) };
    this.persist(queued);
    Object.assign(run, queued);
    this.enqueue(run);
    return run;
  }

  decideApproval(id: string, stepId: string, decision: "approve" | "reject"): WorkflowRun {
    this.assertOpen();
    const run = this.find(id);
    const waiting = run.state === "waiting" ? run.steps.find(step => step.id === stepId && step.state === "waiting") : undefined;
    if (!waiting) throw new WorkflowRunError("approval_not_waiting", "This workflow step is not waiting for approval.", 409);

    const at = this.now();
    const resolved: WorkflowStepRecord = decision === "approve" ? { ...waiting, state: "succeeded", endedAt: at }
      : { ...waiting, state: "cancelled", endedAt: at, error: { code: "approval_rejected", message: "The approval was rejected." } };
    const steps = run.steps.map(step => step === waiting ? resolved : step);
    const state = decision === "reject" ? "cancelled" : steps.every(step => step.state === "succeeded") ? "succeeded" : "queued";
    const decided: WorkflowRun = { ...run, steps, state, ...(state === "queued" ? { queuedAt: at } : { endedAt: at }) };
    this.persist(decided);
    Object.assign(run, decided);
    if (run.state === "queued") this.enqueue(run);
    return run;
  }

  /** A queued run or pending approval ends at once; a running one stops after its current call. */
  async cancel(id: string): Promise<WorkflowRun> {
    this.assertOpen();
    const run = this.find(id);
    if (ENDED.has(run.state)) throw new WorkflowRunError("run_ended", `This run already ended (${run.state}).`, 409);
    const lane = this.lanes.get(run.workflow);
    const active = lane?.active;
    if (run.state !== "running" || active?.run !== id) {
      const at = this.now();
      const cancelled: WorkflowRun = { ...run, state: "cancelled", endedAt: at,
        steps: run.steps.map(step => step.state === "waiting" || step.state === "running"
          ? { ...step, state: "cancelled", endedAt: at } : step) };
      this.persist(cancelled);
      if (lane) lane.queue = lane.queue.filter(queued => queued !== id);
      Object.assign(run, cancelled);
      return run;
    }
    if (!active.controller.signal.aborted) active.controller.abort("cancel" satisfies Stop);
    await active.done;
    if (this.unsavedRuns.has(id)) throw new Error("The workflow run ended but its record could not be saved.");
    return run;
  }

  /** Retry the latest in-memory record once at the start of a public request. */
  flushPendingRuns() {
    for (const id of this.unsavedRuns) this.save(this.runs.get(id)!);
  }

  /** Stops every running step as `interrupted`. Plugin calls already sent finish first. */
  close(): Promise<void> {
    return this.closing ??= (async () => {
      const running = [...this.lanes.values()].flatMap(lane => lane.active ? [lane.active] : []);
      for (const active of running) if (!active.controller.signal.aborted) active.controller.abort("close" satisfies Stop);
      await Promise.all(running.map(active => active.done));
      this.flushPendingRuns();
    })();
  }

  private assertOpen() {
    if (this.closing) throw new WorkflowRunError("host_closing", "The Host is closing.", 503);
  }

  private find(id: string) {
    const run = this.runs.get(id);
    if (!run) throw new WorkflowRunError("run_not_found", "The workflow run was not found.", 404);
    return run;
  }

  private persist(run: WorkflowRun) {
    this.store.saveRun(run);
    this.unsavedRuns.delete(run.id);
  }

  /** Autonomous transitions reflect what happened even if a record write fails. */
  private save(run: WorkflowRun) {
    try { this.persist(run); }
    catch (error) {
      this.unsavedRuns.add(run.id);
      (this.options.warn ?? console.warn)(`Workflow run ${run.id} could not be saved: ${(error as Error).message}`);
    }
  }

  private interrupt(run: WorkflowRun) {
    const at = this.now();
    for (const step of run.steps) if (step.state === "running") {
      Object.assign(step, { state: "interrupted", endedAt: at });
      if (step.assistant) delete step.assistant.waitingFor;
    }
    const state = run.steps.every(step => step.state === "succeeded") ? "succeeded" : "interrupted";
    Object.assign(run, { state, endedAt: at });
    this.save(run);
  }

  private enqueue(run: WorkflowRun) {
    const lane = this.lanes.get(run.workflow) ?? { queue: [] };
    this.lanes.set(run.workflow, lane);
    lane.queue.push(run.id);
    this.pump(run.workflow);
  }

  private pump(workflow: string) {
    const lane = this.lanes.get(workflow);
    if (!lane || lane.active || this.closing) return;
    const next = lane.queue.shift();
    const run = next === undefined ? undefined : this.runs.get(next);
    if (!run) { if (!lane.queue.length) this.lanes.delete(workflow); return; }
    const controller = new AbortController();
    const active: Active = { run: run.id, controller, done: Promise.resolve() };
    lane.active = active;
    active.done = this.execute(run, controller.signal)
      .catch(error => {
        (this.options.warn ?? console.warn)(`Workflow run ${run.id} stopped unexpectedly: ${(error as Error).message}`);
        if (run.state === "running") this.interrupt(run);
      })
      .finally(() => { lane.active = undefined; this.pump(workflow); });
  }

  private async execute(run: WorkflowRun, signal: AbortSignal) {
    this.persist({ ...run, state: "running" });
    run.state = "running";
    for (let index = run.steps.findIndex(step => step.state !== "succeeded"); index >= 0 && index < run.steps.length; index++) {
      if (signal.aborted) break;
      const definition = run.definition.steps[index]!;
      const values = { trigger: run.trigger, steps: Object.fromEntries(run.steps.slice(0, index).map(earlier => [earlier.id, earlier.result])) };
      if (definition.kind === "approval") return this.waitForApproval(run, index, definition, values);
      if (definition.kind === "assistant") {
        const startedAt = this.now();
        const step: WorkflowStepRecord = { id: definition.id, state: "running", startedAt };
        run.steps[index] = step;
        this.save(run);
        const end = await runAssistantStep(definition, run, values, {
          assistant: this.options.assistant, access: this.options.access ?? null, signal, startedAt,
          pollMs: this.options.pollMs ?? WORKFLOW_STATUS_POLL_MS, closing: () => !!this.closing,
          update: progress => { step.assistant = progress; this.save(run); },
        });
        if (step.assistant) delete step.assistant.waitingFor;
        Object.assign(step, end, { endedAt: this.now() });
        this.save(run);
      } else await this.step(run, index, definition, values, signal);
      if (run.steps[index]!.state !== "succeeded") break;
    }
    const failed = run.steps.find(step => step.state !== "succeeded");
    const stop = signal.reason as Stop | undefined;
    const state = !failed ? "succeeded" : failed.state === "failed" ? "failed"
      : stop === "cancel" && failed.state !== "interrupted" ? "cancelled" : "interrupted";
    Object.assign(run, { state, endedAt: this.now() });
    this.save(run);
  }

  private waitForApproval(run: WorkflowRun, index: number, definition: WorkflowApprovalStep, values: Parameters<typeof substitute>[1]) {
    const at = this.now();
    const { title, message } = definition;
    const resolved = substitute({ title, ...(message === undefined ? {} : { message }) }, values);
    const text = "value" in resolved ? approvalTextSchema.safeParse(resolved.value) : undefined;
    const steps = [...run.steps];
    let next: WorkflowRun;
    if (text?.success) {
      steps[index] = { id: definition.id, state: "waiting", startedAt: at, ...text.data };
      next = { ...run, state: "waiting", steps };
    } else {
      const error = "error" in resolved ? resolved.error
        : { code: "invalid_value", message: "The approval needs a non-empty single-line title and an optional text message." };
      steps[index] = { id: definition.id, state: "failed", startedAt: at, endedAt: at, error };
      next = { ...run, state: "failed", endedAt: at, steps };
    }
    Object.assign(run, next);
    this.save(run);
  }

  private async call(operation: string, input: unknown): Promise<Reply> {
    try {
      const reply = record(await this.plugins.invoke(operation, input)) ?? {};
      const receipt = reply.receipt as OperationReceipt | undefined;
      if (typeof reply.error === "string") {
        const code = typeof reply.code === "string" ? reply.code : typeof reply.errorKind === "string" ? reply.errorKind : "operation_failed";
        return { error: { code, message: typeof reply.message === "string" ? reply.message : reply.error }, receipt };
      }
      return { result: reply.result, receipt };
    } catch (error) {
      return { error: { code: "operation_unavailable", message: error instanceof Error ? error.message : "The plugin operation is unavailable." } };
    }
  }

  private async step(run: WorkflowRun, index: number, definition: WorkflowPluginStep, values: Parameters<typeof substitute>[1], signal: AbortSignal) {
    const step: WorkflowStepRecord = { id: definition.id, operation: definition.operation, state: "running", startedAt: this.now() };
    run.steps[index] = step;
    const end = (state: WorkflowStepRecord["state"], error?: WorkflowFailure) => {
      Object.assign(step, { state, endedAt: this.now() }, error ? { error } : {});
      this.save(run);
    };
    // A call that fails because the Host is closing interrupts the step; it did not fail on its own.
    const failOrStop = (error: WorkflowFailure) => signal.reason === "close" ? end("interrupted") : end("failed", error);
    const resolved = substitute(definition.input ?? {}, values);
    if ("error" in resolved) return end("failed", resolved.error);
    step.input = resolved.value;
    this.save(run);
    const { declaration, refusal } = await stepRefusal(definition.operation, async operation =>
      signal.aborted ? undefined : this.plugins.declaration(operation).catch(() => undefined));
    if (signal.aborted) return end(signal.reason === "cancel" ? "cancelled" : "interrupted");
    if (refusal) return failOrStop(refusal);
    const started = await this.call(definition.operation, step.input);
    step.receipt = started.receipt;
    if ("error" in started) return failOrStop(started.error);
    if (!declaration!.status) {
      step.result = started.result;
      return end("succeeded");
    }
    step.job = started.result;
    this.save(run);
    await this.watch(run, step, declaration!, signal, end, failOrStop);
  }

  private async watch(run: WorkflowRun, step: WorkflowStepRecord, declaration: WorkflowOperationDeclaration, signal: AbortSignal,
    end: (state: WorkflowStepRecord["state"], error?: WorkflowFailure) => void, failOrStop: (error: WorkflowFailure) => void) {
    const pair = (value: NonNullable<WorkflowOperationDeclaration["status"]>) => ({ operation: `${declaration.pluginId}.${value.operation}`,
      input: Object.fromEntries(Object.entries(value.input).map(([name, from]) => [name, record(step.job)?.[from]])) });
    const status = pair(declaration.status!);
    for (;;) {
      try { await wait(this.options.pollMs ?? WORKFLOW_STATUS_POLL_MS, undefined, { signal }); }
      catch {
        if (signal.reason !== "cancel") return end("interrupted");
        if (declaration.cancel) {
          const cancel = pair(declaration.cancel);
          const reply = await this.call(cancel.operation, cancel.input);
          step.cancelReceipt = reply.receipt;
          if ("error" in reply) return end("cancelled", reply.error);
        }
        return end("cancelled");
      }
      const reply = await this.call(status.operation, status.input);
      if ("error" in reply) return failOrStop({ code: "status_failed", message: `The status operation failed: ${reply.error.message}` });
      const job = record(reply.result);
      const state = job?.state;
      if (state === "succeeded") {
        step.result = job!.result;
        return end("succeeded");
      }
      if (typeof state === "string" && JOB_ENDS.has(state)) {
        const message = typeof job!.message === "string" && job!.message ? job!.message : `The plugin job ended as ${state}.`;
        return end("failed", { code: `job_${state}`, message });
      }
    }
  }
}

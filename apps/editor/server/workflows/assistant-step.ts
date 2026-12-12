import { statSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import type { WorkflowAssistantStep, WorkflowFailure, WorkflowRun, WorkflowStepRecord } from "../../shared/workflows.ts";
import type { createAssistantHost } from "../assistant-host.ts";
import { isUncertainQuestion } from "../assistant-conversation-display.ts";
import { accessPath, type FileAccess } from "../file-access.ts";
import { absoluteHostPath, assistantTextSchema, substitute } from "./definition.ts";

export type WorkflowAssistant = Pick<ReturnType<typeof createAssistantHost>,
  "submitWorkflow" | "workflowConversation" | "interruptWorkflowConversation">;

type End = { state: "succeeded"; result: { output: string } } | {
  state: "failed" | "cancelled" | "interrupted"; error?: WorkflowFailure;
};

export async function runAssistantStep(definition: WorkflowAssistantStep, run: WorkflowRun,
  values: Parameters<typeof substitute>[1], options: {
    assistant?: () => WorkflowAssistant; access: FileAccess; signal: AbortSignal; startedAt: string;
    pollMs: number; closing(): boolean; update(progress: NonNullable<WorkflowStepRecord["assistant"]>): void;
  }): Promise<End> {
  const fail = (code: string, message: string): End => ({ state: "failed", error: { code, message } });
  const { prompt, output, references } = definition;
  const resolved = substitute({ prompt, output, references }, values);
  if ("error" in resolved) return { state: "failed", error: resolved.error };
  const input = assistantTextSchema.safeParse(resolved.value);
  if (!input.success || !absoluteHostPath(input.data.output)) {
    return fail("invalid_value", "The assistant step needs a text prompt, an absolute Host output path and optional text references.");
  }
  const closing = () => options.signal.reason === "close" || options.closing();
  let conversationId: string | undefined;
  try {
    const output = options.access?.resolve(input.data.output, true, true) ?? accessPath(input.data.output, null);
    const assistant = options.assistant?.();
    if (!assistant) return fail("assistant_unavailable", "The assistant is unavailable on this Host.");
    const { permission, folders, provider, model, effort } = definition;
    const reply = await assistant.submitWorkflow({ ...input.data, output, permission, folders, provider, model, effort },
      { workflowId: run.workflow, workflowName: run.definition.name, runId: run.id, stepId: definition.id }, randomUUID());
    conversationId = reply.submission.conversationId;
    if (conversationId === undefined) {
      if (closing()) return { state: "interrupted" };
      if (options.signal.aborted) return { state: "cancelled" };
      return fail("assistant_submission_failed", reply.submission.error ?? "The assistant submission was not accepted.");
    }
    const id = conversationId;
    options.update({ conversationId: id });
    let waitingFor: NonNullable<WorkflowStepRecord["assistant"]>["waitingFor"];
    let interrupted = false;
    let interruptError: WorkflowFailure | undefined;
    const turnsAtFirstUncertainty = new Map<string | number, number>();
    while (!closing()) {
      const conversation = assistant.workflowConversation(id);
      const busy = conversation.turns.some(turn => turn.status === "inProgress");
      let sending = false;
      let needsFollowUp = false;
      for (const turn of conversation.turns) for (const item of turn.items) {
        const question = item.question;
        if (question?.status === "sending") sending = true;
        if (question?.delivery !== "async" || !question.answers || !isUncertainQuestion(item)) continue;
        // A follow-up started before the next 2s poll can be missed, conservatively failing the step.
        if (!turnsAtFirstUncertainty.has(question.requestId)) {
          turnsAtFirstUncertainty.set(question.requestId, conversation.turns.length);
        }
        if (turnsAtFirstUncertainty.get(question.requestId) === conversation.turns.length) needsFollowUp = true;
      }
      const pending = conversation.userInput;
      if (options.signal.aborted) {
        // An async answer can still be admitting its next turn. Stop that turn through the same conversation.
        if (!sending && !interrupted) {
          interrupted = true;
          try { await assistant.interruptWorkflowConversation(id); }
          catch (error) { interruptError = { code: "assistant_interrupt_failed", message: (error as Error).message }; }
          continue;
        }
        if (!busy && !sending) return { state: "cancelled", ...(interruptError ? { error: interruptError } : {}) };
      } else {
        const next = pending ? "approval" in pending && pending.approval ? "permission" : "question" : undefined;
        if (next !== waitingFor) {
          waitingFor = next;
          options.update({ conversationId: id, ...(waitingFor ? { waitingFor } : {}) });
        }
        if (!busy && !sending && !pending) {
          const turn = conversation.turns.at(-1);
          if (!turn) return fail("assistant_submission_failed", reply.submission.error ?? "The assistant did not start a turn.");
          if (needsFollowUp) {
            return fail("assistant_answer_unknown", "The assistant may not have received the answer. No follow-up turn was observed.");
          }
          if (turn.status !== "completed") {
            return fail("assistant_turn_failed", `The assistant turn ended as ${turn.status}.${turn.error ? ` ${turn.error}` : ""}`);
          }
          options.access?.resolve(output, true, true);
          const file = statSync(output, { throwIfNoEntry: false });
          return file?.isFile() && file.mtimeMs > Date.parse(options.startedAt) ? { state: "succeeded", result: { output } }
            : fail("assistant_output_missing", "The assistant did not write the configured output file during this step.");
        }
      }
      await wait(options.pollMs, undefined, options.signal.aborted ? {} : { signal: options.signal })
        .catch(error => { if (!options.signal.aborted) throw error; });
    }
    return { state: "interrupted" };
  } catch (error) {
    if (closing()) return { state: "interrupted" };
    if (conversationId === undefined) return fail("assistant_submission_failed", (error as Error).message);
    return fail("assistant_step_failed", (error as Error).message);
  }
}

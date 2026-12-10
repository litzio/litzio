import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { decodeUtf8 } from "@litzio/file-commit";
import { z } from "zod";
import type { AssistantConversation, AssistantSubmissionResult } from "../shared/assistant.ts";
import type { WorkflowRun } from "../shared/workflow-spike.ts";
import { accessPath, type RootAccess } from "./file-access.ts";
import { hostPaths } from "./host-paths.ts";
import type { createHostServices } from "./host-services.ts";
import { readRequestBody } from "./request-body.ts";

const flowSchema = z.object({
  manual: z.literal(true),
  folder: z.object({ directory: z.string().min(1), extension: z.string().regex(/^\.[a-z0-9]+$/) }),
  steps: z.tuple([
    z.object({
      kind: z.literal("plugin"), name: z.string(), start: z.string(), status: z.string(),
      input: z.record(z.string(), z.string()), startId: z.string(), statusId: z.string(),
      stateField: z.string(), active: z.array(z.string()), success: z.string(), outputField: z.string(),
    }),
    z.object({ kind: z.literal("approval"), name: z.string() }),
    z.object({ kind: z.literal("assistant"), name: z.string(), prompt: z.string() }),
  ]),
});

function field(result: unknown, key: string): unknown {
  return key.split(".").reduce<unknown>((value, part) =>
    value && typeof value === "object" && Object.hasOwn(value, part)
      ? (value as Record<string, unknown>)[part] : undefined, result);
}

/** Opt-in, local-only experiment with one operator-supplied flow and one input folder. */
export function createWorkflowSpike(file: string, access: RootAccess, services: ReturnType<typeof createHostServices>) {
  const flow = flowSchema.parse(JSON.parse(decodeUtf8(readFileSync(file))));
  const [plugin, , assistant] = flow.steps;
  const folder = access.resolve(path.resolve(path.dirname(file), flow.folder.directory));
  const directory = path.join(path.dirname(hostPaths().settingsFile("workflow-spike")), "workflow-spike-runs");
  mkdirSync(directory, { recursive: true });
  const runs = new Map<string, WorkflowRun>();
  const tasks = new Set<Promise<void>>();
  const stop = new AbortController();
  const { signal } = stop;
  const pause = () => wait(1000, undefined, { signal });

  function save(run: WorkflowRun) {
    const file = path.join(directory, `${run.id}.json`);
    writeFileSync(file + ".next", JSON.stringify(run, null, 2), "utf8");
    renameSync(file + ".next", file);
    runs.set(run.id, run);
  }

  function update(id: string, index: number, change: Partial<WorkflowRun["steps"][number]>) {
    const run = runs.get(id)!;
    const steps = run.steps.map((step, i) => i === index ? { ...step, ...change } : step);
    save({ ...run, steps });
  }

  for (const name of readdirSync(directory)) {
    if (!/^[a-f0-9-]{36}\.json$/.test(name)) continue;
    const run: WorkflowRun = JSON.parse(decodeUtf8(readFileSync(path.join(directory, name))));
    if (name !== `${run.id}.json`) throw new Error("Workflow run file has the wrong ID.");
    runs.set(run.id, run);
    const active = run.steps.findIndex(step => step.status === "running");
    if (active !== -1) update(run.id, active, { status: "interrupted", endedAt: Date.now(), blocked: undefined });
  }

  async function operation(name: string, input: unknown) {
    const reply = await services.plugins.invoke("pluginsManage", { action: "invoke", operation: name, input });
    if ("error" in reply) throw new Error(reply.error);
    return reply as { result: unknown; receipt: { requestId: string } };
  }

  function folderFile(file: string, create = false) {
    const resolved = accessPath(file, access, create);
    if (path.relative(folder, path.dirname(resolved)) !== "") throw new Error("Choose a file in the workflow folder.");
    return resolved;
  }

  async function transcribe(run: WorkflowRun) {
    const input = Object.fromEntries(Object.entries(plugin.input).map(([key, value]) => [key, value === "{source}" ? run.source : value]));
    const reply = await operation(plugin.start, input);
    const jobId = field(reply.result, plugin.startId);
    if (typeof jobId !== "string" || !jobId) throw new Error("The start operation did not return a job ID.");
    update(run.id, 0, { jobId, operationReceipt: reply.receipt.requestId, statusReads: 0 });
    for (let statusReads = 1; statusReads <= 180; statusReads++) {
      await pause();
      const { result } = await operation(plugin.status, { [plugin.statusId]: jobId });
      const state = field(result, plugin.stateField);
      if (state === plugin.success) {
        const output = field(result, plugin.outputField);
        if (typeof output !== "string" || !path.isAbsolute(output)) throw new Error("The status operation did not return a document path.");
        const document = folderFile(output);
        if (!statSync(document).isFile()) throw new Error("The transcript is unavailable.");
        signal.throwIfAborted();
        const current = runs.get(run.id)!;
        const steps = [...current.steps];
        steps[0] = { ...steps[0]!, status: "succeeded", endedAt: Date.now(), path: document, statusReads };
        steps[1] = { ...steps[1]!, status: "waiting", startedAt: Date.now() };
        save({ ...current, steps });
        return;
      }
      if (typeof state !== "string" || !plugin.active.includes(state)) {
        const message = field(result, "message");
        throw new Error(`Plugin job ${String(state)}: ${typeof message === "string" ? message : "unexpected state"}`);
      }
    }
    throw new Error("Plugin job exceeded the observation window.");
  }

  async function summarize(run: WorkflowRun) {
    const transcript = folderFile(run.steps[0]!.path!);
    const output = folderFile(path.join(folder, `summary-${run.id}.md`), true);
    if (existsSync(output)) throw new Error("The report path is already occupied.");
    const message = assistant.prompt.replaceAll(/\{(transcript|output)\}/g, (_, key) => key === "transcript" ? transcript : output);
    const host = services.assistant;
    const admission: AssistantSubmissionResult = await host.invoke("assistantConversation", {
      action: "send", submissionId: run.id, provider: "codex", model: "gpt-6.1-terra", reasoningEffort: "high",
      permissionMode: "opened-folders", folders: [folder], message, references: [transcript],
    });
    const sent = admission.conversation;
    const turn = sent?.turns.at(-1);
    if (!sent || !turn || admission.submission.status !== "accepted") {
      throw new Error(admission.submission.error ?? "The assistant did not admit the turn.");
    }
    let turnId = turn.id;
    update(run.id, 2, { conversationId: sent.id, turnId });
    for (;;) {
      await pause();
      const current: AssistantConversation = await host.invoke("assistantConversations", { id: sent.id });
      const observed = current.turns.find(item => item.id === turnId);
      if (!observed) throw new Error("The assistant turn is unavailable.");
      const questions = observed.items.flatMap(item => item.question ? [item.question] : []);
      const question = questions.find(item => item.requestId === current.userInput?.requestId ||
        item.status === "sending" || item.status === "unknown");
      const blocked = question ? question.approval ? "permission" : "question" : undefined;
      if (blocked !== runs.get(run.id)!.steps[2]!.blocked) update(run.id, 2, { blocked });
      if (question) continue;
      const continuation = current.turns.find(item => item.id !== turnId && item.items.some(({ questionAnswer }) =>
        questionAnswer?.turnId === turnId && questions.some(q => q.delivery === "async" && q.requestId === questionAnswer.requestId)));
      if (continuation) {
        turnId = continuation.id;
        update(run.id, 2, { turnId });
        continue;
      }
      if (observed.status === "completed") {
        if (!statSync(folderFile(output)).isFile()) throw new Error("The assistant did not create the expected report.");
        update(run.id, 2, { status: "succeeded", endedAt: Date.now(), path: output, blocked: undefined });
        return;
      }
      if (observed.status !== "inProgress") throw new Error(observed.error ?? `Assistant turn ${observed.status}.`);
    }
  }

  function launch(run: WorkflowRun, step: 0 | 2) {
    const task = (step === 0 ? transcribe(run) : summarize(run)).catch(error => {
      update(run.id, step, {
        status: signal.aborted ? "interrupted" : "failed", endedAt: Date.now(), blocked: undefined,
        error: signal.aborted ? undefined : (error as Error).message,
      });
    }).catch(error => console.error("Could not persist workflow state:", (error as Error).message));
    tasks.add(task);
    void task.then(() => tasks.delete(task));
  }

  function start(source: string, trigger: WorkflowRun["trigger"]) {
    signal.throwIfAborted();
    const file = folderFile(path.resolve(folder, source));
    if (path.extname(file).toLowerCase() !== flow.folder.extension || !statSync(file).isFile()) throw new Error("The workflow input file does not match the extension.");
    const now = Date.now();
    const run: WorkflowRun = {
      id: randomUUID(), source: file, trigger, startedAt: now,
      steps: flow.steps.map(({ name }) => ({ name, status: "pending" })),
    };
    run.steps[0] = { ...run.steps[0]!, status: "running", startedAt: now };
    save(run);
    launch(run, 0);
    return run;
  }

  function candidates() {
    return new Set(readdirSync(access.resolve(folder), { withFileTypes: true })
      .filter(entry => entry.isFile() && path.extname(entry.name).toLowerCase() === flow.folder.extension).map(entry => entry.name));
  }
  let known = candidates();
  const scan = setInterval(() => {
    try {
      const next = candidates();
      for (const name of next) if (!known.has(name)) {
        try { start(name, "folder"); }
        catch (error) { console.error("Workflow folder trigger refused:", (error as Error).message); }
      }
      known = next;
    } catch (error) { console.error("Workflow folder scan failed:", (error as Error).message); }
  }, 1000);
  scan.unref();

  return {
    async respond(req: IncomingMessage, res: ServerResponse) {
      let result: unknown;
      try {
        if (req.method === "GET") result = [...runs.values()].sort((a, b) => b.startedAt - a.startedAt);
        else if (req.method === "POST") {
          signal.throwIfAborted();
          const input = JSON.parse(decodeUtf8(await readRequestBody(req, 8192)));
          signal.throwIfAborted();
          if (input?.action === "start" && typeof input.source === "string") {
            result = start(input.source, "manual");
            res.statusCode = 202;
          } else if (["approve", "reject"].includes(input?.action) && typeof input.id === "string") {
            const run = runs.get(input.id);
            if (!run || run.steps[1]?.status !== "waiting") {
              res.statusCode = 409;
              result = { error: "This run is no longer waiting for approval." };
            } else {
              const approved = input.action === "approve";
              const now = Date.now();
              const steps = [...run.steps];
              steps[1] = { ...steps[1]!, status: approved ? "succeeded" : "rejected", endedAt: now };
              if (approved) steps[2] = { ...steps[2]!, status: "running", startedAt: now };
              const next = { ...run, steps };
              save(next);
              if (approved) launch(next, 2);
              result = next;
            }
          } else throw new Error("Use start, approve or reject.");
        } else {
          res.statusCode = 405;
          result = { error: "Use GET or POST." };
        }
      } catch (error) {
        res.statusCode = 400;
        result = { error: (error as Error).message };
      }
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(result));
    },
    async close() {
      stop.abort();
      clearInterval(scan);
      await Promise.all(tasks);
    },
  };
}

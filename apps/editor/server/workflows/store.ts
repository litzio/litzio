import fs from "node:fs";
import path from "node:path";
import { commitFile, createFile, decodeUtf8, preflightFileCommit, prepareFileCreation, textRevision } from "@litzio/file-commit";
import { z } from "zod";
import type { WorkflowDefinition, WorkflowRun } from "../../shared/workflows.ts";
import { approvalTextSchema, definitionSchema } from "./definition.ts";

const DEFINITION_FILE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.json$/;
const RUN_FILE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.json$/;
const state = z.enum(["queued", "running", "waiting", "succeeded", "failed", "cancelled", "interrupted"]);
const runSchema = z.looseObject({
  id: z.string(), workflow: z.string(), definition: definitionSchema, trigger: z.record(z.string(), z.unknown()),
  triggerKind: z.enum(["manual", "folder", "schedule"]).optional(),
  state, createdAt: z.string(), queuedAt: z.string(), endedAt: z.string().optional(),
  steps: z.array(z.looseObject({
    id: z.string(), operation: z.string().optional(), state, startedAt: z.string().optional(),
    title: approvalTextSchema.shape.title.optional(), message: approvalTextSchema.shape.message,
    assistant: z.strictObject({ conversationId: z.string().min(1), waitingFor: z.enum(["question", "permission"]).optional() }).optional(),
  })),
}).refine(run => {
  if (run.steps.length !== run.definition.steps.length) return false;
  const waiting = run.steps.filter(step => step.state === "waiting");
  return waiting.length === (run.state === "waiting" ? 1 : 0) && run.steps.every((step, index) => {
    const definition = run.definition.steps[index]!;
    if (definition.kind === "plugin") return step.operation !== undefined && step.state !== "waiting";
    if (definition.kind === "assistant") return step.state !== "waiting";
    return step.state !== "waiting" || (step.id === definition.id && step.title !== undefined && step.startedAt !== undefined);
  });
});
const timestamp = z.int().min(-8.64e15).max(8.64e15);
const scheduleStateSchema = z.strictObject({ enabledAt: timestamp, lastHandledAt: timestamp })
  .refine(state => state.enabledAt <= state.lastHandledAt);
const triggerStateSchema = z.strictObject({ definitionRevision: z.string().regex(/^[0-9a-f]{64}$/),
  enabled: z.boolean(), processed: z.array(z.string().refine(file => path.isAbsolute(file))), schedule: scheduleStateSchema.optional() });
export type WorkflowScheduleState = z.infer<typeof scheduleStateSchema>;
export type WorkflowTriggerState = Omit<z.infer<typeof triggerStateSchema>, "definitionRevision">;

/**
 * Replace a Host-owned record. Windows can refuse this for a few milliseconds while another
 * process, such as a scanner, holds the previous file; a lasting refusal still fails.
 */
function replaceRecord(temporary: string, target: string) {
  for (let wait = 1; ; wait *= 2) {
    try { return fs.renameSync(temporary, target); }
    catch (error) {
      if (process.platform !== "win32" || (error as NodeJS.ErrnoException).code !== "EPERM" || wait > 64) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
    }
  }
}

const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

/**
 * Host-owned workflow files: `definitions/<id>.json` (one readable file per workflow) and
 * `runs/<run id>.json`. The runner owns its records and replaces them atomically.
 * Definitions use the revision the Host last read or wrote.
 */
export class WorkflowStore {
  private readonly revisions = new Map<string, string>();
  readonly definitions: string;
  readonly runs: string;
  private readonly states: string;
  constructor(directory: string, private readonly warn: (message: string) => void = console.warn) {
    this.definitions = path.join(directory, "definitions");
    this.runs = path.join(directory, "runs");
    this.states = path.join(directory, "states");
  }

  private read<T>(directory: string, pattern: RegExp, check: (value: T, name: string) => boolean): T[] {
    let names: string[];
    try { names = fs.readdirSync(directory); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
    return names.filter(name => pattern.test(name)).flatMap(name => {
      const file = path.join(directory, name);
      try {
        const text = decodeUtf8(fs.readFileSync(file));
        const value = JSON.parse(text) as T;
        if (!check(value, name)) throw new Error("unexpected content");
        if (directory !== this.runs) this.revisions.set(file, textRevision(text));
        return [value];
      } catch (error) {
        // Keep the file for the user to inspect; it is not loaded.
        this.warn(`Workflow file ${name} could not be read and was skipped: ${(error as Error).message}`);
        return [];
      }
    });
  }

  readDefinitions(): WorkflowDefinition[] {
    return this.read<WorkflowDefinition>(this.definitions, DEFINITION_FILE, (value, name) => `${value?.id}.json` === name && definitionSchema.safeParse(value).success);
  }

  readRuns(): WorkflowRun[] {
    return this.read<WorkflowRun>(this.runs, RUN_FILE, (value, name) => `${value?.id}.json` === name && runSchema.safeParse(value).success);
  }

  private write(file: string, text: string) {
    const revision = this.revisions.get(file);
    if (revision === undefined) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      createFile(file, text);
    } else commitFile(file, text, revision);
    this.revisions.set(file, textRevision(text));
  }

  private definitionFile(id: string) { return path.join(this.definitions, `${id}.json`); }
  private stateFile(id: string, removing = false) { return path.join(this.states, removing ? `.${id}.removing.json` : `${id}.json`); }

  readTriggerState(id: string): WorkflowTriggerState | undefined {
    for (const file of [this.stateFile(id), this.stateFile(id, true)]) {
      try {
        const text = decodeUtf8(fs.readFileSync(file));
        const { definitionRevision, ...state } = triggerStateSchema.parse(JSON.parse(text));
        this.revisions.set(file, textRevision(text));
        if (definitionRevision === this.revisions.get(this.definitionFile(id))) {
          return state;
        }
        return undefined;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
        this.warn(`Workflow state for ${id} could not be read and was skipped: ${(error as Error).message}`);
        return undefined;
      }
    }
  }

  private forgetFile(file: string) {
    fs.rmSync(file, { force: true });
    this.revisions.delete(file);
  }

  saveTriggerState(id: string, state: WorkflowTriggerState) {
    const pending = this.stateFile(id, true);
    const target = this.revisions.has(pending) ? pending : this.stateFile(id);
    this.write(target, json({ definitionRevision: this.revisions.get(this.definitionFile(id)), ...state }));
  }

  saveDefinition(definition: WorkflowDefinition) {
    const id = definition.id;
    const file = this.definitionFile(id);
    const text = json(definition);
    const oldRevision = this.revisions.get(file);
    const unchanged = oldRevision === textRevision(text);
    const previous = this.readTriggerState(id);
    // A changed definition invalidates the old state in the same file commit.
    // A same-content registration has only the state file to commit.
    if (unchanged) preflightFileCommit(file, text, oldRevision);
    if (unchanged || !previous) {
      for (const state of [this.stateFile(id), this.stateFile(id, true)]) {
        if (this.revisions.has(state)) this.forgetFile(state);
      }
    }
    if (!unchanged) this.write(file, text);
  }
  saveRun(run: WorkflowRun) {
    fs.mkdirSync(this.runs, { recursive: true });
    const { target, temporary } = prepareFileCreation(path.join(this.runs, `${run.id}.json`));
    try {
      fs.writeFileSync(temporary, json(run), { flag: "wx", mode: 0o600, flush: true });
      replaceRecord(temporary, target);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  }

  removeDefinition(id: string) {
    const current = this.stateFile(id);
    const pending = this.stateFile(id, true);
    // If deletion fails or the Host stops before it, a surviving definition
    // still loads its state from the staged name.
    try {
      fs.renameSync(current, pending);
      const revision = this.revisions.get(current);
      this.revisions.delete(current);
      if (revision !== undefined) this.revisions.set(pending, revision);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    this.forgetFile(this.definitionFile(id));
    try { this.forgetFile(pending); }
    catch (error) { this.warn(`Removed workflow ${id} has a state file awaiting cleanup: ${(error as Error).message}`); }
  }
}

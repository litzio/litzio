import fs from "node:fs";
import path from "node:path";
import { commitFile, createFile, decodeUtf8, prepareFileCreation, textRevision } from "@litzio/file-commit";
import { z } from "zod";
import type { WorkflowDefinition, WorkflowRun } from "../../shared/workflows.ts";
import { approvalTextSchema, definitionSchema } from "./definition.ts";

const DEFINITION_FILE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.json$/;
const RUN_FILE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.json$/;
const state = z.enum(["queued", "running", "waiting", "succeeded", "failed", "cancelled", "interrupted"]);
const runSchema = z.looseObject({
  id: z.string(), workflow: z.string(), definition: definitionSchema, trigger: z.record(z.string(), z.unknown()),
  state, createdAt: z.string(), queuedAt: z.string(), endedAt: z.string().optional(),
  steps: z.array(z.looseObject({
    id: z.string(), operation: z.string().optional(), state, startedAt: z.string().optional(),
    title: approvalTextSchema.shape.title.optional(), message: approvalTextSchema.shape.message,
  })),
}).refine(run => {
  if (run.steps.length !== run.definition.steps.length) return false;
  const waiting = run.steps.filter(step => step.state === "waiting");
  return waiting.length === (run.state === "waiting" ? 1 : 0) && run.steps.every((step, index) => {
    const definition = run.definition.steps[index]!;
    if (definition.kind === "plugin") return step.operation !== undefined && step.state !== "waiting";
    return step.state !== "waiting" || (step.id === definition.id && step.title !== undefined && step.startedAt !== undefined);
  });
});

/**
 * Host-owned workflow files: `definitions/<id>.json` (one readable file per workflow) and
 * `runs/<run id>.json`. The runner owns its records and replaces them atomically.
 * Definitions use the revision the Host last read or wrote.
 */
export class WorkflowStore {
  private readonly revisions = new Map<string, string>();
  readonly definitions: string;
  readonly runs: string;
  constructor(directory: string, private readonly warn: (message: string) => void = console.warn) {
    this.definitions = path.join(directory, "definitions");
    this.runs = path.join(directory, "runs");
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
        if (directory === this.definitions) this.revisions.set(file, textRevision(text));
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

  private write(file: string, value: unknown) {
    const text = JSON.stringify(value, null, 2) + "\n";
    const revision = this.revisions.get(file);
    if (revision === undefined) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      createFile(file, text);
    } else commitFile(file, text, revision);
    this.revisions.set(file, textRevision(text));
  }

  saveDefinition(definition: WorkflowDefinition) { this.write(path.join(this.definitions, `${definition.id}.json`), definition); }
  saveRun(run: WorkflowRun) {
    fs.mkdirSync(this.runs, { recursive: true });
    const { target, temporary } = prepareFileCreation(path.join(this.runs, `${run.id}.json`));
    try {
      fs.writeFileSync(temporary, JSON.stringify(run, null, 2) + "\n", { flag: "wx", mode: 0o600, flush: true });
      fs.renameSync(temporary, target);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  }

  removeDefinition(id: string) {
    const file = path.join(this.definitions, `${id}.json`);
    fs.rmSync(file, { force: true });
    this.revisions.delete(file);
  }
}

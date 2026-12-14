import path from "node:path";
import { z } from "zod";
import { AI_PROVIDERS } from "../../shared/assistant.ts";
import { WORKFLOW_WEEKDAYS, type WorkflowDefinition, type WorkflowFailure, type WorkflowIssue } from "../../shared/workflows.ts";

/** The parts of a plugin operation declaration that workflow registration and execution read. */
export type WorkflowOperationDeclaration = {
  pluginId: string;
  id: string;
  scope: "host" | "folder";
  workflow: boolean;
  outputSchema: Record<string, unknown>;
  status?: { operation: string; input: Record<string, string> };
  cancel?: { operation: string; input: Record<string, string> };
};
export type WorkflowOperationLookup = (operation: string) => Promise<WorkflowOperationDeclaration | undefined>;

const SUPPORTED_KEYS = ["id", "name", "steps", "triggers"];
const id = z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, "Use lowercase letters and digits separated by single hyphens, starting with a letter");
const name = z.string().refine(value => value.trim().length > 0 && !/[\r\n]/u.test(value), "Expected a non-empty single-line name").transform(value => value.trim());
const plugin = z.strictObject({ id, kind: z.literal("plugin"), operation: z.string().min(1), input: z.record(z.string(), z.unknown()).optional() });
export const approvalTextSchema = z.strictObject({
  title: z.string().refine(value => value.trim().length > 0 && !/[\r\n\v\f\u0085\u2028\u2029]/u.test(value), "Expected a non-empty single-line title"),
  message: z.string().optional(),
});
const approval = z.strictObject({ id, kind: z.literal("approval"), ...approvalTextSchema.shape });
export const absoluteHostPath = (value: string) => path.isAbsolute(value) && !value.includes("\0")
  && (process.platform !== "win32" || path.parse(value).root.length > 1);
const nonempty = z.string().refine(value => !!value.trim(), "Expected non-empty text");
export const assistantTextSchema = z.strictObject({ prompt: nonempty, output: nonempty, references: z.array(nonempty).optional() });
const assistant = z.strictObject({ id, kind: z.literal("assistant"), ...assistantTextSchema.shape,
  permission: z.enum(["read-only", "opened-folders", "full-access"]),
  folders: z.array(z.string().refine(absoluteHostPath, "Expected an absolute Host folder path")).optional(),
  provider: z.enum(AI_PROVIDERS).optional(), model: nonempty.optional(), effort: nonempty.optional() });
const step = z.discriminatedUnion("kind", [plugin, approval, assistant]);
const folderTrigger = z.strictObject({
  kind: z.literal("folder"),
  folder: z.string().refine(absoluteHostPath, "Expected an absolute Host folder path"),
  extensions: z.array(z.string().regex(/^\.[^./\\\0]+$/u, "Expected a file extension beginning with a dot")).min(1),
});
const intervalTrigger = z.strictObject({ kind: z.literal("interval"), minutes: z.int().min(5).max(1440) });
const dailyTrigger = z.strictObject({
  kind: z.literal("daily"),
  time: z.string().refine(time => time.length === 5 && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time), "Expected a 24-hour time in HH:MM format"),
  days: z.array(z.enum(WORKFLOW_WEEKDAYS)).min(1)
    .refine(days => new Set(days).size === days.length, "Weekdays must be unique").optional(),
});
const trigger = z.discriminatedUnion("kind", [folderTrigger, intervalTrigger, dailyTrigger]);
export const definitionSchema = z.strictObject({ id, name, steps: z.array(step).min(1, "A workflow needs at least one step"), triggers: z.array(trigger).optional() });

const pathText = (parts: readonly PropertyKey[]) => parts.reduce<string>((text, part) =>
  typeof part === "number" ? `${text}[${part}]` : text ? `${text}.${String(part)}` : String(part), "") || "$";
const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

/** Later slices add these; refuse them by name rather than ignoring them. */
function unsupported(raw: Record<string, unknown>): WorkflowIssue[] {
  const issues = Object.keys(raw).filter(key => !SUPPORTED_KEYS.includes(key))
    .map(key => ({ path: key, message: `"${key}" is not supported yet.` }));
  if (Array.isArray(raw.triggers)) raw.triggers.forEach((value, index) => {
    const kind = record(value)?.kind;
    if (typeof kind === "string" && kind !== "folder" && kind !== "interval" && kind !== "daily") {
      issues.push({ path: `triggers[${index}].kind`, message: `Trigger kind "${kind}" is not supported yet. Use "folder", "interval" or "daily".` });
    }
  });
  if (Array.isArray(raw.steps)) raw.steps.forEach((value, index) => {
    const kind = record(value)?.kind;
    if (typeof kind === "string" && kind !== "plugin" && kind !== "approval" && kind !== "assistant") {
      issues.push({ path: `steps[${index}].kind`, message: `Step kind "${kind}" is not supported. Use "plugin", "approval" or "assistant".` });
    }
  });
  return issues;
}

type WorkflowReference = { text: string; source: "trigger"; name: string } | { text: string; source: "steps"; step: string; name: string };
const PLACEHOLDER = /\{\{([^{}]*)\}\}/g;
const NAME = "[^.{}\\s]+";
const TRIGGER = new RegExp(`^trigger\\.(${NAME})$`);
const STEP = new RegExp(`^steps\\.(${NAME})\\.(${NAME})$`);

function parseReference(text: string): WorkflowReference | undefined {
  const inner = text.slice(2, -2);
  const trigger = TRIGGER.exec(inner);
  if (trigger) return { text, source: "trigger", name: trigger[1]! };
  const step = STEP.exec(inner);
  return step ? { text, source: "steps", step: step[1]!, name: step[2]! } : undefined;
}

/** Every `{{…}}` in string values, with the JSON path of the value that holds it. */
function references(value: unknown, at: string, found: { path: string; text: string; reference?: WorkflowReference }[] = []) {
  if (typeof value === "string") for (const match of value.matchAll(PLACEHOLDER)) found.push({ path: at, text: match[0], reference: parseReference(match[0]) });
  else if (Array.isArray(value)) value.forEach((item, index) => references(item, `${at}[${index}]`, found));
  else if (record(value)) for (const [key, item] of Object.entries(value as object)) references(item, `${at}.${key}`, found);
  return found;
}

function stepReferences(step: WorkflowDefinition["steps"][number], at: string) {
  if (step.kind === "assistant") {
    return [...references(step.prompt, `${at}.prompt`), ...references(step.output, `${at}.output`),
      ...references(step.references, `${at}.references`)];
  }
  return step.kind === "approval"
    ? [...references(step.title, `${at}.title`), ...references(step.message, `${at}.message`)]
    : references(step.input ?? {}, `${at}.input`);
}

export function workflowTriggerInputs(definition: WorkflowDefinition): string[] {
  const names = new Set<string>();
  for (const [index, step] of definition.steps.entries()) {
    for (const { reference } of stepReferences(step, `steps[${index}]`)) {
      if (reference?.source === "trigger") names.add(reference.name);
    }
  }
  return [...names];
}

/** Checks the format before comparing the definition with the current plugin declarations. */
export async function checkDefinition(raw: unknown, lookup: WorkflowOperationLookup): Promise<{ definition: WorkflowDefinition } | { issues: WorkflowIssue[] }> {
  const object = record(raw);
  if (!object) return { issues: [{ path: "$", message: "Expected a JSON object." }] };
  const early = unsupported(object);
  if (early.length) return { issues: early };
  const parsed = definitionSchema.safeParse(object);
  if (!parsed.success) return { issues: parsed.error.issues.map(issue => ({ code: "invalid_field", path: pathText(issue.path), message: issue.message })) };
  const definition = parsed.data as WorkflowDefinition;
  const issues: WorkflowIssue[] = [];
  const names = new Map<string, string[] | undefined>();
  for (const [index, current] of definition.steps.entries()) {
    const at = `steps[${index}]`;
    if (names.has(current.id)) {
      issues.push({ code: "duplicate_step", path: `${at}.id`, message: `Step id "${current.id}" is used more than once.` });
    }
    for (const found of stepReferences(current, at)) {
      const reference = found.reference;
      if (!reference) { issues.push({ code: "invalid_reference", path: found.path, message: `${found.text} is not a value reference. Use {{trigger.<name>}} or {{steps.<step id>.<name>}}.` }); continue; }
      if (reference.source !== "steps") continue; // Manual input is checked when a run reaches this step.
      if (!names.has(reference.step)) { issues.push({ code: "not_earlier_step", path: found.path, message: `${found.text} refers to "${reference.step}", which is not an earlier step.` }); continue; }
      const declared = names.get(reference.step);
      if (declared && !declared.includes(reference.name)) {
        issues.push({ code: "unknown_result", path: found.path, message: `${found.text}: "${reference.name}" is not declared in the result schema of step "${reference.step}".` });
      }
    }
    if (current.kind !== "plugin") {
      if (!names.has(current.id)) names.set(current.id, current.kind === "assistant" ? ["output"] : []);
      continue;
    }
    const { declaration, status, refusals } = await checkStepOperation(current.operation, lookup);
    for (const { code, message } of refusals) issues.push({ code, path: `${at}.operation`, message });
    let available: string[] | undefined;
    if (declaration && (!declaration.status || status)) {
      const schema = status ? record(record(status.outputSchema.properties)?.result) : declaration.outputSchema;
      available = Object.keys(record(schema?.properties) ?? {});
    }
    // An unresolved step still counts as earlier; its value names are not checked twice.
    if (!names.has(current.id)) names.set(current.id, available);
  }
  return issues.length ? { issues } : { definition };
}

async function checkStepOperation(operation: string, lookup: WorkflowOperationLookup) {
  const declaration = await lookup(operation);
  if (!declaration) return { refusals: [{ code: "operation_unavailable", message: `"${operation}" is not a public operation of an installed, enabled plugin.` }] };
  if (!declaration.workflow) return { refusals: [{ code: "operation_not_offered", message: `"${operation}" is not offered to workflows (workflow: true).` }] };
  if (declaration.scope === "folder") return { refusals: [{ code: "operation_not_offered", message: `"${operation}" is folder-scoped; folder-scoped operations are not supported.` }] };

  const refusals: WorkflowFailure[] = [];
  let status: WorkflowOperationDeclaration | undefined;
  for (const kind of ["status", "cancel"] as const) {
    const pair = declaration[kind];
    if (!pair) continue;
    const target = await lookup(`${declaration.pluginId}.${pair.operation}`);
    if (kind === "status") status = target;
    if (!target) refusals.push({ code: "operation_unavailable", message: `The ${kind} operation of "${operation}" is unavailable.` });
    else if (target.scope === "folder") refusals.push({ code: "operation_not_offered", message: `The ${kind} operation of "${operation}" is folder-scoped.` });
  }
  return { declaration, status, refusals };
}

/** Registration collects all issues; execution stops at the first refusal. */
export async function stepRefusal(operation: string, lookup: WorkflowOperationLookup) {
  const { declaration, refusals } = await checkStepOperation(operation, lookup);
  return { declaration, refusal: refusals[0] };
}

type Values = { trigger: Record<string, unknown>; steps: Record<string, unknown> };
function valueOf(reference: WorkflowReference, values: Values): { value: unknown } | undefined {
  const holder = record(reference.source === "trigger" ? values.trigger : values.steps[reference.step]);
  return holder && Object.hasOwn(holder, reference.name) && holder[reference.name] !== undefined ? { value: holder[reference.name] } : undefined;
}

/**
 * Simple substitution. A string that is exactly one reference takes the value as is
 * (number, object …); a reference inside longer text takes its text form.
 */
export function substitute(input: unknown, values: Values): { value: unknown } | { error: WorkflowFailure } {
  let failure: WorkflowFailure | undefined;
  const visit = (value: unknown): unknown => {
    if (failure) return undefined;
    if (Array.isArray(value)) return value.map(visit);
    if (record(value)) return Object.fromEntries(Object.entries(value as object).map(([key, item]) => [key, visit(item)]));
    if (typeof value !== "string") return value;
    const whole = /^\{\{[^{}]*\}\}$/.test(value) ? parseReference(value) : undefined;
    if (whole) {
      const found = valueOf(whole, values);
      if (!found) failure = { code: "missing_value", message: `${value} has no value.` };
      return found ? structuredClone(found.value) : undefined;
    }
    return value.replace(PLACEHOLDER, text => {
      const reference = parseReference(text);
      const found = reference && valueOf(reference, values);
      if (!found) { failure ??= { code: "missing_value", message: `${text} has no value.` }; return text; }
      if (!["string", "number", "boolean"].includes(typeof found.value)) {
        failure ??= { code: "invalid_value", message: `${text} is not text, a number or a boolean and cannot be placed inside other text.` };
        return text;
      }
      return String(found.value);
    });
  };
  const value = visit(input);
  return failure ? { error: failure } : { value };
}

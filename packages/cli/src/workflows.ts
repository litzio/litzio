import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { decodeUtf8 } from "@litzio/file-commit";
import { WORKFLOWS_API } from "../../../apps/editor/shared/workflows.ts";
import { checkedHostHeaders, parseHostOrigin, rejectDuplicateOptions, requestHostJson } from "./host-json-request.ts";

const WORKFLOWS_USAGE = "workflows register <file> | list | show <id> | remove <id> | enable <id> | disable <id> | start <id> [--input <json-file>] | runs [<id>] | run-show <run> | approve <run> <step> | reject <run> <step> | cancel <run> | retry <run> --host <origin> --json";
const READS = new Set(["list", "show", "runs", "run-show"]);
// Commands that take one positional target, and the request field it fills.
const TARGET: Record<string, "id" | "run" | "file"> = { register: "file", show: "id", remove: "id", enable: "id", disable: "id", start: "id", "run-show": "run", cancel: "run", retry: "run" };
// Windows editors may save a leading BOM.
const readJson = (file: string): unknown => JSON.parse(decodeUtf8(readFileSync(file)).replace(/^﻿/u, ""));

export function parseWorkflowArgs(args: string[]) {
  const { positionals: [command, ...targets], values, tokens } = parseArgs({ args, allowPositionals: true, tokens: true, options: {
    host: { type: "string" }, json: { type: "boolean" }, input: { type: "string" },
  } });
  rejectDuplicateOptions(tokens);
  if (!values.host || !values.json) throw new Error("Use --host <origin> --json.");
  const origin = parseHostOrigin(values.host);
  const field = command === undefined ? undefined : TARGET[command];
  const decision = command === "approve" || command === "reject";
  const valid = command === "list" ? targets.length === 0 : command === "runs" ? targets.length <= 1
    : decision ? targets.length === 2 : field !== undefined && targets.length === 1;
  if (!valid || (values.input !== undefined && command !== "start")) throw new Error(WORKFLOWS_USAGE);
  return { origin, command: command!, reading: READS.has(command!), targets, field, decision, values };
}

function request(args: string[]) {
  const { origin, command, reading, targets: [target, step], field, decision, values } = parseWorkflowArgs(args);
  const body: Record<string, unknown> = { action: command };
  if (field === "file") body.definition = readJson(target!);
  else if (decision) Object.assign(body, { run: target, step });
  else if (field) body[field] = target;
  else if (target !== undefined) body.id = target;
  if (values.input !== undefined) body.input = readJson(values.input);
  return { origin, command, reading, body };
}

export async function workflowsCli(args: string[]): Promise<number> {
  let dispatchedWrite = false;
  let target: string | undefined;
  try {
    const { origin, command, reading, body } = request(args);
    target = origin.origin;
    const headers = await checkedHostHeaders(origin);
    dispatchedWrite = !reading;
    // Registration can wait for plugins to start and cancel for the step's current call; neither is bounded here.
    const unbounded = command === "register" || command === "cancel";
    const response = await requestHostJson(new URL(WORKFLOWS_API, origin), body, { method: "POST",
      headers,
      redirect: "error", signal: unbounded ? undefined : AbortSignal.timeout(30_000) });
    const value = await response.json();
    process.stdout.write(JSON.stringify({ target, ...value }) + "\n");
    return response.ok && value.receipt?.outcome === "success" ? 0 : 1;
  } catch (error) {
    process.stdout.write(JSON.stringify({ target, outcome: dispatchedWrite ? "uncertain" : "failure", reason: String(error) }) + "\n");
    return 1;
  }
}

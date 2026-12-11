import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { decodeUtf8 } from "@litzio/file-commit";
import { DAEMON_INSTANCE_HEADER, DAEMON_PROTOCOL } from "../../../apps/editor/shared/daemon-version.ts";
import { WORKFLOWS_API } from "../../../apps/editor/shared/workflows.ts";
import { requestHostJson } from "./host-json-request.ts";

export const WORKFLOWS_USAGE = "workflows register <file> | list | show <id> | remove <id> | enable <id> | disable <id> | start <id> [--input <json-file>] | runs [<id>] | run-show <run> | approve <run> <step> | reject <run> <step> | cancel <run> | retry <run> --host <origin> --json";
const READS = new Set(["list", "show", "runs", "run-show"]);
// Commands that take one positional target, and the request field it fills.
const TARGET: Record<string, "id" | "run" | "file"> = { register: "file", show: "id", remove: "id", enable: "id", disable: "id", start: "id", "run-show": "run", cancel: "run", retry: "run" };
// Windows editors may save a leading BOM.
const readJson = (file: string): unknown => JSON.parse(decodeUtf8(readFileSync(file)).replace(/^﻿/u, ""));

function request(args: string[]) {
  const { positionals: [command, ...targets], values } = parseArgs({ args, allowPositionals: true, options: {
    host: { type: "string" }, json: { type: "boolean" }, input: { type: "string" },
  } });
  if (!values.host || !values.json) throw new Error("Use --host <origin> --json.");
  const origin = new URL(values.host);
  if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("Expected a Host origin.");
  }
  const field = command === undefined ? undefined : TARGET[command];
  const decision = command === "approve" || command === "reject";
  const valid = command === "list" ? targets.length === 0 : command === "runs" ? targets.length <= 1
    : decision ? targets.length === 2 : field !== undefined && targets.length === 1;
  if (!valid || (values.input !== undefined && command !== "start")) throw new Error(WORKFLOWS_USAGE);
  const [target, step] = targets;
  const body: Record<string, unknown> = { action: command };
  if (field === "file") body.definition = readJson(target!);
  else if (decision) Object.assign(body, { run: target, step });
  else if (field) body[field] = target;
  else if (target !== undefined) body.id = target;
  if (values.input !== undefined) body.input = readJson(values.input);
  return { origin, command: command!, body };
}

export async function workflowsCli(args: string[]): Promise<number> {
  let dispatchedWrite = false;
  let target: string | undefined;
  try {
    const { origin, command, body } = request(args);
    target = origin.origin;
    const headers = { "X-Litzio-Protocol": DAEMON_PROTOCOL };
    const health = await fetch(new URL("/daemon/health", origin), { headers, redirect: "error", signal: AbortSignal.timeout(5000) });
    const status = health.ok ? await health.json() : null;
    if (status?.protocolVersion !== DAEMON_PROTOCOL || typeof status.instanceId !== "string") throw new Error("Host protocol check failed.");
    dispatchedWrite = !READS.has(command);
    // Registration can wait for plugins to start and cancel for the step's current call; neither is bounded here.
    const unbounded = command === "register" || command === "cancel";
    const response = await requestHostJson(new URL(WORKFLOWS_API, origin), body, { method: "POST",
      headers: { ...headers, [DAEMON_INSTANCE_HEADER]: status.instanceId },
      redirect: "error", signal: unbounded ? undefined : AbortSignal.timeout(30_000) });
    const value = await response.json();
    process.stdout.write(JSON.stringify({ target, ...value }) + "\n");
    return response.ok && value.receipt?.outcome === "success" ? 0 : 1;
  } catch (error) {
    process.stdout.write(JSON.stringify({ target, outcome: dispatchedWrite ? "uncertain" : "failure", reason: String(error) }) + "\n");
    return 1;
  }
}

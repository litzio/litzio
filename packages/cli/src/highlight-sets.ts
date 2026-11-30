import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createFile, decodeUtf8 } from "@litzio/file-commit";
import { DAEMON_INSTANCE_HEADER, DAEMON_PROTOCOL } from "../../../apps/editor/shared/daemon-version.ts";
import { HIGHLIGHT_API } from "../../../apps/editor/shared/highlight-sets.ts";

function input(args: string[]) {
  const { positionals: [command, ...targets], values } = parseArgs({ args, allowPositionals: true, options: {
    host: { type: "string" }, json: { type: "boolean" }, file: { type: "string" },
    out: { type: "string" }, preset: { type: "string" },
    path: { type: "string" }, folder: { type: "string" }, "if-revision": { type: "string" },
  } });
  if (!values.host || !values.json) throw new Error("Use --host <origin> --json.");
  const origin = new URL(values.host);
  if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("Expected a Host origin.");
  }
  const requiredTargets = { list: 0, read: 1, create: 0, update: 1, delete: 1, apply: 2, folder: 2,
    export: 1, import: 0, presets: targets.length === 0 ? 0 : 1 } as const;
  if (!command || !Object.hasOwn(requiredTargets, command) || targets.length !== requiredTargets[command as keyof typeof requiredTargets]) {
    throw new Error("See highlight-sets --help.");
  }
  const readingSettings = command === "list" || command === "read";
  const exchangeRead = command === "export" || command === "presets";
  const reading = readingSettings || exchangeRead;
  const importing = command === "import";
  const withFile = command === "create" || command === "update" || (importing && !values.preset);
  const revision = values["if-revision"];
  if ((withFile !== Boolean(values.file)) || (values.preset !== undefined && (!importing || !values.preset)) ||
      (values.out !== undefined && (command !== "export" || !values.out)) ||
      (!readingSettings && (values.path !== undefined || values.folder !== undefined)) ||
      (reading && revision !== undefined) || (command === "delete" && !revision)) {
    throw new Error("See highlight-sets --help for command options.");
  }
  const [target, choice] = targets;
  const raw = withFile ? decodeUtf8(readFileSync(values.file!)) : undefined;
  const file: unknown = raw === undefined ? undefined : JSON.parse(importing ? raw.replace(/^\uFEFF/u, "") : raw);
  if (withFile && (!file || typeof file !== "object" || Array.isArray(file))) throw new Error("Expected a JSON object in --file.");
  const action = readingSettings ? "read" : command;
  const body = readingSettings ? { id: target, path: values.path, folder: values.folder }
    : exchangeRead ? { id: target }
    : importing ? withFile ? { definition: file } : { preset: values.preset }
    : withFile ? { ...file as object, id: target }
    : command === "delete" ? { id: target }
    : { path: target, choice: choice === "clear" ? null : choice };
  return { origin, reading, exchangeRead, out: values.out, body: { ...body, action, revision } };
}

export async function highlightSetsCli(args: string[]): Promise<number> {
  let dispatchedWrite = false;
  let target: string | undefined;
  try {
    const { origin, reading, exchangeRead, out, body } = input(args);
    target = origin.origin;
    const headers = { "X-Litzio-Protocol": DAEMON_PROTOCOL };
    const health = await fetch(new URL("/daemon/health", origin), { headers, redirect: "error", signal: AbortSignal.timeout(5000) });
    const status = health.ok ? await health.json() : null;
    if (status?.protocolVersion !== DAEMON_PROTOCOL || typeof status.instanceId !== "string") throw new Error("Host protocol check failed.");
    dispatchedWrite = !reading;
    const response = await fetch(new URL(HIGHLIGHT_API, origin), { method: "POST",
      headers: { ...headers, Origin: target, "Content-Type": "application/json", [DAEMON_INSTANCE_HEADER]: status.instanceId },
      body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(30000) });
    const value = await response.json();
    if (response.ok && exchangeRead) {
      const json = JSON.stringify(value, null, 2) + "\n";
      if (out === undefined) process.stdout.write(json);
      else createFile(out, json);
      return 0;
    }
    if (response.ok && !reading && value.receipt?.outcome !== "success") throw new Error("Invalid highlight receipt.");
    process.stdout.write(JSON.stringify({ target, ...(response.ok ? reading ? value : { receipt: value.receipt }
      : { outcome: response.status < 500 ? "refused" : "failure", ...value }) }) + "\n");
    return response.ok ? 0 : 1;
  } catch (error) {
    process.stdout.write(JSON.stringify({ target, outcome: dispatchedWrite ? "uncertain" : "failure", reason: String(error) }) + "\n");
    return 1;
  }
}

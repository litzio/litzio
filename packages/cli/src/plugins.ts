import { dirname, extname, resolve } from "node:path";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { decodeUtf8 } from "@litzio/file-commit";
import { OPEN_SUBMISSION_ENV } from "../../../apps/editor/shared/open-file.ts";
import { PLUGIN_APPLY_LABELS, type PluginApplyProgress, type PluginApplyStage } from "../../../apps/editor/shared/plugin-apply-progress.ts";
import { PLUGINS_USAGE, pluginCommandTokens } from "./plugin-usage.ts";
import { checkedHostHeaders, rejectDuplicateOptions, parseHostOrigin, requestHostJson } from "./host-json-request.ts";

type PluginRequest = Record<string, unknown>;
/** Returns the Host request for `tokens`, or undefined when the arguments match no accepted form. */
type ActionParser = (tokens: string[]) => PluginRequest | undefined;

const readJson = (file: string): unknown => JSON.parse(decodeUtf8(readFileSync(file)));

function parseOperationInvoke(tokens: string[]): PluginRequest {
  const id = tokens[2];
  if (!id || tokens[3] !== "--input" || tokens.length !== 5) throw new Error("operation invoke <id> --input <json-file>");
  return { action: "invoke", operation: id, input: readJson(tokens[4]!) };
}

const idRequest: ActionParser = ([, action, id, ...rest]) => rest.length === 0 && id !== undefined ? { action, id } : undefined;
const directoryRequest: ActionParser = ([, action, directory, ...rest]) => rest.length === 0 && directory !== undefined ? { action, directory } : undefined;

const publishOptions = new Map([
  ["--to", "to"], ["--platform", "targetPlatform"], ["--track", "track"],
  ["--min-sdk", "minSdkVersion"], ["--min-host", "minHostVersion"], ["--source-name", "sourceName"],
]);
const publishRequest: ActionParser = ([, action, input, ...options]) => {
  const installed = input === "--installed" ? options.shift() : undefined;
  if (!input || (input === "--installed" && (!installed || installed.startsWith("--")))) return undefined;
  const result: PluginRequest = installed ? { action, installed } : { action, input };
  for (let index = 0; index < options.length; index += 2) {
    const key = publishOptions.get(options[index]!);
    const value = options[index + 1];
    if (!key || !value || value.startsWith("--") || Object.hasOwn(result, key) || (installed && key === "track")) return undefined;
    result[key] = value;
  }
  return result.to ? result : undefined;
};

const githubRequest: ActionParser = tokens => {
  const [, action, source] = tokens;
  if (!source?.startsWith("https://")) return undefined;
  if (tokens.length === 3) return { action, source };
  if (tokens.length === 5 && tokens[3] === "--track" && ["release", "branch"].includes(tokens[4]!)) return { action, source, track: tokens[4] };
  return undefined;
};

const installRequest: ActionParser = tokens => {
  const [, action, id] = tokens;
  if (id && tokens[3] === "--source" && tokens[4] && !tokens[4].startsWith("--")) {
    const request: PluginRequest = { action, id, source: tokens[4] };
    for (let index = 5; index < tokens.length; index++) {
      const option = tokens[index];
      if (option === "--replace" && request.replace === undefined) request.replace = true;
      else if (option === "--sha256" && request.sha256 === undefined && tokens[index + 1] && !tokens[index + 1]!.startsWith("--")) {
        request.sha256 = tokens[++index];
      } else return undefined;
    }
    return request;
  }
  if (tokens.length !== 3) return undefined;
  return id && !id.includes("/") && !id.includes("\\") && !id.includes(":") ? { action, id } : { action, directory: id };
};

const scaffoldRequest: ActionParser = tokens => {
  const offset = tokens[2] === "--id" ? 2 : 3;
  const hasTemplate = tokens.length === offset + 4 && tokens[offset + 2] === "--template" && ["greet", "screen", "chart"].includes(tokens[offset + 3]!);
  if (tokens[offset] !== "--id" || !tokens[offset + 1] || !(tokens.length === offset + 2 || hasTemplate)) {
    throw new Error("plugins scaffold [directory] --id <id> [--template greet|screen|chart]");
  }
  return { action: "scaffold", ...(offset === 3 ? { directory: tokens[2] } : {}), id: tokens[offset + 1], ...(hasTemplate ? { template: tokens[offset + 3] } : {}) };
};

/** `trust` and `enable --trust` carry the registration the user confirmed; neither implies approval. */
const consentRequest: ActionParser = tokens => {
  const [, action, id] = tokens;
  const body: PluginRequest = { action, id };
  for (let i = 3; i < tokens.length; i++) {
    const option = tokens[i];
    if (action === "enable" && option === "--trust" && body.trust === undefined) body.trust = true;
    else if ((option === "--registration" || action === "trust" && option === "--digest") && tokens[i + 1] && !tokens[i + 1]!.startsWith("--")) {
      const key = option === "--registration" ? "registrationId" : "digest";
      if (body[key] !== undefined) throw new Error("Duplicate plugin trust option");
      body[key] = tokens[++i];
    } else throw new Error("Invalid plugin trust option");
  }
  if ((action === "trust" || body.trust) && !body.registrationId) throw new Error("Read plugins list and supply --registration <registrationId> to confirm that registration");
  return body;
};

const pluginActions: Record<string, ActionParser> = {
  list: tokens => tokens.length === 2 ? { action: "list" } : undefined,
  about: ([, action, id, ...options]) => {
    if (!id || id.startsWith("--")) return;
    if (!options.length) return { action, id };
    const [flag, source] = options;
    if (options.length === 2 && flag === "--source" && source && !source.startsWith("--")) return { action, id, source };
  },
  notifications: tokens => tokens.length === 2 ? { action: "notifications" } : undefined,
  "file-actions": ([, action, path, ...rest]) => path !== undefined && !rest.length ? { action, path } : undefined,
  install: tokens => githubRequest(tokens) ?? installRequest(tokens),
  register: tokens => githubRequest(tokens) ?? directoryRequest(tokens),
  "source-plugins": tokens => tokens.length === 3 ? githubRequest(tokens) : undefined,
  publish: publishRequest,
  mirror: tokens => {
    const ids = tokens.slice(2, -2);
    const to = tokens.at(-1);
    if (tokens.at(-2) !== "--to" || !to || to.startsWith("--") || !ids.length) return undefined;
    if (ids.length === 1 && ids[0] === "--all") return { action: "mirror", to, ids: "all" };
    return ids.some(id => id.startsWith("--")) ? undefined : { action: "mirror", to, ids };
  },
  "cleanup-bundles": tokens => {
    const files = tokens.slice(2, -2), source = tokens.at(-1);
    if (tokens.at(-2) === "--from" && source && !source.startsWith("--") && files.length && files.every(file => file && !file.startsWith("--"))) {
      return { action: "cleanup-bundles", source, files };
    }
  },
  unpublish: ([, action, id, from, source, ...rest]) =>
    id && !id.startsWith("--") && from === "--from" && source && !source.startsWith("--") && !rest.length
      ? { action, id, source } : undefined,
  sources: ([, , action, source, ...rest]) => {
    if (action === "list" && source === undefined) return { action: "source-list" };
    if (action === "publications" && source?.trim() && !source.startsWith("--") && !rest.length) return { action: "source-publications", source };
    if (action === "create" && source && rest.length === 2 && rest[0] === "--name" && rest[1]) {
      return { action: "source-create", source, name: rest[1] };
    }
    if (action && ["add", "remove", "show"].includes(action) && source && !rest.length) return { action: "source-" + action, source };
    return undefined;
  },
  validate: directoryRequest,
  bundle: directoryRequest,
  dependencies: directoryRequest,
  scaffold: scaffoldRequest,
  trust: consentRequest,
  enable: tokens => tokens.length > 3 ? consentRequest(tokens) : idRequest(tokens),
  disable: idRequest,
  reload: idRequest,
  update: idRequest,
  unregister: idRequest,
  "check-screen": ([, action, plugin, ...options]) => {
    if (!plugin?.trim() || plugin.startsWith("--")) return;
    const request: PluginRequest = { action, plugin };
    for (let i = 0; i < options.length; i += 2) {
      const key = options[i], value = options[i + 1];
      if ((key !== "--file" && key !== "--screen" && key !== "--capture") || !value?.trim() || value.startsWith("--") || Object.hasOwn(request, key.slice(2))) return;
      request[key.slice(2)] = value;
    }
    return { screen: "main", ...request };
  },
  "check-updates": ([, action, id, ...rest]) => rest.length === 0 ? { action, ...(id ? { id } : {}) } : undefined,
  "storage-show": idRequest,
  "storage-clear": tokens => tokens.length === 4 && tokens[3] === "--if-unregistered"
    ? { action: "storage-clear", unregisteredId: tokens[2] } : idRequest(tokens),
  "secret-status": idRequest,
  "secret-delete": ([, action, id, name, ...rest]) => rest.length === 0 && name !== undefined ? { action, id, name } : undefined,
  settings: tokens => {
    const [, action, id] = tokens;
    if (tokens.length === 3) return { action, id };
    if (tokens.length === 5 && tokens[3] === "--file") return { action, id, settings: readJson(tokens[4]!) };
    return undefined;
  },
};

/** Builds the Host request from the arguments left after `--host <origin>` and `--json` are removed. */
function pluginRequest(tokens: string[]): PluginRequest {
  const [command, action] = tokens;
  if (command === "operation" && action === "invoke") return parseOperationInvoke(tokens);
  const parse = command === "plugins" && action !== undefined && Object.hasOwn(pluginActions, action) ? pluginActions[action] : undefined;
  const body = parse?.(tokens);
  if (!body) throw new Error(PLUGINS_USAGE);
  return body;
}

async function readApplyStages(origin: URL, observationId: string, printed: Set<PluginApplyStage>, transfers: Map<string, number>) {
  try {
    const response = await fetch(new URL("/api/plugins?progress=1", origin), { redirect: "error", signal: AbortSignal.timeout(1500) });
    if (!response.ok) return;
    const { applyProgress } = await response.json() as { applyProgress?: PluginApplyProgress[] };
    const attempt = applyProgress?.find(item => item.requestId === observationId);
    for (const stage of attempt?.stages ?? []) {
      if (!Object.hasOwn(PLUGIN_APPLY_LABELS, stage) || printed.has(stage)) continue;
      printed.add(stage);
      process.stderr.write(PLUGIN_APPLY_LABELS[stage] + "\n");
    }
    for (const [label, bytes, total] of [
      ["Download", attempt?.download?.received, attempt?.download?.total],
      ["Publish", attempt?.upload?.sent, attempt?.upload?.total],
    ] as const) {
      if (bytes === undefined || transfers.get(label) === bytes) continue;
      transfers.set(label, bytes);
      process.stderr.write(`${label} ${bytes}${total === undefined ? "" : "/" + total} bytes\n`);
    }
  } catch { /* Observation is optional. The management response carries the outcome. */ }
}

export async function pluginCli(args: string[]): Promise<number> {
  let dispatched = false;
  try {
    rejectDuplicateOptions(args.filter(arg => arg === "--host" || arg === "--json")
      .map(arg => ({ kind: "option", name: arg.slice(2) })));
    const index = args.indexOf("--host"), target = index >= 0 ? args[index + 1] : undefined;
    if (!target) throw new Error("An explicit --host <http(s) origin> is required");
    const origin = parseHostOrigin(target, "Expected Host origin");
    const tokens = pluginCommandTokens(args);
    const command = tokens[0];
    const body = pluginRequest(tokens);
    let output: string | undefined;
    if (body.action === "check-screen") {
      if (typeof body.capture === "string") {
        output = resolve(body.capture);
        if (extname(output).toLowerCase() !== ".png") throw new Error("--capture requires a .png path.");
        body.capture = true;
      }
      const submissionId = process.env[OPEN_SUBMISSION_ENV];
      if (submissionId !== undefined || process.env.LITZIO_ASSISTANT_CLI !== undefined) {
        const owner = process.env.LITZIO_HOST_ORIGIN;
        if (!owner || !submissionId || origin.origin !== new URL(owner).origin) throw new Error("Checking a screen requires the assistant's own Host and current submission ID.");
        body.submissionId = submissionId;
      }
    }
    const headers = await checkedHostHeaders(origin);
    dispatched = body.action !== "source-publications" && body.action !== "about";
    const waitsForActivation = ["invoke", "enable"].includes(String(body.action));
    const action = String(body.action);
    // Restarting or cancelling activation can wait for a 60s DPAPI call per stored secret.
    const waitsForSecrets = ["install", "disable", "unregister", "secret-delete"].includes(action) || (action === "settings" && body.settings !== undefined);
    const timeout = waitsForSecrets || ["update", "reload", "publish", "unpublish", "mirror", "check-updates"].includes(action) || body.source && !action.startsWith("source-")
      ? 600_000 : action.startsWith("source-") ? 60_000 : 30_000;
    const endpoint = new URL(["file-actions", "notifications", "check-screen"].includes(action) ? "/api/plugin-screens" : "/api/plugins", origin);
    const observationId = !args.includes("--json") && (["publish", "update", "reload"].includes(String(body.action)) || body.action === "install" && body.source) ? randomUUID() : undefined;
    if (observationId) endpoint.searchParams.set("observationId", observationId);
    const printed = new Set<PluginApplyStage>();
    const transfers = new Map<string, number>();
    let observation: Promise<void> | undefined;
    const observer = observationId && setInterval(() => {
      observation ??= readApplyStages(origin, observationId, printed, transfers).finally(() => { observation = undefined; });
    }, 1000);
    let response: Response;
    try {
      response = await requestHostJson(endpoint, body, { method: "POST", headers,
        redirect: "error", signal: waitsForActivation || action === "check-screen" ? undefined : AbortSignal.timeout(timeout) });
    } finally {
      if (observer) clearInterval(observer);
      await observation;
    }
    if (observationId) await readApplyStages(origin, observationId, printed, transfers);
    const value = await response.json();
    if (!args.includes("--json") && (action === "install" || action === "list") && Array.isArray(value.plugins)) {
      for (const plugin of value.plugins) {
        if (action === "install" && plugin.id !== value.id) continue;
        if (!Array.isArray(plugin.installedSkills) || !plugin.installedSkills.length) continue;
        const names = plugin.installedSkills.map(({ name, displayName }: { name: string; displayName: string }) =>
          `${name} (${displayName.replace(/\s+/g, " ")})`);
        process.stderr.write(`Installed skills: ${names.join(", ")}\n`);
      }
    }
    if (action === "about" && value.about) {
      for (const image of value.about.intro?.images ?? []) delete image.base64;
      for (const image of value.about.overview?.images ?? []) delete image.base64;
    }
    if (action === "check-screen" && value.capture) {
      const { png, width, height, theme, unavailable, message } = value.capture;
      delete value.capture;
      if (output && response.ok) {
        if (unavailable) value.capture = { unavailable, message };
        else {
          try {
            mkdirSync(dirname(output), { recursive: true });
            writeFileSync(output, Buffer.from(png, "base64"));
            value.capture = { path: output, width, height, theme };
          } catch (error) {
            value.capture = { unavailable: "write_failed", message: String(error) };
          }
        }
      }
    }
    process.stdout.write((args.includes("--json") || command !== "operation" || !value.error ? JSON.stringify(action === "check-screen" ? value : { target: origin.origin, ...value }) : `${value.code ? value.code + ": " : ""}${value.message ?? value.error}`) + "\n");
    return response.ok && (!value.receipt || value.receipt.outcome === "success") ? 0 : 1;
  } catch (error) { process.stdout.write(JSON.stringify({ outcome: dispatched ? "uncertain" : "failure", reason: String(error) }) + "\n"); return 1; }
}

import path from "node:path";
import { parseArgs } from "node:util";
import { daemonChannel, daemonDirectory, inspectDaemon, readDaemonRecord } from "../../../apps/editor/server/daemon-state.ts";
import { OPEN_FILE_ROUTE, OPEN_SUBMISSION_ENV, type OpenFileReceipt } from "../../../apps/editor/shared/open-file.ts";
import { requestHostJson } from "./host-json-request.ts";
import { productVersion } from "./version.ts";

async function localOrigin(): Promise<string> {
  const record = readDaemonRecord(daemonDirectory(daemonChannel(productVersion)));
  if (!record) throw new Error("No local Litzio daemon is running. Open Litzio or specify --host.");
  await inspectDaemon(record, productVersion);
  return record.url;
}

export async function requestOpenFile(args: string[]): Promise<OpenFileReceipt> {
  const { positionals, values, tokens } = parseArgs({ args, strict: true, allowPositionals: true, tokens: true,
    options: { beside: { type: "boolean" }, host: { type: "string" } } });
  const options = tokens.flatMap(token => token.kind === "option" ? [token.name] : []);
  if (positionals.length !== 1 || !positionals[0]?.trim() || options.length !== new Set(options).size) {
    throw new Error("Expected open <path> [--beside] [--host <origin>].");
  }
  const submissionId = process.env[OPEN_SUBMISSION_ENV];
  const assistant = submissionId !== undefined || process.env.LITZIO_ASSISTANT_CLI !== undefined;
  const owningOrigin = process.env.LITZIO_HOST_ORIGIN;
  if (assistant && (!owningOrigin || !submissionId)) throw new Error("Opening a result from the assistant requires its Host origin and current submission ID.");
  const origin = new URL(values.host ?? (assistant ? owningOrigin! : await localOrigin()));
  if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) throw new Error("Expected a Host origin.");
  if (assistant && origin.origin !== new URL(owningOrigin!).origin) throw new Error("The open request must use the assistant's own Host.");
  const response = await requestHostJson(new URL(OPEN_FILE_ROUTE, origin), {
    path: path.resolve(positionals[0]), beside: values.beside ?? false, submissionId,
  }, { method: "POST", redirect: "error" });
  const result = await response.json();
  if (response.status !== 202 || result?.status !== "queued" || typeof result.id !== "string" || typeof result.path !== "string" || typeof result.beside !== "boolean") {
    throw new Error(typeof result?.error === "string" ? result.error : `Could not queue the open request (HTTP ${response.status}).`);
  }
  return result;
}

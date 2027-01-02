import { parseArgs } from "node:util";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { CONNECTIONS_API, confirmedConnection, jiraBaseUrl } from "../../../apps/editor/shared/account-connections.ts";
import { checkedHostHeaders, parseHostOrigin, rejectDuplicateOptions, requestHostJson } from "./host-json-request.ts";

async function promptToken() {
  if (!process.stdin.isTTY || !process.stderr.isTTY) throw new Error();
  const output = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const reader = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  const cancel = new AbortController();
  reader.once("SIGINT", () => cancel.abort());
  process.stderr.write("Jira PAT (hidden): ");
  try { return await reader.question("", { signal: cancel.signal }); }
  finally { reader.close(); process.stderr.write("\n"); }
}

export async function connectionsCli(args: string[]) {
  let dispatched = false;
  try {
    const { positionals, values, tokens } = parseArgs({ args, tokens: true, allowPositionals: true,
      options: { host: { type: "string" }, json: { type: "boolean" }, "if-revision": { type: "string" } } });
    rejectDuplicateOptions(tokens);
    const [action, server] = positionals;
    const revision = values["if-revision"];
    const baseUrl = jiraBaseUrl(server);
    if (!values.host || !values.json || (action !== "status" && action !== "check" && action !== "register" && action !== "disconnect") ||
        positionals.length !== (action === "register" ? 2 : 1) || action === "register" && !baseUrl ||
        (action === "status" && revision !== undefined) || (action === "disconnect" || action === "check") && !revision) throw new Error();
    const origin = parseHostOrigin(values.host);
    const headers = await checkedHostHeaders(origin);
    const input = action === "register" ? { action, baseUrl, pat: await promptToken(), revision: revision ?? null } : { action, revision };
    dispatched = action !== "status";
    const response = await requestHostJson(new URL(CONNECTIONS_API, origin), input,
      { method: "POST", headers, redirect: "error", signal: AbortSignal.timeout(90000) });
    const result = await response.json();
    const connection = confirmedConnection(result, action);
    if (!response.ok || !connection) throw new Error();
    // Account and token details belong to the settings screen only.
    const { details: _, ...output } = connection;
    process.stdout.write(JSON.stringify({ connection: output, receipt: result.receipt }) + "\n");
    return 0;
  } catch {
    process.stdout.write(JSON.stringify({ outcome: dispatched ? "uncertain" : "failure",
      reason: dispatched ? "Check connections status before retrying." : "See connections --help. Registration requires an interactive terminal." }) + "\n");
    return 1;
  }
}

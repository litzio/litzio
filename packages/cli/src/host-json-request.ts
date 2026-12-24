import http from "node:http";
import https from "node:https";
import { json } from "node:stream/consumers";
import { DAEMON_INSTANCE_HEADER, DAEMON_PROTOCOL } from "../../../apps/editor/shared/daemon-version.ts";

export function rejectDuplicateOptions(tokens: readonly { kind: string; name?: string }[]): void {
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== "option" || !token.name) continue;
    if (seen.has(token.name)) throw new Error(`Specify --${token.name} only once.`);
    seen.add(token.name);
  }
}

export async function checkedHostHeaders(origin: URL) {
  const headers = { "X-Litzio-Protocol": DAEMON_PROTOCOL };
  const health = await fetch(new URL("/daemon/health", origin), { headers, redirect: "error", signal: AbortSignal.timeout(5000) });
  const status = health.ok ? await health.json() : null;
  if (status?.protocolVersion !== DAEMON_PROTOCOL || typeof status.instanceId !== "string") throw new Error("Host protocol check failed.");
  return { ...headers, [DAEMON_INSTANCE_HEADER]: status.instanceId };
}

export function parseHostOrigin(value: string, message = "Expected a Host origin."): URL {
  const origin = new URL(value);
  if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password ||
      origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error(message);
  }
  return origin;
}

type HostJsonRequestOptions = Omit<RequestInit, "body" | "headers"> & {
  headers?: Record<string, string>;
};

export function requestHostJson(url: URL, body: unknown, options: HostJsonRequestOptions): Promise<Response> {
  return fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers, Origin: url.origin },
    body: JSON.stringify(body),
  });
}

/** Waits as long as the Host works. Node's fetch gives up when no response starts within five minutes. */
export function postLongHostJson(url: URL, body: unknown): Promise<unknown> {
  return new Promise((resolve, reject) => {
    (url.protocol === "https:" ? https : http).request(url, { method: "POST", headers: { "Content-Type": "application/json", Origin: url.origin } },
      response => { json(response).then(resolve, reject); }).on("error", reject).end(JSON.stringify(body));
  });
}

import type { IncomingMessage } from "node:http";

function isWrite(method: string | undefined): boolean {
  return method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";
}

export function requestOriginAllowed(req: IncomingMessage, origins: ReadonlySet<string>, resource: boolean, desktop = false): boolean {
  const origin = req.headers.origin;
  const writing = isWrite(req.method);
  return !((origin !== undefined && !desktop && !origins.has(origin)) || (writing && !origin) ||
    ((resource || writing) && req.headers["sec-fetch-site"] === "cross-site" && !desktop));
}

export function requestMethodRefusal(req: IncomingMessage, pathname: string): [status: number, message: string] | undefined {
  if ((req.method === "GET" || req.method === "HEAD") && (Number(req.headers["content-length"]) > 0 || req.headers["transfer-encoding"])) {
    return [400, "This request must not have a body."];
  }
  if (isWrite(req.method) && (pathname !== "/api/asset" || req.method === "DELETE") && !/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) {
    return [415, "Expected application/json."];
  }
}

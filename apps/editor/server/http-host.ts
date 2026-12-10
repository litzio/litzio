import { DESKTOP_ORIGIN } from "../shared/desktop-origin.ts";
import { DAEMON_INSTANCE_HEADER } from "../shared/daemon-version.ts";
import { createHostServices } from "./host-services.ts";
import { randomBytes } from "node:crypto";
import { realpathSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { performance } from "node:perf_hooks";
import { isIP } from "node:net";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import path from "node:path";
import { handleAssetRequest } from "./asset-api.ts";
import { handleDocumentRequest } from "./document-api.ts";
import { SECURITY_HEADERS, serveEditorFile } from "./editor-static.ts";
import { LOCAL_FILE_ACCESS, RootAccess } from "./file-access.ts";
import { daemonRequest, type DaemonControl } from "./daemon-protocol.ts";
import { trashFile } from "./os-trash.ts";
import { requestMethodRefusal, requestOriginAllowed } from "./host-request-policy.ts";
import { createHtmlPreviews } from "./html-preview.ts";
import { HTML_PREVIEW_API, htmlPreviewFrameSource } from "../shared/html-preview.ts";
import { requestQuery } from "./request-query.ts";
import { ResetGuard } from "./reset-guard.ts";
import { requestRecorder } from "./daemon-log.ts";
import { hostIdentity } from "./host-identity.ts";
import { createWorkflowSpike } from "./workflow-spike.ts";
import { WORKFLOW_SPIKE_ROUTE } from "../shared/workflow-spike.ts";

export const MAX_JSON_BYTES = 32 * 1024 * 1024;

type HttpHostOptions = {
  roots: readonly string[];
  editorDir: string;
  port?: number;
  host?: string;
  publicOrigin?: string;
  daemon?: DaemonControl;
  removeFile?: (file: string) => void | Promise<void>;
  /** Receives request and plugin records. */
  log?: (message: string) => void;
  warn?: (message: string) => void;
};

const loopback = (host: string) => host === "::1" || /^127\./.test(host);
const authority = (host: string, port: number) => `${host.includes(":") ? `[${host}]` : host}:${port}`;

function publicOrigin(value: string): string {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("--public-origin must be an http(s) origin without a path, credentials, query or fragment.");
  }
  return url.origin;
}

function json(res: ServerResponse, status: number, message: string): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify({ error: message }));
}

/** The only TCP Host: fixed roots and production assets, without a document/session store. */
export async function startHttpHost(options: HttpHostOptions) {
  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? 5180;
  if (!isIP(host)) throw new Error("--host must be an IP address (default: 127.0.0.1).");
  // Port zero is for an OS-assigned test listener; the public CLI accepts only 1–65535.
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid port.");
  const external = options.publicOrigin === undefined ? undefined : publicOrigin(options.publicOrigin);
  if (!loopback(host) && !external) throw new Error("Non-loopback binding requires --public-origin.");
  const access = options.roots.length ? new RootAccess(options.roots) : LOCAL_FILE_ACCESS;
  const htmlPreviewEnabled = !external && host === "127.0.0.1";
  const htmlPreviews = createHtmlPreviews(access, htmlPreviewEnabled);
  const editorDir = realpathSync(options.editorDir);
  if (!statSync(path.join(editorDir, "index.html")).isFile()) throw new Error("The production Editor build is missing.");
  if (process.platform === "win32") {
    // Node reads the environment flag at process startup. Extend the running
    // Host's defaults before services open TLS connections, and let children
    // enable the same policy when their own Node runtime starts.
    setDefaultCACertificates([...getCACertificates("default"), ...getCACertificates("system")]);
    process.env.NODE_USE_SYSTEM_CA = "1";
  }
  // One runtime per daemon. HTTP client/window disconnects never close its
  // workers or AI connections; only Host shutdown does.
  const resetGuard = new ResetGuard();
  const releaseResetGuard = resetGuard.actor("host");
  let services: ReturnType<typeof createHostServices>;
  let origin: string | undefined;
  try { services = createHostServices(access, { origin: () => origin, log: options.log, warn: options.warn, productVersion: options.daemon?.health.productVersion }); }
  catch (error) { releaseResetGuard(); throw error; }
  const key = randomBytes(32);
  const origins = new Set<string>();
  const authorities = new Set<string>();
  const inFlight = new Set<Promise<unknown>>();
  let workflow: ReturnType<typeof createWorkflowSpike> | undefined;
  const workflowFile = process.env.LITZIO_WORKFLOW_SPIKE_FILE;
  if (workflowFile) {
    try {
      if (host !== "127.0.0.1" || external || !access) throw new Error("The workflow spike requires a local listener with explicit roots.");
      workflow = createWorkflowSpike(workflowFile, access, services);
    } catch (error) {
      try { await services.close(); } finally { releaseResetGuard(); }
      throw error;
    }
  }

  const respond = async (req: IncomingMessage, res: ServerResponse) => {
    if (htmlPreviews.serve(req, res)) return;
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Frame-Options", "DENY");
    // Drain rejected bodies without buffering. Destroying at response finish can lose the
    // 413 response (TCP reset on Windows); the server's request timeout still bounds input.
    const hosts = req.rawHeaders.filter((_, index) => index % 2 === 0 && req.rawHeaders[index]!.toLowerCase() === "host");
    if (hosts.length !== 1 || !authorities.has(req.headers.host?.toLowerCase() ?? "")) return json(res, 403, "Host is not allowed.");
    if (!req.url?.startsWith("/") || req.url.startsWith("//")) return json(res, 400, "Invalid request target.");
    let url: URL;
    try {
      const query = requestQuery(req.url);
      url = new URL(req.url, "http://localhost");
      const decoded = decodeURIComponent(url.pathname);
      if (decoded.includes("\0") || decoded.includes("\\") || /%(?:2e|2f|5c|00)/i.test(decoded)) throw new Error();
      for (const name of new Set(query.keys())) if (query.getAll(name).length !== 1) throw new Error();
    } catch { return json(res, 400, "Invalid request path."); }
    const api = url.pathname.startsWith("/api/");
    const media = url.pathname.startsWith("/document/");
    const desktop = req.headers.origin === DESKTOP_ORIGIN;
    if (!requestOriginAllowed(req, origins, api || media, desktop)) return json(res, 403, "Request origin is not allowed.");
    if (desktop) {
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Origin", DESKTOP_ORIGIN);
      // Anonymous CORS media only; no-cors requests retain same-origin CORP.
      if (req.headers["sec-fetch-mode"] === "cors") res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    }
    if (req.method === "OPTIONS") {
      if (!desktop) return json(res, 405, "Method not allowed.");
      const method = req.headers["access-control-request-method"];
      const headers = String(req.headers["access-control-request-headers"] ?? "").toLowerCase().split(",").map(value => value.trim()).filter(Boolean);
      const health = !!options.daemon && url.pathname === "/daemon/health" && !url.search;
      const allowedHeaders = health ? ["x-litzio-protocol"] : ["content-type", "x-litzio-protocol"];
      if (api && options.daemon) allowedHeaders.push(DAEMON_INSTANCE_HEADER);
      if (!method || (health && method !== "GET") || !["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].includes(method) ||
          headers.some(value => !allowedHeaders.includes(value)) || !(api || media || health)) {
        return json(res, 403, "Preflight is not allowed.");
      }
      res.setHeader("Access-Control-Allow-Methods", health ? "GET" : "GET, HEAD, POST, PUT, PATCH, DELETE");
      const names = health ? "X-Litzio-Protocol" : "Content-Type, X-Litzio-Protocol";
      res.setHeader("Access-Control-Allow-Headers", api && options.daemon ? `${names}, ${DAEMON_INSTANCE_HEADER}` : names);
      res.statusCode = 204; res.end(); return;
    }
    const refusal = requestMethodRefusal(req, url.pathname);
    if (refusal) return json(res, ...refusal);
    if (url.pathname === HTML_PREVIEW_API) return htmlPreviews.control(req, res, url.searchParams);
    if (options.daemon && (url.pathname === "/daemon/health" || url.pathname === "/daemon/stop" || url.pathname === "/daemon/plugin-source-folder")) routed.add(res);
    if (options.daemon && await daemonRequest(req, res, url, options.daemon)) return;
    const instanceId = req.headers[DAEMON_INSTANCE_HEADER];
    if (api && instanceId !== undefined && instanceId !== options.daemon?.health.instanceId) {
      return json(res, 409, "The Host connection changed. Reopen the screen on the current Host.");
    }
    if (url.pathname === "/api/app-reset/paths") {
      routed.add(res);
      if (req.method !== "GET" || url.search) return json(res, 405, "Use GET without a query.");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(services.resetPaths)); return;
    }
    // Full filesystem access must not select Vite's checkout-relative development sample.
    if (!access && url.pathname === "/api/document" && req.method === "GET" && !url.searchParams.get("path")?.trim()) {
      routed.add(res); res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ start: true })); return;
    }
    if (media) {
      // User-controlled SVG/HTML must never execute with the application's origin authority.
      res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
    }
    if (url.pathname === "/api/asset") { routed.add(res); return handleAssetRequest(req, res, key, access); }
    if (workflow && url.pathname === WORKFLOW_SPIKE_ROUTE && !url.search) {
      routed.add(res);
      return workflow.respond(req, res);
    }
    if (api || media) {
      routed.add(res);
      return handleDocumentRequest(req, res, () => { routed.delete(res); json(res, 404, "Not found."); }, access, MAX_JSON_BYTES, options.removeFile ?? trashFile, undefined, services);
    }
    if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, "Method not allowed.");
    const response = serveEditorFile(editorDir, url.pathname);
    if (htmlPreviewEnabled && req.socket.localPort) {
      response.headers.set("Content-Security-Policy", SECURITY_HEADERS["Content-Security-Policy"]
        .replace("frame-src 'none'", `frame-src ${htmlPreviewFrameSource(req.socket.localPort)}`));
    }
    if (response.status !== 404) routed.add(res);
    res.statusCode = response.status;
    response.headers.forEach((value, name) => res.setHeader(name, value));
    res.end(req.method === "HEAD" ? undefined : Buffer.from(await response.arrayBuffer()));
  };

  const requests = options.log && requestRecorder(options.log);
  // Responses that reached a known route; others are logged as "(unmatched)", never by their path.
  const routed = new WeakSet<ServerResponse>();
  const server = createServer({ maxHeaderSize: 16 * 1024, headersTimeout: 15_000, requestTimeout: 60_000,
    keepAliveTimeout: 5_000 }, (req, res) => {
    const started = performance.now();
    let failure: { error: unknown } | undefined;
    if (requests) res.once("close", () => requests.record(req, res, performance.now() - started, failure, routed.has(res)));
    const pending = respond(req, res).catch(error => {
      failure = { error };
      if (!res.headersSent) json(res, 500, "The Host could not complete this request.");
      else res.destroy();
    });
    inFlight.add(pending);
    void pending.then(() => inFlight.delete(pending), () => inFlight.delete(pending));
  });
  try { await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => { server.off("error", reject); resolve(); });
  }); } catch (error) { try { await workflow?.close(); await services.close(); } finally { releaseResetGuard(); } throw error; }
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("The HTTP listener has no address.");
  if (loopback(host)) {
    // Share the normalized, already admitted listener origin with the child.
    // Non-loopback listeners do not get an assistant CLI target: granting their
    // bind address would widen both Host authority and browser Origin admission.
    origin = publicOrigin(`http://${authority(host, address.port)}`);
    origins.add(origin);
    origins.add(new URL(`http://localhost:${address.port}`).origin);
  } else {
    // A same-machine proxy may rewrite Host to the loopback upstream address.
    origins.add(new URL(`http://127.0.0.1:${address.port}`).origin);
    origins.add(new URL(`http://[::1]:${address.port}`).origin);
  }
  if (external) origins.add(external);
  for (const origin of origins) authorities.add(new URL(origin).host.toLowerCase());
  // Start the process account lookup without delaying unrelated requests.
  void hostIdentity().catch(() => { /* The next identity request retries. */ });
  let closing: Promise<void> | undefined;
  return {
    server,
    roots: access?.roots ?? [],
    url: external ?? `http://${authority(host, address.port)}`,
    close(): Promise<void> { return closing ??= (async () => {
      try { await workflow?.close(); await services.close(); }
      catch (error) { resetGuard.blockAfterFailedShutdown(); throw error; }
      finally {
        try {
          if (server.listening) {
            const forced = setTimeout(() => server.closeAllConnections(), 5_000);
            forced.unref();
            try { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
            finally { clearTimeout(forced); }
          }
          // Retain the writer lease until accepted handlers have settled, including
          // any filesystem work whose client has already disconnected.
          await Promise.allSettled([...inFlight]);
        } catch (error) { resetGuard.blockAfterFailedShutdown(); throw error; }
        finally { requests?.flush(); releaseResetGuard(); }
      }
    })(); },
  };
}

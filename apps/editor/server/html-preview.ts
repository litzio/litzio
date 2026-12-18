import { randomBytes } from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { accessPath, canonicalFilePath, directFileParent, inside, type FileAccess } from "./file-access.ts";
import { decodeUtf8 } from "@litzio/file-commit";
import { readRequestBody } from "./request-body.ts";
import { DESKTOP_ORIGIN } from "../shared/desktop-origin.ts";
import { htmlPreviewAuthority, isHtmlPreviewFile } from "../shared/html-preview.ts";

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html", ".htm": "text/html", ".css": "text/css",
  ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
  ".csv": "text/csv", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif",
  ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf",
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".mp4": "video/mp4", ".webm": "video/webm",
};
const MAX_BYTES = 25 * 1024 * 1024;
const IDLE_MS = 30 * 60 * 1000;

type Scope = { root: string; directory: string; entry: string; expires: number };

function inspect(root: string, file: string, access: FileAccess) {
  if (root === file || !inside(root, file)) throw new Error("Outside preview folder.");
  for (let current = file; path.relative(root, current); current = path.dirname(current)) {
    if (path.basename(current).startsWith(".") || fs.lstatSync(current).isSymbolicLink()) throw new Error("Hidden file or link.");
  }
  const realRoot = directFileParent(root, access);
  // Resolve both paths the same way so Windows expands 8.3 aliases on both sides.
  if (!realRoot || fs.lstatSync(root).isSymbolicLink() || !inside(realRoot, canonicalFilePath(file))) throw new Error("Outside preview folder.");
  accessPath(file, access);
  const stat = fs.lstatSync(file, { bigint: true });
  if (!stat.isFile()) throw new Error("Preview requires a regular file.");
  return stat;
}

function sameFile(a: fs.BigIntStats, b: fs.BigIntStats): boolean {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs;
}

function reply(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

/** Separate authorities on the existing listener. Preview authorities never reach the app router. */
export function createHtmlPreviews(access: FileAccess, enabled: boolean) {
  const scopes = new Map<string, Scope>();
  const current = (id: string) => {
    const scope = scopes.get(id);
    if (scope && scope.expires > Date.now()) return scope;
    scopes.delete(id);
  };
  return {
    async control(req: IncomingMessage, res: ServerResponse, query: URLSearchParams) {
      if (!enabled) return reply(res, 404, { error: "HTML preview is unavailable on this connection." });
      const port = req.socket.localPort;
      if (!port) return reply(res, 404, { error: "HTML preview is unavailable on this connection." });
      try {
        if (req.method === "POST") {
          const { root, path: requested } = JSON.parse(decodeUtf8(await readRequestBody(req, 16 * 1024)));
          if (typeof root !== "string" || typeof requested !== "string" || !isHtmlPreviewFile(requested)) throw new Error();
          const opened = path.resolve(accessPath(root, access));
          const entry = path.resolve(accessPath(requested, access));
          const directory = path.dirname(entry);
          if (path.dirname(directory) === directory) return reply(res, 400, { error: "Move the HTML file into a folder, then open it again." });
          const stat = inspect(opened, entry, access);
          if (stat.size > MAX_BYTES) return reply(res, 413, { error: "HTML file is too large." });
          for (const id of scopes.keys()) current(id);
          if (scopes.size >= 128) return reply(res, 429, { error: "Too many HTML previews." });
          const id = randomBytes(16).toString("hex");
          scopes.set(id, { root: opened, directory, entry, expires: Date.now() + IDLE_MS });
          return reply(res, 201, { id, url: `http://${id}.localhost:${port}/${encodeURIComponent(path.basename(entry))}`, revision: htmlPreviewRevision(stat) });
        }
        if (req.method === "DELETE") {
          const { id } = JSON.parse(decodeUtf8(await readRequestBody(req, 1024)));
          if (typeof id !== "string") throw new Error();
          scopes.delete(id);
          res.statusCode = 204;
          return res.end();
        }
        if (req.method !== "GET") return reply(res, 405, { error: "Method not allowed." });
        const scope = current(query.get("id") ?? "");
        if (!scope) return reply(res, 404, { error: "This HTML preview has expired." });
        scope.expires = Date.now() + IDLE_MS;
        const stat = inspect(scope.root, scope.entry, access);
        if (stat.size > MAX_BYTES) return reply(res, 413, { error: "HTML file is too large." });
        return reply(res, 200, { revision: htmlPreviewRevision(stat) });
      } catch {
        return reply(res, 400, { error: "The HTML file could not be opened." });
      }
    },
    serve(req: IncomingMessage, res: ServerResponse): boolean {
      const authority = htmlPreviewAuthority.exec(req.headers.host ?? "");
      if (!authority) return false;
      const port = req.socket.localPort;
      const scope = enabled && port === Number(authority[2] ?? 80) ? current(authority[1]!) : undefined;
      // Preview assets are private to their origin, including under development middleware.
      res.removeHeader("Access-Control-Allow-Origin");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      res.setHeader("Content-Security-Policy", `sandbox allow-same-origin allow-scripts allow-forms allow-popups allow-downloads; object-src 'none'; frame-ancestors 'self' http://localhost:${port} http://127.0.0.1:${port} ${DESKTOP_ORIGIN}`);
      if (!scope || req.headers["service-worker"] === "script" || req.headers["sec-fetch-dest"] === "serviceworker") {
        res.statusCode = 404; res.end(); return true;
      }
      if (req.headers.origin !== undefined && req.headers.origin !== `http://${authority[1]}.localhost${port === 80 ? "" : `:${port}`}`) {
        res.statusCode = 403; res.end(); return true;
      }
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.statusCode = 405; res.end(); return true;
      }
      try {
        const raw = req.url?.split("?")[0] ?? "";
        if (!raw.startsWith("/")) throw new Error();
        const segments = raw.slice(1).split("/").map(decodeURIComponent);
        if (segments.some(segment => !segment || segment.startsWith(".") || /[\\/:\x00-\x1f]/.test(segment) || /[ .]$/.test(segment))) throw new Error();
        const file = path.resolve(scope.directory, ...segments);
        if (!inside(scope.directory, file)) throw new Error();
        const mime = TYPES[path.extname(file).toLowerCase()];
        if (!mime) throw new Error();
        const before = inspect(scope.root, file, access);
        if (before.size > MAX_BYTES) { res.statusCode = 413; res.end(); return true; }
        if (req.method === "HEAD") {
          res.setHeader("Content-Type", mime);
          res.end(); return true;
        }
        const descriptor = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
        try {
          if (!sameFile(before, fs.fstatSync(descriptor, { bigint: true }))) throw new Error();
          const bytes = Buffer.alloc(Number(before.size) + 1);
          let length = 0;
          while (length < bytes.length) {
            const count = fs.readSync(descriptor, bytes, length, bytes.length - length, null);
            if (!count) break;
            length += count;
          }
          if (BigInt(length) !== before.size || !sameFile(before, inspect(scope.root, file, access))) throw new Error();
          res.setHeader("Content-Type", mime);
          res.end(bytes.subarray(0, length));
        } finally { fs.closeSync(descriptor); }
      } catch { res.statusCode = 404; res.end(); }
      return true;
    },
  };
}

export function htmlPreviewRevision(stat: fs.BigIntStats): string {
  return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}`;
}

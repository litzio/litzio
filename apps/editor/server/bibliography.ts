import fs from "node:fs";
import path from "node:path";
import { BIBLIOGRAPHY_LIMITS, type BibliographySource } from "@litzio/core";
import { decodeUtf8, textRevision } from "@litzio/file-commit";
import { accessPath, inside, type FileAccess } from "./file-access.ts";
import { documentReadRoot, mediaBoundary } from "./document-path.ts";

/** Read-only dependency I/O shared by CLI and all stateless Hosts.
 * The boundary is the document read root shared with relative media, within the Host's policy.
 * Only the CLI passes an explicit `root`; Hosts never take one from a request. */
export function readBibliographySources(documentPath: string, declarations: readonly string[], access: FileAccess = null, root?: string): BibliographySource[] {
  const document = path.resolve(documentPath);
  let boundary: ReturnType<typeof mediaBoundary>;
  try { boundary = mediaBoundary(accessPath(document, access), access, root ?? documentReadRoot(document, access)); }
  catch { return declarations.map(source => ({ source, status: "error", code: "bibliography-unreadable" })); }
  const admit = (target: string) => {
    if (!inside(boundary.folder, target) || !boundary.containsReal(target)) throw new Error("outside the bibliography boundary");
    return accessPath(target, access);
  };
  let total = 0;
  return declarations.map((source, index): BibliographySource => {
    const error = (code: "bibliography-unreadable" | "bibliography-invalid" | "bibliography-limit" | "bibliography-changed"): BibliographySource => ({ source, status: "error", code });
    if (index >= BIBLIOGRAPHY_LIMITS.files) return error("bibliography-limit");
    // Defense at the I/O boundary as well as Core's declaration admission.
    if (!source.endsWith(".bib") || source.startsWith("/") || /[\\:\u0000-\u001f]/u.test(source)) return error("bibliography-unreadable");
    let fd: number | undefined;
    try {
      const target = admit(path.resolve(path.dirname(document), source));
      const real = fs.realpathSync(target);
      // A FIFO without a writer blocks a plain open; refuse it first and never wait on POSIX.
      if (!fs.statSync(target).isFile()) return error("bibliography-unreadable");
      fd = fs.openSync(target, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0));
      const before = fs.fstatSync(fd, { bigint: true });
      if (!before.isFile()) return error("bibliography-unreadable");
      if (before.size > BIBLIOGRAPHY_LIMITS.fileBytes || BigInt(total) + before.size > BIBLIOGRAPHY_LIMITS.totalBytes) return error("bibliography-limit");
      const buffer = Buffer.alloc(Number(before.size) + 1);
      let length = 0;
      while (length < buffer.length) { const n = fs.readSync(fd, buffer, length, buffer.length - length, null); if (!n) break; length += n; }
      const after = fs.fstatSync(fd, { bigint: true });
      const current = fs.statSync(admit(target), { bigint: true });
      if (BigInt(length) !== before.size || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs ||
          current.dev !== before.dev || current.ino !== before.ino || current.size !== after.size || current.mtimeMs !== after.mtimeMs || current.ctimeMs !== after.ctimeMs || fs.realpathSync(target) !== real) return error("bibliography-changed");
      total += length;
      let text: string;
      try { text = decodeUtf8(buffer.subarray(0, length)); } catch { return error("bibliography-invalid"); }
      return { source, status: "ok", text, revision: textRevision(text) };
    } catch { return error("bibliography-unreadable"); }
    finally { if (fd !== undefined) fs.closeSync(fd); }
  });
}

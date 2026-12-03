import path from "node:path";
import { parse, rewriteDocumentLinks, serialize, updateMediaReferences } from "@litzio/core";
import { preflightFileCommit } from "@litzio/file-commit";
import { figureMediaPath } from "../shared/figure-media-path.ts";
import { resolveMediaPath } from "./document-path.ts";
import { loadDocumentFile } from "./document-reader.ts";
import type { FileAccess } from "./file-access.ts";

export function relativeReference(from: string, documentPath: string, target: string, encode = false): string {
  const segments = path.relative(path.dirname(documentPath), target).split(path.sep);
  const relative = (encode ? segments.map(encodeURIComponent) : segments).join("/") || ".";
  return from.startsWith("./") ? `./${relative}` : relative;
}

/** Plan valid native content before publishing the destination. Host owns all path interpretation. */
export function documentRelocation(root: string, file: string, destination: string, access: FileAccess) {
  let loaded: ReturnType<typeof loadDocumentFile>;
  try { loaded = loadDocumentFile(file, access); }
  catch { return { skipped: true }; }
  const sources = new Set(loaded.document.blocks.flatMap(block => block.block === "figure" ? [block.imageUrl] : []));
  const replacements = [];
  let skipped = false;
  for (const from of sources) {
    const encoded = figureMediaPath(from);
    if (!encoded) continue;
    try {
      const target = resolveMediaPath(encoded, file, access, root);
      const to = relativeReference(from, destination, target);
      // The new document may not exist yet, but its destination folder does.
      resolveMediaPath(figureMediaPath(to)!, destination, access, root);
      if (to !== from) replacements.push({ from, to });
    } catch { skipped = true; }
  }
  const document = parse(loaded.source);
  let linksChanged = false;
  const updated = rewriteDocumentLinks(replacements.length ? updateMediaReferences(document, replacements) : document, url => {
    const suffixStart = url.search(/[?#]/);
    const relative = suffixStart < 0 ? url : url.slice(0, suffixStart);
    const suffix = suffixStart < 0 ? "" : url.slice(suffixStart);
    if (!relative || !figureMediaPath(relative) || /\\|%(?:2f|5c|00)/i.test(relative)) return url;
    let decoded: string;
    try { decoded = decodeURIComponent(relative); }
    catch { return url; }
    if (!figureMediaPath(decoded) || decoded.includes("\0")) return url;
    const target = path.resolve(path.dirname(file), decoded);
    const next = relativeReference(relative, destination, path.relative(target, file) === "" ? destination : target, true) +
      (relative.endsWith("/") ? "/" : "") + suffix;
    if (next !== url) linksChanged = true;
    return next;
  });
  if (!replacements.length && !linksChanged) return { skipped };
  const markdown = serialize(updated);
  preflightFileCommit(file, markdown, loaded.revision);
  return { skipped, change: { markdown, revision: loaded.revision } };
}

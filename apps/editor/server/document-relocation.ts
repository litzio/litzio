import path from "node:path";
import { parse, rewriteDocumentLinks, serialize, updateMediaReferences } from "@litzio/core";
import { preflightFileCommit } from "@litzio/file-commit";
import { figureMediaPath } from "../shared/figure-media-path.ts";
import { resolveDocumentMediaPath, sameReferenceTarget } from "./document-path.ts";
import { loadDocumentFile } from "./document-reader.ts";
import type { FileAccess } from "./file-access.ts";

export function referenceError() {
  return new Error("Cannot preserve image or link references here. Choose another folder or check the references.");
}

/** Validate the locator even when the referenced file has not yet been created. */
export function referenceTarget(relative: string, kind: "image" | "link", document: string, access: FileAccess, creating = false): string {
  try {
    if (kind === "image") {
      const media = figureMediaPath(relative);
      if (!media) throw referenceError();
      return resolveDocumentMediaPath(media, document, access, creating);
    }
    const decoded = decodeURIComponent(relative);
    if (/^[\\/]|\0/.test(decoded) || process.platform === "win32" && /[\\:]/.test(decoded)) throw referenceError();
    const target = path.resolve(path.dirname(document), decoded);
    return access?.resolve(target, true, true) ?? target;
  } catch { throw referenceError(); }
}

export function checkReference(target: string, relative: string, kind: "image" | "link", document: string, access: FileAccess) {
  if (!sameReferenceTarget(target, referenceTarget(relative, kind, document, access, true))) throw referenceError();
}

export function relativeReference(from: string, documentPath: string, target: string, encode = false): string {
  const offset = path.relative(path.dirname(documentPath), target);
  if (path.isAbsolute(offset)) throw referenceError();
  const segments = offset.split(path.sep);
  const relative = (encode ? segments.map(encodeURIComponent) : segments).join("/") || ".";
  return from.startsWith("./") ? `./${relative}` : relative;
}

/** Plan valid native content before publishing the destination. Host owns all path interpretation. */
export function documentRelocation(file: string, destination: string, access: FileAccess) {
  let loaded: ReturnType<typeof loadDocumentFile>;
  try { loaded = loadDocumentFile(file, access); }
  catch { return { skipped: true }; }
  const sources = new Set(loaded.document.blocks.flatMap(block => block.block === "figure" ? [block.imageUrl] : []));
  const replacements = [];
  let skipped = false;
  for (const from of sources) {
    if (!figureMediaPath(from)) continue;
    let target: string;
    try { target = referenceTarget(from, "image", file, access); }
    catch { skipped = true; continue; }
    const to = relativeReference(from, destination, target);
    checkReference(target, to, "image", destination, access);
    if (to !== from) replacements.push({ from, to });
  }
  const document = parse(loaded.source);
  let linksChanged = false;
  const updated = rewriteDocumentLinks(replacements.length ? updateMediaReferences(document, replacements) : document, url => {
    const suffixStart = url.search(/[?#]/);
    const relative = suffixStart < 0 ? url : url.slice(0, suffixStart);
    const suffix = suffixStart < 0 ? "" : url.slice(suffixStart);
    if (!relative || !figureMediaPath(relative)) return url;
    const original = referenceTarget(relative, "link", file, access);
    const target = sameReferenceTarget(original, file) ? destination : original;
    const to = relativeReference(relative, destination, target, true) + (relative.endsWith("/") ? "/" : "");
    checkReference(target, to, "link", destination, access);
    const next = to + suffix;
    if (next !== url) linksChanged = true;
    return next;
  });
  if (!replacements.length && !linksChanged) return { skipped };
  const markdown = serialize(updated);
  preflightFileCommit(file, markdown, loaded.revision);
  return { skipped, change: { markdown, revision: loaded.revision } };
}

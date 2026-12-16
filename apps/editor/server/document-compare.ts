import { compareDocuments, getEditableDocument, parse } from "@litzio/core";
import { textRevision } from "@litzio/file-commit";
import type { CompareResult } from "../shared/document-protocol.ts";

/** Read-only source snapshots, no file access, session, or persistent receipt. */

export function executeCompareOperation(input: unknown): CompareResult {
  if (!input || typeof input !== "object" || !("before" in input) || !("after" in input) || typeof input.before !== "string" || typeof input.after !== "string") throw new Error("before and after source strings are required");
  if (input.before.length + input.after.length > 1000000) throw new Error("Visual comparison exceeds 1000000 characters. Use source comparison.");
  const before = parse(input.before), after = parse(input.after);
  return { ...compareDocuments(before, after), before: getEditableDocument(before), after: getEditableDocument(after),
    receipt: { beforeRevision: textRevision(input.before), afterRevision: textRevision(input.after) } };
}

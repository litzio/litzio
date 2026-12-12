/** Saved files on this PC only; no Host connection or unsaved Editor state. */
import path from "node:path";
import { timeseriesPresetSchema } from "./timeseries-preset.ts";
import type { PluginManifest } from "./index.ts";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { parse, serializeChangeWithReadback, type Document } from "@litzio/core";
import { assertUnicode, decodeUtf8, textRevision, commitFile, FileChangedError } from "@litzio/file-commit";
export { FileChangedError } from "@litzio/file-commit";

export function readTimeseriesPresets(directory: string, manifest: PluginManifest) {
  return manifest.contributes.timeseriesPresets.map(({ id, label, file }) => {
    const root = realpathSync(directory);
    const target = realpathSync(path.resolve(root, file));
    const relative = path.relative(root, target);
    if (path.isAbsolute(relative) || relative.startsWith(".." + path.sep) || !statSync(target).isFile()) {
      throw new Error("Expected a preset file inside the plugin directory");
    }
    const { source, revision } = readSource(target);
    return { plugin: manifest.id, pluginName: manifest.name, id, label, revision, preset: timeseriesPresetSchema.parse(JSON.parse(source)) };
  });
}

function readSource(file: string): { revision: string; source: string } {
  assertUnicode(file);
  const source = decodeUtf8(readFileSync(file));
  return { revision: textRevision(source), source };
}

export function readDocument(file: string): { revision: string; document: Document } {
  const { source, revision } = readSource(file);
  return { revision, document: parse(source) };
}

/** Reconcile and validate through Core, then replace through revision-checked file-commit. */
export function writeDocument(file: string, document: Document, expectedRevision: string): { revision: string; document: Document } {
  const original = readSource(file);
  if (original.revision !== expectedRevision) throw new FileChangedError(file);
  const { markdown, document: readback } = serializeChangeWithReadback(parse(original.source), () => document);
  commitFile(file, markdown, expectedRevision);
  // Existing handlers may return the receipt directly across a JSON schema boundary.
  return Object.defineProperty({ revision: textRevision(markdown), document: readback }, "document", { enumerable: false });
}

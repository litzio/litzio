import { lstatSync, readFileSync } from "node:fs";
import path from "node:path";
import { commitFile, createFile, textRevision } from "@litzio/file-commit";
import { fileActionMatchDepth } from "../shared/plugin-file-actions.ts";
import { SeriesError, sourceRevision } from "./timeseries-cache.ts";
import type { Reader } from "./timeseries-reader.ts";

type Choice = { definition: string; definitionRevision: string; digest: string };
type Table = { logs: Record<string, Choice & { revision: string }>; last: Record<string, Choice> };

function load(directory: string) {
  const table = path.join(path.dirname(directory), "timeseries-definitions.json");
  const stat = lstatSync(table, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) throw new Error("Invalid definition table");
  const text = stat && readFileSync(table, "utf8");
  let data: Table = { logs: {}, last: {} };
  if (text !== undefined) {
    try { data = JSON.parse(text); }
    catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      // Allow an explicit choice without overwriting the damaged table.
      return { data, warning: "invalid-json" as const };
    }
  }
  return { data, save() {
    const next = JSON.stringify(data) + "\n";
    if (text === undefined) createFile(table, next);
    else commitFile(table, next, textRevision(text));
  } };
}

export function rememberedReaders(directory: string, file: string) {
  const { logs } = load(directory).data;
  // Keys are JSON pairs. Skip unrelated logs without decoding their paths again.
  const prefix = `[${JSON.stringify(file)},`;
  return new Set(Object.keys(logs).filter(key => key.startsWith(prefix))
    .map(key => (JSON.parse(key) as [string, string])[1]));
}

export function definitions(directory: string, reader: Reader, file: string, revision: string, resolve: (value: string) => string) {
  const { operation, definitionExtension } = reader.declaration;
  const key = JSON.stringify([file, operation]);
  function select(value: string): Choice {
    const definition = resolve(value);
    if (!definitionExtension || !fileActionMatchDepth({ extensions: [definitionExtension] }, definition)) {
      throw new SeriesError("definition", "정의 파일 확장자를 확인하세요.");
    }
    return { definition, definitionRevision: sourceRevision(definition).revision, digest: reader.digest };
  }
  return {
    select,
    warning: () => load(directory).warning,
    lookup() {
      const { data } = load(directory);
      const log = data.logs[key], choice = log ?? data.last[operation];
      if (!choice) return {};
      if (log && log.revision !== revision) return { reason: "source-changed" };
      if (choice.digest !== reader.digest) return { reason: "reader-changed" };
      try {
        const { definition, definitionRevision } = select(choice.definition);
        if (definitionRevision !== choice.definitionRevision) return { reason: "definition-changed" };
        return log ? { definition, definitionRevision } : { candidate: definition, definitionRevision };
      } catch { return { reason: "definition-unavailable" }; }
    },
    remember(choice: Choice) {
      const { data, save, warning } = load(directory);
      if (warning) return warning;
      const matches = (saved?: Choice) => saved?.definitionRevision === choice.definitionRevision && saved.digest === choice.digest;
      if (data.logs[key]?.revision === revision && matches(data.logs[key]) && matches(data.last[operation])) return;
      data.logs[key] = { ...choice, revision };
      data.last[operation] = choice;
      save();
    },
    forget() {
      const { data, save } = load(directory);
      const log = data.logs[key];
      if (!log || !save) return;
      if (data.last[operation]?.definition === log.definition) delete data.last[operation];
      delete data.logs[key];
      save();
    },
  };
}

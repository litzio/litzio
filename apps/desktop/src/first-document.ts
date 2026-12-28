import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { assertUnicode } from "@litzio/file-commit";
import { prepareSampleDocuments } from "../../editor/server/sample-documents.ts";
import type { SampleAvailability } from "../../editor/shared/document-protocol.ts";
import type { ExplorerRequest } from "../../editor/shared/desktop-bridge.ts";

const OPEN_FOLDER = "--open-folder=";
const OPEN_FILE = "--open-plugin-file=";
const id = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;

export function isExplorerRequest(value: unknown): value is ExplorerRequest {
  if (typeof value === "string") return path.isAbsolute(value);
  const item = value as Partial<Exclude<ExplorerRequest, string>> | null;
  return typeof item?.plugin === "string" && id.test(item.plugin) && typeof item.actionId === "string" &&
    id.test(item.actionId) && typeof item.path === "string" && path.isAbsolute(item.path);
}

/** Resolve before taking the single-instance lock. Only the Host reads the requested paths. */
export function explorerArguments(args: string[], cwd: string, onWarning: (message: string) => void = console.error, paths: Pick<path.PlatformPath, "resolve"> = path): ExplorerRequest[] {
  const requests: ExplorerRequest[] = [];
  for (const value of args) {
    // Keep every colon after the two IDs (including a drive letter).
    const file = value.startsWith(OPEN_FILE) && /^([^:]+):([^:]+):(.+)$/.exec(value.slice(OPEN_FILE.length));
    const target = file ? file[3] : value.startsWith(OPEN_FOLDER) ? value.slice(OPEN_FOLDER.length) : "";
    if (!target || target.includes("\0") || (file && (!id.test(file[1]) || !id.test(file[2])))) continue;
    try { assertUnicode(target); }
    catch (error) {
      onWarning(`Ignoring ${file ? "file" : "folder"} to open: ${(error as Error).message}`);
      continue;
    }
    const resolved = paths.resolve(cwd, target);
    requests.push(file ? { plugin: file[1], actionId: file[2], path: resolved } : resolved);
  }
  return requests;
}

type FirstDocument = { document?: string } & SampleAvailability;

/**
 * A `.md` or `.txt` argument (opening a file with the app) opens. Otherwise nothing opens until the user
 * chooses; a writable copy of the sample document is offered.
 */
export function firstDocument(args: string[], userData: string, appRoot: string, onWarning: (message: string) => void = console.error, version = "development"): FirstDocument {
  const argument = args.find((value) => {
    if (value.startsWith(OPEN_FOLDER) || value.startsWith(OPEN_FILE) || !/\.(md|txt)$/i.test(value)) return false;
    try { assertUnicode(value); }
    catch (error) {
      onWarning(`Ignoring start-up document: ${(error as Error).message}`);
      return false;
    }
    return existsSync(value) && statSync(value).isFile();
  });
  const sampleAvailability = prepareSampleDocuments(path.join(appRoot, "sample"), path.join(userData, `samples-${encodeURIComponent(version)}`), onWarning, true);
  return { ...(argument ? { document: path.resolve(argument) } : {}), ...sampleAvailability };
}

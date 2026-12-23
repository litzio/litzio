import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { assertUnicode } from "@litzio/file-commit";
import { prepareSampleDocuments } from "../../editor/server/sample-documents.ts";
import type { SampleAvailability } from "../../editor/shared/document-protocol.ts";
const OPEN_FOLDER = "--open-folder=";

/**
 * Absolute paths of the `--open-folder=<path>` arguments, in order. File Explorer's folder menu passes
 * `<folder>\.` so that a drive root cannot end in a backslash that escapes the closing quote.
 * The folder itself is not read here: the Host lists or refuses it.
 */
export function folderArguments(args: string[], cwd: string, onWarning: (message: string) => void = console.error, paths: Pick<path.PlatformPath, "resolve"> = path): string[] {
  return args.flatMap(value => {
    const folder = value.startsWith(OPEN_FOLDER) ? value.slice(OPEN_FOLDER.length) : "";
    if (!folder) return [];
    try { assertUnicode(folder); }
    catch (error) {
      onWarning(`Ignoring folder to open: ${(error as Error).message}`);
      return [];
    }
    return [paths.resolve(cwd, folder)];
  });
}

type FirstDocument = { document?: string } & SampleAvailability;

/**
 * A `.md` or `.txt` argument (opening a file with the app) opens. Otherwise nothing opens until the user
 * chooses; a writable copy of the sample document is offered.
 */
export function firstDocument(args: string[], userData: string, appRoot: string, onWarning: (message: string) => void = console.error, version = "development"): FirstDocument {
  const argument = args.find((value) => {
    if (value.startsWith(OPEN_FOLDER) || !/\.(md|txt)$/i.test(value)) return false;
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

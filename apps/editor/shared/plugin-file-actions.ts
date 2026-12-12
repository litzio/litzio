import type { FileActionContribution } from "@litzio/plugin-sdk";

/** Number of dot-separated segments in the most specific extension matching `path`, or 0. */
export function fileActionMatchDepth(action: Pick<FileActionContribution, "extensions">, path: string): number {
  const name = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1).toLowerCase();
  let best = 0;
  for (const extension of action.extensions) {
    if (name.length > extension.length && name.endsWith(extension)) {
      const depth = extension.split(".").length - 1;
      if (depth > best) best = depth;
    }
  }
  return best;
}

export function matchesFileAction(action: FileActionContribution, path: string): boolean {
  return fileActionMatchDepth(action, path) > 0;
}

import fs from "node:fs";
import { lstat } from "node:fs/promises";
import path from "node:path";

export type EntryKind = "folder" | "file" | undefined;
type Kinds = Pick<fs.Stats, "isDirectory" | "isFile">;

// A real symlink or junction is neither a directory nor a file to lstat, so it stays undefined.
const kindOf = (item: Kinds): EntryKind => item.isDirectory() ? "folder" : item.isFile() ? "file" : undefined;

/**
 * The kind of one directory entry; undefined for links, special files and entries that cannot be read.
 * On Windows a Dirent reports every reparse point as a link, including OneDrive folders and files.
 * Only entries the Dirent leaves undecided cost an lstat, which tells them from real links.
 */
export function entryKind(folder: string, entry: fs.Dirent): EntryKind {
  const kind = kindOf(entry);
  if (kind) return kind;
  try { return kindOf(fs.lstatSync(path.join(folder, entry.name))); }
  catch { return undefined; }
}

/**
 * `entryKind` for callers that must not block the daemon. Only a vanished entry is undefined:
 * folder arrivals forget absent files, so any other failure is thrown, not reported as absence.
 */
export async function entryKindAsync(folder: string, entry: fs.Dirent): Promise<EntryKind> {
  const kind = kindOf(entry);
  if (kind) return kind;
  try { return kindOf(await lstat(path.join(folder, entry.name))); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

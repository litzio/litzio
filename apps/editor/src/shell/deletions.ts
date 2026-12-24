import { useReducer, useState } from "react";
import type { FolderEntry, FolderResponse } from "../../shared/document-protocol.ts";
import { containsFolder, folderChain } from "./folder-tree.ts";

type DeletionFailure = { readonly id: number; readonly path: string; readonly name: string; readonly message: string };

// A browser keeps at most six connections to one Host. Later deletions wait their turn so Save and Open still get one.
const MAX_REQUESTS = 3;

/**
 * A path roughly as Windows compares it, for paths that did not come from the Explorer listing. A match only refuses or
 * pauses, so all letter case folds here; [openTabSpelling] joins two paths into one file and folds only ASCII.
 */
const comparable = (path: string) => /^(?:[A-Za-z]:|[\\/]{2})/.test(path) ? path.replaceAll("/", "\\").toLowerCase() : path;

/** Whether only a Windows Host reads `path` as the item or something inside it. The text alone does not prove it is that file. */
export const spelledDifferently = (item: string, path: string) =>
  containsFolder(comparable(item), comparable(path)) && !containsFolder(item, path);

/**
 * The Explorer items this window is deleting, from the confirmation until the Host replies. Only these items and
 * their open tabs are locked; the window's other work goes on.
 * Every question reads the current list, so a handler asks before the change has rendered.
 */
export function createDeletions(onChange: () => void) {
  let pending: readonly FolderEntry[] = [];
  let failures: readonly DeletionFailure[] = [];
  let nextFailure = 0;
  let active = 0;
  const waiting: (() => void)[] = [];

  const blocks = (path: string) => pending.some(item => containsFolder(comparable(item.path), comparable(path)));
  return {
    pending: () => pending,
    /** The last failure of each item, until it is deleted again. */
    failures: () => failures,
    start(entry: FolderEntry): void {
      pending = [...pending, entry];
      failures = failures.filter(failure => failure.path !== entry.path);
      onChange();
    },
    finish(entry: FolderEntry, failure?: string): void {
      pending = pending.filter(item => item !== entry);
      if (failure !== undefined) failures = [...failures, { id: ++nextFailure, path: entry.path, name: entry.name, message: failure }];
      onChange();
    },
    /** The item itself or something inside it, spelled as the Explorer lists it: its row or an open tab. */
    holds: (path: string): boolean => pending.some(item => containsFolder(item.path, path)),
    /** Whether a file at `path` may not be opened, created or changed now; links and commands spell paths freely. */
    blocks,
    /** The same item, one inside it, or a folder holding it cannot be deleted at the same time. */
    overlaps: (path: string): boolean => blocks(path) || pending.some(item => containsFolder(comparable(path), comparable(item.path))),
    /** A listing read while the Host moves the item can already miss it. Its row stays until the reply. */
    keepListed(listing: FolderResponse): FolderResponse {
      const missing = pending.filter(item => folderChain(listing.root, item.path).at(-1) === listing.path &&
        !listing.entries.some(entry => entry.path === item.path));
      return missing.length ? { ...listing, entries: [...listing.entries, ...missing] } : listing;
    },
    async send<T>(request: () => Promise<T>): Promise<T> {
      if (active < MAX_REQUESTS) active++;
      else await new Promise<void>(resolve => waiting.push(resolve));
      try { return await request(); }
      finally {
        const next = waiting.shift();
        if (next) next(); else active--;
      }
    },
  };
}
export type Deletions = ReturnType<typeof createDeletions>;

export function useDeletions(): Deletions {
  const [, render] = useReducer((version: number) => version + 1, 0);
  const [deletions] = useState(() => createDeletions(render));
  return deletions;
}

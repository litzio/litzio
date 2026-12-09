import type { FolderEntry } from "../../shared/document-protocol.ts";

export const EXPLORER_SORTS = ["name", "type", "modifiedAt"] as const;
export type ExplorerSort = typeof EXPLORER_SORTS[number];

/** Sort siblings for display without changing the Host listing. */
export function sortExplorerEntries(entries: readonly FolderEntry[], sort: ExplorerSort, names: Intl.Collator): FolderEntry[] {
  const { locale } = names.resolvedOptions();
  return [...entries].sort((a, b) => {
    if (a.kind === "folder" || b.kind === "folder") {
      if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
    } else if (sort === "type") {
      const left = fileExtension(a.name);
      const right = fileExtension(b.name);
      if (left !== right) {
        if (!left) return 1;
        if (!right) return -1;
        return left.localeCompare(right, locale) || (left < right ? -1 : 1);
      }
    } else if (sort === "modifiedAt") {
      // Host timestamps are UTC ISO strings; an absent date sorts last.
      const order = (b.modifiedAt ?? "").localeCompare(a.modifiedAt ?? "");
      if (order) return order;
    }
    return names.compare(a.name, b.name);
  });
}

function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

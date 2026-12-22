import type { FolderTreeState } from "./folder-tree.ts";
import { splitDocumentPath } from "./document-path.ts";
import type { NewDestination } from "./NewDialog.tsx";

/** The save window's favorites: unique opened folder roots, in opened order, named by their folder. */
export function newFavorites(trees: readonly FolderTreeState[]): NewDestination[] {
  const seen = new Set<string>();
  return trees.filter(tree => {
    if (seen.has(tree.root)) return false;
    seen.add(tree.root);
    return true;
  }).map(tree => ({ path: tree.root, label: splitDocumentPath(tree.root).name || tree.root }));
}

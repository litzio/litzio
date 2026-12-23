import { createContext, useContext, useMemo } from "react";
import type { HostClient } from "../host-client.ts";
import type { FolderTreeState } from "./folder-tree.ts";
import { splitDocumentPath } from "./document-path.ts";

/** Folders every folder window lists beside the starting places. The paths belong to the Host at `host`. */
export type PickerFolders = {
  host: string;
  /** Opened folder roots. The Host has listed each of them. */
  favorites: { path: string; label: string }[];
  /** Recent folders inside `allowedRoots`. */
  recent: string[];
  /** The Host's own boundary, when it has one. */
  allowedRoots?: string[];
};

/** App provides it once for every folder window it draws, so no caller passes these lists. */
export const PickerFoldersContext = createContext<PickerFolders | undefined>(undefined);
const NO_FOLDERS: Omit<PickerFolders, "host"> = { favorites: [], recent: [] };

/** The lists for a window on `client`; none when they belong to another Host. A favorite is not repeated as recent. */
export function usePickerFolders(open: boolean, client: HostClient): Omit<PickerFolders, "host"> {
  const folders = useContext(PickerFoldersContext);
  if (open && !folders) throw new Error("A folder window needs PickerFoldersContext.");
  return useMemo(() => {
    if (folders?.host !== client.url("/")) return NO_FOLDERS;
    const favorites = new Set(folders.favorites.map(favorite => favorite.path));
    return { ...folders, recent: folders.recent.filter(folder => !favorites.has(folder)) };
  }, [folders, client]);
}

/** Unique opened folder roots, in opened order, named by their folder. */
export function pickerFavorites(trees: readonly Pick<FolderTreeState, "root">[]): PickerFolders["favorites"] {
  return [...new Set(trees.map(tree => tree.root))].map(root => ({ path: root, label: splitDocumentPath(root).name || root }));
}

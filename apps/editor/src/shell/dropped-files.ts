import { i18n } from "../i18n.ts";
import { openedFolderSpelling, isScreenPath } from "../views/screen-path.ts";
import { splitDocumentPath } from "./document-path.ts";
import type { PickerListing } from "./folder-requests.ts";

/** A file or folder dropped from another program. `path` is empty when unknown: in a browser, or for an item not on disk. */
export type DroppedFile = { file: File; folder: boolean; path: string };

/** Reads the dropped items; they are available only while the drop event runs. */
export function droppedFiles(data: DataTransfer): DroppedFile[] {
  return [...data.items].flatMap(item => {
    const file = item.kind === "file" ? item.getAsFile() : null;
    return file ? [{ file, folder: !!item.webkitGetAsEntry()?.isDirectory, path: window.litzioDesktop?.pathForFile?.(file) ?? "" }] : [];
  });
}

/**
 * Finds a dropped file in the listing "Add file" would show, inside `roots` when the access is limited to them, and
 * returns the Host's path. Throws the reason when "Add file" could not choose it. `browse` may share listings.
 */
export async function listedFile(path: string, roots: readonly string[] | undefined, browse: (folder: string) => Promise<PickerListing>): Promise<string> {
  const file = roots ? openedFolderSpelling(path, roots) : path;
  if (roots && !isScreenPath(file, roots)) throw new Error("Only files in favorite folders can be added.");
  const { directory, name } = splitDocumentPath(file);
  const entry = (await browse(directory)).entries.find(entry => entry.name === name);
  if (!entry) throw new Error("The file is hidden, a link or no longer there.");
  if (entry.kind === "folder") throw new Error("Folders cannot be added.");
  return entry.path;
}

/** Names the files that were not added, once per reason. */
export function refusedFilesText(refused: readonly { name: string; reason: string }[]): string {
  const reasons = [...new Set(refused.map(({ reason }) => reason))];
  return [i18n.t("Files not added:"), ...reasons.map(reason =>
    `${refused.filter(file => file.reason === reason).map(file => file.name).join(", ")}: ${i18n.t(reason, { defaultValue: reason })}`)].join("\n");
}

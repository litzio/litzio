/** Host path spelling helpers for image rename's reference folder. The Host decides membership by
 * file identity; these only choose the folders to offer and which drafts and detached windows to check. */
function split(value: string): { prefix: string; parts: string[]; windows: boolean } {
  const unc = /^[\\/]{2}[^\\/]+[\\/][^\\/]+/.exec(value)?.[0];
  const drive = /^[A-Za-z]:/.exec(value)?.[0];
  const prefix = unc ?? drive ?? "";
  const parts: string[] = [];
  for (const part of value.slice(prefix.length).split(/[\\/]+/)) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop(); else parts.push(part);
  }
  return { prefix, parts, windows: !!unc || !!drive || value.includes("\\") };
}

/** Resolve `.` and `..` segments, as `D/docs/../assets/x.png` from a Figure URL. */
export function normalizeHostPath(value: string): string {
  const { prefix, parts, windows } = split(value);
  const separator = windows ? "\\" : "/";
  return (prefix ? prefix.replace(/[\\/]/g, separator) : "") + separator + parts.join(separator);
}

function key(value: string): string[] {
  const { prefix, parts, windows } = split(value);
  return [prefix.replace(/[\\/]/g, "\\"), ...parts].map(part => windows ? part.toLowerCase() : part);
}

/** Whether `target` is `folder` itself (when `orSame`) or inside it. */
export function insideFolder(folder: string, target: string, orSame = false): boolean {
  const outer = key(folder), inner = key(target);
  return (inner.length > outer.length || orSame && inner.length === outer.length) && outer.every((part, index) => part === inner[index]);
}

/** Whether a document moved to another window has unsaved work below the checked folder. The image
 * rename or move then asks the user to save it or return it first, as its draft cannot be rewritten here. */
export function detachedReferenceDraft(folder: string, windows: Iterable<{ moved: boolean; path?: string; pending(): boolean }>): boolean {
  for (const item of windows) if (item.moved && item.path && insideFolder(folder, item.path) && item.pending()) return true;
  return false;
}

/** The default folder, then each folder holding the image below the volume or share root and inside an allowed Root. */
export function referenceFolderChoices(start: string, image: string, allowedRoots?: readonly string[]): string[] {
  // A volume or share root is never offered, not even as the default.
  const choices = split(start).parts.length ? [normalizeHostPath(start)] : [];
  const { prefix, parts } = split(image);
  for (let length = parts.length - 1; length > 0; length -= 1) {
    const folder = normalizeHostPath(`${prefix}/${parts.slice(0, length).join("/")}`);
    if (allowedRoots && !allowedRoots.some(root => insideFolder(root, folder, true))) break;
    if (!choices.some(choice => insideFolder(choice, folder, true) && insideFolder(folder, choice, true))) choices.push(folder);
  }
  return choices;
}

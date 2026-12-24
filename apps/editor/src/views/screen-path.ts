/** UI scope only. The Host still resolves real paths and enforces its filesystem boundary. */
export function isScreenPath(path: string, roots: readonly string[], allowRoot = false): boolean {
  if (typeof path !== "string") return false;
  const value = path.replaceAll("\\", "/").replace(/\/$/, "");
  if (!value || value.split("/").some(part => part === "." || part === "..")) return false;
  return roots.some(root => {
    const base = root.replaceAll("\\", "/").replace(/\/$/, "");
    return allowRoot && value === base || value.startsWith(base + "/");
  });
}

/** A screen path written with its opened folder's separator, so it compares as text with Host-resolved paths. */
export function screenPathSpelling(path: string, roots: readonly string[]): string {
  const separator = roots.find(root => isScreenPath(path, [root]))?.includes("\\") ? "\\" : "/";
  return path.replace(/[\\/]+$/, "").replace(/[\\/]/g, separator);
}

/**
 * A file path a plugin screen hands to Litzio, or `undefined` when it is not an absolute Host file path. A drive or UNC
 * path accepts both separators and is spelled with `\`; a path starting with `/` splits on `/` only, keeping a `\`
 * as part of a name (a POSIX Host allows it). Either refuses `.`/`..` segments under both separators, since a path whose
 * meaning depends on the Host's separator cannot be spelled without possibly naming another file. This checks the form
 * only; the Host applies its file policy (`--root`, allowed roots, a link's real destination) when the file is read or
 * sent as context.
 */
export function hostFilePath(path: unknown): string | undefined {
  if (typeof path !== "string" || /[\u0000-\u001f]/.test(path)) return undefined;
  const drive = /^[A-Za-z]:[\\/]/.test(path), unc = /^[\\/]{2}[^\\/]/.test(path);
  if (!drive && !unc && !path.startsWith("/")) return undefined;
  if (path.split(/[\\/]/).some(part => part === "." || part === "..")) return undefined;
  const parts = path.split(drive || unc ? /[\\/]+/ : /\/+/).filter(Boolean);
  if (parts.length < (unc ? 3 : drive ? 2 : 1)) return undefined;
  if (!drive && !unc) return "/" + parts.join("/");
  if (parts.some((part, index) => part.includes(":") && !(drive && index === 0) || part === "?")) return undefined;
  return (unc ? "\\\\" : "") + parts.join("\\");
}

/**
 * `path` spelled as an open tab's file when the two differ only by ASCII letter case in a drive or UNC path, which a
 * Windows Host treats as the same file, so the file is not opened in a second tab and keeps its Explorer rename
 * tracking. Other characters must match exactly: Windows can keep `k` and KELVIN SIGN (U+212A) as distinct names.
 */
export function openTabSpelling(path: string, open: readonly (string | undefined)[]): string {
  if (!/^(?:[A-Za-z]:|\\\\)/.test(path)) return path;
  const key = asciiLower(path);
  return open.find(other => other !== undefined && asciiLower(other) === key) ?? path;
}

/**
 * A Host-resolved `path` spelled under the outermost opened folder whose path is its prefix up to ASCII letter case,
 * as [openTabSpelling] compares, so the file keeps the context of a folder opened with a different spelling.
 */
export function openedFolderSpelling(path: string, roots: readonly string[]): string {
  const root = roots.map(root => root.replace(/[\\/]$/, ""))
    .filter(root => /[\\/]/.test(path.charAt(root.length)) && openTabSpelling(path.slice(0, root.length), [root]) === root)
    .sort((a, b) => a.length - b.length)[0];
  return root === undefined ? path : root + path.slice(root.length);
}

export function asciiLower(value: string): string {
  return value.replace(/[A-Z]/g, letter => letter.toLowerCase());
}

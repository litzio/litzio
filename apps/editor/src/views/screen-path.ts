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
 * A file path a plugin screen hands to Litzio, spelled with its Host form's one separator, or `undefined` when it is
 * not an absolute Host file path (drive, UNC or POSIX) without `.`/`..` segments. This checks the form only; the Host
 * applies its file policy (`--root`, allowed roots, a link's real destination) when the file is read or sent as context.
 */
export function hostFilePath(path: unknown): string | undefined {
  if (typeof path !== "string" || /[\u0000-\u001f]/.test(path)) return undefined;
  const drive = /^[A-Za-z]:[\\/]/.test(path), unc = /^[\\/]{2}[^\\/]/.test(path);
  if (!drive && !unc && !path.startsWith("/")) return undefined;
  const parts = path.split(/[\\/]+/).filter(Boolean);
  if (parts.some(part => part === "." || part === "..") || parts.length < (unc ? 3 : drive ? 2 : 1)) return undefined;
  if (!drive && !unc) return "/" + parts.join("/");
  if (parts.some((part, index) => part.includes(":") && !(drive && index === 0) || part === "?")) return undefined;
  return (unc ? "\\\\" : "") + parts.join("\\");
}

/**
 * `path` spelled as an open tab's file when the two differ only by case in a drive or UNC path, which a Windows Host
 * treats as the same file, so the file is not opened in a second tab and keeps its Explorer rename tracking.
 */
export function openTabSpelling(path: string, open: readonly (string | undefined)[]): string {
  if (!/^(?:[A-Za-z]:|\\\\)/.test(path)) return path;
  const key = path.toLowerCase();
  return open.find(other => other !== undefined && other.toLowerCase() === key) ?? path;
}

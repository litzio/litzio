import fs from "node:fs";
import { realpath as realPathAsync, stat as statAsync } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileIdentity } from "../shared/file-operations.ts";
import { assertUnicode } from "@litzio/file-commit";

/** An explicit local Host policy; only the HTTP Host requires RootAccess. */
export const LOCAL_FILE_ACCESS = null;
export type FileAccess = RootAccess | typeof LOCAL_FILE_ACCESS;

export class FileAccessError extends Error {
  readonly status = 403;
  constructor(message = "Path is outside the allowed folders.") { super(message); }
}

export function inside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function locator(value: string): string {
  if (typeof value !== "string" || !value.trim() || value.includes("\0") ||
      /^\\\\[?.]\\/.test(value) || /^[a-z]:(?![\\/])/i.test(value) ||
      (process.platform === "win32" ? value.replace(/^[a-z]:/i, "").includes(":") : /^[a-z]:|^\\\\/i.test(value))) {
    throw new FileAccessError("Invalid file path.");
  }
  assertUnicode(value);
  return path.resolve(value.trim());
}

/** Compare Windows 8.3 locators and canonical paths in the same pinned boundary. */
function realPath(value: string): string {
  return process.platform === "win32" ? fs.realpathSync.native(value) : fs.realpathSync(value);
}

/** Filesystem-provided spelling, including Windows aliases without Unicode case folding.
 * A new leaf retains its requested spelling beneath its real existing parent.
 */
export function canonicalFilePath(value: string, create = false): string {
  try { return realPath(value); }
  catch (error) {
    if (!create || (error as NodeJS.ErrnoException).code !== "ENOENT" || fs.lstatSync(value, { throwIfNoEntry: false })) throw error;
    return path.join(realPath(path.dirname(value)), path.basename(value));
  }
}

/** The real path of the nearest existing ancestor. */
function realParent(target: string): string {
  for (let folder = path.dirname(target); ; folder = path.dirname(folder)) {
    try { return realPath(folder); }
    catch (error) { if (path.dirname(folder) === folder) throw error; }
  }
}

type RootEntry = { path: string; real: string; dev: bigint; ino: bigint };

/**
 * `target` is `root` or beneath it, and the prefix matching `root` is the pinned root directory.
 * Windows path comparison lowercases in JavaScript, which equates names NTFS keeps distinct
 * (KELVIN SIGN and "k"), so the matching prefix is also compared by filesystem identity.
 */
function within(entry: RootEntry, root: string, target: string): boolean {
  if (!inside(root, target)) return false;
  let folder = target;
  while (path.relative(root, folder) && path.dirname(folder) !== folder) folder = path.dirname(folder);
  try {
    const stat = fs.statSync(folder, { bigint: true });
    return stat.dev === entry.dev && stat.ino === entry.ino;
  } catch { return false; } // A missing look-alike prefix is outside, not a file error.
}

/** Fixed operator roots, not the folder currently selected in the Editor. */
export class RootAccess {
  readonly roots: readonly string[];
  private readonly entries: readonly RootEntry[];

  /** Existing folders on a share must be checked without blocking the Host event loop. */
  async resolveDirectory(value: string): Promise<string> {
    const target = locator(value);
    if (!this.entries.some(entry => inside(entry.path, target) || inside(entry.real, target))) throw new FileAccessError();
    for (const entry of this.entries) {
      const real = await realPathAsync(entry.path);
      const stat = await statAsync(real, { bigint: true });
      if (real !== entry.real || stat.dev !== entry.dev || stat.ino !== entry.ino || !stat.isDirectory()) {
        throw new FileAccessError("An allowed folder changed or is unavailable. Restart the Host after checking its roots.");
      }
    }
    const real = await realPathAsync(target);
    for (const entry of this.entries) {
      if (!inside(entry.real, real)) continue;
      let prefix = real;
      while (path.relative(entry.real, prefix) && path.dirname(prefix) !== prefix) prefix = path.dirname(prefix);
      const stat = await statAsync(prefix, { bigint: true });
      if (stat.dev === entry.dev && stat.ino === entry.ino && (await statAsync(real)).isDirectory()) return real;
    }
    throw new FileAccessError();
  }

  constructor(roots: readonly string[]) {
    if (!roots.length) throw new Error("At least one --root directory is required.");
    const entries: RootEntry[] = [];
    for (const value of roots) {
      const folder = locator(value);
      const real = realPath(folder);
      const stat = fs.statSync(real, { bigint: true });
      if (!stat.isDirectory()) throw new Error(`Root must be an existing directory: ${folder}`);
      if (!entries.some(entry => inside(real, entry.real) && within(entry, entry.real, real))) {
        entries.push({ path: folder, real, dev: stat.dev, ino: stat.ino });
      }
    }
    this.entries = Object.freeze(entries.map(entry => Object.freeze(entry)));
    this.roots = Object.freeze(entries.map(entry => entry.path));
  }

  /** Recheck even after startup: moving/replacing an allowed root must not grant new access. */
  private currentRoots(): void {
    for (const entry of this.entries) {
      try {
        const real = realPath(entry.path);
        const stat = fs.statSync(real, { bigint: true });
        if (real !== entry.real || stat.dev !== entry.dev || stat.ino !== entry.ino || !stat.isDirectory()) throw new Error();
      } catch { throw new FileAccessError("An allowed folder changed or is unavailable. Restart the Host after checking its roots."); }
    }
  }

  private contains(real: string): boolean {
    return this.entries.some(entry => within(entry, entry.real, real));
  }

  /** Check before writes; authored creation may explicitly allow missing parents,
   * still requiring the nearest existing physical ancestor within a pinned Root. */
  resolve(value: string, create = false, missingParents = false): string {
    const target = locator(value);
    if (!this.entries.some(entry => inside(entry.path, target) || inside(entry.real, target))) throw new FileAccessError();
    this.currentRoots();
    if (!this.entries.some(entry => within(entry, entry.path, target) || within(entry, entry.real, target))) throw new FileAccessError();
    let real: string;
    try {
      // lstat distinguishes a dangling symlink from a genuinely absent new leaf.
      fs.lstatSync(target);
      real = realPath(target);
      const stat = fs.statSync(real, { bigint: true });
      if (!stat.isFile() && !stat.isDirectory()) throw new FileAccessError("Only regular files and directories are supported.");
    } catch (error) {
      // Even whether a name exists behind an outside link is not revealed.
      if (!this.contains(realParent(target))) throw new FileAccessError();
      if (!create || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      try { fs.lstatSync(target); throw new FileAccessError("A new file cannot replace a symlink."); }
      catch (leafError) { if ((leafError as NodeJS.ErrnoException).code !== "ENOENT") throw leafError; }
      const parent = missingParents ? realParent(target) : realPath(path.dirname(target));
      if (!fs.statSync(parent).isDirectory()) throw new FileAccessError("Parent must be an existing directory.");
      real = missingParents ? parent : path.join(parent, path.basename(target));
    }
    if (!this.contains(real)) throw new FileAccessError();
    // Keep the locator: existing per-document media/asset rules must still see symlinks.
    return target;
  }

  boundary(value: string): string {
    const target = this.resolve(value);
    return this.entries.flatMap(entry => [entry.path, entry.real].filter(root => within(entry, root, target)))
      .sort((a, b) => b.length - a.length)[0]!;
  }
}

export function accessPath(value: string, access: FileAccess, create = false): string {
  if (access) return access.resolve(value, create);
  assertUnicode(value);
  return value;
}

/** A file's own directory can be the preview root. Check the directory itself and
 * reject redirection above it, even when the real destination is also allowed. */
export function directFileParent(directory: string, access: FileAccess): string | undefined {
  const boundary = access?.boundary(directory) ?? path.dirname(directory);
  if (path.relative(boundary, directory).split(path.sep).some(part => part.startsWith("."))) return;
  const real = canonicalFilePath(directory);
  if (real === directory) return real;
  // Explorer retains the user's Windows directory spelling. Distinguish casing
  // from a redirected ancestor without folding filesystem names in JavaScript.
  if (process.platform !== "win32") return;
  for (let current = directory; current !== path.dirname(current); current = path.dirname(current)) {
    if (fs.lstatSync(current).isSymbolicLink()) return;
  }
  return real;
}

/** Directory identity along canonical physical ancestors alone authorizes membership.
 * realpath.native resolves junction aliases and keeps NTFS names that JS case-folding merges distinct.
 */
export function actualFolderMembership(folder: string, value: string, access: FileAccess): "inside" | "outside" | "unknown" {
  try {
    const root = canonicalFilePath(accessPath(folder, access));
    const owner = fs.statSync(root, { bigint: true });
    if (!owner.isDirectory() || owner.ino === 0n) return "unknown";
    const file = canonicalFilePath(accessPath(value, access));
    if (!fs.statSync(file).isFile()) return "unknown";
    for (let current = path.dirname(file); ; current = path.dirname(current)) {
      const stat = fs.statSync(current, { bigint: true });
      if (!stat.isDirectory() || stat.ino === 0n) return "unknown";
      if (stat.dev === owner.dev && stat.ino === owner.ino) return "inside";
      if (path.dirname(current) === current) break;
    }
    return "outside";
  } catch { return "unknown"; }
}

/** HTTP errors may describe the request, but must not reveal an out-of-bound resolved path. */
export function fileErrorMessage(error: unknown, access: FileAccess): string {
  if (access && error && typeof error === "object" && "code" in error) {
    // Keep diagnostics without echoing fs messages containing resolved outside paths.
    const code = String(error.code);
    return `The file operation failed. Check that the file exists and is accessible.${/^[A-Z][A-Z0-9_]+$/.test(code) ? ` (${code})` : ""}`;
  }
  return error instanceof Error ? error.message : String(error);
}

export function fileErrorStatus(error: unknown, fallback = 400): number {
  return error instanceof FileAccessError ? error.status : fallback;
}

/** Opaque directory identity from the same filesystem metadata used by file operations. */
export function rootIdentity(value: string, access: FileAccess): string {
  const folder = accessPath(value, access);
  return directoryIdentity(fs.statSync(folder, { bigint: true }));
}

export function directoryIdentity(stat: fs.BigIntStats): string {
  if (!stat.isDirectory()) throw new FileAccessError("Root must be a directory.");
  return createHash("sha256").update(JSON.stringify(fileIdentity(stat))).digest("hex");
}

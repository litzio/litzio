import { lstatSync, realpathSync } from "node:fs";
import path from "node:path";
import { assertUnicode } from "@litzio/file-commit";
import { directoryIdentity } from "../../editor/server/file-access.ts";
import type { FolderResponse } from "../../editor/shared/document-protocol.ts";
import { fileIdentity, validFileStem } from "../../editor/shared/file-operations.ts";
import { powershell } from "./windows-environment.ts";

type Kind = "folder" | "file";

function localPath(value: unknown, kind: Kind): string {
  if (typeof value !== "string" || !value || value !== value.trim() || !path.isAbsolute(value) ||
      /^[\\/]{2}/.test(value) || value.includes("\0") || value.split(path.sep).includes("..") ||
      (process.platform === "win32" && (!/^[a-z]:[\\/]/i.test(value) ||
        !value.slice(3).split(/[\\/]/).every(part => !part || validFileStem(part))))) {
    throw new Error(`Invalid local ${kind} path.`);
  }
  assertUnicode(value);
  return path.resolve(value);
}

// Cloud Files placeholders can have ReparsePoint without redirecting a name.
// Ask Windows only about the drive, before touching any path component.
async function checkWindowsDrive(target: string) {
  const type = await powershell("[IO.DriveInfo]::new([Console]::In.ReadToEnd()).DriveType.ToString()", path.parse(target).root);
  if (!["Fixed", "Removable", "CDRom", "Ram"].includes(type)) throw new Error("Expected a local drive.");
}

function inspect(target: string, kind: Kind) {
  const drive = path.parse(target).root;
  const chain = [drive];
  for (const part of target.slice(drive.length).split(path.sep)) {
    if (part) chain.push(path.join(chain.at(-1)!, part));
  }
  // Reject junctions and symbolic links before descending through them.
  const stats = chain.map(item => {
    const stat = lstatSync(item, { bigint: true });
    if (!stat.ino || (item === target && kind === "file" ? !stat.isFile() : !stat.isDirectory())) {
      throw new Error("Invalid Explorer target.");
    }
    return stat;
  });
  const real = realpathSync.native(target);
  if (path.relative(target, real) !== "" || /^[\\/]{2}/.test(real)) throw new Error("Redirected Explorer target.");
  const root = kind === "file" ? path.dirname(real) : real;
  const rootId = directoryIdentity(stats.at(kind === "file" ? -2 : -1)!);
  return { real, root, rootId, identity: JSON.stringify(stats.map(fileIdentity)) };
}

export async function revealInExplorer(value: unknown, kind: Kind,
  list: (root: string) => Promise<FolderResponse>,
  currentShell: () => { openPath(folder: string): Promise<string>; showItemInFolder(file: string): void }) {
  const target = localPath(value, kind);
  if (process.platform === "win32") await checkWindowsDrive(target);
  const before = inspect(target, kind);
  const listing = await list(before.root);
  if (listing.root !== before.root || listing.path !== before.root || listing.rootId !== before.rootId) {
    throw new Error("Unexpected Explorer folder.");
  }
  const after = inspect(target, kind);
  if (after.real !== before.real || after.identity !== before.identity) throw new Error("Explorer target changed.");
  const shell = currentShell();
  if (kind === "file") return shell.showItemInFolder(after.real);
  // openPath would launch the default app for a file. Check directory type and
  // identity again at dispatch, after the final sender and connection checks.
  if (directoryIdentity(lstatSync(after.real, { bigint: true })) !== after.rootId) throw new Error("Explorer target changed.");
  const error = await shell.openPath(after.real);
  if (error) throw new Error(error);
}

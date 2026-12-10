import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { brand } from "../../../../brand.ts";

export const browserProfileRoot = path.join(tmpdir(), `${brand.appName}-browser-profile`);

export function browserProfileHash(repositoryRoot: string): string {
  return createHash("sha256").update(repositoryRoot).digest("hex").slice(0, 16);
}

export function browserProfilePath(repositoryRoot: string, channel?: string): string {
  const suffix = channel === "msedge" ? "-edge" : "";
  return path.join(browserProfileRoot, browserProfileHash(repositoryRoot) + suffix);
}

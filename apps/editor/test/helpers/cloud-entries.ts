import fs from "node:fs";
import type { TestContext } from "node:test";

/**
 * On Windows, directory reads report OneDrive items as links while `lstat` reports the real kind.
 * Cloud reparse points need a sync provider, so reproduce only the directory-read side by name.
 */
export function reportAsCloudEntries(t: TestContext, ...names: string[]): void {
  for (const [method, reported] of [["isDirectory", false], ["isFile", false], ["isSymbolicLink", true]] as const) {
    const original = fs.Dirent.prototype[method];
    t.mock.method(fs.Dirent.prototype, method, function (this: fs.Dirent) {
      return names.includes(this.name) ? reported : original.call(this);
    });
  }
}

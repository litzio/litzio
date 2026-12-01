import { lstatSync, mkdtempSync, readdirSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";

function unlinkLinks(entry: string): void {
  const stat = lstatSync(entry, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) {
    // Windows directory junctions are links here too. Never enumerate their targets.
    unlinkSync(entry);
  } else if (stat?.isDirectory()) {
    for (const name of readdirSync(entry)) unlinkLinks(path.join(entry, name));
  }
}

/** Call only on a fixture owned by this run, after its writers have stopped. */
export function removeTestDirectory(directory: string): void {
  unlinkLinks(directory);
  // A process can have exited while Windows still holds a file briefly (#2126).
  rmSync(directory, { recursive: true, force: true, maxRetries: process.platform === "win32" ? 3 : 0 });
}

export function testDirectory(t: TestContext, prefix: string, parent = tmpdir()): string {
  const directory = mkdtempSync(path.join(parent, prefix));
  t.after(() => {
    try { removeTestDirectory(directory); }
    catch (error) {
      // Node can report the body failure alone when body and teardown both fail.
      t.diagnostic(`Temporary fixture cleanup failed: ${String(error)}`);
      throw error;
    }
  });
  return directory;
}

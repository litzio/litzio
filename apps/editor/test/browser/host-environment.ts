import { lstatSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { isolatedHostEnvironment } from "../../../../test/helpers/isolated-host-environment.ts";
import { removeTestDirectory } from "../../../../test/helpers/test-directory.ts";

export function catalogTestRoot(runDirectory: string, unc = false) {
  const directory = path.join(runDirectory, "plugin-catalog");
  if (!unc) return directory;
  if (process.platform !== "win32" || !/^[a-z]:\\/i.test(directory)) {
    throw new Error("The loopback UNC check requires a Windows local drive.");
  }
  return "\\\\localhost\\" + directory[0] + "$\\" + directory.slice(3);
}

export function ownedBrowserDirectory(prefix: string, root = tmpdir()) {
  const parent = realpathSync(root);
  const directory = mkdtempSync(path.join(parent, prefix));
  const identity = lstatSync(directory);
  return {
    directory,
    cleanup() {
      // Refuse replacement directories, symlinks/junctions and changed ancestors.
      // If ownership is ambiguous, leave the directory for inspection.
      const current = lstatSync(directory);
      if (!current.isDirectory() || current.isSymbolicLink() || current.dev !== identity.dev || current.ino !== identity.ino
        || realpathSync(directory) !== directory || path.dirname(directory) !== parent) {
        throw new Error(`Refusing to remove browser Host directory with changed ownership: ${directory}`);
      }
      removeTestDirectory(directory);
    },
  };
}

/** Only the runner-created directory is eligible for cleanup, never an env-supplied path. */
export function browserHostEnvironment(env: NodeJS.ProcessEnv): { env: NodeJS.ProcessEnv; cleanup(): void } {
  if (env.LITZIO_BROWSER_URL) return { env: {}, cleanup() {} };
  const { directory, cleanup } = ownedBrowserDirectory("litzio-browser-host-");
  return {
    env: {
      LITZIO_BROWSER_DAEMON_DIR: directory,
      ...isolatedHostEnvironment(directory),
      LITZIO_DATA_DIR: env.LITZIO_DATA_DIR ?? path.join(directory, "data"),
    },
    cleanup,
  };
}

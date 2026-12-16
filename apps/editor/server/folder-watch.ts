import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { Worker } from "node:worker_threads";
import { accessPath, type FileAccess } from "./file-access.ts";

// Short-lived notification leases only: no document, listing or browser session is retained.
const LEASE_MS = 15_000;
const DEBOUNCE_MS = 150;
// Each change notification of a file being written can block inside fs.watch for
// seconds, so every leased folder is watched on its own thread. Inline code uses
// only Node builtins and runs the same from source and from the shipped bundles.
const watchThread = String.raw`
const fs = require("node:fs");
const { parentPort, workerData } = require("node:worker_threads");
const changed = () => parentPort.postMessage("changed");
let watcher, debounce;
try {
  watcher = fs.watch(workerData.root, { recursive: true, persistent: false }, () => {
    clearTimeout(debounce);
    debounce = setTimeout(changed, workerData.debounceMs);
  });
} catch { /* Unsupported filesystems end the thread normally. */ }
if (watcher) {
  watcher.on("error", () => process.exit(1));
  // The port keeps this thread alive until the Host releases it.
  parentPort.on("message", () => {});
  // The Host returned a version before watching began; cover changes in between.
  changed();
}
`;
const watches = new Map<string, { version: string; dev: bigint; ino: bigint; birthtimeNs: bigint; dispose(): void; renew(): void }>();

export function folderVersion(requestedRoot: string | undefined, access: FileAccess): { version: string } {
  if (!requestedRoot?.trim()) throw new Error("folder path is required");
  const root = fs.realpathSync(accessPath(requestedRoot.trim(), access));
  const stat = fs.statSync(root, { bigint: true });
  if (!stat.isDirectory()) throw new Error("folder path must point to a directory");
  let entry = watches.get(root);
  // Linux can reuse an inode after deletion while its old watch lease is alive.
  // Creation time distinguishes that replacement; zero means unsupported.
  if (entry && (entry.dev !== stat.dev || entry.ino !== stat.ino ||
    (entry.birthtimeNs !== 0n && stat.birthtimeNs !== 0n && entry.birthtimeNs !== stat.birthtimeNs))) { entry.dispose(); entry = undefined; }
  if (!entry) {
    let thread: Worker | undefined;
    let expiry: ReturnType<typeof setTimeout>;
    const dispose = () => {
      clearTimeout(expiry);
      // A released thread can end after its replacement is registered.
      if (watches.get(root) === current) watches.delete(root);
      void thread?.terminate();
    };
    const current = { version: randomUUID(), dev: stat.dev, ino: stat.ino, birthtimeNs: stat.birthtimeNs, dispose, renew() {
      clearTimeout(expiry);
      expiry = setTimeout(dispose, LEASE_MS);
      expiry.unref();
    } };
    try {
      thread = new Worker(watchThread, { eval: true, execArgv: [], workerData: { root, debounceMs: DEBOUNCE_MS } });
      thread.on("message", () => { current.version = randomUUID(); });
      // A failed watch is released here and started again by the next check. A normal
      // end means watching is unsupported: the version stays and the browser's
      // periodic/focus fallback refreshes the folder.
      thread.on("error", dispose);
      thread.on("exit", code => { if (code) dispose(); });
      // Last: adding a message listener references the thread again.
      thread.unref();
    } catch { /* Without a thread the browser still has its periodic/focus fallback. */ }
    entry = current;
    watches.set(root, entry);
  }
  entry.renew();
  return { version: entry.version };
}

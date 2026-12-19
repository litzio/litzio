import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { PLAIN_TEXT_MAX_BYTES } from "../shared/text-files.ts";
import { accessPath, FileAccessError, type FileAccess } from "./file-access.ts";
import { isHtmlPreviewFile } from "../shared/html-preview.ts";
import { htmlPreviewRevision } from "./html-preview.ts";

const revisions = new Map<string, string>();
const pending = new Map<string, Promise<string>>();

function identity(target: string, stat: fs.BigIntStats) {
  return JSON.stringify([target, ...[stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].map(String)]);
}

async function hashFile(target: string, key: string, before: fs.BigIntStats) {
  // A write in the same coarse timestamp tick could otherwise poison later polls.
  const cutoff = BigInt(Date.now() - 2000) * 1_000_000n;
  const hash = createHash("sha256");
  // Host writes replace documents and text files synchronously. Windows refuses that rename
  // while this process holds the file open across turns, so read files of that kind at once.
  // Only larger files, such as a plugin's waveform file, are streamed between other requests.
  if (path.extname(target).toLowerCase() === ".md" || before.size <= BigInt(PLAIN_TEXT_MAX_BYTES)) hash.update(fs.readFileSync(target));
  else for await (const chunk of fs.createReadStream(target)) hash.update(chunk);
  const revision = hash.digest("hex");
  if (before.ino && before.mtimeNs < cutoff && before.ctimeNs < cutoff &&
      identity(target, fs.statSync(target, { bigint: true })) === key) {
    revisions.set(key, revision);
    if (revisions.size > 128) revisions.delete(revisions.keys().next().value!);
  }
  return revision;
}

function byteRevision(target: string, stat: fs.BigIntStats) {
  const key = identity(target, stat);
  const existing = revisions.get(key) ?? pending.get(key);
  if (existing) return existing;
  const work = hashFile(target, key, stat).finally(() => pending.delete(key));
  pending.set(key, work);
  return work;
}

/** Read-only byte revisions, without parsing documents or retaining Host sessions. */
export async function documentRevisions(paths: string[], access: FileAccess) {
  // Keep a single poll from opening every tab's file at once.
  const results: { path: string; revision: string | null }[] = [];
  for (const path of new Set(paths)) {
    try {
      const target = accessPath(path, access, true);
      const stat = fs.statSync(target, { bigint: true });
      const revision = !stat.isFile() ? null :
        isHtmlPreviewFile(target) ? htmlPreviewRevision(stat) : await byteRevision(target, stat);
      results.push({ path, revision });
    } catch (error) {
      // Policy/locator refusals still fail the request; filesystem failures belong to one item.
      if (error instanceof FileAccessError || !(error as NodeJS.ErrnoException).code) throw error;
      results.push({ path, revision: null });
    }
  }
  return results;
}

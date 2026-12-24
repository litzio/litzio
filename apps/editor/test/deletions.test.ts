import { test } from "node:test";
import assert from "node:assert/strict";
import type { FolderEntry, FolderResponse } from "../shared/document-protocol.ts";
import { createDeletions } from "../src/shell/deletions.ts";

const folder = (path: string) => ({ kind: "folder", name: path.split(/[\\/]/).at(-1)!, path }) as FolderEntry;
const file = (path: string) => ({ kind: "file", name: path.split(/[\\/]/).at(-1)!, path }) as FolderEntry;

test("a deletion locks its item, what is inside it and the folders holding it, and nothing beside it", () => {
  const deletions = createDeletions(() => {});
  deletions.start(folder("C:\\Work\\Old"));
  assert.equal(deletions.holds("C:\\Work\\Old\\a.md"), true);
  assert.equal(deletions.holds("C:\\Work\\Older.md"), false);
  // Links and the command line spell a Windows path freely.
  assert.equal(deletions.blocks("c:/work/old/a.md"), true);
  assert.equal(deletions.blocks("C:\\Work"), false);
  assert.equal(deletions.overlaps("C:\\Work"), true, "a folder holding a pending item waits for it");
  assert.equal(deletions.overlaps("C:\\Work\\Other"), false);
  // Other hosts tell letter case apart.
  deletions.start(file("/srv/A.md"));
  assert.equal(deletions.blocks("/srv/a.md"), false);
});

test("a row leaves only with the Host's reply, and a retry replaces the earlier failure", () => {
  let changes = 0;
  const deletions = createDeletions(() => changes++);
  const old = file("/work/old.md"), kept = file("/work/kept.md");
  const listing = { root: "/work", path: "/work", entries: [kept] } as unknown as FolderResponse;
  deletions.start(old);
  assert.deepEqual(deletions.keepListed(listing).entries, [kept, old]);
  assert.equal(deletions.keepListed({ ...listing, path: "/work/sub" }).entries.length, 1, "only its own parent lists it");
  deletions.finish(old, "In use");
  assert.equal(deletions.keepListed(listing), listing);
  assert.deepEqual(deletions.failures().map(({ name, message }) => [name, message]), [["old.md", "In use"]]);
  deletions.start(old);
  assert.deepEqual(deletions.failures(), []);
  deletions.finish(old);
  assert.deepEqual([deletions.pending(), deletions.failures()], [[], []]);
  assert.equal(changes, 4);
});

test("deletions leave Host connections free for Save, and a failed one passes its turn on", async () => {
  const deletions = createDeletions(() => {});
  const settle: { resolve(): void; reject(cause: Error): void }[] = [];
  const sent = Array.from({ length: 5 }, () => deletions.send(() => new Promise<void>((resolve, reject) => settle.push({ resolve, reject }))));
  const turns = () => new Promise<void>(resolve => setImmediate(resolve));
  await turns();
  assert.equal(settle.length, 3);
  settle[0]!.reject(new Error("In use"));
  await assert.rejects(sent[0]!, /In use/);
  await turns();
  assert.equal(settle.length, 4);
  settle[1]!.resolve();
  await turns();
  assert.equal(settle.length, 5);
  for (const item of settle) item.resolve();
  await Promise.all(sent.slice(1));
});

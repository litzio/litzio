import { test } from "node:test";
import assert from "node:assert/strict";
import { brand } from "../../../brand.ts";
import type { FolderEntry, FolderResponse } from "../shared/document-protocol.ts";
import { hostConnection } from "../src/host-client.ts";
import { RECOVERY_VERSION, recoveryStorage } from "../src/recovery-storage.ts";
import { createDeletions } from "../src/shell/deletions.ts";
import { createFileDeletion } from "../src/shell/file-deletion.ts";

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

test("a deletion is refused while its file is open under a path that only Windows reads as the same", async t => {
  const runtime = hostConnection.get();
  t.mock.method(hostConnection, "get", () => ({ ...runtime, capabilities: { fileDeletion: "trash" } }));
  const cancelled: string[] = [];
  /** Confirms deleting `item` with these files open or being read; resolves once the Host request is on its way. */
  const confirm = async (item: FolderEntry, open: { tab?: string; viewer?: string; detached?: string; reading?: string }) => {
    const deletions = createDeletions(() => {});
    let requests = 0;
    const client = { assertCurrent() {}, request: () => { requests++; return new Promise(() => {}); } };
    const remove = createFileDeletion({
      deletions, operationRef: { current: false }, sessions: { current: new Map() }, screenUnsaved: { current: new Map() },
      latestTabs: { current: open.tab ? [{ id: "tab", path: open.tab }] : [] },
      latestViewTabs: { current: open.viewer ? [{ id: "viewer", pdf: open.viewer }] : [] },
      opens: { cancelWhere(matches: (read: { path: string }) => boolean) { if (open.reading && matches({ path: open.reading })) cancelled.push(open.reading); } }, assertNotDetached() {}, detachedFiles: () => open.detached ? [open.detached] : [],
      viewerPath: (tab: { pdf?: string }) => tab.pdf, onConnection: () => () => true,
    } as unknown as Parameters<typeof createFileDeletion>[0]);
    const refusal = await remove("", item, { identity: "1", revision: "1" } as never, client as never, () => {}).then(() => "", (cause: Error) => cause.message);
    assert.deepEqual([requests, deletions.pending().length], refusal ? [0, 0] : [1, 1]);
    return refusal;
  };
  const item = file("C:\\Work\\a.md");
  for (const open of [{ tab: "C:\\work\\a.md" }, { viewer: "c:\\Work\\a.md" }, { detached: "C:/WORK/A.md" }]) {
    assert.match(await confirm(item, open), /different path spelling.*: a\.md$/i);
  }
  assert.equal(await confirm(item, { tab: "C:\\Work\\a.md" }), "", "the listed spelling is locked, not refused");
  assert.equal(await confirm(item, { tab: "C:\\work\\b.md" }), "");
  // Windows folds letter case beyond ASCII too.
  const accented = file("C:\\Équipe\\a.md");
  assert.match(await confirm(accented, { tab: "C:\\équipe\\a.md" }), /different path spelling.*: a\.md$/i);
  assert.equal(await confirm(accented, { reading: "C:\\équipe\\a.md" }), "");
  assert.deepEqual(cancelled, ["C:\\équipe\\a.md"], "a file already being read under the other spelling does not open");
  // A Host that tells letter case apart keeps two folders.
  assert.equal(await confirm(file("/srv/Work/a.md"), { tab: "/srv/work/a.md", detached: "/srv/work/a.md" }), "");
});

test("folder trash protects live work locally and sends possible aliases to the Host", async t => {
  const runtime = hostConnection.get();
  t.mock.method(hostConnection, "get", () => ({ ...runtime, capabilities: { fileDeletion: "trash" } }));
  const candidate = { id: "live", version: RECOVERY_VERSION, path: "/work/sub/a.md", recordingGeneration: 1,
    snapshot: { candidateRevision: "candidate" }, recoveryText: "Recovered." };
  let records: (Omit<typeof candidate, "snapshot"> & { snapshot: { candidateRevision?: string } })[] = [];
  const snapshot = t.mock.method(recoveryStorage, "folderTrashSnapshot", async () => ({ records, writers: [] }));
  const discard = t.mock.method(recoveryStorage, "discardFolderSnapshot", async () => {});
  const confirm = async (inside: boolean, restored: boolean, editor: "absent" | "dirty" | "clean",
    pending?: "awaiting" | "unconfirmed", retained?: "current" | "before-reload") => {
    const path = inside ? "/work/sub/a.md" : "/work/alias/a.md";
    const sent: string[][] = [];
    const client = { assertCurrent() {}, request(_url: string, { body }: { body: string }) {
      sent.push(JSON.parse(body).openDocuments);
      return new Promise(() => {});
    } };
    const deletions = createDeletions(() => {});
    const resumeRecovery = t.mock.fn();
    const session = {
      client, kind: "native", busyRef: { current: false }, suspendRecovery() {}, resumeRecovery,
      pendingRevision(scope: "awaiting" | "unconfirmed") {
        return pending && (scope === "unconfirmed" || pending !== "unconfirmed") ? "candidate" : undefined;
      },
      editorRef: { current: editor === "absent" ? null : {
        hasUnsavedChanges: (revision?: string) => editor === "dirty" || revision !== undefined,
      } },
    };
    const remove = createFileDeletion({
      deletions, operationRef: { current: false }, sessions: { current: new Map([["tab", session]]) },
      latestTabs: { current: [{ id: "tab", path, restored: restored ? {} : undefined,
        recoveryId: retained === "before-reload" ? "replacement" : "live",
        retainedRecoveryIds: retained === "before-reload" ? ["live"] : undefined }] },
      latestViewTabs: { current: [] }, screenUnsaved: { current: new Map() },
      opens: { cancelWhere() {} }, assertNotDetached() {}, detachedFiles: () => [], onConnection: () => () => true,
    } as unknown as Parameters<typeof createFileDeletion>[0]);
    const reads = snapshot.mock.callCount();
    const request = remove("/work", folder("/work/sub"), {} as never, client as never, () => {});
    const protect = pending || editor === "dirty" || (editor === "absent" && restored);
    if (inside && (protect || retained)) {
      await assert.rejects(request, retained === "before-reload" ? /Review recovery for a\.md in Notifications/ : /Save these documents.*a\.md/);
      assert.equal(snapshot.mock.callCount() - reads, protect ? 0 : 1);
      assert.equal(resumeRecovery.mock.callCount(), protect ? 0 : 1);
      assert.deepEqual(deletions.pending(), []);
      assert.deepEqual(sent, []);
    } else {
      await request;
      assert.deepEqual(sent, [protect || retained ? [path] : []]);
    }
  };
  for (const inside of [true, false]) for (const restored of [true, false]) {
    for (const editor of ["absent", "dirty", "clean"] as const) await confirm(inside, restored, editor);
  }
  await confirm(true, false, "clean", "unconfirmed");
  await confirm(false, true, "clean", "unconfirmed");
  // Verification and a rejection whose first status request failed look identical until Reload.
  records = [candidate];
  await confirm(true, true, "clean", "awaiting");
  // Reload accepts the rolled-back disk content and clears pendingSave, retaining the only copy.
  await confirm(true, true, "clean", undefined, "before-reload");
  assert.deepEqual(records, [candidate]);
  records = [{ ...candidate, path: "/work/alias/a.md" }];
  await confirm(false, true, "clean", undefined, "before-reload");
  // A further edit during verification produces a recovery copy without candidateRevision.
  records = [{ ...candidate, snapshot: {} }];
  await confirm(true, false, "clean", undefined, "current");
  records = [{ ...candidate, id: "other" }];
  await confirm(true, true, "clean");
  // Undo can acknowledge an older generation before its IndexedDB cleanup runs.
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    length: 1, key: () => `${brand.storagePrefix}.recoveryClean.v2.live`, getItem: () => "0",
  } });
  records = [{ ...candidate, recordingGeneration: 0, snapshot: {} }];
  await confirm(true, false, "clean");
  records = [candidate];
  await confirm(true, false, "clean", undefined, "current");
  assert.equal(discard.mock.callCount(), 0);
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

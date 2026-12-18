import { test } from "node:test";
import assert from "node:assert/strict";
import type { HostClient } from "../src/host-client.ts";
import { retainFileOpens, screenCheckRefusal } from "../src/shell/screen-tab-policy.ts";
import { hostFilePath, openedFolderSpelling, openTabSpelling } from "../src/views/screen-path.ts";
import type { ViewScreen } from "../src/views/view-api.ts";
import { SCREEN_OPEN_WITHOUT_ACTION, type ViewTab } from "../src/views/view-page.ts";

// The policy compares connections by identity only.
const client = {} as HostClient, otherClient = {} as HostClient;
const open = { id: "open", label: "열기", icon: "FileText" as const, extensions: [".circuit"], screenId: "main", openByDefault: false };
const circuit: ViewScreen = { plugin: "fixture.circuit", id: "main", title: "회로", icon: "FileText", entry: "screen.jsx", primary: true, fileActions: [open] };
const tab = (actionId = "open", rest: Partial<ViewTab> = {}): ViewTab => ({
  id: "circuit", client, root: "/pfc", screen: circuit, fileOpen: { request: 1, actionId, path: "/pfc/buck.circuit" }, ...rest,
});

test("a missing catalog keeps the file request, and a removed declaration drops it but keeps the tab", () => {
  const tabs = [tab()];
  assert.equal(retainFileOpens(tabs, undefined, client), tabs);
  assert.deepEqual(retainFileOpens(tabs, [], client), [{ ...tabs[0], fileOpen: undefined }]);
  assert.equal(retainFileOpens(tabs, [{ ...circuit, id: "waveform" }], client)[0]!.fileOpen, undefined, "another screen of the plugin");
  assert.equal(retainFileOpens(tabs, [{ ...circuit, plugin: "fixture.other" }], client)[0]!.fileOpen, undefined, "same screen ID in another plugin");
});

test("a new or lost connection drops the file request even when the same screen is declared", () => {
  for (const current of [otherClient, undefined]) {
    for (const screens of [[circuit], undefined]) {
      assert.equal(retainFileOpens([tab()], screens, current)[0]!.fileOpen, undefined);
    }
  }
});

test("a file request needs its action to accept the path, unless the screen opened the file without one", () => {
  const kept = (actionId: string, fileActions: ViewScreen["fileActions"]) =>
    !!retainFileOpens([tab(actionId)], [{ ...circuit, fileActions }], client)[0]!.fileOpen;
  assert.equal(kept("open", [open]), true);
  assert.equal(kept("open", undefined), false);
  assert.equal(kept("open", [{ ...open, id: "review" }]), false, "the action was removed");
  assert.equal(kept("open", [{ ...open, extensions: [".csv"] }]), false, "the action no longer matches the path");
  assert.equal(kept(SCREEN_OPEN_WITHOUT_ACTION, undefined), true);
  assert.equal(retainFileOpens([tab(SCREEN_OPEN_WITHOUT_ACTION)], [], client)[0]!.fileOpen, undefined, "the screen itself was removed");
});

test("unchanged tabs keep their array, and a change keeps the other tabs' objects", () => {
  const plain = tab("open", { id: "plain", fileOpen: undefined, client: otherClient });
  const tabs = [tab(), plain];
  assert.equal(retainFileOpens(tabs, [{ ...circuit }], client), tabs);
  const changed = retainFileOpens([...tabs, tab("gone", { id: "gone" })], [circuit], client);
  assert.deepEqual(changed.map(item => !!item.fileOpen), [true, false, false]);
  assert.equal(changed[0], tabs[0]);
  assert.equal(changed[1], plain);
});

test("a screen check is refused once its tab closes or moves to another connection", () => {
  const checking = { tab: "circuit", client };
  const refusal = { code: "window_refused", error: "The screen tab was closed or moved." };
  assert.equal(screenCheckRefusal(undefined, []), undefined);
  assert.equal(screenCheckRefusal(checking, [tab()]), undefined);
  assert.deepEqual(screenCheckRefusal(checking, [tab("open", { id: "other" })]), refusal);
  assert.deepEqual(screenCheckRefusal(checking, [tab("open", { client: otherClient })]), refusal);
});

test("a screen's file path keeps one Host spelling and refuses anything but an absolute file path", () => {
  // The tab key and the Host's observation compare these strings; the Host itself applies its file policy.
  assert.equal(hostFilePath("C:/pfc/runs\\buck.circuit"), "C:\\pfc\\runs\\buck.circuit");
  assert.equal(hostFilePath("C:\\pfc\\\\runs\\buck.circuit\\"), "C:\\pfc\\runs\\buck.circuit");
  assert.equal(hostFilePath("//lab/share/pfc/buck.circuit"), "\\\\lab\\share\\pfc\\buck.circuit");
  assert.equal(hostFilePath("/home/lab//pfc/buck.circuit/"), "/home/lab/pfc/buck.circuit");
  // A POSIX Host allows "\\" in a name: "run\\new" is one folder, not run/new.
  assert.equal(hostFilePath("/lab/run\\new/trace.csv"), "/lab/run\\new/trace.csv");
  for (const value of ["buck.circuit", "pfc/buck.circuit", "C:buck.circuit", "C:\\", "/", "\\\\lab\\share",
    "C:\\pfc\\..\\buck.circuit", "/home/./buck.circuit", "/lab/..\\trace.csv", "/lab/run\\.\\trace.csv", "\\\\?\\C:\\buck.circuit", "\\\\.\\pipe\\buck",
    "C:\\pfc\\buck.circuit:stream", "/home/buck\u0000.circuit", "/home/buck\n.circuit", "", 7, null]) {
    assert.equal(hostFilePath(value), undefined, JSON.stringify(value));
  }
});

test("a drive or UNC path differing only by case takes an open tab's spelling, and a POSIX path never does", () => {
  const open = ["C:\\PFC\\Buck.circuit", undefined, "\\\\Lab\\Share\\LLC.circuit", "/home/lab/Buck.circuit"];
  assert.equal(openTabSpelling("c:\\pfc\\BUCK.circuit", open), "C:\\PFC\\Buck.circuit");
  assert.equal(openTabSpelling("\\\\lab\\share\\llc.CIRCUIT", open), "\\\\Lab\\Share\\LLC.circuit");
  assert.equal(openTabSpelling("C:\\PFC\\Boost.circuit", open), "C:\\PFC\\Boost.circuit");
  assert.equal(openTabSpelling("/home/lab/buck.circuit", open), "/home/lab/buck.circuit");
  // Only ASCII letters fold: NTFS keeps "k.csv" and KELVIN SIGN "\u212A.csv" as two files.
  assert.equal(openTabSpelling("C:\\lab\\\u212A.csv", ["C:\\lab\\k.csv"]), "C:\\lab\\\u212A.csv");
  assert.equal(openTabSpelling("C:\\lab\\k.csv", ["C:\\lab\\\u212A.csv"]), "C:\\lab\\k.csv");
  assert.equal(openTabSpelling("C:\\lab\\K.csv", ["C:\\lab\\k.csv"]), "C:\\lab\\k.csv");
});

test("a queued file takes the spelling of the favorite opened with another letter case, and only that prefix changes", () => {
  // #2662: the Host delivers the canonical path; a favorite typed as APPS must still contain it.
  const roots = ["C:\\Work\\APPS\\editor", "C:\\Work\\APPS\\editor\\Reports", "/home/lab/Docs"];
  assert.equal(openedFolderSpelling("C:\\Work\\apps\\editor\\Reports\\index.html", roots), "C:\\Work\\APPS\\editor\\Reports\\index.html");
  assert.equal(openedFolderSpelling("c:\\work\\apps\\editorial\\index.html", roots), "c:\\work\\apps\\editorial\\index.html");
  assert.equal(openedFolderSpelling("C:\\Work\\apps\\\u212Aeditor\\a.html", ["C:\\Work\\apps\\keditor"]), "C:\\Work\\apps\\\u212Aeditor\\a.html");
  assert.equal(openedFolderSpelling("D:\\notes.md", ["d:\\"]), "d:\\notes.md");
  assert.equal(openedFolderSpelling("/home/lab/docs/a.html", roots), "/home/lab/docs/a.html");
});

import { removeTestDirectory } from "../../../test/helpers/test-directory.ts";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmdirSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { revealInExplorer } from "../src/explorer.ts";
import { listFolder } from "../../editor/server/document-reader.ts";

test("Explorer checks local kinds and rejects redirected and replaced targets before OS dispatch", async () => {
  const temp = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), "litzio-explorer-")));
  try {
    const root = path.join(temp, "root");
    const child = path.join(root, "child");
    mkdirSync(child, { recursive: true });
    const file = path.join(child, "run.exe"); writeFileSync(file, "not executable");
    const opened: string[] = [], shown: string[] = [];
    const shell = () => ({
      openPath: async (folder: string) => { opened.push(folder); return ""; },
      showItemInFolder: (item: string) => { shown.push(item); },
    });
    const list = async (folder: string) => listFolder(folder);
    const open = (folder: unknown) => revealInExplorer(folder, "folder", list, shell);
    await open(root); await open(child);
    await revealInExplorer(file, "file", list, shell);
    for (const target of [file, path.join(root, "missing"), root + path.sep + ".." + path.sep + "root",
      "\\\\server\\share", "//server/share", "\\\\?\\C:\\Windows", null, {}, "relative", root + "\0", "\ud800",
      ...(process.platform === "win32" ? [root.slice(2), root + ":stream", root + ".", "C:relative"] : [])]) {
      await assert.rejects(open(target));
    }
    await assert.rejects(revealInExplorer(root, "file", list, shell));
    const link = path.join(root, "alias");
    symlinkSync(child, link, process.platform === "win32" ? "junction" : "dir");
    await assert.rejects(open(link));
    await assert.rejects(revealInExplorer(path.join(link, "run.exe"), "file", list, shell));
    await assert.rejects(revealInExplorer(root, "folder", async () => listFolder(child), shell), /Unexpected/);
    await assert.rejects(revealInExplorer(root, "folder", async () => ({ ...listFolder(root), rootId: "old" }), shell), /Unexpected/);
    await assert.rejects(revealInExplorer(file, "file", async folder => {
      const result = listFolder(folder);
      renameSync(file, file + ".old"); writeFileSync(file, "replaced");
      return result;
    }, shell), /changed/);
    await assert.rejects(revealInExplorer(child, "folder", async folder => {
      const result = listFolder(folder);
      renameSync(child, child + ".old"); mkdirSync(child);
      return result;
    }, shell), /changed/);
    await assert.rejects(revealInExplorer(child, "folder", async folder => {
      const result = listFolder(folder);
      rmdirSync(child); writeFileSync(child, "now a file");
      return result;
    }, shell));
    assert.deepEqual(opened, [root, child]);
    assert.deepEqual(shown, [file]);
    await assert.rejects(revealInExplorer(root, "folder", list, () => ({ ...shell(), openPath: async () => "OS refused" })), /OS refused/);
  } finally { removeTestDirectory(temp); }
});

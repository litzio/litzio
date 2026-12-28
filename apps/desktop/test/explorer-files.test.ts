import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { testDirectory } from "../../../test/helpers/test-directory.ts";
import { explorerActions, explorerSync } from "../src/explorer-files.ts";

const action = { id: "open", icon: "CircuitBoard", label: "@한글 & 100%", openByDefault: true,
  extensions: [".sim", ".docx", ".pdf", ".one.svg", ".two.svg", ".choice", ".user", ".machine", ".other"] };
const screen = { plugin: "fixture.sim", fileActions: [action, { ...action, id: "edit", openByDefault: false, extensions: [".md"] }] };
const ready = { fileActionsState: "ready", receipt: { outcome: "success" }, screens: [screen] };

test("only settled file actions synchronize, preserving registration on failure and skipping unchanged data", async () => {
  const queue = [ready, ready, { ...ready, fileActionsState: "loading", screens: [] }, { ...ready, screens: [null] },
    { ...ready, fileActionsState: "unavailable", screens: [] }, { ...ready, receipt: { outcome: "failure" }, screens: [] },
    new Error("offline"), { ...ready, screens: [] }];
  const writes: number[] = [];
  const logs: string[] = [];
  const sync = explorerSync(async () => {
    const item = queue.shift();
    if (item instanceof Error) throw item;
    return item;
  }, async actions => { writes.push(actions.length); }, message => logs.push(message), () => "first");
  while (queue.length) await sync();
  assert.deepEqual(writes, [8, 0]);
  assert.equal(logs.length, 2, "consecutive invalid and failed reads log once plus a summary on recovery");

  const items = explorerActions(ready)!;
  assert.deepEqual(items.filter(item => !item.associate).map(item => item.extension), [".docx", ".pdf", ".svg"]);
  assert.ok(!items.some(item => item.extension === ".md"));
  const tied = explorerActions({ ...ready, screens: [screen, { ...screen, plugin: "fixture.second" }] })!;
  assert.equal(tied.filter(item => item.extension === ".sim").length, 2);
  assert.ok(tied.every(item => !item.associate));
});

test("registration attempts are bounded per list and daemon", async () => {
  let instance = "first", attempts = 0;
  let list = ready;
  const retry = explorerSync(async () => list, async () => {
    attempts++;
    if (instance === "second") {
      instance = "third";
      void retry(); // The replacement connects while the old registration is still in flight.
      throw new Error("connection changed");
    }
    if (list === ready || attempts === 4) throw new Error("registration failed");
  }, () => {}, () => instance);
  for (let i = 0; i < 12; i++) await retry();
  assert.equal(attempts, 3, "a persistent failure stops after three attempts");
  list = { ...ready, screens: [] };
  await retry();
  await retry();
  await retry();
  assert.equal(attempts, 5, "a changed list recovers from a single failure and then stays idle");
  instance = "second";
  await retry();
  assert.equal(attempts, 7, "an in-flight failure cannot consume the new daemon’s pending request");
});

test("Windows verbs, defaults and icon cleanup use only injected registry roots", { skip: process.platform !== "win32" }, t => {
  const directory = testDirectory(t, "file-icons-");
  const input = Buffer.from(JSON.stringify({ actions: explorerActions(ready), exe: "C:\\Program Files\\Fixture.exe",
    icons: { CircuitBoard: { hash: "a".repeat(64), bytes: "AQID" } } })).toString("base64");
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File",
    path.join(import.meta.dirname, "explorer-files.ps1"), directory], { input, windowsHide: true });
});

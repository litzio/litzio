import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { removeTestDirectory } from "../../../test/helpers/test-directory.ts";
import { AssistantConversations } from "../server/assistant-conversations.ts";
import { ProviderConnections } from "../server/provider-connections.ts";
import { RootAccess } from "../server/file-access.ts";
import type { AssistantConversation } from "../shared/assistant.ts";

const settings = { provider: "copilot", model: "test", reasoningEffort: "high", permissionMode: "read-only" } as const;
async function until(condition: () => unknown, what: string) {
  for (const deadline = Date.now() + 10000; !condition();) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for " + what);
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}
const last = (c: AssistantConversation) => c.turns.at(-1)!;
const done = (c: AssistantConversation) => until(() => last(c).status !== "inProgress", "response");
function setup(t: TestContext, flag = "", root = mkdtempSync(path.join(tmpdir(), "sdk-"))) {
  const log = path.join(root, "wire"), lines: string[] = [];
  writeFileSync(path.join(root, "sample.txt"), "fixture");
  const connection = new ProviderConnections(path.join(root, "assistant"), undefined, { bin: process.execPath,
    args: [fileURLToPath(new URL("./fixtures/copilot-sdk.mjs", import.meta.url)), log, flag],
    env: () => ({ ...process.env, COPILOT_CLI_DISABLE_WEBSOCKET_RESPONSES: "true" }),
    sdk: { controlMs: 1000, firstSendMs: 3500, interruptMs: flag === "silent" ? 200 : 1500, silenceMs: flag === "silent" ? 250 : 20000 } });
  const conversations = new AssistantConversations(connection, new RootAccess([root]));
  t.after(async () => { await conversations.close(); await connection.close(); if (flag !== "seed") removeTestDirectory(root); });
  connection.log = line => lines.push(line);
  conversations.mcp.base = "http://127.0.0.1:12345";
  const send = (message: string, id?: string, permissionMode: "read-only" | "opened-folders" | "full-access" = "read-only") =>
    conversations.send({ ...settings, permissionMode, id, message, folders: [root] }, settings);
  const wire = () => readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line));
  return { root, connection, conversations, send, lines, wire };
}

test("SDK slow restore cannot stop the other conversation or reuse a late result", async t => {
  const first = setup(t, "seed"), old = await first.send("start");
  await done(old); await first.connection.close();
  const h = setup(t, "delay", first.root), busy = await h.send("hold");
  await until(() => last(busy).items.some(item => item.kind === "reasoning"), "stream");
  await assert.rejects(h.conversations.resume(old.id, settings), /timed out/);
  assert.equal(last(busy).status, "inProgress");
  const reopened = await h.conversations.resume(old.id, settings);
  await done(await h.send("release", reopened.id)); await done(busy);
  assert.equal(last(busy).items.at(-1)?.text, "still here");
  assert.equal(h.wire().filter(row => row.start).length, 2);
  await until(() => h.wire().some(row => row.late), "late restore on wire");
  assert.equal(last(reopened).items.at(-1)?.text, "done");
  assert.ok(!JSON.stringify(reopened).includes("late restore"));
});

test("SDK lost session, crash, missing idle and ignored stop never replay a send", async t => {
  const h = setup(t, "silent");
  const held = await h.send("hold");
  await until(() => last(held).items.length === 2, "first delta");
  const old = h.conversations.mcp.lease(held.id);
  await h.conversations.interrupt(held.id); await done(held);
  assert.equal(last(held).status, "interrupted");
  assert.equal(old.turnId, undefined);
  const next = await h.send("next", held.id); await done(next);
  assert.notEqual(h.conversations.mcp.lease(held.id).token, old.token);
  assert.equal(last(next).items.at(-1)?.text, "done");
  assert.ok(next.turns.some(turn => turn.error?.includes("맥락")));
  assert.ok(next.turns.some(turn => turn.error?.includes("비서는 이전 대화 내용을 기억하지 못합니다")));
  assert.equal(h.wire().filter(row => row.method === "session.create").length, 2);
  assert.ok(!JSON.stringify(next).includes("STALE"));
  for (const message of ["missing", "crash", "silent"]) {
    const c = await h.send(message);
    await done(c); assert.equal(last(c).status, "failed", message);
    const follow = await h.send("again", c.id); await done(follow);
    assert.equal(last(follow).status, "completed");
    if (message === "missing") assert.ok(follow.turns.some(turn => turn.error?.includes("맥락")));
  }
  const wire = h.wire();
  assert.equal(wire.filter(row => row.method === "session.send").length, 8);
  assert.equal(wire.filter(row => row.start).length, 2);
  assert.ok(wire.some(row => row.method === "session.resume"));
  assert.ok(wire.every(row => row.method !== "session.send" || row.mode === "immediate"));
  assert.ok(wire.some(row => row.method === "session.create" && row.model === "test" && row.effort === "high" && row.mcp));
  assert.ok(wire.every(row => !row.start || row.loopback && row.httpOnly));
  assert.ok(!h.lines.join("").includes(old.token) && !h.lines.join("").includes(h.root));
});

test("SDK permission scope, explicit denial, question, usage and one-shot approval", async t => {
  const h = setup(t);
  const c = await h.send("read"); await done(c);
  assert.equal(last(c).items.at(-1)?.text, "approve-once");
  for (const [message, answer, result] of [["write", "Reject", "reject"], ["shell", "1. Allow once", "approve-once"], ["question", "B", "B"]] as const) {
    await h.send(message, c.id);
    await until(() => c.userInput, "approval or question");
    const q = c.userInput!;
    h.conversations.answer(c.id, q.turnId, q.requestId, { [q.questions[0]!.id]: { answers: [answer] } });
    await done(c);
    assert.equal(last(c).items.at(-1)?.text, result);
  }
  assert.ok(h.wire().some(row => row.decision === "reject" && row.feedback?.includes("declined")));
  await done(await h.send("write", c.id, "opened-folders"));
  assert.equal(last(c).items.at(-1)?.text, "approve-once");
  await done(await h.send("shell", c.id, "full-access"));
  assert.equal(last(c).items.at(-1)?.text, "approve-once");
  await done(await h.send("private-synthetic-text", c.id));
  assert.equal(c.tokenUsage?.used, 19);
  assert.equal(c.copilotUsage?.prompt?.totalTokens, 12);
  assert.ok(!h.lines.join("").includes("private-synthetic-text"));
});

test("SDK keeps silent tools and background approvals on their original turn until session idle", async t => {
  const h = setup(t, "silent");
  const c = await h.send("quiet-tool");
  assert.equal(c.tokenUsage?.used, 17);
  await done(c);
  assert.equal(last(c).items.at(-1)?.text, "built");
  await h.send("background", c.id);
  await until(() => h.lines.some(line => line.includes("stage=main-idle")), "main loop idle");
  await assert.rejects(h.send("too early", c.id), /Stop the Copilot response/);
  await until(() => c.userInput, "background permission");
  assert.ok(h.wire().some(row => row.method === "session.tasks.list"));
  assert.equal(last(c).status, "inProgress");
  const q = c.userInput!;
  h.conversations.answer(c.id, q.turnId, q.requestId, { decision: { answers: ["1. Allow once"] } });
  await done(c);
  assert.equal(last(c).items.at(-1)?.text, "approve-once");
  await done(await h.send("next", c.id));
  assert.deepEqual(last(c).items.map(item => item.text), ["next", "done"]);
  assert.ok(!h.wire().some(row => row.method === "session.abort"));
});

test("SDK omits unsupported effort for Auto and rejects unknown effort", async t => {
  const h = setup(t);
  const input = { ...settings, model: "auto", message: "auto", folders: [h.root] };
  await assert.rejects(h.conversations.send({ ...input, reasoningEffort: "bogus" }, settings), /reasoning effort/);
  const c = await h.conversations.send(input, settings);
  await done(c);
  assert.equal(last(c).status, "completed");
  assert.ok(h.wire().some(row => row.method === "session.create" && row.model === "auto" && row.effort === undefined));
  assert.ok(h.wire().every(row => row.effort === undefined));
});

test("SDK retries early stop on prompt consumption without changing session", async t => {
  const h = setup(t);
  const c = await h.send("early");
  await until(() => h.wire().some(row => row.method === "session.send"), "unread send");
  await h.conversations.interrupt(c.id); await done(c);
  assert.equal(last(c).status, "interrupted");
  assert.equal(h.wire().filter(row => row.method === "session.abort").length, 2);
  await done(await h.send("next", c.id));
  assert.equal(last(c).status, "completed");
  assert.deepEqual(h.wire().filter(row => row.method === "session.send").map(row => row.sid), [c.id, c.id]);
});

test("SDK clears transient error on work and settles persistent errors on idle or after five seconds", async t => {
  const h = setup(t);
  const c = await h.send("error-retry");
  await done(c);
  assert.equal(last(c).status, "completed");
  assert.equal(last(c).items.at(-1)?.text, "recovered");
  const idle = await h.send("error-idle", c.id);
  const start = Date.now();
  await done(idle);
  assert.equal(last(idle).error, "retryable");
  assert.ok(Date.now() - start < 4000);
  const pending = await h.send("error-silent");
  const sent = Date.now();
  await done(pending);
  assert.ok(Date.now() - sent >= 4900);
  assert.equal(last(pending).error, "retryable");
  assert.equal(last(pending).status, "failed");
});

test("SDK ends a policy blocked prompt before user.message", async t => {
  const h = setup(t);
  const c = await h.send("blocked");
  await done(c);
  assert.equal(last(c).status, "failed");
  assert.equal(last(c).error, "Blocked by hook");
  assert.ok(!h.lines.join("").includes("Blocked by hook"));
});

test("SDK first send can outlast control RPCs and can be stopped while MCP starts", async t => {
  const h = setup(t);
  const c = await h.send("slow-send");
  await done(c);
  assert.equal(last(c).items.at(-1)?.text, "ready");
  const pending = await h.send("slow-send");
  await h.conversations.interrupt(pending.id);
  await until(() => h.wire().some(row => row.sid === pending.id && row.method === "session.abort"), "abort");
  await done(pending);
  assert.equal(last(pending).status, "interrupted");
});

test("SDK cancels only the current session’s running shell and continues the same session", async t => {
  const h = setup(t, "job");
  const other = await h.send("hold");
  const c = await h.send("job");
  await until(() => h.lines.some(line => line.includes("stage=main-idle")), "background work");
  await h.conversations.interrupt(c.id); await done(c);
  assert.equal(last(c).status, "interrupted");
  await done(await h.send("release", c.id)); await done(other);
  assert.equal(last(other).items.at(-1)?.text, "still here");
  assert.equal(last(c).items.at(-1)?.text, "done");
  const wire = h.wire();
  assert.deepEqual(wire.filter(row => row.method === "session.tasks.cancel").map(row => [row.sid, row.task]), [[c.id, "job"]]);
  assert.deepEqual(wire.filter(row => row.method === "session.send").map(row => row.sid), [other.id, c.id, c.id]);
  assert.ok(wire.some(row => row.method === "session.abort" && row.sid === c.id));
});

test("SDK protocol mismatch gives a version and alternative", async t => {
  const h = setup(t, "incompatible");
  await assert.rejects(h.send("test"), /1\.0\.129.*ACP/);
});

test("SDK accepts a 20 second version check after readiness via a Windows cmd launcher", { skip: process.platform !== "win32", timeout: 45000 }, async t => {
  const root = mkdtempSync(path.join(tmpdir(), "sdk wrapper "));
  const bin = path.join(root, "copilot.cmd");
  const runtime = fileURLToPath(new URL("./fixtures/copilot-sdk.mjs", import.meta.url));
  writeFileSync(bin, [
    "@echo off", 'if "%1"=="--version" goto version',
    '"' + process.execPath + '" "' + runtime + '" "%~dp0wire" cmd', "exit /b",
    ":version", 'if exist "%~dp0cold" "' + process.execPath + '" -e "setTimeout(()=>{},20000)"',
    'echo ready>"%~dp0cold"', "echo 1.0.129",
  ].join("\r\n"));
  const connection = new ProviderConnections(path.join(root, "assistant"), undefined, { bin, sdk: {} });
  t.after(async () => { await connection.close(); removeTestDirectory(root); });
  await connection.models("copilot");
  assert.equal(connection.firstRun.limit(), undefined);
  const start = Date.now();
  const diagnostic = await connection.installation("copilot");
  assert.equal(diagnostic.version, "1.0.129");
  assert.ok(Date.now() - start >= 20000);
});

test("SDK accepts a 20 second handshake even after first readiness and closes its process", { timeout: 45000 }, async t => {
  const h = setup(t, "slow");
  await h.connection.models("copilot"); await h.connection.sdk!.restart();
  const start = Date.now();
  await h.connection.models("copilot");
  assert.ok(Date.now() - start >= 20000);
  await h.connection.close();
  const children = h.wire().filter(row => row.start);
  assert.equal(children.length, 2);
  for (const child of children) assert.throws(() => process.kill(child.pid, 0), { code: "ESRCH" });
});

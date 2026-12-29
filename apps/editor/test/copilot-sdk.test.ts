import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { testDirectory } from "../../../test/helpers/test-directory.ts";
import { AssistantConversations } from "../server/assistant-conversations.ts";
import { ProviderConnections } from "../server/provider-connections.ts";
import { RootAccess } from "../server/file-access.ts";
import type { AssistantConversation } from "../shared/assistant.ts";

const settings = { provider: "copilot", permissionMode: "read-only", model: "auto", reasoningEffort: "medium" } as const;
async function until(check: () => unknown, description: string) {
  for (const end = Date.now() + 10_000; !check(); await delay(10)) if (Date.now() > end) assert.fail(description);
}
const settled = (c: AssistantConversation) => until(() => c.turns.at(-1)?.status !== "inProgress", "missing terminal event");
function fixture(t: TestContext, silenceMs?: number) {
  const cleanup: (() => Promise<void>)[] = [];
  t.after(async () => { await Promise.all(cleanup.map(close => close())); });
  const root = testDirectory(t, "sdk-"), cwd = path.join(root, "assistant"), log = path.join(root, "rpc");
  const open = (acp = false) => {
    const old = process.env.LITZIO_COPILOT_ENGINE;
    if (acp) process.env.LITZIO_COPILOT_ENGINE = "acp"; else delete process.env.LITZIO_COPILOT_ENGINE;
    const connection = new ProviderConnections(cwd, undefined, { bin: process.execPath,
      args: [fileURLToPath(new URL(acp ? "./fixtures/copilot-acp.mjs" : "./fixtures/copilot-stdio.mjs", import.meta.url)), log],
      sdkLimits: { controlMs: 300, stopMs: 250, graceMs: 120, silenceMs, startMs: 5000 } });
    if (old === undefined) delete process.env.LITZIO_COPILOT_ENGINE; else process.env.LITZIO_COPILOT_ENGINE = old;
    const chat = new AssistantConversations(connection, new RootAccess([root]));
    const close = async () => { await chat.close(); await connection.close(); };
    cleanup.push(close);
    return { chat, connection, close, send: (message: string, id?: string) => chat.send({ id, message, model: "auto", reasoningEffort: "medium", folders: [] }, settings) };
  };
  const rows = (method: string) => readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line)).filter(row => row.method === method);
  return { open, rows, mark: (name: string) => writeFileSync(log + "." + name, "") };
}

test("SDK isolates a late resume from a concurrent response on the same process", async t => {
  const f = fixture(t), initial = f.open(), a = await initial.send("first");
  await settled(a); await initial.close();
  const host = f.open(), b = await host.send("hold");
  f.mark("slow");
  await assert.rejects(host.chat.resume(a.id, settings), /timed out/);
  await settled(b);
  assert.equal(b.turns[0]?.status, "completed");
  assert.equal(b.turns[0]?.items.at(-1)?.text, "still here");
  assert.equal(f.rows("session.resume")[0].pid, f.rows("session.send")[1].pid);
  assert.throws(() => host.chat.current(a.id), /Resume/);
});

test("SDK unconfirmed stop rotates the session, reads history without resuming old work and rolls back to the last ACP id", async t => {
  const f = fixture(t), host = f.open(), c = await host.send("stuck");
  await until(() => f.rows("session.send").length, "message");
  await host.chat.interrupt(c.id); await settled(c);
  assert.match(c.turns[0]!.error!, /confirm the stop/);
  await host.send("again", c.id); await settled(c);
  const latest = f.rows("session.send")[1].sessionId;
  assert.notEqual(latest, c.id);
  await host.close();
  const restart = f.open(), restored = await restart.chat.resume(c.id, settings);
  assert.deepEqual(restored.turns.flatMap(t => t.items.filter(i => i.kind === "user").map(i => i.text)), ["stuck", "again"]);
  assert.match(restored.turns[1]!.error!, /does not remember/);
  assert.deepEqual(f.rows("session.resume").map(r => r.sessionId), [latest]);
  assert.equal(f.rows("session.send").length, 2);
  await restart.close();
  const rollback = f.open(true);
  await rollback.chat.resume(c.id, settings);
  assert.equal(f.rows("session/load")[0].params.sessionId, latest);
  await rollback.send("COMPLETE THIS TURN", c.id);
  await settled(rollback.chat.current(c.id));
  assert.equal(f.rows("session/prompt")[0].params.sessionId, latest);
});

test("SDK restores around deleted sessions, preserving surviving segments and warning about missing history", async t => {
  const f = fixture(t), first = f.open(), c = await first.send("gone");
  await settled(c); await first.close(); f.mark(c.id);
  const host = f.open(), resumed = await host.chat.resume(c.id, settings);
  assert.match(resumed.turns[0]!.error!, /unavailable/);
  assert.match(resumed.turns[1]!.error!, /does not remember/);
  await host.send("new", c.id); await settled(resumed);
  assert.deepEqual(f.rows("session.send").map(r => r.message), ["gone", "new"]);
});

test("SDK distinguishes early cancellation, background tasks, policy, transient and terminal errors", async t => {
  const f = fixture(t), host = f.open();
  const c = await host.send("early");
  await host.chat.interrupt(c.id); await settled(c);
  assert.equal(c.turns.at(-1)?.status, "interrupted");
  assert.equal(f.rows("session.abort").length, 2);
  await host.send("background", c.id);
  await until(() => f.rows("session.send").length === 2, "background request");
  await assert.rejects(host.send("premature", c.id), /Stop/);
  await host.chat.interrupt(c.id); await settled(c);
  assert.equal(f.rows("session.tasks.cancel")[0].task, "shell");
  for (const [message, status] of [["blocked", "failed"], ["error", "failed"], ["retry", "completed"]] as const) {
    await host.send(message, c.id); await settled(c);
    assert.equal(c.turns.at(-1)?.status, status);
  }
  assert.equal(c.turns.at(-1)?.items.at(-1)?.text, "answer retry");
});

test("SDK does not time out silent tools or approvals and explains rejection", async t => {
  const f = fixture(t, 100), host = f.open(), c = await host.send("tool");
  await settled(c);
  assert.equal(c.turns.at(-1)?.status, "completed");
  await host.send("permission", c.id);
  await until(() => c.userInput, "approval");
  await delay(350);
  const q = c.userInput!;
  await host.chat.answer(c.id, q.turnId, q.requestId, { decision: { answers: ["Reject"] } });
  await settled(c);
  assert.ok(f.rows("session.permissions.handlePendingPermissionRequest")[0].result.feedback);
  assert.equal(f.rows("session.abort").length, 0);
});

test("SDK reconnects after exit, allows a slow second launch and reports sign-in", async t => {
  const f = fixture(t), host = f.open(), c = await host.send("exit");
  await settled(c); assert.equal(c.turns.at(-1)?.status, "failed");
  f.mark("restart");
  await host.send("after", c.id); await settled(c);
  assert.equal(c.turns.at(-1)?.status, "completed");
  assert.equal(f.rows("connect").length, 2);
  f.mark("signed-out");
  assert.equal((await host.connection.connection("copilot", await host.connection.installation("copilot"))).account, null);
});

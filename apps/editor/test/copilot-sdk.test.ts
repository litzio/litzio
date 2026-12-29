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
import type { AssistantConversation, AssistantQuestionRecord } from "../shared/assistant.ts";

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
  const rows = (method: string) => readFileSync(log, "utf8").split("\n").slice(0, -1).map(line => JSON.parse(line)).filter(row => row.method === method);
  return { open, rows, quota: (data: object) => writeFileSync(log + ".quota", JSON.stringify(data)), mark: (name: string) => writeFileSync(log + "." + name, "") };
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
  await host.chat.interrupt(c.id);
  await assert.rejects(host.send("while stopping", c.id), /Wait for the assistant response to finish\./);
  await settled(c);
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
  assert.equal(rollback.connection.sdk, undefined);
  await rollback.chat.resume(c.id, settings);
  assert.equal(f.rows("session/load")[0].params.sessionId, latest);
  await rollback.send("COMPLETE THIS TURN", c.id);
  await settled(rollback.chat.current(c.id));
  assert.equal(f.rows("session/prompt")[0].params.sessionId, latest);
});

test("SDK restores around deleted sessions, preserving surviving segments and warning about missing history", async t => {
  const f = fixture(t), first = f.open(), c = await first.send("gone");
  await settled(c); await first.close(); f.mark(c.id);
  const preview = f.open(), opened = await preview.chat.resume(c.id, settings);
  await preview.close();
  const host = f.open(), resumed = await host.chat.resume(c.id, settings);
  assert.deepEqual(f.rows("session.resume").map(r => r.sessionId), [c.id, c.id]);
  assert.deepEqual(resumed.turns.map(t => t.error), opened.turns.map(t => t.error));
  assert.match(resumed.turns[0]!.error!, /unavailable/);
  assert.match(resumed.turns[1]!.error!, /does not remember/);
  await host.send("new", c.id); await settled(resumed);
  assert.deepEqual(f.rows("session.send").map(r => r.message), ["gone", "new"]);
  await host.close();
  const restored = await f.open().chat.resume(c.id, settings);
  assert.equal(f.rows("session.resume").at(-1).sessionId, f.rows("session.send").at(-1).sessionId);
  assert.equal(restored.turns.at(-1)?.items.at(-1)?.text, "answer new");
});

test("SDK keeps the resumed session when stopped before the first user.message", async t => {
  const f = fixture(t), initial = f.open(), original = await initial.send("first");
  await settled(original); await initial.close();
  const host = f.open(), c = await host.chat.resume(original.id, settings);
  for (const message of ["before read", "before admission"]) {
    await host.send(message, c.id);
    await until(() => f.rows("session.send").some(r => r.message === message), message);
    await host.chat.interrupt(c.id); await settled(c);
    assert.equal(c.turns.at(-1)?.status, "interrupted", message);
    await host.send("next", c.id); await settled(c);
    assert.equal(f.rows("session.send").at(-1).sessionId, original.id);
    assert.deepEqual(c.turns.at(-1)?.items.map(i => i.text), ["next", "answer next"]);
  }
});

test("SDK distinguishes early cancellation, background tasks, policy, transient and terminal errors", async t => {
  const f = fixture(t), host = f.open();
  const c = await host.send("early");
  await host.chat.interrupt(c.id); await settled(c);
  assert.equal(c.turns.at(-1)?.status, "interrupted");
  assert.equal(f.rows("session.abort").length, 2);
  await host.send("background", c.id);
  await until(() => f.rows("session.send").length === 2, "background request");
  await host.send("follow", c.id);
  assert.equal(c.turns.at(-1)?.status, "inProgress");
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
  await host.send("skill read", c.id);
  await settled(c);
  assert.equal(f.rows("session.permissions.handlePendingPermissionRequest").at(-1).result.kind, "approve-once");
  for (const message of ["skill read manual", "skill read outside"]) {
    await host.send(message, c.id);
    await until(() => c.userInput, message);
    const card = c.userInput!;
    await host.chat.answer(c.id, card.turnId, card.requestId, { decision: { answers: ["Reject"] } });
    await settled(c);
    assert.equal(f.rows("session.permissions.handlePendingPermissionRequest").at(-1).result.kind, "reject");
  }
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

function ask(c: AssistantConversation) {
  const turn = c.turns.at(-1)!;
  const question: AssistantQuestionRecord = { requestId: "question", turnId: turn.id, delivery: "async", status: "pending",
    questions: [{ id: "0", header: "", question: "Where?", isOther: true, isSecret: false, options: [{ label: "Home", description: "" }] }] };
  turn.items.push({ id: "card", kind: "question", text: "", question });
  c.userInput = question;
  return question;
}

test("SDK accepts answers and messages during work and background tasks, waits for unread input and restores it once", async t => {
  const f = fixture(t), host = f.open();
  const c = await host.send("stuck");
  const users = (chat: AssistantConversation) => chat.turns.flatMap(t => t.items.filter(i => i.kind === "user").map(i => i.questionAnswer?.answers["0"]?.answers[0] ?? i.text));
  for (const message of ["stuck", "background"]) {
    if (message === "background") await host.send(message, c.id);
    const q = ask(c);
    assert.equal(c.supportsSteering, true);
    const activity = host.chat.listWithActivity()[0]?.activity;
    assert.ok(activity?.status === "waitingForUser");
    assert.equal(activity.userInput?.requestId, q.requestId);
    await host.chat.answer(c.id, q.turnId, q.requestId, { "0": { answers: ["Outside"] } });
    await until(() => q.status === "answered", "read answer");
    await assert.rejects(host.chat.send({ id: c.id, model: "changed", reasoningEffort: "medium", folders: [], message: "follow" }, settings), /locked/);
    await host.chat.send({ id: c.id, ...settings, permissionMode: "full-access", folders: [], message: "follow" }, settings);
    assert.equal(c.permissionMode, "read-only");
    assert.equal(c.turns.at(-1)?.status, "inProgress");
    await host.send("late", c.id);
    await settled(c);
    assert.equal(c.turns.at(-1)?.items.at(-1)?.text, "late reply");
  }
  const sends = f.rows("session.send");
  assert.equal(new Set(sends.map(r => r.clientTurnId)).size, 8);
  assert.ok(sends.every(r => r.mode === "immediate"));
  assert.equal(f.rows("session.permissions.setMode").length, 2);
  const expected = ["stuck", "Outside", "follow", "late", "background", "Outside", "follow", "late"];
  assert.deepEqual(users(c), expected);
  await host.close();
  const reopened = await f.open().chat.resume(c.id, settings);
  assert.deepEqual(users(reopened), expected);
  assert.deepEqual(reopened.turns.flatMap(t => t.items.flatMap(i => i.question ? [i.question.status] : [])), ["answered", "answered"]);
});

test("SDK leaves failed answers uncertain and isolates a cancelled steer echoed during the next prompt", async t => {
  const f = fixture(t), host = f.open(), c = await host.send("background");
  const q = ask(c);
  await assert.rejects(async () => host.chat.answer(c.id, q.turnId, q.requestId, { "0": { answers: ["lose answer"] } }), /delivery lost/);
  assert.equal(q.status, "unknown");
  assert.throws(() => host.chat.answer(c.id, q.turnId, q.requestId, { "0": { answers: ["Home"] } }), /expired/);
  await assert.rejects(host.send("reject steer", c.id), /delivery lost/);
  assert.ok(!c.turns[0]?.items.some(i => i.text === "reject steer"));
  await host.send("cancel me", c.id);
  await host.chat.interrupt(c.id); await settled(c);
  assert.equal(c.turns[0]?.status, "interrupted");
  assert.equal(c.turns[0]?.items.at(-1)?.text, "cancel me");
  await host.send("next", c.id); await settled(c);
  assert.deepEqual(c.turns.at(-1)?.items.map(i => i.text), ["next", "answer next"]);
  assert.equal(f.rows("session.send").length, 5);
  await host.send("background", c.id);
  const unread = ask(c);
  await host.chat.answer(c.id, unread.turnId, unread.requestId, { "0": { answers: ["unread answer"] } });
  await host.chat.interrupt(c.id); await settled(c);
  assert.equal(unread.status, "unknown");
});

test("SDK shares only normalized Copilot quotas, separated by account and connection", async t => {
  const f = fixture(t), host = f.open(), sdk = host.connection.sdk!;
  const ready = await host.connection.connection("copilot", await host.connection.installation("copilot"));
  assert.equal(ready.copilotAccountUsage, true);
  assert.equal(f.rows("account.getQuota").length, 0, "readiness does not fetch quotas");
  const chat = { entitlementRequests: 100, usedRequests: 20, remainingPercentage: 78.5, resetDate: "2001-01-01", accountId: "private" };
  f.quota({ completions: chat, premium_interactions: { entitlementRequests: 0, remainingPercentage: 0 }, chat });
  const [a, b] = await Promise.all([sdk.accountUsage(), sdk.accountUsage()]);
  assert.deepEqual(a, { provider: "copilot", checkedAt: a.checkedAt, copilotLimits: [{ kind: "chat", remaining: 78.5 }] });
  assert.deepEqual(b, a);
  assert.deepEqual(await sdk.accountUsage(), a);
  assert.equal(f.rows("account.getQuota").length, 1);
  const reset = new Date(Date.now() + 86_400_000);
  f.quota({ premium_interactions: { ...chat, resetDate: reset.toISOString() }, chat: { isUnlimitedEntitlement: true } });
  f.mark("other");
  await sdk.authenticated();
  assert.deepEqual((await sdk.accountUsage()).copilotLimits, [
    { kind: "premium_interactions", remaining: 78.5, resetsAt: reset.getTime() / 1000 }, { kind: "chat", remaining: "unlimited" },
  ]);
  await sdk.restart();
  await sdk.authenticated();
  f.quota({ premium_interactions: { entitlementRequests: -1 }, chat: { entitlementRequests: 20 } });
  assert.deepEqual((await sdk.accountUsage()).copilotLimits, [{ kind: "premium_interactions", remaining: "unlimited" }]);
  sdk.invalidateUsage();
  f.quota({});
  assert.deepEqual((await sdk.accountUsage()).copilotLimits, []);
  sdk.invalidateUsage();
  f.mark("missing");
  const unsupported = await sdk.accountUsage();
  assert.deepEqual(unsupported, { provider: "copilot", checkedAt: unsupported.checkedAt, rateLimitsError: "Unavailable" });
  assert.equal(f.rows("connect").length, 2);
});

test("SDK quota timeout does not block sending or diagnostics", async t => {
  const f = fixture(t), host = f.open(), sdk = host.connection.sdk!;
  const first = await host.send("first");
  await settled(first);
  f.mark("slow-quota");
  let done = false;
  const pending = sdk.accountUsage().finally(() => { done = true; });
  await until(() => f.rows("account.getQuota").length, "quota request");
  await host.send("second", first.id); await settled(first);
  assert.equal(done, false);
  assert.equal(first.turns.at(-1)?.status, "completed");
  assert.equal((await pending).rateLimitsError, "Unavailable");
  assert.equal((await host.connection.connection("copilot", await host.connection.installation("copilot"))).connected, true);
  assert.equal(f.rows("connect").length, 1);
});

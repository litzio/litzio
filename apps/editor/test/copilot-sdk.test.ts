import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { testDirectory } from "../../../test/helpers/test-directory.ts";
import { AssistantConversations } from "../server/assistant-conversations.ts";
import type { SdkLimits } from "../server/copilot-sdk.ts";
import { ProviderConnections } from "../server/provider-connections.ts";
import { RootAccess } from "../server/file-access.ts";
import type { AssistantConversation, AssistantQuestionRecord } from "../shared/assistant.ts";

const settings = { provider: "copilot", permissionMode: "read-only", model: "auto", reasoningEffort: "medium" } as const;
async function until(check: () => unknown, description: string) {
  for (const end = Date.now() + 10_000; !check(); await delay(10)) if (Date.now() > end) assert.fail(description);
}
const settled = (c: AssistantConversation) => until(() => c.turns.at(-1)?.status !== "inProgress", "missing terminal event");
function fixture(t: TestContext, sdkLimits?: SdkLimits) {
  const cleanup: (() => Promise<void>)[] = [];
  t.after(async () => { await Promise.all(cleanup.map(close => close())); });
  const root = testDirectory(t, "sdk-"), cwd = path.join(root, "assistant"), log = path.join(root, "rpc");
  const open = (acp = false) => {
    const local = process.env.LITZIO_OLLAMA_ENGINE;
    delete process.env.LITZIO_OLLAMA_ENGINE;
    const old = process.env.LITZIO_COPILOT_ENGINE;
    if (acp) process.env.LITZIO_COPILOT_ENGINE = "acp"; else delete process.env.LITZIO_COPILOT_ENGINE;
    const connection = new ProviderConnections(cwd, undefined, { bin: process.execPath,
      args: [fileURLToPath(new URL(acp ? "./fixtures/copilot-acp.mjs" : "./fixtures/copilot-stdio.mjs", import.meta.url)), log],
      sdkLimits });
    if (local === undefined) delete process.env.LITZIO_OLLAMA_ENGINE; else process.env.LITZIO_OLLAMA_ENGINE = local;
    if (old === undefined) delete process.env.LITZIO_COPILOT_ENGINE; else process.env.LITZIO_COPILOT_ENGINE = old;
    const chat = new AssistantConversations(connection, new RootAccess([root]));
    const close = async () => { await chat.close(); await connection.close(); };
    cleanup.push(close);
    return { chat, connection, close, send: (message: string, id?: string) => chat.send({ id, message, model: "auto", reasoningEffort: "medium", folders: [] }, settings) };
  };
  const rows = (method: string) => readFileSync(log, "utf8").split("\n").slice(0, -1).map(line => JSON.parse(line)).filter(row => row.method === method);
  return { open, rows, quota: (data: object) => writeFileSync(log + ".quota", JSON.stringify(data)), mark: (name: string) => writeFileSync(log + "." + name, "") };
}

test("SDK compacts the current conversation and replays the provider marker without duplicating it", async t => {
  const f = fixture(t), host = f.open();
  const { skills } = await host.connection.skills("copilot");
  assert.deepEqual((await host.connection.skills("ollama")).skills, skills);
  const guide = skills.find(skill => skill.name === "litzio-guide")!;
  const c = await host.chat.send({ message: "$litzio-guide", skills: [guide], model: "auto", reasoningEffort: "medium", folders: [] }, settings);
  await settled(c);
  assert.deepEqual(f.rows("session.send")[0].attachments, [{ type: "file", path: guide.path, displayName: guide.name }]);
  assert.equal(c.supportsCompaction, true);
  await host.chat.compact(c.id, settings);
  await settled(c);
  assert.equal(c.turns.at(-1)?.items.length, 1);
  assert.deepEqual(c.tokenUsage, { used: 20, limit: 100 });
  await host.close();
  const reopened = f.open(), restored = await reopened.chat.resume(c.id, settings);
  assert.equal(restored.turns.flatMap(turn => turn.items).filter(item => item.kind === "compaction").length, 1);
  f.mark("hold-compact");
  await reopened.chat.compact(c.id, settings);
  await assert.rejects(reopened.chat.compact(c.id, settings), /Wait for/);
  await assert.rejects(reopened.send("blocked", c.id), /summarization/);
  await reopened.chat.interrupt(c.id);
  await settled(restored);
  assert.equal(restored.turns.at(-1)?.status, "interrupted");
  f.mark("unsupported");
  await reopened.chat.compact(c.id, settings);
  await settled(restored);
  assert.equal(restored.turns.at(-1)?.status, "failed");
  assert.match(restored.turns.at(-1)!.items[0]!.text, /Method not found/);
});

test("SDK isolates a late resume from a concurrent response on the same process", async t => {
  const f = fixture(t, { controlMs: 300 }), initial = f.open(), a = await initial.send("first");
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

test("SDK releases an automatic compaction after an unconfirmed stop and replays its late completion once", async t => {
  const f = fixture(t, { stopMs: 250 }), host = f.open(), c = await host.send("first");
  await settled(c);
  await host.send("stuck summary", c.id);
  const interrupted = c.turns.at(-1)!;
  await until(() => interrupted.items.some(item => item.kind === "compaction" && item.status === "inProgress"), "automatic compaction");
  await host.chat.interrupt(c.id);
  await assert.rejects(host.send("while stopping", c.id), /Wait for conversation summarization to finish\./);
  await settled(c);
  assert.match(interrupted.error!, /confirm the stop/);
  await until(() => f.rows("fixture.lateCompaction").some(row => row.sessionId === c.id), "late completion");
  assert.equal(interrupted.items.find(item => item.kind === "compaction")?.status, "failed");
  const next = await host.send("again", c.id);
  await settled(next);
  assert.equal(next.turns.at(-1)?.status, "completed");
  await host.close();
  const restored = await f.open().chat.resume(c.id, settings);
  assert.deepEqual(restored.turns.flatMap(turn => turn.items.filter(item => item.kind === "compaction").map(item => item.status)), ["completed"]);
});

test("SDK unconfirmed stop rotates the session, reads history without resuming old work and rolls back to the last ACP id", async t => {
  const f = fixture(t, { stopMs: 250 }), host = f.open(), c = await host.send("stuck");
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
  assert.ok(rollback.connection.sdkFor("ollama"));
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
  assert.equal(resumed.turns.at(-1)?.items.at(-1)?.phase, "commentary", "the phase announced before the text survives a value we do not know");
  await host.close();
  const restored = await f.open().chat.resume(c.id, settings);
  assert.equal(f.rows("session.resume").at(-1).sessionId, f.rows("session.send").at(-1).sessionId);
  assert.equal(restored.turns.at(-1)?.items.at(-1)?.text, "answer new");
  assert.equal(restored.turns.at(-1)?.items.at(-1)?.phase, undefined, "an unknown phase stays empty");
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
  const f = fixture(t, { graceMs: 120 }), host = f.open();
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
  assert.equal(c.turns.at(-1)?.items.at(-1)?.phase, "final_answer");
});

test("SDK does not time out silent tools or approvals and explains rejection", async t => {
  const f = fixture(t, { silenceMs: 100 }), host = f.open(), c = await host.send("tool");
  await settled(c);
  assert.equal(c.turns.at(-1)?.status, "completed");
  await host.send("permission", c.id);
  await until(() => c.userInput, "approval");
  await delay(350);
  const q = c.userInput!;
  await host.chat.answer(c.id, q.turnId, q.requestId, { decision: { answers: ["Reject"] } });
  await settled(c);
  assert.ok(f.rows("session.permissions.handlePendingPermissionRequest")[0].result.feedback);
  const shell = async (message: string, id?: string, permissionMode: "read-only" | "opened-folders" = "read-only") => {
    const chat = await host.chat.send({ id, ...settings, message, folders: [], permissionMode }, settings);
    await until(() => chat.userInput || chat.turns.at(-1)?.status !== "inProgress", message);
    return chat;
  };
  const answer = async (chat: AssistantConversation, choice: string, session = true) => {
    const card = chat.userInput!;
    assert.deepEqual(card?.questions[0]?.options?.map(o => o.label), ["1. Allow once", ...(session ? ["Allow for this session"] : []), "Reject"]);
    await host.chat.answer(chat.id, card.turnId, card.requestId, { decision: { answers: [choice] } });
    await settled(chat);
  };
  await answer(await shell("permission", c.id), "Allow for this session");
  assert.equal(f.rows("session.permissions.handlePendingPermissionRequest").at(-1).result.kind, "approve-once");
  await answer(await shell("permission manual", c.id), "Reject", false);
  await answer(await shell("permission bypass", c.id), "Reject", false);
  await answer(await shell("permission"), "Reject");
  const next = await shell("permission", c.id);
  assert.equal(next.userInput, undefined);
  assert.equal(next.turns.at(-1)?.items.at(-1)?.text, "approve-once");
  await answer(await shell("permission", c.id, "opened-folders"), "Reject");
  await answer(await shell("permission", c.id), "Reject");
  await host.send("skill read", c.id);
  await settled(c);
  assert.equal(f.rows("session.permissions.handlePendingPermissionRequest").at(-1).result.kind, "approve-once");
  await host.send("skill read directory", c.id);
  await until(() => c.userInput || c.turns.at(-1)?.status !== "inProgress", "skill directory read");
  assert.equal(c.userInput, undefined, "SDK directory reads should not need an approval card");
  assert.equal(c.turns.at(-1)?.items.at(-1)?.text, "approve-once");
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

test("SDK names the model of each answer, also after the history is read again, and leaves an unknown one empty", async t => {
  const f = fixture(t), host = f.open(), c = await host.send("models gpt-6-luna");
  await settled(c);
  for (const message of ["models claude-haiku-5.5", "models gpt-6-luna claude-haiku-5.5", "models gpt-6-luna none", "models auto"]) {
    await host.send(message, c.id); await settled(c);
  }
  const expected = ["gpt-6-luna", "claude-haiku-5.5", "claude-haiku-5.5", undefined, undefined];
  assert.deepEqual(c.turns.map(turn => turn.model), expected);
  assert.equal(c.model, "auto", "the choice stays Auto");
  await host.close();
  assert.deepEqual((await f.open().chat.resume(c.id, settings)).turns.map(turn => turn.model), expected);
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

test("SDK quota is read again after a response or a passed reset, not while a screen only stays open", async t => {
  const f = fixture(t), host = f.open(), sdk = host.connection.sdk!;
  let now = Date.now(); t.mock.method(Date, "now", () => now);
  const reads = () => f.rows("account.getQuota").length;
  const reset = now + 7_200_000;
  f.quota({ premium_interactions: { entitlementRequests: 100, remainingPercentage: 65, resetDate: new Date(reset).toISOString() } });
  await sdk.authenticated();
  await sdk.accountUsage();
  now += 3_600_000; await Promise.all([sdk.accountUsage("current"), sdk.accountUsage("current")]);
  assert.equal(reads(), 1);
  now = reset; await sdk.accountUsage("current"); await sdk.accountUsage("current");
  assert.equal(reads(), 2);
  await settled(await host.send("first"));
  await sdk.accountUsage("current"); await sdk.accountUsage("current");
  assert.equal(reads(), 3);
});

test("SDK quota timeout does not block sending or diagnostics", async t => {
  const f = fixture(t, { controlMs: 300 }), host = f.open(), sdk = host.connection.sdk!;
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

test("Ollama isolates models, steering and session failure from GitHub login and restart", async t => {
  const f = fixture(t, { graceMs: 120 }), { chat, connection } = f.open();
  const local = ollama(t, connection);
  f.mark("signed-out");
  const info = await connection.connection("ollama", await connection.installation("ollama"));
  assert.ok(info.connected && !info.copilotAccountUsage);
  const a = await chat.send({ ...local, folders: [], message: "background" }, local);
  assert.ok(a.supportsSteering && !a.copilot?.accountUsage);
  assert.equal(a.turns[0]?.model, "vision", "without a model from the provider, the one it was asked with");
  const b = await chat.send({ ...local, model: "text", reasoningEffort: "high", folders: [], message: "error" }, local);
  await settled(b);
  assert.equal(b.turns[0]?.status, "failed");
  assert.equal(a.turns[0]?.status, "inProgress");
  assert.deepEqual(f.rows("session.create").map(row => row.model), ["ollama/vision", "ollama/text"]);
  assert.equal(f.rows("session.send")[0].pid, f.rows("session.send")[1].pid);
  for (const method of ["auth.getStatus", "account.getQuota", "models.list"]) assert.deepEqual(f.rows(method), []);
  await assert.rejects(connection.models("copilot"), /Sign in/);
  assert.notEqual(f.rows("auth.getStatus")[0].pid, f.rows("session.send")[0].pid);
  connection.signIns.copilot = async () => true;
  connection.updateCli("copilot", () => {}, { action: "login" });
  await until(() => connection.updates.state("copilot").status === "succeeded", "login restart");
  const q = ask(a);
  await chat.answer(a.id, q.turnId, q.requestId, { "0": { answers: ["Home"] } });
  await until(() => q.status === "answered", "Ollama answer");
  await chat.send({ ...local, folders: [], id: a.id, message: "late" }, local);
  await settled(a);
  assert.equal(a.turns[0]?.items.at(-1)?.text, "late reply");
  assert.equal(a.turns[0]?.model, "vision");
  await chat.send({ ...local, folders: [], id: a.id, message: "models ollama/vision:latest" }, local);
  await settled(a);
  assert.equal(a.turns.at(-1)?.model, "vision:latest", "the provider's own name, without Copilot CLI's prefix");
  assert.ok(f.rows("session.send").filter(row => row.sessionId === a.id).every(row => row.mode === "immediate" && row.pid === f.rows("session.create")[0].pid));
});

test("SDK sessions list the assistant folder's skills on create and resume without config discovery", async t => {
  const f = fixture(t), first = f.open();
  const plugin = path.join(first.connection.cwd, ".agents", "skills", "litzio-plugin-fixture---review");
  mkdirSync(plugin, { recursive: true });
  writeFileSync(path.join(plugin, "SKILL.md"), "---\nname: review\ndescription: Review\n---\n");
  const c = await first.send("first"); await settled(c); await first.close();
  rmSync(plugin, { recursive: true });
  const host = f.open();
  await settled(await host.send("again", (await host.chat.resume(c.id, settings)).id));
  const [created, resumed] = [f.rows("session.create")[0], f.rows("session.resume")[0]];
  assert.deepEqual(created.skills.sort(), ["litzio-guide", "litzio-plugin-fixture---review", "litzio-workflows"]);
  assert.deepEqual(resumed.skills.sort(), ["litzio-guide", "litzio-workflows"]);
  for (const row of [created, resumed]) assert.notEqual(row.configDiscovery, true, "personal skills stay out");
});

function ollama(t: TestContext, connection: ProviderConnections) {
  const local = { ...settings, provider: "ollama" as const, model: "vision", reasoningEffort: "none", ollamaUrl: "http://localhost:1234" };
  connection.ollamaUrl = () => local.ollamaUrl;
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    if (!url.startsWith(local.ollamaUrl + "/api/")) throw new Error("Unexpected address");
    if (url.endsWith("/tags")) return Response.json({ models: ["vision", "text", "unknown"].map(name => ({ name })) });
    const { model } = JSON.parse(String(init?.body));
    return Response.json(model === "vision" ? { capabilities: ["vision"], thinking: { values: [false, true], default: true } }
      : model === "text" ? { thinking: { values: ["low", "high"], default: "low" } } : {});
  });
  return local;
}

test("Ollama binds inference on create and resume, switches effort and rejects a missing saved model", async t => {
  const f = fixture(t), host = f.open();
  const local = ollama(t, host.connection);
  const send = (message: string, id?: string) => host.chat.send({ ...local, message, folders: [], id }, local);
  const c = await send("skill read"); await settled(c);
  assert.equal(f.rows("session.permissions.handlePendingPermissionRequest")[0].result.kind, "approve-once");
  const row = f.rows("session.create")[0];
  assert.deepEqual(row.allowed, ["ollama/vision"]);
  assert.deepEqual(row.skills.sort(), ["litzio-guide", "litzio-workflows"]);
  assert.deepEqual(row.capi, { enabled: false });
  assert.deepEqual(row.inference, { reasoningEffort: "none",
    providers: [{ name: "ollama", type: "openai", baseUrl: local.ollamaUrl + "/v1", wireApi: "responses" }],
    models: [{ provider: "ollama", id: "vision", capabilities: { supports: { vision: true, reasoningEffort: true } } }] });
  local.reasoningEffort = "medium";
  await settled(await send("on", c.id));
  assert.equal(f.rows("session.model.switchTo").at(-1).effort, "medium");
  assert.equal(f.rows("session.resume").length, 0);
  local.model = "text"; local.reasoningEffort = "high";
  await settled(await send("switch", c.id));
  const switched = f.rows("session.resume")[0];
  assert.equal(switched.model, "ollama/text");
  assert.equal(switched.inference.reasoningEffort, "high");
  assert.equal(switched.inference.models[0].capabilities.supports.vision, false);
  local.ollamaUrl += "/new";
  const q = ask(c);
  await host.chat.answer(c.id, q.turnId, q.requestId, { "0": { answers: ["Home"] } });
  await until(() => f.rows("session.send").length === 4, "follow-up answer");
  await settled(c);
  assert.equal(q.status, "answered");
  assert.equal(f.rows("session.resume")[1].inference.providers[0].baseUrl, local.ollamaUrl + "/v1");
  local.model = "unknown";
  await settled(await send("default", c.id));
  assert.equal(f.rows("session.model.switchTo").at(-1).effort, null);
  assert.ok(f.rows("session.send").every(r => r.pid === row.pid && r.sessionId === c.id));
  await host.close();
  const next = f.open();
  next.connection.ollamaUrl = () => local.ollamaUrl;
  const restored = await next.chat.resume(c.id, local);
  assert.equal(restored.model, "unknown");
  assert.equal(restored.reasoningEffort, "");
  const resume = f.rows("session.resume").at(-1);
  assert.deepEqual(resume.allowed, ["ollama/unknown"]);
  assert.deepEqual(resume.capi, row.capi);
  assert.deepEqual(resume.inference, f.rows("session.resume").at(-2).inference);
  await next.close();
  const last = f.open();
  t.mock.method(globalThis, "fetch", async () => Response.json({ models: [{ name: "vision" }] }));
  await assert.rejects(last.chat.resume(c.id, local), /This conversation's model unknown is not in Ollama/);
  assert.equal(f.rows("session.resume").length, 4);
});

test("Ollama records a replacement session only after its first send", async t => {
  const f = fixture(t), initial = f.open(), local = ollama(t, initial.connection);
  const c = await initial.chat.send({ ...local, message: "lost", folders: [] }, local);
  await settled(c); await initial.close();
  f.mark(c.id);
  const host = f.open();
  const restored = await host.chat.resume(c.id, local);
  assert.equal(host.chat.list()[0]?.copilotSessions, undefined);
  assert.equal(restored.model, local.model);
  await host.chat.send({ ...local, id: c.id, message: "replacement", folders: [] }, local);
  await settled(restored);
  const latest = f.rows("session.send").at(-1).sessionId;
  assert.notEqual(latest, c.id);
  assert.deepEqual(host.chat.list()[0]?.copilotSessions, [c.id, latest]);
  await host.close();
});

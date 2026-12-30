import { spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { appendFileSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { CliDiagnostics } from "../../../../test/helpers/cli-diagnostics.ts";
const [log, mode] = process.argv.slice(2);
const record = value => { if (log) appendFileSync(log, JSON.stringify(value) + "\n"); };
record({ pid: process.pid, cwd: process.cwd(), home: process.env.CODEX_HOME ?? null });
const send = message => process.stdout.write(JSON.stringify(message) + "\n");
let hangInitialize = false;
if (mode === "orphan-hang-initialize-once" && !existsSync(log + ".orphan")) {
  writeFileSync(log + ".orphan", "orphan");
  // A detached descendant outside the stopped tree keeps this stdout open
  // after the fixture exits, so the Host cannot confirm termination.
  const orphan = spawn(process.execPath, ["-e", "setTimeout(() => {}, 120000)"], { stdio: ["ignore", "inherit", "ignore"], detached: true });
  orphan.unref(); record({ orphanPid: orphan.pid }); hangInitialize = true;
}
const threadFile = path.join(process.cwd(), "fixture-threads.json");
const threads = existsSync(threadFile) ? JSON.parse(readFileSync(threadFile, "utf8")) : {};
const persist = () => writeFileSync(threadFile, JSON.stringify(threads));
const notify = (method, params) => send({ method, params });
const model = (name, efforts) => ({ id: name, model: name, displayName: name, description: "한국어 모델", defaultReasoningEffort: efforts[0], supportedReasoningEfforts: efforts.map(reasoningEffort => ({ reasoningEffort, description: reasoningEffort })) });
const toolPending = new Map();
let usageOverride;
// Sign-in as the real app-server answers it: the response names the sign-in, its end arrives as a notification, and a
// cancelled sign-in also ends (unsuccessfully).
let signedIn = mode !== "logged-out", loginId;
const receive = line => {
  const message = JSON.parse(line); record(message);
  const { id, method, params } = message;
  // The request reached the provider, which announces the turn only later.
  if (mode === "delay-turn-start" && method === "turn/start" && !message.delayed) { setTimeout(() => receive(JSON.stringify({ ...message, delayed: true })), 3000); return; }
  if (id === undefined) return;
  if (toolPending.has(id)) {
    const pending = toolPending.get(id); toolPending.delete(id);
    if (message.result && pending.params.method !== "unsupported") {
      const thread = threads[pending.params.threadId], turn = thread.turns.at(-1);
      const item = { type: "dynamicToolCall", id, namespace: null, tool: pending.params.tool, arguments: pending.params.arguments, status: "completed", ...message.result };
      turn.items.push(item); persist(); notify("item/completed", { threadId: thread.id, turnId: turn.id, item });
    }
    if (pending.id !== undefined) send({ id: pending.id, result: message });
    return;
  }
  if (method === "fixture/cli") {
    const args = [...params.args, ...(params.hostFromEnvironment ? ["--host", process.env.LITZIO_HOST_ORIGIN ?? ""] : [])];
    const diagnostics = new CliDiagnostics([params.command, ...args]);
    const result = spawnSync(params.command, process.platform === "win32" ? args.map(arg => `"${arg.replaceAll('"', '""')}"`) : args, { encoding: "utf8", shell: process.platform === "win32", windowsHide: true, timeout: 10000 });
    let stderr = result.stderr;
    if (result.error || result.status !== 0) {
      diagnostics.mark("spawnSync returned", { pid: result.pid, status: result.status, signal: result.signal,
        error: result.error && { message: result.error.message, code: result.error.code },
        exitAndClose: "not observable separately with spawnSync" });
      stderr = `${stderr ?? ""}\n${diagnostics.format(result.stdout ?? "", stderr ?? "")}`;
    }
    send({ id, result: { status: result.status, stdout: result.stdout, stderr, path: process.env.PATH, hostOrigin: process.env.LITZIO_HOST_ORIGIN ?? null } }); return;
  }
  if (method === "fixture/tool") {
    const callId = randomUUID(), turn = threads[params.threadId].turns.at(-1);
    toolPending.set(callId, { id, params });
    send({ id: callId, method: params.method === "unsupported" ? "unsupported/request" : "item/tool/call", params: { ...params, namespace: null, turnId: params.turnId ?? turn.id, callId } }); return;
  }
  if (method === "fixture/approval") {
    const turn = threads[params.threadId].turns.at(-1);
    send({ id: params.requestId, method: params.method, params: { threadId: params.threadId, turnId: turn.id, ...params.input } });
    send({ id, result: {} }); return;
  }
  if (method === "fixture/question") {
    const turn = threads[params.threadId].turns.at(-1);
    send({ id: params.requestId, method: "item/tool/requestUserInput", params: { threadId: params.threadId, turnId: turn.id, questions: params.questions } });
    send({ id, result: {} }); return;
  }
  if (method === "fixture/async-question") {
    const thread = threads[params.threadId], turn = thread.turns.at(-1);
    const item = { type: "agentMessage", id: params.itemId, text: params.text ?? "Travel question", delivery: "async", questions: params.questions };
    turn.items.push(item); persist();
    notify("item/started", { threadId: thread.id, turnId: turn.id, item });
    notify("item/completed", { threadId: thread.id, turnId: turn.id, item });
    send({ id, result: {} }); return;
  }
  if (method === "fixture/resolved") {
    notify("serverRequest/resolved", params); send({ id, result: {} }); return;
  }
  if (!method) return;
  if (method === "fixture/token-usage") { notify("thread/tokenUsage/updated", params); send({id,result:{}}); return; }
  if (method === "fixture/usage") {
    usageOverride = params;
    notify(params.notification ?? "account/rateLimits/updated", { rateLimits: params.limits?.rateLimits });
    send({ id, result: {} }); return;
  }
  if (usageOverride && method === "account/read") { send({ id, result: { account: usageOverride.account } }); return; }
  if (usageOverride && method === "account/rateLimits/read") { send({ id, result: usageOverride.limits }); return; }
  if (method === "account/login/start") {
    loginId = randomUUID();
    send({ id, result: params.type === "chatgptDeviceCode" ? { type: params.type, loginId, verificationUrl: "https://auth.openai.com/codex/device", userCode: "ABCD-12345" }
      : { type: params.type, loginId, authUrl: "https://auth.openai.com/oauth/authorize?state=fixture" } });
    return;
  }
  if (method === "account/login/cancel") {
    const known = params.loginId === loginId; loginId = undefined;
    send({ id, result: { status: known ? "canceled" : "notFound" } });
    if (known) notify("account/login/completed", { loginId: params.loginId, success: false, error: "Login server error: Login was not completed" });
    return;
  }
  // The person finished in the browser, or the sign-in failed there.
  if (method === "fixture/login") {
    if (params.success) signedIn = true;
    notify("account/login/completed", { loginId, success: params.success, error: params.success ? null : "Login server error: access denied" });
    loginId = undefined; send({ id, result: {} }); return;
  }
  if (method === "hang") return;
  if (method === "exit") process.exit(3);
  if (method === "malformed") { process.stdout.write("not json\n"); return; }
  if (method === "fail" || mode === "account-fail" && method === "account/read") { send({ id, error: { message: "fixture error" } }); return; }
  if (method === "skills/list") {
    if (mode === "skills-fail") { send({ id, error: { message: "skills unavailable" } }); return; }
    send({ id, result: { data: [{ cwd: process.cwd(), skills: [
      { name: "litzio-guide", description: "Explain Litzio", path: path.join(process.cwd(), ".agents/skills/litzio-guide/SKILL.md"), enabled: true },
      { name: "disabled", description: "Disabled skill", path: "/disabled/SKILL.md", enabled: false }
    ], errors: [{ path: "/broken/SKILL.md", message: "invalid frontmatter" }] }] } }); return;
  }
  if (method === "thread/start") {
    const thread = { id: randomUUID(), turns: [], createdAt: Math.floor(Date.now() / 1000), updatedAt: Math.floor(Date.now() / 1000), cwd: process.cwd(), preview: "", status: { type: "idle" } };
    threads[thread.id] = thread; persist(); send({ id, result: { thread, model: params.model, reasoningEffort: "medium" } }); return;
  }
  if (method === "thread/resume") { send({ id, result: { thread: threads[params.threadId], model: "gpt-6.1-sol", reasoningEffort: "medium", turnsBackwardsCursor: null, itemsBackwardsCursor: null } }); return; }
  if (method === "thread/turns/list") {
    const turns = threads[params.threadId].turns, offset = Number(params.cursor ?? 0);
    send({ id, result: { data: turns.slice(offset, offset + 1).map(turn => ({ ...turn, items: turn.items.map(item => item.type === "userMessage" ? { ...item, content: [
      { type: "text", text: item.content.filter(part => part.type === "text").map(part => part.text).join(""), text_elements: [] },
      ...item.content.filter(part => part.type === "localImage" || part.type === "image"),
    ] } : item) })), nextCursor: offset + 1 < turns.length ? String(offset + 1) : null, backwardsCursor: null } }); return;
  }
  if (method === "thread/compact/start") {
    const { threadId } = params, item = { type: "contextCompaction", id: randomUUID() };
    const turn = { id: randomUUID(), status: "inProgress", items: [item] };
    threads[threadId].turns.push(turn);
    notify("turn/started", { threadId, turn });
    notify("item/started", { threadId, turnId: turn.id, item });
    send({ id, result: {} }); return;
  }
  if (method === "turn/start" || method === "turn/steer") {
    const thread = threads[params.threadId];
    const turn = method === "turn/start" ? { id: randomUUID(), status: "inProgress", items: [], itemsView: "full", error: null } : thread.turns.at(-1);
    if (method === "turn/steer" && (turn.id !== params.expectedTurnId || turn.status !== "inProgress")) { send({ id, error: { message: "No matching active turn" } }); return; }
    if (method === "turn/start") { thread.turns.push(turn); notify("turn/started", { threadId: thread.id, turn }); }
    const user = { type: "userMessage", id: randomUUID(), clientId: null, content: params.input }; turn.items.push(user);
    notify("item/completed", { threadId: thread.id, turnId: turn.id, item: user });
    if (method === "turn/start" && mode !== "install-screen") {
      const reasoning = { type: "reasoning", id: randomUUID(), summary: ["Checking the opened document.", "Checking folders."], content: ["PRIVATE RAW REASONING"] };
      const tool = { type: "commandExecution", id: randomUUID(), command: "Get-Content notes.md", cwd: process.cwd(), status: "completed", aggregatedOutput: "fixture", exitCode: 0, durationMs: 1, commandActions: [] };
      notify("item/started", { threadId: thread.id, turnId: turn.id, item: { ...reasoning, summary: [] } });
      for (const delta of ["Checking the opened ", "document."]) notify("item/reasoning/summaryTextDelta", { threadId: thread.id, turnId: turn.id, itemId: reasoning.id, summaryIndex: 0, delta });
      const empty = { type: "reasoning", id: randomUUID(), summary: [], content: ["PRIVATE RAW REASONING"] };
      turn.items.push(reasoning, empty, tool);
      notify("item/completed", { threadId: thread.id, turnId: turn.id, item: empty });
      for (const item of [reasoning, tool]) notify("item/completed", { threadId: thread.id, turnId: turn.id, item });
      const answer = { type: "agentMessage", id: randomUUID(), text: "Partial answer", phase: "final_answer" }; turn.items.push(answer);
      notify("item/started", { threadId: thread.id, turnId: turn.id, item: { ...answer, text: "" } });
      notify("item/agentMessage/delta", { threadId: thread.id, turnId: turn.id, itemId: answer.id, delta: answer.text });
      notify("thread/tokenUsage/updated", { threadId: thread.id, turnId: turn.id, tokenUsage: { total: { totalTokens: 2000 }, last: { totalTokens: 810 }, modelContextWindow: 1000 } });
    }
    persist(); send({ id, result: method === "turn/start" ? { turn } : { turnId: turn.id } });
    if (mode === "install-screen" && method === "turn/start") {
      const directory = params.input.find(part => part.type === "text" && part.text.startsWith("Install fixture from: "))?.text.slice("Install fixture from: ".length);
      if (!directory) throw new Error("Expected a plugin fixture directory");
      const callId = randomUUID();
      const tool = { threadId: thread.id, tool: "manage_plugins", arguments: { action: "install", directory } };
      toolPending.set(callId, { id: undefined, params: tool });
      send({ id: callId, method: "item/tool/call", params: { ...tool, namespace: null, turnId: turn.id, callId } });
    }
    return;
  }
  if (method === "fixture/edit") {
    const thread = threads[params.threadId], turn = thread.turns.at(-1);
    const item = { type: "fileChange", id: randomUUID(), status: "inProgress", changes: [{ path: params.path, kind: { type: "update", move_path: null }, diff: params.diff }] };
    notify("item/started", { threadId: thread.id, turnId: turn.id, item });
    // Like the real provider, disk may already be updated when started reaches the Host.
    writeFileSync(params.path, params.after); item.status = "completed"; turn.items.push(item);
    notify("item/completed", { threadId: thread.id, turnId: turn.id, item }); persist(); send({ id, result: {} }); return;
  }
  if (method === "fixture/fail") {
    const turn = threads[params.threadId].turns.at(-1); turn.status = "failed"; persist();
    notify("error", { threadId: params.threadId, turnId: turn.id, willRetry: false, error: { message: "Fixture terminal failure" } });
    send({ id, result: {} }); return;
  }
  if (method === "turn/interrupt" || method === "fixture/finish") {
    const thread = threads[params.threadId], turn = thread.turns.at(-1);
    if (method === "fixture/finish" && typeof params.finalText === "string") for (const item of turn.items.filter(item => item.type === "agentMessage")) item.text = params.finalText;
    turn.status = method === "turn/interrupt" ? "interrupted" : "completed";
    if (turn.items[0]?.type === "contextCompaction" && turn.status === "completed") {
      notify("thread/tokenUsage/updated", { threadId: thread.id, turnId: turn.id, tokenUsage: { last: { totalTokens: 110 }, modelContextWindow: 1000 } });
      notify("item/completed", { threadId: thread.id, turnId: turn.id, item: turn.items[0] });
      notify("thread/compacted", { threadId: thread.id, turnId: turn.id });
    }
    for (const item of turn.items.filter(item => item.type === "agentMessage")) notify("item/completed", { threadId: thread.id, turnId: turn.id, item });
    notify("turn/completed", { threadId: thread.id, turn }); persist(); send({ id, result: {} }); return;
  }
  if (method === "initialize" && hangInitialize) return;
  const responses = {
    initialize:{ userAgent: "fixture" },
    "model/list": mode === "install-screen" ? { data: [model("gpt-6-luna", ["low"])], nextCursor: null }
      : params?.cursor ? { data: [model("next-model", ["low"])], nextCursor: null } : { data: [model("gpt-6.1-sol", ["medium", "high"]), model("chosen-model", ["xhigh"])], nextCursor: "page-2" },
    "account/read": { account: !signedIn ? null : { type: "chatgpt", email: "fixture@example.invalid", planType: "plus" } },
    "account/rateLimits/read": { rateLimits: { primary: { usedPercent: 28, windowDurationMins: 300, resetsAt: 1900000000 }, secondary: null }, rateLimitsByLimitId: null },
    "mcpServerStatus/list": { data: [{ name: "fixture", runtimeStatus: null, authStatus: "notLoggedIn" }], nextCursor: null },
  };
  send({ id, result: responses[method] ?? { text: "안녕하세요", method } });
  if (method === "notify") send({ method: "fixture/notification", params: { text: "한글" } });
};
createInterface({ input: process.stdin }).on("line", receive).on("close", () => process.exit(0));

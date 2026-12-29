// Real SDK, synthetic runtime over framed JSON-RPC. Only write protocol facts.
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";

const [log, flag] = process.argv.slice(2);
const record = data => appendFileSync(log, JSON.stringify({ pid: process.pid, ...data }) + "\n");
process.stderr.write("private-synthetic-stderr\n");
record({ start: true, httpOnly: process.env.COPILOT_CLI_DISABLE_WEBSOCKET_RESPONSES === "true", loopback: process.env.NO_PROXY?.includes("127.0.0.1") });
const send = payload => {
  const body = JSON.stringify({ jsonrpc: "2.0", ...payload });
  process.stdout.write("Content-Length: " + Buffer.byteLength(body) + "\r\n\r\n" + body);
};
const event = (sessionId, type, data = {}) => send({ method: "session.event", params: {
  sessionId, event: { id: randomUUID(), type, data, timestamp: new Date().toISOString(), parentId: null },
} });
const complete = (id, content) => {
  event(id, "assistant.message_delta", { messageId: "m", deltaContent: content });
  event(id, "assistant.message", { messageId: "m", content });
  event(id, "session.idle");
};
let held, stopped, background, shell, deferred;
function handle({ id, method, params: p, result }) {
  if (!method) {
    if (result?.answer) complete(id, result.answer);
    return;
  }
  const sid = p?.sessionId;
  record({ method, sid, model: p?.model ?? p?.modelId, effort: p?.inference?.reasoningEffort ?? p?.reasoningEffort,
    mode: p?.mode, decision: p?.result?.kind, feedback: p?.result?.feedback, task: p?.id, mcp: !!p?.mcp?.servers?.litzio_host });
  const reply = result => send({ id, result });
  const lost = () => send({ id, error: { code: -32603, message: "Session not found" } });
  switch (method) {
    case "connect":
      if (flag === "slow" && existsSync(log + ".cold")) return setTimeout(() => reply({ protocolVersion: 4 }), 20000);
      writeFileSync(log + ".cold", "1");
      return reply({ protocolVersion: flag === "incompatible" ? 999 : 4 });
    case "auth.getStatus": return reply({ isAuthenticated: true });
    case "models.list": return reply({ models: [{ id: "test", name: "Test", supportedReasoningEfforts: ["low", "high"], defaultReasoningEffort: "low" }] });
    case "session.create":
      event(sid, "session.usage_info", { currentTokens: 17, tokenLimit: 400 });
      return reply({ sessionId: sid });
    case "session.tasks.list": return reply({ tasks: sid === shell ? [
      { id: "job", type: "shell", status: "running" }, { id: "past", type: "shell", status: "completed" },
    ] : sid === background ? [{ status: "running" }] : [] });
    case "session.tasks.cancel":
      if (sid !== shell || p.id !== "job") return reply({ cancelled: false });
      shell = undefined;
      reply({ cancelled: true });
      event(sid, "session.idle", { aborted: true });
      return;
    case "session.resume":
      if (flag === "delay") { setTimeout(() => { reply({ sessionId: sid }); complete(sid, "late restore"); record({ late: true }); }, 1500); return; }
      return existsSync(log + "." + sid) ? lost() : reply({ sessionId: sid });
    case "session.model.getCurrent": return reply({ modelId: "test", reasoningEffort: "high" });
    case "session.mode.get": return reply("interactive");
    case "session.permissions.setMode": return reply({ mode: p.mode });
    case "session.getMessages": return reply({ events: [] });
    case "session.permissions.handlePendingPermissionRequest": reply({}); return complete(sid, p.result.kind);
    case "session.abort":
      if (sid === deferred?.sid) {
        reply({});
        if (deferred.read) { deferred = undefined; return event(sid, "session.idle", { aborted: true }); }
        deferred.read = true;
        return event(sid, "user.message", { clientTurnId: deferred.turn });
      }
      if (flag === "job") return reply({});
      stopped = sid; return;
    case "session.send": {
      const text = p.prompt.split("User message:\n")[1].split("\n")[0];
      if (text === "missing") { writeFileSync(log + "." + sid, "1"); return lost(); }
      if (text === "slow-send") {
        setTimeout(() => {
          reply({ messageId: p.clientTurnId });
          event(sid, "user.message", { clientTurnId: p.clientTurnId });
          complete(sid, "ready");
        }, 1400);
        return;
      }
      if (text === "blocked") {
        event(sid, "session.warning", { warningType: "policy_blocked", originatingMessageId: "blocked-id", message: "Blocked by hook" });
        return reply({ messageId: "blocked-id" });
      }
      reply({ messageId: p.clientTurnId });
      if (text === "early") { deferred = { sid, turn: p.clientTurnId }; return; }
      event(sid, "user.message", { clientTurnId: p.clientTurnId, content: p.prompt });
      if (text === "job") { shell = sid; event(sid, "assistant.idle"); return; }
      if (text.startsWith("error-")) {
        event(sid, "session.error", { message: "retryable", errorType: "other" });
        if (text === "error-idle") return event(sid, "session.idle");
        if (text === "error-retry") setTimeout(() => complete(sid, "recovered"), 100);
        return;
      }
      if (text === "crash") process.exit(23);
      if (text === "hold" || text === "silent") { held = sid; event(sid, "assistant.reasoning_delta", { reasoningId: "r", deltaContent: "working" }); return; }
      if (text === "quiet-tool") {
        event(sid, "tool.execution_start", { toolName: "build", toolCallId: "long" });
        setTimeout(() => {
          event(sid, "tool.execution_complete", { toolCallId: "long", success: true });
          complete(sid, "built");
        }, 700);
        return;
      }
      if (text === "background") {
        background = sid;
        event(sid, "assistant.message", { messageId: "first", content: "first" });
        event(sid, "assistant.idle");
        setTimeout(() => {
          event(sid, "permission.requested", { requestId: randomUUID(), permissionRequest: { kind: "shell", fullCommandText: "echo background" } });
        }, 700);
        return;
      }
      if (text === "release") complete(held, "still here");
      if (text === "next" && stopped) complete(stopped, "STALE");
      if (text === "question") return send({ id: sid, method: "userInput.request", params: { sessionId: sid, question: "Choose", choices: ["A", "B"] } });
      if (text === "shell" || text === "read" || text === "write") {
        const file = path.join(path.dirname(log), "sample.txt");
        const permissionRequest = text === "shell" ? { kind: "shell", fullCommandText: "echo synthetic" }
          : text === "read" ? { kind: "read", path: file } : { kind: "write", fileName: file };
        return event(sid, "permission.requested", { requestId: randomUUID(), permissionRequest });
      }
      event(sid, "session.usage_info", { currentTokens: 19, tokenLimit: 400 });
      event(sid, "assistant.usage", { inputTokens: 10, outputTokens: 2 });
      return complete(sid, "done");
    }
    default: if (id !== undefined) reply({ status: "applied" });
  }
}
let buffer = Buffer.alloc(0);
process.stdin.on("data", bytes => {
  buffer = Buffer.concat([buffer, bytes]);
  for (;;) {
    const end = buffer.indexOf("\r\n\r\n");
    if (end < 0) break;
    const size = Number(buffer.toString("ascii", 0, end).match(/Content-Length: (\d+)/i)[1]), next = end + 4 + size;
    if (buffer.length < next) break;
    handle(JSON.parse(buffer.toString("utf8", end + 4, next)));
    buffer = buffer.subarray(next);
  }
});
process.stdin.on("end", () => process.exit(0));

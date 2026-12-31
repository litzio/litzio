import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";

// Use the exact JSON-RPC framing shipped with the SDK.
const require = createRequire(import.meta.resolve("@microsoft/copilot-sdk"));
const { createMessageConnection, StreamMessageReader, StreamMessageWriter, ResponseError } = require("vscode-jsonrpc/node");
const rpc = createMessageConnection(new StreamMessageReader(process.stdin), new StreamMessageWriter(process.stdout));
const log = process.argv[2];
const models = new Map(), pending = new Map(), late = new Map();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const record = value => appendFileSync(log, JSON.stringify(value) + "\n");
const rows = () => readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line));
process.stderr.write("fixture private stderr\n");
process.stdin.on("end", () => process.exit());
rpc.onRequest(async (method, params) => {
  const { sessionId, clientTurnId, prompt } = params ?? {};
  const message = prompt?.split("User message:\n")[1]?.split("\n")[0];
  record({ method, sessionId, message, attachments: params?.attachments, model: params?.model, modelId: params?.modelId, effort: params?.reasoningEffort,
    inference: params?.inference, capi: params?.github?.capi, allowed: params?.policy?.allowedModels, clientTurnId, mode: params?.mode,
    skills: params?.skills?.directories?.flatMap(directory => readdirSync(directory)), configDiscovery: params?.enableConfigDiscovery, pid: process.pid, result: params?.result, task: params?.id });
  function emit(type, data = {}) {
    const event = { id: randomUUID(), type, data, timestamp: new Date().toISOString(), parentId: null };
    if (["user.message", "assistant.message", "session.compaction_complete"].includes(type)) record({ sessionId, event });
    void rpc.sendNotification("session.event", { sessionId, event });
  }
  const events = () => rows().filter(row => row.sessionId === sessionId && row.event).map(row => row.event);
  function answer(content, model) {
    pending.delete(sessionId);
    const messageId = randomUUID();
    emit("assistant.message_start", { messageId, phase: "commentary" });
    emit("assistant.message_delta", { messageId, deltaContent: "partial" });
    emit("assistant.message", { messageId, content, phase: content === "answer new" ? "a later phase" : "final_answer", ...(model ? { model } : {}) });
    emit("session.idle");
  }
  switch (method) {
    case "connect":
      if (existsSync(log + ".restart")) await wait(450);
      return { protocolVersion: 4 };
    case "auth.getStatus": return { isAuthenticated: !existsSync(log + ".signed-out"), login: existsSync(log + ".other") ? "other" : "fixture" };
    case "account.getQuota": {
      if (existsSync(log + ".missing")) throw new ResponseError(-32601, "private account details");
      if (existsSync(log + ".slow-quota")) return new Promise(() => {});
      const file = log + ".quota";
      return { quotaSnapshots: existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {} };
    }
    case "models.list": return { models: [{ id: "auto", name: "Auto" }] };
    case "session.detach":
      // The CLI finishes after the SDK has given up waiting for the stop.
      if (pending.get(sessionId)?.message === "stuck summary") {
        emit("session.compaction_complete", { success: true });
        record({ method: "fixture.lateCompaction", sessionId });
      }
      return { success: true };
    case "session.create": models.set(sessionId, params.model); return { sessionId };
    case "session.resume":
      if (existsSync(log + ".slow")) await wait(490);
      if (existsSync(log + "." + sessionId) || !events().length) throw new ResponseError(-32603, "Session not found: " + sessionId);
      models.set(sessionId, params.model);
      return { sessionId };
    case "session.getMessages": return { events: events() };
    case "sessions.readPersistedEvents":
      if (existsSync(log + "." + sessionId)) throw new ResponseError(-32603, "No journal");
      return { cursorStatus: "ok", cursor: "next", hasMore: !params.cursor, events: params.cursor ? events().slice(1) : events().slice(0, 1) };
    case "session.model.getCurrent": return { modelId: models.get(sessionId) ?? "auto" };
    case "session.mode.get": return "interactive";
    case "session.permissions.setMode": return { mode: "manual" };
    case "session.mode.set": return { modeApplied: true };
    case "session.model.switchTo": return { status: "unchanged", modelId: models.get(sessionId), modelState: { reasoningEffort: params.reasoningEffort ?? undefined } };
    case "session.history.abortManualCompaction":
      pending.get(sessionId)?.();
      return { aborted: true };
    case "session.history.compact": {
      if (existsSync(log + ".unsupported")) throw new ResponseError(-32601, "Method not found");
      emit("session.compaction_start");
      if (existsSync(log + ".hold-compact")) {
        await new Promise(resolve => pending.set(sessionId, resolve));
        pending.delete(sessionId);
        emit("session.compaction_complete", { success: false, outcomeReason: "cancelled" });
        return { success: false, tokensRemoved: 0, messagesRemoved: 0 };
      }
      const result = { success: true, tokensRemoved: 30, messagesRemoved: 1, contextWindow: { tokenLimit: 100, currentTokens: 20, messagesLength: 1 } };
      emit("session.compaction_complete", result);
      return result;
    }
    case "session.send": {
      const user = delivery => emit("user.message", { content: prompt, clientTurnId, delivery });
      if (message === "reject steer") throw new ResponseError(-32603, "delivery lost");
      if (message === "cancel me" || prompt.includes("unread answer")) late.set(sessionId, user);
      else if (message === "late") {
        emit("session.idle");
        setTimeout(() => { user("idle"); answer("late reply"); }, 90);
      } else if (message === "follow" || message?.startsWith("Litzio question answers")) {
        if (prompt.includes("lose answer")) throw new ResponseError(-32603, "delivery lost");
        user("steering");
        if (!pending.has(sessionId)) answer("answer received");
      } else {
        pending.set(sessionId, { message, user });
        if (message === "before admission") return new Promise((_, reject) => pending.set(sessionId, { message, reject }));
        if (message === "before read") late.set(sessionId, user);
        else if (message === "blocked") emit("session.warning", { warningType: "policy_blocked", message: "Policy refused input" });
        else if (message === "exit") process.exit(9);
        else if (message !== "early") {
          user("idle");
          if (late.has(sessionId)) {
            late.get(sessionId)("idle");
            late.delete(sessionId);
            answer("cancelled echo");
          }
          if (message === "retry" || message === "error") emit("session.error", { message: "Server error", errorType: "network" });
          // "models a b": one answer from each; "none" does not name its model.
          if (message?.startsWith("models ")) {
            const names = message.split(" ").slice(1), last = names.pop();
            for (const model of names) emit("assistant.message", { messageId: randomUUID(), content: "step", model });
            answer("answered", last === "none" ? undefined : last);
            return { messageId: randomUUID() };
          }
          if (message === "hold") setTimeout(answer, 630, "still here");
          else if (message === "stuck summary") emit("session.compaction_start");
          else if (message === "background") emit("assistant.idle");
          else if (message?.startsWith("permission")) emit("permission.requested", { requestId: randomUUID(), permissionRequest: { kind: "shell",
            managedApprovalRequired: message === "permission manual", requestSandboxBypass: message === "permission bypass", fullCommandText: "echo test", possiblePaths: [], commands: [] } });
          else if (message?.startsWith("skill read")) {
            const directory = path.resolve(".agents", "skills", "litzio-guide");
            const file = message === "skill read directory" ? directory : path.join(directory, "SKILL.md");
            emit("permission.requested", { requestId: randomUUID(), permissionRequest: {
              kind: "read", intention: "Read guide", path: file, managedApprovalRequired: message === "skill read manual",
              resolvedPath: message === "skill read outside" ? path.resolve("..", "rpc") : file,
            } });
          }
          else if (message === "tool") {
            emit("tool.execution_start", { toolCallId: "tool", toolName: "run" });
            setTimeout(() => { emit("tool.execution_complete", { toolCallId: "tool", success: true }); answer("finished"); }, 400);
          } else if (!["error", "stuck"].includes(message)) answer("answer " + message);
        }
      }
      return { messageId: randomUUID() };
    }
    case "session.permissions.handlePendingPermissionRequest": answer(params.result.kind); return {};
    case "session.abort": {
      const turn = pending.get(sessionId);
      if (turn.reject) turn.reject(new ResponseError(-32603, "Plugin admission was canceled"));
      else if (turn.message === "early" && !turn.stopped) { turn.stopped = true; turn.user(); }
      else if (turn.message === "stuck" || turn.message === "stuck summary") return new Promise(() => {});
      else if (turn.message !== "background") emit("session.idle", { aborted: true });
      return {};
    }
    case "session.tasks.list": return { tasks: pending.get(sessionId)?.message === "background" ? [{ id: "shell", status: "running" }] : [] };
    case "session.tasks.cancel": emit("session.idle", { aborted: true }); return { success: true };
    default: return {};
  }
});
rpc.listen();

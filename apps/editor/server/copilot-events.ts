import type { PermissionRequest, SessionEvent } from "@microsoft/copilot-sdk";
import type { RequestPermissionRequest, SessionNotification } from "@agentclientprotocol/sdk";
import type { AssistantConversation, AssistantMessagePhase } from "../shared/assistant.ts";
import { answeringModel, itemFrom, messagePhase } from "./assistant-provider-items.ts";

/** Use the same Host path checks and approval card on both transports. */
export function approval(id: string, request: PermissionRequest): RequestPermissionRequest {
  const files: string[] = [];
  let title: string = "intention" in request ? request.intention : request.kind;
  let kind: RequestPermissionRequest["toolCall"]["kind"] = "other";
  switch (request.kind) {
    case "read": kind = "read"; files.push(request.path); break;
    case "write":
      kind = "edit"; files.push(request.fileName);
      for (const edit of request.fileEdits ?? []) {
        if (edit.before) files.push(edit.before.path);
        if (edit.after) files.push(edit.after.path);
      }
      break;
    case "shell": kind = "execute"; title = request.fullCommandText; break;
    case "url": kind = "fetch"; title = request.url; break;
    case "mcp": title = request.toolTitle; break;
  }
  return { sessionId: id, options: [{ kind: "allow_once", optionId: "once", name: "Allow once" }],
    toolCall: { kind, title, toolCallId: request.toolCallId ?? id, rawInput: request,
      locations: [...new Set(files)].map(path => ({ path })) } };
}

type ToolUpdate = (update: SessionNotification["update"]) => void;
/** One projection per turn or history segment. Deltas are replaced by the matching final message. */
export function transcript(conversation: AssistantConversation, tool: ToolUpdate) {
  const writes = new Map<string, Extract<PermissionRequest, { kind: "write" }>>();
  const phases = new Map<string, AssistantMessagePhase>();
  return (event: SessionEvent) => {
    if (event.agentId) return;
    const turn = conversation.turns.at(-1);
    if (event.type === "user.message") {
      if (turn?.status === "inProgress") return;
      const { content, clientTurnId } = event.data;
      const marker = "User message:\n", start = content.indexOf(marker);
      const item = itemFrom({ type: "userMessage", id: event.id, content: [{ type: "text", text: start < 0 ? content : content.slice(start + marker.length) }] }, "provider-history");
      if (item) conversation.turns.push({ id: clientTurnId ?? event.id, status: "completed", items: [item] });
      return;
    }
    if (event.type === "session.usage_info") {
      conversation.tokenUsage = { used: event.data.currentTokens, limit: event.data.tokenLimit };
      return;
    }
    if (!turn) return;
    switch (event.type) {
      case "session.compaction_start":
      case "session.compaction_complete": {
        const id = event.data.compactionAttemptId;
        const markers = turn.items.filter(item => item.kind === "compaction");
        const marker = markers.find(item => item.id === id)
          ?? markers.find(item => item.status === "inProgress" || item.status === "stopping");
        const item = marker ?? { id: id ?? event.id, kind: "compaction" as const, text: "", status: "inProgress" };
        if (!marker) turn.items.push(item);
        if (id) item.id = id;
        if (event.type === "session.compaction_start") break;
        const { success, postCompactionTokens, error, outcomeReason, failureReason } = event.data;
        item.text = error ?? failureReason ?? outcomeReason ?? "";
        item.status = success ? "completed" : item.status === "stopping" || /cancel|abort/i.test(item.text) ? "interrupted"
          : /no.?history|nothing|no.?applicable|too.?short|insufficient/i.test(item.text) ? "empty" : "failed";
        if (success) conversation.tokenUsage = postCompactionTokens === undefined ? undefined
          : { used: postCompactionTokens, limit: conversation.tokenUsage?.limit ?? null };
        break;
      }
      case "assistant.message_start": {
        // Deltas do not carry the phase.
        const phase = messagePhase(event.data.phase);
        if (phase) phases.set(event.data.messageId, phase);
        break;
      }
      case "assistant.message_delta": case "assistant.message":
      case "assistant.reasoning_delta": case "assistant.reasoning": {
        const data = event.data, id = "messageId" in data ? data.messageId : data.reasoningId;
        let item = turn.items.find(item => item.id === id);
        if (!item && !("deltaContent" in data ? data.deltaContent : data.content)) break;
        if (!item) {
          const phase = phases.get(id);
          item = { id, kind: "messageId" in data ? "assistant" : "reasoning", text: "", ...(phase ? { phase } : {}) };
          turn.items.push(item);
        }
        item.text = "deltaContent" in data ? item.text + data.deltaContent : data.content;
        if (event.type === "assistant.message") {
          const phase = messagePhase(event.data.phase);
          if (phase) item.phase = phase;
          const ollama = conversation.provider === "ollama", model = answeringModel(event.data.model, ollama);
          if (model) turn.model = model;
          // An answer that does not name its model gets no earlier answer's name; Ollama keeps the model it was asked with.
          else if (!ollama) delete turn.model;
        }
        break;
      }
      case "assistant.usage": {
        const { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens } = event.data;
        if (inputTokens !== undefined && outputTokens !== undefined) conversation.copilotUsage = {
          ...conversation.copilotUsage, prompt: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens, cachedReadTokens: cacheReadTokens, cachedWriteTokens: cacheWriteTokens } };
        break;
      }
      case "permission.requested": {
        const req = event.data.permissionRequest;
        if (req.kind === "write" && req.toolCallId) writes.set(req.toolCallId, req);
        break;
      }
      case "tool.execution_start": {
        const { toolName, toolTitle, mcpToolName, toolCallId, arguments: args } = event.data;
        const command = args && typeof args === "object" && "command" in args && args.command;
        tool({ sessionUpdate: "tool_call", toolCallId, status: "in_progress", kind: command ? "execute" : "other",
          title: typeof command === "string" ? command : mcpToolName ?? toolTitle ?? toolName });
        break;
      }
      case "tool.execution_complete": {
        const { toolCallId, success, fileEdits, error, result } = event.data;
        const write = writes.get(toolCallId);
        writes.delete(toolCallId);
        const diffs = (write?.fileEdits ?? []).flatMap(({ before, after }) => before && after && before.path === after.path
          ? [{ type: "diff" as const, path: after.path, oldText: before.content, newText: after.content }] : []);
        const text = result?.content ?? error?.message;
        tool({ sessionUpdate: "tool_call_update", toolCallId, status: success ? "completed" : "failed",
          ...(write || fileEdits?.length ? { kind: "edit" } : {}), locations: fileEdits?.map(({ path }) => ({ path })),
          content: [...diffs, ...(text ? [{ type: "content" as const, content: { type: "text" as const, text } }] : [])] });
      }
    }
  };
}

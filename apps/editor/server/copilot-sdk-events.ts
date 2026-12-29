import type { PermissionRequest, SessionEvent } from "@microsoft/copilot-sdk";
import type { RequestPermissionRequest, SessionNotification } from "@agentclientprotocol/sdk";
import type { AssistantConversation } from "../shared/assistant.ts";

type Update = SessionNotification["update"];
export type Show = (update: Update) => void;

/** Normalize provider details for the same folder checks and one-shot approval card as ACP. */
export function permissionRequest(sessionId: string, request: PermissionRequest): RequestPermissionRequest {
  let title: string = request.kind, kind: NonNullable<RequestPermissionRequest["toolCall"]["kind"]> = "other";
  let paths: string[] = [];
  switch (request.kind) {
    case "shell": title = request.fullCommandText; kind = "execute"; break;
    case "read": title = request.intention || "Read"; kind = "read"; paths = [request.resolvedPath ?? request.path]; break;
    case "write":
      title = request.intention || "Write"; kind = "edit";
      paths = [request.resolvedPath ?? request.fileName, ...request.fileEdits?.flatMap(edit =>
        [edit.before, edit.after].flatMap(file => file ? [file.path] : [])) ?? []];
      break;
    case "url": title = request.url; kind = "fetch"; break;
    case "mcp": title = request.serverName + " / " + request.toolName; break;
  }
  return { sessionId, toolCall: { toolCallId: request.toolCallId ?? "permission", kind, title,
    rawInput: request, locations: [...new Set(paths)].map(path => ({ path })) },
    options: [{ kind: "allow_once", name: "Allow once", optionId: "once" }] };
}

export function resumesWork(event: SessionEvent) {
  return !event.agentId && ["assistant.turn_start", "assistant.message", "assistant.message_delta",
    "assistant.reasoning", "assistant.reasoning_delta", "tool.execution_start"].includes(event.type);
}

export function projection(conversation: AssistantConversation, show: Show) {
  const streams = new Map<string, string>();
  const edits = new Map<string, Extract<PermissionRequest, { kind: "write" }>>();
  const chunk = (reasoning: boolean, id: string, text: string, final: boolean) => {
    const previous = streams.get(id) ?? "";
    if (final) streams.delete(id); else streams.set(id, previous + text);
    const next = final && previous ? text.startsWith(previous) ? text.slice(previous.length) : "" : text;
    if (next) show({ sessionUpdate: reasoning ? "agent_thought_chunk" : "agent_message_chunk", content: { type: "text", text: next } });
  };
  return (event: SessionEvent) => {
    if (event.agentId) return;
    switch (event.type) {
      case "user.message":
        show({ sessionUpdate: "user_message_chunk", content: { type: "text", text: event.data.content } }); break;
      case "assistant.message_delta": chunk(false, event.data.messageId, event.data.deltaContent, false); break;
      case "assistant.message": chunk(false, event.data.messageId, event.data.content, true); break;
      case "assistant.reasoning_delta": chunk(true, event.data.reasoningId, event.data.deltaContent, false); break;
      case "assistant.reasoning": chunk(true, event.data.reasoningId, event.data.content, true); break;
      case "session.mode_changed":
        if (conversation.copilot && event.data.newMode !== "autopilot") conversation.copilot.currentMode = event.data.newMode === "plan" ? "plan" : "agent";
        break;
      case "session.usage_info": conversation.tokenUsage = { used: event.data.currentTokens, limit: event.data.tokenLimit }; break;
      case "session.usage_checkpoint":
        conversation.copilotUsage = { ...conversation.copilotUsage, cost: { amount: event.data.totalNanoAiu, currency: "nano-AIU" } };
        break;
      case "assistant.usage": {
        const { inputTokens, outputTokens, reasoningTokens, cacheReadTokens, cacheWriteTokens } = event.data;
        if (inputTokens !== undefined && outputTokens !== undefined) conversation.copilotUsage = { ...conversation.copilotUsage,
          prompt: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens, thoughtTokens: reasoningTokens,
            cachedReadTokens: cacheReadTokens, cachedWriteTokens: cacheWriteTokens } };
        break;
      }
      case "permission.requested": {
        const request = event.data.permissionRequest;
        if (request.kind === "write" && request.toolCallId) edits.set(request.toolCallId, request);
        break;
      }
      case "tool.execution_start": {
        const { toolName, toolTitle, toolCallId, mcpToolName, arguments: args } = event.data;
        const file = args && typeof args === "object" && "path" in args && typeof args.path === "string" ? args.path : undefined;
        const command = args && typeof args === "object" && "command" in args && typeof args.command === "string" ? args.command : undefined;
        show({ sessionUpdate: "tool_call", toolCallId, title: command ?? mcpToolName ?? toolTitle ?? toolName,
          kind: command ? "execute" : /edit|create|write/.test(toolName) ? "edit" : /view|read/.test(toolName) ? "read" : "other",
          locations: file ? [{ path: file }] : [], status: "in_progress" });
        break;
      }
      case "tool.execution_complete": {
        const { toolCallId, result, success, fileEdits, error } = event.data;
        const request = edits.get(toolCallId);
        edits.delete(toolCallId);
        const detail = result?.detailedContent ?? result?.content ?? error?.message ?? "";
        const diffs = request?.fileEdits?.flatMap(({ before, after }) => before && after && before.path === after.path
          ? [{ type: "diff" as const, path: after.path, oldText: before.content, newText: after.content }] : []) ?? [];
        show({ sessionUpdate: "tool_call_update", toolCallId, status: success ? "completed" : "failed",
          locations: fileEdits?.map(({ path }) => ({ path })), content: [
            { type: "content", content: { type: "text", text: detail } }, ...diffs,
          ] });
        break;
      }
    }
  };
}

import { compactionOnly } from "../shared/assistant.ts";
import { existsSync } from "node:fs";
import type { AssistantConversation, AssistantConversationActivity, AssistantConversationItem, AssistantQuestionRecord } from "../shared/assistant.ts";

const ACTIVITY_SUMMARY_LIMIT = 160;

function activityLine(text: string | undefined, line: "first" | "last" = "first"): string {
  if (typeof text !== "string") return "";
  const lines = text.trim().split(/[\r\n\u2028\u2029]+/);
  const value = lines.at(line === "first" ? 0 : -1)?.trim() ?? "";
  return value.length <= ACTIVITY_SUMMARY_LIMIT ? value
    : value.slice(0, ACTIVITY_SUMMARY_LIMIT - 1).replace(/[\uD800-\uDBFF]$/, "") + "…";
}

function activityWorkName(item: AssistantConversationItem): string {
  if (item.kind === "plan") return "Plan";
  // Transcript text for these items can contain a command, search query or file operands.
  switch (item.work?.kind) {
    case "execute": return "Run command";
    case "edit": return "Edit files";
    case "search": return "Search";
    case undefined: return item.toolResult ? item.text : "Tool";
    default: return item.text;
  }
}

export function isUncertainQuestion(item: AssistantConversationItem) {
  return item.question?.status === "unknown";
}

/** `answerable` tells whether the Host can still deliver an answer to the pending request. */
export function conversationActivity(conversation: AssistantConversation, answerable: (question: AssistantQuestionRecord) => boolean = () => false): AssistantConversationActivity | undefined {
  if (conversation.userInput) {
    const summary = activityLine(conversation.userInput.questions[0]?.question);
    // The conversation's pending request record; list its request fields, never answers or delivery state.
    // Approvals and secret forms expose only the summary and the request identifier.
    const question = conversation.userInput as AssistantQuestionRecord;
    if (question.status !== "pending") return { status: "waitingForUser", summary };
    const { requestId, turnId } = question;
    if (question.approval || question.questions.some(item => item.isSecret) || !answerable(question)) {
      return { status: "waitingForUser", summary, requestId };
    }
    const questions = question.questions.map(({ id, header, question, isOther, isSecret, options }) =>
      ({ id, header, question, isOther, isSecret, options: options?.map(({ label, description }) => ({ label, description })) ?? null }));
    return { status: "waitingForUser", summary, userInput: { requestId, turnId, questions } };
  }
  const newestFirst = conversation.turns.filter(turn => !compactionOnly(turn)).reverse();
  for (const turn of newestFirst) {
    const question = [...turn.items].reverse().find(isUncertainQuestion)?.question;
    if (question) return { status: "waitingForUser", summary: activityLine(question.questions?.[0]?.question) };
  }

  const running = newestFirst.find(turn => turn.status === "inProgress");
  if (running) {
    const items = [...running.items].reverse();
    const work = items.find(item => item.kind === "tool" || item.kind === "plan");
    const reply = items.find(item => item.kind === "assistant");
    return { status: "inProgress", summary: (work && activityLine(activityWorkName(work))) || activityLine(reply?.text, "last") };
  }

  const last = newestFirst[0];
  if (last?.status === "failed") return { status: "failed", turnId: last.id, summary: activityLine(last.error) };
  if (last?.status === "completed") {
    const reply = [...last.items].reverse().find(item => item.kind === "assistant");
    return { status: "completed", turnId: last.id, summary: activityLine(reply?.text) };
  }
}

/** UI history never needs large model-facing tool payloads. Apply again at the transport boundary
 * for already-loaded conversations; provider-owned history and model results remain intact. */
export function displayToolResult(result:NonNullable<AssistantConversationItem["toolResult"]>) {
  const bytes=Buffer.byteLength(JSON.stringify(result.contentItems),"utf8");
  if(bytes<=16*1024)return result;
  // Retain file identity and revision when omitting the returned document source.
  const receipts=result.contentItems.flatMap<any>(part=>{
    if(part.type!=="inputText" || !part.text)return [];
    try {const value=JSON.parse(part.text);
      if(value.workspace && value.documentRevision && (value.material || value.images))return [{workspace:value.workspace,documentRevision:value.documentRevision,contentRevision:value.contentRevision,
        ...(value.material ? {material:{pages:value.material.pages,items:value.material.items.map((item:any)=>({self_ref:item.self_ref}))}} : {runId:value.runId,images:value.images})}];
      return typeof value.path==="string" && /^[a-f0-9]{64}$/.test(value.revision) ? [{path:value.path,revision:value.revision,identity:value.identity}] : [];} catch {return [];}
  });
  return {...result,contentItems:[...receipts.map(value=>({type:"inputText",text:JSON.stringify(value)})),{type:"inputText",text:JSON.stringify({omitted:true,bytes,summary:"Tool result retained in provider history; omitted from display."})}]};
}
/** `lost`: whether the Host can no longer verify a file as the attachment it issued. */
export function conversationForDisplay(conversation:AssistantConversation,lost?:(file:string)=>boolean):AssistantConversation {
  let changed=false;
  const turns=conversation.turns.map(turn=>({...turn,items:turn.items.map(item=>{
    if(item.references?.length) {
      changed=true;
      item={...item,references:item.references.map(file=>({...file,unavailable:!existsSync(file.path)||!!lost?.(file.path)}))};
    }
    if(!item.toolResult)return item;
    const result=displayToolResult(item.toolResult);if(result===item.toolResult)return item;
    changed=true;return {...item,toolResult:result};
  })}));
  return changed ? {...conversation,turns} : conversation;
}

import { readFileSync, writeFileSync, renameSync, existsSync, unlinkSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { isAiProvider, type AssistantConversationInfo, type AssistantConversation, type AssistantQuestionRecord } from "../shared/assistant.ts";
import type { AttachmentRecord } from "./assistant-attachments.ts";
import { conversationProvider, providerEngine } from "./provider-engine.ts";
import { token } from "./provider-daemon-log.ts";
import type { repeatLog } from "./daemon-log.ts";

export type ConversationIndexEntry = AssistantConversationInfo & { attachments?: AttachmentRecord[]; copilotCliReasoningEffort?: string;
  /** Ollama conversations: the model its process served, used to reopen it. */
  ollamaModel?: string; questions?: { itemId: string; text: string; question: AssistantQuestionRecord }[] };

export const attachmentFileName = /^clipboard-[a-f0-9-]{36}\.(png|jpg|gif|webp)$/;

/** What the user can do about an index the Host refuses to read; the Host log has the cause. */
const UNAVAILABLE = {
  damaged: "The Assistant conversation history file (conversations.json) is damaged. Restore it from a backup, or move it out of the Assistant working folder to start without it. Attachment files are kept.",
  busy: "Another program is using the Assistant conversation history file (conversations.json). Try again in a moment.",
  unreadable: "The Assistant conversation history file (conversations.json) could not be read. Check the file in the Assistant working folder, then try again.",
  newer: "The Assistant conversation history file (conversations.json) has records from a newer version of the app. Update the app to open it.",
};

export class ConversationIndexUnavailable extends Error {
  constructor(problem: keyof typeof UNAVAILABLE) { super(UNAVAILABLE[problem]); }
}

/** Codes Windows and POSIX report while another program holds or guards the file. */
const BUSY = new Set(["EBUSY", "EPERM", "EACCES"]);
const LOG_GROUP = "conversation index";

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** The first item that fails validation, named for the Host log. An attachment's folder is not checked here: a record of another folder is only an unusable attachment. */
function invalidItem(value: unknown): string | undefined {
  if (!Array.isArray(value)) return "entries";
  const ids = new Set<string>(), files = new Set<string>();
  for (const entry of value as unknown[]) {
    if (!object(entry)) return "entry";
    if (typeof entry.id !== "string" || !entry.id || ids.has(entry.id)) return "id";
    if (typeof entry.title !== "string") return "title";
    if (!Array.isArray(entry.folders) || !entry.folders.every(folder => typeof folder === "string")) return "folders";
    if (!Number.isFinite(entry.createdAt)) return "createdAt";
    if (!Number.isFinite(entry.updatedAt)) return "updatedAt";
    if (entry.archivedAt !== undefined && !Number.isFinite(entry.archivedAt)) return "archivedAt";
    if (entry.provider !== undefined && !isAiProvider(entry.provider)) return "provider";
    if (entry.questions !== undefined && (!Array.isArray(entry.questions) || !entry.questions.every(record =>
      object(record) && typeof record.itemId === "string" && typeof record.text === "string" && object(record.question)))) return "questions";
    ids.add(entry.id);
    if (entry.attachments === undefined) continue;
    if (!Array.isArray(entry.attachments)) return "attachments";
    for (const record of entry.attachments as unknown[]) {
      if (!object(record) || record.owner !== entry.id || typeof record.file !== "string" ||
        !attachmentFileName.test(path.basename(record.file)) ||
        typeof record.digest !== "string" || !/^[a-f0-9]{64}$/.test(record.digest) ||
        typeof record.identity !== "string" || !/^\d+:\d+:-?\d+$/.test(record.identity) || files.has(record.file)) return "attachments";
      files.add(record.file);
    }
  }
}

/** Owns metadata file I/O; live conversations and attachment lifetimes stay with their existing owners. */
export class AssistantConversationIndex {
  /** The text of the last successful read or write. It rewrites the file when the file disappears while the Host runs. */
  private last?: string;
  /** Share the first read with attachment initialization without retaining the entries. */
  static open(cwd: string, log?: Pick<ReturnType<typeof repeatLog>, "report" | "end">) {
    const index = new AssistantConversationIndex(cwd, log);
    return { index, entries: index.read() };
  }
  /** `log`: the daemon log. The cause of a refusal is a code or the failed item and the file name, never contents or a folder. */
  constructor(private readonly cwd: string, readonly log?: Pick<ReturnType<typeof repeatLog>, "report" | "end">) {}
  private get file() { return path.join(this.cwd, "conversations.json"); }
  private unavailable(problem: ConstructorParameters<typeof ConversationIndexUnavailable>[0], cause: string) {
    // A panel that keeps asking repeats the same cause; the log folds it.
    this.log?.report(LOG_GROUP, `assistant conversation index unavailable ${cause} file=conversations.json`);
    return new ConversationIndexUnavailable(problem);
  }
  private failed(error: unknown, stage: string) {
    const code = String((error as NodeJS.ErrnoException).code ?? "unknown");
    return this.unavailable(BUSY.has(code) ? "busy" : "unreadable", `reason=${stage} code=${token(code)}`);
  }
  read(): ConversationIndexEntry[] | undefined {
    let bytes: Buffer;
    try { bytes = readFileSync(this.file); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw this.failed(error, "read");
      if (this.last === undefined) return undefined;
      // Removed while the Host runs: the Host's last known history replaces it.
      try { this.writeText(this.last); } catch (error) { throw this.failed(error, "rewrite"); }
      this.log?.report(LOG_GROUP, "assistant conversation index rewritten reason=missing file=conversations.json");
      return JSON.parse(this.last);
    }
    let text: string, entries: unknown;
    try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); entries = JSON.parse(text); }
    catch { throw this.unavailable("damaged", "reason=parse"); }
    const invalid = invalidItem(entries);
    if (invalid) throw this.unavailable(invalid === "provider" ? "newer" : "damaged", `reason=invalid item=${invalid}`);
    this.last = text;
    this.log?.end(LOG_GROUP);
    return entries as ConversationIndexEntry[];
  }
  save(conversation: AssistantConversation, attachments: AttachmentRecord[]) {
    const { id, folders, createdAt, updatedAt, provider, permissionMode, permissionFallback, archivedAt, workflow } = conversation;
    const questions = conversation.turns.flatMap(turn => turn.items.filter(item => item.question).map(item => ({ itemId: item.id, text: item.text, question: item.question! })));
    const previous = this.read() ?? [];
    // A title is set at creation and changed only by rename; a stale conversation object never restores an old one.
    const title = previous.find(entry => entry.id === id)?.title ?? conversation.title;
    const entries = previous.filter(entry => entry.id !== id);
    this.write([{ id, title, folders, createdAt, updatedAt, ...(provider ? { provider } : {}), ...(permissionMode ? { permissionMode } : {}), ...(permissionFallback ? { permissionFallback } : {}), ...(archivedAt ? { archivedAt } : {}),
        ...(workflow ? { workflow } : {}), ...(attachments.length ? { attachments } : {}),
        ...(questions.length ? { questions } : {}),
        ...(providerEngine(conversationProvider(conversation)) === "acp" && conversation.copilot?.reasoningEffortSource === "cli" ? { copilotCliReasoningEffort: conversation.reasoningEffort } : {}),
        ...(conversationProvider(conversation) === "ollama" ? { ollamaModel: conversation.model, copilotCliReasoningEffort: conversation.reasoningEffort } : {}) }, ...entries]);
  }
  /** Changes one entry in place; history order and updatedAt stay unchanged. */
  update(id: string, change: (entry: ConversationIndexEntry) => void) {
    const entries = this.read() ?? [], entry = entries.find(entry => entry.id === id);
    if (!entry) throw new Error("Conversation was not found.");
    change(entry);
    this.write(entries);
    return entry;
  }
  remove(id: string) { this.write((this.read() ?? []).filter(entry => entry.id !== id)); }
  write(entries: ConversationIndexEntry[]) { this.writeText(JSON.stringify(entries) + "\n"); }
  private writeText(text: string) {
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    try { writeFileSync(temporary, text, { flag: "wx" }); renameSync(temporary, this.file); this.last = text; }
    finally { if (existsSync(temporary)) unlinkSync(temporary); }
  }
}

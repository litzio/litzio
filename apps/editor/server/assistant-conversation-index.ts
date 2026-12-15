import { readFileSync, writeFileSync, renameSync, existsSync, unlinkSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { isAiProvider, type AssistantConversationInfo, type AssistantConversation, type AssistantQuestionRecord } from "../shared/assistant.ts";
import type { AttachmentRecord } from "./assistant-attachments.ts";
import { conversationProvider, providerEngine } from "./provider-engine.ts";

export type ConversationIndexEntry = AssistantConversationInfo & { attachments?: AttachmentRecord[]; copilotCliReasoningEffort?: string;
  /** Ollama conversations: the model its process served, used to reopen it. */
  ollamaModel?: string; questions?: { itemId: string; text: string; question: AssistantQuestionRecord }[] };

export const attachmentFileName = /^clipboard-[a-f0-9-]{36}\.(png|jpg|gif|webp)$/;

export class ConversationIndexUnavailable extends Error {
  constructor() {
    super("Assistant conversation index is unavailable. Restore conversations.json from a backup in the Assistant working folder, keep the attachments folder, and restart the Host.");
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validIndex(value: unknown, directory: string): value is ConversationIndexEntry[] {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>(), files = new Set<string>();
  for (const entry of value as unknown[]) {
    if (!object(entry) || typeof entry.id !== "string" || !entry.id || ids.has(entry.id) ||
      typeof entry.title !== "string" || !Array.isArray(entry.folders) || !entry.folders.every(folder => typeof folder === "string") ||
      !Number.isFinite(entry.createdAt) || !Number.isFinite(entry.updatedAt) ||
      (entry.archivedAt !== undefined && !Number.isFinite(entry.archivedAt)) ||
      (entry.provider !== undefined && !isAiProvider(entry.provider)) ||
      (entry.questions !== undefined && (!Array.isArray(entry.questions) || !entry.questions.every(record =>
        object(record) && typeof record.itemId === "string" && typeof record.text === "string" && object(record.question))))) return false;
    ids.add(entry.id);
    if (entry.attachments === undefined) continue;
    if (!Array.isArray(entry.attachments)) return false;
    for (const record of entry.attachments as unknown[]) {
      if (!object(record) || record.owner !== entry.id || typeof record.file !== "string" ||
        path.join(directory, path.basename(record.file)) !== record.file || !attachmentFileName.test(path.basename(record.file)) ||
        typeof record.digest !== "string" || !/^[a-f0-9]{64}$/.test(record.digest) ||
        typeof record.identity !== "string" || !/^\d+:\d+:-?\d+$/.test(record.identity) || files.has(record.file)) return false;
      files.add(record.file);
    }
  }
  return true;
}

/** Owns metadata file I/O; live conversations and attachment lifetimes stay with their existing owners. */
export class AssistantConversationIndex {
  private seen = false;
  /** Share the first read with attachment initialization without retaining the entries. */
  static open(cwd: string) {
    const index = new AssistantConversationIndex(cwd);
    return { index, entries: index.read() };
  }
  constructor(private readonly cwd: string) {}
  private get file() { return path.join(this.cwd, "conversations.json"); }
  read(): ConversationIndexEntry[] | undefined {
    let entries: unknown;
    try { entries = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(this.file))); }
    catch (error) {
      if (!this.seen && (error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw new ConversationIndexUnavailable();
    }
    if (!validIndex(entries, path.join(this.cwd, "attachments"))) throw new ConversationIndexUnavailable();
    this.seen = true;
    return entries;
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
  write(entries: ConversationIndexEntry[]) {
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    try { writeFileSync(temporary, JSON.stringify(entries) + "\n", { flag: "wx" }); renameSync(temporary, this.file); this.seen = true; }
    finally { if (existsSync(temporary)) unlinkSync(temporary); }
  }
}

import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { replaceFile } from "@litzio/file-commit";
import { isAiProvider, type AssistantConversationInfo, type AssistantHistoryNotice, type AssistantConversation, type AssistantQuestionRecord } from "../shared/assistant.ts";
import type { AttachmentRecord } from "./assistant-attachments.ts";
import { conversationProvider } from "./provider-engine.ts";
import { sessionIdPattern } from "./provider-session-log.ts";
import { token } from "./provider-daemon-log.ts";
import type { repeatLog } from "./daemon-log.ts";

export type ConversationIndexEntry = AssistantConversationInfo & { attachments?: AttachmentRecord[]; copilotCliReasoningEffort?: string;
  /** Ollama conversations: the model used for the last send, used to reopen it. */
  ollamaModel?: string;
  /** In order, including the original id and the current Copilot session. */
  copilotSessions?: string[]; questions?: { itemId: string; text: string; question: AssistantQuestionRecord }[] };

export const attachmentFileName = /^clipboard-[a-f0-9-]{36}\.(png|jpg|gif|webp)$/;

/** What the user can do when the index is unavailable; the Host log has the cause. */
const UNAVAILABLE = {
  denied: "You do not have permission to access the Assistant conversation history file (conversations.json). Check the permissions for the file and the Assistant working folder, then try again.",
  unwritable: "The Assistant conversation history file (conversations.json) could not be saved. Check the free disk space and the Assistant working folder, then try again.",
  damaged: "The Assistant conversation history file (conversations.json) is damaged, and the Host could not keep the original under another name, so it changed nothing. Check the free disk space and whether files can be saved in the Assistant working folder, then try again.",
  busy: "Another program is using the Assistant conversation history file (conversations.json). Try again in a moment.",
  unreadable: "The Assistant conversation history file (conversations.json) could not be read. Check the file in the Assistant working folder, then try again.",
  newer: "The Assistant conversation history file (conversations.json) has records from a newer version of the app. Update the app to open it.",
};

export class ConversationIndexUnavailable extends Error {
  constructor(problem: keyof typeof UNAVAILABLE) { super(UNAVAILABLE[problem]); }
}

const LOG_GROUP = "conversation index";
const BACKUP_LOG_GROUP = "conversation index backup";

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** The first item of one entry that fails validation, named for the Host log. `ids` and `files` belong to the entries before it. An attachment's folder is not checked here: a record of another folder is only an unusable attachment. */
function invalidItem(entry: unknown, ids: Set<string>, files: Set<string>): string | undefined {
  if (!object(entry)) return "entry";
  if (typeof entry.id !== "string" || !entry.id || ids.has(entry.id)) return "id";
  if (typeof entry.title !== "string") return "title";
  if (!Array.isArray(entry.folders) || !entry.folders.every(folder => typeof folder === "string")) return "folders";
  if (!Number.isFinite(entry.createdAt)) return "createdAt";
  if (!Number.isFinite(entry.updatedAt)) return "updatedAt";
  if (entry.copilotSessions !== undefined && ((entry.provider !== "copilot" && entry.provider !== "ollama") || !Array.isArray(entry.copilotSessions) ||
    entry.copilotSessions[0] !== entry.id || new Set(entry.copilotSessions).size !== entry.copilotSessions.length ||
    !entry.copilotSessions.every(id => typeof id === "string" && sessionIdPattern.test(id)))) return "copilotSessions";
  if (entry.archivedAt !== undefined && !Number.isFinite(entry.archivedAt)) return "archivedAt";
  if (entry.questions !== undefined && (!Array.isArray(entry.questions) || !entry.questions.every(record =>
    object(record) && typeof record.itemId === "string" && typeof record.text === "string" && object(record.question)))) return "questions";
  const own = new Set<string>();
  if (entry.attachments !== undefined) {
    if (!Array.isArray(entry.attachments)) return "attachments";
    for (const record of entry.attachments as unknown[]) {
      if (!object(record) || record.owner !== entry.id || typeof record.file !== "string" ||
        !attachmentFileName.test(path.basename(record.file)) ||
        typeof record.digest !== "string" || !/^[a-f0-9]{64}$/.test(record.digest) ||
        typeof record.identity !== "string" || !/^\d+:\d+:-?\d+$/.test(record.identity) || files.has(record.file) || own.has(record.file)) return "attachments";
      own.add(record.file);
    }
  }
  ids.add(entry.id);
  for (const file of own) files.add(file);
}

type Contents = { text: string; entries: ConversationIndexEntry[]; /** The failed item of each entry left out. */ skipped: string[] };
/** The readable entries, or why none of the file can be used. */
function parse(bytes: Buffer): Contents | { problem: "damaged" | "newer"; cause: string } {
  let text: string, value: unknown;
  try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); value = JSON.parse(text); }
  catch { return { problem: "damaged", cause: "reason=parse" }; }
  if (!Array.isArray(value)) return { problem: "damaged", cause: "reason=invalid item=entries" };
  if (value.some(entry => object(entry) && entry.provider !== undefined && !isAiProvider(entry.provider))) return { problem: "newer", cause: "reason=invalid item=provider" };
  const ids = new Set<string>(), files = new Set<string>(), skipped: string[] = [];
  const entries = value.filter(entry => {
    const item = invalidItem(entry, ids, files);
    if (item) skipped.push(item);
    return !item;
  });
  return { text, entries, skipped };
}

/** Owns metadata file I/O; live conversations and attachment lifetimes stay with their existing owners. */
export class AssistantConversationIndex {
  /** The last complete history read or written; only a Host that has seen none keeps one with unreadable entries. It rewrites the file when the file disappears or is damaged while the Host runs. */
  private last?: string;
  /** The file as last read, while it has entries left out of the list. It is kept under another name before a save drops them. */
  private incomplete?: Buffer;
  private notice?: AssistantHistoryNotice;
  /** Share the first read with attachment initialization without retaining the entries. */
  static open(cwd: string, log?: Pick<ReturnType<typeof repeatLog>, "report" | "end">) {
    const index = new AssistantConversationIndex(cwd, log);
    return { index, entries: index.read() };
  }
  /** `log`: the daemon log. The cause of a refusal is a code or the failed item and the file name, never contents or a folder. */
  constructor(private readonly cwd: string, readonly log?: Pick<ReturnType<typeof repeatLog>, "report" | "end">) {}
  private get file() { return path.join(this.cwd, "conversations.json"); }
  /** The complete history before the last save. */
  private get backup() { return `${this.file}.bak`; }
  /** What was recovered or left out, handed out once. */
  takeNotice() { const notice = this.notice; this.notice = undefined; return notice; }
  private unavailable(problem: ConstructorParameters<typeof ConversationIndexUnavailable>[0], cause: string) {
    // A panel that keeps asking repeats the same cause; the log folds it.
    this.log?.report(LOG_GROUP, `assistant conversation index unavailable ${cause} file=conversations.json`);
    return new ConversationIndexUnavailable(problem);
  }
  private failed(error: unknown, stage: "read" | "read-backup" | "write" | "rewrite") {
    const code = String((error as NodeJS.ErrnoException).code ?? "unknown");
    const problem = code === "EBUSY" ? "busy" : code === "EPERM" || code === "EACCES" ? "denied"
      : stage === "write" || stage === "rewrite" ? "unwritable" : "unreadable";
    return this.unavailable(problem, `reason=${stage} code=${token(code)}`);
  }
  read(): ConversationIndexEntry[] | undefined {
    let bytes: Buffer;
    try { bytes = readFileSync(this.file); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw this.failed(error, "read");
      if (this.last === undefined) return this.recover(undefined, "reason=missing");
      // Removed while the Host runs: the Host's last known history replaces it.
      bytes = Buffer.from(this.last);
      this.writeText(this.last, "rewrite");
      this.log?.report(LOG_GROUP, "assistant conversation index rewritten reason=missing file=conversations.json");
    }
    const contents = parse(bytes);
    if (!("problem" in contents)) return this.accept(bytes, contents);
    if (contents.problem === "newer") throw this.unavailable("newer", contents.cause);
    return this.recover(bytes, contents.cause);
  }
  private accept(bytes: Buffer, { text, entries, skipped }: Contents) {
    if (skipped.length) {
      // Repeated reads of the same file are one event.
      if (!this.incomplete?.equals(bytes)) this.notice = { kind: "skipped", count: skipped.length };
      this.log?.report(LOG_GROUP, `assistant conversation index entries left out count=${skipped.length} items=${[...new Set(skipped)].join(",")} file=conversations.json`);
    } else this.log?.end(LOG_GROUP);
    this.incomplete = skipped.length ? bytes : undefined;
    if (!skipped.length || this.last === undefined) this.last = text;
    return entries;
  }
  /** Nothing in the file is readable: this Host's last known history, else the backup, else an empty list replaces it. Without a file (`damaged` undefined) or a backup there is no history yet. */
  private recover(damaged: Buffer | undefined, cause: string) {
    let source = "memory", bytes = this.last === undefined ? undefined : Buffer.from(this.last);
    if (!bytes) {
      source = "backup";
      try { bytes = readFileSync(this.backup); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw this.failed(error, "read-backup"); }
      if (!damaged && !bytes) return undefined;
    }
    const originals = damaged ? [damaged] : [];
    let contents = bytes && parse(bytes);
    // A backup this version cannot judge may be intact, like the file itself.
    if (contents && "problem" in contents && contents.problem === "newer") throw this.unavailable("newer", `${contents.cause} source=backup`);
    if (!contents || "problem" in contents) {
      // Later saves replace the backup, so a damaged one is kept too.
      if (bytes) originals.push(bytes);
      source = "empty"; contents = { text: "[]\n", entries: [], skipped: [] };
    }
    this.replaceKeeping(originals, contents.text, "rewrite");
    this.log?.report(LOG_GROUP, `assistant conversation index recovered ${cause} source=${source} file=conversations.json`);
    const entries = this.accept(Buffer.from(contents.text), contents);
    this.notice = { kind: source === "empty" ? "emptied" : "restored" };
    return entries;
  }
  save(conversation: AssistantConversation, attachments: AttachmentRecord[], sendingSession?: string) {
    const { id, folders, createdAt, updatedAt, provider, permissionMode, permissionFallback, archivedAt, workflow } = conversation;
    const questions = conversation.turns.flatMap(turn => turn.items.filter(item => item.question).map(item => ({ itemId: item.id, text: item.text, question: item.question! })));
    const previous = this.read() ?? [];
    // A title is set at creation and changed only by rename; a stale conversation object never restores an old one.
    const saved = previous.find(entry => entry.id === id);
    // An empty replacement session may disappear when the CLI exits.
    const copilotSessions = sendingSession && sendingSession !== (saved?.copilotSessions?.at(-1) ?? id)
      ? [...(saved?.copilotSessions ?? [id]), sendingSession] : saved?.copilotSessions;
    const title = saved?.title ?? conversation.title;
    const entries = previous.filter(entry => entry.id !== id);
    this.write([{ id, title, folders, createdAt, updatedAt, ...(provider ? { provider } : {}), ...(permissionMode ? { permissionMode } : {}), ...(permissionFallback ? { permissionFallback } : {}), ...(archivedAt ? { archivedAt } : {}),
        ...(copilotSessions ? { copilotSessions } : {}),
        ...(workflow ? { workflow } : {}), ...(attachments.length ? { attachments } : {}),
        ...(questions.length ? { questions } : {}),
        ...(provider === "copilot" ? { copilotCliReasoningEffort: conversation.reasoningEffort } : {}),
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
    const text = JSON.stringify(entries) + "\n";
    if (this.incomplete) {
      this.replaceKeeping([this.incomplete], text);
      this.incomplete = undefined;
      return;
    }
    if (this.last !== undefined) {
      // The backup only helps a later recovery; the save goes on without it.
      try { this.put(this.backup, this.last, true); this.log?.end(BACKUP_LOG_GROUP); }
      catch (error) { this.log?.report(BACKUP_LOG_GROUP, `assistant conversation index backup failed code=${token(String((error as NodeJS.ErrnoException).code ?? "unknown"))} file=conversations.json.bak`); }
    }
    this.writeText(text);
  }
  /** The originals are on disk under other names before the file is replaced; a failure leaves no extra copies. */
  private replaceKeeping(originals: Buffer[], text: string, stage: "write" | "rewrite" = "write") {
    const kept: string[] = [];
    try {
      for (const original of originals) {
        const file = `${this.file}.damaged-${randomUUID()}`;
        try { this.put(file, original, true); kept.push(file); }
        catch (error) { throw this.unavailable("damaged", `reason=keep code=${token(String((error as NodeJS.ErrnoException).code ?? "unknown"))}`); }
      }
      this.writeText(text, stage);
    } catch (error) {
      try { for (const file of kept) rmSync(file, { force: true }); }
      catch (cleanupError) { throw this.failed(cleanupError, stage); }
      throw error;
    }
  }
  private writeText(text: string, stage: "write" | "rewrite" = "write") {
    try { this.put(this.file, text); }
    catch (error) { throw this.failed(error, stage); }
    this.last = text;
  }
  /** `flush`: the copy reaches the disk before the file it protects is replaced. */
  private put(file: string, data: string | Buffer, flush = false) {
    const temporary = `${file}.${randomUUID()}.tmp`;
    try { writeFileSync(temporary, data, { flag: "wx", flush }); replaceFile(temporary, file); }
    finally { rmSync(temporary, { force: true }); }
  }
}

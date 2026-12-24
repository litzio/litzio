import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { validateImage } from "./image-validation.ts";
import { token } from "./provider-daemon-log.ts";
import { ASSET_TYPES } from "../shared/asset-policy.ts";
import { ASSISTANT_TRANSPORT_LIMITS } from "../shared/assistant-limits.ts";
import type { AssistantFileReference } from "../shared/assistant.ts";
import { AssistantConversationIndex, attachmentFileName, type ConversationIndexEntry } from "./assistant-conversation-index.ts";

export type AttachmentRecord = { file: string; digest: string; identity: string; owner?: string };
type Record = AttachmentRecord;
const identity = (stat: fs.BigIntStats) => `${stat.dev}:${stat.ino}:${stat.birthtimeNs}`;
/** Only exact, Host-issued files receive the opened-folder exception. */
export class AssistantAttachments {
  private records: Record[] = [];
  private readonly directory: string;
  private readonly index: AssistantConversationIndex;
  constructor(cwd: string, initial = AssistantConversationIndex.open(cwd)) {
    this.index = initial.index;
    this.directory = path.join(cwd, "attachments");
    fs.mkdirSync(this.directory, { recursive: true });
    this.assertDirectory();
    this.records = initial.entries?.flatMap(entry => entry.attachments ?? []) ?? [];
    // Diagnosis only: the record of an unusable attachment stays in the index, and a file no index records is never adopted or deleted.
    const lost = this.records.flatMap(record => { const problem = this.problem(record); return problem ? [`${problem}:${path.basename(record.file)}`] : []; });
    if (lost.length) this.log(`assistant attachments unavailable count=${lost.length} files=${lost.slice(0, 20).join(",")}`);
    const kept = initial.entries ? 0 : fs.readdirSync(this.directory).filter(name => attachmentFileName.test(name)).length;
    if (kept) this.log(`assistant attachments kept without index count=${kept}`);
  }
  private log(message: string) { this.index.log?.report("assistant attachments", message); }
  readIndex() { return this.index.read(); }
  private assertDirectory() {
    for (let current = this.directory; ; current = path.dirname(current)) {
      if (fs.lstatSync(current).isSymbolicLink()) throw new Error("Attachment directory is unavailable.");
      if (path.dirname(current) === current) break;
    }
  }
  private persist(entries: ConversationIndexEntry[] | undefined, owner: string) {
    if (!entries) return;
    const entry = entries.find(entry => entry.id === owner);
    if (!entry) return;
    const attachments = this.owned(owner);
    if (attachments.length) entry.attachments = attachments; else delete entry.attachments;
    this.index.write(entries);
  }
  /** Why a recorded file is not the attachment the Host issued, without reading it; `bytes` also checks the digest. */
  private problem(record: Record) {
    if (path.dirname(record.file) !== this.directory) return "path";
    try {
      for (let current = record.file; ; current = path.dirname(current)) {
        if (fs.lstatSync(current).isSymbolicLink()) return "link";
        if (path.dirname(current) === current) break;
      }
      const stat = fs.statSync(record.file, { bigint: true });
      return stat.isFile() && identity(stat) === record.identity ? undefined : "identity";
    } catch (error) { return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unreadable"; }
  }
  /** Only these bytes are read as an attachment or sent to a provider. */
  private bytes(record: Record) {
    let problem: string | undefined = this.problem(record), bytes: Buffer | undefined;
    if (!problem) {
      try { bytes = fs.readFileSync(record.file); } catch { problem = "unreadable"; }
      if (bytes && createHash("sha256").update(bytes).digest("hex") !== record.digest) problem = "digest";
    }
    if (!bytes || problem) {
      this.log(`assistant attachment unavailable reason=${problem} file=${path.basename(record.file)}`);
      throw new Error("Attachment is unavailable.");
    }
    return bytes;
  }
  private usable(record: Record) {
    try { this.bytes(record); return true; } catch { return false; }
  }
  /** Display only: a recorded attachment whose file is gone or is no longer the recorded one. */
  unavailable(file: string) {
    const record = this.records.find(record => record.file === file);
    return !!record && !!this.problem(record);
  }
  upload(args: { mime: string; data: string; id?: string }) {
    if (!args || Object.keys(args).some(key => !["action", "mime", "data", "id"].includes(key)) || typeof args.data !== "string") throw new Error("Invalid image upload.");
    const bytes = Buffer.from(args.data, "base64");
    if (bytes.toString("base64") !== args.data) throw new Error("Invalid image upload.");
    validateImage(args.mime, bytes, ASSISTANT_TRANSPORT_LIMITS.requestBytes);
    const entries = this.readIndex();
    // No caller-controlled file name or directory is used.
    const file = path.join(this.directory, `clipboard-${randomUUID()}.${ASSET_TYPES[args.mime]}`);
    this.assertDirectory();
    fs.writeFileSync(file, bytes, { flag: "wx" });
    this.records.push({ file, identity: identity(fs.statSync(file, { bigint: true })), digest: createHash("sha256").update(bytes).digest("hex"), ...(args.id ? { owner: args.id } : {}) });
    try { if (args.id) this.persist(entries, args.id); }
    catch (error) { this.records.pop(); fs.unlinkSync(file); throw error; }
    return { path: file, name: path.basename(file), kind: "image", pastedImage: true } as AssistantFileReference;
  }
  reference(file: string, owner?: string): AssistantFileReference | undefined {
    const record = this.records.find(record => record.file === file);
    if (!record) return;
    if (record.owner && record.owner !== owner) throw new Error("Attachment belongs to another conversation.");
    this.bytes(record);
    return { path: file, name: path.basename(file), kind: "image", pastedImage: true };
  }
  claim(files: string[], owner: string) {
    if (!files.some(file => this.records.some(record => record.file === file))) return;
    const entries = this.readIndex();
    for (const file of files) {
      const record = this.records.find(record => record.file === file);
      if (record) { this.reference(file, owner); record.owner = owner; }
    }
    this.persist(entries, owner);
  }
  owned(owner: string) { return this.records.filter(record => record.owner === owner); }
  remove(owner: string) {
    const entries = this.readIndex();
    if (!entries) return;
    const entry = entries.find(entry => entry.id === owner);
    if (!entry?.attachments?.length) return;
    // A file that is no longer the recorded attachment stays on disk; only its record goes with the conversation.
    this.prune(entry.attachments.filter(record => this.usable(record)));
    const files = new Set(entry.attachments.map(record => record.file));
    this.records = this.records.filter(record => !files.has(record.file));
    delete entry.attachments;
    this.index.write(entries);
  }
  discardDrafts() {
    if (!this.records.some(record => !record.owner)) return;
    let ownedFiles: Set<string>;
    try { ownedFiles = new Set((this.readIndex() ?? []).flatMap(entry => entry.attachments ?? []).map(record => record.file)); }
    catch { return; }
    // Only a draft tracked by this Host, and still the file it wrote, is eligible for automatic deletion.
    this.prune(this.records.filter(record => !record.owner && !ownedFiles.has(record.file) && this.usable(record)), "shutdown");
  }
  private prune(records: Record[], mode: "delete" | "shutdown" = "delete") {
    const files = new Set(records.map(record => record.file));
    for (const file of files) {
      try { fs.unlinkSync(file); }
      catch (error) {
        if (mode !== "shutdown") throw error;
        files.delete(file);
        this.log(`assistant draft deletion failed code=${token((error as NodeJS.ErrnoException).code, "unknown")} file=${path.basename(file)}`);
      }
    }
    this.records = this.records.filter(record => !files.has(record.file));
  }
  images(files: AssistantFileReference[]) {
    return files.filter(file => this.records.some(record => record.file === file.path)).map(file => {
      const record = this.records.find(record => record.file === file.path)!;
      const mimeType = Object.entries(ASSET_TYPES).find(([, extension]) => file.path.endsWith(`.${extension}`))![0];
      return { type: "image" as const, mimeType, data: this.bytes(record).toString("base64") };
    });
  }
}

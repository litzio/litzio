import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { validateImage } from "./image-validation.ts";
import { ASSET_TYPES } from "../shared/asset-policy.ts";
import { ASSISTANT_TRANSPORT_LIMITS } from "../shared/assistant-limits.ts";
import type { AssistantFileReference } from "../shared/assistant.ts";
import { AssistantConversationIndex, attachmentFileName, ConversationIndexUnavailable, type ConversationIndexEntry } from "./assistant-conversation-index.ts";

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
    this.records = this.checkedEntries(initial.entries)?.flatMap(entry => entry.attachments ?? []) ?? [];
  }
  readIndex() {
    return this.checkedEntries(this.index.read());
  }
  private checkedEntries(entries: ConversationIndexEntry[] | undefined) {
    if (entries === undefined && fs.readdirSync(this.directory).some(name =>
      attachmentFileName.test(name) && !this.records.some(record => record.file === path.join(this.directory, name)))) {
      throw new ConversationIndexUnavailable();
    }
    return entries;
  }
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
  private bytes(record: Record) {
    if (path.dirname(record.file) !== this.directory) throw new Error("Attachment is unavailable.");
    for (let current = record.file; ; current = path.dirname(current)) {
      if (fs.lstatSync(current).isSymbolicLink()) throw new Error("Attachment is unavailable.");
      if (path.dirname(current) === current) break;
    }
    const stat = fs.statSync(record.file, { bigint: true });
    if (!stat.isFile() || identity(stat) !== record.identity) throw new Error("Attachment is unavailable.");
    const bytes = fs.readFileSync(record.file);
    if (createHash("sha256").update(bytes).digest("hex") !== record.digest) throw new Error("Attachment is unavailable.");
    return bytes;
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
    this.checkOwnership(entry.attachments);
    this.prune(entry.attachments);
    delete entry.attachments;
    this.index.write(entries);
  }
  discardDrafts() {
    if (!this.records.some(record => !record.owner)) return;
    let drafts: Record[];
    try {
      const ownedFiles = new Set(this.checkedIndexedAttachments(this.readIndex()).map(record => record.file));
      // Only a draft tracked by this Host is eligible for automatic deletion.
      drafts = this.records.filter(record => !record.owner && !ownedFiles.has(record.file));
      this.checkOwnership(drafts);
    } catch { return; }
    this.prune(drafts);
  }
  private checkedIndexedAttachments(entries: ConversationIndexEntry[] = []) {
    const records = entries.flatMap(entry => entry.attachments ?? []);
    this.checkOwnership(records);
    return records;
  }
  private checkOwnership(records: Record[]) {
    try {
      for (const record of records) this.bytes(record);
    } catch {
      throw new ConversationIndexUnavailable();
    }
  }
  private prune(records: Record[]) {
    const files = new Set(records.map(record => record.file));
    for (const file of files) fs.unlinkSync(file);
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

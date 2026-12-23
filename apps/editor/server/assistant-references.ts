import { statSync, lstatSync } from "node:fs";
import path from "node:path";
import type { AssistantAttachments } from "./assistant-attachments.ts";
import { accessPath, RootAccess, type FileAccess } from "./file-access.ts";
import { listFolder, MEDIA_TYPES } from "./document-reader.ts";
import { isEditorFile } from "../shared/text-files.ts";
import type { AssistantConversationInput } from "../shared/assistant.ts";
import { DOCUMENT_GROUPS_LIMIT } from "../shared/assistant-limits.ts";

/** Only full-access chat treats opened folders as optional location hints. */
export function checkedFolders(paths: string[], access: FileAccess, skipped?: string[]) {
  const folders = new Set<string>();
  for (const folder of new Set(paths)) {
    if (typeof folder !== "string" || !path.isAbsolute(folder)) throw new Error("Invalid opened folder.");
    try {
      const resolved = accessPath(folder, access);
      if (!statSync(resolved).isDirectory()) throw new Error("Opened folder is unavailable.");
      folders.add(resolved);
    } catch (error) {
      if (!skipped) throw error;
      skipped.push(folder);
    }
  }
  return [...folders];
}

/** Group names come from the file: only their form is checked, and only known fields reach the provider. */
export function checkedDocument(value: AssistantConversationInput["document"], access: FileAccess): AssistantConversationInput["document"] {
  if (!value) return undefined;
  const { path, hiddenGroups, shownGroups } = value;
  const groups = hiddenGroups ?? shownGroups;
  if (typeof path !== "string" || hiddenGroups !== undefined && shownGroups !== undefined || groups !== undefined && (!Array.isArray(groups) ||
    !groups.every(group => typeof group === "string" || typeof group === "number" && Number.isSafeInteger(group) && group > 0) ||
    JSON.stringify(groups).length > DOCUMENT_GROUPS_LIMIT)) throw new Error("Invalid document context.");
  accessPath(path, access);
  return { path, ...(hiddenGroups ? { hiddenGroups } : {}), ...(shownGroups ? { shownGroups } : {}) };
}

/** Restricted turns reuse Explorer visibility; full access still rejects links and respects Host Roots. */
export function checkedReferences(value: string[], folders: string[], access: FileAccess, permissionMode: string | undefined, attachments?: AssistantAttachments, owner?: string) {
  if (!Array.isArray(value)) throw new Error("Invalid file references.");
  const scope = permissionMode !== "full-access" && folders.length ? new RootAccess(folders) : null;
  const references: import("../shared/assistant.ts").AssistantFileReference[] = [];
  for (const requested of value) {
    const attachment = attachments?.reference(requested, owner);
    if (attachment) { if (!references.some(file => file.path === attachment.path)) references.push(attachment); continue; }
    if (permissionMode === "full-access") {
      if (typeof requested !== "string" || !path.isAbsolute(requested)) throw new Error("Invalid file reference path.");
      const resolved = accessPath(requested, access);
      for (let current = resolved; ; current = path.dirname(current)) {
        if (lstatSync(current).isSymbolicLink()) throw new Error("File reference is unavailable.");
        if (path.dirname(current) === current) break;
      }
      if (!statSync(resolved).isFile()) throw new Error("File reference is unavailable.");
      const kind = isEditorFile(resolved) ? "document" : Object.hasOwn(MEDIA_TYPES, path.extname(resolved).toLowerCase()) ? "image" : "file";
      if (!references.some(file => path.relative(file.path, resolved) === "")) references.push({ path: resolved, name: path.basename(resolved), kind });
      continue;
    }
    if (typeof requested !== "string" || !path.isAbsolute(requested) || !scope) throw new Error("File reference is outside opened folders.");
    const resolved = accessPath(accessPath(requested, scope), access);
    const root = folders.find(folder => { const relative = path.relative(folder, resolved); return relative && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative); });
    if (!root) throw new Error("File reference is outside opened folders.");
    let folder = root;
    const segments = path.relative(root, resolved).split(path.sep);
    let entry;
    for (const [index, name] of segments.entries()) {
      entry = listFolder(root, folder, access).entries.find(file => path.relative(file.path, path.join(folder, name)) === "");
      if (!entry || (index < segments.length - 1 ? entry.kind !== "folder" : entry.kind === "folder")) throw new Error("File reference is unavailable.");
      folder = entry.path;
    }
    if (!references.some(file => path.relative(file.path, resolved) === "")) references.push({ path: resolved, name: entry!.name, kind: entry!.kind });
  }
  return references;
}

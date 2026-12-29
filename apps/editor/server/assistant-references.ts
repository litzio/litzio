import { statSync, lstatSync } from "node:fs";
import path from "node:path";
import type { AssistantAttachments } from "./assistant-attachments.ts";
import { accessPath, canonicalFilePath, FileAccessError, inside, RootAccess, type FileAccess } from "./file-access.ts";
import { linkedFile, listFolder, MEDIA_TYPES } from "./document-reader.ts";
import { isEditorFile } from "../shared/text-files.ts";
import type { AssistantConversationInput, AssistantFileGroups, AssistantFileReference, AssistantReferenceInput, AssistantWorkflowOrigin } from "../shared/assistant.ts";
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
  const { path } = value;
  if (typeof path !== "string") throw new Error("Invalid document context.");
  const groups = checkedGroups(value);
  accessPath(path, access);
  return { path, ...groups };
}

function checkedGroups({ hiddenGroups, shownGroups }: AssistantFileGroups): AssistantFileGroups {
  const groups = hiddenGroups ?? shownGroups;
  if (hiddenGroups !== undefined && shownGroups !== undefined || groups !== undefined && (!Array.isArray(groups) ||
    !groups.every(group => typeof group === "string" || typeof group === "number" && Number.isSafeInteger(group) && group > 0))) throw new Error("Invalid document context.");
  return { ...(hiddenGroups ? { hiddenGroups } : {}), ...(shownGroups ? { shownGroups } : {}) };
}

/** The limit covers the whole message, not each file. */
export function checkGroupsLimit(files: (AssistantFileGroups | undefined)[]) {
  const length = files.reduce((sum, file) => sum + (JSON.stringify(file?.hiddenGroups ?? file?.shownGroups)?.length ?? 0), 0);
  if (length > DOCUMENT_GROUPS_LIMIT) throw new Error("Invalid document context.");
}

export function referencePath(reference: AssistantReferenceInput) {
  return typeof reference === "string" ? reference : reference?.path;
}

/** Groups go to the provider with the message; the conversation shows the file alone. */
export function shownReference({ hiddenGroups: _, shownGroups: __, ...file }: AssistantFileReference & AssistantFileGroups): AssistantFileReference {
  return file;
}

/** Check the exact visible entry both at submission and at each Host read. */
export function checkedWorkflowSource(file: string, access: FileAccess) {
  if (path.extname(file).toLowerCase() !== ".md" || !linkedFile(file, access)) throw new FileAccessError("File reference is unavailable.");
  // Check actual names too: a Windows short path can hide a leading dot on a parent.
  const real = canonicalFilePath(file);
  const root = access ? canonicalFilePath(access.boundary(file)) : path.parse(real).root;
  if (path.relative(root, real).split(path.sep).some(name => name.startsWith("."))) throw new FileAccessError("File reference is unavailable.");
  return file;
}

/** Only the server's workflow submission can grant extra reads, never the saved conversation. */
export function checkedReferences(value: AssistantReferenceInput[], folders: string[], access: FileAccess, permissionMode: string | undefined, attachments?: AssistantAttachments, owner?: string, workflow?: AssistantWorkflowOrigin) {
  if (!Array.isArray(value)) throw new Error("Invalid file references.");
  const scope = permissionMode !== "full-access" && folders.length ? new RootAccess(folders) : null;
  const references: (AssistantFileReference & AssistantFileGroups)[] = [];
  const workflowSources = new Set<string>();
  for (const reference of value) {
    const requested = referencePath(reference), groups = typeof reference === "string" ? {} : checkedGroups(reference ?? {});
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
      if (!references.some(file => path.relative(file.path, resolved) === "")) references.push({ path: resolved, name: path.basename(resolved), kind, ...groups });
      continue;
    }
    if (typeof requested !== "string" || !path.isAbsolute(requested)) throw new Error("File reference is outside opened folders.");
    if (workflow && permissionMode === "opened-folders" && path.extname(requested).toLowerCase() === ".md" && !folders.some(folder => inside(folder, requested))) {
      const file = checkedWorkflowSource(path.resolve(requested), access);
      if (!workflowSources.has(file)) references.push({ path: file, name: path.basename(file), kind: "document", ...groups });
      workflowSources.add(file);
      continue;
    }
    if (!scope) throw new Error("File reference is outside opened folders.");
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
    if (!references.some(file => path.relative(file.path, resolved) === "")) references.push({ path: resolved, name: entry!.name, kind: entry!.kind, ...groups });
  }
  return { references, workflowSources };
}

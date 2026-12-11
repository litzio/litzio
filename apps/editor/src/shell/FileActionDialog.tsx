import { useEffect, useRef, useState, type RefObject } from "react";
import type { FolderTrashConfirmation, FolderTrashResult } from "../../shared/file-operations.ts";
import { type HostClient } from "../host-client.ts";
import { useTranslation } from "react-i18next";
import type { FolderEntry } from "../../shared/document-protocol.ts";
import { DangerConfirmation } from "@/components/ui/danger-confirmation.tsx";

export type FileAction = "rename" | "delete";
export type FileActionHandler = (action: FileAction, root: string, entry: FolderEntry, name?: string, folderConfirmation?: FolderTrashConfirmation, client?: HostClient) => Promise<string>;
/** Copies the file beside itself and returns the copy's path; undefined when the window reported a failure. */
export type DuplicateFileHandler = (root: string, entry: FolderEntry, client: HostClient) => Promise<string | undefined>;

export function FileActionDialog({ entry, trash, dirty, root, client, returnFocus, onExecute, onClose }: {
  entry: FolderEntry; trash: boolean; dirty: boolean;
  root: string; client: HostClient;
  returnFocus: RefObject<HTMLElement | null>; onExecute(confirmation?: FolderTrashConfirmation): Promise<void>; onClose(): void;
}) {
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const pendingRef = useRef(false);
  const folder = entry.kind === "folder";
  const [inspection, setInspection] = useState<FolderTrashResult>();
  useEffect(() => {
    if (!folder) return;
    let active = true;
    void client.request("/api/folder-trash", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ root, path: entry.path, checkOnly: true }) }).then(async response => {
      const result: FolderTrashResult = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (active) setInspection(result);
    }).catch(cause => { if (active) setError(cause instanceof Error ? t(cause.message, { defaultValue: cause.message }) : String(cause)); });
    return () => { active = false; };
  }, [folder, root, entry.path, client, t]);
  const execute = async () => {
    if (pendingRef.current) return;
    pendingRef.current = true; setPending(true); setError("");
    try { await onExecute(inspection?.identity && inspection.revision ? { identity: inspection.identity, revision: inspection.revision } : undefined); onClose(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { pendingRef.current = false; setPending(false); }
  };
  if (folder) return <DangerConfirmation title={t("Move folder to Trash?")}
    description={<>{t("Move “{{name}}” and its contents to the OS Trash?", { name: entry.name })}<br />
      {inspection ? t(inspection.countComplete ? "Files: {{count}}" : "Files: at least {{count}} (count incomplete)", { count: inspection.fileCount ?? 0 }) : t("Checking folder contents…")}
      {inspection?.references?.length ? <><br />{t("Documents outside this folder reference images inside it: {{documents}}", { documents: inspection.references.join(", ") })}</> : null}
      {inspection && !inspection.referencesComplete ? <><br />{t("Image reference check is incomplete. Other documents may reference this folder.")}</> : null}</>}
    action={t("Move to Trash")} pending={pending} error={error || (inspection && !inspection.revision ? t("Folder contents could not be fully checked. Moving to Trash is unavailable.") : "")} returnFocus={returnFocus}
    onConfirm={() => { if (inspection) void execute(); }} onClose={onClose} confirmDisabled={!inspection?.revision} />;
  return <DangerConfirmation title={t(trash ? "Move file to Trash?" : "Delete file permanently?")}
    description={<>{t(trash ? "Move “{{name}}” to the OS Trash?" : "Permanently delete “{{name}}”? This cannot be undone.", {name:entry.name})}
      {dirty ? <> {t("Unsaved changes will be discarded.")}</> : null}</>}
    action={t(dirty ? "Delete and discard changes" : trash ? "Move to Trash" : "Delete file")}
    pending={pending} error={error} returnFocus={returnFocus} onConfirm={() => void execute()} onClose={onClose} />;
}

import { useEffect, useRef, useState, type RefObject } from "react";
import type { DeletionConfirmation, FolderTrashResult } from "../../shared/file-operations.ts";
import type { fileDeletion } from "../host-capabilities.ts";
import { type HostClient } from "../host-client.ts";
import { useTranslation } from "react-i18next";
import type { FolderEntry } from "../../shared/document-protocol.ts";
import { DangerConfirmation } from "@/components/ui/danger-confirmation.tsx";

export type RenameFileHandler = (root: string, entry: FolderEntry, name: string, client: HostClient) => Promise<string>;
export type DeleteItemHandler = (root: string, entry: FolderEntry, confirmation: DeletionConfirmation, client: HostClient,
  /** Runs just before the row and its tabs disappear. */
  beforeRemove: () => void) => Promise<void>;
/** Copies the file beside itself and returns the copy's path; undefined when the window reported a failure. */
export type DuplicateFileHandler = (root: string, entry: FolderEntry, client: HostClient) => Promise<string | undefined>;

export function FileActionDialog({ entry, mode, dirty, root, client, returnFocus, onExecute, onClose }: {
  entry: FolderEntry; mode: ReturnType<typeof fileDeletion>; dirty: boolean;
  root: string; client: HostClient;
  returnFocus: RefObject<HTMLElement | null>; onExecute(confirmation: DeletionConfirmation): Promise<void>; onClose(): void;
}) {
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const pendingRef = useRef(false);
  const folder = entry.kind === "folder";
  const trash = mode !== "permanent";
  const unavailable = mode === "unavailable" || (folder && !trash);
  const [inspection, setInspection] = useState<Partial<FolderTrashResult>>();
  useEffect(() => {
    if (unavailable) return;
    // Closing the dialog also stops the Host check, which can take long for a large folder.
    const closed = new AbortController();
    const check = folder ? client.request("/api/folder-trash", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ root, path: entry.path, checkOnly: true }), signal: closed.signal })
      : client.request("/api/file-delete-check?" + new URLSearchParams({ root, path: entry.path }), { cache: "no-store", signal: closed.signal });
    void check.then(async response => {
      const result: Partial<FolderTrashResult> = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (!closed.signal.aborted) setInspection(result);
    }).catch(cause => { if (!closed.signal.aborted) setError(cause instanceof Error ? t(cause.message, { defaultValue: cause.message }) : String(cause)); });
    return () => closed.abort();
  }, [unavailable, folder, root, entry.path, client, t]);
  const execute = async () => {
    if (pendingRef.current || !inspection?.identity || !inspection.revision) return;
    pendingRef.current = true; setPending(true); setError("");
    try { await onExecute({ identity: inspection.identity, revision: inspection.revision }); onClose(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { pendingRef.current = false; setPending(false); }
  };
  if (unavailable && !pending) return <DangerConfirmation title={t("The Host trash is unavailable.")} description={entry.name}
    action={t("Move to Trash")} pending={false} error="" returnFocus={returnFocus} confirmDisabled onConfirm={() => {}} onClose={onClose} />;
  if (folder) return <DangerConfirmation title={t("Move folder to Trash?")}
    description={<>{t("Move “{{name}}” and its contents to the OS Trash?", { name: entry.name })}<br />
      {inspection ? t(inspection.countComplete ? "Files: {{count}}" : "Files: at least {{count}} (count incomplete)", { count: inspection.fileCount ?? 0 }) : t("Checking folder contents…")}
      {inspection && <><br />{t("Only saved documents under the parent folder were checked for image references.")}</>}
      {inspection?.references?.length ? <><br />{t("Documents outside this folder reference images inside it: {{documents}}", { documents: inspection.references.join(", ") })}</> : null}
      {inspection && !inspection.referencesComplete ? <><br />{t("Image reference check is incomplete. Other documents may reference this folder.")}</> : null}</>}
    action={t("Move to Trash")} pending={pending} error={error || (inspection && !inspection.revision ? t("Folder contents could not be fully checked. Moving to Trash is unavailable.") : "")} returnFocus={returnFocus}
    onConfirm={() => void execute()} onClose={onClose} confirmDisabled={!inspection?.identity || !inspection.revision} />;
  return <DangerConfirmation title={t(trash ? "Move file to Trash?" : "Delete file permanently?")}
    description={<>{t(trash ? "Move “{{name}}” to the OS Trash?" : "Permanently delete “{{name}}”? This cannot be undone.", {name:entry.name})}
      {dirty ? <> {t("Unsaved changes will be discarded.")}</> : null}</>}
    action={t(dirty ? "Delete and discard changes" : trash ? "Move to Trash" : "Delete file")}
    confirmDisabled={!inspection?.identity || !inspection.revision} pending={pending} error={error} returnFocus={returnFocus} onConfirm={() => void execute()} onClose={onClose} />;
}

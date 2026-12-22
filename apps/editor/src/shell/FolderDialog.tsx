import type { PickerListing } from "./folder-requests.ts";
import { useMessageState } from "../ui-message.ts";
import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import { useId, useState, type ComponentProps, type RefObject } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import type { FolderPlace } from "../../shared/document-protocol.ts";
import { FieldError } from "../ui/primitives.tsx";
import { folderName, useFolderBrowser, type FolderBrowserChoice } from "./folder-browser.tsx";

type FolderDialogProps = {
  open: boolean;
  title?: string;
  description?: string;
  /** File pickers list only the chosen kind beside folders; selection admits that file. */
  extensions?: string[];
  choose?: FolderBrowserChoice;
  /** Choosing an output folder returns its address instead of opening it in the sidebar. */
  selectOnly?: boolean;
  /** Where browsing starts, usually the open document's folder. */
  initialPath: string;
  initialFile?: string;
  browseOnly?: boolean;
  recent: string[];
  restricted?: boolean;
  allowedRoots?: string[];
  browse(path: string): Promise<PickerListing>;
  places(): Promise<FolderPlace[]>;
  /** Resolves to an error message, or "" once the folder is open or the image chosen. */
  onOpen(path: string): Promise<string>;
  pendingLabel?: string;
  /** Creates a folder inside `parent`; resolves to an error message, or "" once it exists. Absent, there is no New folder. */
  onCreateFolder?(parent: string, name: string): Promise<string>;
  /** The control that opened the dialog, which gets focus back when it closes. */
  returnFocus?: RefObject<HTMLElement | null>;
  /** A chained dialog can suppress return focus while it takes ownership. */
  finalFocus?(): HTMLElement | boolean;
  preserveOutsideFocus?: ComponentProps<typeof DialogContent>["preserveOutsideFocus"];
  onClose(): void;
  /** Runs after focus/inertness is released, so a following dialog can own focus. */
  onClosed?(): void;
};

/**
 * Shared Host picker: the folder browser with a title and a confirmation footer.
 * Browsing and sorting belong to this opening; only explicit confirmation leaves the dialog.
 */
export function FolderDialog({ open, title, description, choose = "folder", extensions, selectOnly = false, initialPath, initialFile, browseOnly, recent, restricted, allowedRoots, browse, places, onOpen, pendingLabel, onCreateFolder, returnFocus, finalFocus, preserveOutsideFocus, onClose, onClosed }: FolderDialogProps) {
  useTranslation();
  const openErrorId = useId();
  const [error, setError] = useMessageState("");
  const [pending, setPending] = useState(false);
  const browser = useFolderBrowser({
    open, choose, initialPath, initialFile, browseOnly, recent, restricted, allowedRoots, browse, places, onCreateFolder, pending,
    onSelect: () => setError(""), onEnterFile: entry => void submit(entry.path), onReset: () => setError(""),
  });
  const { busy, chosen, target: chosenTarget, result, editing, partial, image } = browser;
  const document = choose === "document";
  // A draft prefix is not a target. The current directory is known only after its read completes.
  const targetPath = chosenTarget?.path ?? (image ? "" : editing ? (!partial ? result?.path ?? "" : "") : result?.path ?? "");
  const ready = !busy && !!result && !!targetPath;

  const submit = async (target = targetPath) => {
    if (!target || busy) return;
    setPending(true);
    setError("");
    try {
      const message = await onOpen(target);
      setError(message);
      if (!message) onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setPending(false); }
  };

  const target = folderName(targetPath);
  const fileTypes = choose === "pdf" ? "PDF (*.pdf)" : document ? "Markdown (*.md)" : choose === "image" ? "PNG, JPEG, GIF, WebP, SVG" : extensions?.map(extension => `*${extension}`).join(", ") ?? i18n.t("All files");
  return (
    <Dialog open={open} onOpenChange={(next, details) => {
      if (next || busy) return;
      if (browser.creating && details.reason === "escape-key") browser.cancelCreate(); else onClose();
    }} onOpenChangeComplete={next => { if (!next) onClosed?.(); }}>
      <DialogContent className="folder-picker sm:max-w-[var(--layout-folder-picker-width)]" showCloseButton={!pending}
        initialFocus={() => browser.list.current} preserveOutsideFocus={preserveOutsideFocus} finalFocus={finalFocus ?? (() => returnFocus?.current ?? true)}
        onKeyDown={browser.navigationKeys}>
        <DialogHeader title={description}><DialogTitle className={browseOnly ? "break-all pr-6" : undefined}>{title ?? (image ? i18n.t("Choose image") : i18n.t("Open folder"))}</DialogTitle></DialogHeader>
        {browser.view}
        <div className="folder-picker-footer">
          <div className="folder-picker-target" title={targetPath}><span>{chosen?.name ?? target}</span>{image ? <span className="folder-picker-types">{fileTypes}</span> : null}</div>
          <Button variant="outline" size="sm" disabled={busy} onClick={onClose}>{i18n.t("Cancel")}</Button>
          <Button size="sm" data-testid="folder-open" aria-describedby={error ? openErrorId : undefined} title={targetPath} disabled={!ready} onClick={() => image && chosen?.kind === "folder" ? browser.go(chosen.path) : void submit()}><span>{pending && pendingLabel ? pendingLabel : image ? chosen?.kind === "folder" ? i18n.t("Open") : i18n.t("Select") : selectOnly ? target ? i18n.t("Select “{{name}}”", { name: target }) : i18n.t("Select") : target ? i18n.t("Open “{{name}}”", { name: target }) : i18n.t("Open")}</span></Button>
          <FieldError id={openErrorId} side="top">{error}</FieldError>
          {choose === "image" ? <p className="folder-picker-copy-note">{i18n.t("Images that can’t be linked are copied to assets/. SVG files can only be linked.")}</p> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

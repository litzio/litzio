import { useMessageState } from "../ui-message.ts";
import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { Folder } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { isNewItemName } from "../../shared/file-operations.ts";
import { FieldError } from "../ui/primitives.tsx";
import { folderName, folderPath, useFolderBrowser } from "./folder-browser.tsx";
import type { PickerListing } from "./folder-requests.ts";
import type { FolderPlace } from "../../shared/document-protocol.ts";

export type NewDestination = { path: string; label: string };

const TEXT = {
  get title() { return i18n.t("New document"); },
  get description() { return i18n.t("Name your document. The .md extension is added if omitted."); },
  get label() { return i18n.t("New document name"); },
  placeholder: "new-document.md",
  invalid: "Enter a file name without a directory path." as const,
};

const unavailable = () => Promise.reject(new Error("Unavailable"));

type NewDialogProps = {
  /** A plugin file uses the same form with a caller-supplied extension. */
  newFile?: { extension: string; defaultName?: string; title?: string; submitLabel?: string };
  open: boolean;
  busy: boolean;
  /** Opened folder roots, listed as favorites beside the folder list. */
  favorites: NewDestination[];
  /** The suggested location, or "" to start from the Host places. */
  directory: string;
  /** The item can only be made in `directory`: the small form shows it as a fixed location. */
  fixedDirectory?: { label: string };
  /**
   * Host folders the save window lists, with files, to pick any location without adding it
   * to the Explorer. Required unless the directory is fixed.
   */
  folders?: {
    browse(path: string): Promise<PickerListing>;
    places(): Promise<FolderPlace[]>;
    restricted?: boolean;
    allowedRoots?: string[];
    onCreateFolder?(parent: string, name: string): Promise<string>;
  };
  /** Resolves to an error message, or "" once the item is created (and a document open). */
  onCreate(directory: string, name: string): Promise<string>;
  /** Successful creation hands focus to the new document after the modal closes. */
  createdFocusTarget?: () => HTMLElement | null;
  returnFocus?: RefObject<HTMLElement | null>;
  finalFocus?: () => HTMLElement | true;
  onClose(): void;
  onClosed?(): void;
};

/**
 * New document, Save as and a plugin's new file: a save window that lists Host folders and files
 * above the name. A selected folder, else the listed one, is the location shown and used.
 */
export function NewDialog({ newFile, open, busy, favorites, directory, fixedDirectory, folders, onCreate, createdFocusTarget, returnFocus, finalFocus, onClose, onClosed }: NewDialogProps) {
  useTranslation();
  const errorId = useId(), locationId = useId(), nameId = useId();
  const defaultName = newFile?.defaultName ?? "";
  const [name, setName] = useState(defaultName);
  const [error, setError] = useMessageState("");
  const [pending, setPending] = useState(false);
  const created = useRef(false);
  const nameField = useRef<HTMLInputElement>(null);
  const disabled = busy || pending;
  const trimmed = name.trim();
  const extension = newFile?.extension ?? ".md";
  const sameExtension = (value: string) => extension ? value.toLowerCase().endsWith(extension.toLowerCase()) : !/\.[^.]+$/.test(value);
  const hasExtension = trimmed.toLowerCase().endsWith(extension.toLowerCase());
  const invalidName = !isNewItemName(trimmed);
  const browsing = !!folders && !fixedDirectory;
  const browser = useFolderBrowser({
    open: open && browsing, choose: "folder", showFiles: true, initialPath: directory, recent: [], favorites,
    restricted: folders?.restricted, allowedRoots: folders?.allowedRoots, browse: folders?.browse ?? unavailable, places: folders?.places ?? unavailable,
    onCreateFolder: folders?.onCreateFolder, pending: disabled,
    // A file of this kind lends its name; other files and folders keep the typed one.
    onSelect: entry => { setError(""); if (entry && entry.kind !== "folder" && sameExtension(entry.name)) setName(entry.name); },
  });
  // Before the first listing arrives, the suggested location is already usable. A typed path is
  // the location only once it is listed; until then, or when it cannot be listed, there is none.
  const location = !browsing ? directory
    : browser.target?.path ?? (browser.editing ? browser.result?.path ?? ""
      : browser.here?.result?.path ?? (browser.location ? folderPath(browser.location) : directory));
  const unreachable = browsing && !browser.target && !!browser.here?.error;

  useEffect(() => {
    if (open) {
      created.current = false;
      setName(defaultName);
      setError("");
    }
  }, [open, directory, defaultName]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (disabled || !location || unreachable) return;
    if (invalidName) {
      setError({ key: TEXT.invalid });
      return;
    }
    // One leaf name; the Host still resolves and validates the address.
    const leaf = hasExtension ? newFile && extension ? trimmed.slice(0, -extension.length) + extension : trimmed
      : trimmed + extension;
    setPending(true);
    const message = await onCreate(location, leaf);
    setPending(false);
    setError(message);
    // The field stays focusable while pending, so a correction starts there.
    if (message) nameField.current?.focus();
    if (!message) {
      created.current = true;
      onClose();
    }
  };

  const title = newFile ? newFile.title ?? i18n.t("New file") : TEXT.title;
  const description = newFile ? extension ? i18n.t("Name your file. The {{extension}} extension is added if omitted.", { extension }) : i18n.t("Enter a file name without a directory path.") : TEXT.description;
  const nameInput = <Input
    ref={nameField}
    id={nameId}
    data-testid="new-file-name"
    aria-label={newFile ? i18n.t("New file name") : TEXT.label}
    aria-invalid={error && invalidName ? true : undefined}
    aria-describedby={error ? errorId : undefined}
    className="text-foreground"
    value={name}
    onChange={(event) => {
      setName(event.target.value);
      setError("");
    }}
    placeholder={newFile ? "new-file" + extension : TEXT.placeholder}
    readOnly={disabled}
    autoFocus
  />;
  const submitButton = <Button type="submit" size="sm" disabled={disabled || !trimmed || !location || unreachable}>{newFile?.submitLabel ?? i18n.t("Create")}</Button>;

  return (
    <Dialog open={open} onOpenChange={(next, details) => {
      if (next || browser.createPending) return;
      if (browser.creating && details.reason === "escape-key") browser.cancelCreate(); else onClose();
    }} onOpenChangeComplete={next => { if (!next) onClosed?.(); }}>
      <DialogContent showCloseButton={false} initialFocus={nameField}
        className={browsing ? "folder-picker new-file-dialog sm:max-w-[var(--layout-folder-picker-width)]" : undefined}
        onKeyDown={browsing ? browser.navigationKeys : undefined}
        preserveOutsideFocus={() => !created.current}
        finalFocus={() => created.current && createdFocusTarget ? createdFocusTarget() ?? true : finalFocus?.() ?? returnFocus?.current ?? true}>
        {browsing ? <>
          <DialogHeader title={description}>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="sr-only">{description}</DialogDescription>
          </DialogHeader>
          {browser.view}
          <form className="new-file-form" onSubmit={event => void submit(event)}>
            <div className="new-file-name">
              <label className="type-body" htmlFor={nameId}>{i18n.t("Name")}</label>
              {nameInput}
            </div>
            <FieldError id={errorId} side="top">{error}</FieldError>
            <div className="folder-picker-footer">
              <div className="new-file-location" data-testid="new-file-directory" title={location}>
                <span className="type-value-name">{i18n.t("Location")}</span>
                {location ? <><Folder aria-hidden="true" /><span className="type-body">{folderName(location)}</span></>
                  : <span className="type-value-name">{i18n.t("Choose folder")}</span>}
              </div>
              <Button type="button" size="sm" variant="outline" onClick={onClose}>{i18n.t("Cancel")}</Button>
              {submitButton}
            </div>
          </form>
        </> : <form className="grid gap-3" onSubmit={event => void submit(event)}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="form-field">
            <span><label htmlFor={locationId}>{i18n.t("Location")}</label></span>
            <select
              id={locationId}
              className="form-select h-[var(--size-control)] w-full min-w-0 flex-1 rounded-md border border-input bg-background pl-[var(--space-3)] text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              data-testid="new-file-directory"
              title={directory}
              value={directory}
              disabled
            >
              <option value={directory}>{fixedDirectory?.label ?? directory}</option>
            </select>
          </div>
          <label className="form-field">
            <span>{i18n.t("Name")}</span>
            {nameInput}
          </label>
          <FieldError id={errorId} side="top">{error}</FieldError>
          <DialogFooter>
            <Button type="button" size="sm" variant="outline" onClick={onClose}>{i18n.t("Cancel")}</Button>
            {submitButton}
          </DialogFooter>
        </form>}
      </DialogContent>
    </Dialog>
  );
}

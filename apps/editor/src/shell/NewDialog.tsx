import { useMessageState } from "../ui-message.ts";
import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { isNewItemName } from "../../shared/file-operations.ts";
import { FieldError } from "../ui/primitives.tsx";
import { FolderDialog } from "./FolderDialog.tsx";
import { splitDocumentPath } from "./document-path.ts";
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

type NewDialogProps = {
  /** A plugin file uses the same form with a caller-supplied extension. */
  newFile?: { extension: string; defaultName?: string; title?: string; submitLabel?: string };
  open: boolean;
  busy: boolean;
  /** Suggested locations, in tree order. */
  destinations: NewDestination[];
  /** The destination selected when the dialog opens. */
  directory: string;
  fixedDirectory?: boolean;
  /**
   * Choose… picks any Host folder without adding it to the Explorer, and the
   * selected location stays listed when it leaves `destinations`, so the shown and used folder match.
   */
  chooseFolder?: {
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

export function NewDialog({ newFile, open, busy, destinations, directory, fixedDirectory, chooseFolder, onCreate, createdFocusTarget, returnFocus, finalFocus, onClose, onClosed }: NewDialogProps) {
  useTranslation();
  const errorId = useId(), locationId = useId();
  const defaultName = newFile?.defaultName ?? "";
  const [name, setName] = useState(defaultName);
  const [destination, setDestination] = useState(directory);
  const [kept, setKept] = useState<NewDestination>();
  const [choosing, setChoosing] = useState(false);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const [error, setError] = useMessageState("");
  const [pending, setPending] = useState(false);
  const created = useRef(false);
  const nameField = useRef<HTMLInputElement>(null);
  const disabled = busy || pending;
  const trimmed = name.trim();
  const extension = newFile?.extension ?? ".md";
  const hasExtension = trimmed.toLowerCase().endsWith(extension.toLowerCase());
  const invalidName = !isNewItemName(trimmed);

  useEffect(() => {
    if (open) {
      created.current = false;
      setName(defaultName);
      setDestination(directory);
      setKept(destinations.find(option => option.path === directory)
        ?? (directory ? { path: directory, label: directory } : undefined));
      setError("");
    }
  }, [open, directory, defaultName]);
  const selected = destinations.some(option => option.path === destination);
  const options = chooseFolder && kept?.path === destination && !selected ? [...destinations, kept] : destinations;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}
      onOpenChangeComplete={next => { if (!next) onClosed?.(); }}>
      <DialogContent showCloseButton={false} initialFocus={nameField}
        preserveOutsideFocus={() => !created.current}
        finalFocus={() => created.current && createdFocusTarget ? createdFocusTarget() ?? true : finalFocus?.() ?? returnFocus?.current ?? true}>
        <form
          className="grid gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            if (disabled || !destination) return;
            if (invalidName) {
              setError({ key: TEXT.invalid });
              return;
            }
            // One leaf name; the Host still resolves and validates the address.
            const leaf = hasExtension ? newFile && extension ? trimmed.slice(0, -extension.length) + extension : trimmed
              : trimmed + extension;
            setPending(true);
            const message = await onCreate(fixedDirectory ? directory : destination, leaf);
            setPending(false);
            setError(message);
            if (message && newFile) nameField.current?.focus();
            if (!message) {
              created.current = true;
              onClose();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{newFile ? newFile.title ?? i18n.t("New file") : TEXT.title}</DialogTitle>
            <DialogDescription>{newFile ? extension ? i18n.t("Name your file. The {{extension}} extension is added if omitted.", { extension }) : i18n.t("Enter a file name without a directory path.") : TEXT.description}</DialogDescription>
          </DialogHeader>
          <div className="form-field">
            <span><label htmlFor={locationId}>{i18n.t("Location")}</label></span>
            <div className="flex min-w-0 gap-[var(--space-2)]">
              <select
                id={locationId}
                className="form-select h-[var(--size-control)] w-full min-w-0 flex-1 rounded-md border border-input bg-background pl-[var(--space-3)] text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                data-testid="new-file-directory"
                title={destination}
                value={fixedDirectory ? directory : destination}
                onChange={(event) => {
                  setDestination(event.target.value);
                  setKept(options.find(option => option.path === event.target.value));
                  setError("");
                }}
                disabled={disabled || fixedDirectory || !options.length}
              >
                {!destination && <option value="" disabled>{i18n.t("Choose folder")}</option>}
                {options.filter(option => !fixedDirectory || option.path === directory)
                  .map(option => <option key={option.path} value={option.path}>{option.label}</option>)}
              </select>
              {chooseFolder && !fixedDirectory ? <Button ref={chooseButton} type="button" variant="outline"
                disabled={disabled} onClick={() => setChoosing(true)}>{i18n.t("Choose…")}</Button> : null}
            </div>
          </div>
          <label className="form-field">
            <span>{i18n.t("Name")}</span>
            <Input
              ref={nameField}
              id="new-file-name"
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
              disabled={!newFile && disabled}
              readOnly={!!newFile && disabled}
              autoFocus
            />
          </label>
          <FieldError id={errorId} side="top">{error}</FieldError>
          <DialogFooter>
            <Button type="button" size="sm" variant="outline" onClick={onClose}>{i18n.t("Cancel")}</Button>
            <Button type="submit" size="sm" disabled={disabled || !trimmed || !destination}>{newFile?.submitLabel ?? i18n.t("Create")}</Button>
          </DialogFooter>
        </form>
        {chooseFolder ? <FolderDialog open={choosing} title={i18n.t("Choose folder")} selectOnly initialPath={destination} recent={[]}
          onCreateFolder={chooseFolder.onCreateFolder}
          restricted={chooseFolder.restricted} allowedRoots={chooseFolder.allowedRoots} browse={chooseFolder.browse} places={chooseFolder.places}
          returnFocus={chooseButton} preserveOutsideFocus onClose={() => setChoosing(false)}
          onOpen={async folder => {
            setKept({ path: folder, label: splitDocumentPath(folder.replace(/(?<=.)[\\/]+$/, "")).name || folder });
            setDestination(folder);
            setError("");
            return "";
          }} /> : null}
      </DialogContent>
    </Dialog>
  );
}

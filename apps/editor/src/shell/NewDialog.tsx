import { useMessageState } from "../ui-message.ts";
import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { isNewItemName } from "../../shared/file-operations.ts";
import { FieldError } from "../ui/primitives.tsx";

export type NewDestination = { path: string; label: string };

const TEXT = {
  file: {
    get title() { return i18n.t("New document"); },
    get description() { return i18n.t("Name your document. The .md extension is added if omitted."); },
    get label() { return i18n.t("New document name"); },
    placeholder: "new-document.md",
    invalid: "Enter a file name without a directory path." as const,
  },
  folder: {
    get title() { return i18n.t("New folder"); },
    get description() { return i18n.t("Name the folder to create in the location."); },
    get label() { return i18n.t("New folder name"); },
    placeholder: "new-folder",
    invalid: "Enter a folder name without a directory path." as const,
  },
};

type NewDialogProps = {
  /** A Markdown file (the default) or a folder. */
  kind?: "file" | "folder";
  /** A plugin file uses the same form with a caller-supplied extension. */
  newFile?: { extension: string; defaultName?: string; title?: string; submitLabel?: string };
  open: boolean;
  busy: boolean;
  /** Host-resolved folders the item can be created in, in tree order. */
  destinations: NewDestination[];
  /** The destination selected when the dialog opens. */
  directory: string;
  fixedDirectory?: boolean;
  /** Resolves to an error message, or "" once the item is created (and a document open). */
  onCreate(directory: string, name: string): Promise<string>;
  /** Successful creation hands focus to the new document after the modal closes. */
  createdFocusTarget?: () => HTMLElement | null;
  returnFocus?: RefObject<HTMLElement | null>;
  finalFocus?: () => HTMLElement | true;
  onClose(): void;
  onClosed?(): void;
};

export function NewDialog({ kind = "file", newFile, open, busy, destinations, directory, fixedDirectory, onCreate, createdFocusTarget, returnFocus, finalFocus, onClose, onClosed }: NewDialogProps) {
  useTranslation();
  const errorId = useId();
  const defaultName = newFile?.defaultName ?? "";
  const [name, setName] = useState(defaultName);
  const [destination, setDestination] = useState(directory);
  const [error, setError] = useMessageState("");
  const [pending, setPending] = useState(false);
  const created = useRef(false);
  const nameField = useRef<HTMLInputElement>(null);
  const text = TEXT[kind];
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
      setError("");
    }
  }, [open, directory, defaultName]);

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
            if (disabled) return;
            if (invalidName) {
              setError({ key: text.invalid });
              return;
            }
            // One leaf name; the Host still resolves and validates the address.
            const leaf = kind === "folder" ? trimmed
              : hasExtension ? newFile && extension ? trimmed.slice(0, -extension.length) + extension : trimmed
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
          <DialogHeader title={kind === "folder" ? text.description : undefined}>
            <DialogTitle>{newFile ? newFile.title ?? i18n.t("New file") : text.title}</DialogTitle>
            {kind === "file" && <DialogDescription>{newFile ? extension ? i18n.t("Name your file. The {{extension}} extension is added if omitted.", { extension }) : i18n.t("Enter a file name without a directory path.") : text.description}</DialogDescription>}
          </DialogHeader>
          <label className="form-field">
            <span>{i18n.t("Location")}</span>
            <select
              className="form-select h-[var(--size-control)] w-full min-w-0 rounded-md border border-input bg-background pl-[var(--space-3)] text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              data-testid={`new-${kind}-directory`}
              title={destination}
              value={fixedDirectory ? directory : destination}
              onChange={(event) => {
                setDestination(event.target.value);
                setError("");
              }}
              disabled={disabled || fixedDirectory}
            >
              {destinations.filter(option => !fixedDirectory || option.path === directory)
                .map(option => <option key={option.path} value={option.path}>{option.label}</option>)}
            </select>
          </label>
          <label className="form-field">
            <span>{i18n.t("Name")}</span>
            <Input
              ref={nameField}
              id={`new-${kind}-name`}
              data-testid={`new-${kind}-name`}
              aria-label={newFile ? i18n.t("New file name") : text.label}
              aria-invalid={error && invalidName ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className="text-foreground"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setError("");
              }}
              placeholder={newFile ? "new-file" + extension : text.placeholder}
              disabled={!newFile && disabled}
              readOnly={!!newFile && disabled}
              autoFocus
            />
          </label>
          <FieldError id={errorId} side="top">{error}</FieldError>
          <DialogFooter>
            <Button type="button" size="sm" variant="outline" onClick={onClose}>{i18n.t("Cancel")}</Button>
            <Button type="submit" size="sm" disabled={disabled || !trimmed}>{newFile?.submitLabel ?? i18n.t("Create")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

import { useMessageState } from "../ui-message.ts";
import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { isNewItemName } from "../../shared/file-operations.ts";
import { ChevronDown, Folder } from "lucide-react";
import { FieldError } from "../ui/primitives.tsx";
import { FolderDialog } from "./FolderDialog.tsx";
import { splitDocumentPath } from "./document-path.ts";
import type { PickerListing } from "./folder-requests.ts";
import type { FolderPlace } from "../../shared/document-protocol.ts";

export type NewDestination = { path: string; label: string };

/** Spike #2728 only: a development switch between the current form and the two location drafts. */
export type NewLocationVariant = "current" | "a" | "b";
export const NEW_LOCATION_VARIANT_KEY = "litzio.dev.newLocation";
export function newLocationVariant(): NewLocationVariant {
  if (!import.meta.env.DEV) return "current";
  const value = globalThis.localStorage?.getItem(NEW_LOCATION_VARIANT_KEY);
  return value === "a" || value === "b" ? value : "current";
}
const folderName = (folder: string) => splitDocumentPath(folder.replace(/(?<=.)[\\/]+$/, "")).name || folder;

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
  // Spike #2728: A always browses; B browses once its location is pressed.
  const [variant, setVariant] = useState(newLocationVariant);
  const [expanded, setExpanded] = useState(false);
  const [browseStart, setBrowseStart] = useState("");
  const browsing = !!chooseFolder && (variant === "a" || (variant === "b" && expanded));
  const favorites = destinations.filter(option => !/[\\/]/.test(option.label));

  useEffect(() => {
    if (open) {
      created.current = false;
      setName(defaultName);
      setDestination(directory);
      setKept(destinations.find(option => option.path === directory)
        ?? (directory ? { path: directory, label: directory } : undefined));
      setError("");
      setVariant(newLocationVariant());
      setExpanded(false);
      setBrowseStart(directory);
    }
  }, [open, directory, defaultName]);
  const selected = destinations.some(option => option.path === destination);
  const options = chooseFolder && kept?.path === destination && !selected ? [...destinations, kept] : destinations;
  const current = fixedDirectory ? directory : destination;
  const currentLabel = options.find(option => option.path === current)?.label ?? (current ? folderName(current) : "");

  const submit = async (event: FormEvent) => {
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
    if (message && (newFile || browsing)) nameField.current?.focus();
    if (!message) {
      created.current = true;
      onClose();
    }
  };
  const title = newFile ? newFile.title ?? i18n.t("New file") : TEXT.title;
  const description = newFile ? extension ? i18n.t("Name your file. The {{extension}} extension is added if omitted.", { extension }) : i18n.t("Enter a file name without a directory path.") : TEXT.description;
  const nameInput = <Input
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
  />;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}
      onOpenChangeComplete={next => { if (!next) onClosed?.(); }}>
      <DialogContent showCloseButton={false} initialFocus={nameField}
        className={browsing ? "new-location sm:max-w-[var(--layout-folder-picker-width)]" : undefined}
        preserveOutsideFocus={() => !created.current}
        finalFocus={() => created.current && createdFocusTarget ? createdFocusTarget() ?? true : finalFocus?.() ?? returnFocus?.current ?? true}>
        {browsing && chooseFolder ? <>
          <DialogHeader title={description}>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="sr-only">{description}</DialogDescription>
          </DialogHeader>
          <FolderDialog inline open choose="folder" listFiles selectOnly initialPath={browseStart} recent={[]} favorites={favorites}
            locked={fixedDirectory} onCreateFolder={chooseFolder.onCreateFolder}
            restricted={chooseFolder.restricted} allowedRoots={chooseFolder.allowedRoots} browse={chooseFolder.browse} places={chooseFolder.places}
            onClose={onClose} onOpen={async () => ""}
            onTarget={path => { if (!fixedDirectory) { setDestination(path); setError(""); } }}
            onSelectFile={entry => { setName(entry.name); setError(""); }} />
          <form className="new-location-form" onSubmit={event => void submit(event)}>
            <div className="new-location-name"><label htmlFor="new-file-name">{i18n.t("Name")}</label>{nameInput}</div>
            <FieldError id={errorId} side="top">{error}</FieldError>
            <div className="folder-picker-footer">
              <div className="folder-picker-target new-location-target" title={current}><span className="new-location-target-label">{i18n.t("Location")}</span><Folder aria-hidden="true" /><span>{current ? folderName(current) : ""}</span></div>
              <Button type="button" size="sm" variant="outline" onClick={onClose}>{i18n.t("Cancel")}</Button>
              <Button type="submit" size="sm" disabled={disabled || !trimmed || !current}>{newFile?.submitLabel ?? i18n.t("Create")}</Button>
            </div>
          </form>
        </> : <form
          className="grid gap-3"
          onSubmit={event => void submit(event)}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="form-field">
            <span><label htmlFor={locationId}>{i18n.t("Location")}</label></span>
            {variant === "b" && chooseFolder ? <Button id={locationId} type="button" variant="outline" className="new-location-toggle"
              data-testid="new-file-directory" title={current} disabled={disabled || fixedDirectory}
              onClick={() => {
                setBrowseStart(current); setExpanded(true);
                // The pressed control leaves with the small form; browsing continues in the list.
                requestAnimationFrame(() => document.getElementById("folder-picker-list")?.focus());
              }}>
              <Folder aria-hidden="true" /><span className={current ? undefined : "text-muted-foreground"}>{currentLabel || i18n.t("Choose folder")}</span>{fixedDirectory ? null : <ChevronDown aria-hidden="true" />}
            </Button> : <div className="flex min-w-0 gap-[var(--space-2)]">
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
            </div>}
          </div>
          <label className="form-field">
            <span>{i18n.t("Name")}</span>
            {nameInput}
          </label>
          <FieldError id={errorId} side="top">{error}</FieldError>
          <DialogFooter>
            <Button type="button" size="sm" variant="outline" onClick={onClose}>{i18n.t("Cancel")}</Button>
            <Button type="submit" size="sm" disabled={disabled || !trimmed || !destination}>{newFile?.submitLabel ?? i18n.t("Create")}</Button>
          </DialogFooter>
        </form>}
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

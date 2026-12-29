import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { Download, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import { useRef, useState, type FormEvent, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button.tsx";
import { ColorSwatches } from "@/components/ui/color-swatches.tsx";
import { DangerConfirmation } from "@/components/ui/danger-confirmation.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu.tsx";
import { Input } from "@/components/ui/input.tsx";
import { useNotifications } from "@/components/ui/notification-center.tsx";
import { Popover, PopoverContent } from "@/components/ui/popover.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip.tsx";
import { i18n } from "../i18n.ts";
import { highlightDefinition, HIGHLIGHT_PRESETS, HIGHLIGHT_REQUEST_BYTES } from "../../shared/highlight-sets.ts";
import {
  createHighlightSet, deleteHighlightSet, deviceHighlightSets, HIGHLIGHT_CONFLICT, HIGHLIGHT_COLOR_LABELS, HIGHLIGHT_COLORS, HIGHLIGHT_NAME_MAX, HIGHLIGHT_WORD_MAX, highlightWordIn,
  highlightWordText, importDeviceHighlightSets, importHighlightFile, importHighlightPreset, renameHighlightSet, setHighlightWord, useHighlightSaveProblem, useHighlightState, type HighlightColor, type HighlightSet,
} from "../highlight-sets.ts";

const colorLabel = (color: HighlightColor) => i18n.t(HIGHLIGHT_COLOR_LABELS[color]);
const colorValue = (color: HighlightColor) => `var(--id-color-highlight-${color})`;

function downloadSet(set: HighlightSet) {
  const json = JSON.stringify(highlightDefinition(set), null, 2) + "\n";
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `highlight-${set.name.replace(/[<>:"/\\|?*]/gu, "-")}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** The palette as radios; changing a color applies it at once. */
export function HighlightColorChoice({ value, onChange, testId }: { value: HighlightColor | null; onChange(color: HighlightColor): void; testId?: string }) {
  return <ColorSwatches colors={HIGHLIGHT_COLORS} value={value} onChange={onChange} label={i18n.t("Highlight color")}
    colorLabel={colorLabel} colorValue={colorValue} testId={testId} />;
}

function WordChip({ set, text, color, revision }: { set: HighlightSet; text: string; color: HighlightColor; revision: string }) {
  return <li className="highlight-word-chip" data-testid="highlight-word">
    <Popover>
      <Tooltip>
        <TooltipTrigger render={<PopoverPrimitive.Trigger render={<Button type="button" variant="ghost" size="icon-xs"
          aria-label={i18n.t("Color of {{word}}: {{color}}", { word: text, color: colorLabel(color) })} />} />}>
          <span className="highlight-swatch" data-highlight={color} aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>{i18n.t("Change color")}</TooltipContent>
      </Tooltip>
      <PopoverContent className="highlight-color-popover" align="start">
        <HighlightColorChoice value={color} onChange={next => setHighlightWord(set.id, text, next, revision)} />
      </PopoverContent>
    </Popover>
    <span className="highlight-word-text" data-highlight={color}>{text}</span>
    <Button type="button" variant="ghost" size="icon-xs" aria-label={i18n.t("Remove {{word}}", { word: text })} title={i18n.t("Remove {{word}}", { word: text })}
      onClick={() => setHighlightWord(set.id, text, null, revision)}><X aria-hidden="true" /></Button>
  </li>;
}

function SetSection({ set, revision, onDelete }: {
  set: HighlightSet; revision: string; onDelete(returnFocus: RefObject<HTMLButtonElement | null>): void;
}) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameRevision, setRenameRevision] = useState<string>();
  const [word, setWord] = useState("");
  const [color, setColor] = useState<HighlightColor>("blue");
  const deleteButton = useRef<HTMLButtonElement>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  const wordText = highlightWordText(word);
  const existing = wordText ? highlightWordIn(set, wordText) : undefined;
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!wordText) return;
    if (await setHighlightWord(set.id, wordText, color, revision)) setWord(current => current === word ? "" : current);
  };
  return <section className="highlight-set-section" aria-label={set.name} data-testid="highlight-set-section">
    <header className="highlight-set-section-header">
      {renaming === null ? <>
        <h3 className="type-section-title highlight-set-section-name">{set.name}</h3>
        <Button type="button" variant="ghost" size="sm" onClick={() => downloadSet(set)}><Download aria-hidden="true" />{i18n.t("Export set")}</Button>
        <Button ref={renameButton} type="button" variant="ghost" size="sm" onClick={() => { setRenameRevision(revision); setRenaming(set.name); }}><Pencil aria-hidden="true" />{i18n.t("Rename")}</Button>
        <Button ref={deleteButton} type="button" variant="ghost" size="sm" onClick={() => onDelete(deleteButton)}><Trash2 aria-hidden="true" />{i18n.t("Delete set")}</Button>
      </> : <form className="highlight-set-form" onSubmit={async event => {
        event.preventDefault();
        if (!renaming.trim() || !await renameHighlightSet(set.id, renaming, renameRevision ?? revision, () => setRenameRevision(undefined))) return;
        setRenaming(null);
        requestAnimationFrame(() => renameButton.current?.focus());
      }}>
        <Input autoFocus aria-label={i18n.t("Set name")} title={renameRevision === undefined ? set.name : undefined} value={renaming} maxLength={HIGHLIGHT_NAME_MAX} onChange={event => setRenaming(event.target.value)}
          onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); setRenaming(null); } }} />
        <Button type="submit" size="sm" disabled={!renaming.trim()}>{i18n.t("Done")}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(null)}>{i18n.t("Cancel")}</Button>
      </form>}
    </header>
    <div className="shared-section-card">
      {set.words.length ? <ul className="highlight-word-list" aria-label={i18n.t("Words in {{name}}", { name: set.name })}>
        {set.words.map(item => <WordChip key={item.text} set={set} text={item.text} color={item.color} revision={revision} />)}
      </ul> : <p className="type-helper">{i18n.t("No words yet.")}</p>}
      <form className="highlight-set-form" onSubmit={add}>
        <Input aria-label={i18n.t("Word or phrase")} placeholder={i18n.t("Word or phrase")} value={word} maxLength={HIGHLIGHT_WORD_MAX}
          onChange={event => setWord(event.target.value)} title={i18n.t("English words and phrases ignore case; other text matches exactly.")} />
        <HighlightColorChoice value={color} onChange={setColor} />
        <Button type="submit" size="sm" variant="outline" disabled={!wordText}>
          <Plus aria-hidden="true" />{existing ? i18n.t("Change color") : i18n.t("Add")}
        </Button>
      </form>
    </div>
  </section>;
}

/** Settings → Highlight sets on the connected Host. */
export function HighlightSetSettings() {
  useTranslation();
  const state = useHighlightState();
  const saveProblem = useHighlightSaveProblem();
  const [name, setName] = useState("");
  const [importing, setImporting] = useState(false);
  const [fileError, setFileError] = useState<number>();
  const fileErrorSequence = useRef(0);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<{ id: string; revision: string; returnFocus: RefObject<HTMLButtonElement | null> }>();
  const [deleteError, setDeleteError] = useState(false);
  const [deletePending, setDeletePending] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const deletingSet = deleting && state.sets.find(set => set.id === deleting.id);
  const saveError = saveProblem && i18n.t(saveProblem === "unavailable" ? "Could not read highlight sets from the Host."
    : saveProblem === "conflict" ? HIGHLIGHT_CONFLICT
    : saveProblem === "rejected" ? "The Host rejected the highlight change. Refresh the settings and try again."
    : "The highlight change could not be confirmed. Check the settings before trying again.");
  useNotifications([
    ...(fileError ? [{ id: `highlight-file:${fileError}`, severity: "error" as const,
      message: i18n.t("Could not read the highlight set file. Choose a UTF-8 JSON file under 1 MB.") }] : []),
    ...(saveError && !deletingSet ? [{ id: `highlight-settings:${saveProblem}`, severity: "error" as const, message: saveError }] : []),
  ]);
  const hasDeviceSets = deviceHighlightSets().length > 0;
  const reportFileError = () => setFileError(++fileErrorSequence.current);
  const importSet = async (run: () => Promise<boolean>) => {
    setFileError(undefined);
    setImporting(true);
    try { await run(); }
    catch { reportFileError(); }
    finally { setImporting(false); }
  };
  const importDisabled = importing || !state.revision;
  return <div className="highlight-set-settings" data-testid="highlight-set-settings">
    <p className="type-helper">{i18n.t("Choose a set for a document from the highlighter in its tab row.")}</p>
    <div className="highlight-set-form">
      <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (!file || importDisabled) return;
        if (file.size > HIGHLIGHT_REQUEST_BYTES) { reportFileError(); return; }
        void importSet(() => importHighlightFile(file, state.revision));
      }} />
      <Button type="button" variant="outline" size="sm" disabled={importDisabled} onClick={() => fileInput.current?.click()}>
        <Upload aria-hidden="true" />{i18n.t("Import set from file")}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button type="button" variant="outline" size="sm" disabled={importDisabled} />}>
          <Plus aria-hidden="true" />{i18n.t("Add from built-in presets")}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {HIGHLIGHT_PRESETS.map(preset => <DropdownMenuItem key={preset.id}
            onClick={() => void importSet(() => importHighlightPreset(preset.id, state.revision))}>
            {i18n.t(preset.name, { defaultValue: preset.name })}
          </DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
      {hasDeviceSets ? <Button type="button" variant="outline" size="sm" disabled={importDisabled} onClick={() => void importSet(importDeviceHighlightSets)}>
        {i18n.t("Import existing sets from this device")}
      </Button> : null}
    </div>
    {state.sets.map(set => <SetSection key={set.id} set={set} revision={state.revision} onDelete={returnFocus => {
      setDeleteError(false);
      setDeleting({ id: set.id, revision: state.revision, returnFocus });
    }} />)}
    <form className="highlight-set-form highlight-set-new" onSubmit={async event => {
      event.preventDefault();
      if (creating || !state.revision) return;
      setCreating(true);
      try { if (await createHighlightSet(name)) setName(current => current === name ? "" : current); }
      finally { setCreating(false); }
    }}>
      <Input aria-label={i18n.t("New set name")} placeholder={i18n.t("New set name")} value={name} maxLength={HIGHLIGHT_NAME_MAX}
        onChange={event => setName(event.target.value)} />
      <Button type="submit" size="sm" variant="outline" disabled={!name.trim() || creating || !state.revision}><Plus aria-hidden="true" />{i18n.t("New set")}</Button>
    </form>
    {deleting && deletingSet ? <DangerConfirmation title={i18n.t("Delete the highlight set “{{name}}”?", { name: deletingSet.name })}
      description={i18n.t("Its words and the documents and folders using it stop showing these highlights. Documents are not changed.")}
      confirmDisabled={deleteError} action={i18n.t("Delete set")} pending={deletePending} returnFocus={deleting.returnFocus}
      error={deleteError ? i18n.t(saveProblem === "conflict" ? HIGHLIGHT_CONFLICT : "Could not confirm deletion. Close this dialog and check the current list.") : ""}
      onConfirm={async () => {
        if (deletePending || deleteError) return;
        setDeletePending(true);
        if (await deleteHighlightSet(deleting.id, deleting.revision)) setDeleting(undefined);
        else setDeleteError(true);
        setDeletePending(false);
      }} onClose={() => setDeleting(undefined)} /> : null}
  </div>;
}

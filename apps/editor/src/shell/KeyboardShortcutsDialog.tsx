import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { i18n, type MessageKey } from "../i18n.ts";
import { ASSISTANT_SHORTCUT, ASSISTANT_SWITCH_SHORTCUT, CLOSE_TAB_SHORTCUT, COMMAND_CENTER_SHORTCUT, EDITOR_SHORTCUTS as keys, FIND_NEXT_SHORTCUT, FIND_PREVIOUS_SHORTCUT, FIND_SHORTCUT, LINK_SHORTCUT, PROPERTY_APPLY_SHORTCUT, REPLACE_SHORTCUT, SAVE_SHORTCUT } from "../shortcuts.ts";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";

type Entry = { label: MessageKey; shortcuts: readonly { readonly label: string; binding: string }[]; needsAssistant?: boolean };
const groups: { label: MessageKey; entries: Entry[] }[] = [
  { label: "General", entries: [
    { label: "Command center", shortcuts: [COMMAND_CENTER_SHORTCUT] },
    { label: "Assistant", shortcuts: [ASSISTANT_SHORTCUT], needsAssistant: true },
    { label: "Switch Assistant", shortcuts: [ASSISTANT_SWITCH_SHORTCUT], needsAssistant: true },
    { label: "Close tab (Desktop)", shortcuts: [CLOSE_TAB_SHORTCUT] },
    { label: "Save", shortcuts: [SAVE_SHORTCUT] },
    { label: "Find in document", shortcuts: [FIND_SHORTCUT] },
    { label: "Next / previous match", shortcuts: [FIND_NEXT_SHORTCUT, FIND_PREVIOUS_SHORTCUT] },
  ] },
  { label: "Editing", entries: [
    { label: "Replace in document", shortcuts: [REPLACE_SHORTCUT] },
    { label: "Undo", shortcuts: [keys.undo] },
    { label: "Redo", shortcuts: [keys.redo, keys.redoAlternative] },
    { label: "New block", shortcuts: [keys.newBlock] },
    { label: "Edit selected figure, table or math", shortcuts: [keys.newBlock] },
    { label: "Apply properties", shortcuts: [PROPERTY_APPLY_SHORTCUT] },
    { label: "Line break", shortcuts: [keys.lineBreak] },
    { label: "Heading level / list indent", shortcuts: [keys.tab, keys.shiftTab] },
    { label: "Bullet list", shortcuts: [keys.bulletList] },
    { label: "Numbered list", shortcuts: [keys.orderedList] },
    { label: "Checklist", shortcuts: [keys.checklist] },
    { label: "Check or uncheck checklist item", shortcuts: [keys.checkItem] },
    { label: "Code block", shortcuts: [keys.codeBlock] },
    { label: "Go to document end", shortcuts: [keys.documentEnd] },
  ] },
  { label: "Formatting", entries: [
    { label: "Bold", shortcuts: [keys.bold] },
    { label: "Italic", shortcuts: [keys.italic] },
    { label: "Strikethrough", shortcuts: [keys.strike] },
    { label: "Inline code", shortcuts: [keys.code] },
    { label: "Inline math", shortcuts: [keys.inlineMath] },
    { label: "Link", shortcuts: [LINK_SHORTCUT] },
    { label: "Subscript", shortcuts: [keys.subscript] },
    { label: "Superscript", shortcuts: [keys.superscript] },
  ] },
  { label: "Tables", entries: [
    { label: "Next / previous cell", shortcuts: [keys.tab, keys.shiftTab] },
  ] },
];

export function keyboardShortcutGroups(assistantAvailable = true) {
  return assistantAvailable ? groups : groups.map(group => ({ ...group, entries: group.entries.filter(entry => !entry.needsAssistant) }));
}

/** Read-only content, shared with headless label/translation checks. */
export function KeyboardShortcutGroups({ assistantAvailable = true }: { assistantAvailable?: boolean }) {
  useTranslation();
  return keyboardShortcutGroups(assistantAvailable).map(group => (
    <section key={group.label} className="grid gap-2" aria-label={i18n.t(group.label)}>
      <h3 className="type-group-title">{i18n.t(group.label)}</h3>
      <dl className="grid gap-2">
        {group.entries.map(entry => (
          <div key={entry.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4">
            <dt className="type-body">{i18n.t(entry.label)}</dt>
            <dd className="type-helper flex flex-wrap justify-end gap-x-3 gap-y-1">
              {entry.shortcuts.map(shortcut => <kbd key={shortcut.label} className="whitespace-nowrap">{shortcut.label}</kbd>)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  ));
}

export function KeyboardShortcutsDialog({ open, returnFocus, onClose, assistantAvailable }: {
  open: boolean; returnFocus: RefObject<HTMLElement | null>; onClose(): void; assistantAvailable: boolean;
}) {
  useTranslation();
  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent className="sm:max-w-[var(--layout-folder-picker-width)]" preserveOutsideFocus finalFocus={returnFocus}>
        <DialogHeader title={i18n.t("Editing shortcuts in the Visual editor where supported.")}>
          <DialogTitle>{i18n.t("Keyboard shortcuts")}</DialogTitle>
        </DialogHeader>
        <KeyboardShortcutGroups assistantAvailable={assistantAvailable} />
      </DialogContent>
    </Dialog>
  );
}

/** Characters own the bindings; physical positions are an opaque-IME fallback only.
 * Labels and ARIA tokens derive from the same definition as the event matcher. */
export const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** Tiptap notation also describes existing engine bindings; this does not register a key. */
export function shortcutLabel(binding: string, mac = isMac()): string {
  return binding.split("-").map(key => key === "Mod" ? (mac ? "⌘" : "Ctrl") : key === "Alt" && mac ? "Option"
    : key.length === 1 ? key.toUpperCase() : key).join("+").replace("⌘+", "⌘");
}

function editorShortcut(binding: string) {
  const ariaKey = binding.split("-").map(key => key === "," ? "Comma" : key === "." ? "Period"
    : key.length === 1 ? key.toUpperCase() : key).join("+");
  return { binding, get label() { return shortcutLabel(binding); },
    aria: ariaKey.includes("Mod") ? ["Control", "Meta"].map(mod => ariaKey.replace("Mod", mod)).join(" ") : ariaKey };
}

function shortcut(code: string, key: string, virtualKey: number, shift = false) {
  const definition = editorShortcut(`Mod-${shift ? "Shift-" : ""}${key}`);
  return {
    ...definition,
    get label() { return definition.label; },
    key: key.toLowerCase(),
    matches: (event: KeyboardEvent, { opaqueOnly = false }: { opaqueOnly?: boolean } = {}) => {
      if (event.isComposing || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey !== shift) return false;
      const opaque = event.key === "Process" || event.key === "Unidentified";
      if (opaqueOnly && (!opaque || (event.keyCode !== 0 && event.keyCode !== 229))) return false;
      // Chromium browser accelerators use the virtual key, even when an IME hides the character.
      // Accept this shortcut's VK, unspecified (0), or IME processing (229), never e.g. Zoom Out
      // (189) or French AZERTY apostrophe's digit 4 (52). Unknown native mappings fail closed.
      if (event.keyCode !== virtualKey && event.keyCode !== 0 && event.keyCode !== 229) return false;
      return event.key.toLowerCase() === key.toLowerCase() ||
        (opaque && event.code === code);
    },
  };
}

export const COMMAND_CENTER_SHORTCUT = shortcut("Slash", "/", 191);
export const ASSISTANT_SHORTCUT = shortcut("KeyY", "Y", 89, true);
export const ASSISTANT_SWITCH_SHORTCUT = shortcut("F7", "F7", 118, true);
export const LINK_SHORTCUT = shortcut("Quote", "'", 222);
export const CLOSE_TAB_SHORTCUT = shortcut("KeyW", "W", 87);
export const REOPEN_TAB_SHORTCUT = shortcut("KeyT", "T", 84, true);
export const SAVE_SHORTCUT = shortcut("KeyS", "S", 83);
export const FOLD_HEADING_SHORTCUT = editorShortcut("Mod-Alt-l");
/** Find in document while a document view has focus; elsewhere the browser keeps its own Find. */
export const FIND_SHORTCUT = shortcut("KeyF", "F", 70);
export const REPLACE_SHORTCUT = shortcut("KeyH", "H", 72);
/** Next/previous match while Find in document is open. */
export const FIND_NEXT_SHORTCUT = editorShortcut("F3");
export const FIND_PREVIOUS_SHORTCUT = editorShortcut("Shift-F3");
export const UNDO_SHORTCUT = shortcut("KeyZ", "Z", 90);
export const REDO_SHORTCUT = shortcut("KeyY", "Y", 89);

/** Only the shared properties form consumes this binding; the editor keeps Mod-Enter. */
export const PROPERTY_APPLY_SHORTCUT = {
  ...editorShortcut("Mod-Enter"),
  get label(): string { return shortcutLabel(this.binding); },
  matches: (event: KeyboardEvent, mac = isMac()) => event.key === "Enter" &&
    !event.isComposing && !event.shiftKey && !event.altKey &&
    (mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey),
};

// Existing Tiptap bindings (UndoRedo, StarterKit marks, Code, Subscript/Superscript).
// The shell, formatting tooltips and guide share these labels; Tiptap still owns the keymaps.
export const EDITOR_SHORTCUTS = {
  undo: UNDO_SHORTCUT,
  redo: REDO_SHORTCUT,
  redoAlternative: shortcut("KeyZ", "Z", 90, true),
  bold: editorShortcut("Mod-b"),
  italic: editorShortcut("Mod-i"),
  strike: editorShortcut("Mod-Shift-s"),
  code: editorShortcut("Mod-e"),
  inlineMath: editorShortcut("Mod-Shift-6"),
  subscript: editorShortcut("Mod-,"),
  superscript: editorShortcut("Mod-."),
  newBlock: editorShortcut("Enter"),
  lineBreak: editorShortcut("Shift-Enter"),
  tab: editorShortcut("Tab"),
  shiftTab: editorShortcut("Shift-Tab"),
  bulletList: editorShortcut("Mod-Shift-8"),
  orderedList: editorShortcut("Mod-Shift-7"),
  checklist: editorShortcut("Mod-Shift-9"),
  checkItem: editorShortcut("Mod-Enter"),
  codeBlock: editorShortcut("Mod-Alt-c"),
  documentEnd: editorShortcut("Mod-End"),
};

import {
  ASSISTANT_SHORTCUT, ASSISTANT_SWITCH_SHORTCUT, CLOSE_TAB_SHORTCUT, COMMAND_CENTER_SHORTCUT, EDITOR_SHORTCUTS, REOPEN_TAB_SHORTCUT,
} from "../shortcuts.ts";

/** Page facts are read on demand, because most keys (ordinary typing) need none of them. */
export interface ShellShortcutConditions {
  desktop: boolean;
  detached: boolean;
  fullscreen: boolean;
  settingsOpen: boolean;
  fileOperationPending: boolean;
  assistantAvailable: boolean;
  /** A request that waits for the user's answer, even while its dialog is not on the page. */
  decisionPending: boolean;
  activeId: string | null;
  groups: readonly { readonly tabs: readonly string[] }[];
  popupVisible(includeMenus: boolean): boolean;
  dialogOpen(exceptCommandCenter: boolean): boolean;
}

export type ShellShortcutAction =
  | { type: "enterFullscreen" | "exitFullscreen" | "toggleAssistant" | "reopenClosedTab" | "save" }
  | { type: "activateTab" | "closeTab"; id: string }
  | { type: "openCommandCenter"; mode: "all" | "assistant" };

export interface ShellShortcutDecision { preventDefault: boolean; action?: ShellShortcutAction }

const IGNORED: ShellShortcutDecision = { preventDefault: false };
/** The key is ours, so the browser's own action never applies, but nothing runs now. */
const BLOCKED: ShellShortcutDecision = { preventDefault: true };
const run = (action: ShellShortcutAction): ShellShortcutDecision => ({ preventDefault: true, action });

export function shellShortcut(event: KeyboardEvent, state: ShellShortcutConditions): ShellShortcutDecision {
  const { desktop, detached, fullscreen, activeId } = state;
  if (!detached && event.key === "F11" && !event.isComposing && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && (fullscreen || activeId)) {
    if (event.repeat || state.settingsOpen) return BLOCKED;
    if (fullscreen) return run({ type: "exitFullscreen" });
    return state.fileOperationPending || state.popupVisible(false) ? BLOCKED : run({ type: "enterFullscreen" });
  }
  if (desktop && fullscreen && event.key === "Tab" && event.ctrlKey && !event.altKey && !event.metaKey && !event.isComposing) {
    if (state.popupVisible(true)) return BLOCKED;
    const ids = state.groups.flatMap(group => group.tabs);
    const index = ids.indexOf(activeId ?? "");
    const next = ids[(index + (event.shiftKey ? -1 : 1) + ids.length) % ids.length];
    return next && next !== activeId ? run({ type: "activateTab", id: next }) : BLOCKED;
  }
  if (ASSISTANT_SHORTCUT.matches(event) && event.key !== "Process" && event.keyCode !== 229 && state.assistantAvailable) {
    return state.dialogOpen(false) ? IGNORED : run({ type: "toggleAssistant" });
  }
  const switchAssistant = state.assistantAvailable && ASSISTANT_SWITCH_SHORTCUT.matches(event);
  if (!detached && (switchAssistant || COMMAND_CENTER_SHORTCUT.matches(event))) {
    if (state.dialogOpen(true) || state.decisionPending || (event.repeat && switchAssistant)) return BLOCKED;
    return run({ type: "openCommandCenter", mode: switchAssistant ? "assistant" : "all" });
  }
  const close = desktop && CLOSE_TAB_SHORTCUT.matches(event);
  const reopen = desktop && !detached && REOPEN_TAB_SHORTCUT.matches(event);
  // Ctrl/Cmd+S is the Save button: same path, same messages. The browser's own page save
  // never applies. Modal dialogs cover the Save button, so the shortcut waits for them too.
  if (!close && !reopen && (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey ||
      (event.key.toLowerCase() !== "s" && event.code !== "KeyS"))) return IGNORED;
  if (state.dialogOpen(false) || state.decisionPending) return BLOCKED;
  if (close) return activeId && !event.repeat ? run({ type: "closeTab", id: activeId }) : BLOCKED;
  if (reopen) return event.repeat ? BLOCKED : run({ type: "reopenClosedTab" });
  return run({ type: "save" });
}

export interface HistoryShortcutConditions {
  mac: boolean;
  /** An idle document shows its visual editor. */
  available: boolean;
  /** Where the key was pressed: a surface with its own history or keys, elsewhere in the shell, or outside it. */
  target(): "editable" | "shell" | "outside";
  modalOpen(): boolean;
  editorReady(): boolean;
}

/** Nonediting shell focus shares the active document's existing keymap and focus policy.
 * A returned action also replaces the browser's own one. */
export function historyShortcut(event: KeyboardEvent, state: HistoryShortcutConditions): "undo" | "redo" | undefined {
  if (event.defaultPrevented || event.isComposing || !state.available ||
      (state.mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey)) return;
  const action = EDITOR_SHORTCUTS.undo.matches(event) ? "undo"
    : EDITOR_SHORTCUTS.redo.matches(event) || EDITOR_SHORTCUTS.redoAlternative.matches(event) ? "redo" : undefined;
  if (!action || state.target() !== "shell" || state.modalOpen() || !state.editorReady()) return;
  return action;
}

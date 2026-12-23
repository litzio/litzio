import { useEffect, useRef, type RefObject } from "react";
import { DIALOG_SHORTCUT_BLOCKER } from "@/components/ui/dialog.tsx";
import { scrollDocumentFromShell } from "../document-scroll.ts";
import { isMac } from "../shortcuts.ts";
import { historyShortcut, shellShortcut, type HistoryShortcutConditions, type ShellShortcutConditions } from "./shell-shortcuts.ts";

type HistoryEditor = { getFocusTarget(): unknown; undo(): void; redo(): void };

export interface ShellShortcutOptions extends Omit<ShellShortcutConditions, "popupVisible" | "dialogOpen"> {
  shell: RefObject<HTMLElement | null>;
  editor: RefObject<HistoryEditor | null>;
  historyAvailable: HistoryShortcutConditions["available"];
  enterFullscreen(): void;
  exitFullscreen(): void;
  activateTab(id: string): void;
  closeTab(id: string): void;
  reopenClosedTab(): void;
  toggleAssistant(): void;
  openCommandCenter(mode: "all" | "assistant"): void;
  save(): void;
}

const popupVisible = (includeMenus: boolean) => [...document.querySelectorAll(
  includeMenus ? '[role="dialog"], [aria-modal="true"], [role="menu"]' : '[role="dialog"], [aria-modal="true"]',
)].some(element => !element.matches(".app-shell") && element.getClientRects().length > 0);
const dialogOpen = (exceptCommandCenter: boolean) =>
  Boolean(document.querySelector(exceptCommandCenter ? `${DIALOG_SHORTCUT_BLOCKER}:not(.command-center-dialog)` : DIALOG_SHORTCUT_BLOCKER));
export const modalOpen = () => Boolean(document.querySelector(`${DIALOG_SHORTCUT_BLOCKER}, [aria-modal="true"], dialog[open]`));

function historyTarget(target: EventTarget | null, shell: HTMLElement | null): ReturnType<HistoryShortcutConditions["target"]> {
  if (!(target instanceof HTMLElement) || (target !== document.body && !shell?.contains(target) && !target.closest(".notification-center"))) return "outside";
  return target.closest('input, textarea, select, .document-editor, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="menu"]')
    ? "editable" : "shell";
}

function runShellShortcut(event: KeyboardEvent, options: ShellShortcutOptions): void {
  const { preventDefault, action } = shellShortcut(event, { ...options, popupVisible, dialogOpen });
  if (preventDefault) event.preventDefault();
  if (!action) return;
  if (action.type === "activateTab") {
    options.activateTab(action.id);
    requestAnimationFrame(() => document.getElementById(`panel-${action.id}`)?.focus({ preventScroll: true }));
  } else if (action.type === "closeTab") options.closeTab(action.id);
  else if (action.type === "openCommandCenter") options.openCommandCenter(action.mode);
  else options[action.type]();
}

function runHistoryShortcut(event: KeyboardEvent, options: ShellShortcutOptions): void {
  const action = historyShortcut(event, {
    mac: isMac(),
    available: options.historyAvailable,
    target: () => historyTarget(event.target, options.shell.current),
    modalOpen,
    editorReady: () => Boolean(options.editor.current?.getFocusTarget()),
  });
  if (!action) return;
  event.preventDefault();
  options.editor.current?.[action]();
}

/** Window-wide keys of the shell. The listeners live as long as the window and read the latest render. */
export function useShellShortcuts(options: ShellShortcutOptions): void {
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    const shell = (event: KeyboardEvent) => runShellShortcut(event, latest.current);
    const history = (event: KeyboardEvent) => runHistoryShortcut(event, latest.current);
    // Capture, so inputs inside node views (Equation, Figure, code language) cannot swallow it.
    window.addEventListener("keydown", shell, true);
    // Bubble after native editable surfaces and local handlers have had their turn. Scrolling comes before history.
    window.addEventListener("keydown", scrollDocumentFromShell);
    window.addEventListener("keydown", history);
    return () => {
      window.removeEventListener("keydown", shell, true);
      window.removeEventListener("keydown", scrollDocumentFromShell);
      window.removeEventListener("keydown", history);
    };
  }, []);
}

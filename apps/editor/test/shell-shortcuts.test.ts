import { test } from "node:test";
import assert from "node:assert/strict";
import { historyShortcut, shellShortcut, type HistoryShortcutConditions, type ShellShortcutConditions } from "../src/shell/shell-shortcuts.ts";

const key = (init: Partial<KeyboardEvent>) => ({
  key: "", code: "", keyCode: 0, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
  isComposing: false, repeat: false, defaultPrevented: false, ...init,
}) as KeyboardEvent;
const F11 = { key: "F11", code: "F11", keyCode: 122 };
const TAB = { key: "Tab", code: "Tab", keyCode: 9, ctrlKey: true };
const SAVE = { key: "s", code: "KeyS", keyCode: 83, ctrlKey: true };
const CLOSE = { key: "w", code: "KeyW", keyCode: 87, ctrlKey: true };
const REOPEN = { key: "T", code: "KeyT", keyCode: 84, ctrlKey: true, shiftKey: true };
const ASSISTANT = { key: "Y", code: "KeyY", keyCode: 89, ctrlKey: true, shiftKey: true };
const SWITCH = { key: "F7", code: "F7", keyCode: 118, ctrlKey: true, shiftKey: true };
const COMMANDS = { key: "/", code: "Slash", keyCode: 191, ctrlKey: true };

const ignored = { preventDefault: false };
const blocked = { preventDefault: true };
const runs = (type: string, rest = {}) => ({ preventDefault: true, action: { type, ...rest } });

function press(init: Partial<KeyboardEvent>, state: Partial<ShellShortcutConditions> = {}) {
  return shellShortcut(key(init), {
    desktop: true, detached: false, fullscreen: false, settingsOpen: false, fileOperationPending: false, assistantAvailable: true,
    decisionPending: false, activeId: "b", groups: [{ tabs: ["a", "b"] }, { tabs: ["c"] }],
    popupVisible: () => false, dialogOpen: () => false, ...state,
  });
}

test("F11 switches full screen once per press and only in a main window with an active tab", () => {
  assert.deepEqual(press(F11), runs("enterFullscreen"));
  assert.deepEqual(press(F11, { fullscreen: true }), runs("exitFullscreen"));
  // A held key must not flicker between modes, nor fall through to the browser's own full screen.
  for (const fullscreen of [false, true]) assert.deepEqual(press({ ...F11, repeat: true }, { fullscreen }), blocked);
  assert.deepEqual(press(F11, { detached: true, assistantAvailable: false }), ignored);
  assert.deepEqual(press(F11, { activeId: null }), ignored);
  assert.deepEqual(press({ ...F11, isComposing: true }), ignored);
  assert.deepEqual(press({ ...F11, shiftKey: true }), ignored);
  assert.deepEqual(press(F11, { settingsOpen: true, fullscreen: true }), blocked);
  assert.deepEqual(press(F11, { fileOperationPending: true }), blocked);
  assert.deepEqual(press(F11, { popupVisible: menus => !menus }), blocked);
  assert.deepEqual(press(F11, { fullscreen: true, popupVisible: () => true, fileOperationPending: true }), runs("exitFullscreen"));
});

test("Ctrl+Tab cycles the tabs of every group in Desktop full screen", () => {
  const cycle = (activeId: string, shiftKey = false) => press({ ...TAB, shiftKey }, { fullscreen: true, activeId });
  assert.deepEqual(["a", "b", "c"].map(id => cycle(id)), ["b", "c", "a"].map(id => runs("activateTab", { id })));
  assert.deepEqual(["a", "b", "c"].map(id => cycle(id, true)), ["c", "a", "b"].map(id => runs("activateTab", { id })));
  assert.deepEqual(press(TAB, { fullscreen: true, groups: [{ tabs: ["b"] }] }), blocked);
  assert.deepEqual(press(TAB, { fullscreen: true, popupVisible: menus => menus }), blocked);
  assert.deepEqual(press(TAB), ignored);
  assert.deepEqual(press(TAB, { fullscreen: true, desktop: false }), ignored);
  assert.deepEqual(press({ ...TAB, isComposing: true }, { fullscreen: true }), ignored);
});

test("IME input keeps its own keys while opaque save and close keys still work", () => {
  assert.deepEqual(press(ASSISTANT), runs("toggleAssistant"));
  for (const ime of [{ isComposing: true }, { keyCode: 229 }, { key: "Process", keyCode: 229 }]) {
    assert.deepEqual(press({ ...ASSISTANT, ...ime }), ignored);
  }
  for (const combination of [CLOSE, REOPEN, COMMANDS, SWITCH]) assert.deepEqual(press({ ...combination, isComposing: true }), ignored);
  assert.deepEqual(press({ ...SAVE, key: "Process", keyCode: 229 }), runs("save"));
  assert.deepEqual(press({ ...SAVE, key: "ㄴ", isComposing: true }), runs("save"));
  assert.deepEqual(press({ ...CLOSE, key: "Process", keyCode: 229 }), runs("closeTab", { id: "b" }));
});

test("a dialog or pending decision blocks save and tab keys without releasing them to the browser", () => {
  assert.deepEqual(press(SAVE), runs("save"));
  assert.deepEqual(press(CLOSE), runs("closeTab", { id: "b" }));
  assert.deepEqual(press(REOPEN), runs("reopenClosedTab"));
  for (const state of [{ dialogOpen: () => true }, { decisionPending: true }]) {
    for (const combination of [SAVE, CLOSE, REOPEN, COMMANDS, SWITCH]) assert.deepEqual(press(combination, state), blocked);
  }
  assert.deepEqual(press(ASSISTANT, { dialogOpen: () => true }), ignored);
  // The open command center is itself a dialog, and its keys switch its mode.
  const commandCenter = { dialogOpen: (exceptCommandCenter: boolean) => !exceptCommandCenter };
  assert.deepEqual(press(SWITCH, commandCenter), runs("openCommandCenter", { mode: "assistant" }));
  assert.deepEqual(press(COMMANDS, commandCenter), runs("openCommandCenter", { mode: "all" }));
  assert.deepEqual(press(SAVE, commandCenter), blocked);
});

test("held keys and windows without a feature do not run tab or assistant actions", () => {
  for (const combination of [CLOSE, REOPEN, SWITCH]) assert.deepEqual(press({ ...combination, repeat: true }), blocked);
  assert.deepEqual(press(CLOSE, { activeId: null }), blocked);
  for (const combination of [CLOSE, REOPEN]) assert.deepEqual(press(combination, { desktop: false }), ignored);
  const detached = { detached: true, assistantAvailable: false };
  for (const combination of [REOPEN, ASSISTANT, SWITCH, COMMANDS]) assert.deepEqual(press(combination, detached), ignored);
  assert.deepEqual(press(CLOSE, detached), runs("closeTab", { id: "b" }));
  assert.deepEqual(press(SAVE, detached), runs("save"));
});

test("ordinary typing never reads the page", () => {
  const unread = () => assert.fail("a page fact was read");
  assert.deepEqual(press({ key: "a", code: "KeyA", keyCode: 65 }, { popupVisible: unread, dialogOpen: unread }), ignored);
});

test("shell undo and redo leave editable surfaces, dialogs and handled keys alone", () => {
  const UNDO = { key: "z", code: "KeyZ", keyCode: 90, ctrlKey: true };
  const history = (init: Partial<KeyboardEvent>, state: Partial<HistoryShortcutConditions> = {}) => historyShortcut(key(init), {
    mac: false, available: true, target: () => "shell", modalOpen: () => false, editorReady: () => true, ...state,
  });
  assert.equal(history(UNDO), "undo");
  assert.equal(history({ ...UNDO, key: "Z", shiftKey: true }), "redo");
  assert.equal(history({ key: "y", code: "KeyY", keyCode: 89, ctrlKey: true }), "redo");
  for (const state of [
    { target: () => "editable" }, { target: () => "outside" }, { modalOpen: () => true }, { available: false }, { editorReady: () => false },
  ] as Partial<HistoryShortcutConditions>[]) assert.equal(history(UNDO, state), undefined);
  for (const init of [{ defaultPrevented: true }, { isComposing: true }, { metaKey: true }, { altKey: true }]) {
    assert.equal(history({ ...UNDO, ...init }), undefined);
  }
  assert.equal(history(UNDO, { mac: true }), undefined);
  assert.equal(history({ ...UNDO, ctrlKey: false, metaKey: true }, { mac: true }), "undo");
});

import { useEffect, useReducer, useRef } from "react";

/**
 * Decides which split group displays the Document panel.
 * While the panel is already visible and a pointer button is held down, relocation or hiding waits until
 * release so clicking the opposite group, such as a conversation or plugin screen tab there, does not shift
 * buttons or caret targets mid-click.
 */
export function useSplitPanelGroup({ showSplit, focusedGroupIndex, documentPanelOpen, assistantOpen, panelOverlay, fullscreen }: {
  showSplit: boolean;
  focusedGroupIndex: number;
  documentPanelOpen: boolean;
  assistantOpen: boolean;
  panelOverlay: boolean;
  fullscreen: boolean;
}) {
  const panelVisible = documentPanelOpen && !assistantOpen && !fullscreen;
  const pointerDown = useRef(false);
  const committedGroup = useRef(focusedGroupIndex);
  const latestFocused = useRef(focusedGroupIndex);
  latestFocused.current = focusedGroupIndex;
  const latestVisible = useRef(panelVisible);
  latestVisible.current = panelVisible;
  const [, refresh] = useReducer(value => value + 1, 0);

  const panelGroupIndex = showSplit && pointerDown.current ? committedGroup.current : focusedGroupIndex;
  if (!showSplit || !pointerDown.current) committedGroup.current = focusedGroupIndex;

  useEffect(() => {
    if (!showSplit) {
      pointerDown.current = false;
      return;
    }
    let timer: number | undefined;
    const release = () => {
      if (timer !== undefined) { window.clearTimeout(timer); timer = undefined; }
      if (!pointerDown.current) return;
      pointerDown.current = false;
      if (committedGroup.current !== latestFocused.current || !latestVisible.current) refresh();
    };
    const onDown = () => {
      if (timer !== undefined) { window.clearTimeout(timer); timer = undefined; }
      // Only hold relocation when the panel is already visible; otherwise let it appear in the target group directly.
      if (latestVisible.current) pointerDown.current = true;
    };
    const onUp = () => {
      if (!pointerDown.current) return;
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(release, 0);
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", release, true);
    window.addEventListener("click", release);
    window.addEventListener("blur", release);
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      pointerDown.current = false;
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", release, true);
      window.removeEventListener("click", release);
      window.removeEventListener("blur", release);
    };
  }, [showSplit]);

  /** The panel was visible when the button went down; it stays until release even if the focused tab has no panel. */
  const panelHeld = showSplit && pointerDown.current;
  const splitLeftFocus = showSplit && panelGroupIndex === 0;
  const splitLeftDockedPanel = splitLeftFocus && (panelVisible || panelHeld) && !panelOverlay;
  return { splitLeftFocus, splitLeftDockedPanel, panelHeld };
}

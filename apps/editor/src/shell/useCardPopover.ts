import { useRef, useState } from "react";

/** Focus for the start user card and the Activity bar service card. */
export function useCardPopover() {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [returnFocus, setReturnFocus] = useState(true);

  function onOpenChange(next: boolean) {
    if (next) setReturnFocus(true);
    setOpen(next);
  }

  function onOpenChangeComplete(next: boolean) {
    // A blank click can focus the start screen's scroll viewport. Base UI normally
    // respects focus outside the popup, which is right for controls and list items.
    if (!next && returnFocus && document.activeElement?.matches(".document-scroll:has(.document-start)")) {
      button.current?.focus({ preventScroll: true });
    }
  }

  function close(focusButton: boolean) {
    setReturnFocus(focusButton);
    setOpen(false);
  }

  return { button, close, returnFocus, popover: { open, onOpenChange, onOpenChangeComplete } };
}

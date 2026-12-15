import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import { useLayoutEffect, useState, type ComponentProps, type CSSProperties } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";

/** Work-loss confirmation only; the caller owns Save and the action that ends the session. */
export function UnsavedChangesDialog({ open, anchorId, pending, remaining = 0, tabName, hasDrafts, readOnly = false, finalFocus, onSave, onDiscard, onCancel }: {
  open: boolean;
  anchorId?: string;
  pending: boolean;
  remaining?: number;
  tabName: string;
  hasDrafts: boolean;
  readOnly?: boolean;
  finalFocus: ComponentProps<typeof DialogContent>["finalFocus"];
  onSave?(): void;
  onDiscard(): void;
  onCancel(): void;
}) {
  useTranslation();
  const [position, setPosition] = useState<CSSProperties>();
  useLayoutEffect(() => {
    if (!open) return;
    const tab = anchorId && document.getElementById(`tab-${anchorId}`)?.closest(".document-tab");
    const list = tab && tab.closest(".document-tabs")?.getBoundingClientRect();
    const row = tab && tab.closest(".document-tab-row")?.getBoundingClientRect();
    if (!tab || !list || !row || !list.width || !row.height || row.bottom <= 0 || row.top >= innerHeight ||
        list.right <= 0 || list.left >= innerWidth) {
      setPosition(undefined);
      return;
    }
    const rect = tab.getBoundingClientRect();
    const x = Math.max(list.left, Math.min(rect.left, list.right - rect.width));
    const left = `max(1rem, ${x}px)`;
    const top = `calc(${row.bottom}px + var(--space-2))`;
    // Translate by the popup's own width only where it would cross the viewport gutter.
    setPosition({ left, top, translate: `min(0px, 100vw - 1rem - ${left} - 100%)`,
      maxHeight: `max(0px, 100dvh - ${top} - 1rem)` });
  }, [open, anchorId]);
  return (
    <Dialog open={open} onOpenChange={(next, details) => {
      // The second click on the tab close button lands on the newly mounted backdrop.
      if (anchorId && details.reason === "outside-press" && details.event instanceof MouseEvent && details.event.detail > 1) {
        details.cancel();
        return;
      }
      if (!next && !pending) onCancel();
    }}>
      <DialogContent style={position} showCloseButton={false} preserveOutsideFocus finalFocus={finalFocus} aria-busy={pending}
        className={hasDrafts ? "sm:max-w-md" : undefined}>
        <DialogHeader>
          <DialogTitle>{i18n.t(onSave ? "Save changes?" : "Discard changes and close?")}</DialogTitle>
          <DialogDescription render={<div />} className="grid gap-3 [overflow-wrap:anywhere]">
            <p>{i18n.t(onSave ? "Save changes to {{name}} before closing this tab?" : "Close {{name}} and discard its unsaved changes?", { name: tabName })}</p>
            {remaining > 0 && <p>{i18n.t("Additional tabs to review: {{count}}", { count: remaining })}</p>}
            {readOnly ? <p>{i18n.t("Switch to Edit to save changes.")}</p> : null}
            {hasDrafts ? <p>{i18n.t("Unapplied property drafts will be lost if you close this tab. Cancel to keep editing.")}</p> : null}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" size="sm" disabled={pending} onClick={onCancel} autoFocus>{i18n.t("Cancel")}</Button>
          <Button variant="destructive" size="sm" disabled={pending} onClick={onDiscard}>{i18n.t(onSave ? "Don't save" : "Discard changes and close")}</Button>
          {onSave && <Button size="sm" disabled={pending || readOnly} onClick={onSave}>{hasDrafts ? i18n.t("Save applied changes only") : i18n.t("Save")}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";

/** Work-loss confirmation only; the caller owns Save and the action that ends the session. */
export function UnsavedChangesDialog({ open, pending, remaining = 0, tabName, hasDrafts, readOnly = false, finalFocus, onSave, onDiscard, onCancel }: {
  open: boolean;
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
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !pending) onCancel(); }}>
      <DialogContent showCloseButton={false} preserveOutsideFocus finalFocus={finalFocus} aria-busy={pending}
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

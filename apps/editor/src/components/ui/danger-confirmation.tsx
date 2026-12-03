import { useId, useRef, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog.tsx";
import { FieldError } from "../../ui/primitives.tsx";

/** Named destructive actions always begin on Cancel and return to the surviving target. */
export function DangerConfirmation({ title, description, action, pending, error, returnFocus, onConfirm, onClose, children, confirmDisabled }: {
  title: string; description: ReactNode; action: string; pending: boolean; error: string;
  returnFocus: RefObject<HTMLElement | null> | (() => HTMLElement | null); onConfirm(): void; onClose(): void;
  children?: ReactNode;
  confirmDisabled?: boolean;
}) {
  const { t } = useTranslation();
  const errorId = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  return <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
    <DialogContent showCloseButton={false} initialFocus={cancel}
      finalFocus={() => (typeof returnFocus === "function" ? returnFocus() : returnFocus.current) ?? true}
      aria-busy={pending || undefined}>
      <DialogHeader><DialogTitle>{title}</DialogTitle>
        <DialogDescription className="[overflow-wrap:anywhere]">{description}</DialogDescription></DialogHeader>
      {children}
      <FieldError id={errorId} side="top">{error}</FieldError>
      <DialogFooter>
        <Button ref={cancel} size="sm" variant="outline" disabled={pending} onClick={onClose}>{t("Cancel")}</Button>
        <Button size="sm" variant="destructive" disabled={pending || confirmDisabled} aria-describedby={error ? errorId : undefined} onClick={onConfirm}>{action}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

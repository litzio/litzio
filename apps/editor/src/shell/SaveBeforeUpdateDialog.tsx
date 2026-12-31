import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import { useRef, useState, type ComponentProps } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { FieldError } from "../ui/primitives.tsx";
import { messageOf } from "../document-session.ts";

export type UnsavedTab = {
  id: string;
  name: string;
  /** Why the tab cannot be saved here. One such tab keeps every tab from being saved. */
  blocked?: string;
  /** Resolves to why the tab was not saved, or "". */
  save(): Promise<string>;
};

type OpenChange = NonNullable<ComponentProps<typeof Dialog>["onOpenChange"]>;

/** The second click of a double-click on the update button lands on the newly mounted backdrop. */
function doubleClicked(details: Parameters<OpenChange>[1]): boolean {
  return details.reason === "outside-press" && details.event instanceof MouseEvent && details.event.detail > 1;
}

/** Asks before a restart that ends the Assistant's work. The question stays even if that work finishes meanwhile. */
export function AssistantWorkingDialog({ returnFocus, onClose }: { returnFocus: HTMLElement | null; onClose(update: boolean): void }) {
  useTranslation();
  const cancel = useRef<HTMLButtonElement>(null);
  return <Dialog open onOpenChange={(open, details) => {
    if (doubleClicked(details)) details.cancel();
    else if (!open) onClose(false);
  }}>
    <DialogContent showCloseButton={false} initialFocus={cancel} finalFocus={() => returnFocus?.isConnected ? returnFocus : true} className="sm:max-w-md" data-testid="assistant-working">
      <DialogHeader>
        <DialogTitle className="leading-snug">{i18n.t("The Assistant is working. Update now?")}</DialogTitle>
        <DialogDescription>{i18n.t("Restarting stops the work in progress, and it does not continue by itself.")}</DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button ref={cancel} variant="outline" size="sm" onClick={() => onClose(false)}>{i18n.t("Cancel")}</Button>
        <Button size="sm" onClick={() => onClose(true)}>{i18n.t("Update")}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

/** Saves every unsaved tab in order, then restarts. The caller owns the tabs, their Save and the restart. */
export function SaveBeforeUpdateDialog({ returnFocus, unsavedTabs, onSaveFailed, restart, onClose }: {
  /** The pressed update button. */
  returnFocus: HTMLElement | null;
  /** Reads the live tabs, so a retry sees what an earlier attempt saved. */
  unsavedTabs(): UnsavedTab[];
  onSaveFailed(id: string): void;
  /** Resolves to why the app did not restart, or "". */
  restart(): Promise<string>;
  /** `problem` is a refusal that no longer concerns an unsaved tab. */
  onClose(problem: string): void;
}) {
  useTranslation();
  const [tabs, setTabs] = useState(unsavedTabs);
  const [failure, setFailure] = useState<{ id?: string; reason: string }>();
  const [pending, setPending] = useState(false);
  const running = useRef(false);
  const latestTabs = useRef(unsavedTabs);
  latestTabs.current = unsavedTabs;
  const blocked = tabs.some(tab => tab.blocked);

  function stop(reason: string, tab?: UnsavedTab): void {
    const remaining = latestTabs.current();
    if (!remaining.length) {
      onClose(tab ? i18n.t("“{{name}}”: {{reason}}", { name: tab.name, reason }) : reason);
      return;
    }
    setTabs(remaining);
    setFailure({ id: tab?.id, reason });
  }

  async function saveAll(): Promise<void> {
    if (running.current) return;
    setFailure(undefined);
    const current = latestTabs.current();
    if (current.some(tab => tab.blocked)) {
      setTabs(current);
      return;
    }
    running.current = true;
    setPending(true);
    try {
      for (const { id } of current) {
        const tab = latestTabs.current().find(tab => tab.id === id);
        if (!tab) continue;
        const reason = tab.blocked ?? await tab.save();
        if (reason) {
          onSaveFailed(id);
          stop(reason, tab);
          return;
        }
      }
      const reason = await restart();
      if (reason) stop(reason);
      else onClose("");
    } catch (cause) {
      stop(messageOf(cause));
    } finally {
      running.current = false;
      setPending(false);
    }
  }

  const listed = failure && tabs.some(tab => tab.id === failure.id);
  return <Dialog open onOpenChange={(open, details) => {
    if (doubleClicked(details)) details.cancel();
    else if (!open && !running.current) onClose("");
  }}>
    <DialogContent showCloseButton={false} finalFocus={() => returnFocus?.isConnected ? returnFocus : true} aria-busy={pending} className="sm:max-w-md" data-testid="save-before-update">
      <DialogHeader>
        <DialogTitle className="leading-snug">{i18n.t("{{count}} tabs have unsaved changes", { count: tabs.length })}</DialogTitle>
      </DialogHeader>
      <ul className="grid max-h-[40vh] gap-2 overflow-y-auto type-body [overflow-wrap:anywhere]">
        {tabs.map(tab => <li key={tab.id}>
          <span aria-describedby={failure?.id === tab.id ? `save-before-update-${tab.id}` : undefined}>{tab.name}</span>
          {tab.blocked ? <p className="type-helper">{tab.blocked}</p>
            : <FieldError passive side="top" id={`save-before-update-${tab.id}`}>{failure?.id === tab.id ? failure.reason : null}</FieldError>}
        </li>)}
      </ul>
      {!listed && <FieldError passive side="top" align="end" id="save-before-update-problem">{failure?.reason}</FieldError>}
      <DialogFooter>
        <Button variant="outline" size="sm" disabled={pending} onClick={() => onClose("")} autoFocus>{i18n.t(blocked ? "Close" : "Cancel")}</Button>
        {/* Keep the focus here while saving, so a location picker returns to it and a retry needs no Tab. */}
        {!blocked && <Button size="sm" disabled={pending} focusableWhenDisabled aria-describedby={!listed && failure ? "save-before-update-problem" : undefined} onClick={() => void saveAll()}>{i18n.t("Save all and update")}</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

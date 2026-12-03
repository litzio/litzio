import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Popover, PopoverContent } from "@/components/ui/popover.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useDocumentBounds } from "./ui/use-document-bounds.ts";
import { useEditorAuthoring } from "./editor-visibility.ts";
import { PROPERTY_APPLY_SHORTCUT } from "./shortcuts.ts";
import { FieldError } from "./ui/primitives.tsx";
import { metadataAnchorRect, useMetadataPlacement } from "./ui/use-metadata-placement.ts";

/** Short metadata only. Source editing retains its explicit Apply/Cancel form. */
export function MetadataProperties({ editor, anchor, target, initialFocus, kind, testId, open, busy, choosing, error, onApply, onCancel, children, media }: {
  editor: Editor; anchor: RefObject<HTMLElement | null>; target(): Element | null; initialFocus?: RefObject<HTMLElement | null>; kind: string; testId: string; open: boolean;
  busy?: boolean; choosing?: boolean; error?: string; onApply(outside?: boolean): void; onCancel(): void; children: ReactNode;
  media?: ReactNode;
}) {
  const { t } = useTranslation();
  const errorId = useId();
  const visible = useEditorAuthoring();
  const bounds = useDocumentBounds(anchor, open);
  const [popup, setPopup] = useState<HTMLDivElement | null>(null);
  const side = useMetadataPlacement(anchor, target, popup, bounds, open && visible);
  const wasOpen = useRef(false);
  const openingFocus = useRef<RefObject<HTMLElement | null> | false>(false);
  const outsideCompletion = useRef<number | undefined>(undefined);
  // Boundary measurement must not replace the queued opening focus target.
  if (!wasOpen.current && open) openingFocus.current = initialFocus ?? false;
  if (!visible) openingFocus.current = false;
  useLayoutEffect(() => { wasOpen.current = open; }, [open]);
  useLayoutEffect(() => () => {
    if (outsideCompletion.current !== undefined) window.clearTimeout(outsideCompletion.current);
    outsideCompletion.current = undefined;
    // A pointer may hide this tab before accepted completion runs. Visibility
    // alone must not cancel that edit; explicit close/unmount still does.
  }, [open]);
  if (!visible) return null;
  return <Popover open={open} onOpenChange={(next, details) => {
    // The owner closes only after accepted completion/cancellation. Keep Base UI's
    // interaction state open across focus-out and rejected/async submissions too.
    if (!next) details.cancel();
    if (next || choosing) return;
    // Escape in a separate block menu belongs to that menu, preserving the property draft.
    const inMenu = details.event.composedPath().some(target => target instanceof Element && target.getAttribute("role") === "menu");
    if (details.reason === "escape-key" && !inMenu) onCancel();
    // Keyboard activation of Save, Source or a tab retains its draft contract. Only a
    // pointer click completes metadata; Settings navigation and keyboard focus do not.
    // Other dialogs own their clicks, including Cancel/Back that unmount the
    // dialog during this event. Its composed path still records that owner.
    const switchingView = details.event.composedPath().some(target => target instanceof Element &&
      target.matches('[data-testid="view-read"], .command-center-trigger, [data-tab-id="settings"], [data-open-settings]'));
    const inDialog = details.event.composedPath().some(target => target instanceof Element && target.getAttribute("role") === "dialog");
    // This object's own tool row is not "outside": each of its buttons states what it does.
    const block = target();
    const inTools = details.event.composedPath().some(node => node instanceof Element &&
      node.matches("[data-object-tools]") && !!block?.contains(node));
    if (details.reason === "outside-press" && !inDialog && !switchingView && !inTools && !busy && details.event instanceof MouseEvent && details.event.detail > 0 && outsideCompletion.current === undefined) {
      // Let the engine read the native pointer selection before a synchronous
      // metadata transaction writes its selection back to the DOM.
      outsideCompletion.current = window.setTimeout(() => {
        outsideCompletion.current = undefined;
        const view = editor.view;
        const native = view.dom.ownerDocument.getSelection();
        // selectionchange may still be queued after click. Read the clicked text
        // caret before a metadata transaction maps the old engine selection and
        // writes it back to the DOM. Other surfaces keep their own focus.
        if (view.hasFocus() && native?.anchorNode && native.focusNode &&
          view.dom.contains(native.anchorNode) && view.dom.contains(native.focusNode)) {
          const $anchor = view.state.doc.resolve(view.posAtDOM(native.anchorNode, native.anchorOffset));
          const $head = view.state.doc.resolve(view.posAtDOM(native.focusNode, native.focusOffset));
          if ($anchor.parent.isTextblock && $head.parent.isTextblock) {
            const selection = view.someProp("createSelectionBetween", create => create(view, $anchor, $head))
              ?? TextSelection.between($anchor, $head);
            if (!selection.eq(view.state.selection)) view.dispatch(view.state.tr.setSelection(selection));
          }
        }
        onApply(true);
      }, 0);
    }
  }}>
    <PopoverContent anchor={() => {
      const block = target();
      if (!block) return null;
      // Include metadata above the target when flipping, on the same document axis.
      return { contextElement: block, getBoundingClientRect: () => {
        return metadataAnchorRect(block, anchor.current);
      } };
    }}
      collisionBoundary={bounds}
      ref={setPopup} positionerClassName="metadata-property-positioner"
      collisionAvoidance={{ side: "none", align: "shift" }}
      side={side} align="start" sideOffset={() => anchor.current
        ? parseFloat(getComputedStyle(anchor.current).getPropertyValue("--space-figure-popover-gap")) : 0}
      initialFocus={openingFocus.current} finalFocus={false}
      className="figure-properties" aria-label={t("{{kind}} properties", { kind })} data-testid={`${testId}-properties`}>
      <form className="block-properties-form" data-testid={`${testId}-editor`} aria-label={t("{{kind}} properties", { kind })}
        onSubmit={event => { event.preventDefault(); if (!busy) onApply(); }}
        onKeyDown={event => {
          if (PROPERTY_APPLY_SHORTCUT.matches(event.nativeEvent)) {
            event.preventDefault(); event.stopPropagation(); event.currentTarget.requestSubmit();
          }
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); }
        }}>
        {(side === "bottom" ? ["actions", "body"] : ["body", "actions"]).map(slot => slot === "actions"
          ? <div key="actions" className="form-actions"><FieldError id={errorId} side="top">{error}</FieldError><Button type="submit" size="sm" disabled={busy} aria-describedby={error ? errorId : undefined} data-testid={`${testId}-apply`}>{t("Done")}</Button></div>
          : <div key="body" className="metadata-property-body">
            {(side === "bottom" ? ["fields", "media"] : ["media", "fields"]).map(part => part === "fields"
              ? <div key="fields" className="metadata-property-fields">{children}</div>
              : media ? <div key="media" className="metadata-property-media">{media}</div> : null)}
          </div>)}
      </form>
    </PopoverContent>
  </Popover>;
}

/** Applied number and label share the existing metadata row; only the label opens editing. */
export function MetadataLabel({ kind, label, onEdit }: { kind: string; label: string; onEdit?: () => void }) {
  return <>{kind}{label ? <> · {onEdit ? <button type="button" className="metadata-label-button"
    onMouseDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); onEdit(); }}
    onDoubleClick={event => event.stopPropagation()}>{label}</button> : label}</> : null}</>;
}

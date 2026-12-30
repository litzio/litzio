import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { panelMotionOffset } from "./shell/panel-motion.ts";

const pointerSelection = new PluginKey<boolean>("pointerSelection");
const pointerDrag = new WeakMap<EditorView, { y: number; held: boolean }>();
const POINTER_EDGE = 20;

/** Remembers whether the current selection came from the pointer (prosemirror-view marks the
 * selections it places for a press or drag with the "pointer" meta), also across transactions
 * appended to that one, and where the pointer last moved and whether a button was held then. */
export const PointerSelection = Extension.create({
  name: "pointerSelection",
  addProseMirrorPlugins: () => [new Plugin<boolean>({
    key: pointerSelection,
    state: {
      init: () => false,
      apply: (tr, previous) => tr.getMeta("pointer") === true || previous && tr.getMeta("appendedTransaction") !== undefined,
    },
    view(view) {
      const move = (event: Event) => {
        const { clientY, buttons } = event as MouseEvent;
        pointerDrag.set(view, { y: clientY, held: buttons !== 0 });
      };
      // A release ends the drag even when the pointer does not move again before the next press.
      const release = (event: Event) => { pointerDrag.set(view, { y: (event as MouseEvent).clientY, held: false }); };
      view.root.addEventListener("mousemove", move);
      view.root.addEventListener("mouseup", release);
      return { destroy: () => {
        view.root.removeEventListener("mousemove", move);
        view.root.removeEventListener("mouseup", release);
      } };
    },
  })],
});

/** A pointer selection other than a drag at or past the document viewport's top or bottom edge.
 * Its scroll keeps only a small room, so a press (even one near an edge, between the clicks of a
 * double click) or a drag inside the viewport does not move the document; a drag at an edge
 * scrolls like a typed caret. */
export function pointerSelectionInsideViewport(view: EditorView): boolean {
  if (pointerSelection.getState(view.state) !== true) return false;
  const pointer = pointerDrag.get(view);
  const viewport = documentScrollContainer(view.dom)?.getBoundingClientRect();
  return !pointer?.held || !viewport || pointer.y > viewport.top + POINTER_EDGE && pointer.y < viewport.bottom - POINTER_EDGE;
}

/** The owning tab's viewport. Callers without a document use the focused surface. */
export function documentScrollContainer(from: Element | null = document.querySelector('.document-scroll[data-active="true"]')): HTMLElement | null {
  return from?.closest<HTMLElement>(".document-scroll") ?? null;
}

/** Native keys already work inside the viewport. Shell focus needs the same reading keys. */
export function scrollDocumentFromShell(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (!["PageUp", "PageDown", " ", "Home", "End"].includes(event.key)) return;
  const target = event.target;
  if (!(target instanceof Element) || target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return;
  if (event.key === " " && target.closest('button, a, summary, [role="button"], [role="tab"]')) return;
  const viewport = documentScrollContainer();
  if (!viewport || viewport.contains(target)) return;
  // File/Outline lists keep their own native scrolling and keyboard navigation.
  for (let node: Element | null = target; node && node !== document.body; node = node.parentElement) {
    if (node instanceof HTMLElement && /auto|scroll/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) return;
  }
  const page = viewport.clientHeight * 0.875;
  const top = event.key === "Home" ? 0 : event.key === "End" ? viewport.scrollHeight
    : viewport.scrollTop + (event.key === "PageUp" || event.key === " " && event.shiftKey ? -page : page);
  viewport.scrollTo({ top });
  event.preventDefault();
}

/** Visible content area, excluding shell panels, padding and the native scrollbar.
 * It is the area in the layout: a panel slide that still draws it elsewhere does not count. */
export function documentContentBounds(viewport: HTMLElement) {
  const rect = viewport.getBoundingClientRect(), style = getComputedStyle(viewport);
  const offset = panelMotionOffset(viewport);
  const x = rect.left - offset + viewport.clientLeft + parseFloat(style.paddingLeft);
  const y = rect.top + viewport.clientTop;
  const viewportRight = Math.min(rect.right - offset, rect.left - offset + viewport.clientLeft + viewport.clientWidth - parseFloat(style.paddingRight), window.innerWidth);
  // Below the docking width Outline covers its group's content without changing its padding.
  const panel = viewport.closest(".app-shell")?.querySelector(".document-panel:not([hidden])");
  const panelRect = panel?.getBoundingClientRect(), panelLeft = panel && panelRect ? panelRect.left - panelMotionOffset(panel) : 0;
  const right = panelRect && panelRect.width > 0 && panelLeft + panelRect.width > x && panelLeft < viewportRight ? panelLeft : viewportRight;
  return { x, y, width: Math.max(0, right - x), height: Math.min(rect.bottom - y, viewport.clientHeight) };
}

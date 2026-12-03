import { useEffect, useRef, useState, type DragEvent } from "react";
import type { TabPlacement } from "../document-tabs.ts";

const TAB_TYPE = "application/x-litzio-editor-tab";
// The value is the Host path, shared by Explorer drop targets.
const FILE_TYPE = "application/x-litzio-explorer-file";

export type StartFileDrag = (event: DragEvent, path: string, open: (placement: TabPlacement) => void) => void;
type Source = { id: string } | { path: string; open: (placement: TabPlacement) => void };
type Preview = { kind: "tab" | "area"; left: number; top: number; width: number; height: number };

function dropTarget(event: DragEvent, canSplit: boolean): { placement: TabPlacement; preview: Preview } | undefined {
  if (!(event.target instanceof Element)) return;
  const { clientX: x, clientY: y } = event;
  const groupRow = event.target.closest<HTMLElement>(".editor-group-headers > [data-editor-group]");
  const list = groupRow?.querySelector<HTMLElement>(".document-tabs");
  if (groupRow && list) {
    const bounds = list.getBoundingClientRect();
    if (!bounds.width) return;
    const tabs = [...list.querySelectorAll<HTMLElement>(".document-tab")];
    const next = tabs.find(tab => {
      const rect = tab.getBoundingClientRect();
      return x < (Math.max(rect.left, bounds.left) + rect.right) / 2;
    });
    const edge = next?.getBoundingClientRect().left ?? tabs.at(-1)?.getBoundingClientRect().right ?? bounds.left;
    return {
      placement: { group: Number(groupRow.dataset.editorGroup), before: next?.dataset.tabId ?? null },
      preview: { kind: "tab", left: Math.max(bounds.left, Math.min(edge, bounds.right - 2)), top: bounds.top, width: 2, height: bounds.height },
    };
  }

  const stage = event.target.closest<HTMLElement>(".document-stage");
  if (!stage) return;
  const groups = [...event.currentTarget.querySelectorAll<HTMLElement>(".editor-group-headers > [data-editor-group]")];
  for (const group of groups) {
    const rect = group.getBoundingClientRect();
    if (x < rect.left || x >= rect.right || y < rect.bottom) continue;
    const id = Number(group.dataset.editorGroup);
    const edgeWidth = Math.min(64, rect.width / 4);
    const leading = x < rect.left + edgeWidth;
    const trailing = x >= rect.right - edgeWidth;
    const split = groups.length === 1 && canSplit && (leading || trailing);
    return {
      placement: split ? { group: 1 - id, leading } : { group: id },
      preview: { kind: "area", left: split && trailing ? rect.right - edgeWidth : rect.left,
        top: rect.bottom, width: split ? edgeWidth : rect.width, height: stage.getBoundingClientRect().bottom - rect.bottom },
    };
  }
}

export function useEditorTabDrag({ enabled, canSplit, accepts, move }: {
  enabled: boolean;
  canSplit: boolean;
  accepts: (placement: TabPlacement, id?: string) => boolean;
  move: (id: string, placement: TabPlacement) => void;
}) {
  const source = useRef<Source | null>(null);
  const sourceObserver = useRef<MutationObserver | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<Preview>();

  useEffect(() => () => sourceObserver.current?.disconnect(), []);

  function start(event: DragEvent, item: Source) {
    if (!enabled) { event.preventDefault(); return; }
    const file = "path" in item;
    event.dataTransfer.setData(file ? FILE_TYPE : TAB_TYPE, file ? item.path : item.id);
    event.dataTransfer.effectAllowed = file ? "copyMove" : "move";
    source.current = item;
    setDragging(true);
    // Native dragend may never reach the shell after a refresh removes the source row.
    const element = event.currentTarget;
    const shell = element.closest(".app-shell");
    if (shell) {
      sourceObserver.current?.disconnect();
      sourceObserver.current = new MutationObserver(() => { if (!shell.contains(element)) end(); });
      sourceObserver.current.observe(shell, { childList: true, subtree: true });
    }
  }
  function end() {
    sourceObserver.current?.disconnect();
    sourceObserver.current = null;
    source.current = null;
    setDragging(false);
    setPreview(undefined);
  }
  function target(event: DragEvent) {
    const item = source.current;
    if (!item || !event.dataTransfer.types.includes("path" in item ? FILE_TYPE : TAB_TYPE)) return;
    const next = enabled ? dropTarget(event, canSplit) : undefined;
    if (next && accepts(next.placement, "id" in item ? item.id : undefined)) return { item, ...next };
  }
  const startFile: StartFileDrag = (event, path, open) => start(event, { path, open });
  return {
    dragging, preview, startFile,
    startTab: (event: DragEvent, id: string) => start(event, { id }),
    handlers: {
      onDragOverCapture(event: DragEvent) {
        if (!source.current) return;
        // Keep the internal gesture out of document editors and file inputs.
        event.stopPropagation();
        const next = target(event);
        if (next) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "path" in next.item ? "copy" : "move";
        }
        const updated = next?.preview;
        setPreview(previous => previous?.kind === updated?.kind && previous?.left === updated?.left &&
          previous?.top === updated?.top && previous?.width === updated?.width && previous?.height === updated?.height ? previous : updated);
      },
      onDragLeaveCapture(event: DragEvent) {
        const next = event.relatedTarget;
        if (source.current && !(next instanceof Node && event.currentTarget.contains(next))) setPreview(undefined);
      },
      onDragEndCapture: end,
      onDropCapture(event: DragEvent) {
        if (!source.current) return;
        event.preventDefault();
        event.stopPropagation();
        const next = target(event);
        end();
        if (!next) return;
        const { item, placement } = next;
        if ("path" in item) {
          if (event.dataTransfer.getData(FILE_TYPE) === item.path) item.open(placement);
        } else if (event.dataTransfer.getData(TAB_TYPE) === item.id) move(item.id, placement);
      },
    },
  };
}

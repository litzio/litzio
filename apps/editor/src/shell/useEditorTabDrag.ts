import { useEffect, useRef, useState, type DragEvent } from "react";
import type { TabPlacement } from "../document-tabs.ts";
import type { FolderEntry } from "../../shared/document-protocol.ts";
import { splitDocumentPath } from "./document-path.ts";
import type { ScreenPoint } from "./detached-documents.ts";
import type { ChatFiles } from "../assistant-reference-handoff.ts";
import { droppedFiles } from "./dropped-files.ts";

const TAB_TYPE = "application/x-litzio-editor-tab";
// The value is the Host path, shared by Explorer drop targets.
const FILE_TYPE = "application/x-litzio-explorer-file";

export type StartFileDrag = (event: DragEvent, entry: FolderEntry, root: string, open?: (placement: TabPlacement) => void) => void;
type FileSource = { entry: FolderEntry; root: string; open?: (placement: TabPlacement) => void };
type Source = { id: string } | FileSource;
type Preview = { kind: "tab" | "area"; left: number; top: number; width: number; height: number };
type ExplorerTarget = { root: string; folder: string; blank: boolean };

function explorerTarget(event: DragEvent, item: FileSource): ExplorerTarget | undefined {
  if (!(event.target instanceof Element) || !event.target.closest("#sidebar-files")) return;
  const row = event.target.closest<HTMLElement>(".sidebar-tree-item, .sidebar-folder-header");
  const folder = row ? row.dataset.destinationFolder : item.root;
  const root = row ? row.closest<HTMLElement>(".sidebar-folder")?.dataset.root : item.root;
  if (!folder || !root) return;
  const parent = splitDocumentPath(item.entry.path).directory;
  if (folder.replace(/[\\/]+$/, "") === parent.replace(/[\\/]+$/, "")) return;
  return { root, folder, blank: !row };
}

/** The Assistant panel, or in a conversation tab (`tab`) only its composer: the rest of the tab takes tabs and files. */
function chatTarget(event: DragEvent): { tab?: string; preview: Preview } | undefined {
  if (!(event.target instanceof Element)) return;
  const area = event.target.closest<HTMLElement>(".assistant-panel, .assistant-tab .assistant-composer");
  if (!area) return;
  const { left, top, width, height } = area.getBoundingClientRect();
  return { tab: area.closest<HTMLElement>("[data-document-tab]")?.dataset.documentTab, preview: { kind: "area", left, top, width, height } };
}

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
    // The outer thirds split; the preview shows the half the new group will take.
    const leading = x < rect.left + rect.width / 3;
    const trailing = x >= rect.right - rect.width / 3;
    const split = groups.length === 1 && canSplit && (leading || trailing);
    const width = split ? rect.width / 2 : rect.width;
    return {
      placement: split ? { group: 1 - id, leading } : { group: id },
      preview: { kind: "area", left: split && trailing ? rect.right - width : rect.left,
        top: rect.bottom, width, height: stage.getBoundingClientRect().bottom - rect.bottom },
    };
  }
}

type WindowFrame = { screenX: number; screenY: number; outerWidth: number; outerHeight: number };

/** No target in any window accepted the drop, and it ended beyond this window's frame. Windows
 * reports Esc during the drag the same way, so Esc outside the window also counts. */
export function droppedOutsideWindow({ x, y }: ScreenPoint, dropEffect: string, frame: WindowFrame): boolean {
  if (dropEffect !== "none") return false;
  return x < frame.screenX || y < frame.screenY || x >= frame.screenX + frame.outerWidth || y >= frame.screenY + frame.outerHeight;
}

export function useEditorTabDrag({ enabled, canSplit, accepts, move, moveOut, canMoveFile, moveFile, chat }: {
  enabled: boolean;
  canSplit: boolean;
  accepts: (placement: TabPlacement, id?: string) => boolean;
  move: (id: string, placement: TabPlacement) => void;
  /** Moves a tab dropped outside the window into a new window. */
  moveOut?: (id: string, at: ScreenPoint) => void;
  canMoveFile: (item: FolderEntry, root: string, folder: string) => "allowed" | "collision" | undefined;
  moveFile: (item: FolderEntry, root: string, folder: string, destinationRoot: string) => void;
  /** Attaches the dragged file, the file of the dragged tab, or files from another program to the conversation they are dropped on. */
  chat?: { file(tab: string): string | undefined; add(files: ChatFiles, tab?: string): void };
}) {
  const source = useRef<Source | null>(null);
  const sourceObserver = useRef<MutationObserver | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [explorerPreview, setExplorerPreview] = useState<ExplorerTarget>();

  useEffect(() => () => sourceObserver.current?.disconnect(), []);

  function start(event: DragEvent, item: Source) {
    if (!enabled) { event.preventDefault(); return; }
    const file = "entry" in item;
    event.dataTransfer.setData(file ? FILE_TYPE : TAB_TYPE, file ? item.entry.path : item.id);
    event.dataTransfer.effectAllowed = "copyMove";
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
    setExplorerPreview(undefined);
  }
  function target(event: DragEvent) {
    const item = source.current;
    if (!enabled || !item || !event.dataTransfer.types.includes("entry" in item ? FILE_TYPE : TAB_TYPE)) return;
    if ("entry" in item && !item.open || chatTarget(event)) return;
    const next = enabled ? dropTarget(event, canSplit) : undefined;
    if (next && accepts(next.placement, "id" in item ? item.id : undefined)) return { item, ...next };
  }
  function explorer(event: DragEvent) {
    const item = source.current;
    if (!enabled || !item || !("entry" in item) || !event.dataTransfer.types.includes(FILE_TYPE)) return;
    const destination = explorerTarget(event, item);
    const status = destination && canMoveFile(item.entry, destination.root, destination.folder);
    if (destination && status) return { item, destination, status };
  }
  function attachment(event: DragEvent) {
    const item = source.current, area = chatTarget(event);
    if (!enabled || !chat || !item || !area) return;
    const file = "entry" in item;
    const path = file ? item.entry.path : chat.file(item.id);
    if (path && event.dataTransfer.types.includes(file ? FILE_TYPE : TAB_TYPE)) return { path, ...area };
  }
  /** Files from another program over the Assistant. They never reach the browser there, which would open them. */
  function outsideFiles(event: DragEvent) {
    if (!chat || !event.dataTransfer.types.includes("Files")) return;
    const area = chatTarget(event);
    if (!area && !(event.target instanceof Element && event.target.closest(".assistant-tab"))) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = area ? "copy" : "none";
    return area;
  }
  const show = (next?: Preview) => setPreview(previous => previous?.kind === next?.kind && previous?.left === next?.left &&
    previous?.top === next?.top && previous?.width === next?.width && previous?.height === next?.height ? previous : next);
  const startFile: StartFileDrag = (event, entry, root, open) => start(event, { entry, root, open });
  return {
    dragging, preview, explorerPreview, startFile,
    startTab: (event: DragEvent, id: string) => start(event, { id }),
    handlers: {
      onDragOverCapture(event: DragEvent) {
        if (!source.current) { show(outsideFiles(event)?.preview); return; }
        // Keep the internal gesture out of document editors and file inputs.
        event.stopPropagation();
        const drop = explorer(event);
        const next = target(event);
        const attach = attachment(event);
        if (next || drop || attach) {
          event.preventDefault();
          event.dataTransfer.dropEffect = attach || next && "entry" in next.item ? "copy" : "move";
        }
        const explorerPreview = drop?.status === "allowed" ? drop.destination : undefined;
        setExplorerPreview(previous => previous?.folder === explorerPreview?.folder && previous?.blank === explorerPreview?.blank ? previous : explorerPreview);
        show((attach ?? next)?.preview);
      },
      onDragLeaveCapture(event: DragEvent) {
        const next = event.relatedTarget;
        if (!(next instanceof Node && event.currentTarget.contains(next))) {
          setPreview(undefined);
          setExplorerPreview(undefined);
        }
      },
      onDragEndCapture(event: DragEvent) {
        const item = source.current;
        end();
        const at = { x: event.screenX, y: event.screenY };
        if (item && "id" in item && moveOut && droppedOutsideWindow(at, event.dataTransfer.dropEffect, window)) moveOut(item.id, at);
      },
      onDropCapture(event: DragEvent) {
        if (!source.current) {
          const area = outsideFiles(event);
          setPreview(undefined);
          if (area) chat!.add({ dropped: droppedFiles(event.dataTransfer) }, area.tab);
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const drop = explorer(event);
        const next = target(event);
        const attach = attachment(event);
        end();
        if (attach) { chat!.add({ path: attach.path }, attach.tab); return; }
        if (drop) {
          if (event.dataTransfer.getData(FILE_TYPE) === drop.item.entry.path) moveFile(drop.item.entry, drop.item.root, drop.destination.folder, drop.destination.root);
          return;
        }
        if (!next) return;
        const { item, placement } = next;
        if ("entry" in item) {
          if (event.dataTransfer.getData(FILE_TYPE) === item.entry.path) item.open?.(placement);
        } else if (event.dataTransfer.getData(TAB_TYPE) === item.id) move(item.id, placement);
      },
    },
  };
}

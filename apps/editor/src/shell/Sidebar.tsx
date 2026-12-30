import { PanelScroll } from "../components/ui/scrollbar.tsx";
import { ContextMenu } from "@/components/ui/context-menu.tsx";
import { splitDocumentPath } from "./document-path.ts";
import { FolderTree, folderActions } from "./FolderTree.tsx";
import { PanelResize } from "./PanelResize.tsx";
import { usePanelWidthBounds } from "./panel-width.ts";
import type { DeleteItemHandler, DuplicateFileHandler, RenameFileHandler } from "./FileActionDialog.tsx";
import type { CreateExplorerItem, ExplorerNameEdit, ExplorerNameTarget } from "./ExplorerNameInput.tsx";
import { getHostClient, type HostClient } from "../host-client.ts";
import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import { useLayoutEffect, useRef, useState } from "react";
import { Folder, FolderOpen, Plus } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { PanelHeader } from "@/components/ui/panel-header.tsx";
import { readExplorerSort, writeExplorerSort } from "../preferences.ts";
import type { ExplorerSort } from "./explorer-sort.ts";

import type { FolderEntry } from "../../shared/document-protocol.ts";
import type { FolderTreeState } from "./folder-tree.ts";
import type { ViewScreen } from "../views/view-api.ts";
import type { OpenPluginFile } from "../views/view-file-actions.ts";
import type { OpenExplorerFile } from "./FileOpenDialogs.tsx";
import type { StartFileDrag } from "./useEditorTabDrag.ts";
import type { SidebarView } from "./useShellLayout.ts";

type SidebarProps = {
  /** The shown view; the Assistant roster renders itself into its slot, which exists only where the Assistant is available. */
  view?: SidebarView;
  pluginSlot?: React.ReactNode;
  assistantRosterSlot?(node: HTMLDivElement | null): void;
  onCopyPath?(path: string): void;
  onAddToChat?(path: string, returnFocus: HTMLElement): void;
  onRenameFile: RenameFileHandler;
  onDeleteItem: DeleteItemHandler;
  /** Items the Host is still deleting. */
  deletions?: readonly FolderEntry[];
  onDuplicateFile?: DuplicateFileHandler;
  pluginScreens?: readonly ViewScreen[];
  onOpenPluginFile?: OpenPluginFile;
  fileActionsDisabled: boolean;
  isFileDirty(path: string): boolean;
  open: boolean;
  overlay?: boolean;
  onClose?(): void;
  documentPath: string;
  onWidth(value: number | undefined): void;
  /** Names the control the folder dialog returns focus to. */
  onOpenFolder(returnFocus: HTMLElement | null): void;
  onNewDocument?(returnFocus: HTMLElement): void;
  /** Recently opened folders, offered without an opened folder so one click lists one again. */
  recent?: string[];
  onOpenRecent?(folder: string): void;
  onCreate: CreateExplorerItem;
  /** The opened folders, in order, each a tree of the folders listed so far. */
  folders?: FolderTreeState[];
  focusFolder?: string | null;
  onFolderFocused?(): void;
  onToggleFolder?(root: string, path: string): void;
  onExpandForCreation?(root: string, path: string): void;
  onToggleSection?(root: string): void;
  onOpenFile?: OpenExplorerFile;
  onPreviewFile?: OpenExplorerFile;
  seriesClient?(path: string): HostClient;
  onOpenSeries?(path: string, root: string, mode: "menu" | "settings"): void;
  onDragFile?: StartFileDrag;
  fileDrop?: { folder: string; blank: boolean };
  onOpenRight?(path: string): void;
  openRightDisabled?: boolean;
  onCloseFolder?(root: string): void;
  onRefreshFolder?(root: string): void;
  onRevealFolder?(path: string): void;
  onRevealFile?(path: string): void;
};

/** Explorer or Assistant roster panel beside the Activity bar, which owns its open/collapse toggles. File navigation
 * stays mounted when collapsed or showing the roster. Outline remains independent on the right. */
export function Sidebar({
  view = "explorer", assistantRosterSlot, pluginSlot, onCopyPath, onRenameFile, onDeleteItem, deletions, onDuplicateFile, pluginScreens, onOpenPluginFile, fileActionsDisabled, isFileDirty, onWidth, open, overlay, onClose, documentPath, onOpenFolder, onNewDocument, recent = [], onOpenRecent, onCreate,
  folders = [], focusFolder, onFolderFocused, onToggleFolder, onExpandForCreation, onToggleSection, onOpenFile, onPreviewFile, seriesClient, onOpenSeries, onDragFile, fileDrop, onOpenRight, openRightDisabled, onCloseFolder, onRefreshFolder, onRevealFolder, onRevealFile, onAddToChat,
}: SidebarProps) {
  useTranslation();
  const panel = useRef<HTMLElement>(null);
  const bounds = usePanelWidthBounds("sidebar", panel);
  const content = useRef<HTMLDivElement>(null);
  const [sort, setSort] = useState(readExplorerSort);
  const scrollBeforeSort = useRef<{ element: HTMLElement; top: number }[]>([]);
  const chooseSort = (next: ExplorerSort) => {
    if (next === sort) return;
    scrollBeforeSort.current = Array.from(content.current?.querySelectorAll<HTMLElement>(".sidebar-host, .sidebar-tree") ?? [],
      element => ({ element, top: element.scrollTop }));
    setSort(next);
    writeExplorerSort(next);
  };
  useLayoutEffect(() => {
    for (const { element, top } of scrollBeforeSort.current) element.scrollTop = top;
    scrollBeforeSort.current = [];
  }, [sort]);
  const blankTrigger = useRef<HTMLDivElement>(null);
  const [nameEdit, setNameEdit] = useState<ExplorerNameEdit>();
  const editRef = useRef<ExplorerNameEdit | undefined>(undefined);
  const nextEdit = useRef(0);
  const returnNameFocus = useRef<HTMLElement | null>(null);
  function startName(tree: FolderTreeState, target: ExplorerNameTarget, origin: HTMLElement, client = getHostClient()) {
    if (fileActionsDisabled) return;
    if (!tree.sectionExpanded) onToggleSection?.(tree.root);
    if (target.kind !== "rename" && target.parent !== tree.root && !tree.expanded.has(target.parent)) {
      onExpandForCreation?.(tree.root, target.parent);
    }
    returnNameFocus.current = null;
    const edit = { ...target, root: tree.root, origin, client, id: ++nextEdit.current };
    editRef.current = edit;
    setNameEdit(edit);
  }
  function closeName(edit: ExplorerNameEdit, restoreFocus: boolean) {
    if (edit !== editRef.current) return;
    editRef.current = undefined;
    if (restoreFocus) returnNameFocus.current = edit.origin;
    setNameEdit(undefined);
  }
  useLayoutEffect(() => {
    if (nameEdit && (!open || view !== "explorer" || !folders.some(tree => tree.root === nameEdit.root && tree.sectionExpanded))) {
      closeName(nameEdit, false);
    }
    if (!nameEdit && returnNameFocus.current) {
      const active = returnNameFocus.current.ownerDocument.activeElement;
      if (!active?.closest('[role="menu"], [role="dialog"]')) returnNameFocus.current.focus({ preventScroll: true });
      returnNameFocus.current = null;
    }
  }, [folders, nameEdit, open, view]);
  const only = folders.length === 1 ? folders[0] : undefined;
  const blankActions = only ? folderActions({
    onCopyPath,
    onNew: origin => startName(only, { kind: "file", parent: only.root }, origin),
    onNewFolder: origin => startName(only, { kind: "folder", parent: only.root }, origin),
    onOpenFolder, onRevealFolder,
    onRefresh: () => onRefreshFolder?.(only.root), onClose: () => onCloseFolder?.(only.root),
  }, only.root, () => content.current?.querySelector<HTMLButtonElement>('[data-folder-menu]') ?? null)
    : [{ id: "open", label: i18n.t("Open folder…"), icon: <FolderOpen aria-hidden="true" />, run: () => onOpenFolder(content.current) }];
  return (
    <nav ref={panel} inert={!open} data-view={view} className={`sidebar${open ? "" : " sidebar--collapsed"}${overlay ? " sidebar--overlay" : ""}`} aria-label={i18n.t("Application")} data-testid="sidebar"
      onKeyDown={event => {
        if (overlay && open && event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing && event.currentTarget.contains(event.target as Node)) {
          event.preventDefault(); event.stopPropagation(); onClose?.();
        }
      }}>
      {open && bounds ? <PanelResize label={i18n.t("Explorer width")} side="left" {...bounds} onWidth={onWidth} onReset={() => onWidth(undefined)} /> : null}
      {view === "explorer" ? <PanelHeader title={i18n.t("Explorer")} /> : null}
      {/* Keep the tree mounted: collapse and the roster view retain scroll and keyboard position. */}
      <div ref={content} id="sidebar-files" className="sidebar-content" hidden={!open || view !== "explorer"} data-file-drop={fileDrop?.blank || undefined}
        onContextMenu={event => {
          if (!event.currentTarget.contains(event.target as Node) || (event.target as Element).closest(".sidebar-folder-header, .sidebar-tree-item")) return;
          event.preventDefault(); event.stopPropagation();
          // Keep this menu's provider beside the tree: file dialogs must not inherit a closed menu's focus scope.
          blankTrigger.current?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: event.clientX, clientY: event.clientY }));
        }}>
        <PanelScroll viewport={<section className="sidebar-host" data-host-id="local" aria-label={i18n.t("Local")} data-single={only ? "" : undefined} />}>
        {folders.length > 0 ? folders.map(tree => {
          return <FolderTree onCopyPath={onCopyPath}
            key={tree.root}
            onAddToChat={onAddToChat ? (path, focus) => onAddToChat(path, focus) : undefined}
            onRenameFile={onRenameFile} onDeleteItem={onDeleteItem} deletions={deletions} onDuplicateFile={onDuplicateFile} fileActionsDisabled={fileActionsDisabled} isFileDirty={isFileDirty}
            pluginScreens={pluginScreens} onOpenPluginFile={onOpenPluginFile}
            tree={tree}
            sort={sort}
            onSortChange={chooseSort}
            focusFolder={focusFolder}
            onFolderFocused={onFolderFocused}
            documentPath={documentPath}
            onToggleFolder={path => onToggleFolder?.(tree.root, path)}
            onToggleSection={() => onToggleSection?.(tree.root)}
            onOpenFile={onOpenFile} onPreviewFile={onPreviewFile} seriesClient={seriesClient} onOpenSeries={onOpenSeries}
            onDragFile={onDragFile}
            dropFolder={fileDrop?.blank ? undefined : fileDrop?.folder}
            onOpenRight={onOpenRight} openRightDisabled={openRightDisabled}
            nameEdit={nameEdit?.root === tree.root ? nameEdit : undefined}
            onStartName={(target, origin, client?: HostClient) => startName(tree, target, origin, client)}
            onCloseName={closeName}
            onCreate={onCreate}
            onOpenFolder={onOpenFolder}
            onRevealFolder={onRevealFolder}
            onRevealFile={onRevealFile}
            onRefresh={() => onRefreshFolder?.(tree.root)}
            onClose={() => onCloseFolder?.(tree.root)}
          />;
        }) : (
          <section className="sidebar-empty" aria-label={i18n.t("Explorer")} data-testid="sidebar-empty">
            <p className="sidebar-empty-text">{i18n.t("Open a folder to browse its files and create documents.")}</p>
            <Button type="button" size="sm" variant="ghost" className="w-full justify-start"
              aria-label={i18n.t("Open folder…")} title={i18n.t("Open folder…")}
              onClick={event => onOpenFolder(event.currentTarget)}>
              <FolderOpen aria-hidden="true" />{i18n.t("Open folder…")}</Button>
            {onNewDocument ? <Button type="button" size="sm" variant="ghost" className="w-full justify-start"
              onClick={event => onNewDocument(event.currentTarget)}>
              <Plus aria-hidden="true" />{i18n.t("New document…")}</Button> : null}
            {recent.length > 0 && onOpenRecent ? (
              <section className="sidebar-recent" aria-labelledby="sidebar-recent-label">
                <p className="sidebar-recent-label type-item-name" id="sidebar-recent-label">{i18n.t("Recent")}</p>
                <ul>
                  {recent.map(folder => (
                    <li key={folder}>
                      <button type="button" className="sidebar-tree-item sidebar-recent-folder" title={folder} onClick={() => onOpenRecent(folder)}>
                        <Folder className="sidebar-tree-icon" aria-hidden="true" />
                        <span className="sidebar-tree-name">{splitDocumentPath(folder.replace(/[\\/]+$/, "")).name || folder}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </section>
        )}
        </PanelScroll>
      </div>
      <div className="plugin-slot" id="sidebar-plugins" hidden={!open || view !== "plugins"}>{pluginSlot}</div>
      {assistantRosterSlot ? <div className="assistant-roster-slot" id="sidebar-assistant" ref={assistantRosterSlot} hidden={!open || view !== "assistant"} /> : null}
      <ContextMenu actions={blankActions} trigger={<div ref={blankTrigger} className="contents" />} />
    </nav>
  );
}

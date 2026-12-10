import { ContextMenu } from "@/components/ui/context-menu.tsx";
import { splitDocumentPath } from "./document-path.ts";
import { FolderTree, folderActions } from "./FolderTree.tsx";
import { PanelResize } from "./PanelResize.tsx";
import { usePanelWidthBounds } from "./panel-width.ts";
import type { DuplicateFileHandler, FileActionHandler } from "./FileActionDialog.tsx";
import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import { useLayoutEffect, useRef, useState } from "react";
import { Folder, FolderOpen, Plus } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { PanelHeader } from "@/components/ui/panel-header.tsx";
import { readExplorerSort, writeExplorerSort } from "../preferences.ts";
import type { ExplorerSort } from "./explorer-sort.ts";

import type { FolderTreeState } from "./folder-tree.ts";
import type { ViewScreen } from "../views/view-api.ts";
import type { OpenPluginFile } from "../views/view-file-actions.ts";
import type { OpenExplorerFile } from "./FileOpenDialogs.tsx";
import type { StartFileDrag } from "./useEditorTabDrag.ts";
import type { SidebarView } from "./useShellLayout.ts";

type SidebarProps = {
  /** The shown view; the Assistant roster renders itself into its slot, which exists only where the Assistant is available. */
  view?: SidebarView;
  assistantRosterSlot?(node: HTMLDivElement | null): void;
  onCopyPath?(path: string): void;
  onAddToChat?(path: string, returnFocus: HTMLElement): void;
  onFileAction: FileActionHandler;
  onDuplicateFile?: DuplicateFileHandler;
  pluginScreens?: readonly ViewScreen[];
  onOpenPluginFile?: OpenPluginFile;
  fileActionsDisabled: boolean;
  isFileDirty(path: string): boolean;
  open: boolean;
  overlay?: boolean;
  onClose?(): void;
  documentPath: string;
  onWidth(value: number): void;
  /** Names the control the folder dialog returns focus to. */
  onOpenFolder(returnFocus: HTMLElement | null): void;
  onNewDocument?(returnFocus: HTMLElement): void;
  /** Recently opened folders, offered without an opened folder so one click lists one again. */
  recent?: string[];
  onOpenRecent?(folder: string): void;
  /** Opens New in an opened folder; it shows and lets the user choose the destination folder. Names the button. */
  onNew?(root: string, button: HTMLElement, exact?: boolean): void;
  /** Opens New folder, which likewise shows and chooses where the folder is created. */
  onNewFolder?(root: string, button: HTMLElement, exact?: boolean): void;
  /** The opened folders, in order, each a tree of the folders listed so far. */
  folders?: FolderTreeState[];
  focusFolder?: string | null;
  onFolderFocused?(): void;
  onToggleFolder?(root: string, path: string): void;
  onToggleSection?(root: string): void;
  onOpenFile?: OpenExplorerFile;
  onPreviewFile?: OpenExplorerFile;
  onDragFile?: StartFileDrag;
  fileDrop?: { folder: string; blank: boolean };
  onOpenRight?(path: string): void;
  openRightDisabled?: boolean;
  onCloseFolder?(root: string): void;
  onRefreshFolder?(root: string): void;
  onRevealFolder?(path: string): void;
};

/** Explorer or Assistant roster panel beside the Activity bar, which owns its open/collapse toggles. File navigation
 * stays mounted when collapsed or showing the roster. Outline remains independent on the right. */
export function Sidebar({
  view = "explorer", assistantRosterSlot, onCopyPath, onFileAction, onDuplicateFile, pluginScreens, onOpenPluginFile, fileActionsDisabled, isFileDirty, onWidth, open, overlay, onClose, documentPath, onOpenFolder, onNewDocument, recent = [], onOpenRecent, onNew, onNewFolder,
  folders = [], focusFolder, onFolderFocused, onToggleFolder, onToggleSection, onOpenFile, onPreviewFile, onDragFile, fileDrop, onOpenRight, openRightDisabled, onCloseFolder, onRefreshFolder, onRevealFolder, onAddToChat,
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
  const only = folders.length === 1 ? folders[0] : undefined;
  const blankActions = only ? folderActions({
    onCopyPath,
    onNew: button => onNew?.(only.root, button),
    onNewFolder: button => onNewFolder?.(only.root, button),
    onOpenFolder, onRevealFolder,
    onRefresh: () => onRefreshFolder?.(only.root), onClose: () => onCloseFolder?.(only.root),
  }, only.root, () => content.current?.querySelector<HTMLButtonElement>('[data-folder-menu]') ?? null)
    : [{ id: "open", label: i18n.t("Open folder…"), icon: <FolderOpen aria-hidden="true" />, run: () => onOpenFolder(content.current) }];
  return (
    <nav ref={panel} className={`sidebar${open ? "" : " sidebar--collapsed"}${overlay && open ? " sidebar--overlay" : ""}`} aria-label={i18n.t("Application")} data-testid="sidebar"
      onKeyDown={event => {
        if (overlay && open && event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing && event.currentTarget.contains(event.target as Node)) {
          event.preventDefault(); event.stopPropagation(); onClose?.();
        }
      }}>
      {open && bounds ? <PanelResize label={i18n.t("Explorer width")} side="left" {...bounds} onWidth={onWidth} /> : null}
      {view === "explorer" ? <PanelHeader title={i18n.t("Explorer")} /> : null}
      {/* Keep the tree mounted: collapse and the roster view retain scroll and keyboard position. */}
      <div ref={content} id="sidebar-files" className="sidebar-content" hidden={!open || view !== "explorer"} data-file-drop={fileDrop?.blank || undefined}
        onContextMenu={event => {
          if (!event.currentTarget.contains(event.target as Node) || (event.target as Element).closest(".sidebar-folder-header, .sidebar-tree-item")) return;
          event.preventDefault(); event.stopPropagation();
          // Keep this menu's provider beside the tree: file dialogs must not inherit a closed menu's focus scope.
          blankTrigger.current?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: event.clientX, clientY: event.clientY }));
        }}>
        <section className="sidebar-host" data-host-id="local" aria-label={i18n.t("Local")}>
        {folders.length > 0 ? folders.map(tree => {
          return <FolderTree onCopyPath={onCopyPath}
            key={tree.root}
            onAddToChat={onAddToChat ? (path, focus) => onAddToChat(path, focus) : undefined}
            onFileAction={onFileAction} onDuplicateFile={onDuplicateFile} fileActionsDisabled={fileActionsDisabled} isFileDirty={isFileDirty}
            pluginScreens={pluginScreens} onOpenPluginFile={onOpenPluginFile}
            tree={tree}
            sort={sort}
            onSortChange={chooseSort}
            focusFolder={focusFolder}
            onFolderFocused={onFolderFocused}
            documentPath={documentPath}
            onToggleFolder={path => onToggleFolder?.(tree.root, path)}
            onToggleSection={() => onToggleSection?.(tree.root)}
            onOpenFile={onOpenFile} onPreviewFile={onPreviewFile}
            onDragFile={onDragFile}
            dropFolder={fileDrop?.blank ? undefined : fileDrop?.folder}
            onOpenRight={onOpenRight} openRightDisabled={openRightDisabled}
            onNew={(button, path) => onNew?.(path ?? tree.root, button, !!path)}
            onNewFolder={(button, path) => onNewFolder?.(path ?? tree.root, button, !!path)}
            onOpenFolder={onOpenFolder}
            onRevealFolder={onRevealFolder}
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
                <p className="sidebar-recent-label" id="sidebar-recent-label">{i18n.t("Recent")}</p>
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
        </section>
      </div>
      {assistantRosterSlot ? <div className="assistant-roster-slot" id="sidebar-assistant" ref={assistantRosterSlot} hidden={!open || view !== "assistant"} /> : null}
      <ContextMenu actions={blankActions} trigger={<div ref={blankTrigger} className="contents" />} />
    </nav>
  );
}

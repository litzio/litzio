import { PanelScroll } from "../components/ui/scrollbar.tsx";
import { requestFolder, withMetadata } from "./folder-requests.ts";
import type { FolderEntry, FolderResponse } from "../../shared/document-protocol.ts";
import { isHtmlPreviewFile } from "../../shared/html-preview.ts";
import { readers } from "../timeseries/api.ts";
import { getHostClient, type HostClient } from "../host-client.ts";
import { ContextMenu, type ContextMenuAction } from "@/components/ui/context-menu.tsx";

import { FileActionDialog, type DeleteItemHandler, type DuplicateFileHandler, type RenameFileHandler } from "./FileActionDialog.tsx";
import { defaultFilePluginActions, opensFileTab, type OpenExplorerFile } from "./FileOpenDialogs.tsx";
import { useTranslation } from "react-i18next";
import { Menu } from "@base-ui/react/menu";
import { i18n } from "../i18n.ts";
import { Fragment, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { fileActionsPending, ScreenCatalogContext } from "../views/view-screens.ts";
import { Check, Copy, CopyPlus, Link, Pencil, Trash2, ChevronRight, Ellipsis, FileChartColumn, FileText, Folder, FolderOpen, Image as ImageIcon, LoaderCircle, NotebookText, FolderPlus, Info, PanelRightOpen, Plus, RotateCw, X } from "lucide-react";
import { viewFileActionIcon } from "../views/view-screen-icon.ts";
import { viewFileActions, type OpenPluginFile } from "../views/view-file-actions.ts";
import type { ViewScreen } from "../views/view-api.ts";
import { fileDeletion } from "../host-capabilities.ts";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip.tsx";
import { Button } from "@/components/ui/button.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, MENU_ITEM_CLASS } from "@/components/ui/dropdown-menu.tsx";
import { splitDocumentPath } from "./document-path.ts";
import { fileIconKind, fileIcons, pluginFileIcon } from "./file-icon.ts";
import { containsFolder, onListingRechecked, sameListing, treeKey, visibleTreeItems, type FolderTreeState, type TreeItem } from "./folder-tree.ts";
import { EXPLORER_SORTS, type ExplorerSort } from "./explorer-sort.ts";
import type { TabPlacement } from "../document-tabs.ts";
import type { StartFileDrag } from "./useEditorTabDrag.ts";
import { ExplorerNameInput, type CreateExplorerItem, type ExplorerNameEdit, type ExplorerNameTarget } from "./ExplorerNameInput.tsx";

type FolderTreeProps = {
  onCopyPath?(path: string): void;
  onAddToChat?(path: string, returnFocus: HTMLElement): void;
  onRenameFile: RenameFileHandler;
  onDeleteItem: DeleteItemHandler;
  deletions?: readonly FolderEntry[];
  onDuplicateFile?: DuplicateFileHandler;
  pluginScreens?: readonly ViewScreen[];
  onOpenPluginFile?: OpenPluginFile;
  fileActionsDisabled: boolean;
  isFileDirty(path: string): boolean;
  tree: FolderTreeState;
  sort: ExplorerSort;
  onSortChange(sort: ExplorerSort): void;
  focusFolder?: string | null;
  onFolderFocused?(): void;
  documentPath: string;
  onToggleFolder(path: string): void;
  onToggleSection(): void;
  onOpenFile?: OpenExplorerFile;
  onPreviewFile?: OpenExplorerFile;
  seriesClient?(path: string): HostClient;
  onOpenSeries?(path: string, root: string, mode: "menu" | "settings"): void;
  onDragFile?: StartFileDrag;
  dropFolder?: string;
  onOpenRight?(path: string): void;
  openRightDisabled?: boolean;
  nameEdit?: ExplorerNameEdit;
  onStartName(target: ExplorerNameTarget, origin: HTMLElement, client?: HostClient): void;
  onCloseName(edit: ExplorerNameEdit, restoreFocus: boolean): void;
  onCreate: CreateExplorerItem;
  onOpenFolder(returnFocus: HTMLElement | null): void;
  onRevealFolder?(path: string): void;
  onRevealFile?(path: string): void;
  onRefresh(): void;
  onClose(): void;
};

const sortLabels = { name: "Name", type: "Type", modifiedAt: "Date modified" } as const;

/** Shared folder actions; child rows select only operations supported for their path. */
export function folderActions(props: Pick<FolderTreeProps, "onCopyPath" | "onOpenFolder" | "onRevealFolder" | "onRefresh" | "onClose"> & {
  onNew?: (origin: HTMLElement) => void; onNewFolder?: (origin: HTMLElement) => void;
},
  root: string, button: () => HTMLElement | null): ContextMenuAction[] {
  return [
    { id: "new", group: "create", visible: !!props.onNew, label: i18n.t("New document…"), icon: <Plus aria-hidden="true" />, run: () => { const target = button(); if (target) props.onNew?.(target); } },
    { id: "new-folder", group: "create", visible: !!props.onNewFolder, label: i18n.t("New folder…"), icon: <FolderPlus aria-hidden="true" />, run: () => { const target = button(); if (target) props.onNewFolder?.(target); } },
    { id: "open", group: "open", label: i18n.t("Open folder…"), icon: <FolderOpen aria-hidden="true" />, run: () => props.onOpenFolder(button()) },
    { id: "reveal", group: "open", label: i18n.t("Open in File Explorer"), icon: <FolderOpen aria-hidden="true" />, visible: !!props.onRevealFolder, run: () => props.onRevealFolder?.(root) },
    ...pathActions(root, root, props.onCopyPath),
    { id: "refresh", group: "refresh", label: i18n.t("Refresh"), icon: <RotateCw aria-hidden="true" />, run: props.onRefresh },
    { id: "close", group: "remove", label: i18n.t("Close folder"), icon: <X aria-hidden="true" />, run: props.onClose },
  ];
}

/** Paths belong to the target Host, not the browser machine. */
function pathActions(path: string, root: string, copy?: (path: string) => void): ContextMenuAction[] {
  if (!copy) return [];
  const relative = path.slice(root.replace(/[\\/]+$/, "").length).replace(/^[\\/]+/, "").replaceAll("\\", "/") || ".";
  return [
    { id: "copy-path", group: "path", label: i18n.t("Copy path"), icon: <Copy aria-hidden="true" />, run: () => copy(path) },
    { id: "copy-relative-path", group: "path", label: i18n.t("Copy relative path"), icon: <Link aria-hidden="true" />, run: () => copy(relative) },
  ];
}

const NO_DELETIONS: readonly FolderEntry[] = [];

/** One opened folder as a tree: folders expand in place, documents open. */
export function FolderTree({ onCopyPath, onAddToChat, onRenameFile, onDeleteItem, deletions = NO_DELETIONS, onDuplicateFile, pluginScreens = [], onOpenPluginFile, fileActionsDisabled, isFileDirty, tree, sort, onSortChange, focusFolder, onFolderFocused, documentPath, onToggleFolder, onToggleSection, onOpenFile, onPreviewFile, seriesClient, onOpenSeries, onDragFile, dropFolder, onOpenRight, openRightDisabled, nameEdit, onStartName, onCloseName, onCreate, onOpenFolder, onRevealFolder, onRevealFile, onRefresh, onClose }: FolderTreeProps) {
  useTranslation();
  const pendingActions = fileActionsPending(useContext(ScreenCatalogContext));
  const treeId = useId();
  const section = useRef<HTMLElement>(null);
  const moreActions = useRef<HTMLButtonElement>(null);
  const create = (kind: "file" | "folder", origin: HTMLElement, parent = tree.root) => onStartName({ kind, parent }, origin);
  const actions = folderActions({ onCopyPath,
    onNew: origin => create("file", origin), onNewFolder: origin => create("folder", origin),
    onOpenFolder, onRevealFolder, onRefresh, onClose }, tree.root, () => moreActions.current);
  const menuRequest = useRef(0);
  const [readerFile, setReaderFile] = useState<string>();
  const [fileAction, setFileAction] = useState<{ item: TreeItem; client: HostClient }>();
  const actionReturn = useRef<HTMLElement | null>(null);
  const pendingFocus = useRef<string | null>(null);
  // Host paths are resolved, so only a filesystem root ends in a separator; it shows as itself.
  const name = (path: string) => splitDocumentPath(path).name || path;
  const folderName = name(tree.root);
  const RootIcon = tree.sectionExpanded ? FolderOpen : Folder;
  const toggleName = i18n.t(tree.sectionExpanded ? "Collapse folder {{name}}" : "Expand folder {{name}}", { name: folderName });
  const locale = i18n.language;
  // Only date sorting needs stats. Tie each answer to the exact listing it describes.
  const [dated, setDated] = useState(() => new Map<string, { source: FolderResponse; listing: FolderResponse }>());
  // A change in another folder can interrupt a date check even when this listing is reused.
  const checkingDates = useRef(new WeakSet<FolderResponse>());
  useEffect(() => {
    if (sort !== "modifiedAt") {
      if (dated.size) setDated(new Map());
      return;
    }
    const controller = new AbortController();
    const client = getHostClient();
    const nodes = [...tree.nodes.values()];
    const next = new Map<string, { source: FolderResponse; listing: FolderResponse }>();
    for (const node of nodes) {
      const cached = dated.get(node.path);
      if (cached && cached.source.rootId === node.rootId && node.entries.length) next.set(node.path, cached);
    }
    if (next.size !== dated.size) setDated(new Map(next));
    const unsubscribe = nodes.filter(node => node.entries.length).map(node => {
      let request = 0;
      const check = () => {
        const id = ++request;
        checkingDates.current.add(node);
        void requestFolder(node.root, node.path, true, client, controller.signal, true).then(reply => {
          if (controller.signal.aborted || id !== request || client !== getHostClient() || reply.rootId !== node.rootId) return;
          checkingDates.current.delete(node);
          const listing = { ...node, entries: withMetadata(node.entries, reply.entries) };
          const cached = next.get(node.path);
          if (cached?.source === node && sameListing(cached.listing, listing)) return;
          next.set(node.path, { source: node, listing });
          setDated(new Map(next));
        }, () => {
          if (controller.signal.aborted || id !== request) return;
          checkingDates.current.delete(node);
          if (next.delete(node.path)) setDated(new Map(next));
        });
      };
      if (next.get(node.path)?.source !== node || checkingDates.current.has(node)) check();
      return onListingRechecked(node, check);
    });
    return () => {
      controller.abort();
      for (const stop of unsubscribe) stop();
    };
  }, [tree.nodes, sort]);
  const items = useMemo(() => {
    if (sort !== "modifiedAt") return visibleTreeItems(tree, sort, locale);
    const nodes = new Map(tree.nodes);
    for (const [path, node] of nodes) {
      const cached = dated.get(path);
      if (!cached || cached.source.rootId !== node.rootId) continue;
      // While refreshing, keep dates only for matching rows in the new listing.
      nodes.set(path, cached.source === node ? cached.listing : { ...node, entries: withMetadata(node.entries, cached.listing.entries) });
    }
    return visibleTreeItems({ ...tree, nodes }, sort, locale);
  }, [tree, sort, locale, dated]);
  const rows = useRef(new Map<string, HTMLLIElement>());
  // A deletion can finish long after its confirmation closed.
  const latest = useRef({ items, deletions });
  latest.current = { items, deletions };
  /** Where keyboard focus goes from an item being deleted: the next row that stays, else the previous one, else the folder. */
  function focusTargetAfter(path: string): HTMLElement | null {
    const { items, deletions } = latest.current;
    const index = items.findIndex(item => item.entry.path === path);
    const stays = ({ entry }: TreeItem) => ![path, ...deletions.map(item => item.path)].some(gone => containsFolder(gone, entry.path));
    const target = items.slice(index + 1).find(stays) ?? items.slice(0, Math.max(index, 0)).findLast(stays);
    return target ? rows.current.get(target.entry.path) ?? null : sectionToggle.current;
  }
  const sectionToggle = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const target = focusFolder === tree.root ? sectionToggle.current
      : focusFolder && tree.sectionExpanded ? rows.current.get(focusFolder) : undefined;
    if (target) {
      // Point out the requested folder even after a mouse click; blur removes the ring.
      target.focus({ preventScroll: true, focusVisible: focusFolder !== tree.root || undefined });
      target.scrollIntoView({ block: "nearest" });
      onFolderFocused?.();
    }
  }, [focusFolder, tree, onFolderFocused]);
  // A copy starts its name edit only once it is listed and the request guard is gone.
  const renameCopy = useRef<{ path: string; client: HostClient } | undefined>(undefined);
  useLayoutEffect(() => {
    if (pendingFocus.current && !fileAction && !nameEdit) {
      const target = rows.current.get(pendingFocus.current);
      const copy = renameCopy.current?.path === pendingFocus.current ? renameCopy.current : undefined;
      // The duplicate request keeps the Explorer inert until its guard is removed.
      if (target && !fileActionsDisabled) {
        actionReturn.current = target; target.focus(); pendingFocus.current = null;
        renameCopy.current = undefined;
        const item = copy && items.find(item => item.entry.path === copy.path);
        if (item) onStartName({ kind: "rename", entry: item.entry }, target, copy.client);
      }
    }
  }, [items, fileAction, fileActionsDisabled, nameEdit, onStartName]);
  const [focused, setFocused] = useState<string>();
  // One tab stop: the item last focused, else the open document, else the first item.
  const tabStop = [focused, documentPath].find(path => items.some(item => item.entry.path === path)) ?? items[0]?.entry.path;
  const editInput = (edit: ExplorerNameEdit) => <ExplorerNameInput key={edit.id} edit={edit}
    disabled={fileActionsDisabled}
    submit={name => edit.kind === "rename"
      ? onRenameFile(tree.root, edit.entry, name, edit.client)
      : onCreate(edit.kind, tree.root, edit.parent, name, edit.client)}
    finish={path => { pendingFocus.current = path || null; onCloseName(edit, false); }}
    cancel={() => onCloseName(edit, true)} />;
  const creationRow = (parent: string, depth: number) => {
    if (!nameEdit || nameEdit.kind === "rename" || nameEdit.parent !== parent) return null;
    const Icon = nameEdit.kind === "file" ? NotebookText : Folder;
    return <li className="sidebar-tree-item sidebar-tree-item--input" role="treeitem"
      aria-level={depth} style={{ "--tree-depth": depth } as CSSProperties}>
      <span className="sidebar-tree-guides" aria-hidden="true" />
      <Icon className="sidebar-tree-icon" aria-hidden="true"
        style={nameEdit.kind === "file" ? { "--tree-file-color": "var(--id-color-explorer-file-document)" } as CSSProperties : undefined} />
      {editInput(nameEdit)}
    </li>;
  };

  /** Focus the copy at its sorted position and open Rename. */
  async function duplicate(item: TreeItem) {
    const client = getHostClient();
    const path = await onDuplicateFile?.(tree.root, item.entry, client);
    if (!path) return;
    renameCopy.current = { path, client };
    pendingFocus.current = path;
  }

  function activate(item: TreeItem, placement?: TabPlacement) {
    const { entry } = item;
    if (deletions.some(gone => containsFolder(gone.path, entry.path))) return;
    if (entry.kind === "folder") { onToggleFolder(entry.path); return; }
    onOpenFile?.(entry, tree.root, rows.current.get(entry.path) ?? null, placement);
  }
  // A drop can follow a render with updated Host or file-action availability.
  const activateRef = useRef(activate);
  activateRef.current = activate;
  const keyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
    const index = items.findIndex(item => item.entry.path === focused);
    const result = treeKey(items, index, event.key, tree.expanded);
    if (!result) return;
    event.preventDefault();
    if ("focus" in result) rows.current.get(result.focus)?.focus();
    else if ("expand" in result || "collapse" in result) activate(items[index]!);
    else activate(result.activate);
  };

  const mode = fileDeletion();
  const unavailable = mode === "unavailable" ? i18n.t("The Host trash is unavailable.") : undefined;
  return (
    <section ref={section} className="sidebar-folder" aria-label={folderName} data-testid="folder" data-root={tree.root}>
      <ContextMenu actions={actions} trigger={<div className="sidebar-folder-header" data-destination-folder={tree.root} data-file-drop={dropFolder === tree.root || undefined}>
        <p className="sidebar-folder-name" title={tree.root}>
          <span className="sidebar-tree-chevron">
            <Button ref={sectionToggle} type="button" variant="ghost" size="icon-xs" className="sidebar-folder-toggle"
              aria-label={toggleName} title={toggleName} aria-expanded={tree.sectionExpanded} aria-controls={treeId}
              onClick={onToggleSection}><ChevronRight aria-hidden="true" /></Button>
          </span>
          <RootIcon className="sidebar-tree-icon" aria-hidden="true" />
          <span className="sidebar-tree-name" onClick={event => {
            // A double-click must not immediately undo its first toggle.
            if (event.detail <= 1) onToggleSection();
          }}>{folderName}</span>
        </p>
        <div className="sidebar-folder-actions">
          <Button variant="ghost" size="icon-xs" aria-label={i18n.t("New document…")} title={i18n.t("New document…")} onClick={event => create("file", event.currentTarget)}>
            <Plus />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger data-folder-menu="" ref={moreActions} render={<Button variant="ghost" size="icon-xs" aria-label={i18n.t("More actions")} />}>
              <Ellipsis />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {actions.filter(action => action.id !== "new" && action.visible !== false).map(action =>
                <DropdownMenuItem key={action.id} onClick={action.run}>{action.icon}{action.label}</DropdownMenuItem>)}
              <DropdownMenuSeparator />
              <Menu.RadioGroup value={sort} onValueChange={onSortChange} aria-label={i18n.t("Sort by")}>
                <div className="type-group-title px-[var(--space-3)] py-[var(--space-1)]">{i18n.t("Sort by")}</div>
                {EXPLORER_SORTS.map(value =>
                  <Menu.RadioItem key={value} value={value} className={MENU_ITEM_CLASS} closeOnClick>
                    <Check aria-hidden="true" style={{ visibility: sort === value ? "visible" : "hidden" }} />
                    {i18n.t(sortLabels[value])}
                  </Menu.RadioItem>)}
              </Menu.RadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>} />
      <PanelScroll viewport={<ul id={treeId} className="sidebar-tree" role="tree" aria-label={folderName} hidden={!tree.sectionExpanded} onKeyDown={keyDown} />}>
        {creationRow(tree.root, 1)}
        {items.map(item => {
          const { entry } = item;
          const folder = entry.kind === "folder";
          const editing = nameEdit?.kind === "rename" && nameEdit.entry.path === entry.path ? nameEdit : undefined;
          const chooseDelete = () => {
            actionReturn.current = rows.current.get(entry.path) ?? null;
            setFileAction({ item, client: getHostClient() });
          };
          const deletion = deletions.find(item => containsFolder(item.path, entry.path));
          const holdsDeletion = deletions.some(item => containsFolder(entry.path, item.path));
          const trashUnavailable = mode !== "trash";
          const deleteFolder: ContextMenuAction = { id: "delete-folder", group: "remove", label: i18n.t("Delete folder…"), icon: <Trash2 aria-hidden="true" />, danger: true,
            disabled: fileActionsDisabled || trashUnavailable || holdsDeletion,
            disabledReasonSide: unavailable ? "right" : undefined, disabledReason: unavailable ?? (trashUnavailable ? i18n.t("Folder deletion requires OS Trash. This Host does not provide it.")
              : holdsDeletion ? i18n.t("Wait for the current file operation to finish.") : undefined), run: chooseDelete };
          const folderMenu = folderActions({
            onNew: origin => create("file", origin, entry.path),
            onNewFolder: origin => create("folder", origin, entry.path),
            onOpenFolder, onRevealFolder, onRefresh, onClose,
          }, entry.path, () => rows.current.get(entry.path) ?? null)
            .filter(action => action.id === "new" || action.id === "new-folder" || action.id === "reveal")
            .concat(pathActions(entry.path, tree.root, onCopyPath), deleteFolder);
          const expanded = folder && tree.expanded.has(entry.path);
          // Only known text entries are distinguished before Open.
          const pluginActions = folder ? [] : viewFileActions(pluginScreens, entry.path);
          const html = entry.kind === "file" && isHtmlPreviewFile(entry.path);
          const usesPlugin = !folder && defaultFilePluginActions(pluginScreens, entry).length > 0;
          const draggable = Boolean(onDragFile && !fileActionsDisabled && !folder && !editing && !deletion);
          const opensInDocument = opensFileTab(entry) || usesPlugin && onOpenPluginFile;
          const description = deletion ? i18n.t("Deleting…") : html ? i18n.t("Read-only HTML preview") : entry.kind === "image" && !usesPlugin ? i18n.t("Read-only image preview") : entry.kind === "file" && !usesPlugin && !pendingActions ? i18n.t("This file cannot be edited in {{product}}.") : undefined;
          const iconKind = folder ? undefined : fileIconKind(entry);
          const Icon = deletion?.path === entry.path ? LoaderCircle : iconKind ? pluginFileIcon(entry, pluginScreens) ?? fileIcons[iconKind] : expanded ? FolderOpen : Folder;
          const row = (
            <li
              key={entry.path}
              ref={row => { if (row) rows.current.set(entry.path, row); else rows.current.delete(entry.path); }}
              role="treeitem"
              className={`sidebar-tree-item${folder ? " sidebar-tree-item--actions" : ""}${editing ? " sidebar-tree-item--input" : ""}`}
              data-path={entry.path}
              data-destination-folder={folder && !deletion ? entry.path : undefined}
              aria-busy={deletion ? true : undefined}
              aria-disabled={deletion ? true : undefined}
              data-file-drop={folder && dropFolder === entry.path || undefined}
              style={{ "--tree-depth": item.depth + 1 } as CSSProperties}
              tabIndex={!editing && entry.path === tabStop ? 0 : -1}
              title={description ? `${entry.path}\n${description}` : entry.path}
              aria-description={description}
              aria-label={folder ? entry.name : undefined}
              aria-level={item.depth + 1}
              aria-posinset={item.position}
              aria-setsize={item.size}
              aria-expanded={folder ? expanded : undefined}
              aria-current={!folder && entry.path === documentPath ? "page" : undefined}
              draggable={draggable}
              onDragStart={draggable ? event => onDragFile?.(event, entry, tree.root, opensInDocument ? placement => activateRef.current(item, placement) : undefined) : undefined}
              onFocus={() => setFocused(entry.path)}
              onClick={event => { if (!editing && (folder || event.detail <= 1)) activate(item); }}
            >
              <span className="sidebar-tree-guides" aria-hidden="true" />
              {folder && <span className="sidebar-tree-chevron" aria-hidden="true"><ChevronRight /></span>}
              <Icon className={`sidebar-tree-icon${deletion?.path === entry.path ? " motion-safe:animate-spin" : ""}`} aria-hidden="true"
                style={iconKind ? { "--tree-file-color": `var(--id-color-explorer-file-${iconKind})` } as CSSProperties : undefined} />
              {editing ? editInput(editing) : <span className="sidebar-tree-name">{entry.name}</span>}
              {folder ? <DropdownMenu>
                <DropdownMenuTrigger tabIndex={-1} disabled={!!deletion} render={<Button variant="ghost" size="icon-xs" aria-label={i18n.t("More actions for {{name}}", { name: entry.name })} />}
                  onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}><Ellipsis /></DropdownMenuTrigger>
                <DropdownMenuContent align="end" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
                  {folderMenu.filter(action => action.visible !== false).map(action => {
                    const menuItem = <DropdownMenuItem key={action.id} aria-disabled={action.disabled || undefined}
                      disabled={action.disabled && !action.disabledReason} closeOnClick={!action.disabled}
                      className={`${action.danger ? "text-destructive" : ""} ${action.disabledReason ? "opacity-50" : ""}`}
                      onClick={() => { if (!action.disabled) action.run?.(); }}>{action.icon}{action.label}</DropdownMenuItem>;
                    return action.disabledReason ? <Tooltip key={action.id}><TooltipTrigger render={menuItem} /><TooltipContent side={action.disabledReasonSide}>{action.disabledReason}</TooltipContent></Tooltip> : menuItem;
                  })}
                </DropdownMenuContent>
              </DropdownMenu> : null}
            </li>
          );
          if (folder) return [
            <ContextMenu key={entry.path} trigger={row} actions={folderMenu} disabled={fileActionsDisabled || !!deletion} />,
            <Fragment key={`create-${entry.path}`}>{expanded ? creationRow(entry.path, item.depth + 2) : null}</Fragment>,
          ];
          const actions: ContextMenuAction[] = [
            ...(entry.kind === "document" && onOpenRight ? [{ id: "open-right", group: "open", label: i18n.t("Open to the right"), icon: <PanelRightOpen aria-hidden="true" />, disabled: openRightDisabled, run: () => onOpenRight(entry.path) }] : []),
            { id: "reveal", group: "open", label: i18n.t("Open in File Explorer"), icon: <FolderOpen aria-hidden="true" />, visible: !!onRevealFile, run: () => onRevealFile?.(entry.path) },
            ...(onAddToChat ? [{ id: "add-to-chat", group: "info", label: i18n.t("Add to chat"), icon: <FileText aria-hidden="true" />, run: () => onAddToChat(entry.path, rows.current.get(entry.path)!) }] : []),
            ...(usesPlugin && onPreviewFile ? [{ id: "file-info", group: "info", label: i18n.t(entry.kind === "image" ? "Read-only image preview" : "File information"), icon: entry.kind === "image" ? <ImageIcon aria-hidden="true" /> : <Info aria-hidden="true" />, run: () => onPreviewFile(entry, tree.root, rows.current.get(entry.path) ?? null) }] : []),
            ...(!folder && (/\.csv$/i.test(entry.path) || readerFile === entry.path) && onOpenSeries ? [{ id: "series", group: "plugin", label: i18n.t("Time series viewer"),
              icon: <FileChartColumn aria-hidden="true" />, run: () => onOpenSeries(entry.path, tree.root, "menu") }] : []),
            ...(!folder && /\.csv$/i.test(entry.path) && onOpenSeries ? [{ id: "reading", group: "plugin", label: i18n.t("Reading settings"),
              icon: <FileChartColumn aria-hidden="true" />, run: () => onOpenSeries(entry.path, tree.root, "settings") }] : []),
            ...pluginActions.map(pluginAction => {
              const ActionIcon = viewFileActionIcon(pluginAction.action.icon);
              return { id: pluginAction.key, group: "plugin", label: pluginAction.label, icon: <ActionIcon aria-hidden="true" />,
                run: () => { onOpenPluginFile?.(pluginAction, entry.path); } };
            }),
            ...pathActions(entry.path, tree.root, onCopyPath),
            ...(onDuplicateFile ? [{ id: "duplicate", group: "edit", label: i18n.t("Duplicate"), icon: <CopyPlus aria-hidden="true" />,
              hint: i18n.t("Creates a copy from the saved content."), run: () => void duplicate(item) }] : []),
            { id: "rename", group: "edit", label: i18n.t("Rename…"), icon: <Pencil aria-hidden="true" />, run: () => {
              const origin = rows.current.get(entry.path);
              if (origin) onStartName({ kind: "rename", entry }, origin);
            } },
            { id: "delete", group: "edit", label: i18n.t("Delete file…"), icon: <Trash2 aria-hidden="true" />, danger: true,
              disabled: mode === "unavailable", disabledReason: unavailable, disabledReasonSide: "right", run: chooseDelete },
          ];
          return <ContextMenu key={entry.path} trigger={row} actions={actions} onShow={() => {
            const request = ++menuRequest.current;
            setReaderFile(undefined);
            const client = seriesClient?.(entry.path);
            if (client && client === getHostClient() && !folder && !/\.csv$/i.test(entry.path)) void readers({ path: entry.path, client })
              .then(matches => { if (request === menuRequest.current && matches.length) setReaderFile(entry.path); }).catch(() => {});
          }} disabled={fileActionsDisabled || !!deletion} />;
        })}
      </PanelScroll>
      {fileAction ? <FileActionDialog entry={fileAction.item.entry}
        root={tree.root} client={fileAction.client}
        mode={mode} dirty={isFileDirty(fileAction.item.entry.path)}
        returnFocus={actionReturn} onClose={() => setFileAction(undefined)} onExecute={async (identity) => {
          const { entry } = fileAction.item;
          await onDeleteItem(tree.root, entry, identity, fileAction.client, () => {
            const row = section.current?.querySelector<HTMLElement>(".sidebar-tree-item:focus-within");
            if (row?.dataset.path && containsFolder(entry.path, row.dataset.path)) focusTargetAfter(entry.path)?.focus({ preventScroll: true });
          });
          actionReturn.current = focusTargetAfter(entry.path);
        }} /> : null}
      {tree.nodes.get(tree.root)?.entries.length === 0 && !nameEdit ? <p className="sidebar-folder-empty" hidden={!tree.sectionExpanded}>{i18n.t("No files or folders")}</p> : null}
    </section>
  );
}

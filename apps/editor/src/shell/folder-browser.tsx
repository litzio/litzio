import { PanelScroll } from "../components/ui/scrollbar.tsx";
import { browseHostFolder, folderPlaces, notifyFolderCreated, requestCreateFolder, withMetadata, type PickerListing } from "./folder-requests.ts";
import { sameHostAddress, type HostClient } from "../host-client.ts";
import { useMessageState } from "../ui-message.ts";
import { i18n } from "../i18n.ts";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowLeft, ArrowRight, ArrowUp, ChevronRight, File, FileText, Folder, FolderPlus, HardDrive, House, Image as ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import type { FolderBrowseResponse, FolderEntry, FolderPlace } from "../../shared/document-protocol.ts";
import { childPath, splitDocumentPath, unquotePath } from "./document-path.ts";
import { FileImagePreview } from "./FilePreviewDialog.tsx";
import { pluginFileIcon } from "./file-icon.ts";
import { useHostScreens } from "../views/view-screens.ts";
import { isScreenPath } from "../views/screen-path.ts";
import { usePickerFolders } from "./picker-folders.ts";
import { FieldError } from "../ui/primitives.tsx";

export type FolderBrowserChoice = "folder" | "image" | "pdf" | "document" | "file";

export type FolderBrowserOptions = {
  open: boolean;
  /** The one Host this window lists, starts from and creates folders on. */
  client: HostClient;
  /** File modes list only the chosen kind beside folders; folder mode lists folders. */
  choose?: FolderBrowserChoice;
  /** Folder mode also lists the other entries, quieter than folders and never a target. */
  showFiles?: boolean;
  /** Where browsing starts. */
  initialPath: string;
  initialFile?: string;
  /** Navigation stays within the caller's folders: no path editing and no New folder. */
  browseOnly?: boolean;
  /** The caller narrows browsing to these folders on purpose, and `places` lists them. */
  limitedTo?: string[];
  /** Narrows what the Host listing shows. Absent, `choose` decides. */
  browse?(path: string, client: HostClient): Promise<PickerListing>;
  /** Narrows the starting places. */
  places?(client: HostClient): Promise<FolderPlace[]>;
  /** The owner's pending work, which holds the location and selection. */
  pending?: boolean;
  /** The user moved to another folder or selected another row (undefined: none). */
  onSelect?(entry: FolderEntry | undefined): void;
  /** Double-click or list Enter on an eligible file. */
  onEnterFile?(entry: FolderEntry): void;
  /** Called when an opening starts over: on open or a new starting point. */
  onReset?(): void;
};

type Listing = { directory: string; result?: FolderBrowseResponse; error?: string };

const PLACE_ICONS = { home: House, documents: FileText, drive: HardDrive, root: Folder };

const endsWithSeparator = (value: string) => /[\\/]$/.test(value);
const separatorOf = (value: string) => (value.includes("\\") ? "\\" : "/");
/** A folder path ready to list its contents: it ends with its separator. */
const inside = (folder: string) => (endsWithSeparator(folder) ? folder : folder + separatorOf(folder));
/** The folder itself: drive and file-system roots keep their separator. */
export const folderPath = (folder: string) => (/^(?:[a-z]:)?[\\/]$/i.test(folder) ? folder : folder.replace(/(?<=.)[\\/]+$/, ""));
export const folderName = (folder: string) => splitDocumentPath(folder.replace(/(?<=.)[\\/]+$/, "")).name || folder;

/**
 * Host folder browsing shared by the folder picker and the save window: a browsed location, single
 * selection, optional address draft and New folder. The caller owns the frame and what confirmation does.
 * New folder follows what is chosen, not the caller: a folder, or the place of a new file, has it.
 * Favorites and recent folders come from the window itself. Only a narrowed window leaves them out.
 */
export function useFolderBrowser({ open, client: currentClient, choose = "folder", showFiles = false, initialPath, initialFile, browseOnly, limitedTo, browse, places, pending = false, onSelect, onEnterFile, onReset }: FolderBrowserOptions) {
  const createErrorId = useId();
  // A reconnect to the same Host keeps this opening's location; another Host starts it over.
  const openingClient = useRef(currentClient);
  if (!open || !sameHostAddress(openingClient.current, currentClient)) openingClient.current = currentClient;
  const client = openingClient.current;
  const screens = useHostScreens(client);
  const hostFolders = usePickerFolders(open, client);
  const narrowed = browseOnly || !!limitedTo;
  const favorites = narrowed ? [] : hostFolders.favorites, recent = narrowed ? [] : hostFolders.recent;
  const canCreateFolder = choose === "folder" && !browseOnly;
  const files = choose === "image" || choose === "pdf" ? choose : choose === "file" || showFiles ? "all" : undefined;
  const [input, setInput] = useState("");
  const [selected, setSelected] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [location, setLocation] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [sort, setSort] = useState<{ key: "name" | "modifiedAt" | "size"; descending: boolean }>({ key: "name", descending: false });
  const [refresh, setRefresh] = useState(0);
  const typeAhead = useRef({ text: "", time: 0 });
  const [listing, setListing] = useState<Listing>({ directory: "" });
  const [highlight, setHighlight] = useState(-1);
  const [placeList, setPlaceList] = useState<FolderPlace[]>([]);
  // Naming is local to the listed folder. Creation selects without entering it.
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [createError, setCreateError] = useMessageState("");
  const [createPending, setCreatePending] = useState(false);
  const busy = pending || createPending;
  const opening = useRef(0);
  const field = useRef<HTMLInputElement>(null);
  const crumbList = useRef<HTMLElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const newFolderButton = useRef<HTMLButtonElement>(null);

  const path = unquotePath(input);
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  // A complete allowed root is a location, not a partial name in its forbidden parent.
  const atRoot = (limitedTo ?? hostFolders.allowedRoots)?.some(root => root.replace(/[\\/]+$/, "") === path.replace(/[\\/]+$/, ""));
  const directory = !editing ? location : atRoot ? inside(path) : cut < 0 ? "" : path.slice(0, cut + 1);
  // A typed path outside the Host boundary is not listed. The Host decides every other location.
  const outside = editing && !!hostFolders.allowedRoots && !isScreenPath(directory, hostFolders.allowedRoots, true);
  const typedName = !editing || atRoot ? "" : path.slice(cut + 1);
  const partial = typedName.toLowerCase();
  const result = listing.directory === directory ? listing.result : undefined;
  const pdf = choose === "pdf";
  const document = choose === "document";
  const image = choose !== "folder";
  const matchesFile = (entry: FolderEntry) => choose === "file" ? entry.kind !== "folder" : pdf ? /\.pdf$/i.test(entry.name) && entry.kind !== "folder"
    : document ? /\.md$/i.test(entry.name) && entry.kind === "document" : entry.kind === "image";
  const quietFile = (entry: FolderEntry) => showFiles && !image && entry.kind !== "folder";
  // Choosing an image needs an image the listing shows; a typed folder is a place to look.
  const named = partial ? result?.entries.find(entry => entry.name === typedName)
    ?? result?.entries.find(entry => entry.name.toLowerCase() === partial) : undefined;

  const locale = i18n.language;
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }), [locale]);
  const sizeFormat = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }), [locale]);
  const options = useMemo(() => {
    const names = new Intl.Collator(locale, { numeric: true });
    return (result?.entries.filter(entry => (entry.kind === "folder" || (image && matchesFile(entry)) || quietFile(entry)) && entry.name.toLowerCase().startsWith(partial)) ?? []).sort((a, b) => {
      if ((a.kind === "folder") !== (b.kind === "folder")) return a.kind === "folder" ? -1 : 1;
      const order = sort.key === "name" ? names.compare(a.name, b.name) : sort.key === "size" ? (a.size ?? 0) - (b.size ?? 0) : (a.modifiedAt ?? "").localeCompare(b.modifiedAt ?? "");
      return (sort.descending ? -1 : 1) * order;
    });
  }, [result, choose, showFiles, partial, sort, locale]);
  const chosen = options.find(entry => entry.path === selected) ??
    (named && (image ? matchesFile(named) : named.kind === "folder" || quietFile(named)) ? named : undefined);
  // A quiet file is only shown; its folder stays the target.
  const target = chosen && !quietFile(chosen) ? chosen : undefined;
  const chosenIndex = chosen ? options.indexOf(chosen) : -1;
  const activeIndex = editing && highlight >= 0 && options[highlight] ? highlight : chosenIndex >= 0 ? chosenIndex : options.length ? 0 : -1;
  const [firstRow, setFirstRow] = useState(0);
  const windowSize = 80;
  const start = Math.min(firstRow, Math.max(0, options.length - windowSize));
  const end = Math.min(start + windowSize, options.length);
  const activeImage = choose === "image" && chosen?.kind === "image" ? chosen : undefined;
  // The committed location, apart from an address draft.
  const here = listing.directory === location ? listing : undefined;

  const crumbs = result?.crumbs ?? [];
  const parent = crumbs.at(-2);
  const currentFavorite = [...crumbs].reverse().find(crumb => favorites.some(place => place.path === crumb.path))?.path;
  const currentPlace = currentFavorite ? undefined : [...crumbs].reverse().find(crumb => placeList.some(place => place.path === crumb.path))?.path;

  // The owner can close the browser even while creation is pending.
  useLayoutEffect(() => {
    if (!open) setCreatePending(false);
    return () => { opening.current += 1; };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setInput(initialPath ? inside(initialPath) : "");
    setSelected(initialFile); setEditing(false); setLocation(initialPath ? inside(initialPath) : "");
    setHistory(initialPath ? [inside(initialPath)] : []); setHistoryIndex(initialPath ? 0 : -1);
    setSort({ key: "name", descending: false });
    setHighlight(-1);
    setCreating(false);
    setNewName("");
    setCreateError("");
    onReset?.();
    void (places ?? folderPlaces)(client).then(
      next => { if (active) setPlaceList(next); },
      () => { if (active) setPlaceList([]); },
    );
    return () => { active = false; };
  }, [open, initialPath, initialFile, places, client]);

  // The listing follows the folder part of the path; a slower earlier answer never replaces it.
  useEffect(() => {
    if (!open || !directory) {
      setListing({ directory: "" });
      return;
    }
    if (outside) {
      setListing({ directory, error: "Path is outside the allowed folders." });
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    setListing({ directory });
    (browse ? browse(directory, client) : browseHostFolder(directory, files, client)).then(
      next => {
        if (signal.aborted) return;
        setListing({ directory, result: next });
        if (next.entries.length) void next.loadMetadata?.(signal).then(details => {
          if (!signal.aborted) setListing({ directory, result: { ...next, entries: withMetadata(next.entries, details) } });
        }, () => { /* Metadata is optional. Keep the usable names. */ });
      },
      (cause: unknown) => { if (!signal.aborted) setListing({ directory, error: cause instanceof Error ? cause.message : String(cause) }); },
    );
    return () => controller.abort();
  }, [open, directory, browse, client, files, outside, refresh]);

  useLayoutEffect(() => {
    if (activeIndex < 0 || !list.current) return;
    const row = list.current.querySelector<HTMLElement>(`#folder-option-${activeIndex}`);
    if (row) row.scrollIntoView({ block: "nearest" });
    else {
      setFirstRow(Math.max(0, activeIndex - 10));
      const height = list.current.firstElementChild?.getBoundingClientRect().height;
      if (height && viewport.current) viewport.current.scrollTop = Math.max(0, activeIndex - 3) * height;
    }
  }, [activeIndex, directory, partial]);

  useEffect(() => { if (crumbList.current) crumbList.current.scrollLeft = crumbList.current.scrollWidth; }, [result?.path, editing]);
  useEffect(() => { if (editing) { field.current?.focus(); field.current?.select(); } }, [editing]);
  const select = (entry: FolderEntry | undefined, index = entry ? options.indexOf(entry) : -1) => {
    setSelected(entry?.path); setHighlight(index); onSelect?.(entry);
  };
  const go = (folder: string, remember = true) => {
    if (busy) return;
    const next = inside(folder);
    if (remember && next !== location) { const steps = [...history.slice(0, historyIndex + 1), next]; setHistory(steps); setHistoryIndex(steps.length - 1); }
    setInput(next); setLocation(next); setEditing(false); select(undefined);
    list.current?.focus();
  };
  const travel = (step: number) => { const index = historyIndex + step; if (busy || index < 0 || index >= history.length) return; setHistoryIndex(index); go(history[index]!, false); };
  const editPath = () => {
    if (browseOnly) return;
    if (busy) return;
    setInput(result ? inside(result.path) : location);
    setEditing(true);
  };
  const enter = (entry: FolderEntry) => {
    if (entry.kind === "folder") go(entry.path);
    else if (image && matchesFile(entry)) onEnterFile?.(entry);
  };

  const cancelCreate = () => {
    setCreating(false);
    setNewName("");
    setCreateError("");
    newFolderButton.current?.focus();
  };

  const createFolder = async (event: FormEvent) => {
    event.preventDefault();
    // React bubbles a submit out of the dialog's portal, into a form around the caller.
    event.stopPropagation();
    if (!result || busy) return;
    const name = newName.trim();
    if (!name || name === "." || name === ".." || /[\\/]/.test(name)) {
      setCreateError({ key: "Enter a folder name without a directory path." });
      return;
    }
    const startedIn = opening.current;
    setCreatePending(true);
    let failure: Error | undefined;
    try {
      await requestCreateFolder(result.path, name, client);
      notifyFolderCreated(result.path, client);
    } catch (cause) { failure = cause instanceof Error ? cause : new Error(String(cause)); }
    if (startedIn !== opening.current) return;
    setCreatePending(false);
    setCreateError(failure ?? "");
    if (failure) return;
    setCreating(false);
    setNewName("");
    setSelected(childPath(result.path, name)); onSelect?.(undefined); setRefresh(value => value + 1); list.current?.focus();
  };

  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (busy || event.nativeEvent.isComposing) return;
    const atEnd = event.currentTarget.selectionStart === input.length && event.currentTarget.selectionEnd === input.length;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (options.length === 0) return;
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHighlight(activeIndex < 0 ? (step > 0 ? 0 : options.length - 1) : (activeIndex + step + options.length) % options.length);
    } else if ((event.key === "Tab" && !event.shiftKey) || (event.key === "ArrowRight" && atEnd)) {
      // Complete into the highlighted (or only, or first) match.
      const match = options[Math.max(activeIndex, 0)];
      if (!match || (event.key === "Tab" && !partial && highlight < 0)) return;
      event.preventDefault();
      setInput(match.kind === "folder" ? inside(match.path) : match.path); setSelected(match.path);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (named?.kind === "folder") go(named.path);
      else if (named && (matchesFile(named) || quietFile(named))) { const file = named; go(result!.path); select(file, -1); }
      else go(path);
    } else if (event.key === "Escape") {
      event.preventDefault(); event.stopPropagation(); setEditing(false); setInput(location); setSelected(undefined); list.current?.focus();
    } else if (event.key === "Backspace" && atEnd && endsWithSeparator(path) && parent) {
      event.preventDefault();
      go(parent.path);
    }
  };

  const meta = listing.directory === directory && listing.error ? listing.error
    : directory && !result ? i18n.t("Reading…")
    : result && options.length === 0 ? i18n.t(partial ? "No matches" : !image && !showFiles && result.entries.length ? "No subfolders." : "This folder is empty.")
    : "";
  const pathLabel = choose === "image" ? i18n.t("Image path") : image ? i18n.t("File path") : i18n.t("Folder path");
  const listKeys = (event: KeyboardEvent<HTMLUListElement>) => {
    if (busy || event.nativeEvent.isComposing) return;
    let index = chosenIndex >= 0 ? activeIndex : -1;
    if (event.key === "ArrowDown") index = Math.min(index + 1, options.length - 1);
    else if (event.key === "ArrowUp") index = index < 0 ? options.length - 1 : Math.max(0, index - 1);
    else if (event.key === "Home") index = 0;
    else if (event.key === "End") index = options.length - 1;
    else if (event.key === "Enter") { event.preventDefault(); if (options[activeIndex]) enter(options[activeIndex]!); return; }
    else if (event.key === "Backspace") { event.preventDefault(); if (parent) go(parent.path); return; }
    else if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
      const now = Date.now(), previous = typeAhead.current;
      const text = now - previous.time < 1000 ? previous.text + event.key : event.key;
      typeAhead.current = { text, time: now };
      index = options.findIndex(entry => entry.name.toLocaleLowerCase().startsWith(text.toLocaleLowerCase()));
    } else return;
    event.preventDefault(); select(options[index], index);
  };
  /** Ctrl+L edits the address; Alt+Left/Right/Up travel. The owner puts this on its frame. */
  const navigationKeys = (event: KeyboardEvent<HTMLElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "l") { event.preventDefault(); editPath(); }
    if (event.altKey && ["ArrowLeft", "ArrowRight", "ArrowUp"].includes(event.key)) { event.preventDefault(); if (event.key === "ArrowUp") { if (parent) go(parent.path); } else travel(event.key === "ArrowLeft" ? -1 : 1); }
  };

  const view = <>
    <div className="folder-picker-location">
      <Button variant="ghost" size="icon-sm" aria-label={i18n.t("Back")} disabled={busy || historyIndex <= 0} onClick={() => travel(-1)}><ArrowLeft /></Button>
      <Button variant="ghost" size="icon-sm" aria-label={i18n.t("Forward")} disabled={busy || historyIndex >= history.length - 1} onClick={() => travel(1)}><ArrowRight /></Button>
      <Button variant="ghost" size="icon-sm" aria-label={i18n.t("Up")} disabled={!parent || busy} onClick={() => parent && go(parent.path)}><ArrowUp /></Button>
      <div className="folder-picker-field">
        {editing ? <input ref={field} id="folder-path" data-testid="folder-path" className="folder-picker-input" role="combobox" aria-label={pathLabel} aria-expanded={options.length > 0} aria-controls="folder-picker-list" aria-activedescendant={activeIndex >= start && activeIndex < end ? `folder-option-${activeIndex}` : undefined} aria-autocomplete="list" value={input} onChange={event => { setInput(event.target.value); select(undefined); }} onKeyDown={keyDown} spellCheck={false} autoComplete="off" disabled={busy} /> : <>
          <nav ref={crumbList} aria-label={i18n.t("Folder location")} className="folder-picker-crumbs">{crumbs.map((crumb, index) => <span key={crumb.path}>{index > 0 ? <ChevronRight aria-hidden="true" /> : null}<Button variant="ghost" size="sm" className="folder-picker-crumb" title={crumb.path} aria-current={index === crumbs.length - 1 ? "location" : undefined} disabled={busy} onClick={() => go(crumb.path)}>{crumb.name}</Button></span>)}</nav>
          {!browseOnly && <Button variant="ghost" size="sm" className="folder-picker-address" aria-label={i18n.t("Edit path")} disabled={busy} onClick={editPath} />}
        </>}
      </div>
      {canCreateFolder ? <Button ref={newFolderButton} variant="ghost" size="sm" title={result ? i18n.t("New folder in {{path}}", { path: result.path }) : undefined} disabled={!result || busy} onClick={() => { setCreating(true); setCreateError(""); }}><FolderPlus />{i18n.t("New folder")}</Button> : null}
    </div>
    <div className="folder-picker-body">
      <PanelScroll viewport={<aside className="folder-picker-sidebar" />}>
        {favorites.length ? <section aria-label={i18n.t("Favorites")}><p className="folder-picker-label">{i18n.t("Favorites")}</p>{favorites.map(place => <Button key={place.path} variant="ghost" size="sm" className="folder-picker-place" title={place.path} aria-description={place.path} aria-current={place.path === currentFavorite ? "location" : undefined} disabled={busy} onClick={() => go(place.path)}><Folder /><span>{place.label}</span></Button>)}</section> : null}
        {placeList.length ? <section aria-label={i18n.t("Start from")}><p className="folder-picker-label">{i18n.t("Start from")}</p>{placeList.map(place => { const PlaceIcon = PLACE_ICONS[place.kind]; return <Button key={place.path} variant="ghost" size="sm" className="folder-picker-place" title={place.path} aria-description={place.path} aria-current={place.path === currentPlace ? "location" : undefined} disabled={busy} onClick={() => go(place.path)}><PlaceIcon /><span>{place.kind === "home" ? i18n.t("Home") : place.kind === "documents" ? i18n.t("Documents") : place.name}</span></Button>; })}</section> : null}
        {recent.length ? <section aria-label={i18n.t("Recent folders")}><p className="folder-picker-label">{i18n.t("Recent")}</p>{recent.map(folder => <Button key={folder} variant="ghost" size="sm" className="folder-picker-place" title={folder} disabled={busy} onClick={() => go(folder)}><Folder /><span>{folderName(folder)}</span></Button>)}</section> : null}
      </PanelScroll>
      <div className="folder-picker-main">
        <div className="folder-picker-columns" role="table" aria-label={i18n.t("Sort files")}><div role="row">{([["name", i18n.t("Name")], ["modifiedAt", i18n.t("Date modified")], ["size", i18n.t("Size")]] as const).map(([key, label]) => <div key={key} role="columnheader" aria-sort={sort.key === key ? sort.descending ? "descending" : "ascending" : "none"}><Button variant="ghost" size="sm" onClick={() => setSort({ key, descending: sort.key === key && !sort.descending })}>{label}{sort.key === key ? sort.descending ? " ↓" : " ↑" : ""}</Button></div>)}</div></div>
        <PanelScroll viewport={<div ref={viewport} className="folder-picker-scroll" onScroll={event => {
          const height = list.current?.firstElementChild?.getBoundingClientRect().height;
          if (height) setFirstRow(Math.max(0, Math.floor(event.currentTarget.scrollTop / height) - 15));
        }} />}>
          {creating ? <form className="folder-picker-new" onSubmit={event => void createFolder(event)}>
            <Folder />
            <Input data-testid="new-folder-name" aria-label={i18n.t("New folder name")} value={newName}
              onChange={event => { setNewName(event.target.value); setCreateError(""); }} autoFocus disabled={createPending}
              aria-invalid={!!createError} aria-describedby={createError ? createErrorId : undefined} />
            <Button type="submit" variant="outline" size="sm" disabled={createPending || !newName.trim()}>{i18n.t("Create")}</Button>
            <Button type="button" variant="ghost" size="sm" aria-label={i18n.t("Cancel new folder")} disabled={createPending} onClick={cancelCreate}>{i18n.t("Cancel")}</Button>
            <FieldError id={createErrorId} align="end">{createError}</FieldError>
          </form> : null}
          <ul ref={list} style={{ paddingTop: `calc(${start} * var(--size-control))`, paddingBottom: `calc(${options.length - end} * var(--size-control))` }} id="folder-picker-list" className="folder-picker-list" role="listbox" aria-disabled={busy || undefined} aria-label={choose === "file" || showFiles ? i18n.t("Folders and files") : document ? i18n.t("Folders and documents") : pdf ? i18n.t("Folders and PDFs") : image ? i18n.t("Folders and images") : i18n.t("Folders")} tabIndex={0} aria-activedescendant={activeIndex >= start && activeIndex < end ? `folder-option-${activeIndex}` : undefined} onKeyDown={listKeys}>
            {options.slice(start, end).map((entry, offset) => {
              const index = start + offset;
              const Icon = entry.kind === "folder" ? Folder : entry.kind === "image" ? ImageIcon : entry.kind === "document" ? FileText : pluginFileIcon(entry, screens) ?? File;
              return <li key={entry.path} aria-posinset={index + 1} aria-setsize={options.length} id={`folder-option-${index}`} role="option" aria-label={entry.name} aria-selected={index === chosenIndex} data-active={index === activeIndex || undefined} data-quiet={quietFile(entry) || undefined} className="folder-picker-option" title={entry.path} onClick={() => { if (!busy) { select(entry, index); list.current?.focus(); } }} onDoubleClick={() => enter(entry)}>
                <span className="folder-picker-name"><Icon aria-hidden="true" /><span>{entry.name}</span></span>
                <span className="folder-picker-date">{entry.modifiedAt ? dateFormat.format(new Date(entry.modifiedAt)) : ""}</span><span className="folder-picker-size">{entry.size === undefined ? "" : entry.size < 1024 ? `${entry.size} B` : `${sizeFormat.format(entry.size / 1024)} KB`}</span>
              </li>;
            })}
          </ul>
          {meta ? <p className="folder-picker-meta" data-testid="folder-picker-meta" role={listing.error ? "alert" : "status"}>{meta}</p> : null}
        </PanelScroll>
      </div>
      {open && activeImage && result ? <section className="folder-picker-preview" aria-label={i18n.t("Read-only image preview")}><FileImagePreview key={activeImage.path} entry={activeImage} root={result.path} quiet /></section> : null}
    </div>
  </>;

  return { view, navigationKeys, busy, createPending, creating, cancelCreate, go, list, editing, partial, result, chosen, target, location, here, image };
}

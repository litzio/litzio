import { type HostClient, getHostClient, sameHostAddress } from "../host-client.ts";
import { isHtmlPreviewFile } from "../../shared/html-preview.ts";
import { UiError } from "../ui-message.ts";
import type { DocumentErrorResponse, FolderBrowseResponse, FolderEntry, FolderCreateRequest, FolderCreateResponse, FolderPlace, FolderPlacesResponse, FolderResponse } from "../../shared/document-protocol.ts";
import { isScreenPath } from "../views/screen-path.ts";
import { splitDocumentPath } from "./document-path.ts";

/** Asks the Host for one level of a folder inside the folder the user chose. */
export async function requestFolder(root: string, path?: string, background = false, client: HostClient = getHostClient(), signal?: AbortSignal, metadata = false): Promise<FolderResponse> {
  const query = new URLSearchParams({ root, ...(!metadata ? { metadata: "0" } : {}), ...(path ? { path } : {}), ...(background ? { background: "1" } : {}) });
  const response = await client.request(`/api/folder?${query}`, { signal, priority: background ? "low" : "auto" });
  const payload = (await response.json()) as Partial<FolderResponse> & Partial<DocumentErrorResponse>;
  if (!response.ok || !Array.isArray(payload.entries)) throw new Error(payload.error ?? `request failed (${response.status})`);
  return payload as FolderResponse;
}

/** A plugin choice may follow the original click much later. Check the entry again on each activation. */
export async function requestLinkedFile(path: string, client: HostClient): Promise<FolderEntry | undefined> {
  const response = await client.request("/api/linked-file?" + new URLSearchParams({ path }));
  const { entry, error } = await response.json() as { entry?: FolderEntry; error?: string };
  client.assertCurrent();
  if (response.status === 403 && isHtmlPreviewFile(path)) throw new UiError({ key: "The Host does not allow access to this HTML file’s location." });
  if (!response.ok) throw new Error(error ?? `request failed (${response.status})`);
  return entry?.path === path && entry.kind !== "folder" ? entry : undefined;
}

/** Screen targets can outlive their Explorer tree. Only the Host admits the parent listing. */
export async function screenFileExists(path: string, client: HostClient): Promise<boolean> {
  const listing = await requestFolder(splitDocumentPath(path).directory, undefined, false, client);
  client.assertCurrent();
  return listing.entries.some(entry => entry.path === path && entry.kind !== "folder");
}

export type PickerListing = FolderBrowseResponse & { loadMetadata?: (signal: AbortSignal) => Promise<FolderEntry[]> };

/** Merge only metadata for the original rows. Changes to membership require a new listing. */
export function withMetadata(entries: FolderEntry[], details: FolderEntry[]): FolderEntry[] {
  const byPath = new Map(details.map(entry => [entry.path, entry]));
  return entries.map(entry => {
    const match = byPath.get(entry.path);
    return match?.kind === entry.kind ? { ...entry, modifiedAt: match.modifiedAt, size: match.size } : entry;
  });
}

/** Browses one level inside opened folders only, with crumbs that stop at the containing root. */
export async function browseInsideRoots(roots: readonly string[], path: string, client: HostClient = getHostClient(), signal?: AbortSignal): Promise<PickerListing> {
  const root = roots.find(root => isScreenPath(path, [root], true));
  if (!root) throw new Error("Path is outside the allowed folders.");
  const reply = await requestFolder(root, path, false, client, signal);
  const crumbs: FolderBrowseResponse["crumbs"] = [];
  let current = reply.path;
  while (isScreenPath(current, [root], true)) {
    const trimmed = current.replace(/(?<=.)[\\/]+$/, "");
    crumbs.unshift({ name: splitDocumentPath(trimmed).name || current, path: current });
    if (!isScreenPath(current, [root])) break;
    const parent = splitDocumentPath(trimmed).directory;
    if (parent === current) break;
    current = parent;
  }
  return { path: reply.path, crumbs, loadMetadata: async cancel => (await requestFolder(root, path, true, client, signal ? AbortSignal.any([signal, cancel]) : cancel, true)).entries, entries: reply.entries.filter(entry => isScreenPath(entry.path, [root])) };
}

/** Asks the Host for one level of a Host folder with optional file filtering. */
export async function browseHostFolder(path: string, files?: "image" | "pdf" | "all", client = getHostClient(), signal?: AbortSignal): Promise<PickerListing> {
  const listing = await read(false);
  return { ...listing, loadMetadata: async cancel => (await read(true, signal ? AbortSignal.any([signal, cancel]) : cancel)).entries };

  async function read(metadata: boolean, requestSignal = signal) {
    const response = await client.request(`/api/folder-browse?${new URLSearchParams({ path, ...(!metadata ? { metadata: "0" } : {}), ...(files ? { files } : {}) })}`, { signal: requestSignal });
    const payload = (await response.json()) as Partial<FolderBrowseResponse> & Partial<DocumentErrorResponse>;
    if (!response.ok || !Array.isArray(payload.entries) || !Array.isArray(payload.crumbs)) throw new Error(payload.error ?? `request failed (${response.status})`);
    return payload as FolderBrowseResponse;
  }
}

/** Asks the Host to create one folder inside an existing one. */
export async function requestCreateFolder(parent: string, name: string, client = getHostClient()): Promise<FolderCreateResponse> {
  const response = await client.request(`/api/folder`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ parent, name } satisfies FolderCreateRequest),
  });
  const payload = (await response.json()) as Partial<FolderCreateResponse> & Partial<DocumentErrorResponse>;
  if (!response.ok || typeof payload.path !== "string") throw new Error(payload.error ?? `request failed (${response.status})`);
  return { path: payload.path };
}

const FOLDER_CREATED = "folder-created";

/** A folder window created a folder on `client`. The Explorer lists its parent again, whichever screen opened the window. */
export function notifyFolderCreated(parent: string, client: HostClient): void {
  window.dispatchEvent(new CustomEvent(FOLDER_CREATED, { detail: { parent, client } }));
}

/** Reports folders created on the connected Host only; returns the unsubscribe. */
export function onFolderCreated(listener: (parent: string) => void): () => void {
  const created = (event: Event) => {
    const { parent, client } = (event as CustomEvent<{ parent: string; client: HostClient }>).detail;
    if (sameHostAddress(client, getHostClient())) listener(parent);
  };
  window.addEventListener(FOLDER_CREATED, created);
  return () => window.removeEventListener(FOLDER_CREATED, created);
}

/** Asks the Host where choosing a folder can start. */
export async function folderPlaces(client = getHostClient(), signal?: AbortSignal): Promise<FolderPlace[]> {
  const response = await client.request(`/api/folder-places`, { signal });
  const payload = (await response.json()) as Partial<FolderPlacesResponse> & Partial<DocumentErrorResponse>;
  if (!response.ok || !Array.isArray(payload.places)) throw new Error(payload.error ?? `request failed (${response.status})`);
  return payload.places;
}

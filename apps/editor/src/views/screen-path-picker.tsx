import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ScreenPickedPath, ScreenPickPathInput } from "@litzio/plugin-sdk";
import type { FolderBrowseResponse, FolderPlace } from "../../shared/document-protocol.ts";
import type { HostClient } from "../host-client.ts";
import { HostClientContext } from "../host-context.tsx";
import { browseHostFolder, browseInsideRoots, folderPlaces } from "../shell/folder-requests.ts";
import { FolderDialog } from "../shell/FolderDialog.tsx";
import { NewDialog, type NewDestination } from "../shell/NewDialog.tsx";
import { splitDocumentPath } from "../shell/document-path.ts";
import { i18n } from "../i18n.ts";
import { isScreenPath } from "./screen-path.ts";

type Choice = { id: number; input: ScreenPickPathInput; roots: string[]; controller: AbortController; returnFocus: HTMLElement | null;
  isCurrent(): boolean; finish(path: string | null, error?: unknown): void };

export type ScreenNewFileLocation = {
  destinations: NewDestination[];
  directory?: string;
  openFolder?(returnFocus: HTMLElement | null, signal: AbortSignal): Promise<string | null>;
};

export function useScreenPathPicker(client: HostClient, roots: string[], lifetime: React.RefObject<AbortController | null>, location?: ScreenNewFileLocation) {
  const [choice, setChoice] = useState<Choice>();
  const nextId = useRef(0);
  const pending = useRef<Choice | undefined>(undefined);
  const openingFolder = useRef(false);
  const rootsKey = JSON.stringify(roots);
  const latest = useRef({ roots, rootsKey, location }); latest.current = { roots, rootsKey, location };
  useEffect(() => {
    if (pending.current && !pending.current.isCurrent()) pending.current.finish(null, new DOMException("Screen folders changed.", "AbortError"));
  }, [rootsKey]);
  useEffect(() => () => pending.current?.finish(null, new DOMException("Screen closed.", "AbortError")), []);
  const pickPath = useCallback(async <Kind extends ScreenPickPathInput["kind"]>(
    request: ScreenPickPathInput & { kind: Kind },
  ): Promise<ScreenPickedPath<Kind> | null> => {
    const input: ScreenPickPathInput = request;
    const signal = lifetime.current?.signal;
    signal?.throwIfAborted(); client.assertCurrent();
    let scope = latest.current;
    // JavaScript screens can pass combinations excluded by the SDK types.
    const requestedScope: unknown = input.scope;
    const host = requestedScope === "host";
    if (requestedScope !== undefined && requestedScope !== "opened" && !host) throw new Error("Choose opened or host scope.");
    if (host && input.kind === "newFile") throw new Error("newFile requires opened scope.");
    if (host && input.initialPath !== undefined && typeof input.initialPath !== "string") throw new Error("Use a string for initialPath.");
    if (!host && input.kind !== "newFile" && scope.rootsKey !== rootsKey) throw new DOMException("Screen folders changed.", "AbortError");
    if (!["pdf", "folder", "document", "file", "newFile"].includes(input.kind)) throw new Error("Choose pdf, folder, document, file or newFile.");
    if (input.kind === "file" && input.extensions !== undefined && (!Array.isArray(input.extensions) || input.extensions.some(extension => typeof extension !== "string" || !/^\.[^/\\]+$/.test(extension)))) throw new Error("Use dotted file extensions, such as .csv.");
    if (pending.current || openingFolder.current) throw new Error(i18n.t("Wait for the current operation to finish."));
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let initialPath = input.initialPath ?? (host ? "" : scope.roots[0]);
    if (input.kind === "newFile") {
      if (typeof input.extension !== "string" || !/^\.[a-z0-9_-]+$/i.test(input.extension) || /^\.md$/i.test(input.extension)) {
        throw new Error("Use one dotted extension for a plugin file, such as .litzsim. For .md use saveDocument.");
      }
      if (input.title !== undefined && (typeof input.title !== "string" || !input.title.trim() || /[\r\n]/.test(input.title))) throw new Error("Use a single-line title.");
      if (input.defaultName !== undefined && typeof input.defaultName !== "string") throw new Error("Use a string for defaultName.");
      const { location } = scope;
      initialPath = input.initialPath ?? location?.directory ?? scope.roots[0];
      if (!scope.roots.length && location?.openFolder && signal) {
        openingFolder.current = true;
        try {
          const folder = await location.openFolder(returnFocus, signal);
          signal.throwIfAborted(); client.assertCurrent();
          if (!folder) return null;
          initialPath = folder;
          scope = latest.current;
        } finally { openingFolder.current = false; }
      }
    }
    if (!host && (!initialPath || !isScreenPath(initialPath, scope.roots, true))) throw new Error(i18n.t("Choose a path inside this screen's opened folders."));
    const kind: Kind = request.kind;
    return new Promise((resolve, reject) => {
      const controller = new AbortController();
      const abort = () => next.finish(null, new DOMException("Screen closed or reloaded.", "AbortError"));
      const next: Choice = { id: ++nextId.current, input: { ...input, initialPath }, roots: [...scope.roots], controller, returnFocus, isCurrent: () => host || latest.current.rootsKey === scope.rootsKey,
        finish(path, error) {
          if (pending.current !== next) return;
          pending.current = undefined; controller.abort(); signal?.removeEventListener("abort", abort); setChoice(undefined);
          if (error) reject(error); else resolve(path === null ? null : {path, kind});
        } };
      pending.current = next; signal?.addEventListener("abort", abort, { once: true }); setChoice(next);
    });
  }, [client, rootsKey, lifetime]);
  const dialog = !choice ? null : choice.input.kind === "newFile"
    ? <ScreenNewFileDialog key={choice.id} choice={choice} input={choice.input} client={client} destinations={location?.destinations ?? []} />
    : <ScreenPathDialog choice={choice} input={choice.input} client={client} />;
  return { pickPath, dialog };
}

function ScreenNewFileDialog({ choice, input, client, destinations }: { choice: Choice; input: Extract<ScreenPickPathInput, {kind: "newFile"}>; client: HostClient; destinations: NewDestination[] }) {
  const [open, setOpen] = useState(true);
  const closing = useRef(false);
  const picked = useRef<string | null>(null);
  const directory = input.initialPath!;
  const options = destinations.some(option => option.path === directory) ? destinations : [...destinations, { path: directory, label: directory }];
  const { signal } = choice.controller;
  return <NewDialog newFile={input} open={open} busy={false} destinations={options} directory={directory}
    finalFocus={() => choice.returnFocus?.isConnected ? choice.returnFocus : true}
    onCreate={async (folder, name) => {
      try {
        if (!isScreenPath(folder, choice.roots, true)) throw new Error(i18n.t("Choose a path inside this screen's opened folders."));
        const response = await client.request("/api/file-target?" + new URLSearchParams({directory: folder, name}), { signal });
        const reply = await response.json();
        signal.throwIfAborted(); client.assertCurrent();
        if (!choice.isCurrent() || closing.current) return "";
        if (!response.ok) throw new Error(reply.error ?? String(response.status));
        if (typeof reply.exists !== "boolean" || !isScreenPath(reply.path, choice.roots)) throw new Error(i18n.t("Unavailable"));
        if (reply.exists) return i18n.t("A file or folder with this name already exists.");
        picked.current = reply.path;
        return "";
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    }}
    onClose={() => { closing.current = true; setOpen(false); }}
    onClosed={() => {
      try {
        if (!choice.isCurrent()) throw new DOMException("Screen folders changed.", "AbortError");
        if (picked.current !== null) client.assertCurrent();
        choice.finish(picked.current);
      } catch (error) {
        choice.finish(null, error);
      }
    }} />;
}

function ScreenPathDialog({ choice, input, client }: { choice: Choice; input: Exclude<ScreenPickPathInput, {kind: "newFile"}>; client: HostClient }) {
  const { roots, controller } = choice;
  const host = input.scope === "host";
  const assertPath = (path: string) => {
    controller.signal.throwIfAborted(); client.assertCurrent();
    if (!choice.isCurrent()) throw new DOMException("Screen folders changed.", "AbortError");
    if (!host && !isScreenPath(path, roots, true)) throw new Error(i18n.t("Choose a path inside this screen's opened folders."));
  };
  const browse = useMemo(() => async (path: string): Promise<FolderBrowseResponse> => {
    assertPath(path);
    if (input.kind === "file") {
      const reply = host ? await browseHostFolder(path, "all", client, controller.signal) : await browseInsideRoots(roots, path, client, controller.signal);
      assertPath(reply.path);
      return { ...reply, entries: reply.entries.filter(entry => entry.kind === "folder" || !input.extensions || input.extensions.some(extension => entry.name.toLowerCase().endsWith(extension.toLowerCase()))) };
    }
    const reply = await browseHostFolder(path, input.kind === "pdf" ? "pdf" : undefined, client, controller.signal);
    assertPath(reply.path);
    if (host) return reply;
    return { ...reply, crumbs: reply.crumbs.filter(crumb => isScreenPath(crumb.path, roots, true)),
      entries: reply.entries.filter(entry => isScreenPath(entry.path, roots)) };
  }, [choice, client]);
  const places = useCallback(async (): Promise<FolderPlace[]> => host ? folderPlaces(client, controller.signal) : roots.map(path => ({ kind: "root", name: splitDocumentPath(path).name || path, path })), [choice, client]);
  const select = async (path: string) => {
    assertPath(path);
    const listing = await browse(input.kind === "folder" ? path : splitDocumentPath(path).directory);
    assertPath(path);
    const entry = listing.entries.find(entry => entry.path === path);
    if (input.kind !== "folder" && (!entry || entry.kind === "folder" || (input.kind !== "file" && !(input.kind === "pdf" ? /\.pdf$/i : /\.md$/i).test(path)))) throw new Error(i18n.t("Unavailable"));
    choice.finish(input.kind === "folder" ? listing.path : entry!.path);
    return "";
  };
  return <HostClientContext.Provider value={client}><FolderDialog open selectOnly choose={input.kind} extensions={input.kind === "file" ? input.extensions : undefined} initialPath={input.initialPath!}
    title={i18n.t(input.kind === "folder" ? "Choose folder" : input.kind === "pdf" ? "Choose PDF" : input.kind === "file" ? "Choose file" : "Choose document")}
    description={i18n.t(host ? "Choose a path on the Host. This does not open another folder." : "Choose inside this screen's opened folders. This does not open another folder.")}
    recent={[]} allowedRoots={host ? undefined : roots} browse={browse} places={places}
    onOpen={select} onClose={() => choice.finish(null)} /></HostClientContext.Provider>;
}

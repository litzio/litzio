import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ScreenPickedPath, ScreenPickPathInput } from "@litzio/plugin-sdk";
import type { FolderBrowseResponse } from "../../shared/document-protocol.ts";
import type { HostClient } from "../host-client.ts";
import { HostClientContext } from "../host-context.tsx";
import { browseHostFolder, folderPlaces } from "../shell/folder-requests.ts";
import { FolderDialog } from "../shell/FolderDialog.tsx";
import { NewDialog, newLocationVariant, type NewDestination } from "../shell/NewDialog.tsx";
import { splitDocumentPath } from "../shell/document-path.ts";
import { i18n } from "../i18n.ts";
import { isScreenDocumentPath } from "./screen-document.ts";

type Choice = { id: number; input: ScreenPickPathInput; controller: AbortController; returnFocus: HTMLElement | null;
  finish(path: string | null, error?: unknown): void };

export type ScreenNewFileLocation = {
  destinations: NewDestination[];
  directory?: string;
  onCreateFolder?(parent: string, name: string): Promise<string>;
};

export function useScreenPathPicker(client: HostClient, roots: string[], lifetime: React.RefObject<AbortController | null>, location?: ScreenNewFileLocation) {
  const [choice, setChoice] = useState<Choice>();
  const nextId = useRef(0);
  const pending = useRef<Choice | undefined>(undefined);
  const latest = useRef({ roots, location }); latest.current = { roots, location };
  useEffect(() => () => pending.current?.finish(null, new DOMException("Screen closed.", "AbortError")), []);
  const pickPath = useCallback(async <Kind extends ScreenPickPathInput["kind"]>(
    request: ScreenPickPathInput & { kind: Kind },
  ): Promise<ScreenPickedPath<Kind> | null> => {
    const input: ScreenPickPathInput = request;
    const signal = lifetime.current?.signal;
    signal?.throwIfAborted(); client.assertCurrent();
    const scope = latest.current;
    // JavaScript screens can pass combinations excluded by the SDK types.
    const requestedScope: unknown = input.scope;
    const host = requestedScope === "host";
    if (requestedScope !== undefined && requestedScope !== "opened" && !host) throw new Error("Choose opened or host scope.");
    if (input.initialPath !== undefined) {
      if (typeof input.initialPath !== "string") throw new Error("Use a string for initialPath.");
      if ((!host || input.kind === "newFile") && !isScreenDocumentPath(input.initialPath)) throw new Error("Use an absolute Host folder path for initialPath.");
    }
    if (!["pdf", "folder", "document", "file", "newFile"].includes(input.kind)) throw new Error("Choose pdf, folder, document, file or newFile.");
    if (input.kind === "file" && input.extensions !== undefined && (!Array.isArray(input.extensions) || input.extensions.some(extension => typeof extension !== "string" || !/^\.[^/\\]+$/.test(extension)))) throw new Error("Use dotted file extensions, such as .csv.");
    if (pending.current) throw new Error(i18n.t("Wait for the current operation to finish."));
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const suggested = input.kind === "newFile" ? scope.location?.directory : undefined;
    const initialPath = input.initialPath ?? (host ? "" : suggested ?? scope.roots[0] ?? "");
    if (input.kind === "newFile") {
      if (typeof input.extension !== "string" || !/^\.[a-z0-9_-]+$/i.test(input.extension) || /^\.md$/i.test(input.extension)) {
        throw new Error("Use one dotted extension for a plugin file, such as .litzsim. For .md use saveDocument.");
      }
      if (input.title !== undefined && (typeof input.title !== "string" || !input.title.trim() || /[\r\n]/.test(input.title))) throw new Error("Use a single-line title.");
      if (input.defaultName !== undefined && typeof input.defaultName !== "string") throw new Error("Use a string for defaultName.");
    }
    const kind: Kind = request.kind;
    return new Promise((resolve, reject) => {
      const controller = new AbortController();
      const abort = () => next.finish(null, new DOMException("Screen closed or reloaded.", "AbortError"));
      const next: Choice = { id: ++nextId.current, input: { ...input, initialPath }, controller, returnFocus,
        finish(path, error) {
          if (pending.current !== next) return;
          pending.current = undefined; controller.abort(); signal?.removeEventListener("abort", abort); setChoice(undefined);
          if (error) reject(error); else resolve(path === null ? null : {path, kind});
        } };
      pending.current = next; signal?.addEventListener("abort", abort, { once: true }); setChoice(next);
    });
  }, [client, lifetime]);
  const dialog = !choice ? null : choice.input.kind === "newFile"
    ? <ScreenNewFileDialog key={choice.id} choice={choice} input={choice.input} client={client} location={location} />
    : <ScreenPathDialog choice={choice} input={choice.input} client={client} />;
  return { pickPath, dialog };
}

function ScreenNewFileDialog({ choice, input, client, location }: { choice: Choice; input: Extract<ScreenPickPathInput, {kind: "newFile"}>; client: HostClient; location?: ScreenNewFileLocation }) {
  const [open, setOpen] = useState(true);
  const closing = useRef(false);
  const picked = useRef<string | null>(null);
  const directory = input.initialPath!;
  const { signal } = choice.controller;
  const browse = useCallback((path: string) => browseHostFolder(path, newLocationVariant() === "current" ? undefined : "all", client, signal), [client, signal]);
  const places = useCallback(() => folderPlaces(client, signal), [client, signal]);
  return <HostClientContext.Provider value={client}><NewDialog newFile={input} open={open} busy={false} destinations={location?.destinations ?? []} directory={directory}
    chooseFolder={{ browse, places, onCreateFolder: location?.onCreateFolder }}
    finalFocus={() => choice.returnFocus?.isConnected ? choice.returnFocus : true}
    onCreate={async (folder, name) => {
      try {
        const response = await client.request("/api/file-target?" + new URLSearchParams({directory: folder, name}), { signal });
        const reply = await response.json();
        signal.throwIfAborted(); client.assertCurrent();
        if (closing.current) return "";
        if (!response.ok) throw new Error(reply.error ?? String(response.status));
        if (typeof reply.exists !== "boolean" || !isScreenDocumentPath(reply.path)) throw new Error(i18n.t("Unavailable"));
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
        if (picked.current !== null) client.assertCurrent();
        choice.finish(picked.current);
      } catch (error) {
        choice.finish(null, error);
      }
    }} /></HostClientContext.Provider>;
}

function ScreenPathDialog({ choice, input, client }: { choice: Choice; input: Exclude<ScreenPickPathInput, {kind: "newFile"}>; client: HostClient }) {
  const { signal } = choice.controller;
  const assertCurrent = () => { signal.throwIfAborted(); client.assertCurrent(); };
  const browse = useMemo(() => async (path: string): Promise<FolderBrowseResponse> => {
    assertCurrent();
    const reply = await browseHostFolder(path, input.kind === "file" ? "all" : input.kind === "pdf" ? "pdf" : undefined, client, signal);
    assertCurrent();
    if (input.kind !== "file" || !input.extensions) return reply;
    const { extensions } = input;
    return { ...reply, entries: reply.entries.filter(entry => entry.kind === "folder" || extensions.some(extension => entry.name.toLowerCase().endsWith(extension.toLowerCase()))) };
  }, [input, client, signal]);
  const places = useCallback(() => folderPlaces(client, signal), [client, signal]);
  const select = async (path: string) => {
    const listing = await browse(input.kind === "folder" ? path : splitDocumentPath(path).directory);
    assertCurrent();
    const entry = listing.entries.find(entry => entry.path === path);
    if (input.kind !== "folder" && (!entry || entry.kind === "folder" || (input.kind !== "file" && !(input.kind === "pdf" ? /\.pdf$/i : /\.md$/i).test(path)))) throw new Error(i18n.t("Unavailable"));
    choice.finish(input.kind === "folder" ? listing.path : entry!.path);
    return "";
  };
  return <HostClientContext.Provider value={client}><FolderDialog open selectOnly choose={input.kind} extensions={input.kind === "file" ? input.extensions : undefined} initialPath={input.initialPath!}
    title={i18n.t(input.kind === "folder" ? "Choose folder" : input.kind === "pdf" ? "Choose PDF" : input.kind === "file" ? "Choose file" : "Choose document")}
    description={i18n.t("Choose a path on the Host. This does not open another folder.")}
    recent={[]} browse={browse} places={places}
    onOpen={select} onClose={() => choice.finish(null)} /></HostClientContext.Provider>;
}

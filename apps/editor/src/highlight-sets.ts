import { useSyncExternalStore } from "react";
import { HIGHLIGHT_API, highlightWordKey, parseHighlightState, type HighlightColor, type HighlightDefinition,
  type HighlightSet, type HighlightWord, type HighlightSnapshot, type HighlightWrite } from "../shared/highlight-sets.ts";
import { deviceHighlightSetsImported, readHighlightSets, rememberDeviceHighlightImport } from "./preferences.ts";
import { splitDocumentPath } from "./shell/document-path.ts";
import { hostConnection, type HostClient } from "./host-client.ts";

export { HIGHLIGHT_COLORS, HIGHLIGHT_NAME_MAX, HIGHLIGHT_WORD_MAX, highlightWordText,
  type HighlightColor, type HighlightSet } from "../shared/highlight-sets.ts";

export const HIGHLIGHT_COLOR_LABELS = {
  blue: "Blue", green: "Green", teal: "Teal", violet: "Violet", pink: "Pink", amber: "Amber", red: "Red", gray: "Gray",
} as const satisfies Record<HighlightColor, string>;

const empty: HighlightSnapshot = { sets: [], documents: {}, folders: {}, aliases: {}, revision: "" };
let state = empty;
let saveProblem: "unavailable" | "conflict" | "rejected" | "uncertain" | undefined;
export const HIGHLIGHT_CONFLICT = "Highlight settings changed elsewhere. Review the latest settings before trying again.";
let client: HostClient | undefined;
let refresh: (() => void) | undefined;
let epoch = 0;
let connectionEpoch = 0;
let writing: HostClient | undefined;
const paths = new Map<string, number>();
const listeners = new Set<() => void>();
const importedHere = new Set<string>();

const notify = () => { for (const listener of listeners) listener(); };
function setProblem(next: typeof saveProblem) {
  if (saveProblem === next) return;
  saveProblem = next;
  notify();
}

/** An unchanged read never publishes, and an unrelated change keeps the same words for open editors. */
export function retainHighlightSnapshot(previous: HighlightSnapshot, next: HighlightSnapshot): HighlightSnapshot {
  if (previous.revision === next.revision && JSON.stringify(previous.aliases) === JSON.stringify(next.aliases) &&
      JSON.stringify(previous.documents) === JSON.stringify(next.documents) &&
      JSON.stringify(previous.folders) === JSON.stringify(next.folders)) return previous;
  const byId = new Map(previous.sets.map(set => [set.id, set]));
  const sets = next.sets.map(set => {
    const old = byId.get(set.id);
    if (!old || JSON.stringify(old.words) !== JSON.stringify(set.words)) return set;
    return old.name === set.name ? old : { ...set, words: old.words };
  });
  return { ...next, sets };
}

function accept(next: HighlightSnapshot) {
  const updated = retainHighlightSnapshot(state, next);
  if (updated !== state) { state = updated; notify(); }
}

async function readSnapshot(target: HostClient, signal: AbortSignal): Promise<HighlightSnapshot | undefined> {
  const batches: string[][] = [[]];
  let length = 0;
  for (const path of paths.keys()) {
    const encodedLength = encodeURIComponent(JSON.stringify(path)).length + 3;
    // All tabs may stay mounted. Keep their combined query below the Host request-line limit.
    if (length && length + encodedLength > 8000) { batches.push([]); length = 0; }
    batches.at(-1)!.push(path);
    length += encodedLength;
  }
  const snapshots = await Promise.all(batches.map(async batch => {
    const endpoint = batch.length ? `${HIGHLIGHT_API}?${new URLSearchParams({ paths: JSON.stringify(batch) })}` : HIGHLIGHT_API;
    const response = await target.request(endpoint, { signal, redirect: "error" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json() as HighlightSnapshot;
  }));
  const last = snapshots.at(-1)!;
  if (!snapshots.every(snapshot => snapshot.revision === last.revision)) return;
  return snapshots.length === 1 ? last : { ...last,
    documents: Object.assign({}, ...snapshots.map(snapshot => snapshot.documents)),
    folders: Object.assign({}, ...snapshots.map(snapshot => snapshot.folders)),
    aliases: Object.assign({}, ...snapshots.map(snapshot => snapshot.aliases)) };
}

/** One observer for the window. The current listener's client is captured for each request. */
export function observeHighlightSets() {
  let controller: AbortController | undefined;
  let refreshAfterRead = false;
  const reload = () => {
    const target = client;
    if (!target || writing === target) return;
    if (controller) { refreshAfterRead = true; return; }
    const started = epoch;
    const attempt = controller = new AbortController();
    const signal = AbortSignal.any([attempt.signal, AbortSignal.timeout(5000)]);
    void readSnapshot(target, signal).then(next => {
      if (!next || epoch !== started || client !== target) return;
      accept(next);
      if (saveProblem === "unavailable") setProblem(undefined);
    }).catch(() => {
      if (epoch === started && client === target && !saveProblem) setProblem("unavailable");
    }).finally(() => {
      if (controller !== attempt) return;
      controller = undefined;
      if (refreshAfterRead) { refreshAfterRead = false; reload(); }
    });
  };
  refresh = reload;
  const connection = () => {
    const next = hostConnection.get().state === "connected" ? hostConnection.getScreenClient() : undefined;
    if (client === next) return;
    controller?.abort();
    controller = undefined;
    refreshAfterRead = false;
    epoch++;
    connectionEpoch++;
    client = next;
    state = empty;
    saveProblem = undefined;
    notify();
    reload();
  };
  const onVisible = () => { if (document.visibilityState === "visible") reload(); };
  const timer = window.setInterval(() => { if (!controller) onVisible(); }, 2000);
  const unsubscribe = hostConnection.subscribe(connection);
  window.addEventListener("focus", reload);
  document.addEventListener("visibilitychange", onVisible);
  connection();
  return () => {
    controller?.abort();
    client = undefined;
    controller = undefined;
    epoch++;
    connectionEpoch++;
    refresh = undefined;
    window.clearInterval(timer);
    unsubscribe();
    window.removeEventListener("focus", reload);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

export function observeHighlightPath(path: string) {
  if (!paths.has(path)) { paths.set(path, 1); refresh?.(); }
  else paths.set(path, paths.get(path)! + 1);
  return () => {
    const count = paths.get(path)! - 1;
    if (count === 0) paths.delete(path);
    else paths.set(path, count);
  };
}

export function refreshHighlightSets() { refresh?.(); }
export function subscribeHighlightSets(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const useHighlightState = () => useSyncExternalStore(subscribeHighlightSets, () => state);
export const highlightSnapshot = () => state;
export const useHighlightSaveProblem = () => useSyncExternalStore(subscribeHighlightSets, () => saveProblem);

let writeQueue: Promise<unknown> = Promise.resolve();
function change(input: HighlightWrite, onConflict?: () => void): Promise<boolean> {
  const target = client;
  const connected = connectionEpoch;
  const run = writeQueue.then(async () => {
    if (!target || connected !== connectionEpoch) return false;
    writing = target;
    epoch++;
    setProblem(undefined);
    try {
      const response = await target.request(HIGHLIGHT_API, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, paths: [...paths.keys()] }), signal: AbortSignal.timeout(30000), redirect: "error" });
      const result = await response.json();
      if (connected !== connectionEpoch) return false;
      if (!response.ok) {
        if (response.status === 409) { setProblem("conflict"); onConflict?.(); }
        else setProblem("rejected");
        return false;
      }
      accept(result.snapshot);
      return true;
    } catch {
      if (connected === connectionEpoch) setProblem("uncertain");
      return false;
    } finally {
      writing = undefined;
      refresh?.();
    }
  });
  writeQueue = run;
  return run;
}

const folderOf = (path: string) => splitDocumentPath(path).directory;
export const documentHighlightChoice = (path: string, from: HighlightSnapshot = state) => from.documents[from.aliases[path] ?? path];
export function folderDefaultOf(path: string, from: HighlightSnapshot = state): string | undefined {
  const directory = folderOf(from.aliases[path] ?? path);
  return from.folders[directory.slice(0, -1)] ?? from.folders[directory];
}
/** The document's own choice wins over its folder's default. */
export function activeHighlightSet(path: string, from: HighlightSnapshot = state): { set: HighlightSet; source: "document" | "folder" } | null {
  if (!path) return null;
  const own = documentHighlightChoice(path, from);
  if (own === "off") return null;
  const id = own ?? folderDefaultOf(path, from);
  const set = id ? from.sets.find(item => item.id === id) : undefined;
  return set ? { set, source: own ? "document" : "folder" } : null;
}

export const chooseHighlightSet = (path: string, choice: string | null, revision: string) => change({ action: "apply", path, choice, revision });
export const setHighlightFolderDefault = (path: string, choice: string | null, revision: string) =>
  change({ action: "folder", path, choice, fromDocument: true, revision });
export const createHighlightSet = (name: string) => change({ action: "create", name });
export const importHighlightPreset = (preset: string, revision: string) => change({ action: "import", preset, revision });
export async function importHighlightFile(file: File, revision: string) {
  const connected = connectionEpoch;
  const definition: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()));
  if (connected !== connectionEpoch) return false;
  return change({ action: "import", definition, revision });
}
export const renameHighlightSet = (id: string, name: string, revision: string, onConflict: () => void) =>
  change({ action: "update", id, name, revision }, onConflict);
export const deleteHighlightSet = (id: string, revision: string) => change({ action: "delete", id, revision });
export const setHighlightWord = (id: string, text: string, color: HighlightColor | null, revision: string) =>
  change({ action: "update", id, words: [{ text, color }], revision });

export function deviceHighlightSets(): HighlightDefinition[] {
  if (!client) return [];
  const target = client.url("/");
  if (importedHere.has(target) || deviceHighlightSetsImported(target)) return [];
  return parseHighlightState(readHighlightSets()).sets.map(({ name, words }) => ({ name, words }));
}

export async function importDeviceHighlightSets() {
  const target = client?.url("/");
  const sets = deviceHighlightSets();
  if (!target || !sets.length || !await change({ action: "import-device", sets, revision: state.revision })) return false;
  importedHere.add(target);
  rememberDeviceHighlightImport(target);
  notify();
  return true;
}

export function highlightWordIn(set: HighlightSet, text: string): HighlightWord | undefined {
  const key = highlightWordKey(text.trim());
  return set.words.find(word => highlightWordKey(word.text) === key);
}

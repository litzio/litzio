import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { assertUnicode, commitFile, createFile, decodeUtf8, FileChangedError, textRevision } from "@litzio/file-commit";
import { highlightDefinition, highlightWordKey, highlightWordText, HIGHLIGHT_NAME_MAX, HIGHLIGHT_PRESETS, HIGHLIGHT_REQUEST_BYTES, isHighlightColor, parseHighlightState,
  type HighlightColor, type HighlightSet, type HighlightSnapshot, type HighlightState, type HighlightWord } from "../shared/highlight-sets.ts";
import { accessPath, canonicalFilePath, type FileAccess } from "./file-access.ts";

const empty: HighlightState = { sets: [], documents: {}, folders: {} };

export function supportsHighlightPath(file: string): boolean {
  return [".md", ".pdf"].includes(path.extname(file).toLowerCase());
}

export class HighlightError extends Error {
  constructor(readonly code: string, message: string, readonly status = 400) { super(message); }
}

function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new HighlightError("invalid_input", "Expected an object.");
  return input as Record<string, unknown>;
}

function nameOf(input: unknown): string {
  if (typeof input !== "string" || !input.trim() || input.trim().length > HIGHLIGHT_NAME_MAX || /[\r\n]/u.test(input)) {
    throw new HighlightError("invalid_name", `A set name must have 1–${HIGHLIGHT_NAME_MAX} characters on one line.`);
  }
  assertUnicode(input);
  return input.trim();
}

function updateWords(input: unknown, previous: readonly HighlightWord[] = [], removal = false): readonly HighlightWord[] {
  if (!Array.isArray(input)) throw new HighlightError("invalid_words", "Expected an array of words.");
  const words = new Map(previous.map(word => [highlightWordKey(word.text), word]));
  for (const value of input) {
    const { text, color } = record(value);
    const entry = typeof text === "string" && highlightWordText(text);
    if (!entry || !(isHighlightColor(color) || (removal && color === null))) {
      throw new HighlightError("invalid_word", "Expected a nonempty single-line word or phrase of at most 200 characters and a palette color.");
    }
    assertUnicode(entry);
    const key = highlightWordKey(entry);
    if (color === null) words.delete(key);
    else words.set(key, { text: words.get(key)?.text ?? entry, color: color as HighlightColor });
  }
  return [...words.values()];
}

function setById(sets: readonly HighlightSet[], id: unknown): HighlightSet {
  const set = sets.find(entry => entry.id === id);
  if (!set) throw new HighlightError("set_not_found", "The highlight set was not found.", 404);
  return set;
}

function copyName(name: string, sets: readonly HighlightSet[]): string {
  const taken = new Set(sets.map(set => set.name));
  let candidate = name;
  for (let number = 2; taken.has(candidate); number++) {
    const suffix = ` (${number})`;
    const prefix = name.slice(0, HIGHLIGHT_NAME_MAX - suffix.length).replace(/[\uD800-\uDBFF]$/u, "").trimEnd();
    candidate = prefix + suffix;
  }
  return candidate;
}

function changedChoices(entries: Readonly<Record<string, string>>, target: string, choice: string | null) {
  const next = { ...entries };
  if (choice === null) delete next[target];
  else next[target] = choice;
  return next;
}

function selectChoices(entries: Readonly<Record<string, string>>, predicate: (path: string, choice: string) => boolean) {
  return Object.fromEntries(Object.entries(entries).filter(([key, choice]) => predicate(key, choice)));
}

/** One runtime per Host. Serializes operations on this store; another runtime may still race the file replacement. */
export class HighlightSetsStore {
  private pending: Promise<unknown> = Promise.resolve();
  constructor(private readonly file: string, private readonly access: FileAccess) {}

  private queue<T>(operation: () => T): Promise<T> {
    const run = this.pending.then(operation);
    this.pending = run.catch(() => {});
    return run;
  }

  private read(): { state: HighlightState; revision?: string } {
    try {
      const info = fs.lstatSync(this.file, { throwIfNoEntry: false });
      if (!info) return { state: empty };
      if (!info.isFile() || info.size > HIGHLIGHT_REQUEST_BYTES) throw new HighlightError("storage_corrupt", "Stored highlight sets could not be read. The original data was kept.", 500);
      const text = decodeUtf8(fs.readFileSync(this.file));
      const parsed = JSON.parse(text);
      const state = parseHighlightState(parsed);
      if (!isDeepStrictEqual(parsed, state)) throw new Error("Invalid highlight state.");
      for (const set of state.sets) if (set.id === "off" || nameOf(set.name) !== set.name) throw new Error("Invalid highlight set.");
      return { state, revision: textRevision(text) };
    } catch (error) {
      if (error instanceof SyntaxError || !(error as NodeJS.ErrnoException).code || error instanceof HighlightError) {
        throw new HighlightError("storage_corrupt", "Stored highlight sets could not be read. The original data was kept.", 500);
      }
      throw new HighlightError("storage_io", "Could not read the Host highlight settings.", 500);
    }
  }

  private write(state: HighlightState, revision: string | undefined): string {
    const text = JSON.stringify(state);
    if (Buffer.byteLength(text) > HIGHLIGHT_REQUEST_BYTES) {
      throw new HighlightError("storage_limit", "Highlight settings exceed the 1 MiB storage limit.");
    }
    try {
      if (revision !== undefined) commitFile(this.file, text, revision);
      else {
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        createFile(this.file, text);
      }
      return textRevision(text);
    } catch (error) {
      if (error instanceof FileChangedError || ["EEXIST", "ENOENT"].includes((error as NodeJS.ErrnoException).code ?? "")) {
        throw new HighlightError("conflict", "Highlight settings changed. Read them again before retrying.", 409);
      }
      throw new HighlightError("storage_io", "Could not save the Host highlight settings.", 500);
    }
  }

  private target(value: unknown, folder: boolean): string {
    if (typeof value !== "string" || !path.isAbsolute(value)) {
      throw new HighlightError("invalid_path", "An absolute Host path is required.");
    }
    try {
      const resolved = path.resolve(accessPath(folder ? value : value.trim(), this.access));
      if (!folder && !supportsHighlightPath(resolved)) throw new Error("file path must point to a .md or .pdf file");
      const target = canonicalFilePath(resolved);
      const stat = fs.statSync(target);
      if (folder ? !stat.isDirectory() : !stat.isFile()) throw new HighlightError("invalid_path", folder ? "Expected a folder." : "Expected a Markdown or PDF file.");
      return target;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new HighlightError("path_not_found", "The target path was not found.", 404);
      throw error;
    }
  }

  snapshot(paths: unknown = []): Promise<HighlightSnapshot> {
    return this.queue(() => {
      const { state, revision } = this.read();
      return { ...this.snapshotState(state, paths), revision: revision ?? "empty" };
    });
  }

  private snapshotState(state: HighlightState, paths: unknown): Omit<HighlightSnapshot, "revision"> {
    if (!Array.isArray(paths) || paths.some(value => typeof value !== "string")) {
      throw new HighlightError("invalid_path", "Expected an array of Host paths.");
    }
    const aliases: Record<string, string> = {};
    const documents: Record<string, string> = {};
    const folders: Record<string, string> = {};
    for (const locator of paths) {
      // An opened tab may point at an alias or at a file just renamed or removed by another window.
      let target: string;
      try { target = this.target(locator, false); }
      catch { continue; }
      if (target !== locator) aliases[locator] = target;
      const folder = path.dirname(target);
      if (Object.hasOwn(state.documents, target)) documents[target] = state.documents[target]!;
      if (Object.hasOwn(state.folders, folder)) folders[folder] = state.folders[folder]!;
    }
    return { sets: state.sets, documents, folders, aliases };
  }

  run(value: unknown) {
    return this.queue(() => this.execute(record(value)));
  }

  private execute(input: Record<string, unknown>) {
    if (input.action === "presets") return input.id === undefined
      ? HIGHLIGHT_PRESETS.map(({ id, name }) => ({ id, name }))
      : highlightDefinition(setById(HIGHLIGHT_PRESETS, input.id));
    const { state, revision } = this.read();
    const currentRevision = revision ?? "empty";
    if (input.action === "export") return highlightDefinition(setById(state.sets, input.id));
    if (input.action === "read") {
      const target = input.path === undefined ? undefined : this.target(input.path, false);
      const folder = input.folder === undefined ? (target ? path.dirname(target) : undefined) : this.target(input.folder, true);
      const folderDefault = folder ? state.folders[folder] ?? null : null;
      const own = target ? state.documents[target] ?? null : null;
      const inherited = target ? state.folders[path.dirname(target)] ?? null : null;
      return { revision: currentRevision, sets: input.id === undefined ? state.sets : [setById(state.sets, input.id)],
        ...(target ? { document: { path: target, choice: own, effective: own === "off" ? null : own ?? inherited,
          source: own !== null ? "document" : inherited === null ? null : "folder" } } : {}),
        ...(folder ? { folder: { path: folder, choice: folderDefault } } : {}) };
    }
    if ((input.revision !== undefined && input.revision !== currentRevision) ||
        (input.action === "delete" && input.revision === undefined)) {
      throw new HighlightError("conflict", "Read the current highlight revision before retrying.", 409);
    }
    let next: HighlightState;
    let before: unknown = null;
    let after: unknown = null;
    switch (input.action) {
      case "create": {
        const set = { id: randomUUID(), name: nameOf(input.name), words: updateWords(input.words ?? []) };
        const target = input.path === undefined ? undefined : this.target(input.path, false);
        before = target ? { path: target, choice: state.documents[target] ?? null } : null;
        after = target ? { set, path: target, choice: set.id } : { set };
        next = { ...state, sets: [...state.sets, set],
          documents: target ? changedChoices(state.documents, target, set.id) : state.documents };
        break;
      }
      case "update": {
        const set = setById(state.sets, input.id);
        const updated = { ...set, name: input.name === undefined ? set.name : nameOf(input.name),
          words: input.words === undefined ? set.words : updateWords(input.words, set.words, true) };
        next = { ...state, sets: state.sets.map(entry => entry === set ? updated : entry) };
        before = set;
        after = updated;
        break;
      }
      case "delete": {
        const set = setById(state.sets, input.id);
        const keep = (_: string, choice: string) => choice !== set.id;
        next = { sets: state.sets.filter(entry => entry !== set), documents: selectChoices(state.documents, keep), folders: selectChoices(state.folders, keep) };
        before = { set, documentCount: Object.keys(state.documents).length - Object.keys(next.documents).length,
          folderCount: Object.keys(state.folders).length - Object.keys(next.folders).length };
        break;
      }
      case "apply":
      case "folder": {
        const folder = input.action === "folder";
        const target = folder && input.fromDocument === true
          ? path.dirname(this.target(input.path, false)) : this.target(input.path, folder);
        const choice = input.choice === null || (!folder && input.choice === "off") ? input.choice : setById(state.sets, input.choice).id;
        const key = folder ? "folders" : "documents";
        const inherited = folder ? null : state.folders[path.dirname(target)] ?? null;
        const selection = (value: string | null) => ({ path: target, choice: value, effective: value === "off" ? null : value ?? inherited });
        before = selection(state[key][target] ?? null);
        after = selection(choice);
        next = { ...state, [key]: changedChoices(state[key], target, choice) };
        break;
      }
      case "import-device": {
        if (!Array.isArray(input.sets) || !input.sets.length) throw new HighlightError("invalid_input", "There are no device sets to import.");
        const sets = input.sets.map(value => {
          const { name, words } = record(value);
          return { id: randomUUID(), name: nameOf(name), words: updateWords(words) };
        });
        next = { ...state, sets: [...state.sets, ...sets] };
        after = { sets };
        break;
      }
      case "import": {
        if (Object.hasOwn(input, "definition") === Object.hasOwn(input, "preset")) {
          throw new HighlightError("invalid_input", "Provide a highlight definition or a preset ID.");
        }
        const { name, words } = input.preset === undefined ? record(input.definition) : setById(HIGHLIGHT_PRESETS, input.preset);
        const set = { id: randomUUID(), name: copyName(nameOf(name), state.sets), words: updateWords(words) };
        next = { ...state, sets: [...state.sets, set] };
        after = { set };
        break;
      }
      default: throw new HighlightError("invalid_action", "Unknown highlight operation.");
    }
    const changed = !isDeepStrictEqual(state, next);
    const snapshot = this.snapshotState(next, input.paths ?? []);
    const resultRevision = changed ? this.write(next, revision) : currentRevision;
    return { receipt: { outcome: "success" as const, operation: input.action, changed, before, after, revision: resultRevision },
      snapshot: { ...snapshot, revision: resultRevision } };
  }

  relocate(previous: string, next: string): Promise<void> {
    return this.queue(() => {
      if (previous === next) return;
      const { state, revision } = this.read();
      const choice = state.documents[previous] ?? null;
      if (choice === null && !Object.hasOwn(state.documents, next)) return;
      const documents = changedChoices(changedChoices(state.documents, previous, null), next, choice);
      this.write({ ...state, documents }, revision);
    });
  }
}

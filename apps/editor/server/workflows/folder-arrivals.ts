import { lstat, open, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import type { WorkflowDefinition } from "../../shared/workflows.ts";
import { entryKindAsync } from "../entry-kind.ts";
import type { WorkflowTriggerState } from "./store.ts";

const FOLDER_POLL_MS = 5_000;
type WatchedFolder = {
  extensions: Set<string>;
  candidates: Map<string, number>;
  warned: boolean;
  reading: boolean;
};
type EnabledWorkflow = {
  definition: WorkflowDefinition;
  folders: Map<string, WatchedFolder>;
  processed: Set<string>;
  dirty: boolean;
};

function foldersFor(definition: WorkflowDefinition) {
  const folders = new Map<string, WatchedFolder>();
  for (const trigger of definition.triggers ?? []) {
    if (trigger.kind !== "folder") continue;
    const folder = path.resolve(trigger.folder);
    const watched = folders.get(folder) ?? { extensions: new Set(), candidates: new Map(), warned: false, reading: false };
    for (const extension of trigger.extensions) watched.extensions.add(extension.toLowerCase());
    folders.set(folder, watched);
  }
  return folders;
}

async function matchingNames(folder: string, extensions: Set<string>) {
  const entries = (await readdir(folder, { withFileTypes: true }))
    .filter(entry => extensions.has(path.extname(entry.name).toLowerCase()));
  const kinds = await Promise.all(entries.map(entry => entryKindAsync(folder, entry)));
  return entries.filter((_, index) => kinds[index] === "file").map(entry => entry.name);
}

export class WorkflowFolderArrivals {
  private readonly enabled = new Map<string, EnabledWorkflow>();
  private timer?: ReturnType<typeof setInterval>;
  private closed = false;

  constructor(private readonly save: (id: string, state: Pick<WorkflowTriggerState, "enabled" | "processed">) => void,
    private readonly start: (definition: WorkflowDefinition, file: string, name: string) => void,
    private readonly resolveFolder: (folder: string) => Promise<string>,
    private readonly warn: (message: string) => void) {}

  startPolling(interval = FOLDER_POLL_MS) {
    this.timer = setInterval(() => { void this.poll(); }, interval);
    this.timer.unref();
  }

  restore(definition: WorkflowDefinition, processed: string[]) {
    this.enabled.set(definition.id, { definition, folders: foldersFor(definition), processed: new Set(processed), dirty: false });
  }

  async baseline(definition: WorkflowDefinition) {
    const folders = await Promise.all([...foldersFor(definition)].map(async ([folder, watched]) => ({
      folder, watched, directory: await realpath(await this.resolveFolder(folder)),
    })));
    const folderCount = definition.triggers?.filter(trigger => trigger.kind === "folder").length ?? 0;
    if (new Set(folders.map(({ directory }) => directory)).size !== folderCount) return undefined;
    const files = await Promise.all(folders.map(async ({ folder, watched, directory }) => {
      const names = await matchingNames(directory, watched.extensions);
      return names.map(name => path.join(folder, name));
    }));
    return [...new Set(files.flat())];
  }

  disable(id: string) {
    const workflow = this.enabled.get(id);
    if (!workflow) return;
    this.save(id, { enabled: false, processed: [...workflow.processed] });
    this.forget(id);
  }

  forget(id: string) { this.enabled.delete(id); }

  close() {
    this.closed = true;
    clearInterval(this.timer);
    for (const workflow of this.enabled.values()) this.flush(workflow);
    this.enabled.clear();
  }

  async poll() {
    await Promise.all([...this.enabled.values()].flatMap(workflow => {
      if (workflow.dirty) {
        this.flush(workflow);
        // Earlier scans may still be awaiting I/O. Resume arrivals with a fresh poll.
        if (!workflow.dirty) workflow.folders = new Map(workflow.folders);
        return [];
      }
      return [...workflow.folders].map(([folder, watched]) => this.scan(workflow, folder, watched));
    }));
  }

  private flush(workflow: EnabledWorkflow) {
    if (!workflow.dirty) return;
    const id = workflow.definition.id;
    try {
      this.save(id, { enabled: true, processed: [...workflow.processed] });
      workflow.dirty = false;
    } catch (error) {
      this.warn(`Workflow ${id} arrival memory could not be saved: ${(error as Error).message}`);
    }
  }

  private async scan(workflow: EnabledWorkflow, folder: string, watched: WatchedFolder) {
    if (watched.reading) return;
    watched.reading = true;
    const id = workflow.definition.id;
    const folders = workflow.folders;
    const current = () => !this.closed && this.enabled.get(id) === workflow && workflow.folders === folders;
    try {
      const directory = await this.resolveFolder(folder);
      if (!current() || workflow.dirty) return;
      const names = await matchingNames(directory, watched.extensions);
      const files = new Set(names.map(name => path.join(folder, name)));
      if (!current() || workflow.dirty) return;
      watched.warned = false;
      for (const file of workflow.processed) {
        if (path.dirname(file) === folder && !files.has(file)) {
          workflow.processed.delete(file);
          workflow.dirty = true;
        }
      }
      for (const file of watched.candidates.keys()) if (!files.has(file)) watched.candidates.delete(file);
      this.flush(workflow);
      if (workflow.dirty) return;
      for (const file of files) {
        if (workflow.processed.has(file)) continue;
        const target = path.join(directory, path.basename(file));
        try {
          const info = await lstat(target);
          if (!current() || workflow.dirty) return;
          if (!info.isFile()) { watched.candidates.delete(file); continue; }
          const size = info.size;
          const previous = watched.candidates.get(file);
          watched.candidates.set(file, size);
          if (previous !== size) continue;
        } catch {
          watched.candidates.delete(file);
          continue;
        }
        // Windows Copy-Item may allocate the final size before allowing the file to be read.
        if (process.platform === "win32") {
          try { await (await open(target, "r")).close(); }
          catch { continue; }
        }
        if (!current() || workflow.dirty) return;
        try {
          this.start(workflow.definition, target, path.basename(file, path.extname(file)));
          watched.candidates.delete(file);
          workflow.processed.add(file);
          workflow.dirty = true;
        } catch (error) {
          this.warn(`Workflow ${id} could not start for ${file}: ${(error as Error).message}`);
        }
        this.flush(workflow);
        if (workflow.dirty) return;
      }
    } catch (error) {
      watched.candidates.clear();
      if (current() && !watched.warned) {
        watched.warned = true;
        this.warn(`Workflow ${id} could not read folder ${folder}: ${(error as Error).message}`);
      }
    } finally {
      watched.reading = false;
    }
  }
}

import { lstat, open, readdir } from "node:fs/promises";
import path from "node:path";
import type { WorkflowDefinition } from "../../shared/workflows.ts";
import type { WorkflowArrivalState } from "./store.ts";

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
    const folder = path.resolve(trigger.folder);
    const watched = folders.get(folder) ?? { extensions: new Set(), candidates: new Map(), warned: false, reading: false };
    for (const extension of trigger.extensions) watched.extensions.add(extension.toLowerCase());
    folders.set(folder, watched);
  }
  return folders;
}

async function matchingNames(folder: string, extensions: Set<string>) {
  const entries = await readdir(folder, { withFileTypes: true });
  return entries.filter(entry => entry.isFile() && extensions.has(path.extname(entry.name).toLowerCase()))
    .map(entry => entry.name);
}

export class WorkflowFolderArrivals {
  private readonly enabled = new Map<string, EnabledWorkflow>();
  private timer?: ReturnType<typeof setInterval>;
  private closed = false;

  constructor(private readonly save: (id: string, state: WorkflowArrivalState) => void,
    private readonly start: (definition: WorkflowDefinition, file: string, name: string) => void,
    private readonly resolveFolder: (folder: string) => Promise<string>,
    private readonly warn: (message: string) => void) {}

  startPolling(interval = FOLDER_POLL_MS) {
    this.timer = setInterval(() => { void this.poll(); }, interval);
    this.timer.unref();
  }

  isEnabled(id: string) { return this.enabled.has(id); }

  restore(definition: WorkflowDefinition, processed: string[]) {
    this.enabled.set(definition.id, { definition, folders: foldersFor(definition), processed: new Set(processed), dirty: false });
  }

  async baseline(definition: WorkflowDefinition) {
    const files = await Promise.all([...foldersFor(definition)].map(async ([folder, watched]) => {
      const names = await matchingNames(await this.resolveFolder(folder), watched.extensions);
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
      this.flush(workflow);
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
    const current = () => !this.closed && this.enabled.get(id) === workflow;
    try {
      const directory = await this.resolveFolder(folder);
      if (!current()) return;
      const names = await matchingNames(directory, watched.extensions);
      const files = new Set(names.map(name => path.join(folder, name)));
      if (!current()) return;
      watched.warned = false;
      for (const file of workflow.processed) {
        if (path.dirname(file) === folder && !files.has(file)) {
          workflow.processed.delete(file);
          workflow.dirty = true;
        }
      }
      for (const file of watched.candidates.keys()) if (!files.has(file)) watched.candidates.delete(file);
      for (const file of files) {
        if (workflow.processed.has(file)) continue;
        const target = path.join(directory, path.basename(file));
        try {
          const info = await lstat(target);
          if (!current()) return;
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
        if (!current()) return;
        try {
          this.start(workflow.definition, target, path.basename(file, path.extname(file)));
          watched.candidates.delete(file);
          workflow.processed.add(file);
          workflow.dirty = true;
        } catch (error) {
          this.warn(`Workflow ${id} could not start for ${file}: ${(error as Error).message}`);
        }
      }
      if (current()) this.flush(workflow);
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

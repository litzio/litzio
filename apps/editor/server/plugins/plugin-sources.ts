import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { SDK_VERSION } from "@litzio/plugin-sdk";
import { z } from "zod";
import { type FileAccess } from "../file-access.ts";
import { CatalogError, assertWritableSource, bundleFile, catalogDeadline, catalogDirectory, createEmptyCatalog, isWebSource, normalizeSourceAddress, readCatalog, sha256, sourceName, type Catalog, type CatalogEntry } from "./plugin-catalog.ts";

const sourceSchema = z.strictObject({ sourceId: sha256, path: z.string().refine(value => {
  if (!isWebSource(value)) return path.isAbsolute(value) && !value.includes("\0");
  try { return normalizeSourceAddress(value) === value; } catch { return false; }
}), name: sourceName.optional() });
const sourcesSchema = z.array(sourceSchema);
type Source = z.infer<typeof sourceSchema>;
type ListedSource = Source & { official?: true };
const idForAddress = (address: string) => createHash("sha256").update(address).digest("hex");

const hostPlatform = process.platform + "-" + process.arch;
function belowMinimum(current: string | undefined, minimum: string) {
  const parsed = /^(\d+)\.(\d+)\.(\d+)(-[^+]+)?(?:\+.+)?$/.exec(current ?? "");
  if (!parsed) return true;
  const parts = minimum.split(".").map(Number);
  for (let index = 0; index < parts.length; index++) {
    const difference = Number(parsed[index + 1]) - parts[index]!;
    if (difference !== 0) return difference < 0;
  }
  return !!parsed[4];
}

export function compatibility(entry: CatalogEntry, productVersion?: string): CatalogError | undefined {
  if (entry.targetPlatform !== "any" && entry.targetPlatform !== hostPlatform) {
    return new CatalogError("platform_mismatch", "This bundle requires " + entry.targetPlatform + ". The Host uses " + hostPlatform + ".");
  }
  if (entry.minSdkVersion && belowMinimum(SDK_VERSION, entry.minSdkVersion)) {
    return new CatalogError("sdk_version_required", "This bundle requires plugin SDK " + entry.minSdkVersion + " or later.");
  }
  if (entry.minHostVersion && belowMinimum(productVersion, entry.minHostVersion)) {
    return new CatalogError("host_version_required", "This bundle requires Litzio Host " + entry.minHostVersion + " or later.");
  }
}

export class PluginSources {
  constructor(private file: string, private access: FileAccess, private assertOutside: (folder: string) => void,
    private defaultSource?: string) {}

  private async read(): Promise<Source[]> {
    try { return sourcesSchema.parse(JSON.parse(await readFile(this.file, "utf8"))); }
    catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return [];
      throw new CatalogError("invalid_sources", "Unable to read the Host's saved plugin sources.");
    }
  }

  private officialSource(): ListedSource | undefined {
    if (this.defaultSource === undefined) return;
    const address = normalizeSourceAddress(this.defaultSource);
    return { path: address, sourceId: idForAddress(address), official: true };
  }

  private withOfficial(saved: Source[]): ListedSource[] {
    const official = this.officialSource();
    return official ? [official, ...saved.filter(source => source.path !== official.path)] : saved;
  }

  async list(): Promise<ListedSource[]> {
    return this.withOfficial(await this.read());
  }

  private async save(sources: Source[]) {
    const officialPath = this.officialSource()?.path;
    const userSources = sources.filter(source => source.path !== officialPath);
    const temporary = this.file + "." + randomUUID() + ".tmp";
    await mkdir(path.dirname(this.file), { recursive: true });
    try {
      await writeFile(temporary, JSON.stringify(userSources, null, 2) + "\n", { flag: "wx" });
      await rename(temporary, this.file);
    } finally { await unlink(temporary).catch(() => {}); }
  }

  async add(locator: string, createName?: string, scope?: FileAccess) {
    if (createName !== undefined) assertWritableSource(locator);
    const web = isWebSource(locator);
    const address = normalizeSourceAddress(locator);
    const official = this.officialSource();
    const directory = web || address === official?.path ? address : await catalogDirectory(address, this.access);
    // Resolve the configured spelling on add. An unavailable official folder
    // must not prevent registering another source.
    const officialDirectory = !web && official && !isWebSource(official.path) && directory !== official.path
      ? await catalogDirectory(official.path, this.access).catch(() => undefined)
      : undefined;
    if (directory === official?.path || directory === officialDirectory) {
      throw new CatalogError("source_official", "This address is the official plugin source.");
    }
    if (!web) this.assertOutside(directory);
    if (createName !== undefined) {
      if (scope) await catalogDirectory(directory, scope);
      await createEmptyCatalog(directory, createName);
    }
    const { name } = await readCatalog(directory).catch(async error => {
      if (!web && error instanceof CatalogError && error.code === "catalog_missing" &&
          !(await catalogDeadline(readdir(directory))).length) {
        throw new CatalogError("empty_source", "This folder is empty. Create a plugin source first.");
      }
      throw error;
    });
    const sourceId = idForAddress(directory);
    const sources = await this.read();
    const existing = sources.find(source => source.sourceId === sourceId);
    if (existing?.name === name && existing) return existing;
    const source = { path: directory, sourceId, name };
    await this.save(existing ? sources.map(item => item === existing ? source : item) : [...sources, source]);
    return source;
  }

  private async lookup(locator: string, sources: ListedSource[], allowUnregisteredFolder = false): Promise<ListedSource> {
    const address = isWebSource(locator) ? normalizeSourceAddress(locator) : locator;
    const known = sources.find(source => source.sourceId === locator || source.path === address ||
      (path.isAbsolute(locator) && source.path === path.resolve(locator)));
    if (known) return known;
    if (path.isAbsolute(locator)) {
      const directory = await catalogDirectory(locator, this.access);
      const byPath = sources.find(source => source.path === directory);
      if (byPath) return byPath;
      if (allowUnregisteredFolder) {
        const official = sources.find(source => source.official && !isWebSource(source.path));
        if (official && directory === await catalogDirectory(official.path, this.access).catch(() => undefined)) return official;
        return { sourceId: idForAddress(directory), path: directory };
      }
    }
    throw new CatalogError("source_not_added", "Add this plugin source to the Host before using it.");
  }

  async remove(locator: string) {
    const saved = await this.read();
    const source = await this.lookup(locator, this.withOfficial(saved));
    if (source.official) throw new CatalogError("source_official", "The official plugin source cannot be removed.");
    await this.save(saved.filter(item => item.sourceId !== source.sourceId));
    return source;
  }

  async open(locator: string, allowUnregisteredFolder = false) {
    const source = await this.lookup(locator, await this.list(), allowUnregisteredFolder);
    if (isWebSource(source.path)) return { ...source, directory: source.path };
    const directory = await catalogDirectory(source.path, this.access);
    if (!source.official && directory !== source.path) throw new CatalogError("source_moved", "The plugin source path changed. Check the saved source folder.");
    this.assertOutside(directory);
    return { ...source, directory };
  }

  updateEntries(signal?: AbortSignal) {
    const load = async (sourceId: string) => {
      const { directory } = await this.open(sourceId);
      signal?.throwIfAborted();
      return { directory, catalog: await readCatalog(directory, false, signal) };
    };
    // Share failures too, but only within one check-updates invocation.
    const catalogs = new Map<string, ReturnType<typeof load>>();
    return async (sourceId: string, id: string) => {
      const pending = catalogs.get(sourceId) ?? load(sourceId);
      catalogs.set(sourceId, pending);
      const { directory, catalog } = await pending;
      signal?.throwIfAborted();
      return this.entry(directory, id, catalog);
    };
  }

  async entry(directory: string, id: string, catalog?: Catalog) {
    const entry = (catalog ?? await readCatalog(directory)).plugins.find(item => item.id === id);
    if (!entry) throw new CatalogError("plugin_not_listed", "The plugin is no longer listed by this source.");
    if (!isWebSource(directory)) await bundleFile(directory, entry);
    return entry;
  }
}

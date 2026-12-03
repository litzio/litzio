import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { SDK_VERSION } from "@litzio/plugin-sdk";
import { z } from "zod";
import { type FileAccess } from "../file-access.ts";
import { CatalogError, assertWritableSource, bundleFile, catalogDeadline, catalogDirectory, createEmptyCatalog, isWebSource, normalizeSourceAddress, readCatalog, sha256, sourceName, type CatalogEntry } from "./plugin-catalog.ts";

const sourceSchema = z.strictObject({ sourceId: sha256, path: z.string().refine(value => {
  if (!isWebSource(value)) return path.isAbsolute(value) && !value.includes("\0");
  try { return normalizeSourceAddress(value) === value; } catch { return false; }
}), name: sourceName.optional() });
const sourcesSchema = z.array(sourceSchema);
const settingsSchema = z.strictObject({ sources: sourcesSchema, seededDefaults: z.array(sha256) });
type Source = z.infer<typeof sourceSchema>;
type Settings = z.infer<typeof settingsSchema>;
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
  private writes = Promise.resolve();

  constructor(private file: string, private access: FileAccess, private assertOutside: (folder: string) => void,
    private defaultSource?: string) {}

  private async read(): Promise<Settings> {
    try {
      const saved: unknown = JSON.parse(await readFile(this.file, "utf8"));
      return Array.isArray(saved) ? { sources: sourcesSchema.parse(saved), seededDefaults: [] } : settingsSchema.parse(saved);
    }
    catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return { sources: [], seededDefaults: [] };
      throw new CatalogError("invalid_sources", "Unable to read the Host's saved plugin sources.");
    }
  }

  private write<T>(change: () => Promise<T>): Promise<T> {
    const result = this.writes.then(change);
    this.writes = result.then(() => {}, () => {});
    return result;
  }

  private async withDefault(settings: Settings): Promise<Settings> {
    if (this.defaultSource === undefined) return settings;
    const address = normalizeSourceAddress(this.defaultSource);
    const sourceId = idForAddress(address);
    if (settings.seededDefaults.includes(sourceId)) return settings;
    const next = {
      sources: settings.sources.some(item => item.sourceId === sourceId) ? settings.sources :
        [...settings.sources, { path: address, sourceId }],
      seededDefaults: [...settings.seededDefaults, sourceId],
    };
    await this.save(next);
    return next;
  }

  async list(): Promise<Source[]> {
    const saved = await this.read();
    if (this.defaultSource === undefined || saved.seededDefaults.includes(idForAddress(normalizeSourceAddress(this.defaultSource)))) return saved.sources;
    return this.write(async () => (await this.withDefault(await this.read())).sources);
  }

  private async save(settings: Settings) {
    const temporary = this.file + "." + randomUUID() + ".tmp";
    await mkdir(path.dirname(this.file), { recursive: true });
    try {
      await writeFile(temporary, JSON.stringify(settings, null, 2) + "\n", { flag: "wx" });
      await rename(temporary, this.file);
    } finally { await unlink(temporary).catch(() => {}); }
  }

  async add(locator: string, createName?: string, scope?: FileAccess) {
    if (createName !== undefined) assertWritableSource(locator);
    const web = isWebSource(locator);
    const directory = web ? normalizeSourceAddress(locator) : await catalogDirectory(locator, this.access);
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
    return this.write(async () => {
      const settings = await this.withDefault(await this.read());
      const existing = settings.sources.find(source => source.sourceId === sourceId);
      if (existing && existing.name === name) return existing;
      const source = { path: directory, sourceId, name };
      settings.sources = existing ? settings.sources.map(item => item === existing ? source : item) : [...settings.sources, source];
      await this.save(settings);
      return source;
    });
  }

  private async lookup(locator: string, sources: Source[]) {
    const address = isWebSource(locator) ? normalizeSourceAddress(locator) : locator;
    const known = sources.find(source => source.sourceId === locator || source.path === address ||
      (path.isAbsolute(locator) && source.path === path.resolve(locator)));
    if (known) return known;
    if (path.isAbsolute(locator)) {
      const directory = await catalogDirectory(locator, this.access);
      const byPath = sources.find(source => source.path === directory);
      if (byPath) return byPath;
    }
    throw new CatalogError("source_not_added", "Add this plugin source to the Host before using it.");
  }

  async remove(locator: string) {
    return this.write(async () => {
      const settings = await this.withDefault(await this.read());
      const source = await this.lookup(locator, settings.sources);
      settings.sources = settings.sources.filter(item => item.sourceId !== source.sourceId);
      await this.save(settings);
      return source;
    });
  }

  async open(locator: string) {
    const source = await this.lookup(locator, await this.list());
    if (isWebSource(source.path)) return { ...source, directory: source.path };
    const directory = await catalogDirectory(source.path, this.access);
    if (directory !== source.path) throw new CatalogError("source_moved", "The plugin source path changed. Check the saved source folder.");
    this.assertOutside(directory);
    return { ...source, directory };
  }

  async entry(directory: string, id: string) {
    const entry = (await readCatalog(directory)).plugins.find(item => item.id === id);
    if (!entry) throw new CatalogError("plugin_not_listed", "The plugin is no longer listed by this source.");
    if (!isWebSource(directory)) await bundleFile(directory, entry);
    return entry;
  }
}

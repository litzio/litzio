import { createHash, randomUUID } from "node:crypto";
import { constants, createReadStream, createWriteStream } from "node:fs";
import { lstat, open, readFile, readdir, realpath, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { c, x } from "tar";
import { z } from "zod";
import { aboutLimit, aboutSchema, extension, pluginExtensions, type PluginAbout } from "./plugin-about.ts";
import { portablePath } from "./plugin-path.ts";
import { FileAccessError, type FileAccess } from "../file-access.ts";
import type { MissingPluginBundleReason } from "../../shared/plugin-apply-progress.ts";

const suffix = ".litzio-plugin.tgz";
const indexName = "plugins.json";
const extensionsName = "plugins.extensions.json";
const aboutName = (file: string) => file.slice(0, -suffix.length) + ".about.json";
const extensionsLimit = 512 * 1024;
export const isWebSource = (locator: string) => /^https?:\/\//i.test(locator);
export const pluginId = z.string().regex(/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/);
export const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
export const sourceName = z.string().trim().min(1).max(160).regex(/^[^\u0000-\u001f\u007f]+$/u);
const targetPlatform = z.string().regex(/^(?:any|[a-z0-9]+-[a-z0-9]+)$/);
const minimumVersion = z.string().regex(/^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/);
export const bundleRequirements = { targetPlatform, minSdkVersion: minimumVersion.optional(), minHostVersion: minimumVersion.optional() };
const metadataSchema = z.strictObject({ formatVersion: z.literal(1), ...bundleRequirements });
const fileName = (id: string, digest: string) => id + "--" + digest + suffix;
export const catalogEntry = z.strictObject({
  id: pluginId, name: z.string().min(1), description: z.string().optional(),
  version: z.string().nullable(), file: z.string().max(255), sha256, ...bundleRequirements,
  icon: z.string().regex(/^[A-Za-z][A-Za-z0-9]*$/).optional(),
}).refine(entry => entry.file === fileName(entry.id, entry.sha256), "Invalid plugin bundle filename");
const catalogSchema = z.strictObject({ formatVersion: z.literal(1), name: sourceName.optional(), plugins: z.array(catalogEntry) })
  .refine(value => new Set(value.plugins.map(item => item.id)).size === value.plugins.length, "Duplicate plugin ID");
export type CatalogEntry = z.infer<typeof catalogEntry>;
export type BundleRequirements = Omit<z.infer<typeof metadataSchema>, "formatVersion">;
export type Catalog = z.infer<typeof catalogSchema>;

export class CatalogError extends Error {
  constructor(readonly code: string, message: string, readonly reason?: MissingPluginBundleReason) { super(message); }
}
const codeOf = (error: unknown) => (error as NodeJS.ErrnoException)?.code;
export function catalogError(error: unknown, fallback = "Plugin source operation failed. Check that the folder is accessible."): CatalogError {
  if (error instanceof CatalogError) return error;
  if (error instanceof FileAccessError) return new CatalogError("source_permission", "The plugin source is outside the Host's allowed folders.");
  if (["EACCES", "EPERM", "EROFS"].includes(codeOf(error) ?? "")) {
    return new CatalogError("source_permission", "Access denied. Check the Host account's permissions on the plugin source folder.");
  }
  return new CatalogError("source_unavailable", fallback);
}

export async function catalogDeadline<T>(operation: Promise<T>, milliseconds = 15_000, message = "Plugin source did not respond. Check the shared folder connection."): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new CatalogError("source_timeout", message)), milliseconds);
    })]);
  } finally { clearTimeout(timer); }
}

function normalizeSourcePath(directory: string) {
  if (!path.isAbsolute(directory) || directory.includes("\0") ||
      (process.platform === "win32" && !/^(?:[a-z]:[\\/]|\\\\[^?.\\/][^\\/]*\\[^\\/]+)/i.test(directory))) {
    throw new CatalogError("invalid_source_path", "Enter an absolute folder path or a Windows UNC share path.");
  }
  return path.resolve(directory);
}

export function normalizeSourceAddress(locator: string) {
  if (!isWebSource(locator)) return normalizeSourcePath(locator);
  try {
    const url = new URL(locator);
    if (url.username || url.password || /[?#]/.test(url.href)) throw new Error();
    if (!url.pathname.endsWith("/")) url.pathname += "/";
    return url.href;
  } catch {
    throw new CatalogError("invalid_source_url", "Enter an HTTP or HTTPS folder URL without credentials, a query, or a fragment.");
  }
}

export function assertWritableSource(locator: string) {
  if (isWebSource(locator)) throw new CatalogError("source_read_only", "Web plugin sources are read-only.");
}

async function fetchSource(locator: string, file: string, signal: AbortSignal, missing: CatalogError) {
  const response = await fetch(new URL(file, locator), { redirect: "follow", signal });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    if (response.status === 404) throw missing;
    if (response.status === 401 || response.status === 403) {
      throw new CatalogError("source_permission", "Access to the web plugin source was denied.");
    }
    throw new CatalogError("source_unavailable", "The web plugin source did not return the requested file.");
  }
  return response;
}

export async function catalogDirectory(directory: string, access: FileAccess) {
  const locator = normalizeSourcePath(directory);
  try {
    const real = await catalogDeadline(access ? access.resolveDirectory(locator) : realpath(locator));
    if (!(await catalogDeadline(lstat(real))).isDirectory()) throw new CatalogError("source_missing", "The plugin source folder was not found.");
    return real;
  } catch (error) {
    if (process.platform !== "win32" || !directory.startsWith("\\\\")) {
      if (["ENOENT", "ENOTDIR"].includes(codeOf(error) ?? "")) throw new CatalogError("source_missing", "The plugin source folder was not found.");
    }
    throw catalogError(error);
  }
}

async function readSourceText(directory: string, name: string, limit: number, cancellation?: AbortSignal) {
  const milliseconds = name === extensionsName ? 5_000 : 15_000;
  const timeout = AbortSignal.timeout(milliseconds);
  const signal = cancellation ? AbortSignal.any([timeout, cancellation]) : timeout;
  const tooLarge = new CatalogError("invalid_catalog", name + " exceeds the size limit.");
  const missing = new CatalogError("catalog_missing", name + " was not found at the plugin source.");
  async function read() {
    let stream: Readable;
    if (isWebSource(directory)) {
      const response = await fetchSource(directory, name, signal, missing);
      if (!response.headers.has("content-encoding") && Number(response.headers.get("content-length")) > limit) {
        await response.body!.cancel();
        throw tooLarge;
      }
      stream = Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]);
    } else {
      const file = path.join(directory, name);
      const info = await lstat(file);
      signal.throwIfAborted();
      if (!info.isFile()) throw new CatalogError("invalid_catalog", name + " must be a regular file.");
      if (info.size > limit) throw tooLarge;
      stream = createReadStream(file, { signal });
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream) {
      size += chunk.length;
      if (size > limit) throw tooLarge;
      chunks.push(chunk);
    }
    try { return new TextDecoder("utf-8", { fatal: name !== indexName }).decode(Buffer.concat(chunks)); }
    catch { throw new CatalogError("invalid_catalog", name + " must contain UTF-8 text."); }
  }
  try {
    // Aborting a file stream closes it only after any in-flight OS read returns.
    return isWebSource(directory) ? await read() : await catalogDeadline(read(), milliseconds);
  } catch (error) {
    if (signal.aborted) throw new CatalogError("source_timeout", "The plugin source did not respond. Check the connection.");
    if (codeOf(error) === "ENOENT") throw missing;
    throw catalogError(error, isWebSource(directory) ? "Could not read the web plugin source. Check the address and connection." : undefined);
  }
}

const catalogLimit = 8 * 1024 ** 2;
export async function readCatalog(directory: string, allowMissing = false, cancellation?: AbortSignal): Promise<Catalog> {
  const raw = await readSourceText(directory, indexName, catalogLimit, cancellation).catch(error => {
    if (allowMissing && error instanceof CatalogError && error.code === "catalog_missing") return null;
    throw error;
  });
  if (raw === null) return { formatVersion: 1, plugins: [] };
  try { return catalogSchema.parse(JSON.parse(raw)); }
  catch { throw new CatalogError("invalid_catalog", "plugins.json is damaged or uses an unsupported format."); }
}

export async function readSourceAbout(directory: string, entry: CatalogEntry) {
  try {
    const raw = await readSourceText(directory, aboutName(entry.file), aboutLimit);
    const value = aboutSchema.parse(JSON.parse(raw));
    if (value.id === entry.id) return value;
  } catch (error) {
    if (error instanceof CatalogError) {
      if (error.code === "catalog_missing") return null;
      throw error;
    }
  }
  throw new CatalogError("invalid_catalog", "Invalid plugin description file.");
}

const extensionsSchema = z.object({
  formatVersion: z.literal(1),
  plugins: z.array(z.object({ file: z.string(), extensions: z.array(extension).optional() })),
});

export async function readExtensions(directory: string, catalog: Catalog) {
  try {
    const raw = await readSourceText(directory, extensionsName, extensionsLimit);
    const { plugins } = extensionsSchema.parse(JSON.parse(raw));
    const byFile = new Map(plugins.map(item => [item.file, item.extensions]));
    if (plugins.length === catalog.plugins.length && catalog.plugins.every(entry => byFile.has(entry.file))) return byFile;
  } catch { /* Optional index: a missing, unreadable or stale copy never hides the catalog. */ }
  return undefined;
}

export async function createEmptyCatalog(directory: string, name: string) {
  await catalogDeadline((async () => {
    if ((await readdir(directory)).length) {
      throw new CatalogError("source_not_empty", "Choose an empty folder to create a plugin source.");
    }
    const file = path.join(directory, indexName);
    const handle = await open(file, "wx");
    try {
      await handle.writeFile(JSON.stringify(catalogSchema.parse({ formatVersion: 1, name, plugins: [] }), null, 2) + "\n");
    } catch (error) {
      await handle.close();
      await unlink(file);
      throw error;
    }
    await handle.close();
  })());
}

export async function catalogWritable(directory: string) {
  const probe = path.join(directory, ".plugin-" + randomUUID() + ".tmp");
  try {
    await catalogDeadline((async () => {
      // Windows/SMB checks DELETE at open and removes the file on close.
      const temporary = process.platform === "win32" && "UV_FS_O_TEMPORARY" in constants
        ? Number(constants.UV_FS_O_TEMPORARY) : 0;
      const handle = await open(probe, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | temporary);
      try { await handle.close(); }
      finally { if (!temporary) await unlink(probe); }
    })());
    return true;
  } catch { return false; }
}

export async function bundleFile(directory: string, entry: CatalogEntry) {
  const file = path.join(directory, entry.file);
  try {
    const info = await catalogDeadline(lstat(file));
    if (!info.isFile()) throw new CatalogError("invalid_bundle", "The plugin bundle must be a regular file.");
    return { file, bytes: info.size };
  } catch (error) {
    if (codeOf(error) === "ENOENT") throw new CatalogError("bundle_missing", "The bundle listed in plugins.json was not found.");
    throw catalogError(error);
  }
}

/** Count and hash the bytes as they pass through the copy stream. */
async function transfer(input: string | ((signal: AbortSignal) => Promise<Readable>), output?: string, progress?: (bytes: number) => void) {
  const hash = createHash("sha256");
  const controller = new AbortController();
  let received = 0;
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new CatalogError("source_timeout", "Plugin bundle transfer stopped making progress. Check the source connection.");
  const reset = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(timeout), 30_000);
  };
  reset();
  const stopped = typeof input === "string" ? new Promise<never>((_, reject) => {
    controller.signal.addEventListener("abort", () => reject(timeout), { once: true });
  }) : undefined;
  const copy = (async () => {
    const stream = typeof input === "string" ? createReadStream(input) : await input(controller.signal);
    await pipeline(stream, new Transform({
      transform(chunk: Buffer, _encoding, done) {
        hash.update(chunk);
        received += chunk.length;
        reset();
        progress?.(received);
        done(null, chunk);
      },
    }), output ? createWriteStream(output, { flags: "wx" }) : new Writable({ write(_chunk, _encoding, done) { done(); } }),
    { signal: controller.signal });
  })();
  try {
    // Wait for the aborted HTTP stream and staging writer to close before cleanup.
    await (stopped ? Promise.race([copy, stopped]) : copy);
    return { sha256: hash.digest("hex"), bytes: received };
  } catch (error) {
    throw controller.signal.aborted ? timeout : catalogError(error,
      typeof input === "string" ? undefined : "Could not download the plugin bundle. Check the source connection.");
  } finally { clearTimeout(timer!); }
}

async function nativeFile(file: string, size: number) {
  if (/\.(?:exe|dll|node|pyd|dylib|so(?:\.\d+)*)$/i.test(file)) return true;
  // Windows does not expose executable mode bits for extensionless PE files.
  const handle = await open(file, "r");
  try {
    const header = Buffer.alloc(64);
    const { bytesRead } = await handle.read(header);
    if (bytesRead < 4) return false;
    if (header.readUInt16BE(0) === 0x4d5a) {
      if (bytesRead < header.length) return false;
      const peOffset = header.readUInt32LE(0x3c);
      if (peOffset > size - 4) return false;
      // Read the signature directly. A distant offset does not increase the read size.
      const { bytesRead: signatureSize } = await handle.read(header, 0, 4, peOffset);
      return signatureSize === 4 && header.readUInt32LE(0) === 0x00004550; // PE\0\0
    }
    const magic = header.subarray(0, 4).toString("hex");
    // Fat Mach-O and Java class files share the CAFEBABE signature.
    if (magic === "cafebabe" && path.extname(file).toLowerCase() === ".class") return false;
    return /^(?:7f454c46|feedface|cefaedfe|feedfacf|cffaedfe|cafebabe|bebafeca|cafebabf|bfbafeca)$/.test(magic);
  } finally { await handle.close(); }
}

async function inspectFiles(directory: string) {
  const files: { path: string; bytes: number }[] = [];
  const entries = ["plugin"];
  const seen = new Set<string>();
  let native = false;
  let bytes = 0;
  async function walk(parent: string) {
    for (const name of (await readdir(path.join(directory, parent))).sort()) {
      const relative = parent + "/" + name;
      const folded = relative.toLowerCase();
      if (!portablePath(relative) || seen.has(folded)) throw new CatalogError("invalid_bundle_path", "The plugin contains a filename that cannot be bundled across platforms.");
      seen.add(folded);
      const file = path.join(directory, relative);
      const info = await lstat(file);
      entries.push(relative);
      if (info.isDirectory()) await walk(relative);
      else {
        if (!info.isFile() || info.nlink > 1) throw new CatalogError("invalid_bundle", "The plugin folder must contain regular files and directories without links.");
        native ||= await nativeFile(file, info.size);
        bytes += info.size;
        files.push({ path: relative.slice("plugin/".length), bytes: info.size });
      }
    }
  }
  await walk("plugin");
  return { entries, native, fileCount: files.length, bytes, largest: files.sort((a, b) => b.bytes - a.bytes).slice(0, 5) };
}

class CatalogReplacementUnconfirmedError extends CatalogError {}

async function replaceJson(directory: string, name: string, value: unknown, limit: number) {
  const json = JSON.stringify(value, null, name === indexName ? 2 : undefined) + "\n";
  if (Buffer.byteLength(json) > limit) throw new CatalogError("invalid_catalog", name + " exceeds the size limit.");
  const temporary = path.join(directory, ".plugin-" + randomUUID() + ".tmp.json");
  try {
    await catalogDeadline(writeFile(temporary, json, { flag: "wx" }));
    try { await catalogDeadline(rename(temporary, path.join(directory, name))); }
    catch (error) {
      if (name !== indexName) throw error;
      const issue = catalogError(error);
      throw new CatalogReplacementUnconfirmedError(issue.code, "Unable to confirm that plugins.json was replaced. Check the source list before retrying. " + issue.message);
    }
  } finally {
    // Cleanup is best effort on a disconnected share, including an OS operation that settles late.
    void unlink(temporary).catch(() => {});
  }
}

const listArchives = (directory: string) => catalogDeadline(readdir(directory, { withFileTypes: true }));

// The catalog is the commit point. Before it changes, readers can safely ignore
// an extension index that names a different set of immutable bundle files.
async function publishFiles(directory: string, catalog: Catalog, next: Catalog, archives: Awaited<ReturnType<typeof listArchives>>,
  changes?: {
    entries: CatalogEntry[];
    copy: (entry: CatalogEntry, temporary: string) => Promise<unknown>;
    about: (entry: CatalogEntry) => Promise<PluginAbout | null>;
  }) {
  const referenced = new Set(catalog.plugins.map(entry => entry.file));
  const newUnreferencedFiles: string[] = [];
  const extensions = await readExtensions(directory, catalog) ?? new Map<string, string[]>();
  try {
    if (changes) for (const entry of changes.entries) {
      const created = await writePublishedBundle(directory, entry, temporary => changes.copy(entry, temporary));
      if (created && !referenced.has(entry.file)) newUnreferencedFiles.push(entry.file);
      const about = await changes.about(entry);
      if (about) {
        const name = aboutName(entry.file);
        await replaceJson(directory, name, about, aboutLimit);
        if (!referenced.has(entry.file) && !archives.some(item => item.name === name)) newUnreferencedFiles.push(name);
        extensions.set(entry.file, pluginExtensions(about.usage));
      }
    }
    const plugins = [];
    for (const entry of next.plugins) {
      // Rebuild missing rows when upgrading or repairing an old folder source.
      const known = extensions.get(entry.file);
      const about = known ? null : await readSourceAbout(directory, entry).catch(() => null);
      plugins.push({ file: entry.file, extensions: known ?? (about ? pluginExtensions(about.usage) : undefined) });
    }
    await replaceJson(directory, extensionsName, { formatVersion: 1, plugins }, extensionsLimit);
    if (next !== catalog) await replaceJson(directory, indexName, next, catalogLimit);
  } catch (error) {
    // An unconfirmed rename may already have made these files part of the catalog.
    if (!(error instanceof CatalogReplacementUnconfirmedError)) {
      await Promise.allSettled(newUnreferencedFiles.map(file => catalogDeadline(unlink(path.join(directory, file)))));
    }
    throw error;
  }
}

function isBundleFile(name: string) {
  const [id, tail, extra] = name.split("--");
  return extra === undefined && pluginId.safeParse(id).success && !!tail &&
    /^[0-9a-f]{64}\.(?:litzio-plugin\.tgz|about\.json)$/.test(tail);
}

function cleanupResult(unreferencedFiles: string[]) {
  return { unreferencedBundles: unreferencedFiles.length, unreferencedFiles };
}

async function removeFiles(directory: string, names: string[], recheckCatalog = false) {
  const candidates = await Promise.all(names.map(async name => {
    try { return (await catalogDeadline(lstat(path.join(directory, name)))).isFile() ? "file" : "blocked"; }
    catch (error) { return codeOf(error) === "ENOENT" ? "missing" : "blocked"; }
  }));
  // Finish inspecting the entire request before the final catalog read. No unlink on read failure.
  const current = recheckCatalog ? new Set((await readCatalog(directory)).plugins.flatMap(entry => [entry.file, aboutName(entry.file)])) : undefined;
  const remaining = await Promise.all(names.map(async (name, index) => {
    if (current?.has(name) || candidates[index] === "missing") return false;
    if (candidates[index] !== "file") return true;
    try {
      await catalogDeadline(unlink(path.join(directory, name)));
      return false;
    } catch (error) { return codeOf(error) !== "ENOENT"; }
  }));
  return names.filter((_, index) => remaining[index]);
}

// Only consider files observed before replacing the list, never later uploads.
async function pruneBundles(directory: string, id: string, keep: string | undefined, archives: Awaited<ReturnType<typeof listArchives>>) {
  const obsolete = archives.filter(item => item.isFile() && item.name !== keep && (!keep || item.name !== aboutName(keep)) &&
    item.name.startsWith(id + "--") && isBundleFile(item.name));
  return removeFiles(directory, obsolete.map(item => item.name));
}

export async function cleanupBundles(directory: string, files: string[]) {
  if (!files.length || files.some(name => !isBundleFile(name))) {
    throw new CatalogError("invalid_bundle_file", "Supply only plugin bundle or about filenames.");
  }
  return cleanupResult(await removeFiles(directory, [...new Set(files)], true));
}

export async function unpublishBundle(directory: string, id: string, expectedSha256?: string) {
  const catalog = await readCatalog(directory);
  const entry = catalog.plugins.find(item => item.id === id);
  if (!entry) throw new CatalogError("plugin_not_listed", "The plugin is no longer listed by this source.");
  if (expectedSha256 && entry.sha256 !== expectedSha256) {
    throw new CatalogError("source_changed", "The selected plugin bundle changed. Check the source list again.");
  }
  const archives = await listArchives(directory);
  await publishFiles(directory, catalog, { ...catalog, plugins: catalog.plugins.filter(item => item.id !== id) }, archives);
  return { entry, ...cleanupResult(await pruneBundles(directory, id, undefined, archives)) };
}

export async function publishBundle(directory: string, stage: string,
  { usage, intro, overview, ...plugin }: Pick<CatalogEntry, "id" | "name" | "description" | "version" | "icon"> & Pick<PluginAbout, "usage" | "intro" | "overview">,
  requirements: Omit<BundleRequirements, "targetPlatform"> & { targetPlatform?: string }, name?: string, onCopy?: (bytes: number, total: number) => void) {
  const catalog = await readCatalog(directory, true);
  const previous = catalog.plugins.find(item => item.id === plugin.id);
  const { entries, native, ...contents } = await inspectFiles(stage);
  const inferredPlatform = native ? process.platform + "-" + process.arch : undefined;
  const platform = requirements.targetPlatform ?? inferredPlatform ?? previous?.targetPlatform ?? "any";
  if (native && platform === "any") throw new CatalogError("invalid_platform", "Choose a target platform for the plugin's native files.");
  const metadata = metadataSchema.parse({
    formatVersion: 1, targetPlatform: platform,
    minSdkVersion: requirements.minSdkVersion ?? previous?.minSdkVersion,
    minHostVersion: requirements.minHostVersion ?? previous?.minHostVersion,
  });
  await writeFile(path.join(stage, "litzio-bundle.json"), JSON.stringify(metadata), { flag: "wx" });
  const archive = path.join(stage, "bundle.tgz");
  await c({ cwd: stage, file: archive, gzip: { portable: true }, noDirRecurse: true, noMtime: true, portable: true, strict: true }, ["litzio-bundle.json", ...entries]);
  const { sha256: digest, bytes } = await transfer(archive);
  const { formatVersion: _, ...compatibility } = metadata;
  const entry = catalogEntry.parse({ ...plugin, ...compatibility, file: fileName(plugin.id, digest), sha256: digest });
  const archives = await listArchives(directory);
  const changed = previous?.sha256 !== digest;
  const nextName = name ?? catalog.name;
  const sourceNameChanged = nextName !== catalog.name;
  onCopy?.(0, bytes);
  const next = changed || sourceNameChanged ? {
    ...catalog, name: nextName, plugins: changed ? [...catalog.plugins.filter(item => item.id !== plugin.id), entry] : catalog.plugins,
  } : catalog;
  await publishFiles(directory, catalog, next, archives, {
    entries: [entry], about: async () => ({ formatVersion: 1, id: plugin.id, usage, intro, overview }),
    copy: (_, temporary) => transfer(archive, temporary, received => onCopy?.(received, bytes)),
  });
  return {
    entry, changed, sourceName: nextName, sourceNameChanged, bytes, contents,
    ...cleanupResult(await pruneBundles(directory, entry.id, entry.file, archives)),
    warnings: contents.bytes >= 300 * 1024 ** 2 ? ["The expanded bundle exceeds 300 MiB. Review the largest files before distributing."] : [],
  };
}

async function writePublishedBundle(directory: string, entry: CatalogEntry, copy: (temporary: string) => Promise<unknown>) {
  const target = path.join(directory, entry.file);
  const temporary = path.join(directory, ".plugin-" + randomUUID() + ".tmp");
  try {
    const existing = await bundleFile(directory, entry).catch(error => {
      if (error instanceof CatalogError && error.code === "bundle_missing") return undefined;
      throw error;
    });
    if (existing) {
      if ((await transfer(target)).sha256 !== entry.sha256) throw new CatalogError("bundle_hash_mismatch", "An existing bundle has the wrong SHA-256. Check the published file.");
      return false;
    }
    await copy(temporary);
    await catalogDeadline(rename(temporary, target));
    return true;
  } finally {
    // Cleanup is best effort on a disconnected share, including an OS operation that settles late.
    void unlink(temporary).catch(() => {});
  }
}

async function copySourceBundle(directory: string, entry: CatalogEntry, archive: string, onCopy?: (bytes: number, total?: number) => void) {
  let total: number | undefined;
  let input: string | ((signal: AbortSignal) => Promise<Readable>);
  if (isWebSource(directory)) {
    input = async signal => {
      const response = await fetchSource(directory, entry.file, signal,
        new CatalogError("bundle_missing", "The bundle listed in plugins.json was not found."));
      if (!response.headers.has("content-encoding") && response.headers.has("content-length")) {
        const length = Number(response.headers.get("content-length"));
        if (Number.isSafeInteger(length) && length >= 0) total = length;
      }
      onCopy?.(0, total);
      // DOM fetch and Node streams describe the same runtime stream with different types.
      return Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]);
    };
  } else {
    const bundle = await bundleFile(directory, entry);
    input = bundle.file;
    total = bundle.bytes;
    onCopy?.(0, total);
  }
  if ((await transfer(input, archive, received => onCopy?.(received, total))).sha256 !== entry.sha256) {
    throw new CatalogError("bundle_hash_mismatch", "The plugin bundle SHA-256 differs from plugins.json.");
  }
}

export async function mirrorBundles(origin: string, directory: string, ids: string[] | "all") {
  const catalog = await readCatalog(directory);
  const official = await readCatalog(origin);
  const officialEntries = new Map(official.plugins.map(entry => [entry.id, entry]));
  const entries = ids === "all" ? official.plugins : [...new Set(ids)].map(id => {
    const entry = officialEntries.get(id);
    if (!entry) throw new CatalogError("plugin_not_listed", "The plugin is no longer listed by the official source.");
    return entry;
  });
  if (!entries.length) return { entries, importedIds: [], sourceName: catalog.name, ...cleanupResult([]) };

  const archives = await listArchives(directory);
  const remaining = new Map(entries.map(entry => [entry.id, entry]));
  const plugins = catalog.plugins.map(entry => {
    const replacement = remaining.get(entry.id);
    remaining.delete(entry.id);
    return replacement ?? entry;
  });
  plugins.push(...remaining.values());

  await publishFiles(directory, catalog, { ...catalog, plugins }, archives, {
    entries, copy: (entry, temporary) => copySourceBundle(origin, entry, temporary),
    about: entry => readSourceAbout(origin, entry),
  });

  const files: string[] = [];
  for (const entry of entries) {
    files.push(...await pruneBundles(directory, entry.id, entry.file, archives));
  }
  return { entries, importedIds: entries.map(entry => entry.id), sourceName: catalog.name, ...cleanupResult(files) };
}

export async function stageBundle(directory: string, entry: CatalogEntry, stage: string, onCopy?: (bytes: number, total?: number) => void) {
  const archive = path.join(stage, "bundle.tgz");
  await copySourceBundle(directory, entry, archive, onCopy);
  const directories = new Set<string>();
  const files = new Set<string>();
  let invalid = false;
  try {
    const extract = x({ cwd: stage, strict: true, filter(name, item) {
      const type = "type" in item ? item.type : undefined;
      const directory = type === "Directory";
      const clean = name.replace(/\/$/, "");
      const key = clean.toLowerCase();
      const parent = clean.slice(0, clean.lastIndexOf("/"));
      if ((!directory && type !== "File" && type !== "OldFile") || !portablePath(clean) || files.has(key) ||
          !(clean === "litzio-bundle.json" && !directory || clean === "plugin" && directory || clean.startsWith("plugin/") && directories.has(parent))) {
        invalid = true;
        return false;
      }
      files.add(key);
      if (directory) directories.add(clean);
      return true;
    } });
    extract.on("ignoredEntry", () => { invalid = true; });
    await pipeline(createReadStream(archive), extract);
    if (invalid || !files.has("litzio-bundle.json") || !directories.has("plugin")) throw new Error("Invalid layout");
    const metadata = metadataSchema.parse(JSON.parse(await readFile(path.join(stage, "litzio-bundle.json"), "utf8")));
    if (metadata.targetPlatform !== entry.targetPlatform || metadata.minHostVersion !== entry.minHostVersion || metadata.minSdkVersion !== entry.minSdkVersion) throw new Error("Metadata differs");
  } catch { throw new CatalogError("invalid_bundle", "The bundle layout or metadata does not match the plugin source."); }
  return path.join(stage, "plugin");
}

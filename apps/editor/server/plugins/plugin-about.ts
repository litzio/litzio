import { isUtf8 } from "node:buffer";
import { lstat, readdir } from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import type { PluginManifest } from "@litzio/plugin-sdk";
import { z } from "zod";
import { overviewImageFile, parseOverview } from "../../shared/plugin-overview.ts";
import { validateImage } from "../image-validation.ts";
import { portablePath } from "./plugin-path.ts";

const introFile = "litzio-intro.json";
const imageLimit = 300 * 1024;
const totalLimit = 1024 * 1024;
const line = (limit: number) => z.string().refine(value =>
  !!value.trim() && !/[\x00-\x1f\x7f\u2028\u2029]/.test(value) && [...value].length <= limit,
  "Expected a non-empty line of at most " + limit + " characters");
const description = {
  summary: line(200),
  features: z.array(line(200)).min(1).max(6),
  notes: z.array(line(200)).max(4).default([]),
};
const caption = line(100);
const introSchema = z.strictObject({
  formatVersion: z.literal(1), ...description,
  images: z.array(z.strictObject({ file: z.string(), caption })).max(4).default([]),
});

// Project only display fields. Never transfer settings values, schema defaults, or entry paths.
export const extension = z.string().regex(/^(?:\.[a-z0-9]+)+$/);
const field = { id: z.string(), title: z.string(), description: z.string().optional() };
const usageSchema = z.object({
  screens: z.array(z.object({ id: z.string(), title: z.string(), primary: z.boolean() })),
  fileActions: z.array(z.object({
    id: z.string(), label: z.string(), extensions: z.array(extension), screenId: z.string(), openByDefault: z.boolean(),
  })),
  timeseriesReaders: z.array(z.object({
    operation: z.string(), title: z.string(), extensions: z.array(extension), definitionExtension: extension.optional(),
  })),
  settings: z.array(z.object(field)),
  secrets: z.array(z.object({ ...field, required: z.boolean() })),
});
type Usage = z.infer<typeof usageSchema>;

export function pluginUsage(manifest: PluginManifest): Usage {
  const settings = Object.entries(manifest.settingsSchema.properties ?? {}).map(([id, value]) => {
    const property = value as { title?: string; description?: string };
    return { id, title: property.title ?? id, ...(property.description !== undefined && { description: property.description }) };
  });
  const { operations, timeseriesReaders } = manifest.contributes;
  const readers = timeseriesReaders.map(reader => ({
    ...reader, title: operations.find(op => op.id === reader.operation)!.title,
  }));
  return usageSchema.parse({ ...manifest.contributes, timeseriesReaders: readers, settings, secrets: manifest.secrets });
}

export function pluginExtensions({ fileActions, timeseriesReaders }: { fileActions: { extensions: string[] }[]; timeseriesReaders: { extensions: string[] }[] }) {
  return [...new Set([...fileActions, ...timeseriesReaders].flatMap(item => item.extensions))];
}

const mimeType = z.enum(["image/png", "image/jpeg", "image/webp"]);
const imageSchema = z.object({ caption, mime: mimeType, base64: z.string().max(4 * Math.ceil(imageLimit / 3)) });
const displayIntro = z.object({ ...description, images: z.array(imageSchema).max(4) });
export const legacyAboutSchema = z.object({
  formatVersion: z.literal(1), id: z.string(), usage: usageSchema,
  intro: displayIntro.nullable().default(null),
}).superRefine(({ intro }, ctx) => {
  let total = 0;
  for (const [index, image] of (intro?.images ?? []).entries()) {
    const bytes = Buffer.from(image.base64, "base64");
    total += bytes.length;
    try {
      if (bytes.toString("base64") !== image.base64 || total > totalLimit) throw new Error();
      validateImage(image.mime, bytes, imageLimit);
    } catch { ctx.addIssue({ code: "custom", path: ["intro", "images", index], message: "Invalid image" }); }
  }
});

const overviewFile = "OVERVIEW.md";
const readmeFile = "README.md";
export const aboutLimit = 2 * 1024 ** 2;
const markdownLimit = 256 * 1024;
const maxImages = 20;
const overviewImage = z.union([
  z.object({ file: z.string(), introIndex: z.number().int().nonnegative() }),
  imageSchema.omit({ caption: true }).extend({ file: z.string() }),
]);

function imageMime(file: string) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
}

export const aboutSchema = legacyAboutSchema.safeExtend({
  overview: z.object({
    source: z.enum(["overview", "readme"]),
    markdown: z.string().refine(value => Buffer.byteLength(value) <= markdownLimit),
    images: z.array(overviewImage).max(maxImages),
  }).optional(),
}).superRefine(({ intro, overview }, ctx) => {
  if (!overview) return;
  const seen = new Set<string>();
  let total = 0;
  for (const [index, item] of overview.images.entries()) {
    const image = "introIndex" in item ? intro?.images[item.introIndex] : item;
    try {
      if (!image || !portablePath(item.file) || seen.has(item.file) || imageMime(item.file) !== image.mime) throw new Error();
      seen.add(item.file);
      const bytes = Buffer.from(image.base64, "base64");
      total += bytes.length;
      if (bytes.toString("base64") !== image.base64 || total > totalLimit) throw new Error();
      validateImage(image.mime, bytes, imageLimit);
    } catch { ctx.addIssue({ code: "custom", path: ["overview", "images", index], message: "Invalid image" }); }
  }
});
export type PluginAbout = z.infer<typeof aboutSchema>;

export class IntroError extends Error {
  constructor(readonly field: string, readonly detail: string, readonly line: number | null = null, readonly column: number | null = null, readonly file = introFile) {
    super(file + " " + field + (line ? " (line " + line + " column " + column + ")" : "") + ": " + detail);
  }
}

async function readLocal(directory: string, file: string, limit: number, field: string) {
  if (!portablePath(file)) {
    throw new IntroError(field, "Expected a relative path inside the plugin folder with / separators.");
  }
  let target = directory;
  const parts = file.split("/");
  try {
    for (const [index, part] of parts.entries()) {
      target = path.join(target, part);
      const info = await lstat(target);
      if (index < parts.length - 1 ? !info.isDirectory() : !info.isFile() || info.nlink !== 1) {
        throw new IntroError(field, "Links and special files are not allowed.");
      }
    }
    const chunks: Buffer[] = [];
    for await (const chunk of createReadStream(target, { end: limit })) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    if (bytes.length > limit) {
      const detail = "File exceeds " + limit + " bytes.";
      if (file === overviewFile) throw new IntroError(field, detail, bytes.subarray(0, limit).toString("latin1").split(/\r\n?|\n/).length, 1, file);
      throw new IntroError(field, detail);
    }
    return bytes;
  } catch (error) {
    if (error instanceof IntroError) throw error;
    throw new IntroError(field, "Expected a readable file in the plugin folder.");
  }
}

async function readImage(directory: string, file: string, field: string) {
  const mime = imageMime(file);
  if (!mime || !portablePath(file)) throw new IntroError(field, "Expected a relative PNG, JPEG or WebP path inside the plugin folder.");
  const data = await readLocal(directory, file, imageLimit, field);
  try { validateImage(mime, data, imageLimit); }
  catch { throw new IntroError(field, "Image contents must match the file extension."); }
  return { mime, base64: data.toString("base64") } as const;
}

async function readPluginIntro(directory: string): Promise<PluginAbout["intro"]> {
  const bytes = await readLocal(directory, introFile, 64 * 1024, "$");
  let source: string;
  try { source = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw new IntroError("$", "Expected UTF-8 text."); }
  let input: unknown;
  try { input = JSON.parse(source); }
  catch (error) {
    // V8 sometimes quotes input instead of giving an offset. Never echo it or guess between occurrences.
    const message = (error as Error).message;
    const position = /at position (\d+) \(line \d+ column \d+\)$/.exec(message);
    const token = /^Unexpected token '(.)'/.exec(message)?.[1];
    const offset = position ? Number(position[1]) : message.startsWith("Unexpected end of JSON") ? source.length
      : token && source.indexOf(token) === source.lastIndexOf(token) ? source.indexOf(token) : -1;
    if (offset < 0) throw new IntroError("$", "Invalid JSON syntax.");
    const lines = source.slice(0, offset).split("\n");
    throw new IntroError("$", "Invalid JSON syntax.", lines.length, lines.at(-1)!.length + 1);
  }
  const parsed = introSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const field = issue.path.map(part => typeof part === "number" ? "[" + part + "]" : "." + String(part)).join("");
    throw new IntroError(field.slice(1) || "$", issue.code === "unrecognized_keys" ? "Unexpected field." : issue.message);
  }
  const { summary, features, notes } = parsed.data;
  const images: z.infer<typeof imageSchema>[] = [];
  let total = 0;
  for (const [index, { file, caption }] of parsed.data.images.entries()) {
    const field = "images[" + index + "].file";
    const image = await readImage(directory, file, field);
    total += Buffer.byteLength(image.base64, "base64");
    if (total > totalLimit) throw new IntroError(field, "Images exceed 1 MiB in total.");
    images.push({ caption, ...image });
  }
  return { summary, features, notes, images };
}

type Overview = NonNullable<PluginAbout["overview"]>;

function* imageReferences(markdown: string) {
  const { tokens } = parseOverview(markdown);
  let line = 1;
  for (const block of tokens) {
    if (block.map) line = block.map[0] + 1;
    for (const child of block.children ?? []) {
      if (child.type === "softbreak" || child.type === "hardbreak") line++;
      if (child.type === "image") yield { file: overviewImageFile(child.attrGet("src") ?? ""), line };
    }
  }
}

async function readOverview(directory: string, source: Overview["source"], intro: PluginAbout["intro"]): Promise<Overview> {
  const name = source === "overview" ? overviewFile : readmeFile;
  const fail = (message: string, line: number) => new IntroError("$", message, line, 1, name);
  const bytes = await readLocal(directory, name, markdownLimit, "$");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let markdown: string;
  try { markdown = decoder.decode(bytes); }
  catch {
    const line = bytes.toString("latin1").split(/\r\n?|\n/).findIndex(text => !isUtf8(Buffer.from(text, "latin1")));
    throw fail("Expected UTF-8 text.", line + 1);
  }
  const images: Overview["images"] = [];
  const seen = new Set<string>();
  let total = 0;
  for (const { file, line } of imageReferences(markdown)) {
    if (seen.has(file)) continue;
    if (seen.size === maxImages) {
      if (source === "readme") break;
      throw fail("Use at most 20 images.", line);
    }
    seen.add(file);
    try {
      const { mime, base64 } = await readImage(directory, file, "$");
      const size = Buffer.byteLength(base64, "base64");
      if (total + size > totalLimit) throw fail("Images exceed 1 MiB in total.", line);
      total += size;
      const introIndex = intro?.images.findIndex(image => image.base64 === base64) ?? -1;
      images.push(introIndex < 0 ? { file, mime, base64 } : { file, introIndex });
    } catch (error) {
      if (source === "readme") continue;
      if (error instanceof IntroError) throw fail(error.detail, line);
      throw error;
    }
  }
  return { source, markdown, images };
}

export async function readPluginDescription(directory: string, installed = false) {
  // lstat alone would also accept case variants on Windows.
  const names = await readdir(directory);
  const intro = names.includes(introFile) ? await readPluginIntro(directory).catch(error => {
    if (!installed) throw error;
    return null;
  }) : null;
  let overview: Overview | undefined;
  if (names.includes(overviewFile)) {
    try { overview = await readOverview(directory, "overview", intro); }
    catch (error) {
      if (!installed) {
        if (error instanceof IntroError && error.file === overviewFile) throw error;
        throw new IntroError("$", error instanceof IntroError ? error.detail : "Cannot read Markdown.", 1, 1, overviewFile);
      }
    }
  }
  if (!overview && !intro && names.includes(readmeFile)) {
    overview = await readOverview(directory, "readme", null).catch(() => undefined);
  }
  return { intro, ...(overview && { overview }) };
}

export function pluginAbout(manifest: PluginManifest, description: Pick<PluginAbout, "intro" | "overview">) {
  const about = { id: manifest.id, usage: pluginUsage(manifest), ...description };
  if (about.overview && Buffer.byteLength(JSON.stringify({ formatVersion: 1, ...about })) + 1 > aboutLimit) {
    if (about.overview.source === "overview") throw new IntroError("$", "Plugin description exceeds 2 MiB.", 1, 1, overviewFile);
    delete about.overview;
  }
  return about;
}

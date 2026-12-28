import { lstat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import type { PluginManifest } from "@litzio/plugin-sdk";
import { z } from "zod";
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
export const aboutSchema = z.object({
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
export type PluginAbout = z.infer<typeof aboutSchema>;

export class IntroError extends Error {
  constructor(readonly field: string, detail: string, readonly line: number | null = null, readonly column: number | null = null) {
    super(introFile + " " + field + (line ? " (line " + line + " column " + column + ")" : "") + ": " + detail);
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
    if (bytes.length > limit) throw new IntroError(field, "File exceeds " + limit + " bytes.");
    return bytes;
  } catch (error) {
    if (error instanceof IntroError) throw error;
    if (file === introFile && (error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new IntroError(field, "Expected a readable file in the plugin folder.");
  }
}

export async function readPluginIntro(directory: string): Promise<PluginAbout["intro"]> {
  const bytes = await readLocal(directory, introFile, 64 * 1024, "$");
  if (!bytes) return null;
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
    const ext = path.extname(file).toLowerCase();
    const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
    if (!/^\.(png|webp|jpe?g)$/.test(ext)) throw new IntroError(field, "Expected PNG, JPEG or WebP.");
    const data = (await readLocal(directory, file, imageLimit, field))!;
    total += data.length;
    if (total > totalLimit) throw new IntroError(field, "Images exceed 1 MiB in total.");
    try { validateImage(mime, data, imageLimit); }
    catch { throw new IntroError(field, "Image contents must match the file extension."); }
    images.push({ caption, mime, base64: data.toString("base64") });
  }
  return { summary, features, notes, images };
}

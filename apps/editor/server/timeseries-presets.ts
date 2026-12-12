import { lstatSync, mkdirSync, readdirSync, readFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import { commitFile, createFile, decodeUtf8, textRevision } from "@litzio/file-commit";
import { z } from "zod";
import { defaultAxis, SeriesError } from "./timeseries-cache.ts";

const name = z.string().refine(value =>
  value.length > 0 && value === value.trim() && !value.endsWith(".") && !value.includes("..") &&
  !/[<>:"/\\|?*\u0000-\u001f\uD800-\uDFFF]/u.test(value) &&
  !/^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i.test(value));
const column = z.string().refine(value => !!value.trim());
const layout = z.strictObject({
  timeColumn: column.optional(),
  graphs: z.array(z.strictObject({
    signals: z.array(column).min(1),
    y: z.tuple([z.number(), z.number()]).refine(([low, high]) => low < high).optional(),
  })).min(1),
  collapsed: z.array(z.enum(["signals", "table"])).refine(items => new Set(items).size === items.length).optional(),
});

const request = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("preset-save"), name, preset: layout, overwrite: z.boolean().optional() }),
  z.strictObject({ action: z.literal("preset-delete"), name }),
  z.strictObject({ action: z.literal("preset-list"), path: column, timeColumn: column.optional(), name: name.optional() }),
]);

export function presetRequest(input: unknown) {
  const parsed = request.safeParse(input);
  if (!parsed.success) throw new SeriesError("request", "프리셋 이름과 배치, 요청 항목을 확인하세요.");
  return parsed.data;
}

function directoryExists(directory: string) {
  const stat = lstatSync(directory, { throwIfNoEntry: false });
  if (stat && !stat.isDirectory()) throw new SeriesError("preset", "프리셋 폴더를 확인하세요.");
  return !!stat;
}

function target(directory: string, name: string) {
  const file = path.join(directory, name + ".json");
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) throw new SeriesError("preset", "일반 프리셋 파일만 사용할 수 있습니다.");
  return { file, exists: !!stat };
}

export function changePreset(directory: string, r: Exclude<z.infer<typeof request>, { action: "preset-list" }>) {
  if (!directoryExists(directory) && r.action === "preset-save") mkdirSync(directory, { recursive: true });
  const { file, exists } = target(directory, r.name);
  if (r.action === "preset-delete") {
    if (!exists) throw new SeriesError("preset", "삭제할 프리셋이 없습니다.");
    unlinkSync(file);
    return { name: r.name };
  }
  const text = JSON.stringify(r.preset, null, 2) + "\n";
  if (exists) {
    if (!r.overwrite) throw new SeriesError("preset", "같은 이름의 프리셋이 있습니다. 덮어쓰기를 확인하세요.");
    commitFile(file, text, textRevision(decodeUtf8(readFileSync(file))));
  } else {
    createFile(file, text);
  }
  return { name: r.name, path: file, revision: textRevision(text) };
}

function readPreset(directory: string, name: string) {
  const { file, exists } = target(directory, name);
  if (!exists) throw new SeriesError("preset", "조회할 프리셋이 없습니다.");
  const bytes = readFileSync(file);
  try {
    const text = decodeUtf8(bytes);
    return { preset: layout.parse(JSON.parse(text)), revision: textRevision(text) };
  } catch {
    throw new SeriesError("preset", "저장된 프리셋의 형식을 확인하세요.");
  }
}

export function listPresets(directory: string, columns: string[], selected?: string) {
  const exists = directoryExists(directory);
  const invalid: string[] = [];
  if (!exists && !selected) return { candidates: [], invalid };
  const names = selected ? [selected] : readdirSync(directory).filter(file => file.endsWith(".json"))
    .map(file => file.slice(0, -5)).filter(value => name.safeParse(value).success).sort();
  const available = new Set(columns);
  const fallback = columns[defaultAxis(columns)];
  const candidates = [];
  for (const name of names) {
    let entry;
    try {
      entry = readPreset(directory, name);
    } catch (error) {
      if (selected || !(error instanceof SeriesError) || error.code !== "preset") throw error;
      invalid.push(name);
      continue;
    }
    const { preset, revision } = entry;
    const axis = preset.timeColumn ?? fallback;
    const matched: string[] = [], missing: string[] = [];
    for (const signal of new Set(preset.graphs.flatMap(graph => graph.signals))) {
      (signal !== axis && available.has(signal) ? matched : missing).push(signal);
    }
    const reason = !available.has(axis) ? "missing-axis" : !matched.length ? "no-match" : undefined;
    if (reason) {
      if (selected) return { candidates: [], reason, matched, missing, revision };
      continue;
    }
    const ratio = matched.length / (matched.length + missing.length);
    candidates.push({ source: "user", name, preset, revision, matched, missing, ratio });
  }
  candidates.sort((a, b) => b.ratio - a.ratio);
  return selected ? { candidates } : { candidates, invalid };
}

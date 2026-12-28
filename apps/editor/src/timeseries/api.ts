import type { TimeseriesPreset as Preset } from "@litzio/plugin-sdk";
import type { HostClient } from "../host-client.ts";
import { exclusive, type Range } from "./geometry.ts";

export type Point = { time: number; value: number; gap?: boolean };
export type Trace = { name: string; columns: { pixel: number; gapBefore?: boolean; gapInside?: boolean; first: Point; last: Point; min: Point; max: Point }[];
  // The samples just outside the interval, absent where a missing sample or the end of the recording separates them.
  before?: Point; after?: Point };
export type Signal = { name: string; kind: "analog" | "step" | "digital"; unit?: string };
type Stat = number | string | null;
export type Measurement = { name: string; count: number; mean: Stat; rms: Stat; min: Stat; max: Stat };
export type Csv = NonNullable<Preset["csv"]>;
export type Reading = Pick<Preset, "csv" | "timeColumn">;
export type Preview = {
  preview: { row: number; text: string }[];
  candidates: (Csv & { names: string[]; timeColumns: string[] })[];
};
export type Info = {
  csv?: Csv;
  reader?: string;
  definition?: string;
  remembered?: boolean;
  definitionWarning?: "invalid-json";
  readerTitle?: string;
  reading?: Reading;
  preset?: Preset;
  timeColumn?: string;
  excluded?: ({ name: string; reason: "empty" } | { name: string; reason: "text"; row: number })[];
  receipt: { path: string; revision: string; sourceStamp: string; definitionRevision?: string };
  conversion: { state: "partial" | "ready"; bytes?: number; size?: number };
  groups: { name?: string; axis: { name: string; start: number; end: number }; signals: Signal[] }[];
};
export type Source = { client: HostClient; path: string; reader?: string; definition?: string } & Reading;
export type Reader = { operation: string; title: string; pluginName: string; depth: number; definitionExtension?: string };
export async function readers(source: Source, rememberedOnly = false): Promise<Reader[]> {
  return (await request(source, { action: "readers", path: source.path, ...(rememberedOnly && { rememberedOnly }) })).readers;
}

export function memory(source: Source, mode: "get" | "delete"): Promise<{ definition?: string; candidate?: string; reason?: string }> {
  return request(source, { action: "definition", mode, path: source.path, reader: source.reader });
}

function target({ path, reader, definition, csv, timeColumn }: Source) {
  return { path, reader, definition, csv, timeColumn };
}
export class QueryError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details?: Preview,
  ) {
    super(message);
  }
}

async function request({ client }: Source, body: object, signal?: AbortSignal) {
  const response = await client.request("/api/timeseries", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const result = await response.json();
  client.assertCurrent();
  if (!response.ok) {
    const fallback = result.code === "csv" || result.code === "time" ? "" : response.statusText;
    throw new QueryError(result.code, result.error ?? fallback, result.preview && result.candidates ? result : undefined);
  }
  return result;
}

export function info(source: Source, signal?: AbortSignal): Promise<Info> {
  return request(source, { action: "info", ...target(source), remember: source.reader ? false : undefined }, signal);
}

// Only an Explorer relocation can change the requested path of an open viewer.
export function checkInput(previous: Info, next: Info, path: string) {
  const before = previous.receipt, after = next.receipt;
  const sameFile = before.path === path ? before.revision === after.revision
    : !!before.sourceStamp && before.sourceStamp === after.sourceStamp;
  if (after.path !== path || !sameFile || before.definitionRevision !== after.definitionRevision) {
    throw new QueryError("changed", "changed");
  }
}

export async function inspect(source: Source, preview = false): Promise<Info | Preview> {
  if (source.reader) return request(source, { action: "info", path: source.path, reader: source.reader, definition: source.definition });
  try {
    return await request(source, { action: "info", path: source.path, preview });
  } catch (error) {
    if (error instanceof QueryError && error.code === "settings" && error.details?.candidates.length) return error.details;
    throw error;
  }
}

export async function query(
  source: Source,
  initial: Info,
  signals: string[],
  [start, end]: Range,
  width: number | undefined,
  signal: AbortSignal,
) {
  const result = await request(
    source,
    { ...target(source), remember: source.reader ? false : undefined, action: width ? "view" : "measure", signals, start, end: exclusive(end), width },
    signal,
  );
  if (result.receipt.revision !== initial.receipt.revision || result.receipt.definitionRevision !== initial.receipt.definitionRevision) throw new QueryError("changed", "changed");
  return result.groups.flatMap((group: { data: (Trace | Measurement)[] }) => group.data);
}

export type { Preset };

export function displayName(name: string, names?: Preset["displayNames"], fallback = name) {
  return names && Object.hasOwn(names, name) ? names[name]! : fallback;
}

/** Names a signal unambiguously in titles and accessible names. */
export function fullName(name: string, names?: Preset["displayNames"]) {
  const label = displayName(name, names);
  return label === name ? name : label + " · " + name;
}

export function selectedNames(selected: string[], names?: Preset["displayNames"]) {
  if (!names) return;
  const active = new Set(selected);
  const entries = Object.entries(names).filter(([name]) => active.has(name));
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export function presetNames(preset?: Preset) {
  return preset && selectedNames(preset.graphs.flatMap(g => g.signals), preset.displayNames);
}
export type Candidate = (
  | { source: "user" }
  | { source: "plugin"; plugin: string; pluginName: string; id: string; label: string }
) & { name: string; preset: Preset; matched: string[]; missing: string[] };
export type PresetList = { candidates: Candidate[]; invalid: string[]; receipt: Pick<Info["receipt"], "revision"> };

export type SavedReading = Reading & { name: string; label?: string; pluginName?: string; csv: Csv };

export function readings(source: Source, signal: AbortSignal): Promise<{ readings: SavedReading[] }> {
  return request(source, { action: "preset-list" }, signal);
}

export function listPresets(source: Source, signal?: AbortSignal, name?: string): Promise<PresetList> {
  return request(source, { action: "preset-list", name, ...target(source) }, signal);
}

export function savePreset(source: Source, name: string, preset: Preset, overwrite?: boolean) {
  return request(source, { action: "preset-save", name, preset, overwrite });
}

export function deletePreset(source: Source, name: string) {
  return request(source, { action: "preset-delete", name });
}

export function matchingLayout({ preset, matched }: Candidate) {
  const available = new Set(matched);
  const graphs = preset.graphs.map(g => ({ ...g, signals: g.signals.filter(s => available.has(s)) }))
    .filter(g => g.signals.length);
  return { ...preset, graphs };
}

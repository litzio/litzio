import type { TimeseriesPreset as Preset } from "@litzio/plugin-sdk";
import type { HostClient } from "../host-client.ts";
import { exclusive, type Range } from "./geometry.ts";

export type Point = { time: number; value: number; gap?: boolean };
export type Trace = { name: string; columns: { pixel: number; gapBefore?: boolean; gapInside?: boolean; first: Point; last: Point; min: Point; max: Point }[] };
type Stat = number | string | null;
export type Measurement = { name: string; count: number; mean: Stat; rms: Stat; min: Stat; max: Stat };
export type Csv = NonNullable<Preset["csv"]>;
export type Reading = Pick<Preset, "csv" | "timeColumn">;
export type Preview = {
  preview: { row: number; text: string }[];
  candidates: (Csv & { names: string[]; timeColumns: string[] })[];
};
export type Info = {
  csv: Csv;
  timeColumn?: string;
  excluded: ({ name: string; reason: "empty" } | { name: string; reason: "text"; row: number })[];
  receipt: { revision: string };
  conversion: { state: "partial" | "ready"; bytes: number; size: number };
  groups: [{ axis: { name: string; start: number; end: number }; signals: { name: string }[] }];
};
export type Source = { client: HostClient; path: string } & Reading;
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
  if (!response.ok) throw new QueryError(result.code, result.error ?? response.statusText, result.candidates?.length ? result : undefined);
  return result;
}

export function info(source: Source, signal?: AbortSignal): Promise<Info> {
  return request(source, { action: "info", path: source.path, csv: source.csv, timeColumn: source.timeColumn }, signal);
}

export async function inspect(source: Source, preview = false): Promise<Info | Preview> {
  try {
    return await request(source, { action: "info", path: source.path, preview });
  } catch (error) {
    if (error instanceof QueryError && error.code === "settings" && error.details) return error.details;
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
    { path: source.path, action: width ? "view" : "measure", signals, start, end: exclusive(end), csv: source.csv, timeColumn: source.timeColumn, width },
    signal,
  );
  if (result.receipt.revision !== initial.receipt.revision) throw new QueryError("changed", "changed");
  return result.groups[0].data;
}

export type { Preset };
export type Candidate = (
  | { source: "user" }
  | { source: "plugin"; plugin: string; pluginName: string; id: string; label: string }
) & { name: string; preset: Preset; matched: string[]; missing: string[] };
export type PresetList = { candidates: Candidate[]; invalid: string[]; receipt: Info["receipt"] };

export type SavedReading = Reading & { name: string; label?: string; pluginName?: string; csv: Csv };

export function readings(source: Source, signal: AbortSignal): Promise<{ readings: SavedReading[] }> {
  return request(source, { action: "preset-list" }, signal);
}

export function listPresets(source: Source, signal?: AbortSignal, name?: string): Promise<PresetList> {
  return request(source, { action: "preset-list", name, csv: source.csv, path: source.path, timeColumn: source.timeColumn }, signal);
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

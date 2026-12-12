import type { HostClient } from "../host-client.ts";
import { exclusive, type Range } from "./geometry.ts";

export type Point = { time: number; value: number };
export type Trace = { name: string; columns: { pixel: number; first: Point; last: Point; min: Point; max: Point }[] };
type Stat = number | string | null;
export type Measurement = { name: string; count: number; mean: Stat; rms: Stat; min: Stat; max: Stat };
export type Info = {
  receipt: { revision: string };
  conversion: { state: "partial" | "ready"; bytes: number; size: number };
  groups: [{ axis: { name: string; start: number; end: number }; signals: { name: string }[] }];
};
export type Source = { client: HostClient; path: string; timeColumn?: string };
export class QueryError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function request({ client, path }: Source, body: object, signal?: AbortSignal) {
  const response = await client.request("/api/timeseries", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, ...body }),
    signal,
  });
  const result = await response.json();
  client.assertCurrent();
  if (!response.ok) throw new QueryError(result.code, result.error ?? response.statusText);
  return result;
}

export function info(source: Source, timeColumn?: string, signal?: AbortSignal): Promise<Info> {
  return request(source, { action: "info", timeColumn }, signal);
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
    { action: width ? "view" : "measure", signals, start, end: exclusive(end), timeColumn: source.timeColumn, width },
    signal,
  );
  if (result.receipt.revision !== initial.receipt.revision) throw new QueryError("changed", "changed");
  return result.groups[0].data;
}

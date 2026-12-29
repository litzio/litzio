import { randomUUID } from "node:crypto";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { DuckDBConnection } from "@duckdb/node-api";
import { TIMESERIES_BATCH_LIMITS, type TimeseriesBatch, type TimeseriesGroup } from "@litzio/plugin-sdk";
import { z } from "zod";
import type { PluginHost } from "./plugins/plugin-host.ts";
import { remove, saveManifest, writeSamples, type PartRange } from "./timeseries-convert.ts";
import { SeriesError } from "./timeseries-csv.ts";

export type Reader = Awaited<ReturnType<PluginHost["timeseriesReaders"]>>[number];
export type ReaderInput = { reader: Reader; file: string; definition?: string; definitionRevision?: string };
type Group = TimeseriesGroup & { indices: number[]; ranges: PartRange[]; start?: number; end?: number };
export type ReaderSnapshot = { id: string; parts: number; ready: boolean; groups: Group[] };

const name = z.string().refine(value => !!value.trim());
const singleLine = name.refine(value => !/[\r\n\v\f\u0085\u2028\u2029]/u.test(value));
const groupsSchema = z.array(z.strictObject({
  name: singleLine.optional(),
  parent: singleLine.optional(),
  axis: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("explicit"), name }),
    z.strictObject({ kind: z.literal("uniform"), start: z.number(), interval: z.number().positive() }),
  ]),
  signals: z.array(z.strictObject({
    name, kind: z.enum(["analog", "step", "digital"]), unit: z.string().optional(), description: z.string().optional(),
    valueNames: z.array(z.strictObject({ value: z.number(), name: singleLine })).optional(),
  }).refine(({ kind, valueNames }) => !valueNames ||
    (kind !== "analog" && new Set(valueNames.map(entry => entry.value)).size === valueNames.length))).min(1),
})).min(1);

function invalid() { return new SeriesError("reader", "해석기의 묶음 설명, 표본 또는 시간 순서를 확인하세요."); }

export async function convertReader(connect: () => Promise<DuckDBConnection>, input: ReaderInput, dir: string,
  key: string, id: string, verify: () => void, publish: (snapshot: ReaderSnapshot) => void, remember?: () => void) {
  const { reader, file, definition } = input;
  const { DuckDBDataChunk, DOUBLE } = (await import("@duckdb/node-api")).default;
  const c = await connect();
  const job = randomUUID();
  let parts = 0;
  let groups: Group[] = [];
  const buffers: { rows: TimeseriesBatch["rows"]; count: number; last?: number }[] = [];
  const snapshot = (ready: boolean) => ({ id, parts, ready, groups: groups.slice() });

  async function flush(index: number) {
    const { rows } = buffers[index];
    if (!rows.length) return;
    const group = groups[index];
    const types = rows[0].map(() => DOUBLE);
    await c.run(`CREATE OR REPLACE TEMP TABLE samples (${types.map((_, i) => "c" + i + " DOUBLE")})`);
    const appender = await c.createAppender("samples");
    try {
      for (let i = 0; i < rows.length; i += 2048) {
        const chunk = DuckDBDataChunk.create(types);
        chunk.setRows(rows.slice(i, i + 2048));
        appender.appendDataChunk(chunk);
      }
    } finally { appender.closeSync(); }
    await writeSamples(c, path.join(dir, id + "-" + (parts + 1) + ".parquet"));
    verify();
    const start = rows[0][0]!, end = rows.at(-1)![0]!;
    groups[index] = { ...group, indices: [...group.indices, parts++], ranges: [...group.ranges, [start, end]],
      start: group.start ?? start, end };
    rows.length = 0;
    publish(snapshot(false));
  }

  async function append(batch: TimeseriesBatch) {
    verify();
    if (!batch || !Number.isSafeInteger(batch.group) || !Array.isArray(batch.rows) ||
        !batch.rows.length || batch.rows.length > TIMESERIES_BATCH_LIMITS.rows) throw invalid();
    if (!groups.length) {
      const parsed = groupsSchema.safeParse(batch.groups);
      if (!parsed.success) throw invalid();
      const names = parsed.data.flatMap(g => g.signals.map(s => s.name));
      if (new Set(names).size !== names.length) throw invalid();
      groups = parsed.data.map(g => ({ ...g, indices: [], ranges: [] }));
      for (const _ of groups) buffers.push({ rows: [], count: 0 });
    } else if (batch.groups !== undefined) throw invalid();
    const group = groups[batch.group], buffer = buffers[batch.group];
    if (!group) throw invalid();
    const { axis, signals } = group;
    if (batch.rows.length * signals.length > TIMESERIES_BATCH_LIMITS.cells) throw invalid();
    for (const row of batch.rows) {
      if (!Array.isArray(row) || row.length !== signals.length + Number(axis.kind === "explicit") ||
          !row.every(value => value === null || Number.isFinite(value))) throw invalid();
      const t = axis.kind === "explicit" ? row[0] : axis.start + axis.interval * buffer.count;
      if (t === null || !Number.isFinite(t) || Math.abs(t) > Number.MAX_SAFE_INTEGER ||
          (buffer.last !== undefined && t <= buffer.last)) throw invalid();
      buffer.last = t;
      buffer.count++;
      buffer.rows.push(axis.kind === "explicit" ? row : [t, ...row]);
    }
    // Publish the first batch immediately. Interleaved groups fill independently.
    if (!parts || buffer.rows.length * (signals.length + 1) >= 65_536) await flush(batch.group);
  }

  let pending: Promise<void> | undefined;
  let failed = false;
  const unbind = reader.bind(job, async batch => {
    if (failed || pending) { failed = true; throw invalid(); }
    pending = append(batch as TimeseriesBatch);
    try { await pending; }
    catch (error) { failed = true; throw error; }
    finally { pending = undefined; }
  });
  try {
    verify();
    const started = await reader.invoke({ id: job, path: file, ...(definition && { definition }) });
    if (started.id !== job) throw invalid();
    for (;;) {
      verify();
      const status = await reader.invoke({ id: job });
      if (failed || status.id !== job) throw invalid();
      if (status.state === "succeeded") break;
      if (status.state !== "running" && status.state !== "queued") throw new SeriesError("reader", "해석기가 변환을 마치지 못했습니다.");
      await delay(100);
    }
    unbind();
    if (pending || !parts) throw invalid();
    for (let i = 0; i < groups.length; i++) await flush(i);
    verify();
    const complete = snapshot(true);
    saveManifest(dir, key, complete);
    try { remember?.(); }
    catch (error) { remove(path.join(dir, key + ".json")); throw error; }
    publish(complete);
  } finally {
    unbind();
    try { await pending; } finally { c.closeSync(); }
  }
}

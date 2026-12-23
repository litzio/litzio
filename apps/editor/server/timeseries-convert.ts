import { renameSync, unlinkSync, writeFileSync } from "node:fs";
import { open, writeFile } from "node:fs/promises";
import path from "node:path";
import type { DuckDBConnection } from "@duckdb/node-api";

import { SeriesError, type Exclusion, type Reading } from "./timeseries-csv.ts";

export const literal = (value: string) => "'" + value.replaceAll("'", "''") + "'";
// DuckDB expands globs even for bound read paths. Match each metacharacter literally.
export const readPath = (file: string) => file.replace(/[\[\]*?]/g, char => "[" + char + "]");
// First and last time of each part, so a query can open only the part it needs.
export type PartRange = [start: number, end: number];
export type Snapshot = {
  csv: Reading["csv"]; names: string[]; axis: number; defaultTime?: string;
  rows: number; excluded: Exclusion[]; empty: number[];
  start: number; end: number; ranges: PartRange[]; bytes: number; parts: number; id: string;
};

// Keep the native numeric reader for ordinary chunks. Retry only a mixed chunk
// as strings to locate the first non-numeric cell without losing its row.
async function convertPart(c: DuckDBConnection, csv: string, output: string, reading: Reading,
  crlf: boolean, previous?: Snapshot) {
  const { names, axis, csv: { headerRow, delimiter } } = reading;
  const columns = names.map((_, i) => "c" + i);
  const offset = previous?.rows ?? 0;
  const time = columns[axis] ?? "ordinal";
  const normalize = (values: string[]) => values.map((value, i) =>
    i === axis ? `${value} AS ${columns[i]}` : `CASE WHEN isfinite(${value}) THEN ${value} END AS ${columns[i]}`);
  const read = (type: "DOUBLE" | "VARCHAR", table: string) => c.run(`CREATE OR REPLACE TEMP TABLE ${table} AS
    SELECT row_number() OVER () + ${offset} AS ordinal, ${type === "DOUBLE" ? normalize(columns) : "*"} FROM read_csv($1,
      auto_detect=false, new_line=${literal(crlf ? "\\r\\n" : "\\n")}, header=false, delim=${literal(delimiter)},
      columns={${columns.map(col => col + ": '" + type + "'")}}, parallel=false, compression='none')`, [readPath(csv)]);
  const excluded = [...(previous?.excluded ?? [])];
  try {
    await read("DOUBLE", "samples");
  } catch (error) {
    if (!/^Error: (Invalid Input|Conversion|Parser) Error/i.test(String(error))) throw error;
    try {
      await read("VARCHAR", "raw");
    } catch (failure) {
      if (!/^Error: (Invalid Input|Conversion|Parser) Error/i.test(String(failure))) throw failure;
      const message = String(failure);
      const line = /^Error: Invalid Input Error: CSV Error on Line: (\d+)/i.exec(message)?.[1];
      // DuckDB can skip blank lines, so a preceding part's sample count is not a line offset.
      const location = previous
        ? `파일의 ${previous.bytes}바이트 이후 ${line ? line + "번째 줄의" : "구간의"}`
        : line ? `${headerRow + Number(line)}행의` : `${headerRow + 1}행부터 읽는 표본의`;
      const width = /^Expected Number of Columns: (\d+) Found: (\d+)$/m.exec(message);
      throw new SeriesError("csv", width
        ? `${location} 열은 ${width[2]}개입니다. 머리 줄에 맞춰 ${width[1]}개로 고치세요.`
        : `${location} 큰따옴표가 닫혔는지, 열 수가 머리 줄과 같은지 확인하세요.`);
    }
    const cast = columns.map(col => `try_cast(${col} AS DOUBLE)`);
    const [bad] = (await c.runAndReadAll(`SELECT ${columns.map((col, i) =>
      `min(ordinal) FILTER (WHERE ${col} IS NOT NULL AND ${cast[i]} IS NULL)`)} FROM raw`)).getRows();
    bad.forEach((row, i) => {
      if (row !== null && i !== axis && !excluded.some(e => e.name === names[i])) {
        excluded.push({ name: names[i], reason: "text", row: headerRow + Number(row) });
      }
    });
    await c.run(`CREATE OR REPLACE TEMP TABLE samples AS SELECT ordinal, ${normalize(cast)} FROM raw`);
    await c.run("DROP TABLE raw");
  }
  const unchecked = previous?.empty ?? columns.map((_, i) => i).filter(i => i !== axis);
  const [[first, last, count, nonFinite, missing, reversed, unsafe, ...counts]] = (await c.runAndReadAll(`
    SELECT arg_min(${time}, ordinal), max(${time}), count(*),
      min(ordinal) FILTER (WHERE NOT isfinite(${time})),
      min(ordinal) FILTER (WHERE ${time} IS NULL),
      min(ordinal) FILTER (WHERE previous > ${time}),
      min(ordinal) FILTER (WHERE abs(${time}) > 9007199254740991)${unchecked.length ? "," : ""}
      ${unchecked.map(i => "count(" + columns[i] + ")")}
    FROM (SELECT *, lag(${time}) OVER () AS previous FROM samples)`)).getRows();
  const start = Number(first), end = Number(last);
  if (!count) throw new SeriesError("csv", "표본 행이 비어 있습니다. 머리 줄과 같은 열 수의 표본 행을 넣으세요.");
  const timeError = (row: unknown, reason: string) =>
    new SeriesError("time", `${headerRow + Number(row)}행 시간축 열 '${names[axis]}'의 값이 ${reason}`);
  if (nonFinite) throw timeError(nonFinite, "NaN 또는 무한대입니다.");
  if (missing) throw timeError(missing, "빈 칸 또는 문자입니다.");
  if (unsafe) throw timeError(unsafe, "안전한 수 범위를 넘습니다.");
  if (previous && previous.end > start) throw timeError(offset + 1, "역행합니다.");
  if (reversed) throw timeError(reversed, "역행합니다.");
  const empty = unchecked.filter((_, i) => !counts[i]);
  await writeSamples(c, output);
  return { start, end, rows: offset + Number(count), empty, excluded };
}

export function remove(file: string) {
  try { unlinkSync(file); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
}

export async function convert(connect: () => Promise<DuckDBConnection>, file: string, size: number, reading: Reading, dir: string, key: string, id: string,
  check: () => void, publish: (snapshot: Snapshot) => void, chunkSize: number) {
  const base = path.join(dir, id);
  const csv = base + ".part";

  const c = await connect();
  let snapshot: Snapshot | undefined;
  try {
    const input = await open(file);
    try {
      check();
      let bytes = 0;
      do {
        // Split at line endings, rereading the short trailing fragment on the next pass.
        const buffer = Buffer.allocUnsafe(Math.min(size - bytes, bytes ? chunkSize : Math.min(chunkSize, 2 ** 20)));
        const { bytesRead } = await input.read(buffer, 0, buffer.length, bytes);
        const count = bytes + bytesRead === size ? bytesRead : buffer.subarray(0, bytesRead).lastIndexOf(10) + 1;
        const skip = bytes ? 0 : reading.skip;
        if (!count || (!bytes && !skip) || skip >= count) {
          const location = snapshot ? `파일의 ${bytes}바이트 이후` : `머리 줄(${reading.csv.headerRow}행) 뒤에`;
          throw new SeriesError("csv", `${location} 읽을 수 있는 표본이 없습니다. 표본 행이 비었거나 너무 길지 않은지 확인하세요.`);
        }
        const { names, axis } = reading;
        await writeFile(csv, buffer.subarray(skip, count), { flag: "wx" });
        const parts = (snapshot?.parts ?? 0) + 1;
        const range = await convertPart(c, csv, base + "-" + parts + ".parquet", reading, buffer.subarray(skip, count).includes(13), snapshot);
        remove(csv);
        bytes += count;
        check();
        if (bytes === size) {
          const known = new Set(range.excluded.map(e => e.name));
          for (const i of range.empty) {
            if (i !== axis && !known.has(names[i])) range.excluded.push({ name: names[i], reason: "empty" });
          }
        }
        if (range.excluded.length === names.length - Number(axis >= 0)) {
          throw new SeriesError("csv", "유한한 수치가 들어 있는 신호 열을 하나 이상 넣으세요.", { excluded: range.excluded });
        }
        snapshot = { ...range, names, axis, defaultTime: reading.defaultTime, csv: reading.csv, start: snapshot?.start ?? range.start,
          ranges: [...(snapshot?.ranges ?? []), [range.start, range.end]], bytes, parts, id };
        if (bytes < size) publish(snapshot);
      } while (bytes < size);
    } finally { await input.close(); }
    saveManifest(dir, key, snapshot);
    publish(snapshot);
  } finally {
    c.closeSync();
    remove(csv);
  }
}

export function saveManifest(dir: string, key: string, snapshot: { id: string }) {
  const pending = path.join(dir, snapshot.id + ".pending");
  writeFileSync(pending, JSON.stringify(snapshot));
  renameSync(pending, path.join(dir, key + ".json"));
}

export async function writeSamples(c: DuckDBConnection, output: string) {
  await c.run(`COPY samples TO ${literal(output)} (FORMAT PARQUET, COMPRESSION ZSTD, ROW_GROUP_SIZE 32768)`);
}

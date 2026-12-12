import { createHash } from "node:crypto";
import { existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import { hostPaths } from "./host-paths.ts";

// V2 and prefixPreview from spike/2026-12-12-timeseries-engine.
const directory = hostPaths().timeseriesCache;
const quote = (value: string) => "'" + value.replaceAll("'", "''") + "'";
const column = (name: string) => '"' + name.replaceAll('"', '""') + '"';
const read = (file: string, ordinal = false) =>
  "read_parquet(" + quote(file) + (ordinal ? ", file_row_number=true" : "") + ")";
let database: Promise<DuckDBInstance> | undefined;
function connect() {
  mkdirSync(directory, { recursive: true });
  return (database ??= DuckDBInstance.create(":memory:", {
    threads: "6",
    memory_limit: "5GB",
    preserve_insertion_order: "true",
    temp_directory: join(directory, "duckdb-spill"),
    max_temp_directory_size: "8GB",
    parquet_metadata_cache: "true",
  }));
}

async function copy(connection: DuckDBConnection, sql: string, file: string) {
  const pending = file + ".partial";
  await connection.run(`COPY (${sql}) TO ${quote(pending)}
    (FORMAT PARQUET, COMPRESSION ZSTD, ROW_GROUP_SIZE 32768, OVERWRITE true)`);
  renameSync(pending, file);
}

async function describe(c: DuckDBConnection, file: string) {
  const stats = (
    await c.runAndReadAll(`SELECT path_in_schema,min(stats_min_value::DOUBLE),max(stats_max_value::DOUBLE)
    FROM parquet_metadata(${quote(file)}) GROUP BY path_in_schema`)
  ).getRows();
  const sample = await c.runAndReadAll(`SELECT * FROM ${read(file)} LIMIT 2048`);
  const rows = sample.getRows();
  const columns = sample.columnNames().flatMap((name, i) => {
    const [, lo, hi] = stats.find((r) => r[0] === name)!;
    return typeof lo === "number" && typeof hi === "number"
      ? [{ name, lo, hi, step: new Set(rows.map((r) => r[i])).size <= 8 }]
      : [];
  });
  if (!columns.length) throw Error("수치 데이터가 없습니다.");
  return columns;
}
type Job = { progress: number; columns?: Awaited<ReturnType<typeof describe>>; error?: unknown };
const jobs = new Map<string, Job>();
async function prepare(db: DuckDBInstance, path: string, file: string, job: Job) {
  const c = await db.connect();
  try {
    if (!existsSync(file)) {
      await c.run("SET enable_progress_bar=true; SET enable_progress_bar_print=false");
      const csv = `read_csv(${quote(path)},header=true, delim=',',auto_type_candidates=['DOUBLE','VARCHAR'], sample_size=20480)`;
      const names = (await c.runAndReadAll(`DESCRIBE SELECT * FROM ${csv}`))
        .getRows()
        .filter((r) => r[1] === "DOUBLE")
        .map((r) => column(String(r[0])));
      if (!names.length) throw Error("수치 열이 없습니다.");
      const sql = `SELECT ${names.join(",")} FROM ${csv}`;
      if (statSync(path).size > 100_000_000) {
        await copy(c, sql + " LIMIT 100000", file + ".prefix");
        job.columns = await describe(c, file + ".prefix");
      }
      const timer = setInterval(() => {
        job.progress = Math.max(job.progress, Math.min(99, Math.floor(c.progress.percentage)));
      }, 300);
      try {
        await copy(c, sql, file);
      } finally {
        clearInterval(timer);
      }
    }
    job.columns = await describe(c, file);
    job.progress = 100;
  } finally {
    c.closeSync();
  }
}

type Request = { axis: string; signals: string[]; start: number; end: number; width: number; preview?: boolean };
export async function timeseries(path: string, body: Request, measure: boolean) {
  const stat = statSync(path, { bigint: true });
  if (!stat.isFile() || !/\.csv$/i.test(path) || /[*?\[\]]/.test(path)) throw Error("CSV 파일을 선택하세요.");
  const file = join(
    directory,
    createHash("sha256")
      .update([path.replaceAll("\\", "/"), stat.size, stat.mtimeNs].join("|"))
      .digest("hex") + ".parquet",
  );
  const db = await connect();
  let job = jobs.get(file);
  if (!job) {
    const pending: Job = { progress: 0 };
    jobs.set(file, (job = pending));
    void prepare(db, path, file, pending).catch((error) => {
      pending.error = error;
    });
  }
  if (job.error) throw job.error;
  const { columns, progress } = job;
  if (!body.signals || (body.preview && progress === 100)) return { columns, progress };
  if (!columns || body.preview !== progress < 100) throw Error("원본이 변경되었습니다. CSV를 다시 여세요.");
  const { axis, signals, start, end, width } = body;
  if (
    ![axis, ...signals].every((name) => columns.some((c) => c.name === name)) ||
    ![start, end].every(Number.isFinite) ||
    end < start ||
    !signals.length ||
    (!measure && (!Number.isInteger(width) || width < 1 || end === start))
  )
    throw Error("조회 범위를 확인하세요.");
  const time = column(axis);
  // V2 preserves the CSV's chronological order. Keep both ends of duplicate
  // timestamps. A different axis can reorder rows, so use its values instead.
  const primary = columns.find((c) => /elapsed/i.test(c.name)) ?? columns[0];
  const ordinal =
    !measure && primary.name === axis && !columns.some((c) => c.name.toLowerCase() === "file_row_number");
  const order = ordinal ? "file_row_number" : time;
  const source = read(progress < 100 ? file + ".prefix" : file, ordinal);
  const range = `FROM ${source} WHERE ${time} BETWEEN ${start} AND ${end}`;
  const c = await db.connect();
  try {
    // Sparse M4 rows: pixel, then [count, first, last, min, max, tFirst,
    // tLast, tMin, tMax] per signal. Statistics omit the pixel index.
    const fields = signals.map(column).map((v) =>
      measure
        ? `count(${v})::DOUBLE,avg(${v}),sqrt(avg(${v}*${v})),min(${v}),max(${v})`
        : `count(${v})::DOUBLE,arg_min(${v},${order}),arg_max(${v},${order}),min(${v}),max(${v}),
        min(${time}) FILTER (${v} IS NOT NULL),max(${time}) FILTER (${v} IS NOT NULL),arg_min(${time},${v}),arg_max(${time},${v})`,
    );
    const sql = measure
      ? `SELECT ${fields} ${range}`
      : `SELECT least(${width - 1},floor((${time} - ${start})*${width}/${end - start})::INTEGER),${fields} ${range} GROUP BY 1`;
    return { rows: (await c.runAndReadAll(sql)).getRows() };
  } finally {
    c.closeSync();
  }
}

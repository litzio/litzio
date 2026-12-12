import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { open, writeFile } from "node:fs/promises";
import { folder, regular, seriesFiles, seriesStorage } from "./timeseries-storage.ts";
import path from "node:path";
import type { DuckDBConnection, DuckDBInstance } from "@duckdb/node-api";

export class SeriesError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

const hash = (key: unknown) => createHash("sha256").update(JSON.stringify(key)).digest("hex").slice(0, 32);
export const literal = (value: string) => "'" + value.replaceAll("'", "''") + "'";
// DuckDB expands globs even for bound read paths. Match each metacharacter literally.
export const readPath = (file: string) => file.replace(/[\[\]*?]/g, char => "[" + char + "]");
type Snapshot = {
  names: string[]; axis: number; start: number; end: number; bytes: number; parts: number; id: string;
};
type Job = { revision: string; first: Promise<Snapshot>; latest?: Snapshot; error?: unknown };

export function defaultAxis(names: string[]) {
  return Math.max(0, names.findIndex(n => /elapsed/i.test(n)));
}

function header(line: Buffer, timeColumn?: string) {
  const names = new TextDecoder().decode(line).trim().split(",")
    .map(name => name.trim().replace(/^"([^"]+)"$/, "$1"));
  if (names.length < 2 || new Set(names).size !== names.length ||
      names.some(name => !name || /["\0\uFFFD]/.test(name) || !Number.isNaN(Number(name)) || /^nan$/i.test(name))) {
    throw new SeriesError("csv", "첫 줄에 서로 다른 시간축과 신호 이름을 입력하세요. 이름에는 쉼표와 큰따옴표를 쓸 수 없습니다.");
  }
  const axis = timeColumn === undefined ? defaultAxis(names) : names.indexOf(timeColumn);
  if (axis < 0) throw new SeriesError("column", "지정한 시간축 열이 없습니다.");
  return { names, axis };
}

// Only generated column identifiers enter SQL. Validate in input order before publishing a part.
async function convertPart(c: DuckDBConnection, csv: string, output: string, names: string[], axis: number, crlf: boolean) {
  const columns = names.map((_, i) => "c" + i);
  const time = columns[axis];
  const schema = columns.map(col => col + ": 'DOUBLE'").join(",");
  try {
    await c.run(`CREATE OR REPLACE TEMP TABLE samples AS SELECT * FROM read_csv($1,
      auto_detect=false, new_line=${literal(crlf ? "\\r\\n" : "\\n")}, header=false, delim=',', columns={${schema}}, parallel=false, compression='none')`, [readPath(csv)]);
  } catch (error) {
    if (!/^Error: (Invalid Input|Conversion|Parser) Error/i.test(String(error))) throw error;
    throw new SeriesError("csv", "CSV 각 행의 열 수를 맞추고 모든 칸에 숫자를 입력하세요.");
  }
  const invalid = columns.map(col => `${col} IS NULL OR NOT isfinite(${col})`).join(" OR ");
  const [[start, end, bad, reversed]] = (await c.runAndReadAll(`
    SELECT min(${time}), max(${time}), bool_or(${invalid}), bool_or(previous >= ${time})
    FROM (SELECT *, lag(${time}) OVER () AS previous FROM samples)`)).getRows();
  if (bad || typeof start !== "number" || typeof end !== "number") {
    throw new SeriesError("csv", "빈 칸 없이 유한한 숫자로 된 표본이 필요합니다.");
  }
  if (reversed || Math.max(Math.abs(start), Math.abs(end)) > Number.MAX_SAFE_INTEGER) {
    throw new SeriesError("time", "시간축은 안전한 수 범위 안에서 중복 없이 증가해야 합니다.");
  }
  await c.run(`COPY samples TO ${literal(output)} (FORMAT PARQUET, COMPRESSION ZSTD, ROW_GROUP_SIZE 32768)`);
  return { start, end };
}

function remove(file: string) {
  try { unlinkSync(file); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
}

async function convert(connect: () => Promise<DuckDBConnection>, file: string, size: number, timeColumn: string | undefined, dir: string, key: string, id: string,
  check: () => void, publish: (snapshot: Snapshot) => void, chunkSize: number) {
  const base = path.join(dir, id);
  const csv = base + ".part";
  const manifest = path.join(dir, key + ".json");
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
        const skip = bytes ? 0 : buffer.subarray(0, count).indexOf(10) + 1;
        if (!count || (!bytes && !skip) || skip === count) throw new SeriesError("csv", "머리 줄과 짧은 수치 표본 행이 필요합니다.");
        const { names, axis } = snapshot ?? header(buffer.subarray(0, skip), timeColumn);
        await writeFile(csv, buffer.subarray(skip, count), { flag: "wx" });
        const parts = (snapshot?.parts ?? 0) + 1;
        const range = await convertPart(c, csv, base + "-" + parts + ".parquet", names, axis, buffer.subarray(skip, count).includes(13));
        remove(csv);
        if (snapshot && snapshot.end >= range.start) throw new SeriesError("time", "시간축은 중복 없이 증가해야 합니다.");
        bytes += count;
        check();
        snapshot = { names, axis, start: snapshot?.start ?? range.start, end: range.end, bytes, parts, id };
        if (bytes < size) publish(snapshot);
      } while (bytes < size);
    } finally { await input.close(); }
    writeFileSync(base + ".pending", JSON.stringify(snapshot));
    renameSync(base + ".pending", manifest);
    publish(snapshot);
  } finally {
    c.closeSync();
    remove(csv);
  }
}

function sourceRevision(file: string) {
  const stat = statSync(file, { bigint: true });
  if (!stat.isFile() || path.extname(file).toLowerCase() !== ".csv") throw new SeriesError("source", "일반 CSV 파일을 선택하세요.");
  return { size: Number(stat.size), revision: hash([file, String(stat.size), String(stat.mtimeNs)]) };
}

export function createSeriesCache(directory: string, chunkSize = 32 * 2 ** 20) {
  const jobs = new Map<string, Job>();
  const storage = seriesStorage(directory, manifest => jobs.has(manifest) && !jobs.get(manifest)?.error);
  const pending = new Set<Promise<unknown>>();
  let closed = false;
  let database: Promise<DuckDBInstance> | undefined;
  async function connect() {
    if (closed) throw new Error("Host closing");
    database ??= import("@duckdb/node-api").then(api => api.default.DuckDBInstance.create(":memory:", {
      autoinstall_known_extensions: "false", autoload_known_extensions: "false",
      extension_directory: path.join(directory, "extensions"),
      preserve_insertion_order: "true", threads: "4",
    }));
    const connection = await (await database).connect();
    try {
      // During instance creation this option triggers an extension lookup before built-in Parquet is registered.
      await connection.run("SET parquet_metadata_cache = true");
      return connection;
    } catch (error) {
      connection.closeSync();
      throw error;
    }
  }

  async function prepare(file: string, timeColumn: string | undefined, check: () => void) {
    if (closed) throw new Error("Host closing");
    const { size, revision } = sourceRevision(file);
    const dir = path.join(directory, hash(file));
    const key = revision + "-" + hash(timeColumn ?? null);
    const manifest = path.join(dir, key + ".json");
    const verify = () => {
      if (closed) throw new Error("Host closing");
      check();
      if (sourceRevision(file).revision !== revision) throw new SeriesError("changed", "변환 중 파일이 바뀌었습니다. 다시 조회하세요.");
    };
    const files = (s: Snapshot) => Array.from({ length: s.parts }, (_, i) => path.join(dir, s.id + "-" + (i + 1) + ".parquet"));
    mkdirSync(directory, { recursive: true });
    if (!folder(directory)) throw new Error("Invalid cache root");
    mkdirSync(dir, { recursive: true });
    if (!folder(dir)) throw new Error("Invalid cache directory");
    let job = jobs.get(manifest);
    for (const [name, other] of jobs) {
      if (path.dirname(name) === dir && other.revision !== revision && other.error) jobs.delete(name);
    }
    if (!job) {
      let cached: Snapshot | undefined;
      if (regular(manifest)) {
        const saved: Snapshot = JSON.parse(readFileSync(manifest, "utf8"));
        if (Number.isSafeInteger(saved.axis) && saved.axis >= 0 && saved.axis < saved.names.length &&
            saved.id.startsWith(key + "-") && /^[a-f0-9-]+$/.test(saved.id) && files(saved).every(regular)) cached = saved;
      }
      // A manifest is published only after every part is closed. Sweep abandoned parts on reopen.
      for (const { name, file, manifest: target } of seriesFiles(dir)) {
        if (storage.busy(target)) continue;
        if (!name.startsWith(revision + "-") || (target === manifest && (!cached || (file !== manifest && !name.startsWith(cached.id + "-"))))) {
          remove(file);
        }
      }
      if (cached) {
        storage.touch(manifest);
        return { snapshot: cached, files: files(cached), size, revision, reused: true, verify, release: storage.acquire(manifest) };
      }
      let resolve!: (value: Snapshot) => void;
      let reject!: (error: unknown) => void;
      const first = new Promise<Snapshot>((ok, fail) => { resolve = ok; reject = fail; });
      const current: Job = { revision, first };
      job = current;
      jobs.set(manifest, current);
      const id = key + "-" + randomUUID().slice(0, 12);
      const done = convert(connect, file, size, timeColumn, dir, key, id, verify, snapshot => {
        current.latest = snapshot;
        resolve(snapshot);
      }, chunkSize).then(() => {
        jobs.delete(manifest);
        storage.trim(manifest);
      }, error => {
        current.error = error;
        storage.discard(manifest, id);
        reject(error);
        if (!current.latest) jobs.delete(manifest);
      });
      pending.add(done);
      void done.finally(() => pending.delete(done));
    }
    if (job.error) { jobs.delete(manifest); throw job.error; }
    const release = storage.acquire(manifest);
    try {
      const snapshot = job.latest ?? await job.first;
      return { snapshot, files: files(snapshot), size, revision, reused: false, verify, release };
    } catch (error) {
      release();
      throw error;
    }
  }

  return {
    prepare, connect,
    info: storage.info,
    clear: (file?: string) => storage.clear(file && hash(file)),
    async close() {
      closed = true;
      await Promise.allSettled(pending);
      if (database) await database.then(instance => instance.closeSync(), () => undefined);
    },
  };
}

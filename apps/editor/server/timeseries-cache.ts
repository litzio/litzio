import { convertReader, type ReaderInput, type ReaderSnapshot } from "./timeseries-reader.ts";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { detect, SeriesError, type Csv, type Reading } from "./timeseries-csv.ts";
import { convert, remove, type Snapshot } from "./timeseries-convert.ts";
export { SeriesError } from "./timeseries-csv.ts";
export { literal, readPath } from "./timeseries-convert.ts";
import { folder, regular, seriesFiles, seriesStorage } from "./timeseries-storage.ts";
import path from "node:path";
import type { DuckDBConnection, DuckDBInstance } from "@duckdb/node-api";

const readingVersion = 3;
const hash = (key: unknown) => createHash("sha256").update(JSON.stringify(key)).digest("hex").slice(0, 32);
type Parts = { id: string; parts: number };
type Job = { revision: string; first: Promise<Parts>; latest?: Parts; error?: unknown };

export function sourceRevision(file: string) {
  const stat = statSync(file, { bigint: true });
  if (!stat.isFile()) throw new SeriesError("source", "일반 파일을 선택하세요.");
  const stamp = [String(stat.size), String(stat.mtimeNs)];
  return { size: Number(stat.size), revision: hash([file, ...stamp]), sourceStamp: hash(stamp) };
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
    })).catch(error => {
      database = undefined;
      throw error;
    });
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

  let last: { request: string; reading: Reading } | undefined;
  async function prepare(file: string, timeColumn: string | undefined, check: () => void, csv?: Csv, preview?: boolean) {
    if (closed) throw new Error("Host closing");
    if (path.extname(file).toLowerCase() !== ".csv") throw new SeriesError("source", "CSV가 아닌 파일은 해석기가 필요합니다. 이 파일에 맞는 해석기를 readers로 찾아 reader에 지정하세요.");
    const { size, revision } = sourceRevision(file);
    const request = hash([revision, csv, timeColumn]);
    const reading = !preview && last?.request === request ? last.reading : detect(file, size, timeColumn, csv, preview);
    last = { request, reading };
    const key = revision + "-" + hash([readingVersion, reading.csv, reading.names[reading.axis]]);
    return prepareParts<Snapshot>(file, size, revision, key, check,
      saved => Number.isSafeInteger(saved.axis) && saved.axis >= -1 && saved.axis < saved.names.length && saved.ranges?.length === saved.parts,
      (dir, id, verify, publish) => convert(connect, file, size, reading, dir, key, id, verify, publish, chunkSize));
  }

  function prepareReader(input: ReaderInput, check: () => void, remember?: () => void, completedOnly = false) {
    const { file, reader, definitionRevision } = input;
    const { size, revision } = sourceRevision(file);
    const key = revision + "-" + hash(["reader", reader.declaration.operation, reader.digest, definitionRevision]);
    return prepareParts<ReaderSnapshot>(file, size, revision, key, check, saved => saved.ready && saved.groups.every(g => g.ranges?.length === g.indices.length),
      (dir, id, verify, publish) => convertReader(connect, input, dir, key, id, verify, publish, remember), completedOnly);
  }

  async function prepareParts<T extends Parts>(file: string, size: number, revision: string, key: string, check: () => void,
    valid: (snapshot: T) => boolean,
    run: (dir: string, id: string, verify: () => void, publish: (snapshot: T) => void) => Promise<void>, completedOnly = false) {
    check();
    const dir = path.join(directory, hash(file));
    const manifest = path.join(dir, key + ".json");
    const verify = () => {
      if (closed) throw new Error("Host closing");
      check();
      const current = sourceRevision(file);
      if (current.revision !== revision) throw new SeriesError("changed", "변환 중 파일이 바뀌었습니다. 다시 조회하세요.");
      return current.sourceStamp;
    };
    const files = (s: Parts) => Array.from({ length: s.parts }, (_, i) => path.join(dir, s.id + "-" + (i + 1) + ".parquet"));
    mkdirSync(directory, { recursive: true });
    if (!folder(directory)) throw new Error("Invalid cache root");
    mkdirSync(dir, { recursive: true });
    if (!folder(dir)) throw new Error("Invalid cache directory");
    let job = jobs.get(manifest);
    if (completedOnly && job) throw new SeriesError("definition", "완성된 변환본이 필요합니다.");
    for (const [name, other] of jobs) {
      if (path.dirname(name) === dir && other.revision !== revision && other.error) jobs.delete(name);
    }
    if (!job) {
      let cached: T | undefined;
      if (regular(manifest)) {
        const saved: T = JSON.parse(readFileSync(manifest, "utf8"));
        if (valid(saved) &&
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
      if (completedOnly) throw new SeriesError("definition", "완성된 변환본이 필요합니다.");
      let resolve!: (value: Parts) => void;
      let reject!: (error: unknown) => void;
      const first = new Promise<Parts>((ok, fail) => { resolve = ok; reject = fail; });
      const current: Job = { revision, first };
      job = current;
      jobs.set(manifest, current);
      const id = key + "-" + randomUUID().slice(0, 12);
      const done = run(dir, id, verify, snapshot => {
        current.latest = snapshot;
        resolve(snapshot);
      }).then(() => {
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
      const snapshot = (job.latest ?? await job.first) as T;
      return { snapshot, files: files(snapshot), size, revision, reused: false, verify, release };
    } catch (error) {
      release();
      throw error;
    }
  }

  return {
    prepare, prepareReader, connect, directory,
    info: storage.info,
    clear: (file?: string) => storage.clear(file && hash(file)),
    async close() {
      closed = true;
      await Promise.allSettled(pending);
      if (database) await database.then(instance => instance.closeSync(), () => undefined);
    },
  };
}

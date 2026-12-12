import { accessPath, canonicalFilePath, type FileAccess } from "./file-access.ts";
import { createSeriesCache, literal, readPath, SeriesError } from "./timeseries-cache.ts";
import { validateCsv, type Csv } from "./timeseries-csv.ts";
import type { PluginHost } from "./plugins/plugin-host.ts";
import { changePreset, listReadings, listPresets, presetRequest } from "./timeseries-presets.ts";

type Cache = ReturnType<typeof createSeriesCache>;
type Query = { action: "view" | "measure"; signals: string[]; start: number; end: number; width?: number };
type Request = { path: string; timeColumn?: string; csv?: Csv; preview?: boolean } & ({ action: "info" } | Query);

function validate(input: unknown): asserts input is Request {
  const r = input as Request;
  if (!r || typeof r.path !== "string" || !r.path.trim() ||
      (r.timeColumn !== undefined && typeof r.timeColumn !== "string") ||
      !["info", "view", "measure"].includes(r.action)) throw new SeriesError("request", "작업과 CSV 경로를 지정하세요.");
  validateCsv(r.csv, r.timeColumn);
  if (r.preview !== undefined && (r.action !== "info" || typeof r.preview !== "boolean")) {
    throw new SeriesError("request", "미리 보기는 info에서만 지정하세요.");
  }
  if (r.action === "info") return;
  if (!Array.isArray(r.signals) || !r.signals.length || new Set(r.signals).size !== r.signals.length ||
      !r.signals.every(name => typeof name === "string") ||
      !Number.isFinite(r.start) || !Number.isFinite(r.end) || r.start >= r.end ||
      Math.max(Math.abs(r.start), Math.abs(r.end)) > Number.MAX_SAFE_INTEGER ||
      (r.action === "view" && (!Number.isSafeInteger(r.width) || r.width! < 1 || r.width! > 65536))) {
    throw new SeriesError("request", "신호 목록, 시작보다 큰 종료 시각과 보기 너비(1~65536)를 확인하세요.");
  }
}

function numeric(value: unknown) {
  return typeof value === "number" && !Number.isFinite(value) ? String(value) : value;
}

async function query(cache: Cache, r: Query, { snapshot, files, size }: Awaited<ReturnType<Cache["prepare"]>>) {
  const t = snapshot.axis < 0 ? "ordinal" : "c" + snapshot.axis;
  const signals = r.signals.map(name => {
    const excluded = snapshot.excluded.find(e => e.name === name);
    if (excluded) throw new SeriesError("column", excluded.reason === "empty" ? "빈 열입니다." : "문자 값이 있는 열입니다.", { excluded: [excluded] });
    const index = snapshot.names.indexOf(name);
    if (index < 0 || index === snapshot.axis) throw new SeriesError("column", "시간축을 제외한 신호 이름을 확인하세요.");
    return "c" + index;
  });
  if (r.action === "measure" && snapshot.bytes < size && (r.start < snapshot.start || r.end > snapshot.end)) {
    throw new SeriesError("converting", "요청 구간의 변환이 끝나지 않았습니다. 변환 후 다시 측정하세요.");
  }
  const from = `FROM read_parquet([${files.map(file => literal(readPath(file))).join(",")}], hive_partitioning=false)
    WHERE ${t} >= $1 AND ${t} < $2`;
  const c = await cache.connect();
  try {
    if (r.action === "measure") {
      const fields = signals.map(v => `count(${v}), avg(${v}), sqrt(avg(${v} * ${v})), min(${v}), max(${v})`);
      const [row] = (await c.runAndReadAll(`SELECT ${fields} ${from}`, [r.start, r.end])).getRows();
      return r.signals.map((name, i) => {
        const [mean, rms, min, max] = row.slice(1 + i * 5, 5 + i * 5).map(numeric);
        return { name, count: Number(row[i * 5]), mean, rms, min, max };
      });
    }
    const fields = signals.map(v => {
      const valid = `FILTER (WHERE ${v} IS NOT NULL)`;
      return `min(${t}) ${valid}, arg_min(${v}, ${t}), max(${t}) ${valid}, arg_max(${v}, ${t}),
        arg_min(${t}, (${v}, ${t})) ${valid}, min(${v}), arg_min(${t}, (-${v}, ${t})) ${valid}, max(${v}),
        count(${v}) < count(*)`;
    });
    const rows = (await c.runAndReadAll(`
      SELECT least($3 - 1, floor((${t} - $1) / ($2::DOUBLE - $1::DOUBLE) * $3)) AS pixel,
        min(${t}), max(${t}), ${fields}
      ${from} GROUP BY pixel ORDER BY pixel`, [r.start, r.end, r.width!])).getRows();
    return r.signals.map((name, i) => {
      let seen = false, pending = false;
      const base = 3 + 9 * i;
      const columns = rows.flatMap(row => {
        if (row[base] === null) {
          pending = true;
          return [];
        }
        const sample = (offset: number) => ({ time: Number(row[base + offset]), value: row[base + 1 + offset] });
        const gapBefore = seen && (pending || row[1] !== row[base]);
        pending = row[2] !== row[base + 2];
        seen = true;
        return [{ pixel: row[0], first: sample(0), last: sample(2), min: sample(4), max: sample(6),
          ...(gapBefore && { gapBefore: true }), ...(row[base + 8] && { gapInside: true }) }];
      });
      return { name, columns };
    });
  } finally { c.closeSync(); }
}

export async function executeTimeseries(input: unknown, access: FileAccess, cache: Cache, presets?: string, plugins?: Pick<PluginHost, "timeseriesPresets">) {
  let operation = "timeseries";
  try {
    const resolve = (source: string) => {
      try { return canonicalFilePath(accessPath(source, access)); }
      catch { throw new SeriesError("source", "Host에서 읽을 수 있는 CSV 파일을 선택하세요."); }
    };
    function prepare(r: { path: string; timeColumn?: string; csv?: Csv; preview?: boolean }) {
      const file = resolve(r.path);
      return cache.prepare(file, r.timeColumn, () => {
        if (resolve(r.path) !== file) throw new SeriesError("changed", "파일 경로가 바뀌었습니다. 다시 조회하세요.");
      }, r.csv, r.preview);
    }
    if (input && typeof input === "object" && "action" in input) {
      if (input.action === "preset-save" || input.action === "preset-delete" || input.action === "preset-list") {
        operation += "." + input.action;
        const r = presetRequest(input);
        if (!presets) throw new Error("Missing preset directory");
        if (r.action !== "preset-list") {
          const result = changePreset(presets, r);
          return { receipt: { operation, outcome: "success", ...result }, ...result };
        }
        if (!r.path) return { receipt: { operation, outcome: "success" },
          readings: listReadings(presets, plugins?.timeseriesPresets()) };
        const prepared = await prepare({ ...r, path: r.path });
        try {
          const { names, excluded, defaultTime, axis } = prepared.snapshot;
          const available = names.filter(name => !excluded.some(e => e.name === name));
          const result = listPresets(presets, available, r.name, plugins?.timeseriesPresets(), names[axis] ?? null, defaultTime ?? names[axis] ?? null);
          prepared.verify();
          return { receipt: { operation, outcome: "success", path: r.path, name: r.name,
            revision: prepared.revision, reused: prepared.reused }, ...result };
        } finally { prepared.release(); }
      }
      if (input.action === "cache-info") {
        operation += ".cache-info";
        return { receipt: { operation, outcome: "success" }, ...cache.info() };
      }
      if (input.action === "cache-clear") {
        operation += ".cache-clear";
        const keys = Object.keys(input);
        if (keys.length === 2 && "all" in input && input.all === true) {
          return { receipt: { operation, outcome: "success", all: true }, ...cache.clear() };
        }
        if (keys.length === 2 && "path" in input && typeof input.path === "string" && input.path.trim()) {
          return { receipt: { operation, outcome: "success", path: input.path }, ...cache.clear(resolve(input.path)) };
        }
        throw new SeriesError("request", "비울 파일 경로나 all: true 중 하나를 지정하세요.");
      }
    }
    validate(input);
    operation += "." + input.action;
    const prepared = await prepare(input);
    try {
      const { snapshot: s, size, revision, reused } = prepared;
      const data = input.action === "info" ? undefined : await query(cache, input, prepared);
      prepared.verify();
      return {
        receipt: { operation, outcome: "success", path: input.path, revision, reused },
        csv: s.csv, timeColumn: s.names[s.axis], excluded: s.excluded,
        conversion: { state: s.bytes === size ? "ready" : "partial", bytes: s.bytes, size },
        groups: [{
          axis: { kind: "explicit", name: s.names[s.axis] ?? "row", start: s.start, end: s.end },
          signals: s.names.filter((name, i) => i !== s.axis && !s.excluded.some(e => e.name === name)).map(name => ({ name, kind: "analog" })),
          data,
        }],
      };
    } finally { prepared.release(); }
  } catch (error) {
    const refused = error instanceof SeriesError;
    return { receipt: { operation, outcome: refused ? "refused" : "failed" },
      preview: refused ? error.details?.preview : undefined, candidates: refused ? error.details?.candidates : undefined,
      excluded: refused ? error.details?.excluded : undefined, code: refused ? error.code : "engine",
      error: refused ? error.message : "시계열 변환이나 조회에 실패했습니다. 파일 접근 권한과 캐시 공간을 확인하세요." };
  }
}

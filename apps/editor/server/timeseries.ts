import { definitions, rememberedReaders } from "./timeseries-definition.ts";
import { fileActionMatchDepth } from "../shared/plugin-file-actions.ts";
import { readerGroups, query, type Query } from "./timeseries-query.ts";
import { accessPath, canonicalFilePath, type FileAccess } from "./file-access.ts";
import { createSeriesCache, SeriesError, sourceRevision } from "./timeseries-cache.ts";
import { validateCsv, type Csv } from "./timeseries-csv.ts";
import type { PluginHost } from "./plugins/plugin-host.ts";
import { changePreset, listReadings, listPresets, presetRequest } from "./timeseries-presets.ts";

type Cache = ReturnType<typeof createSeriesCache>;

type Target = { remember?: boolean; path: string; reader?: string; definition?: string | null; timeColumn?: string };
type Request = Target & { csv?: Csv; preview?: boolean } & ({ action: "info" } | Query);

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

export async function executeTimeseries(input: unknown, access: FileAccess, cache: Cache, presets?: string, plugins?: () => Pick<PluginHost, "timeseriesPresets" | "timeseriesReaders"> | undefined) {
  let operation = "timeseries";
  let readerTarget: { path?: string; reader?: string; revision?: string; definition?: string; definitionRevision?: string } | undefined;
  try {
    const resolve = (source: string) => {
      try { return canonicalFilePath(accessPath(source, access)); }
      catch { throw new SeriesError("source", "Host에서 읽을 수 있는 파일을 선택하세요."); }
    };
    function prepare(r: { path: string; timeColumn?: string; csv?: Csv; preview?: boolean }) {
      const file = resolve(r.path);
      return cache.prepare(file, r.timeColumn, () => {
        if (resolve(r.path) !== file) throw new SeriesError("changed", "파일 경로가 바뀌었습니다. 다시 조회하세요.");
      }, r.csv, r.preview);
    }
    // Asking for the Host starts enabled plugins, so only requests that need one may call these.
    async function matching(file: string, reader?: string) {
      return await plugins?.()?.timeseriesReaders(file, reader) ?? [];
    }
    async function pluginPresets(name?: string) {
      return name && !name.includes("/") ? [] : await plugins?.()?.timeseriesPresets(name) ?? [];
    }
    async function readPlugin(r: Target & ({ action: "info" } | Query | { action: "definition"; mode: "get" | "save" | "delete" }
      | { action: "preset-list"; name?: string })) {
      if (r.remember !== undefined && (typeof r.remember !== "boolean" || r.action === "definition")) {
        throw new SeriesError("request", "정의 파일 기억 옵션을 확인하세요.");
      }
      if (r.timeColumn !== undefined || "csv" in r || "preview" in r || typeof r.reader !== "string" ||
          typeof r.path !== "string" || !r.path.trim()) throw new SeriesError("request", "해석기와 파일을 지정하세요.");
      readerTarget = { path: r.path, reader: r.reader };
      const candidates = await matching(r.path, r.reader);
      const registered = r.action === "preset-list" ? await pluginPresets(r.name) : [];
      const file = resolve(r.path);
      const reader = candidates.find(item => item.declaration.operation === r.reader && fileActionMatchDepth(item.declaration, file));
      if (!reader) throw new SeriesError("reader", "사용할 수 있는 해석기를 선택하세요.");
      const { revision } = sourceRevision(file);
      readerTarget.revision = revision;
      const target = { operation, outcome: "success", path: r.path, reader: r.reader, revision, reused: undefined };
      const memory = definitions(cache.directory, reader, file, revision, resolve);
      const required = !!reader.declaration.definitionExtension;
      if (r.action === "definition") {
        if (!required || !["get", "save", "delete"].includes(r.mode) || (r.mode === "save") !== (r.definition !== undefined)) {
          throw new SeriesError("request", "정의 파일 작업을 확인하세요.");
        }
        if (r.mode === "delete") { memory.forget(); return { code: undefined, receipt: target }; }
        if (r.mode === "get") {
          const result = memory.lookup();
          return { code: undefined, receipt: { ...target, ...result }, ...result };
        }
      }
      const remembered = required && r.definition === undefined ? memory.lookup().definition : undefined;
      if (r.definition != null && typeof r.definition !== "string") throw new SeriesError("request", "정의 파일 경로를 확인하세요.");
      const selected = r.definition ?? remembered;
      if (required !== (selected !== undefined) || (required && typeof selected !== "string")) {
        throw new SeriesError("definition", "정의 파일을 선택하세요.");
      }
      const choice = selected !== undefined ? memory.select(selected) : undefined;
      const definition = choice?.definition, definitionRevision = choice?.definitionRevision;
      Object.assign(readerTarget, { definition, definitionRevision });
      const check = () => {
        if (!reader.active() || resolve(r.path) !== file || (selected && memory.select(selected).definitionRevision !== definitionRevision)) {
          throw new SeriesError("changed", "해석기 또는 입력 파일이 바뀌었습니다.");
        }
      };
      const remember = choice && r.remember !== false && r.action !== "preset-list" ? () => memory.remember(choice) : undefined;
      const prepared = await cache.prepareReader({ file, reader, definition, definitionRevision }, check, remember, r.action === "definition");
      try {
        const sourceStamp = prepared.verify();
        const receipt = { ...target, definition, definitionRevision, reused: prepared.reused,
          ...(r.action === "info" && { sourceStamp }) };
        if (r.action === "definition") {
          if (remember!()) throw new SeriesError("definition", "정의 파일 연결 기록의 JSON이 손상되어 저장할 수 없습니다.");
          return { code: undefined, receipt, definition };
        }
        if (r.action === "preset-list") {
          if (!presets) throw new Error("Missing preset directory");
          const names = prepared.snapshot.groups.flatMap(group => group.signals.map(s => s.name));
          return { code: undefined, receipt, ...listPresets(presets, names, r.name, registered, null, null, true) };
        }
        const groups = await readerGroups(cache, r.action === "info" ? undefined : r, prepared);
        prepared.verify();
        // The first snapshot can arrive before conversion has attempted to remember the choice.
        const definitionWarning = remember && r.definition
          ? prepared.reused ? remember() : memory.warning()
          : undefined;
        return { code: undefined, receipt, reader: r.reader, definition, remembered: !!remembered, definitionWarning,
          conversion: { state: prepared.snapshot.ready ? "ready" : "partial" }, groups };
      } finally { prepared.release(); }
    }
    if (input && typeof input === "object" && "action" in input) {
      if (input.action === "readers") {
        operation += ".readers";
        if (!("path" in input) || typeof input.path !== "string" || !input.path.trim()) throw new SeriesError("request", "파일 이름을 지정하세요.");
        const file = input.path;
        const rememberedOnly = "rememberedOnly" in input ? input.rememberedOnly : false;
        if (typeof rememberedOnly !== "boolean") throw new SeriesError("request", "정의 파일 기억 옵션을 확인하세요.");
        const saved = rememberedOnly ? rememberedReaders(cache.directory, resolve(file)) : undefined;
        const candidates = saved?.size === 0 ? [] : await matching(file);
        const readers = candidates.filter(({ declaration }) => !saved ||
          declaration.definitionExtension && saved.has(declaration.operation)).map(({ declaration }) => ({
          ...declaration, depth: fileActionMatchDepth(declaration, file),
        }));
        return { receipt: { operation, outcome: "success", path: file }, readers };
      }
      if (input.action === "definition") {
        operation += ".definition";
        return await readPlugin(input as Target & { action: "definition"; mode: "get" | "save" | "delete" });
      }
      if (input.action === "preset-save" || input.action === "preset-delete" || input.action === "preset-list") {
        operation += "." + input.action;
        const r = presetRequest(input);
        if (!presets) throw new Error("Missing preset directory");
        if (r.action !== "preset-list") {
          const result = changePreset(presets, r);
          return { receipt: { operation, outcome: "success", ...result }, ...result };
        }
        if (!r.path) return { receipt: { operation, outcome: "success" },
          readings: listReadings(presets, await pluginPresets()) };
        if (r.reader !== undefined || r.definition !== undefined) return await readPlugin({ ...r, path: r.path });
        const registered = await pluginPresets(r.name);
        const prepared = await prepare({ ...r, path: r.path });
        try {
          const { names, excluded, defaultTime, axis } = prepared.snapshot;
          const available = names.filter(name => !excluded.some(e => e.name === name));
          const result = listPresets(presets, available, r.name, registered, names[axis] ?? null, defaultTime ?? names[axis] ?? null);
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
    if (input.reader !== undefined || input.definition !== undefined) return await readPlugin(input);
    const prepared = await prepare(input);
    try {
      const { snapshot: s, size, revision, reused } = prepared;
      const data = input.action === "info" ? undefined : await query(cache, input, s, prepared.files, s.bytes < size);
      const sourceStamp = prepared.verify();
      return {
        receipt: { operation, outcome: "success", path: input.path, revision, reused,
          ...(input.action === "info" && { sourceStamp }) },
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
    return { receipt: { operation, ...readerTarget, outcome: refused ? "refused" : "failed" },
      preview: refused ? error.details?.preview : undefined, candidates: refused ? error.details?.candidates : undefined,
      excluded: refused ? error.details?.excluded : undefined, code: refused ? error.code : "engine",
      error: refused ? error.message : "시계열 변환이나 조회에 실패했습니다. 파일 접근 권한과 캐시 공간을 확인하세요." };
  }
}

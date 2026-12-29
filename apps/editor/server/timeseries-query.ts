import type { DuckDBConnection } from "@duckdb/node-api";
import { createSeriesCache, literal, readPath, SeriesError } from "./timeseries-cache.ts";
import type { Snapshot } from "./timeseries-convert.ts";

type Cache = ReturnType<typeof createSeriesCache>;
export type Query = { action: "view" | "measure"; signals: string[]; start: number; end: number; width?: number };

function numeric(value: unknown) {
  return typeof value === "number" && !Number.isFinite(value) ? String(value) : value;
}

// The rows next to the interval in file order. Every other part lies wholly on one side of each edge.
async function neighbours(c: DuckDBConnection, { start, end }: Query, [t, ...signals]: string[], order: string,
  files: string[], ranges: Snapshot["ranges"]) {
  const args: number[] = [];
  const row = (side: number, file: string | undefined, compare: string, edge: number, direction: string) => file === undefined ? []
    : [`(SELECT ${[side, t, ...signals]} FROM read_parquet(${literal(readPath(file))}, hive_partitioning=false)
      WHERE ${t} ${compare} $${args.push(edge)} ORDER BY ${order} ${direction} LIMIT 1)`];
  const sides = [
    ...row(0, files[ranges.filter(range => range[0] < start).length - 1], "<", start, "DESC"),
    ...row(1, files[ranges.findIndex(range => range[1] >= end)], ">=", end, "ASC"),
  ];
  const rows = sides.length ? (await c.runAndReadAll(sides.join(" UNION ALL "), args)).getRows() : [];
  return [0, 1].map(side => rows.find(row => row[0] === side));
}

export async function query(cache: Cache, r: Query, snapshot: Pick<Snapshot, "names" | "axis" | "excluded" | "start" | "end" | "ranges">,
  files: string[], partial: boolean) {
  const t = snapshot.axis < 0 ? "ordinal" : "c" + snapshot.axis;
  const signals = r.signals.map(name => {
    const excluded = snapshot.excluded.find(e => e.name === name);
    if (excluded) throw new SeriesError("column", excluded.reason === "empty" ? "빈 열입니다." : "문자 값이 있는 열입니다.", { excluded: [excluded] });
    const index = snapshot.names.indexOf(name);
    if (index < 0 || index === snapshot.axis) throw new SeriesError("column", "시간축을 제외한 신호 이름을 확인하세요.");
    return "c" + index;
  });
  if (r.action === "measure" && partial && (r.start < snapshot.start || r.end > snapshot.end)) {
    throw new SeriesError("converting", "요청 구간의 변환이 끝나지 않았습니다. 변환 후 다시 측정하세요.");
  }
  if (!files.length) return r.signals.map(name => r.action === "measure"
    ? { name, count: 0, mean: null, rms: null, min: null, max: null } : { name, columns: [] });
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
    // CSV ordinals span all parts. Reader groups have strictly increasing times and no ordinal.
    const order = "csv" in snapshot ? "ordinal" : t;
    const fields = signals.map(v => {
      const valid = `FILTER (WHERE ${v} IS NOT NULL)`;
      return `min(${t}) ${valid}, arg_min(${v}, ${order}), max(${t}) ${valid}, arg_max(${v}, ${order}),
        arg_min(${t}, (${v}, ${order})) ${valid}, min(${v}), arg_min(${t}, (-${v}, ${order})) ${valid}, max(${v}),
        count(${v}) < count(*), arg_min(${v} IS NULL, ${order}), arg_max(${v} IS NULL, ${order})`;
    });
    const rows = (await c.runAndReadAll(`
      SELECT least($3 - 1, floor((${t} - $1) / ($2::DOUBLE - $1::DOUBLE) * $3)) AS pixel,
        ${fields}
      ${from} GROUP BY pixel ORDER BY pixel`, [r.start, r.end, r.width!])).getRows();
    const [previous, next] = await neighbours(c, r, [t, ...signals], order, files, snapshot.ranges);
    return r.signals.map((name, i) => {
      let seen = false, pending = false;
      const base = 1 + 11 * i;
      const columns = rows.flatMap(row => {
        if (row[base] === null) {
          pending = true;
          return [];
        }
        const sample = (offset: number) => ({ time: Number(row[base + offset]), value: row[base + 1 + offset] });
        const gapBefore = seen && (pending || row[base + 9]);
        pending = row[base + 10] === true;
        seen = true;
        return [{ pixel: row[0], first: sample(0), last: sample(2), min: sample(4), max: sample(6),
          ...(gapBefore && { gapBefore: true }), ...(row[base + 8] && { gapInside: true }) }];
      });
      // A missing sample at either end of the interval separates it from the neighbour, as gapBefore does between columns.
      const neighbour = (row: typeof previous, gap: unknown) => !row || row[2 + i] === null || gap ? undefined
        : { time: Number(row[1]), value: row[2 + i] };
      const before = neighbour(previous, rows[0]?.[base + 9]), after = neighbour(next, rows.at(-1)?.[base + 10]);
      return { name, columns, ...(before && { before }), ...(after && { after }) };
    });
  } finally { c.closeSync(); }
}

export async function readerGroups(cache: Cache, request: Query | undefined,
  { snapshot, files }: Awaited<ReturnType<Cache["prepareReader"]>>) {
  const names = new Set(snapshot.groups.flatMap(g => g.signals.map(s => s.name)));
  if (request?.signals.some(name => !names.has(name))) throw new SeriesError("column", "신호 이름을 확인하세요.");
  const groups = [];
  for (const [group, { name, parent, signals, indices, ranges, axis, start, end }] of snapshot.groups.entries()) {
    const columns = signals.map(s => s.name);
    const selected = request?.signals.filter(name => columns.includes(name));
    if (request && !selected?.length) continue;
    const data = request && selected ? await query(cache, { ...request, signals: selected },
      { names: ["", ...columns], axis: 0, excluded: [], ranges, start: start ?? Infinity, end: end ?? -Infinity },
      indices.map(i => files[i]), !snapshot.ready) : undefined;
    // Only info carries the value dictionaries. Zooming and measuring reuse the same signal metadata.
    const descriptions = request ? signals.map(({ valueNames, ...signal }) => signal) : signals;
    groups.push({ group, name, parent, signals: descriptions, axis: { ...axis, start, end, name: axis.kind === "explicit" ? axis.name : undefined }, data });
  }
  return groups;
}

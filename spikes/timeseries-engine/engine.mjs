import { mkdirSync, mkdtempSync, readdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { DuckDBInstance } from '@duckdb/node-api';
import { isWide, signal, signalCount, timeScale, valueScale } from './data.mjs';

export const threads = 6;
export const groups = 32;
export const pixels = 2000;
export const rowGroups = [32_768, 122_880];
const factor = 8;
const levels = 5;
const rowKeyBase = 1_000_000_000;
const quote = (value) => "'" + value.replaceAll("'", "''") + "'";
const columns = (name) => Array.from({ length: signalCount(name) }, (_, i) => i + 1);
const sizes = (name) => Array.from({ length: levels }, (_, i) => (isWide(name) ? 6400 : 256) * factor ** i);
const fields = ['first', 'last', 'min', 'max'];
const raw = (base, groupSize) => base + '-' + groupSize + '.parquet';
const summary = (base, level, group) => base + '-summary/' + level + '-' + group + '.parquet';
const groupOf = (id) => Math.floor((id - 1) / groups);
const read = (file) => 'read_parquet(' + quote(file) + ')';
const key = (value, r, scale) => `(CAST(round((${value}) * ${scale}) AS BIGINT) * ${rowKeyBase} + (${r}))`;
const pack = (t, r, v) => `struct_pack(t := ${t}, r := ${r}, v := ${v})`;

export async function connect(directory) {
  const db = await DuckDBInstance.create(':memory:', {
    threads: String(threads), memory_limit: '5GB', preserve_insertion_order: 'true',
    temp_directory: directory + '/duckdb-spill', max_temp_directory_size: '8GB',
  });
  return { db, connection: await db.connect() };
}

function csv(base, name) {
  const schema = [
    ...(isWide(name) ? ['SEQ', 'YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND']
      .map((col) => col + ": 'INTEGER'") : []),
    "ELAPSED: 'DECIMAL(14," + (isWide(name) ? '3' : '6') + ")'",
    ...columns(name).map((id) => signal(id) + ": 'DOUBLE'"),
  ];
  return `read_csv(${quote(base + '.csv')}, auto_detect=false, header=true, delim=',',
    columns={${schema.join(',')}})`;
}

function csvRows(base, name, ids) {
  const ticks = `(ELAPSED * ${timeScale(name)})::BIGINT`;
  return `(SELECT ${ticks} AS t, ${isWide(name) ? 'SEQ::BIGINT' : ticks} AS r,
    ${ids.map(signal).join(',')} FROM ${csv(base, name)})`;
}

async function copy(connection, sql, file, rowGroup) {
  const pending = file + '.partial';
  await connection.run(`COPY (${sql}) TO ${quote(pending)}
    (FORMAT PARQUET, COMPRESSION ZSTD, ROW_GROUP_SIZE ${rowGroup}, OVERWRITE true)`);
  renameSync(pending, file);
}

export async function convert(connection, base, name, groupSize) {
  // The generator writes in time order. DuckDB preserves scan order for this projection.
  // Keeping the projection order avoids a global sort and its spill on large wide CSVs.
  await copy(connection, `SELECT * FROM ${csvRows(base, name, columns(name))}`, raw(base, groupSize), groupSize);
}

export async function layout(connection, base, groupSize) {
  const rows = (await connection.runAndReadAll(`SELECT row_group_num_rows::INTEGER,
    stats_min_value::DOUBLE, stats_max_value::DOUBLE
    FROM parquet_metadata(${quote(raw(base, groupSize))})
    WHERE path_in_schema='t' ORDER BY row_group_id`)).getRows();
  return { groups: rows.length, rows: rows.reduce((total, [count]) => total + count, 0),
    largestGroup: Math.max(...rows.map(([count]) => count)),
    timeRangesOrdered: rows.every(([, lo, hi], i) => lo !== null && hi !== null && (i === 0 || lo >= rows[i - 1][2])) };
}

export async function prefixPreview(connection, base, name, ids, groupSize) {
  const preview = base + '-prefix';
  // Preview covers only the prefix whose conversion has completed.
  await copy(connection, `SELECT * FROM ${csvRows(base, name, columns(name))} LIMIT 100000`,
    raw(preview, groupSize), groupSize);
  const [[end, count]] = (await connection.runAndReadAll(`SELECT (max(t) + 1)::DOUBLE, count(*)::DOUBLE
    FROM ${read(raw(preview, groupSize))}`)).getRows();
  const result = await view(connection, preview, name, 'V2', [0, end], pixels, ids, groupSize);
  const rowCount = result.reduce((total, row) => total + (row?.[0] ?? 0), 0);
  return { end, count, rowCount, bytes: statSync(raw(preview, groupSize)).size };
}

export async function chunkPreview(db, connection, base, name, ids, groupSize) {
  const folder = mkdtempSync(base + '-chunks-');
  const preview = await db.connect();
  const start = performance.now();
  let completeMs;
  let previewError;
  const writing = connection.run(`COPY (SELECT * FROM ${csvRows(base, name, columns(name))}) TO ${quote(folder)}
    (FORMAT PARQUET, COMPRESSION ZSTD, ROW_GROUP_SIZE ${groupSize}, ROW_GROUPS_PER_FILE 8)`)
    .then(() => { completeMs = performance.now() - start; }, (error) => { previewError = error; });
  let result;
  let unreadable = 0;
  try {
    while (completeMs === undefined && !previewError && !result) {
      for (const file of readdirSync(folder).filter((file) => file.endsWith('.parquet')).sort()) {
        const input = read(join(folder, file));
        let extent;
        try {
          [extent] = (await preview.runAndReadAll(`SELECT min(t)::DOUBLE, (max(t) + 1)::DOUBLE, count(*)::DOUBLE
            FROM ${input}`)).getRows();
        } catch (error) {
          if (!/parquet|file|magic|footer/i.test(error.message)) throw error;
          unreadable++;
          continue;
        }
        const [lo, hi, count] = extent;
        const bounds = [lo, hi];
        const scale = valueScale(name);
        const aggregates = ids.flatMap((id) => sourceAggregates(id, scale, false));
        const sql = `SELECT ${pixelSql(bounds, pixels)} AS pixel, count(*)::BIGINT AS n,${aggregates.join(',')}
          FROM ${input} GROUP BY pixel`;
        const series = await readView(preview, sql, pixels, ids);
        const rowCount = series.reduce((total, row) => total + (row?.[0] ?? 0), 0);
        result = { bounds, count, rowCount, firstViewMs: performance.now() - start,
          bytes: statSync(join(folder, file)).size };
        break;
      }
      if (!result) await setTimeout(50);
    }
  } finally {
    preview.closeSync();
    await writing;
  }
  if (previewError) throw previewError;
  const files = readdirSync(folder).filter((file) => file.endsWith('.parquet'));
  const totalBytes = files.reduce((total, file) => total + statSync(join(folder, file)).size, 0);
  return { ...result, completeMs, unreadable, files: files.length, totalBytes };
}

function measures(id) {
  const v = signal(id);
  return [`sum(${v}) AS s${id}`, `sum(${v} * ${v}) AS q${id}`];
}

function sourceAggregates(id, scale, statistics) {
  const v = signal(id);
  const sample = pack('t', 'r', v);
  return [
    `arg_min(${sample}, r) AS first${id}`,
    `arg_max(${sample}, r) AS last${id}`,
    `arg_min(${sample}, ${key(v, 'r', scale)}) AS min${id}`,
    `arg_min(${sample}, ${key('-' + v, 'r', scale)}) AS max${id}`,
    ...(statistics ? measures(id) : []),
  ];
}

function mergeAggregates(id, scale, statistics) {
  return [
    `arg_min(first${id}, first${id}.r) AS first${id}`,
    `arg_max(last${id}, last${id}.r) AS last${id}`,
    `arg_min(min${id}, ${key('min' + id + '.v', 'min' + id + '.r', scale)}) AS min${id}`,
    `arg_min(max${id}, ${key('-max' + id + '.v', 'max' + id + '.r', scale)}) AS max${id}`,
    ...(statistics ? [`sum(s${id}) AS s${id}`, `sum(q${id}) AS q${id}`] : []),
  ];
}

export async function summarize(connection, base, name, groupSize) {
  mkdirSync(base + '-summary', { recursive: true });
  const widths = sizes(name);
  const scale = valueScale(name);
  for (let at = 0; at < signalCount(name); at += groups) {
    const ids = columns(name).slice(at, at + groups);
    const group = groupOf(ids[0]);
    for (let level = 0; level < widths.length; level++) {
      const input = level === 0 ? read(raw(base, groupSize)) : read(summary(base, level - 1, group));
      const stats = ids.flatMap((id) => level === 0 ? sourceAggregates(id, scale, true) : mergeAggregates(id, scale, true));
      const count = level === 0 ? 'count(*)' : 'sum(n)';
      const time = level === 0 ? 't' : 'source.bin';
      await copy(connection, `SELECT (${time} // ${widths[level]}) * ${widths[level]} AS bin,
        ${count}::BIGINT AS n, ${stats.join(',')} FROM ${input} AS source GROUP BY 1 ORDER BY 1`,
      summary(base, level, group), 2048);
    }
  }
}

// Integer bins with inclusive start and exclusive end. Ceil makes this the
// inverse of floor((t - start) * columns / length), including sub-tick pixels.
export function intervals([start, end], bins) {
  return Array.from({ length: bins }, (_, p) => [
    start + Math.ceil(p * (end - start) / bins),
    start + Math.ceil((p + 1) * (end - start) / bins),
  ]);
}

function cover(start, end, widths) {
  const pieces = [];
  for (let level = 0; level < widths.length; level++) {
    const width = widths[level];
    const lo = Math.ceil(start / width) * width;
    const hi = Math.floor(end / width) * width;
    if (hi <= lo) break;
    if (start < lo) pieces.push([level - 1, start, lo]);
    if (hi < end) pieces.push([level - 1, hi, end]);
    start = lo;
    end = hi;
  }
  if (start < end) {
    const level = widths.findLastIndex((width) => start % width === 0 && end % width === 0);
    pieces.push([level, start, end]);
  }
  return pieces;
}

function plan(range, bins, name) {
  const widths = sizes(name);
  const ranges = new Map();
  for (const [pixel, [start, end]] of intervals(range, bins).entries()) {
    if (start === end) continue;
    for (const [level, lo, hi] of cover(start, end, widths)) {
      if (!ranges.has(level)) ranges.set(level, []);
      ranges.get(level).push([pixel, lo, hi]);
    }
  }
  return ranges;
}

const table = (ranges) => '(VALUES ' + ranges.map((range) => '(' + range.join(',') + ')').join(',') + ')';
const filter = ([start, end]) => `t >= ${start} AND t < ${end}`;

function inputFor(base, name, version, ids, groupSize) {
  return version === 'V1' ? csvRows(base, name, ids) : read(raw(base, groupSize));
}

function pixelSql([start, end], bins) {
  return `((t - ${start}) * ${bins} // ${end - start})::INTEGER`;
}

function sliceRange(ranges) {
  return [ranges[0][1], ranges.at(-1)[2]];
}

function summaryInput(base, name, level, ranges, ids, statistics) {
  const width = sizes(name)[level];
  const fieldsForSignals = (ids) => ids.flatMap((id) => statistics
    ? [`s${id}`, `q${id}`, `min${id}`, `max${id}`]
    : fields.map((field) => field + id));
  const signalGroups = [...new Set(ids.map(groupOf))];
  const [start, end] = sliceRange(ranges);
  const inputs = signalGroups.map((group, i) => {
    const projected = fieldsForSignals(ids.filter((id) => groupOf(id) === group));
    return `(SELECT bin, ${i === 0 ? 'n, ' : ''}${projected.join(',')}
      FROM ${read(summary(base, level, group))} WHERE bin >= ${start} AND bin < ${end}) AS g${i}`;
  });
  // Expand summary intervals to their exact bin keys to use a hash join.
  const keys = `(SELECT pixel, unnest(range(lo::BIGINT, hi::BIGINT, ${width})) AS bin
    FROM ${table(ranges)} AS ranges(pixel, lo, hi))`;
  const projected = ids.flatMap((id) => statistics
    ? [`s${id}`, `q${id}`, `min${id}.v AS min${id}`, `max${id}.v AS max${id}`]
    : fields.map((field) => field + id));
  return `SELECT pixel, n, ${projected.join(',')} FROM ${keys}
    JOIN ${inputs.join(' USING (bin) JOIN ')} USING (bin)`;
}

function rawInput(base, name, range, bins, ids, groupSize, partial, statistics) {
  const p = pixelSql(range, bins);
  const scale = valueScale(name);
  const aggregate = ids.flatMap((id) => statistics
    ? [...measures(id), `min(${signal(id)}) AS min${id}`, `max(${signal(id)}) AS max${id}`]
    : sourceAggregates(id, scale, false));
  const projection = `SELECT ${p} AS pixel, count(*)::BIGINT AS n, ${aggregate.join(',')}`;
  const join = partial
    ? ` JOIN ${table(partial)} AS edges(px, lo, hi) ON ${p} = px AND t >= lo AND t < hi`
    : '';
  return `${projection} FROM ${read(raw(base, groupSize))}${join}
    WHERE ${filter(partial ? sliceRange(partial) : range)} GROUP BY pixel`;
}

function viewSql(base, name, version, range, bins, ids, groupSize, useSummary) {
  const scale = valueScale(name);
  if (version !== 'V3' || !useSummary) {
    const aggregate = ids.flatMap((id) => sourceAggregates(id, scale, false));
    return `SELECT ${pixelSql(range, bins)} AS pixel, count(*)::BIGINT AS n, ${aggregate.join(',')}
      FROM ${inputFor(base, name, version, ids, groupSize)} WHERE ${filter(range)} GROUP BY pixel`;
  }
  const ranges = plan(range, bins, name);
  if (ranges.size === 1 && ranges.has(-1)) return rawInput(base, name, range, bins, ids, groupSize, null, false);
  const aggregate = ids.flatMap((id) => mergeAggregates(id, scale, false));
  const pieces = Array.from(ranges, ([level, windows]) => level === -1
    ? rawInput(base, name, range, bins, ids, groupSize, windows, false)
    : summaryInput(base, name, level, windows, ids, false));
  return `SELECT pixel, sum(n)::BIGINT AS n, ${aggregate.join(',')} FROM (${pieces.join(' UNION ALL ')})
    GROUP BY pixel`;
}

async function readView(connection, sql, bins, ids) {
  const values = ids.flatMap((id) => fields.flatMap((field) =>
    ['t', 'r', 'v'].map((key) => `${field}${id}.${key}::DOUBLE`)));
  const reader = await connection.runAndReadAll(`SELECT pixel, n::DOUBLE, ${values.join(',')} FROM (${sql})`);
  const output = Array(bins).fill(null);
  for (const [pixel, ...values] of reader.getRows()) output[pixel] = values;
  return output;
}

export async function view(connection, base, name, version, range, bins, ids, groupSize, useSummary = true) {
  const sql = viewSql(base, name, version, range, bins, ids, groupSize, useSummary);
  return readView(connection, sql, bins, ids);
}

export async function measure(connection, base, name, version, range, ids, groupSize, useSummary = false) {
  let sql;
  if (useSummary) {
    const ranges = plan(range, 1, name);
    const pieces = Array.from(ranges, ([level, windows]) => level === -1
      ? rawInput(base, name, range, 1, ids, groupSize, windows, true)
      : summaryInput(base, name, level, windows, ids, true));
    const sums = ids.flatMap((id) => [
      `sum(s${id}) AS s${id}`, `sum(q${id}) AS q${id}`, `min(min${id}) AS min${id}`, `max(max${id}) AS max${id}`,
    ]);
    sql = `SELECT sum(n)::DOUBLE AS n, ${sums.join(',')} FROM (${pieces.join(' UNION ALL ')})`;
  } else {
    const values = ids.flatMap((id) => [
      ...measures(id), `min(${signal(id)}) AS min${id}`, `max(${signal(id)}) AS max${id}`,
    ]);
    sql = `SELECT count(*)::DOUBLE AS n, ${values.join(',')}
      FROM ${inputFor(base, name, version, ids, groupSize)} WHERE ${filter(range)}`;
  }
  const [row] = (await connection.runAndReadAll(sql)).getRowObjects();
  return ids.map((id) => ({
    signal: id, count: row.n ?? 0, sum: row['s' + id], squares: row['q' + id],
    mean: row.n ? row['s' + id] / row.n : null,
    rms: row.n ? Math.sqrt(row['q' + id] / row.n) : null,
    min: row['min' + id] ?? null, max: row['max' + id] ?? null,
  }));
}

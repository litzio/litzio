import { resourceUsage, memoryUsage } from 'node:process';
import { performance } from 'node:perf_hooks';
import { dirname } from 'node:path';
import duckdb from '@duckdb/node-api';
import { dataPath, isWide, readTruth, selected, random } from './data.mjs';
import { connect, convert, layout, summarize, view, measure, prefixPreview, chunkPreview, intervals, pixels, threads } from './engine.mjs';

const workerStart = performance.now();
const [directory, name, version, mode, rowGroupText, repeatsText, samplesText] = process.argv.slice(2);
const base = dataPath(directory, name);
const truth = readTruth(base);
const rowGroup = Number(rowGroupText);
const repeats = Number(repeatsText);
const samples = Number(samplesText);
const ids = selected(name);
const { db, connection } = await connect(dirname(base));

const emit = (record) => console.log(JSON.stringify(record));
const stages = {};
const heartbeat = setInterval(() => emit({ heartbeat: true }), 60_000);
let rss;
const sampleRss = () => { rss = Math.max(rss, memoryUsage.rss()); };

async function timed(stage, task) {
  emit({ start: stage });
  rss = memoryUsage.rss();
  const sampler = setInterval(sampleRss, 25);
  const start = performance.now();
  try {
    const result = await task();
    const ms = performance.now() - start;
    sampleRss();
    const info = stages[stage] ??= { samplesMs: [], sampledRssBytes: 0 };
    info.samplesMs.push(Math.round(ms * 1000) / 1000);
    info.sampledRssBytes = Math.max(info.sampledRssBytes, rss);
    emit({ end: stage, ms, rss });
    return result;
  } finally {
    clearInterval(sampler);
  }
}

const allView = () => view(connection, base, name, version, truth.range, pixels, ids.slice(0, 3), rowGroup);
const rangeFor = (size, around) => {
  const length = Math.max(1, Math.floor((truth.range[1] - truth.range[0]) / size));
  const start = Math.min(truth.range[1] - length, Math.max(truth.range[0], Math.floor(around - length / 2)));
  return [start, start + length];
};

function transfer(result) {
  const attempts = [];
  for (let i = 0; i < 10; i++) {
    const start = performance.now();
    const json = JSON.stringify(result);
    const middle = performance.now();
    JSON.parse(json);
    const end = performance.now();
    attempts.push([middle - start, end - middle, Buffer.byteLength(json)]);
  }
  return { samples: attempts, float64Bytes: pixels * (1 + 12 * 3) * 8 };
}

function oracle(window, actual) {
  return actual.map((value, i) => {
    const expected = window.signals[i];
    const sum = Number(expected.sumScaled) / truth.scale;
    const squares = Number(expected.squaresScaled) / truth.scale ** 2;
    return {
      signal: value.signal, count: value.count === expected.count, extrema: value.min === expected.min && value.max === expected.max,
      relativeSumError: Math.abs(value.sum - sum) / Math.max(1, Math.abs(sum)),
      relativeSquareError: Math.abs(value.squares - squares) / Math.max(1, squares),
      meanError: Math.abs(value.mean - sum / expected.count),
      rmsError: Math.abs(value.rms - Math.sqrt(squares / expected.count)),
    };
  });
}

function seePoint(result, range, sample, signals) {
  const p = Math.floor((sample.t - range[0]) * result.length / (range[1] - range[0]));
  const row = result[p];
  if (!row) return false;
  const offset = 1 + 12 * signals.indexOf(sample.signal);
  for (let i = offset; i < offset + 12; i += 3) {
    if (row[i] === sample.t && row[i + 2] === sample.value) return true;
  }
  return false;
}

async function correctness() {
  const data = {};
  if (truth.gap) {
    const signals = Array.from({ length: 8 }, (_, i) => i + 1);
    const marked = await timed('verify.full', () =>
      view(connection, base, name, version, truth.range, pixels, signals, rowGroup));
    const buckets = intervals(truth.range, pixels);
    const gapPixels = buckets.flatMap(([lo, hi], i) => lo >= truth.gap[0] && hi <= truth.gap[1] && hi > lo ? [i] : []);
    const before = buckets.findIndex(([, hi]) => hi > truth.gap[0]) - 1;
    const after = buckets.findIndex(([lo]) => lo >= truth.gap[1]);
    data.gap = { empty: gapPixels.filter((i) => marked[i] === null).length, expected: gapPixels.length,
      neighborsOccupied: marked[before] !== null && marked[after] !== null };
    data.points = {};
    for (const size of [1, 10, 1000, 100000]) {
      const windows = size === 1 ? [truth.range] : [];
      for (const sample of truth.spikes) {
        if (!windows.some(([lo, hi]) => sample.t >= lo && sample.t < hi)) windows.push(rangeFor(size, sample.t));
      }
      const hits = new Map();
      for (const range of windows) {
        const result = size === 1 ? marked : await timed('verify.zoom.' + size, () =>
          view(connection, base, name, version, range, pixels, signals, rowGroup));
        for (const sample of truth.spikes.filter((s) => s.t >= range[0] && s.t < range[1])) {
          const key = sample.signal + ':' + sample.t;
          if (hits.has(key)) continue;
          const hit = { ...sample, seen: seePoint(result, range, sample, signals) };
          if (size === 100000 && sample.kind === 'pulse' && sample.t - 1 >= range[0] && sample.t + 1 < range[1]) {
            hit.isolated = [-1, 1].every((offset) => seePoint(result, range,
              { ...sample, t: sample.t + offset, value: 0 }, signals));
          }
          hits.set(key, hit);
        }
      }
      data.points[size] = [...hits.values()];
    }
    if (version === 'V3') {
      const raw = await timed('verify.raw.full', () =>
        view(connection, base, name, 'V2', truth.range, pixels, signals, rowGroup));
      data.fullMatchesRaw = JSON.stringify(marked) === JSON.stringify(raw);
    }
  } else {
    data.duplicates = [];
    for (const duplicate of truth.duplicates) {
      const [row] = await timed('verify.duplicates', () =>
        view(connection, base, name, version, [duplicate.t, duplicate.t + 1], 1, ids.slice(0, 3), rowGroup));
      data.duplicates.push({ ...duplicate, preserved: row?.[0] === 2 && row[2] === duplicate.first && row[5] === duplicate.last });
    }
    if (version === 'V3') {
      const aggregate = await allView();
      const raw = await timed('verify.raw.full', allViewRaw);
      data.fullMatchesRaw = JSON.stringify(aggregate) === JSON.stringify(raw);
    }
  }
  return data;
}

const allViewRaw = () => view(connection, base, name, 'V2', truth.range, pixels, ids.slice(0, 3), rowGroup);

function randomRanges(length, rng) {
  const travel = truth.range[1] - truth.range[0] - length;
  return Array.from({ length: samples }, () => {
    const start = truth.range[0] + Math.floor(rng() / 0x100000000 * (travel + 1));
    return [start, start + length];
  });
}

async function fixedDuration() {
  const length = isWide(name) ? 16_000_000 : 1_280_000;
  const ranges = randomRanges(length, random(95139));
  const query = (range) => view(connection, base, name, version, range, pixels, ids.slice(0, 3), rowGroup);
  await timed('fixed.warmup', () => query(ranges[0]));
  for (const range of ranges) await timed('fixed', () => query(range));
  return { length };
}

async function cacheComparison() {
  const rng = random(95139);
  const short = rangeFor(100000, truth.range[1] / 4);
  const query = (range) => view(connection, base, name, version, range, pixels, ids.slice(0, 3), rowGroup);
  const original = await timed('cache.reference', () => query(short));
  await connection.run('SET parquet_metadata_cache = true');
  const cached = await timed('cache.warmup', () => query(short));
  for (const size of [10, 1000, 100000]) {
    const length = Math.max(1, Math.floor((truth.range[1] - truth.range[0]) / size));
    for (const range of randomRanges(length, rng)) await timed('cache.' + size, () => query(range));
  }
  return { cacheMatches: JSON.stringify(cached) === JSON.stringify(original) };
}

async function queries() {
  let result;
  for (let i = 0; i < repeats; i++) result = await timed('full.warm', allView);
  const payload = transfer(result);
  const rng = random(95139);
  for (const size of [10, 1000, 100000]) {
    const length = Math.max(1, Math.floor((truth.range[1] - truth.range[0]) / size));
    const ranges = randomRanges(length, rng);
    for (const count of [3, 1, 8]) {
      for (const range of ranges.slice(0, count === 3 ? samples : 1)) {
        await timed('zoom.' + size + '.' + count, () =>
          view(connection, base, name, version, range, pixels, ids.slice(0, count), rowGroup));
      }
    }
  }
  const statistics = [];
  for (const [index, window] of truth.windows.entries()) {
    let actual;
    for (let i = 0; i < repeats; i++) {
      actual = await timed('measure.' + index, () =>
        measure(connection, base, name, version, window.range, ids.slice(0, 3), rowGroup));
    }
    const item = { range: window.range, actual, oracle: oracle(window, actual) };
    if (version === 'V3') {
      let summary;
      for (let i = 0; i < repeats; i++) {
        summary = await timed('measure.summary.' + index, () =>
          measure(connection, base, name, version, window.range, ids.slice(0, 3), rowGroup, true));
      }
      item.summary = summary;
      item.summaryDifference = summary.map((value, i) => ({
        signal: value.signal, count: value.count === actual[i].count,
        extrema: value.min === actual[i].min && value.max === actual[i].max,
        meanAbsolute: Math.abs(value.mean - actual[i].mean),
        rmsAbsolute: Math.abs(value.rms - actual[i].rms),
      }));
    }
    statistics.push(item);
  }
  return { payload, statistics, correctness: await correctness() };
}

let result;
try {
  if (mode === 'convert') await timed(mode, () => convert(connection, base, name, rowGroup));
  if (mode === 'summarize') await timed(mode, () => summarize(connection, base, name, rowGroup));
  if (mode === 'layout') result = await timed(mode, () => layout(connection, base, rowGroup));
  if (mode === 'prefix') result = await timed(mode, () => name === 'N-1G'
    ? chunkPreview(db, connection, base, name, ids.slice(0, 3), rowGroup)
    : prefixPreview(connection, base, name, ids.slice(0, 3), rowGroup));
  if (mode === 'open' || mode === 'first-open') {
    await timed('full.cold', allView);
    result = { startupAndViewMs: performance.now() - workerStart };
  }
  if (mode === 'query') result = await queries();
  if (mode === 'fixed') result = await fixedDuration();
  if (mode === 'cache') result = await cacheComparison();
  emit({ done: true, stages, result, duckdb: duckdb.version(), node: process.version,
    threads, maxRssBytes: resourceUsage().maxRSS * 1024 });
} finally {
  clearInterval(heartbeat);
  connection.closeSync();
  db.closeSync();
}

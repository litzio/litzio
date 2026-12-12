import { mkdirSync, openSync, closeSync, renameSync, writeSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { datasets, dataPath, isWide, narrowPulseLocations, random, selected, signal, signalCount, valueScale } from './data.mjs';

const [, , directory, name, seedText = '40971'] = process.argv;
const base = dataPath(directory, name);
const seed = Number(seedText);
if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('Invalid seed');
if (existsSync(base + '.csv') || existsSync(base + '.csv.partial')) throw new Error('CSV already exists');
mkdirSync(dirname(base), { recursive: true });

const slots = datasets[name];
const wide = isWide(name);
const rng = random(seed);
const scale = valueScale(name);
const measureSignals = selected(name).slice(0, 3);
const stat = () => ({ count: 0, sum: 0n, squares: 0n, batch: 0, batchSquares: 0, min: Infinity, max: -Infinity });
const stats = Array.from({ length: 3 }, () => measureSignals.map(stat));
const tenth = wide ? slots * 10 : slots / 10;
const statsRanges = [[0, null], [0, Math.floor(tenth)], [Math.floor(3 * tenth), Math.floor(4 * tenth)]];
const spikes = [];
const duplicates = [];
let duplicateCount = 0;
const changes = new Uint32Array(90);
const gap = wide ? null : [Math.floor(slots * 0.48), Math.floor(slots * 0.49)];
function flushStat(s) {
  s.sum += BigInt(s.batch);
  s.squares += BigInt(s.batchSquares);
  s.batch = 0;
  s.batchSquares = 0;
}
function addStat(s, q) {
  s.count++;
  s.batch += q;
  s.batchSquares += q * q;
  s.min = Math.min(s.min, q);
  s.max = Math.max(s.max, q);
  if (s.count % 512 === 0) flushStat(s);
}
function record(t, values) {
  for (let i = 0; i < values.length; i++) {
    addStat(stats[0][i], values[i]);
    if (t < statsRanges[1][1]) addStat(stats[1][i], values[i]);
    if (t >= statsRanges[2][0] && t < statsRanges[2][1]) addStat(stats[2][i], values[i]);
  }
}

const file = openSync(base + '.csv.partial', 'wx');
const prefix = wide ? '\ufeffSEQ,YEAR,MONTH,DAY,HOUR,MINUTE,SECOND,' : '';
let buffer = prefix + 'ELAPSED,' + Array.from({ length: signalCount(name) }, (_, i) => signal(i + 1)).join(',') + '\n';
let last = 0;
let rows = 0;
function writeRow(row) {
  buffer += row + '\n';
  rows++;
  if (rows % 8192 === 0) {
    writeSync(file, buffer);
    buffer = '';
  }
}

function generateWide() {
  const constants = Array.from({ length: 322 }, (_, i) => i < 205 ? rng() % 10 : 10 + rng() % 90).join(',');
  const analog = new Int32Array(90);
  const analogText = Array(90);
  const tail = Array(31);
  const stair = new Uint8Array(10);
  const origins = Array.from({ length: 90 }, (_, i) => i < 16 ? -240 : 110);
  let signals = '';
  let clock = '';
  let calendarSecond = -1;
  const measured = [0, 0, 0];
  for (let row = 0; row < slots; row++) {
    const duplicate = row > 0 && row % 3000 === 0;
    if (duplicate) {
      duplicateCount++;
      if (duplicates.length < 4) duplicates.push({ t: last, first: row - 1, last: row });
    } else {
      if (row > 0) {
        const jitter = rng() % 1000;
        last += jitter < 8 ? 99 + jitter : jitter < 160 ? 101 : 100;
      }
      const second = Math.floor(last / 1000);
      if (second !== calendarSecond) {
        const date = new Date(Date.UTC(2026, 0, 1) + second * 1000);
        clock = [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(),
          date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()].join(',');
        calendarSecond = second;
      }
      for (let i = 0; i < analog.length; i++) {
        const digits = 1 + i % 3;
        const factor = 10 ** digits;
        const draw = rng();
        if (row === 0 || (draw & 1023) < 175 + i * 7.4) {
          let next = origins[i] + (draw >>> 10) % 99;
          if (next === analog[i]) next += 1;
          analog[i] = next;
          analogText[i] = (next / factor).toFixed(digits);
          if (row > 0) changes[i]++;
        }
      }
      for (let i = 0; i < 12; i++) tail[i] = (row >>> (i % 5)) % 8;
      for (let i = 0; i < 10; i++) {
        if ((rng() & 127) === 0) stair[i] = (stair[i] + 1) % 10;
        tail[12 + i] = stair[i];
      }
      for (let i = 0; i < 9; i++) tail[22 + i] = 100 + rng() % 900;
      signals = constants + ',' + analogText.join(',') + ',' + tail.join(',');
      measured[0] = analog[0] * 100;
      measured[1] = analog[1] * 10;
      measured[2] = analog[2];
    }
    writeRow(row + ',' + clock + ',' + (last / 1000).toFixed(3) + ',' + signals);
    record(last, measured);
  }
}

function generateNarrow() {
  const period = 8192;
  const waves = Array.from({ length: 6 }, (_, i) => Array.from({ length: period }, (_, t) =>
    Math.round(scale * ((0.85 + i * 0.18) * Math.sin(t * Math.PI * 2 * (i + 1) / period)
      + 0.07 * Math.sin(t * Math.PI * 2 * (97 + i * 17) / period)))));
  const decimal = Array.from({ length: 4_600_001 }, (_, i) => ((i - 2_300_000) / scale).toFixed(6));
  const values = Array(8);
  const measured = [0, 0, 0];
  const pulse = (t, j) => {
    const period = j === 6 ? 128 : 256;
    const width = Math.floor(t / period) % 16 === 0 ? j - 5 : period / 4;
    return t % period < width ? 1 : 0;
  };
  const planted = new Map();
  for (const j of [0, 1, 2, 3, 4, 5, 7]) {
    for (const fraction of [0.12, 0.31, 0.76]) {
      const t = Math.floor(slots * fraction / 256) * 256 + 112 + j * 4;
      const value = j < 6 ? (fraction === 0.31 ? -1 : 1) * (3 + j) : 1;
      planted.set(t, { signal: j + 1, t, value, kind: j < 6 ? 'spike' : 'pulse' });
    }
  }
  for (const pulse of narrowPulseLocations(slots)) planted.set(pulse.t, pulse);
  for (let t = 0; t < slots; t++) {
    if (t >= gap[0] && t < gap[1]) continue;
    const noise = rng();
    const sample = planted.get(t);
    for (let j = 0; j < 6; j++) {
      const q = waves[j][t & (period - 1)] + (((noise >>> (5 * j)) & 31) - 16) * 727;
      values[j] = sample?.signal === j + 1 ? String(sample.value) : decimal[q + 2_300_000];
      if (j === 0) measured[0] = sample?.signal === 1 ? sample.value * scale : q;
      if (j === 2) measured[1] = sample?.signal === 3 ? sample.value * scale : q;
    }
    for (let j = 6; j < 8; j++) values[j] = sample?.signal === j + 1 ? 1 : pulse(t, j);
    measured[2] = values[6] * scale;
    if (sample) spikes.push(sample);
    writeRow((t / scale).toFixed(6) + ',' + values.join(','));
    record(t, measured);
    last = t;
  }
}

try {
  if (wide) generateWide();
  else generateNarrow();
  writeSync(file, buffer);
} finally {
  closeSync(file);
}
const windows = stats.map((group, i) => {
  const range = [statsRanges[i][0], statsRanges[i][1] ?? last + 1];
  return { range, signals: group.map((s, j) => {
    flushStat(s);
    return { signal: measureSignals[j], count: s.count, sumScaled: String(s.sum),
      squaresScaled: String(s.squares), min: s.min / scale, max: s.max / scale };
  }) };
});
renameSync(base + '.csv.partial', base + '.csv');
writeFileSync(base + '.truth.json', JSON.stringify({ name, seed, rows, range: [0, last + 1], scale,
  windows, spikes, gap, duplicates, duplicateCount,
  analogChangeRate: wide ? Array.from(changes, (count) => count / (rows - 1)) : null }, null, 2) + '\n');
console.log(JSON.stringify({ name, rows, end: last + 1 }));

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { dataPath, readTruth } from './data.mjs';
import { rowGroups } from './engine.mjs';

const [directory, output, ...requested] = process.argv.slice(2);
if (!directory || !output) throw new Error('Supply data and receipt directories');
const names = requested.length ? requested : ['W-1G', 'W-10G', 'N-1G', 'N-8G'];
const node = process.execPath;
const worker = fileURLToPath(new URL('./worker.mjs', import.meta.url));
const repeats = 3;
const timeout = 15 * 60_000;
const out = resolve(output);
const data = resolve(directory);
mkdirSync(out, { recursive: true });

function publicError(error) {
  let detail = error;
  for (const local of [data, out, process.cwd(), worker]) {
    detail = detail.replaceAll(local, '<local>').replaceAll(local.replaceAll('\\', '/'), '<local>');
  }
  return detail.split(/\r?\n/).find((line) => /Error:/.test(line)) ?? 'Worker exited before returning a receipt';
}

async function run(name, version, mode, rowGroup, sequence) {
  const label = [name, version, mode, rowGroup, sequence].join('.');
  const file = join(out, label + '.json');
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const sampleCount = name.endsWith('-small') ? 2 : 50;
  const receipt = await new Promise((resolve) => {
    const start = performance.now();
    const child = spawn(node, [worker, data, name, version, mode, String(rowGroup),
      String(repeats), String(sampleCount)], { windowsHide: true });
    const monitor = process.env.TIMESERIES_MONITOR;
    const monitorStage = (stage) => {
      if (!monitor) return;
      try {
        writeFileSync(monitor, JSON.stringify({ pid: child.pid, label, stage }));
      } catch (error) {
        if (error.code !== 'EBUSY') throw error;
      }
    };
    monitorStage('startup');
    let latest;
    let stderr = '';
    let stage = 'startup';
    let elapsedToViewMs;
    let timer;
    let exceeded = false;
    const partial = {};
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        exceeded = true;
        child.kill();
      }, timeout);
    };
    arm();
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-8192);
    });
    createInterface({ input: child.stdout }).on('line', (line) => {
      const event = JSON.parse(line);
      if (event.start) {
        stage = event.start;
        arm();
        monitorStage(stage);
      }
      if (event.end === 'full.cold') elapsedToViewMs = performance.now() - start;
      if (event.end) {
        const info = partial[event.end] ??= { samplesMs: [], sampledRssBytes: 0 };
        info.samplesMs.push(Math.round(event.ms * 1000) / 1000);
        info.sampledRssBytes = Math.max(info.sampledRssBytes, event.rss);
      }
      if (event.done) latest = event;
      if (event.heartbeat) console.log(label, stage, 'running');
    });
    child.on('error', (err) => { stderr += err.message; });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (exceeded) resolve({ timeoutMinutes: 15, stage, stages: partial });
      else if (code === 0 && latest) resolve({ ...latest, elapsedToViewMs, workerWallMs: performance.now() - start });
      else resolve({ stage, error: publicError(stderr), code, stages: partial });
    });
  });
  writeFileSync(file, JSON.stringify(receipt) + '\n');
  console.log(label, receipt.error ?? (receipt.timeoutMinutes ? '15-minute timeout'
    : Math.round(receipt.elapsedToViewMs ?? Object.values(receipt.stages)[0]?.samplesMs[0] ?? 0) + ' ms'));
  return receipt;
}

const good = (receipt) => receipt.done === true;
const phases = process.env.TIMESERIES_PHASES?.split(',') ?? ['baseline', 'columnar', 'csv', 'alternative', 'prefix'];

async function dataset(name) {
  const base = dataPath(data, name);
  const primary = rowGroups[0];
  if (phases.includes('baseline')) {
    for (let i = 0; i < repeats; i++) await run(name, 'V1', 'first-open', primary, i);
  }
  if (phases.includes('columnar')) {
    for (let i = 0; i < repeats; i++) {
      const converted = await run(name, 'V2', 'convert', primary, i);
      if (!good(converted)) break;
      await run(name, 'V2', 'first-open', primary, i);
      const summarized = await run(name, 'V3', 'summarize', primary, i);
      if (good(summarized)) await run(name, 'V3', 'first-open', primary, i);
    }
    for (const version of ['V2', 'V3']) {
      const prep = version === 'V2' ? base + '-' + primary + '.parquet' : base + '-summary/4-0.parquet';
      if (!existsSync(prep)) continue;
      for (let i = 0; i < repeats; i++) await run(name, version, 'open', primary, i);
      await run(name, version, 'query', primary, 0);
    }
  }
  if (phases.includes('csv')) {
    for (let i = 0; i < repeats; i++) await run(name, 'V1', 'open', primary, i);
    await run(name, 'V1', 'query', primary, 0);
  }
  if (phases.includes('alternative') && ['W-small', 'W-1G', 'N-1G'].includes(name)) {
    const alternative = rowGroups[1];
    const converted = await run(name, 'V2', 'convert', alternative, 0);
    if (good(converted)) await run(name, 'V2', 'query', alternative, 0);
  }
  if (phases.includes('alternative')) {
    for (const rowGroup of rowGroups) {
      if (existsSync(base + '-' + rowGroup + '.parquet')) await run(name, 'V2', 'layout', rowGroup, 0);
    }
    if (!name.endsWith('-small')) {
      for (const version of ['V2', 'V3']) {
        const prep = version === 'V2' ? base + '-' + primary + '.parquet' : base + '-summary/4-0.parquet';
        if (existsSync(prep)) {
          await run(name, version, 'fixed', primary, 0);
          await run(name, version, 'cache', primary, 0);
        }
      }
    }
  }
  if (phases.includes('prefix') && ['W-1G', 'N-1G'].includes(name)) {
    await run(name, 'V2', 'prefix', primary, 0);
  }
  const summaryDir = base + '-summary';
  const truth = readTruth(base);
  const bytes = { csv: statSync(base + '.csv').size, rows: truth.rows };
  for (const rowGroup of rowGroups) {
    const file = base + '-' + rowGroup + '.parquet';
    if (existsSync(file)) bytes['parquet_' + rowGroup] = statSync(file).size;
  }
  if (existsSync(summaryDir)) {
    bytes.summary = readdirSync(summaryDir).filter((file) => file.endsWith('.parquet'))
      .reduce((total, file) => total + statSync(join(summaryDir, file)).size, 0);
  }
  writeFileSync(join(out, name + '.bytes.json'), JSON.stringify(bytes) + '\n');
}

for (const name of names) await dataset(name);

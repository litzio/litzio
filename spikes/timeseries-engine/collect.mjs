import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [directory, output] = process.argv.slice(2);
if (!directory || !output) throw new Error('Supply the receipt directory and results filename');
const files = readdirSync(directory).filter((file) => /^[WN]-\w+\.(bytes|V[123]\..+)\.json$/.test(file));
const receipts = Object.fromEntries(files.map((file) => [file.slice(0, -5),
  JSON.parse(readFileSync(join(directory, file), 'utf8'))]));
const osSampleFile = join(directory, 'resources.jsonl');
const osSamples = {};
if (existsSync(osSampleFile)) {
  for (const line of readFileSync(osSampleFile, 'utf8').trim().split(/\r?\n/)) {
    if (!line) continue;
    const { label, stage, threads, rssBytes, peakRssBytes } = JSON.parse(line);
    const key = label + '.' + (stage ?? 'startup');
    const high = osSamples[key] ??= { polls: 0, peakThreads: 0, peakRssBytes: 0, processHighWaterBytes: 0 };
    high.polls++;
    high.peakThreads = Math.max(high.peakThreads, threads);
    high.peakRssBytes = Math.max(high.peakRssBytes, rssBytes);
    high.processHighWaterBytes = Math.max(high.processHighWaterBytes, peakRssBytes);
  }
}
writeFileSync(output, JSON.stringify({ receipts, osSamples }) + '\n');

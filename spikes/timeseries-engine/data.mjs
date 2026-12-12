import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

export const datasets = {
  'W-small': 9_100, 'W-1G': 720_000, 'W-10G': 7_250_000,
  'N-small': 51_200, 'N-1G': 12_800_000, 'N-8G': 100_000_000,
};

export const signal = (index) => 'SIG_' + String(index).padStart(4, '0');
export const isWide = (name) => name.startsWith('W');
export const signalCount = (name) => isWide(name) ? 443 : 8;
export const selected = (name) => isWide(name)
  ? [323, 324, 325, 1, 330, 415, 425, 443]
  : [1, 3, 7, 2, 4, 5, 6, 8];
export const timeScale = (name) => isWide(name) ? 1_000 : 1_000_000;
export const valueScale = (name) => isWide(name) ? 1_000 : 1_000_000;

export function random(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
}

export function dataPath(directory, name) {
  if (!directory || !Object.hasOwn(datasets, name)) {
    throw new Error('Supply the external data directory and a dataset name');
  }
  return join(resolve(directory), name);
}

export function readTruth(base) {
  return JSON.parse(readFileSync(base + '.truth.json', 'utf8'));
}

export function narrowPulseLocations(slots) {
  // Every sixteenth 128-tick PWM cycle in SIG_0007 is one sample wide.
  return [0.12, 0.31, 0.76].map((fraction) => ({
    signal: 7, t: Math.floor(slots * fraction / 2048) * 2048, value: 1, kind: 'pulse',
  }));
}

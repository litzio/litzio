export type Range = [number, number];
export const left = 96,
  right = 22,
  top = 22,
  bottom = 28;
export const span = ([a, b]: Range) => b - a;
export const fraction = (value: number, range: Range) => (value - range[0]) / span(range);
export const at = (p: number, range: Range) => (p <= 0 ? range[0] : p >= 1 ? range[1] : range[0] + p * span(range));

// Convert the inclusive right edge to the Host's exclusive bound, without swallowing a neighbour.
export function exclusive(end: number) {
  if (end >= Number.MAX_SAFE_INTEGER) return Number.MAX_SAFE_INTEGER;
  if (end === 0) return Number.MIN_VALUE;
  const bits = new DataView(new ArrayBuffer(8));
  bits.setFloat64(0, end);
  bits.setBigUint64(0, bits.getBigUint64(0) + (end > 0 ? 1n : -1n));
  return bits.getFloat64(0);
}

export function viewport(start: number, length: number, full: Range, previous: Range): Range {
  if (length >= span(full)) return full;
  const low = Math.max(full[0], Math.min(start, full[1] - length));
  const high = Math.min(full[1], low + length);
  return high > low ? [low, high] : previous;
}

const prefixes = ["q", "r", "y", "z", "a", "f", "p", "n", "µ", "m", "", "k", "M", "G", "T", "P", "E", "Z", "Y", "R", "Q"];
const base = prefixes.indexOf("");

export function parseSI(input: string) {
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:[eE]([+-]?\d+))?\s*([a-zA-Zµ]?)$/.exec(input.trim());
  if (!match) return NaN;
  const [, number, power, suffix] = match;
  const index = prefixes.indexOf(suffix === "u" ? "µ" : suffix);
  if (index < 0) return NaN;
  return Number(number + "e" + (Number(power ?? 0) + 3 * (index - base)));
}

export function formatSI(value: number) {
  const [digits, power] = value.toExponential().split("e");
  const group = Math.floor(Number(power) / 3);
  const suffix = prefixes[base + group];
  if (!suffix) return String(value);
  const scaled = Number(digits + "e" + (Number(power) - group * 3));
  return scaled + " " + suffix;
}

export function ticks(range: Range, count: number) {
  const step = span(range) / Math.max(2, count);
  const scale = 10 ** Math.floor(Math.log10(step));
  const gap = ([1, 2, 5, 10].find((n) => n * scale >= step) ?? 10) * scale;
  const first = Math.ceil(range[0] / gap);
  const result: { value: number; label: string }[] = [];
  for (let i = 0; i <= count + 1; i++) {
    const value = (first + i) * gap;
    if (!(value >= range[0] && value <= range[1])) continue;
    const rounded = Number(value.toPrecision(14));
    if (value === result.at(-1)?.value) continue;
    const label = formatSI(Math.abs(rounded - value) < gap / 4 ? rounded : value);
    result.push({ value, label });
  }
  // At binary64 precision even rescaling can collapse adjacent values.
  if (new Set(result.map((tick) => tick.label)).size !== result.length)
    for (const tick of result) tick.label = String(tick.value);
  return result;
}

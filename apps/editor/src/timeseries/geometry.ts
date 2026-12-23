export type Range = [number, number];
export const left = 96,
  right = 22,
  top = 22,
  bottom = 8;
/** Height of the time labels, which only the lowest graph has below it. */
export const axis = 20;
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

/** Zooms around a point that stays in place, given as a fraction of the range. */
export function zoomed(p: number, factor: number, range: Range, full: Range) {
  const length = span(range) * factor;
  return viewport(at(p, range) - p * length, length, full, range);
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

// One prefix for the whole axis, chosen from its largest tick.
function tickLabels(values: number[]) {
  const max = Math.max(...values.map(Math.abs));
  const group = max >= 1 && max < 10_000 ? 0 : Math.floor(Number(max.toExponential().split("e")[1]) / 3);
  const suffix = prefixes[base + group];
  return values.map(value => {
    if (!value || !suffix) return String(value);
    const [digits, power] = value.toExponential().split("e");
    return Number(digits + "e" + (Number(power) - group * 3)) + " " + suffix;
  });
}

export function ticks(range: Range, count: number) {
  const step = span(range) / Math.max(2, count);
  const scale = 10 ** Math.floor(Math.log10(step));
  const gap = ([1, 2, 5, 10].find((n) => n * scale >= step) ?? 10) * scale;
  const first = Math.ceil(range[0] / gap);
  const values: number[] = [], rounded: number[] = [];
  for (let i = 0; i <= count + 1; i++) {
    const value = (first + i) * gap;
    if (!(value >= range[0] && value <= range[1])) continue;
    if (value === values.at(-1)) continue;
    values.push(value);
    const short = Number(value.toPrecision(14));
    rounded.push(Math.abs(short - value) < gap / 4 ? short : value);
  }
  const labels = tickLabels(rounded);
  // At binary64 precision even rescaling can collapse adjacent values.
  const distinct = new Set(labels).size === labels.length;
  return values.map((value, i) => ({ value, label: distinct ? labels[i] : String(value) }));
}

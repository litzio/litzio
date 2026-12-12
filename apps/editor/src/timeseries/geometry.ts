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
    const label = String(Math.abs(rounded - value) < gap / 4 ? rounded : value);
    if (label !== result.at(-1)?.label) result.push({ value, label });
  }
  return result;
}

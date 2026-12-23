import { bottom, fraction, left, right, ticks, top, type Range } from "./geometry.ts";
import type { Point, Preset, Trace } from "./api.ts";

export const palette = {
  "--id-color-accent-blue": "Blue",
  "--id-color-danger": "Red",
  "--id-color-success": "Green",
  "--id-color-accent-violet": "Violet",
  "--id-color-warning": "Amber",
  "--id-color-accent-plum": "Plum",
  "--id-color-accent-teal": "Teal",
} as const satisfies Record<string, Capitalize<Color>>;

type Color = NonNullable<Preset["colors"]>[string];
const colorNames = new Map<string, Color>(
  Object.entries(palette).map(([token, label]) => [token, label.toLowerCase() as Color]),
);
const colorTokens = new Map([...colorNames].map(([token, name]) => [name, token]));

export function presetColors(selected: string[], manual: Map<string, string>) {
  const entries: [string, Color][] = [];
  for (const name of selected) {
    const token = manual.get(name);
    if (token) entries.push([name, colorNames.get(token)!]);
  }
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export function manualColors(preset: Preset) {
  const selected = new Set(preset.graphs.flatMap(graph => graph.signals));
  return new Map(Object.entries(preset.colors ?? {})
    .filter(([name]) => selected.has(name))
    .map(([name, color]) => [name, colorTokens.get(color)!]));
}

export function signalColors(names: string[], previous?: Map<string, string>, manual?: Map<string, string>) {
  const colors = new Map<string, string>();
  const usage = new Map(Object.keys(palette).map((key) => [key, 0]));
  for (const name of names) {
    const token = manual?.get(name) ?? previous?.get(name);
    if (token) {
      colors.set(name, token);
      usage.set(token, usage.get(token)! + 1);
    }
  }
  for (const name of names) {
    if (colors.has(name)) continue;
    const [token, count] = [...usage].reduce((a, b) => (b[1] < a[1] ? b : a));
    colors.set(name, token);
    usage.set(token, count + 1);
  }
  return colors;
}

/** Line styles in order of preference. The first is solid. */
export const dashes: readonly (readonly number[])[] = [[], [9, 4], [2, 4], [10, 4, 2, 4]];

/** Gives each signal an index into dashes. Only signals that share both a graph and a color differ. */
export function signalDashes(graphs: string[][], colors: Map<string, string>, previous?: Map<string, number>) {
  const rivals = new Map<string, Set<string>>();
  for (const names of graphs) for (const name of names) {
    const set = rivals.get(name) ?? new Set();
    rivals.set(name, set);
    for (const other of names) if (other !== name && colors.get(other) === colors.get(name)) set.add(other);
  }
  const styles = new Map<string, number>();
  const usage = (name: string) => {
    const counts = dashes.map(() => 0);
    for (const rival of rivals.get(name)!) {
      const style = styles.get(rival);
      if (style !== undefined) counts[style]++;
    }
    return counts;
  };
  for (const [name, others] of rivals) {
    const style = others.size ? previous?.get(name) : 0;
    if (style !== undefined && !usage(name)[style]) styles.set(name, style);
  }
  for (const name of rivals.keys()) {
    if (styles.has(name)) continue;
    const counts = usage(name);
    styles.set(name, counts.indexOf(Math.min(...counts)));
  }
  return styles;
}

export const format = (value: number | string | null | undefined) =>
  typeof value === "number" ? String(Number(value.toPrecision(7))) : (value ?? "—");

export function samples(trace: Trace) {
  const inside = trace.columns.flatMap(({ first, last, min, max, gapBefore, gapInside }) => {
    const same = (a: Point, b: Point) => a.time === b.time && a.value === b.value;
    const points = [first, min, max, last]
      .filter((point, i) => i === 0 || i === 3 || (!same(point, first) && !same(point, last)))
      .sort((a, b) => a.time - b.time)
      .filter((point, i, all) => !i || !same(point, all[i - 1]));
    // The summary does not locate a missing sample within a pixel.
    return points.map((point, i) => (i ? gapInside : gapBefore) ? { ...point, gap: true } : point);
  });
  return [trace.before ?? [], inside, trace.after ?? []].flat();
}

// The index of the first point at or after the time.
function indexAt(points: Point[], time: number) {
  let lo = 0,
    hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].time < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// The height of the drawn line. A step keeps its previous sample until the next one, other lines are
// straight between samples, and nothing is drawn across a gap or outside the recording.
export function valueAt(points: Point[], time: number, step = false) {
  const i = indexAt(points, time);
  const before = points[i - 1],
    after = points[i];
  if (after?.time === time) return after.value;
  if (!before || !after || after.gap) return undefined;
  if (step) return before.value;
  // This form keeps a constant signal exactly constant.
  return before.value + (after.value - before.value) * ((time - before.time) / (after.time - before.time));
}

// The part of a line inside the range, cut at its edges. A sample far outside would lose canvas
// precision when drawn, and its own value must not widen the automatic axis.
export function visible({ points, step }: Pick<PlotLine, "points" | "step">, [start, end]: Range) {
  const first = indexAt(points, start);
  let last = indexAt(points, end);
  while (points[last]?.time === end) last++;
  const line = points.slice(first, last);
  const low = valueAt(points, start, step), high = valueAt(points, end, step);
  if (low !== undefined && line[0]?.time !== start) line.unshift({ time: start, value: low });
  if (high !== undefined && line.at(-1)?.time !== end) line.push({ time: end, value: high });
  return line;
}

export function limits(series: Point[][]): Range {
  let low = Infinity,
    high = -Infinity;
  for (const line of series)
    for (const p of line) {
      low = Math.min(low, p.value);
      high = Math.max(high, p.value);
    }
  if (low > high) return [-1, 1];
  const pad = (high - low) * 0.08 || Math.abs(low) * 0.05 || 1;
  return [low - pad, high + pad];
}

export type PlotLine = { name: string; points: Point[]; token: string; dash: number; step: boolean };

// Canvas dashes follow the length of a line, so the steep strokes of a dense signal fill each other's gaps.
// Where a line sweeps the same height three times within a few pixels, leave the gaps at fixed x positions.
function dashedPen(ctx: CanvasRenderingContext2D, dash: readonly number[]) {
  const size = 12;
  const windows = new Map<number, { low: number; high: number; travel: number }>();
  const segments: { from: [number, number]; to: [number, number]; middle: number }[] = [];
  let last: [number, number];
  const period = dash.reduce((a, b) => a + b);
  function inked(x: number) {
    let rest = x % period, i = 0;
    while (rest >= dash[i]) rest -= dash[i++];
    return i % 2 === 0;
  }
  return {
    moveTo(x: number, y: number) {
      last = [x, y];
    },
    lineTo(x: number, y: number) {
      const from = last, middle = (from[0] + x) / 2, key = Math.floor(middle / size);
      last = [x, y];
      segments.push({ from, to: last, middle });
      const w = windows.get(key) ?? { low: Infinity, high: -Infinity, travel: 0 };
      windows.set(key, {
        low: Math.min(w.low, from[1], y), high: Math.max(w.high, from[1], y), travel: w.travel + Math.abs(y - from[1]),
      });
    },
    stroke() {
      const sparse = new Path2D(), dense = new Path2D();
      let end: [number, number] | undefined;
      for (const { from, to, middle } of segments) {
        const { low, high, travel } = windows.get(Math.floor(middle / size))!;
        if (travel > size && travel >= 3 * (high - low)) {
          end = undefined;
          if (!inked(middle)) continue;
          dense.moveTo(...from);
          dense.lineTo(...to);
        } else {
          if (end !== from) sparse.moveTo(...from);
          sparse.lineTo(...to);
          end = to;
        }
      }
      ctx.stroke(dense);
      ctx.setLineDash([...dash]);
      ctx.stroke(sparse);
      ctx.setLineDash([]);
    },
  };
}

/** Side of the square handle above a cursor. */
export const handle = 18;

/** Where the handles sit, or undefined outside the view. Close handles stand side by side so that each can be grabbed. */
export function handlePlaces(cursors: Range, x: Range, width: number) {
  const places = cursors.map(time => time < x[0] || time > x[1] ? undefined : left + fraction(time, x) * width);
  const [a, b] = places;
  const gap = handle + 2;
  if (a === undefined || b === undefined || Math.abs(a - b) >= gap) return places;
  const middle = (a + b) / 2, side = cursors[0] <= cursors[1] ? gap / 2 : -gap / 2;
  return [middle - side, middle + side];
}

function prepare(canvas: HTMLCanvasElement) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  const ratio = window.devicePixelRatio;
  if (canvas.width !== Math.round(w * ratio)) canvas.width = Math.round(w * ratio);
  if (canvas.height !== Math.round(h * ratio)) canvas.height = Math.round(h * ratio);
  const ctx = canvas.getContext("2d")!;
  const style = getComputedStyle(canvas);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h, font: style.fontFamily, color: (token: string) => style.getPropertyValue(token) };
}

export function draw(
  canvas: HTMLCanvasElement,
  x: Range,
  y: Range,
  cursors: Range,
  lines: PlotLine[],
  unit?: string,
  emphasized?: string,
) {
  if (canvas.clientWidth <= left + right || canvas.clientHeight <= top + bottom) return;
  const { ctx, w, h, font, color } = prepare(canvas);
  paintPlot(ctx, w, h, font, color, x, y, cursors, lines, unit, emphasized);
}

export function drawTimes(canvas: HTMLCanvasElement, x: Range) {
  if (canvas.clientWidth <= left + right) return;
  const { ctx, w, h, font, color } = prepare(canvas);
  paintTimes(ctx, w, h, font, color, x);
}

const tickFont = (font: string) => "12px " + font;

// Every graph draws a line at the same times, though only the lowest has their labels.
function timeTicks(ctx: CanvasRenderingContext2D, w: number, x: Range) {
  const width = w - left - right;
  let edge = 0;
  return ticks(x, Math.floor(width / 96)).flatMap(({ value, label }) => {
    const pos = left + fraction(value, x) * width;
    const half = ctx.measureText(label).width / 2;
    const center = Math.min(w - half - 4, Math.max(half + 4, pos));
    if (center - half < edge) return [];
    edge = center + half + 10;
    return { pos, center, label };
  });
}

export function paintTimes(ctx: CanvasRenderingContext2D, w: number, h: number, font: string, color: (token: string) => string, x: Range) {
  ctx.font = tickFont(font);
  ctx.fillStyle = color("--id-color-text-muted");
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  for (const { center, label } of timeTicks(ctx, w, x)) ctx.fillText(label, center, h / 2);
}

export function paintPlot(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  font: string,
  color: (token: string) => string,
  x: Range,
  y: Range,
  cursors: Range,
  lines: PlotLine[],
  unit?: string,
  emphasized?: string,
) {
  const width = w - left - right, height = h - top - bottom;
  const ink = color("--id-color-text-muted");
  const grid = color("--id-color-border-subtle");
  const px = (time: number) => left + fraction(time, x) * width;
  const py = (v: number) => top + (1 - fraction(v, y)) * height;
  ctx.font = tickFont(font);
  ctx.fillStyle = ink;
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.strokeStyle = grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const { value, label } of ticks(y, Math.floor(height / 40))) {
    const pos = py(value);
    ctx.moveTo(left, pos);
    ctx.lineTo(w - right, pos);
    ctx.fillText(label, left - 8, pos, left - 14);
  }
  if (unit) {
    ctx.textAlign = "left";
    ctx.fillText(unit, 12, top / 2, left - 24);
  }
  for (const { pos } of timeTicks(ctx, w, x)) {
    ctx.moveTo(pos, top);
    ctx.lineTo(pos, h - bottom);
  }
  ctx.stroke();
  const from = Math.max(x[0], Math.min(...cursors)), to = Math.min(x[1], Math.max(...cursors));
  if (to > from) {
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = color("--id-color-interaction");
    ctx.fillRect(px(from), top, px(to) - px(from), height);
    ctx.globalAlpha = 1;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(left - 1, top, width + 2, height);
  ctx.clip();
  const strong = lines.find(line => line.name === emphasized);
  // The emphasized line goes on top of the others.
  for (const line of strong ? [...lines.filter(line => line !== strong), strong] : lines) {
    const { token, dash, step } = line;
    const points = visible(line, x);
    ctx.strokeStyle = ctx.fillStyle = color(token);
    ctx.lineWidth = line === strong ? 2.8 : 1.4;
    ctx.globalAlpha = strong && line !== strong ? 0.25 : 1;
    ctx.beginPath();
    const pen = dash ? dashedPen(ctx, dashes[dash]) : ctx;
    points.forEach((point, i) => {
      const x = px(point.time), y = py(point.value);
      if (!i || point.gap) {
        pen.moveTo(x, y);
        if (!points[i + 1] || points[i + 1].gap) ctx.fillRect(x - 1, y - 1, 3, 3);
      } else {
        if (step) pen.lineTo(x, py(points[i - 1].value));
        pen.lineTo(x, y);
      }
    });
    pen.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = color("--id-color-text");
  ctx.lineWidth = 1;
  ctx.textAlign = "center";
  const places = handlePlaces(cursors, x, width);
  cursors.forEach((v, i) => {
    const place = places[i];
    if (place === undefined) return;
    const pos = px(v);
    ctx.setLineDash(i ? [4, 3] : []);
    ctx.beginPath();
    ctx.moveTo(pos, top);
    ctx.lineTo(pos, h - bottom);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.roundRect(place - handle / 2, (top - handle) / 2, handle, handle, 4);
    ctx.fillStyle = color("--id-color-surface");
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color("--id-color-text");
    ctx.fillText(i ? "B" : "A", place, top / 2);
  });
}

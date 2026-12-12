import assert from "node:assert/strict";
import test from "node:test";
import { samples, signalColors } from "../src/timeseries/draw.ts";
import { formatSI, parseSI, at, exclusive, fraction, ticks, viewport, type Range } from "../src/timeseries/geometry.ts";

test("a missing sample inside a pixel separates its extrema but preserves the next continuous segment", () => {
  const point = (time: number) => ({ time, value: time });
  const points = samples({ name: "x", columns: [
    { pixel: 0, first: point(0), last: point(3), min: point(0), max: point(3), gapInside: true },
    { pixel: 1, first: point(4), last: point(4), min: point(4), max: point(4) },
  ] });
  assert.deepEqual(points, [point(0), { ...point(3), gap: true }, point(4)]);
});

test("inclusive cursor endpoints advance by one representable time across zero and powers of two", () => {
  assert.equal(exclusive(-1), -1 + Number.EPSILON / 2);
  assert.equal(exclusive(0), Number.MIN_VALUE);
  assert.equal(exclusive(1), 1 + Number.EPSILON);
  assert.equal(exclusive(2 ** 52), 2 ** 52 + 1);
  assert.equal(exclusive(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
});

test("a narrow time window keeps distinct tick labels and clamps panning without changing scale", () => {
  const full: Range = [1e9, 1e9 + 10];
  const range = viewport(full[0] - 1, 0.125, full, full);
  assert.deepEqual(range, [1e9, 1e9 + 0.125]);
  assert.equal(fraction(at(0.25, range), range), 0.25);
  assert.deepEqual(viewport(full[1], 0.125, full, range), [full[1] - 0.125, full[1]]);
  const grid = ticks(range, 6);
  assert.ok(grid.length >= 2);
  for (const [index, tick] of grid.entries()) {
    assert.ok(tick.value >= range[0] && tick.value <= range[1]);
    if (index) assert.ok(parseSI(tick.label) > parseSI(grid[index - 1].label));
  }
});

test("selection retains active colors and fills unused slots before reusing the palette", () => {
  const names = [..."abcdefg"];
  const colors = signalColors(names);
  assert.equal(new Set(colors.values()).size, 7);
  const next = signalColors([..."gfedcbh"], colors);
  assert.equal(next.get("h"), colors.get("a"));
  for (const name of names.slice(1)) assert.equal(next.get(name), colors.get(name));
  const crowded = signalColors([..."abcdefgh"], colors);
  assert.equal(crowded.size, 8);
  assert.deepEqual(signalColors(names), colors);
  const blue = colors.get("a")!;
  const manual = new Map([["b", blue], ["c", blue]]);
  const preset = signalColors(["a", "b", "c"], undefined, manual);
  assert.equal(preset.get("b"), blue);
  assert.equal(preset.get("c"), blue);
  assert.notEqual(preset.get("a"), blue);
});

test("SI ticks use prefixes without units and preserve ordinary values", () => {
  for (const [value, label] of [
    [0, "0"], [1, "1"], [999.9, "999.9"], [0.0002, "200 µ"], [-0.003, "-3 m"], [3000, "3 k"], [1e6, "1 M"],
  ] as const) {
    assert.equal(formatSI(value), label);
    assert.equal(parseSI(label), value);
  }
  assert.ok(ticks([0, 0.001], 5).some(({ label }) => label === "200 µ"));
  assert.equal(parseSI("200u"), 0.0002);
  assert.equal(parseSI("0.5m"), 0.0005);
  assert.equal(parseSI("0.5M"), 500000);
  assert.equal(parseSI("3k"), 3000);
  assert.equal(parseSI("-1.2e-3"), -0.0012);
  for (const input of ["", "k", "3ms", "1kk", "0x10", "1e+"]) assert.ok(Number.isNaN(parseSI(input)));
});

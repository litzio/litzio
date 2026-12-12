import assert from "node:assert/strict";
import test from "node:test";
import { at, exclusive, fraction, ticks, viewport, type Range } from "../src/timeseries/geometry.ts";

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
    if (index) assert.ok(Number(tick.label) > Number(grid[index - 1].label));
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import { captureBounds } from "../src/screen-capture.ts";

test("capture only inside the content area at page zoom, rounding both edges inward", () => {
  const rect = { x: 10, y: 9, width: 70, height: 51 };
  const bounds = (change: Partial<typeof rect>) => captureBounds({ ...rect, ...change }, 1.25, [100, 75]);
  assert.deepEqual(bounds({}), { x: 13, y: 12, width: 87, height: 63 });
  assert.deepEqual(bounds({ width: 70.5, height: 51.25 }), bounds({}));
  for (const invalid of [{ x: -1 }, { y: NaN }, { x: Infinity }, { width: 0 }, { height: -1 },
    { width: 71 }, { y: 10 }, { height: 0.1 }]) assert.throws(() => bounds(invalid));
});

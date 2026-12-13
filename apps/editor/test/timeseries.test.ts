import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { createSeriesCache } from "../server/timeseries-cache.ts";
import { executeTimeseries } from "../server/timeseries.ts";
import { samples, signalColors } from "../src/timeseries/draw.ts";
import { formatSI, parseSI, at, exclusive, fraction, ticks, viewport, type Range } from "../src/timeseries/geometry.ts";

function csvFixture(t: TestContext, chunkSize?: number) {
  const root = new URL("../../../tmp/", import.meta.url);
  mkdirSync(root, { recursive: true });
  const directory = mkdtempSync(fileURLToPath(new URL("timeseries-", root)));
  const cache = createSeriesCache(path.join(directory, "cache"), chunkSize);
  t.after(async () => {
    await cache.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const file = path.join(directory, "samples.csv");
  const run = (input: object) => executeTimeseries(input, null, cache, path.join(directory, "presets"));
  return { file, run };
}

test("CSV non-finite signals become gaps across conversion parts and do not count as measurements", async t => {
  const first = "T,A,B\n1,2,NaN\n2,NaN,NaN\n3,6,NaN\n";
  const later = "4,Inf,NaN\n5,-Inf,NaN\n6,NaN,NaN\n7,10,NaN\n";
  const { file, run } = csvFixture(t, later.length);
  writeFileSync(file, first + later);
  const target = { path: file, timeColumn: "T" };
  const info = { ...target, action: "info" };
  let result = await run(info);
  assert.equal(result.conversion?.state, "partial", "error" in result ? result.error : undefined);
  assert.ok(result.conversion && "bytes" in result.conversion);
  assert.equal(result.conversion.bytes, first.length);
  while (result.conversion?.state === "partial") {
    await new Promise(resolve => setImmediate(resolve));
    result = await run(info);
  }
  assert.equal(result.conversion?.state, "ready", "error" in result ? result.error : undefined);
  assert.ok("excluded" in result);
  assert.deepEqual(result.excluded, [{ name: "B", reason: "empty" }]);
  assert.deepEqual(result.groups?.[0].axis, { kind: "explicit", name: "T", start: 1, end: 7 });
  const range = { ...target, signals: ["A"], start: 1, end: 8 };
  const view = await run({ ...range, action: "view", width: 7 });
  assert.deepEqual(view.groups?.[0].data?.[0], { name: "A", columns: [
    { pixel: 0, first: { time: 1, value: 2 }, last: { time: 1, value: 2 }, min: { time: 1, value: 2 }, max: { time: 1, value: 2 } },
    { pixel: 2, first: { time: 3, value: 6 }, last: { time: 3, value: 6 }, min: { time: 3, value: 6 }, max: { time: 3, value: 6 }, gapBefore: true },
    { pixel: 6, first: { time: 7, value: 10 }, last: { time: 7, value: 10 }, min: { time: 7, value: 10 }, max: { time: 7, value: 10 }, gapBefore: true },
  ] });
  const measurement = await run({ ...range, action: "measure" });
  assert.deepEqual(measurement.groups?.[0].data?.[0],
    { name: "A", count: 3, mean: 6, rms: Math.sqrt(140 / 3), min: 2, max: 10 });

  writeFileSync(file, "T,A\n1,2\nNaN,3\n");
  const invalidTime = await run(info);
  assert.equal(invalidTime.code, "time");
  assert.match(invalidTime.error ?? "", /3행.*T.*NaN/);
});

test("CSV duplicate headers preserve original names and resolve generated names throughout queries", async t => {
  const { file, run } = csvFixture(t);
  writeFileSync(file, 'T, A ,"A",A,A (2),T\n1,2,8,12,4,10\n2,3,9,13,5,20\n');
  const preview = await run({ path: file, action: "info", preview: true });
  const signals = ["A", "A (3)", "A (4)", "A (2)"];
  assert.equal(preview.code, "settings");
  const candidate = preview.candidates?.[0];
  assert.ok(candidate && "names" in candidate, preview.error);
  assert.deepEqual(candidate.names, ["T", ...signals, "T (2)"]);
  const target = { path: file, timeColumn: "T (2)" };
  const info = await run({ ...target, action: "info" });
  assert.ok("timeColumn" in info);
  assert.equal(info.timeColumn, "T (2)");
  assert.deepEqual(info.groups?.[0].signals.map(signal => signal.name), ["T", ...signals]);
  const result = await run({ ...target, action: "measure", signals, start: 10, end: 20 });
  assert.deepEqual(result.groups?.[0].data, [2, 8, 12, 4].map((value, i) =>
    ({ name: signals[i], count: 1, mean: value, rms: value, min: value, max: value })));
  const preset = { graphs: [{ signals }], timeColumn: target.timeColumn };
  const saved = await run({ action: "preset-save", name: "Samples", preset });
  assert.equal(saved.code, undefined);
  const presets = await run({ ...target, action: "preset-list", name: "Samples" });
  assert.ok("candidates" in presets);
  assert.deepEqual(presets.candidates?.[0], {
    source: "user", name: "Samples", preset, revision: saved.receipt.revision,
    matched: signals, missing: [], ratio: 1,
  });
});

test("CSV reports the row width mismatch found after the detection window", async t => {
  const { file, run } = csvFixture(t);
  const prefix = "\nT,A\n1,2\n2,3\n";
  writeFileSync(file, "x".repeat(2 ** 20 - prefix.length) + prefix + "3,4,5\n");
  const request = { path: file, action: "info", timeColumn: "T" };
  let result = await run(request);
  assert.equal(result.conversion?.state, "partial");
  while (result.conversion?.state === "partial") {
    await new Promise(resolve => setImmediate(resolve));
    result = await run(request);
  }
  assert.equal(result.code, "csv");
  assert.match(result.error ?? "", /1048576바이트 이후 1번째 줄의 열은 3개.*2개로 고치세요/);
});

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

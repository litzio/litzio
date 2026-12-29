import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { createSeriesCache } from "../server/timeseries-cache.ts";
import type { Reader } from "../server/timeseries-reader.ts";
import { executeTimeseries } from "../server/timeseries.ts";
import { imageLayout, imageSize } from "../src/timeseries/graph-image.ts";
import { shortenName, shortNames } from "../src/timeseries/names.ts";
import { handlePlaces, limits, samples, valueAt, signalColors, signalDashes, visible } from "../src/timeseries/draw.ts";
import { parseSI, at, exclusive, fraction, ticks, viewport, type Range } from "../src/timeseries/geometry.ts";

test("graph image sizes preserve composition and make room for legends", () => {
  for (const invalid of ["", "800x450", "640×359", "3841×2160", "900.5×500", "800×450×2"]) {
    assert.equal(imageSize(invalid), "1600×900");
  }
  assert.equal(imageSize("640×360"), "640×360");
  assert.equal(imageSize("3840×2160"), "3840×2160");
  const small = imageLayout("800×450");
  const large = imageLayout("1920×1080");
  assert.equal(large.plotHeight(0), small.plotHeight(0));
  assert.equal(large.scale, 2.4);
  assert.equal(large.queryWidth, Math.round(small.queryWidth * large.scale));
  assert.equal(small.plotHeight(2), small.plotHeight(0) - 44);
  assert.equal(small.plotHeight(20), 150);
  assert.equal(imageLayout("3840×360").plotHeight(0), 150);
});

test("short names keep what tells signals apart in the file and under their group", () => {
  type Group = [name: string | undefined, names: string[]];
  const cases: [rule: string, groups: Group[], file: string[], list?: string[]][] = [
    ["group name", [["Pump", ["Pump.Speed", "Pump Torque", "PumpLoad"]]], ["Speed", "Torque", "PumpLoad"]],
    ["common words end at a separator", [["Rig", ["Rig.RIG_CAL_MainGain", "Rig.RIG_CAL_MainOffset"]]], ["MainGain", "MainOffset"]],
    ["common words need 4 characters", [["Rig", ["AB_Gain", "AB_Offset"]]], ["AB_Gain", "AB_Offset"]],
    ["step back to readable names", [["Cell", ["Cell_Voltage_1", "Cell_Voltage_2"]]], ["Voltage_1", "Voltage_2"]],
    ["step back within common words", [[undefined, ["Main_Cell_Voltage_1", "Main_Cell_Voltage_2"]]], ["Voltage_1", "Voltage_2"]],
    ["step back into the group name", [["Bus_Voltage", ["Bus_Voltage.a", "Bus_Voltage.b"]]], ["Voltage.a", "Voltage.b"]],
    ["nothing readable remains", [["V", ["V_a", "V_b"]]], ["V_a", "V_b"]],
    ["CSV without a group name", [[undefined, ["Motor speed", "Motor torque", "Time"]]], ["Motor speed", "Motor torque", "Time"]],
    ["one signal keeps its words", [["Fan", ["Fan.Outlet_Temperature"]]], ["Outlet_Temperature"]],
    ["same short name in two groups", [["Left", ["Left.Enable", "Left.Level"]], ["Right", ["Right.Enable"]]],
      ["Left · Enable", "Level", "Right · Enable"], ["Enable", "Level", "Enable"]],
    ["same short name in one group", [["Pump", ["Pump.Speed", "Speed"]]], ["Pump.Speed", "Speed"]],
    ["Korean", [["충전기", ["충전기.출력_전압_평균", "충전기.출력_전압_최대"]]], ["평균", "최대"]],
  ];
  for (const [rule, groups, file, list = file] of cases) {
    const result = shortNames(groups.map(([name, names]) => ({ name, title: name ?? "Group 1", names })));
    assert.deepEqual([...result.file.values()], file, rule);
    assert.deepEqual([...result.list.values()], list, rule);
  }
});

test("a shortened name keeps a whole last word and drops its start in a narrow place", () => {
  const cases: [name: string, width: number, short: string][] = [
    ["CalibrationGain", 15, "CalibrationGain"],
    ["Aux_LowSideVoltageGain", 21, "Aux_LowSi…VoltageGain"],
    ["Aux_LowSideVoltageGain", 17, "Aux_L…VoltageGain"],
    ["FaultLatch_PrimaryOverCurrent", 19, "FaultLa…OverCurrent"],
    ["FaultLatch_PrimaryOverCurrent", 12, "…OverCurrent"],
    ["FaultLatch_PrimaryOverCurrent", 11, "…Current"],
    ["FaultLatch_PrimaryOverCurrent", 7, "…urrent"],
    ["Plate Temperature 1", 16, "…Temperature 1"],
    ["Main sensor output", 14, "…sensor output"],
    ["Left · Enable", 10, "…Enable"],
    ["temperaturesensor", 13, "temper…sensor"],
    ["출력_전압_평균", 7, "…전압_평균"],
    ["Gain", 1, "…"],
  ];
  for (const [name, width, short] of cases) {
    assert.equal(shortenName(name, width, 1, (from, to) => to - from), short, name + " in " + width);
  }
});

test("cursor handles stay apart in the order of their times and leave with their cursor", () => {
  const places = (cursors: Range) => handlePlaces(cursors, [0, 10], 1000);
  assert.deepEqual(places([2, 8]), [296, 896]);
  assert.deepEqual(places([10, 10]), [1086, 1106]);
  assert.deepEqual(places([5.01, 5]), [606.5, 586.5]);
  assert.deepEqual(places([-1, 0]), [undefined, 96]);
});

test("values require a connected line and keep the first sample at an exact time", () => {
  const points = [{ time: 1, value: 3 }, { time: 3, value: 5, gap: true }, { time: 3, value: 7 }];
  for (const time of [0, 2, 4]) assert.equal(valueAt(points, time), undefined);
  assert.equal(valueAt(points, 3), 5);
});

test("a step reads the value held from the previous sample and nothing across a gap", () => {
  const points = [{ time: 1, value: 3 }, { time: 3, value: 5 }, { time: 5, value: 7, gap: true }];
  for (const [time, value] of [[0, undefined], [1, 3], [2.9, 3], [3, 5], [4, undefined], [5, 7], [6, undefined]] as const) {
    assert.equal(valueAt(points, time, true), value);
  }
});

test("neighbouring samples carry a line to the edges without widening the axis or crossing a gap", () => {
  const before = { time: 0, value: 0 }, after = { time: 10, value: 100 };
  const between = samples({ name: "x", columns: [], before, after });
  assert.deepEqual(visible({ points: between, step: false }, [2, 4]), [{ time: 2, value: 20 }, { time: 4, value: 40 }]);
  assert.deepEqual(visible({ points: between, step: true }, [2, 4]), [{ time: 2, value: 0 }, { time: 4, value: 0 }]);
  assert.equal(valueAt(between, 4), 40);
  assert.equal(valueAt(between, 6), 60);
  assert.equal(valueAt(between, 10), 100);
  assert.equal(valueAt(between, 6, true), 0);
  const [low, high] = limits([visible({ points: between, step: false }, [2, 4])]);
  assert.ok(low > 0 && high < 50);

  const sample = { time: 5, value: 60 };
  const column = { pixel: 1, first: sample, last: sample, min: sample, max: sample };
  const joined = samples({ name: "x", columns: [column], before, after });
  assert.deepEqual(visible({ points: joined, step: false }, [4, 6]), [{ time: 4, value: 48 }, sample, { time: 6, value: 68 }]);
  assert.deepEqual(visible({ points: joined, step: true }, [4, 6]), [{ time: 4, value: 0 }, sample, { time: 6, value: 60 }]);
  // The previous step ends exactly at the left edge, so its value is not on screen.
  assert.deepEqual(visible({ points: joined, step: true }, [5, 6]), [sample, { time: 6, value: 60 }]);

  // Rounding must not turn a constant signal into a slope that the axis would magnify.
  const constant = [0, 3, 7, 10].map(time => ({ time, value: 0.1 }));
  assert.ok(visible({ points: constant, step: false }, [1.1, 8.3]).every(point => point.value === 0.1));

  // Without a neighbour the recording ends or a sample is missing there.
  for (const trace of [{ before }, { after }]) {
    assert.deepEqual(visible({ points: samples({ name: "x", columns: [], ...trace }), step: true }, [2, 4]), []);
  }
  const broken = samples({ name: "x", columns: [column, { ...column, gapBefore: true }], before });
  assert.deepEqual(visible({ points: broken, step: false }, [4, 6]).length, 3);
  assert.equal(visible({ points: [before, { ...after, gap: true }], step: false }, [2, 4]).length, 0);
});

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
  return { file, run, cache };
}

test("opening a CSV without a saved definition does not start the plugin host", async t => {
  const { file, cache } = csvFixture(t);
  writeFileSync(file, "Elapsed,Level\n0,4\n1,3\n");
  const plugins = t.mock.fn(() => undefined);
  const run = (input: object) => executeTimeseries({ path: file, ...input }, null, cache, undefined, plugins);
  const lookup = await run({ action: "readers", rememberedOnly: true });
  assert.ok("readers" in lookup);
  assert.deepEqual(lookup.readers, []);
  assert.equal((await run({ action: "info" })).receipt.outcome, "success");
  assert.equal(plugins.mock.callCount(), 0);
});

function readerFixture(t: TestContext, signal: object = { name: "A", kind: "analog" }, group: object = {}) {
  const { file, cache } = csvFixture(t);
  const table = path.join(path.dirname(file), "timeseries-definitions.json");
  const definition = path.join(path.dirname(file), "signals.dbc");
  writeFileSync(file, "sample");
  writeFileSync(definition, "signals");
  let append!: (batch: unknown) => Promise<void>;
  const reader: Reader = {
    declaration: { operation: "test.read", extensions: [".csv"], definitionExtension: ".dbc",
      title: "Read", plugin: "test", pluginName: "Test" },
    digest: "test", active: () => true,
    bind(_, send) { append = send; return () => true; },
    async invoke({ id, path }) {
      if (!path) return { id, state: "succeeded" };
      await append({ group: 0, groups: [{ ...group, axis: { kind: "explicit", name: "T" },
        signals: [signal] }], rows: [[0, 1], [1, 2]] });
      return { id };
    },
  };
  const run = (input: object) => executeTimeseries({ path: file, reader: reader.declaration.operation, ...input },
    null, cache, undefined, () => ({ timeseriesReaders: async () => [reader], timeseriesPresets: async () => [] }));
  return { run, definition, table };
}

test("reader value names are validated and survive conversion only in info responses", async t => {
  const valueNames = [{ value: 1, name: "Idle" }, { value: 2, name: "Running" }];
  const signal = { name: "A", kind: "step", unit: "V" };
  for (const invalid of [
    { ...signal, valueNames: [valueNames[0], { value: 1, name: "Other" }] },
    { ...signal, valueNames: [{ value: 2, name: " " }] },
    { ...signal, kind: "analog", valueNames },
  ]) {
    const { run, definition } = readerFixture(t, invalid);
    assert.equal((await run({ action: "info", definition })).code, "reader");
  }
  for (const group of [{ parent: 3 }, { parent: " " }, { parent: "A\nB" }, { extra: "unknown" }]) {
    const { run, definition } = readerFixture(t, signal, group);
    assert.equal((await run({ action: "info", definition })).code, "reader");
  }
  const named = { ...signal, valueNames };
  const { run, definition } = readerFixture(t, named, { parent: "CH1" });
  const info = { action: "info", definition };
  let result = await run(info);
  assert.partialDeepStrictEqual(result.groups?.[0], { parent: "CH1" });
  assert.deepEqual(result.groups?.[0].signals, [named]);
  while (result.conversion?.state === "partial") {
    await new Promise(resolve => setImmediate(resolve));
    result = await run(info);
  }
  assert.equal(result.receipt.reused, true);
  assert.partialDeepStrictEqual(result.groups?.[0], { parent: "CH1" });
  assert.deepEqual(result.groups?.[0].signals, [named]);
  for (const query of [{ action: "view", width: 2 }, { action: "measure" }]) {
    const response = await run({ ...query, definition, signals: ["A"], start: 0, end: 2 });
    assert.partialDeepStrictEqual(response.groups?.[0], { parent: "CH1" });
    assert.deepEqual(response.groups?.[0].signals, [signal]);
  }
});

test("broken definition JSON permits reading but refuses explicit save without replacing the record", async t => {
  const { run, definition, table } = readerFixture(t);
  writeFileSync(table, '{"logs":');
  const info = { action: "info", definition };
  const first = await run(info);
  assert.equal(first.receipt.outcome, "success");
  let ready = first;
  while (ready.conversion?.state === "partial") {
    await new Promise(resolve => setImmediate(resolve));
    ready = await run(info);
  }
  assert.equal(ready.conversion?.state, "ready");
  assert.equal(ready.receipt.reused, true);
  const save = await run({ action: "definition", mode: "save", definition });
  assert.equal(save.receipt.outcome, "refused");
  assert.equal(save.code, "definition");
  assert.match(save.error!, /기록/);
  for (const result of [first, ready]) {
    assert.ok("definitionWarning" in result && result.definitionWarning === "invalid-json");
  }
  const get = { action: "definition", mode: "get" };
  const found = await run(get);
  assert.equal(found.receipt.outcome, "success");
  assert.ok(!("definition" in found) && !("candidate" in found));
  assert.equal((await run({ action: "definition", mode: "delete" })).receipt.outcome, "success");
  assert.equal(readFileSync(table, "utf8"), '{"logs":');
  rmSync(table);
  mkdirSync(table);
  assert.equal((await run(get)).code, "engine");
});

test("DuckDB initialization is shared and retries only after failure", async t => {
  const { cache } = csvFixture(t);
  const { DuckDBInstance } = (await import("@duckdb/node-api")).default;
  const create = t.mock.method(DuckDBInstance, "create");
  create.mock.mockImplementationOnce(async () => { throw new Error("temporary failure"); });
  await Promise.all([assert.rejects(cache.connect(), /temporary failure/), assert.rejects(cache.connect(), /temporary failure/)]);
  (await cache.connect()).closeSync();
  (await cache.connect()).closeSync();
  assert.equal(create.mock.callCount(), 2);
});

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
  // Rows 2, 4, 5 and 6 are missing. They separate the interval from its neighbours on either side of an edge.
  const before = { time: 1, value: 2 }, after = { time: 3, value: 6 };
  for (const [start, end, neighbours] of [
    [1.2, 1.8, { before }], [2.2, 2.8, { after }], [2, 4, {}], [2, 7, {}], [4, 7, {}], [3, 3.5, {}], [0, 0.5, { after: before }], [8, 9, { before: { time: 7, value: 10 } }],
  ] as const) {
    const data = (await run({ ...range, action: "view", width: 1, start, end })).groups?.[0].data?.[0];
    assert.ok(data && "columns" in data);
    const { name, columns, ...rest } = data;
    assert.deepEqual(rest, neighbours, start + " to " + end);
  }
  const measurement = await run({ ...range, action: "measure" });
  assert.deepEqual(measurement.groups?.[0].data?.[0],
    { name: "A", count: 3, mean: 6, rms: Math.sqrt(140 / 3), min: 2, max: 10 });

  writeFileSync(file, "T,A\n1,2\nNaN,3\n");
  const invalidTime = await run(info);
  assert.equal(invalidTime.code, "time");
  assert.match(invalidTime.error ?? "", /3행.*T.*NaN/);

  writeFileSync(file, first + "2,88,NaN\n4,9,NaN\n");
  let reversed = await run(info);
  assert.equal(reversed.conversion?.state, "partial");
  while (reversed.conversion?.state === "partial") {
    await new Promise(resolve => setImmediate(resolve));
    reversed = await run(info);
  }
  assert.equal(reversed.code, "time");
  assert.match(reversed.error ?? "", /5행.*T.*역행/);
});

test("CSV keeps equal times in file order across parts and detects gaps at their edges", async t => {
  const first = "Elapsed,A,K,N\n0,2,5,1\n0,,5,2\n1,8,5,3\n";
  const { file, run } = csvFixture(t, first.length);
  writeFileSync(file, first + "1,3,5,4\n2,,5,5\n2,6,5,6\n");
  const info = { path: file, action: "info" };
  const preview = await run({ ...info, preview: true });
  assert.equal(preview.code, "settings");
  const candidate = preview.candidates?.[0];
  assert.ok(candidate && "timeColumns" in candidate);
  assert.deepEqual(candidate.timeColumns, ["Elapsed", "N"]);
  let result = await run(info);
  assert.ok(result.conversion && "bytes" in result.conversion);
  assert.equal(result.conversion.bytes, first.length);
  while (result.conversion?.state === "partial") {
    await new Promise(resolve => setImmediate(resolve));
    result = await run(info);
  }
  assert.equal(result.groups?.[0].axis.name, "Elapsed");
  const range = { path: file, signals: ["A"], start: 0, end: 3 };
  const view = await run({ ...range, action: "view", width: 3 });
  const a = { time: 0, value: 2 }, b = { time: 1, value: 8 }, c = { time: 1, value: 3 }, d = { time: 2, value: 6 };
  assert.deepEqual(view.groups?.[0].data, [{ name: "A", columns: [
    { pixel: 0, first: a, last: a, min: a, max: a, gapInside: true },
    { pixel: 1, first: b, last: c, min: c, max: b, gapBefore: true },
    { pixel: 2, first: d, last: d, min: d, max: d, gapInside: true, gapBefore: true },
  ] }]);
  const edges = await run({ ...range, action: "view", signals: ["A", "N"], start: 1, end: 2, width: 1 });
  assert.deepEqual(edges.groups?.[0].data, [
    { name: "A", columns: [{ pixel: 0, first: b, last: c, min: c, max: b }] },
    { name: "N", columns: [{ pixel: 0, first: { time: 1, value: 3 }, last: { time: 1, value: 4 }, min: { time: 1, value: 3 }, max: { time: 1, value: 4 } }],
      before: { time: 0, value: 2 }, after: { time: 2, value: 5 } },
  ]);
  const measurement = await run({ ...range, action: "measure", start: 1, end: 2 });
  assert.deepEqual(measurement.groups?.[0].data, [{ name: "A", count: 2, mean: 5.5, rms: Math.sqrt(73 / 2), min: 3, max: 8 }]);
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
  const preset = { graphs: [{ signals }], timeColumn: target.timeColumn, displayNames: { [signals[1]!]: "Peak" } };
  const invalid = await run({ action: "preset-save", name: "Samples",
    preset: { ...preset, displayNames: { [signals[1]!]: "Two\nlines" } } });
  assert.equal(invalid.code, "request");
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
  const first = { time: 1, value: 8 }, last = { time: 1, value: 3 };
  assert.deepEqual(samples({ name: "x", columns: [
    { pixel: 0, first, last, min: last, max: first },
  ] }), [first, last]);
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

test("only signals sharing a graph and a color get different line styles, and they keep them", () => {
  const colors = new Map([..."abcdef"].map(name => [name, name === "f" ? "red" : "blue"]));
  const styles = (graphs: string[], previous?: Map<string, number>) =>
    signalDashes(graphs.map(names => [...names]), colors, previous);
  const three = styles(["abcf"]);
  assert.deepEqual(three, new Map([["a", 0], ["b", 1], ["c", 2], ["f", 0]]));
  // Reordering, adding and removing others keeps a style until the signal is alone with its color.
  const added = styles(["dcbf"], three);
  assert.deepEqual(added, new Map([["c", 2], ["b", 1], ["f", 0], ["d", 0]]));
  assert.deepEqual(styles(["df", "b"], added), new Map([["d", 0], ["f", 0], ["b", 0]]));
  // One style per signal holds in every graph it is in.
  const shared = styles(["ab", "bc"]);
  assert.deepEqual(shared, new Map([["a", 0], ["b", 1], ["c", 0]]));
  // A recolored signal yields, and the least used style repeats after the fourth.
  colors.set("f", "blue");
  assert.deepEqual(styles(["fa"], new Map([["a", 0]])), new Map([["a", 0], ["f", 1]]));
  assert.deepEqual([...styles(["abcdef"]).values()], [0, 1, 2, 3, 0, 1]);
});

test("one SI prefix covers an axis and ordinary values have none", () => {
  for (const [low, high, labels] of [
    [0, 1.5, ["0", "0.5", "1", "1.5"]],
    [0, 0.0004, ["0", "100 µ", "200 µ", "300 µ", "400 µ"]],
    [0, 20_000, ["0", "5 k", "10 k", "15 k", "20 k"]],
    [-0.003, 0.001, ["-3 m", "-2 m", "-1 m", "0", "1 m"]],
    [0, 9000, ["0", "5000"]],
    [0, 10_000, ["0", "5 k", "10 k"]],
    [-2e6, 5e5, ["-2 M", "-1.5 M", "-1 M", "-0.5 M", "0", "0.5 M"]],
  ] as const) {
    const grid = ticks([low, high], labels.length - 1);
    assert.deepEqual(grid.map(tick => tick.label), labels);
    for (const { value, label } of grid) assert.equal(parseSI(label), Number(value.toPrecision(14)));
  }
  assert.equal(parseSI("200u"), 0.0002);
  assert.equal(parseSI("0.5m"), 0.0005);
  assert.equal(parseSI("0.5M"), 500000);
  assert.equal(parseSI("3k"), 3000);
  assert.equal(parseSI("-1.2e-3"), -0.0012);
  for (const input of ["", "k", "3ms", "1kk", "0x10", "1e+"]) assert.ok(Number.isNaN(parseSI(input)));
});

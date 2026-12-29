import { testDirectory } from "../../../test/helpers/test-directory.ts";
import { listenForFetch } from "../../../test/helpers/fetch-server.ts";
import { writeCodePluginManifest } from "../../../test/helpers/code-plugin.ts";
import test, { mock, type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs, { appendFileSync, copyFileSync, mkdirSync, readFileSync, renameSync, rmdirSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { createPluginService } from "../server/plugin-service.ts";
import { createAssistantHost } from "../server/assistant-host.ts";
import { ProviderConnections } from "../server/provider-connections.ts";
import { createWorkflowService, workflowPlugins, type WorkflowService } from "../server/workflows/service.ts";
import type { WorkflowPlugins } from "../server/workflows/runner.ts";
import { handleDocumentRequest } from "../server/document-api.ts";
import { RootAccess } from "../server/file-access.ts";
import { DAEMON_PROTOCOL } from "../shared/daemon-version.ts";
import type { WorkflowRun } from "../shared/workflows.ts";
import { outputStart } from "../src/workflows/workflow-editor-model.ts";
import { reportAsCloudEntries } from "./helpers/cloud-entries.ts";
import { workflowsCli } from "../../../packages/cli/src/workflows.ts";

const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", required, properties });
const text = { type: "string" };
const JOB_STATES = ["queued", "running", "succeeded", "failed", "cancelled", "not_found"];
const fixtureRoot = path.resolve(import.meta.dirname, "../../../tmp");
mkdirSync(fixtureRoot, { recursive: true });

/**
 * A short write (`prepare`) and a long write (`transcribe`) with status and cancel pairs.
 * Paths containing "slow" never finish, "hold" waits for `release`, and "flaky" fails once.
 */
const HOST = `
const log = [], jobs = new Map(), failedOnce = new Set();
let holding = true, next = 0;
export function activate() { return { operations: {
  prepare: ({ name }) => { log.push("prepare:" + name); return { path: name + ".md", count: name.length }; },
  transcribe: ({ path }) => { const id = String(++next); jobs.set(id, { path, polls: 0, cancelled: false }); log.push("transcribe:" + path); return { id }; },
  "job-status": ({ id }) => {
    const job = jobs.get(id);
    if (!job) return { id, state: "not_found", message: "No such job." };
    if (job.cancelled) return { id, state: "cancelled", message: "Cancelled." };
    if (job.path.includes("slow") || job.path.includes("hold") && holding) return { id, state: "running", message: "Working." };
    if (job.path.includes("flaky") && !failedOnce.has(job.path)) { failedOnce.add(job.path); return { id, state: "failed", message: "The recorder was busy." }; }
    if (++job.polls < 2) return { id, state: "running", message: "Working." };
    return { id, state: "succeeded", message: "Done.", result: job.path === "next.md" ? null : { path: job.path.replace(".md", ".txt"), words: 3 } };
  },
  "job-cancel": ({ id }) => { const job = jobs.get(id); if (job) job.cancelled = true; log.push("cancel:" + id); return {}; },
  release: () => { holding = false; return {}; },
  log: () => ({ log }),
  private: () => ({}),
  scoped: () => ({}),
}, status: () => ({ available: true, message: "Ready" }), dispose() {} }; }`;

async function fixture(t: TestContext) {
  const services: WorkflowService[] = [];
  let plugins: ReturnType<typeof createPluginService> | undefined;
  // Cleanup runs in registration order: stop the writers before removing their directory.
  t.after(async () => { await Promise.all(services.map(service => service.close())); await plugins?.close(); });
  const root = testDirectory(t, "litzio-workflows-", fixtureRoot);
  const directory = path.join(root, "artifact");
  mkdirSync(directory);
  writeCodePluginManifest(directory, { id: "fixture.flow", name: "Flow", entry: "host.js", screen: "screen.jsx", operations: [
    { id: "prepare", title: "Prepare", effect: "write", workflow: true, inputSchema: object({ name: text }, ["name"]), outputSchema: object({ path: text, count: { type: "number" } }) },
    { id: "transcribe", title: "Transcribe", effect: "write", workflow: true, inputSchema: object({ path: text }, ["path"]), outputSchema: object({ id: text }, ["id"]),
      status: { operation: "job-status", input: { id: "id" } }, cancel: { operation: "job-cancel", input: { id: "id" } } },
    { id: "job-status", inputSchema: object({ id: text }, ["id"]), outputSchema: object({ id: text, state: { enum: JOB_STATES }, message: text,
      result: { ...object({ path: text, words: { type: "number" } }), type: ["object", "null"] } }, ["id", "state", "message"]) },
    { id: "job-cancel", effect: "write", inputSchema: object({ id: text }, ["id"]), outputSchema: { type: "object" } },
    { id: "release", effect: "write", outputSchema: { type: "object" } },
    { id: "log", outputSchema: object({ log: { type: "array" } }) },
    { id: "private", title: "Private", effect: "write", outputSchema: { type: "object" } },
    { id: "scoped", title: "Scoped", effect: "write", scope: "folder", workflow: true, outputSchema: { type: "object" } },
  ] });
  writeFileSync(path.join(directory, "package.json"), JSON.stringify({ type: "module", version: "0.1.0" }));
  writeFileSync(path.join(directory, "host.js"), HOST);
  const pluginService = plugins = createPluginService(undefined, path.join(root, "plugins.json"), path.join(root, "assistant"), undefined, path.join(root, "storage"), path.join(root, "data"));
  const host = pluginService.host!;
  await host.invoke("register", { directory });
  await host.invoke("trust", { id: "fixture.flow", registrationId: (await host.list())[0]!.registrationId });
  await host.invoke("enable", { id: "fixture.flow" });
  const open = (directory = path.join(root, "workflows")) => {
    const service = createWorkflowService(directory, workflowPlugins(pluginService), { pollMs: 20, warn: () => {} });
    services.push(service);
    return service;
  };
  const log = async () => ((await host.invokeOperation("fixture.flow.log", {})) as { result: { log: string[] } }).result.log;
  return { root, directory, host, open, log };
}

async function call(service: WorkflowService, action: string, input: Record<string, unknown> = {}) {
  const { status, body } = await service.execute({ action, ...input });
  return { status, ...body } as Record<string, any> & { status: number };
}
async function until(service: WorkflowService, run: string, done: (run: WorkflowRun) => boolean) {
  for (let i = 0; i < 500; i++) {
    const { run: current } = await call(service, "run-show", { run });
    if (done(current)) return current as WorkflowRun;
    await delay(10);
  }
  throw new Error(`Run ${run} did not reach the expected state.`);
}
const ended = (run: WorkflowRun) => !["queued", "running", "waiting"].includes(run.state);

function obstructRunWrite(file: string) {
  renameSync(file, `${file}.saved`);
  mkdirSync(file);
  return () => { rmdirSync(file); renameSync(`${file}.saved`, file); };
}

const FLOW = { id: "meeting", name: "회의 정리", steps: [
  { id: "prepare", kind: "plugin", operation: "fixture.flow.prepare", input: { name: "{{trigger.name}}" } },
  { id: "transcribe", kind: "plugin", operation: "fixture.flow.transcribe", input: { path: "{{steps.prepare.path}}" } },
  { id: "label", kind: "plugin", operation: "fixture.flow.prepare", input: { name: "{{steps.transcribe.path}} ({{steps.prepare.count}})" } },
] };

const SHORT = { id: "short", name: "Short", steps: [{ id: "prepare", kind: "plugin" as const, operation: "fixture.flow.prepare" }] };
const shortDeclaration = { pluginId: "fixture.flow", id: "prepare", scope: "host" as const, workflow: true, outputSchema: {} };
const openFixture = (t: TestContext, hooks: Partial<WorkflowPlugins> = {}, warn = (_message: string) => {}, now = Date.now) => {
  const services: WorkflowService[] = [];
  t.after(() => Promise.all(services.map(service => service.close()))); // Before the directory is removed.
  const root = testDirectory(t, "litzio-workflows-", fixtureRoot);
  const open = (access?: RootAccess) => {
    const service = createWorkflowService(root, { declaration: async () => shortDeclaration, invoke: async () => ({ result: {} }), ...hooks },
      { access, warn, now, folderPollMs: false, schedulePollMs: false });
    services.push(service);
    return service;
  };
  return { root, open, runFile: (id: string) => path.join(root, "runs", `${id}.json`) };
};

const folderFlow = (folder: string, id = SHORT.id) => ({ ...SHORT, id,
  triggers: [{ kind: "folder", folder, extensions: [".wav"] }],
  steps: [{ ...SHORT.steps[0], input: { file: "{{trigger.file}}", name: "{{trigger.name}}" } }],
});

const intervalTrigger = { kind: "interval", minutes: 5 };
const scheduledApproval = { ...SHORT, triggers: [intervalTrigger],
  steps: [{ id: "review", kind: "approval", title: "Review" }] };
const localTime = (day: number, hour: number, minute: number) => new Date(2026, 0, day, hour, minute).getTime();
const iso = (at: number) => new Date(at).toISOString();

test("interval scheduling starts after enable, keeps its phase and stops on disable or replacement", async t => {
  let now = localTime(5, 9, 0);
  const { open } = openFixture(t, {}, undefined, () => now);
  const service = open();
  const flow = { ...SHORT, triggers: [intervalTrigger] };
  await call(service, "register", { definition: flow });
  assert.equal((await call(service, "show", { id: flow.id })).nextRunAt, undefined);
  assert.equal((await call(service, "enable", { id: flow.id })).status, 200);
  assert.equal((await call(service, "list")).workflows[0].nextRunAt, iso(localTime(5, 9, 5)));
  service.pollSchedule();
  now = localTime(5, 9, 4);
  await call(service, "enable", { id: flow.id });
  service.pollSchedule();
  assert.deepEqual((await call(service, "runs")).runs, []);
  now = localTime(5, 9, 5);
  service.pollSchedule();
  const [run] = (await call(service, "runs")).runs;
  assert.equal(run.triggerKind, "schedule");
  assert.deepEqual((await until(service, run.id, ended)).trigger, {});
  assert.equal((await call(service, "show", { id: flow.id })).nextRunAt, iso(localTime(5, 9, 10)));

  now = localTime(5, 9, 4);
  service.pollSchedule();
  now = localTime(5, 9, 5);
  service.pollSchedule();
  assert.equal((await call(service, "runs")).runs.length, 1);
  await call(service, "disable", { id: flow.id });
  now = localTime(5, 9, 20);
  service.pollSchedule();
  assert.equal((await call(service, "show", { id: flow.id })).nextRunAt, undefined);
  await call(service, "enable", { id: flow.id });
  assert.equal((await call(service, "show", { id: flow.id })).nextRunAt, iso(localTime(5, 9, 25)));
  await call(service, "register", { definition: flow });
  now = localTime(5, 9, 25);
  service.pollSchedule();
  assert.equal((await call(service, "list")).workflows[0].nextRunAt, undefined);
  assert.equal((await call(service, "runs")).runs.length, 1);
});

test("daily schedules use local weekdays and missed occurrences coalesce across triggers and restart", async t => {
  let now = localTime(5, 9, 0); // Monday, exactly at the daily time.
  const { open } = openFixture(t, {}, undefined, () => now);
  const first = open();
  const daily = { kind: "daily", time: "09:00", days: ["mon", "wed"] };
  await call(first, "register", { definition: { ...SHORT, triggers: [daily, { kind: "daily", time: "10:00", days: ["wed"] }] } });
  await call(first, "enable", { id: SHORT.id });
  assert.equal((await call(first, "show", { id: SHORT.id })).nextRunAt, iso(localTime(7, 9, 0)));
  now = localTime(6, 10, 0);
  first.pollSchedule();
  assert.deepEqual((await call(first, "runs")).runs, []);
  await first.close();

  now = localTime(14, 10, 30); // Five occurrences since enable.
  const second = open();
  second.pollSchedule();
  const [run] = (await call(second, "runs")).runs;
  await until(second, run.id, ended);
  second.pollSchedule();
  assert.equal((await call(second, "runs")).runs.length, 1);
  assert.equal((await call(second, "show", { id: SHORT.id })).nextRunAt, iso(localTime(19, 9, 0)));
  await second.close();
  const third = open();
  third.pollSchedule();
  assert.equal((await call(third, "runs")).runs.length, 1);
  assert.equal((await call(third, "run-show", { run: run.id })).run.triggerKind, "schedule");
});

test("schedule skips queued, running and waiting work regardless of its origin", async t => {
  let now = localTime(5, 9, 0);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const { root, open } = openFixture(t, { invoke: async () => { await gate; return { result: {} }; } }, undefined, () => now);
  const folder = path.join(root, "inbox");
  mkdirSync(folder);
  const service = open();
  try {
    const flow = { ...folderFlow(folder), triggers: [...folderFlow(folder).triggers, intervalTrigger],
      steps: [...SHORT.steps, { id: "review", kind: "approval", title: "Review" }] };
    assert.equal((await call(service, "register", { definition: flow })).status, 200);
    assert.equal((await call(service, "enable", { id: flow.id })).status, 200);
    const manual = (await call(service, "start", { id: flow.id })).run;
    now = localTime(5, 9, 5);
    service.pollSchedule();
    assert.equal((await call(service, "runs")).runs.length, 1);
    writeFileSync(path.join(folder, "new.wav"), "");
    await service.pollFolderArrivals();
    await service.pollFolderArrivals();
    const runs = (await call(service, "runs")).runs as WorkflowRun[];
    const arrival = runs.find(run => run.triggerKind === "folder")!;
    assert.equal(arrival.state, "queued");
    now = localTime(5, 9, 10);
    service.pollSchedule();
    assert.equal((await call(service, "runs")).runs.length, 2);
    release();
    await until(service, arrival.id, run => run.state === "waiting");
    await call(service, "cancel", { run: manual.id });
    now = localTime(5, 9, 15);
    service.pollSchedule();
    await call(service, "cancel", { run: arrival.id });
    service.pollSchedule();
    assert.equal((await call(service, "runs")).runs.length, 2);
    assert.equal((await call(service, "show", { id: flow.id })).nextRunAt, iso(localTime(5, 9, 20)));

    await service.close();
    const restored = open();
    await restored.pollFolderArrivals();
    await restored.pollFolderArrivals();
    restored.pollSchedule();
    assert.equal((await call(restored, "runs")).runs.length, 2);
    now = localTime(5, 9, 20);
    restored.pollSchedule();
    assert.equal((await call(restored, "runs")).runs.filter((run: WorkflowRun) => run.triggerKind === "schedule").length, 1);
  } finally { release(); }
});

test("schedule skips an occurrence if a run finishes between its due time and the poll", async t => {
  let now = localTime(5, 9, 0);
  const service = openFixture(t, {}, undefined, () => now).open();
  await call(service, "register", { definition: scheduledApproval });
  await call(service, "enable", { id: scheduledApproval.id });
  const manual = (await call(service, "start", { id: scheduledApproval.id })).run;
  await until(service, manual.id, run => run.state === "waiting");

  now = localTime(5, 9, 5) + 1000;
  const approved = await call(service, "approve", { run: manual.id, step: "review" });
  assert.equal(approved.run.endedAt, iso(now));
  service.pollSchedule();
  assert.deepEqual((await call(service, "runs")).runs.map((run: WorkflowRun) => run.id), [manual.id]);
  assert.equal((await call(service, "show", { id: scheduledApproval.id })).nextRunAt, iso(localTime(5, 9, 10)));
});

test("schedule starts an occurrence if manual work starts between its due time and the poll", async t => {
  let now = localTime(5, 9, 0);
  const service = openFixture(t, {}, undefined, () => now).open();
  await call(service, "register", { definition: scheduledApproval });
  await call(service, "enable", { id: scheduledApproval.id });

  now = localTime(5, 9, 5) + 1000;
  const manual = (await call(service, "start", { id: scheduledApproval.id })).run;
  assert.equal(manual.createdAt, iso(now));
  await until(service, manual.id, run => run.state === "waiting");
  service.pollSchedule();
  const runs = (await call(service, "runs")).runs as WorkflowRun[];
  assert.deepEqual(runs.map(run => run.triggerKind).sort(), ["manual", "schedule"]);
});

test("schedule retries saving the run before recording a recurrence and pauses when that memory cannot be saved", async t => {
  let now = localTime(5, 9, 0);
  const warnings: string[] = [];
  const { root, open } = openFixture(t, {}, message => warnings.push(message), () => now);
  const service = open();
  await call(service, "register", { definition: { ...SHORT, triggers: [intervalTrigger] } });
  await call(service, "enable", { id: SHORT.id });
  now = localTime(5, 9, 5);
  const runs = path.join(root, "runs");
  writeFileSync(runs, "");
  try {
    service.pollSchedule();
    assert.deepEqual((await call(service, "runs")).runs, []);
    assert.equal((await call(service, "show", { id: SHORT.id })).nextRunAt, iso(now));
  } finally { unlinkSync(runs); }

  const restoreState = obstructRunWrite(path.join(root, "states", "short.json"));
  try {
    service.pollSchedule();
    const [first] = (await call(service, "runs")).runs;
    await until(service, first.id, ended);
    now = localTime(5, 9, 10);
    service.pollSchedule();
    assert.equal((await call(service, "runs")).runs.length, 1);
    assert.ok(warnings.some(message => message.includes("schedule memory could not be saved")));
  } finally { restoreState(); }
  service.pollSchedule(); // Save the pending memory first.
  assert.equal((await call(service, "runs")).runs.length, 1);
  service.pollSchedule();
  assert.equal((await call(service, "runs")).runs.length, 2);
});

test("registration refuses invalid schedule minutes, local times and weekday lists", async t => {
  const service = openFixture(t).open();
  const triggers = [
    ...[4, 1441, 5.5].map(minutes => ({ kind: "interval", minutes })),
    ...["24:00", "12:60", "9:00"].map(time => ({ kind: "daily", time })),
    ...[[], ["mon", "mon"], ["monday"]].map(days => ({ kind: "daily", time: "09:00", days })),
  ];
  const refused = await call(service, "register", { definition: { ...SHORT, triggers } });
  assert.equal(refused.code, "invalid_workflow");
  assert.deepEqual(refused.issues.map((issue: { path: string }) => issue.path), [
    "triggers[0].minutes", "triggers[1].minutes", "triggers[2].minutes",
    "triggers[3].time", "triggers[4].time", "triggers[5].time",
    "triggers[6].days", "triggers[7].days", "triggers[8].days[0]",
  ]);
});

test("folder arrivals use two size observations, baseline at enable and remember paths independently", async t => {
  const { root, open } = openFixture(t);
  const folder = path.join(root, "inbox");
  mkdirSync(folder);
  const baseline = path.join(folder, "existing.wav");
  const arrival = path.join(folder, "meeting.WAV");
  writeFileSync(baseline, "existing");
  const service = open();
  for (const id of ["short", "second"]) {
    assert.equal((await call(service, "register", { definition: folderFlow(folder, id) })).status, 200);
    assert.equal((await call(service, "show", { id })).enabled, false);
    assert.equal((await call(service, "enable", { id })).enabled, true);
  }
  const listed = (await call(service, "list")).workflows;
  assert.ok(listed.every((workflow: { enabled: boolean }) => workflow.enabled));
  assert.deepEqual(listed[0].triggers, folderFlow(folder).triggers);
  writeFileSync(arrival, "");
  await call(service, "enable", { id: "short" }); // Idempotent, so it does not baseline this arrival.
  mkdirSync(path.join(folder, "child"));
  writeFileSync(path.join(folder, "child", "nested.wav"), "");
  writeFileSync(path.join(folder, "wrong.mp3"), "");
  await service.pollFolderArrivals();
  appendFileSync(arrival, "growing");
  await service.pollFolderArrivals();
  assert.deepEqual((await call(service, "runs")).runs, []);
  await service.pollFolderArrivals();
  const started = (await call(service, "runs")).runs;
  assert.deepEqual(started.map((run: WorkflowRun) => run.workflow).sort(), ["second", "short"]);
  for (const run of started) {
    assert.equal(run.triggerKind, "folder");
    const done = await until(service, run.id, ended);
    assert.deepEqual(done.steps[0]!.input, { file: arrival, name: "meeting" });
  }
  appendFileSync(arrival, "plugin edited this file");
  await service.pollFolderArrivals();
  await service.pollFolderArrivals();
  assert.equal((await call(service, "runs")).runs.length, 2);
  await call(service, "disable", { id: "second" });
  unlinkSync(arrival);
  await service.pollFolderArrivals();
  writeFileSync(arrival, "");
  await service.pollFolderArrivals();
  await service.pollFolderArrivals();
  assert.equal((await call(service, "runs", { id: "short" })).runs.length, 2);
  assert.equal((await call(service, "runs", { id: "second" })).runs.length, 1);
  const manual = await call(service, "start", { id: "second", input: { file: baseline, name: "manual" } });
  assert.equal(manual.run.triggerKind, "manual");
});

test("re-registration disables folder arrivals while existing runs keep their definition", async t => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const { root, open } = openFixture(t, { invoke: async () => { await gate; return { result: {} }; } });
  const folder = path.join(root, "inbox");
  mkdirSync(folder);
  const service = open();
  const flow = folderFlow(folder);
  await call(service, "register", { definition: flow });
  await call(service, "enable", { id: flow.id });
  try {
    for (const name of ["first.wav", "second.wav"]) writeFileSync(path.join(folder, name), "");
    await service.pollFolderArrivals();
    await service.pollFolderArrivals();
    const booked = (await call(service, "runs")).runs;
    assert.deepEqual(booked.map((run: WorkflowRun) => run.state).sort(), ["queued", "running"]);
    const replacement = { ...flow, name: "Replacement" };
    assert.equal((await call(service, "register", { definition: replacement })).replaced, true);
    assert.equal((await call(service, "show", { id: flow.id })).enabled, false);
    release();
    for (const run of booked) assert.equal((await until(service, run.id, ended)).definition.name, flow.name);
    await service.close();
    const restarted = open();
    assert.equal((await call(restarted, "show", { id: flow.id })).enabled, false);
    await call(restarted, "enable", { id: flow.id });
    await call(restarted, "register", { definition: replacement });
    assert.equal((await call(restarted, "show", { id: flow.id })).enabled, false);
    await restarted.close();
    assert.equal((await call(open(), "show", { id: flow.id })).enabled, false);
  } finally { release(); }
});

test("arrival state survives Host restart, and failed state or run writes leave the correct work to retry", async t => {
  const warnings: string[] = [];
  const { root, open } = openFixture(t, {}, message => warnings.push(message));
  const folder = path.join(root, "inbox");
  const state = path.join(root, "states", "short.json");
  const runs = path.join(root, "runs");
  const first = open();
  await call(first, "register", { definition: folderFlow(folder) });
  assert.equal((await call(first, "enable", { id: "short" })).code, "folder_unavailable");
  mkdirSync(folder);
  mkdirSync(state, { recursive: true });
  assert.equal((await call(first, "enable", { id: "short" })).receipt.outcome, "failure");
  assert.equal((await call(first, "show", { id: "short" })).enabled, false);
  rmdirSync(state);
  assert.equal((await call(first, "enable", { id: "short" })).status, 200);
  writeFileSync(path.join(folder, "processed.wav"), "");
  await first.pollFolderArrivals();
  await first.pollFolderArrivals();
  await first.close();
  writeFileSync(path.join(folder, "offline.wav"), "");
  const second = open();
  assert.equal((await call(second, "show", { id: "short" })).enabled, true);
  const restoreState = obstructRunWrite(state);
  assert.equal((await call(second, "disable", { id: "short" })).receipt.outcome, "failure");
  assert.equal((await call(second, "show", { id: "short" })).enabled, true);
  const savedRuns = `${runs}.saved`;
  renameSync(runs, savedRuns);
  writeFileSync(runs, "");
  await second.pollFolderArrivals();
  await second.pollFolderArrivals();
  assert.equal((await call(second, "runs")).runs.length, 1);
  unlinkSync(runs);
  renameSync(savedRuns, runs);
  await second.pollFolderArrivals();
  writeFileSync(path.join(folder, "during-storage-failure.wav"), "");
  await second.pollFolderArrivals();
  await second.pollFolderArrivals();
  assert.equal((await call(second, "runs")).runs.length, 2);
  assert.ok(warnings.some(message => message.includes("arrival memory could not be saved")));
  restoreState();
  await second.pollFolderArrivals();
  assert.equal((await call(second, "runs")).runs.length, 2);
  await second.pollFolderArrivals();
  await second.pollFolderArrivals();
  assert.equal((await call(second, "runs")).runs.length, 3);
  await second.close();
  const third = open();
  await third.pollFolderArrivals();
  await third.pollFolderArrivals();
  assert.equal((await call(third, "runs")).runs.length, 3);
  const restoreDefinition = obstructRunWrite(path.join(root, "definitions", "short.json"));
  assert.equal((await call(third, "remove", { id: "short" })).receipt.outcome, "failure");
  assert.equal((await call(third, "show", { id: "short" })).enabled, true);
  restoreDefinition();
  await third.close();
  const fourth = open();
  assert.equal((await call(fourth, "show", { id: "short" })).enabled, true);
  assert.equal((await call(fourth, "remove", { id: "short" })).status, 200);
  assert.throws(() => readFileSync(state), { code: "ENOENT" });
  assert.deepEqual((await call(fourth, "list")).workflows, []);
  await fourth.close();
  assert.equal((await call(open(), "show", { id: "short" })).status, 404);
});

test("folder arrivals include OneDrive files that directory reads report as links, but not real links", async t => {
  const warnings: string[] = [];
  const { root, open } = openFixture(t, {}, message => warnings.push(message));
  const folder = path.join(root, "inbox"), outside = path.join(root, "outside");
  mkdirSync(folder);
  mkdirSync(outside);
  reportAsCloudEntries(t, "existing.wav", "arrived.wav");
  writeFileSync(path.join(folder, "existing.wav"), "");
  const service = open();
  const flow = folderFlow(folder);
  await call(service, "register", { definition: flow });
  assert.equal((await call(service, "enable", { id: flow.id })).status, 200);
  writeFileSync(path.join(folder, "arrived.wav"), "");
  symlinkSync(outside, path.join(folder, "linked.wav"), process.platform === "win32" ? "junction" : "dir");
  await service.pollFolderArrivals();
  await service.pollFolderArrivals();
  const { runs } = await call(service, "runs");
  assert.equal(runs.length, 1, "files present at enable stay in the baseline");
  assert.equal((await until(service, runs[0].id, ended)).trigger?.name, "arrived");

  // A present file whose kind cannot be read for a moment has not disappeared.
  const lstat = fs.promises.lstat;
  let failures = 1;
  const fault = t.mock.method(fs.promises, "lstat", (async (target: fs.PathLike, options?: fs.StatOptions) => {
    if (path.basename(String(target)) === "existing.wav" && failures-- > 0) throw Object.assign(new Error("denied"), { code: "EACCES" });
    return lstat(target, options);
  }) as typeof fs.promises.lstat);
  syncBuiltinESMExports();
  t.after(() => { fault.mock.restore(); syncBuiltinESMExports(); });
  for (let poll = 0; poll < 4; poll++) await service.pollFolderArrivals();
  assert.ok(failures < 1, "the failure was injected");
  assert.equal((await call(service, "runs")).runs.length, 1, "a recovered file is not a new arrival");
  assert.equal(warnings.filter(message => message.includes("could not read folder")).length, 1);
});

test("enable refuses two triggers that resolve to the same folder", async t => {
  const { root, open } = openFixture(t);
  const folder = path.join(root, "inbox");
  const alias = path.join(root, "alias");
  mkdirSync(folder);
  symlinkSync(folder, alias, process.platform === "win32" ? "junction" : "dir");
  const service = open();
  const flow = folderFlow(folder);
  flow.triggers.push({ ...flow.triggers[0]!, folder: alias });
  assert.equal((await call(service, "register", { definition: flow })).status, 200);
  const refused = await call(service, "enable", { id: flow.id });
  assert.equal(refused.status, 400);
  assert.equal(refused.code, "duplicate_trigger_folder");
  assert.match(refused.error, /same folder/);
  assert.equal((await call(service, "show", { id: flow.id })).enabled, false);
});

test("folder enable respects Host roots and polling warns once during a missing-folder episode", async t => {
  const warnings: string[] = [];
  const { root, open } = openFixture(t, {}, message => warnings.push(message));
  const allowed = path.join(root, "allowed");
  const folder = path.join(allowed, "inbox");
  const outside = path.join(root, "outside");
  mkdirSync(folder, { recursive: true });
  mkdirSync(outside);
  const service = open(new RootAccess([allowed]));
  await call(service, "register", { definition: folderFlow(outside, "outside") });
  assert.equal((await call(service, "enable", { id: "outside" })).code, "folder_unavailable");
  await call(service, "register", { definition: folderFlow(folder) });
  assert.equal((await call(service, "enable", { id: "short" })).status, 200);
  rmdirSync(folder);
  await service.pollFolderArrivals();
  await service.pollFolderArrivals();
  assert.equal(warnings.length, 1);
  assert.equal((await call(service, "show", { id: "short" })).enabled, true);
  mkdirSync(folder);
  writeFileSync(path.join(folder, "new.wav"), "");
  await service.pollFolderArrivals();
  await service.pollFolderArrivals();
  assert.equal((await call(service, "runs")).runs.length, 1);
});

test("a run passes values through short and long steps, stops at a failed step and retries from it", async t => {
  const { open, log } = await fixture(t);
  const service = open();
  const registered = await call(service, "register", { definition: FLOW });
  assert.equal(registered.status, 200, JSON.stringify(registered));
  assert.deepEqual(registered.workflow, { id: "meeting", name: "회의 정리", steps: ["prepare", "transcribe", "label"] });
  assert.equal(registered.receipt.operation, "workflows.register");
  assert.deepEqual((await call(service, "list")).workflows, [{
    ...registered.workflow, triggers: [], enabled: false, triggerInputs: ["name"],
  }]);
  const shown = await call(service, "show", { id: FLOW.id });
  assert.equal((await call(service, "register", { definition: shown.workflow })).status, 200);
  assert.deepEqual(shown.workflow, FLOW);
  assert.equal(shown.enabled, false);
  assert.deepEqual(shown.triggerInputs, ["name"]);

  const { run: started } = await call(service, "start", { id: "meeting", input: { name: "weekly" } });
  const done = await until(service, started.id, ended);
  assert.equal(done.state, "succeeded");
  assert.deepEqual(done.steps.map(step => [step.id, step.state]), [["prepare", "succeeded"], ["transcribe", "succeeded"], ["label", "succeeded"]]);
  assert.deepEqual(done.steps[1]!.job, { id: "1" });
  assert.deepEqual(done.steps[1]!.result, { path: "weekly.txt", words: 3 });
  // A whole-string reference keeps the value; a reference inside text takes its text form.
  assert.deepEqual(done.steps[2]!.input, { name: "weekly.txt (6)" });
  assert.equal(done.steps[1]!.receipt?.operation, "fixture.flow.transcribe");
  assert.equal(done.steps[1]!.receipt?.outcome, "success");

  // The status operation reports a failure: the run ends there, later steps never start.
  const { run: flaky } = await call(service, "start", { id: "meeting", input: { name: "flaky" } });
  const failed = await until(service, flaky.id, ended);
  assert.equal(failed.state, "failed");
  assert.deepEqual(failed.steps.map(step => step.state), ["succeeded", "failed", "queued"]);
  assert.deepEqual(failed.steps[1]!.error, { code: "job_failed", message: "The recorder was busy." });
  assert.equal((await call(service, "retry", { run: flaky.id })).status, 200);
  const retried = await until(service, flaky.id, ended);
  assert.equal(retried.state, "succeeded");
  assert.equal((await log()).filter(entry => entry === "prepare:flaky").length, 1, "retry keeps the earlier step's result");
  assert.equal((await call(service, "retry", { run: flaky.id })).code, "run_not_retryable");

  // A missing manual value fails the step before the operation is called.
  const { run: missing } = await call(service, "start", { id: "meeting" });
  const refused = await until(service, missing.id, ended);
  assert.deepEqual(refused.steps[0]!.error, { code: "missing_value", message: "{{trigger.name}} has no value." });
  assert.equal(refused.steps[0]!.receipt, undefined);

  const runs = await call(service, "runs", { id: "meeting" });
  assert.deepEqual(runs.runs.map((run: { id: string }) => run.id), [missing.id, flaky.id, started.id]);
  assert.equal(runs.runs[0].step, "prepare");
});

test("registration refuses invalid workflow files with every reason", async t => {
  const { open, directory, host, log } = await fixture(t);
  const service = open();
  const refused = await call(service, "register", { definition: { id: "broken", name: "Broken", steps: [
    { id: "first", kind: "plugin", operation: "fixture.flow.prepare", input: { name: "{{steps.second.path}}" } },
    { id: "second", kind: "plugin", operation: "fixture.flow.private" },
    { id: "first", kind: "plugin", operation: "fixture.flow.scoped" },
    { id: "fourth", kind: "plugin", operation: "fixture.flow.missing", input: { a: "{{steps.first.words}}", b: "{{output}}" } },
    { id: "fifth", kind: "plugin", operation: "fixture.flow.prepare", input: { name: "{{steps.first.count}} {{steps.fourth.anything}}" } },
  ] } });
  assert.equal(refused.status, 400);
  assert.equal(refused.receipt.outcome, "refused");
  assert.deepEqual(refused.issues.map((issue: { path: string }) => issue.path), [
    "steps[0].input.name", "steps[1].operation", "steps[2].id", "steps[2].operation",
    "steps[3].input.a", "steps[3].input.b", "steps[3].operation",
  ]);
  assert.match(refused.issues[0].message, /not an earlier step/);
  assert.match(refused.issues[1].message, /workflow: true/);
  assert.match(refused.issues[3].message, /folder-scoped/);
  assert.match(refused.issues[4].message, /"words" is not declared/);
  assert.match(refused.issues[6].message, /installed, enabled plugin/);

  const later = await call(service, "register", { definition: { id: "later", name: "Later", triggers: [{ kind: "schedule" }], steps: [{ id: "ok", kind: "unknown" }] } });
  assert.deepEqual(later.issues, [
    { path: "triggers[0].kind", message: "Trigger kind \"schedule\" is not supported yet. Use \"folder\", \"interval\" or \"daily\"." },
    { path: "steps[0].kind", message: "Step kind \"unknown\" is not supported. Use \"plugin\", \"approval\" or \"assistant\"." },
  ]);
  const invalidAssistant = await call(service, "register", { definition: { ...SHORT, steps: [
    { id: "report", kind: "assistant", prompt: "Make a report", output: "{{trigger.output}}", provider: "unknown", permission: "write" },
  ] } });
  assert.equal(invalidAssistant.status, 400);
  assert.deepEqual(invalidAssistant.issues.map((issue: { path: string }) => issue.path).sort(), ["steps[0].permission", "steps[0].provider"]);

  const invalidTitle = await call(service, "register", { definition: { ...SHORT, steps: [
    { id: "review", kind: "approval", title: "Review\nthis" },
  ] } });
  assert.equal(invalidTitle.status, 400);
  assert.equal(invalidTitle.issues[0].code, "invalid_field");
  assert.equal(invalidTitle.issues[0].path, "steps[0].title");

  const approvalReferences = await call(service, "register", { definition: { ...SHORT, steps: [
    { id: "review", kind: "approval", title: "{{steps.prepare.path}}", message: "{{steps.review.answer}}" },
    { ...SHORT.steps[0], input: { name: "{{steps.review.answer}}" } },
  ] } });
  assert.equal(approvalReferences.status, 400);
  assert.deepEqual(approvalReferences.issues.map((issue: { path: string }) => issue.path), [
    "steps[0].title", "steps[0].message", "steps[1].input.name",
  ]);
  assert.match(approvalReferences.issues[2].message, /not declared in the result schema/);

  let missingCancel = false;
  const pairs = openFixture(t, {
    declaration: async operation => {
      if (operation === "fixture.flow.prepare") {
        return { ...shortDeclaration, status: { operation: "status", input: {} }, cancel: { operation: "cancel", input: {} } };
      }
      if (!missingCancel) return { ...shortDeclaration, scope: "folder" };
      return operation === "fixture.flow.cancel" ? undefined : shortDeclaration;
    },
    invoke: async () => assert.fail("Registration must not invoke operations"),
  }).open();
  const folderPairs = await call(pairs, "register", { definition: SHORT });
  assert.equal(folderPairs.status, 400);
  assert.equal(folderPairs.receipt.outcome, "refused");
  assert.deepEqual(folderPairs.issues.map((issue: { message: string }) => issue.message.match(/(status|cancel).*folder-scoped/)?.[1]), ["status", "cancel"]);
  missingCancel = true;
  const missing = await call(pairs, "register", { definition: SHORT });
  assert.equal(missing.status, 400);
  assert.match(missing.issues[0].message, /cancel.*unavailable/);
  assert.deepEqual((await call(service, "list")).workflows, []);

  await t.test("a folder-scoped status after reload prevents the write on start and retry", async () => {
    const definition = { ...FLOW, steps: [{ ...FLOW.steps[1], input: { path: "meeting.md" } }] };
    assert.equal((await call(service, "register", { definition })).status, 200);
    const manifest = JSON.parse(readFileSync(path.join(directory, "litzio-plugin.json"), "utf8"));
    manifest.operations.find((op: { id: string }) => op.id === "job-status").scope = "folder";
    writeCodePluginManifest(directory, manifest);
    await host.invoke("reload", { id: "fixture.flow" });
    const refused = await call(service, "register", { definition });
    assert.equal(refused.status, 400);
    assert.match(refused.issues[0].message, /status.*folder-scoped/);
    const { run } = await call(service, "start", { id: definition.id });
    const first = await until(service, run.id, ended);
    assert.equal((await call(service, "retry", { run: run.id })).status, 200);
    const retried = await until(service, run.id, ended);
    assert.deepEqual(await log(), []);
    for (const attempt of [first, retried]) {
      assert.equal(attempt.state, "failed");
      assert.equal(attempt.steps[0]?.error?.code, "operation_not_offered");
      assert.equal(attempt.steps[0]?.receipt, undefined);
    }
  });
});

test("workflow assistant uses a normal conversation and its lane stays occupied across question and permission answers", async t => {
  let close: (() => Promise<void>) | undefined;
  t.after(() => close?.());
  const root = testDirectory(t, "litzio-workflow-assistant-", fixtureRoot);
  const directory = path.join(root, "workflows"), source = path.join(root, "source.md"), output = path.join(root, "report.md");
  writeFileSync(source, "# Source\n");
  const access = new RootAccess([root]);
  const connection = new ProviderConnections(path.join(root, "assistant"), { bin: process.execPath,
    args: [fileURLToPath(new URL("./fixtures/codex-app-server.mjs", import.meta.url))] });
  const assistant = createAssistantHost(access, path.join(root, "settings.json"), { agent: connection });
  close = () => assistant.close();
  const step = { permission: "read-only" as const, prompt: "Write report", output };
  const origin = { workflowId: "report", workflowName: "Report", runId: "initial", stepId: "write" };
  await assert.rejects(assistant.submitWorkflow(step, origin, "missing-provider"), /Specify a provider.*default AI provider/);
  const explicit = await assistant.submitWorkflow({ ...step, provider: "codex" }, origin, "explicit-provider");
  assert.equal(explicit.submission.status, "accepted", explicit.submission.error);
  assert.equal(explicit.conversation?.provider, "codex");
  await connection.client.request("fixture/finish", { threadId: explicit.conversation!.id });
  const settings = await assistant.invoke("configure", { provider: "codex", permissionMode: "read-only", model: "gpt-6.1-sol", reasoningEffort: "medium" });
  await t.test("only the workflow submission can read its named Markdown outside the output folder", async t => {
    const reports = path.join(root, "reports"), inputs = path.join(root, "inputs");
    mkdirSync(reports); mkdirSync(inputs);
    const file = path.join(inputs, "notes.md");
    writeFileSync(file, "# Notes\n");
    const draft = { ...step, permission: "opened-folders" as const, folders: [reports], references: [file], output: path.join(reports, "draft.md") };
    const submitted = await assistant.submitWorkflow(draft, origin, "draft");
    assert.equal(submitted.submission.status, "accepted", submitted.submission.error);
    const threadId = submitted.conversation!.id;
    assert.deepEqual(submitted.conversation!.folders, [reports]);
    const tool = async (tool: string, target: string, args = {}) => (await connection.client.request("fixture/tool", {
      threadId, tool, arguments: { path: target, ...args },
    })).result;
    const read = await tool("read_document", file);
    assert.equal(read.success, true);
    assert.equal(JSON.parse(read.contentItems[0].text).source, "# Notes\n");
    writeFileSync(path.join(inputs, "other.md"), "# Other\n");
    assert.equal((await tool("read_document", path.join(inputs, "other.md"))).success, false);
    assert.equal((await tool("list_documents", inputs)).success, false);
    const write = await tool("create_document", path.join(inputs, "new.md"), { title: "New", blocks: [] });
    assert.equal(JSON.parse(write.contentItems[0].text).errorKind, "forbidden");
    const chat = { action: "send", message: "Follow up", folders: [reports], permissionMode: draft.permission,
      model: settings.model, reasoningEffort: settings.reasoningEffort };
    await assert.rejects(assistant.invoke("assistantConversation", { ...chat, workflow: origin, references: [file] }), /outside/);
    await assert.rejects(assistant.invoke("assistantConversation", { ...chat, id: threadId, references: [file] }), /outside/);
    renameSync(inputs, path.join(root, "moved"));
    symlinkSync(path.join(root, "moved"), inputs, process.platform === "win32" ? "junction" : "dir");
    assert.equal((await tool("read_document", file)).success, false, "recheck the path after submission");
    await connection.client.request("fixture/finish", { threadId });
    const outside = path.join(testDirectory(t, "other-root-", fixtureRoot), "source.md");
    writeFileSync(outside, "# Outside\n");
    const invalid = ["image.png", "data.csv", "text.txt", ".hidden.md", ".private/source.md"];
    mkdirSync(path.join(root, ".private"));
    for (const name of invalid) writeFileSync(path.join(root, name), "data");
    mkdirSync(path.join(root, "folder.md"));
    const refused = [file, outside, ...[...invalid, "folder.md"].map(name => path.join(root, name))];
    for (const [index, target] of refused.entries()) {
      const result = await assistant.submitWorkflow({ ...draft, references: [target] }, origin, `invalid-${index}`);
      assert.equal(result.submission.status, "rejected", target);
    }
    const restricted = await assistant.submitWorkflow({ ...draft, permission: "read-only", references: [source] }, origin, "read-only");
    assert.equal(restricted.submission.status, "rejected");
    unlinkSync(inputs);
    renameSync(path.join(root, "moved"), inputs);
    await assistant.invoke("assistantConversation", { ...chat, id: threadId });
    assert.equal((await tool("read_document", file)).success, false, "the next turn has no source grant");
    await connection.client.request("fixture/finish", { threadId });
  });
  // A step naming another provider uses that provider's first model and its default effort, not the default provider's model.
  let sent: { model?: string; reasoningEffort?: string } | undefined;
  const models = t.mock.method(connection, "models", async (_provider: string, options?: { settings?: { model?: string; reasoningEffort?: string }; prepare?: unknown }) => {
    if (options?.prepare) { sent ??= options.settings; throw new Error("Fixture stops before Copilot starts."); }
    return { provider: "copilot" as const, updatedAt: Date.now(), models: [{ id: "auto", model: "auto", displayName: "Auto", description: "Fixture", defaultReasoningEffort: "high", supportedReasoningEfforts: [{ reasoningEffort: "high", description: "Fixture" }] }] };
  });
  await assistant.submitWorkflow({ ...step, provider: "copilot" }, origin, "other-provider").catch(() => undefined);
  models.mock.restore();
  assert.deepEqual({ model: sent?.model, reasoningEffort: sent?.reasoningEffort }, { model: "auto", reasoningEffort: "high" });
  let prepareCount = 0;
  const plugins: WorkflowPlugins = {
    declaration: async () => ({ ...shortDeclaration, outputSchema: object({ path: text }) }),
    invoke: async (_operation, input) => { prepareCount++; return { result: { path: (input as { name: string }).name } }; },
  };
  const open = () => createWorkflowService(directory, plugins, { access, assistant: () => assistant, pollMs: 10 });
  let service = open();
  close = async () => { try { await service.close(); } finally { await assistant.close(); } };
  const definition = { id: "report", name: "Report", steps: [
    { ...SHORT.steps[0], input: { name: "{{trigger.source}}" } },
    { kind: "approval", id: "review", title: "Review source" },
    { kind: "assistant", id: "write", permission: "opened-folders", folders: [root],
      prompt: "Summarize the source\nUse {{steps.prepare.path}}", references: ["{{steps.prepare.path}}"], output: "{{trigger.output}}" },
  ] };
  const registration = await call(service, "register", { definition });
  assert.equal(registration.status, 200, JSON.stringify(registration.issues));
  const start = async () => (await call(service, "start", { id: definition.id, input: { source, output } })).run.id as string;
  const approve = async (run: string) => {
    await until(service, run, current => current.state === "waiting");
    assert.equal((await call(service, "approve", { run, step: "review" })).status, 200);
  };
  const conversation = async (run: string) => assistant.workflowConversation(
    (await until(service, run, current => !!current.steps[2]?.assistant)).steps[2]!.assistant!.conversationId);
  const finish = (threadId: string) => connection.client.request("fixture/finish", { threadId });
  const answer = async (id: string, value: string) => {
    const { userInput } = assistant.workflowConversation(id);
    assert.ok(userInput);
    return assistant.invoke("assistantConversation", { action: "answer", id, requestId: userInput.requestId, turnId: userInput.turnId,
      answers: { [userInput.questions[0]!.id]: { answers: [value] } } });
  };

  const run = await start();
  await approve(run);
  const first = await conversation(run);
  assert.equal(first.permissionMode, "opened-folders");
  assert.deepEqual(first.folders, [root]);
  assert.equal(first.model, settings.model);
  assert.equal(first.reasoningEffort, settings.reasoningEffort);
  await finish(first.id);
  assert.equal((await until(service, run, ended)).steps[2]?.error?.code, "assistant_output_missing");
  assert.equal((await call(service, "retry", { run })).status, 200);
  const retried = await conversation(run);
  assert.notEqual(retried.id, first.id);
  assert.equal(prepareCount, 1);

  await connection.client.request("fixture/tool", { threadId: retried.id, tool: "request_litzio_user_input",
    arguments: { questions: [{ title: "Which title?", options: ["Summary", "Decisions"] }] } });
  await finish(retried.id);
  const waitFor = (reason: "question" | "permission") => until(service, run, current => current.steps[2]?.assistant?.waitingFor === reason);
  const questioning = await waitFor("question");
  assert.equal(questioning.state, "running");
  const list = await assistant.invoke("assistantConversations");
  const listed = list.find((item: { id: string }) => item.id === retried.id);
  assert.equal(listed.title, "Report · write");
  assert.deepEqual(listed.workflow, { workflowId: "report", workflowName: "Report", runId: run, stepId: "write" });
  assert.equal(listed.activity.status, "waitingForUser");
  const running = (await call(service, "runs")).runs.find((item: { id: string }) => item.id === run);
  assert.equal(running.startedAt, questioning.steps[2]!.startedAt);
  assert.equal(running.stepNumber, 3);
  assert.equal(running.title, "Summarize the source");
  assert.deepEqual(running.assistant, { conversationId: retried.id, waitingFor: "question" });
  const reopened = await assistant.invoke("assistantConversation", { action: "resume", id: retried.id });
  assert.equal(reopened.permissionMode, "opened-folders");
  assert.equal(reopened.userInput.questions[0].question, "Which title?");
  await answer(retried.id, "Summary");
  assert.equal(assistant.workflowConversation(retried.id).turns.at(-1)?.status, "inProgress");

  await connection.client.request("fixture/approval", { threadId: retried.id, requestId: "fixture-shell",
    method: "item/commandExecution/requestApproval", input: { command: "litzio open report.md" } });
  await waitFor("permission");
  const next = await start();
  assert.equal((await call(service, "run-show", { run: next })).run.state, "queued");
  assert.equal(prepareCount, 1);
  await answer(retried.id, "Allow once");
  const created = await connection.client.request("fixture/tool", { threadId: retried.id, tool: "create_document",
    arguments: { path: output, title: "Summary", blocks: [{ type: "paragraph", text: "Fixture" }] } });
  assert.equal(created.result?.success, true);
  await finish(retried.id);
  const successful = await until(service, run, ended);
  assert.equal(successful.state, "succeeded");
  assert.deepEqual(successful.steps[2]?.result, { output });
  assert.match(readFileSync(output, "utf8"), /Summary/);

  await approve(next);
  const cancelled = await conversation(next);
  await connection.client.request("fixture/approval", { threadId: cancelled.id, requestId: "cancel-shell",
    method: "item/commandExecution/requestApproval", input: { command: "litzio open report.md" } });
  await until(service, next, current => current.steps[2]?.assistant?.waitingFor === "permission");
  assert.equal((await call(service, "cancel", { run: next })).run.state, "cancelled");
  assert.equal(assistant.workflowConversation(cancelled.id).turns.at(-1)?.status, "interrupted");
  assert.equal(assistant.workflowConversation(cancelled.id).userInput, undefined);

  const oldOutputTime = new Date("2020-01-01T00:00:00Z");
  utimesSync(output, oldOutputTime, oldOutputTime);
  await t.test("a failed assistant turn fails the step even with a previous output", async () => {
    const run = await start();
    await approve(run);
    const { id } = await conversation(run);
    await connection.client.request("fixture/fail", { threadId: id });
    assert.equal(assistant.workflowConversation(id).turns.at(-1)?.status, "failed");
    const failed = await until(service, run, ended);
    assert.equal(failed.state, "failed");
    assert.equal(failed.steps[2]?.error?.code, "assistant_turn_failed");
    assert.match(failed.steps[2]?.error?.message ?? "", /\bfailed\b/);
    assert.equal(failed.steps[2]?.result, undefined);
  });

  await t.test("a completed assistant turn fails the step if it leaves the previous output untouched", async () => {
    const run = await start();
    await approve(run);
    const { id } = await conversation(run);
    await finish(id);
    assert.equal(assistant.workflowConversation(id).turns.at(-1)?.status, "completed");
    const failed = await until(service, run, ended);
    assert.equal(failed.state, "failed");
    assert.equal(failed.steps[2]?.error?.code, "assistant_output_missing");
    assert.equal(failed.steps[2]?.result, undefined);
  });

  const askAboutDraft = async (name: string, twoCards = false) => {
    const extra = path.join(root, name);
    mkdirSync(extra);
    const draft = path.join(root, name + ".md");
    const flow = { ...definition, id: "draft", steps: [
      definition.steps[0], definition.steps[1], { ...definition.steps[2], folders: [root, extra] },
      { ...SHORT.steps[0], id: "publish", input: { name: "{{steps.write.output}}" } },
    ] };
    assert.equal((await call(service, "register", { definition: flow })).status, 200);
    const { run } = await call(service, "start", { id: flow.id, input: { source, output: draft } });
    await approve(run.id);
    const { id } = await conversation(run.id);
    const before = prepareCount;
    writeFileSync(draft, "# Draft\n");
    await connection.client.request("fixture/tool", { threadId: id, tool: "request_litzio_user_input",
      arguments: { questions: [{ title: "Which title?", options: ["Summary", "Decisions"] }] } });
    if (twoCards) await connection.client.request("fixture/tool", { threadId: id, tool: "request_litzio_user_input",
      arguments: { questions: [{ title: "Include names?", options: ["Yes", "No"] }] } });
    await finish(id);
    /** The provider may have taken the message: the reply to `turn/start` is lost. */
    const failAnswer = async (value: string) => {
      const request = connection.client.request.bind(connection.client);
      const lost = mock.method(connection.client, "request", async (method: string, params: unknown) => {
        if (method === "turn/start") throw new Error("Fixture answer delivery disconnected");
        return request(method, params);
      });
      try { await assert.rejects(answer(id, value), /delivery disconnected/); }
      finally { lost.mock.restore(); }
    };
    return { run, id, before, extra, failAnswer };
  };

  await t.test("an uncertain answer without a follow-up turn stops the workflow despite a fresh draft", async t => {
    const { run, id, before, extra, failAnswer } = await askAboutDraft("single");
    // Refused before sending: the question still waits and the step with it.
    renameSync(extra, extra + "-moved");
    await assert.rejects(answer(id, "Summary"), /ENOENT/);
    renameSync(extra + "-moved", extra);
    const poll = t.mock.method(assistant, "workflowConversation");
    const waiting = await until(service, run.id, () => poll.mock.callCount() > 1);
    poll.mock.restore();
    assert.equal(waiting.state, "running");
    assert.equal(waiting.steps[2]?.assistant?.waitingFor, "question");
    assert.equal(assistant.workflowConversation(id).userInput?.questions[0]?.question, "Which title?");
    await failAnswer("Summary");
    const failed = await until(service, run.id, ended);
    const { turns } = assistant.workflowConversation(id);
    assert.deepEqual(turns.map(turn => turn.status), ["completed"]);
    assert.ok(turns[0]!.items.some(item => item.question?.status === "unknown"));
    assert.equal(prepareCount, before);
    assert.equal(failed.state, "failed");
    assert.equal(failed.steps[2]?.error?.code, "assistant_answer_unknown");
    assert.equal(failed.steps[2]?.result, undefined);
  });

  await t.test("a turn completed before the second answer fails cannot authorize publishing", async () => {
    const { run, id, before, failAnswer } = await askAboutDraft("second", true);
    await answer(id, "Summary");
    await finish(id);
    assert.equal(assistant.workflowConversation(id).userInput?.questions[0]?.question, "Include names?");
    assert.equal((await call(service, "run-show", { run: run.id })).run.state, "running");
    await failAnswer("No");
    const failed = await until(service, run.id, ended);
    const { turns } = assistant.workflowConversation(id);
    assert.deepEqual(turns.map(turn => turn.status), ["completed", "completed"]);
    assert.deepEqual(turns[0]!.items.flatMap(item => item.question ? [item.question.status] : []), ["answered", "unknown"]);
    assert.equal(prepareCount, before);
    assert.equal(failed.state, "failed");
    assert.equal(failed.steps[2]?.error?.code, "assistant_answer_unknown");
    assert.equal(failed.steps[2]?.result, undefined);
  });

  await t.test("a user turn after an observed uncertain answer lets the workflow finish", async t => {
    const { run, id, before, failAnswer } = await askAboutDraft("continued", true);
    await failAnswer("Summary");
    // The second card keeps the step open until the runner has seen the first answer fail.
    const poll = t.mock.method(assistant, "workflowConversation");
    await until(service, run.id, () => poll.mock.callCount() > 0);
    poll.mock.restore();
    await assistant.invoke("assistantConversation", { action: "send", id, message: "Use Summary", folders: [root],
      model: settings.model, reasoningEffort: settings.reasoningEffort });
    await answer(id, "No");
    await finish(id);
    const done = await until(service, run.id, ended);
    const { turns } = assistant.workflowConversation(id);
    assert.deepEqual(turns.map(turn => turn.status), ["completed", "completed"]);
    assert.deepEqual(turns[0]!.items.flatMap(item => item.question ? [item.question.status] : []), ["unknown", "answered"]);
    assert.equal(done.state, "succeeded");
    assert.equal(prepareCount, before + 1);
  });

  const interrupted = await start();
  await approve(interrupted);
  const previous = await conversation(interrupted);
  await service.close();
  service = open();
  const restored = (await call(service, "run-show", { run: interrupted })).run;
  assert.equal(restored.state, "interrupted");
  assert.deepEqual(restored.steps[2].assistant, { conversationId: previous.id });
});

test("one run of a workflow executes at a time; cancel calls the cancel pair or drops a waiting run", async t => {
  const { root, open, log } = await fixture(t);
  const service = open();
  await call(service, "register", { definition: { id: "transcribe", name: "Transcribe", steps: [{ ...FLOW.steps[1]!, input: { path: "{{trigger.path}}" } }] } });
  const [slow, next, dropped] = await Promise.all(["slow.md", "next.md", "dropped.md"].map(async path => (await call(service, "start", { id: "transcribe", input: { path } })).run as WorkflowRun));
  await until(service, slow!.id, run => run.steps[0]!.job !== undefined);
  assert.equal((await call(service, "run-show", { run: next!.id })).run.state, "queued");
  const nextFile = path.join(root, "workflows", "runs", `${next!.id}.json`);
  appendFileSync(nextFile, "\n");
  const cancelledWaiting = await call(service, "cancel", { run: dropped!.id });
  assert.equal(cancelledWaiting.run.state, "cancelled");

  const cancelled = await call(service, "cancel", { run: slow!.id });
  assert.equal(cancelled.run.state, "cancelled");
  assert.equal(cancelled.run.steps[0].state, "cancelled");
  assert.equal(cancelled.run.steps[0].cancelReceipt.operation, "fixture.flow.job-cancel");
  assert.equal((await until(service, next!.id, ended)).state, "succeeded");
  const stored = JSON.parse(readFileSync(nextFile, "utf8"));
  assert.equal(stored.state, "succeeded", "the runner replaces external edits to its record");
  assert.equal(stored.steps[0].result, null);
  assert.deepEqual((await log()).filter(entry => !entry.startsWith("prepare")), ["transcribe:slow.md", "cancel:1", "transcribe:next.md"]);
  assert.equal((await call(service, "cancel", { run: slow!.id })).code, "run_ended");
});

test("a Host restart leaves the running step interrupted; retry continues from it with the stored definition", async t => {
  const { root, host, open, log } = await fixture(t);
  const first = open();
  await call(first, "register", { definition: FLOW });
  const { run } = await call(first, "start", { id: "meeting", input: { name: "hold" } });
  await until(first, run.id, current => current.steps[1]!.job !== undefined);
  assert.equal((await call(first, "runs")).runs[0].operation, FLOW.steps[1]!.operation);
  // A crash leaves the record as it was while the step ran.
  const crashed = path.join(root, "crashed", "runs");
  mkdirSync(crashed, { recursive: true });
  copyFileSync(path.join(root, "workflows", "runs", `${run.id}.json`), path.join(crashed, `${run.id}.json`));
  assert.equal(JSON.parse(readFileSync(path.join(crashed, `${run.id}.json`), "utf8")).state, "running");
  // A Host that closes records the same.
  await first.close();
  assert.equal((await call(open(), "run-show", { run: run.id })).run.state, "interrupted");

  const restarted = open(path.join(root, "crashed"));
  const recovered = (await call(restarted, "run-show", { run: run.id })).run as WorkflowRun;
  assert.equal(recovered.state, "interrupted");
  assert.deepEqual(recovered.steps.map(step => step.state), ["succeeded", "interrupted", "queued"]);
  // The definition is not registered in this data folder; the run keeps its own copy.
  assert.equal((await call(restarted, "list")).workflows.length, 0);
  await host.invokeOperation("fixture.flow.release", {});
  await call(restarted, "retry", { run: run.id });
  const finished = await until(restarted, run.id, ended);
  assert.equal(finished.state, "succeeded");
  assert.deepEqual((await log()).filter(entry => entry.includes("hold")), ["prepare:hold", "transcribe:hold.md", "transcribe:hold.md", "prepare:hold.txt (4)"]);
});

test("failed run writes refuse the request or leave the run queued for recovery or cancellation", async t => {
  const unblock = Promise.withResolvers<void>();
  t.after(() => unblock.resolve());
  const invoked: string[] = [];
  const { root, open, runFile } = openFixture(t, { invoke: async (_operation, input) => {
    const { name } = input as { name: string };
    invoked.push(name);
    if (name === "first") {
      await unblock.promise;
      return { error: "Failed" };
    }
    return { result: {} };
  } });
  const service = open();
  await call(service, "register", { definition: { ...SHORT, steps: [{ ...SHORT.steps[0], input: { name: "{{trigger.name}}" } }] } });
  const start = (name: string) => call(service, "start", { id: SHORT.id, input: { name } });
  const failure = (reply: Awaited<ReturnType<typeof call>>) => {
    assert.equal(reply.status, 500);
    assert.equal(reply.receipt.outcome, "failure");
  };
  const runs = path.join(root, "runs");
  writeFileSync(runs, "Not a directory");
  const refused = await start("refused");
  failure(refused);
  assert.deepEqual((await call(service, "runs")).runs, []);
  renameSync(runs, `${runs}.blocked`);

  const { run: first } = await start("first");
  const { run: blocked } = await start("blocked");
  const { run: dropped } = await start("dropped");
  const { run: after } = await start("after");
  const stored = (id: string) => JSON.parse(readFileSync(runFile(id), "utf8")) as WorkflowRun;
  const queued = [stored(blocked.id), stored(dropped.id)];
  const obstruct = (id: string) => obstructRunWrite(runFile(id));
  const restoreBlocked = obstruct(blocked.id);
  const restoreDropped = obstruct(dropped.id);
  failure(await call(service, "cancel", { run: blocked.id }));
  assert.equal((await call(service, "run-show", { run: blocked.id })).run.state, "queued");
  unblock.resolve();
  assert.equal((await until(service, after.id, ended)).state, "succeeded");
  restoreBlocked();
  restoreDropped();
  for (const run of queued) {
    assert.deepEqual((await call(service, "run-show", { run: run.id })).run, run);
    assert.deepEqual(stored(run.id), run);
  }
  const cancelled = await call(service, "cancel", { run: dropped.id });
  assert.equal(cancelled.receipt.outcome, "success");
  assert.equal(cancelled.run.state, "cancelled");

  const restoreFirst = obstruct(first.id);
  failure(await call(service, "retry", { run: first.id }));
  assert.equal((await call(service, "run-show", { run: first.id })).run.state, "failed");
  restoreFirst();
  assert.deepEqual(invoked, ["first", "after"]);

  await service.close();
  const recovered = open();
  const { run: afterRestart } = await call(recovered, "start", { id: SHORT.id, input: { name: "after-restart" } });
  assert.equal((await until(recovered, afterRestart.id, ended)).state, "succeeded");
  assert.equal((await call(recovered, "run-show", { run: blocked.id })).run.state, "succeeded");
  assert.equal(stored(blocked.id).state, "succeeded");
  assert.equal((await call(recovered, "run-show", { run: dropped.id })).run.state, "cancelled");
  assert.deepEqual(invoked, ["first", "after", "blocked", "after-restart"]);
});

test("approval frees the lane, survives recovery and resumes at the back of the lane", async t => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  t.after(() => release.resolve());
  const invoked: string[] = [];
  const { open } = openFixture(t, {
    declaration: async () => ({ ...shortDeclaration, outputSchema: object({ path: text }) }),
    invoke: async (_operation, input) => {
      const { name } = input as { name: string };
      invoked.push(name);
      if (name === "hold") { entered.resolve(); await release.promise; }
      return { result: { path: `${name}.md` } };
    },
  });
  let service = open();
  const start = (name: string) => call(service, "start", { id: SHORT.id, input: { name } });
  const waitingAt = (id: string) => (run: WorkflowRun) => run.state === "waiting" && run.steps.some(step => step.id === id && step.state === "waiting");
  assert.equal((await call(service, "register", { definition: { ...SHORT, steps: [
    { ...SHORT.steps[0], input: { name: "{{trigger.name}}" } },
    { id: "review", kind: "approval", title: "Review {{steps.prepare.path}}", message: "{{trigger.name}}" },
    { ...SHORT.steps[0], id: "publish", input: { name: "publish {{steps.prepare.path}}" } },
    { id: "confirm", kind: "approval", title: "Confirm" },
  ] } })).status, 200);
  const { run: first } = await start("first");
  const initial = await until(service, first.id, waitingAt("review"));
  const request = { run: first.id, step: "review" };
  const { runs: [summary] } = await call(service, "runs");
  assert.equal(summary.triggerLabel, "first");
  assert.equal(summary.stepNumber, 2);
  assert.equal(summary.stepCount, 4);
  assert.equal(summary.step, "review");
  assert.equal(summary.title, "Review first.md");
  assert.equal(summary.message, "first");
  assert.equal(summary.startedAt, initial.steps[1]!.startedAt);
  assert.ok(summary.startedAt);
  assert.equal((await call(service, "retry", { run: first.id })).code, "run_not_retryable");
  assert.deepEqual(invoked, ["first"]);

  await service.close();
  service = open();
  assert.deepEqual((await call(service, "run-show", { run: first.id })).run, JSON.parse(JSON.stringify(initial)));
  const { run: holding } = await start("hold");
  await entered.promise;
  const { run: ahead } = await start("ahead");
  assert.equal((await call(service, "approve", { ...request, step: "confirm" })).status, 409);
  assert.equal((await call(service, "approve", { ...request, run: "missing" })).status, 404);
  const approved = await call(service, "approve", request);
  assert.equal(approved.receipt.outcome, "success");
  assert.equal(approved.run.state, "queued");
  assert.deepEqual(invoked, ["first", "hold"]);

  release.resolve();
  await until(service, first.id, waitingAt("confirm"));
  assert.deepEqual(invoked, ["first", "hold", "ahead", "publish first.md"]);
  const duplicate = await call(service, "approve", request);
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.code, "approval_not_waiting");
  assert.equal((await call(service, "approve", { ...request, step: "confirm" })).run.state, "succeeded");

  const rejected = await call(service, "reject", { run: holding.id, step: "review" });
  assert.equal(rejected.run.state, "cancelled");
  assert.equal(rejected.run.steps[1].state, "cancelled");
  assert.equal(rejected.run.steps[1].error.code, "approval_rejected");
  assert.equal(rejected.run.steps[2].state, "queued");
  assert.equal((await call(service, "reject", { run: holding.id, step: "review" })).code, "approval_not_waiting");
  assert.equal((await call(service, "retry", { run: holding.id })).status, 200);
  await until(service, holding.id, waitingAt("review"));
  const cancelled = await call(service, "cancel", { run: ahead.id });
  assert.equal(cancelled.run.state, "cancelled");
  assert.equal(cancelled.run.steps[1].state, "cancelled");
  assert.deepEqual(invoked, ["first", "hold", "ahead", "publish first.md"]);
});

test("approval answers that cannot be saved leave the approval waiting", async t => {
  const { open, runFile } = openFixture(t);
  const service = open();
  assert.equal((await call(service, "register", { definition: { ...SHORT, steps: [
    { id: "review", kind: "approval", title: "Confirm {{trigger.name}}" },
  ] } })).status, 200);
  const { run: missing } = await call(service, "start", { id: SHORT.id });
  assert.equal((await until(service, missing.id, ended)).steps[0]!.error?.code, "missing_value");

  const { run } = await call(service, "start", { id: SHORT.id, input: { name: "file" } });
  await until(service, run.id, run => run.state === "waiting");
  const file = runFile(run.id);
  const saved = JSON.parse(readFileSync(file, "utf8"));
  const restore = obstructRunWrite(file);
  try {
    for (const action of ["approve", "reject", "cancel"]) {
      const result = await call(service, action, action === "cancel" ? { run: run.id } : { run: run.id, step: "review" });
      assert.equal(result.status, 500);
      assert.equal(result.receipt.outcome, "failure");
      assert.deepEqual((await call(service, "run-show", { run: run.id })).run, saved);
    }
  } finally {
    restore();
  }
  await service.close();
  const restarted = open();
  assert.deepEqual((await call(restarted, "run-show", { run: run.id })).run, saved);
  assert.equal((await call(restarted, "reject", { run: run.id, step: "review" })).run.state, "cancelled");
});

test("an unsaved approval wait is visible and its complete record can be recovered on the next request", async t => {
  const invoked: string[] = [];
  let release = Promise.withResolvers<void>();
  let failedWrites = 0;
  let approvalWriteFailed = Promise.withResolvers<void>();
  const { open, runFile } = openFixture(t, {
    invoke: async (_operation, input) => {
      const { name } = input as { name: string };
      invoked.push(name);
      if (name === "prepare") await release.promise;
      return { result: {} };
    },
  }, () => { if (++failedWrites === 2) approvalWriteFailed.resolve(); });
  t.after(() => release.resolve());
  let service = open();
  assert.equal((await call(service, "register", { definition: { ...SHORT, steps: [
    { ...SHORT.steps[0], input: { name: "prepare" } },
    { id: "review", kind: "approval", title: "Review" },
    { ...SHORT.steps[0], id: "publish", input: { name: "publish" } },
  ] } })).status, 200);
  const stored = (id: string) => JSON.parse(readFileSync(runFile(id), "utf8")) as WorkflowRun;
  const startBlockedWait = async () => {
    release = Promise.withResolvers<void>();
    failedWrites = 0;
    approvalWriteFailed = Promise.withResolvers<void>();
    const { run: { id } } = await call(service, "start", { id: SHORT.id });
    const restore = obstructRunWrite(runFile(id));
    try {
      release.resolve();
      await approvalWriteFailed.promise;
      const { run } = await call(service, "run-show", { run: id });
      assert.equal(run.state, "waiting");
      assert.deepEqual(run.steps.map((step: { state: string }) => step.state), ["succeeded", "waiting", "queued"]);
    } finally { restore(); }
    return id as string;
  };

  const approvedId = await startBlockedWait();
  assert.equal(stored(approvedId).state, "running");
  assert.equal((await call(service, "runs")).runs[0].state, "waiting");
  const saved = stored(approvedId);
  assert.equal(saved.state, "waiting");
  assert.equal(saved.steps[0]!.state, "succeeded");
  await service.close();
  service = open();
  assert.deepEqual((await call(service, "run-show", { run: approvedId })).run, saved);
  assert.equal((await call(service, "approve", { run: approvedId, step: "review" })).receipt.outcome, "success");
  assert.equal((await until(service, approvedId, ended)).state, "succeeded");
  assert.deepEqual(invoked, ["prepare", "publish"]);

  const cancelledId = await startBlockedWait();
  assert.equal((await call(service, "cancel", { run: cancelledId })).receipt.outcome, "success");
  assert.equal(stored(cancelledId).state, "cancelled");
  const shown = (await call(service, "run-show", { run: cancelledId })).run;
  assert.equal(shown.state, "cancelled");
  assert.equal(shown.steps[1].state, "cancelled");
  assert.deepEqual(invoked, ["prepare", "publish", "prepare"]);
});

test("a run starts although Windows briefly refuses to replace its record", { skip: process.platform !== "win32" }, async t => {
  const warnings: string[] = [];
  const { open, runFile } = openFixture(t, {}, message => warnings.push(message));
  const service = open();
  await call(service, "register", { definition: SHORT });
  const rename = fs.renameSync;
  let refusals = 2;
  t.mock.method(fs, "renameSync", (from: string, to: string) => {
    if (path.basename(path.dirname(to)) === "runs" && JSON.parse(readFileSync(from, "utf8")).state === "running" && refusals-- > 0) {
      throw Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" });
    }
    return rename(from, to);
  });
  const { run } = await call(service, "start", { id: SHORT.id });
  assert.equal((await until(service, run.id, ended)).state, "succeeded");
  assert.equal(JSON.parse(readFileSync(runFile(run.id), "utf8")).state, "succeeded");
  assert.deepEqual(warnings, []);
});

test("a cancellation or shutdown during plugin lookup prevents the pending call", async t => {
  for (const [state, blockWrite, pair] of [
    ["cancelled", false], ["cancelled", true], ["interrupted", false],
    ["cancelled", false, "status"], ["interrupted", false, "cancel"],
  ] as const) {
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<typeof shortDeclaration>();
    let registered = false;
    const invoked: string[] = [];
    const { open, runFile } = openFixture(t, {
      declaration: async operation => {
        if (pair && operation === "fixture.flow.prepare") {
          return { ...shortDeclaration, status: { operation: "status", input: {} }, cancel: { operation: "cancel", input: {} } };
        }
        if (pair && operation !== `fixture.flow.${pair}`) return shortDeclaration;
        if (!registered) return shortDeclaration;
        entered.resolve();
        return release.promise;
      },
      invoke: async operation => { invoked.push(operation); return { result: {} }; },
    });
    const service = open();
    assert.equal((await call(service, "register", { definition: SHORT })).status, 200);
    registered = true;
    const { run } = await call(service, "start", { id: SHORT.id });
    await entered.promise;
    const file = runFile(run.id);
    const restore = blockWrite ? obstructRunWrite(file) : undefined;
    try {
      const stopped = state === "cancelled" ? call(service, "cancel", { run: run.id }) : service.close();
      release.resolve(shortDeclaration);
      const result = await stopped;
      if (state === "cancelled") {
        assert.equal(result!.receipt.outcome, blockWrite ? "failure" : "success");
        assert.equal(result!.status, blockWrite ? 500 : 200);
      }
      if (blockWrite) assert.equal(JSON.parse(readFileSync(`${file}.saved`, "utf8")).state, "running");
    } finally { restore?.(); }
    if (blockWrite) await service.close();
    assert.equal(JSON.parse(readFileSync(file, "utf8")).state, state);
    const shown = (await call(service, "run-show", { run: run.id })).run;
    assert.deepEqual(invoked, []);
    assert.equal(shown.state, state);
    assert.equal(shown.steps[0].state, state);
  }
});

test("opening the workflow service preserves malformed definitions, run records and arrival state", async t => {
  const warnings: string[] = [];
  const { root, open, runFile } = openFixture(t, {}, message => warnings.push(message));
  const service = open();
  await call(service, "register", { definition: SHORT });
  await call(service, "enable", { id: SHORT.id });
  const { run } = await call(service, "start", { id: SHORT.id });
  const finished = await until(service, run.id, ended);
  await service.close();

  const brokenDefinition = path.join(root, "definitions", "broken.json");
  const brokenId = "00000000-0000-0000-0000-000000000001";
  const badDefinition = JSON.stringify({ ...SHORT, id: "broken", steps: [null] });
  const badRun = JSON.stringify({ ...finished, id: brokenId, state: "running", steps: [null] });
  const brokenState = path.join(root, "states", `${SHORT.id}.json`);
  const badState = JSON.stringify({ enabled: "yes", processed: [null] });
  writeFileSync(brokenDefinition, badDefinition);
  writeFileSync(runFile(brokenId), badRun);
  writeFileSync(brokenState, badState);
  const recovered = open();
  assert.deepEqual((await call(recovered, "list")).workflows.map((workflow: { id: string }) => workflow.id), [SHORT.id]);
  assert.deepEqual((await call(recovered, "runs")).runs.map((run: WorkflowRun) => run.id), [run.id]);
  assert.ok(warnings.some(message => message.includes("broken.json")));
  assert.ok(warnings.some(message => message.includes(`${brokenId}.json`)));
  assert.ok(warnings.some(message => message.includes(`Workflow state for ${SHORT.id}`)));
  assert.equal((await call(recovered, "show", { id: SHORT.id })).enabled, false);
  assert.equal(readFileSync(brokenDefinition, "utf8"), badDefinition);
  assert.equal(readFileSync(runFile(brokenId), "utf8"), badRun);
  assert.equal(readFileSync(brokenState, "utf8"), badState);
});

test("recovery completes a run with only successful steps and retry never replays those steps", async t => {
  const invoked: string[] = [];
  const { open, runFile } = openFixture(t, { invoke: async operation => { invoked.push(operation); return { result: {} }; } });
  const service = open();
  await call(service, "register", { definition: SHORT });
  const { run } = await call(service, "start", { id: SHORT.id });
  await until(service, run.id, ended);
  await service.close();
  const finished = JSON.parse(readFileSync(runFile(run.id), "utf8")) as WorkflowRun;

  const interruptedId = "00000000-0000-0000-0000-000000000002";
  writeFileSync(runFile(run.id), JSON.stringify({ ...finished, state: "running", endedAt: undefined }));
  writeFileSync(runFile(interruptedId), JSON.stringify({ ...finished, id: interruptedId, state: "interrupted" }));
  const recovered = open();
  const completed = (await call(recovered, "run-show", { run: run.id })).run;
  assert.equal(completed.state, "succeeded");
  assert.deepEqual(completed.steps, finished.steps);
  assert.equal(JSON.parse(readFileSync(runFile(run.id), "utf8")).state, "succeeded");
  assert.equal((await call(recovered, "retry", { run: interruptedId })).code, "run_not_retryable");
  assert.deepEqual(invoked, [SHORT.steps[0]!.operation]);
});

test("CLI workflows commands use the Host operation and exit nonzero on refusal", async t => {
  const { root, open } = await fixture(t);
  const service = open();
  const server = createServer((req, res) => {
    if (req.url === "/daemon/health") { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ protocolVersion: DAEMON_PROTOCOL, instanceId: "fixture" })); return; }
    void handleDocumentRequest(req, res, () => { res.statusCode = 404; res.end(); }, undefined, Infinity, undefined, undefined, { workflows: service });
  });
  await listenForFetch(server);
  t.after(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const output: string[] = [];
  const write = process.stdout.write;
  const cli = async (...args: string[]) => {
    process.stdout.write = ((chunk: string) => { output.push(chunk); return true; }) as typeof process.stdout.write;
    try { return { code: await workflowsCli([...args, "--host", origin, "--json"]), value: JSON.parse(output.at(-1)!) }; }
    finally { process.stdout.write = write; }
  };
  const file = path.join(root, "flow.json"), input = path.join(root, "input.json");
  writeFileSync(file, "﻿" + JSON.stringify({ id: "short", name: "Short", triggers: [intervalTrigger], steps: [
    FLOW.steps[0], { id: "review", kind: "approval", title: "Review {{steps.prepare.path}}" },
  ] }));
  writeFileSync(input, JSON.stringify({ name: "cli", file: "incoming\\sample.wav" }));
  assert.equal((await cli("register", file)).code, 0);
  const enabled = await cli("enable", "short");
  assert.equal(enabled.code, 0);
  assert.equal(enabled.value.receipt.operation, "workflows.enable");
  const enabledFlow = (await cli("show", "short")).value;
  assert.equal(enabledFlow.enabled, true);
  assert.ok(Number.isFinite(Date.parse(enabledFlow.nextRunAt)));
  assert.equal((await cli("list")).value.workflows[0].nextRunAt, enabledFlow.nextRunAt);
  assert.equal((await cli("disable", "short")).value.receipt.operation, "workflows.disable");
  const started = await cli("start", "short", "--input", input);
  assert.equal(started.code, 0);
  assert.equal(started.value.target, origin);
  await until(service, started.value.run.id, run => run.state === "waiting");
  const [listed] = (await cli("runs", "short")).value.runs;
  assert.equal(listed.triggerLabel, "sample.wav");
  assert.equal(listed.trigger, undefined);
  assert.equal(listed.stepNumber, 2);
  assert.equal(listed.title, "Review cli.md");
  assert.equal((await cli("approve", started.value.run.id)).value.outcome, "failure");
  const approved = await cli("approve", started.value.run.id, "review");
  assert.equal(approved.code, 0);
  assert.equal(approved.value.receipt.operation, "workflows.approve");
  const done = await until(service, started.value.run.id, ended);
  assert.deepEqual(done.steps[0]!.result, { path: "cli.md", count: 3 });
  const shown = await cli("run-show", started.value.run.id);
  assert.equal(shown.value.run.state, "succeeded");
  assert.equal((await cli("approve", started.value.run.id, "review")).code, 1);
  const second = await cli("start", "short", "--input", input);
  await until(service, second.value.run.id, run => run.state === "waiting");
  const rejected = await cli("reject", second.value.run.id, "review");
  assert.equal(rejected.code, 0);
  assert.equal(rejected.value.receipt.operation, "workflows.reject");
  assert.equal(rejected.value.run.state, "cancelled");
  const refused = await cli("show", "missing");
  assert.equal(refused.code, 1);
  assert.equal(refused.value.code, "workflow_not_found");
  assert.equal((await cli("start")).value.outcome, "failure");
});

test("choosing an output path starts at the real folder before a value and keeps values in the name", () => {
  for (const [output, directory, name] of [
    ["C:/Reports/{{trigger.name}}-요약.md", "C:/Reports/", "{{trigger.name}}-요약.md"],
    ["C:\\Reports\\{{trigger.name}}\\요약.md", "C:\\Reports\\", "요약.md"],
    ["/srv/회의-{{trigger.name}}/a/{{trigger.name}}.md", "/srv/", "{{trigger.name}}.md"],
    ["{{steps.draft.path}}/요약.md", "", "요약.md"],
    ["보고서/요약.md", "", "요약.md"],
    ["", "", ""],
  ]) assert.deepEqual(outputStart(output!), { directory, name }, output);
});

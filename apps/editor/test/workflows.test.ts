import { testDirectory } from "../../../test/helpers/test-directory.ts";
import { writeCodePluginManifest } from "../../../test/helpers/code-plugin.ts";
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createPluginService } from "../server/plugin-service.ts";
import { createWorkflowService, workflowPlugins, type WorkflowService } from "../server/workflows/service.ts";
import { handleDocumentRequest } from "../server/document-api.ts";
import { DAEMON_PROTOCOL } from "../shared/daemon-version.ts";
import type { WorkflowRun } from "../shared/workflows.ts";
import { workflowsCli } from "../../../packages/cli/src/workflows.ts";

const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", required, properties });
const text = { type: "string" };
const JOB_STATES = ["queued", "running", "succeeded", "failed", "cancelled", "not_found"];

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
    return { id, state: "succeeded", message: "Done.", result: { path: job.path.replace(".md", ".txt"), words: 3 } };
  },
  "job-cancel": ({ id }) => { const job = jobs.get(id); if (job) job.cancelled = true; log.push("cancel:" + id); return {}; },
  release: () => { holding = false; return {}; },
  log: () => ({ log }),
  private: () => ({}),
  scoped: () => ({}),
}, status: () => ({ available: true, message: "Ready" }), dispose() {} }; }`;

async function fixture(t: TestContext) {
  const root = testDirectory(t, "litzio-workflows-");
  const directory = path.join(root, "artifact");
  mkdirSync(directory);
  writeCodePluginManifest(directory, { id: "fixture.flow", name: "Flow", entry: "host.js", screen: "screen.jsx", operations: [
    { id: "prepare", title: "Prepare", effect: "write", workflow: true, inputSchema: object({ name: text }, ["name"]), outputSchema: object({ path: text, count: { type: "number" } }) },
    { id: "transcribe", title: "Transcribe", effect: "write", workflow: true, inputSchema: object({ path: text }, ["path"]), outputSchema: object({ id: text }, ["id"]),
      status: { operation: "job-status", input: { id: "id" } }, cancel: { operation: "job-cancel", input: { id: "id" } } },
    { id: "job-status", inputSchema: object({ id: text }, ["id"]), outputSchema: object({ id: text, state: { enum: JOB_STATES }, message: text,
      result: object({ path: text, words: { type: "number" } }) }, ["id", "state", "message"]) },
    { id: "job-cancel", effect: "write", inputSchema: object({ id: text }, ["id"]), outputSchema: { type: "object" } },
    { id: "release", effect: "write", outputSchema: { type: "object" } },
    { id: "log", outputSchema: object({ log: { type: "array" } }) },
    { id: "private", title: "Private", effect: "write", outputSchema: { type: "object" } },
    { id: "scoped", title: "Scoped", effect: "write", scope: "folder", workflow: true, outputSchema: { type: "object" } },
  ] });
  writeFileSync(path.join(directory, "package.json"), JSON.stringify({ type: "module", version: "0.1.0" }));
  writeFileSync(path.join(directory, "host.js"), HOST);
  const plugins = createPluginService(undefined, path.join(root, "plugins.json"), path.join(root, "assistant"), undefined, path.join(root, "storage"), path.join(root, "data"));
  const host = plugins.host!;
  await host.invoke("register", { directory });
  await host.invoke("trust", { id: "fixture.flow", registrationId: (await host.list())[0]!.registrationId });
  await host.invoke("enable", { id: "fixture.flow" });
  const services: WorkflowService[] = [];
  const open = (directory = path.join(root, "workflows")) => {
    const service = createWorkflowService(directory, workflowPlugins(plugins), { pollMs: 20, warn: () => {} });
    services.push(service);
    return service;
  };
  t.after(async () => { await Promise.all(services.map(service => service.close())); await plugins.close(); });
  const log = async () => ((await host.invokeOperation("fixture.flow.log", {})) as { result: { log: string[] } }).result.log;
  return { root, host, open, log };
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
const ended = (run: WorkflowRun) => !["queued", "running"].includes(run.state);

const FLOW = { id: "meeting", name: "회의 정리", steps: [
  { id: "prepare", kind: "plugin", operation: "fixture.flow.prepare", input: { name: "{{trigger.name}}" } },
  { id: "transcribe", kind: "plugin", operation: "fixture.flow.transcribe", input: { path: "{{steps.prepare.path}}" } },
  { id: "label", kind: "plugin", operation: "fixture.flow.prepare", input: { name: "{{steps.transcribe.path}} ({{steps.prepare.count}})" } },
] };

test("a run passes values through short and long steps, stops at a failed step and retries from it", async t => {
  const { open, log } = await fixture(t);
  const service = open();
  const registered = await call(service, "register", { definition: FLOW });
  assert.equal(registered.status, 200, JSON.stringify(registered));
  assert.deepEqual(registered.workflow, { id: "meeting", name: "회의 정리", steps: ["prepare", "transcribe", "label"] });
  assert.equal(registered.receipt.operation, "workflows.register");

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
  const { open } = await fixture(t);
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

  const later = await call(service, "register", { definition: { id: "later", name: "Later", triggers: [], steps: [{ id: "ok", kind: "approval" }] } });
  assert.deepEqual(later.issues, [
    { path: "triggers", message: "\"triggers\" is not supported yet. Workflows start manually and have plugin steps only." },
    { path: "steps[0].kind", message: "Step kind \"approval\" is not supported yet. Use \"plugin\"." },
  ]);
  assert.deepEqual((await call(service, "list")).workflows, []);
});

test("one run of a workflow executes at a time; cancel calls the cancel pair or drops a waiting run", async t => {
  const { open, log } = await fixture(t);
  const service = open();
  await call(service, "register", { definition: { id: "transcribe", name: "Transcribe", steps: [{ ...FLOW.steps[1]!, input: { path: "{{trigger.path}}" } }] } });
  const [slow, next, dropped] = await Promise.all(["slow.md", "next.md", "dropped.md"].map(async path => (await call(service, "start", { id: "transcribe", input: { path } })).run as WorkflowRun));
  await until(service, slow!.id, run => run.steps[0]!.job !== undefined);
  assert.equal((await call(service, "run-show", { run: next!.id })).run.state, "queued");
  const cancelledWaiting = await call(service, "cancel", { run: dropped!.id });
  assert.equal(cancelledWaiting.run.state, "cancelled");

  const cancelled = await call(service, "cancel", { run: slow!.id });
  assert.equal(cancelled.run.state, "cancelled");
  assert.equal(cancelled.run.steps[0].state, "cancelled");
  assert.equal(cancelled.run.steps[0].cancelReceipt.operation, "fixture.flow.job-cancel");
  assert.equal((await until(service, next!.id, ended)).state, "succeeded");
  assert.deepEqual((await log()).filter(entry => !entry.startsWith("prepare")), ["transcribe:slow.md", "cancel:1", "transcribe:next.md"]);
  assert.equal((await call(service, "cancel", { run: slow!.id })).code, "run_ended");
});

test("a Host restart leaves the running step interrupted; retry continues from it with the stored definition", async t => {
  const { root, host, open, log } = await fixture(t);
  const first = open();
  await call(first, "register", { definition: FLOW });
  const { run } = await call(first, "start", { id: "meeting", input: { name: "hold" } });
  await until(first, run.id, current => current.steps[1]!.job !== undefined);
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

test("CLI workflows commands use the Host operation and exit nonzero on refusal", async t => {
  const { root, open } = await fixture(t);
  const service = open();
  const server = createServer((req, res) => {
    if (req.url === "/daemon/health") { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ protocolVersion: DAEMON_PROTOCOL, instanceId: "fixture" })); return; }
    void handleDocumentRequest(req, res, () => { res.statusCode = 404; res.end(); }, undefined, Infinity, undefined, undefined, { workflows: service });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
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
  writeFileSync(file, "﻿" + JSON.stringify({ id: "short", name: "Short", steps: [FLOW.steps[0]] }));
  writeFileSync(input, JSON.stringify({ name: "cli" }));
  assert.equal((await cli("register", file)).code, 0);
  const started = await cli("start", "short", "--input", input);
  assert.equal(started.code, 0);
  assert.equal(started.value.target, origin);
  const done = await until(service, started.value.run.id, ended);
  assert.deepEqual(done.steps[0]!.result, { path: "cli.md", count: 3 });
  const shown = await cli("run-show", started.value.run.id);
  assert.equal(shown.value.run.state, "succeeded");
  const refused = await cli("show", "missing");
  assert.equal(refused.code, 1);
  assert.equal(refused.value.code, "workflow_not_found");
  assert.equal((await cli("start")).value.outcome, "failure");
});

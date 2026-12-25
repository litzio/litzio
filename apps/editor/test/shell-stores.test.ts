import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readRecentDocuments, recordRecentDocument, relocateRecentDocument, removeRecentDocument, subscribeRecentDocuments } from "../src/recent-documents.ts";
import { bindDesktopConnection, disconnectDesktop } from "../src/desktop-connection.ts";
import { createHostClient, createHostConnection, hostConnection, setHostConnection } from "../src/host-client.ts";
import { createDesktopRuntime, monitorDetachedScreenHost, updateButton } from "../src/shell/desktop-runtime.ts";
import { createDesktopUser } from "../src/shell/desktop-user.ts";
import { mediaQueryStore } from "../src/shell/media-query.ts";
import { createOutsideFolderRevisionMonitor } from "../src/shell/outside-folder-revisions.ts";
import type { DesktopBridge, DesktopInfo, HostConnection, RestartCheck, SignedInUser, UpdateState } from "../shared/desktop-bridge.ts";
import type { UiMessage } from "../src/ui-message.ts";

const settled = () => new Promise<void>(resolve => setImmediate(resolve));

test("recent documents merge under the lock, retain only ten paths and tolerate storage failures", async t => {
  let raw = "{";
  const events = new EventTarget();
  let locked = false;
  const locks = { async request(key: string, write: () => void) {
    assert.equal(key, "litzio.recentDocuments.v1");
    await settled();
    locked = true;
    try { write(); } finally { locked = false; }
  } };
  const storage = {
    getItem: () => raw,
    setItem(_key: string, value: string) { assert.ok(locked); raw = value; },
  };
  for (const [name, value] of Object.entries({ window: events, navigator: { locks }, localStorage: storage })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  assert.deepEqual(readRecentDocuments(), []);
  let notifications = 0;
  const unsubscribe = subscribeRecentDocuments(() => notifications++);
  const opening = recordRecentDocument("a.md", "open");
  // Another window writes before this window gets the lock.
  raw = JSON.stringify([null, { path: "b.txt", savedAt: 1, content: "ignored" }]);
  events.dispatchEvent(Object.assign(new Event("storage"), { key: "litzio.recentDocuments.v1" }));
  await opening;
  unsubscribe();
  assert.equal(notifications, 2);
  assert.deepEqual(JSON.parse(raw), [
    { path: "a.md", openedAt: readRecentDocuments()[0]!.openedAt, savedAt: null },
    { path: "b.txt", openedAt: null, savedAt: 1 },
  ]);
  const section = JSON.stringify([2, "Child"]);
  raw = JSON.stringify([{ path: "a.md", savedAt: 1, section }, { path: "b.txt", savedAt: 1 }]);
  assert.deepEqual(readRecentDocuments()[0], { path: "a.md", savedAt: 1, openedAt: null, section });
  await recordRecentDocument("a.md", "save", { section, sectionNumber: "3.2" });
  await recordRecentDocument("a.md", "open");
  await recordRecentDocument("a.md", "save");
  await recordRecentDocument("b.txt", "save");
  await relocateRecentDocument("a.md", "c.md");
  assert.deepEqual(readRecentDocuments().map(item => item.path), ["b.txt", "c.md"]);
  assert.equal(readRecentDocuments()[1]!.section, section);
  assert.equal(readRecentDocuments()[1]!.sectionNumber, "3.2");
  await recordRecentDocument("c.md", "save", { section });
  assert.equal(readRecentDocuments()[0]!.sectionNumber, undefined);
  const valid = raw;
  raw = JSON.stringify([{ ...readRecentDocuments()[0], section: "{" }]);
  assert.equal(readRecentDocuments()[0]!.path, "c.md");
  assert.equal(readRecentDocuments()[0]!.section, undefined);
  raw = JSON.stringify([{ ...JSON.parse(valid)[0], sectionNumber: "broken" }]);
  assert.equal(readRecentDocuments()[0]!.sectionNumber, undefined);
  assert.equal(readRecentDocuments()[0]!.section, section);
  raw = valid;
  await recordRecentDocument("c.md", "save", null);
  assert.equal(readRecentDocuments()[0]!.section, undefined);
  await removeRecentDocument("b.txt");
  await relocateRecentDocument("b.txt", "d.txt");
  assert.deepEqual(readRecentDocuments().map(item => item.path), ["c.md"]);
  for (let i = 0; i < 11; i++) await recordRecentDocument(i + ".md", "create");
  assert.deepEqual(readRecentDocuments().map(item => item.path), Array.from({ length: 10 }, (_, i) => (10 - i) + ".md"));
  assert.equal(notifications, 2);
  Object.defineProperty(globalThis, "localStorage", { get() { throw new Error("disabled"); } });
  await recordRecentDocument("blocked.md", "save");
  assert.deepEqual(readRecentDocuments(), []);
});

test("a media query follows changes while subscribed and reads false without matchMedia", t => {
  const missing = mediaQueryStore("(max-width: 64rem)");
  assert.equal(missing.get(), false);
  missing.subscribe(() => assert.fail("nothing can change"))();

  const list = Object.assign(new EventTarget(), { matches: true });
  const queries: string[] = [];
  const holder = globalThis as { matchMedia?: unknown };
  holder.matchMedia = (query: string) => { queries.push(query); return list; };
  t.after(() => { delete holder.matchMedia; });
  const store = mediaQueryStore("(max-width: 64rem)");
  const seen: boolean[] = [];
  const stop = store.subscribe(() => seen.push(store.get()));
  assert.equal(store.get(), true);
  list.matches = false; list.dispatchEvent(new Event("change"));
  stop();
  list.matches = true; list.dispatchEvent(new Event("change"));
  assert.deepEqual(seen, [false], "the listener is removed on unsubscribe");
  assert.deepEqual(queries, ["(max-width: 64rem)"]);
});

/** Records the versions the connection monitor probes, without network requests. */
function monitoredConnection(t: TestContext): string[] {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const previous = hostConnection;
  const probes: string[] = [];
  const connection = createHostConnection(createHostClient("http://local.example"));
  connection.connect = async (version, background) => { if (background) probes.push(String(version)); };
  setHostConnection(connection);
  t.after(() => setHostConnection(previous));
  return probes;
}

function runtimeFixture(read?: () => Promise<DesktopInfo>) {
  const calls = { info: 0, problems: [] as UiMessage[], connections: [] as (HostConnection | undefined)[] };
  const updates = new Set<(state: UpdateState) => void>();
  const checks = new Set<() => RestartCheck>();
  const answer: { check: RestartCheck } = { check: { ok: true } };
  const register = <T>(set: Set<T>, value: T) => { set.add(value); return () => { set.delete(value); }; };
  const info: DesktopInfo = { version: "1.0.0", channel: "beta", updatesSupported: true, update: { phase: "idle" } };
  const runtime = createDesktopRuntime({
    info: () => { calls.info++; return read ? read() : Promise.resolve(info); },
    onUpdateState: (listener: (state: UpdateState) => void) => register(updates, listener),
    onRestartCheck: (check: () => RestartCheck) => register(checks, check),
  } as unknown as DesktopBridge, {
    problem: message => calls.problems.push(message),
    restartCheck: () => answer.check,
    connection: version => calls.connections.push(version),
  });
  return { runtime, calls, updates, checks, answer, info, push: (state: UpdateState) => updates.forEach(listener => listener(state)) };
}

test("the Desktop runtime reads its information once for all subscribers and stops with the last one", async t => {
  const probes = monitoredConnection(t);
  const { runtime, calls, updates, checks, answer, info, push } = runtimeFixture();
  assert.equal(calls.info, 0, "creating the runtime starts nothing");
  let notified = 0;
  const stopFirst = runtime.subscribe(() => { notified++; });
  const stopSecond = runtime.subscribe(() => {});
  push({ phase: "checking" });
  assert.equal(runtime.get(), null, "an update state alone is not Desktop information");
  await settled();
  assert.equal(calls.info, 1);
  assert.equal(runtime.get(), info);
  assert.deepEqual(probes, ["1.0.0"], "the same read starts the connection monitor");
  push({ phase: "checking" });
  assert.deepEqual(runtime.get(), { ...info, update: { phase: "checking" } });
  assert.equal(notified, 2);
  answer.check = { ok: false, reason: "unsaved" };
  assert.deepEqual([...checks].map(check => check()), [{ ok: false, reason: "unsaved" }], "the check answers from the current state");

  const first = { url: "http://local.example", instanceId: "a", productVersion: "1", desktopVersion: "1" };
  bindDesktopConnection(first);
  disconnectDesktop("lost");
  disconnectDesktop(undefined, true);
  assert.deepEqual(calls.connections, [first, undefined], "a temporary loss is not passed on, an ended connection is");

  stopFirst();
  t.mock.timers.tick(5000); await settled();
  assert.equal(probes.length, 2, "one remaining subscriber keeps the runtime running");
  stopSecond();
  t.mock.timers.tick(10000); await settled();
  bindDesktopConnection({ ...first, instanceId: "b" });
  assert.equal(probes.length, 2);
  assert.equal(calls.connections.length, 2);
  assert.equal(updates.size + checks.size, 0);
});

test("a Desktop read that settles after the runtime stopped has no effect, and a failure is reported once", async t => {
  const probes = monitoredConnection(t);
  const late = runtimeFixture();
  late.runtime.subscribe(() => {})();
  await settled();
  assert.equal(late.runtime.get(), null);
  assert.deepEqual(probes, []);

  const failed = runtimeFixture(() => Promise.reject(new Error("no bridge")));
  t.after(failed.runtime.subscribe(() => {}));
  await settled();
  assert.deepEqual(failed.calls.problems, [{ key: "Desktop settings unavailable: {{reason}}", values: { reason: "no bridge" } }]);
});

test("the Update button names a downloaded version, and a failed one through its next check and download", () => {
  const version = "1.1.0", update = { version, prerelease: true }, progress = { percent: 5, transferred: 1, total: 20 };
  const shown = (state: UpdateState) => updateButton({ version: "1.0.0", channel: "beta", updatesSupported: true, update: state });
  assert.equal(updateButton(null), undefined);
  for (const state of [{ phase: "idle" }, { phase: "checking" }, { phase: "up-to-date" }, { phase: "error", message: "offline", during: "check" },
    { phase: "downloading", ...update, ...progress }] satisfies UpdateState[]) assert.equal(shown(state), undefined, JSON.stringify(state));
  assert.deepEqual(shown({ phase: "downloaded", ...update }), { version, failed: false, installing: false });
  assert.deepEqual(shown({ phase: "installing", ...update }), { version, failed: false, installing: true });
  for (const state of [{ phase: "error", message: "offline", during: "download", update }, { phase: "checking", update },
    { phase: "error", message: "offline", during: "check", update }, { phase: "downloading", ...update, ...progress, retry: true }] satisfies UpdateState[]) {
    assert.deepEqual(shown(state), { version, failed: true, installing: false }, JSON.stringify(state));
  }
});

test("the signed-in user shows loading only for a slow lookup, asks again without an answer and keeps a found user", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const answers: PromiseWithResolvers<SignedInUser | null>[] = [];
  const store = createDesktopUser({ signedInUser: () => { const answer = Promise.withResolvers<SignedInUser | null>(); answers.push(answer); return answer.promise; } } as unknown as DesktopBridge);
  const seen: unknown[] = [];
  store.subscribe(() => seen.push(store.get()));

  store.read(); store.read();
  assert.equal(answers.length, 1, "a lookup in progress is shared");
  answers[0]!.resolve(null);
  await settled(); t.mock.timers.tick(1000);
  assert.deepEqual(seen, [], "an immediate answer without a user changes nothing");

  store.read();
  t.mock.timers.tick(200);
  answers[1]!.reject(new Error("no bridge"));
  await settled();
  assert.deepEqual(seen, [{ user: null, loading: true }, { user: null, loading: false }]);

  const user = { account: "EXAMPLE\\gildong", name: "홍길동" };
  store.read();
  answers[2]!.resolve(user);
  await settled();
  store.read();
  assert.deepEqual(store.get(), { user, loading: false });
  assert.equal(answers.length, 3);
});

test("a detached screen monitors only a connected Host and moves to a new connection", async t => {
  const probes = monitoredConnection(t);
  const version = (desktopVersion: string) => ({ url: "http://local.example", instanceId: desktopVersion, productVersion: "1", desktopVersion });
  bindDesktopConnection(version("1"));
  const stop = monitorDetachedScreenHost();
  disconnectDesktop("lost");
  await settled(); t.mock.timers.tick(5000); await settled();
  assert.deepEqual(probes, ["1"], "a lost connection stops the checks");
  bindDesktopConnection(version("2"));
  await settled(); t.mock.timers.tick(5000); await settled();
  assert.deepEqual(probes, ["1", "2", "2"]);
  stop();
  t.mock.timers.tick(10000); await settled();
  bindDesktopConnection(version("3"));
  assert.equal(probes.length, 3);
});

/** One document outside and one inside an opened folder, with manual time and replies. */
function outsideFolderFixture() {
  const state = { visible: true, now: 0, acknowledged: "r1", documents: ["/outside/a.md", "/opened/b.md"] };
  const accepted: { path: string; revision: string | null; expected: string }[] = [];
  const requests: { paths: string[]; signal: AbortSignal; reply(response: Response): void; fail(): void }[] = [];
  const monitor = createOutsideFolderRevisionMonitor({
    checks: () => state.documents.map(path => {
      const expected = state.acknowledged;
      return { path, accept: revision => { accepted.push({ path, revision, expected }); } };
    }),
    inOpenedFolder: path => path.startsWith("/opened/"),
    visible: () => state.visible,
    request: (path, { signal }) => new Promise((resolve, reject) => {
      const url = new URL(path, "http://local.example");
      assert.equal(url.pathname, "/api/folder-version");
      requests.push({ paths: JSON.parse(url.searchParams.get("paths")!), signal, reply: resolve, fail: () => reject(new Error("offline")) });
    }),
    now: () => state.now,
  });
  return { state, accepted, requests, monitor };
}

const revisionsReply = (revision: string | null) => Response.json({ revisions: [{ path: "/outside/a.md", revision }] });

test("the outside-folder check runs only in a visible window and only for documents outside opened folders", () => {
  const { state, requests, monitor } = outsideFolderFixture();
  state.visible = false;
  void monitor.resume();
  state.visible = true;
  state.documents = [];
  void monitor.resume();
  state.documents = ["/opened/b.md"];
  void monitor.resume();
  assert.equal(requests.length, 0);
  state.documents = ["/outside/a.md", "/opened/b.md"];
  void monitor.resume();
  assert.deepEqual(requests.map(request => request.paths), [["/outside/a.md"]], "a skipped check does not start the 2-second wait");
});

test("the outside-folder check does not repeat within 2 seconds or while a request is pending", async () => {
  const { state, requests, monitor } = outsideFolderFixture();
  const first = monitor.resume();
  state.now = 5000;
  void monitor.resume();
  assert.equal(requests.length, 1, "a pending request blocks another one however long it takes");
  requests[0].reply(revisionsReply("r1"));
  await first;
  const second = monitor.resume();
  assert.equal(requests.length, 2);
  requests[1].reply(revisionsReply("r1"));
  await second;
  state.now = 6999;
  void monitor.resume();
  assert.equal(requests.length, 2);
  state.now = 7000;
  void monitor.resume();
  assert.equal(requests.length, 3);
});

test("the outside-folder check retries after a failed request or a refused response", async () => {
  const { state, accepted, requests, monitor } = outsideFolderFixture();
  const failed = monitor.resume();
  requests[0].fail();
  await failed;
  state.now = 2000;
  const refused = monitor.resume();
  requests[1].reply(Response.json({}, { status: 500 }));
  await refused;
  assert.deepEqual(accepted, []);
  state.now = 4000;
  const retried = monitor.resume();
  requests[2].reply(revisionsReply(null));
  await retried;
  assert.deepEqual(accepted, [{ path: "/outside/a.md", revision: null, expected: "r1" }]);
});

test("an outside-folder reply keeps the revision acknowledged at the start and is ignored after dispose", async () => {
  const { state, accepted, requests, monitor } = outsideFolderFixture();
  const saved = monitor.resume();
  state.acknowledged = "r2";
  requests[0].reply(revisionsReply("r3"));
  await saved;
  assert.deepEqual(accepted, [{ path: "/outside/a.md", revision: "r3", expected: "r1" }]);
  state.now = 2000;
  const late = monitor.resume();
  monitor.dispose();
  assert.equal(requests[1].signal.aborted, true);
  requests[1].reply(revisionsReply("r4"));
  await late;
  assert.equal(accepted.length, 1);
});

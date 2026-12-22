import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HostStatus } from "../src/components/HostStatus.tsx";
import { i18n } from "../src/i18n.ts";
import { listenForFetch } from "../../../test/helpers/fetch-server.ts";
import { createHostClient, createHostConnection, monitorDesktopHost, hostConnection, setHostConnection } from "../src/host-client.ts";
import { createDocumentRequests } from "../src/document-session.ts";
import { createAssetHost, chooseHostImage } from "../src/image-assets.ts";
import { createAssistantRequest } from "../src/assistant-api.ts";
import { resolveFigureSource } from "../src/node-views/figure-view.tsx";
import { saveScreenDocument } from "../src/views/screen-document.ts";
import { observeScreens } from "../src/views/view-screens.ts";
import { notifyFolderCreated, onFolderCreated } from "../src/shell/folder-requests.ts";

test("screen polls retain equal observations only within one client and deliver notification changes", () => {
  const client = createHostClient("http://local");
  const value = {
    screens: [{ plugin: "fixture", id: "main", title: "Fixture", icon: "File", primary: true, entry: "main.jsx", codeRevision: "1" }],
    notifications: [{ plugin: "fixture", name: "Fixture", occurrence: "1", id: "notice", message: "Hello", severity: "info" as const }],
    updates: [{ id: "fixture", name: "Fixture", version: "2", contentId: "a" }],
  };
  const first = observeScreens({}, client, value, true);
  const next = observeScreens(first, client, structuredClone(value), false);
  assert.equal(first.notifications.initial, true);
  assert.equal(next.notifications.initial, false);
  assert.equal(next.catalog, first.catalog);
  const repeat = observeScreens(next, client, structuredClone(value), false);
  assert.equal(repeat.catalog, next.catalog);
  assert.equal(repeat.notifications, next.notifications);

  const changed = structuredClone(value);
  changed.screens[0]!.codeRevision = "2";
  changed.notifications[0]!.occurrence = "2";
  const updated = observeScreens(repeat, client, changed, false);
  assert.deepEqual(updated.catalog.screens, changed.screens);
  assert.deepEqual(updated.notifications.items, changed.notifications);
  const upgrade = observeScreens(updated, client, { ...changed, updates: [] }, false);
  assert.deepEqual(upgrade.notifications.updates, []);
  assert.equal(upgrade.catalog, updated.catalog);
  const replacement = observeScreens(updated, createHostClient("http://local"), changed, false);
  assert.notEqual(replacement.catalog, updated.catalog);
  assert.notEqual(replacement.notifications, updated.notifications);
});

test("screen saves use the explicit Host folder or default to the first favorite without replaying failures", async () => {
  const requests: unknown[] = [];
  const client = { assertCurrent() {}, async request(url: string, init: RequestInit) {
    requests.push({ url, body: JSON.parse(String(init.body)) });
    return Response.json({ error: "file already exists" }, { status: 400 });
  } } as any;
  const input = { name: "results.md", authoring: { inputs: [] } };
  const successful = {...client, async request(url: string, init: RequestInit) { return Response.json({path:JSON.parse(String(init.body)).path,revision:"created"}); }};
  const created = await saveScreenDocument(successful, ["D:/remote"], {...input,folder:"C:/other"});
  assert.equal(created.path,"C:/other/results.md");
  await assert.rejects(saveScreenDocument(client, [], input), /Choose a folder/);
  await assert.rejects(saveScreenDocument(client, ["D:/remote"], { ...input, name: "../results.md" }), /filename/);
  for (const folder of ["D:/remote/../other", "relative", ""]) {
    await assert.rejects(saveScreenDocument(client, ["D:/remote"], { ...input, folder }), /Choose a folder/);
  }
  assert.equal(requests.length, 0);
  await assert.rejects(saveScreenDocument(client, ["D:/remote", "D:/second"], input), /already exists/);
  assert.deepEqual(requests, [{ url: "/api/document", body: { path: "D:/remote/results.md", authoring: input.authoring } }]);
});

// Real independent HTTP fixtures exercise the client boundary, not document semantics.
test("Host-bound operations retain origin, isolate outage, and never replay writes", async t => {
  async function fixture(name: string) {
    const requests: { url: string; method: string; body: string }[] = [];
    const server = createServer(async (req, res) => {
      let body = ""; for await (const chunk of req) body += chunk;
      requests.push({ url: req.url!, method: req.method!, body });
      let value: unknown = { host: name };
      if (req.url?.startsWith("/api/document") && req.method === "GET") value = { kind: "text", path: "/same.md", source: name, revision: name };
      else if (req.url === "/api/document") value = { revision: `${name}-saved` };
      else if (req.url?.startsWith("/api/asset")) value = { path: "assets/image.png", rollbackToken: name };
      else if (req.url === "/api/host-capabilities") value = { fileDeletion: name === "a" ? "trash" : "permanent", identity: { runAs: `${name}-user` } };
      res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(value));
    });
    await listenForFetch(server);
    t.after(() => { server.closeAllConnections(); server.close(); });
    const address = server.address(); assert.ok(address && typeof address !== "string");
    return { server, requests, origin: `http://127.0.0.1:${address.port}` };
  }
  const a = await fixture("a"), b = await fixture("b");
  const connection = createHostConnection(createHostClient(a.origin));
  await connection.connect();
  assert.equal(connection.get().capabilities?.fileDeletion, "trash");
  assert.deepEqual(connection.get().identity, { runAs: "a-user" });
  for (const [id, fixture] of [["a", a], ["b", b]] as const) {
    const client = createHostClient(fixture.origin);
    const docs = createDocumentRequests(client), assets = createAssetHost(client);
    const file = await docs.requestDocument("GET", "/same.md");
    assert.ok(!("start" in file)); assert.equal(file.source, id);
    assert.deepEqual(await docs.requestSave({ kind: "text", path: "/same.md", revision: id, source: id }), { revision: `${id}-saved` });
    const created = await assets.create(new File(["image"], "image.png", { type: "image/png" }), "/same.md", "paste");
    await chooseHostImage("/same.md", "/image.png", client);
    // Another active target cannot redirect the receipt's rollback.
    await assets.rollback(created, "/same.md");
    assert.equal(JSON.parse(fixture.requests.find(req => req.method === "DELETE")!.body).rollbackToken, id);
    assert.equal(await (await fetch(resolveFigureSource("assets/image.png", "/same.md", client))).json().then(body => body.host), id);
    assert.equal((await createAssistantRequest(client)<{ host: string }>("/api/assistant/conversations", { action: "create" })).host, id);
    assert.ok(fixture.requests.some(req => req.url === "/api/document" && req.method === "POST"));
  }
  const desktop = await import(new URL("../src/host-client.ts?receipt-reconnect", import.meta.url).href);
  desktop.setDesktopHost(a.origin);
  const originalAssets = createAssetHost(desktop.getHostClient());
  const receipt = await originalAssets.create(new File(["image"], "image.png", { type: "image/png" }), "/same.md", "paste");
  const deletesBefore = b.requests.filter(req => req.method === "DELETE").length;
  desktop.setDesktopHost(b.origin);
  await assert.rejects(originalAssets.rollback(receipt, "/same.md"), /connection changed/);
  assert.equal(b.requests.filter(req => req.method === "DELETE").length, deletesBefore);
  a.server.closeAllConnections(); await new Promise<void>(resolve => a.server.close(() => resolve()));
  await assert.rejects(createDocumentRequests(connection.get().client).requestSave({ kind: "text", path: "/same.md", revision: "a", source: "unsure" }), /may already have been saved/);
  await connection.connect();
  assert.equal(connection.get().state, "disconnected");
  assert.equal(connection.get().identity, undefined);
  assert.equal(a.requests.filter(req => req.method === "POST" && req.url === "/api/document").length, 1, "observation never replays a failed write");
});

test("late capability responses cannot replace newer observations", async t => {
  const pending: ((response: Response) => void)[] = [];
  t.mock.method(globalThis, "fetch", () => new Promise<Response>(resolve => pending.push(resolve)));
  const connection = createHostConnection(createHostClient("http://local"));
  const old = connection.connect(); await Promise.resolve();
  const latest = connection.connect(); await Promise.resolve();
  pending[1](Response.json({ fileDeletion: "trash" })); await latest;
  pending[0](Response.json({ fileDeletion: "permanent" })); await old;
  assert.equal(connection.get().capabilities?.fileDeletion, "trash");
});

test("Desktop bootstrap and reconnect keep in-flight targets while new work uses the verified address", async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { litzioDesktop: {} } });
  t.after(() => { if (previous) Object.defineProperty(globalThis, "window", previous); else Reflect.deleteProperty(globalThis, "window"); });
  const requests: string[] = [];
  const screenInstances: (string | null)[] = [];
  let finish: ((value: Response) => void) | undefined;
  t.mock.method(globalThis, "fetch", (url: string, init?: RequestInit) => {
    requests.push(url);
    if (url.endsWith("/screen")) screenInstances.push(new Headers(init?.headers).get("x-litzio-host-instance"));
    if (url.endsWith("/save")) return new Promise<Response>(resolve => { finish = resolve; });
    return Promise.resolve(Response.json({ fileDeletion: "trash", path: "assets/a.png", rollbackToken: "first-receipt", revision: "saved" }));
  });
  const module = await import(new URL("../src/host-client.ts?desktop-reconnect", import.meta.url).href);
  const client = module.getHostClient();
  const observation = module.hostConnection.connect();
  const bootstrap = client.request("/initial"); await Promise.resolve();
  assert.equal(requests.length, 0);
  module.setDesktopHost("http://first"); await Promise.all([bootstrap, observation]);
  const saving = client.request("/save"); await Promise.resolve(); await Promise.resolve();
  const assets = createAssetHost(client);
  const receipt = await assets.create(new File(["image"], "a.png", { type: "image/png" }), "/same.md", "paste");
  const docs = createDocumentRequests(client), assistant = createAssistantRequest(client);
  module.setDesktopHost("http://second");
  const workRequests = () => requests.filter(url => !url.endsWith("/api/host-capabilities"));
  const afterReconnect = workRequests().length;
  await assert.rejects(assets.rollback(receipt, "/same.md"), /connection changed/);
  await assert.rejects(docs.requestSave({ kind: "text", path: "/same.md", revision: "first", source: "edits" }), /connection changed/);
  await assert.rejects(assistant("/api/assistant/conversations", { action: "send", id: "first" }), /connection changed/);
  assert.equal(workRequests().length, afterReconnect, "stale follow-ups never reach either connection");
  module.setDesktopHost("http://first");
  await assets.rollback(receipt, "/same.md");
  module.setDesktopHost("http://second");
  await assert.rejects(client.request("/next"), /connection changed/);
  await module.getHostClient().request("/next");
  finish!(Response.json({ revision: "first" })); await saving;
  assert.ok(requests.includes("http://first/initial"));
  assert.equal(requests.filter(url => url.endsWith("/save")).join(), "http://first/save");
  assert.ok(requests.includes("http://second/next"));
  assert.equal(client.url("/image"), "http://first/image");

  module.setDesktopHost("http://second", "first-instance", true);
  const screen = module.hostConnection.getScreenClient()!;
  await screen.request("/screen");
  module.hostConnection.endScreenConnection();
  await assert.rejects(screen.request("/screen"), /connection changed/);
  module.setDesktopHost("http://second", "first-instance", true);
  assert.equal(module.hostConnection.getScreenClient(), screen);
  module.setDesktopHost("http://second", "replacement-instance", true);
  await assert.rejects(screen.request("/screen"), /connection changed/);
  await module.hostConnection.getScreenClient()!.request("/screen");
  module.setDesktopHost("http://second", "older-instance");
  await module.hostConnection.getScreenClient()!.request("/screen");
  assert.deepEqual(screenInstances, ["first-instance", "replacement-instance", null]);
});

test("local connection rechecks health, rejects protocol, warns product and recovers without writes", async t => {
  let protocol = "4", product = "different", offline = false;
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    calls.push(String(url));
    assert.equal(init?.method ?? "GET", "GET");
    if (offline) throw new Error("offline");
    if (String(url).endsWith("/daemon/health")) {
      assert.equal((init?.headers as Record<string, string>)["X-Litzio-Protocol"], "4");
      return Response.json({ protocolVersion: protocol, productVersion: product });
    }
    return Response.json({ fileDeletion: "trash" });
  });
  const connection = createHostConnection(createHostClient("https://local.example"));
  let observed = connection.snapshot();
  const stop = connection.subscribe(() => { observed = connection.snapshot(); });
  t.after(stop);
  await connection.connect("client");
  assert.match(connection.get().warning!, /different/);
  offline = true; await connection.connect("client");
  assert.equal(connection.get().state, "disconnected");
  assert.equal(connection.get().failure, "unreachable");
  offline = false; protocol = "other";
  await connection.connect();
  assert.match(connection.get().reason!, /protocol mismatch/);
  assert.equal(connection.get().failure, "protocol-mismatch");
  protocol = "4"; product = "client";
  await connection.connect("client");
  assert.equal(connection.get().state, "connected");
  assert.equal(connection.get().warning, undefined);
  assert.ok(observed > 0, "observation changes publish to shell subscribers");
  assert.ok(calls.every(url => !url.includes("stop") && !url.includes("document")));
});

test("local monitor automatically connects and reconnects using only reads, and stops its timer", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let offline = true, probes = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (String(url).endsWith("/daemon/health")) {
      probes++;
      if (offline) throw new Error("offline");
      return Response.json({ protocolVersion: "4", productVersion: "client" });
    }
    return Response.json({ fileDeletion: "trash" });
  });
  const previous = hostConnection;
  const connection = createHostConnection(createHostClient("https://local.example"));
  setHostConnection(connection);
  const stop = monitorDesktopHost("client");
  t.after(() => { stop(); setHostConnection(previous); });
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(connection.get().state, "disconnected");
  offline = false; t.mock.timers.tick(5000);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(connection.get().state, "connected");
  stop(); const before = probes;
  t.mock.timers.tick(10000);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(probes, before);
});

test("only folders created on the connected Host reach the Explorer", t => {
  const previous = hostConnection;
  setHostConnection(createHostConnection(createHostClient("http://local.example")));
  const window = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: new EventTarget() });
  t.after(() => {
    setHostConnection(previous);
    if (window) Object.defineProperty(globalThis, "window", window);
    else Reflect.deleteProperty(globalThis, "window");
  });
  const parents: string[] = [];
  const stop = onFolderCreated(parent => parents.push(parent));
  notifyFolderCreated("/other", createHostClient("http://other.example"));
  notifyFolderCreated("/local", createHostClient("http://local.example"));
  stop();
  notifyFolderCreated("/closed", createHostClient("http://local.example"));
  assert.deepEqual(parents, ["/local"]);
});

test("Desktop observes the local Host without remote registrations and recovers a failed startup observation", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const previous = hostConnection;
  const connection = createHostConnection(createHostClient("http://local.example"));
  setHostConnection(connection);
  const status = () => renderToStaticMarkup(createElement(HostStatus, { runtime: connection.get(), showDetails: false }));
  let firstCapability = true, offline = false;
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    requests.push(String(url));
    if (offline) throw new TypeError("fetch failed");
    if (url.endsWith("/daemon/health")) return Response.json({ protocolVersion: "4", productVersion: "client" });
    if (url.endsWith("/api/host-capabilities")) {
      if (firstCapability) { firstCapability = false; throw new TypeError("startup socket error"); }
      return Response.json({ fileDeletion: "trash", identity: { runAs: "local-user" } });
    }
    return Response.json({ source: "Document work is available" });
  });
  t.after(() => setHostConnection(previous));
  await connection.connect();
  assert.equal(connection.get().state, "disconnected");
  assert.equal(connection.get().reason, "startup socket error");
  assert.ok(status().includes(i18n.t("Unreachable")));
  assert.equal((await (await connection.get().client.request("/api/document")).json()).source, "Document work is available");
  const stop = monitorDesktopHost("client");
  t.after(stop);
  const settled = () => new Promise<void>(resolve => setImmediate(resolve));
  await settled();
  assert.equal(connection.get().state, "connected");
  assert.deepEqual(connection.get().identity, { runAs: "local-user" });
  assert.equal(connection.get().reason, undefined);
  assert.ok(status().includes(i18n.t("Connected")));
  offline = true; t.mock.timers.tick(5000); await settled();
  assert.equal(connection.get().state, "disconnected", "a real loss is reported on the next check without a grace period");
  assert.equal(connection.get().reason, "fetch failed");
  assert.ok(status().includes(i18n.t("Unreachable")));
  t.mock.timers.tick(5000);
  assert.equal(connection.get().state, "disconnected", "a background check keeps the last error visible");
  assert.equal(connection.get().reason, "fetch failed");
  await settled();
  offline = false; t.mock.timers.tick(5000); await settled();
  assert.equal(connection.get().state, "connected");
  stop(); const before = requests.length;
  t.mock.timers.tick(10000); await settled();
  assert.equal(requests.length, before);
  assert.ok(requests.every(url => !url.includes("stop")), "observation never starts or stops a daemon");
});

test("only consecutive background timeouts lose a connected Desktop Host", async t => {
  let late = false, path = "/daemon/health";
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (late && url.endsWith(path)) throw new DOMException("late", "TimeoutError");
    return Response.json({ protocolVersion: "4", productVersion: "client", identity: { runAs: "fixture" } });
  });
  const connection = createHostConnection(createHostClient("http://localhost/"));
  const check = async (timeout: boolean, background = true) => {
    late = timeout;
    await connection.connect("client", background);
    return connection.get().state;
  };
  assert.equal(await check(true), "disconnected");
  assert.equal(await check(false), "connected");
  assert.equal(await check(true), "connected");
  assert.equal(connection.get().identity?.runAs, "fixture");
  path = "/api/host-capabilities";
  assert.equal(await check(false), "connected");
  assert.equal(await check(true), "connected");
  assert.equal(await check(true), "disconnected");
  assert.equal(await check(false), "connected");
  assert.equal(await check(true, false), "disconnected");
});

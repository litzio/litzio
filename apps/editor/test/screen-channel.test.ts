import assert from "node:assert/strict";
import test from "node:test";
import type { JsonValue } from "@litzio/plugin-sdk";
import type { HostClient } from "../src/host-client.ts";
import { hostConnection } from "../src/host-client.ts";
import { createScreenChannel, screenSignalPoll } from "../src/views/screen-channel.ts";

test("screen signals are isolated by plugin, connection and revision, copied, and released with their screen", () => {
  const client = {} as HostClient;
  const sender = new AbortController(), receiver = new AbortController();
  const source = createScreenChannel("fixture.code", client, sender.signal, "current");
  const target = createScreenChannel("fixture.code", client, receiver.signal, "current");
  const received: JsonValue[] = [];
  source.post("past");
  target.subscribe(value => received.push(value));
  const disallowed: JsonValue[] = [];
  const stop = source.subscribe(value => disallowed.push(value));
  createScreenChannel("fixture.other", client, receiver.signal, "current").subscribe(value => disallowed.push(value));
  createScreenChannel("fixture.code", {} as HostClient, receiver.signal, "current").subscribe(value => disallowed.push(value));
  createScreenChannel("fixture.code", client, receiver.signal, "previous").subscribe(value => disallowed.push(value));
  assert.deepEqual(received, []);
  const signal = { changed: 1 };
  source.post(signal);
  signal.changed++;
  assert.deepEqual(received, [{ changed: 1 }]);
  assert.deepEqual(disallowed, []);
  stop();
  target.post("reverse");
  assert.deepEqual(disallowed, []);
  receiver.abort();
  source.post("closed");
  assert.deepEqual(received, [{ changed: 1 }]);
  sender.abort();
});

test("screen signals refuse non-JSON and count the UTF-8 bytes of serialized messages", () => {
  const source = createScreenChannel("fixture.code", {} as HostClient, new AbortController().signal, "current");
  source.post("한".repeat(1364) + "ab"); // 4096 bytes including the JSON quotes.
  assert.throws(() => source.post("한".repeat(1365)), { code: "screen_channel_limit" });
  assert.throws(() => source.post(NaN), { code: "screen_channel_invalid_message" });
});

test("Host polling delivers to existing subscriptions of the matching screen revision", t => {
  let time = 100;
  t.mock.method(Date, "now", () => time);
  const client = hostConnection.getScreenClient()!;
  const first = new AbortController(), late = new AbortController(), old = new AbortController();
  const received: JsonValue[] = [], excluded: JsonValue[] = [];
  createScreenChannel("fixture.code", client, first.signal, "current").subscribe(value => received.push(value));
  createScreenChannel("fixture.code", client, old.signal, "previous").subscribe(value => excluded.push(value));
  const poll = screenSignalPoll(client)!;
  const message = { plugin: "fixture.code", revision: "current", cursor: "activation:1", postedAt: ++time, json: '{"type":"changed"}' };
  time++;
  const stop = createScreenChannel("fixture.code", client, late.signal, "current").subscribe(value => excluded.push(value));
  poll.accept([message]);
  assert.deepEqual(received, [{ type: "changed" }]);
  assert.deepEqual(excluded, []);
  assert.deepEqual(screenSignalPoll(client)?.polls, [{ plugin: "fixture.code", after: message.cursor }]);
  stop();
  stop();
  first.abort();
  old.abort();
  late.abort();
  assert.equal(screenSignalPoll(client), undefined);
});

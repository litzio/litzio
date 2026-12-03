import assert from "node:assert/strict";
import test from "node:test";
import type { JsonValue } from "@litzio/plugin-sdk";
import type { HostClient } from "../src/host-client.ts";
import { createScreenChannel } from "../src/views/screen-channel.ts";

test("screen signals are isolated by plugin and connection, copied, and released with their screen", () => {
  const client = {} as HostClient;
  const sender = new AbortController(), receiver = new AbortController();
  const source = createScreenChannel("fixture.code", client, sender.signal);
  const target = createScreenChannel("fixture.code", client, receiver.signal);
  const received: JsonValue[] = [];
  source.post("past");
  target.subscribe(value => received.push(value));
  const disallowed: JsonValue[] = [];
  const stop = source.subscribe(value => disallowed.push(value));
  createScreenChannel("fixture.other", client, receiver.signal).subscribe(value => disallowed.push(value));
  createScreenChannel("fixture.code", {} as HostClient, receiver.signal).subscribe(value => disallowed.push(value));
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
  const source = createScreenChannel("fixture.code", {} as HostClient, new AbortController().signal);
  source.post("한".repeat(1364) + "ab"); // 4096 bytes including the JSON quotes.
  assert.throws(() => source.post("한".repeat(1365)), { code: "screen_channel_limit" });
  assert.throws(() => source.post(NaN), { code: "screen_channel_invalid_message" });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { createPendingOpens } from "../src/shell/pending-opens.ts";

const paths = (opens: ReturnType<typeof createPendingOpens>) => opens.getSnapshot().map(open => open.path);

test("a later open in the same group wins over an earlier one that settles late", () => {
  const opens = createPendingOpens();
  const a = opens.begin(0, "a.md", null);
  const b = opens.begin(0, "b.md", null);
  assert.equal(a.controller.signal.aborted, true);
  assert.equal(opens.isCurrent(a), false);
  opens.finish(a);
  assert.equal(opens.isCurrent(b), true, "the cancelled request's finally keeps its successor");
  assert.deepEqual(paths(opens), ["b.md"]);

  opens.cancel(0);
  const c = opens.begin(0, "b.md", null);
  opens.finish(b);
  assert.equal(opens.isCurrent(c), true, "the same path opened again is a different request");
  opens.finish(c);
  assert.equal(opens.isCurrent(c), false);
  assert.equal(c.controller.signal.aborted, false, "a settled request is not cancelled");
  assert.deepEqual(paths(opens), []);
});

test("groups open files independently", () => {
  const opens = createPendingOpens();
  const left = opens.begin(0, "a.md", "tab-1");
  const right = opens.begin(1, "a.md", "tab-2");
  assert.deepEqual(opens.getSnapshot(), [{ group: 0, path: "a.md", active: "tab-1" }, { group: 1, path: "a.md", active: "tab-2" }]);
  opens.cancel(0);
  assert.equal(opens.isCurrent(left), false);
  assert.equal(opens.isCurrent(right), true);
  opens.finish(right);
  assert.deepEqual(paths(opens), []);
});

test("a removed group, a changed active tab and an explicit activation cancel the open", () => {
  const opens = createPendingOpens();
  const kept = opens.begin(0, "a.md", "tab-1");
  const removed = opens.begin(1, "b.md", "tab-2");
  opens.reconcile([{ id: 0, active: "tab-1" }]);
  assert.equal(removed.controller.signal.aborted, true);
  assert.equal(opens.isCurrent(kept), true);

  opens.reconcile([{ id: 0, active: "tab-3" }]);
  assert.equal(kept.controller.signal.aborted, true);

  // Activating the tab that is already active leaves the groups as they were, so App cancels by group.
  const explicit = opens.begin(0, "c.md", "tab-3");
  opens.reconcile([{ id: 0, active: "tab-3" }]);
  assert.equal(opens.isCurrent(explicit), true);
  opens.cancel(0);
  assert.equal(explicit.controller.signal.aborted, true);
  assert.deepEqual(paths(opens), []);
});

test("a file operation invalidates matching opens synchronously, in every group", () => {
  const opens = createPendingOpens();
  const moved = opens.begin(0, "moved.md", null);
  const other = opens.begin(1, "other.md", null);
  opens.cancelWhere(open => open.path === "moved.md");
  assert.equal(moved.controller.signal.aborted, true);
  assert.equal(opens.isCurrent(moved), false);
  assert.equal(opens.isCurrent(other), true);
  let notified = 0;
  opens.begin(0, "third.md", null);
  opens.subscribe(() => notified++);
  opens.cancelWhere(() => true);
  assert.deepEqual(paths(opens), []);
  assert.equal(notified, 1, "one operation is one change");
});

test("an externally aborted request stays listed until it settles", () => {
  const opens = createPendingOpens();
  const request = opens.begin(0, "a.md", null);
  request.controller.abort();
  assert.equal(opens.isCurrent(request), false);
  assert.deepEqual(paths(opens), ["a.md"]);
  opens.finish(request);
  assert.deepEqual(paths(opens), []);
});

test("the snapshot changes only with the requests, and the store survives a Strict Mode remount", () => {
  const opens = createPendingOpens();
  const seen: string[][] = [];
  const listener = () => { seen.push(paths(opens)); };
  const empty = opens.getSnapshot();
  let stop = opens.subscribe(listener);
  opens.cancel(0);
  opens.cancelWhere(() => true);
  opens.reconcile([]);
  opens.cancelAll();
  assert.equal(opens.getSnapshot(), empty);
  assert.deepEqual(seen, []);

  const first = opens.begin(0, "a.md", null);
  const listed = opens.getSnapshot();
  opens.reconcile([{ id: 0, active: null }]);
  assert.equal(opens.getSnapshot(), listed);
  assert.deepEqual(seen, [["a.md"]]);

  // Unmount: the subscription ends and everything in progress is cancelled.
  stop();
  opens.cancelAll();
  assert.equal(first.controller.signal.aborted, true);
  assert.deepEqual(paths(opens), []);
  assert.deepEqual(listed, [{ group: 0, path: "a.md", active: null }], "an earlier snapshot is not mutated");
  assert.deepEqual(seen, [["a.md"]], "no notification after unsubscribing");

  // Remount with the same instance.
  stop = opens.subscribe(listener);
  const second = opens.begin(0, "b.md", null);
  assert.equal(opens.isCurrent(second), true);
  opens.finish(second);
  assert.deepEqual(seen, [["a.md"], ["b.md"], []]);
  stop();
});

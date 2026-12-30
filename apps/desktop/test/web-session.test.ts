import assert from "node:assert/strict";
import test from "node:test";
import type { Session } from "electron";
import { daemonPort } from "../../editor/server/daemon-state.ts";
import { protectWebSession, webWindowKind } from "../src/web-session.ts";

test("only a window with its own size or shape becomes a popup", () => {
  assert.equal(webWindowKind({ disposition: "foreground-tab", features: "" }), "tab");
  assert.equal(webWindowKind({ disposition: "foreground-tab", features: "noopener" }), "tab");
  assert.equal(webWindowKind({ disposition: "background-tab", features: "" }), "background");
  assert.equal(webWindowKind({ disposition: "new-window", features: "width=400,height=500" }), "popup");
  // Shift+click also asks Chromium for a window, but the page gave it no shape.
  assert.equal(webWindowKind({ disposition: "new-window", features: "" }), "tab");
});

test("web requests use the user's three daemon ports and follow the live connection regardless of host", () => {
  let current = 49001;
  let intercept!: (request: { url: string; resourceType: string }, answer: (result: { cancel: boolean }) => void) => void;
  protectWebSession({
    setPermissionCheckHandler() {},
    setPermissionRequestHandler() {},
    webRequest: { onBeforeRequest(handler: typeof intercept) { intercept = handler; } },
  } as unknown as Session, () => current);
  const cancelled = (url: string, resourceType = "image") => {
    let result: boolean | undefined;
    intercept({ url, resourceType }, response => { result = response.cancel; });
    return result;
  };
  assert.equal(cancelled(`http://example.org:${daemonPort("stable")}/`), true);
  assert.equal(cancelled(`ws://[::1]:${daemonPort("beta")}/`, "webSocket"), true);
  assert.equal(cancelled(`https://test.localhost:${daemonPort("development")}/`, "subFrame"), true);
  assert.equal(cancelled("http://localhost:49001/"), true);
  current = 80;
  assert.equal(cancelled("http://localhost:49001/"), false);
  assert.equal(cancelled("http://localhost/"), true);
  assert.equal(cancelled("file:///test", "mainFrame"), true);
  assert.equal(cancelled("https://localhost:3000/", "mainFrame"), false);
});

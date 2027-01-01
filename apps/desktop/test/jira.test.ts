import { test } from "node:test";
import assert from "node:assert/strict";
import { jiraConnection } from "../src/jira.ts";

test("Jira reuses the web login, binds consent to that account and sends the PAT only to the daemon", async () => {
  const baseUrl = "https://jira.example.test/work";
  const input = { baseUrl, name: "Fixture", expirationDuration: 90, revision: null };
  let user = "a", issued = 0, opened = 0, saved: unknown;
  const jira = jiraConnection(async (url, init) => {
    assert.equal(init?.credentials, "include");
    if (url === baseUrl + "/rest/api/2/myself") return Response.json({ name: user, displayName: "Sam" });
    issued++;
    assert.equal(url, baseUrl + "/rest/pat/latest/tokens");
    assert.equal(init?.method, "POST");
    assert.equal(new Headers(init?.headers).get("X-Atlassian-Token"), "no-check");
    assert.deepEqual(JSON.parse(String(init?.body)), { name: "Fixture", expirationDuration: 90 });
    return Response.json({ rawToken: "fixture-private", id: 12 });
  }, () => { opened++; throw Error(); }, async body => {
    saved = body;
    return { receipt: { operation: "connections.register", scope: "host", version: 1, requestId: "fixture", outcome: "success" },
      connection: { configured: true, status: "connected", service: "jira", accountName: "Sam", baseUrl, revision: "new", extra: "fixture-private" } };
  });
  assert.equal(await jira.issue(input), undefined);
  assert.deepEqual(await jira.login(baseUrl), { baseUrl, accountName: "Sam" });
  user = "b";
  assert.equal(await jira.issue(input), undefined);
  await jira.login(baseUrl);
  assert.equal(issued, 0);
  const result = await jira.issue(input);
  assert.equal(result?.status, "connected");
  assert.ok(!JSON.stringify(result).includes("fixture-private"));
  assert.deepEqual(saved, { action: "register", baseUrl, accountId: "b", pat: "fixture-private", tokenId: "12", revision: null });
  assert.equal(opened, 0);
  assert.equal(await jira.issue(input), undefined);
  assert.equal(issued, 1);
});

test("Jira opens a login window only until myself succeeds", async () => {
  let closed = false, signedIn = false;
  const jira = jiraConnection(async () => signedIn ? Response.json({ name: "Sam" }) : new Response(null, { status: 401 }),
    () => { signedIn = true; return { closed: new Promise(() => {}), close() { closed = true; } }; }, async () => assert.fail());
  assert.equal((await jira.login("https://jira.example.test"))?.accountName, "Sam");
  assert.ok(closed);
});

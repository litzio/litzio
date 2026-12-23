import assert from "node:assert/strict";
import { test } from "node:test";
import { signedInUser } from "../src/signed-in-user.ts";

const DOMAIN = { USERDOMAIN: "EXAMPLE", COMPUTERNAME: "DESK-1" };
const entry = { status: "found", account: "EXAMPLE\\gildong", sn: "홍", givenName: "길동", displayName: "홍길동 책임 개발팀",
  department: "개발팀", title: "책임", mail: "gildong@example.com" };

function lookup(answers: (object | string | Error)[], env: NodeJS.ProcessEnv = DOMAIN, platform: NodeJS.Platform = "win32") {
  const logs: string[] = [];
  let runs = 0;
  const read = signedInUser(line => logs.push(line), async () => {
    const answer = answers[Math.min(runs++, answers.length - 1)]!;
    if (answer instanceof Error) throw answer;
    return typeof answer === "string" ? answer : JSON.stringify(answer);
  }, platform, env);
  return { read, logs, runs: () => runs };
}
const failed = (code: number) => ({ status: "failed", hresult: code | 0 });

test("a directory entry becomes the user's name, department, title and email", async () => {
  assert.deepEqual(await lookup([entry]).read(), { account: "EXAMPLE\\gildong", name: "홍길동", department: "개발팀", title: "책임", email: "gildong@example.com",
    initials: { name: "길동", surname: "홍" } });
  const name = async (fields: object) => (await lookup([{ status: "found", account: "EXAMPLE\\user", ...fields }]).read())?.name;
  assert.equal(await name({ sn: "Hong", givenName: "Gildong", displayName: "Hong, Gildong (Dev)" }), "Gildong Hong");
  assert.equal(await name({ sn: "Kim", givenName: "민수" }), "Kim민수");
  assert.equal(await name({ sn: " 홍길동 ", givenName: " ", displayName: "Other" }), "홍길동");
  assert.equal(await name({ givenName: "Gildong", displayName: "Other" }), "Gildong");
  assert.equal(await name({ displayName: "Gildong Hong" }), "Gildong Hong");
  assert.deepEqual(await lookup([{ status: "found", account: "EXAMPLE\\user", department: "", mail: " ", userPrincipalName: "user@example.net" }]).read(),
    { account: "EXAMPLE\\user" }, "empty fields are absent and nothing else stands in for them");
});

test("the user button's letters come from the parts of the name the directory tells apart", async () => {
  const letters = async (fields: object) => (await lookup([{ status: "found", account: "EXAMPLE\\user", ...fields }]).read())?.initials;
  for (const [fields, initials] of [
    [{ sn: "홍", givenName: "길" }, { name: "길", surname: "홍" }],
    [{ sn: "남궁", givenName: "가나다" }, { name: "가나", surname: "남" }],
    [{ sn: "smith", givenName: "Jane" }, { name: "JS", surname: "S" }],
    [{ sn: "홍길동" }, { name: "길동", surname: "홍" }],
    [{ givenName: "홍길동" }, { name: "길동", surname: "홍" }],
    [{ displayName: "홍길동" }, { name: "길동", surname: "홍" }],
    [{ sn: "홍" }, { surname: "홍" }],
    [{ givenName: "길동" }, { name: "길동" }],
    [{ sn: "Smith" }, { name: "S", surname: "S" }],
    [{ givenName: "Jane" }, { name: "J" }],
    // More than a name, or an order nobody told: neither says which letters are whose.
    [{ displayName: "홍길동 책임 개발팀" }, undefined],
    [{ displayName: "Jane Smith" }, undefined],
    [{ sn: "123", givenName: "-" }, undefined],
    [{}, undefined],
  ] as const) assert.deepEqual(await letters(fields), initials, JSON.stringify(fields));
});

test("only a found user and a PC outside a domain are remembered; calls share a lookup in progress", async () => {
  const found = lookup([failed(0x8007203a), entry]);
  assert.deepEqual(await Promise.all([found.read(), found.read()]), [null, null]);
  assert.equal(found.runs(), 1);
  assert.equal((await found.read())?.name, "홍길동", "a failed lookup is repeated");
  await found.read();
  assert.equal(found.runs(), 2);

  const outside = lookup([{ status: "not-joined" }]);
  assert.deepEqual([await outside.read(), await outside.read(), outside.runs()], [null, null, 1]);

  for (const [env, platform] of [[{ USERDOMAIN: "desk-1", COMPUTERNAME: "DESK-1" }, "win32"], [DOMAIN, "linux"]] as const) {
    const local = lookup([entry], env, platform);
    assert.deepEqual([await local.read(), local.runs(), local.logs], [null, 0, []], "answered without a process");
  }
  assert.equal((await lookup([entry], {}).read())?.name, "홍길동", "unknown names leave the answer to the lookup");
});

test("the log holds the kind of failure and never the user's details", async () => {
  const cases: [object | string | Error, string][] = [
    [{ status: "not-joined" }, "not joined to a domain"],
    [failed(0x8007203a), "unreachable (0x8007203a)"],
    [failed(0x8007054b), "unreachable (0x8007054b)"],
    [failed(0x80070005), "access denied (0x80070005)"],
    [failed(0x80072030), "not found (0x80072030)"],
    [{ status: "not-found" }, "not found"],
    [{ status: "restricted" }, "restricted"],
    [failed(0x80005000), "other (0x80005000)"],
    ["홍길동 gildong@example.com", "other (invalid response)"],
    ["null", "other (invalid response)"],
    [{ ...entry, account: undefined }, "other (invalid response)"],
    [new Error("Command failed: powershell.exe -EncodedCommand AAAA\nEXAMPLE\\gildong CN=홍길동"), "other (PowerShell failed)"],
    [Object.assign(new Error("EXAMPLE\\gildong"), { killed: true }), "other (timeout)"],
  ];
  for (const [answer, reason] of cases) {
    const { read, logs } = lookup([answer]);
    assert.equal(await read(), null);
    assert.deepEqual(logs, [`signed-in user lookup: ${reason}`]);
  }
  const { read, logs } = lookup([entry]);
  await read();
  assert.deepEqual(logs, []);
});

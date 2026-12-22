import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { CliIntegration } from "../src/cli-integration.ts";
import { windowsEnvironment } from "../src/windows-environment.ts";

test("registry values travel losslessly on stdin, with fixed argv even for long Unicode PATH", async t => {
  const calls: { args: string[]; input: string }[] = [];
  t.mock.method(childProcess, "execFile", (_exe: string, args: string[], _options: unknown, callback: Function) => {
    const stdin = new PassThrough();
    const call = { args, input: "" }; calls.push(call);
    stdin.on("data", chunk => { call.input += chunk.toString(); });
    stdin.on("finish", () => callback(null, ""));
    return { stdin };
  });
  syncBuiltinESMExports();
  try {
    const environment = windowsEnvironment();
    for (const value of ["short", 'C:\\한글 도구\\"quoted";%VAR%\\bin;;'.repeat(220)]) {
      const previous = { value, kind: "ExpandString" as const };
      const next = { ...previous, value: `${value};C:\\Litzio\\bin` };
      await environment.write(previous, next);
      const call = calls.at(-1)!;
      assert.deepEqual(JSON.parse(Buffer.from(call.input, "base64").toString("utf8")), { previous, next });
      assert.ok(call.args.join(" ").length < 16_000, "fixed script stays below CreateProcess limit");
      const script = Buffer.from(call.args.at(-1)!, "base64").toString("utf16le");
      assert.match(script, /\[Console\]::In.ReadToEnd\(\)/);
      assert.ok(!script.includes(value), "user values must never become executable code");
    }
    assert.deepEqual(calls[0]!.args, calls[1]!.args, "PATH size/content does not change argv");
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});

test("Desktop CLI logs sanitized PowerShell failures and preserves PATH guidance", async t => {
  const logs: string[] = [];
  const log = (line: string) => logs.push(line);
  const environment = windowsEnvironment(log);
  let failure: Error | null = null;
  let stderr = "#< CLIXML";
  t.mock.method(childProcess, "execFile", (_exe: string, _args: string[], options: { timeout: number }, callback: Function) => {
    assert.equal(options.timeout, 15_000);
    const stdin = new PassThrough();
    stdin.on("finish", () => callback(failure, '{"machine":"","user":{"value":"","kind":null}}', stderr));
    return { stdin };
  });
  syncBuiltinESMExports();
  try {
    await environment.read(); // Progress on stderr alone is not an error.
    assert.equal(logs.length, 0);
    const command = "Command failed: powershell -EncodedCommand SECRET";
    failure = Object.assign(new Error(command), { killed: true, signal: "SIGTERM", code: null });
    await assert.rejects(new CliIntegration("app", "data", environment).state(log), { message: "Could not access the Windows CLI environment." });
    assert.match(logs[0]!, /timeout=true code=null signal=SIGTERM elapsedMs=\d+ stderr=#< CLIXML/);
    failure = Object.assign(new Error(command), { code: 1 });
    stderr = 'CLI exception: System.UnauthorizedAccessException -2147024891\nSECRET';
    await assert.rejects(environment.read(), { message: "Could not access the Windows CLI environment." });
    assert.match(logs[1]!, /timeout=false code=1 signal=null elapsedMs=\d+ stderr=CLI exception: System.UnauthorizedAccessException -2147024891/);
    stderr = '#< CLIXML\n<S S="Error">User PATH changed; try again.</S>SECRET';
    await assert.rejects(environment.write({ value: "", kind: null }, { value: "SECRET", kind: "String" }),
      { message: "User PATH changed; try again." });
    assert.match(logs[2]!, /stderr=User PATH changed; try again/);
    assert.doesNotMatch(logs.join(" "), /SECRET|EncodedCommand/);
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});

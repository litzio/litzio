// Fake installed provider CLI: --version, --help, its own `update` and `login`, and a fake winget's `install`; other
// arguments run the given provider fixture. The state file holds { version, help, update: "ok" | "slow" | "fail" | "hang",
// next, updates, pid, install: "ok" | "fail", installFrom, installTo, args, login: "fail", approved, versionMs, unpackMs }.
import { spawn } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const [encodedStateFile, command, ...rest] = process.argv.slice(2);
const stateFile = Buffer.from(encodedStateFile, "base64url").toString();
const state = JSON.parse(readFileSync(stateFile, "utf8"));
// Every run of the CLI, for tests that count the processes a screen costs.
appendFileSync(stateFile + ".runs", `${command ?? ""}\n`);
// As the Copilot CLI does, the first run of a version unpacks it, from the beginning again when an earlier run was ended
// midway. Ending only the launcher ends this process too, as it does for a CLI that is one executable.
const unpacked = stateFile + ".unpacked";
if (state.unpackMs && !existsSync(unpacked)) {
  writeFileSync(stateFile + ".unpacking", String(process.pid));
  const watching = setInterval(() => { try { process.kill(process.ppid, 0); } catch { process.exit(1); } }, 100);
  await new Promise(resolve => setTimeout(resolve, state.unpackMs));
  clearInterval(watching); writeFileSync(unpacked, "");
}
if (command === "--version") setTimeout(() => process.stdout.write(`codex-cli ${state.version}\n`), state.versionMs ?? 0);
else if (command === "--help") process.stdout.write(`Usage: cli [OPTIONS]\n\nCommands:\n  exec    Run\n${state.help === false ? "" : "  update  Update to the latest version\n"}`);
else if (command === "update") {
  writeFileSync(stateFile, JSON.stringify({ ...state, updates: (state.updates ?? 0) + 1, pid: process.pid }));
  if (state.update === "hang") setInterval(() => {}, 60_000);
  else if (state.update === "slow") setTimeout(() => {
    writeFileSync(stateFile, JSON.stringify({ ...state, updates: (state.updates ?? 0) + 1, pid: process.pid, version: state.next ?? state.version }));
    process.stdout.write(`Updated to ${state.next ?? state.version}\n`);
  }, 1000);
  else if (state.update === "fail") { process.stdout.write("Checking for updates...\n"); process.stderr.write("\x1b[31merror:\x1b[0m release download failed\n"); process.exitCode = 3; }
  else {
    // The launcher stays the same file; its next run unpacks the new version.
    if (state.unpackMs) rmSync(unpacked, { force: true });
    writeFileSync(stateFile, JSON.stringify({ ...state, updates: (state.updates ?? 0) + 1, version: state.next ?? state.version }));
    process.stdout.write(`Updated to ${state.next ?? state.version}\n`);
  }
} else if (command === "install") {
  // winget: the package lands where the test expects the installed CLI.
  writeFileSync(stateFile, JSON.stringify({ ...state, args: [command, ...rest], pid: process.pid }));
  process.stdout.write("Found GitHub Copilot CLI [GitHub.Copilot]\n");
  if (state.install === "fail") { process.stderr.write("Installer failed with exit code: 1603\n"); process.exitCode = 1; }
  else { copyFileSync(state.installFrom, state.installTo); process.stdout.write("Successfully installed\n"); }
} else if (command === "login") {
  // Waits for the person's approval, which the test writes as { approved: true }.
  writeFileSync(stateFile, JSON.stringify({ ...state, args: [command, ...rest], pid: process.pid }));
  if (rest.includes("--device-code")) process.stdout.write("To authenticate, visit https://github.com/login/device and enter code ABCD-1234\nWaiting for authorization...\n");
  else process.stdout.write("Waiting for authorization in your browser...\n");
  if (state.login === "fail") { process.stderr.write("Authorization failed\n"); process.exitCode = 1; }
  else {
    const wait = setInterval(() => {
      const current = JSON.parse(readFileSync(stateFile, "utf8") || "{}");
      if (current.approved) { clearInterval(wait); process.stdout.write("Signed in successfully\n"); }
    }, 50);
  }
} else {
  const child = spawn(process.execPath, [command, ...rest], { stdio: "inherit" });
  child.on("exit", code => process.exit(code ?? 1));
}

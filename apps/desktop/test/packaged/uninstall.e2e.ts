import { editorPage } from "./editor-page.ts";
// Destructive to a disposable account only. CI runs this after building the actual NSIS package.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { _electron as electron, expect } from "@playwright/test";
import { installExplorerPlugin, cliDaemon, desktopRecord, assertExited, assertNoDiscovery } from "./daemon-fixture.ts";
import { CliIntegration } from "../../src/cli-integration.ts";
import { windowsEnvironment } from "../../src/windows-environment.ts";
import { daemonRpc, systemRootEnvironment } from "../../../editor/server/daemon-state.ts";
import { brand } from "../../../../brand.ts";
import { removalScenarios } from "./uninstall-scenarios.ts";
import { explorerRegistration, fixtureType, fixtureVerb, expectedFolderMenus, folderMenus, installedUninstallCommand } from "./installed-app.ts";
import { explorerArguments } from "../../src/first-document.ts";

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const work = path.resolve(desktop, "../../tmp/desktop-uninstall");
process.env.LITZIO_DAEMON_DIR = path.join(work, "daemon");
process.env.LITZIO_DATA_DIR = path.join(work, "host-data");
const local = process.env.LOCALAPPDATA!;
const desktopLog = path.join(process.env.APPDATA!, brand.folders.desktopData, "logs/desktop.log");
const logFolder = path.join(local, brand.folders.cli, "uninstall-logs");
const bin = path.join(local, brand.folders.cli, "bin");
const environment = windowsEnvironment();
// Another program's menu beside ours.
const otherMenu = `HKCU\\Software\\Classes\\Directory\\shell\\${brand.appId}.other`;
const registry = (...args: string[]) => spawnSync("reg.exe", args, { encoding: "utf8", windowsHide: true });

/** Windows' own argument parsing of the registered command, with each folder in place of %V. */
function parsedFolders(command: string, folders: string[]) {
  const tail = command.slice(command.indexOf('" "') + 2);
  const argv = spawnSync(process.execPath, ["-e", '"process.stdout.write(JSON.stringify(process.argv.slice(1)))"', "--",
    ...folders.map(folder => tail.replace("%V", () => folder))], { argv0: `"${process.execPath}"`, encoding: "utf8", windowsVerbatimArguments: true });
  return explorerArguments(JSON.parse(argv.stdout), work);
}

/** Runs the registered command line as File Explorer does. */
function runMenu(command: string, target: string, file = false): Promise<number | null> {
  const [, executable, tail] = /^"([^"]+)" (.+)$/.exec(command)!;
  const child = spawn(executable!, [tail!.replace(file ? "%1" : "%V", () => target)], { argv0: `"${executable}"`, windowsVerbatimArguments: true, cwd: file ? path.dirname(target) : target, stdio: "ignore", timeout: 30_000 });
  return new Promise((resolve, reject) => { child.once("error", reject); child.once("exit", resolve); });
}

function entries(): string {
  return installedUninstallCommand();
}

test("NSIS removal cleans owned CLI entries, preserves user files and survives optional cleanup failures", {
  skip: process.platform !== "win32" || process.env.CI !== "true", timeout: 10 * 60_000,
}, async () => {
  assert.equal(entries(), "", "requires an uninstalled disposable Windows account");
  assert.ok(!existsSync(bin) || readdirSync(bin).length === 0, "existing CLI files must not be changed");
  assert.ok(!existsSync(logFolder), "existing uninstall logs must not be changed");
  const absent = { command: null, icon: null, open: null, association: null };
  assert.deepEqual(explorerRegistration(), absent);
  const original = (await environment.read()).user;
  const longPath = { value: `${original.value};${'C:\\한글 도구\\"quoted";%VAR%\\bin;;'.repeat(180)}`, kind: "ExpandString" as const };
  assert.ok(longPath.value.length > 4000);
  const version = JSON.parse(readFileSync(path.join(desktop, "package.json"), "utf8")).version;
  const installer = path.join(desktop, "release", `${brand.executableName}-Setup-${version}.exe`);
  assert.deepEqual(folderMenus(), [null, null], "existing File Explorer menus must not be changed");
  mkdirSync(work, { recursive: true });
  try {
    assert.equal(registry("add", otherMenu, "/ve", "/d", "Other", "/f").status, 0);
    await environment.write(original, longPath);
    assert.deepEqual((await environment.read()).user, longPath, "long raw Unicode/quote/variable PATH round-trips");
    // A stale snapshot must fail without overwriting the longer value.
    await assert.rejects(environment.write(original, original), /User PATH changed/);
    assert.deepEqual((await environment.read()).user, longPath);
    for (const { silent, fault } of removalScenarios(process.env.LITZIO_TEST_LIFECYCLE_SCOPE)) {
      const healthy = fault === "empty" || fault === "user";
      const label = `${silent ? "silent" : "interactive"}-${fault}`;
      const install = path.join(work, label);
      const setup = spawnSync(installer, ["/S", `/D=${install}`], { timeout: 60_000, encoding: "utf8" });
      assert.equal(setup.status, 0, `${label}: ${setup.stderr}`);
      // electron-builder's hooks write this file; a renamed hook would drop its part silently.
      const timing = readFileSync(path.join(process.env.APPDATA!, brand.folders.desktopData, "logs/install-timing.txt"), "utf8");
      assert.match(timing, new RegExp(`^version: ${version.replaceAll(".", "\\.")}\r\nmode: new install\r\n(?:(?:${
        ["start installer", "prepare", "check running app", "remove previous version and place files", "register and finish"].join("|")}): \\d+ ms\r\n){5}$`));
      const registration = entries();
      assert.ok(registration.toLowerCase().includes(install.toLowerCase()), `${label}: registration ${registration} must identify ${install}`);
      assert.deepEqual(folderMenus(), expectedFolderMenus(install), `${label}: File Explorer's folder menus`);
      if (silent && fault === "empty") {
        // An update from a version without the menus: the previous version is removed, then ours registers.
        for (const target of ["Directory", "Directory\\Background"])
          assert.equal(registry("delete", `HKCU\\Software\\Classes\\${target}\\shell\\${brand.appId}`, "/f").status, 0);
        assert.deepEqual(folderMenus(), [null, null]);
        // This update inherits a non-default daemon directory. Check NSIS readback before relaunch.
        const directory = path.join(process.env.LITZIO_DAEMON_DIR!, "development");
        mkdirSync(directory, { recursive: true });
        const broken = path.join(directory, "instance.json");
        writeFileSync(broken, "\0", { flag: "wx" });
        try {
          assert.equal(spawnSync(installer, ["--updated", "/S"], { timeout: 60_000 }).status, 0);
          assert.equal(readFileSync(broken, "utf8"), "\0");
          const log = readFileSync(desktopLog, "utf8");
          assert.match(log, /development\/instance.json inspection failed \(invalid record\)/);
          assert.match(log, /Verified LITZIO_DAEMON_DIR \(restore\) after previous removal/);
        } finally { unlinkSync(broken); }
        assert.deepEqual(folderMenus(), expectedFolderMenus(install), "an update registers the menus");
        const folders = ["C:\\", "C:\\한글 폴더\\R&D 100% %TEMP%", "C:\\notes.md", "\\\\server\\share\\team files", `C:\\${"deep folder\\".repeat(30)}end`];
        assert.deepEqual(parsedFolders(folderMenus()[0]!.command, folders), folders);
      }
      const integration = new CliIntegration(path.join(install, `${brand.executableName}.exe`), local, environment);
      await integration.setEnabled(true);
      const registered = (await environment.read()).user;
      const userFile = path.join(bin, "user-note.txt");
      if (fault === "user") writeFileSync(userFile, "Preserve user files.\n");
      if (fault === "owner") writeFileSync(integration.record, "damaged owner");
      if (fault === "foreign") writeFileSync(integration.shim, "user owned script");
      if (fault === "helper") unlinkSync(path.join(install, "resources", "uninstall-cli.cjs"));
      const ownerBefore = readFileSync(integration.record);
      const shimBefore = readFileSync(integration.shim);
      const logsBefore = new Set(existsSync(logFolder) ? readdirSync(logFolder) : []);
      // _?= runs the real installed uninstaller without its detached self-copy. Copying it to
      // our scratch keeps its own executable outside the application tree it must remove.
      const uninstaller = path.join(work, `${label}.exe`);
      copyFileSync(path.join(install, `Uninstall ${brand.executableName}.exe`), uninstaller);
      const args = [...(silent ? ["/S"] : []), "/currentuser", `_?=${install}`];
      const temporary = path.join(work, `${label}-temporary`);
      mkdirSync(temporary, { recursive: true });
      // The damaged value replaces every spelling of the name, so a parent's SYSTEMROOT cannot hide it.
      const env = { ...(fault === "environment" ? systemRootEnvironment(path.join(work, "missing-windows")) : process.env), TEMP: temporary, TMP: temporary };
      let live: Awaited<ReturnType<typeof electron.launch>> | undefined;
      let liveProcess: ChildProcess | undefined;
      let owned: ReturnType<typeof desktopRecord> | undefined;
      let other: Awaited<ReturnType<typeof cliDaemon>> | undefined;
      const channel = version.includes("-") ? "beta" : "stable";
      const otherChannel = channel === "beta" ? "stable" : "beta";
      let icon: string | undefined;
      let logStart = 0;
      let status: number | null;
      try {
        if (silent && fault === "empty") {
          // Exercise real locks once, without repeating Desktop startup for optional-CLI faults.
          const cli = await cliDaemon(path.join(integration.junction, `${brand.executableName}.exe`), otherChannel);
          try {
            const refused = spawnSync(uninstaller, args, { env, encoding: "utf8", timeout: 60_000 });
            assert.equal(refused.status, 1, "CLI-owned daemon blocks removal");
            const log = readFileSync(desktopLog, "utf8");
            assert.match(log, new RegExp(`CLI daemon.*PID ${cli.record.pid}.*Stop it.*--channel ${otherChannel}`));
            assert.equal(entries(), registration, "blocked removal preserves registration");
            assert.deepEqual(folderMenus(), expectedFolderMenus(install), "blocked removal preserves the menus");
            assert.equal(existsSync(integration.executable), true);
            await cli.alive();
            await installExplorerPlugin(cli.record, work);
            assert.deepEqual(explorerRegistration(), absent, "the independent daemon does not register");
          } finally { await cli.stop(); }
          other = await cliDaemon(path.join(desktop, "release/win-unpacked", `${brand.executableName}.exe`), otherChannel);
          const files = ["시작", "second", "third"].map(name => path.join(work, name + " ^ & %TEMP%" + fixtureType));
          for (const file of files) writeFileSync(file, "fixture");
          // Playwright launches Electron through cmd.exe on Windows. Substitute once so the file's
          // literal %TEMP% reaches Electron just as it does with Explorer's direct command below.
          const prefix = "--open-plugin-file=fixture.explorer:open:";
          live = await electron.launch({ executablePath: integration.executable, cwd: work,
            env: { ...process.env, LITZIO_TEST_OPEN_FILE: files[0]! },
            args: ["--lang=en-US", prefix + "%LITZIO_TEST_OPEN_FILE%"], timeout: 60_000 });
          // ElectronApplication.process() cannot be called after Playwright disposes it.
          liveProcess = live.process();
          const page = await editorPage(live);
          const editor = await live.browserWindow(page);
          assert.equal(await live.evaluate(() => process.argv.find(value => value.startsWith("--open-plugin-file="))), prefix + files[0]);
          assert.equal(await live.evaluate(() => process.cwd()), install, "the app does not hold the file's folder");
          const received = page.getByTestId("fixture-path");
          await expect(received).toHaveText(files[0]!, { timeout: 30_000 });
          const command = `"${integration.executable}" "--open-plugin-file=fixture.explorer:open:%1"`;
          await expect.poll(explorerRegistration, { timeout: 30_000 }).toMatchObject({ association: fixtureVerb, open: command, command });
          icon = /^"(.+\.ico)",0$/.exec(explorerRegistration().icon!)![1]!;
          const ico = readFileSync(icon);
          assert.deepEqual(Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico[6 + i * 16] || 256), [16, 20, 24, 32, 48, 256]);
          owned = desktopRecord(channel, version);
          await editor.evaluate((window) => window.close());
          assert.deepEqual(await Promise.all(files.slice(1).map(file => runMenu(command, file, true))), [0, 0]);
          await expect(received).toHaveCount(3);
          assert.deepEqual((await received.allTextContents()).sort(), [...files].sort());
          await daemonRpc(owned, "/api/plugins", { action: "disable", id: "fixture.explorer" });
          await expect.poll(explorerRegistration, { timeout: 30_000 }).toEqual(absent);
          assert.equal(existsSync(icon), false);
          await daemonRpc(owned, "/api/plugins", { action: "enable", id: "fixture.explorer" });
          await expect.poll(explorerRegistration, { timeout: 30_000 }).toMatchObject({ association: fixtureVerb, command });
          assert.equal(existsSync(icon), true);
          await editor.evaluate((window) => window.close());
          // The registered command reaches the tray-hidden app; it has no profile override, so neither does the app above.
          const chosen = path.join(work, "R&D 자료 %TEMP%.md");
          mkdirSync(chosen, { recursive: true });
          assert.equal(await runMenu(folderMenus()[1]!.command, chosen), 0);
          await expect(page.getByTestId("folder")).toHaveAttribute("data-root", chosen);
          assert.equal(await editor.evaluate((window) => window.isVisible()), true);
          await editor.evaluate((window) => window.close());
          assert.equal(await editor.evaluate((window) => window.isVisible()), false, "uninstall must find a tray-hidden window");
          // The uninstaller must carry its own helper even when the installed copy is gone.
          unlinkSync(path.join(install, "resources/prepare-installation.cjs"));
          logStart = readFileSync(desktopLog).length;
        }
        if (silent) {
          // Playwright must service stderr and detach its Node inspector when Electron
          // quits. spawnSync blocks that callback, making the real installer correctly
          // refuse the still-running inspected process. Keep the same 60s deadline.
          const child = spawn(uninstaller, args, { env, stdio: "ignore", timeout: 60_000 });
          status = await new Promise<number | null>((resolve, reject) => { child.once("error", reject); child.once("exit", resolve); });
        } else {
          const child = spawn(uninstaller, args, { env, stdio: "ignore" });
          const completed = new Promise<number | null>((resolve, reject) => { child.once("error", reject); child.once("exit", resolve); });
          try {
            const output = execFileSync("powershell.exe", ["-NoProfile", "-File",
              path.join(desktop, "test/packaged/uninstall-dialogs.ps1"), String(child.pid)], { encoding: "utf8", timeout: 60_000 });
            writeFileSync(path.join(work, `${label}-dialogs.txt`), output);
            assert.match(output, /CLI cleanup incomplete/, "interactive uninstall displays the cleanup warning");
            status = await completed;
          } catch (error) {
            const failure = error as Error & { stdout?: string; stderr?: string };
            writeFileSync(path.join(work, `${label}-dialogs.txt`), `${failure.stdout ?? ""}\n${failure.stderr ?? failure.message}`);
            spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
            await completed;
            throw error;
          }
        }
        if (owned) {
          assertExited(owned); assertNoDiscovery(channel);
          await other!.alive();
        }
      } finally {
        try { if (live && liveProcess?.exitCode === null) await live.close(); }
        finally { await other?.stop(); }
      }
      if (existsSync(integration.executable)) {
        const diagnostic = spawnSync("powershell.exe", ["-NoProfile", "-File",
          path.join(desktop, "test/packaged/uninstall-diagnostics.ps1"), integration.executable],
          { encoding: "utf8", timeout: 30_000 });
        const output = `${diagnostic.stdout ?? ""}${diagnostic.stderr ?? ""}${diagnostic.error?.stack ?? ""}`;
        writeFileSync(path.join(work, `${label}-cleanup.txt`), output);
        console.error(output);
      }
      assert.equal(status!, 0, `${label}: app removal must succeed despite optional cleanup failure`);
      assert.equal(entries(), "", `${label}: uninstall registration removed`);
      assert.deepEqual(folderMenus(), [null, null], `${label}: File Explorer's folder menus removed`);
      if (icon) {
        // Full scope has already run other removals. Keep only this removal's diagnostic.
        const log = readFileSync(desktopLog).subarray(logStart).toString("utf8");
        writeFileSync(path.join(work, `${label}-explorer-cleanup.txt`), log);
        assert.deepEqual(explorerRegistration(), absent);
        assert.equal(existsSync(icon), false);
        assert.match(log, /File Explorer cleanup attempt \d+: ok \(64-bit\)/);
      }
      assert.equal(registry("query", otherMenu, "/ve").status, 0, `${label}: another program's menu remains`);
      assert.equal(existsSync(integration.executable), false, `${label}: app executable removed`);
      if (healthy) {
        assert.deepEqual((await environment.read()).user, longPath, `${label}: only the CLI PATH entry was removed`);
        for (const entry of [integration.record, integration.shim, integration.junction])
          assert.throws(() => lstatSync(entry), { code: "ENOENT" });
        if (fault === "user") {
          assert.equal(readFileSync(userFile, "utf8"), "Preserve user files.\n");
          // Remove only this test's preserved file and empty directory after asserting the outcome.
          unlinkSync(userFile);
          rmdirSync(bin);
        } else assert.equal(existsSync(bin), false, "uninstall must remove an empty owned bin");
        for (const log of (existsSync(logFolder) ? readdirSync(logFolder) : []).filter(name => !logsBefore.has(name))) {
          const diagnostic = readFileSync(path.join(logFolder, log)).toString("utf16le");
          assert.doesNotMatch(diagnostic, /CLI cleanup incomplete|removal failed/,
            `${label}: successful cleanup must not report a failure`);
          assert.match(diagnostic, /App executable deletion attempt/);
          assert.match(diagnostic, /deletion succeeded after/);
          writeFileSync(path.join(work, `${label}-cleanup.txt`), diagnostic);
          console.log(diagnostic);
        }
        console.log(`${label}: app and owned CLI entries removed; user files preserved`);
        continue;
      }
      assert.deepEqual(readFileSync(integration.record), ownerBefore, "uncertain files preserved");
      assert.deepEqual(readFileSync(integration.shim), shimBefore);
      assert.ok(lstatSync(integration.junction).isSymbolicLink(), "junction preserved, including dangling target");
      const logs = readdirSync(logFolder).filter(name => !logsBefore.has(name));
      assert.equal(logs.length, 1, `${label}: durable cleanup diagnostic`);
      const diagnostic = readFileSync(path.join(logFolder, logs[0]!)).toString("utf16le");
      writeFileSync(path.join(work, `${label}-cleanup.txt`), diagnostic);
      if (diagnostic.includes("App executable deletion attempt")) console.log(diagnostic);
      assert.match(diagnostic, /CLI cleanup incomplete/);
      assert.ok(diagnostic.includes(bin));
      assert.match(diagnostic, /Environment Variables > User Path/);
      assert.match(diagnostic, fault === "owner" ? /ownership file is unrecognized/
        : fault === "foreign" ? /Another file already uses/
        : fault === "helper" ? /Cleanup helper is missing/ : /powershell\.exe.*ENOENT|ENOENT.*powershell\.exe/s,
      `${label}: diagnostic identifies the injected failure`);
      const expected = fault === "owner" || fault === "foreign" ? longPath : registered;
      assert.deepEqual((await environment.read()).user, expected, `${label}: report actual PATH outcome`);
      await environment.write(expected, longPath);
      // Only fixture entries, whose unchanged contents and identity were just verified.
      unlinkSync(integration.junction); unlinkSync(integration.shim); unlinkSync(integration.record);
      console.log(`${label}: app removed; warning recorded; uncertain files preserved`);
    }
  } finally {
    registry("delete", otherMenu, "/f");
    await environment.write((await environment.read()).user, original);
  }
  assert.deepEqual((await environment.read()).user, original);
});

test("NSIS retries a transient image lock and refuses success for a persistent image lock", {
  skip: process.platform !== "win32" || process.env.CI !== "true", timeout: 3 * 60_000,
}, async () => {
  assert.equal(entries(), "", "requires an uninstalled disposable Windows account");
  const version = JSON.parse(readFileSync(path.join(desktop, "package.json"), "utf8")).version;
  const installer = path.join(desktop, "release", `${brand.executableName}-Setup-${version}.exe`);
  for (const mode of ["transient", "persistent"] as const) {
    const install = path.join(work, `image-lock-${mode}`);
    const executable = path.join(install, `${brand.executableName}.exe`);
    assert.equal(spawnSync(installer, ["/S", `/D=${install}`], { timeout: 60_000 }).status, 0);
    const registration = entries();
    // The existing optional-cleanup warning provides a gate after all helpers exit.
    unlinkSync(path.join(install, "resources/uninstall-cli.cjs"));
    const uninstaller = path.join(work, `image-lock-${mode}.exe`);
    copyFileSync(path.join(install, `Uninstall ${brand.executableName}.exe`), uninstaller);
    const args = ["/currentuser", `_?=${install}`];
    const child = spawn(uninstaller, args, { stdio: "ignore", timeout: 60_000 });
    const completed = new Promise<number | null>((resolve, reject) => { child.once("error", reject); child.once("exit", resolve); });
    try {
      const output = execFileSync("powershell.exe", ["-NoProfile", "-File",
        path.join(desktop, "test/packaged/uninstall-dialogs.ps1"), String(child.pid), executable, mode],
        { encoding: "utf8", timeout: 60_000 });
      writeFileSync(path.join(work, `image-lock-${mode}-dialogs.txt`), output);
      const status = await completed;
      const log = /Diagnostic: ([^\r\n]+)/.exec(output)?.[1]?.trim();
      assert.ok(log, "warning exposes the retry diagnostic");
      const diagnostic = readFileSync(log).toString("utf16le");
      writeFileSync(path.join(work, `image-lock-${mode}-cleanup.txt`), diagnostic);
      console.log(diagnostic);
      assert.match(diagnostic, /App executable deletion attempt.*Win32 error 32/);
      if (mode === "transient") {
        assert.equal(status, 0);
        assert.equal(existsSync(executable), false);
        assert.equal(entries(), "");
        assert.match(diagnostic, /deletion succeeded after/);
        assert.doesNotMatch(diagnostic, /removal failed/);
      } else {
        assert.equal(status, 1, "persistent lock must never report successful removal");
        assert.equal(existsSync(executable), true);
        assert.equal(entries(), registration, "failed removal retains uninstall registration");
        assert.deepEqual(folderMenus(), expectedFolderMenus(install), "failed removal keeps the folder menus");
        assert.match(diagnostic, /removal failed/);
        // The lock holder is gone. The registered installation can now be removed normally.
        assert.equal(spawnSync(uninstaller, ["/S", ...args], { timeout: 60_000 }).status, 0);
        assert.equal(existsSync(executable), false);
        assert.equal(entries(), "");
      }
    } finally {
      if (child.exitCode === null) spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
      await completed;
    }
  }
});

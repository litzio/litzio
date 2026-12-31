import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import type { UpdateState } from "../../editor/shared/desktop-bridge.ts";
import { packageConfiguration, updateChannelOf } from "../scripts/package.ts";
import { bundledChanges, releaseChanges } from "../scripts/release-changes.ts";
import { readPreferences, versionChange, writePreferences } from "../src/preferences.ts";
import { CHECK_INTERVAL_MS, FIRST_CHECK_DELAY_MS, offerFor, parseChannel, releaseIdentity, releaseNotesUrl, RETRY_INTERVAL_MS } from "../src/update-policy.ts";
import { UpdateController, type UpdaterPort } from "../src/updates.ts";

test("a channel offers only newer versions; Stable never a prerelease", () => {
  const cases: [string, "stable" | "beta", string, string | null][] = [
    ["0.2.0", "stable", "0.3.0", "0.3.0"],
    ["0.2.0", "stable", "0.3.0-beta.1", null],
    ["0.2.0", "beta", "0.3.0-beta.1", "0.3.0-beta.1"],
    ["0.3.0-beta.1", "beta", "0.3.0-beta.2", "0.3.0-beta.2"],
    ["0.3.0-beta.2", "beta", "0.3.0", "0.3.0"],
    ["0.3.0-beta.2", "stable", "0.3.0", "0.3.0"],
    ["0.3.0-beta.2", "stable", "0.2.0", null],
    ["0.3.0", "beta", "0.3.0", null],
    ["0.3.0", "beta", "0.3.0-beta.9", null],
    ["0.2.0", "beta", "0.3.0-alpha.1", null],
    ["0.2.0", "beta", "not-a-version", null],
  ];
  for (const [installed, channel, candidate, expected] of cases) {
    assert.equal(offerFor(installed, channel, candidate)?.version ?? null, expected, `${installed} ${channel} ${candidate}`);
  }
  assert.deepEqual(offerFor("0.2.0", "beta", "0.3.0-beta.1"), { version: "0.3.0-beta.1", prerelease: true });
});

test("release tags name the app version and are Stable or Beta only", () => {
  assert.deepEqual(releaseIdentity("v0.2.0", "0.2.0"), { tag: "v0.2.0", version: "0.2.0", channel: "stable" });
  assert.deepEqual(releaseIdentity("v0.3.0-beta.2", "0.3.0-beta.2"), { tag: "v0.3.0-beta.2", version: "0.3.0-beta.2", channel: "beta" });
  for (const tag of ["0.2.0", "v0.2", "v0.3.0-rc.1", "v0.3.0-beta", "v0.3.0-beta.1+build", "v01.2.3", "v0.2.0 "]) {
    assert.throws(() => releaseIdentity(tag, tag.replace(/^v/, "")), /is not vMAJOR/, tag);
  }
  assert.throws(() => releaseIdentity("v0.2.1", "0.2.0"), /does not match the app version 0.2.0/);
});

test("packaging names the update metadata by channel and requires signing for releases", () => {
  assert.equal(updateChannelOf("0.2.0"), "latest");
  assert.equal(updateChannelOf("0.3.0-beta.1"), "beta");
  assert.throws(() => updateChannelOf("0.3.0-rc.1"), /neither Stable nor Beta/);
  const local = packageConfiguration("0.3.0-beta.1", false);
  assert.equal(local.forceCodeSigning, false);
  assert.deepEqual(local.publish, [{ provider: "github", owner: "litzio", repo: "litzio", channel: "beta" }]);
  assert.equal(packageConfiguration("0.3.0", true).forceCodeSigning, true);
  assert.equal(local.appId, "io.github.litzio.litzio");
  assert.deepEqual([local.nsis?.oneClick, local.nsis?.perMachine], [true, false]);
});

test("release notes links stay on the repository's releases", () => {
  assert.equal(releaseNotesUrl("0.3.0-beta.1"), "https://github.com/litzio/litzio/releases/tag/v0.3.0-beta.1");
  assert.equal(releaseNotesUrl(), "https://github.com/litzio/litzio/releases");
  assert.equal(releaseNotesUrl("../../evil"), "https://github.com/litzio/litzio/releases");
});

test("Desktop builds embed only the prepared Korean changes, including before publication", () => {
  const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
  assert.ok(bundledChanges(version, version));
  const example = bundledChanges("0.0.7-beta.1", "0.0.7-beta.1");
  assert.match(example, /^### 다시 불러오기 전에/);
  assert.match(example, /스킬 폴더 변경을 잠시 막으면/);
  assert.doesNotMatch(example, /SmartScreen|정식판에서|검증 경로/);
  assert.equal(bundledChanges("0.1.0-beta.2", "0.0.7-beta.1"), "");
  const start = "<!-- changes:start -->", end = "<!-- changes:end -->";
  const record = (body: string, title = "한국어 Release 본문 초안") =>
    `## ${title}\r\n설치 전 안내\r\n${body}\r\n채널 안내\r\n## 검증 경로\r\n`;
  for (const title of ["한국어 Release 본문 초안", "게시한 한국어 Release 본문", "한국어 Release 본문"]) {
    assert.equal(releaseChanges("0.2.0", record(`${start}\r\n${example}\r\n${end}`, title)), example);
  }
  for (const invalid of ["", start + end, end + example + start, start + example, start + example + end + end,
    start + example + "\n## 검증 경로\n" + end]) {
    assert.throws(() => releaseChanges("0.2.0", record(invalid)), /Missing or ambiguous/);
  }
});

test("a fresh install establishes a baseline, an NSIS upgrade from an untracked release still opens once", t => {
  const folder = mkdtempSync(path.join(os.tmpdir(), "litzio-version-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const beta = "0.2.0-beta.1";
  assert.ok(versionChange(folder, beta, true));
  // Cancelling boot loses NSIS's launch argument, before an Editor can acknowledge it.
  const resumed = versionChange(folder, beta, false);
  assert.ok(resumed, "the next ordinary launch still owes the user the update");
  resumed();
  assert.equal(versionChange(folder, beta, true), undefined);
  assert.equal(versionChange(folder, beta, false), undefined);
  assert.ok(versionChange(folder, "0.2.0", false), "unseen update remains pending");
  versionChange(folder, "0.2.0", false)!();
  assert.equal(versionChange(folder, beta, false), undefined);
  assert.equal(versionChange(folder, "0.2.0", true), undefined);
  rmSync(path.join(folder, "last-version"));
  assert.equal(versionChange(folder, beta, false), undefined);
  assert.ok(versionChange(folder, "0.2.0-beta.2", false));
});

test("preferences follow the installed channel by default and preserve a saved choice across versions", () => {
  const folder = mkdtempSync(path.join(os.tmpdir(), "litzio-preferences-"));
  try {
    const file = path.join(folder, "preferences.json");
    const installs = [["0.0.1", "stable"], ["0.0.1-beta.1", "beta"]] as const;
    for (const [version, channel] of installs) {
      rmSync(file, { force: true });
      assert.deepEqual(readPreferences(file, version), { channel, backgroundNoticeShown: false }, `first launch of ${version}`);
      writeFileSync(file, "{ not json");
      assert.deepEqual(readPreferences(file, version), { channel, backgroundNoticeShown: false }, `damaged preferences on ${version}`);
      writeFileSync(file, JSON.stringify({ channel: "nightly" }));
      assert.deepEqual(readPreferences(file, version), { channel, backgroundNoticeShown: false }, `invalid channel on ${version}`);
      writeFileSync(file, JSON.stringify({ seenUpdate: "0.0.1-beta.2" }));
      assert.deepEqual(readPreferences(file, version), { channel, backgroundNoticeShown: false }, `an earlier version's preferences without a channel on ${version}`);
    }
    for (const channel of ["stable", "beta"] as const) {
      writePreferences(file, { channel, backgroundNoticeShown: true });
      for (const [version] of installs) {
        assert.deepEqual(readPreferences(file, version), { channel, backgroundNoticeShown: true }, `saved ${channel} on ${version}`);
      }
    }
    assert.equal(parseChannel("beta"), "beta");
    assert.equal(parseChannel(undefined), "stable");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

/** A stand-in for electron-updater with scripted results, for the controller's own transitions. */
type Check = () => Promise<{ isUpdateAvailable: boolean; updateInfo: { version: string } }>;
const offers = (version: string): Check => async () => ({ isUpdateAvailable: true, updateInfo: { version } });
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  return { promise: new Promise<T>((done) => { resolve = done; }), resolve };
}
const offline: Check = async () => { throw new Error("offline"); };

/** Answers each check from `results`; a download gives the last version found unless `downloads` says otherwise. */
function fakeUpdater(results: Check[], downloads: (() => Promise<unknown>)[] = []) {
  const listeners: Record<string, ((value: never) => void)[]> = {};
  const calls = { downloads: [] as string[], installs: [] as [boolean | undefined, boolean | undefined][] };
  const emit = (event: string, value: unknown) => { for (const listener of listeners[event] ?? []) listener(value as never); };
  let found = "";
  const updater = {
    channel: null as string | null, allowPrerelease: false, allowDowngrade: false, autoDownload: true, autoInstallOnAppQuit: true, autoRunAppAfterInstall: false,
    disableWebInstaller: false, fullChangelog: false,
    async checkForUpdates() {
      const result = await results.shift()!();
      found = result.updateInfo.version;
      return result;
    },
    async downloadUpdate() {
      const version = found;
      calls.downloads.push(version);
      emit("download-progress", { percent: 50, transferred: 5, total: 10 });
      await downloads.shift()?.();
      emit("update-downloaded", { version });
      return [];
    },
    quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean) { calls.installs.push([isSilent, isForceRunAfter]); },
    on(event: string, listener: (value: never) => void) { (listeners[event] ??= []).push(listener); },
  };
  return { updater: updater as unknown as UpdaterPort, calls };
}

/** Holds the one scheduled run, as the real clock does; `fire` is that moment arriving. */
function timers() {
  const scheduled: number[] = [];
  let next: (() => void) | undefined;
  return { scheduled, set: (run: () => void, ms: number) => { next = run; return scheduled.push(ms); }, clear: () => { next = undefined; },
    async fire() { const run = next; next = undefined; run?.(); await setImmediate(); } };
}

test("checks are scheduled after launch, every interval, and sooner after a failure", async () => {
  const clock = timers();
  const { updater } = fakeUpdater([offline, async () => ({ isUpdateAvailable: false, updateInfo: { version: "0.2.0" } })]);
  const controller = new UpdateController(updater, { installed: "0.2.0", channel: "stable", emit() {}, saveChannel() {}, timers: clock });
  controller.start();
  await controller.check();
  await controller.check();
  assert.deepEqual(clock.scheduled, [FIRST_CHECK_DELAY_MS, RETRY_INTERVAL_MS, CHECK_INTERVAL_MS]);
  assert.ok(CHECK_INTERVAL_MS >= 60 * 60 * 1000, "GitHub is not polled more than hourly");
});

test("a check downloads the version it offers, and only an allowed restart installs it", async () => {
  const states: UpdateState[] = [];
  const { updater, calls } = fakeUpdater([offers("0.3.0")]);
  const controller = new UpdateController(updater, { installed: "0.2.0", channel: "stable", emit: (state) => states.push(state), saveChannel() {}, timers: timers() });
  controller.finishInstall();
  assert.equal(controller.beginInstall(), null, "nothing is installed before a download");
  await controller.check();
  await setImmediate();
  assert.deepEqual(calls.downloads, ["0.3.0"]);
  assert.deepEqual(states.find((state) => state.phase === "downloading" && state.percent === 50), { phase: "downloading", version: "0.3.0", prerelease: false, percent: 50, transferred: 5, total: 10 });
  assert.equal(controller.state.phase, "downloaded");
  await controller.check();
  assert.equal(controller.state.phase, "downloaded", "a later check does not replace a downloaded update");
  controller.finishInstall();
  assert.deepEqual(calls.installs, [], "a downloaded update waits for the restart the Editor allows");
  assert.deepEqual(controller.beginInstall(), { version: "0.3.0", prerelease: false });
  controller.cancelInstall();
  assert.equal(controller.state.phase, "downloaded", "a refused restart keeps the update");
  controller.beginInstall();
  controller.finishInstall();
  assert.deepEqual(calls.installs, [[false, true]]);
  await assert.rejects(controller.setChannel("beta"), /after the current update finishes/);
});

test("a version the channel does not offer is never downloaded", async () => {
  const { updater, calls } = fakeUpdater([offers("0.3.0-beta.1"), offers("0.1.0")]);
  const controller = new UpdateController(updater, { installed: "0.2.0", channel: "stable", emit() {}, saveChannel() {}, timers: timers() });
  for (const latest of ["0.3.0-beta.1", "0.1.0"]) {
    await controller.check();
    await setImmediate();
    assert.deepEqual(controller.state, { phase: "up-to-date", latest });
  }
  assert.deepEqual(calls.downloads, []);
});

test("a channel change drops the check of the previous channel and answers before its own download ends", async () => {
  const earlier = deferred<Awaited<ReturnType<Check>>>(), download = deferred();
  const { updater, calls } = fakeUpdater([() => earlier.promise, offers("0.2.1")], [() => download.promise]);
  const controller = new UpdateController(updater, { installed: "0.2.0", channel: "beta", emit() {}, saveChannel() {}, timers: timers() });
  void controller.check();
  const changed = controller.setChannel("stable");
  earlier.resolve({ isUpdateAvailable: true, updateInfo: { version: "0.3.0" } });
  await changed;
  await setImmediate();
  assert.deepEqual(calls.downloads, ["0.2.1"], "the version found for the previous channel is not downloaded");
  assert.equal(controller.state.phase, "downloading");
  await assert.rejects(controller.setChannel("beta"), /after the current update finishes/);
  download.resolve();
  await setImmediate();
  assert.equal(controller.state.phase, "downloaded");
});

test("a failed download keeps its version named, checks again sooner and then downloads again", async () => {
  const states: UpdateState[] = [];
  const clock = timers();
  const { updater, calls } = fakeUpdater([offers("0.3.0"), offline, offers("0.3.0"), offers("0.3.0")], [offline, offline]);
  const controller = new UpdateController(updater, { installed: "0.2.0", channel: "stable", emit: (state) => states.push(state), saveChannel() {}, timers: clock });
  const update = { version: "0.3.0", prerelease: false };
  await controller.check();
  await setImmediate();
  assert.deepEqual(controller.state, { phase: "error", message: "offline", during: "download", update });
  assert.equal(controller.beginInstall(), null);
  states.length = 0;
  await clock.fire();
  assert.deepEqual(states, [{ phase: "checking", update }, { phase: "error", message: "offline", during: "check", update }]);
  await clock.fire();
  assert.deepEqual(controller.state, { phase: "error", message: "offline", during: "download", update });
  assert.deepEqual(clock.scheduled, [CHECK_INTERVAL_MS, RETRY_INTERVAL_MS, RETRY_INTERVAL_MS, CHECK_INTERVAL_MS, RETRY_INTERVAL_MS]);
  states.length = 0;
  await controller.download();
  assert.ok(states.slice(0, -1).every((state) => state.phase === "downloading" && state.retry), "a repeated download says so while it runs");
  assert.deepEqual(controller.state, { phase: "downloaded", ...update });
  assert.deepEqual(calls.downloads, ["0.3.0", "0.3.0", "0.3.0"]);
});

test("a development run reports that updates run in the installed app", async () => {
  const { updater } = fakeUpdater([]);
  const clock = timers();
  const controller = new UpdateController(updater, { installed: "0.2.0", channel: "stable", unsupported: "Updates run in the installed app.", emit() {}, saveChannel() {}, timers: clock });
  controller.start();
  await controller.check();
  assert.deepEqual(clock.scheduled, []);
  assert.deepEqual(controller.state, { phase: "error", message: "Updates run in the installed app.", during: "check" });
});

test("a failed channel preference write keeps the previous channel", async () => {
  const { updater } = fakeUpdater([]);
  const controller = new UpdateController(updater, { installed: "0.2.0", channel: "stable", emit() {},
    saveChannel() { throw new Error("disk full"); }, timers: timers() });
  await assert.rejects(controller.setChannel("beta"), /disk full/);
  assert.equal(controller.channel, "stable");
  assert.equal(updater.channel, "latest");
});

test("a cached download must pass verification before it becomes installable", async () => {
  const { updater } = fakeUpdater([offers("0.3.0")]);
  const controller = new UpdateController(updater, { installed: "0.2.0", channel: "stable", emit() {}, saveChannel() {}, timers: timers(),
    async verifyDownloaded() { throw new Error("signature publisher does not match"); } });
  await controller.check();
  await setImmediate();
  assert.equal(controller.state.phase, "error");
  assert.equal(controller.beginInstall(), null);
  assert.match(controller.state.phase === "error" ? controller.state.message : "", /signature publisher/);
});

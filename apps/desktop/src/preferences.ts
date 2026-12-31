// App preferences in the user data folder: updates and the close-to-tray explanation.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import semver from "semver";
import type { ReleaseChannel } from "../../editor/shared/desktop-bridge.ts";

export type Preferences = {
  channel: ReleaseChannel;
  /** The first close-to-tray explanation has been displayed in this app profile. */
  backgroundNoticeShown: boolean;
};

/** Use the installed version's channel unless a valid user choice has been saved. */
export function readPreferences(file: string, installedVersion: string): Preferences {
  const defaults: Preferences = {
    channel: semver.prerelease(installedVersion)?.[0] === "beta" ? "beta" : "stable",
    backgroundNoticeShown: false,
  };
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return defaults;
  }
  const record = typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
  return {
    channel: record.channel === "stable" || record.channel === "beta" ? record.channel : defaults.channel,
    backgroundNoticeShown: record.backgroundNoticeShown === true,
  };
}

/** Written beside the file and renamed over it, so an interrupted write leaves the previous preferences. */
export function writePreferences(file: string, preferences: Preferences): void {
  writeProfileFile(file, JSON.stringify(preferences, null, 2));
}

function writeProfileFile(file: string, value: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${value}\n`, "utf8");
  renameSync(temporary, file);
}

/** Keep the highest acknowledged version independent of the user's update settings.
 * NSIS supplies --updated even when the previous installation had no version record. */
export function versionChange(directory: string, version: string, updated: boolean) {
  const file = path.join(directory, "last-version");
  let previous: string | undefined;
  try {
    previous = readFileSync(file, "utf8").trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const remember = () => writeProfileFile(file, version);
  if (previous === "pending") return remember;
  if (previous && semver.valid(previous)) return semver.gt(version, previous) ? remember : undefined;
  if (updated) {
    // The previous release recorded nothing. Preserve the one-shot NSIS signal if
    // boot is cancelled. Later upgrades already have a lower version to compare.
    writeProfileFile(file, "pending");
    return remember;
  }
  remember();
}

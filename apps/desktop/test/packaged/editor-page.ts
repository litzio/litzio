import { expect, type ElectronApplication, type Page } from "@playwright/test";
import { DESKTOP_ENTRY } from "../../../editor/shared/desktop-origin.ts";

/** Window creation can precede navigation, and either renderer can finish loading first. */
export async function editorPage(app: ElectronApplication): Promise<Page> {
  let page: Page | undefined;
  await expect.poll(() => {
    page = app.windows().find(candidate => candidate.url() === DESKTOP_ENTRY);
    return !!page;
  }, { timeout: 30_000 }).toBe(true);
  return page!;
}

/** Match the most recent launch, including public builds that logged only "window shown". */
export function editorShown(log: string, version: string) {
  const launch = log.split(/^\S+ starting /m).at(-1)!;
  return launch.startsWith(version + "\n") && launch.includes(` started ${version} (`) &&
    /^\S+ window shown(?: after \d+ms)?$/m.test(launch);
}

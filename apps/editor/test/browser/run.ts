import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { prepareBrowserFixtures, REPOSITORY_ROOT } from "./fixtures.ts";
import { HTTP_SCENARIOS, selectBrowserScenarios, STABLE_SCENARIOS } from "./scenarios.ts";
import { browserHostEnvironment, ownedBrowserDirectory } from "./host-environment.ts";
import { brand } from "../../../../brand.ts";
import { LOCAL_FILE_ACCESS } from "../../server/file-access.ts";
import { PluginSources } from "../../server/plugins/plugin-sources.ts";

function cleanupOnExit(cleanup: () => void) {
  process.once("exit", () => {
    try { cleanup(); }
    catch (error) { console.error(error); process.exitCode ||= 1; }
  });
}

try {
  const { scenarios, screenshots, shard } = selectBrowserScenarios(process.argv.slice(2));
  const host = browserHostEnvironment(process.env);
  cleanupOnExit(host.cleanup);
  Object.assign(process.env, host.env);
  const scratch = ownedBrowserDirectory("litzio-file-actions-");
  cleanupOnExit(scratch.cleanup);
  process.env.LITZIO_BROWSER_RUN_DIR = scratch.directory;
  if (scenarios.some(name => HTTP_SCENARIOS.includes(name))) {
    if (!process.env.LITZIO_BROWSER_URL && !existsSync(path.join(REPOSITORY_ROOT, "packages/cli/dist/cli.mjs"))) {
      throw new Error("Build the production HTTP Host first: pnpm --filter @litzio/cli build");
    }
    process.env.LITZIO_BROWSER_HOST = "http";
    prepareBrowserFixtures();
    if (scenarios.includes("http-plugins")) {
      if (!process.env.LITZIO_BROWSER_URL && brand.defaultPluginSource) {
        // Keep the folder and web scenarios offline except for their own local fixtures.
        const registry = new PluginSources(host.env.LITZIO_PLUGINS_SETTINGS_FILE + ".sources",
          LOCAL_FILE_ACCESS, () => {}, brand.defaultPluginSource);
        await registry.remove(brand.defaultPluginSource);
      }
      if (process.env.LITZIO_BROWSER_CATALOG_UNC === "1") {
        const catalog = path.join(scratch.directory, "plugin-catalog");
        mkdirSync(catalog);
        process.env.LITZIO_BROWSER_CATALOG_DIR = catalog;
      } else {
        // Keep the package suite's two allowed roots. Only the standalone
        // loopback probe needs to add a UNC spelling to the Host roots.
        const catalog = ownedBrowserDirectory("plugin-catalog-", path.join(REPOSITORY_ROOT, "tmp", "http-host-a"));
        cleanupOnExit(catalog.cleanup);
        process.env.LITZIO_BROWSER_CATALOG_DIR = catalog.directory;
      }
    }
  }
  const unknown = scenarios.filter(name => !existsSync(path.join(REPOSITORY_ROOT, "apps/editor/test", `${name}.browser.js`)));
  if (unknown.length) throw new Error(`Unknown scenario: ${unknown.join(", ")}\nStable: ${STABLE_SCENARIOS.join(", ")}`);
  if (shard) console.log(`Browser shard ${shard}: ${scenarios.length} scenarios\n${scenarios.join(", ")}`);
  const require = createRequire(import.meta.url);
  const cli = require.resolve("@playwright/test/cli");
  process.env.LITZIO_BROWSER_SCENARIOS = JSON.stringify(scenarios);
  process.env.LITZIO_BROWSER_SCREENSHOTS = String(screenshots);
  process.argv = [process.execPath, cli, "test", "--config", path.join(REPOSITORY_ROOT, "apps/editor/test/browser/playwright.config.ts")];
  process.once("exit", code => {
    const log = process.env.LITZIO_BROWSER_SERVER_LOG;
    if (code && log && existsSync(log)) console.error(readFileSync(log, "utf8"));
  });
  // The exported CLI bin owns asynchronous completion, process signals and teardown.
  await import(pathToFileURL(cli).href);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}

// Stage main/preload/sample in build/app and the shared CLI/Editor distribution in build/cli.
// Neither needs node_modules or Vite at runtime.
// LITZIO_REQUIRE_SIGNED_UPDATES=1 (release builds) makes the app refuse updates it cannot verify.
// Runtime libraries (electron-updater, semver) are bundled here, so they are devDependencies and
// electron-builder copies no node_modules into the app.
import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { collectPackages, packageNotices } from "../../../scripts/third-party-notices.ts";
import { lucideShapes } from "../../../scripts/lucide-shapes.ts";
import { brand } from "../../../brand.ts";
import { bundledChanges } from "./release-changes.ts";

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = path.resolve(desktop, "../..");
const stage = path.join(desktop, "build", "app");
const manifest = JSON.parse(readFileSync(path.join(desktop, "package.json"), "utf8")) as {
  version: string; license: string;
};

/** The app version: package.json's, or LITZIO_TEST_VERSION for the update test's builds only. */
export function appVersion(): string {
  const override = process.env.LITZIO_TEST_VERSION;
  if (!override) return manifest.version;
  if (process.env.LITZIO_RELEASE === "1") throw new Error("LITZIO_TEST_VERSION cannot be used for a release build");
  return override;
}

export async function buildDesktop(): Promise<string> {
  const changes = bundledChanges(appVersion(), manifest.version);
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });

  execSync("pnpm --filter @litzio/cli build", { cwd: repo, stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, LITZIO_CLI_DESKTOP_VERSION: appVersion() } });
  const cliBuild = path.join(repo, "packages", "cli", "dist");
  const editorBuild = path.join(cliBuild, "editor");
  if (!existsSync(path.join(cliBuild, "plugin-sdk.mjs"))) throw new Error("The CLI build has no Host SDK runtime");
  if (!existsSync(path.join(editorBuild, "index.html"))) throw new Error("The Editor build has no index.html");
  // Independent app-owned UI; the CLI still serves its own browser copy.
  cpSync(editorBuild, path.join(stage, "ui"), { recursive: true });
  const ui = path.join(stage, "ui");
  for (const file of ["boot.html", "boot.css"]) cpSync(path.join(desktop, "src", file), path.join(ui, file));
  cpSync(path.join(repo, "apps/editor/src/styles/tokens.css"), path.join(ui, "tokens.css"));
  cpSync(path.join(repo, brand.icons.svg), path.join(ui, "boot.svg"));
  cpSync(path.join(repo, brand.icons.darkSvg), path.join(ui, "boot-dark.svg"));
  const stagedCli = path.join(desktop, "build", "cli");
  rmSync(stagedCli, { recursive: true, force: true });
  cpSync(cliBuild, stagedCli, { recursive: true });
  // Runtime window icon (also used by the development Electron shell).
  cpSync(path.join(repo, brand.icons.ico), path.join(stage, "icon.ico"));
  const library = await lucideShapes(path.join(repo, "apps/editor/node_modules/lucide-react/dist/esm"));
  writeFileSync(path.join(stage, "lucide.json"), JSON.stringify(library));
  cpSync(path.join(desktop, "installer/explorer-files.ps1"), path.join(desktop, "build/explorer-files.ps1"));
  const installer = readFileSync(path.join(desktop, "installer/cli.nsh"), "utf8")
    .replaceAll("@EXECUTABLE@", brand.executableName).replaceAll("@PRODUCT@", brand.name.en).replaceAll("@CLI_FOLDER@", brand.folders.cli)
    .replaceAll("@DATA_FOLDER@", brand.folders.desktopData).replaceAll("@SHARED_FOLDER@", brand.folders.shared)
    // A single & would mark a keyboard shortcut in the Explorer menu.
    .replaceAll("@APP_ID@", brand.appId).replaceAll("@MENU_KO@", brand.name.ko.replaceAll("&", "&&")).replaceAll("@MENU_EN@", brand.name.en.replaceAll("&", "&&"));
  writeFileSync(path.join(desktop, "build/cli.nsh"), installer);

  const requireSigned = process.env.LITZIO_REQUIRE_SIGNED_UPDATES === "1";
  const main = await build({
    absWorkingDir: repo, metafile: true,
    entryPoints: [path.join(desktop, "src", "main.ts")],
    outfile: path.join(stage, "main.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    external: ["electron"],
    define: { __LITZIO_REQUIRE_SIGNED_UPDATES__: String(requireSigned), __LITZIO_CHANGES__: JSON.stringify(changes) },
    // Bundled CommonJS dependencies (electron-updater) load `electron` and Node modules with require.
    banner: { js: 'import { createRequire as __litzioCreateRequire } from "node:module"; const require = __litzioCreateRequire(import.meta.url);' },
    legalComments: "none",
    logLevel: "warning",
  });
  writeFileSync(path.join(stage, "THIRD_PARTY_LICENSES.txt"), packageNotices(collectPackages(Object.keys(main.metafile.inputs).map(input => path.resolve(repo, input)))));
  // A sandboxed preload is a CommonJS script that can load only `electron`.
  await build({
    entryPoints: ["preload", "boot-preload"].map(name => path.join(desktop, "src", name + ".ts")),
    outdir: stage, outExtension: { ".js": ".cjs" },
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    external: ["electron"],
    logLevel: "warning",
  });
  await build({
    entryPoints: [path.join(desktop, "src", "uninstall-cli.ts")],
    outfile: path.join(desktop, "build", "uninstall-cli.cjs"),
    bundle: true, platform: "node", format: "cjs", target: "node24", logLevel: "warning",
  });
  await build({
    entryPoints: [path.join(desktop, "src", "prepare-installation.ts")],
    outfile: path.join(desktop, "build", "prepare-installation.cjs"),
    bundle: true, platform: "node", format: "cjs", target: "node24", logLevel: "warning",
  });
  await build({
    entryPoints: [path.join(desktop, "src", "reset-helper.ts")], outfile: path.join(desktop, "build", "reset-helper.cjs"),
    bundle: true, platform: "node", format: "cjs", target: "node24", logLevel: "warning",
  });

  cpSync(path.join(repo, "apps", "editor", "samples"), path.join(stage, "sample"), { recursive: true });
  // App/package identity decides the installer directory and updater cache, independently of UI names.
  writeFileSync(path.join(stage, "package.json"), `${JSON.stringify({
    name: brand.appName,
    productName: brand.name.en,
    version: appVersion(),
    description: `${brand.name.en} desktop editor`,
    author: `${brand.name.en} contributors`,
    license: manifest.license,
    type: "module",
    main: "main.mjs",
  }, null, 2)}\n`);
  console.log(`staged ${brand.name.en} ${appVersion()} in ${path.relative(repo, stage)}${requireSigned ? " (signed updates required)" : ""}`);
  return stage;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildDesktop();

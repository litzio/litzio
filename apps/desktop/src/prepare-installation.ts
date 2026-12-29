// NSIS invokes this before replacement/removal, independently of optional CLI cleanup.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { brand } from "../../../brand.ts";
import { installationPort, prepareInstallation } from "./installation-lifecycle.ts";

if (process.platform !== "win32" || process.argv[2] !== "--prepare-installation") throw new Error("Windows installer entry point only.");

function log(message: string) {
  if (!process.env.APPDATA) return;
  try {
    const directory = path.join(process.env.APPDATA, brand.folders.desktopData, "logs");
    mkdirSync(directory, { recursive: true });
    appendFileSync(path.join(directory, "desktop.log"), `${new Date().toISOString()} installer: ${message}\n`);
  } catch { /* Diagnostics never decide installation or removal. */ }
}

async function run() {
  const result = await prepareInstallation(installationPort(process.execPath, log));
  if (result === "records-retained" && process.argv[3]) writeFileSync(process.argv[3], result, "utf16le");
}

void run().catch(error => {
  process.exitCode = 1;
  log(error.message);
  if (process.argv[3]) writeFileSync(process.argv[3], `${error.message}\r\n`, "utf16le");
});

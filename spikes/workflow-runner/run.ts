import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startHttpHost } from "../../apps/editor/server/http-host.ts";
import { isolatedHostEnvironment } from "../../test/helpers/isolated-host-environment.ts";

const runName = process.argv[2] ?? "demo";
if (!/^[a-z0-9][a-z0-9-]*$/.test(runName)) throw new Error("Use a short lowercase run name.");
const checkout = fileURLToPath(new URL("../../", import.meta.url));
const root = path.join(checkout, "tmp", "workflow-spike", runName);
const inbox = path.join(root, "inbox");
mkdirSync(inbox, { recursive: true });
const flow = path.join(root, "flow.json");
if (!existsSync(flow)) copyFileSync(new URL("./flow.json", import.meta.url), flow);
const manual = path.join(inbox, "manual.wav");
if (!existsSync(manual)) writeFileSync(manual, "Synthetic placeholder. No audio is decoded.\n");
Object.assign(process.env, isolatedHostEnvironment(root), { LITZIO_WORKFLOW_SPIKE_FILE: flow });
const host = await startHttpHost({
  roots: [root], port: Number(process.argv[3] ?? 0),
  editorDir: path.join(checkout, "apps", "editor", "dist"),
  log: message => console.log(message),
});
console.log(JSON.stringify({ url: host.url, pid: process.pid }));
let closing: Promise<void> | undefined;
const close = () => closing ??= host.close().finally(() => process.stdin.pause());
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => void close().catch(console.error));
process.stdin.once("data", () => void close().catch(console.error));

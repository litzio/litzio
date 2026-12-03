import "./screen-binary.ts";
import { inside } from "../file-access.ts";
import { buildSync } from "esbuild";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { validateManifest } from "@litzio/plugin-sdk";

export const screenBundlePath = (entry: string) => entry.replace(/\.[^.]+$/, ".bundle.js");
export const MAX_SCREEN_BUNDLE_BYTES = 32 * 1024 * 1024;

export function screenEntries(screens: readonly { entry: string }[]): string[] {
  const entries = [...new Set(screens.map(screen => screen.entry))];
  if (entries.length < 2) return entries;
  const normalize = (file: string) => path.posix.normalize(file.replaceAll("\\", "/")).toLowerCase();
  const inputs = new Set(entries.map(normalize));
  const outputs = entries.map(entry => normalize(screenBundlePath(entry)));
  if (new Set(outputs).size !== entries.length || outputs.some(file => inputs.has(file))) {
    throw compileError("Screen entries must have distinct bundle paths that do not overlap screen sources");
  }
  return entries;
}
// Sync esbuild IPC (ESBUILD_WORKER_THREADS=0) carries output JS plus metafile JSON and protocol framing;
// 64 MiB leaves 32 MiB of headroom above MAX_SCREEN_BUNDLE_BYTES so valid bundles never hit ENOBUFS.
const ESBUILD_SYNC_BUFFER_BYTES = 64 * 1024 * 1024;

const formatBytes = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MiB (${bytes} bytes)`;
const compileError = (message: string, loc?: { file: string; line: number; column: number }) =>
  Object.assign(new Error(message), { name: "ScreenCompileError", loc });

export function compileScreen(directory: string, entry: string, authoring = false, maxBytes = MAX_SCREEN_BUNDLE_BYTES): string {
  const root = realpathSync(directory);
  const bundled = path.resolve(root, screenBundlePath(entry));
  const file = realpathSync(!authoring && existsSync(bundled) ? bundled : path.resolve(root, entry));
  if (!inside(root, file)) throw new Error("Screen entry must stay inside plugin folder");
  const target = path.relative(root, file).replaceAll("\\", "/");
  let result: ReturnType<typeof buildSync>;
  const hadBuffer = Object.hasOwn(process.env, "ESBUILD_MAX_BUFFER");
  const previousBuffer = process.env.ESBUILD_MAX_BUFFER;
  const parsedBuffer = Number(previousBuffer);
  const bufferLimit = Number.isFinite(parsedBuffer) && parsedBuffer > 0 ? parsedBuffer : ESBUILD_SYNC_BUFFER_BYTES;
  // Scope ESBUILD_MAX_BUFFER strictly to this buildSync call so child processes never inherit it.
  if (!Number.isFinite(parsedBuffer) || parsedBuffer <= 0) {
    process.env.ESBUILD_MAX_BUFFER = String(ESBUILD_SYNC_BUFFER_BYTES);
  }
  try {
    result = buildSync({
      entryPoints: [file],
      bundle: true,
      write: false,
      minify: true,
      format: authoring ? "esm" : "cjs",
      external: ["react", "react/jsx-runtime", "react-dom"],
      conditions: ["module", "production"],
      loader: { ".css": "text" },
      platform: "browser",
      target: "es2022",
      jsx: "transform",
      jsxFactory: "React.createElement",
      jsxFragment: "React.Fragment",
      absWorkingDir: root,
      logLevel: "silent",
      metafile: true,
    });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    const raw = error instanceof Error ? error.message : "";
    if (code === "ENOBUFS" || /\bENOBUFS\b/.test(raw)) {
      throw compileError(`${target}: Compiled screen output exceeded the ${formatBytes(bufferLimit)} compiler buffer limit`);
    }
    const first = (error as { errors?: { text: string; location?: { file: string; line: number; column: number } }[] }).errors?.[0];
    const loc = first?.location;
    throw compileError(`${loc?.file ?? entry}${loc ? `:${loc.line}:${loc.column + 1}` : ""}: ${first?.text ?? (raw || "Screen compilation failed")}`, loc);
  } finally {
    if (hadBuffer) process.env.ESBUILD_MAX_BUFFER = previousBuffer;
    else delete process.env.ESBUILD_MAX_BUFFER;
  }
  // No npm modules, external imports, or files outside this artifact.
  for (const name of Object.keys(result.metafile!.inputs)) {
    const input = realpathSync(path.resolve(root, name));
    const relative = path.relative(root, input);
    if (!inside(root, input) || !authoring && relative.split(path.sep).includes("node_modules")) throw new Error("Screen imports must be local plugin files; npm packages are unsupported");
  }
  if (Object.values(result.metafile!.outputs).some(output => output.imports.some(item => !["react", "react/jsx-runtime", "react-dom"].includes(item.path)))) throw new Error("Screen external imports are unsupported");
  const output = result.outputFiles![0]!;
  const size = output.contents.byteLength;
  if (size > maxBytes) {
    throw compileError(`${target}: Compiled screen bundle is ${formatBytes(size)}, exceeding the ${formatBytes(maxBytes)} limit`);
  }
  if (authoring) return output.text;
  return `export default function(React,ReactDOM){const require=id=>{if(id==="react")return React;if(id==="react-dom")return ReactDOM;if(id==="react/jsx-runtime")return {Fragment:React.Fragment,jsx:(type,props,key)=>React.createElement(type,{...props,key}),jsxs:(type,props,key)=>React.createElement(type,{...props,key})};throw Error("Unsupported screen import "+id);};const module={exports:{}};const exports=module.exports;\n${output.text}\nreturn module.exports.default;}`;
}


/** `outsideInstalledCopies` sees each screen input and bundle output before anything is written. */
export function bundleScreens(directory: string, options: { outsideInstalledCopies?(file: string): void; preservePrepared?: boolean } = {}) {
  const manifest = JSON.parse(readFileSync(path.join(directory, "litzio-plugin.json"), "utf8"));
  const screens = manifest.screens !== undefined ? validateManifest(manifest).contributes.screens
    : manifest.screen ? [{ entry: manifest.screen }] : manifest.contributes?.screens ?? [];
  const started = Date.now();
  const files = [];
  const entries = screenEntries(screens.filter((screen: { entry?: string }) => screen.entry));
  if (!entries.length) throw new Error("No screens[].entry declared; scaffold a screen first");
  for (const entry of entries) {
    const file = screenBundlePath(entry);
    const input = path.join(directory, entry), output = path.join(directory, file);
    if (options.preservePrepared && !existsSync(input) && existsSync(output)) continue;
    options.outsideInstalledCopies?.(input);
    options.outsideInstalledCopies?.(output);
    const source = compileScreen(directory, entry, true);
    writeFileSync(path.join(directory, file), source);
    files.push({ file, bytes: Buffer.byteLength(source) });
  }
  return { files, milliseconds: Date.now() - started };
}

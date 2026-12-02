import "./screen-binary.ts";
import { inside } from "../file-access.ts";
import { buildSync } from "esbuild";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const screenBundlePath = (entry: string) => entry.replace(/\.[^.]+$/, ".bundle.js");
export const MAX_SCREEN_BUNDLE_BYTES = 32 * 1024 * 1024;
const DEFAULT_ESBUILD_BUFFER_BYTES = 16 * 1024 * 1024;

const formatBytes = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MiB (${bytes} bytes)`;
const compileError = (message: string, loc?: { file: string; line: number; column: number }) =>
  Object.assign(new Error(message), { name: "ScreenCompileError", loc });

export function compileScreen(directory: string, entry: string, authoring = false, maxBytes = MAX_SCREEN_BUNDLE_BYTES): string {
  const root = realpathSync(directory);
  const bundled = path.resolve(root, screenBundlePath(entry));
  const file = realpathSync(!authoring && existsSync(bundled) ? bundled : path.resolve(root, entry));
  if (!inside(root, file)) throw new Error("Screen entry must stay inside plugin folder");
  const target = path.relative(root, file).replaceAll("\\", "/");
  const outputDir = mkdtempSync(path.join(os.tmpdir(), "litzio-screen-"));
  const outfile = path.join(outputDir, "screen.js");
  try {
    let result: ReturnType<typeof buildSync>;
    try {
      // Write to a temporary file so packaged sync builds (ESBUILD_WORKER_THREADS=0)
      // do not stream the full bundle through execFileSync's 16 MiB stdout buffer.
      result = buildSync({
        entryPoints: [file],
        bundle: true,
        write: true,
        outfile,
        minify: true,
        format: authoring ? "esm" : "cjs",
        external: ["react", "react/jsx-runtime", "react-dom"],
        conditions: ["production"],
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
        const inputBytes = statSync(file).size;
        const bufferLimit = Number(process.env.ESBUILD_MAX_BUFFER) || DEFAULT_ESBUILD_BUFFER_BYTES;
        throw compileError(`${target}: Screen compilation exceeded the ${formatBytes(bufferLimit)} compiler buffer limit (input ${target} is ${formatBytes(inputBytes)})`);
      }
      const first = (error as { errors?: { text: string; location?: { file: string; line: number; column: number } }[] }).errors?.[0];
      const loc = first?.location;
      throw compileError(`${loc?.file ?? entry}${loc ? `:${loc.line}:${loc.column + 1}` : ""}: ${first?.text ?? (raw || "Screen compilation failed")}`, loc);
    }
    // No npm modules, external imports, or files outside this artifact.
    for (const name of Object.keys(result.metafile!.inputs)) {
      const input = realpathSync(path.resolve(root, name));
      const relative = path.relative(root, input);
      if (!inside(root, input) || !authoring && relative.split(path.sep).includes("node_modules")) throw new Error("Screen imports must be local plugin files; npm packages are unsupported");
    }
    if (Object.values(result.metafile!.outputs).some(output => output.imports.some(item => !["react", "react/jsx-runtime", "react-dom"].includes(item.path)))) throw new Error("Screen external imports are unsupported");
    const size = statSync(outfile).size;
    if (size > maxBytes) {
      throw compileError(`${target}: Compiled screen bundle is ${formatBytes(size)}, exceeding the ${formatBytes(maxBytes)} limit`);
    }
    const text = readFileSync(outfile, "utf8");
    if (authoring) return text;
    return `export default function(React,ReactDOM){const require=id=>{if(id==="react")return React;if(id==="react-dom")return ReactDOM;if(id==="react/jsx-runtime")return {Fragment:React.Fragment,jsx:(type,props,key)=>React.createElement(type,{...props,key}),jsxs:(type,props,key)=>React.createElement(type,{...props,key})};throw Error("Unsupported screen import "+id);};const module={exports:{}};const exports=module.exports;\n${text}\nreturn module.exports.default;}`;
  } finally {
    rmSync(outputDir, { recursive: true, force: true });
  }
}


/** `outsideInstalledCopies` sees each screen input and bundle output before anything is written. */
export function bundleScreens(directory: string, outsideInstalledCopies: (file: string) => void = () => {}) {
  const manifest = JSON.parse(readFileSync(path.join(directory, "litzio-plugin.json"), "utf8"));
  const started = Date.now();
  const files = [];
  for (const screen of manifest.screen ? [{entry: manifest.screen}] : manifest.contributes?.screens ?? []) if (screen.entry) {
    const file = screenBundlePath(screen.entry);
    outsideInstalledCopies(path.join(directory, screen.entry)); outsideInstalledCopies(path.join(directory, file));
    const source = compileScreen(directory, screen.entry, true);
    writeFileSync(path.join(directory, file), source);
    files.push({ file, bytes: Buffer.byteLength(source) });
  }
  if (!files.length) throw new Error("No screens[].entry declared; scaffold a screen first");
  return { files, milliseconds: Date.now() - started };
}

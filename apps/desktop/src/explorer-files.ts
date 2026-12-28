import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { repeatLog } from "../../editor/server/daemon-log.ts";
import { brand } from "../../../brand.ts";
import { fileIconSvg, rasterize, sizes, type IconLibrary } from "./file-icon.ts";
import pngIco from "./png-ico.cjs";

// A per-user default would also mask a later machine-wide installation.
const common = new Set(("md markdown txt log csv tsv json xml yaml yml html htm css js ts pdf rtf doc docx docm dot dotx " +
  "xls xlsx xlsm ppt pptx pptm odt ods odp hwp hwpx epub svg png jpg jpeg gif bmp webp ico tif tiff avif heic " +
  "mp3 wav flac m4a mp4 avi mov mkv webm zip gz rar tar 7z exe com bat cmd msi dll lnk ps1 reg ini").split(" "));
const id = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
type Action = { plugin: string; actionId: string; label: string; icon: string; extension: string; suffixes: string[]; associate: boolean };

/** Reject incomplete observations before computing removals. A missing PluginHost can return screens: []. */
export function explorerActions(result: any): Action[] | undefined {
  if (result?.fileActionsState === "loading") return;
  if (result?.receipt?.outcome !== "success" || result.fileActionsState !== "ready" || !Array.isArray(result.screens))
    throw new Error("No complete plugin list");
  const actions: Action[] = [];
  for (const screen of result.screens) {
    if (typeof screen?.plugin !== "string" || !id.test(screen.plugin) || !Array.isArray(screen.fileActions) || screen.activation)
      throw new Error("Invalid screen");
    for (const action of screen.fileActions) {
      if (typeof action?.openByDefault !== "boolean") throw new Error("Invalid default");
      if (!action.openByDefault) continue;
      const { id: actionId, label, icon, extensions } = action;
      if (typeof actionId !== "string" || !id.test(actionId) || typeof label !== "string" || !label.trim() || /[\r\n\0]/.test(label) ||
          typeof icon !== "string" || !/^[A-Z][a-zA-Z0-9]*$/.test(icon) || !Array.isArray(extensions) || !extensions.length)
        throw new Error("Invalid file action");
      const groups = new Map<string, string[]>();
      for (const suffix of extensions) {
        if (typeof suffix !== "string" || !/^(?:\.[a-z0-9]+)+$/.test(suffix)) throw new Error("Invalid extension");
        const extension = suffix.slice(suffix.lastIndexOf("."));
        groups.set(extension, [...groups.get(extension) ?? [], suffix]);
      }
      for (const [extension, suffixes] of groups) {
        actions.push({ plugin: screen.plugin, actionId, label, icon, extension, suffixes,
          associate: suffixes.includes(extension) && !common.has(extension.slice(1)) });
      }
    }
  }
  // Windows can only assign a final extension. Never pick a winner between competing defaults.
  for (const item of actions) {
    if (actions.some(other => other !== item && other.extension === item.extension && other.suffixes.includes(item.extension)))
      item.associate = false;
  }
  return actions;
}

export function explorerSync(read: () => Promise<unknown>, apply: (actions: Action[]) => Promise<void>,
  log: (message: string) => void, instanceId: () => string) {
  const failures = repeatLog(log);
  let previous: string | undefined, remaining = 0;
  let running = false, requested = false;
  return async () => {
    if (running) { requested = true; return; }
    running = true;
    try {
      do {
        requested = false;
        const source = instanceId();
        let actions: Action[] | undefined;
        try {
          actions = explorerActions(await read());
          failures.end("read");
        } catch {
          failures.report("read", "Could not read File Explorer plugin actions.");
          continue;
        }
        if (!actions || source !== instanceId()) continue;
        const key = JSON.stringify([source, actions]);
        if (key !== previous) { previous = key; remaining = 3; }
        if (!remaining) continue;
        remaining--;
        try {
          await apply(actions);
          remaining = 0;
        } catch { log("Could not synchronize File Explorer plugin actions."); }
      } while (requested);
    } finally { running = false; }
  };
}

export async function registerExplorerFiles(actions: Action[], contents: Electron.WebContents, appRoot: string, current: () => boolean, log: (message: string) => void) {
  const icons: Record<string, { hash: string; bytes: string }> = {};
  const names = new Set(actions.filter(item => item.associate).map(item => item.icon));
  if (names.size) {
    const library = readFile(path.join(appRoot, "lucide.json"), "utf8").then(json => JSON.parse(json) as IconLibrary);
    for (const name of names) {
      try {
        const shapes = await library;
        const sources = sizes.map(size => fileIconSvg(shapes, name, size));
        const frames: string[] = await contents.executeJavaScriptInIsolatedWorld(1001, [
          { code: `(${rasterize.toString()})(${JSON.stringify(sources)})` },
        ]);
        if (frames.length !== sizes.length) throw new Error("Missing icon frame");
        const ico = pngIco(sizes, frames.map(frame => Buffer.from(frame, "base64")));
        icons[name] = { hash: createHash("sha256").update(ico).digest("hex"), bytes: ico.toString("base64") };
      } catch { log("Could not render a File Explorer icon. Using the application icon."); }
    }
  }
  if (!current()) throw new Error("Connection changed");
  const shell = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe");
  const input = Buffer.from(JSON.stringify({ actions, icons, exe: process.execPath })).toString("base64");
  await new Promise<void>((resolve, reject) => {
    const child = execFile(shell, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File",
      path.join(process.resourcesPath, "explorer-files.ps1"), "-AppId", brand.appId],
    { windowsHide: true, timeout: 15_000 }, (error, stdout, stderr) => {
      if (stderr.includes("icon")) log("Could not save a File Explorer icon. Using the application icon.");
      if (error || stdout.trim() !== "ok") reject(new Error("Registration failed"));
      else resolve();
    });
    child.stdin!.on("error", reject);
    child.stdin!.end(input);
  });
}

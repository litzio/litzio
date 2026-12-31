import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { renameRetryDelay } from "@litzio/file-commit";
import type { AssistantSkills } from "../../shared/assistant.ts";
import { isMap, parseDocument } from "yaml";
import type { PluginManifest } from "@litzio/plugin-sdk";
import { canonicalFilePath } from "../file-access.ts";

const prefix = "litzio-plugin-";
const stagingPrefix = ".litzio-plugin-skills-";
// Manifest plugin IDs have no consecutive separators; dots become double hyphens.
const namespace = (plugin: string) => `${prefix}${plugin.replaceAll(".", "--")}---`;

function removeOwned(parent: string, name: string) {
  if (path.basename(name) !== name || name === "." || name === ".." ||
      path.relative(parent, canonicalFilePath(parent)) !== "") throw new Error("Invalid plugin skill cleanup path");
  const target = path.join(parent, name);
  const entry = lstatSync(target, { throwIfNoEntry: false });
  if (entry?.isSymbolicLink()) throw new Error("Invalid plugin skill cleanup path");
  rmSync(target, { recursive: true, force: true });
}

const frontmatterPattern = /^(?:\uFEFF)?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/**
 * Instruction lines for the plugin skills installed now, empty without any. Codex lists skills without their
 * descriptions, so the assistant learns the purpose here. An unreadable skill is left out.
 */
export function pluginSkillInstructions(skillsDirectory: string, names: string[]) {
  const lines = [];
  for (const name of names.filter(name => name.startsWith(prefix)).sort()) {
    try {
      const frontmatter = frontmatterPattern.exec(readFileSync(path.join(skillsDirectory, name, "SKILL.md"), "utf8"));
      const description = frontmatter && parseDocument(frontmatter[1]).get("description");
      if (typeof description === "string") lines.push(`- ${name}: ${description.replace(/\s+/g, " ").trim()}`);
    } catch { /* One broken skill must not stop the assistant. */ }
  }
  return lines.length ? `\n## 설치된 플러그인 스킬\n요청이 아래 용도에 맞으면 먼저 비서 작업 폴더의 .agents/skills/<이름>/SKILL.md를 UTF-8로 읽고 따른다.\n${lines.join("\n")}\n` : "";
}

export async function workspaceSkills(cwd: string, names: string[]): Promise<AssistantSkills> {
  const directory = path.join(await realpath(cwd), ".agents", "skills");
  const catalog: AssistantSkills = { skills: [], errors: [] };
  for (const name of names) {
    const file = path.join(directory, name, "SKILL.md");
    try {
      if (path.relative(file, await realpath(file))) throw new Error();
      const header = frontmatterPattern.exec(await readFile(file, "utf8"));
      const metadata = header && parseDocument(header[1]);
      const description = metadata?.get("description");
      if (metadata?.errors.length || metadata?.get("name") !== name || typeof description !== "string") throw new Error();
      catalog.skills.push({ name, path: file, description });
    } catch {
      catalog.errors.push({ path: file, message: "Invalid skill file." });
    }
  }
  return catalog;
}

export class AssistantSkillValidationError extends Error {
  constructor(readonly file: string, readonly field: string, message: string) {
    super(`${file}: ${field}: ${message}`);
    this.name = "AssistantSkillValidationError";
  }
}

function skillEntry(directory: string, manifest: PluginManifest, skill: PluginManifest["contributes"]["skills"][number]) {
  const file = `${skill.directory}/SKILL.md`;
  const fail = (field: string, message: string): never => { throw new AssistantSkillValidationError(file, field, message); };
  let source: string;
  try { source = realpathSync(path.join(directory, skill.directory)); }
  catch { return fail("directory", "Expected an existing artifact-local skill directory."); }
  const pluginDirectory = realpathSync(directory);
  const relative = path.relative(pluginDirectory, source);
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) fail("directory", "Expected a directory inside the artifact.");
  let text: string;
  try { text = readFileSync(path.join(source, "SKILL.md"), "utf8"); }
  catch { return fail("SKILL.md", "Expected a readable UTF-8 SKILL.md file."); }
  const frontmatter = frontmatterPattern.exec(text);
  if (!frontmatter) return fail("frontmatter", "Expected YAML between opening and closing --- lines at the start of SKILL.md.");
  const document = parseDocument(frontmatter[1]);
  if (document.errors.length) fail("frontmatter", `Invalid YAML (${document.errors.map(error => error.code).join(", ")}); expected a mapping with name and description strings.`);
  if (!isMap(document.contents)) fail("frontmatter", "Expected a YAML mapping with name and description strings.");
  for (const field of ["name", "description"]) {
    const value = document.get(field);
    if (typeof value !== "string" || !value.trim()) fail(field, "Expected a non-empty YAML string.");
  }
  const name = `${namespace(manifest.id)}${skill.id}`;
  if (name.length > 64) fail("skills.id", `Installed name '${name}' has ${name.length} characters; maximum is 64. Shorten the manifest plugin id or skills.id (litzio-plugin- + plugin id with dots replaced by -- + --- + skills.id).`);
  const displayName = `${manifest.name} · ${String(document.get("name")).trim()}`;
  document.set("name", name);
  const body = text.slice(frontmatter[0].length).replaceAll("{{pluginDirectory}}", () => pluginDirectory);
  return { source, id: skill.id, name, displayName, text: `---\n${document.toString()}---\n${body}` };
}

/** Non-executing artifact validation; artifactDigest already refuses links/escapes. */
export function validateAssistantSkills(directory: string, manifest: PluginManifest) {
  for (const skill of manifest.contributes.skills) skillEntry(directory, manifest, skill);
}

/** Only this Host's reserved prefix is managed; guide/user skill folders are preserved. */
export class PluginAssistantSkills {
  private directory: string;
  private labels = new Map<string, { plugin: string; id: string; name: string; displayName: string }>();
  installed(plugin: string) {
    const skills = [];
    for (const [file, entry] of this.labels) {
      if (entry.plugin === plugin && existsSync(file)) {
        const { id, name, displayName } = entry;
        skills.push({ id, name, displayName });
      }
    }
    return skills.length ? skills : undefined;
  }
  displayName(file: string) { return this.labels.get(path.resolve(file))?.displayName; }
  constructor(assistantDirectory: string, private warn = console.warn) { this.directory = path.join(assistantDirectory, ".agents", "skills"); }
  clear(plugin?: string) {
    for (const [file, value] of this.labels) if (!plugin || value.plugin === plugin) this.labels.delete(file);
    for (const name of this.names(plugin)) {
      removeOwned(canonicalFilePath(this.directory), name);
    }
    const parent = path.dirname(this.directory);
    if (!plugin && existsSync(parent)) for (const name of readdirSync(parent)) {
      if (name.startsWith(stagingPrefix)) removeOwned(canonicalFilePath(parent), name);
    }
  }
  private names(plugin?: string) {
    const wanted = plugin ? namespace(plugin) : prefix;
    return existsSync(this.directory) ? readdirSync(this.directory).filter(name => (process.platform === "win32" ? name.toLowerCase() : name).startsWith(wanted)) : [];
  }
  async install(directory: string, manifest: PluginManifest, commit: () => void = () => {}, signal?: AbortSignal) {
    let previous = this.names(manifest.id);
    if (!previous.length && !manifest.contributes.skills.length) { commit(); return; }
    mkdirSync(this.directory, { recursive: true });
    // Stage outside the skill search path, on the same volume as the published directories.
    const parent = canonicalFilePath(path.dirname(this.directory));
    const stage = mkdtempSync(path.join(parent, stagingPrefix));
    const backup = path.join(stage, "previous");
    let cleanup = true;
    try {
      const entries = manifest.contributes.skills.map(skill => skillEntry(directory, manifest, skill));
      for (const entry of entries) {
        const target = path.join(stage, entry.name);
        cpSync(entry.source, target, { recursive: true });
        writeFileSync(path.join(target, "SKILL.md"), entry.text);
      }
      mkdirSync(backup);
      // A reader can run during a delay. Undo the entire swap before yielding and
      // reuse the prepared files. Publication and recovery each share one budget.
      let recoveryRetries = 0;
      for (let retries = 0; ; retries++) {
        const moves = [
          ...previous.map(name => ({ from: path.join(this.directory, name), to: path.join(backup, name) })),
          ...entries.map(({ name }) => ({ from: path.join(stage, name), to: path.join(this.directory, name) })),
        ];
        let moved = 0;
        try {
          for (const { from, to } of moves) {
            renameSync(from, to);
            moved++;
          }
          commit();
          break;
        } catch (error) {
          // Never replay the registration write, even when it also failed with EPERM.
          const wait = moved < moves.length ? renameRetryDelay(error, retries) : 0;
          cleanup = false;
          while (moved) {
            const { from, to } = moves[moved - 1]!;
            try { renameSync(to, from); moved--; }
            catch (rollbackError) {
              const retry = renameRetryDelay(rollbackError, recoveryRetries++);
              if (!retry) throw rollbackError;
              await delay(retry);
            }
          }
          cleanup = true;
          if (!wait) throw error;
          await delay(wait);
          signal?.throwIfAborted();
          previous = this.names(manifest.id);
        }
      }
      for (const name of previous) this.labels.delete(path.resolve(this.directory, name, "SKILL.md"));
      for (const { id, name, displayName } of entries) {
        this.labels.set(path.resolve(this.directory, name, "SKILL.md"), { plugin: manifest.id, id, name, displayName });
      }
    } finally {
      try { if (cleanup) removeOwned(parent, path.basename(stage)); }
      catch { this.warn("Unable to clean up staged plugin skills"); }
    }
  }
}

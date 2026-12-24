import { AI_PROVIDERS, DEFAULT_ASSISTANT_SETTINGS, DEFAULT_OLLAMA_URL, checkedOllamaUrl, isAiProvider, type AssistantSettings } from "../shared/assistant.ts";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, mkdirSync, writeFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import { replaceFile } from "@litzio/file-commit";

export function createAssistantSettings(settingsFile: string, assistantDefaults = DEFAULT_ASSISTANT_SETTINGS) {
  const defaults = (): AssistantSettings => ({ ...(assistantDefaults), provider: "", permissionMode: "full-access", ollamaUrl: DEFAULT_OLLAMA_URL, responseLanguage: defaultLanguage() });
  const read = () => {
    let contents: string;
    try { contents = readFileSync(settingsFile, "utf8"); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { value: defaults() };
      throw error;
    }
    try { return { value: checkedAssistantSettings(JSON.parse(contents), true) }; }
    catch (error) { return { error }; }
  };
  const settings = (): AssistantSettings => {
    const result = read();
    if (!result.value) throw result.error;
    return result.value;
  };
  const settingsForConfigure = () => read().value;
  const configure = (value: unknown) => {
    const next = checkedAssistantSettings(value);
    mkdirSync(path.dirname(settingsFile), { recursive: true });
    const temporary = `${settingsFile}.${randomUUID()}.tmp`;
    try { writeFileSync(temporary, JSON.stringify(next) + "\n", { flag: "wx" }); replaceFile(temporary, settingsFile); }
    finally { if (existsSync(temporary)) unlinkSync(temporary); }
    return next;
  };
  return { settings, settingsForConfigure, configure };
}

const FIELDS = ["provider", "model", "reasoningEffort", "permissionMode", "responseLanguage", "ollamaUrl"];
/**
 * New input rejects unknown fields. `stored`: a saved file drops fields this version no longer has (their values are
 * not converted) so an older file never blocks the Assistant; every remaining value is checked as usual.
 */
export function checkedAssistantSettings(value: unknown, stored = false): AssistantSettings {
  let v = value as AssistantSettings;
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("Assistant settings: expected an object.");
  if (stored) v = Object.fromEntries(Object.entries(v).filter(([key]) => FIELDS.includes(key))) as AssistantSettings;
  const unknown = Object.keys(v).filter(key => !FIELDS.includes(key));
  if (unknown.length) throw new Error(`Assistant settings: unknown field(s): ${unknown.join(", ")}. Allowed: ${FIELDS.join(", ")}.`);
  if (v.provider === "" && (v.model !== "" || v.reasoningEffort !== "")) throw new Error("AI model and reasoningEffort must be empty when provider is unset.");
  if (v.provider !== "" && (typeof v.model !== "string" || !v.model.trim() || /[\r\n\x00]/u.test(v.model))) throw new Error("AI model: expected a non-empty string without newline or NUL.");
  if (typeof v.reasoningEffort !== "string" || !((v.provider === "ollama" || v.provider === "") && v.reasoningEffort === "") && !/^[a-z][a-z0-9-]{0,63}$/.test(v.reasoningEffort)) throw new Error("AI reasoningEffort: expected 1-64 lowercase letters, digits or hyphens, starting with a letter.");
  if (v.provider !== "" && !isAiProvider(v.provider)) throw new Error(`AI provider: allowed values: empty string, ${AI_PROVIDERS.join(", ")}.`);
  if (v.permissionMode !== undefined && !["opened-folders", "read-only", "full-access"].includes(v.permissionMode)) throw new Error("AI permissionMode: allowed values: opened-folders, read-only, full-access.");
  if (v.responseLanguage !== undefined && !["ko", "en", "ja"].includes(v.responseLanguage)) throw new Error("AI responseLanguage: allowed values: ko, en, ja.");
  return { model: v.model.trim(), reasoningEffort: v.reasoningEffort, provider: v.provider, permissionMode: v.permissionMode ?? "full-access",
    ollamaUrl: v.ollamaUrl === undefined ? DEFAULT_OLLAMA_URL : checkedOllamaUrl(v.ollamaUrl),
    ...(v.responseLanguage !== undefined ? { responseLanguage: v.responseLanguage } : {}) };
}

function defaultLanguage(): "ko" | "en" | "ja" { const language = Intl.DateTimeFormat().resolvedOptions().locale.split("-")[0]; return language === "ko" || language === "ja" ? language : "en"; }

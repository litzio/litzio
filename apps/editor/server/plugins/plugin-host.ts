import { fileActionMatchDepth } from "../../shared/plugin-file-actions.ts";
import { availableHostCli } from "../host-cli.ts";
import { entryKindAsync } from "../entry-kind.ts";
import type { PluginCli } from "@litzio/plugin-sdk";
import { installScreenDependencies, ScreenDependencyError } from "./screen-dependencies.ts";
import { compileScreen, bundleScreens } from "./screen-code.ts";
import { PluginSettingsError } from "../../shared/plugin-settings-error.ts";
import { PluginArtifactChangedError } from "../../shared/plugin-artifact-error.ts";
import { PLUGIN_OPERATION_UNAVAILABLE, type PluginActivation, type PluginActivationFailure } from "../../shared/plugin-activation.ts";
import type { PluginApplyProgress, PluginApplyStage } from "../../shared/plugin-apply-progress.ts";
import { AssistantSkillValidationError, PluginAssistantSkills, validateAssistantSkills } from "./assistant-skills.ts";
import { PLUGIN_REGISTRATION_CHANGED, SDK_VERSION, PluginOperationError, PluginPublicError, screenBundlePath, screenEntries, serializeScreenChannelMessage, type OperationReceipt } from "@litzio/plugin-sdk";
import { readTimeseriesPresets } from "@litzio/plugin-sdk/node";
import { readPluginIcon } from "./plugin-icon.ts";
import { artifactDigestAsync } from "./artifact-digest.mjs";
import { canonicalRecordedPath, copyPluginFiles, includeSourceFile, InstalledArtifacts } from "./installed-artifacts.ts";
import { CatalogError, assertWritableSource, bundleRequirements, catalogDirectory, catalogError, catalogWritable, cleanupBundles, isWebSource, mirrorBundles, normalizeSourceAddress, pluginId, publishBundle, readCatalog, readExtensions, readSourceAbout, sha256, sourceName, stageBundle, unpublishBundle, type CatalogEntry } from "./plugin-catalog.ts";
import { IntroError, pluginExtensions, pluginAbout, pluginUsage, readPluginDescription } from "./plugin-about.ts";
import { compatibility, PluginSources } from "./plugin-sources.ts";
import { readPluginRegistrations, type GitHubRegistration, type InstalledPlugin, type PluginRegistration } from "./plugin-registrations.ts";
import { GitHubSource, GitHubSourceError, type GitHubLocation, type GitHubTarget } from "./github-source.ts";
import { mkdir, readdir, rm } from "node:fs/promises";
import { z } from "zod";
import { PLUGIN_MANIFEST_MISSING, PLUGIN_SOURCE_MOVED, PLUGIN_SOURCE_READD_REQUIRED, PLUGIN_SOURCE_UNAVAILABLE } from "../../shared/plugin-registration-error.ts";
import { operationInputValidator, operationValidator, publicOperationError, publicOperationResult, publicInputIssues, safePluginValue } from "./operation-result.ts";
import { assertNoPluginSecrets } from "./secret-redaction.ts";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync, lstatSync, mkdirSync, writeFileSync, unlinkSync } from "node:fs";
import { replaceFile } from "@litzio/file-commit";
import path from "node:path";
import { accessPath, canonicalFilePath, inside, RootAccess, FileAccessError, LOCAL_FILE_ACCESS, type FileAccess } from "../file-access.ts";
import { scaffoldPlugin } from "./plugin-authoring.ts";
import { startPluginProcess, type PluginProcessActivationFailure } from "./plugin-process.ts";
import { GITHUB_TRACKS, parseGitHubSource, type GitHubTrack, healthCheckResultSchema, validateManifest, validatePluginSource, compileSchema, statusSchema, pluginManagementSchema, type PluginBadge, type PluginManifest, type PluginInstance } from "@litzio/plugin-sdk";
import { hostPaths } from "../host-paths.ts";
import { describeError } from "../daemon-log.ts";

import { WindowsPluginSecretStore, type PluginSecretStore } from "./secret-store.ts";
import { pluginBadge, setPluginNotification, type ActiveNotification } from "./plugin-notifications.ts";
import { PluginStorageStore } from "./plugin-storage.ts";
import { createPluginScreenSignals } from "./plugin-screen-signals.ts";
import type { ScreenSignalPoll } from "../../shared/screen-signals.ts";

type StorageInput = { id?: string; unregisteredId?: string; plugin?: string; method?: unknown; key?: unknown; value?: unknown };
const publishOptions = {
  to: z.string().min(1),
  sourceName: sourceName.optional(),
  ...bundleRequirements, targetPlatform: bundleRequirements.targetPlatform.optional(),
};
const publishInput = z.union([
  z.strictObject({ ...publishOptions, input: z.string().min(1), track: z.enum(GITHUB_TRACKS).optional() }),
  z.strictObject({ ...publishOptions, installed: pluginId, confirmEnv: z.array(z.string()).optional() }),
]);
const catalogInstallInput = z.strictObject({ id: pluginId, source: z.string().min(1), sha256: sha256.optional(), replace: z.boolean().optional() });
const sourceLocatorInput = z.strictObject({ source: z.string().min(1) });
const cleanupInput = sourceLocatorInput.extend({ files: z.array(z.string()).min(1) });
const unpublishInput = sourceLocatorInput.extend({ id: pluginId, sha256: sha256.optional() });
const aboutInput = z.strictObject({ id: pluginId, source: z.string().min(1).optional(), sha256: sha256.optional() })
  .refine(input => !input.sha256 || !!input.source, "A bundle hash requires a plugin source.");
const mirrorInput = z.strictObject({ to: z.string().min(1), ids: z.union([z.literal("all"), z.array(pluginId).min(1)]) });
const sourceCreateInput = sourceLocatorInput.extend({ name: sourceName });


type ManifestIssue = { path: PropertyKey[]; code: string; message: string; issues?: ManifestIssue[] };
type ValidationDiagnostic = { file: string; line: number | null; column: number | null; kind: string; path?: string; message?: string; code?: string };
class MissingPluginManifestError extends Error {
  constructor() { super(PLUGIN_MANIFEST_MISSING); }
}
/** Listed public operations use full names, including the status and cancel operations they pair with. */
function publicOperation(pluginId: string, op: PluginManifest["contributes"]["operations"][number]) {
  const pair = (value: NonNullable<typeof op.status>) => ({ operation: `${pluginId}.${value.operation}`, input: value.input });
  return { id: `${pluginId}.${op.id}`, ...op.title !== undefined && { title: op.title }, ...op.description !== undefined && { description: op.description },
    effect: op.effect, scope: op.scope, assistant: op.assistant, workflow: op.workflow,
    inputSchema: op.inputSchema, outputSchema: op.outputSchema,
    ...op.status && { status: pair(op.status) }, ...op.cancel && { cancel: pair(op.cancel) } };
}
function validationDiagnostics(error: unknown, file: string, syntaxKind = "JSON syntax error"): ValidationDiagnostic[] {
  if (error instanceof IntroError) return [{ file: error.file, line: error.line, column: error.column, kind: "Invalid plugin introduction", path: error.field, message: error.message, code: "invalid_intro" }];
  if (error instanceof PluginPublicError && error.code === "screen_bundle_collision") return [{ file, line: null, column: null, kind: "Manifest schema violation", message: error.message, code: error.code }];
  if (error instanceof CatalogError) return [{ file: "Plugin source", line: null, column: null, kind: "Plugin source operation failed", path: "source", message: error.message, code: error.code }];
  if (error instanceof MissingPluginManifestError) return [{ file, line: null, column: null, kind: "Artifact or SDK/schema validation failed", message: error.message }];
  if (error instanceof GitHubSourceError) return [{ file: "GitHub source", line: null, column: null, kind: "GitHub source unavailable", path: "source", message: error.message, code: "github_source" }];
  if (error instanceof AssistantSkillValidationError) return [{ file: error.file, line: null, column: null, kind: "Assistant skill validation failed", path: error.field, message: error.message, code: "invalid_skill" }];
  if (file === "artifact directory") {
    const code = error instanceof FileAccessError ? "outside_plugin_scope" : (error as NodeJS.ErrnoException)?.code;
    const message = code === "installed_copy" ? (error as Error).message
      : error instanceof FileAccessError
      ? "Expected a directory inside the pinned plugin authoring folder or allowed Host folders, and the active write scope."
      : code === "ENOENT" || code === "ENOTDIR" ? "Expected an existing plugin directory; a directory or parent is missing."
      : code === "EACCES" || code === "EPERM" ? "Expected a readable plugin directory; filesystem access was denied."
      : "Expected a real plugin directory with unchanged authoring roots; check directory links and Host access.";
    return [{ file, line: null, column: null, kind: "Artifact directory rejected", path: "directory", message, code: typeof code === "string" && /^[a-zA-Z_]+$/.test(code) ? code : "invalid_artifact_directory" }];
  }
  const value = error as { name?: string; message?: string; loc?: { file?: string; line: number; column: number }; jsonLocation?: { line: number; column: number }; issues?: ManifestIssue[] };
  if (value?.name === "ScreenCompileError") return [{ file: value.loc?.file ?? file, line: value.loc?.line ?? null, column: value.loc ? value.loc.column + 1 : null, kind: "Screen compilation failed", message: value.message }];
  if (value?.name === "ZodError" && value.issues) {
    const expand = (issues: ManifestIssue[], prefix: PropertyKey[] = []): ValidationDiagnostic[] => issues.flatMap(issue => {
      const parts = [...prefix, ...issue.path];
      if (issue.code === "invalid_key" && issue.issues) return expand(issue.issues, parts);
      return [{ file, line: null, column: null, kind: "Manifest schema violation", path: parts.reduce<string>((text, part) => typeof part === "number" ? `${text}[${part}]` : text ? `${text}.${String(part)}` : String(part), "") || "$", message: issue.message, code: issue.code }];
    });
    return expand(value.issues);
  }
  const location = /line (\d+) column (\d+)/.exec(value?.message ?? "");
  return [{ file, line: value?.jsonLocation?.line ?? value?.loc?.line ?? (location ? Number(location[1]) : null), column: value?.jsonLocation?.column ?? (value?.loc ? value.loc.column + 1 : location ? Number(location[2]) : null), kind: error instanceof SyntaxError ? syntaxKind : "Artifact or SDK/schema validation failed", ...(error instanceof SyntaxError ? { path: "$", message: "Invalid syntax; correct the indicated location.", code: "invalid_syntax" } : {}) }];
}
function validateHostEntry(artifact: Artifact): ValidationDiagnostic[] {
  const file = artifact.manifest.entry;
  const source = readFileSync(artifact.entry, "utf8");
  try {
    return validatePluginSource(source, artifact.manifest).map(issue => ({ file, ...issue }));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return validationDiagnostics(error, file, "JavaScript syntax error");
  }
}
function readArtifactJson(file: string): unknown {
  const source = readFileSync(file, "utf8");
  try { return JSON.parse(source); }
  catch (error) {
    if (error instanceof SyntaxError) {
      const match = /position (\d+)/.exec(error.message);
      const offset = match ? Number(match[1]) : /end of JSON/i.test(error.message) ? source.length : undefined;
      if (offset !== undefined) {
        const lines = source.slice(0, offset).split("\n");
        Object.assign(error, { jsonLocation: { line: lines.length, column: lines.at(-1)!.length + 1 } });
      }
    }
    throw error;
  }
}


function assertStoredSettings(manifest: PluginManifest, settings: Record<string, unknown>) {
  if (!compileSchema(manifest.settingsSchema)(settings)) throw new Error("Stored settings do not satisfy this artifact schema");
}
type Artifact = { presets: ReturnType<typeof readTimeseriesPresets>; manifest: PluginManifest; digest: string; entry: string; icon?: ReturnType<typeof readPluginIcon> };
type PreparedArtifact = Artifact & { screenCode?: ReadonlyMap<string, string> };
type PublishOrigin = { location: GitHubLocation; commit: string } | { directory: string };
const publishOriginKey = (origin: PublishOrigin, digest?: string) => createHash("sha256")
  .update(JSON.stringify("commit" in origin ? [origin.location.owner, origin.location.repo, origin.location.path, origin.commit] : [origin.directory, digest]))
  .digest("hex");
async function envFiles(directory: string) {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.toLowerCase().startsWith(".env") && await entryKindAsync(directory, entry) === "file") {
      files.push(entry.name);
    }
  }
  return files.sort();
}
/** structuredClone would turn the icon Buffer into a plain Uint8Array; nothing mutates the bytes. */
const copyArtifact = ({ icon, ...rest }: Artifact): Artifact => ({ ...structuredClone(rest), ...(icon ? { icon } : {}) });
/** Last source comparison. Memory only: every check reads the source again. */
type UpdateCheck = { currentVersion: string | null; sourceVersion: string | null; available: boolean; track?: GitHubTrack; sourceSha256?: string; error?: string; code?: string };
/** What the record names as its source; local paths stay inside the Host. */
const sourceSummary = (record: InstalledPlugin) => record.catalog
  ? { kind: "catalog" as const, sourceId: record.catalog.sourceId }
  : record.github && !record.sourceDirectory
  ? { kind: "github" as const, url: record.github.url, ...(record.github.path !== undefined ? { path: record.github.path } : {}), ...(record.github.track ? { track: record.github.track } : {}), local: false }
  : { kind: "local" as const };
type Loaded = { screenSchema: Record<string, unknown>; appends: Map<string, (batch: unknown) => Promise<void>>; presets: Artifact["presets"]; manifest: PluginManifest; instance: PluginInstance; pending: Set<Promise<unknown>>; screens: Record<string, string>; readonly badge: PluginBadge | undefined; notifications: Map<string, ActiveNotification>; screenSignals: ReturnType<typeof createPluginScreenSignals> };
type Activation = { controller: AbortController; state: PluginActivation; manifest?: PluginManifest; done: Promise<void>;
  /** Settles once the manifest is known or activation has ended without one. */
  inspected: Promise<void>; markInspected(): void };

type ManagementAttempt = {
  id?: string;
  stage: "artifact" | "dependencies" | "settings" | "screen" | "secrets" | "process" | "skills";
  processFailure?: PluginProcessActivationFailure;
};
export type PluginHostLogging = { log?: (message: string) => void; warn?: (message: string) => void };

const managementLogActions = new Set(["register", "install", "reload", "update", "enable", "disable", "unregister"]);
const exitDetails = (exit?: { code: number | null; signal: NodeJS.Signals | null }) =>
  exit?.code != null ? ` exitCode=${exit.code}` : exit?.signal ? ` signal=${exit.signal}` : "";

const safeManagementMessages = new Set([
  PLUGIN_MANIFEST_MISSING, PLUGIN_REGISTRATION_CHANGED, PLUGIN_SOURCE_READD_REQUIRED,
  PLUGIN_SOURCE_UNAVAILABLE,
  "Artifact changed; reload the plugin", "Artifact ID changed", "Invalid entry",
  "Plugin operation ID collision", "Plugin manifest must be a real file", "Invalid icon path",
  "Plugin is not registered", "Explicit plugin trust is required", "Plugin request failed",
  "Plugin disposal failed; reload to recover", "Disable the plugin before replacing its registration",
  "Stored settings do not satisfy this artifact schema", "Required plugin secret is not configured",
  "Plugin secrets unsupported on this Host (Windows required)",
  "Plugin source validation failed",
]);

function enterApplyStage(progress: PluginApplyProgress | undefined, stage: PluginApplyStage) {
  if (!progress) return;
  progress.stages.push(stage);
  progress.stageStartedAt = Date.now();
}

function applyFailureMessage(error: unknown) {
  if (error instanceof CatalogError || error instanceof GitHubSourceError || error instanceof PluginOperationError ||
      error instanceof Error && safeManagementMessages.has(error.message)) return error.message;
  return "Plugin operation failed";
}

function describeManagementError(error: unknown, stage: ManagementAttempt["stage"]) {
  if (!(error instanceof Error)) return describeError(error);
  // JSON, compilers, filesystem and secret-store errors can quote private input.
  // Log only Host-owned descriptions and omit stacks that can contain source text.
  const detail = error instanceof GitHubSourceError ? { name: "GitHubSourceError", message: error.logMessage }
    : error instanceof SyntaxError ? { name: "SyntaxError", message: "Invalid artifact syntax" }
    : error instanceof FileAccessError ? { name: "FileAccessError", message: "Plugin folder access was rejected" }
    : error.name === "ZodError" ? { name: "ZodError", message: `Plugin ${stage} validation failed` }
    : error.name === "ScreenCompileError" ? { name: "ScreenCompileError", message: "Plugin screen compilation failed" }
    : { name: "Error", message: `Plugin ${stage} step failed` };
  if (safeManagementMessages.has(error.message)) detail.message = error.message;
  else {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR" || code === "EACCES" || code === "EPERM") detail.message += ` (${code})`;
  }
  return describeError(Object.assign(new Error(detail.message), { name: detail.name, stack: undefined }));
}

// Trust and settings belong to the installed copy. An enabled period ends at
// the first committed stop, even if that copy is started again before a read finishes.
class Registration {
  private generation = 0;
  constructor(public current: PluginRegistration) {}
  commit(next: PluginRegistration) {
    if (next.enabled && !this.current.enabled) this.generation++;
    this.current = next;
  }
  observe() {
    const generation = this.generation;
    return () => ({
      trusted: !!this.current.trusted, settings: this.current.settings,
      enabled: this.current.enabled && generation === this.generation,
    });
  }
}

function registrationsFor(records: Record<string, PluginRegistration> = {}) {
  return new Map(Object.entries(records).map(([id, record]) => [id, new Registration(record)]));
}

export class PluginHost {
  private installed: Map<string, Registration>;
  private artifacts = new Map<string, Artifact>();
  private reportedDigests = new Map<string, string>();
  private copies: InstalledArtifacts;
  private activating = new Map<string, Activation>();
  private loaded = new Map<string, Loaded>();
  private processes = new Map<string, PluginInstance>();
  private errors = new Map<string, { error: string; activationFailure?: PluginActivationFailure; activationFailedAtStartup?: true }>();
  private updateController?: AbortController;
  private updateTimer?: ReturnType<typeof setTimeout>;
  private updates = new Map<string, { installationId: string; check: UpdateCheck; name: string; contentId?: string }>();
  private applyAttempts = new Map<string, PluginApplyProgress>();
  private serial: Promise<unknown> = Promise.resolve();
  private closed = false;
  private restarting = false;
  private disabling = new Set<string>();
  private connections?: import("../account-connections.ts").AccountConnections;
  private secrets: PluginSecretStore;
  private readonly storage: PluginStorageStore;
  private readonly dataRoot: string;
  private readonly canonicalDataRoot?: string;
  private redactionSecrets = new Map<string, Map<string, string>>();
  private secretValues(id: string) { return [...(this.redactionSecrets.get(id)?.values() ?? [])]; }
  private rememberSecret(id: string, name: string, value: string) {
    if (!this.redactionSecrets.has(id)) this.redactionSecrets.set(id, new Map());
    this.redactionSecrets.get(id)!.set(name, value);
  }
  private access: FileAccess;
  private cli?: PluginCli;
  private assistantSkills: PluginAssistantSkills;
  skillDisplayName(file: string) { return this.assistantSkills.displayName(file); }
  readonly authoringDirectory: string;
  private authoringRoot?: RootAccess;
  private github: GitHubSource;
  private sources: PluginSources;
  private productVersion?: string;
  private slowActivationMs?: number;
  private readonly log?: PluginHostLogging["log"];
  private readonly warn: NonNullable<PluginHostLogging["warn"]>;
  constructor(private file = hostPaths().settingsFile("plugins"), options: PluginHostLogging & { connections?: import("../account-connections.ts").AccountConnections; access?: FileAccess; authoringDirectory?: string; assistantDirectory?: string; storageDirectory?: string; dataDirectory?: string; secrets?: PluginSecretStore; cli?: PluginCli | null; github?: GitHubSource; slowActivationMs?: number; productVersion?: string; defaultPluginSource?: string } = {}) {
    this.log = options.log;
    this.warn = options.warn ?? console.warn;
    this.slowActivationMs = options.slowActivationMs;
    this.github = options.github ?? new GitHubSource();
    this.copies = new InstalledArtifacts(file, this.warn);
    this.sources = new PluginSources(file + ".sources", options.access ?? LOCAL_FILE_ACCESS,
      folder => this.copies.assertOutsideCanonical(folder), options.defaultPluginSource);
    this.productVersion = options.productVersion;
    this.cli = options.cli === null ? undefined : options.cli ?? availableHostCli();
    this.assistantSkills = new PluginAssistantSkills(options.assistantDirectory ?? path.join(path.dirname(file), "assistant"), this.warn);
    this.authoringDirectory = options.authoringDirectory ?? hostPaths().plugins;
    this.access = options.access ?? LOCAL_FILE_ACCESS;
    this.connections = options.connections;
    this.secrets = options.secrets ?? new WindowsPluginSecretStore(`${file}.secrets`, process.platform, this.warn);
    this.storage = new PluginStorageStore(options.storageDirectory ?? hostPaths().pluginStorage);
    this.dataRoot = path.resolve(options.dataDirectory ?? hostPaths().pluginData);
    // Pin the configured location even when every registered plugin is disabled.
    try { this.canonicalDataRoot = canonicalRecordedPath(this.dataRoot); }
    catch { /* An unresolvable root cannot authorize plugin data access. */ }
    this.installed = registrationsFor(readPluginRegistrations(file));
  }
  private dataDirectory(id: string): string {
    // The same filename-safe ID encoding as JSON storage, including Windows device names.
    return path.join(this.dataRoot, createHash("sha256").update(id).digest("hex"));
  }
  private checkDataRoot(): string {
    const root = canonicalFilePath(this.dataRoot);
    if (root !== this.canonicalDataRoot) throw new Error("Host plugin data root moved");
    return root;
  }
  private prepareDataDirectory(id: string): string {
    const directory = this.dataDirectory(id);
    this.copies.assertOutside(directory);
    for (const folder of [this.dataRoot, directory]) {
      mkdirSync(folder, { recursive: true });
      if (!lstatSync(folder).isDirectory()) throw new Error("Plugin data path must be a directory without links");
      if (folder === this.dataRoot) this.checkDataRoot();
    }
    return directory;
  }
  private async removeDataDirectory(id: string): Promise<string | undefined> {
    const directory = this.dataDirectory(id);
    try {
      for (const folder of [this.dataRoot, directory]) {
        const entry = lstatSync(folder, { throwIfNoEntry: false });
        if (!entry) return;
        if (!entry.isDirectory()) throw new Error("Plugin data path must be a directory without links");
      }
      const root = this.checkDataRoot();
      const target = canonicalFilePath(directory);
      if (target !== path.join(root, path.basename(directory))) throw new Error("Plugin data directory is outside its expected location");
      this.copies.assertOutside(target);
      await rm(target, { recursive: true, force: true });
    } catch {
      this.warn(`Plugin data cleanup failed for ${id}; files may remain at ${JSON.stringify(directory)}`);
      return directory;
    }
  }
  /** Check without creating anything, including when the data directory does not exist yet. */
  authoringPath(): string | undefined {
    let ancestor = path.dirname(path.resolve(this.authoringDirectory));
    const missing: string[] = [];
    while (!lstatSync(ancestor, { throwIfNoEntry: false })) {
      missing.unshift(path.basename(ancestor));
      const parent = path.dirname(ancestor);
      if (parent === ancestor) throw new Error("Plugin data parent is unavailable");
      ancestor = parent;
    }
    if (!statSync(ancestor).isDirectory()) throw new Error("Plugin data parent must be a directory");
    // Native realpath expands Windows 8.3 names and resolves aliases above the data folder.
    const data = path.join(canonicalFilePath(ancestor), ...missing);
    const directory = path.join(data, path.basename(this.authoringDirectory));
    const entry = lstatSync(directory, { throwIfNoEntry: false });
    if (entry && (entry.isSymbolicLink() || !entry.isDirectory())) return undefined;
    const real = entry ? canonicalFilePath(directory) : directory;
    // Read the realpath once; never grant a different sibling returned after a junction swap.
    if (path.relative(directory, real) !== "") return undefined;
    return directory;
  }
  /** Only scaffold may prepare directories. Existing roots stay pinned for the Host lifetime. */
  authoringAccess(create = false): RootAccess {
    const directory = this.authoringPath();
    if (!directory) throw new Error("Plugin authoring directory must not be a link or changed path");
    if (create && !this.authoringRoot) mkdirSync(directory, { recursive: true });
    // Recheck after mkdir before adopting a root, including an initially present junction.
    if (this.authoringPath() !== directory) throw new Error("Plugin authoring directory changed");
    this.authoringRoot ??= new RootAccess([directory]);
    this.authoringRoot.resolve(directory);
    return this.authoringRoot;
  }
  /** Use the same pinned directory for configured aliases and scaffold's canonical result. */
  private artifactDirectory(requested: string, creationScope: FileAccess = LOCAL_FILE_ACCESS): string {
    requested = path.resolve(requested);
    const expected = this.authoringPath();
    const authored = inside(this.authoringDirectory, requested) || expected !== undefined && inside(expected, requested);
    const access = authored ? this.authoringAccess() : this.access;
    const directory = accessPath(authored ? canonicalFilePath(requested) : requested, access);
    const canonical = canonicalFilePath(directory);
    this.copies.assertOutside(canonical);
    return accessPath(canonical, creationScope);
  }
  private updateRecord(id: string, changes: Partial<Pick<PluginRegistration, "trusted" | "settings" | "enabled">>) {
    this.setRecord(id, { ...this.record(id), ...changes });
  }
  private setRecord(id: string, record: PluginRegistration | undefined) {
    const records = Object.fromEntries([...this.installed].map(([key, entry]) => [key, entry.current]));
    if (record) records[id] = record;
    else delete records[id];
    mkdirSync(path.dirname(this.file), { recursive: true });
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    try { writeFileSync(temporary, JSON.stringify(records, null, 2) + "\n", { flag: "wx" }); replaceFile(temporary, this.file); }
    finally { if (existsSync(temporary)) unlinkSync(temporary); }
    const entry = this.installed.get(id);
    if (!record) this.installed.delete(id);
    else if (entry && "installationId" in entry.current && "installationId" in record && entry.current.installationId === record.installationId) {
      entry.commit(record);
    } else this.installed.set(id, new Registration(record));
  }
  private installedDirectory(record: PluginRegistration | Pick<InstalledPlugin, "installationId">) {
    if (!("installationId" in record)) throw new Error(PLUGIN_SOURCE_READD_REQUIRED);
    return this.copies.directory(record.installationId);
  }
  private removeCopy(record: PluginRegistration | Pick<InstalledPlugin, "installationId">) {
    if (!("installationId" in record)) return;
    try { this.artifacts.delete(this.installedDirectory(record)); } catch { /* unavailable copy */ }
    this.copies.remove(record.installationId);
  }
  /** Loading reads the whole artifact, including node_modules, without holding the event loop. */
  private async artifact(directory: string, inspecting: (file: string) => void = () => {}, registered?: { id: string; record: PluginRegistration }): Promise<PreparedArtifact> {
    directory = realpathSync(directory);
    const digest = await artifactDigestAsync(directory);
    if (this.log && registered && this.installed.get(registered.id)?.current === registered.record && digest !== registered.record.digest) {
      const { id, record } = registered;
      if (this.reportedDigests.get(id) !== digest) {
        this.reportedDigests.set(id, digest);
        this.log(`plugin artifact changed plugin=${id} recorded=${record.digest.slice(0, 12)} observed=${digest.slice(0, 12)}`);
      }
    }
    const cached = this.artifacts.get(directory);
    if (cached?.digest === digest) {
      for (const file of ["litzio-plugin.json", "package.json", "host entry"]) inspecting(file);
      return copyArtifact(cached);
    }
    this.artifacts.delete(directory);
    inspecting("litzio-plugin.json");
    const manifest = validateManifest(readArtifactJson(path.join(directory, "litzio-plugin.json")));
    if (manifest.contributes.skills.length) inspecting("assistant skill");
    validateAssistantSkills(directory, manifest);
    if (manifest.contributes.timeseriesPresets.length) inspecting("timeseriesPresets");
    const presets = readTimeseriesPresets(directory, manifest);
    let icon: Artifact["icon"];
    if (manifest.icon) { inspecting(manifest.icon); icon = readPluginIcon(directory, manifest.icon); }
    const screenCode = new Map<string, string>();
    for (const entry of screenEntries(manifest.contributes.screens)) {
      inspecting(entry);
      screenCode.set(entry, compileScreen(directory, entry));
    }
    inspecting("package.json");
    inspecting("host entry");
    const entry = realpathSync(path.join(directory, manifest.entry));
    if (path.relative(directory, entry).startsWith("..") || !statSync(entry).isFile()) throw new Error("Invalid entry");
    compileSchema(manifest.settingsSchema);
    for (const op of manifest.contributes.operations) compileSchema(op.outputSchema);
    this.artifacts.set(directory, { manifest, digest, entry, icon, presets });
    // The compiled screens belong to this load so the artifact cache stays small.
    return { ...copyArtifact({ manifest, digest, entry, icon, presets }), screenCode };
  }
  /** Only the Host writes installed copies, so calls reuse the digest checked when the copy was loaded. */
  private async installedArtifact(id: string, record: PluginRegistration, inspecting: (file: string) => void = () => {}) {
    const directory = realpathSync(this.installedDirectory(record)), cached = this.artifacts.get(directory);
    if (!cached) return this.artifact(directory, inspecting, { id, record });
    for (const file of ["litzio-plugin.json", "package.json", "host entry"]) inspecting(file);
    return copyArtifact(cached);
  }
  private assertOperationNamesAvailable(id: string, names: string[]) {
    const requested = new Set(names);
    for (const [otherId, { current: other }] of this.installed) {
      if (otherId !== id && other.operationNames.some(name => requested.has(name))) throw new Error("Plugin operation ID collision");
    }
  }
  start() {
    const registrations = readPluginRegistrations(this.file);
    this.installed = registrationsFor(registrations);
    let skillCleanupFailed = false;
    try { this.assistantSkills.clear(); } catch { skillCleanupFailed = true; }
    if (registrations) {
      const retained = new Set(Object.values(registrations).flatMap(record => "installationId" in record ? [record.installationId] : []));
      const sources = Object.values(registrations).flatMap(record => "installationId" in record ? record.sourceDirectory ? [record.sourceDirectory] : [] : [record.directory]);
      try { this.copies.cleanOrphans(retained, sources); }
      catch { this.warn("Unable to inspect Host plugin artifact storage for cleanup"); }
    }
    const startup = [...this.installed].filter(([id, { current: record }]) => "installationId" in record && record.enabled && !this.errors.has(id));
    return Promise.allSettled(startup.map(([id]) => this.enable(id, true))).then(() => {
      if (skillCleanupFailed && !this.closed) for (const id of this.installed.keys()) {
        if (!this.errors.has(id)) this.errors.set(id, { error: "Assistant skill cleanup failed; reload to recover" });
      }
    });
  }
  private async status(live: Loaded) {
    const run = this.readStatus(live);
    live.pending.add(run);
    try { return await run; } finally { live.pending.delete(run); }
  }
  private async readStatus(live: Loaded) {
    const secrets = this.secretValues(live.manifest.id);
    const result = statusSchema.parse(safePluginValue(await live.instance.status(), secrets));
    return result;
  }
  async icon(id: string, digest: string) {
    const record = this.record(id), artifact = await this.installedArtifact(id, record);
    if (artifact.manifest.id !== id || artifact.digest !== record.digest || record.digest !== digest || !artifact.icon || !record.trusted) throw new Error("Plugin icon unavailable");
    // Serve the bytes checked when the copy was loaded; the disk may have changed since.
    return artifact.icon;
  }
  async list() {
    return Promise.all([...this.installed].map(async ([id, entry]) => {
      const r = entry.current;
      if (!("installationId" in r)) {
        return { id, registrationId: r.registrationId, installed: true, enabled: false, running: false, status: null, error: PLUGIN_SOURCE_READD_REQUIRED };
      }
      const last = this.updates.get(id), update = last?.installationId === r.installationId ? last.check : undefined;
      const live = this.loaded.get(id), committed = entry.observe();
      let file = "artifact directory";
      try {
        const { manifest: m, digest } = await this.installedArtifact(id, r, current => { file = current; });
        if (m.id !== id || digest !== r.digest) {
          const { trusted, enabled } = committed();
          return { id, registrationId: r.registrationId, installed: true, trusted, enabled, running: false, status: null,
            installedSkills: this.assistantSkills.installed(id), error: "Artifact changed; reload the plugin", artifactChanged: true, activationFailure: this.errors.get(id)?.activationFailure, source: sourceSummary(r) };
        }
        const observed = live && this.loaded.get(id) === live ? await this.status(live) : null;
        const secrets = await this.secretStatus(id, m);
        const { trusted, enabled, settings } = committed(), running = !!live && this.loaded.get(id) === live;
        const activation = running ? undefined : this.activation(id)?.state;
        const failure = activation ? undefined : this.errors.get(id);
        return { id, registrationId: r.registrationId, name: m.name, description: m.description, version: m.version ?? null, installed: true, trusted, enabled, running,
          connections: m.contributes.connections, installedSkills: this.assistantSkills.installed(id), operations: m.contributes.operations.map(op => publicOperation(id, op)), extensions: pluginExtensions(m.contributes),
          iconDigest: m.icon && trusted ? digest : undefined, iconName: m.iconName, healthCheck: m.contributes.healthCheck, secrets, settings, settingsSchema: m.settingsSchema, status: running ? observed : null,
          activation, error: failure?.error, activationFailure: failure?.activationFailure, activationFailedAtStartup: failure?.activationFailedAtStartup, digest, update, source: sourceSummary(r), hasRepository: r.sourceDirectory && m.repository ? true : undefined, catalogSha256: r.catalog?.entry.sha256, installationId: r.installationId };
      } catch (e) {
        const { enabled } = committed();
        const failure = this.errors.get(id);
        const missing = (e as NodeJS.ErrnoException).code === "ENOENT";
        return { id, registrationId: r.registrationId, installed: true, enabled, running: false, update, source: sourceSummary(r), installedSkills: this.assistantSkills.installed(id),
          activationFailure: failure?.activationFailure, activationFailedAtStartup: missing ? undefined : failure?.activationFailedAtStartup,
          error: missing ? "Plugin artifact missing" : failure?.error ?? (e instanceof Error && e.name === "ScreenCompileError" ? e.message : "Plugin status unavailable"), status: null, errors: validationDiagnostics(e, file) };
      }
    }));
  }
  private activation(id: string) {
    const activation = this.activating.get(id);
    return activation?.controller.signal.aborted ? undefined : activation;
  }
  private cancelActivation(id: string) {
    this.activation(id)?.controller.abort(new Error(PLUGIN_OPERATION_UNAVAILABLE));
  }
  private trackActivation(id: string, activate: (activation: Activation) => Promise<void>) {
    if (this.closed) return Promise.reject(new Error(PLUGIN_OPERATION_UNAVAILABLE));
    const controller = new AbortController(), started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    const timer = setTimeout(() => {
      activation.state = "slow";
      this.log?.(`plugin activation slow plugin=${id} elapsedMs=${elapsed()}`);
    }, this.slowActivationMs ?? 30_000);
    const done = Promise.resolve().then(() => activate(activation)).finally(() => {
      clearTimeout(timer);
      if (this.activating.get(id) === activation) this.activating.delete(id);
      activation.markInspected();
      if (activation.state === "slow") this.log?.(`plugin activation ended plugin=${id} elapsedMs=${elapsed()}`);
    });
    let markInspected!: () => void;
    const inspected = new Promise<void>(resolve => { markInspected = resolve; });
    const activation: Activation = { controller, state: "loading", done, inspected, markInspected };
    this.activating.set(id, activation);
    return done;
  }
  private enable(id: string, startup = false, attempt: ManagementAttempt = { stage: "artifact" }) {
    if (this.loaded.has(id)) return Promise.resolve();
    return this.activation(id)?.done ?? this.trackActivation(id, activation => this.enableInstalled(id, startup, attempt, activation));
  }
  private async enableInstalled(id: string, startup: boolean, attempt: ManagementAttempt, activation: Activation) {
    const started = performance.now();
    const signal = activation.controller.signal;
    try {
      const previous = this.record(id);
      if (!("installationId" in previous)) throw new Error(PLUGIN_SOURCE_READD_REQUIRED);
      const directory = this.installedDirectory(previous), artifact = await this.artifact(directory, undefined, { id, record: previous });
      if (artifact.manifest.id !== id) throw new Error("Artifact ID changed");
      if (!previous.trusted) throw new Error("Explicit plugin trust is required");
      if (artifact.digest !== previous.digest) throw new PluginArtifactChangedError();
      try {
        await this.activate({ ...previous, enabled: true }, directory, artifact, previous, false, attempt, activation);
      } catch (error) {
        if (!startup || signal.aborted || attempt.processFailure?.kind !== "processExit") throw error;
        this.log?.(`plugin startup activation retry plugin=${id}${exitDetails(attempt.processFailure)}`);
        attempt.processFailure = undefined;
        await this.activate({ ...previous, enabled: true }, directory, artifact, previous, false, attempt, activation);
      }
      if (startup) this.log?.(`plugin enable ok plugin=${id} source=${previous.sourceDirectory ? "local" : "github"} elapsedMs=${Math.round(performance.now() - started)}`);
    } catch (error) {
      signal.throwIfAborted();
      const processFailure = attempt.processFailure, kind = processFailure?.kind ?? "other";
      this.errors.set(id, { error: startup ? "Plugin activation failed" : String(error), activationFailure: kind,
        ...(startup && kind === "other" ? { activationFailedAtStartup: true } : {}) });
      if (startup) {
        const elapsedMs = Math.round(performance.now() - started);
        const exit = processFailure?.kind === "processExit" ? processFailure : undefined;
        this.warn(`Plugin startup activation failed: plugin=${id} kind=${kind} elapsedMs=${elapsedMs} stage=${attempt.stage}${exitDetails(exit)}`);
      }
      throw error;
    }
  }
  private async activate(record: InstalledPlugin, directory: string, artifact: PreparedArtifact, previous?: PluginRegistration, checkCandidate = false, attempt?: ManagementAttempt, activation?: Activation): Promise<void> {
    if (!activation) return this.trackActivation(artifact.manifest.id, current => this.activate(record, directory, artifact, previous, checkCandidate, attempt, current));
    const signal = activation.controller.signal;
    signal.throwIfAborted();
    const { manifest } = artifact, { id } = manifest;
    activation.manifest = manifest;
    activation.markInspected();
    if (attempt) attempt.stage = "settings";
    assertStoredSettings(manifest, record.settings);
    if (attempt) attempt.stage = "screen";
    const screens = Object.fromEntries(manifest.contributes.screens.filter(s => s.entry).map(s => [
      s.id, artifact.screenCode?.get(s.entry!) ?? compileScreen(directory, s.entry!),
    ]));
    if (attempt) attempt.stage = "secrets";
    const secrets = await this.runtimeSecrets(id, manifest);
    let candidate: PluginInstance | undefined;
    let candidateFailed = false;
    let committed = false;
    // Candidate notifications become visible only when this activation is committed.
    let badge: PluginBadge | undefined;
    const notifications = new Map<string, ActiveNotification>();
    const appends: Loaded["appends"] = new Map();
    const screenSignals = createPluginScreenSignals(id, record.digest);
    const secretValues = Object.values(secrets);
    try {
      if (attempt) attempt.stage = "process";
      candidate = await startPluginProcess(artifact.entry, manifest, this.prepareDataDirectory(id), structuredClone(record.settings), secrets, {
        connection: (method, key, value) => {
          if (!manifest.contributes.connections.some(item => item.id === key))
            throw new PluginPublicError("connection_invalid_request", "Declare this connection in the plugin manifest.");
          if (!this.connections || this.closed || signal.aborted || (committed &&
              (this.disabling.has(id) || this.loaded.get(id)?.instance !== candidate)))
            throw new PluginPublicError("connection_unavailable", "Account connection unavailable.");
          return this.connections.plugin(method, value);
        },
        storage: (method, key, value) => {
          if (method !== "get" && !committed) throw new PluginPublicError("storage_unavailable", "Storage writes require an active plugin.");
          return this.storageEntry(id, method, key, value);
        },
        notification: (method, key, value) => {
          if (this.closed || signal.aborted || (committed &&
              (this.disabling.has(id) || this.loaded.get(id)?.instance !== candidate))) {
            if (method === "badge") throw new PluginPublicError("badge_unavailable", "Plugin badges require a running activation.");
            throw new PluginPublicError("notification_unavailable", "Plugin notifications require a running activation.");
          }
          if (method === "badge") { badge = pluginBadge(value); return; }
          setPluginNotification(notifications, method, key, value, secretValues);
        },
        timeseries: (method, key, value) => {
          const append = typeof key === "string" && appends.get(key);
          if (!append || method !== "append" || this.loaded.get(id)?.instance !== candidate) throw new Error();
          if (secretValues.length && value && typeof value === "object" && "groups" in value) {
            assertNoPluginSecrets(value.groups, secretValues);
          }
          return append(value);
        },
        screen_channel: (method, _key, value) => {
          if (!committed || this.closed || signal.aborted || this.disabling.has(id) || this.loaded.get(id)?.instance !== candidate) {
            throw new PluginPublicError("screen_channel_unavailable", "Screen signals require an active plugin.");
          }
          let message: unknown;
          try {
            if (method !== "post" || typeof value !== "string") throw new Error();
            message = safePluginValue(JSON.parse(value), secretValues);
            assertNoPluginSecrets(message, secretValues);
          } catch {
            throw new PluginPublicError("screen_channel_invalid_message", "Screen signals require a JSON value without secrets.");
          }
          screenSignals.post(serializeScreenChannelMessage(message));
        },
      }, exited => {
        candidateFailed = true;
        if (!candidate || this.processes.get(id) !== candidate) return;
        screenSignals.clear();
        this.loaded.delete(id); this.errors.set(id, { error: "Plugin process failed; reload to recover" });
        if (this.log) void exited.then(exit => this.log?.(`plugin process ${exit ? "exited" : "failed"} plugin=${id}${exitDetails(exit)}`));
        try { this.assistantSkills.clear(id); } catch { this.errors.set(id, { error: "Plugin process failed; skill cleanup failed" }); }
      }, directory, this.cli, {
        signal,
        onFailure: failure => { if (attempt) attempt.processFailure = failure; },
      });
      if (checkCandidate) statusSchema.parse(safePluginValue(await candidate.status(), Object.values(secrets)));
      signal.throwIfAborted();
      const oldLive = this.loaded.get(id), oldProcess = this.processes.get(id);
      if (attempt) attempt.stage = "skills";
      const instance = candidate;
      await this.assistantSkills.install(directory, manifest, () => {
        signal.throwIfAborted();
        if (candidateFailed) throw new Error(PLUGIN_OPERATION_UNAVAILABLE);
        const current = this.installed.get(id)?.current;
        if (current !== previous) throw new Error(PLUGIN_REGISTRATION_CHANGED);
        this.setRecord(id, record);
        this.redactionSecrets.set(id, new Map(Object.entries(secrets)));
        this.processes.set(id, instance);
        this.loaded.set(id, { screenSchema: {}, appends, presets: artifact.presets, manifest, instance, pending: new Set(), screens, get badge() { return badge; }, notifications, screenSignals });
        committed = true;
        this.disabling.delete(id);
        this.errors.delete(id);
      }, signal);
      // Remaining calls belong to the previous process even after routing switches.
      try { await this.drainAndDispose(oldLive, oldProcess); }
      catch { this.warn("Previous plugin process disposal failed after activation"); }
    } finally {
      if (candidate && this.processes.get(id) !== candidate) {
        try { await candidate.dispose(); } catch { this.warn("Candidate plugin process disposal failed"); }
      }
    }
  }
  private async declaredSecret(id: string, name: string) {
    const m = (await this.installedArtifact(id, this.record(id))).manifest;
    if (!m.secrets.some(s => s.id === name)) throw new Error("Undeclared plugin secret");
    return m;
  }
  private async secretStatus(id: string, m: PluginManifest) {
    return { supported: this.secrets.supported, declarations: await Promise.all(m.secrets.map(async s => {
      try { return { ...s, configured: this.secrets.supported && await this.secrets.status(id, s.id) }; }
      catch { return { ...s, configured: false, error: "Secret unavailable or damaged" }; }
    })) };
  }
  private async runtimeSecrets(id: string, m: PluginManifest) {
    if (!this.secrets.supported) {
      if (m.secrets.some(s => s.required)) throw new Error("Plugin secrets unsupported on this Host (Windows required)");
      return Object.freeze({} as Record<string, string>);
    }
    const secrets: Record<string, string> = {};
    for (const s of m.secrets) {
      const value = await this.secrets.read(id, s.id);
      if (value !== undefined) secrets[s.id] = value;
      else if (s.required) throw new Error("Required plugin secret is not configured");
    }
    return Object.freeze(secrets);
  }
  /** App settings input only. Deliberately absent from management/assistant schemas. */
  setSecret(id: string, name: string, value: string): Promise<unknown> {
    const run = this.serial.then(async () => {
      if (this.closed) throw new Error("Plugin Host is closing");
      await this.declaredSecret(id, name);
      if (!this.secrets.supported) throw new Error("Plugin secrets unsupported on this Host (Windows required)");
      if (typeof value !== "string" || !value.length || Buffer.byteLength(value) > 16384) throw new Error("Invalid secret input");
      await this.changeConfiguration(id, async () => {
        await this.secrets.set(id, name, value);
        if (!this.record(id).enabled) this.rememberSecret(id, name, value);
      });
      return { configured: true, receipt: { requestId: randomUUID(), operation: "plugins.secret-set", version: 1, scope: "host", outcome: "success" } };
    });
    this.serial = run.catch(() => {}); return run;
  }
  private record(id: string) {
    const entry = this.installed.get(id);
    if (!entry) throw new Error("Plugin is not registered");
    return entry.current;
  }
  private sourceDirectory(record: InstalledPlugin & { sourceDirectory: string }, creationScope: FileAccess = LOCAL_FILE_ACCESS) {
    const directory = this.artifactDirectory(record.sourceDirectory, creationScope);
    if (path.relative(record.sourceDirectory, directory) !== "") throw new Error("Plugin source directory changed");
    return directory;
  }
  /** Host-owned extraction folder beside the registration file, never inside installed copies. */
  private staging() { return path.join(path.resolve(`${this.file}.staging`), randomUUID()); }
  private npmData() {
    // Absolute here: npm resolves relative --cache and --logs-dir against the project folder.
    const npmFolder = path.resolve(path.dirname(this.file), "plugin-npm");
    return { cache: path.join(npmFolder, "cache"), logs: path.join(npmFolder, "logs") };
  }
  /** A downloaded plugin brings its node_modules, or a lockfile that npm ci reproduces without scripts. */
  private async prepareDependencies(directory: string, progress?: PluginApplyProgress) {
    const packageFile = path.join(directory, "package.json");
    if (!existsSync(packageFile) || existsSync(path.join(directory, "node_modules"))) return;
    if (!Object.keys((readArtifactJson(packageFile) as { dependencies?: Record<string, string> }).dependencies ?? {}).length) return;
    enterApplyStage(progress, "dependencies");
    if (!["package-lock.json", "npm-shrinkwrap.json"].some(file => existsSync(path.join(directory, file)))) {
      throw GitHubSourceError.fromHost("This plugin declares dependencies without package-lock.json. Ask its author to commit the lockfile.");
    }
    try { await installScreenDependencies(directory, this.npmData(), "ci"); }
    catch (error) {
      throw new GitHubSourceError(error instanceof Error ? error.message : "Package download failed.",
        error instanceof ScreenDependencyError ? error.logMessage : "npm dependency installation failed.");
    }
  }

  private publishOrigin(record: PluginRegistration, scope?: FileAccess): PublishOrigin {
    if ("installationId" in record && !record.catalog) {
      const github = record.github;
      if (github?.commit && github.path !== undefined) {
        return { location: { owner: github.owner, repo: github.repo, path: github.path }, commit: github.commit };
      }
      if (record.sourceDirectory) {
        try { return { directory: this.sourceDirectory({ ...record, sourceDirectory: record.sourceDirectory }, scope) }; }
        catch { throw new CatalogError("publish_origin_unavailable", "The original plugin folder is unavailable."); }
      }
    }
    throw new CatalogError("publish_origin_unavailable", "This installation has no publishable origin.");
  }

  private async publicationStatus(sourceId: string, entries: CatalogEntry[], github: GitHubSource) {
    const commits = new Map<string, Promise<{ commit: string }>>();
    const listed = new Map(entries.map(entry => [entry.id, entry.sha256]));
    return Object.fromEntries(await Promise.all([...this.installed].map(async ([id, { current: record }]) => {
      if ("catalog" in record && record.catalog) return [id, {}];
      try {
        const origin = this.publishOrigin(record);
        const previous = "publications" in record ? record.publications?.[sourceId] : undefined;
        // Publishing uses the applied commit, never the current branch or release.
        if ("commit" in origin && previous && listed.has(id)) {
          const { location, commit } = origin;
          const key = [location.owner, location.repo, commit].join("/");
          const lookup = commits.get(key) ?? github.commit(location, commit);
          commits.set(key, lookup);
          if ((await lookup).commit !== commit) return [id, { available: false }];
        }
        const current = previous && publishOriginKey(origin, "directory" in origin
          ? await artifactDigestAsync(origin.directory, includeSourceFile) : undefined);
        return [id, {
          available: true,
          env: "directory" in origin ? await envFiles(origin.directory) : [],
          ...(previous ? { sha256: previous.sha256, sourceChanged: listed.get(id) !== previous.sha256, originChanged: previous.origin !== current } : {}),
        }];
      } catch { return [id, { available: false }]; }
    })));
  }

  private async publish(input: z.infer<typeof publishInput>, github: GitHubSource, creationScope: FileAccess, progress?: PluginApplyProgress) {
    const { to, sourceName, targetPlatform, minSdkVersion, minHostVersion } = input;
    assertWritableSource(to);
    const target = "installed" in input && !path.isAbsolute(to) ? await this.sources.open(to) : undefined;
    if (target) assertWritableSource(target.directory);
    const requirements = { targetPlatform, minSdkVersion, minHostVersion };
    const installed = "installed" in input ? { id: input.installed, record: this.record(input.installed), confirmEnv: input.confirmEnv } : undefined;
    const origin = installed && this.publishOrigin(installed.record, creationScope);
    const locator = "input" in input ? input.input : undefined;
    const track = "track" in input ? input.track : undefined;
    const fromGitHub = origin ? "commit" in origin : !!locator && !!parseGitHubSource(locator);
    if (!fromGitHub && (track || locator?.includes("://"))) throw new CatalogError("invalid_publish_input", "Provide a plugin folder or a GitHub plugin URL. Track applies only to GitHub.");
    if (progress) progress.sourceId = target?.sourceId;
    const destination = target?.directory ?? await catalogDirectory(to, this.access);
    const sourceId = target?.sourceId ?? createHash("sha256").update(destination).digest("hex");
    if (installed && progress) progress.sourceId = sourceId;
    if (creationScope) await catalogDirectory(destination, creationScope);
    this.copies.assertOutsideCanonical(destination);
    const stage = this.staging();
    let directory = path.join(stage, "plugin");
    let preparation = "copy the plugin into Host staging";
    let originDigest: string | undefined;
    try {
      await mkdir(stage, { recursive: true });
      if (fromGitHub) {
        const pinned = origin && "commit" in origin ? origin : undefined;
        const resolved = pinned ?? await github.resolve(locator!, { track });
        if ("candidates" in resolved) throw new CatalogError("ambiguous_source", "Use the GitHub URL of one plugin folder.");
        enterApplyStage(progress, "downloading");
        await github.download(resolved.location, "commit" in resolved ? resolved.commit : resolved.target.commit, directory, (received, total) => {
          if (progress) progress.download = { received, total };
        });
      } else {
        const source = origin && "directory" in origin ? origin.directory : this.artifactDirectory(locator!, creationScope);
        if (inside(source, destination) || inside(source, stage)) throw new CatalogError("source_overlap", "Keep the plugin folder separate from the publishing folder and Host staging.");
        this.precheckSourceManifest(source);
        // Check before copying, which would lose hard-link information.
        await readPluginDescription(source);
        await copyPluginFiles(source, directory);
      }
      directory = canonicalFilePath(directory);
      if (installed && !fromGitHub) {
        if (installed.confirmEnv && JSON.stringify(await envFiles(directory)) !== JSON.stringify(installed.confirmEnv)) {
          throw new CatalogError("publish_env_changed", "The original folder's .env files changed. Refresh and confirm the files again.");
        }
        originDigest = await artifactDigestAsync(directory);
      }
      preparation = "validate the plugin manifest";
      const manifest = this.precheckSourceManifest(directory);
      if (installed && manifest.id !== installed.id) throw new CatalogError("invalid_publish_input", "The original folder now contains a different plugin ID.");
      preparation = "prepare the plugin dependencies";
      await this.prepareDependencies(directory, progress);
      preparation = "bundle the plugin screen";
      enterApplyStage(progress, "packaging");
      const screens = screenEntries(manifest.contributes.screens);
      if (fromGitHub && (!existsSync(path.join(directory, manifest.entry)) ||
          screens.some(entry => !existsSync(path.join(directory, entry)) && !existsSync(path.join(directory, screenBundlePath(entry)))))) {
        throw new CatalogError("build_required", "Required plugin files are missing from this GitHub folder. If they are build outputs, build the plugin and publish its output folder.");
      }
      bundleScreens(directory, { preservePrepared: true });
      preparation = "load the prepared plugin files";
      const artifact = await this.artifact(directory);
      preparation = "validate the plugin Host entry";
      const errors = validatePluginSource(readFileSync(artifact.entry, "utf8"), artifact.manifest);
      if (errors.length) throw new CatalogError("invalid_plugin", "Plugin source validation failed. Run plugins validate on the prepared plugin folder.");
      preparation = "write the plugin bundle and source list";
      const result = await publishBundle(destination, stage, {
        ...pluginAbout(manifest, await readPluginDescription(directory)),
        name: manifest.name, description: manifest.description, version: manifest.version ?? null,
        icon: manifest.iconName ?? manifest.contributes.screens[0]?.icon,
      }, requirements, sourceName, (sent, total) => {
        if (!progress) return;
        if (sent === 0) enterApplyStage(progress, "publishing");
        progress.upload = { sent, total };
      });
      if (installed && origin && "installationId" in installed.record) {
        this.setRecord(installed.id, { ...installed.record, publications: {
          ...installed.record.publications, [sourceId]: { sha256: result.entry.sha256, origin: publishOriginKey(origin, originDigest) },
        } });
      }
      return result;
    } catch (error) {
      if (error instanceof IntroError) throw new CatalogError("invalid_intro", error.message);
      if (error instanceof GitHubSourceError || error instanceof MissingPluginManifestError) throw new CatalogError("invalid_publish_input", error.message);
      const value = error as { code?: string; name?: string; message?: string };
      const errno = value?.code && /^E[A-Z0-9]+$/.test(value.code) ? value.code : undefined;
      const diagnostic = errno ?? (value?.name === "ScreenCompileError" ? "screen compilation" : undefined);
      const detail = diagnostic ? " (" + diagnostic + ")" : "";
      const hint = preparation === "bundle the plugin screen" && value?.name === "ScreenCompileError"
        ? " Check the screen source and include its imported files and build dependencies, or publish a prepared folder with the screen bundle and omit the editable screen source."
        : "";
      throw catalogError(error, "Unable to " + preparation + detail + "." + hint);
    } finally {
      this.artifacts.delete(directory);
      await rm(stage, { recursive: true, force: true }).catch(() => this.warn("Unable to clean up plugin publishing staging."));
    }
  }
  /**
   * Download one commit's plugin folder into Host staging, prepare dependencies, then use
   * the same apply path as a local folder. Staging is removed whether or not it applies.
   */
  private async applyGitHub(source: GitHubSource, action: "register" | "install" | "reload" | "update", url: string, { location, target }: { location: GitHubLocation; target: Pick<GitHubTarget, "commit" | "tree" | "track"> },
    expectedId?: string, options: { inspecting?: (file: string) => void; attempt?: ManagementAttempt; progress?: PluginApplyProgress } = {}) {
    const staging = this.staging();
    const { progress } = options;
    try {
      enterApplyStage(progress, "downloading");
      await source.download(location, target.commit, staging, progress && ((received, total) => {
        progress.download = { received, ...(total !== undefined ? { total } : {}) };
      }));
      const manifest = this.precheckSourceManifest(staging, options.inspecting, () => GitHubSourceError.fromHost("No litzio-plugin.json in this GitHub folder."));
      if (options.attempt) {
        options.attempt.id ??= manifest.id;
        options.attempt.stage = "dependencies";
      }
      await this.prepareDependencies(staging, progress);
      if (options.attempt) options.attempt.stage = "artifact";
      const origin = {
        // The resolved repository, folder and track are pinned; checks and updates never re-resolve the address.
        github: { url, owner: location.owner, repo: location.repo, ...(location.ref !== undefined ? { ref: location.ref } : {}), path: location.path, track: target.track, commit: target.commit, tree: target.tree },
      };
      return await this.applySource(action, staging, { expectedId, ...options, origin });
    } finally { await rm(staging, { recursive: true, force: true }); }
  }
  /** Resolve an unpinned GitHub address by plugin ID. */
  private async githubTarget(source: GitHubSource, id: string, github: GitHubRegistration) {
    if (github.moved) throw GitHubSourceError.fromHost(PLUGIN_SOURCE_MOVED);
    if (github.path === undefined) {
      const resolved = await source.resolve(github.url, { track: github.track, id });
      if ("candidates" in resolved) throw GitHubSourceError.fromHost("Several folders at this GitHub address hold this plugin. Use its exact folder address.");
      return resolved;
    }
    const location = { owner: github.owner, repo: github.repo, ...(github.ref !== undefined ? { ref: github.ref } : {}), path: github.path };
    return { location, target: await source.target(location, github.track) };
  }

  private async applyCatalog(action: "install" | "update" | "reload", id: string, locator: string,
    progress?: PluginApplyProgress, attempt?: ManagementAttempt, pinned?: CatalogEntry, expectedSha256?: string, replace = false) {
    const { sourceId, directory } = await this.sources.open(locator);
    if (progress) progress.sourceId = sourceId;
    const previous = this.installed.get(id)?.current;
    if (action === "install") {
      if (previous && "catalog" in previous && previous.catalog?.sourceId === sourceId) {
        throw new CatalogError("plugin_already_registered", "This plugin is already installed from this source. Use plugins update.");
      }
      if (previous && !replace) {
        throw new CatalogError("plugin_already_registered", "This plugin ID is already registered from another source. Use plugins install <id> --source <source> --replace to switch.");
      }
      if (replace && !previous) {
        throw new CatalogError("source_changed", "The plugin is no longer registered. Check the source list again.");
      }
    }
    const entry = pinned ?? await this.sources.entry(directory, id);
    if (entry.id !== id || expectedSha256 && expectedSha256 !== entry.sha256) {
      throw new CatalogError("source_changed", "The selected plugin bundle changed. Check the source list again.");
    }
    const issue = compatibility(entry, this.productVersion);
    if (issue) throw issue;
    const stage = this.staging();
    try {
      await mkdir(stage, { recursive: true });
      enterApplyStage(progress, "downloading");
      const plugin = await stageBundle(directory, entry, stage, (received, total) => {
        if (progress) progress.download = { received, total };
      }).catch(async error => {
        if (action !== "reload" || !(error instanceof CatalogError) || error.code !== "bundle_missing") throw error;
        const catalog = await readCatalog(directory).catch(() => undefined);
        if (!catalog) throw error;
        const current = catalog.plugins.find(item => item.id === id);
        if (!current) throw new CatalogError(error.code, "This plugin was removed from the source. The installed copy can still be used.", "plugin-unlisted");
        if (current.sha256 !== entry.sha256) {
          throw new CatalogError(error.code, "This version is no longer in the source. Update the plugin.", "version-unlisted");
        }
        throw error;
      });
      const manifest = this.precheckSourceManifest(plugin);
      if (manifest.id !== id || (manifest.version ?? null) !== entry.version) throw new CatalogError("invalid_bundle", "The plugin ID or version differs from the source list.");
      return await this.applySource(replace ? "replace" : action, canonicalFilePath(plugin), { expectedId: id, origin: { catalog: { sourceId, entry } }, attempt, progress });
    } finally { await rm(stage, { recursive: true, force: true }); }
  }
  startUpdateChecks() {
    if (this.closed || this.updateController) return;
    this.updateController = new AbortController();
    const { signal } = this.updateController;
    const schedule = (delay: number) => {
      if (!signal.aborted) this.updateTimer = setTimeout(run, delay);
    };
    const run = async () => {
      let failed = false;
      try {
        const github = this.github.forOperation(signal);
        const entryFor = this.sources.updateEntries(signal);
        // Snapshot before any I/O, including for later entries sharing a slow catalog.
        const previous = new Map(this.updates);
        for (const [id, { current: record }] of [...this.installed]) {
          if (signal.aborted) return;
          const current = this.installed.get(id)?.current;
          if (!("installationId" in record) || record.sourceDirectory || !(record.catalog || record.github) ||
              !current || !("installationId" in current) || current.installationId !== record.installationId ||
              previous.get(id) !== this.updates.get(id)) continue;
          const check = await this.checkUpdate(id, github, entryFor, signal);
          if (check.error && !check.sourceSha256 && !signal.aborted) {
            failed = true;
            this.warn(`Plugin update check failed: plugin=${id} reason=${check.code ?? check.error}`);
          }
        }
      } catch {
        failed = true;
        if (!signal.aborted) this.warn("Plugin update check failed");
      }
      schedule(failed ? 30 * 60_000 : 6 * 60 * 60_000);
    };
    schedule(15_000);
  }

  viewUpdates() {
    return [...this.updates].flatMap(([id, { installationId, check, name, contentId }]) => {
      const record = this.installed.get(id)?.current;
      return record && "installationId" in record && record.installationId === installationId &&
        contentId && check.available && !check.error ? [{ id, name, version: check.sourceVersion, contentId }] : [];
    });
  }

  /** New content means the source differs from what this registration last applied, whatever its version text says. */
  private async checkUpdate(id: string, source: GitHubSource, entryFor: ReturnType<PluginSources["updateEntries"]>, background?: AbortSignal): Promise<UpdateCheck> {
    const record = this.record(id);
    if (!("installationId" in record)) return { currentVersion: null, sourceVersion: null, available: false, error: PLUGIN_SOURCE_READD_REQUIRED };
    const previous = this.updates.get(id);
    let name = id, currentVersion: string | null = null;
    try {
      const { manifest } = await this.installedArtifact(id, record);
      currentVersion = manifest.version ?? null;
      name = manifest.name ?? id;
    } catch { /* list reports the installed copy */ }
    background?.throwIfAborted();
    const save = (check: UpdateCheck, contentId?: string) => {
      const current = this.installed.get(id)?.current;
      // An incompatible entry is a successful read. Keep its reason for Settings.
      if (background && (background.aborted || (check.error && !contentId) ||
          this.updates.get(id) !== previous || !current || !("installationId" in current) ||
          current.installationId !== record.installationId)) return check;
      this.updates.set(id, { installationId: record.installationId, check, name, contentId });
      return check;
    };
    let check: UpdateCheck;
    if (record.catalog) {
      currentVersion = record.catalog.entry.version;
      try {
        const entry = await entryFor(record.catalog.sourceId, id);
        const issue = compatibility(entry, this.productVersion);
        check = { currentVersion, sourceVersion: entry.version, sourceSha256: entry.sha256, available: entry.sha256 !== record.catalog.entry.sha256,
          ...(issue ? { code: issue.code, error: issue.message } : {}) };
      } catch (error) {
        const issue = catalogError(error);
        check = { currentVersion, sourceVersion: null, available: false, code: issue.code, error: issue.message };
      }
      return save(check, check.sourceSha256);
    }
    if (record.github && !record.sourceDirectory) {
      try {
        const { target } = await this.githubTarget(source, id, record.github);
        check = { currentVersion, sourceVersion: target.version, available: target.tree !== record.github.tree, track: target.track };
        return save(check, target.tree);
      } catch (error) { check = { currentVersion, sourceVersion: null, available: false, error: error instanceof GitHubSourceError ? error.message : "GitHub update check failed." }; }
      return save(check);
    }
    try {
      if (!record.sourceDirectory) throw new Error(PLUGIN_SOURCE_UNAVAILABLE);
      const directory = this.sourceDirectory({ ...record, sourceDirectory: record.sourceDirectory });
      const available = this.copies.sourceDigest(directory) !== record.sourceDigest;
      let sourceVersion: string | null = null;
      try { sourceVersion = validateManifest(readArtifactJson(path.join(directory, "litzio-plugin.json"))).version ?? null; } catch { /* update reports diagnostics */ }
      check = { currentVersion, sourceVersion, available };
    } catch { check = { currentVersion, sourceVersion: null, available: false, error: PLUGIN_SOURCE_UNAVAILABLE }; }
    return save(check);
  }
  private async disable(id: string, attempt?: ManagementAttempt) {
    this.disabling.add(id);
    const activation = this.activating.get(id);
    this.cancelActivation(id);
    await activation?.done.catch(() => {});
    let skillCleanupError: unknown;
    try { this.assistantSkills.clear(id); } catch (error) { skillCleanupError = error; }
    const live = this.loaded.get(id), instance = this.processes.get(id); this.loaded.delete(id);
    if (attempt) attempt.stage = "process";
    try { await this.drainAndDispose(live, instance); }
    catch { this.errors.set(id, { error: "Plugin disposal failed; reload to recover" }); throw new Error("Plugin disposal failed; reload to recover"); }
    finally { this.processes.delete(id); }
    if (skillCleanupError) {
      if (attempt) attempt.stage = "skills";
      throw skillCleanupError;
    }
  }
  private async drainAndDispose(live?: Loaded, instance?: PluginInstance) {
    if (live) {
      live.screenSignals.clear();
      await Promise.allSettled([...live.pending]);
    }
    await instance?.dispose();
  }
  /** Configuration changes restart the installed copy and never read the source. */
  private async changeConfiguration(id: string, change: () => Promise<void> | void) {
    const record = this.record(id);
    const activation = this.activation(id);
    const restart = record.enabled || Boolean(activation);
    if (restart) { this.restarting = true; this.disabling.add(id); }
    try {
      if (activation) {
        this.cancelActivation(id);
        await activation.done.catch(() => {});
      }
      await change();
      if (restart) {
        this.updateRecord(id, { enabled: false });
        await this.disable(id);
        await this.enable(id);
      }
    } finally { this.restarting = false; this.disabling.delete(id); }
  }
  private precheckSourceManifest(directory: string, inspecting = (_file: string) => {},
    missing = () => new MissingPluginManifestError()) {
    const file = path.join(directory, "litzio-plugin.json");
    try {
      const entry = lstatSync(file, { throwIfNoEntry: false });
      if (!entry) throw missing();
      if (!entry.isFile()) throw new Error("Plugin manifest must be a real file");
      return validateManifest(readArtifactJson(file));
    } catch (error) {
      inspecting("litzio-plugin.json");
      if ((error as NodeJS.ErrnoException).code === "ENOENT") throw missing();
      throw error;
    }
  }
  /** Stage the same local snapshot for folder registration, install, reload and update. */
  private async applySource(action: "register" | "install" | "reload" | "update" | "replace", sourceDirectory: string,
    { expectedId, inspecting = () => {}, origin, attempt, progress }: { expectedId?: string; inspecting?: (file: string) => void; origin?: Pick<InstalledPlugin, "sourceDirectory" | "github" | "catalog">; attempt?: ManagementAttempt; progress?: PluginApplyProgress } = {}) {
    if (!origin) {
      const manifest = this.precheckSourceManifest(sourceDirectory, inspecting);
      if (attempt) attempt.id ??= manifest.id;
    }
    enterApplyStage(progress, "replacing");
    const copy = await this.copies.copy(sourceDirectory);
    let applied = false;
    try {
      inspecting("litzio-plugin.json");
      const manifest = validateManifest(readArtifactJson(path.join(copy.directory, "litzio-plugin.json")));
      const { id } = manifest;
      if (expectedId && id !== expectedId) throw new Error("Artifact ID changed");
      const previous = this.installed.get(id)?.current;
      if (!origin?.catalog && previous && "catalog" in previous && previous.catalog) {
        throw new CatalogError("plugin_already_registered", "This plugin ID is already registered from a plugin source.");
      }
      if (action !== "register") {
        const activation = this.activating.get(id);
        this.cancelActivation(id);
        await activation?.done.catch(() => {});
      }
      if (action === "register" && previous && "installationId" in previous && (previous.enabled || this.activation(id))) throw new Error("Disable the plugin before replacing its registration");
      if (action === "reload" && !previous?.trusted) throw new Error("Explicit plugin trust is required");

      const screens = manifest.contributes.screens.filter(screen => screen.entry);
      inspecting("package.json");
      const packageFile = path.join(copy.directory, "package.json");
      const dependencies = existsSync(packageFile) &&
        Object.keys((readArtifactJson(packageFile) as { dependencies?: Record<string, string> }).dependencies ?? {}).length > 0;
      const hasBundle = screens.some(screen => existsSync(path.join(copy.directory, screenBundlePath(screen.entry!))));
      // Bundled distributions need no npm tree. Rebuild from editable sources when
      // local dependencies are available, or when a dependency-free bundle exists.
      if (!origin?.catalog && screens.length && (dependencies ? existsSync(path.join(copy.directory, "node_modules")) : hasBundle)) {
        bundleScreens(copy.directory, { preservePrepared: true });
      }
      const artifact = await this.artifact(copy.directory, inspecting);
      inspecting(artifact.manifest.entry);
      if (action === "install" || origin?.catalog) {
        const errors = validateHostEntry(artifact);
        if (errors.length) return { id, errors };
      }
      const operationNames = manifest.contributes.operations.map(op => `${id}.${op.id}`);
      this.assertOperationNamesAvailable(id, operationNames);
      // A source change gets fresh trust from the explicit replacement request.
      const kept = action === "update" ? previous : undefined;
      const trusted = kept ? !!kept.trusted : action !== "register";
      const active = action === "replace" ? !!previous?.enabled : kept ? kept.enabled && trusted : trusted;
      const registrationId = action !== "replace" && trusted && previous && "installationId" in previous ? previous.registrationId : randomUUID();
      const record: InstalledPlugin = { registrationId,
        installationId: copy.installationId, ...(origin ?? { sourceDirectory }), sourceDigest: copy.sourceDigest,
        digest: artifact.digest, trusted, enabled: active, settings: previous?.settings ?? {}, operationNames,
        ...(previous && "publications" in previous ? { publications: previous.publications } : {}) };
      const retainedDataDirectory = !previous && (action === "register" || action === "install") ? await this.removeDataDirectory(id) : undefined;
      if (active) {
        enterApplyStage(progress, "restarting");
        await this.activate(record, copy.directory, artifact, previous, true, attempt);
      }
      else {
        if (attempt) attempt.stage = "settings";
        assertStoredSettings(manifest, record.settings);
        this.setRecord(id, record);
        this.errors.delete(id);
      }
      applied = true;
      this.updates.delete(id);
      this.reportedDigests.delete(id);
      if (previous) this.removeCopy(previous);
      return { id, ...(retainedDataDirectory ? { retainedDataDirectory } : {}) };
    } finally {
      if (!applied) this.removeCopy(copy);
    }
  }
  /** The loaded manifest owns identity; never infer plugin IDs by splitting operation names. */
  viewOperationOwner(operation: string): string | undefined {
    return [...this.loaded.values()].find(live => live.manifest.contributes.operations.some(op => `${live.manifest.id}.${op.id}` === operation))?.manifest.id ??
      [...this.activating.keys()].find(id => this.activation(id) && (this.installed.get(id)?.current.operationNames.includes(operation) ||
        this.activation(id)?.manifest?.contributes.operations.some(op => `${id}.${op.id}` === operation)));
  }
  /** Waits for starting plugins that provide what a query needs. Others, and failed ones, are left out. */
  private async waitForContributions(needed: (manifest: PluginManifest) => boolean) {
    await Promise.allSettled([...this.activating.keys()].map(async id => {
      const activation = this.activation(id);
      if (!activation || this.loaded.has(id)) return;
      await activation.inspected;
      if (activation.manifest && needed(activation.manifest)) await this.waitForActivation(id);
    }));
  }
  /** Naming a reader waits only for its own plugin. */
  async timeseriesReaders(file: string, operation?: string) {
    const matches = (reader: { extensions: string[] }) => fileActionMatchDepth(reader, file) > 0;
    await this.waitForContributions(({ id, contributes }) => contributes.timeseriesReaders.some(reader =>
      matches(reader) && (!operation || `${id}.${reader.operation}` === operation)));
    return [...this.loaded].flatMap(([plugin, live]) => {
      const record = this.installed.get(plugin)?.current;
      if (!record) return [];
      const active = () => {
        const current = this.installed.get(plugin)?.current;
        return !this.closed && this.loaded.get(plugin) === live && !this.disabling.has(plugin) &&
          current?.enabled && current.trusted && current.digest === record.digest;
      };
      if (!active()) return [];
      return live.manifest.contributes.timeseriesReaders.filter(matches).map(reader => {
        const op = live.manifest.contributes.operations.find(op => op.id === reader.operation)!;
        const operation = plugin + "." + op.id;
        return {
          declaration: { ...reader, operation, title: op.title!, plugin, pluginName: live.manifest.name },
          digest: record.digest, active,
          bind(id: string, append: (batch: unknown) => Promise<void>) {
            live.appends.set(id, append);
            return () => live.appends.delete(id);
          },
          invoke: async (input: { id: string; path?: string; definition?: string }) => {
            if (!active()) throw new Error(PLUGIN_OPERATION_UNAVAILABLE);
            const name = input.path ? operation : plugin + "." + op.status!.operation;
            const reply = await this.invokeOperation(name, input);
            if (!active() || reply.receipt.outcome !== "success") throw new Error(PLUGIN_OPERATION_UNAVAILABLE);
            return reply.result as { id: string; state?: string };
          },
        };
      });
    });
  }

  /** Naming a preset (`<plugin>/<id>`) waits only for its own plugin. */
  async timeseriesPresets(name?: string) {
    await this.waitForContributions(({ id, contributes }) => contributes.timeseriesPresets.some(preset =>
      !name || `${id}/${preset.id}` === name));
    return [...this.loaded].flatMap(([id, live]) => {
      const record = this.installed.get(id)?.current;
      return record?.enabled && record.trusted && !this.disabling.has(id) ? live.presets : [];
    });
  }

  /** The declaration of an enabled plugin's public operation, for callers that check its schemas before invoking it. */
  async operationDeclaration(name: string) {
    const id = this.viewOperationOwner(name);
    if (!id) return undefined;
    try { await this.waitForActivation(id); }
    catch { return undefined; }
    const manifest = this.loaded.get(id)?.manifest;
    const op = manifest?.contributes.operations.find(op => `${manifest.id}.${op.id}` === name);
    return manifest && op ? { pluginId: manifest.id, ...op } : undefined;
  }
  private async waitForActivation(id: string) {
    const activation = this.activation(id);
    if (!activation || this.loaded.has(id)) return;
    try { await activation.done; }
    catch { throw new Error(PLUGIN_OPERATION_UNAVAILABLE); }
    if (this.closed || this.disabling.has(id) || activation.controller.signal.aborted) throw new Error(PLUGIN_OPERATION_UNAVAILABLE);
  }
  viewBadges(): Record<string, PluginBadge> {
    if (this.closed) return {};
    return Object.fromEntries([...this.loaded].flatMap(([id, loaded]) => {
      const badge = loaded.badge;
      return badge ? [[id, badge]] : [];
    }));
  }
  viewNotifications() {
    if (this.closed) return [];
    // A pending configuration write can fail without ending the active instance.
    return [...this.loaded.values()].flatMap(({ manifest, notifications }) =>
      [...notifications.values()].map(notification => ({
        ...notification, plugin: manifest.id, name: manifest.name,
      })));
  }
  readScreenSignals(polls: ScreenSignalPoll[]) {
    if (this.closed) return [];
    return polls.flatMap(({ plugin, after }) => this.disabling.has(plugin) ? [] : this.loaded.get(plugin)?.screenSignals.read(after) ?? []);
  }
  screenRevision(plugin: string, screen: string) {
    const live = this.loaded.get(plugin);
    if (!live || this.disabling.has(plugin) || !Object.hasOwn(live.screens, screen)) return;
    return this.record(plugin).digest;
  }
  /** A partial startup or configuration restart is not an empty list of file actions. */
  fileActionsState() {
    return this.closed ? "unavailable" : this.activating.size || this.restarting ? "loading" : "ready";
  }
  viewScreens(includeCode = true) {
    const ready = [...this.loaded.values()].flatMap(live => live.manifest.contributes.screens.map(screen => ({
      plugin: live.manifest.id,
      ...(live.screens[screen.id] ? { ...(includeCode ? { code: live.screens[screen.id] } : {}), codeRevision: this.record(live.manifest.id).digest } : {}),
      iconDigest: live.manifest.icon ? this.record(live.manifest.id).digest : undefined,
      ...screen,
      fileActions: this.disabling.has(live.manifest.id) ? [] : live.manifest.contributes.fileActions.filter(action => action.screenId === screen.id),
    })));
    const loading = [...this.activating.keys()].flatMap(id => {
      const activation = this.activation(id), record = this.installed.get(id)?.current;
      if (this.loaded.has(id) || !activation?.manifest || !record?.trusted || !("installationId" in record)) return [];
      const { manifest } = activation;
      return activation.manifest.contributes.screens.map(screen => ({
        ...screen, plugin: id, activation: activation.state, code: undefined, codeRevision: undefined, iconDigest: activation.manifest?.icon ? record.digest : undefined,
        fileActions: this.disabling.has(id) ? [] : manifest.contributes.fileActions.filter(action => action.screenId === screen.id),
      }));
    });
    return [...ready.map(screen => ({ ...screen, activation: undefined })), ...loading];
  }
  /** Assistant admission is narrower than CLI invocation; execution/publication stay shared. */
  async invokeAssistantOperation(name: string, input: unknown) {
    const id = this.viewOperationOwner(name);
    if (id && !this.loaded.has(id)) {
      try { await this.waitForActivation(id); }
      catch { throw Object.assign(new Error(PLUGIN_OPERATION_UNAVAILABLE), { kind: "unavailable" }); }
    }
    const live = id ? this.loaded.get(id) : undefined;
    const op = live?.manifest.contributes.operations.find(op => `${live.manifest.id}.${op.id}` === name);
    if (this.closed || !live || !op) throw Object.assign(new Error("Plugin operation unavailable"), { kind: "unavailable" });
    if (op.effect !== "read" || !op.assistant && live.manifest.contributes.healthCheck !== op.id)
      throw Object.assign(new Error("Plugin operation is not available to the assistant"), { kind: "forbidden" });
    const secrets = this.secretValues(live.manifest.id);
    const reply = await this.invokeOperation(name, input);
    if ("error" in reply) return reply;
    try {
      // The common path masks values and preserves schema keys. Before AI
      // publication, refuse any remaining literal secret anywhere in the JSON.
      assertNoPluginSecrets(reply.result, secrets);
      return reply;
    } catch (error) {
      return { ...publicOperationError(error, "read"), receipt: { ...reply.receipt, outcome: "failure" } };
    }
  }
  async invokeOperation(name: string, input: unknown, folder?: string, screenOwner?: string) {
    const id = screenOwner ?? this.viewOperationOwner(name);
    if (id && !this.loaded.has(id)) await this.waitForActivation(id);
    const live = id ? this.loaded.get(id) : undefined;
    const local = screenOwner && name.startsWith(`${screenOwner}.`) ? name.slice(screenOwner.length + 1) : undefined;
    const op = live?.manifest.contributes.operations.find(op => `${live.manifest.id}.${op.id}` === name) ??
      (local && live?.manifest.contributes.screens.some(screen => screen.entry) && Object.hasOwn(live.instance.operations, local) ?
        { id: local, version: 1, effect: "write" as const, scope: "host", assistant: false, inputSchema: live.screenSchema, outputSchema: live.screenSchema } : undefined);
    if (this.closed || !live || !op) throw new Error(PLUGIN_OPERATION_UNAVAILABLE);
    const record = this.record(live.manifest.id);
    if (!record.trusted || (await this.installedArtifact(live.manifest.id, record)).digest !== record.digest) throw new Error("Artifact changed; reload the plugin");
    if (this.disabling.has(live.manifest.id) || this.loaded.get(live.manifest.id) !== live) throw new Error("Plugin is stopping");
    if (op.scope === "folder") throw new Error("Folder-scoped plugin operations are unsupported in stage 1");
    const requestId = randomUUID();
    const validate = op.inputSchema === live.screenSchema ? operationValidator(live.screenSchema) : operationInputValidator(op.inputSchema);
    if (!validate(input)) {
      const inputIssues = publicInputIssues(validate.errors, op.inputSchema, this.secretValues(live.manifest.id));
      const message = "Invalid operation input: " + inputIssues.map(issue => `${issue.path}: ${issue.reason}`).join(" ");
      return { errorKind: "invalid_input", error: message, inputIssues, receipt: { requestId, operation: name, version: op.version, scope: folder ?? "host", outcome: "refused" } };
    }
    const secrets = this.secretValues(live.manifest.id);
    const run = Promise.resolve().then(() => live.instance.operations[op.id]!(input)); live.pending.add(run);
    try {
      const result = publicOperationResult(op, await run, secrets);
      if (live.manifest.contributes.healthCheck === op.id) healthCheckResultSchema.parse(result);
      return { result, receipt: { requestId, operation: name, version: op.version, scope: folder ?? "host", outcome: "success" } };
    } catch (error) {
      return { ...publicOperationError(error, op.effect, secrets), receipt: { requestId, operation: name, version: op.version, scope: folder ?? "host", outcome: op.effect === "write" ? "uncertain" : "failure" } };
    } finally { live.pending.delete(run); }
  }
  private storageEntry(id: string, method: unknown, key: unknown, value: unknown) {
    if (method !== "get" && method !== "set" && method !== "delete") {
      throw new PluginPublicError("storage_invalid_action", "Storage action must be get, set or delete.");
    }
    return this.storage.run(id, method, key, value);
  }

  private async invokeStorage(action: "screen-storage" | "storage-show" | "storage-clear", input: StorageInput) {
    const screen = action === "screen-storage";
    const id = screen ? input.plugin : input.id;
    const effect = action === "storage-show" || screen && input.method === "get" ? "read" : "write";
    const receipt = (outcome: OperationReceipt["outcome"]): OperationReceipt => ({
      requestId: randomUUID(), operation: screen ? "plugins.screen-storage" : `plugins.${action}`, version: 1, scope: "host", outcome,
    });
    try {
      if (typeof id !== "string" || !/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/.test(id)) {
        throw new PluginPublicError("storage_invalid_plugin", "Supply a valid plugin ID.");
      }
      if (screen) {
        const live = this.loaded.get(id);
        if (this.disabling.has(id) || !live?.manifest.contributes.screens.some(screen => screen.entry)) {
          throw new PluginPublicError("storage_unavailable", "Storage requires an active plugin screen.");
        }
        const result = await this.storageEntry(id, input.method, input.key, input.value);
        return { result, receipt: receipt("success") };
      }
      if (action === "storage-show") {
        const storage = await this.storage.run(id, "show");
        return { id, storage, receipt: receipt("success") };
      }
      await this.storage.run(id, "clear");
      return { id, receipt: receipt("success") };
    } catch (error) {
      return { ...publicOperationError(error, effect), receipt: receipt("failure") };
    }
  }

  applyProgress() { return structuredClone([...this.applyAttempts.values()].reverse()); }

  invoke(action: string, args: StorageInput & { template?: "greet" | "screen" | "chart"; directory?: string; digest?: string; registrationId?: string; trust?: boolean; settings?: Record<string, unknown>; operation?: string; version?: number; input?: unknown; name?: string; job?: string; root?: string; file?: string; files?: string[]; requestIds?: string[]; output?: string; requestId?: string; source?: string; sourceName?: string; track?: GitHubTrack; to?: string; installed?: string; confirmEnv?: string[]; targetPlatform?: string; minSdkVersion?: string; minHostVersion?: string; sha256?: string; replace?: boolean; ids?: string[] | "all" } = {}, creationScope: FileAccess = LOCAL_FILE_ACCESS, observationId?: string): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error("Plugin Host is closing"));
    if (action === "screen-invoke") return this.invokeOperation(args.operation!, args.input, undefined, args.plugin);
    if (action === "invoke") return this.invokeOperation(args.operation!, args.input);
    // Do not send an unconditional id for a retry: older Hosts must fail closed.
    const retryStorage = action === "storage-clear" && Object.hasOwn(args, "unregisteredId")
      ? z.strictObject({ unregisteredId: pluginId }).parse(args) : undefined;
    if (action === "storage-clear" && !retryStorage) z.strictObject({ id: z.unknown().optional() }).parse(args);
    if (action === "screen-storage" || action === "storage-show" || action === "storage-clear" && !retryStorage) return this.invokeStorage(action, args);
    const publishing = action === "publish" ? publishInput.parse(args) : undefined;
    const about = action === "about" ? aboutInput.parse(args) : undefined;
    const mirroring = action === "mirror" ? mirrorInput.parse(args) : undefined;
    const cleaning = action === "cleanup-bundles" ? cleanupInput.parse(args) : undefined;
    const unpublishing = action === "unpublish" ? unpublishInput.parse(args) : undefined;
    const catalogInstall = action === "install" && args.id !== undefined && args.source !== undefined ? catalogInstallInput.parse(args) : undefined;
    const creatingSource = action === "source-create" ? sourceCreateInput.parse(args) : undefined;
    const sourceLocator = ["source-add", "source-remove", "source-show", "source-writable", "source-publications"].includes(action) ? sourceLocatorInput.parse(args).source : creatingSource?.source;
    if (action === "source-list") z.strictObject({}).parse(args);
    else if (!retryStorage && !cleaning && !about && !publishing && !mirroring && !unpublishing && !catalogInstall && !sourceLocator) pluginManagementSchema.parse({ action, ...args });
    if (action === "list") return this.list().then(plugins => ({ plugins, pluginSdkVersion: SDK_VERSION }));
    const github = this.github.forOperation();
    if (action === "source-plugins") return github.find(args.source!).then(found => ({ ...found,
      receipt: { requestId: randomUUID(), operation: "plugins.source-plugins", version: 1, scope: "host", outcome: "success" } }));
    const attempt: ManagementAttempt | undefined = this.log && managementLogActions.has(action) ? { id: args.id, stage: "artifact" } : undefined;
    let started: number, source: "github" | "local" | "catalog" | undefined;
    let progress: PluginApplyProgress | undefined;
    const beginProgress = (action: PluginApplyProgress["action"], target: string, willRestart: boolean, sourceId?: string) => {
      const requestId = observationId ?? randomUUID();
      progress = { requestId, target, action, sourceId, willRestart, stages: ["checking"], stageStartedAt: Date.now() };
      this.applyAttempts.delete(requestId);
      this.applyAttempts.set(requestId, progress);
      // The queue has one active apply. Keep a bounded tail so observers can catch short phases.
      if (this.applyAttempts.size > 32) this.applyAttempts.delete(this.applyAttempts.keys().next().value!);
    };
    const finishProgress = (outcome: "success" | "failure", error?: unknown) => {
      if (!progress || progress.finishedAt !== undefined) return;
      progress.finishedAt = Date.now();
      if (outcome === "failure") {
        progress.error = applyFailureMessage(error);
        if (error instanceof CatalogError) {
          progress.code = error.code;
          if (error.reason) progress.reason = error.reason;
        }
      }
    };
    const logResult = (outcome: "success" | "failure", error?: unknown) => {
      if (!attempt) return;
      const operation = action === "unregister" ? "remove" : action;
      const elapsedMs = Math.round(performance.now() - started);
      const processFailure = attempt.processFailure;
      const detail = outcome === "failure"
        ? ` kind=${processFailure?.kind ?? "other"} stage=${attempt.stage}${exitDetails(processFailure?.kind === "processExit" ? processFailure : undefined)}: ${describeManagementError(error, attempt.stage)}`
        : "";
      this.log?.(`plugin ${operation} ${outcome === "success" ? "ok" : "failed"} plugin=${attempt.id ?? "(unknown)"}${source ? ` source=${source}` : ""} elapsedMs=${elapsedMs}${detail}`);
    };
    const interruptId = ["disable", "unregister", "reload", "update"].includes(action) ? args.id : undefined;
    // A reload candidate may be occupying the management queue while it activates.
    if (interruptId) this.cancelActivation(interruptId);
    let finishEnable: (() => Promise<unknown>) | undefined;
    // Registration and catalog reads use atomically replaced files. A reopened
    // Settings tab can render the row while application still owns the queue.
    const readingSource = ["about", "source-list", "source-show", "source-writable", "source-publications"].includes(action);
    const run = (readingSource ? Promise.resolve() : this.serial).then(async () => {
      if (this.closed) throw new Error("Plugin Host is closing");
      if (interruptId) {
        const activation = this.activating.get(interruptId);
        this.cancelActivation(interruptId);
        await activation?.done.catch(() => {});
      }
      started = performance.now();
      if (action === "register" || action === "install") source = catalogInstall ? "catalog" : args.source ? "github" : "local";
      let id = args.id!;
      const receipt = (outcome: "success" | "failure", error?: unknown) => {
        finishProgress(outcome, error);
        logResult(outcome, error);
        return { requestId: randomUUID(), operation: `plugins.${action}`, version: 1, scope: "host", outcome };
      };
      const catalogFailure = (error: unknown, fallback?: string) => {
        const issue = catalogError(error, fallback);
        return { code: issue.code, error: issue.message, ...(issue.reason ? { reason: issue.reason } : {}), receipt: receipt("failure", issue) };
      };
      if (about) {
        try {
          if (about.source) {
            const { directory, sourceId } = await this.sources.open(about.source);
            const entry = (await readCatalog(directory)).plugins.find(item => item.id === about.id);
            if (!entry) throw new CatalogError("plugin_not_listed", "The plugin is no longer listed by this source.");
            if (about.sha256 && about.sha256 !== entry.sha256) throw new CatalogError("source_changed", "The selected plugin bundle changed. Check the source list again.");
            return { id, sourceId, sha256: entry.sha256, about: await readSourceAbout(directory, entry), receipt: receipt("success") };
          }
          const record = this.record(id);
          if (!("installationId" in record)) throw new CatalogError("invalid_plugin", PLUGIN_SOURCE_READD_REQUIRED);
          const { manifest, digest } = await this.installedArtifact(id, record);
          if (manifest.id !== id || digest !== record.digest) throw new CatalogError("artifact_changed", "Artifact changed; reload the plugin");
          const description = await readPluginDescription(this.installedDirectory(record), true).catch(() => ({ intro: null }));
          return { id, installationId: record.installationId, about: { formatVersion: 1, id, usage: pluginUsage(manifest), ...description }, receipt: receipt("success") };
        } catch (error) { return catalogFailure(error, "Unable to read the plugin description."); }
      }
      if (action === "source-list" || sourceLocator) {
        try {
          if (action === "source-list") return { sources: await this.sources.list(), receipt: receipt("success") };
          if (action === "source-add") return { source: await this.sources.add(sourceLocator!), receipt: receipt("success") };
          if (creatingSource) return { source: await this.sources.add(creatingSource.source, creatingSource.name, creationScope), receipt: receipt("success") };
          if (action === "source-remove") return { source: await this.sources.remove(sourceLocator!), receipt: receipt("success") };
          const { directory, sourceId, official } = await this.sources.open(sourceLocator!);
          if (action === "source-writable") {
            if (isWebSource(directory)) return { writable: false, receipt: receipt("success") };
            if (creationScope) await catalogDirectory(directory, creationScope);
            return { writable: await catalogWritable(directory), receipt: receipt("success") };
          }
          if (action === "source-publications") assertWritableSource(directory);
          const catalog = await readCatalog(directory);
          if (action === "source-publications") return { publications: await this.publicationStatus(sourceId, catalog.plugins, github), receipt: receipt("success") };
          const extensions = await readExtensions(directory, catalog);
          const plugins = catalog.plugins.map(entry => {
            const issue = compatibility(entry, this.productVersion);
            const known = extensions?.get(entry.file);
            return { ...entry, ...(known && { extensions: known }), compatible: !issue, ...(issue ? { code: issue.code, error: issue.message } : {}) };
          });
          return { sourceId, name: catalog.name, ...(official ? { official } : {}), formatVersion: catalog.formatVersion, plugins, receipt: receipt("success") };
        } catch (error) { return catalogFailure(error); }
      }
      if (publishing) {
        beginProgress("publish", "installed" in publishing ? publishing.installed : "plugin source", false,
          "installed" in publishing && sha256.safeParse(publishing.to).success ? publishing.to : undefined);
        try { return { ...await this.publish(publishing, github, creationScope, progress), receipt: receipt("success") }; }
        catch (error) { return catalogFailure(error, "Unable to prepare and publish the plugin. Check the build output, dependencies, and source folder."); }
      }
      if (mirroring) {
        try {
          const official = (await this.sources.list()).find(source => source.official);
          if (!official) throw new CatalogError("source_unavailable", "This build has no official plugin source.");
          const officialTarget = new CatalogError("source_official", "Plugins cannot be imported into the official source.");
          if (mirroring.to === official.sourceId ||
              (isWebSource(mirroring.to) || path.isAbsolute(mirroring.to)) && normalizeSourceAddress(mirroring.to) === official.path) {
            throw officialTarget;
          }
          assertWritableSource(mirroring.to);
          const target = await this.sources.open(mirroring.to, true);
          if (target.official) throw officialTarget;
          assertWritableSource(target.directory);
          if (creationScope) await catalogDirectory(target.directory, creationScope);
          const origin = await this.sources.open(official.sourceId);
          if (origin.directory === target.directory) throw officialTarget;
          return { ...await mirrorBundles(origin.directory, target.directory, mirroring.ids), receipt: receipt("success") };
        } catch (error) { return catalogFailure(error); }
      }
      if (retryStorage) {
        // Run in the management queue so installation cannot race the guard and clear.
        const id = retryStorage.unregisteredId;
        let records;
        try { records = readPluginRegistrations(this.file); }
        catch { /* A failed read, like a missing registry, cannot authorize cleanup. */ }
        if (!records) return { code: "registration_unavailable", error: "Could not verify plugin registrations.", receipt: receipt("failure") };
        if (this.installed.has(id) || Object.hasOwn(records, id)) {
          return { code: "plugin_already_registered", error: "The plugin is installed again.", receipt: receipt("failure") };
        }
        return this.invokeStorage("storage-clear", { id });
      }
      const removal = unpublishing ?? cleaning;
      if (removal) {
        try {
          assertWritableSource(removal.source);
          const target = await this.sources.open(removal.source, true);
          if (target.official) throw new CatalogError("source_official", "Plugins cannot be unpublished from the official source.");
          assertWritableSource(target.directory);
          if (creationScope) await catalogDirectory(target.directory, creationScope);
          const result = "files" in removal ? await cleanupBundles(target.directory, removal.files)
            : await unpublishBundle(target.directory, removal.id, removal.sha256);
          return { ...result, receipt: receipt("success") };
        } catch (error) { return catalogFailure(error); }
      }
      if (action === "install") {
        let file = "artifact directory";
        try {
          if (catalogInstall) {
            beginProgress("install", id, !catalogInstall.replace || !!this.installed.get(id)?.current.enabled, sha256.safeParse(catalogInstall.source).data);
            const result = await this.applyCatalog("install", id, catalogInstall.source, progress, attempt, undefined, catalogInstall.sha256, catalogInstall.replace);
            if (result.errors) return { id, valid: false, errors: result.errors, receipt: receipt("failure", new Error("Plugin source validation failed")) };
            return { ...result, plugins: await this.list(), receipt: receipt("success") };
          }
          if (args.source) {
            beginProgress("install", args.source, true);
            file = "GitHub source";
            const resolved = await github.resolve(args.source, { track: args.track });
            if ("candidates" in resolved) return { valid: false, plugins: resolved.candidates, errors: [{ file, line: null, column: null, kind: "GitHub source unavailable", path: "source", code: "github_source",
              message: "This address holds several plugins. Install one with its folder address from plugins[].source." }], receipt: receipt("failure", GitHubSourceError.fromHost("This address holds several plugins. Install one with its folder address.")) };
            const result = await this.applyGitHub(github, "install", args.source, resolved, undefined, { inspecting: current => { file = current; }, attempt, progress });
            id = result.id;
            if (result.errors) return { id, valid: false, errors: result.errors, receipt: receipt("failure", new Error("Plugin source validation failed")) };
            return { ...result, plugins: await this.list(), receipt: receipt("success") };
          }
          const requested = args.directory ?? path.join(this.authoringAccess().roots[0]!, id);
          const directory = this.artifactDirectory(requested, creationScope);
          const result = await this.applySource("install", directory, { expectedId: args.id, inspecting: current => { file = current; }, attempt });
          id = result.id;
          if (result.errors) return { id, valid: false, errors: result.errors, receipt: receipt("failure", new Error("Plugin source validation failed")) };
          return { ...result, plugins: await this.list(), receipt: receipt("success") };
        } catch (error) {
          if (catalogInstall) return { id, valid: false, ...catalogFailure(error, "Could not install the plugin bundle. Check the plugin files and settings.") };
          return { id, valid: false, errors: validationDiagnostics(error, file), receipt: receipt("failure", error) };
        }
      }
      if (action === "scaffold") {
        const access = args.directory === undefined ? this.authoringAccess(true) : this.access;
        const expected = args.directory === undefined ? path.join(access!.roots[0]!, id) : undefined;
        const directory = args.directory ?? expected!;
        this.copies.assertOutside(directory);
        return { ...scaffoldPlugin(directory, id, access, creationScope, args.template, expected), receipt: receipt("success") };
      }
      if (action === "bundle" || action === "dependencies") {
        const directory = this.artifactDirectory(args.directory!, creationScope);
        // The target folder is outside installed copies; the files written there must be too.
        const outside = (file: string) => this.copies.assertOutside(file);
        if (action === "bundle") {
          try { return { ...bundleScreens(directory, { outsideInstalledCopies: outside }), receipt: receipt("success") }; }
          catch (error) {
            if (!(error instanceof PluginPublicError) || error.code !== "screen_bundle_collision") throw error;
            return { ...publicOperationError(error, "read"), receipt: receipt("failure") };
          }
        }
        // Litzio chooses these npm write locations; other npm settings in the target folder are its author's.
        const npmData = this.npmData();
        for (const file of [path.join(directory, "node_modules"), path.join(directory, "package-lock.json"), npmData.cache, npmData.logs]) outside(file);
        return { ...await installScreenDependencies(directory, npmData), receipt: receipt("success") };
      }
      if (action === "validate") {
        const errors: ValidationDiagnostic[] = []; let manifestId: string | undefined;
        let file = "artifact directory";
        try {
          const directory = this.artifactDirectory(args.directory!);
          const description = await readPluginDescription(directory);
          const a = await this.artifact(directory, current => { file = current; }); manifestId = a.manifest.id;
          pluginAbout(a.manifest, description);
          file = a.manifest.entry;
          errors.push(...validateHostEntry(a));
        } catch (error) {
          errors.push(...validationDiagnostics(error, file));
        }
        return { id: manifestId, valid: errors.length === 0, errors, limitations: "Static literal handlers only; computed output and activation behavior are checked at runtime.", receipt: receipt(errors.length ? "failure" : "success") };
      }
      if (action === "check-updates") {
        const ids = args.id === undefined ? [...this.installed.keys()] : [args.id];
        const updates = [];
        const entryFor = this.sources.updateEntries();
        for (const id of ids) updates.push({ id, ...await this.checkUpdate(id, github, entryFor) });
        return { updates, plugins: await this.list(), receipt: receipt(updates.some(update => update.error) ? "failure" : "success") };
      }
      if (action === "register") {
        if (args.source) {
          beginProgress("register", args.source, false);
          const resolved = await github.resolve(args.source, { track: args.track });
          if ("candidates" in resolved) throw GitHubSourceError.fromHost("This address holds several plugins. Choose one.");
          const result = await this.applyGitHub(github, "register", args.source, resolved, undefined, { attempt, progress });
          return { ...result, plugins: await this.list(), receipt: receipt("success") };
        }
        const directory = this.artifactDirectory(args.directory!, creationScope);
        const result = await this.applySource("register", directory, { attempt });
        return { ...result, plugins: await this.list(), receipt: receipt("success") };
      } else {
        const r = this.record(id);
        if (attempt && "installationId" in r) source = r.catalog ? "catalog" : r.github && !r.sourceDirectory ? "github" : "local";
        if (action === "trust" || action === "enable" && (args.trust || args.registrationId !== undefined)) {
          if (!args.registrationId || args.registrationId !== r.registrationId) throw new Error(PLUGIN_REGISTRATION_CHANGED);
        }
        if (action === "unregister") {
          this.updateRecord(id, { enabled: false });
          await this.disable(id, attempt);
          if (attempt) attempt.stage = "secrets";
          if (this.secrets.supported) await this.secrets.delete(id);
          if (attempt) attempt.stage = "artifact";
          this.redactionSecrets.delete(id);
          this.setRecord(id, undefined);
          this.updates.delete(id);
          for (const [requestId, attempt] of this.applyAttempts) {
            if ((attempt.action === "update" || attempt.action === "reload") && attempt.target === id) this.applyAttempts.delete(requestId);
          }
          this.errors.delete(id);
          this.reportedDigests.delete(id);
          this.removeCopy(r);
          // No process or screen can submit new writes. Clear behind already accepted writes.
          let retainedStorageFile: string | undefined;
          try { await this.storage.run(id, "clear"); }
          catch {
            retainedStorageFile = this.storage.filePath(id);
            this.warn(`Plugin storage cleanup failed for ${id}; values may remain at ${JSON.stringify(retainedStorageFile)}`);
          }
          const retainedDataDirectory = await this.removeDataDirectory(id);
          return { id, plugins: await this.list(), receipt: receipt("success"),
            ...(retainedStorageFile ? { retainedStorageFile } : {}), ...(retainedDataDirectory ? { retainedDataDirectory } : {}) };
        } else if (action === "secret-status") {
          return { id, secrets: await this.secretStatus(id, (await this.installedArtifact(id, r)).manifest), receipt: { requestId: randomUUID(), operation: "plugins.secret-status", version: 1, scope: "host", outcome: "success" } };
        } else if (action === "secret-delete") {
          await this.declaredSecret(id, args.name!);
          await this.changeConfiguration(id, async () => {
            await this.secrets.delete(id, args.name!);
            if (!r.enabled) this.redactionSecrets.get(id)?.delete(args.name!);
          });
        } else if (action === "trust") {
          const a = await this.installedArtifact(id, r);
          if (a.manifest.id !== id || a.digest !== r.digest || args.digest !== undefined && args.digest !== a.digest) throw new Error("Artifact digest does not match");
          if (!r.trusted) this.updateRecord(id, { trusted: true });
        } else if (action === "enable") {
          if (args.trust) {
            if ((await this.installedArtifact(id, r)).manifest.id !== id) throw new Error("Artifact ID changed");
            if (!r.trusted) this.updateRecord(id, { trusted: true });
          }
          // Publish the enable receipt when activation settles without holding the management queue.
          const enabled = this.enable(id, false, attempt);
          void enabled.catch(() => {});
          finishEnable = async () => {
            await enabled;
            return { id, plugins: await this.list(), receipt: receipt("success") };
          };
          return;
        }
        else if (action === "reload" || action === "update") {
          if (!("installationId" in r)) throw new Error(PLUGIN_SOURCE_READD_REQUIRED);
          if (r.catalog) {
            beginProgress(action, id, action === "reload" || r.enabled && !!r.trusted, r.catalog.sourceId);
            try {
              const result = await this.applyCatalog(action, id, r.catalog.sourceId, progress, attempt, action === "reload" ? r.catalog.entry : undefined);
              if (result.errors) return { id, valid: false, errors: result.errors, receipt: receipt("failure", new Error("Plugin source validation failed")) };
              return { id, plugins: await this.list(), receipt: receipt("success") };
            } catch (error) { return { id, ...catalogFailure(error, "Could not apply the plugin bundle. Check the plugin files and settings.") }; }
          }
          // The pinned source may disappear or become invalid without affecting the running copy.
          // A folder registration always follows its original folder, even with a saved GitHub pin.
          if (r.sourceDirectory) await this.applySource(action, this.sourceDirectory({ ...r, sourceDirectory: r.sourceDirectory }, creationScope), { expectedId: id, attempt });
          else if (r.github) {
            if (action === "update") beginProgress("update", id, r.enabled && !!r.trusted);
            const { commit, tree, track, path: folder } = r.github;
            // Reload of a GitHub-only registration downloads the commit it applied again.
            const resolved = action === "reload" && commit && tree && track && folder !== undefined
              ? { location: { owner: r.github.owner, repo: r.github.repo, ...(r.github.ref !== undefined ? { ref: r.github.ref } : {}), path: folder }, target: { commit, tree, track } }
              : await this.githubTarget(github, id, r.github);
            await this.applyGitHub(github, action, r.github.url, resolved, id, { attempt, progress });
          } else throw new Error(PLUGIN_SOURCE_UNAVAILABLE);
          return { id, plugins: await this.list(), receipt: receipt("success") };
        }
        else if (action === "disable") {
          this.updateRecord(id, { enabled: false });
          await this.disable(id, attempt);
        }
        else if (action === "settings") {
          if (args.settings === undefined) return { id, secrets: await this.secretStatus(id, (await this.installedArtifact(id, r)).manifest), settings: r.settings, settingsSchema: (await this.installedArtifact(id, r)).manifest.settingsSchema };
          const m = (await this.installedArtifact(id, r)).manifest;
          const validate = compileSchema(m.settingsSchema);
          if (!validate(args.settings)) {
            const properties = m.settingsSchema.properties as Record<string, { title?: string }> | undefined;
            const detail = validate.errors?.map(error => {
              let message = error.message ?? "Invalid value";
              for (const [key, field] of Object.entries(properties ?? {})) message = message.replaceAll(`'${key}'`, `'${field.title ?? key}'`);
              return message;
            }).join("; ");
            throw new PluginSettingsError(`Invalid settings: ${detail ?? "Invalid value"}`, (validate.errors ?? []).map(error => ({
              keyword: error.keyword,
              path: error.keyword === "required" ? `${error.instancePath}/${String(error.params.missingProperty).replaceAll("~", "~0").replaceAll("/", "~1")}` : error.instancePath,
            })));
          }
          await this.changeConfiguration(id, () => {
            this.updateRecord(id, { settings: structuredClone(args.settings!) });
          });
        } else throw new Error("Unknown plugin management action");
      }
      return { id, plugins: await this.list(), receipt: receipt("success") };
    });
    if (!readingSource) this.serial = run.catch(() => {});
    return run.then(value => finishEnable ? finishEnable() : value).catch(error => {
      finishProgress("failure", error);
      logResult("failure", error);
      throw error;
    });
  }
  stopActivations() {
    this.closed = true;
    clearTimeout(this.updateTimer);
    this.updateController?.abort();
    for (const id of this.activating.keys()) this.cancelActivation(id);
  }
  async close() {
    this.stopActivations();
    await this.serial;
    await Promise.allSettled([...this.activating.values()].map(activation => activation.done));
    const results = await Promise.allSettled([...this.processes.keys()].map(id => this.disable(id)));
    const errors = results.filter(result => result.status === "rejected").map(result => result.reason);
    this.redactionSecrets.clear();
    this.artifacts.clear();
    this.assistantSkills.clear();
    if (errors.length) throw new AggregateError(errors, "Plugin cleanup failed");
  }
}

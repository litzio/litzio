import { z } from "zod";
import { compileSchema } from "./schema.ts";
import { compileOperationInputSchema } from "@litzio/core/operation-input";
import { documentAuthoringSchema } from "@litzio/core";
import type { JsonValue, PluginStorage } from "./plugin-storage.ts";
import { PluginPublicError } from "./public-error.ts";
export { PLUGIN_STORAGE_LIMITS, preparePluginStorageValue, validatePluginStorageKey, type PluginStorage, type JsonValue } from "./plugin-storage.ts";
export { serializeScreenChannelMessage } from "./screen-channel-message.ts";
export { PluginPublicError } from "./public-error.ts";
export { timeseriesPresetSchema, type TimeseriesPreset } from "./timeseries-preset.ts";
export { compileSchema } from "./schema.ts";
export { compileOperationInputSchema } from "@litzio/core/operation-input";
export { authorDocument, documentAuthoringSchema, DOCUMENT_AUTHORING_LIMITS, DocumentAuthoringError, type DocumentAuthoringInput, type AuthoredDocument } from "@litzio/core";
// Editor-neutral document operations; the opaque Core document never exposes an AST.
export { mergeParagraphWithPrevious, splitParagraph, updateHeadingLevel, machineNodes,
  type Document, type NodePath, parse, serialize, getEditableDocument, updateNodeTextAtPath, convertBlock, removeBlock, updateTableCell,
  updateParagraphInlineContent, updateHeadingInlineContent, insertParagraph, insertHeading, insertTable, insertFigure,
  insertList, insertCodeBlock, insertEquation, updateLabel, updateEnumerator, updateEnumeration, updateTableCaption,
  updateDocumentStatus, DOCUMENT_STATUSES, type DocumentStatus,
  insertFootnote, removeFootnote, updateEndnoteNumbering, type EndnoteNumbering,
  updateList, updateCodeBlock, updateEquationLatex, updateFigure, inlineContentText, bodyEndIndex,
  insertAdmonition, updateAdmonitionVariant, updateAdmonitionInlineContent, updateDocumentTitle,
  insertTableNote, updateTableNote, removeTableNote, moveTableNote,
  updateTableCellBlocks, tableCellAtPath, type TableCellBlock, type ComplexTableInput, type ComplexTableCellInput, type EditableComplexTableCell,
  ADMONITION_VARIANTS, type AdmonitionVariant } from "@litzio/core";

export const SDK_VERSION = "0.67.0";
const id = z.string().regex(/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/);
const schema = z.record(z.string(), z.unknown());
const nonEmptyLine = (value: string) => value.trim().length > 0 && !/[\r\n\v\f\u0085\u2028\u2029]/u.test(value);
const title = z.string().refine(nonEmptyLine, "Expected a non-empty single-line title").transform(value => value.trim());
/** Another public operation of the same plugin; `input` maps its input names to names in the starting operation's output. */
const operationPair = z.strictObject({ operation: id, input: z.record(z.string(), z.string().min(1)).default({}) });
const operation = z.strictObject({ id, version: z.number().int().positive().default(1), title: title.optional(), description: z.string().optional(), effect: z.enum(["read","write"]).default("read"), scope: z.enum(["host","folder"]).default("host"), assistant: z.boolean().default(false), workflow: z.boolean().default(false),
  inputSchema: schema.default({}), outputSchema: schema.default({}), status: operationPair.optional(), cancel: operationPair.optional() });
/** The job lookup convention `{id,state,message,result?}` that a declared `status` pair must follow. */
const OPERATION_STATES = ["queued", "running", "succeeded", "failed", "cancelled", "not_found"];
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const declaredNames = (schema: Record<string, unknown>) => Object.keys(record(schema.properties));
const requiredNames = (schema: Record<string, unknown>) => Array.isArray(schema.required) ? schema.required.filter((name): name is string => typeof name === "string") : [];
function checkOperationPairs(operations: z.infer<typeof operation>[], ctx: z.RefinementCtx) {
  const issue = (path: PropertyKey[], message: string) => ctx.addIssue({ code: "custom", path: ["operations", ...path], message });
  operations.forEach((op, index) => {
    if (op.workflow && op.title === undefined) issue([index, "title"], "Workflow operations require a title");
    for (const kind of ["status", "cancel"] as const) {
      const pair = op[kind];
      if (!pair) continue;
      if (pair.operation === op.id) { issue([index, kind, "operation"], `An operation cannot be its own ${kind} operation`); continue; }
      const targetIndex = operations.findIndex(candidate => candidate.id === pair.operation), target = operations[targetIndex];
      if (!target) { issue([index, kind, "operation"], `Expected a public operation declared in this plugin; "${pair.operation}" is not declared`); continue; }
      const inputs = declaredNames(target.inputSchema), outputs = declaredNames(op.outputSchema);
      for (const [input, output] of Object.entries(pair.input)) {
        if (!inputs.includes(input)) issue([index, kind, "input", input], `"${input}" is not declared in inputSchema.properties of "${target.id}"`);
        if (!outputs.includes(output)) issue([index, kind, "input", input], `"${output}" is not declared in outputSchema.properties of "${op.id}"`);
      }
      for (const input of requiredNames(target.inputSchema)) if (!Object.hasOwn(pair.input, input)) issue([index, kind, "input"], `Map the required input "${input}" of "${target.id}"`);
      if (kind !== "status") continue;
      if (target.effect !== "read") issue([index, kind, "operation"], `Status operation "${target.id}" must be a read operation`);
      const output = target.outputSchema, properties = record(output.properties), required = requiredNames(output);
      const at = (path: PropertyKey[], message: string) => issue([targetIndex, "outputSchema", ...path], `Status operation output must follow {id,state,message,result?}: ${message}`);
      if (output.type !== "object") at(["type"], "expected type \"object\"");
      for (const name of ["id", "state", "message"]) if (!required.includes(name)) at(["required"], `${name} must be required`);
      for (const name of ["id", "message"]) if (record(properties[name]).type !== "string") at(["properties", name], `${name} must be a string`);
      const state = record(properties.state), values = Array.isArray(state.enum) ? state.enum : "const" in state ? [state.const] : undefined;
      if (!values?.length || values.some(value => !OPERATION_STATES.includes(value as string))) at(["properties", "state"], `state must be an enum or const limited to ${OPERATION_STATES.join(", ")}`);
    }
  });
}
const skill = z.strictObject({id:z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/),directory:z.string().min(1).refine(v=>!/[\\:\x00?#]/.test(v)&&v.split("/").every(p=>!!p&&p!=="."&&p!==".."),"Skill directory must stay inside package")});
const connection = z.strictObject({id, service:z.literal("jira"), required:z.boolean().default(false)});
const secret = z.strictObject({id,title:z.string().min(1),description:z.string().optional(),scope:z.literal("connection"),required:z.boolean().default(false)});
/** Icon names that Hosts with an SDK before 0.63.0 also accept. */
export const SCREEN_ICONS = ["LayoutDashboard","Table","ChartColumn","FileText","Folder"] as const;
/** Only the form of a Lucide component name. Litzio draws the default icon for a name it does not know. */
const iconName = z.string().regex(/^[A-Z][A-Za-z0-9]*$/, "Expected a Lucide icon name such as CircuitBoard");
const isIconName = (icon: string) => iconName.safeParse(icon).success;
const PLUGIN_ICON_MIME_TYPES = { ".svg": "image/svg+xml", ".png": "image/png" } as const;
/** Shared file-format contract for manifest admission and Host icon loading. */
export function pluginIconMime(icon: string) {
 const extension = icon.slice(icon.lastIndexOf(".")).toLowerCase();
 return Object.hasOwn(PLUGIN_ICON_MIME_TYPES, extension) ? PLUGIN_ICON_MIME_TYPES[extension as keyof typeof PLUGIN_ICON_MIME_TYPES] : undefined;
}
/** Public GitHub plugin source: a repository, or `/tree/<ref>/<folder>` where the Host resolves the ref and folder split. */
export function parseGitHubSource(value: string): { owner: string; repo: string; tree: string[] } | undefined {
 let url: URL;
 // URL parsing would silently resolve dot segments; an address must name its folder directly.
 if (value.split("/").some(part => part === "." || part === ".." || /^%2e(%2e)?$/i.test(part))) return undefined;
 try { url = new URL(value); } catch { return undefined; }
 if (url.protocol !== "https:" || url.hostname !== "github.com" || url.port || url.username || url.password || url.search || url.hash) return undefined;
 let parts: string[];
 try { parts = url.pathname.replace(/\/+$/, "").split("/").slice(1).map(decodeURIComponent); } catch { return undefined; }
 if (parts.some(part => !part || part === "." || part === ".." || /[\\/\u0000]/.test(part))) return undefined;
 const [owner, rawRepo, kind, ...tree] = parts, repo = rawRepo?.replace(/\.git$/i, "");
 if (!owner || !repo || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner) || !/^[A-Za-z0-9._-]+$/.test(repo)) return undefined;
 if (kind === undefined) return { owner, repo, tree: [] };
 return kind === "tree" && tree.length ? { owner, repo, tree } : undefined;
}
export const GITHUB_TRACKS = ["release", "branch"] as const;
export type GitHubTrack = typeof GITHUB_TRACKS[number];
const githubSource = z.string().refine(value => !!parseGitHubSource(value), "Expected a public GitHub address: https://github.com/<owner>/<repo> or https://github.com/<owner>/<repo>/tree/<ref>/<folder>");
const manifestVersion = z.string().refine(nonEmptyLine, "Expected a non-empty single-line version");
const extension = z.string().regex(/^(?:\.[a-z0-9]+)+$/);
const fileAction = z.strictObject({
  id,
  label: z.string().refine(nonEmptyLine, "Expected a non-empty single-line label").transform(value => value.trim()),
  icon: iconName.default("FileText"),
  extensions: z.array(extension).min(1)
    .refine(values => new Set(values).size === values.length, "Duplicate file extension"),
  screenId: id.default("main"),
  openByDefault: z.boolean().default(false),
});
const timeseriesReader = z.strictObject({
  operation: id, extensions: fileAction.shape.extensions, definitionExtension: extension.optional(),
});
export type TimeseriesGroup = {
  /** Non-blank, single-line parent in the signal list. Does not qualify the group name. Host SDK 0.66.0+. */
  parent?: string;
  /** Non-blank, single-line display name. Names may repeat. Host SDK 0.55.0+. */
  name?: string;
  axis: { kind: "explicit"; name: string } | { kind: "uniform"; start: number; interval: number };
  signals: {
    name: string;
    kind: "analog" | "step" | "digital";
    unit?: string;
    description?: string;
    /** Step and digital only. Unique finite sample values and non-blank single-line names. Host SDK 0.64.0+. */
    valueNames?: { value: number; name: string }[];
  }[];
};
/** Signal cells exclude the explicit time column. */
export const TIMESERIES_BATCH_LIMITS = Object.freeze({ rows: 65_536, cells: 1_048_576 });
export type TimeseriesBatch = { groups?: TimeseriesGroup[]; group: number; rows: (number | null)[][] };

const timeseriesPreset = z.strictObject({
  id,
  label: fileAction.shape.label,
  file: z.string().refine(value => value.split(/[/\\]/).every(part =>
    !!part.trim() && !/[.: ]$/.test(part) && !/[:\u0000]/.test(part)), "Expected a relative preset file path")
    .transform(value => value.replaceAll("\\", "/")),
});
const additionalScreen = z.strictObject({
  id,
  title,
  icon: iconName.default("LayoutDashboard"),
  entry: z.string().min(1),
});
const cardSchema = z.strictObject({id,name:z.string().min(1),version:manifestVersion.optional(),repository:githubSource.optional(),description:z.string().optional(),icon:z.string().min(1).default("LayoutDashboard"),entry:z.string().min(1),screen:z.string().min(1).optional(),screens:z.array(additionalScreen).default([]),operations:z.array(operation).default([]),settingsSchema:schema.default({type:"object",additionalProperties:false}),connections:z.array(connection).default([]),secrets:z.array(secret).default([]),skills:z.array(skill).default([]),healthCheck:id.optional(),timeseriesReaders:z.array(timeseriesReader).default([]),timeseriesPresets:z.array(timeseriesPreset).default([]),fileActions:z.array(fileAction).default([])}).superRefine((card, ctx) => {
  checkOperationPairs(card.operations, ctx);
  const readers = new Set<string>();
  card.timeseriesReaders.forEach(({ operation, definitionExtension }, index) => {
    const op = card.operations.find(item => item.id === operation);
    const status = card.operations.find(item => item.id === op?.status?.operation);
    const fields = definitionExtension ? ["id", "path", "definition"] : ["id", "path"];
    const accepts = (schema: Record<string, unknown>, names: string[]) =>
      schema.type === "object" && names.every(name => record(record(schema.properties)[name]).type === "string") &&
      requiredNames(schema).every(name => names.includes(name));
    if (readers.has(operation) || !op?.title || op.effect !== "read" || op.scope !== "host" ||
        !accepts(op.inputSchema, fields) || !accepts(op.outputSchema, ["id"]) || !requiredNames(op.outputSchema).includes("id") ||
        !status || status.scope !== "host" || !accepts(status.inputSchema, ["id"]) ||
        op.status?.input.id !== "id" || Object.keys(op.status.input).length !== 1) {
      ctx.addIssue({ code: "custom", path: ["timeseriesReaders", index, "operation"],
        message: "Expected a unique titled Host read operation with string id, path and declared definition, returning id and paired with status by id" });
    }
    readers.add(operation);
  });
  if (card.screen) return;
  for (const key of ["screens", "fileActions"] as const) {
    if (card[key].length) ctx.addIssue({ code: "custom", path: [key], message: "Declare screen before adding " + key });
  }
  if (!card.screens.length && !card.fileActions.length && !card.operations.length && !card.skills.length && !card.timeseriesPresets.length) {
    ctx.addIssue({ code: "custom", path: ["screen"], message: "Provide screen, operations, skills or timeseriesPresets" });
  }
});

/** @internal Shared with the Host bundler so validation uses the same output names. */
export const screenBundlePath = (entry: string) => entry.replace(/\.[^.]+$/, ".bundle.js");

/** @internal Resolve package-relative aliases and use Windows case-insensitive comparisons on every Host. */
export function screenEntries(screens: readonly { entry: string }[], hostEntry?: string): string[] {
  const normalize = (file: string) => {
    const segments: string[] = [];
    for (const part of file.split(/[/\\]+/)) {
      if (part === "..") segments.pop();
      else if (part && part !== ".") segments.push(part.replace(/[. ]+$/, "").toLowerCase());
    }
    return segments.join("/");
  };
  const entries = [...new Set(screens.map(screen => screen.entry))];
  const inputs = new Set(entries.map(normalize));
  if (hostEntry) inputs.add(normalize(hostEntry));
  const outputs = entries.map(entry => normalize(screenBundlePath(entry)));
  if (new Set(outputs).size !== entries.length || outputs.some(file => inputs.has(file))) {
    throw new PluginPublicError("screen_bundle_collision", "Use distinct bundle paths that do not overlap the Host entry or any screen source.");
  }
  return entries;
}

export function validateManifest(input:unknown) {
 const card=cardSchema.parse(input);
 if(!isIconName(card.icon)&&(!pluginIconMime(card.icon)||/^(?:[a-z]+:|[/\\])/i.test(card.icon)||card.icon.split(/[/\\]/).includes("..")))throw new Error("Invalid icon path");
 const iconName = isIconName(card.icon) ? card.icon : undefined;
 const screens = card.screen ? [
  {id:"main",title:card.name,icon:iconName??"LayoutDashboard",entry:card.screen,primary:true},
  ...card.screens.map(screen => ({...screen, primary:false})),
 ] : [];
 for(const file of [card.entry,...screens.map(screen=>screen.entry)]) if(/^(?:[a-z]+:|[/\\])/i.test(file)||file.split(/[/\\]/).includes(".."))throw new Error("Entry must stay inside package");
 for(const values of [card.operations,card.connections,card.secrets,card.skills,card.fileActions,card.timeseriesPresets,screens])if(new Set(values.map(v=>v.id)).size!==values.length)throw new Error("Duplicate identity");
 screenEntries(screens, card.entry);
 for (const action of card.fileActions) {
   if (!screens.some(screen => screen.id === action.screenId)) {
     throw new Error(`File action "${action.id}" references unknown screen "${action.screenId}"`);
   }
 }
 const defaultExtensions = card.fileActions.filter(action => action.openByDefault).flatMap(action => action.extensions);
 if (new Set(defaultExtensions).size !== defaultExtensions.length) throw new Error("Only one default file action per extension is allowed in a plugin");
 if(Array.isArray(card.settingsSchema.required)&&card.settingsSchema.required.length)throw new Error("settingsSchema.required must be empty");
 compileSchema(card.settingsSchema);
 for(const op of card.operations){compileOperationInputSchema(op.inputSchema);compileSchema(op.outputSchema);}
 if(card.healthCheck){const op=card.operations.find(op=>op.id===card.healthCheck);if(!op||op.effect!=="read"||op.scope!=="host"||!compileOperationInputSchema(op.inputSchema)({}))throw new Error("Health check must be a host read accepting empty input");}
 return {id:card.id,name:card.name,version:card.version,repository:card.repository,description:card.description,entry:card.entry,icon:iconName?undefined:card.icon,iconName,settingsSchema:card.settingsSchema,secrets:card.secrets,
 contributes:{connections:card.connections,operations:card.operations,healthCheck:card.healthCheck,skills:card.skills,fileActions:card.fileActions,timeseriesReaders:card.timeseriesReaders,timeseriesPresets:card.timeseriesPresets,screens}};
}
export type PluginManifest=ReturnType<typeof validateManifest>;
export type OperationDefinition=z.infer<typeof operation>;
export type ScreenContribution=PluginManifest["contributes"]["screens"][number];
export type FileActionContribution = z.infer<typeof fileAction>;
export type PluginBadge = { count?: number; tone?: "info" | "warning" | "error" };
export type PluginNotification = { id: string; message: string; severity: "info" | "warning" | "error" };
export type ScreenNotificationOpen = Readonly<{ request: number; id: string }>;
/** `actionId` is empty when a screen opens the file with `openScreen`. */
export type ScreenFileOpen = Readonly<{ request: number; actionId: string; path: string }>;
export const healthCheckResultSchema=z.strictObject({ok:z.boolean(),message:z.string().min(1).max(300)});
export type HealthCheckResult=z.infer<typeof healthCheckResultSchema>;
export const HEALTH_CHECK_OUTPUT_SCHEMA={type:"object",properties:{ok:{type:"boolean"},message:{type:"string",minLength:1,maxLength:300}},required:["ok","message"],additionalProperties:false} as const;
export type PluginStatus={available:boolean;message:string};
export const statusSchema=z.strictObject({available:z.boolean(),message:z.string()});
/** Shell-free launch descriptor for this Host's official CLI. Append command arguments. */
export type PluginCli = Readonly<{ bin: string; args: readonly string[] }>;
export type ConnectionStatus = {
  configured: boolean; status: "connected" | "needs_reauth" | "disconnected";
  service: "jira"; baseUrl?: string; accountName?: string;
};
export type ConnectionRequest = { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number };
export type ConnectionResponse = { ok: boolean; status: number; statusText: string; headers: Record<string, string>; body: string };
export type PluginConnections = {
  status(connectionId: string): Promise<ConnectionStatus>;
  fetch(connectionId: string, path: string, init?: ConnectionRequest): Promise<ConnectionResponse>;
};
export type PluginContext={connections:PluginConnections;cli?:PluginCli;secrets?:Readonly<Record<string,string>>;settings:Readonly<Record<string,unknown>>;storage:PluginStorage;
 /** Await each batch before sending the next. Host SDK 0.54.0+. */
 appendTimeseries(id: string, batch: TimeseriesBatch): Promise<void>;
 /** Set the activity icon dot or count for this activation. Clear with null or count zero. */
 setBadge?(badge: PluginBadge | null): Promise<void>;
 /** Window notifications owned by this Host activation. Requires Host SDK 0.33.0+. */
 notify(notification: PluginNotification): Promise<void>;
 clearNotification(id: string): Promise<void>;
 /** Signal open screen channel subscribers after saving shared state. Available on Host SDK 0.42.0+. */
 postScreenSignal?(message: JsonValue): Promise<void>;
 /** Absolute path for replaceable plugin files. The Host deletes it on removal. Requires Host SDK 0.31.0+. */
 dataDirectory:string;
 platform:string;env:Readonly<Record<string,string|undefined>>;isDirectory(path:string):boolean};
export type PluginInstance={operations:Record<string,(input:unknown)=>unknown|Promise<unknown>>;status():PluginStatus|Promise<PluginStatus>;dispose():void|Promise<void>};
export type PluginModule={activate(context:PluginContext):PluginInstance|Promise<PluginInstance>};
export type OperationReceipt={requestId:string;operation:string;version:number;scope:string;outcome:"success"|"refused"|"failure"|"uncertain"};
export const PLUGIN_REGISTRATION_CHANGED = "Plugin registration changed. Review the plugin and confirm again.";
export const pluginManagementSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("secret-status"), id }),
  z.strictObject({ action: z.literal("secret-delete"), id, name: id }),
  z.strictObject({ action: z.literal("list") }),
  z.strictObject({ action: z.literal("install"), id: id.optional(), directory: z.string().min(1).optional(), source: githubSource.optional(), track: z.enum(GITHUB_TRACKS).optional() })
    .refine(value => [value.id, value.directory, value.source].filter(Boolean).length === 1, "Supply id, directory or source").refine(value => !value.track || !!value.source, "track applies to a GitHub source"),
  z.strictObject({ action: z.literal("scaffold"), directory: z.string().min(1).optional(), id, template: z.enum(["greet", "screen", "chart"]).optional() }),
  z.strictObject({ action: z.literal("dependencies"), directory: z.string().min(1) }),
  z.strictObject({ action: z.literal("bundle"), directory: z.string().min(1) }),
  z.strictObject({ action: z.literal("validate"), directory: z.string().min(1) }),
  z.strictObject({ action: z.literal("register"), directory: z.string().min(1).optional(), source: githubSource.optional(), track: z.enum(GITHUB_TRACKS).optional() })
    .refine(value => !!value.directory !== !!value.source, "Supply directory or source").refine(value => !value.track || !!value.source, "track applies to a GitHub source"),
  z.strictObject({ action: z.literal("source-plugins"), source: githubSource }),
  z.strictObject({ action: z.literal("trust"), id, registrationId: z.uuid(), digest: z.string().regex(/^[a-f0-9]{64}$/).optional() }),
  z.strictObject({ action: z.literal("unregister"), id }),
  z.strictObject({ action: z.literal("reload"), id }), z.strictObject({ action: z.literal("check-updates"), id: id.optional() }), z.strictObject({ action: z.literal("update"), id }), z.strictObject({ action: z.literal("enable"), id, registrationId: z.uuid().optional(), trust: z.boolean().optional() }), z.strictObject({ action: z.literal("disable"), id }),
  z.strictObject({ action: z.literal("settings"), id, settings: z.record(z.string(), z.unknown()).optional() }),
]);
export type PluginManagementInput = z.infer<typeof pluginManagementSchema>;
export const PLUGIN_MANAGEMENT = { version: 1, scope: "host", inputSchema: z.toJSONSchema(pluginManagementSchema) } as const;

export const DOCUMENT_REQUEST_MAX_BYTES=32*1024*1024;
export const documentImageSchema = z.strictObject({ key: z.string().min(1).max(512), mime: z.enum(["image/png", "image/jpeg", "image/gif", "image/webp"]),
  base64: z.string().min(1).max(4 * Math.ceil(10 * 1024 * 1024 / 3)) });
export const authoredDocumentRequestSchema = z.strictObject({ authoring: documentAuthoringSchema, images: z.array(documentImageSchema).max(256).default([]) }).superRefine((value, ctx) => {
  if (new Set(value.images.map(image => image.key)).size !== value.images.length) ctx.addIssue({ code: "custom", message: "Duplicate image key" });
  if (new TextEncoder().encode(JSON.stringify(value)).length > DOCUMENT_REQUEST_MAX_BYTES) ctx.addIssue({ code: "custom", message: "Document payload exceeds 32 MiB" });
});
export type AuthoredDocumentRequest = z.infer<typeof authoredDocumentRequestSchema>;
/** Only these kinds cross the plugin error boundary; messages are Host-owned. */
export const PLUGIN_ERROR_KINDS = ["auth", "forbidden", "not_found", "unavailable", "timeout", "failed"] as const;
export type PluginErrorKind = typeof PLUGIN_ERROR_KINDS[number];
export function pluginErrorKind(value: unknown): PluginErrorKind {
  return PLUGIN_ERROR_KINDS.includes(value as PluginErrorKind) ? value as PluginErrorKind : "failed";
}
export class PluginOperationError extends Error {
  constructor(public readonly kind: PluginErrorKind) { super("Plugin request failed"); }
}
export const PLUGIN_ERROR_MESSAGES: Readonly<Record<PluginErrorKind, string>> = {
  auth: "Authentication required. Check credentials in plugin settings.",
  forbidden: "Access denied. Ask the service administrator for permission.",
  not_found: "Target not found. Check the target address or identifier.",
  unavailable: "Service unavailable. Try again later.",
  timeout: "Operation timed out. Check the service connection.",
  failed: "Plugin operation failed. Check plugin settings and the target.",
};

export { validatePluginSource } from "./authoring.ts";
export { SCREEN_UI, SCREEN_UI_GUIDANCE } from "./screen-ui.ts";
export type { ScreenContextMenuAction, ScreenDialogProps, ScreenNotification, ScreenPopoverCloseReason, ScreenPopoverProps } from "./screen-ui.ts";
export type { ScreenConfirmInput, ScreenPickPathInput, ScreenPickedPath, ScreenOpenDocumentResult } from "./screen-actions.ts";
export type { ScreenOpenAccountConnections, ScreenOpenScreen, ScreenChannel, ScreenSetCurrentFile, ScreenFileRevision, ScreenSetUnsaved, ScreenLanguage } from "./screen-actions.ts";
export type { ScreenChartProps, ScreenSelectProps, ScreenSliderProps, ScreenSummaryProps, ScreenDocumentViewProps, ScreenDocumentViewLayout, ScreenDocumentViewState, ScreenDocumentEditState, ScreenDocumentSavedBlock, ScreenDocumentViewApply, ScreenDocumentApplyState } from "./screen-ui.ts";
export { documentViewChange, type ScreenDocumentViewChange } from "./document-view-change.ts";
export type { ScreenLinkedDocumentItem, ScreenLinkedDocumentViewProps } from "./screen-ui.ts";
export type { ScreenCheckboxProps, ScreenStatusProps, ScreenItemListItem, ScreenItemListGroup, ScreenItemListProps } from "./screen-ui.ts";
export type { ScreenLayoutBack } from "./screen-ui.ts";

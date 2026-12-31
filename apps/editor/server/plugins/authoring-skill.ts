import { SCREEN_UI_GUIDANCE, SDK_VERSION } from "@litzio/plugin-sdk";

/**
 * The assistant working folder's copy, read on demand instead of riding every message. The folder name stays outside
 * the `litzio-plugin-` prefix that plugin-contributed skills own and clear.
 */
export const PLUGIN_AUTHORING_SKILL_NAME = "litzio-authoring";
export const PLUGIN_AUTHORING_SKILL_FILE = `---
name: ${PLUGIN_AUTHORING_SKILL_NAME}
description: 리치오 플러그인(화면·작업·스킬)을 만들거나 고치기 전에 반드시 읽는다. 공개 SDK·manifest·화면 코드·설치·검증 절차를 안내한다.
---
# Litzio plugin authoring skill (SDK ${SDK_VERSION})

## Before building

- Before building, inspect opened files first; identify only missing inputs (kind/location/example), outputs (screen/document/files), completion criteria, external service address/auth/contract and repeat use.
- Ask only missing decisions with request_litzio_user_input: plain words, concrete examples and easy choices, a few questions at a time.
- Each question supports one choice or free text, not multiple selection; several questions may share a card.
- If cards are unavailable, ask in a message.
- Never re-ask supplied conditions or facts you can inspect.
- For bundled work offer smaller plugins connected by files.
- For nontrivial work first save a Litzio plan document (inputs, outputs, screen, steps, checks); reread user edits before building.
- Do not force a plan document for a fully specified single-screen task.
- With sufficient conditions design/build immediately, without confirmation; briefly report assumptions afterward.

## Read only the references for this task

- Resolve references/ beside this SKILL.md, in .agents/skills/litzio-authoring/ under the assistant working directory (LITZIO_ASSISTANT_CWD). Never resolve these links against the current document or opened folders.
- Use a file reader or shell. Read each relevant file separately in UTF-8. Combine rows as needed.

| Task | Reference |
| --- | --- |
| Skill-only plugin, YAML and bundled tools | [Skills](references/skills.md) |
| Screen example, layout, tabs, feedback and check-screen | [Screens](references/screens.md) |
| Shared components, menus, dialogs, CSS and theme tokens | [Controls](references/controls.md) |
| File actions, pickPath, openDocument, revisions, tab close and storage | [Files](references/files.md) |
| DocumentView, LinkedDocumentView, saveDocument and document content | [Document view and save](references/document-view.md) |
| Public operations, health checks, jobs, workflow, errors and Node document writes | [Operations and jobs](references/operations.md) |
| Signal readers and viewer presets | [Time series](references/timeseries.md) |
| Dependencies, bundles, icons, introduction, publishing, updates, badges and notifications | [Distribution](references/distribution.md) |

## Create on this Host

- Create/edit plugins on this Host.
- For a minimal screen (or template:"chart" for a chart example) use manage_plugins {action:"scaffold",id:"local.example",template:"screen"}.
- Write files using the predictable environment path: PowerShell Join-Path $env:LITZIO_PLUGINS "local.example"; POSIX "$LITZIO_PLUGINS/local.example".
- Never retype an absolute returned path.
- Use the owning listener's LITZIO_HOST_ORIGIN explicitly: PowerShell litzio plugins list --host $env:LITZIO_HOST_ORIGIN --json; POSIX litzio plugins list --host "$LITZIO_HOST_ORIGIN" --json.
- If absent, stop with a missing target Host address error; never guess ports, default origins or another daemon.

## Required for every plugin

Create litzio-plugin.json and the Node entry host.mjs. Even with no handlers, activate must return operations, status and dispose. Keep literal functions for static validation and dispose owned resources.
\`\`\`js
export function activate(context) {
  return { operations: {}, status: () => ({available:true,message:"Ready"}), dispose() {} };
}
\`\`\`

- With SDK 0.50.0+, screen is optional. Without a UI, omit screen, screens, fileActions and screen.jsx, keep entry and provide at least one public operation, skill or timeseries preset.
- Declare every screenless handler in operations. Publish with --min-sdk 0.50.0 or higher. Scaffold templates include a screen.
- No package.json, d.ts or jsconfig is needed.
- Optional settingsSchema, secrets, skills, healthCheck and public operations belong on the identity card.
- The activate context provides settings, secrets, storage, platform, env, isDirectory and optional cli:{bin,args}.
- Only public SDK imports @litzio/plugin-sdk and @litzio/plugin-sdk/node (Node processing only) are supported; no checkout/private imports.
- Secrets belong in user-operated plugin settings; never read, embed or log them. Context supplies immutable secrets/settings. Public PluginOperationError kinds are auth/forbidden/not_found/unavailable/timeout/failed. No private Host imports or custom document/editor engine.

## Validate, install and verify

- Run litzio plugins validate <directory> --host <actual-origin> --json on the source. Static validation does not prove runtime behavior.
- Finish creation and each edit with litzio plugins install local.example --host <actual-origin> --json.
- Edit the source folder (returned by scaffold when used).
- The Host copies it, validates and prepares the copy, then activates it.
- An unsuccessful apply leaves the previous installation running.
- In opened-folders turns the CLI reset guard may refuse execution; use manage_plugins {action:"install",id:"local.example"}, the same Host operation.
- Do not bypass the guard or change permissions.
- Read-only cannot install.
- When installing a published plugin as-is from a distribution source or GitHub, report only the installation result. Do not check its screens or edit its source.
- Follow these verification and repair steps only for plugins you created or edited, or installed from a local source folder.
- Test declared contributions after installation.
- For a plugin with a screen, immediately follow the check-screen steps in [Screens](references/screens.md).
- Use file/location diagnostics, fix files and repeat install. Report schema validation, invocation, browser proof and external-service success separately. CLI JSON inputs belong outside the artifact because every artifact file changes its digest.
`;

// The SDK groups its design guidance under four top-level Markdown headings.
const [screens, controls, files, documentView] = SCREEN_UI_GUIDANCE.split(/(?=^# )/m);

export const PLUGIN_AUTHORING_REFERENCES = {
  "skills.md": `# Skill-only plugins

Minimal skill-only plugin (three UTF-8 files). Even without handlers, activate must return operations, status and dispose.
litzio-plugin.json
\`\`\`json
{"id":"local.summary","name":"Summary","entry":"host.mjs","skills":[{"id":"summary","directory":"skills/summary"}]}
\`\`\`
host.mjs
\`\`\`js
export function activate(context) {
  return { operations: {}, status: () => ({available:true,message:"Ready"}), dispose() {} };
}
\`\`\`
skills/summary/SKILL.md
\`\`\`md
---
name: Summary
description: Summarize a document.
---
Summarize the document in three sentences.
\`\`\`

## Names and validation

- Use YAML frontmatter as shown.
- LF, CRLF and mixed endings work; quotes are optional and the body has no minimum length. name and description must be non-empty strings.
- Source name and folder basename need not equal skills.id; source name is for display. skills.id starts with a lowercase letter and uses lowercase alphanumeric segments separated by single hyphens.
- Installed name is litzio-plugin- + plugin id with dots replaced by -- + --- + skills.id, at most 64 characters; shorten plugin id or skills.id if necessary.
- Install diagnostics identify the artifact-relative SKILL.md, field and expected format.
- Disable/removal clears the installed instructions.
- After installation, check plugins[].installedSkills in the install or list result for the expected id, name and displayName to verify registration without assuming the assistant used the skill in a real task.

## Tools in the installed plugin

- Keep executables outside the skill folder, which the Host copies in full.
- Refer to them in the SKILL.md body as {{pluginDirectory}}/bin/tool.exe.
- The Host replaces every exact {{pluginDirectory}} there with the absolute path of the installed plugin, leaving frontmatter and other files alone.
- Publish with --min-sdk 0.65.0 or higher.
- Updates can change the path mid-conversation, so tell the assistant in the skill to reread SKILL.md if it cannot find the executable.
`,
  "screens.md": `${screens}
## Minimal screen (three UTF-8 files)

litzio-plugin.json
\`\`\`json
{"id":"local.example","name":"Example","version":"0.1.0","icon":"ChartColumn","entry":"host.mjs","screen":"screen.jsx"}
\`\`\`

host.mjs
\`\`\`js
export function activate(context) {
  return {
    operations: {load: () => [10,18]},
    status: () => ({available:true,message:"Ready"}),
    dispose() {}
  };
}
\`\`\`

screen.jsx
\`\`\`jsx
export default function Screen({React, ui, invoke}) {
  const [values, setValues] = React.useState([]);
  const [items, setItems] = React.useState([]);
  const sequence = React.useRef(0);
  async function load() {
    try {
      setValues(await invoke("load"));
      setItems([]);
    } catch (error) {
      setItems([{id:"load:" + ++sequence.current, message:error.message, severity:"error"}]);
    }
  }
  return <ui.ScreenLayout actions={<ui.Button variant="default" onClick={load}>Load</ui.Button>}>
    <ui.Notifications items={items}/>
    {values.join(", ")}
  </ui.ScreenLayout>;
}
\`\`\`

- Screen entry exports default function Screen({React,ui,invoke,storage,saveDocument,pickPath,openDocument,confirm,fileOpen,notificationOpen,language}) returning JSX.
- When a file action opens or activates the screen, optional fileOpen carries {request,actionId,path}.
- Use path to preselect the file and request to distinguish repeated selections, including the same path.
- Use supplied React hooks; do not install React. invoke("load",input={}) resolves JSON from this plugin on its Host.
- Screen-only handlers need no schema declaration.
- Unclassified private handler failure is uncertain; check before retrying writes. Never write Litzio documents directly.
- Document listings omit CSV; inspect ordinary filesystem entries. Use the user's actual files. Catch async/event failures and use the three feedback locations above. Import/render failures replace the screen body. Code and declarative contributions cannot be mixed.

## Opening result tabs

- With SDK 0.47.0+, add ifAbsent: true to openScreen options to open a result tab only when missing.
- A matching screen and entry file (or the fileless screen) in either window returns true and keeps its placement, activation, focus and fileOpen.
- Older Hosts ignore ifAbsent and use their ordinary openScreen behavior.
- If opening only when missing is required, state SDK 0.47.0+ in the description and distribution notes and publish with --min-sdk 0.47.0 or higher.
- With SDK 0.48.0+, use openScreen(id, { preserveFocus: true }) to open a result tab in another group while keeping the caller's active tab and keyboard focus, including from a detached window.
- A new tab returns false if it cannot be shown in another group.
- An existing tab in another group becomes active there.
- An existing tab in the same group or in a detached window stays as it is, and ifAbsent takes precedence for any existing tab.
- Older Hosts ignore preserveFocus.
- If this behavior is required, state SDK 0.48.0+ in the description and distribution notes and publish with --min-sdk 0.48.0 or higher.

## Verify after installing your screen

- Follow these verification and repair steps only for plugins you created or edited, or installed from a local source folder.
- Test declared contributions after installation.
- For a plugin with a screen, run check-screen immediately with the current message's submissionId (replace ID below), actual plugin ID and --screen for non-main.
- PowerShell: $env:LITZIO_ASSISTANT_SUBMISSION_ID='ID'; litzio plugins check-screen local.example --capture ./screen.png --host $env:LITZIO_HOST_ORIGIN --json
- POSIX: LITZIO_ASSISTANT_SUBMISSION_ID='ID' litzio plugins check-screen local.example --capture ./screen.png --host "$LITZIO_HOST_ORIGIN" --json
- Open capture.path with view_image or an equivalent image tool.
- The JSON alone cannot show clipping.
- Read errors, fix the source, reinstall and repeat both checks.
- Report opening, errors and what you saw in the captured theme separately from untested interactions and other themes.
- If the command or viewer fails or the PNG is unavailable, give the reason.
- Ignore stale files.
- After edits run install again. Successful reload, disable or Host replacement can discard old screen state. Read file/location diagnostics in the failed install, validate or reload response. Keep error corrections inside the source artifact; do not search app/SDK source.
`,
  "controls.md": `${controls}

## Keep controls steady

Use the feedback example in references/screens.md. For a short count and a loading state:
~~~jsx
const errorId = React.useId();
return <>
  <label>Limit<ui.Input value={value} onChange={e => setValue(e.target.value)}
    aria-invalid={!!error} aria-describedby={error ? errorId : undefined} /></label>
  <ui.FieldError id={errorId}>{error}</ui.FieldError>
  <div style={{display:"grid",gridTemplateColumns:"8ch 10em auto",justifyContent:"start",alignItems:"center"}}>
    <output>{count}</output><span role="status">{busy ? "Loading…" : "Ready"}</span>
    <ui.Button disabled={busy || !!error} onClick={load}>
      <span style={{display:"grid"}}>
        <span style={{gridArea:"1/1",visibility:busy?"hidden":"visible"}} aria-hidden={busy}>Load</span>
        <span style={{gridArea:"1/1",visibility:busy?"visible":"hidden"}} aria-hidden={!busy}>Loading…</span>
      </span>
    </ui.Button>
  </div>
  <div style={{height:"8em",overflow:"auto"}}>
    {busy ? <ui.InPlaceStatus>Loading…</ui.InPlaceStatus> : results}
  </div>
</>;
~~~

## Menus and compact edits

With SDK 0.48.0+, set group on ui.ContextMenu actions to draw separators where the group value changes between adjacent visible actions. Set --min-sdk 0.48.0 or higher if the plugin requires these groups.
- With SDK 0.56.0+, set children to an array of ui.ContextMenu actions for a submenu (two levels supported).
- A parent ignores run and disappears without visible children.
- On leaves, supply run and optionally checked (boolean) for an independent check.
- Update checked in screen state and keep ids stable: checks call run without closing the menus.
- Publish with --min-sdk 0.56.0 or higher if required.
- For short edits next to a target, use ui.Popover with compact and align, and compact ui.Input or ui.Select as needed.
- Use the close reason to decide whether to change open.
- Keep open true on "focus" if applying only on "outside", since focus may leave before the outside press is reported.
- These options require SDK 0.39.0+.
- State the minimum in the plugin description and distribution notes and publish with --min-sdk 0.39.0 or higher.
`,
  "files.md": `${files}

## File actions

- To add a file action, declare a top-level fileActions array in litzio-plugin.json, for example "fileActions":[{"id":"convert","label":"Convert document","icon":"FileText","extensions":[".pdf",".docx"],"screenId":"main","openByDefault":true}]. screenId defaults to "main" and can also name a screens[].id from the same manifest.
- An undeclared screen ID fails manifest validation.
- Hosts with SDK versions earlier than 0.45.0 reject manifests that target an additional screen, so publish such plugins with --min-sdk 0.45.0 or higher.
- Extensions are one or more dot-separated lowercase ASCII alphanumeric segments; compound extensions such as ".excalidraw.svg" require SDK 0.32.0+. openByDefault opens files without a built-in Litzio tab, and compound extensions take precedence over generic read-only image preview and less-specific defaults.
- Installed Windows Desktop also uses openByDefault for File Explorer menu entries and associates unclaimed dedicated extensions with the action and its icon.

## Figure assets for saveDocument

- For figures pass images:[{key:"chart",mime:"image/png",base64:"<actual base64>"}] and a block {kind:"figure",imageAsset:"chart",imageAlt:"Chart",caption:"Chart"}.
- The screen forwards the same SDK images input as CLI create, not file URLs.
- Image filenames use a sanitized, NFC lowercase key (80 UTF-8 bytes; reserved names get an underscore); identical bytes reuse the existing file, different bytes add an 8-character content hash suffix without overwriting.
- Key/base64/image validation and limits (10 MiB per image, at most 256 images, 32 MiB request) stay on the shared Host path.
- Invalid input rejects before document publication; an existing name never overwrites the document.
- Completed shared assets may remain after a failed publication.

## Storage

- Use screen storage and context.storage for the same plugin-owned preferences across tabs, reload and Host restart.
- Unregister deletes stored values. To keep them after edits, run install again with the same ID without unregistering first.
- Await get(key), set(key,value) or delete(key).
- Missing keys resolve to undefined.
- Store JSON, for example await storage.set("view",{order:"latest"}).
- Handle errors and keep credentials in secrets.
- Storage writes belong in active handlers or screen interactions.
- The Host rejects writes during candidate activation.
- For files such as models and caches, use context.dataDirectory in Node processing.
- The Host creates this absolute directory outside the installed artifact and keeps it across reload, updates, disable and Host restarts.
- Unregister deletes it.
- Store only files you can recreate, never irreplaceable user data.
- The plugin manages file format, size and cleanup during use.
- Requires Litzio with SDK 0.31.0 or later.
- State this in the plugin description and distribution notes.
`,
  "document-view.md": `${documentView}

## Create a new document

- Screen also receives saveDocument({name,authoring,images?,folder?,open?}), resolving {path,revision,identity,source,inputs} through Core's official create path.
- Example inside ScreenLayout actions: <ui.Button onClick={()=>saveDocument({name:"results.md",authoring:{title:"Results",inputs:[{key:"results",blocks:[{kind:"table",rows:[["Value"],["18"]]}]}]},open:true}).catch(e=>setError(e.message))}>Save document</ui.Button>.
- The frame places this action in its header.
- Name is a .md leaf. Use an absolute folder on this Host. Omit folder for the first opened folder. If none, ask the user to choose one. See [Files](files.md) for pickPath and SDK minima.
- Missing descendants are created after scope checks; failed saves remove only newly created empty folders.
- No folder or existing name rejects with Error.message; register the failure with ui.Notifications.
- Never overwrite or automatically retry transport failures. open:true uses openDocument and adds opening:{status:"opened"|"refused",path,message?} to the successful creation receipt.
- Opening failure or cancellation never rejects a completed creation; show receipt.path and do not recreate it.
- Without open:true there is no opening field.

## Blocks and images

- Authoring accepts Core InlineContent arrays as content instead of text in paragraph/heading/quote/admonition/footnote blocks (exactly one).
- Table rows cells and figure/table caption accept literal strings or InlineContent arrays; table accepts label/align.
- Lists accept Core ListContent items {content,list?}, style/delimiter/start, and optional loose: true per ordinary Markdown list level (SDK 0.24.0); omit loose for tight lists or checklists.
- Old string items stay literal.
- From SDK 0.25.0, code blocks {kind:"code",language,code,meta?} can keep raw fence info after the language.
- Include its separating space or tab in meta.
- When recreating blocks from machineNodes or inspect JSON, pass through meta with language and code.
- Code with meta requires a language.
- Define endnotes with {kind:"footnote",label,text|content} and use inline {kind:"footnote",label}.
- Use {kind:"target",label} before a heading; figure/table/equation accept label, inline reference uses role/label.
- Missing references, duplicate labels and invalid nesting reject with input location/reason; show the error.
- For lossless CLI reads use inspect --format json: inline nodes expose Core content, table captions caption, and nested lists items[].content/list; text is only a readable summary.
- For figure assets and image limits see [Files](files.md).
- CLI: litzio create <path.md> --input <json-file> --format json, JSON {authoring,images:[]}.
- Structured document authoring accepts at most 500 rows, 32 columns and 8000 cells per table.
- Supported Markdown opens as a Litzio document without a format marker. Include YAML frontmatter only when the document needs metadata.
`,
  "operations.md": `# Operations and jobs

## Public handlers and connection checks

- CLI operation invoke <plugin.operation> --input <json-file> --host <LITZIO_HOST_ORIGIN> --json can call declared public reads AND user-authorized writes when shell/network and CLI guard permit.
- The dedicated invoke_plugin_operation tool remains read-only.
- Do not bypass guard/permission refusals.
- Public operations use optional operations:[{id,version:1,effect:"read",scope:"host",assistant:true,inputSchema:{...},outputSchema:{...}}].
- Only declared operations enter CLI/assistant discovery.
- Only host-scoped operations run.
- You can declare and list folder-scoped operations but cannot run them.
- For a connection check, declare a public host read accepting {}.
- For plugin local.example, set "id":"connection" on the operation and "healthCheck":"connection" on the manifest.
- The operations list shows local.example.connection.
- Use that full name for direct Host calls and the local name for screen invoke("connection", {}).
- In addition to matching outputSchema, the health check result must contain exactly two fields, boolean ok and string message (1–300 characters), e.g. {"ok":true,"message":"Ready"}.
- Optional title, description, workflow, status and cancel describe workflow steps (see the job lookup example).

## Long work

- Long work must acknowledge promptly, run in the plugin process and expose progress/result through a declared assistant:true read operation for screen polling and CLI inspection; keep cancellation/dispose owned by the plugin.
- Do not wait for the whole job in one RPC (10 seconds). status() is only {available,message}, not a job store.
- Node can read files/network and save non-document JSON/PDF; use Core's official path for Litzio documents.
Job lookup manifest operations example (add to the identity card):
\`\`\`json
[
  {
    "id": "start-job",
    "title": "Process file",
    "description": "Accept a file and process it in the background.",
    "effect": "write",
    "scope": "host",
    "workflow": true,
    "inputSchema": {
      "type": "object",
      "properties": {
        "path": {
          "type": "string",
          "minLength": 1
        }
      },
      "required": [
        "path"
      ],
      "additionalProperties": false
    },
    "outputSchema": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1
        },
        "state": {
          "enum": [
            "queued"
          ]
        },
        "message": {
          "type": "string"
        }
      },
      "required": [
        "id",
        "state",
        "message"
      ],
      "additionalProperties": false
    },
    "status": {
      "operation": "get-job",
      "input": {
        "id": "id"
      }
    }
  },
  {
    "id": "get-job",
    "title": "Job status",
    "effect": "read",
    "scope": "host",
    "assistant": true,
    "inputSchema": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1
        }
      },
      "required": [
        "id"
      ],
      "additionalProperties": false
    },
    "outputSchema": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1
        },
        "state": {
          "enum": [
            "queued",
            "running",
            "succeeded",
            "failed",
            "cancelled",
            "not_found"
          ]
        },
        "message": {
          "type": "string"
        },
        "result": {
          "type": "object",
          "properties": {
            "path": {
              "type": "string"
            }
          },
          "required": [
            "path"
          ]
        }
      },
      "required": [
        "id",
        "state",
        "message"
      ],
      "additionalProperties": false
    }
  }
]
\`\`\`
- The start handler returns {id,state:"queued",message:"Accepted"} promptly; its public write declaration must describe that result.
- This job id belongs INSIDE the operation result: screen invoke unwraps the transport receipt.
- get-job({id}) returns {id,state,message,result?}. queued means accepted/waiting, running means active, succeeded means completed (result may hold output paths), failed means terminal failure, cancelled means stopped, not_found means no record for that id.
- not_found is not proof a previous write never happened; reconcile outputs before retrying an uncertain start.
- Keep job records, disposal/cancellation and restart recovery plugin-owned; no shared status-file format or execution engine.
- Make background processing nonblocking so polling can reply within the RPC deadline.

## Workflow steps

- Workflow steps (SDK 0.43.0+): a public operation may add a single-line title, a description and workflow:true so CLI, assistant and workflows share the same operation; workflow:true requires title.
- A long start operation names its job lookup in status:{operation,input}, where input maps the lookup's input names to names in the start output; declare an optional cancel operation the same way.
- A status operation is a read in this plugin whose output schema follows {id,state,message,result?}: an object requiring string id and message and a state limited by enum or const to the six values above; the optional result keeps any schema.
- A workflow step must declare the result a later step uses, such as a created file path, in its output schema: the status operation's result when paired, otherwise its own output.
- A short operation that finishes within the RPC deadline needs no status.
- Validation rejects a missing title, an undeclared or self-referencing pair, unknown input/output names, unmapped required inputs and a status output outside the convention, naming the field and reason.
- Older Hosts reject these fields, so publish with --min-sdk 0.43.0 or higher.
- A workflow start operation returns success only for the job created by that call and reports an operation error if it cannot accept the request, because the workflow uses the returned job ID for status and cancellation.

## Public errors

- For caller-correctable failures import PluginPublicError from @litzio/plugin-sdk and throw new PluginPublicError("invalid_group", "Use a group ID from list-groups, not a page number."). code is a stable ASCII identifier (letter first, letters/digits/underscore/dot/hyphen, at most 64 characters).
- Explain what is wrong, what to supply and where to obtain valid values.
- Never include secrets, internal paths, stack traces or raw service responses.
- Only this class opts into publishing text; ordinary errors remain masked and PluginOperationError(kind) retains Host-owned advice.
- Host removes control/format characters and bounds the message to 1024 Unicode code points, masking registered secrets.
- Invalid/empty public errors fall back to generic advice.
- CLI JSON/assistant failures add code/message alongside error/errorKind/receipt; screen invoke rejects an Error with code/message/inputIssues/receipt.
- Render messages as plain text.
- Use ui.Notifications for operation failures, ui.FieldError for invalid fields or dialog actions, and ui.InPlaceStatus if the affected content cannot be shown.
- Input schema failures provide at most eight inputIssues {path,reason}, never rejected values; inspect the operation schema for valid types/values/formats.
- Do not retry uncertain writes automatically.

## Node document operations

- Node processing can import {readDocument,writeDocument} from @litzio/plugin-sdk/node: readDocument(path) returns {revision,document}; apply Core operations from the SDK root, then writeDocument(path,changed,revision) returns {revision}.
- Use machineNodes(getEditableDocument(document)) for CLI inspect JSON paths/types. mergeParagraphWithPrevious, splitParagraph, updateHeadingLevel and insertParagraph are available.
- Files are saved local snapshots; no Host API, open-folder restriction or unsaved Editor state.
- Conflicts throw FileChangedError and write nothing.
- Never import the Node entry in screen code.
- Use insertFootnote(document, bodyPath, offset, content, label?) to insert a reference and its definition.
- Supply an unused label string (e.g. "018") to preserve a source number in label mode. removeFootnote(document, definitionPath) removes the definition and all its references.
- Use the snapshot's current paths and Core inline offsets, then save with writeDocument.
- To turn adjacent paragraphs into a list, capture their inline content from getEditableDocument, remove the blocks from the end, then insertList at the first index with one item per content array.
- For paragraph and admonition conversion, capture the inline content, removeBlock, then insertAdmonition or insertParagraph at the same index.
- Complete the sequence in memory before serializing or writing, so referenced footnote definitions remain present.

## Host CLI from Node

- Node handlers needing document create/check/apply-batch use context.cli: if absent, report status {available:false,message:"This Host has no official CLI launcher"} and fail the operation with new PluginOperationError("unavailable").
- It is the same Host-owned CLI version as the assistant shim, not a Host address.
- Use execFile(cli.bin,[...cli.args,...commandArgs],{windowsHide:true}), inheriting the plugin process environment (including Electron Node mode); no shell, PATH lookup, configured installation path or automatic --host.
- Source and shipped daemon resolve their own CLI; unavailable configurations provide no value.
- Keep CLI JSON inputs outside the artifact, clean temporary files in finally and do not automatically retry writes.
- File CLI commands act on saved files, not editor drafts.
- A minimal Node example (import execFile from node:child_process, promisify from node:util, filesystem promises and path) is:
\`\`\`js
const cli=context.cli; if(!cli) throw new PluginOperationError("unavailable");
const exec=promisify(execFile);
await writeFile(input,JSON.stringify({authoring:{inputs:[{key:"result",blocks:[{kind:"paragraph",text:"Before"},{kind:"figure",imageAsset:"picture",imageAlt:"Result",caption:"Result"}]}]},images:[{key:"picture",mime:"image/png",base64:(await readFile(imagePath)).toString("base64")}]}));
await exec(cli.bin,[...cli.args,"create",target,"--input",input,"--format","json"],{windowsHide:true});
await writeFile(operations,JSON.stringify([{command:"replace-text",from:"Before",to:"After"}]));
await exec(cli.bin,[...cli.args,"apply-batch",target,"--operations",operations],{windowsHide:true});
const checked=await exec(cli.bin,[...cli.args,"check",target,"--format","json"],{windowsHide:true});
\`\`\`
- Here target is a new .md file in an existing output folder; imagePath is the real PNG input; input and operations are temporary JSON paths outside the artifact, removed in finally.
- Existing targets reject.
- Read CLI receipts/check results before reporting success.
- Do not return raw stderr containing source/secret values.
- Do not add this optional workflow to every scaffold.

## Revision checks

- For existing document partial edits in a CLI-write-permitted turn: inspect document.md --format json; put [{"command":"update-node-text","path":"1","from":"Before","to":"After"}] in operations.json using the actual snapshot path/text; apply-batch document.md --operations operations.json --if-revision <inspected-revision> --format json; inspect again.
- A one-operation batch returns {ok,command,applied,revision}; a successful single edit with --format json also returns revision and normalizedLineCount.
- Use --dry-run for preview; revision mismatch writes nothing.
- Paths are snapshot-local and canonical saving is not a byte-range patch or live editor Undo.
- The litzio-guide skill has the same command sequence.
- Keep CLI input JSON outside the artifact.
`,
  "timeseries.md": `# Time series

## Readers and batches

- With SDK 0.54.0+, a screenless reader can declare "timeseriesReaders":[{"operation":"read","extensions":[".test.bin"],"definitionExtension":".def"}].
- Omit definitionExtension when unnecessary.
- Declare a titled public Host read taking string id, path and (if required) definition.
- Return {id} immediately, pair status via input:{id:"id"} and report {id,state,message}.
- Await context.appendTimeseries(id,{groups:[{name:"Power stage",axis:{kind:"explicit",name:"t"},signals:[{name:"A",kind:"analog"}]}],group:0,rows:[[0,1],[1,null]]}).
- Include all groups only on the first call, with globally unique signal names.
- Use increasing seconds, finite values or null, 1 to 65536 rows and at most 1048576 signal cells per call (rows times signals, excluding explicit time, counting nulls).
- Split larger batches before calling appendTimeseries.
- For axis:{kind:"uniform",start:0,interval:0.5} send values only.
- Report succeeded after the final acknowledgement.
- Group name is optional, must be a non-blank single line, and may repeat.
- Address groups by array position.
- Publish with --min-sdk 0.55.0 or higher when sending group names, or 0.54.0 or higher for unnamed groups.
- Use an optional non-blank single-line parent on each group for two levels in the signal list. Use distinct full group names across parents for independent hiding. Publish with --min-sdk 0.66.0 or higher when sending parent. Older Hosts reject the group.

## Value names

Step and digital signals may include valueNames:[{value:1,name:"Open"}]. Use unique finite values per signal in the same units as the rows, and non-blank single-line names. Publish with --min-sdk 0.64.0 or higher when sending valueNames. Older Hosts reject the group.

## Presets

- With SDK 0.49.0+, declare top-level "timeseriesPresets":[{"id":"start","label":"Start","file":"sets/start.json"}] for read-only layouts in the built-in viewer.
- Use unique preset IDs and relative files inside the plugin.
- Each UTF-8 JSON file holds the layout alone, e.g. {"graphs":[{"signals":["A","B"]}]}.
- Keep the Host entry.
- Publish with --min-sdk 0.49.0 or higher (0.50.0 without a screen).
- For explicit signal colors, add top-level "colors":{"A":"teal"} to the layout and publish with --min-sdk 0.53.0 or higher.
- Use blue, red, green, violet, amber, plum or teal.
- Omit automatically assigned colors.
- For display names add "displayNames":{"A":"Output"} to the layout and publish with --min-sdk 0.57.0 or higher.
- Use original signal names for graphs, colors and queries.
`,
  "distribution.md": `# Distribution

## Identity and GitHub releases

- A manifest version is a non-empty single-line string and is shown in settings and plugins list.
- Scaffold starts at 0.1.0.
- Older artifacts can omit version.
- To publish on public GitHub, add optional "repository":"https://github.com/<owner>/<repo>/tree/<branch>/<folder>" (or the repository address for a plugin at its root).
- Users install with plugins install <that address> [--track release|branch]; folder installations always check, update and reload from the original folder regardless of repository.
- GitHub update checks compare the Git tree of that plugin folder at the latest formal GitHub release (drafts, prereleases and bare tags do not count) or at the branch head, never version order.
- Commit package-lock.json whenever package.json has dependencies: GitHub installs run npm ci --ignore-scripts --omit=optional and refuse dependencies without a lockfile, unless the folder ships node_modules.
- Declare a library the plugin needs as a regular dependency, not optionalDependencies.

## Introduction and icons

- Write OVERVIEW.md beside litzio-plugin.json for users. Cover what the plugin does, first steps, features and limitations in that order.
- Leave installation commands, change history and implementation details in README.md. Omit opening instructions that Litzio generates from the manifest.
- Use UTF-8 up to 256 KiB. Insert each screenshot as a Markdown image in its own paragraph next to the relevant text. Its alt text becomes the caption. Use up to 20 PNG, JPEG or WebP files inside the plugin folder (for example intro/signals.webp), up to 300 KiB each and 1 MiB total. Use / in relative paths and avoid URLs and filesystem links.
- To show an introduction in earlier Litzio versions too, keep litzio-intro.json alongside OVERVIEW.md. Its summary supplies the header. With neither file, Litzio displays README.md.
- For litzio-intro.json use {"formatVersion":1,"summary":"One line","features":["What you can do"],"notes":[],"images":[{"file":"intro/overview.webp","caption":"What the screenshot shows"}]}.
- Use 1–6 features and 0–4 notes, at most 200 characters per line including the summary.
- Add up to 4 PNG, JPEG or WebP images with required captions of up to 100 characters, relative / paths inside the folder, no links, up to 300 KiB each and 1 MiB total.
- Check with plugins validate.
- For every icon (the plugin, screens[] and fileActions[]) use a Lucide icon name in component form, such as "CircuitBoard" or "AudioWaveform".
- A name Litzio does not know shows the default icon.
- Hosts with SDK versions earlier than 0.63.0 accept only LayoutDashboard, Table, ChartColumn, FileText and Folder and reject other names, so publish plugins using them with --min-sdk 0.63.0 or higher.
- A file action icon also marks the files it opens by default in Explorer and folder windows, so give different file types different icons.
- The top-level icon can instead be an artifact-local SVG/PNG file (case-insensitive extension, at most 64 KiB, width and height 1–256 pixels).
- WebP and other file formats are unsupported.
- Manifest validation and Host loading share the SDK format definition.

## Dependencies and screen bundles

- To bundle external libraries for any screen, use Litzio with registry access.
- Add exact dependency versions to package.json, then manage_plugins {action:"dependencies",directory} to download using Litzio's bundled npm and Node/Electron runtime (no system npm).
- Next install uses Litzio's shipped esbuild when needed.
- CLI equivalents: node <actual-cli> plugins dependencies <directory> --host <actual-origin> --json and plugins bundle <directory>.
- Existing user/project npmrc registry and proxy settings are respected; no new settings UI.
- Download failures identify npm's error code and advise checking registry/proxy/npm configuration.
- Lifecycle/postinstall scripts and native module builds are unsupported (--ignore-scripts).
- For plugins with a screen, keep original screen.jsx and generated screen.bundle.js for distribution.
- When local npm dependencies are prepared, install, reload and update rebuild the bundle inside the installed copy.
- For a distribution without node_modules, the companion .bundle.js supplies the screen libraries offline.
- Screen bundles are minified without inline sourcemaps, resolve package exports with the module and production conditions, and allow up to 32 MiB after minification.
- Importing a .css file (local or from an npm package) returns its CSS text as the default string export so the screen can render <style>{styles}</style>; separate CSS or font asset files are not served.
- React, react/jsx-runtime and react-dom stay external and resolve to the app instances (including portals); do not bundle or install a separate React runtime. ui is still passed via props.
- Do not read app/SDK source or invoke global npm to solve authoring problems.

## Updates

- Manual register/trust/enable starts from a Host-managed copy too.
- To bring a registered plugin up to its edited source folder, manage_plugins {action:"check-updates"} (or with id; CLI plugins check-updates [id]) reports per registration currentVersion, sourceVersion, available and error; available means the source content (excluding .git and node_modules; dependency changes show in package.json/lockfile) differs from what was applied, even with the same version text.
- {action:"update",id} (CLI plugins update <id>) applies it like reload, keeping trust, on/off state, settings and secrets; saved settings must satisfy the new settingsSchema; a failure keeps the installed copy.

## Badges and notifications

- With SDK 0.60.0+, await context.setBadge?.({count:3,tone:"info"}) in Node to replace the activity icon badge for this activation.
- Omit count for a dot, use a nonnegative integer (100+ displays as 99+), clear with null or count 0.
- Only count and tone ("info" by default, "warning" or "error") are accepted.
- Only plugins with a primary screen appear.
- This is independent of notification cards.
- State SDK 0.60.0+ in the manifest description and release instructions and publish with --min-sdk 0.60.0 or higher when required.
- With SDK 0.33.0+, await context.notify({id:"report-ready",message:"Report is ready",severity:"info"}) and context.clearNotification(id).
- Send plain text.
- Give each new event (such as a new email) a new non-empty ID for its brief info card.
- Updating text under the same ID refreshes the list and count without another card.
- Each activation holds at most 20 notifications.
- Clear acknowledged or resolved items with context.clearNotification(id).
- Host notification lifetime is one activation and does not depend on a screen tab.
- Handle errors and clear background timers in dispose.
- The optional notificationOpen screen prop carries {id,request} when opened from a notification.
- State SDK 0.33.0+ in the manifest description and release instructions; when publishing a bundle, set --min-sdk 0.33.0 or the higher version your plugin requires.
`,
} as const;

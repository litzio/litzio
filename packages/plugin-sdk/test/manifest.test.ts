import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {validateManifest,compileOperationInputSchema,authoredDocumentRequestSchema} from '../src/index.ts';
import { readTimeseriesPresets, readDocument, writeDocument } from '@litzio/plugin-sdk/node';
const card={id:'fixture.code',name:'Code',entry:'host.mjs',screen:'screen.jsx'};
test("Jira connection declarations are normalized and uniquely named", () => {
  const item = { id: "issues", service: "jira" };
  const parse = (...connections: unknown[]) => validateManifest({ ...card, connections }).contributes.connections;
  assert.deepEqual(parse(item), [{ ...item, required: false }]);
  assert.deepEqual(parse({ ...item, required: true }), [{ ...item, required: true }]);
  for (const value of [[item, item], [{ ...item, service: "unknown" }], [{ ...item, required: 1 }], [{ ...item, pat: "no" }]])
    assert.throws(() => parse(...value));
});

test("time series declarations validate relative files and the shared layout", () => {
  const item = { id: "start", label: " Start ", file: "start.json" };
  const parse = (file: string) => validateManifest({ ...card, timeseriesPresets: [{ ...item, file }] });
  assert.deepEqual(validateManifest(card).contributes.timeseriesPresets, []);
  assert.deepEqual(parse("sets\\start.json").contributes.timeseriesPresets,
    [{ ...item, label: "Start", file: "sets/start.json" }]);
  assert.throws(() => validateManifest({ ...card, timeseriesPresets: [item, item] }));
  for (const path of ["", "../outside", "a\\..\\outside", "/outside", "C:\\outside", "\\\\server\\file"]) {
    assert.throws(() => parse(path));
  }
  const directory = mkdtempSync(join(tmpdir(), "presets-"));
  try {
    writeFileSync(join(directory, item.file), JSON.stringify({ graphs: [{ signals: ["A"], y: [1, 0] }] }));
    assert.throws(() => readTimeseriesPresets(directory, parse(item.file)), /graphs/);
    writeFileSync(join(directory, item.file), JSON.stringify({ graphs: [{ signals: ["A"] }], colors: { A: "pink" } }));
    assert.throws(() => readTimeseriesPresets(directory, parse(item.file)), /colors/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('code identity declares settings, connection secrets, skills and public operations',()=>{
 const m=validateManifest({...card,settingsSchema:{type:'object',properties:{url:{type:'string'}},additionalProperties:false},secrets:[{id:'token',title:'Token',scope:'connection'}],skills:[{id:'guide',directory:'skills/guide'}],operations:[{id:'read',assistant:true,inputSchema:{type:'object'},outputSchema:{type:'string'}}]});
 assert.equal(m.settingsSchema.properties!==undefined,true);assert.equal(m.secrets[0]?.id,'token');assert.equal(m.contributes.skills[0]?.id,'guide');assert.equal(m.contributes.operations[0]?.assistant,true);assert.equal(m.contributes.screens[0]?.entry,'screen.jsx');
 assert.equal(validateManifest(card).version,undefined);
 assert.equal(validateManifest({...card,version:'November preview'}).version,'November preview');
 for(const repository of ['https://github.com/acme/tools','https://github.com/acme/tools.git/','https://github.com/acme/tools/tree/main/plugins/alpha','https://github.com/acme/tools/tree/feat/x/plugins/alpha'])assert.equal(validateManifest({...card,repository}).repository,repository);
 for(const repository of ['http://github.com/acme/tools','https://gitlab.com/acme/tools','https://github.com/acme','https://github.com/acme/tools/blob/main/a','https://github.com/acme/tools/tree','https://github.com/acme/tools/tree/main/../x','https://token@github.com/acme/tools','https://github.com/acme/tools?ref=main'])assert.throws(()=>validateManifest({...card,repository}),/public GitHub address/,repository);
});
test('manifest rejects obsolete syntax, escapes, duplicate declarations and invalid schemas before execution',()=>{
 for(const version of ['', '  ', '1\n2', '1\r2', '1\u20282', 1])assert.throws(()=>validateManifest({...card,version}));
 for(const icon of ['icon.svg','icon.SVG','icons/icon.png','icons/icon.PNG']){const m=validateManifest({...card,icon});assert.deepEqual([m.icon,m.iconName],[icon,undefined]);}
 for(const icon of ['icon.webp','icon.WEBP','icon.jpg','icon.gif','icon','circuit-board','Circuit Board','https://example.com/icon.svg','C:/icon.svg','/icon.svg','icons/../../icon.svg'])assert.throws(()=>validateManifest({...card,icon}),/Invalid icon path/);
 for(const bad of [{...card,tier:'official'},{...card,contributes:{}},{...card,entry:'../host.mjs'},{...card,screen:'/screen.jsx'},{...card,icon:'../icon.svg'},{...card,secrets:[{id:'token',title:'Token',scope:'connection'},{id:'token',title:'Again',scope:'connection'}]},{...card,skills:[{id:'guide',directory:'../guide'}]},{...card,settingsSchema:{type:'object',required:['url']}},{...card,operations:[{id:'read',inputSchema:{$ref:'https://example.com/schema'}}]}])assert.throws(()=>validateManifest(bad));
});
test('every icon place takes any Lucide-style name, including one Litzio does not know, and nothing else',()=>{
 const declare=(icon: string)=>validateManifest({...card,screens:[{id:'detail',title:'Detail',entry:'detail.jsx',icon}],fileActions:[{id:'open',label:'Open',extensions:['.circuit'],icon}]});
 for(const icon of ['LayoutDashboard','CircuitBoard','ArrowDown01','NoSuchIcon']){
  const named=validateManifest({...card,icon});
  // A name is not a package file for the Host to read.
  assert.deepEqual([named.icon,named.iconName,named.contributes.screens[0]?.icon],[undefined,icon,icon]);
  const {screens,fileActions}=declare(icon).contributes;
  assert.deepEqual([screens[1]?.icon,fileActions[0]?.icon],[icon,icon]);
 }
 for(const icon of ['','icon','circuit-board','Circuit Board','CircuitBoard.svg','../CircuitBoard','https://example.com/icon.svg'])assert.throws(()=>declare(icon),/Lucide icon name/,icon);
});
test('settings save incrementally and health checks must be host reads accepting empty input',()=>{
 assert.throws(()=>validateManifest({...card,healthCheck:'absent'}));
 assert.throws(()=>validateManifest({...card,healthCheck:'check',operations:[{id:'check',effect:'write'}]}));
 const inputSchema = {type:'object',properties:{day:{type:'string',format:'date'}}};
 const check = {...card,healthCheck:'check',operations:[{id:'check',inputSchema}]};
 assert.equal(validateManifest(check).contributes.healthCheck,'check');
 assert.throws(()=>validateManifest({...check,operations:[{id:'check',inputSchema:{...inputSchema,required:['day']}}]}),/accepting empty input/);
});
test("screenless manifests need a contribution and cannot reference screens", () => {
 const base = { id: card.id, name: card.name, entry: card.entry };
 const plugin = { ...base, operations: [{ id: "read" }] };
 assert.deepEqual(validateManifest(plugin).contributes.screens, []);
 assert.deepEqual(validateManifest({ ...base, skills: [{ id: "guide", directory: "guide" }] }).contributes.screens, []);
 assert.deepEqual(validateManifest({ ...base, timeseriesPresets: [{ id: "view", label: "View", file: "view.json" }] }).contributes.screens, []);
 assert.throws(() => validateManifest(base), /Provide screen/);
 assert.throws(() => validateManifest({ ...plugin, screens: [{ id: "detail", title: "Detail", entry: "detail.jsx" }] }), /Declare screen before adding screens/);
 assert.throws(() => validateManifest({ ...plugin, fileActions: [{ id: "open", label: "Open", extensions: [".csv"] }] }), /Declare screen before adding fileActions/);
});
test('additional screens preserve the main screen and require distinct IDs and package-local entries', () => {
 const detail = {id:'detail',title:'Detail',entry:'detail.jsx'};
 assert.deepEqual(validateManifest(card).contributes.screens, [
  {id:'main',title:'Code',entry:'screen.jsx',icon:'LayoutDashboard',primary:true},
 ]);
 assert.deepEqual(validateManifest({...card,screens:[detail]}).contributes.screens.slice(1), [
  {...detail,icon:'LayoutDashboard',primary:false},
 ]);
 for (const screens of [[detail,detail], [{...detail,id:'main'}]])
  assert.throws(() => validateManifest({...card,screens}), /Duplicate identity/);
 for (const entry of ['../detail.jsx','..\\detail.jsx','/detail.jsx','C:detail.jsx'])
  assert.throws(() => validateManifest({...card,screens:[{...detail,entry}]}), /Entry must stay inside package/);
 for (const collision of [
   {...card,entry:'./DETAIL.BUNDLE.JS',screens:[detail]},
   {...card,screen:'SCREEN.jsx',screens:[{...detail,entry:'screen.js'}]},
   {...card,screens:[detail,{...detail,id:'other',entry:'./DETAIL.js'}]},
   {...card,screens:[detail,{...detail,id:'other',entry:'detail.bundle.js'}]},
 ]) assert.throws(() => validateManifest(collision), {code:'screen_bundle_collision'});
});
test('file actions validate the screen and unambiguous default opens', () => {
 const action = { id: 'convert', label: ' Convert ', extensions: ['.pdf', '.docx', '.excalidraw.svg'] };
 assert.deepEqual(validateManifest(card).contributes.fileActions, []);
 assert.deepEqual(validateManifest({...card, fileActions: [action]}).contributes.fileActions, [
   {...action, label: 'Convert', icon: 'FileText', screenId: 'main', openByDefault: false},
 ]);
 const screens = [{ id: 'preview', title: 'Preview', entry: 'preview.jsx' }];
 assert.equal(validateManifest({...card, screens, fileActions: [{...action, screenId: 'preview'}]})
   .contributes.fileActions[0]?.screenId, 'preview');
 assert.throws(() => validateManifest({...card, screens, fileActions: [{...action, screenId: 'missing'}]}),
   /references unknown screen "missing"/);
 assert.equal(validateManifest({...card, fileActions: [{...action, extensions: ['.a.b.c']}]}).contributes.fileActions[0]?.extensions[0], '.a.b.c');
 for (const change of [
   {extensions: []}, {extensions: ['docx']}, {extensions: ['.PDF']}, {extensions: ['.pdf', '.pdf']},
   {extensions: ['..svg']}, {extensions: ['.svg.']}, {extensions: ['.excalidraw..svg']}, {extensions: ['.excalidraw.SVG']},
   {extensions: ['.excalidraw-svg']}, {extensions: ['excalidraw.svg']}, {extensions: ['.excalidraw.svg', '.excalidraw.svg']},
   {label: ' '}, {icon: 'icon.svg'}, {condition: '*.pdf'},
 ]) assert.throws(() => validateManifest({...card, fileActions: [{...action, ...change}]}));
 assert.throws(() => validateManifest({...card, fileActions: [action, action]}), /Duplicate identity/);
 const primary = {...action, openByDefault: true};
 const other = {...primary, id: 'inspect', extensions: ['.pdf'], screenId: 'preview'};
 assert.throws(() => validateManifest({...card, screens, fileActions: [primary, other]}), /one default file action/);
 assert.throws(() => validateManifest({...card, fileActions: [primary, {...primary, id: 'draw', extensions: ['.excalidraw.svg']}]}), /one default file action/);
 assert.equal(validateManifest({...card, fileActions: [primary, {...primary, id: 'svg', extensions: ['.svg']}]}).contributes.fileActions.length, 2);
 assert.equal(validateManifest({...card, screens, fileActions: [primary, {...other, openByDefault: false}]}).contributes.fileActions.length, 2);
});
test('workflow steps declare a title and status/cancel pairs that follow the job lookup convention', () => {
 const job = {type:'object',required:['id'],properties:{id:{type:'string'}}};
 const statusOutput = {type:'object',required:['id','state','message'],properties:{id:{type:'string'},state:{enum:['queued','running','succeeded','failed','cancelled','not_found']},message:{type:'string'},result:{type:'object',properties:{path:{type:'string'}}}}};
 const start = {id:'transcribe',title:' Transcribe ',description:'Transcribe audio.',effect:'write',workflow:true,inputSchema:{type:'object'},outputSchema:job,
  status:{operation:'transcription-status',input:{id:'id'}},cancel:{operation:'transcription-cancel',input:{id:'id'}}};
 const status = {id:'transcription-status',inputSchema:job,outputSchema:statusOutput};
 const cancel = {id:'transcription-cancel',effect:'write',inputSchema:job};
 const declared = validateManifest({...card,operations:[start,status,cancel]}).contributes.operations;
 assert.equal(declared[0]?.title,'Transcribe'); assert.equal(declared[0]?.workflow,true); assert.deepEqual(declared[0]?.status,{operation:'transcription-status',input:{id:'id'}});
 assert.deepEqual([declared[1]?.workflow,declared[1]?.title,declared[1]?.status],[false,undefined,undefined]);
 // Existing declarations without the new fields keep validating unchanged.
 assert.equal(validateManifest({...card,operations:[{id:'read',assistant:true}]}).contributes.operations[0]?.workflow,false);
 const rejects = (operations: unknown[], path: string, message: RegExp) => {
  const result = (() => { try { validateManifest({...card,operations}); } catch (error) { return error as {issues?: {path: PropertyKey[]; message: string}[]}; } })();
  assert.ok(result?.issues?.some(issue => issue.path.join('.') === path && message.test(issue.message)), `${path}: ${JSON.stringify(result?.issues ?? result)}`);
 };
 const {title: _title, ...untitled} = start;
 rejects([untitled,status,cancel],'operations.0.title',/require a title/);
 rejects([{...start,title:'A\nB'},status,cancel],'operations.0.title',/single-line title/);
 rejects([{...start,status:{operation:'missing',input:{id:'id'}}},status,cancel],'operations.0.status.operation',/"missing" is not declared/);
 rejects([{...start,cancel:{operation:'transcribe',input:{}}},status,cancel],'operations.0.cancel.operation',/own cancel operation/);
 rejects([{...start,status:{operation:'transcription-status',input:{job:'id'}}},status,cancel],'operations.0.status.input.job',/"job" is not declared in inputSchema/);
 rejects([{...start,status:{operation:'transcription-status',input:{id:'job'}}},status,cancel],'operations.0.status.input.id',/"job" is not declared in outputSchema/);
 rejects([{...start,status:{operation:'transcription-status',input:{}}},status,cancel],'operations.0.status.input',/required input "id"/);
 rejects([start,{...status,effect:'write'},cancel],'operations.0.status.operation',/must be a read/);
 rejects([start,{...status,outputSchema:{type:'array'}},cancel],'operations.1.outputSchema.type',/\{id,state,message,result\?\}/);
 const withState = (state: unknown) => ({...status,outputSchema:{...statusOutput,properties:{...statusOutput.properties,state}}});
 rejects([start,{...status,outputSchema:{...statusOutput,required:['state']}},cancel],'operations.1.outputSchema.required',/id must be required/);
 rejects([start,{...status,outputSchema:{...statusOutput,required:['state']}},cancel],'operations.1.outputSchema.required',/message must be required/);
 rejects([start,{...status,outputSchema:{...statusOutput,properties:{...statusOutput.properties,message:{type:'number'}}}},cancel],'operations.1.outputSchema.properties.message',/message must be a string/);
 for (const state of [{type:'string'},{enum:['done']},{const:'completed'}]) rejects([start,withState(state),cancel],'operations.1.outputSchema.properties.state',/enum or const limited to queued/);
 // The optional result keeps the existing convention's free form; a later step's names are checked when a workflow is registered.
 for (const result of [{},{type:'integer'}]) assert.doesNotThrow(()=>validateManifest({...card,operations:[start,{...status,outputSchema:{...statusOutput,properties:{...statusOutput.properties,result}}},cancel]}));
 assert.doesNotThrow(()=>validateManifest({...card,operations:[start,withState({const:'succeeded'}),cancel]}));
 rejects([{...start,status:{...start.status,extra:true}},status,cancel],'operations.0.status',/Unrecognized key/);
});
test('public input validation preserves schema and reports constraints without coercion',()=>{
 const schema={type:'object',properties:{count:{type:'integer',minimum:1}},required:['count'],additionalProperties:false};const before=structuredClone(schema);const check=compileOperationInputSchema(schema);assert.equal(check({count:2}),true);assert.equal(check({count:'2'}),false);assert.equal(check({count:0}),false);assert.deepEqual(schema,before);
});
test('screen saveDocument keeps authored payload image identity and size validation',()=>{
 const input={authoring:{title:'Example',inputs:[{key:'rows',blocks:[{kind:'paragraph',text:'Value'}]}]},images:[]};assert.doesNotThrow(()=>authoredDocumentRequestSchema.parse(input));assert.equal(authoredDocumentRequestSchema.safeParse({...input,images:[{key:'a',mime:'image/png',base64:'x'},{key:'a',mime:'image/png',base64:'x'}]}).success,false);
});

test('SDK authoring and machine nodes carry optional looseness through nested lists', async () => {
  const nested = { ordered: true, loose: true, items: ['First', 'Second'].map(text => ({ content: [{ kind: 'text', text }] })) };
  const input = { authoring: { inputs: [{ key: 'lists', blocks: [
    { kind: 'list', ordered: false, loose: true, items: [
      { content: [{ kind: 'text', text: 'Outer' }], list: nested }, 'Next',
    ] },
    { kind: 'list', ordered: true, items: ['Tight'] },
  ] }] }, images: [] };
  const { authoring } = authoredDocumentRequestSchema.parse(input);
  const { source } = await sdk.authorDocument(authoring);
  const nodes = sdk.machineNodes(sdk.getEditableDocument(sdk.parse(source)));
  assert.equal(nodes[0].loose, true);
  assert.equal((nodes[0].items as { list?: { loose?: boolean } }[])[0].list?.loose, true);
  assert.equal(nodes[1].loose, undefined);
});

test('SDK exposes document title and admonition operations', () => {
  let doc = sdk.parse('---\nlitzio: 1\n---\n\nBody.\n');
  doc = sdk.updateDocumentTitle(doc, 'Report');
  doc = sdk.insertAdmonition(doc, 1, 'note', [{kind:'text', text:'Read this'}]);
  doc = sdk.updateAdmonitionVariant(doc, [1], 'tip');
  doc = sdk.updateAdmonitionInlineContent(doc, [1], [{kind:'strong', children:[{kind:'text',text:'Notice'}]}]);
  const source = sdk.serialize(doc);
  assert.match(source, /title: Report/);
  assert.match(source, /> \[!TIP\]\n> \*\*Notice\*\*/);
  assert.deepEqual(sdk.getEditableDocument(sdk.parse(source)), sdk.getEditableDocument(doc));
});

import * as sdk from '../src/index.ts';

test('SDK document authoring and machine nodes retain raw code fence info', async () => {
  const meta = '  title=&quot;setup.sh&quot;  ';
  const { authoring } = authoredDocumentRequestSchema.parse({ authoring: { inputs: [{ key: 'setup', blocks: [
    { kind: 'code', language: 'sh', code: 'npm i', meta },
    { kind: 'code', language: 'sh', code: 'npm test' },
  ] }] } });
  const { source } = await sdk.authorDocument(authoring);
  const [withInfo, withoutInfo] = sdk.machineNodes(sdk.getEditableDocument(sdk.parse(source)));
  assert.ok(source.includes('```sh' + meta + '\n'));
  assert.equal(withInfo.meta, meta);
  assert.equal(Object.hasOwn(withoutInfo, 'meta'), false);
});

test('SDK exposes table note operations', () => {
  let doc = sdk.insertTable(sdk.parse('---\nlitzio: 1\n---\n\nBody.\n'), 1, [['A', 'B'], ['1', '2']]);
  doc = sdk.insertTableNote(doc, [1], 0, [{kind:'text', text:'First'}]);
  doc = sdk.insertTableNote(doc, [1], 1, [{kind:'text', text:'Second'}]);
  doc = sdk.updateTableNote(doc, [1], 0, [{kind:'text', text:'Revised'}]);
  doc = sdk.moveTableNote(doc, [1], 1, 0);
  doc = sdk.removeTableNote(doc, [1], 1);
  const table = sdk.getEditableDocument(doc).blocks.find(block => block.block === 'table');
  assert.equal(table?.block, 'table');
  assert.deepEqual(table?.block === 'table' && table.notes?.map(note => sdk.inlineContentText(note)), ['Second']);
  assert.throws(() => sdk.removeTableNote(doc, [1], 1));
});

test('SDK can remove and restore a saved endnote with its original label and bytes', () => {
  const directory = mkdtempSync(join(tmpdir(), 'litzio-sdk-endnote-'));
  const file = join(directory, 'document.md');
  const source = '---\nnumbering:\n  endnotes: label\n---\n\nText[^018].\n\n[^018]: **Imported** note.\n';
  try {
    writeFileSync(file, source);
    const originalBytes = readFileSync(file);
    const original = readDocument(file);
    const note = sdk.getEditableDocument(original.document).blocks.find(block => block.block === 'footnote');
    assert.ok(note?.editable);
    const removed = sdk.removeFootnote(original.document, note.path);
    const receipt = writeDocument(file, removed, original.revision);
    assert.equal(readFileSync(file, 'utf8'), '---\nnumbering:\n  endnotes: label\n---\n\nText.\n');
    const restored = sdk.insertFootnote(receipt.document, [1], 4, note.content, note.label);
    writeDocument(file, restored, receipt.revision);
    assert.deepEqual(readFileSync(file), originalBytes);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('documentViewChange gives the changed blocks with the changed document read model', () => {
  const before = sdk.parse('---\nlitzio: 1\n---\n\n# Title\n\nFirst half\n\nsecond half.\n\nKept paragraph.\n\nLast paragraph.\n');
  const merged = sdk.mergeParagraphWithPrevious(before, [3]);
  const change = sdk.documentViewChange(before, merged);
  // Kept and Last move up one place; their content is unchanged, so they are not part of the change.
  assert.deepEqual([change.from, change.removed], [1, 2]);
  assert.deepEqual(change.blocks.map(block => block.block === 'paragraph' && block.text), ['First halfsecond half.']);
  assert.deepEqual(change.blocks[0]?.path, [2]);
  assert.deepEqual(change.document, {title: null, status: null, headingNumbering: null, endnoteNumbering: null, referenceTemplates: null});
  const titled = sdk.documentViewChange(before, sdk.updateDocumentTitle(before, 'Report'));
  assert.deepEqual([titled.from, titled.removed, titled.blocks.length, titled.document.title], [5, 0, 0, 'Report']);
  const numbered = sdk.updateEndnoteNumbering(before, 'label');
  const modeChange = sdk.documentViewChange(before, numbered);
  assert.equal(modeChange.document.endnoteNumbering, 'label');
  assert.deepEqual(modeChange.blocks, []);
  assert.equal(sdk.documentViewChange(numbered, before).document.endnoteNumbering, null);
  assert.deepEqual(sdk.documentViewChange(before, before).blocks, []);
});

test('SDK advertises the feedback parts and uses public error messages in screen guidance', () => {
  assert.ok('Checkbox' in sdk.SCREEN_UI);
  assert.ok('Textarea' in sdk.SCREEN_UI);
  assert.match(sdk.SCREEN_UI.Status, /tinted/);
  assert.match(sdk.SCREEN_UI.ItemList, /currentId/);
  // The view takes any path its Host allows; the opened folders are not its scope (#2662).
  assert.match(sdk.SCREEN_UI.DocumentView, /^path:string absolute path the screen's fixed Host allows/);
  assert.ok('FieldError' in sdk.SCREEN_UI);
  assert.ok('InPlaceStatus' in sdk.SCREEN_UI);
  assert.ok('Notifications' in sdk.SCREEN_UI);
  assert.equal('Notice' in sdk.SCREEN_UI, false);
  assert.match(sdk.SCREEN_UI_GUIDANCE, /aria-describedby/);
  assert.match(sdk.SCREEN_UI_GUIDANCE, /message:error\.message/);
  const error = new sdk.PluginPublicError('invalid_group', 'Choose a measurement group.');
  assert.equal(error.code, 'invalid_group');
  assert.equal(error.message, 'Choose a measurement group.');
});

test("screenless timeseries readers require a titled read operation, matching inputs and an id status pair", () => {
  const field = { type: "string" };
  const job = { type: "object", properties: { id: field }, required: ["id"] };
  const read = { id: "read", title: "Read", inputSchema: { ...job, properties: { id: field, path: field } },
    outputSchema: job, status: { operation: "poll", input: { id: "id" } } };
  const poll = { id: "poll", inputSchema: job, outputSchema: { type: "object", required: ["id", "state", "message"],
    properties: { id: field, state: { enum: ["running", "succeeded"] }, message: field } } };
  const reader = { operation: "read", extensions: [".data.bin"] };
  const parse = (timeseriesReaders: unknown[], overrides = {}) => validateManifest({
    ...card, screen: undefined, operations: [{ ...read, ...overrides }, poll], timeseriesReaders,
  });
  assert.deepEqual(parse([reader]).contributes.timeseriesReaders, [reader]);
  assert.throws(() => parse([reader, reader]));
  for (const change of [{ operation: "missing" }, { extensions: ["bin"] }, { extensions: [".a", ".a"] },
    { definitionExtension: ".def" }]) assert.throws(() => parse([{ ...reader, ...change }]));
  for (const change of [{ title: undefined }, { effect: "write" }, { status: undefined }, { scope: "folder" },
    { inputSchema: job }, { outputSchema: {} }]) assert.throws(() => parse([reader], change));
});

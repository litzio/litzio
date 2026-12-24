import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkDaemonBlockingBoundary } from "./daemon-blocking-boundary.ts";
import { checkEditorCryptoBoundary } from "./editor-crypto-boundary.ts";
import test from "node:test";
import { checkEditorEngineBoundary } from "./editor-engine-boundary.ts";
import { checkEditorUseEffectBoundary, checkEditorUseEffectFiles } from "./editor-use-effect-boundary.ts";
import { checkSourceImportBoundary } from "./source-import-boundary.ts";

test("only direct browser crypto.randomUUID calls are rejected in Editor UI", () => {
  const file = "apps/editor/src/example.tsx";
  for (const call of ["crypto.randomUUID()", "window.crypto.randomUUID()", 'globalThis.crypto["randomUUID"]()', "self.crypto?.randomUUID?.()"]) {
    assert.throws(() => checkEditorCryptoBoundary(file, `const id =\n  ${call};`), /example\.tsx:2: crypto\.randomUUID.*getRandomValues/);
  }
  checkEditorCryptoBoundary(file, `
    // crypto.randomUUID()
    const label = <span>{"crypto.randomUUID()"}</span>;
    typeof crypto.randomUUID;
    crypto.getRandomValues(bytes);
    other.randomUUID();
  `);
  checkEditorCryptoBoundary("apps/editor/server/example.ts", "crypto.randomUUID()");
});

test("daemon blocking diagnostics identify the call and suggest asynchronous alternatives", () => {
  const file = "apps/editor/server/example.ts";
  for (const source of [
    'import { readFileSync as load } from "node:fs";\nload(path);',
    'import fs from "fs";\nfs.readFileSync(path);',
    'import * as files from "node:fs";\nfiles.readSync(fd, bytes);',
    'const { readFileSync: load } = require("fs");\nload(file);',
    'const files = await import("node:fs");\nfiles.readSync(fd, bytes);',
  ]) assert.throws(() => checkDaemonBlockingBoundary(file, source),
    /apps\/editor\/server\/example\.ts:2: read(File)?Sync blocks the shared daemon event loop.*fs\/promises/);
  for (const name of ["execFileSync", "execSync", "spawnSync"]) {
    assert.throws(() => checkDaemonBlockingBoundary(file,
      `import { ${name} as run } from "child_process"; run(command);`), /blocks.*asynchronous child_process/);
  }
});

test("each daemon exception covers one call even after unrelated lines move", () => {
  const file = "apps/editor/server/plugins/artifact-digest.mjs";
  const source = "\n" + readFileSync(new URL("../" + file, import.meta.url), "utf8");
  checkDaemonBlockingBoundary(file, source);
  assert.throws(() => checkDaemonBlockingBoundary(file, source + "\nreadFileSync(file);"), /readFileSync blocks/);
  assert.throws(() => checkDaemonBlockingBoundary(file, ""), /stale daemon exceptions/);
});

test("daemon checks ignore directory entries, metadata, writes, generated code and other layers", () => {
  checkDaemonBlockingBoundary("apps/editor/server/example.ts", `
    import fs from "node:fs";
    const directory = fs.opendirSync(path);
    directory.readSync();
    if (fs.statSync(path)) fs.writeFileSync(file, "fs.readFileSync(file); spawnSync(command)");
  `);
  checkDaemonBlockingBoundary("apps/editor/src/example.ts", 'import fs from "fs"; fs.readFileSync(file);');
});

test("new Editor useEffect calls are rejected in every React import form with alternatives", () => {
  const file = "apps/editor/src/shell/example.tsx";
  for (const source of [
    'import { useEffect } from "react";\nuseEffect(() => {});',
    'import { useEffect as fx } from "react";\nfx(() => {});',
    'import React from "react";\nReact.useEffect(() => {});',
    'import * as React from "react";\nReact["useEffect"](() => {});',
    'const React = require("react");\nReact.useEffect(() => {});',
    'const { useEffect: fx } = require(`react`);\nfx(() => {});',
    'const { useEffect } = await import("react");\nuseEffect(() => {});',
    'const { default: React } = await import("react");\nReact.useEffect(() => {});',
    'import { useEffect } from "react"; function View() {\nrun(() => {}); return <p />; } const run = useEffect;',
  ]) assert.throws(() => checkEditorUseEffectBoundary(file, source),
    /apps\/editor\/src\/shell\/example\.tsx:2: 1 useEffect calls, 0 allowed.*while rendering.*event handler.*useSyncExternalStore.*external system.*comment giving the reason/, source);
});

test("useEffect checks ignore comments, strings, other hooks, unrelated functions and other layers", () => {
  checkEditorUseEffectBoundary("apps/editor/src/example.tsx", `
    import { useEffect as fx, useEffectEvent, useLayoutEffect } from "react";
    import { useEffect } from "./scheduler.ts";
    // fx(() => {});
    const example = "fx(() => {})";
    useEffect(() => {});
    scheduler.useEffect(() => {});
    useLayoutEffect(() => {});
    const report = useEffectEvent(() => <p>fx(() => {'{}'})</p>);
  `);
  checkEditorUseEffectBoundary("apps/editor/src/example.ts", 'import type React from "react"; import { type useEffect } from "react"; function run(React: Scheduler, useEffect: Run) { React.useEffect(a); useEffect(b); }');
  checkEditorUseEffectBoundary("packages/core/src/example.ts", 'import { useEffect } from "react"; useEffect(() => {});');
});

test("each file's useEffect allowance must equal its calls", () => {
  const file = "apps/editor/src/example.ts";
  const source = 'import { useEffect } from "react";\nuseEffect(a);\nuseEffect(b);';
  checkEditorUseEffectBoundary(file, source, 2);
  assert.throws(() => checkEditorUseEffectBoundary(file, source, 1), /example\.ts:2,3: 2 useEffect calls, 1 allowed/);
  assert.throws(() => checkEditorUseEffectBoundary(file, source, 3), /stale useEffect allowance: 2 calls, 3 allowed/);

  const existing = "apps/editor/src/views/PluginScreenCode.tsx";
  const current = readFileSync(new URL("../" + existing, import.meta.url), "utf8");
  checkEditorUseEffectBoundary(existing, current);
  assert.throws(() => checkEditorUseEffectBoundary(existing, current + "\nReact.useEffect(() => {});"), /useEffect calls/);
  assert.throws(() => checkEditorUseEffectBoundary(existing, ""), /stale useEffect allowance.*removing the entry/);
  assert.throws(() => checkEditorUseEffectFiles(new Set()), /missing files.*views\/PluginScreenCode\.tsx/);
});

test("non-Editor production layers reject editor-engine imports and models", () => {
  for (const base of ["packages/core/src", "packages/cli/src", "packages/file-commit/src", "apps/desktop/src"]) {
    for (const source of [
      'import type { Node } from "@tiptap/pm/model";',
      'export type { EditorState } from "prosemirror-state";',
      'const engine = import( "@tiptap/core");',
      'import "prosemirror-view";',
      'const engine = require("prosemirror-model");',
    ]) assert.throws(() => checkEditorEngineBoundary(`${base}/example.ts`, source), /Editor engine dependency/);
  }
});
test("Editor owns engine dependencies; neutral imports remain allowed", () => {
  assert.doesNotThrow(() => checkEditorEngineBoundary("apps/editor/src/schema.ts", 'import { Node } from "@tiptap/core";'));
  assert.doesNotThrow(() => checkEditorEngineBoundary("packages/cli/src/cli.ts", 'import { parse } from "@litzio/core";'));
});

for (const [scenario, file, source, message] of [
  ["Core import of CLI source", "packages/core/src/example.ts", 'import { run } from "../../cli/src/run.ts";', /package boundary/],
  ["CLI side-effect import of Editor UI", "packages/cli/src/example.ts", 'import "../../../apps/editor/src/setup.ts";', /CLI and Desktop may reuse Host handlers/],
  ["Editor re-export of Core MyST source", "apps/editor/src/example.ts", 'export * from "../../../packages/core/src/myst/parse.ts";', /package boundary/],
  ["Host import of Editor UI", "apps/editor/server/example.ts", 'import { render } from "../src/render.ts";', /Host and shared code/],
  ["Shared dynamic import of Editor UI", "apps/editor/shared/example.ts", 'const view = import("../src/render.ts");', /Host and shared code/],
  ["SDK side-effect React import", "packages/plugin-sdk/src/example.ts", 'import "react";', /Plugin SDK UI dependency/],
  ["SDK dynamic React import", "packages/plugin-sdk/src/example.ts", 'const ui = import("react");', /Plugin SDK UI dependency/],
  ["Spaced dynamic import across packages", "packages/core/src/example.ts", 'const cli = import ("../../cli/src/run.ts");', /package boundary/],
] as const) {
  test(scenario, () => {
    assert.throws(() => checkSourceImportBoundary(file, source), message);
  });
}

test("approved Host reuse and imports within a package remain allowed", () => {
  checkSourceImportBoundary("packages/cli/src/example.ts", 'import { start } from "../../../apps/editor/server/http.ts";');
  checkSourceImportBoundary("packages/cli/src/example.ts", 'export * from "../../../apps/editor/shared/host.ts";');
  checkSourceImportBoundary("packages/core/src/example.ts", 'import { parse } from "./myst/parse.ts";');
  checkSourceImportBoundary("packages/core/src/example.ts", 'const parser = import ("./myst/parse.ts");');
});

test("Editor UI rejects every import form of Host code and keeps using shared contracts", () => {
  const file = "apps/editor/src/shell/example.tsx";
  for (const source of [
    'import { start } from "../../server/http.ts";',
    'import type { Receipt } from "../../server/document-create.ts";',
    'export { start } from "../../server/http.ts";',
    'const host = import("../../server/http.ts");',
    'const host = require("../../server/http.ts");',
    'const host = import(`../../server/http.ts`);',
    'const host = require(`../../server/http.ts`);',
    'import type { Receipt } from "@/../server/document-create.ts";',
  ]) assert.throws(() => checkSourceImportBoundary(file, source), /Editor UI must not import Host code.*apps\/editor\/shared/, source);
  checkSourceImportBoundary(file, 'import type { CompareResult } from "../../shared/document-protocol.ts";');
  checkSourceImportBoundary(file, 'import { Button } from "@/components/ui/button.tsx";');
  checkSourceImportBoundary(file, 'const host = import(`../../server/${name}.ts`);');
});

test("existing source boundary violations remain rejected", () => {
  assert.throws(() => checkSourceImportBoundary("packages/core/src/example.ts", 'import { render } from "../../../apps/editor/src/render.ts";'));
  assert.throws(() => checkSourceImportBoundary("packages/plugin-sdk/src/example.ts", 'export * from "react/jsx-runtime";'), /Plugin SDK UI dependency/);
});

test("Desktop can reuse Host code and all packages can import the root brand", () => {
  checkSourceImportBoundary("apps/desktop/src/example.ts", 'import { start } from "../../editor/server/http.ts";');
  checkSourceImportBoundary("apps/desktop/src/example.ts", 'export * from "../../editor/shared/host.ts";');
  checkSourceImportBoundary("packages/core/src/myst/example.ts", 'import { appName } from "../../../../brand.ts";');
  assert.throws(() => checkSourceImportBoundary("apps/desktop/src/example.ts", 'import "../../editor/src/setup.ts";'), /CLI and Desktop may reuse Host handlers/);
  assert.throws(() => checkSourceImportBoundary("packages/core/src/myst/example.ts", 'import "../../../../other.ts";'), /package boundary/);
});

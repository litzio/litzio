import { createRequire } from "node:module";

// Use the SDK's existing parser, including its TypeScript syntax plugin.
const { parse } = createRequire(new URL("../packages/plugin-sdk/package.json", import.meta.url))("@babel/parser");
const ui = "apps/editor/src/";

/** A quoted string or a template without substitutions. */
function text(node: any): string | undefined {
  if (node?.type === "StringLiteral") return node.value;
  if (node?.type === "TemplateLiteral" && !node.expressions.length) return node.quasis[0].value.cooked;
}

/** Lines that call React's useEffect. Same-named functions from elsewhere do not count. */
function useEffectLines(file: string, source: string): number[] {
  const { program } = parse(source, { sourceType: "module", plugins: file.endsWith("x") ? ["typescript", "jsx"] : ["typescript"] });
  const namespaces = new Set<string>();
  const functions = new Set<string>();
  const calls: any[] = [];

  function isReact(node: any): boolean {
    if (node?.type === "AwaitExpression") return isReact(node.argument);
    if (node?.type === "CallExpression" && (node.callee.name === "require" || node.callee.type === "Import")) return text(node.arguments[0]) === "react";
    return node?.type === "Identifier" && namespaces.has(node.name);
  }
  function isUseEffect(node: any): boolean {
    if (node?.type === "Identifier") return functions.has(node.name);
    return (node?.computed ? text(node.property) : node?.property?.name) === "useEffect" && isReact(node.object);
  }

  function visit(node: any): void {
    if (node.type === "ImportDeclaration" && node.importKind !== "type" && node.source.value === "react") {
      for (const spec of node.specifiers) {
        if (spec.importKind === "type") continue;
        const imported = spec.imported?.name ?? spec.imported?.value ?? "default";
        if (imported === "default") namespaces.add(spec.local.name);
        else if (imported === "useEffect") functions.add(spec.local.name);
      }
    }
    if (node.type === "VariableDeclarator") {
      if (node.id.type === "Identifier") {
        if (isReact(node.init)) namespaces.add(node.id.name);
        else if (isUseEffect(node.init)) functions.add(node.id.name);
      } else if (node.id.type === "ObjectPattern" && isReact(node.init)) {
        for (const { key, value } of node.id.properties) {
          const name = key?.name ?? text(key);
          if (name === "default" && value.name) namespaces.add(value.name);
          else if (name === "useEffect" && value.name) functions.add(value.name);
        }
      }
    }
    if (node.type === "CallExpression" || node.type === "OptionalCallExpression") calls.push(node);
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach(item => { if (item?.type) visit(item); });
      else if (child && typeof child === "object" && "type" in child) visit(child);
    }
  }
  visit(program);
  // Resolve after the walk, because a component may call an alias declared below it.
  return calls.filter(call => isUseEffect(call.callee)).map(call => call.loc.start.line);
}

export function checkEditorUseEffectBoundary(file: string, source: string, allowed = allowance[file.slice(ui.length)] ?? 0): void {
  if (!file.startsWith(ui)) return;
  const lines = useEffectLines(file, source);
  if (lines.length > allowed) {
    throw new Error(`${file}:${lines.join(",")}: ${lines.length} useEffect calls, ${allowed} allowed. Derive values while rendering, react in the event handler, or read an external store with useSyncExternalStore. `
      + "If synchronizing with an external system (DOM, editor engine) truly needs an effect, raise this file's count in scripts/editor-use-effect-boundary.ts with a comment giving the reason.");
  }
  if (lines.length < allowed) {
    throw new Error(`${file}: stale useEffect allowance: ${lines.length} calls, ${allowed} allowed. Lower the count in scripts/editor-use-effect-boundary.ts${lines.length ? "" : " by removing the entry"}.`);
  }
}

/** Entries of deleted or renamed files never reach the per-file check. */
export function checkEditorUseEffectFiles(checked: ReadonlySet<string>): void {
  const missing = Object.keys(allowance).filter(file => !checked.has(ui + file));
  if (missing.length) throw new Error(`Remove stale useEffect allowances of missing files from scripts/editor-use-effect-boundary.ts: ${missing.join(", ")}`);
}

// 파일별 useEffect 호출 수. 실제 수와 정확히 같아야 하며, 호출을 없애면 함께 낮춘다.
// 아래 수는 검사를 도입할 때 이미 있던 호출이다. 수를 올릴 때는 그 줄 위에 effect가 꼭 필요한 이유를 주석으로 남긴다.
const allowance: Record<string, number> = {
  "App.tsx": 9,
  // 둘째 effect는 터미널 로그인 뒤 창으로 돌아온 것을 window focus와 visibilitychange로 듣는다(#2763).
  "AssistantCliUpdate.tsx": 3,
  // 사용량 줄과 진단이 보이는 동안만 Host 조회를 맞추고 숨기거나 닫히면 요청과 타이머를 끝낸다(#2971, #3025).
  "AssistantAccountUsage.tsx": 1,
  "AssistantSettings.tsx": 2,
  "CommandMenu.tsx": 1,
  "DocumentEditor.tsx": 13,
  "DocumentFindBar.tsx": 3,
  // 선택한 판의 소개를 Host에서 읽고 탭이나 선택이 바뀌면 이전 응답의 구독을 끝낸다.
  "PluginAbout.tsx": 1,
  "PluginIcon.tsx": 1,
  "PluginSettings.tsx": 3,
  "PluginSources.tsx": 5,
  "ReadingPreview.tsx": 1,
  "SelectionToolbar.tsx": 3,
  "TextDocumentTab.tsx": 1,
  "citation.tsx": 1,
  "components/DataTable.tsx": 1,
  "cross-reference.tsx": 2,
  "host-tab-restore.ts": 2,
  "mermaid-preview.tsx": 2,
  "node-views/equation-view.tsx": 3,
  "node-views/figure-view.tsx": 8,
  "node-views/inline-math-view.tsx": 1,
  "node-views/label-target-view.tsx": 1,
  "node-views/shared.ts": 3,
  "node-views/table-view.tsx": 1,
  // PluginSources에서 옮긴 카탈로그 조회는 배포처나 탭이 바뀔 때 이전 Host 요청을 취소한다.
  "plugin-source-registry.ts": 2,
  "plugin-state.ts": 2,
  "shell/AssistantComposer.tsx": 1,
  "shell/AssistantConversationTab.tsx": 4,
  "shell/AssistantConversationView.tsx": 3,
  "shell/AssistantHistory.tsx": 1,
  "shell/AssistantPanel.tsx": 4,
  "shell/AssistantRoster.tsx": 1,
  "shell/DesktopDaemon.tsx": 3,
  "shell/DocumentPanel.tsx": 1,
  "shell/FileActionDialog.tsx": 1,
  // 수정 날짜 정렬 중 목록이 교체되면 이전 Host 조회를 취소하고 새 목록의 날짜를 동기화한다.
  "shell/FolderTree.tsx": 1,
  "shell/HtmlViewer.tsx": 1,
  "shell/MessageArea.tsx": 1,
  "shell/NewDialog.tsx": 1,
  "shell/PdfViewer.tsx": 6,
  "shell/AccountSettings.tsx": 1, // Read the Host account on entry and cancel Desktop login on exit.
  "shell/SettingsDialog.tsx": 3,
  "shell/SourceCompare.tsx": 1,
  // 설정의 저장 및 복구를 열 때 Host의 시계열 캐시 사용량을 한 번 읽는다. 외부 Host 조회라 렌더 중에 할 수 없고, 다시 읽기는 [비우기] 처리기에서 한다.
  "shell/TimeseriesCacheSettings.tsx": 1,
  "shell/VisualCompare.tsx": 2,
  // 목록 조회·시작 위치 다시 읽기·경로 조각 스크롤·경로 입력 포커스: FolderDialog와 저장 창이 함께 쓰는 폴더 목록.
  "shell/folder-browser.tsx": 4,
  "shell/folder-tree.ts": 4,
  // 창을 열린 폴더와 무관하게 Host의 열기 요청 수신자로 등록하는 주기 조회. 외부 Host와의 동기화라 렌더 중에 할 수 없다.
  "shell/open-requests.ts": 1,
  "shell/panel-width.ts": 1,
  // main 프로세스가 알리는 찾기 결과와 창의 Ctrl+F·F3 입력을 구독한다(#3032).
  "shell/WebFindBar.tsx": 2,
  // 페이지가 열고 닫은 탭을 main 프로세스에서 듣는다. 연 탭의 화면이 사라진 뒤에도 들어야 한다(#3032).
  "shell/WebViewer.tsx": 1,
  "shell/useAssistantConversation.ts": 6,
  "shell/useAssistantConversationList.ts": 5,
  "shell/useAssistantProviderOptions.ts": 1,
  "shell/useAssistantText.ts": 1,
  "shell/useEditorTabDrag.ts": 1,
  // 창이 닫힐 때 진행 중인 파일 열기 요청을 끊는 정리 하나와, 커밋된 탭 배치에 맞춰 사라지거나 활성 탭이 바뀐 그룹의 요청을 끊는 동기화 하나. 네트워크 요청의 취소라 렌더 중에 할 수 없다.
  "shell/usePendingOpens.ts": 2,
  // Windows 탐색기가 Desktop main에 맡긴 폴더 요청을, 화면이 준비된 뒤 꺼내고 새 요청 알림을 구독한다. 외부 프로세스와의 동기화라 렌더 중에 할 수 없다.
  "shell/useExplorerRequests.ts": 1,
  // 화면 확인 응답은 탭이 닫힌 렌더가 확정된 뒤 Host로 보내고, 선언이 사라진 파일 요청은 나중에 선언이 돌아와도 되살리지 않으므로 파생값이 아니라 상태에서 지우며, 창의 open-plugin-screen 이벤트를 구독한다. 세 일은 시작 조건이 서로 달라 effect도 셋이다.
  "shell/useScreenTabSync.ts": 3,
  "shell/useShellLayout.ts": 3,
  // window의 keydown 리스너 세 개(셸 단축키 capture, 본문 스크롤·편집 이력 bubble)를 등록 순서대로 한 번에 걸고 푼다. DOM 이벤트 구독이라 effect가 필요하다.
  "shell/useShellShortcuts.ts": 1,
  "shell/useSplitPanelGroup.ts": 1,
  "table-tool-geometry.ts": 1,
  "table-tools.tsx": 3,
  "timeseries/Presets.tsx": 1,
  "timeseries/ReadingDialog.tsx": 1,
  "timeseries/SignalPanel.tsx": 1,
  "timeseries/useSeries.ts": 4,
  "useDocumentSession.ts": 1,
  "useLocalWriteVerification.ts": 2,
  "views/PluginScreenCode.tsx": 1,
  "views/PluginUpdateNotice.tsx": 1,
  "views/ViewWorkspace.tsx": 4,
  "views/screen-confirmation.tsx": 1,
  "views/screen-document-view-apply.ts": 2,
  "views/screen-document-view.tsx": 7,
  "views/screen-path-picker.tsx": 1,
  "views/view-screens.ts": 1,
  "workflows/WorkflowEditor.tsx": 2,
  "workflows/WorkflowRuns.tsx": 4,
  "workflows/WorkflowScreen.tsx": 3,
  "workflows/useWorkflowRuns.ts": 2,
};

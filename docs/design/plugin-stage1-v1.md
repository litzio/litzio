# 플러그인 실행·제작 계약

- Status: Implemented
- Authority: [ADR-0022](../adr/0022-plugin-screen-code.md), [ADR-0028 §4](../adr/0028-timeseries-open-paths.md#4-모든-플러그인에서-화면은-선택-사항이다), [AGENTS.md](../../AGENTS.md).
- Last verified: 2026-12-31 — Windows에서 소개 파일 선택과 진단, 설치본·폴더·웹 배포처 조회, 이전 형식 호환을 확인했다.

## 현재 범위

플러그인은 대상 Host의 Node 하위 프로세스에서 실행된다. 화면을 제공할 때는 자기 React 화면 코드를 포함한다. 설치·신뢰·활성·설정·비밀값·비서 스킬·공용 작업·receipt·reload·앱에 실은 npm과 번들러를 유지한다. Core의 문서 의미와 공식 write path는 플러그인이 재구현하지 않는다.

### 기능별 최소 SDK 버전

아래 버전은 플러그인이 해당 API나 문서 형식을 사용할 때의 최소 버전이다. Host 또는 화면에서 제공하는 기능은 해당 SDK 버전 이상을 포함한 Litzio에서 사용한다.

| 기능 | 최소 SDK | 사용 범위 |
| --- | --- | --- |
| Node 문서 읽기·쓰기 | 0.6.0 | `@litzio/plugin-sdk/node`의 `readDocument`·`writeDocument`. [Node 처리 코드](#node-처리-코드의-공식-cli)를 따른다. |
| 화면 메뉴와 도구 줄 선택 | 0.8.0 | `ui.ContextMenu`와 `ui.Select`의 `hideLabel`. [화면 부품](plugin-screens-v1.md#화면-부품)을 따른다. |
| 문서 보기의 블록 배치와 축소 | 0.9.0 | `onVisibleBlockLayoutChange`, `ScreenDocumentViewLayout`, `scale`. [문서 보기](plugin-screens-v1.md#문서-보기)를 따른다. |
| 문서 검토 상태 | 0.10.0 | `updateDocumentStatus`, `DocumentStatus`, `DOCUMENT_STATUSES`, 선택 `DocumentAuthoringInput.status`. [문서 검토 상태](document-support-v1.md#문서-검토-상태)를 따른다. |
| 문서 제목과 안내문 | 0.13.0 | `updateDocumentTitle`, `insertAdmonition`, `updateAdmonitionVariant`, `updateAdmonitionInlineContent`, `ADMONITION_VARIANTS`, `AdmonitionVariant`. |
| Node 문서 쓰기 결과의 문서 | 0.15.0 | `writeDocument` 결과의 `document`. [Node 처리 코드](#node-처리-코드의-공식-cli)를 따른다. |
| 표 주석 | 0.16.0 | `insertTableNote`, `updateTableNote`, `removeTableNote`, `moveTableNote`. [표 주석 계약](table-caption-v1.md#cell-breaks-and-table-notes-1973)을 따른다. |
| 파일 동작 | 0.19.0 | 신분증의 `fileActions`와 화면 prop `fileOpen`. [파일 동작](#파일-동작-2018)을 따른다. |
| 복잡한 표 | 0.21.0 | [복잡한 표](table-caption-v1.md#complex-tables-2015)의 `grid: "complex"` 읽기·공식 작성·`insertTable` 입력, `updateTableCellBlocks`, `tableCellAtPath`, 타입 `TableCellBlock`, `ComplexTableInput`, `ComplexTableCellInput`, `EditableComplexTableCell`. |
| 플러그인 저장소 | 0.22.0 | 처리 코드와 화면이 공유하는 `storage`, 타입 `PluginStorage`·`JsonValue`. [플러그인 저장소](#플러그인-저장소)를 따른다. |
| 화면 알림 | 0.23.0 | `ui.Notifications`와 타입 `ScreenNotification`. [화면 알림](plugin-screens-v1.md#화면-알림-2056)을 따른다. |
| 목록 간격 | 0.24.0 | 문서 작성 입력과 `machineNodes` 출력의 선택 필드 `loose`. 새 목록과 체크리스트는 생략한다. [목록 간격 계약](document-support-v1.md#loose-and-tight-lists-2064)을 따른다. |
| 코드 펜스 정보 | 0.25.0 | 문서 작성 입력의 코드 블록과 `machineNodes` 출력의 선택 필드 `meta`. 읽은 블록을 다시 쓸 때 언어와 본문에 이 값을 함께 전달한다. [코드 펜스 정보 계약](document-support-v1.md#code-fence-info-2071)을 따른다. |
| 독립 HTML 주석 | 0.26.0 | `machineNodes` 출력의 `{type: "htmlComment", source}`와 작성 입력의 `{kind: "htmlComment", source}`. [HTML 주석 블록 계약](document-support-v1.md#standalone-html-comments-2078)을 따른다. |
| 미주 표시 번호 | 0.27.0 | 선택 작성 필드 `endnoteNumbering`, Core 수정 연산 `updateEndnoteNumbering`·`insertFootnote`, `machineNodes`의 정의에 `displayNumber`. [미주 표시 번호](footnotes-v1.md#display-numbering-2090)를 따른다. |
| 미주 이름표 지정·삭제 | 0.29.0 | Core 수정 연산 `insertFootnote(document, path, offset, content, label?)`의 선택 이름표와 `removeFootnote(document, definitionPath)`. [미주 계약](footnotes-v1.md)을 따른다. |
| 문서 보기 내용 편집 | 0.14.0 | `ui.DocumentView`의 `editContent`·`onEditStateChange`·`onSave`와 타입 `ScreenDocumentEditState`. [내용 편집](plugin-screens-v1.md#내용-편집)을 따른다. |
| 플러그인 파일의 위치와 이름 | 0.30.0 | 화면 `pickPath({kind:"newFile", ...})`. [새 파일 위치와 이름](plugin-screens-v1.md#새-파일-위치와-이름-2098)을 따른다. |
| 플러그인 데이터 폴더 | 0.31.0 | Node 처리 코드의 `PluginContext.dataDirectory: string`. [플러그인 데이터 폴더](#플러그인-데이터-폴더-2118)를 따른다. |
| 처리 코드 알림 | 0.33.0 | `PluginContext.notify`·`clearNotification`, 화면의 `notificationOpen`, `ui.Notifications`의 `info`. [처리 코드 알림](#처리-코드-알림-2205)을 따른다. |
| 복합 확장자 파일 동작 | 0.32.0 | `fileActions[].extensions`의 복합 확장자(예: `.excalidraw.svg`), 구체적 확장자 우선과 이미지 미리보기 대비 기본 열기. [파일 동작](#파일-동작-2018)을 따른다. |
| 여러 화면과 화면 사이 신호 | 0.34.0 | 선택 `screens`, 화면 prop `openScreen`·`channel`, SDK 타입 `ScreenOpenScreen`·`ScreenChannel`. [화면 계약](plugin-screens-v1.md#화면을-나란히-열기-2208)을 따른다. |
| 화면 입력 오류·제자리 상태 | 0.35.0 | `ui.FieldError`·`ui.InPlaceStatus`. [피드백의 세 자리](plugin-screens-v1.md#피드백의-세-자리-2206)를 따른다. |
| 화면이 다루는 파일 | 0.36.0 | 화면 prop `setCurrentFile`, SDK 타입 `ScreenSetCurrentFile`. [화면이 다루는 파일](plugin-screens-v1.md#화면이-다루는-파일-2236)을 따른다. |
| 대화상자와 팝오버 | 0.37.0 | `ui.Dialog`·`ui.Popover`. [대화상자와 팝오버](plugin-screens-v1.md#대화상자와-팝오버)를 따른다. |
| 화면 언어 | 0.38.0 | 화면 prop `language`, SDK 타입 `ScreenLanguage`. [화면 언어](plugin-screens-v1.md#화면-언어-2299)를 따른다. |
| 촘촘한 팝오버와 입력 | 0.39.0 | `ui.Popover`의 `compact`·`align`·닫힘 사유(`ScreenPopoverCloseReason`), `ui.Input`·`ui.Select`의 `compact`. [대화상자와 팝오버](plugin-screens-v1.md#대화상자와-팝오버)를 따른다. |
| 화면의 미저장 변경 | 0.40.0 | 화면 prop `setUnsaved`, SDK 타입 `ScreenSetUnsaved`. [화면의 미저장 변경](plugin-screens-v1.md#화면의-미저장-변경-2316)을 따른다. |
| 화면 파일 변경 관찰 | 0.41.0 | 선택 화면 prop `currentFileRevision`, SDK 타입 `ScreenFileRevision`. [화면 파일 변경 관찰](plugin-screens-v1.md#화면-파일-변경-관찰-2326)을 따른다. |
| 처리 코드의 화면 신호 | 0.42.0 | 선택 `PluginContext.postScreenSignal(message)`. [화면 사이 신호](plugin-screens-v1.md#화면-사이-신호-2208)를 따른다. |
| 업무 흐름 단계 선언 | 0.43.0 | 공개 작업의 선택 `title`·`description`·`workflow`·`status`·`cancel`. [업무 흐름 단계](#업무-흐름-단계-2379)를 따른다. 이전 SDK의 Host는 알 수 없는 칸으로 신분증을 거부하므로 `--min-sdk 0.43.0` 이상으로 게시한다. |
| 화면에서 지정 파일의 탭 열기 | 0.44.0 | `openScreen(id, {file})`. [화면을 파일별로 열기](plugin-screens-v1.md#화면을-파일별로-열기-2380)를 따른다. |
| 파일 동작으로 추가 화면 열기 | 0.45.0 | `fileActions[].screenId`에 같은 신분증의 `screens[].id`를 지정한다. [파일 동작](#파일-동작-2018)을 따른다. |
| 미저장 화면 탭 닫기에서 저장 | 0.46.0 | `setUnsaved(true, { save })`. SDK 0.40~0.45 Host는 둘째 인자를 무시한다. [화면의 미저장 변경](plugin-screens-v1.md#화면의-미저장-변경-2316)을 따른다. |
| 화면 탭이 없을 때만 열기 | 0.47.0 | `openScreen(id, {ifAbsent: true})`. 이전 Host는 옵션을 무시하고 일반 열기를 적용한다. [화면 열기 계약](plugin-screens-v1.md#화면을-파일별로-열기-2380)을 따른다. |
| 초점을 유지하며 화면 탭 열기 | 0.48.0 | `openScreen(id, {preserveFocus: true})`. 새 탭은 다른 그룹에만 연다. 이전 Host는 이 옵션을 무시한다. [화면 열기 계약](plugin-screens-v1.md#화면을-파일별로-열기-2380)을 따른다. |
| 화면 우클릭 메뉴 항목 묶음 | 0.48.0 | `ui.ContextMenu`의 `actions[].group`으로 지정한 서로 다른 묶음 사이에 공통 구분선을 표시한다. [화면 부품](plugin-screens-v1.md#화면-부품)을 따른다. |
| 화면 없는 플러그인 | 0.50.0 | `screen`을 생략하면 `--min-sdk 0.50.0` 이상으로 게시한다. |
| 시계열 프리셋의 신호 색 | 0.53.0 | 배치에 `colors`를 담으면 `--min-sdk 0.53.0` 이상으로 게시한다. |
| 시계열 프리셋의 CSV 설정 | 0.51.0 | 배치에 `csv`를 담으면 `--min-sdk 0.51.0` 이상으로 게시한다. |
| 시계열 해석기 | 0.54.0 | `timeseriesReaders`와 `context.appendTimeseries`를 쓰면 `--min-sdk 0.54.0` 이상으로 게시한다. |
| Jira 계정 연결 | 0.67.0 | `connections` 또는 `openAccountConnections`를 쓰면 `--min-sdk 0.67.0` 이상으로 게시한다. |
| 시계열 상위 묶음 | 0.66.0 | `TimeseriesGroup.parent`를 보내면 `--min-sdk 0.66.0` 이상으로 게시한다. 이전 Host는 모르는 항목이 든 묶음 설명을 거절해 파일을 열 수 없다. |
| 시계열 묶음 이름 | 0.55.0 | `TimeseriesGroup.name`을 보내면 `--min-sdk 0.55.0` 이상으로 게시한다. |
| 화면 우클릭 메뉴의 하위 메뉴와 체크 항목 | 0.56.0 | `ui.ContextMenu`의 `children`·`checked`가 필요하면 `--min-sdk 0.56.0` 이상으로 게시한다. [화면 부품](plugin-screens-v1.md#화면-부품)을 따른다. |
| 시계열 프리셋의 신호 표시 이름 | 0.57.0 | 배치에 `displayNames`를 담으면 `--min-sdk 0.57.0` 이상으로 게시한다. |
| 시계열 프리셋 | 0.49.0 | [시계열 프리셋](#시계열-프리셋-2455)을 제공하면 `--min-sdk 0.49.0` 이상으로 게시한다. |
| 문서 보기의 저장 결과 블록 | 0.17.0 | `onSave`의 `blocks`와 타입 `ScreenDocumentSavedBlock`. [내용 편집](plugin-screens-v1.md#내용-편집)을 따른다. |
| 문서 보기의 고친 결과 적용 | 0.18.0 | `documentViewChange`와 타입 `ScreenDocumentViewChange`, `ui.DocumentView`의 `apply`·`onApplyStateChange`와 타입 `ScreenDocumentViewApply`·`ScreenDocumentApplyState`. [고친 결과 먼저 보이기](plugin-screens-v1.md#고친-결과-먼저-보이기)를 따른다. |
| 비서 스킬에서 플러그인 설치 폴더 참조 | 0.65.0 | SKILL.md 본문에 `{{pluginDirectory}}`를 쓰면 `--min-sdk 0.65.0` 이상으로 게시한다. 이전 Host는 표시를 그대로 둔다. |
| 시계열 신호의 값 이름 | 0.64.0 | `valueNames`를 보내면 이전 SDK의 Host는 이 필드가 든 묶음 설명을 거절해 파일을 열지 못하므로 `--min-sdk 0.64.0` 이상으로 게시한다. |
| Lucide 전체 아이콘 이름 | 0.63.0 | 플러그인·화면·파일 동작의 `icon`에 `SCREEN_ICONS`의 다섯 이름 밖의 이름을 쓰면 `--min-sdk 0.63.0` 이상으로 게시한다. 이전 SDK의 Host는 그 신분증을 거부한다. [신분증 아이콘](#신분증-아이콘-2737)을 따른다. |
| 플러그인 새 파일의 Host 위치 선택 | 0.62.0 | `newFile`의 `scope:"host"`, 즐겨찾기 밖의 위치 지정 또는 즐겨찾기 변경 중 선택 유지가 필요하면 `--min-sdk 0.62.0` 이상으로 게시한다. |
| 열린 폴더 밖의 화면 파일과 문서 보기 | 0.62.0 | `setCurrentFile`, `openScreen`의 `file`, `ui.DocumentView`에 열린 폴더 밖의 경로를 쓰면 `--min-sdk 0.62.0` 이상으로 게시한다. |
| 열린 폴더 밖의 문서 열기와 저장 위치 | 0.61.0 | `openDocument`나 `saveDocument`의 `folder`에 열린 폴더 밖의 경로를 쓰면 `--min-sdk 0.61.0` 이상으로 게시한다. [화면 계약](plugin-screens-v1.md#파일폴더-선택과-문서-열기)을 따른다. |
| 즐겨찾기에서 Host 전체 허용 범위 탐색 | 0.61.0 | 기존 파일·폴더의 기본값과 `opened`로 즐겨찾기 밖을 선택하거나 즐겨찾기 변경 중에도 선택을 유지해야 하면 `--min-sdk 0.61.0` 이상으로 게시한다. |
| 작업 막대 배지 | 0.60.0 | 선택 `PluginContext.setBadge`와 `PluginBadge`. 필수로 쓰면 `--min-sdk 0.60.0` 이상으로 게시한다. |
| 화면 경로 선택 시작 위치 | 0.59.0 | `pickPath`의 `scope?: "opened" \| "host"`. 기본은 `opened`이며 기존 파일·폴더에서 `host`는 Host 시작 위치를 지정한다. [화면 계약](plugin-screens-v1.md#파일폴더-선택과-문서-열기)을 따른다. |
| 화면 상태색·현재 항목·입력 | 0.58.0 | `ui.Status`의 tinted, `ui.ItemList.currentId`, `ui.Checkbox`와 `ui.Textarea`. [공용 정보 부품](plugin-screens-v1.md#공용-정보-부품)을 따른다. |
| 화면 항목 목록 | 0.11.0 | `ui.ItemList`와 타입. [공용 정보 부품](plugin-screens-v1.md#공용-정보-부품)을 따른다. |
| 화면 머리 구역의 뒤로 가기 | 0.12.0 | `ui.ScreenLayout`의 `back`과 타입 `ScreenLayoutBack`. [머리 구역](plugin-screens-v1.md#머리-구역과-작업-흐름)을 따른다. |
| 화면 머리 구역의 대상 정보 | 0.20.0 | `ui.ScreenLayout`의 `details`. [머리 구역](plugin-screens-v1.md#머리-구역과-작업-흐름)을 따른다. |

[파일 동작](#파일-동작-2018), [플러그인 저장소](#플러그인-저장소), [화면 알림](plugin-screens-v1.md#화면-알림-2056), [Node 문서 저장 결과](#node-처리-코드의-공식-cli)의 최소 버전은 각 계약을 따른다.

## 신분증

신분증 `litzio-plugin.json`과 `entry`가 가리키는 처리 코드는 필수다. 대표 화면 `screen`은 선택 사항이다. 화면이 없으면 `operations`, `skills`, `timeseriesPresets` 중 적어도 하나에 항목이 있어야 한다. 추가 화면 `screens`와 화면을 여는 `fileActions`의 각 항목에는 대표 화면이 필요하다.

화면 없는 플러그인은 SDK의 `contributes.screens`가 빈 배열이다. 설치·검증·활성화·다시 읽기·게시에서 화면 컴파일을 건너뛰고 `plugins bundle`은 빈 파일 목록을 반환한다. 처리 코드와 설정·신뢰·공개 작업·상태 확인의 검사는 그대로 적용한다. 화면 전용 handler를 둘 수 없으므로 모든 작업을 선언한다.

다음은 대표 화면이 있는 신분증 예다.

```json
{"id":"local.example","name":"Example","version":"0.1.0","icon":"ChartColumn","entry":"host.mjs","screen":"screen.jsx"}
```

`version`은 공백만으로 이루어지지 않은 한 줄 문자열이며 SDK가 검증한다. 버전 형식과 순서는 작성자가 정한다. 기존 artifact는 필드를 생략할 수 있으며 설정 목록에 ‘버전 없음’, `plugins list`에 `version: null`로 표시한다. scaffold의 기본값은 `0.1.0`이다.

선택 `repository`는 공개 GitHub 주소다. 저장소 주소(`https://github.com/<owner>/<repo>`)나 하위 폴더 주소(`https://github.com/<owner>/<repo>/tree/<ref>/<폴더>`)만 받으며 SDK가 형식을 검증한다. 업데이트 출처는 추가할 때 선택한 폴더·GitHub 주소·배포처로 정한다. 이 칸은 출처를 바꾸지 않는다.

선택 선언에는 `description`, `operations`, `settingsSchema`, `secrets`, `connections`, `skills`, `healthCheck`와 [추가 화면 `screens`](plugin-screens-v1.md#화면을-나란히-열기-2208)가 있다. 공개 작업은 id·version·title·description·effect(read/write)·scope·assistant·workflow·inputSchema·outputSchema·status·cancel을 선언한다. 생략 기본값은 version 1, title·description 없음, read, host, assistant false, workflow false, 빈 schema, 짝 없음이다. title·description·workflow·status·cancel은 [업무 흐름 단계](#업무-흐름-단계-2379)를 따른다. 흐름 편집기는 [플러그인 목록의 공개 작업](#플러그인-저장소)으로 입력칸과 이전 단계의 결과 값 목록을 구성한다. Host는 활성 플러그인의 작업 입력·출력 검사기를 스키마별로 재사용하며 화면 전용 handler는 빈 스키마 검사기를 공유한다. 화면 전용 handler는 공개 작업 선언 없이 자기 화면의 invoke로 호출한다. 비서의 전용 도구 `invoke_plugin_operation`은 assistant:true 읽기와 healthCheck만 호출한다. 외부 CLI의 공개 invoke와 같은 입력·출력 검증 및 receipt를 사용한다. [업무 흐름](workflows-v1.md) 실행기는 비서와 별개인 공개 작업의 호출자이며 `workflow: true` 작업을 쓰기 작업까지 같은 경로로 부른다.

SDK와 Host는 공개 작업의 `inputSchema`를 선언·검증·설치·호출할 때 Core의 `compileOperationInputSchema`로 검사한다. `format: "date"`인 문자열은 실제로 존재하는 `YYYY-MM-DD` 날짜여야 한다. 연결 확인도 같은 기준으로 빈 객체를 받을 수 있어야 한다.

일반 공개 작업은 `scope: "host"`만 실행할 수 있다. `scope: "folder"`는 선언과 목록 표시만 가능하다.

연결 확인은 빈 입력 `{}`를 받는 공개 읽기 작업(`effect: "read"`, `scope: "host"`)이다. 예를 들어 `local.example`의 작업 목록과 Host 직접 호출에는 전체 이름 `local.example.connection`을 쓴다. manifest의 작업 선언(`"id":"connection"`), 최상위 `"healthCheck":"connection"`, 화면의 `invoke("connection", {})`에는 로컬 이름 `connection`을 쓴다. 연결 확인 응답은 선언한 출력 스키마를 만족하면서 `{"ok":true,"message":"Ready"}`처럼 불리언 `ok`와 1~300자 문자열 `message` 두 필드만 포함해야 한다.

### 업무 흐름 단계 (#2379)

[ADR-0025](../adr/0025-workflows.md#5-플러그인이-흐름에-내놓는-단계)에 따라 공개 작업 하나를 CLI(`operation invoke`)·비서·업무 흐름이 함께 쓴다. 흐름용 종류를 따로 두지 않는다.

- `title`은 사람이 읽는 한 줄 이름이며 앞뒤 공백을 정리한다. `description`은 문자열이다. 언어별 값은 두지 않는다.
- `workflow: true`는 흐름에 써도 된다는 표시이며 `title`이 있어야 한다.
- 오래 걸리는 작업은 `status: { "operation": "<같은 플러그인의 작업 id>", "input": { "<짝 작업의 입력 이름>": "<시작 작업 출력의 값 이름>" } }`로 상태를 묻는 작업을 선언한다. 취소 작업은 `cancel`로 같은 형식으로 선언할 수 있다. `input`을 생략하면 빈 대응이다.
- 짝 작업은 같은 신분증의 공개 작업이어야 하고 자기 자신이면 안 된다. `input`의 키는 짝 작업 `inputSchema.properties`에, 값은 시작 작업 `outputSchema.properties`에 선언된 이름이어야 하며, 짝 작업의 필수 입력은 모두 대응해야 한다.
- `status` 짝은 읽기 작업이고 출력 schema가 [상태 조회 관례](#검증-경계)를 따라야 한다: `type: "object"`, `id`·`state`·`message`가 `required`, `id`·`message`는 `type: "string"`, `state`는 관례의 여섯 값 안으로 제한한 `enum` 또는 `const`다(`type: "string"`만으로는 안 된다). 선택 `result`의 형식은 제한하지 않는다.
- 흐름 실행기가 짝과 결과를 읽는 방식은 [업무 흐름 계약](workflows-v1.md#실행)을 따른다.
- 흐름에 내놓는 작업은 다음 단계가 쓸 결과(예: 만든 파일의 경로)를 출력 schema에 선언한다. 짝이 있으면 상태 작업 출력의 `result`, 없으면 시작 작업의 출력이다. 결과가 없는 단계도 있으므로 SDK는 이것을 검사하지 않는다. 일반 호출 한계 안에 끝나는 작업은 짝 없이 그 출력이 결과다.

SDK는 신분증을 읽을 때 위 규칙을 검사하고 틀린 칸의 경로(예: `operations[0].status.operation`)와 이유를 진단으로 돌려준다. 끝남·실패·취소의 판정, 상태·취소·재시작 복구는 계속 플러그인이 소유하며 `PluginContext`에 새 실행 기능은 없다.

흐름 단계로 제공한 시작 작업의 성공 출력은 해당 호출이 새로 만든 작업을 가리켜야 한다. 이미 다른 작업이 실행 중이어서 새 요청을 받을 수 없으면 작업 오류를 반환한다. 다른 작업의 `id`를 성공 출력으로 돌려주면 그 작업이 이 실행의 상태 조회와 취소 대상이 된다.

<a id="신분증-아이콘-2737"></a>아이콘을 선언하는 세 자리(신분증 최상위, `screens[]`, `fileActions[]`)의 `icon`에는 [Lucide](https://lucide.dev/icons) 아이콘 이름을 컴포넌트 이름 모양(`CircuitBoard`, `AudioWaveform`)으로 쓴다. SDK는 이름의 모양(대문자로 시작하는 영문자·숫자)만 검사하고, Editor가 자신에게 포함된 Lucide에서 모양을 찾는다. Lucide의 옛 이름(`Home`, `BarChart3`)도 찾는다. 모르는 이름은 거부하지 않고 그 자리의 기본 아이콘(파일 동작은 `FileText`, 플러그인과 화면은 `LayoutDashboard`)으로 보인다. `SCREEN_ICONS`의 다섯 이름은 바로 그리고, 나머지 이름은 처음 그릴 때 별도 묶음을 한 번 읽는 동안 기본 아이콘을 보인다. 신분증 최상위의 이름은 화면이 없는 플러그인에서도 정규화한 신분증의 `iconName`으로 남고, Host는 신뢰와 관계없이 `plugins list` 항목의 `iconName`으로 보낸다. 그림 경로를 쓴 신분증에는 이 값이 없다.

신분증 최상위의 `icon`에는 이름 대신 artifact 내부 SVG/PNG 경로도 쓸 수 있다(확장자 대소문자 무관, 최대 64 KiB·가로/세로 1–256px). WebP 등 다른 형식은 거부한다. SDK의 공통 형식 정의를 manifest 검증과 Host 로더가 함께 사용한다. host/screen/icon의 절대 경로·URL·상위 탈출을 거부하며 파일은 artifact 안에서 해석한다. 화면 소스와 SDK handler 검증은 설치 시 실행 전에 수행한다. 스키마의 외부 참조·중복 작업/secret/skill ID를 거부한다. SDK는 Editor/React 엔진에 의존하지 않는다.

### 시계열 해석기 (#2467)

[ADR-0027 결정 3~6](../adr/0027-timeseries-presets-readers.md)에 따라 신분증 최상위 `timeseriesReaders`를 `contributes.timeseriesReaders`로 정규화한다. 생략하면 빈 배열이다. 화면 없이 해석기의 공개 작업만 제공할 수 있다.

```json
{"timeseriesReaders":[{"operation":"read","extensions":[".test.bin"],"definitionExtension":".def"}]}
```

- `extensions`는 [파일 동작](#파일-동작-2018)과 같은 형식이다. `definitionExtension`을 선언하면 그 확장자의 정의 파일 하나가 필수다.
- `operation`은 중복 없이 같은 플러그인의 제목(`title`) 있는 Host 범위 공개 읽기 작업을 지정한다. 객체 입력에 문자열 `id`와 `path`, 필요하면 문자열 `definition`을 선언하고 객체 출력의 문자열 `id`는 필수다. Host가 준 변환 ID와 정규 경로로 처리를 예약하고 즉시 같은 `{id}`를 반환한다.
- 시작 작업의 `status`는 `{"operation":"poll","input":{"id":"id"}}`처럼 같은 인스턴스의 Host 범위 읽기 작업을 가리킨다. 문자열 id를 받아 [상태 조회 관례](#검증-경계)의 같은 id와 state, message를 반환한다. 시작과 상태 조회 각각 기존 10초 제한을 지키도록 긴 계산 중에도 상태 조회에 응답한다.

```js
const groups = [
  {name:"Power stage",axis:{kind:"explicit",name:"t"},signals:[{name:"A",kind:"analog",unit:"V"}]},
  {axis:{kind:"uniform",start:0,interval:0.5},signals:[{name:"B",kind:"digital",valueNames:[{value:1,name:"열림"}]}]}
]
await context.appendTimeseries(id, {groups, group:0, rows:[[0,1],[1,null]]})
await context.appendTimeseries(id, {group:1, rows:[[1],[0]]})
```

첫 `TimeseriesBatch`에만 전체 `TimeseriesGroup[]`을 싣는다. `group`은 0부터 센 배열 위치다. 각 묶음의 선택 항목 `name`은 사람이 읽는 이름이다. 공백만 있거나 비어 있는 문자열과 줄바꿈이 든 문자열은 거절한다. 여러 묶음에 같은 이름을 쓸 수 있다. 신호 이름은 파일 전체에서 고유하며 `kind`는 analog, step, digital 중 하나다. 문자열 unit과 description은 선택 사항이다. 각 호출은 1~65,536행이고 신호 칸 수(행 수 × 신호 수)는 1,048,576 이하로 제한한다. 명시 시각은 제외하고 결측은 센다. SDK의 `TIMESERIES_BATCH_LIMITS`가 두 상한을 rows와 cells로 제공한다. 어느 한도를 넘어도 거절하므로 플러그인이 미리 나누어 보내고 매번 확인을 기다린다. 모든 축은 같은 기준점의 초다. explicit 행은 첫 칸에 시각을 두고 uniform 행은 값만 보낸다. uniform 시각은 start에 양수 interval과 묶음별 누적 행 번호(0부터)의 곱을 더한다. 시각은 조각 경계에서도 엄격히 증가해야 한다. 값은 신호 순서대로 유한한 수 또는 결측 `null`이다.

선택 항목 `parent`는 [신호 목록](timeseries-viewer-v1.md)의 상위 묶음 이름이다. `name`과 독립적으로 지정하며 같은 한 줄 문자열 규칙을 따른다. 예를 들어 `{parent:"CH1", name:"CH1.Status", …}`로 보낸다. 숨김을 따로 기억하려면 상위 묶음이 달라도 서로 다른 전체 `name`을 쓴다.

`step`과 `digital` 신호에는 `valueNames` 배열을 보낼 수 있다. 각 항목의 `value`는 행에 쓰는 물리값과 같은 유한한 수이며 한 신호 안에서 중복될 수 없다. `name`은 묶음 이름처럼 공백 외 문자가 있는 한 줄 문자열이다. 위 예에서 B가 1이면 이름은 ‘열림’이고 0에는 이름이 없다. 빈 배열은 이름이 없는 것과 같다. `analog`에 이 필드를 넣거나 규칙을 어기면 Host가 묶음 설명을 거절한다.

Host가 시작한 변환 ID와 인스턴스만 전송할 수 있다. 마지막 확인 뒤 succeeded를 보고한다. 전송 오류·실패·취소·작업 소실·인스턴스 교체 시 Host는 부분 결과를 폐기하고 오류를 알린다. 자동 재실행하지 않는다. 공개 범위와 조회 방식은 [시계열 조회](timeseries-v1.md)를 따른다.

### 시계열 프리셋 (#2455)

최상위 선택 배열 `timeseriesPresets`는 SDK가 `contributes.timeseriesPresets`로 정규화한다. 생략하면 빈 배열이다. 프리셋만 제공해도 처리 코드는 필요하다.

```json
{"timeseriesPresets":[{"id":"start","label":"시동","file":"sets/start.json"}]}
```

`id`는 같은 플러그인 안에서 프리셋마다 고유하며 파일 동작과 같은 식별자 규칙을 쓴다. `label`은 앞뒤 공백을 뺀 비어 있지 않은 한 줄이다. `file`은 폴더 안 일반 파일의 상대 경로다. 역슬래시는 슬래시로 바꾸며 절대 경로와 상위 폴더 참조를 거부한다. 파일은 [사용자 프리셋](timeseries-v1.md#사용자-프리셋)의 `preset` 값만 담은 UTF-8 JSON이다. 예를 들어 `{"graphs":[{"signals":["A","B"]}],"colors":{"A":"teal"}}`은 A를 청록색으로 그리고 B의 색은 자동 배정한다.

SDK의 `timeseriesPresetSchema`와 `TimeseriesPreset`이 배치 형식을 정의한다. Host는 제작 검사와 설치본 로드에서 SDK Node 진입점의 `readTimeseriesPresets`로 파일을 검사한다. 하나라도 읽을 수 없거나 형식이 틀리면 등록을 거부한다. 활성화된 설치본의 배치와 revision을 쓰며 원본 수정은 다시 읽기가 성공한 뒤 반영한다.

### 파일 동작 (#2018)

선택 필드 `fileActions`를 사용하려면 SDK 0.19.0 이상을 포함한 Litzio가 필요하다. 이 필드는 신분증 최상위에 선언한다. 생략하면 빈 배열이며 SDK는 `contributes.fileActions`로 정규화한다.

```json
{
  "fileActions": [
    { "id": "convert", "label": "문서 변환", "icon": "FileText", "extensions": [".pdf", ".docx"], "screenId": "main", "openByDefault": true }
  ]
}
```

- `id`는 기존 ID 형식을 따르고 플러그인 안에서 유일하다. `label`은 양끝 공백을 제거한 뒤 비어 있지 않은 한 줄 문자열이다.
- `icon`은 [Lucide 아이콘 이름](#신분증-아이콘-2737)이며 기본값은 `FileText`다. 메뉴뿐 아니라 이 동작으로 기본 열리는 파일의 [탐색기 아이콘](editor-ux-shell-v1.md#explorer-file-type-icons)에도 쓴다. `screenId`는 대표 화면 `main` 또는 같은 신분증의 `screens[].id`를 가리키며, 생략하면 `main`이다. 선언되지 않은 화면 ID는 신분증 검증에서 거부한다. SDK 0.45.0 미만을 포함한 Host는 추가 화면을 가리키는 신분증을 거부하므로, 해당 플러그인은 `--min-sdk 0.45.0` 이상으로 게시한다.
- `extensions`는 점으로 시작하는 소문자 ASCII 영숫자 구간을 하나 이상 이은 확장자(예: `.pdf`, `.excalidraw.svg`)를 하나 이상 담는다. 두 구간 이상의 복합 확장자는 SDK 0.32.0 이상을 포함한 Litzio가 필요하다. 중복 값과 알 수 없는 필드는 검증에서 거절한다. 확장자 앞에 비어 있지 않은 파일 이름이 있고 파일 끝이 일치하면 대소문자 구분 없이 일치로 본다.
- 설치형 Windows Desktop은 켜진 플러그인의 `openByDefault: true` 동작을 [Windows 파일 탐색기](desktop-distribution-v1.md#open-a-plugin-file-from-file-explorer-2940)에도 등록한다. 우클릭에는 선언한 이름이 나오며, 연결이 없는 전용 확장자에는 더블클릭과 파일 아이콘도 적용한다.
- `openByDefault`는 기본값이 `false`다. `true`를 지정하면 리치오의 기본 탭(문서·텍스트·PDF·HTML)이 없는 파일의 기본 열기 후보가 되며, 여러 후보가 일치하면 점 구간이 가장 많은 구체적 확장자 후보가 우선한다. 읽기 전용 이미지 미리보기만 있는 이미지 파일(`.svg`, `.png` 등)에서는 복합 확장자(점 구간 2개 이상) 후보만 이미지 미리보기보다 우선하고 단일 확장자 후보는 기존 이미지 미리보기를 유지한다. 한 플러그인은 화면을 통틀어 확장자마다 기본 열기 후보를 하나만 선언할 수 있다. [탐색기와 탭의 파일 동작](editor-ux-shell-v1.md#plugin-file-actions-2018)을 따른다.

`litzio plugins file-actions <path> --host <origin> --json`은 지정한 Host의 읽기 작업 `plugins.file-actions` v1을 호출한다. 결과는 `{target,fileActions,receipt}`이며 각 항목은 선언 필드에 `plugin`, `screenTitle`, 준비 중일 때의 `activation`을 더한다. 일치 항목이 없으면 빈 배열과 성공 receipt를, 유효하지 않은 입력에는 거부 receipt를 반환한다. 조회는 화면 목록의 기여와 같은 규칙을 쓰며 경로의 파일명만 검사한다. 비서는 결과의 플러그인 ID와 공개 작업 스키마로 기존 `operation invoke`를 사용한다. Editor의 파일 동작은 화면과 파일 경로마다 탭 하나를 열고 [화면 계약](plugin-screens-v1.md#파일-동작으로-열기-2018)에 따라 값을 전달한다.

## Node 처리 코드의 공식 CLI

`PluginContext.cli?: Readonly<{bin:string;args:readonly string[]}>`는 이 Host와 같은 배포물/소스 버전의 공식 CLI 실행 정보다. `bin`을 실행 파일로 쓰고 고정 `args` 뒤에 명령 인자를 붙여 Node child_process의 execFile/spawn으로 실행한다. shell·PATH 검색이나 설치 경로 추측은 필요 없다. 플러그인 child의 환경을 상속한다(Desktop의 Electron Node 모드 포함). 실행 파일·CLI entry가 없거나 Host 구성을 식별할 수 없으면 cli는 없다. 이때 플러그인은 status에 원인을 알리고 필요한 작업을 unavailable로 실패시킨다. 다른 설치나 사용자 설정으로 조용히 fallback하지 않는다.

소스 Host는 현재 checkout의 CLI와 tsx loader, 패키징된 Desktop daemon과 독립 HTTP Host는 자기 CLI 배포물의 entry를 사용한다. 비서의 CLI shim도 같은 Host resolver를 사용한다. 이 값은 Host 주소·인증·문서 API가 아니며 `--host`를 자동 추가하지 않는다. `create`, `check`, `apply-batch`의 파일 경로는 이 PC에서 해석된다. SDK/Core나 Host에 명령별 wrapper·문서 의미를 새로 구현하지 않는다. CLI 파일 쓰기는 미저장 Editor 상태를 알지 못하므로 저장된 파일에만 사용한다.

Node 전용 진입점 `@litzio/plugin-sdk/node`는 `readDocument(path): {revision, document}`와 `writeDocument(path, document, expectedRevision): {revision, document}`를 제공한다. `writeDocument`의 저장 결과에서 `document`를 사용하려면 SDK 0.15.0 이상이 필요하다. 이 값은 정규 쓰기 검증에서 결과 바이트를 다시 읽은 Core 모델이다. 이어서 `machineNodes(getEditableDocument(receipt.document))`로 읽기 결과를 만들 수 있다. `document`는 비열거 프로퍼티여서 영수증을 JSON으로 전달할 때는 `revision`만 직렬화된다. Core 정규 직렬화와 유효성 검사, file-commit의 revision 검사·임시 형제 파일·교체는 CLI 단일 명령 및 apply-batch와 공유한다. revision 충돌은 `FileChangedError`로 거부하고 파일을 바꾸지 않는다. revision은 Host·문서 보기·CLI와 같은 `textRevision`이다. SDK 루트의 `machineNodes`는 CLI inspect JSON의 경로·종류 투영을 공유한다. 루트는 `mergeParagraphWithPrevious`, `splitParagraph`, `updateHeadingLevel`을 재수출하며 블록 넣기는 기존 `insertParagraph` 등을 쓴다.

이 함수도 미저장 Editor 상태를 알지 못하므로 저장된 파일에만 사용한다. 열린 폴더 제한·Host HTTP API·새 RPC는 없으며 CLI처럼 이 PC의 파일 경로를 해석한다. 화면 코드는 Node 진입점을 import할 수 없고 화면 소스/번들 검증에서 거부한다.

```js
import { mergeParagraphWithPrevious } from "@litzio/plugin-sdk";
import { readDocument, writeDocument } from "@litzio/plugin-sdk/node";
export function activate() {
  return {
    status: () => ({ available: true, message: "Ready" }),
    operations: { merge: ({ path, blockPath, revision }) => {
      const snapshot = readDocument(path);
      // The caller's revision guards its snapshot-local blockPath.
      if (snapshot.revision !== revision) throw new Error("Read the document again");
      return writeDocument(path,
        mergeParagraphWithPrevious(snapshot.document, blockPath), revision);
    } },
    dispose() {}
  };
}
```

아래 예는 필요한 플러그인의 처리 코드에만 넣는다. scaffold 기본 골격에는 추가하지 않는다. 입력 folder는 존재하는 출력 폴더, imagePath는 실제 PNG 파일이다. CLI에 줄 JSON은 artifact 밖 임시 폴더에 두고 완료·실패 모두 정리한다. 예는 짧은 작업이며 긴 처리는 기존 plugin 소유 작업·진행 조회 방식으로 나눈다.

```js
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PluginOperationError } from "@litzio/plugin-sdk";
const exec = promisify(execFile);
export function activate(context) {
  return {
    status: () => ({ available: !!context.cli,
      message: context.cli ? "Ready" : "This Host has no official CLI launcher" }),
    operations: { build: async ({ folder, imagePath }) => {
      const cli = context.cli;
      if (!cli) throw new PluginOperationError("unavailable");
      const temporary = await mkdtemp(path.join(os.tmpdir(), "plugin-authoring-"));
      try {
        const input = path.join(temporary, "authoring.json");
        const operations = path.join(temporary, "operations.json");
        const target = path.join(folder, "report.md");
        await writeFile(input, JSON.stringify({
          authoring: { inputs: [{ key: "result", blocks: [
            { kind: "paragraph", text: "Before" },
            { kind: "figure", imageAsset: "picture", imageAlt: "Result", caption: "Result" }
          ] }] },
          images: [{ key: "picture", mime: "image/png",
            base64: (await readFile(imagePath)).toString("base64") }]
        }));
        const created = await exec(cli.bin, [...cli.args, "create", target,
          "--input", input, "--format", "json"], { windowsHide: true });
        // One operation; existing CLI/Core batch semantics and write checks apply.
        await writeFile(operations, JSON.stringify([
          { command: "replace-text", from: "Before", to: "After" }
        ]));
        await exec(cli.bin, [...cli.args, "apply-batch", target, "--operations", operations],
          { windowsHide: true });
        const checked = await exec(cli.bin, [...cli.args, "check", target,
          "--format", "json"], { windowsHide: true });
        return { created: JSON.parse(created.stdout), checked: JSON.parse(checked.stdout) };
      } finally { await rm(temporary, { recursive: true, force: true }); }
    } },
    dispose() {}
  };
}
```

기존 이름은 create가 거부한다. subprocess 오류 뒤 쓰기를 자동 재실행하지 않는다. create의 receipt는 batch 전 revision이므로 이후 수정의 최신 상태는 check 결과와 저장 파일로 확인한다. raw stderr에는 파일 내용·경로가 포함될 수 있으므로 사용자에게 필요한 원인만 표시하고 secret을 공개 작업 결과로 반환하지 않는다.

## 설정·비밀값·비서 지침

글자·숫자 칸은 편집한 뒤 초점을 옮길 때 저장한다. 그 칸에 대기 중인 저장이 있으면 마지막으로 요청한 값과 비교하고, 없으면 저장된 값과 비교한다. 같은 값은 다시 보내지 않으며 저장에 실패한 칸은 다시 초점을 옮겨 재시도할 수 있다. 글자를 지우면 빈 문자열을 저장하고 숫자를 지우면 설정에서 그 키를 뺀다.

플러그인 상세의 boolean은 본체의 SettingsSwitch 행으로 이름을 왼쪽, 스위치를 오른쪽 끝에 놓는다. 이름표가 붙은 입력은 공용 form-field 간격을 쓴다. secret 이름은 입력의 이름표이며 설정 여부는 별도의 보조 색 상태다. 필드의 저장 오류·저장 상태와 secret의 설정 상태·저장 오류는 그 필드 Row의 이름 아래에 두고 aria-describedby로 해당 입력의 접근 가능한 설명에 연결한다. 저장되었거나 손상된 secret에만 삭제 단추를 표시한다. 삭제는 빨간 테두리 버튼과 DangerConfirmation(취소 초기 focus, 닫으면 삭제 버튼으로 복귀)을 거친다. [설정과 비밀값](assets/plugin-browse-2943/setup-1440-light.png)의 설명은 Tooltip으로 제공한다. 일반 설정은 필드별로 자동 저장한다. 스위치는 값을 바꿀 때, 문자열과 숫자는 플러그인 탭 닫기를 포함해 입력란에서 포커스가 빠질 때 저장을 요청한다. secret은 명시적으로 저장할 때만 전송하고 입력을 즉시 비운다. 일반 설정·secret·연결 확인 순서로 배치한다. 제거는 상세의 더 보기에서 고른다.

`settingsSchema`는 일반 설정 JSON Schema다. 초기 값은 {}이며 필드별 저장을 위해 최상위 required는 비워 둔다. 필요한 연결 값은 handler나 healthCheck에서 확인한다. 설정은 Host 소유이고 변경은 활성 인스턴스를 drain·dispose한 후 새 값으로 다시 불러온다. 대화상자가 시작한 설정 저장 중에는 마지막으로 확인한 실행 상태를 유지하고, 재시작을 마친 저장 응답으로 갱신한다. 대기 중인 연결 확인은 저장 완료 뒤 저장값으로 실행한다.

`secrets`는 `{id,title,description?,scope:"connection",required?}` 배열이다. Windows DPAPI 저장은 Host/account/plugin별 namespace로 분리한다. 일반 설정 파일·관리 결과·대화 활동·출력에 평문 값을 노출하지 않는다. 플러그인 상세의 저장/교체/손상/삭제는 같은 Host 경로를 사용한다. 다른 OS는 미지원 상태를 표시하며 평문 저장으로 우회하지 않는다. plugin context에 해당 plugin의 secret만 전달한다. 공개 출력의 secret 값은 가리고, 비서에 남은 literal secret은 거부한다.

Host는 비밀값 하나를 보호하거나 복호화할 때마다 PowerShell을 최대 60초 기다린다. 보호에 실패하면 이전 값을 유지한다. 상태 조회는 파일 형식과 같은 암호문에 대한 DPAPI 복호화 거절 기록을 확인한다. 시간 초과·실행 실패·강제 종료는 손상으로 기록하지 않는다. PowerShell 작업 실패 로그에는 원인 종류와 경과 시간만 남긴다. CLI에서 활성화 중단이나 재시작을 기다릴 수 있는 설치·비활성화·등록 해제·설정 쓰기·비밀값 삭제에는 갱신과 같은 10분 제한을 적용한다.

`skills`는 `{id,directory}` 배열이다. artifact 내부 YAML frontmatter의 name/description이 있는 SKILL.md를 읽고 plugin별 namespace로 비서 스킬 디렉터리에 설치한다. 다른 plugin의 스킬과 겹치지 않는다. disable/reload/제거/Host 종료 시 소유한 스킬을 정리한다. 비서가 설치된 스킬을 아는 방법은 [비서 지시문 계약](main-agent-v1.md)을 따른다. 화면 코드 manifest에서도 이 경로를 사용할 수 있다. SKILL.md는 UTF-8(BOM 허용), LF·CRLF·혼합 줄바꿈을 받는다. 시작의 `---` 줄 사이에는 YAML mapping과 비어 있지 않은 문자열 `name`, `description`이 필요하다. 따옴표는 선택이고 본문 최소 길이는 없다. 원본 name은 표시용이며 manifest skills.id나 디렉터리 마지막 이름과 같을 필요가 없다. skills.id는 소문자 영문자로 시작하는 소문자 영숫자·단일 하이픈 연결 형식이다. 설치 name은 `litzio-plugin-<plugin id의 점을 --로 치환>---<skills.id>`이며 64자 이하여야 한다. 초과하면 plugin id 또는 skills.id를 줄인다. 검증 오류는 artifact 상대 SKILL.md 경로, 실패 필드와 기대 형식을 돌려준다.

Host는 선언한 스킬 폴더 전체를 복사하고, 설치하는 SKILL.md 본문에서 `{{pluginDirectory}}`와 정확히 일치하는 모든 부분을 해당 플러그인 설치 폴더의 절대 경로로 바꾼다. YAML frontmatter와 다른 파일에는 이 치환을 적용하지 않는다. 실행 파일을 한 곳에 두려면 스킬 폴더 밖에 넣고 본문에서 `{{pluginDirectory}}/bin/tool.exe`처럼 가리킨다. 대화 중 플러그인을 업데이트하면 설치 경로가 바뀌므로 실행 파일을 찾지 못하면 SKILL.md를 다시 읽도록 스킬에 적는다.

Windows에서 스킬 폴더 이동이 `EPERM`으로 거절되면 Host는 이전 배치를 복구한 뒤 비동기로 잠시 기다려 다시 교체한다. 교체와 복구는 각각 스킬 수와 무관하게 최대 7번 재시도하며, 각 단계에서 요청하는 대기 시간의 합은 최대 127ms다. 계속 거절되면 오류를 반환한다. 이 재시도는 플러그인 기동이나 등록 저장을 반복하지 않는다.

### 계정 연결

Jira Server / Data Center 한 계정을 Host 사용자가 소유한다. 설정의 **계정 연결**은 설치 전에도 있고 등록을 제거해도 유지된다. 신분증 최상위 `connections: [{id: "issues", service: "jira", required: true}]`는 `contributes.connections`로 정규화한다. ID 중복과 다른 서비스는 거절하며 `required`의 기본값은 false다. 필수 여부는 플러그인이 미연결 화면을 구성할 때 쓰는 정보다. 신뢰·활성화된 플러그인은 추가 승인 없이 사용하며, 연결 전에도 실행할 수 있다. 목록의 `connections`는 설치본의 선언이다. 배포처에는 이 선언이 없으므로 상세에는 설치한 플러그인만 표시하고 활성 기본 화면이 있으면 연다.

- 처리 코드의 `await context.connections.status("issues")`는 `{service:"jira", configured, status, baseUrl?, accountName?}`를 반환한다. 상태는 `disconnected`, `connected`, `needs_reauth`다. 연결과 PAT는 활성화 때 고정하지 않는다.
- `await context.connections.fetch("issues", "/rest/api/2/myself", {method, headers, body, timeoutMs})`의 세 번째 인자와 각 항목은 선택이다. 메서드는 GET(기본)·HEAD·POST·PUT·PATCH·DELETE·OPTIONS, 헤더는 문자열 사전, 본문은 문자열, 요청 제한은 양의 정수 밀리초(기본 8000)다. 기존 작업 응답 기한도 적용된다. 결과는 `{ok,status,statusText,headers,body}`이며 body는 문자열이다.
- Host가 서버의 컨텍스트 경로 뒤에 단일 /로 시작하는 경로를 붙인다. 다른 출처·상위 경로·토큰 관리 API는 거부하며 리디렉션을 따라가지 않는다. 요청의 인증·쿠키·Host 헤더를 버리고 Bearer PAT를 붙인다. 응답 쿠키를 제거하고 헤더와 본문에 반사된 PAT를 가린다. 이는 신뢰된 코드에 제공하는 API의 범위다. 프로세스 격리를 보장하지 않는다.
- 공개 오류는 미연결 `connection_not_configured`, 401 또는 재인증 필요 `connection_expired`, 저장소·네트워크 실패 `connection_unavailable`, 미선언 ID나 잘못된 요청 `connection_invalid_request`다. 401이면 해당 연결만 재인증 필요로 기록한다. 403은 일반 응답으로 전달한다. [화면의 설정 진입](plugin-screens-v1.md#화면-실행)으로 사용자에게 연결을 맡긴다.

합성 계정으로 확인한 화면은 [PAT 직접 입력](assets/account-connections-3098/manual.png), [발급 동의](assets/account-connections-3098/consent.png), [1920px 발급 동의](assets/account-connections-3098/consent-wide.png), [연결됨](assets/account-connections-3100/detail.png), [만료 임박](assets/account-connections-3100/expiring.png), [목록의 만료 임박](assets/account-connections-3100/list-expiring.png), [만료됨](assets/account-connections-3100/expired.png), [직접 입력한 연결](assets/account-connections-3100/detail-manual.png), [어두운 테마](assets/account-connections-3100/dark.png), [640px 상세](assets/account-connections-3100/narrow.png), [1920px 상세](assets/account-connections-3100/detail-wide.png)다.

공용 작업은 `POST /api/connections`에 `{action, ...}`을 보내고 Host 범위의 `connections.<action>` v1 receipt와 공개 상태 `connection`을 받는다. `status`는 현재 revision(미연결은 null)을 포함한다. `register`는 revision·baseUrl·pat와 자동 발급 시 tokenId·accountId·tokenName·expiresAt, `check`와 `disconnect`는 revision을 받는다. tokenId 없이 tokenName이나 expiresAt을 넘긴 등록은 거절한다. 다른 세대에 대한 교체·삭제는 거절한다. CLI는 `connections status|register <server>|check|disconnect --host <origin> --json`이며 교체·확인·해제에는 `--if-revision <revision>`을 붙인다. 등록 시 사용자가 대화형 터미널에서 숨김 입력한다. 비서 도구·명령행 인자·일반 설정에는 PAT를 담지 않는다. 저장 결과가 불확실하면 status로 다시 확인한다.

연결된 계정의 HTTP 응답은 설정 화면에 쓰는 `connection.details: {issued, login?, email?, tokenName?, expiresAt?, checkedAt?}`도 포함한다. 시각은 epoch 밀리초이고 `issued`는 tokenId가 있는지를 뜻한다. 플러그인의 `status`와 CLI 출력에는 `details`가 없다.

- `login`과 `email`은 myself 응답의 `name`과 `emailAddress`다. 등록과 연결 확인에 성공할 때 표시 이름과 함께 갱신하며, 응답에 없거나 문자열이 아니면 생략한다.
- `tokenName`과 `expiresAt`은 Desktop이 발급할 때만 기록한다. 만료 시각은 발급 요청 시각에 선택한 일수를 더한 값이며 Jira에서 조회하지 않는다. 교체하면 이전 연결의 값을 남기지 않는다.
- `checkedAt`은 등록했거나 연결 확인에서 Jira가 인증을 승인 또는 거부한 시각이다. 응답을 받지 못한 확인과 플러그인 요청은 이 시각을 바꾸지 않는다.

이 정보가 없는 기존 connections.json도 그대로 읽으며, 화면에서 모르는 값은 ‘확인할 수 없음’이다.

Desktop은 웹 탭과 같은 보호된 세션으로 `GET /rest/api/2/myself`를 확인하고 필요할 때만 로그인 창을 연다. SSO 이동으로 첫 화면 로드가 중단되거나 로그인 확인 요청이 일시적으로 실패해도 창을 유지하고 취소 또는 로그인 완료까지 다시 확인한다. 동의 후 같은 계정인지 확인하고 `POST /rest/pat/latest/tokens`로 이름과 90·180·365일 중 선택한 기간을 보내 발급한다. Desktop이 직접 로컬 daemon으로 전송하며 화면에는 계정만 전달한다. 브라우저는 PAT 직접 입력만 제공한다. 등록과 연결 확인은 PAT로 myself를 조회한다. Host는 connections.json에 메타데이터를, 별도 .secrets 저장소에 Windows DPAPI로 보호한 토큰을 둔다. Host는 현재 revision의 PAT 한 건만 메모리에 캐시하며 복호화 실패는 캐시하지 않는다. 새 연결 저장에 성공해 이전 연결을 교체하거나 연결을 해제할 때 이전 토큰에 자동 발급 tokenId가 있으면 Jira에 DELETE를 시도한다. 원격 폐기 실패와 무관하게 이전 로컬 토큰과 캐시를 지우며, 해제 시 메타데이터도 지운다. 웹 탭의 로그인 정보는 별도로 관리한다.

## 플러그인 저장소

플러그인 저장소와 타입 `PluginStorage`, `JsonValue`를 사용하려면 SDK 0.22.0 이상을 포함한 Litzio가 필요하다.

SDK의 `PluginContext.storage`와 화면의 `storage`는 같은 Host의 같은 플러그인 ID에 속한다. 둘 다 `get(key): Promise<JsonValue | undefined>`, `set(key, value): Promise<void>`, `delete(key): Promise<void>`를 제공한다. 없는 키는 `undefined`이며 저장된 `null`과 구별한다. 없는 키를 지워도 성공한다. 값은 JSON이고, 계정별로 구분하려면 플러그인이 키 이름을 정한다. 비밀값은 `secrets`에 둔다.

SDK의 화면·handler 저장소 API는 자기 플러그인 ID만 다룬다. 현재 HTTP Host는 호출자를 인증하지 않으므로([ADR-0016](../adr/0016-shared-local-daemon-host.md), [#1145](https://github.com/litzio/litzio/issues/1145)), `screen-invoke`와 마찬가지로 이 ID 분리는 악의적인 화면 코드나 같은 PC의 다른 호출자를 막는 보안 경계가 아니다.

Host는 daemon 데이터 폴더의 `plugin-storage`에 ID별 UTF-8 JSON 파일을 두고 한 파일을 원자적으로 교체한다. 키는 비어 있지 않아야 하며, 최대 128개다. 키는 UTF-8 128바이트, 인코딩된 JSON 값은 64 KiB, 파일 전체는 1 MiB까지 허용한다. 한도 오류는 현재 개수 또는 바이트 수와 한도를 밝힌다. 잘못된 입력과 파일 손상은 `PluginPublicError`의 code/message로 알리고 기존 파일을 보존한다. 플러그인 ID별로 작업을 순서대로 처리하며 같은 키는 마지막 성공한 쓰기가 남는다.

저장소는 탭 닫기, 앱·daemon 재시작, reload, 업데이트, 비활성화, 출처 교체 뒤에도 유지된다. child는 Host를 통해 자기 ID의 저장소를 사용한다. 활성화 후보는 읽을 수 있고, 전환이 성공한 뒤부터 쓸 수 있다. 기존 인스턴스에 이미 접수된 작업은 수명 계약대로 마친다. 여러 daemon이 같은 데이터 폴더를 공유하는 경우는 #1933 범위다.

플러그인 제거(`unregister`)는 프로세스가 종료되고 등록이 빠진 뒤 해당 ID로 이미 접수한 저장 작업에 이어 저장소 파일을 지운다. 지우지 못해도 제거는 성공하며 결과의 `retainedStorageFile`과 Host 경고 로그에 파일의 절대 경로를 알린다. 등록·설치할 때는 저장소를 지우지 않는다. 파일이 남은 채로 같은 ID를 다시 설치하면 남은 값을 이어 쓴다.

`plugins list` 출력의 `pluginSdkVersion`은 `POST /api/plugins`의 `list` 응답에 포함된 대상 Host의 SDK 버전이다.

HTTP, CLI와 비서 `manage_plugins`의 설치·목록 응답에서 플러그인 항목의 `installedSkills: [{ id, name, displayName }]`는 Host가 비서 작업 폴더에 배치한 스킬을 나타낸다. `id`는 신분증의 스킬 ID, `name`은 설치 폴더 이름, `displayName`은 플러그인 이름과 원본 스킬 이름을 ` · `로 연결한 표시 이름이다. 배치된 스킬이 없으면 필드를 생략한다. CLI는 `--json`을 생략하면 설치 대상 또는 목록의 플러그인별로 등록된 스킬을 표준 오류에 한 줄로 표시하고 표준 출력에는 기존처럼 JSON을 쓴다.

HTTP, CLI `plugins list`, 비서 `manage_plugins list`의 플러그인 항목은 확인된 설치본 manifest의 공개 작업을 `operations: [{ id, title?, description?, effect, scope, assistant, workflow, inputSchema, outputSchema, status?, cancel? }]`로 제공한다. `id`와 `status`·`cancel`의 `operation`은 호출에 쓰는 전체 이름(`<pluginId>.<operationId>`)이며 `assistant`·`workflow`는 manifest 선언이다. 선언하지 않은 `title`·`description`·`status`·`cancel`은 생략한다. 비서는 `assistant: true`인 읽기 작업과 지정된 health check를 호출할 수 있다. 작업이 없으면 빈 배열을 반환하며, 설치본 manifest를 확인할 수 없는 등록에는 필드를 생략한다.

`plugins storage-show <id>`는 ID와 저장 내용(`storage`)을 반환하고, `plugins storage-clear <id>`는 해당 ID의 내용을 지운다. 두 명령은 제거된 ID에도 적용되며, `storage-clear`로 손상된 파일을 명시적으로 지울 수 있다. 제거한 뒤 남은 값만 다시 지울 때는 `plugins storage-clear <id> --if-unregistered`를 쓴다. 이때 Host 입력은 `{unregisteredId}`다. 등록·설치와 같은 순서로 처리하고 현재 등록 목록과 등록 파일 모두에서 ID가 없음을 확인해야 지운다. 등록돼 있으면 `plugin_already_registered`로 거절하고 등록 파일이 없거나 읽을 수 없어도 지우지 않는다. 명시적 `--host`로 `POST /api/plugins`의 동명 action을 호출하며 Host 공용 receipt를 받는다.

### 처리 코드의 화면 신호 (#2334)

활성 Node 인스턴스는 operation에서 보기 상태를 저장한 뒤 `await context.postScreenSignal?.({type:"view-changed"})`를 호출한다. `PluginContext.postScreenSignal?(message: JsonValue): Promise<void>`는 Host의 메모리에 신호를 등록하면 완료된다. 대상 화면이 없어도 호출은 성공한다. 종료 중이거나 교체된 인스턴스의 요청은 `screen_channel_unavailable`로 거절한다. 설치본 revision·구독 수명·메시지 규칙은 [화면 사이 신호](plugin-screens-v1.md#화면-사이-신호-2208)를 따른다. Host SDK 0.41 이하에서는 메서드가 없으므로 선택 호출을 사용한다. 플러그인이 즉시 반영을 요구한다면 배포 안내에 SDK 0.42.0 이상을 적고 `--min-sdk 0.42.0` 이상으로 게시한다.

### 플러그인 데이터 폴더 (#2118)

`PluginContext.dataDirectory: string`은 Node 처리 코드에만 전달되는 플러그인 전용 폴더의 절대 경로다. Host는 활성화 전에 `<Host 데이터 루트>/plugin-data/<플러그인 ID의 SHA-256 소문자 16진수>`를 만든다. 개발용 로컬 등록, 독립 HTTP Host, Desktop의 공유 daemon 모두 `hostPaths()`로 데이터 루트를 정한다. `LITZIO_DATA_DIR`을 지정하면 그 위치를 쓰고, 기본값은 소스 실행의 `<checkout>/.litzio-dev` 또는 배포 실행의 `<사용자 홈>/.litzio`다. 등록과 manifest의 기존 ID 검증을 유지하며 폴더 이름은 JSON 저장소와 같은 방식으로 인코딩한다.

이 폴더는 설치본과 digest 검증 범위 밖에 있다. 다시 읽기·업데이트·비활성화·Host 재시작 뒤에도 파일이 남는다. 제거(`unregister`)는 플러그인 프로세스가 종료된 뒤 해당 폴더를 삭제한다. 등록되지 않은 ID를 새로 `register`하거나 `install`할 때는 이전에 남은 폴더를 먼저 정리한다. 이미 등록된 ID를 교체할 때는 파일을 보존한다.

Host는 시작 시 데이터 폴더의 실제 위치를 확인한다. 경로 일부가 아직 없으면 존재하는 상위 경로를 기준으로 삼는다. 삭제 직전 대상의 실제 경로가 시작 때 확인한 위치의 해당 ID 폴더와 일치해야 한다. 경로 변경이나 파일 잠금 등으로 삭제할 수 없으면 제거 또는 등록을 계속하고, 결과의 `retainedDataDirectory`와 Host 경고 로그에 폴더의 절대 경로를 알린다.

Host는 폴더의 생성과 제거를 맡는다. 사용 중 파일 형식·크기·정리는 플러그인이 맡으며, 다시 내려받거나 만들 수 있는 파일만 둔다. 복구할 수 없는 사용자 자료는 여기에 두지 않는다. 이 필드를 사용하는 플러그인은 신분증의 `description`과 배포 안내에 SDK 0.31.0 이상을 포함한 Litzio가 필요하다고 표기한다.

업데이트 후보와 실행 중인 이전 판은 같은 경로를 받는다. 두 판의 동시 접근과 실패한 후보가 쓴 파일의 처리는 플러그인이 맡는다.

## 처리 코드 알림 (#2205)

Node 처리 코드는 `await context.setBadge?.({count: 3, tone: "info"})`로 작업 막대의 배지 하나를 교체한다. `PluginBadge`의 두 키는 선택이다. `count`를 생략하면 점, 양의 정수는 99까지 그대로, 100 이상은 `99+`로 표시한다. `null`이나 `{count: 0}`으로 지운다. 톤은 기본 `info`, `warning`, `error` 중 하나다. 다른 키나 잘못된 값은 `PluginPublicError`의 `badge_invalid_input`, 종료 중이거나 비활성인 인스턴스는 `badge_unavailable`로 거부한다.

배지는 알림 센터와 독립적이다. 활성화 후보의 배지는 교체가 확정돼야 보이며 reload 실패 시 기존 값을 유지한다. 화면 없이도 설정할 수 있고 탭을 닫아도 유지한다. 비활성화·제거·교체·프로세스 또는 Host 종료와 함께 사라진다.

`await context.notify({id, message, severity})`와 `await context.clearNotification(id)`는 현재 Node 인스턴스의 알림을 등록·갱신하거나 지운다. `id`와 `message`는 공백만으로 이루어지지 않은 문자열이며 `severity`는 `info`, `warning`, `error` 중 하나다. 문구는 일반 텍스트로 표시한다. 잘못된 ID는 `PluginPublicError("notification_invalid_id", …)`, 문구나 심각도 오류는 `notification_invalid_input`, 종료 중인 인스턴스의 요청은 `notification_unavailable`로 거절한다. 없는 ID를 지워도 성공한다. 메시지에 포함된 플러그인 비밀값은 가리고 비밀값을 포함한 ID는 거절한다.

Host는 실행 인스턴스마다 메모리에 최대 20개를 둔다. 같은 ID는 등록 순서와 알림의 동일성을 유지하며, 한도를 넘기면 가장 먼저 등록된 항목을 지운다. 후보의 알림은 활성화가 성공한 뒤 창에 전달한다. 실행 중 죽거나 비활성화·제거·교체되거나 Host가 종료되면 해당 인스턴스의 알림을 정리한다. reload 후보가 실패하면 실행 중이던 인스턴스의 알림을 유지한다. 타이머를 쓰는 플러그인은 `dispose`에서 정리한다.

새 메일처럼 새 소식을 5초 카드로 알리려면 건마다 새 ID로 `info`를 보낸다. 같은 ID로 문구만 바꾸면 종의 개수와 목록만 갱신하며 카드를 다시 띄우지 않는다. 인스턴스당 20개 한도 안에서 확인한 항목은 `await context.clearNotification(id)`로 지운다. 첫 연결·재연결 시 남아 있던 정보 알림은 카드 없이 종과 목록에 표시한다. 묶음과 보류는 [공용 알림 규칙](ui-patterns-v1.md#p07-입력-오류와-알림-센터)을 따른다.

처리 코드 알림 카드는 주 창에만 표시한다. 주 창은 화면 목록을 관찰하면서 알림을 함께 읽으므로 화면 탭이 없어도 받고, 새 주 창을 열거나 같은 Host에 다시 연결하면 남은 알림을 읽는다. `plugins notifications --host <origin> --json`은 같은 Host의 현재 알림을 읽기 전용으로 조회한다. 결과는 `notifications: [{plugin,name,id,message,severity,occurrence}]`와 `plugins.notifications`의 Host 범위 receipt다. `occurrence`는 동일 ID의 갱신과 삭제 후 재등록을 구분하는 값이다. 창별 닫기와 화면 열기는 [화면 알림 계약](plugin-screens-v1.md#처리-코드-알림으로-열기-2205)을 따른다.

이 API를 사용하면 플러그인 신분증의 `description`과 배포 안내에 SDK 0.33.0 이상을 포함한 Litzio가 필요하다고 명시한다. 배포처 꾸러미를 게시할 때는 `--min-sdk 0.33.0` 또는 플러그인이 요구하는 더 높은 SDK 버전을 사용한다.

## 수명과 공용 작업

CLI의 `operation invoke --input`과 `plugins settings --file`은 JSON 파일에 잘못된 UTF-8이 있으면 Host에 요청을 보내기 전에 거절한다.

플러그인 사이드바의 [더 보기] → [폴더에서 추가…]와 `plugins register <폴더>`는 Host 전용 복사본을 검증하고 비활성 상태로 등록한다. 처음 켤 때 목록의 registrationId를 확인하고 등록 단위를 신뢰한다. 등록 교체·제거 후 재추가에는 다시 확인한다. `plugins install <폴더 또는 제작 ID>`는 복사본의 검증·등록·신뢰·활성을 하나의 Host 작업으로 수행한다. 비서 관리도 같은 작업을 사용하며 활동에는 metadata만 남긴다.

Host는 등록 파일을 저장할 때마다 저장에 성공한 신뢰·켜짐 상태·일반 설정만 목록과 후속 작업에 반영한다. 첫 신뢰 저장이 실패하면 다시 신뢰를 확인해야 켤 수 있다. 한 요청에서 앞서 저장한 값, 이미 시작하거나 중지한 프로세스, 별도 저장소의 비밀값 변경은 이후 저장이 실패해도 되돌리지 않는다. 예를 들어 일반 설정을 저장한 뒤 꺼짐 상태를 저장하지 못하면 목록에는 새 설정이 보이고 기존 프로세스는 이전 설정으로 호출을 처리한다.

`list`와 후속 관리 요청은 같은 설치본에서 마지막으로 저장에 성공한 신뢰와 일반 설정을 읽는다. 관리 요청은 저장 직전에 해당 등록의 최신 값에 변경할 필드를 반영한다. 목록의 실행 상태는 조회를 시작할 때의 인스턴스를 기준으로 한다. 꺼진 상태에서 시작한 조회는 기다리는 동안 켜기가 완료돼도 꺼짐을 반환한다. 조회 중 끄기가 저장되고 인스턴스가 호출 대상에서 빠지면 상태 조회의 성공·실패에 관계없이 꺼짐을 반환하고 이전 인스턴스의 상태를 표시하지 않는다. 예를 들어 설정 변경으로 재시작을 마친 경우, 이전 인스턴스를 조회하던 목록에는 새 설정과 꺼짐이 함께 보이고 새로 조회한 목록에는 새 설정과 켜짐이 보인다.

Host 시작 때 켜진 플러그인과 직접 켜는 플러그인은 활성화 시간 제한 없이 준비를 기다린다. 한 플러그인의 시작이 다른 플러그인의 시작을 막지 않는다. `list`는 준비 전 `activation: "loading"`, Host에서 30초가 지나면 `activation: "slow"`를 반환한다. 상세의 [다시 시작]은 설치본을 그대로 사용해 비활성화한 뒤 켠다. 작업 요청은 해당 플러그인이 준비되면 실행한다. 비서 전송과 스킬 목록 조회는 활성화를 예약한 뒤 바로 이어진다. 플러그인 스킬은 활성화가 끝난 뒤 조회할 수 있다. 기다리는 동안 비활성화·제거·reload·Host 종료가 활성화를 중단하면 대기 중인 요청은 `Operation unavailable or plugin disabled`로 끝난다. 이미 준비된 인스턴스의 RPC에는 기존 10초 제한이 적용된다.

공용 관리 작업의 결과, 자동 켜기, 활성화가 30초를 넘겼을 때와 끝났을 때의 경과 시간, 설치본 digest 불일치와 실행 중 프로세스 종료는 [daemon 로그](http-host-v1.md#daemon-log-1915)에 남긴다. 시작 때 자동 켜기에서 준비 전 프로세스가 종료되면 한 번 다시 실행한다. `list`의 `activationFailure`는 `processExit`(준비 전 프로세스 종료) 또는 `other`(검증·설정·활성화 오류 등)를 반환한다. 자동 켜기의 `other` 오류가 공통 문구로 반환될 때만 `activationFailedAtStartup: true`를 담는다. 플러그인 상세의 오류 상태는 hover와 키보드 focus에서 실패에 맞는 안내를 표시하고, `other`의 구체적인 사유가 있으면 우선 표시한다.

로컬 등록·설치·다시 읽기·업데이트는 원본의 `litzio-plugin.json`을 먼저 검증한다. 설명서가 없거나 유효하지 않으면 복사 전에 거절하고, 복사에 성공한 뒤에는 복사본의 설명서를 다시 검증한다. 기타 배포처의 추가 대화상자는 등록 중에 단추를 비활성화하고 진행 상태를 표시한다. 설명서가 없으면 대화상자 안에 오류를 표시하고 다른 폴더를 고를 수 있게 한다. [1440px 밝음](assets/plugin-register-precheck-1913/after-1440-light.png) · [어두움](assets/plugin-register-precheck-1913/after-1440-dark.png).

Host는 원본 폴더의 실제 경로, 설치 식별자, 번들 전 출처 digest(`.git`·`node_modules` 제외; 의존성 변화는 `package.json`·lockfile로 드러난다)와 번들 후 실행본 digest를 등록 기록에 둔다. 원본 복사는 비동기 파일 작업이다. 실행·화면·아이콘·스킬은 설치본을 사용한다. 원본을 수정하거나 삭제해도 기존 판을 사용한다. 설치본은 Host 전용 경로이며 리치오 작업은 그곳에 쓰지 않는다. 폴더를 받는 제작·관리 작업(`install`·`register`·`validate`·`bundle`·`dependencies`·`scaffold`)은 실제 경로 기준으로 설치본 저장소 안쪽을 대상으로 받으면 거부한다. 리치오가 정하는 쓰기 위치(화면 번들 입력·출력, 의존성 폴더·lockfile, npm 캐시·로그)도 설치본 밖인지 Host가 쓰기 전에 확인한다. 대상 폴더의 도구 설정이 그 밖의 쓰기 위치를 바꾸는 것은 대상 폴더 작성자 책임이며, 그렇게 바뀐 설치본은 다음 불러오기의 실행본 digest 확인에서 거부된다. 실행본 digest(`node_modules` 포함)는 Host가 설치본을 불러올 때(Host 시작, 켜기, 설치·다시 읽기·업데이트 적용, 꺼진 등록을 처음 표시할 때) 비동기 파일 작업으로 확인하고, 공개 작업 호출·`list`·아이콘 등은 그 결과를 쓴다. 아이콘은 불러올 때 확인한 바이트를 제공한다. 불러올 때 등록 값과 다르면 다시 읽기를 요구한다. 이때 `list`는 등록 기록의 식별자·신뢰·켜짐 상태와 출처 요약(`source`)을 반환하며 `artifactChanged: true`로 표시한다. 설치본 manifest에서 이름·버전을 가져오지 않는다. 활성화가 digest 불일치로 거절되면 HTTP 오류에도 `artifactChanged: true`를 담는다. 리치오 밖에서 설치본 파일을 직접 고치는 것은 지원 범위 밖이다. 고친 내용은 다음 불러오기 때 감지되어 다시 읽기를 요구하고, 그 전에는 실행 중 프로세스가 지연 로딩하는 모듈이 바뀐 파일을 읽을 수 있다. 로컬 파일 쓰기 권한이 있는 쪽은 리치오 자체도 고칠 수 있으므로 이 단계의 보호 대상이 아니다. 설정과 비밀값 변경은 설치본으로 인스턴스를 다시 시작한다.

`plugins reload <id>`는 등록된 로컬 출처를 다시 복사하고, GitHub 전용 등록은 기록한 커밋을, 배포처 등록은 기록한 꾸러미를 다시 받는다. 설정 목록에서 설치본이 바뀐 행의 [다시 설치]도 이 작업을 요청한다. 후보의 검증·기동·status 확인·스킬 준비가 끝나고 등록이 아직 같을 때 전환한다. 준비나 등록 저장에 실패하면 오류를 보고하고 기존 판의 등록·작업·화면·스킬을 유지한다. 성공하면 등록·신뢰·설정·비밀값을 보존하고 새 호출을 새 판에 연결한다. 이전 판이 받은 호출과 status 관찰은 drain한 뒤 dispose하고 이전 복사본을 정리한다.

`plugins check-updates [id]`는 전체 또는 한 등록의 출처를 읽어 등록별 `{id, currentVersion, sourceVersion, available, track?, sourceSha256?, code?, error?}`를 돌려준다. 출처는 등록에 고정한 배포처, GitHub 또는 로컬 원본 폴더다. 원본 폴더가 기록된 등록은 GitHub 정보가 함께 있어도 로컬 출처다. 로컬 출처는 설치 때와 같은 규칙으로 계산한 원본 출처 digest가 등록의 출처 digest와 다르면 `available`이다. GitHub 출처는 추적 대상에서 그 플러그인 폴더의 Git tree SHA가 등록 값과 다르면 `available`이고 `track`에 실제 추적 방식을 담는다([GitHub 출처](#github-출처)). 버전 순서는 비교하지 않으며, 버전이 같아도 내용이 다르면 새 내용이다. 출처를 읽을 수 없으면(원본 폴더 없음, GitHub 주소·폴더 없음, 요청 한도) 그 등록의 `error`로 알리고 설치본은 그대로 동작한다. 구형 등록은 원본 폴더에서 다시 추가하라는 `error`다. 확인 오류가 하나라도 있으면 receipt는 failure다. 마지막 확인 결과는 Host 메모리에만 두며 `list`의 `update`로 보인다. 그 설치본이 바뀌거나 Host가 다시 시작하면 사라진다. 확인 요청마다 출처를 새로 읽는다. 한 요청 안에서는 같은 배포처의 목록 조회 결과나 실패를 공유하며, 로컬 꾸러미 파일은 항목마다 검사한다. 적용 기록은 로컬 출처 digest, GitHub 적용 커밋·tree SHA 또는 배포처 꾸러미 파일명·해시를 기록한다. 사이드바 머리의 [업데이트 확인]은 전체를, 상세의 [더 보기] → [이 플러그인의 업데이트 확인]은 그 등록만 확인한다. 사이드바와 상세는 마지막 확인 결과와 등록한 배포처의 꾸러미 해시 차이를 함께 반영한다.

`plugins update <id>`는 `reload`와 같은 적용 경로로 출처를 다시 적용한다. 로컬 출처는 원본 폴더를 다시 복사한다. 원본이 없으면 실패하고 GitHub로 전환하지 않는다. GitHub와 배포처는 각 출처 절차로 현재 후보를 받는다. 등록 ID·신뢰·켜짐 상태·설정·비밀값을 유지한다. 꺼진 플러그인은 검증한 새 판으로 바꾸되 꺼진 채로 둔다. 켜짐 여부와 관계없이 저장된 설정이 새 판의 settingsSchema에 맞지 않으면 실패하고 기존 판과 등록을 유지한다. 신뢰하지 않은 등록은 새 registrationId를 받아 다음 신뢰 확인이 새 판을 대상으로 한다. 실패하면 기존 판과 확인 결과를 유지한다. 수동 관리 작업은 순서대로 처리하므로 동시에 들어온 수동 확인과 업데이트도 한 순서로 관찰된다.

daemon은 시작 15초 뒤 배포처와 GitHub를 따르는 등록만 자동 확인한다. 원본 폴더가 기록된 등록은 제외한다. 확인이 끝나면 6시간 뒤 다시 확인한다. 한 곳이라도 읽기에 실패하면 해당 결과를 유지하고 로그에만 남긴 뒤 30분 뒤 다시 확인한다. 호환되지 않는 항목은 설정에 이유를 표시한다. 자동 확인은 관리 작업을 막지 않으며 설치본이 바뀌거나 수동 확인이 갱신한 결과를 덮지 않는다. 설치는 사용자가 요청할 때만 한다.

화면 코드 없는 `screens` 조회의 `updates`에는 설치 가능한 새 내용의 ID, 이름, 버전과 내용 식별자(꾸러미 SHA-256 또는 Git tree SHA)를 메모리에서 제공한다. [알림 센터](ui-patterns-v1.md#p07-입력-오류와-알림-센터)는 이 정보로 새 버전을 알린다.

### 플러그인 소개와 사용 방법

[플러그인 상세 탭](editor-ux-shell-v1.md#plugin-settings-2125)은 고른 항목의 소개와 사용 방법을 표시한다. 같은 창에서 배포처와 항목 해시 또는 설치본 ID별로 진행 중인 조회와 성공 결과를 재사용한다. [모두 업데이트]는 적용할 수 있는 등록에 기존 `update` 작업을 차례로 요청한다. 실패한 항목에 이유를 남기고 다음 등록을 계속 처리한다.

제작자는 `litzio-plugin.json` 옆의 `OVERVIEW.md`에 무엇을 하는지, 처음 쓰는 법, 기능, 한계를 차례로 적는다. 그림은 해당 설명 곁에 `![두 신호를 비교하는 화면](intro/signals.webp)`처럼 넣는다. 설치 명령, 변경 이력과 구현 설명은 README에 두고 화면이 자동으로 안내하는 여는 방법은 반복하지 않는다. 기본 틀에 빈 소개를 만들지 않는다.

- 본문은 `OVERVIEW.md`, `litzio-intro.json`, `README.md` 순으로 한 가지만 표시한다. 파일 이름은 이 대소문자만 받는다. 머리의 한 줄에는 JSON의 `summary`가 있으면 쓰고 없으면 신분증의 `description`을 쓴다.
- 두 마크다운 파일은 각각 UTF-8 256 KiB 이하이며 서로 다른 그림 경로를 최대 20개까지 쓴다. 그림은 아래 JSON과 같은 형식·경로·용량 제한을 따른다. 외부 주소, 폴더 밖 경로, 심볼릭 링크·하드 링크와 특수 파일은 허용하지 않는다.
- `plugins validate`와 게시는 `OVERVIEW.md`의 인코딩·용량·그림 오류를 `invalid_intro`와 파일·줄 번호로 알린다. 설치본에서 읽을 수 없는 소개는 건너뛴다. README의 문제는 검증이나 게시를 막지 않는다. 읽을 수 없는 그림은 대체 글로 보이고, 읽지 못하거나 한도를 넘는 README는 생략한다.

이전 리치오에도 소개를 보이려면 `litzio-intro.json`을 함께 둔다. 64 KiB 이하의 UTF-8 JSON이다.

```json
{
  "formatVersion": 1,
  "summary": "측정 기록을 시간순으로 비교합니다.",
  "images": [{ "file": "intro/overview.webp", "caption": "두 신호를 나란히 표시한 모습" }],
  "features": ["선택한 구간의 최댓값을 찾습니다."],
  "notes": ["측정 단위는 원본에 있는 값을 따릅니다."]
}
```

`summary`는 필수이고 `features`는 1~6개, `notes`는 0~4개다. 각 문장은 최대 200자이며 비어 있지 않은 한 줄 평문으로 쓴다. 마크다운과 HTML을 해석하지 않는다. `images`는 0~4개이고 각 `caption`은 필수로 최대 100자다. 그림은 플러그인 폴더 안에서 `/`로 구분한 상대 경로를 쓴다. 링크는 허용하지 않는다. 확장자와 내용이 일치하는 PNG, JPEG, WebP만 허용하며 한 장 300 KiB, 합계 1 MiB 이하다. `plugins validate`와 게시는 소개 오류의 파일과 위치를 `invalid_intro`로 알린다. 설치·켜기·실행에는 소개 검사를 요구하지 않는다. 설치본의 잘못된 소개는 없는 것으로 처리한다. 패키지 자체의 경로·링크 검사 규칙은 그대로 적용한다.

공용 작업 `plugins.about`은 `POST /api/plugins`에 `{action:"about",id,source?,sha256?}`로 요청한다. `source`는 배포처 ID나 등록한 주소다. 선택한 목록의 `sha256`도 보내면 현재 판과 다를 때 `source_changed`를 반환한다. 배포처에서는 목록과 해당 소개 파일만 요청하고 꾸러미를 내려받거나 플러그인을 실행하지 않는다. `source`와 해시를 생략하면 꺼진 플러그인도 Host 설치본에서 읽으며 네트워크에 접속하지 않는다. 결과에는 `id`, `about`, receipt와 함께 배포처의 `sourceId`·`sha256` 또는 설치본의 `installationId`가 있다. CLI는 `plugins about <id> [--source <배포처 ID 또는 주소>] --host <origin> [--json]`이며 그림의 `base64`는 출력에서 뺀다.

- `about`은 `{formatVersion:1,id,usage,intro,overview?}`다. 예전 배포처에 해당 파일이 없으면 `about: null`로 성공한다. 접근·통신 실패와 손상된 파일은 오류 코드와 실패 receipt로 구분한다.
- `usage`는 신분증에서 추린 `screens[{id,title,primary}]`, `fileActions[{id,label,extensions,screenId,openByDefault}]`, `timeseriesReaders[{operation,title,extensions,definitionExtension?}]`, `settings[{id,title,description?}]`, `secrets[{id,title,description?,required}]`다. 설정값·기본값과 비밀값은 싣지 않는다.
- `overview`는 마크다운을 선택했을 때만 싣는다. `{source,markdown,images}`에서 `source`는 `overview` 또는 `readme`이고 `markdown`은 원문이다. 그림은 경로마다 한 번만 `{file,mime,base64}`로 싣는다. 같은 바이트가 `intro.images`에 있으면 `{file,introIndex}`로 그 배열의 0부터 시작하는 위치를 가리킨다.
- `intro`는 JSON 소개가 없으면 `null`이고 있으면 `{summary,features,notes,images:[{caption,mime,base64}]}`다. 배포처의 정보는 표시 전용이다. 화면 열기·설정·실행 권한의 근거로 쓰지 않는다.

### 플러그인 배포처 (Plugin sources)

Host는 폴더(Windows UNC 포함) 또는 HTTP(S) 폴더 주소의 `plugins.json`과 꾸러미를 읽는다. 웹 주소 끝에 `/`가 없으면 붙이고, 파일 다운로드 시 HTTP 리디렉트를 따른다. 웹 배포처는 읽기 전용이며 쓰기 확인, [올리기], [배포 제거…]를 제공하지 않는다. 웹 주소에 대한 `plugins publish --to`, `plugins unpublish --from`, `plugins cleanup-bundles --from`, `plugins mirror --to`, `plugins sources create`는 `source_read_only`를 반환한다.

`plugins publish <폴더 또는 GitHub 주소> --to <폴더>`는 스냅샷을 준비하고 정적으로 검증한 뒤 `<id>--<sha256>.litzio-plugin.tgz`를 게시한다. 실행 폴더의 실제 파일과 디렉터리를 그대로 포함하고 `.git`은 제외한다. 실행에 필요한 `node_modules`, 자산·스킬·미리 빌드한 실행 파일·네이티브 모듈·WASM을 원래 상대 경로에 둔다. 배포자는 `target/` 같은 빌드 중간 폴더와 작성용 비밀값을 입력 폴더 밖에 둔다. 배포처 이름은 `--source-name "<이름>"`으로 지정한다. 이름만 바꿔도 목록을 교체한다. 이후 게시에서 옵션을 생략하면 저장한 이름을 유지한다. 게시 Host는 기존 잠금 파일 기반 의존성 준비와 화면 번들을 사용한다. 화면 원본이 있으면 staging에서 다시 번들하고, 미리 번들한 화면만 제출하면 해당 번들을 검증해 담는다. 플러그인별 빌드와 기동은 수행하지 않는다. GitHub 게시에는 기존 커밋·폴더 선택을 사용하며 커밋된 빌드 산출물도 폴더 게시와 같은 규칙으로 담는다. 필요한 빌드 산출물이 빠진 경우에는 빌드한 실행 폴더를 게시한다.

tar.gz의 루트에는 UTF-8 JSON `litzio-bundle.json`과 실행 폴더 `plugin/`이 있다. 꾸러미 설명은 `{formatVersion:1,targetPlatform,minSdkVersion?,minHostVersion?}`이다. 모든 게시 경로에서 플랫폼은 명시한 `--platform`, 네이티브 파일로 추론한 게시 Host의 OS·CPU, 같은 ID의 기존 목록 값, `any` 순서로 정한다. 하위 폴더와 `node_modules`를 포함해 네이티브 확장자(예를 들어 `.pyd`·`.node`)와 PE·ELF·Mach-O 파일 머리를 검사한다. PE는 `MZ` 이후 DOS 헤더의 오프셋이 파일 안의 PE 서명을 가리킬 때 감지한다. 네이티브 파일에 `any`를 지정하면 거부한다. `--min-sdk`와 `--min-host`는 선택적인 최소 버전(세 자리 숫자 버전)이며, 각 옵션을 생략하면 같은 ID의 기존 목록 값을 이어받는다. 적용한 요구 조건은 꾸러미 설명과 목록 항목에 동일하게 기록한다. 플랫폼 지정은 Node/Electron ABI나 외부 라이브러리 호환을 판정하지 않는다.

CLI에서 최소 버전을 낮추려면 값을 명시한다. 기존 최소 버전 필드를 없애는 CLI 옵션은 없으며, 네이티브 파일이 없는 꾸러미의 플랫폼 제한은 `--platform any`로 풀 수 있다.

UTF-8 목록 `plugins.json`은 `{formatVersion:1,name?,plugins:[{id,name,description?,version,file,sha256,targetPlatform,minSdkVersion?,minHostVersion?,icon?}]}`이다. 최상위 `name`은 공백을 제외한 1~160자 표시 이름이며 제어 문자를 허용하지 않는다. 이름이 없는 목록도 형식 버전 1이다. ID마다 현재 항목 하나를 둔다. 버전이 없는 경우 `version`은 null이다. `file`은 배포 폴더의 상대 파일명이며 해시는 압축한 바이트에 대한 소문자 SHA-256이다. 같은 해시의 정상 파일은 재사용하고 새 파일은 목록보다 먼저 올린다. 임시 형제 파일을 rename해 목록을 교체한다. 같은 Host에서 게시·공식 꾸러미 가져오기·배포 제거·다시 지우기는 순서대로 처리한다. 여러 Host에서 같은 폴더의 목록을 동시에 쓰는 것은 지원하지 않는다. 목록 교체를 확인할 수 없으면 실패를 반환하고 목록을 다시 확인하도록 안내한다. `icon`은 신분증의 아이콘 이름이며 화면이 없는 플러그인에도 넣는다. 그림 파일 경로는 넣지 않는다. SHA-256은 목록과 수신한 파일의 바이트 일치를 확인한다. 목록과 꾸러미를 모두 쓸 수 있는 쪽은 둘 다 바꿀 수 있다.

게시 결과는 `entry`, 꾸러미의 `changed`, 선택적인 `sourceName`, 이름 변경 여부 `sourceNameChanged`, 압축 `bytes`, `contents: {fileCount,bytes,largest:[{path,bytes}]}`, `unreferencedBundles`, `unreferencedFiles`, `warnings`와 receipt를 돌려준다. 큰 항목은 최대 5개이며 경로는 꾸러미 내부 상대 경로다. 펼친 크기가 300 MiB 이상이면 경고한다.

`plugins unpublish <ID> --from <배포처 ID 또는 폴더>`는 기타 폴더 배포처의 항목을 게시와 같은 목록 교체 방식으로 뺀다. 화면은 확인한 항목의 해시를 보내며, 항목이 바뀌면 `source_changed`, 항목이 없으면 `plugin_not_listed`, 공식 배포처 ID를 지정하면 `source_official`로 거절한다. 결과는 빠진 `entry`, `unreferencedBundles`, `unreferencedFiles`, receipt다.

`plugins mirror <ID...> --to <배포처 ID 또는 폴더>` 또는 `plugins mirror --all --to <배포처 ID 또는 폴더>`는 빌드의 공식 배포처에서 고른 꾸러미를 기타 폴더 배포처로 가져온다. 공용 작업 `plugins.mirror`의 입력은 `{to,ids}`이며, `ids`는 ID 목록 또는 `"all"`이다. 공식 배포처를 대상으로 지정하면 `source_official`을 반환한다. 적용 시점의 공식 목록을 사용하고, 새 파일은 기존 꾸러미 다운로드·SHA-256 확인 경로로 바이트 그대로 복사한다. 같은 해시의 정상 파일은 재사용한다. 플랫폼과 최소 버전 조건은 항목에 그대로 보존한다. 설치와 재포장은 수행하지 않는다. 선택한 꾸러미를 모두 준비한 뒤 공식 목록의 항목 값으로 대상 목록을 한 번 교체하며, 대상 이름과 선택하지 않은 항목을 보존한다. 목록 교체를 시도하기 전에 실패하면 이번 요청에서 새로 배치했고 기존 목록이 참조하지 않는 파일만 정리한다. 목록 교체를 확인할 수 없으면 새 파일을 보존한다. 결과는 `entries`, `importedIds`, 선택적인 `sourceName`, `unreferencedBundles`, `unreferencedFiles`와 receipt다.

게시는 꾸러미 옆에 `about`을 담은 `<id>--<sha256>.about.json`과 배포처 전체의 `plugins.extensions.json`을 목록 교체 전에 임시 형제 파일로 준비해 각각 교체한다. 같은 꾸러미를 다시 게시해도 두 파일을 만든다. 마크다운이 있어도 형식 버전 1과 JSON 소개를 유지한다. 검증과 게시에서 직렬화한 소개 파일의 2 MiB 한도도 확인한다. OVERVIEW가 있어 한도를 넘으면 소개 오류로 알리고 README 때문에 넘으면 README를 싣지 않는다. 공식 꾸러미 가져오기도 소개 파일이 있는 경우 함께 가져와 검증하고 대상 목록의 확장자 색인을 만든다. 파일이 없는 예전 배포처도 가져올 수 있다. 읽을 때 두 보조 파일에서 모르는 필드는 무시하고 그림의 바이트와 형식을 검사한다. 목록은 8 MiB, 소개 파일은 2 MiB, 색인은 512 KiB를 초과하면 읽기를 중단한다.

색인은 `{formatVersion:1,plugins:[{file,extensions?}]}`로 꾸러미 파일명마다 열 수 있는 확장자를 중복 없이 담는다. 확장자가 없다고 확인한 항목은 `extensions: []`로 적는다. 소개 파일이 없어 확장자를 알 수 없으면 그 행에서만 `extensions`를 생략한다. 같은 꾸러미에 이미 확인한 값이 있으면 유지하고, 다시 게시하거나 가져와 소개 파일이 생기면 빠진 값을 채운다.

`source-show`는 색인을 한 번만 읽고 최대 5초 기다린다. 목록과 파일명 집합이 일치하면 확장자를 아는 항목에만 `extensions`를 붙인다. 색인이 없거나 읽을 수 없거나 목록과 다르면 모든 항목에서 생략하고 이름과 설명으로만 검색할 수 있다. 설치본의 `plugins list`는 신분증에서 같은 방식으로 `extensions`를 구한다.

목록이 갱신되면 게시와 공식 꾸러미 가져오기에서는 새 목록이 가리키지 않는 대상 ID의 꾸러미와 소개 파일을 정리하고, 배포 제거에서는 그 ID의 꾸러미와 소개 파일을 모두 정리하며 색인에서도 뺀다. 같은 ID와 해시 형식의 두 파일명에 일치하는 최상위 일반 파일만 대상으로 한다. 삭제에 실패해도 작업은 성공으로 보고하고 정리하지 못한 대상 파일 수를 `unreferencedBundles`에, 파일 이름 목록을 `unreferencedFiles`에 반환한다.

`plugins cleanup-bundles <파일 이름...> --from <배포처 ID 또는 폴더>`는 앞선 작업에서 남은 파일을 다시 지운다. Host 작업 `plugins.cleanup-bundles`의 입력은 `{source, files}`다. 기타 폴더 배포처에서만 실행하며 파일 이름은 한 개 이상 지정한다. 모든 이름이 위 두 형식과 일치해야 한다. 현재 목록을 읽을 수 없으면 아무것도 지우지 않는다. 현재 목록이 가리키는 꾸러미와 소개 파일은 건너뛰며 이미 없는 파일도 성공으로 본다. 요청한 이름의 최상위 일반 파일만 지우며 다른 파일을 찾아 지우지 않는다. 결과는 `unreferencedBundles`, `unreferencedFiles`, receipt다.

`plugins sources publications <폴더 배포처 ID 또는 경로> --host <origin> [--json]`은 Host에 등록된 폴더 배포처의 ID 또는 절대 경로를 받아 설치본별 게시 상태(`publications`)와 receipt, 대상 Host(`target`)를 JSON으로 출력한다. 카탈로그 설치본은 빈 객체, 원본을 확인할 수 없는 설치본은 `available: false`다. 원본이 있으면 `available: true`와 `env`를, 게시 기록이 있으면 마지막으로 올린 꾸러미의 `sha256`, 현재 배포처에 그 해시가 없는지(`sourceChanged`), 원본 식별자가 달라졌는지(`originChanged`)도 반환한다. 두 값은 독립적으로 계산한다. 등록되지 않은 ID는 `source_not_added`, 등록된 웹 배포처는 `source_read_only`로 거절한다. 쓰기 가능 여부를 검사하거나 게시하지 않는다.

`plugins sources add <폴더 또는 웹 주소>`는 목록을 확인하고 주소와 `sourceId`를 Host 설정에 저장한다. 플러그인 배포처 탭에서 [배포처 추가…]로도 두 주소를 입력할 수 있다. `sources list`는 `sources: [{sourceId,path,name?,official?}]`를 반환한다. `sources show <ID 또는 주소>`는 `{sourceId,name?,official?,formatVersion,plugins}`를 반환하며 각 항목에 `compatible`, 호환되지 않으면 `code`·`error`를 더한다. `sources remove <ID 또는 주소>`는 저장한 주소를 제거하고 설치본은 계속 작동한다. 같은 주소를 다시 추가하면 같은 ID가 할당된다. 웹 배포처는 정규화한 폴더 URL을 저장한다. 폴더 배포처는 Host가 해석한 실제 경로를 저장하므로, Windows의 연결된 네트워크 드라이브 문자 경로와 UNC 경로는 한 배포처가 된다. 드라이브 문자는 Host 프로세스의 사용자 세션에 연결돼 있어야 보인다. 추가·제거는 `{source:{sourceId,path,name?}}`를 반환한다. 등록 때 읽은 이름은 주소와 함께 저장하고, 조회에서는 현재 목록의 이름을 반환한다. 등록 목록과 카탈로그를 읽는 동안 적용 작업의 종료를 기다리지 않는다. 모든 작업 결과에 receipt가 있다.

`plugins install <플러그인 ID> --source <ID 또는 주소> [--sha256 <해시>] [--replace]`는 목록과 대상 플랫폼·최소 버전을 확인하고, 적용 대상으로 확인한 해시를 넘긴 경우 현재 항목과 대조한다. 꾸러미 파일명은 플러그인 ID와 해시에 고정된 상대 파일명 한 개다. 꾸러미를 Host 전용 staging으로 복사하거나 다운로드하고 SHA-256을 확인한 뒤 tar를 푼다. tar는 루트 설명 파일과 `plugin/`의 일반 파일·디렉터리를 허용한다. 절대 경로, 상위 경로, 링크, 중복 경로 또는 배치 범위 밖 항목을 거부한다. 목록과 꾸러미의 요구 조건 및 manifest의 ID·버전을 대조한다. 수신 Host는 배포처에서 준비된 꾸러미를 받아 기존 검증·등록·신뢰·활성 작업을 수행한다. npm 설치나 GitHub 계정·토큰 없이 적용할 수 있다. 같은 ID가 다른 출처에 등록돼 있으면 기본 설치를 거절하고 `--replace` 사용법을 안내한다. 로컬 또는 GitHub에서 등록·설치할 때도 배포처에서 설치한 같은 ID를 자동 교체하지 않는다. 배포처 추가 자체는 신뢰 기록을 쓰지 않는다.

[배포처 것으로 받기]로 확인하거나 CLI에서 `--replace`(공용 작업 입력 `replace: true`)를 명시하면, 같은 ID의 로컬·GitHub·다른 배포처 등록을 선택한 배포처로 전환한다. 화면은 사용자가 확인한 꾸러미의 `sha256`을 함께 보내 목록이 바뀌면 적용을 거절한다. 전환 요청은 새 출처에 대한 명시적 신뢰이며, [ADR-0020](../adr/0020-plugin-architecture.md#2026-11-09-신뢰-단위-개정-1379)에 따라 성공 시 새 registrationId에 신뢰를 기록한다. 업데이트와 같은 후보 검증·전환을 사용하고 켜짐 상태·설정·비밀값·Host 저장소·데이터 폴더를 보존한다. 준비나 적용에 실패하면 기존 등록과 실행본을 계속 쓴다. 이미 같은 배포처로 등록된 경우에는 [업데이트]를 사용한다.

배포처 설치 등록은 `sourceId`, 적용 꾸러미 파일명·해시·버전과 요구 조건을 고정한다. 기존 실행본 digest는 설치본 파일 변경을 감지한다. `plugins list`에는 `source: {kind:"catalog",sourceId}`와 적용 꾸러미의 `catalogSha256`을 반환한다. 플러그인 사이드바와 배포처 관리 목록은 적용 해시와 현재 목록 해시를 비교해 같은 표시 버전의 새 내용도 구분한다. `check-updates`는 같은 배포처의 같은 ID에서 해시 차이로 `available`을 정하고 `sourceSha256`을 함께 반환한다. 웹 배포처는 확인할 때 목록만 읽고 실제 적용에서 꾸러미를 다운로드한다. `update`는 현재 항목으로 후보를 만들고, `reload`([다시 설치])는 고정한 적용 꾸러미를 배포처에서 다시 받는다. 해당 꾸러미가 없으면 기존 설치본을 유지하고 `bundle_missing`을 반환한다. 현재 목록에 같은 ID의 다른 해시가 있으면 `reason: "version-unlisted"`로 업데이트를 안내하고, ID가 빠졌으면 `reason: "plugin-unlisted"`로 설치본을 계속 쓸 수 있다고 안내한다. 로컬·GitHub 출처와 같은 후보 전환에서 새 실행본과 화면 코드를 함께 제공한다. 배포처 연결·검증·후보 준비에 실패하면 기존 설치본을 계속 쓴다. 업데이트는 기존 등록 신뢰·켜짐 상태·설정·비밀값을 유지한다. 배포처 등록의 확인·갱신에는 manifest의 GitHub 주소를 사용하지 않는다.

공유 I/O는 목록·파일 접근 15초, 복사·다운로드 무진행 30초에 오류를 반환한다. 폴더 밖·권한 거부, 목록 손상·없음, 꾸러미 없음·해시 불일치, 플랫폼이나 최소 버전 불일치는 `code`와 `error`로 구별한다. 게시·설치·갱신·다시 읽기는 기존 `applyProgress`에 확인·다운로드/게시 바이트·설치본 교체·필요한 기동을 기록한다. 배포처 적용의 `sourceId`와 플러그인 ID로 설정을 다시 열어도 같은 행에 단계를 표시한다. 알려진 적용 실패는 `code`로 안내 문구를 선택한다. CLI는 사람이 실행할 때 stderr로 진행을 관찰하며 `--json`은 최종 결과만 반환한다.

`plugins publish --installed <ID> --to <배포처 ID 또는 폴더>`는 등록이 가리키는 출처를 기존 staging과 게시 절차로 준비한다. GitHub에서 적용한 등록은 기록된 커밋과 플러그인 폴더를 사용한다. 로컬 등록은 현재 원본 폴더를 사용하며 같은 ID를 확인한다. 설치본에서 파일을 읽어 게시하지 않는다. 배포처에서 받은 등록에는 이 게시 작업을 제공하지 않는다. 공식 꾸러미 가져오기는 공식 목록을 원본으로 하는 별도 작업이다.

플러그인 배포처 탭은 선택한 배포처에 있는 항목만 표시한다. 목록과 게시 상태는 별도로 요청하므로 원본 확인이 끝나기 전에도 목록을 볼 수 있다. 폴더 배포처를 선택하면 Host가 임시 형제 파일을 생성·삭제해 쓰기 가능을 비동기로 확인한다. 쓰기 가능한 폴더의 [내 플러그인 올리기…]에서 [새로 올리기]와 [내 PC가 최신]인 항목만 하나 이상 또는 모두 골라 순서대로 올린다. [새로 올리기]는 게시할 원본이 있고 배포처 목록에 없는 항목이다. [양쪽 모두 바뀜]과 [비교할 기록 없음]은 각 행의 [맞추기…]에서 방향을 정한다. [배포처가 최신]인 판을 내 것으로 덮어쓰려면 CLI 게시 명령을 쓴다. 배포처에서 설치했거나 원본 변경을 확인할 수 없는 항목은 올리기 창에서 제외한다. 현재 목록에 있는 행은 확인을 거쳐 배포에서 뺄 수 있다. 로컬 원본의 최상위에서 이름이 대소문자 구분 없이 `.env`로 시작하는 일반 파일의 이름을 보여 주고 계속할지 묻는다. 디렉터리 목록에서 파일이나 폴더로 판별되지 않은 후보만 `lstat`으로 확인해 OneDrive의 일반 파일은 포함하고 실제 링크는 제외한다. Host는 실제 staging의 파일 이름이 확인한 것과 달라지면 게시를 거절한다. 기존 CLI의 원본 폴더 게시와 마찬가지로 작성용 비밀값은 원본 밖에 둔다.

게시 성공 시 등록에 배포처별 꾸러미 해시와 출처 식별자를 기록한다. GitHub 출처 식별자는 저장소·폴더·커밋을, 로컬 출처 식별자는 원본 폴더와 포장 전 내용 digest를 반영한다. 배포처에 항목과 게시 기록이 모두 있는 GitHub 설치본은 적용한 커밋에 접근할 수 있는지 확인한다. 같은 저장소·커밋은 한 조회에서 한 번만 요청한다. 브랜치나 릴리스의 새 내용은 [업데이트 확인]에서 다룬다. 원본을 읽을 수 없거나 커밋 조회가 실패하면 [원본을 확인하지 못함]을 표시한다.

| 마지막 게시 이후 | 상태 | 쓰기 가능한 폴더의 기본 동작 |
| --- | --- | --- |
| 두 값 모두 일치 | 최신 | 없음 |
| 원본만 변경 | 내 PC가 최신 | 올리기 |
| 배포처만 변경 | 배포처가 최신 | 받기… |
| 양쪽 변경 | 양쪽 모두 바뀜 | 맞추기… |
| 게시 기록 없음 | 비교할 기록 없음 | 맞추기… |

표는 원본 폴더나 GitHub에서 설치했고 배포처 꾸러미가 호환되는 경우에 적용한다. 읽기 전용에서는 올리기를 제공하지 않으며 맞추기 대신 받기만 제공한다. 웹 배포처에는 게시 기록을 요청하지 않는다. 이전 Host가 배포처 해시가 다를 때 원본 비교 여부를 구별하지 못하면 화면은 원본을 확인하지 못했다고 알린다. 배포처에서 설치한 플러그인은 적용 꾸러미와 같은 해시면 [설치됨], 같은 배포처의 다른 해시면 [업데이트 있음]을 표시한다. 다른 배포처의 호환 항목으로 바꿀 때는 [받기…]를 쓴다. 버전은 표시용이며 목록 파일 형식은 같다.

`plugins sources create <폴더> --name <이름>`은 지정한 빈 폴더에 명명된 목록을 만든 뒤 Host에 등록한다. 기타 배포처의 배포처 추가에서 빈 폴더를 입력하면 이름을 받고 이 작업을 실행한다.

플러그인 배포처 탭을 다시 열어 진행 중인 배포처로 자동 이동하면, 적용이 끝난 뒤에도 그 배포처를 선택한 상태에서 결과를 볼 수 있다.

#### 빌드에 포함하는 기본 배포처

패키저는 [브랜드 설정](../guides/branding.md)의 `brand.defaultPluginSource`에 절대 폴더 경로 또는 HTTP(S) 폴더 주소 하나를 넣을 수 있다. Litzio 기본값은 `https://github.com/litzio/plugins/releases/latest/download/`다. Host는 빌드에 포함된 주소를 정규화해 ID를 정하고, `plugins sources list`와 `show`의 공식 배포처 결과에 `official: true`를 담는다. 시작과 등록 목록 조회 자체는 배포처에 접속하지 않는다. daemon은 시작 15초 뒤 별도로 새 내용을 확인한다. 카탈로그 조회와 적용은 선택한 주소를 사용한다.

공식 배포처는 빌드에서 결정하고 Host의 저장된 배포처 목록과 별도로 제공한다. 저장 목록에 정규화한 주소가 같은 항목이 있으면 조회할 때 공식 항목 하나만 표시하고 파일은 그대로 둔다. 사용자 작업으로 저장 파일을 다시 쓸 때 해당 항목을 제외한다. 공식 폴더를 열거나 같은 폴더를 추가하는지 확인할 때는 Host가 해석한 실제 경로를 사용한다. `plugins sources remove`로 공식 ID나 주소를 지정하면 `source_official`로 실패한다. 같은 주소를 기타 배포처로 추가할 때도 같은 코드가 돌아온다. `plugins install <플러그인 ID> --source <공식 ID>`는 기존 배포처 설치 작업을 사용한다.

사이드바의 공식 배포처 묶음은 미설치 항목만 표시한다. 빌드 값이 없으면 이 묶음을 숨긴다. 설치·업데이트·다시 설치와 다른 출처에서 받은 플러그인의 [공식 배포처 것으로 받기…]는 상세에서 한다. 읽기 실패와 재시도는 해당 묶음에, 주소와 복사는 배포처 관리 탭에 둔다. 공식 배포처 관리와 게시는 제공하지 않는다. GitHub와 로컬 폴더 직접 추가는 사이드바의 더 보기에서 연다.

### GitHub 출처

Windows HTTP Host의 GitHub 요청, Node 처리 코드와 의존성 설치 npm은 [Host의 Windows TLS 계약](http-host-v1.md#windows-outbound-tls-trust)에 따라 Node 기본 CA와 Windows 인증서 저장소를 함께 사용한다.

플러그인 사이드바의 [GitHub에서 추가…]와 `plugins register <github 주소> [--track release|branch]`는 폴더 등록과 같이 비활성으로 등록하고, `plugins install <github 주소> [--track …]`은 등록·신뢰·활성을 한 작업으로 한다. 공개 저장소를 지원한다. 저장소·참조·폴더를 찾을 수 없으면 출처 오류를 낸다. `plugins source-plugins <github 주소>`는 폴더별 `{path, source, id, name, version, release, branch}`를 돌려준다. `release`·`branch`는 그 추적으로 설치할 수 있는지다. `/tree/<ref>/<폴더>` 주소가 플러그인 폴더면 설치와 같이 Release 태그와 브랜치의 tree를 각각 직접 확인하고 manifest를 검증한다(목록이 잘려도, Release에만 남은 폴더도 답한다). manifest가 깨졌으면 그 이유를 오류로 돌려준다. 저장소 주소와 상위 폴더 주소는 루트에 manifest가 있어도 주소의 브랜치 또는 기본 브랜치에서 `litzio-plugin.json`이 있는 폴더(루트 포함, `node_modules` 제외)를 최대 50개 찾는다. `source`는 ref·폴더의 각 구성 요소를 인코딩한 주소라 그대로 등록·설치에 쓸 수 있다.

GitHub 추가 창에서 여러 플러그인을 선택할 수 있다. 목록에 하나만 있고 그 ID가 미등록이면 자동 선택한다. 검색 결과에서 이미 등록된 ID는 설치됨으로 표시하고 선택을 막는다. 첫 선택의 기본 추적은 릴리스가 있으면 릴리스, 없으면 브랜치다. 공통 추적을 고르면 각 플러그인에 적용하고, 해당 추적을 지원하지 않는 항목은 그 항목에서 지원하는 추적으로 등록한다. 주소를 고치면 이전 결과와 선택을 비운다. [추가]는 선택한 순서대로 기존 Host 등록 작업을 하나씩 호출하고 실패 뒤에도 계속한다. 실행 중에는 항목별 진행과 결과를 보여 주고, 끝나면 실패한 항목과 이유만 남긴다.

폴더는 한 경로로 정한다. 주소가 플러그인 폴더면 저장소 목록 없이 선택한 추적 대상(Release 태그 또는 브랜치)의 tree에서 그 폴더의 `litzio-plugin.json`을 직접 확인한다. 그래서 최신 Release에만 남은 폴더도 `release`로 설치되고, 큰 저장소에서도 폴더 주소는 동작한다. 주소가 저장소·상위 폴더일 때만 주소의 브랜치(없으면 기본 브랜치) 재귀 목록에서 그 아래 플러그인 폴더를 찾는다. 하나면 그것을 쓰고, 여럿이면 설치는 failure와 `plugins[].source` 목록을 돌려준다. GitHub가 재귀 목록을 잘라 보내거나(`truncated`) manifest가 50개를 넘으면 유일한 폴더를 판단할 수 없으므로 정확한 폴더 주소를 쓰라는 오류다.

추적 방식은 등록마다 `release`(GitHub 최신 정식 Release; 초안·프리릴리스·태그만 있는 것은 세지 않는다) 또는 `branch`(주소의 ref, 없으면 기본 브랜치 HEAD)다. 지정하지 않으면 그 플러그인 폴더를 담은 정식 Release가 있을 때 `release`, 없으면 `branch`다. `/tree/<ref>/<폴더>`의 ref와 폴더 경계는 GitHub에 ref로 존재하는 가장 짧은 앞부분으로 정한다.

새 버전은 추적 대상 커밋에서 **그 플러그인 폴더의 Git tree SHA**가 등록의 값과 다를 때만이다. 같은 저장소의 다른 플러그인 폴더 변경이나 Release는 새 버전이 아니다. 원격 manifest의 `version`은 `sourceVersion`으로 보이며 순서는 비교하지 않는다. 확인 결과는 로컬과 같은 모양에 실제 추적 방식 `track`을 더한다.

적용은 대상 커밋의 tarball을 받아 그 폴더만 등록 파일 옆 Host 전용 staging에 풀고(링크 항목은 거부), staging의 설명서를 검증한다. 검증을 통과하면 의존성을 준비한 뒤 로컬 폴더와 같은 복사·검증·전환 경로를 쓴다. 폴더에 `node_modules`가 있으면 npm을 건너뛴다. `package.json`에 의존성이 있고 `package-lock.json`(또는 `npm-shrinkwrap.json`)이 있으면 앱에 실은 npm으로 `npm ci --ignore-scripts --omit=optional`을 실행한다. 의존성이 있는데 lockfile이 없으면 거부한다. 레지스트리 접속 실패는 npm 오류 코드와 함께 알린다. staging은 성공·실패 모두 지운다. 받기·npm·검증·기동이 실패하면 기존 판이 계속 작업을 받는다. 같은 등록의 업데이트는 등록에 저장한 같은 저장소·폴더에서만 받으므로 신뢰를 다시 묻지 않고 설정·비밀값·켜짐 상태를 유지한다. 되돌리기는 없다. `reload`는 등록에 기록한 커밋을 다시 받아 같은 내용을 다시 적용한다.

설치 때 해석한 저장소(owner/repo)·주소의 ref·폴더·추적 방식을 등록에 고정하고, 확인·업데이트는 주소를 다시 해석하지 않고 이 고정값을 쓴다. 등록 기록은 이 값과 원래 주소, 적용한 커밋·tree SHA를 둔다. 로컬 및 GitHub 등록을 조회할 때 `plugins list`는 각각 `source: {kind:"local"}`과 `{kind:"github", url, path?, track?, local}`을 반환한다. 로컬 원본 경로는 내보내지 않는다. 설정 목록은 버전 옆에 `로컬 폴더` 또는 `GitHub <owner>/<repo>/<폴더> · 릴리스|브랜치`를 보인다.

GitHub에서 등록·설치·업데이트를 적용할 때 Host는 실제 작업 순서인 출처 확인, 내려받기와 압축 풀기, 필요한 의존성 설치, 설치본 준비와 교체, 필요한 다시 시작을 기록한다. 내려받기는 지금까지 받은 바이트를 집계하고 응답 본문의 전체 바이트 수가 확인될 때 함께 제공한다. 관리 큐의 순서와 적용 결과는 기존 공용 작업이 결정한다. 사이드바와 상세는 기존 목록 조회 `GET /api/plugins?progress=1`의 `applyProgress`에서 진행 중인 작업과 최근 실패의 단계·사유를 다시 읽는다. Host는 최근 32건만 메모리에 둔다. 성공한 적용은 화면의 진행 표시를 닫는다. 사람이 실행한 `plugins install <github 주소>`와 `plugins update <id>`는 요청의 `observationId`로 같은 조회의 작업을 찾아 실행한 단계마다 표준 오류에 한 줄씩 출력한다. `--json`은 작업의 기존 최종 JSON과 종료 코드를 제공한다.

플러그인 사이드바의 직접 추가와 배포처 적용은 [비루프백 HTTP Host](http-host-v1.md)에서도 UUID 형식의 `observationId`를 생성해 요청과 진행 상태를 연결한다.

GitHub 업데이트를 받으려면 [GitHub에서 추가…] 또는 `plugins install <GitHub 주소>`로 직접 추가한다. 폴더로 추가한 플러그인의 설치본 manifest에 `repository`가 있으면 `plugins list`가 `hasRepository: true`를 함께 반환한다. 설정 목록은 이때만 로컬 폴더 표시 아래에 원본 폴더에서 업데이트하며 GitHub를 따르려면 GitHub에서 추가하라고 안내한다.

Host는 GitHub 요청이 필요한 작업마다 `GH_TOKEN`, `GITHUB_TOKEN`, `gh auth token --hostname github.com` 순서로 기존 인증 정보를 한 번 확인한다. GitHub CLI가 없거나 시간 제한 안에 토큰을 얻지 못하면 비로그인으로 요청한다. 토큰은 작업 수명 동안 Host의 `https://api.github.com` 요청에만 쓰며, tarball의 `codeload.github.com` 이동을 포함해 다른 origin으로 전달하지 않는다. Host는 토큰을 저장하지 않으며 로그·오류·공개 작업 결과·receipt·화면·비서 도구 결과에도 내보내지 않는다. 플러그인과 의존성 설치 프로세스는 `GH_TOKEN`과 `GITHUB_TOKEN`을 상속하지 않는다. 토큰을 사용한 요청이 401이면 인증 정보를 확인하라는 오류를 돌려준다.

요청 한도 오류는 GitHub가 제공한 `X-RateLimit-Reset` 또는 `Retry-After`를 Host의 로컬 시각으로 알려 준다. 비로그인 요청에는 GitHub CLI 로그인 또는 `GH_TOKEN`으로 한도를 늘릴 수 있다는 안내를 더한다. 플러그인 작업 탭에서는 이 안내를 hover와 키보드 focus로 볼 수 있다.

시험·격리 Host는 `LITZIO_GITHUB_API_URL`로 GitHub API 주소를 바꿀 수 있다. 기본 GitHub API origin 이외에는 PC의 인증 정보를 사용하지 않는다.

Node child의 crash·RPC timeout·dispose 실패는 해당 plugin에 한정한다. 비활성화는 새 요청을 차단한 뒤 이미 접수한 호출과 status 관찰을 drain하고 dispose한다. 종료는 모든 child를 닫으며 하나의 실패로 다른 child 정리를 건너뛰지 않는다. 실패한 후보와 제거한 등록의 복사본은 정리한다. Host는 시작 시 정상적으로 읽고 형식을 검증한 등록 파일을 기준으로 전용 저장소의 미등록 복사본을 정리한다. 등록이 가리키는 설치본과 원본은 실제 경로로 비교하며, 그 경로와 상위·하위 경로를 보존한다. 등록 파일이 없으면 시작 시 복사본을 보존한다. 등록 파일을 읽을 수 없거나 형식이 잘못되면 해당 Host의 플러그인 서비스를 중지한 상태로 두며, 문서 기능과 비서는 계속 사용할 수 있다. 플러그인 활성화, 등록 쓰기, 설치·제거, 미등록 설치본과 스킬 정리를 건너뛴다. 플러그인 관리 화면과 CLI는 Host 데이터 폴더의 정상 `plugins.json`을 복원한 뒤 Host를 다시 시작하도록 안내한다. 관리 작업은 실패 receipt를 반환한다. 제거 후에도 사용자 출처 폴더는 남으며, Host 제작 폴더에 둔 소스는 Desktop 기타 배포처의 [플러그인 폴더 열기](desktop-distribution-v1.md#plugin-source-folder-1928)로 열어 직접 정리할 수 있다. 화면/daemon/문서의 수명을 섞지 않는다.

Host 설치본이 없는 구형 등록은 꺼진 상태와 원본 폴더에서 다시 추가하라는 오류로 표시한다. 이전에 앱에 포함됐던 플러그인의 등록도 같은 방식으로 표시하며, Host 시작 시 등록 파일을 다시 쓰지 않는다. 원본 폴더를 다시 추가하고 처음 켤 때 새 등록의 신뢰를 확인한다.

일반 호출 RPC는 10초 한계다. Host의 이벤트 루프가 멈춰 응답을 받을 수 없던 시간은 한계에 넣지 않으며, 멈춘 사이 도착한 응답을 먼저 처리한다. 장기 작업 상태·진행 조회는 플러그인이 소유한다.

## 호출자에게 전달하는 실패 (#1634)

처리 코드가 호출자가 고칠 수 있는 잘못을 발견하면 공개 SDK의 명시적 오류를 쓴다. 안정된 code는 영문자로 시작하는 영숫자·밑줄·점·하이픈 1–64자다.

```js
import { PluginPublicError } from "@litzio/plugin-sdk";
throw new PluginPublicError("invalid_group", "Use a group ID from list-groups, not a page number.");
```

message는 무엇이 잘못됐는지, 무엇을 넣어야 하는지, 유효한 값은 어디서 얻는지 설명한다. secret·내부 경로·스택·원본 외부 오류 응답은 넣지 않는다. 제작 안내에 이 예를 제공하며, 정상 인사말 scaffold에 오류 예제를 추가하지 않는다.

child는 invoke에서 이 클래스의 인스턴스만 code/message로 직렬화한다. Host는 code 형식을 확인하고 등록된 해당 plugin의 secret literal을 code에서 발견하면 일반 실패로 되돌린다. message는 기존 secret 마스킹을 먼저 적용한 뒤 Unicode Cc/Cf/Cs/Zl/Zp를 제거하고 앞뒤 공백을 정리한다. 정리 후에도 secret을 가리고 최대 1024 Unicode code point로 자른다. 빈 문구·잘못된 code는 일반 실패로 되돌린다. 인코딩·분할된 secret의 모든 변형을 탐지한다는 보장은 없다. 명시적 공개 오류에도 내부 정보가 없도록 작성자가 책임진다.

HTTP·CLI JSON·비서 도구는 기존 `{errorKind,error,receipt}`를 유지하며 `{code,message}`를 덧붙인다. error에도 같은 안전한 message를 넣는다. 화면 invoke는 Error.message와 code, errorKind, inputIssues, receipt를 제공한다. 문구는 HTML로 해석하지 않고 텍스트로 표시한다. CLI 사람용 실패는 `code: message`를 출력하며 실패 종료 코드 1을 유지한다. 공개 write 실패의 receipt outcome은 여전히 uncertain이므로 자동 재실행하지 않는다.

입력 schema 거부는 handler 실행 전에 `{errorKind:"invalid_input",error,inputIssues:[{path,reason}],receipt}`를 반환한다. receipt는 요청 ID·operation·version·scope와 outcome refused를 담는다. 진단은 처음 8개이며 JSON Pointer 경로와 필수 누락·타입·허용 값·형식 등 이유를 제공한다. 입력 값·Ajv params·schema literal은 반환하지 않는다. 유효한 타입·값·형식은 공개 operation schema에서 확인한다. 동적 객체 키는 `*`로 가리고 경로도 secret 마스킹·문자 정리를 적용한다.

### 일반 실패와 공개 오류의 보호

[ADR-0020](../adr/0020-plugin-architecture.md)의 secret 보호에 따라 argv·로그·비서 결과·화면에 PAT를 남기지 않으며, 외부 API 오류 응답은 Host에서 정리한다. 명시적 공개 오류만 정리된 예외 문구를 전달한다.

표식 없는 예외·출력 schema 불일치·프로세스 종료에는 Host가 `Plugin operation failed. Check plugin settings and the target.`를, RPC timeout에는 `Operation timed out. Check the service connection.`를 반환한다. 일반 write 실패 안내에는 `Check the target before retrying a write.`를 덧붙인다. `PluginOperationError(kind)`에는 auth/forbidden/not_found/unavailable 등 kind에 따라 Host 고정 문구를 사용한다. 비활성·미등록은 `Operation unavailable or plugin disabled`, 불러올 때 확인한 artifact 변경·미신뢰는 `Artifact changed; reload the plugin`으로 거부한다. 전용 비서 도구는 admission 거부 시 unavailable/forbidden을 안내한다. 비서 결과는 failed를 unavailable로, refused outcome을 failure로 정규화하며 code/message/inputIssues를 보존한다.

## 제작과 설치

기본 scaffold에는 화면이 있다. 화면 없이 제작하려면 신분증에서 `screen`을 빼고 화면 파일을 제외한다. 예를 들어 인사말 예제의 공개 작업은 그대로 CLI로 호출할 수 있다.

CLI `plugins scaffold [directory] --id <id> --template greet|screen|chart`, `validate`, `dependencies`, `bundle`, `install`, `list`, `register`, `source-plugins`, `sources`, `publish`, `unpublish`, `cleanup-bundles`, `mirror`, `trust`, `enable`, `disable`, `reload`, `check-screen`, `check-updates`, `update`, `unregister`, `settings`, secret 상태/삭제는 공용 Host 작업이다. 명시적 --host를 사용한다. `screen`은 작업 하나를 불러오는 최소 예제이고 `chart`는 측정값을 그래프와 표로 보여 준다. query/file 제작 템플릿은 없다. 공개 작업 호출은 `operation invoke <id> --input <json-file> --host <origin> --json`이다. 승인되고 셸·네트워크 및 CLI guard가 허용하는 비서는 공개 쓰기 작업도 CLI로 실행할 수 있다. 전용 `invoke_plugin_operation` 도구는 assistant:true 읽기·healthCheck만 제공하며 쓰기를 허용하지 않는다. 비서는 플러그인을 만들거나 고치기 전에 [제작 스킬](main-agent-v1.md#제작-스킬)의 진입 파일과 작업에 필요한 참조를 읽는다. 이름은 플러그인 기여 스킬의 `litzio-plugin-` 접두사 밖에 둔다.

`litzio plugins check-screen <plugin> [--screen <screen>] [--file <path>] [--capture <path.png>] --host <origin> --json`은 [Host 작업 `plugins.check-screen` v1](http-host-v1.md#plugin-screen-check-2546)으로 사용자 창에서 [화면을 확인](plugin-screens-v1.md#화면-확인-2546)한다. 화면 ID 기본값은 `main`이다. `--file`에는 열린 폴더와 관계없이 대상 Host에서 접근할 수 있는 기존 파일의 절대 경로를 준다. 확인한 revision, 준비 상태와 오류를 반환한다. `--capture`를 주면 CLI가 PNG를 저장하고 경로·크기·테마 또는 저장하지 못한 이유를 함께 반환한다.

loopback(127.* 또는 ::1) HTTP Host는 listen 완료 후 해당 listener의 정규화된 origin을 비서 child의 `LITZIO_HOST_ORIGIN`으로 전달한다. 비서는 이를 `--host`에 명시한다. CLI의 필수 주소 검증·실패 시 재실행 금지는 유지한다. origin이 없는 환경에서는 부모의 값을 상속하지 않으며 주소가 없다고 보고하고 중단한다. 연결 수명은 [비서 계약](main-agent-v1.md)을 따른다.

비서 CLI의 자동 주소 전달은 기존 HTTP 허용 목록을 바꾸지 않는다. non-loopback·wildcard·IPv4-mapped IPv6 bind에는 주소를 전달하지 않는다. 이 개발/검사용 구성에서는 자동 주소를 필요로 하는 비서의 Host 대상 CLI 호출만 주소 없음으로 분명히 실패하며, public-origin이나 다른 loopback 주소를 추측하지 않는다. 수동으로 명시한 CLI --host와 기존 HTTP 허용 판정은 유지한다.

제작 폴더 안의 artifact는 설정된 경로와 scaffold가 반환한 canonical 경로 모두로 validate/install/dependencies/bundle할 수 있다. 경로가 허용된 제작 폴더 아래인지 확인한 뒤 Windows 8.3 이름·부모 alias를 canonical 경로로 해석하고, 고정 root 및 요청 쓰기 범위를 다시 검사한다. alias가 범위 밖을 가리키거나 root가 바뀌면 거부한다. validate/install의 디렉터리 단계 거부는 `file:"artifact directory"`, `path:"directory"`와 접근 범위·존재·권한·root/link 조건을 설명하는 안전한 진단을 반환하며 OS 오류의 절대 경로를 노출하지 않는다.

Host 진입 파일의 문법 오류에는 manifest의 진입 파일 경로와 종류 `JavaScript syntax error`를 반환한다. JSON 파일의 문법 오류 종류는 `JSON syntax error`다.

npm은 앱에 실은 압축 파일에서 필요할 때 준비한다. 의존성 설치는 lifecycle scripts/native build를 실행하지 않는다. esbuild와 공개 SDK를 배포물에 싣고 artifact 밖 Host runtime에서 SDK를 제공한다. 외부 plugin이 checkout/private 모듈을 import하지 못하게 한다. 출처 복사에서 `.git`은 제외하고 실제 파일로 준비된 `node_modules`는 로컬 번들과 Node 런타임 import를 위해 포함한다. 링크는 거부한다. 의존성이 준비되어 있으면 설치본에서 번들하며, 의존성 폴더 없이 배포한 패키지는 동봉한 번들을 사용한다. `plugins bundle`과 설치본·검증의 화면 컴파일은 압축(inline sourcemap 없음)·`module`/`production` 조건·`.css` 문자열 import와 32 MiB 상한을 사용한다([화면 실행](plugin-screens-v1.md#화면-실행)). 로컬 폴더의 설치·다시 읽기는 네트워크에서 패키지를 내려받지 않는다. GitHub 출처는 lockfile로 의존성을 준비한다([GitHub 출처](#github-출처)). 레지스트리·프록시는 제작 중 의존성 설치에서 기존 npm 설정을 사용한다. npm 캐시·로그는 명령줄 인자로 Host 데이터 폴더의 `plugin-npm` 아래에 두어 프로젝트·사용자 npmrc보다 우선한다.

## 검증 경계

검증 명령과 통과 조건은 [플러그인 실행 검증](../test/README.md#플러그인-실행-검증)을 따른다.

SDK는 manifest·schema 경계를, Host 단위 검사는 process·drain·crash·timeout·설정·secret·스킬·신뢰·reload·출력 경계를 보호한다. HTTP/Vite는 같은 작업의 transport와 UI를, packaged 외부 SDK helper는 checkout 없는 SDK resolve·설치·npm·bundle·receipt를 검사한다. 화면의 공식 새 문서 저장은 [화면 계약](plugin-screens-v1.md)을 따른다. fixture/localhost 통과를 실제 원격 PC·사내 서비스·실제 계정 수락으로 표현하지 않는다.

긴 처리는 plugin process에서 접수 후 진행하며 화면은 짧은 호출로 상태를 조회할 수 있다. 비서·CLI도 같은 상태를 알아야 하면 assistant:true 공개 읽기 operation으로 진행/결과를 선언한다. status()의 {available,message}와 작업 기록은 별개다. 호출 한계는 10초이며 장기 작업 상태는 플러그인이 소유한다. 실제 제작의 초기 단일 호출 timeout과 후속 접수/조회 시험은 [3단계 기록](../reviews/plugin-screen-code-1592.md#3단계-협의-절차와-제작-시험)을 따른다.

제작 안내는 상태 조회의 `{id,state,message,result?}` 관례를 제공한다. 이 관례는 [`status` 짝](#업무-흐름-단계-2379)으로 선언된 상태 작업에서는 필수이며 SDK가 그 출력 schema를 검사한다. state는 queued/running/succeeded/failed/cancelled/not_found이며 not_found는 조회 기록이 없다는 뜻으로, 쓰기가 없었다는 증거가 아니다. 업무 id는 화면 invoke가 반환하는 result 안에 넣는다. 상태·취소·재시작 복구는 플러그인 소유이며 공용 상태 파일 형식이나 job 엔진을 만들지 않는다. 기존 문서의 지원 의미 부분 편집은 inspect → revision 조건의 한 작업짜리 apply-batch JSON → 다시 inspect로 결과 revision을 확인한다. 제한 권한의 쓰기 CLI guard는 그대로 적용한다.

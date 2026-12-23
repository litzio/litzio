# ADR-0009: 사이드바에 여러 폴더 열기

- Status: Accepted
- Last verified: 2026-12-18 — 시험용 Codex·Copilot ACP로 위치 후보와 변경 기록·사후 검토를, 브라우저로 전체 접근의 파일 선택을 확인했다.
- Authority: product and architectural decision under [AGENTS.md](../../AGENTS.md). Related: [#235](https://github.com/litzio/litzio/issues/235), [ADR-0005](0005-http-host.md) (#186).
- Decision date: 2026-10-23

## Context

결정 시점의 사이드바는 `Open folder…`로 고른 폴더 하나만 보여 준다. 다른 위치의 문서를 함께 다루려면 폴더를 번갈아 다시 열어야 하고, 새로고침하면 그 폴더도 사라진다(#235).

기존 계약은 이 폴더를 "Browser 페이지 상태일 뿐 Workspace가 아니다"라고 정하고, Workspace persistence·project concept·`.litzio/` 설정을 non-goal로 두었다. ADR-0005는 HTTP Root가 접근 경계일 뿐 사이드바 폴더나 Workspace가 아니며, Open Folder가 한 번에 허용 Root나 그 하위 하나를 고른다고 정했다.

사이드바 폴더 목록은 Host가 기억하지 않는다. Editor가 매 요청에 `root`를 보내고 Host가 매번 검증한다. 따라서 여러 폴더를 동시에 여는 것은 Host 상태나 문서 의미 없이 Editor 상태만으로 표현할 수 있다. 바뀌는 것은 "폴더 하나"를 전제로 한 Editor의 문서별 폴더 맥락과 기존 문서의 non-goal 경계다.

## Decision

The overlapping-root and unconditional append decisions in section 1 are superseded by the
[2026-10-29 amendment](#amendment-2026-10-29-non-overlapping-roots-702).
The original 2026-10-23 decision below is retained. The folder-menu Open folder entry in section 1 is superseded by the [2026-10-24 amendment](#amendment-2026-10-24-open-folder-entry-385).
Section 2's no-expansion-persistence rule is narrowed only for opened-root section collapse by the
[2026-10-25 persistence amendment](#amendment-2026-10-25-remember-collapsed-folder-sections-425);
child-folder expansion and listings remain unremembered. The original decisions below are retained.

### 1. 사이드바는 열어 둔 폴더의 순서 있는 목록을 보여 준다

- `Open folder…`는 고른 폴더를 목록 끝에 **추가**한다. 이미 열린 폴더를 다시 고르면 그 자리에서 다시 list하며 펼친 상태를 유지한다.
- 폴더마다 기존 단일 폴더와 같은 섹션(이름, `+` New file, New folder, `⋯`의 Open folder…/Close folder)과 tree를 둔다. Close folder는 그 폴더만 목록에서 뺀다. 열린 문서 탭은 바뀌지 않는다.
- 폴더 tree를 하나로 합치지 않는다. 중첩되거나 겹치는 폴더도 각각 별도 섹션으로 보여 준다. 같은 경로(Host가 정규화한 root)는 한 번만 연다.

#### 2026-12-18 개정 · 탐색기 파일 작업과 폴더 휴지통 (#2662)

§1·4에 따라 두 즐겨찾기 사이에서도 파일을 끌어 옮길 수 있다. Host는 [이동](../design/filesystem-host-boundary-v1.md#file-move-2201)의 출발과 목적 폴더를 각각 검사한다. 각 작업에서 지정한 경로와 실제 부모·대상 신원을 확인하며 수동 Host의 허용 Root는 양쪽 모두에 적용한다. 복제는 원본 옆에 만들고 탐색기에서 즐겨찾기 자체는 삭제할 수 없다.

다른 트리로 옮길 때 Markdown을 해석하지 못하거나 목적지에서 그림 참조를 유지할 수 있는지 확인하지 못하면 원본을 그대로 둔다. 후속 안전 I에서 목적지 기준으로 상대 참조를 다시 써서 이 거절을 줄일 예정이다.

[폴더 휴지통](../design/filesystem-host-boundary-v1.md#child-folder-trash-1401)의 이미지 참조 조사는 삭제할 폴더의 바로 위 폴더를 기준으로 한다. 확인창은 조사 범위와 불완전 여부를 알리고, 파일·폴더가 확인 뒤 바뀌었으면 삭제를 거절한다.

### 2. 열어 둔 폴더 경로만 브라우저 환경설정으로 기억한다

- 폴더 경로 목록만 기존 최근 폴더처럼 브라우저 localStorage에 둔다. origin별이므로 Vite, Desktop, HTTP Host가 서로 공유하지 않는다. 펼친 상태와 listing은 저장하지 않는다.
- 시작할 때 기억한 순서대로 Host에 다시 list를 요청해 연다. Host가 거부하거나 없어진 폴더(이동·삭제·허용 Root 밖)는 조용히 제외한다. 기억한 목록은 사용자가 폴더를 열거나 닫을 때 현재 목록으로 바뀐다.
- 기억은 탐색 편의일 뿐 접근 권한이 아니다. Host는 기존처럼 매 요청을 검증한다. 파일, 문서, Host 설정에 아무것도 쓰지 않는다.

### 3. 문서의 폴더 맥락은 그 문서를 담은 가장 바깥쪽의 열린 폴더다

- 참고문헌 읽기 경계(Vite/Desktop의 local folder context)와 TopBar 위치 표시는 문서를 담은 열린 폴더 중 가장 바깥쪽 것을 기준으로 한다. 사용자가 상위 폴더의 자료(예: `../refs.bib`)를 쓰려고 그 폴더를 열었다면, 함께 열린 하위 폴더가 그 맥락을 좁히지 않는다. 어느 열린 폴더에도 없는 문서는 전과 같이 문서 자신의 폴더를 쓴다.
- 탭이 열릴 때 정한 참고문헌 맥락은 기존 계약대로 탭이 닫힐 때까지 유지한다. 폴더를 더 열거나 닫아도 바뀌지 않는다.

#### 2026-12-18 개정 · 새 문서와 플러그인 새 파일의 위치 (#2662)

탐색기 폴더 행에서 만들면 그 폴더에 만든다. 공통 새 문서 양식은 현재 문서가 즐겨찾기 안에 있으면 그 문서의 폴더를, 그 밖에는 첫 즐겨찾기를 제안한다. 플러그인 화면의 `newFile`은 보이는 문서를 기준으로 같은 규칙을 쓰며, 명시한 `initialPath`가 우선한다. `scope:"host"`는 즐겨찾기 제안을 생략한다.

두 양식 모두 제안이 없어도 [저장 창](../design/folder-picker-v1.md#save-window-2728)의 폴더 목록에서 Host가 허용한 위치를 고른다(#2728). 선택은 즐겨찾기나 최근 폴더를 바꾸지 않는다. 경로 확인은 파일을 예약하지 않으며 실제 생성은 배타적이다. 수동 Host의 `--root`와 운영자의 `allowedRoots`는 계속 적용한다.

#### 2026-12-18 개정 · PDF와 시계열 보기 탭 (#2662)

PDF 열기와 PDF·CSV·로그의 닫은 탭 다시 열기는 즐겨찾기 등록 여부와 무관하다. PDF는 파일의 부모 폴더를 미리보기 요청 범위로 쓴다. 로그와 정의 파일은 Host가 각각 접근을 검사한다. 정의 파일 선택 창에서 즐겨찾기는 이동할 위치를 제안하며, 후보와 확인은 [ADR-0028 2절](0028-timeseries-open-paths.md#2-같은-로그는-정의-파일을-재사용하고-새-로그는-확인을-받는다)을 따른다.

#### 2026-12-18 개정 · 1·3절의 플러그인 화면 경로 선택 (#2662)

기존 파일·폴더를 고를 때 열린 폴더는 즐겨찾기다. 기본값과 `scope:"opened"`는 첫 즐겨찾기에서 시작하며, 즐겨찾기가 없거나 `scope:"host"`이면 Host 시작 위치를 보여 준다. 명시한 시작 폴더가 우선한다. 탐색과 확정은 고정된 Host의 허용 범위를 따른다. 즐겨찾기 추가·제거·상위 폴더 흡수는 진행 중인 선택에 영향을 주지 않으며 선택한 위치를 자동 등록하지 않는다.

### 4. Workspace 파일이나 project 개념은 만들지 않는다

- 폴더 목록을 plain-text 파일이나 `.litzio/` 설정으로 저장하지 않는다. Host endpoint, Host 상태, Core 의미, Markdown은 바뀌지 않는다.
- CLI parity 대상이 아니다. 사이드바 폴더 목록은 interface 탐색 상태이며 문서 의미 operation이 아니다. headless에서는 파일 경로를 직접 지정한다.
- HTTP Root는 계속 접근 경계다. 열어 둔 폴더 각각은 허용 Root나 그 하위여야 하며 Root를 합치거나 넓히지 않는다.
- 2026-12-18 개정(#2662) — `plugins check-screen --file`의 접근 범위는 Host가 정한다. 창의 열린 폴더는 즐겨찾기이므로 목록이 비어 있어도 Host가 확인한 파일을 화면에 전달한다.
- 2026-12-18 개정(#2662) — `litzio open`이 창으로 보내는 파일의 범위도 Host가 정한다. 주 창은 즐겨찾기 폴더가 없어도 열기 요청을 받으며, 창의 수신 등록과 대기 요청은 즐겨찾기를 바꿔도 유지된다. 대상은 Host의 파일 정책(수동 Host의 `--root`·운영자 허용 Root, 링크의 실제 목적지)으로 확인하고 숨김 이름·링크 자체·폴더는 거절한다. HTML은 기존 격리 미리보기 탭으로 열며, 그 탭이 §3의 열린 폴더를 범위로 쓰므로 즐겨찾기 밖의 HTML은 열지 않고 창에 안내한다. 창, submission, 30초 만료, 한 번 전달과 `queued`가 표시 보장이 아니라는 점은 그대로이며, 창이 요청을 가져갈 때 Host가 같은 규칙과 정규 경로를 다시 확인한다([파일 열기](../design/http-host-v1.md#file-open-2327)).

### 3·4절 개정 (2026-12-18) — 파일 링크와 HTML 열기 (#2662)

저장 문서의 상대 파일 링크와 비서 답변의 절대 파일 링크는 사용자가 직접 열 때 Host가 실제 부모와 정확한 일반 파일·종류를 확인한다. 즐겨찾기 밖에서도 [탐색기 기본 열기](../design/editor-ux-shell-v1.md#plugin-file-actions-2018)를 따른다. 링크를 가리키거나 문서를 여는 것만으로는 실행하지 않는다.

이 결정은 §4에서 즐겨찾기 밖 HTML을 열지 않고 안내하는 예외와 ‘읽기 전용 HTML 탭의 수명’에서 새 탭과 닫은 탭 다시 열기에 즐겨찾기를 요구하는 예외를 대체한다. 비서 결과 자동 열기, 새 탭 열기와 닫은 탭 다시 열기 모두 [격리 HTML 탭](../design/editor-ux-shell-v1.md#read-only-html-tabs-2115)을 사용한다. 탭은 열 때 파일을 포함하는 즐겨찾기가 있으면 그 폴더를, 없으면 HTML 파일의 부모를 검사 기준으로 고정한다. 미리보기는 HTML 폴더와 그 하위만 제공하고 Host 허용 Root와 숨김 이름·링크 검사를 유지한다.

### 3·4절 개정 (2026-12-18) — 플러그인 화면의 명시적 문서 경로

[#2662](https://github.com/litzio/litzio/issues/2662)의 소유자 결정에 따라 화면의 `openDocument`와 `saveDocument`는 고정된 Host가 허용한 경로를 사용한다. 사이드바의 열린 폴더는 즐겨찾기다. 저장 폴더를 생략했을 때만 첫 즐겨찾기를 쓰며, 기본 위치도 없으면 위치 선택을 안내한다. 사용자가 즐겨찾기를 바꿔도 명시한 대상과 저장 뒤 열기는 유지한다. 기존 초안 탭을 우선하며, 열기 거절은 생성 결과와 분리한다. Host의 실제 경로 검사와 수동 HTTP Host의 `--root` 및 운영자 `allowedRoots` 제한은 그대로 적용한다.

## Consequences

- 여러 위치의 문서를 폴더를 다시 열지 않고 탐색·편집할 수 있고, 새로고침이나 재실행 뒤에도 같은 폴더가 다시 보인다.
- 폴더마다 같은 이름의 문서가 있을 수 있으므로 tree 항목은 섹션 안에서만 구분된다. 탭과 TopBar의 기존 경로 표시는 그대로다.
- 외부 경로 변경으로 사라진 폴더는 알림 없이 빠진다. 폴더 이동·검색·폴더 간 drag, Workspace 파일 공유, 다중 창은 이 결정의 범위가 아니며 필요하면 별도로 결정한다.

## Amendment 2026-10-24: Open folder entry (#385)

Entry placement is superseded by the [2026-10-27 explorer amendment](#amendment-2026-10-27-explorer-sidebar-582); the historical decision below is retained.

- Status: Accepted. Repository owner approved [#380 decision 3](https://github.com/litzio/litzio/issues/380); implemented by [#385](https://github.com/litzio/litzio/issues/385).
- The expanded Sidebar header has one always-visible `Open folder…` entry in the same position with zero, one or several opened folders, including while Display is selected. The collapsed rail retains its existing expand/tool controls.
- Each folder's `⋯` contains only actions on that folder (`Close folder`). Remove the repeated `Open folder…` and the duplicate empty-Files entry. Keep the start-screen entry and command-center command.
- This supersedes only section 1's folder-menu entry placement. Existing picker/handler, append/relist behavior, opened/recent folder preferences, Host authorization and all other decisions remain unchanged.
- This is a refinement of this ADR's existing interface composition, with explicit owner approval, rather than a new architecture decision. Under [documentation governance](../contributing/documentation-governance.md#update-rules), retain the original decision/date and add this dated amendment; update the current [shell](../design/editor-ux-shell-v1.md) and [picker](../design/folder-picker-v1.md) contracts in the same PR. Previous verification records are historical evidence and are not rewritten. This interface-only navigation has no Core operation or CLI parity command.

## Amendment 2026-10-25: Collapsible folder sections (#425)

- Status: Accepted. Repository owner requested collapsible opened-folder sections in
  [#425](https://github.com/litzio/litzio/issues/425).
- The no-section-persistence portion of this initial implementation decision is superseded by
  the owner's later same-day [persistence decision](#amendment-2026-10-25-remember-collapsed-folder-sections-425).
- Each opened folder's heading has a disclosure button hiding/showing its entire tree; its
  New file, New folder and Close folder actions remain available. New sections start expanded.
- Section expansion, like child-folder expansion, is page state only and is never stored.
  Relisting an existing root or opening/closing other roots retains its section state; closing
  that root discards it. Reload and reopening a closed root start expanded. Cached listings and
  child expansion survive section collapse. Existing document/folder reveal also expands the
  containing sections; manual collapse of the active document is allowed until that reveal runs.
- This adds section disclosure to section 1's existing interface composition and clarifies
  section 2's unchanged no-expansion-persistence boundary. It does not supersede the 2026-10-24
  entry-placement amendment or change Host/Core/CLI/Workspace boundaries. Under
  [documentation governance](../contributing/documentation-governance.md#update-rules), retain
  the original decision/date and verification records, and update the current
  [shell contract](../design/editor-ux-shell-v1.md#collapsible-folder-sections-425) in the same PR;
  this interface refinement does not require a separate architecture ADR.

## Amendment 2026-10-25: Remember collapsed folder sections (#425)

- Status: Accepted. The repository owner explicitly changed the decision on 2026-10-25 for
  [#425](https://github.com/litzio/litzio/issues/425): remember collapsed opened-folder sections
  across page Reload and Desktop restart, within the same origin/browser preference boundary as
  the opened-folder list. This narrows section 2's original prohibition and supersedes only the
  initial section-disclosure amendment's no-section-persistence rule. Keep both earlier decisions,
  dates and verification records under [documentation governance](../contributing/documentation-governance.md#update-rules).
- Store only collapsed section root paths (`litzio.collapsedFolderSections` by the [official brand default](../guides/branding.md), JSON string array).
  Never store child-folder expansion/listings, grant access, change Host state or write documents.
  Restore roots through Host authorization/listing, then initialize their section visibility from
  remembered collapse. Startup document restoration respects it; explicit document/folder reveal
  expands containing sections and remembers that expansion so navigation survives restart.
- Relisting an already-open root preserves its section state. Close removes its collapse record;
  Open after Close starts expanded. The general Open folder entry and 2026-10-24 amendment remain.
- Restoration alone never writes preferences (#370). Ignore missing/refused/unopened collapse
  records and remove them at the next explicit write. User Open/Close, section toggle and explicit
  navigation reveal write the current reduced list, deferring until pending restoration settles.
  Never suppress an action by comparing a cached last-written value: another tab may have changed
  storage. Tabs retain independent live views; the latest action remembers its current roots.
- This changes interface navigation memory only. Core/CLI operations, subfolder expansion,
  Host authorization and the no-Workspace boundary remain unchanged. The current
  [shell contract](../design/editor-ux-shell-v1.md#collapsible-folder-sections-425) records the
  detailed reveal/startup distinction, write boundary and regression evidence.

## Amendment 2026-10-27: Explorer sidebar (#582)

- Status: Accepted. The owner selected proposal A in [#582](https://github.com/litzio/litzio/issues/582).
- Sidebar header contains Files and Collapse only. Each opened folder shows New document…
  and More actions (New folder…, Open folder…, Refresh, Close folder, in that order). Remove the separate New
  document row when folders are open; use one New document… / 새 문서… action name.
- Owner refinement: present each root as a depth-zero folder row matching child-folder chevrons,
  typography and height, with root-only actions always visible on the right of that row. The
  [shell contract](../design/editor-ux-shell-v1.md#explorer-file-type-icons) defines folder and file icons (#2296).
  New folder is in More actions, and creation
  or cancellation returns focus to that menu trigger. Long names ellipsize;
  full path/name remain available. Preserve section/tree roles, keyboard navigation and #425
  collapse memory; only the visual indentation of children gains the root step.
- Empty Files retains Open folder… and New document…. New uses the same location and name
  form as the start screen and command center, following §3.
- This is interface composition, with no new Core operation or CLI command. The current
  [shell contract](../design/editor-ux-shell-v1.md#sidebar-and-native-title-bar-582--605) defines
  focus return and the related #605 native title-bar integration.

## Amendment 2026-10-28: Shared brand title strip (#647)

- Status: Accepted. The owner approved the composition in [#647](https://github.com/litzio/litzio/issues/647) (2026-10-28).
- Refine the #582/#605 shell composition: the first row spans all columns, with the existing
  configured product SVG icon and name (official default `Litzio` since #859) at the left, existing TopBar controls in the remaining width,
  and Desktop-only native caption reservation at the right. HTTP Host shares the arrangement.
- Files / Collapse and Outline / Tables / Figures move to the document-tab row, with aligned
  boundaries. The separate visible Outline title row is replaced by its existing accessible
  heading. Collapsing Files leaves the icon and the existing Expand action in the second-row
  rail; brand is not an additional action. Preserve tree/actions, focus, panel widths/docking,
  title-strip drag/double-click, no-drag controls/portals, open-menu exclusion and continuous
  separator through the native reservation.
- This supersedes only the title-bar composition described with the explorer amendment.
  It changes interface layout, with no Core semantic operation, CLI command, Host or persistence
  change; no new architecture decision is needed. Current geometry and focus rules are in the
  [shell contract](../design/editor-ux-shell-v1.md#sidebar-and-native-title-bar-582--605) and
  [Layout Rules](../design/editor-layout-rules-v1.md#alignment-and-ownership).

## Amendment 2026-10-29: Non-overlapping roots (#702)

- Status: Accepted. The [owner decision on #702](https://github.com/litzio/litzio/issues/702#issuecomment-6482705677)
  replaces section 1's rule that nested/overlapping folders each have their own section, and narrows
  its unconditional append rule. Retain the original decision, date and historical verification
  under [documentation governance](../contributing/documentation-governance.md#update-rules).
- Amended by: the [2026-12-24 amendment](#amendment-2026-12-24--이미-열린-폴더의-하위-폴더-표시-2802) replaces selecting the descendant's row with focus and its ring.
- Opened roots must not contain one another. Opening a descendant adds no section: expand its
  existing ancestor section and the path through the requested folder, select that row and scroll
  it into view. Explain in Korean/English that it is already inside the named opened folder.
- Opening an ancestor absorbs all descendant sections at the first absorbed section's position.
  Transfer loaded listings and child expansion where possible; a previously expanded section
  becomes an expanded child folder, a collapsed one stays collapsed. Fill missing intermediate
  folders through existing one-level listings. Unrelated sections retain their order. Path-based tabs, edits and history survive.
- Recent-folder Open and saved-root restoration apply the same containment reduction. Startup
  restoration stays quiet, retains the surviving root's remembered section visibility and does
  not rewrite preferences; the next explicit navigation writes the reduced current roots.
- Compare Host-normalized path strings with separator boundaries, using the existing identity
  policy. Do not fold case or introduce realpath resolution in the Editor: Windows case identity
  remains deferred in [#372](https://github.com/litzio/litzio/issues/372); junction, symlink and
  UNC handling follow existing Host results and access checks.
- Reason: duplicate files in separate trees make active-document indication, file operations,
  New destinations ([#367](https://github.com/litzio/litzio/issues/367)), future AI reference
  scope and the tab's folder context ambiguous. A later need for deep-folder shortcuts should
  be considered separately, rather than reopening nested sections.
- This changes Editor navigation state only. No Workspace, Core semantic operation, CLI surface
  or Host normalization change. Sidebar renaming belongs to #703. Current behavior and evidence
  are in [the shell contract](../design/editor-ux-shell-v1.md#non-overlapping-opened-folders-702).

## Amendment 2026-12-18 — 비서 변경의 사후 검토 (#2662)

§3–4의 열린 폴더 목록은 비서가 바꾼 파일을 사용자가 비교하거나 되돌릴 때의 접근 경계가 아니다. 변경을 기록할 때는 해당 턴의 제한 범위를 지키며 전체 접근에서는 Host의 파일 정책을 따른다. 사후 검토는 같은 Host 세션에서 대화·턴별로 기록한 파일에 한하며, 폴더를 목록에서 빼도 Host의 고정 Root와 [되돌리기 조건](../design/main-agent-v1.md#생성과-되돌리기)을 다시 확인한다.

## Amendment 2026-12-18 — 비서 전송 위치와 첨부 (#2662)

§2–3의 열린 폴더는 전체 접근 대화에서 새 문서의 위치 후보다. 사용할 수 없는 후보는 제외하고 알린다. 목록이 비어도 Host가 허용하는 파일을 선택하고 첨부할 수 있다. 제한 권한과 정책 강등에는 [해당 턴의 폴더와 첨부 검사](../design/main-agent-v1.md#권한-모드)를 적용한다. 업무 흐름에 명시한 폴더는 필수 검증 대상이다.

## Amendment 2026-12-18 — 파일 감시와 탭·대화상자 수명 (#2662)

§1의 폴더 닫기는 해당 탐색기 트리의 감시를 끝낸다. 마지막 폴더를 빼도 주 창과 분리 창의 [플러그인 화면](../design/plugin-screens-v1.md#화면-파일-변경-관찰-2326)은 탭의 고정 연결로 현재 파일과 화면 신호를 계속 확인한다. 파일별 탭 복원·다시 열기와 파일 열기·미리보기 대화상자도 폴더 목록에 의존하지 않는다. 각 파일 요청에는 Host의 접근 검사를 적용한다.

## Amendment 2026-12-18 — 플러그인 화면의 파일과 비서 맥락 (#2662)

§3–4의 열린 폴더 목록은 플러그인 화면이 `setCurrentFile`·`openScreen(file)`로 정하는 파일과 비서에게 보내는 보기 탭 파일의 범위가 아니다. 화면이 준 경로는 Host 절대 경로 형식과 화면의 고정 client로 받고, 파일을 관찰하거나 비서 맥락으로 보낼 때 Host가 파일 정책(수동 Host의 `--root`·운영자 허용 Root, 링크의 실제 목적지)을 확인한다. 비서에게는 활성 탭에서 Host가 확인한 파일만 보내며 본문 전달과 쓰기 허용은 바꾸지 않는다. 세부는 [화면이 다루는 파일](../design/plugin-screens-v1.md#화면이-다루는-파일-2236)을 따른다.

## Amendment 2026-12-18 — 플러그인 문서 보기의 수명 (#2662)

§1의 Close folder와 §3의 문서 폴더 맥락은 플러그인 화면의 DocumentView·LinkedDocumentView를 묶지 않는다. 보기는 화면의 고정 Host client와 문서 경로·revision으로 수명을 정하고, 열린 폴더 밖의 문서도 보여 준다. 폴더를 목록에서 빼도 읽기·내용 편집·저장·적용 대기·충돌과 다시 읽기, 떼어 낸 창의 보기가 이어진다. 읽기와 저장은 Host의 파일 접근 검사와 [revision·저장 계약](../design/plugin-screens-v1.md#문서-보기)을 그대로 따른다.

## Amendment 2026-12-18 — 다른 이름으로 저장의 위치 (#2662)

§3의 열린 폴더는 다른 이름으로 저장의 위치 후보다. 다른 Host 폴더는 폴더 선택기로 고르며 탐색기에 추가하지 않는다. 원본이나 대상이 열린 폴더 안에 있지 않아도 저장할 수 있으며, 대상은 Host의 경로 정책(고정 Root 포함)으로 확인한다. 저장한 사본은 열린 폴더 소속과 관계없이 원본 그룹이나 주 창에서 연다. 텍스트 Markdown의 같은 폴더 제한, 기존 파일을 덮어쓰지 않는 생성과 상대 참조가 대상 Root(대상을 담은 열린 폴더, 없으면 대상 폴더)를 벗어나는 저장의 거절은 [Save as 계약](../design/filesystem-host-boundary-v1.md#save-as-775)을 따른다.

## Amendment 2026-12-18 — 비서 가운데 권한의 이름과 기본 위치 (#2662)

§3–4의 열린 폴더는 즐겨찾기이며 비서의 가운데 권한 단계에서만 쓰기 허용 범위로 남는다. 이 단계의 화면 이름은 대화·설정에서 ‘즐겨찾기 폴더만’, 업무 흐름에서 ‘지정 폴더만’이고 내부 값 `opened-folders`와 흐름의 `folders`는 그대로다. 그 턴에 보낸 폴더에만 쓰기를 기본 허용하며 읽기 범위는 읽기 전용과 같다. 흐름은 단계에 적은 `folders`만 쓰고 현재 창의 즐겨찾기를 더하지 않는다. 새 문서의 기본 위치는 활성 문서가 있으면 그 맥락을 따르고, 없을 때만 즐겨찾기 폴더를 순서대로 후보로 보낸다([권한 모드](../design/main-agent-v1.md#권한-모드)).

## Amendment 2026-12-18 — 상대 미디어와 이미지 선택 (#2662)

§3의 즐겨찾기 목록과 관계없이 [상대 미디어](../design/filesystem-host-boundary-v1.md#relative-assets)는 저장 문서 폴더를 기준으로 한 단계 위까지 읽는다. 볼륨·공유 최상단으로 올라가거나 문서가 속한 Host 허용 Root를 벗어나지 않는다. 논리 경로와 실제 위치가 모두 이 범위 안이어야 한다. 편집·읽기·일반 Markdown·분리 창과 이미지 선택에 같은 판정을 쓴다. 직접 고른 이미지가 상대 경로로 표시되지 않으면 지원 형식만 문서 옆 `assets/`에 복사한다. 상위 폴더를 읽을 수 있어도 자산 생성과 취소는 문서의 `assets/`에 한정한다.

## Amendment 2026-12-18 — Desktop의 파일 위치 표시와 폴더 열기 (#2662)

§4에 따라 Desktop 주 창에서 ‘파일 탐색기에서 열기’를 선택하면 즐겨찾기 밖의 문서 탭에서도 파일 위치를 표시할 수 있다. [Desktop](../design/desktop-distribution-v1.md#open-folders-in-file-explorer-487)은 요청마다 송신 창과 로컬 대상의 종류·실체를 확인한다. 네트워크 위치, 재지정된 경로, 확인 중 교체된 대상과 오래된 응답을 거절한다. 폴더는 열고 일반 파일은 위치만 표시한다. 수동 HTTP Host의 `--root`와 운영자의 `allowedRoots`는 그대로 적용한다.

## Amendment 2026-12-18 — 읽기 전용 HTML 탭의 수명 (#2662)

§1의 Close folder와 §3의 문서 폴더 맥락은 이미 열린 HTML 탭을 묶지 않는다. 탭은 열 때의 즐겨찾기를 Host의 숨김 이름·링크 검사 기준으로 닫힐 때까지 유지하고, 미리보기는 HTML 파일의 폴더와 그 하위만 제공한다. 폴더를 목록에서 빼거나 상위 폴더가 흡수해도 탭, 미리보기 주소, 다시 읽기, 브라우저에서 열기, 만료 뒤 갱신이 이어진다. 즐겨찾기 밖이 된 HTML은 창이 다시 활성화될 때 변경을 확인한다. 탭을 닫으면 미리보기를 해제한다. 새 HTML 탭과 닫은 탭 다시 열기는 지금처럼 즐겨찾기 안의 파일만 받는다. 격리 출처, 응답 CSP와 Host의 고정 Root(`--root`, allowedRoots) 검사는 [능동 HTML 미리보기 계약](../design/filesystem-host-boundary-v1.md#active-html-preview-2115)을 따른다.

## Amendment 2026-12-18 — 사본과 이동의 상대 참조 (#2662)

§3의 [다른 이름으로 저장](../design/filesystem-host-boundary-v1.md#save-as-775)과 §1의 [파일 이동](../design/filesystem-host-boundary-v1.md#file-move-2201)에서 상대 참조의 기준은 출발·도착 문서의 위치다. 즐겨찾기는 참조 범위를 정하지 않는다. 파일 링크는 Host 허용 범위 안에서, 그림은 각 문서의 상대 미디어 읽기 범위 안에서 같은 대상을 가리키도록 다시 쓴다. 이동 문서의 자기 링크는 새 경로를 따른다.

기존 참조를 새 위치에서 유지할 수 없으면 쓰기 전에 거절한다. 출발 문서나 원래 그림 경로를 해석하지 못한 경우 같은 트리 이동은 누락을 보고하며 다른 트리 이동은 거절한다. 일반 텍스트로 여는 Markdown의 사본은 같은 폴더에만 만든다.

## Amendment 2026-12-18 — 참고문헌 읽기 경계 (#2662)

§3의 가장 바깥쪽 열린 폴더는 참고문헌 읽기 경계가 아니며, 탭이 열릴 때 그 맥락을 정해 닫힐 때까지 유지하던 규칙도 없앤다. `.bib`는 [상대 미디어](../design/filesystem-host-boundary-v1.md#relative-assets)와 같은 문서 기준(저장 문서 폴더의 한 단계 위까지, Host 허용 Root 안)으로 읽는다. 즐겨찾기를 바꾸거나 다시 읽기·탭 복원·복구 비교를 해도 같은 문서는 같은 결과를 낸다. 탭 복원은 폴더 복원을 기다리지 않는다. TopBar 위치 표시는 그대로 열린 폴더를 쓴다. 세부는 [Citations](../design/citations-v1.md#bibliography-snapshots-and-limited-formatting-unit-b)를 따른다.

## Amendment 2026-12-18 — 이미지 이름 변경의 참조 조사 범위 (#2662)

§3의 즐겨찾기는 이미지 이름 변경·이동 때 참조를 찾는 범위가 아니다. [소유자 결정](https://github.com/litzio/litzio/issues/2662#issuecomment-7830065324)에 따라 이름 변경은 Figure 속성에서 시작하면 그 문서의 폴더 이하, 탐색기에서 시작하면 그림 폴더 이하의 문서를 조사한다. 탐색기의 그림 이동도 같은 흐름으로 그림의 원래 폴더 이하를 기본으로 조사한다. 더 넓게 고칠 때는 사용자가 확인 창에서 그림을 담은 상위 폴더 하나를 그 작업에만 고른다. 볼륨·공유 최상단과 Host 허용 Root 밖은 고를 수 없고, Host가 자동으로 범위를 넓히지 않는다. 그래서 상위 폴더를 열거나 빼도 결과가 같다. Figure를 시작한 문서의 저장본은 범위와 관계없이 항상 고친다. 기본 폴더가 드라이브·공유 최상단이면 조사하지 않고 거절한다.

이름을 바꾸거나 옮기기 전에 조사한 폴더, 고칠 문서, 범위 밖 문서가 예전 이름으로 남는다는 점, 조사가 중간에 멈췄는지를 알린다. 확인한 문서 목록과 revision이 달라지거나 확인 때 완료였던 조사가 적용 때 멈추면 거절한다. 하드링크로 연결된 문서는 안전하게 고칠 수 없으므로 파일을 바꾸기 전에 거절한다. 열린 탭과 분리 창의 미저장 내용은 고른 폴더 기준으로 확인한다. 실제 파일 identity 비교, 문서별 revision·링크 재확인과 실패 복원은 [이미지 이름 변경 계약](../design/filesystem-host-boundary-v1.md#file-deletion-and-rename-505--504-pr-a)을 따른다.

## Amendment 2026-12-24 — 이미 열린 폴더의 하위 폴더 표시 (#2802)

소유자 결정([#2802](https://github.com/litzio/litzio/issues/2802))에 따라 탐색기의 선택 배경은 지금 열린 파일 한 줄에만 쓴다. 따라서 이미 열린 폴더 안의 하위 폴더를 열면 #702 개정의 줄 선택 대신, 그 줄에 초점을 옮기고 초점 테두리로 가리킨다. 마우스로 열었어도 테두리를 보이고 초점이 떠나면 사라진다. 펼침, 스크롤과 알림은 그대로다.

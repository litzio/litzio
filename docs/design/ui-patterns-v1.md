# 반복 UI 패턴 v1

역할: 반복 UI의 현재 동작·기준 구현·사용처와 알려진 불일치를 관리한다. UI 원칙은 [DESIGN.md](../../DESIGN.md), 시각 표현은 [Visual Language](editor-visual-language-v1.md), 배치·치수는 [Layout Rules](editor-layout-rules-v1.md)를 따른다.

- Status: Implemented
- Last verified: 2026-12-31 — #2896의 P07 복구 알림과 폴더 삭제 오류, P12 복구 창 진입을 `recovery-reload`로 확인했다. 다른 사용처는 재검증하지 않았다.
- Scope: Editor 반복 UI의 현재 기준과 사용처. 미구현 목표는 알려진 불일치에서 구분한다.
- Authority: [AGENTS.md](../../AGENTS.md), [ADR-0001](../adr/0001-single-document-editor-architecture.md), [ADR-0010](../adr/0010-supported-viewport-and-input.md), [#777 소유자 결정][decision]. 기능별 세부 동작은 연결된 Implemented 계약이 소유한다.

## 사용과 갱신

UI 작업 전에 해당 패턴과 같은 패턴을 쓰는 다른 사용처를 확인한다. U ID와 파일·화면의 대응은 [사용처 지도][usage]를 재사용한다. 기준 구현은 명시한 부분의 본보기이며 컴포넌트 전체의 적합성을 뜻하지 않는다.

구현 PR은 해당 패턴의 현재 기준과 관련 계약을 갱신한다. 새 불일치는 ID·패턴·사용처·목표·후속 이슈를 등록한다. 열린 이슈는 남기고, 닫힌 이슈는 코드가 목표를 충족하는지 확인한 뒤 목록에서 지운다. 이슈 없는 항목은 확인 전까지 남긴다. 과거 결정·대안·검증은 [인벤토리][inventory]와 Git 이력에서 확인한다.

## P01 속성 편집 표면과 위치

- **목적·사용/비사용:** 짧은 속성은 대상 문맥 안에서 고친다. 긴 원문, 미주 본문, 문서·앱 전체 설정을 작은 속성 팝오버에 넣지 않는다.
- **현재 기준:** [MetadataProperties](../../apps/editor/src/metadata-properties.tsx)를 그림·표·수식·절 label이 공유하며 대상 전체(절 label은 연결된 제목)에 붙인다. `documentContentBounds`를 공유하는 작은 폼의 콘텐츠 경계(#782), Mermaid 원문의 본문 폭, 미주 in-place와 문서/앱 설정의 범위 분리.
- **사용처:** U01–U11 그림·수식·표·미주·inline/절 label, U12 제목, U13 문서 설정, U22 앱 설정.

짧은 metadata와 긴 원문·미주·설정의 경계를 구별한다. 자동 우측 inspector를 열지 않는다. 레이블과 번호는 그림·Mermaid·표·수식의 속성 팝오버와 Mermaid·수식 원문 폼에서 같은 2열 배치를 쓴다. 좁은 팝오버에서는 번호 선택지가 잘리지 않도록 레이블 칸이 먼저 줄어든다. 한국어 1440px 밝음 전후(구현 자체 점검): 표 속성 [전](assets/object-editing-1706/layout-before-table-properties.png) / [후](assets/object-editing-1706/layout-after-table-properties.png), 수식 원문 [전](assets/object-editing-1706/layout-before-equation-source.png) / [후](assets/object-editing-1706/layout-after-equation-source.png), Mermaid 원문 [전](assets/object-editing-1706/layout-before-mermaid-source.png) / [후](assets/object-editing-1706/layout-after-mermaid-source.png). metadata label 칩도 클릭·Enter/Space로 같은 폼의 Label에 진입한다. 동작 행 방향·DOM/Tab 순서·focus 복구와 intrinsic preview는 [metadata 계약](figure-authoring-v1.md#stable-metadata-actions-1626), 비동기 원문 preview의 높이 예약·내부 스크롤은 [Mermaid 계약](figure-authoring-v1.md#mermaid-editor)을 따른다.

## P02 자동·고정 번호

- **목적·사용/비사용:** 그림·표·블록 수식의 번호 지정에 쓴다. 제목 번호 설정이나 새 Core 문서 모드를 만들지 않는다.
- **현재 기준:** [NumberField][number]를 이미지/pending·Mermaid 속성·표·블록 수식·Mermaid 원문의 다섯 폼에서 공유한다(#776). 자동/고정 세그먼트, 고정일 때만 값 입력, 빈 고정의 완료 차단·입력칸 오류와 자동 선택으로만 해제를 동일하게 제공한다. 자동 상태는 해당 블록의 고정값을 제외하여 Core가 계산한 번호를 "자동 번호: N"으로 짧게 표시한다. 아직 적용하지 않은 선택의 결과와 이미 자동으로 적용된 번호에 같은 문구를 쓴다. Core/CLI의 빈 enumerator 제거와 비차단 혼합·중복 경고는 유지한다.
- **사용처:** U01–U05 그림·수식·표의 번호 폼, U14 번호 입력·집계.

문서 설정은 SettingsRow·SettingsSelect·SettingsSwitch의 두 열 속성 표로 상태·제목 번호·캡션 번호·상호 참조 표기·연결된 참고문헌을 표시한다. 행 높이와 오른쪽 조작 시작선을 맞추며 설명은 hover·keyboard focus에서 제공한다. 상태가 있으면 접힌 머리줄과 읽기 전용 요약에도 Status를 표시한다. 자동·고정·혼합 표시와 일괄 전환·Undo는 [번호 계약](heading-numbering-v1.md#fixed-numbers-720)을 따른다.

## P03 편집 진입

표·그림·Mermaid·블록 수식은 같은 객체 도구 줄을 쓴다. 첫 버튼은 항상 **속성**(Properties)이고 레이블·번호·대체 텍스트의 팝오버를 연다. 내용을 본문에서 직접 고칠 수 없는 객체만 그 옆에 내용 동작을 둔다. Mermaid·수식은 **원문 편집**(Edit source), 이미지가 있는 그림은 **이미지 교체**(Replace image)다. 표 도구 줄에는 속성을 두고 표 주석 추가는 기존 블록 메뉴의 표 명령에서 제공한다. 버튼 이름은 여는 것을 말하며 대상 없는 "편집"을 쓰지 않는다. 도구 줄은 hover·키보드 focus·선택·속성 편집 중에 같은 위치에 나타난다. 문서 폭이 30rem 이하인 블록에서는 버튼이 아이콘만 보이고 이름은 툴팁과 접근성 이름으로 남는다. 가운데 놓인 수식·이미지를 가리지 않기 위해서다. 아이콘은 블록 메뉴의 같은 항목과 같다. 포인터로 누를 때 focus를 블록 안으로 옮기지 않아, 폼을 닫으면 caret이 객체 뒤로 돌아간다. inline 콘텐츠 자체를 큰 UI 버튼으로 바꾸지 않는다.

더블클릭과 선택 뒤 Enter는 그 객체의 내용 동작을 연다. 수식·Mermaid는 원문 폼, 내용 편집면이 따로 없는 이미지·빈 그림·표는 속성이다. 레이블 칩은 속성의 Label로 들어간다. 여백 손잡이·우클릭·Shift+F10의 블록 메뉴는 맨 위에 도구 줄과 같은 이름의 항목을 둔다.

같은 문서·같은 상태의 한국어 1440px 밝음 전후(#1706). 소유자가 2026-11-17 시안을 승인했다. 캡처는 수동 검토 자료이며 자동 검사와 별개다.

| 화면 | 전 | 후 |
| --- | --- | --- |
| 표, 칸에 커서 | [PNG](assets/object-editing-1706/entry-before-table.png) | [PNG](assets/object-editing-1706/entry-after-table.png) |
| 표의 기타 메뉴 | [PNG](assets/object-editing-1706/entry-before-table-menu.png) | [PNG](assets/object-editing-1706/entry-after-table-menu.png) |
| 이미지 | [PNG](assets/object-editing-1706/entry-before-image.png) | [PNG](assets/object-editing-1706/entry-after-image.png) |
| 이미지 속성 | [PNG](assets/object-editing-1706/entry-before-image-properties.png) | [PNG](assets/object-editing-1706/entry-after-image-properties.png) |
| Mermaid | [PNG](assets/object-editing-1706/entry-before-mermaid.png) | [PNG](assets/object-editing-1706/entry-after-mermaid.png) |
| Mermaid 속성 | [PNG](assets/object-editing-1706/entry-before-mermaid-properties.png) | [PNG](assets/object-editing-1706/entry-after-mermaid-properties.png) |
| 수식 | [PNG](assets/object-editing-1706/entry-before-equation.png) | [PNG](assets/object-editing-1706/entry-after-equation.png) |
| 수식 속성 | [PNG](assets/object-editing-1706/entry-before-equation-properties.png) | [PNG](assets/object-editing-1706/entry-after-equation-properties.png) |

그 밖의 후 화면: [이미지 교체](assets/object-editing-1706/entry-after-image-replace.png), [이미지 블록 메뉴](assets/object-editing-1706/entry-after-image-menu.png), [빈 그림 속성](assets/object-editing-1706/entry-after-pending-properties.png), [어두움](assets/object-editing-1706/entry-after-mermaid-properties-dark.png), [640px 아이콘](assets/object-editing-1706/entry-after-image-640.png), [영어](assets/object-editing-1706/entry-after-image-en.png).

- **목적·사용/비사용:** 선택·읽기와 편집 시작을 구별한다. 선택만으로 속성 폼을 열거나 더블클릭만을 유일한 진입으로 삼지 않는다.
- **현재 기준:** [그림][figure-view]·[수식][equation-view] NodeView와 [표](table-interaction-v1.md#whole-table-tools-793)의 객체 도구 줄, [미주][footnote-view] 상시 버튼과 [미주 계약](footnotes-v1.md#editor)의 예외.
- **사용처:** U01–U12 그림·원문·표·미주·inline·절 label·직접 본문 입력, U17 선택 toolbar.

코드 블록의 상시 Copy code와 언어 control은 [복사 계약](document-editing-v1.md#code-body-copy-991)을 따른다.

## P04 적용·취소·완료

- **목적·사용/비사용:** 편집을 언제 문서에 반영하는지 드러낸다. 파일 생성·삭제·복구에 metadata의 바깥 클릭 적용 규칙을 쓰지 않는다(P12).
- **현재 기준:** 그림·표·수식·절 label이 공유하는 `MetadataProperties`의 Done·Esc 취소·유효한 바깥 pointer 적용. 키보드 focus/Save만으로 적용하지 않으며 오류 때 폼·값을 유지하고, 바깥 적용은 클릭한 위치의 focus를 유지하며, 포인터 탭 전환으로 문서가 숨겨져도 해당 문서의 완료를 마친다. 별도 dialog 안의 Cancel·Keep editing·Settings 클릭과 읽기 전환·명령 센터 열기(#849)는 바깥 완료에서 제외하고 폼·초안을 유지한다. 표의 번호 입력은 P02 그대로다. 기존 [FigureProperties][figure]의 image chooser·busy guard와 [PropertyForm][forms]을 쓰는 원문/인라인 수식의 명시적 적용·취소. [미주](footnotes-v1.md#editor)의 완료/취소(Done/Cancel)와 기존 in-place·바깥 적용·키보드 동작. 링크·교차참조는 Apply/Cancel·Esc 취소·바깥 클릭 유지이며, 변경된 초안은 같은 문서의 다른 폼과 독립적으로 기존 draft 안내·Save/Source의 적용 내용 구분·탭 전환 보존·close 보호에 참여한다([초안 계약](editing-session-save-v1.md#applied-content-and-drafts)). 인용은 보이는 Cancel 없이 blur로 닫히는 기존 동작을 유지한다.
- **사용처:** U01–U13 문서 안 편집·설정, U23–U24 파일 작업·미저장 확인과의 경계.

속성 팝오버에는 필드와 Done만 있다. 팝오버가 열린 채 도구 줄의 원문 편집을 누르면 수식·Mermaid 모두 유효한 label·번호를 먼저 적용하고 원문 폼을 연다. 그 객체의 도구 줄 클릭은 바깥 클릭 적용으로 치지 않는다. 원문 취소는 그 뒤의 초안만 버린다. 오류·열린 폼 재진입은 초안을 유지하고 원문 편집 중 metadata 진입은 숨긴다([편집 계약](document-editing-v1.md#continuous-editing)). 미주의 Enter 적용/Shift+Enter 줄바꿈은 [미주 계약](footnotes-v1.md#editor)을 따른다.

## P05 입력칸·placeholder·위계

- **목적·사용/비사용:** 짧은 속성 입력을 찾기 쉽게 하되 중첩 경계를 줄인다. 문서 입력·원문·모달 전체에 경계 제거를 전파하지 않는다.
- **현재 기준:** [그림 속성 필드][figure-view]의 subtle fill·hover/focus border를 `PropertyForm`/`BlockProperties`의 표·절 label·수식/원문 metadata와 링크의 짧은 text field에 공유한다. label은 상시 표시하며 기존 32px field·28px action·6px radius와 token을 사용한다. 원문 textarea(인라인 LaTeX 포함), 제목·caption과 독립 모달의 핵심 입력은 기존 경계를 유지한다. 교차참조의 target은 text field가 아닌 select로 기존 경계·후보 동작을 유지한다. 인용은 전용 변경 없이 공용 스타일만 따른다(ADR-0008 동결).
- **사용처:** U01–U14 문서 속성·inline·설정, U19 코드 언어·callout, U22–U23 앱 설정·파일 모달.

비서 입력 상자는 마지막 줄의 오른쪽 끝에 공통 `Button`(`icon-sm`) 하나를 유지한다(#1485). 대기 중에는 전송, 응답 중 빈 입력에는 중지, 글·첨부가 있으면 진행 중 작업에 추가한다. steer를 지원하지 않는 Copilot은 응답 중 항상 중지다. 전송은 기본 variant·ArrowUp, 중지는 outline·Square를 쓰며 접근 가능한 이름·Tooltip도 함께 바뀐다.

설정의 Copilot 선택도 Host SettingsSelect·모델 Dialog를 사용하며 Codex 전용
skills·진단 항목은 숨긴다. 설정은 같은 SettingsSelect로 추론 강도·쓰기 범위를 표시하고 Agent/Plan은 입력 상자의 모델 메뉴에서 고른다([비서 계약](main-agent-v1.md#권한-모드)).

공식 [AI 설정](main-agent-v1.md)은 Appearance/Recovery와 같은 Settings
콘텐츠·control 폭과 공용 Input/select/Button을 사용한다. 프로바이더의 이름·상태는
공용 ghost Button에 `justify-start`를 명시해 각 행의 같은 왼쪽 축에 놓고 진단은 오른쪽에 둔다.
저장 중·실패는 기존 status/alert로 보이며 저장 완료 상시 문구는 두지 않는다.
목록 대화상자는 기존 Dialog의 닫기·포커스 복귀를 사용한다.

placeholder는 예시·빈 값 표시이며 label·필수 조건을 대신하지 않는다. 필요한 제약은 label 가까이 둔다. AI 설정의 값·자동 저장은 [비서 계약](main-agent-v1.md#연결과-설정)이 소유한다.

문서 찾기·바꾸기는 본문 위의 좁은 막대에서 공통 compact Input과 접근성 이름·placeholder를 함께 사용한다. 바꾸기 행은 요청할 때 펼쳐지며, 입력칸의 왼쪽과 동작 버튼의 높이를 맞춘다. 개수와 오류는 막대 안에 표시한다. [찾기·바꾸기 계약](editor-ux-shell-v1.md#find-in-document-1982)

## P06 빈 상태와 작성 시작

- **목적·사용/비사용:** 무엇이 비었는지와 다음 행동을 보여 준다. UI 안내를 실제 문서 콘텐츠로 저장하거나 빈 작성 자리를 모두 숨기지 않는다.
- **공용 빈 화면 안내:** 비서 패널과 플러그인 화면의 `EmptyState`는 제목과 필요한 설명, 다음 행동 버튼을 가운데에 배치한다. 주변 화면의 바탕을 그대로 사용한다. [1440px 플러그인 좁은 본문](assets/empty-state-1898/after-plugin-narrow-1440-light.png) · [전체 폭 본문](assets/empty-state-1898/after-plugin-full-1440-light.png) · [640px 좁은 본문](assets/empty-state-1898/after-plugin-narrow-640-light.png).
- **현재 기준:** [DocumentTitle](../../apps/editor/src/document-title.tsx)은 기존 title slot 높이를 유지하며 작은 UI 서체의 `제목 추가(선택)` / `Add a title (optional)`을 보이고, 입력 즉시 제목 서체로 전환한다. [pending Figure][figure-view]는 `이미지 선택` / `Mermaid 작성` 버튼으로 기존 picker·원문 편집을 연다. 선택 진입·취소만으로 문서 내용을 확정하지 않는다. [빈 caption hint](editor-visual-language-v1.md#state-rules), 빈 본문의 작성 안내와 빈 목록의 항목 안내는 기존 규칙을 유지한다. 검색·자원 목록의 빈 결과와는 구별한다.
- **사용처:** U01/U03–U06 빈 그림·원문·표·미주, U12 제목·본문, U21 검색/탐색, U23/U25 파일·참고문헌 빈 상태.

## P07 입력 오류와 알림 센터

펼치기·항목 추가처럼 직접 누른 결과와 검색 결과의 줄 수를 제외하고는 오류·안내·개수·결과·늦은 응답이 이미 보이는 칸·단추·목록의 위치와 창 크기를 바꾸지 않도록 하며, 잠시 가리는 것과 미는 것이 부딪치면 밀지 않는 쪽을 고른다.

[업무 흐름의 여러 오류](assets/steady-layout-3073/after-workflow-1440-light.png)와 [표 필터의 범위 오류](assets/steady-layout-3073/after-filter-1440-dark.png)는 입력에 붙이고, [미적용 초안](assets/steady-layout-3073/after-draft-640-dark.png)과 [신호 검색 개수](assets/steady-layout-3073/after-signals-1440-light.png)는 기존 줄에서 표시한다.

- **다시 불러온 문서의 복구 사본:** 미확정 편집의 사본이 남아 있으면 알림 센터에 파일명과 **복구 기록 확인**을 표시한다. 폴더 삭제 거절은 이동 단추에 붙는 `FieldError`에서 복구 사본을 확인할 곳을 알려 준다. [저장과 복구](editing-session-save-v1.md#빠른-저장-1983)를 따른다. `recovery-reload`가 두 상태의 위치와 복구 진입을 확인한다.

- **웹 탭 위의 알림:** [웹 탭](editor-ux-shell-v1.md#web-tabs-3032)의 멈춘 화면을 누르면 자동 목록과 플러그인 정보 카드가 종으로 접힌다. 오류를 포함해 항목과 개수는 유지하며, 종을 눌러 다시 확인한다. ✕는 기존대로 항목을 닫는다.

- **목적·사용/비사용:** 피드백이 나타날 때 읽던 내용과 컨트롤의 위치를 유지한다. 작업 결과와 백그라운드 소식은 ① 알림 센터, 입력 오류와 대화상자 내부 실패는 ② 붙는 말풍선, 대상의 오류·연결·로딩은 ③ 내용이 있던 자리에 표시한다.
- **배치:** 알림 버튼은 작업 막대 아래 묶음의 설정 바로 위에 있고, 직접 연 목록은 버튼 오른쪽에, 경고·오류 자동 목록은 작업 막대 바로 오른쪽 창 아래에서 열린다. 세부는 [Layout Rules의 알림 배치](editor-layout-rules-v1.md#activity-bar-notifications-1994)를 따른다.
- **현재 기준:** [NotificationCenter](../../apps/editor/src/components/ui/notification-center.tsx)는 창의 App 인스턴스에 하나만 둔다(#792). 알림이 없어도 중립 버튼이 항상 보이고, 열면 “알림 없음” / “No notifications”를 표시한다. 열린 모든 문서의 적용된 번호 경고·저장 실패·지속 파일/Host 오류·앱 메시지와 적용된 Mermaid 렌더 실패를 모은다. 문서 이름과 문제 위치 이동을 제공하며 위치 없는 앱 메시지는 이동 없이 표시한다. [MessageArea](../../apps/editor/src/shell/MessageArea.tsx)는 기존 메시지의 등록·일회 안내 만료를 맡는다. 미적용 초안의 Save/Source 범위 설명은 아래 탭 줄 상태 표시로 제공한다(#839 소유자 결정). 문서 상단/번호 폼 대신 센터에 경고를 표시하며 저장 실패의 기술적 상세·다중 위치 탐색과 문서 안 빨간 테두리는 유지한다.
- **현재 생명주기:** 새 경고·오류와 자동 펼침 동작이 지정된 알림은 초점을 옮기지 않고 목록을 펼친다. 원인별 안정적인 ID를 쓰며 샘플 준비·복구 저장소 등 독립 원인을 합치지 않는다. 토글의 이름·툴팁은 “알림” / “Notifications”이며, 접근성 설명은 알림이 있으면 최고 심각도·개수, 없으면 “알림: 없음” / “Notifications: none”을 포함하고, 새 항목은 펼침과 독립된 polite live region에서 한 번 알린다. 접은 목록은 항목 제거·안내 추가로 다시 펼쳐지지 않는다. 마지막 알림이 없어지면 자동으로 접으며, 사용자가 마지막 항목을 닫으면 알림 버튼으로 focus를 돌린다(#986). 같은 종류가 둘 이상이면 접힌 묶음으로 모으고 한 항목이면 기존 행을 유지한다(#1005; 아래 기준). 일회 안내는 기존 5초 수명과 Undo를 유지한다. 원인 제거 시 항목을 없애고, 닫은 원인은 탭 전환·무관한 편집에서 숨김을 유지하다가 제거 후 재발하면 다시 표시한다. 탭을 닫으면 그 탭의 원인도 제거한다. 알림·접힘·숨김은 창 메모리에만 두고 문서·복구 기록에 쓰지 않는다. 저장 실패는 기존 계약대로 다음 성공한 Save가 해소하며, 편집 후 위치가 낡으면 재저장을 안내한다. Core/Host의 저장 허용·거부를 재판정하지 않는다.
- **남기는 문맥 표시:** 미적용 초안은 탭 줄의 저장 버튼 왼쪽에 `미적용 초안` / `Unapplied draft` 상태로 표시한다. 모든 폭에서 아이콘 한 자리의 폭을 유지하고 초안이 있을 때 아이콘만 보인다. hover·keyboard focus 시 기존 Save/Source 안내 전문을 보여 주며 접근성 이름에도 짧은 이름과 전문을 포함한다. 읽기·편집·소스 모두 같은 문서의 상태를 표시하고 기존 미저장 점과 구분한다. 일회 안내·알림 센터 항목·초안 위치 이동 동작으로 만들지 않는다. 표시·해제 시 문서 좌표와 native scroll이 변하지 않으며 초안이 없는 평소에도 문서 위 빈 공간을 확보하지 않는다. 입력칸 오류는 해당 컨트롤의 말풍선, Mermaid **초안** 미리보기 오류는 미리보기의 자리를 사용한다. 파일 선택의 이름 오류와 Settings 선택값 저장 오류는 해당 컨트롤의 말풍선에, 폴더 목록의 불러오기 실패는 목록 자리에 표시한다. 강조 세트 가져오기 실패는 창 알림 센터에 표시한다. 열린 Source/Recovery 비교 등의 읽기 실패는 그 화면 상태를 설명하는 P12 문맥 정보여서 화면 안에 둔다. 참고문헌 completeness는 ADR-0008 동결 범위를 유지한다. 블록의 짧은 미리보기 불가 표시는 위치 표식이며 상세 실패를 중복 출력하지 않는다. 폼 입력칸 연결은 아래 현재 기준을 따른다.
- **Desktop 연결 실패:** 작업 막대 서비스 버튼의 표시가 모양까지 바뀌고, 처음 연결하지 못하면 주 창이 복구 Dialog를 한 번 연다. 연결된 뒤의 단절은 알림의 **문제 해결…**로 열고, 카드의 **다시 연결**이 실패하면 바로 연다. 창을 닫으면 알림으로 돌아간다. 상세 정보는 접어 둔다. [Desktop 연결 계약](desktop-distribution-v1.md#shared-daemon-desktop)의 무응답 확인을 통과한 경우만 **강제로 다시 시작**을 표시하며 공용 위험 확인 창의 취소에 먼저 초점을 둔다.
- **플러그인 새 버전:** 기본 창의 종에 설치 가능한 새 내용을 정보 알림 한 건으로 모은다. 목록을 자동으로 펼치지 않는다. [플러그인 관리]로 한 건이면 해당 상세를, 여러 건이면 사이드바를 연다. 플러그인 사이드바나 상세 탭이 보이는 동안 확인한 내용 식별자를 이 브라우저에 플러그인별로 기억해 알림을 내리고, 같은 버전이라도 내용이 바뀌면 다시 알린다. [알림 한 건](../reviews/assets/plugin-updates-2581/light-one.png) · [여러 플러그인](../reviews/assets/plugin-updates-2581/dark-many.png) · [설치된 플러그인](assets/plugin-browse-2943/list-1440-light.png).
- **Desktop 새 버전:** 알림 센터에 등록하지 않고 제목 줄의 [업데이트]로 알린다. 그 버튼으로 시작한 업데이트가 거절된 때만 이유를 오류 알림 한 건으로 표시한다. [Desktop 업데이트 계약](desktop-distribution-v1.md#update-lifecycle-and-work-protection).
- **플러그인 화면:** 화면의 작업 알림은 [`ui.Notifications`](plugin-screens-v1.md#화면-알림-2056)로 등록한다. 입력과 대화상자 오류는 `ui.FieldError`, 대상의 로딩·연결·읽기 상태는 `ui.InPlaceStatus`를 쓴다. [화면 계약](plugin-screens-v1.md#피드백의-세-자리-2206)을 따른다. 알림 카드에 화면 제목을 표시하고 해당 소스가 내려갈 때 정리한다. 새 거절은 이전 거절을 목록에서 빼고 새 ID로 올려, 이전 카드를 닫은 뒤에도 표시한다.
- **플러그인 정보 카드 (#2543, #2545):** 화면과 처리 코드의 새 `info`는 창 가운데에 폭이 일정한 카드 한 장으로 탭 줄 아래에서 내려왔다가 5초 뒤 위로 사라진다. 배경은 연한 강조색, 테두리는 강조색이며 목록에 경고·오류가 있어도 같다. 왼쪽 강조색 동그라미에는 소식을 보낸 플러그인의 아이콘을 작업 막대와 같은 한 가지 색 모양으로 표시한다. 대표 화면이 없어 아이콘을 알 수 없는 플러그인과 여러 플러그인의 묶음에는 종을 표시한다. 아이콘은 장식이며 접근성 이름을 더하지 않는다. 위에는 출처를 보조 글씨로, 아래에는 최신 문구를 본문 글씨로 두 줄까지 표시한다. 긴 출처와 두 줄을 넘는 문구는 말줄임하고, 포인터를 올리거나 키보드 초점을 주면 Tooltip에 전문을 표시한다. 초점을 옮기지 않고 기존 polite 영역으로 문구를 한 번 알린다. 시간이 지나도 종의 개수와 목록에는 남고, ✕를 누르면 카드에 모인 항목을 모두 목록에서도 숨긴다. 같은 원인 ID의 갱신과 첫 연결·재연결 때 이미 있던 알림은 카드를 띄우지 않는다.
  - 창이 보이지 않거나 초점이 없거나 설정이 열려 있으면 보류한다. 돌아오면 아직 남은 항목 중 현재 어느 분할 그룹에서도 화면 탭이 보이지 않는 플러그인의 소식만 함께 표시한다.
  - 같은 플러그인 여러 건은 윗줄에 ‘출처 · 새 알림 N개’를 표시한다. 한 건과 같은 플러그인 묶음 모두 열 화면이 있으면 최신 항목의 [열기] 단추를 둔다. 접근성 이름은 [플러그인 화면 열기]다. 여러 플러그인이면 윗줄에 ‘새 알림 N개’, 아래에 ‘출처: 최신 문구’를 표시하고 종 목록을 여는 [알림 보기]를 둔다. 여러 건의 화면 읽기 알림은 ‘새 알림 N건’이다. 새 항목이 더 오거나 카드에서 포인터와 키보드 초점이 모두 떠나면 5초를 처음부터 센다. 둘 중 하나라도 머무는 동안은 사라지지 않는다.
  - 자동·수동 목록을 보는 중이면 목록에만 추가한다. 카드를 보는 중에 경고·오류가 오면 자동 목록으로, 종을 누르면 수동 목록으로 바꾸고 카드를 다시 띄우지 않는다.
- **플러그인 처리 코드:** 같은 알림 센터의 카드에 플러그인 이름을 표시한다. 화면이 있으면 공용 보조 버튼으로 해당 화면을 연다. 새 `info`는 위의 플러그인 정보 카드로 알린다. 경고·오류는 자동으로 목록을 펼친다. 탭과 독립된 수명과 창별 닫기는 [처리 코드 알림](plugin-screens-v1.md#처리-코드-알림으로-열기-2205)을 따른다.
- **저장 표기 안내:** 정규 원문과 다른 Markdown은 저장 버튼 왼쪽의 중립색 ghost icon-sm `FileDiff`로 표시한다. 호버·키보드 포커스의 Tooltip에 “저장하면 표기가 정리됩니다”를 표시한다. 누르면 기존 저장 전 비교의 소스 탭이 열린다. 해당 상태에서는 메뉴와 명령 센터에서도 미편집 문서를 비교할 수 있다. 저장이 완료되면 표시를 내리고 정리한 줄 수가 양수일 때 기존 저장 상태의 Tooltip에 표시한다.

한국어 라이트 1440px [열기](assets/markdown-normalization-2068/01-open-1440.png) · [호버](assets/markdown-normalization-2068/02-hover-1440.png) · [소스 비교](assets/markdown-normalization-2068/03-comparison-1440.png) · [저장 결과](assets/markdown-normalization-2068/04-saved-1440.png), [1920px 열기](assets/markdown-normalization-2068/05-open-1920.png).

플러그인 정보 카드 한국어 1440px 한 건 [밝음](assets/plugin-news-2545/one-light.png) · [어두움](assets/plugin-news-2545/one-dark.png), 여러 플러그인 [밝음](assets/plugin-news-2545/group-light.png) · [어두움](assets/plugin-news-2545/group-dark.png), 긴 문구 [밝음](assets/plugin-news-2545/long-light.png) · [어두움](assets/plugin-news-2545/long-dark.png), [640px 밝음](assets/plugin-news-2545/narrow-light.png), [1920×1080 어두움](assets/plugin-news-2545/wide-dark.png).

- **진행 알림 정리:** Open 완료·취소처럼 모든 알림 producer가 제거되어 빈 상태로 돌아오면 polite live region의 이전 안내문도 지운다. 정상 문서 열기 뒤의 초기 무음 계약을 유지하며, 경고·오류의 재발 안내는 기존 원인 수명을 따른다.
- **저장 교정:** 문서 탭과 문서 보기는 빠른 저장 후 교정 결과를 창의 동일한 알림 센터에서 5초 경고로 표시한다. [빠른 저장](editing-session-save-v1.md#빠른-저장-1983)에서 revision 반영과 입력 보존을 정한다.
- **단추 폭:** 진행 문구가 달라질 때 본체 `Button`에 `pending`과 `pendingLabel`을 함께 준다. 두 문구와 각 아이콘을 같은 칸에 겹쳐 긴 쪽의 폭을 유지하고 현재 묶음만 화면과 접근성 트리에 표시한다.
- **붙는 말풍선:** 한 칸은 `<WithFieldError error={error}><Input /></WithFieldError>`로 감싸고 동작 실패는 `action`을 지정해 단추에 연결한다. 여러 칸에 걸친 오류는 `FieldError`에 직접 연결한다. 공용 Dialog와 Popover 안에서는 가장 가까운 표면에 텍스트 오류를 띄운다. 오류 안에 키보드로 조작할 단추가 있으면 기존 Popover의 초점 순서를 유지한다. 해당 입력 또는 실패한 동작에 붙고, 포커스나 폼의 배치를 바꾸지 않는다. 입력값을 거절하면 값을 보존하고 `aria-invalid`와 고유한 `aria-describedby`로 설명을 연결한다. 폼 전체 실패는 실행 버튼에 연결한다. 번호 제출 규칙은 #776을 따른다.
- **탐색기 이름 입력:** 트리 행의 `FieldError`는 입력에 붙여 띄우고 다음 행을 밀지 않는다. 거절한 값과 초점을 유지하고 입력에 오류를 연결한다. [탐색기 이름 입력](editor-ux-shell-v1.md#explorer-name-input-2409)을 따른다.
- **제자리 상태:** 렌더 실패·로딩·연결 불가 시 기존 미리보기·뷰어·상태 칸에서 `InPlaceStatus` 또는 `Status`를 사용한다. 짧은 상태와 현재 할 수 있는 행동을 표시하며, 기술적 상세가 별도로 필요하면 hover와 keyboard focus에서 읽을 수 있게 한다. 플러그인 화면 예제 1440px [밝음](assets/steady-default-3074/after-example-1440-light.png)·[어두움](assets/steady-default-3074/after-example-1440-dark.png).
- **파일 정보:** [기본 열기 동작](editor-ux-shell-v1.md#plugin-file-actions-2018)을 확인하는 동안 안내 글 자리에 `Status`의 `plain`·`progress`로 “불러오는 중”을 표시한다. `plugin-file-actions`에서 대기 중 닫기와 확인 후 자동 열기를 검증한다.
- **비서 패널:** 도킹과 오버레이 모두 복사·스킬 불러오기를 비롯한 패널 안 조작의 실패는 컨트롤에 붙는 말풍선, 응답 실패·중단은 해당 턴의 상태, 문서 열기처럼 패널 밖 작업의 실패는 창 알림 센터에 표시한다. 좁은 창에서는 오버레이를 닫으면 창 알림을 볼 수 있다.
- **백그라운드 비서 대화:** 대화 이름을 문맥에, 한 줄 근황을 본문에 둔다. 질문·승인 대기는 경고, 읽지 않은 실패는 오류 카드이며 보조 버튼 [대화 열기]로 해당 대화에 간다. 실패는 턴 ID로, 대기는 목록의 요청 ID로 식별한다. 요청 ID가 없는 대기는 근황으로 식별한다. [대화와 표시](main-agent-v1.md#대화와-표시)의 읽음과 대기 상태에 따라 카드를 제거한다.

비서 알림 1440px [한국어 밝음](assets/assistant-notifications-2340/after-1440-light.png) · [한국어 어두움](assets/assistant-notifications-2340/after-1440-dark.png).

- **알림 행:** 정보·경고·오류를 각각 아이콘과 접근성 이름으로 구별한다. 위치로 이동하거나 화면을 여는 동작은 보조 버튼으로 표시한다.
- **사용처:** U01–U16 문서 폼·번호·메시지·렌더 실패, U22–U25 설정·파일·복구·참고문헌 알림.

한국어 1440px 기준 화면은 [배포처 입력 오류](assets/feedback-2206/field-1440-light.png), [혼합 알림 목록](assets/feedback-2206/center-1440-light.png), [수식 미리보기 오류](assets/feedback-2206/in-place-1440-light.png)다.

### 같은 종류 묶음과 마지막 닫기

같은 등록 출처·문서 문맥·심각도·기존 메시지 유형의 알림이 둘 이상이면
기본 접힌 한 묶음으로 표시한다. `numbering-warning`, `mermaid-error` 등 기존
`testId`를 생산자가 이미 제공하는 유형 값으로 재사용한다. 유형을 특정하지 않는
error/notice/writeability-warning 및 유형 없는 메시지는 문구도 같아야 묶는다.
다른 문서나 등록 출처는 합치지 않는다. 등록 API·원인 ID·문서 의미는 변경하지 않는다.

묶음은 종류와 개수, 문서 대상을 표시한다. 기존 ghost/sm Button과 Lucide chevron으로
Enter/Space·클릭 펼치기/접기를 제공하고 `aria-expanded`/`aria-controls`로 연결한다.
묶음의 문서 문맥은 머리글에 한 번만 표시하고 내부 항목에서는 반복하지 않는다.
단일 알림은 기존 문맥 줄을 유지한다. 펼치면 원래 항목의 위치 이동·개별 닫기를 제공하며, 묶음의 X는 그 묶음만 닫는다.
한 항목만 남으면 기존 행으로 표시한다. 닫힌 원인의 재발 규칙은 기존과 같고,
묶음 펼침 상태도 창 메모리에만 둔다. 개별 닫기 뒤에는 남은 목록 동작으로 focus를
복귀시킨다. 마지막 항목을 닫으면 센터를 접고 알림 버튼으로 focus를 돌린다.
자연 해소·만료로 비면 센터는 접되, 센터 밖에서 편집 중인 focus는 유지한다.
빈 센터 버튼을 직접 열면 #837의 빈 상태 안내를 계속 볼 수 있다.

비서 상태·접수·질문은 [대화와 표시](main-agent-v1.md#대화와-표시), 계정·컨텍스트·사용량은 [질문과 사용량](main-agent-v1.md#질문과-사용량)을 따른다. 공급자 연결 상태는 해당 값의 자리에서 표시하고, 설정 요청 실패는 알림 센터에 표시한다. 진단은 [설정의 묶음과 줄](#설정의-묶음과-줄)을 따르고 경로만 mono metadata 12/16이다. Host 주소 설명은 12/18, 정보의 서비스 사실 행은 이름에 type-body, 값에 type-value-name을 쓴다. Host footer는 Settings와 같은 16px 슬롯·padding·8px 간격이며 공통 Status 상태 점은 슬롯 중앙에 둔다. 읽기 전용 실행 계정 줄은 Tab focus·Tooltip 없이 보조기술 이름만 둔다.

계정·한도는 입력 상자 아래 사용량 줄의 hover/keyboard-focus Tooltip과 AI Settings에서 같은 부품으로 표시한다. 날짜는 당일이면 시각만, 그 외에는 숫자 월/일과 시각으로 표시하고 연도·초를 생략한다. 로그인 방법과 기간은 지역화한다. 한도 행은 max-w-md Tooltip 안에서 한 줄을 유지한다. 조회 실패는 Tooltip의 짧은 Unavailable이며 전송을 막거나 대화 오류로 보내지 않는다. 성공한 빈 응답은 No usage information으로 표시한다. 개별 잔여량·과금 경고도 같은 짧은 표현을 사용하며 과금 경고는 기존 대비 면 안의 bold text로 표시한다.

비서 설정의 공급자 행은 공용 plain Status로 마지막 연결 상태를 표시하고, 마지막 확인 시각은 hover/keyboard-focus Tooltip에 둔다. 다시 열면 마지막 결과를 표시하면서 재확인한다. 확인 중 모델이 이미 있으면 계속 선택할 수 있으며, 새 목록에 선택한 모델이 없으면 다른 모델을 고르도록 안내한다. 기존 `assistant` 브라우저 시나리오가 진단을 보류한 채 모델 설정과 비서 입력을 조작할 수 있는지 검증한다.

## P08 읽기 미리보기

미주 미리보기는 이동 안내 문구 없이 본문을 표시하고 원래 참조의 접근성 이름·클릭 이동을 유지한다([읽기 계약](editor-ux-shell-v1.md#endnote-and-citation-reading-previews-752)).

- **현재 기준:** [ReadingPreview](../../apps/editor/src/ReadingPreview.tsx)의 공통 폭 상한·간격·그룹 경계, Esc dismiss, 입력 중 억제와 focus/selection 비탈취를 유지한다. 오류도 읽기 정보다. 카드 안 Edit/Apply·재귀 preview를 넣지 않으며 긴 콘텐츠를 임의로 생략하지 않는다. 카드 상한을 넘는 문서 안 대상은 왼쪽 위부터 보이고 넘친 가장자리를 흐리게 한다([대상 미리보기](editor-ux-shell-v1.md#in-document-target-previews-1958)).

- **목적·사용/비사용:** 미주·인용·상대 이미지 링크와 문서 안 링크·번호 참조를 읽는 중 문맥을 보충한다. 편집 폼, 외부 URL, 대상이 없는 참조의 tooltip, 클릭 이동은 같은 카드로 바꾸지 않는다.
- **사용처:** U15 미주·인용·이미지 링크 읽기, U08–U10 링크·인용·교차참조의 읽기 진입 경계와 대상 미리보기.

## P09 metadata와 블록 도구

편집기 본문과 읽기 전용 문서 보기는 같은 블록 윤곽으로 블록의 범위를 표시한다. `ui.LinkedDocumentView`는 문서 보기와 자료 영역 양쪽의 대응 항목에 같은 윤곽을 적용한다. [상태 색](editor-visual-language-v1.md#블록-윤곽과-연결-띠)과 [배치 기준](editor-layout-rules-v1.md#alignment-and-ownership)을 따른다.

- **목적·사용/비사용:** 짧은 속성과 구조 작업의 진입을 구분한다. 표의 행·열 선택 도구나 미주 복귀 번호를 일반 metadata 도구로 대체하지 않는다.
- **현재 기준:** [그림][figure-view]·[수식][equation-view] NodeView의 객체 도구 줄(P03)과 높이를 차지하지 않는 metadata. [표 #793](table-interaction-v1.md#whole-table-tools-793)은 가로 스크롤 밖 상단 행에 속성 버튼과 metadata를 둔다. 표 전용 기타 메뉴는 없으며 삭제는 다른 객체처럼 블록 메뉴와 선택 뒤 Delete로 한다. 표는 앞 문단·열 핸들과 겹치지 않도록 상단 행의 공간을 항상 확보하며 도구 표시로 본문 높이를 바꾸지 않는다. 행·열 손잡이를 표시해도 캡션 간격은 유지한다. 본문 폭 원문 폼은 속성 팝오버와 별도 표면이다(#788).
- **사용처:** U01–U06 그림·수식·표·미주, U11 절 label, U18 블록/표 구조 도구.
- **본문 진입 (#223):** 본문 우클릭과 편집기 안 Shift+F10·메뉴 키도 U18의 기존 여백 핸들 블록 메뉴를 연다. 표·그림·수식도 같은 항목·명령·Undo/Redo를 쓰고, 그 앞에 객체 도구 줄과 같은 이름의 속성·내용 항목이 온다([본문 메뉴 계약](editor-ux-shell-v1.md#body-block-context-menu-223)).

편집 모드 제목 깊이 H1–H6은 왼쪽 여백에 상시 표시하고 같은 줄 블록 핸들이 보일 때만 숨긴다. 읽기·소스·텍스트 모드에서는 숨긴다. 표현은 [Visual Language 상태 규칙](editor-visual-language-v1.md#state-rules)이 소유한다. 글 흐름의 focus 막대 범위도 해당 계약을 따른다.

[제목 절 접기](editor-ux-shell-v1.md#heading-folding-521)는 읽기·편집에서 기존 블록 여백의 바깥쪽에 공용 ghost 아이콘 Button과 Tooltip을 두며 삽입·이동 열은 문단과 공유한다. 헤딩 첫 줄과 조작의 세로 중심을 맞추고, 접힘은 본문과 개요의 오른쪽 화살표로 표시한다. 이미 접힌 절과 접을 수 있는 제목은 여백에서 바로 조작할 수 있다. `heading-folding` 브라우저 시나리오가 읽기·편집 상태 공유와 자동 펼침을 검증한다.

Mermaid 종류 배지는 metadata 서체·text 대비·muted 표면을 사용하며 선택 상태에는 interaction-soft fill·interaction border를 더한다. 상단 공간을 확보해 앞 블록 선택 테두리와 겹치지 않는다.

## P10 메뉴와 선택 도구

[새 웹 탭](editor-ux-shell-v1.md#web-tabs-3032)의 ⋯와 우클릭은 같은 행 작업을 DropdownMenu와 ContextMenu로 연다. [주소 제안](assets/web-favorites-3069/suggest.png)은 입력칸에 초점을 둔 채 listbox의 현재 항목만 이동한다.

ContextMenu 항목 실행 뒤 닫힐 때 focus가 메뉴 안이나 body에 남아 있으면 trigger로 복귀한다. 동작이 메뉴 밖 입력칸·대화상자 등으로 focus를 옮겼으면 유지한다. 사라졌거나 focus를 받을 수 없는 trigger에는 복귀하지 않는다. 항목 실행 없는 Esc·바깥 클릭의 닫기 동작은 기존 공통 부품을 따른다.

- **현재 기준:** [CommandMenu](../../apps/editor/src/CommandMenu.tsx)와 [공용 메뉴 행](editor-ux-shell-v1.md#unified-action-menus-516)을 유지한다. 같은 action의 icon·문구·disabled 이유를 맞춘다. 값 선택에는 current check, 서식에는 pressed, 실행에는 동사를 쓴다. 검색 active와 선택된 값은 구별한다.

- **목적·사용/비사용:** 동작·값 선택·검색을 구별한다. combobox·tree·toolbar를 모양 때문에 하나의 menu로 합치지 않는다.
- 공통 ContextMenu는 하위 메뉴를 오른쪽 화살표로 표시하고 독립 체크 항목을 바꿀 때 열린 메뉴를 유지한다. 체크 표시가 없는 행도 같은 글자 시작선에 맞춘다. [화면 부품 계약과 갤러리](plugin-screens-v1.md#화면-부품)를 따르며 `plugin-screen-code`에서 키보드·포인터 동작을 확인한다.
- **동작과 검색 묶음:** 탐색기·탭의 ContextMenu는 보이는 동작 묶음 사이에 DropdownMenu와 같은 스타일의 구분선을 쓴다. [커맨드센터](editor-ux-shell-v1.md#command-center-363)는 이름 있는 Combobox 그룹과 공용 `type-group-title`을 쓰며, 방향키는 그룹 경계를 건너 다음 결과로 이동한다.
- **선택지 묶음 (#1034):** 문서 보기·번호 방식·갤러리는 기존 Button 세그먼트를 일반화한 내부 ChoiceGroup을 사용한다. 필수 단일 선택과 Tab/Enter/Space 계약·토큰을 보존한다. U17 독립 서식, U18 표 selection/메뉴, U21 탭 키보드 소유권은 그대로 유지한다([선택지 분류](ui-decision-table-v1.md#선택지-분류)).
- **플러그인 배지 (#2647):** 현재 건수나 상태는 작업 막대 아이콘에 표시한다. 더 보기에는 접힌 항목 중 오류·경고·정보 순으로 점 하나를 표시하고 목록 행 끝에 각 배지를 둔다. 버튼의 접근 가능한 이름과 Tooltip은 이름 뒤에 표시 건수(최대 99+)와 경고·오류를 붙인다. 정보 점은 “알림 있음”으로 읽는다.
- **작업 막대 (#1817):** [작업 막대](editor-ux-shell-v1.md#activity-bar-671--1817)는 세로 toolbar 하나(Tab 정지점 하나, 위·아래·Home·End 이동)이며 메뉴로 합치지 않는다. 위 묶음의 탐색기·비서·플러그인 항목은 사이드바 보기를 고르며 지금 보이는 보기의 항목을 다시 누르면 사이드바를 닫는다. 보고 있지 않은 비서 대화들의 상태는 작업 막대가 보이는 동안 비서 항목에만 붙이고 제목 줄 비서 버튼은 패널 여닫기만 한다. 작업 막대가 숨는 탭 전체화면에서만 제목 줄 버튼이 상태를 붙인다([비서 상태](main-agent-v1.md#대화와-표시)). 아래 묶음의 알림 버튼은 history 경계 밖에 있어 위·아래 이동에는 포함되지만 자기 Tab 정지점을 따로 가진다. 색 모드는 막대 아래 묶음의 아이콘 토글로 현재 값을 아이콘·접근성 이름·Tooltip에 보이고 Settings·명령 센터와 같은 저장·적용 경로를 쓴다([계약·검증](editor-ux-shell-v1.md#color-mode-entry-798)). '더 보기'는 검색 Input과 아이콘·이름 행의 Popover, [서비스 버튼](editor-ux-shell-v1.md#background-service-2869)은 연결 상태를 Popover로 연다. [사용자 카드](editor-ux-shell-v1.md#user-button-2797)는 시작 화면의 인사말에서 연다.
- **메뉴 쌓임 (#223):** 공용 CommandMenu는 고정 문서 viewport의 stacking context 밖 Portal에서 파일·탭 메뉴와 같은 층을 쓰므로 알림 버튼이 행을 가리지 않는다. 원래 문서의 위치·스크롤·그룹 경계와 미주 소유권을 유지하며, 표는 기존 Popover Portal을 유지한다. 알림 버튼의 위치·동작은 바꾸지 않는다.
- **사용처:** U17 서식 toolbar, U18 블록·표 메뉴, U19 코드 언어/callout, U20 파일·탭 메뉴, U21 검색·탐색, U09–U10 인용·참조 후보.
- **본문 메뉴 경계 (#223):** U18은 마우스 위치 또는 현재 블록의 커서 옆에서 같은 CommandMenu를 쓰고 문서 viewport 안으로 배치한다. 선택된 글자 안·입력칸·코드/수식 원문·읽기/읽기 전용에서는 기본 메뉴를 유지하며 클립보드 항목은 추가하지 않는다. 선택 밖 우클릭은 대상 커서/블록으로 이동한다. Esc·닫기는 편집기 선택/focus를 복원하고 다른 control 클릭은 정상 focus 인계를 유지한다. 파일·탭 우클릭과 폴더·Outline은 바꾸지 않는다.
- **선택·overlay 위치 (#838):** 선택 툴바는 선택 글자를 가리지 않도록 위 공간이 부족하면 아래로 뒤집고, 선택이 콘텐츠 viewport 밖이면 숨긴다. 스크롤로 돌아오면 기존 선택의 툴바를 다시 보인다. 같은 경계 훅의 링크·교차참조·인용 폼, slash 메뉴와 읽기 미리보기도 대상과 겹치지 않는 쪽에 배치한다. 초안의 유지·적용·Esc 취소는 P04 그대로다. 치수·화면 밖 폼의 기존 접근은 [Layout Rules](editor-layout-rules-v1.md#alignment-and-ownership)를 따른다.

하위 폴더 삭제·휴지통 미지원 이유와 트리 키보드는 [Shell 계약](editor-ux-shell-v1.md#child-folder-trash-1401), 비서 명령과 스킬 후보는 [비서 계약](main-agent-v1.md#현재-한계)을 따른다. 숨은 탭 목록은 공용 DropdownMenu로 가려진 탭 수·이름·미저장 상태를 제공하며 키보드 선택으로 탭을 드러낸다.

탐색기의 열 수 있는 파일과 기존 탭을 끌 때, [그룹과 탭 줄](editor-ux-shell-v1.md#two-editor-groups-488)은 기존 포인트 색 토큰으로 삽입선이나 놓을 문서 영역을 표시한다. 표시는 드래그 중에만 보이며 탭이나 문서의 배치를 밀지 않는다.

[탐색기 파일 이동](editor-ux-shell-v1.md#explorer-file-move-2201)은 다른 트리에서도 같은 포인트 색으로 놓을 수 있는 위치를 표시한다. 이동 결과와 [그림 참조를 확인할 수 없을 때의 거절](assets/explorer-targets-2662/cross-refusal-1440-ko-dark.png)은 공용 알림 센터에 표시한다.

## P11 선택값·보기·탐색

- **목적·사용/비사용:** 값의 수와 의미에 맞는 선택 표현을 쓴다. 겉모양이 같아도 문서 값·보기 모드·탐색의 role과 저장 범위를 합치지 않는다.
- **현재 기준:** [DocumentActions](../../apps/editor/src/shell/DocumentActions.tsx)의 `읽기 | 편집 | 소스` / `Read | Edit | Source` 보기 segment(#849, 28px track, 탭별 일시 상태). 읽기는 기존 편집기의 입력·도구를 막고 초안을 유지하며, 일반 Markdown 텍스트 탭은 읽기/편집을 제공하고 다른 텍스트 종류에는 전환을 보이지 않는다([계약](editor-ux-shell-v1.md#read--edit--source-849)). [DocumentSettings](../../apps/editor/src/shell/DocumentSettings.tsx)의 문서 값, Settings의 기기 설정. 보기·탐색의 toggle/tablist와 문서 draft는 서로 다른 의미다.
- **사용처:** U09–U10 인용·참조 값, U13–U14 문서 설정·번호, U19–U22 언어/종류·메뉴·보기/탐색·앱 설정.

비서 패널(#931, #3025)은 U22 AI 설정과 같은 모델·강도 목록을 쓴다. 입력 상자의 ghost Button 하나가
공급자·모델·강도·Copilot 모드를 묶은 DropdownMenu를 열고, 쓰기 범위는 옆의 ghost Button이 따로 연다.
모델 메뉴의 묶음은 DropdownMenuRadioGroup이며 모델은 Check가 있는 세로 목록, 추론 강도는 한 줄 눈금 막대, 나머지는 보기 segment와 같은 한 줄이다.
패널의 프로바이더·모델·강도·쓰기 범위·Copilot 모드는 해당 대화에만 적용한다.
프로바이더는 대화 생성 뒤 잠그고 쓰기 범위는 다음 turn부터 적용한다. 실행 중 모델·강도는 잠근다.
대화 언어 선택은 없으며 사용자 메시지 언어를 따른다. U22의 AI 기본 언어는
대화 없이 시작된 작업에만 적용한다. 파일은 Explorer와 탭의 ContextMenu **채팅에 추가**나 비서로 끌어 놓기(다른 프로그램의 파일 포함)로
제거 가능한 초안 칩에 추가하며 `@`는 일반 글자다. 칩에는 파일 이름, 공용 Tooltip에는 전체
경로를 표시한다([현재 계약](main-agent-v1.md#대화와-표시)).

대화 기록은 semibold 제목과 별도 시각·폴더 보조 줄, 전체 경로 Tooltip을 사용한다. 마지막 대화 기억은 [단일 연결 계약](main-agent-v1.md#대화와-표시)을 따른다.

표 보기 값의 문서별 기기 환경설정·checkbox 메뉴·Settings 기본값은 [표 계약](table-interaction-v1.md#per-document-table-presentation-902)이 소유한다.

## P12 모달·파일·복구·설정 범위

- **설정 알림:** 제목 줄의 알림 단추는 절대 위치를 쓴다. 알림이 생기거나 사라져도 제목 줄의 높이와 아래 범주·설정 항목의 위치를 유지한다. `desktop-updates`에서 저장 중 재시작이 거절될 때 창과 조작 위치를 확인한다.

- **현재 기준:** 기존 [UnsavedChangesDialog](../../apps/editor/src/shell/UnsavedChangesDialog.tsx), [DangerConfirmation](../../apps/editor/src/components/ui/danger-confirmation.tsx), 파일 dialog·비교 화면을 유지한다. 제목→대상→설명/문제→명시적 동사 action, 안전한 취소·focus 복귀, busy 중 중복 실행 방지가 기준이다. 앱 설정은 분류 목록과 상세 내용이 있는 큰 공용 Dialog다. file preview·단축키는 읽기 dialog다. U24의 문서·플러그인 미저장 확인은 [확인할 탭 수에 따른 위치](editor-layout-rules-v1.md#tab-close-confirmation-2551)를 쓴다. 업데이트 전 [모두 저장 확인](desktop-distribution-v1.md#save-before-updating-770)은 여러 탭이 대상이므로 창 가운데의 공용 Dialog를 쓴다.

- **닫힘 전환 중 포커스:** 글자 수·단축키·참고문헌 연결, 폴더 열기·이미지 선택·새 문서·새 폴더·플러그인용 새 파일, 문서 열기 거절·다시 불러오기·미저장 확인, 비서 모델 목록·파일 첨부, 복구 기록 삭제 확인과 플러그인 추가·배포처 대화상자는 닫히는 동안 바깥 클릭으로 옮긴 포커스를 유지한다. 바깥으로 포커스를 옮기지 않고 취소하면 각 창의 기존 복귀 위치로 돌아간다. 문서 생성이나 파일 선택 결과가 포커스를 넘기는 경우 각 작업의 인계 규칙을 따른다.

- **복구 기록 확인:** 시작 화면과 문서를 다시 불러온 뒤의 알림에서 같은 [복구 확인 창](editing-session-save-v1.md#recovery-review-layout-contract)을 연다.
- **목적·사용/비사용:** 파일·복구·파괴 작업은 대상과 결과를 확인한다. metadata의 Done/바깥 적용을 이식하거나 기기 설정을 문서 Save에 묶지 않는다.
- **사용처:** U22 앱 설정, U23 파일/폴더 picker·새 이름, U24 미저장·삭제·저장/복구 비교, U25 미리보기·단축키·참고문헌 연결.
- **CSV 열기 (U25)** [시계열 뷰어 계약과 캡처](timeseries-viewer-v1.md#열기와-수명)에 따라 해석기 선택과 파일 정보 Dialog에 거절 이유와 가능한 동작을 함께 둔다. `timeseries`와 `timeseries-readers`에서 머리 줄 후보에 따른 읽기 설정 진입을 확인한다.
- **키보드 경계 (#831):** 공용 Dialog는 native Undo/Redo가 modal 밖 입력·초안으로 이동하거나 수정하는 것을 차단한다. modal 안 입력의 자체 Undo/Redo는 유지하고, Escape는 활성 modal만 닫아 바깥 미적용 초안을 보존한다. 명령 센터도 같은 경계를 쓴다. 비모달 알림 센터의 문서 history는 유지한다. [현재 Undo 계약](document-editing-v1.md#shared-history-and-editing-boundaries).

설정의 초점·초안 보존·저장 범위와 [기준 캡처](editor-ux-shell-v1.md#settings-modal-2410)는 Shell 계약을 따른다. 설정 동작의 오류는 모달 안에서 공용 알림 부품으로 표시한다. 파일·폴더 삭제는 [Shell 계약](editor-ux-shell-v1.md#child-folder-trash-1401), 앱 초기화는 [초기화 계약](app-reset-v1.md)을 따른다. 실행 계정은 [Shell 계약](editor-ux-shell-v1.md#활성-host-실행-계정-1199)이 소유한다.

저장·복구 비교의 800px 이하 변경 블록 라벨·문맥 한 번 표시는 [비교 계약](editing-session-save-v1.md#pre-save-visual-comparison-1201)을 따른다. PDF는 transient 이미지 Dialog와 달리 [읽기 작업 탭](editor-ux-shell-v1.md#read-only-pdf-tabs-1337)을 쓴다. 공급자 원본 로그는 별도 열람면 없이 기존 Button·Tooltip으로 외부 열기·파일 위치를 제공하며 [Desktop 지원 경계](main-agent-v1.md#현재-한계)를 따른다.

[시계열 정의 파일 선택](timeseries-viewer-v1.md#해석기와-정의-파일)도 U23의 FolderDialog를 사용한다. 열린 폴더의 목록에서 고르고 유효한 후보를 선택한 상태로 시작할 수 있다. `timeseries-readers`에서 목록 Enter와 새 로그의 미리 선택을 확인한다.

[새 문서](editor-ux-shell-v1.md#new-document-entry-553)와 [플러그인 새 파일](plugin-screens-v1.md#새-파일-위치와-이름-2098)은 다른 이름으로 저장과 같은 NewDialog의 [저장 창](folder-picker-v1.md#save-window-2728)을 쓴다. 폴더 목록은 U23 FolderDialog와 같은 부품이며 고른 위치는 창에만 반영한다. `new-document`와 `vite-plugins`에서 빈 즐겨찾기와 이름 입력 보존을 확인한다.

플러그인 화면의 파일·PDF·문서·폴더 선택도 U23의 기존 FolderDialog를 재사용한다. 목록·이동 줄·시작 위치·선택 footer의 공통 배치와 조작은 [선택 창 계약](folder-picker-v1.md)을 따른다. 기존 파일·폴더의 시작 위치·Host 범위·필터·취소는 [화면 계약](plugin-screens-v1.md#파일폴더-선택과-문서-열기)을 따른다.

### 플러그인 설정

플러그인 상세의 접힌 [상세 정보]에 SDK 버전과 실행 권한 안내를 둔다. SDK 표시와 최초 활성화의 신뢰 확인은 [Editor UX Shell](editor-ux-shell-v1.md#plugin-settings-2125)을 따른다.

공식 배포처와 설치된 플러그인은 [목록과 상세](editor-ux-shell-v1.md#plugin-settings-2125)를 공유한다. 목록의 ghost Button에는 아이콘·이름·한 줄 설명과 주의할 상태가 있고 현재 항목은 선택 바탕·`aria-current`로 구별한다. 한 행은 한 정지점이며 Shift+F10으로 ContextMenu를 연다. Switch와 켜짐/꺼짐 글자는 상세 이름 아래에 둔다. 설치·출처 전환과 플러그인 제거는 상세의 단추 아래 Popover에서 확인하며 취소에 첫 포커스를 두고 취소하면 원래 단추로 돌아간다. 제거는 삭제 범위를 알리고 destructive Button을 쓴다.

설치 목록의 [업데이트 확인]은 전체 등록을, 상세에서는 해당 등록만 확인한다. 새 내용이 있는 행에는 강조색의 새 버전 표시와 점 없는 Status plain, 상세에는 업데이트 단추를 둔다. 설치됨 옆의 [모두 업데이트]는 한 번에 하나씩 적용하며 전체 수와 현재 순서를 표시한다. 실패 사유는 상세의 Tooltip에, 전체 최신 상태는 검색칸 아래에 표시한다. 일반 설정과 비밀값의 title은 label, description은 Tooltip이다.

켜고 끄기나 업데이트가 실패하면 목록의 오류 표시와 상세의 오류 Status plain과 자세히 보기 Tooltip에 표시한다. 설치본이 바뀐 상세는 식별자와 복구에 사용하는 출처를 표시하고, 이름 아래 보조 버튼 [다시 설치]로 Host의 reload를 요청한다. 대기 중인 버튼에는 “다시 설치 중…”을 표시한다. 폴더 경로 입력과 GitHub 주소 찾기의 오류는 입력 곁에 둔다. 고른 폴더의 추가가 거절되면 폴더 대화 상자 안에 오류를 표시하고 입력 경로를 유지한다. 목록 읽기와 전체 업데이트 확인 등 목록 공통 요청이 실패하거나 해당 행이나 열린 대화 상자가 없는 실패는 알림 센터에 한 번 표시한다.

자동 또는 직접 켜는 동안 행은 진행 Status “불러오는 중”을 표시한다. Host가 30초 경과를 알리면 경고 Status “응답이 늦음”과 상세의 보조 버튼 [다시 시작]을 표시한다. 상태의 설명은 자세히 보기 Tooltip에 둔다. 실패하면 “플러그인 오류”와 [실패 종류](plugin-stage1-v1.md#수명과-공용-작업)에 맞는 Tooltip을 표시한다. 준비 전 프로세스 종료에는 정해진 안내를, 그 밖의 실패에는 구체적인 사유가 있으면 그 사유를 표시한다.

GitHub에서 추가하거나 업데이트를 적용하는 동안 해당 작업 위치에 단계 순서를 한 줄로 표시한다. 완료는 체크, 현재는 진행 아이콘, 남은 단계는 원, 건너뛴 단계는 짧은 선, 실패는 ×로 구분한다. 현재 단계는 이름과 함께 받은 용량 또는 경과 시간을 표시한다. 실패하면 같은 단계와 이유를 유지하며 추가 설명은 기존 자세히 보기 Tooltip으로 제공한다. GitHub 추가 대화 상자는 대기·진행·설치·실패를 항목별로 보여 주고, 작업이 끝나면 실패한 항목과 이유를 남긴다. 대화 상자를 닫았다 다시 열어도 진행 중인 단계를 읽는다. 목록 행에는 업데이트 중임을 표시한다.

일반 설정은 상세 안의 Row·Input·SettingsSwitch·FieldError를 사용한다. 필드별 저장 중·저장됨·실패를 가까이에 표시하고 실패 시 초안을 보존한다. 연결 확인은 순차 저장 완료 뒤 저장값으로 실행하며 저장 실패·꺼짐·미실행이면 막고 이유를 Tooltip으로 보인다. 목록 갱신은 picker 초안·focus를 초기화하지 않으며 선택한 등록이 외부에서 제거되면 선택을 해제하고 알림 센터에 표시한다.

사용자가 비밀값 저장을 누르면 password Input을 즉시 비운다. 비밀값을 다시 조회하거나 비서에 입력하지 않는다. 저장 요청 중에는 같은 플러그인의 모든 비밀값 입력과 버튼을 잠그고 응답이 오면 잠금을 푼다. 저장하는 항목에만 Status plain의 진행 표시와 `저장 중…`을 보이고 손상 안내는 숨긴다. 성공하면 저장 응답 뒤에 시작한 목록 조회가 반영될 때까지 진행 표시를 유지한다. 목록 조회에 실패해도 입력과 버튼은 다시 잠그지 않는다. 저장에 실패하면 이전 상태와 오류를 즉시 보인다. 상태 줄은 손상 안내 버튼이 들어갈 높이를 확보해 상태가 바뀌어도 입력칸이 움직이지 않는다. [한국어 1440px 밝음](assets/plugin-secret-2986/after-1440-light.png) · [어두움](assets/plugin-secret-2986/after-1440-dark.png) · [1920px](assets/plugin-secret-2986/after-1920-light.png)

첫 켜기 확인의 registrationId·신뢰 수명과 secret 저장은 [플러그인 계약](plugin-stage1-v1.md#수명과-공용-작업), [설정·비밀값 계약](plugin-stage1-v1.md#설정비밀값비서-지침)이 소유한다. PluginIcon은 탭·설정 목록의 장식용 16px 아이콘을 공유하고 비율을 contain하며 기존 화면 아이콘으로 fallback한다. 어느 자리에서나 그림의 모양을 그 자리의 글자색 한 가지로 칠하고(mask), 투명한 부분이 없는 그림은 manifest의 아이콘 이름(없으면 기본 아이콘)으로 보인다. 형식·크기·Host 전달은 [신분증 계약](plugin-stage1-v1.md#신분증), 화면 부품은 [화면 계약](plugin-screens-v1.md#화면-부품)이 소유한다.

### 비서 질문과 보조 작업

탐색기·비서·플러그인의 펼친 머리는 PanelHeader를 쓰고 탐색기 접기·펼치기는 작업 막대의 탐색기 항목이 맡는다. 패널 머리와 문서 패널의 탭 줄은 가운데 문서 탭 줄의 높이 토큰을 함께 써 아래 경계를 맞춘다. 이름과 동작은 세로 가운데이며 좌우 여백은 내용의 기존 시작선에 맞춘다(탐색기 목록 줄의 안쪽 시작선, 비서의 맥락·대화 시작선). TaskHeader와는 좌우 여백·구분선만 공유하고 작업 탭의 높이·세로 여백은 별도로 유지한다. 비서의 작업 줄과 답의 모습은 [비서 대화의 층](#비서-대화의-층)을 따른다. 맨 아래로 가는 단추는 outline sm Button·Lucide ArrowDown을 재사용한다.

좁은 창 비서의 Tab·Escape·이전 편집 focus 복귀와 넓은 창 비모달 패널은 [비서 계약](main-agent-v1.md#대화와-표시)을 따른다. 답을 기다리거나 전달 중인 질문은 턴 하단의 기존 AssistantQuestion fieldset/radio·Input/Button을 사용한다. 비동기 질문의 답이 전달되면 답 메시지 위치에 질문과 답을 담은 읽기 전용 카드를 한 번만 표시한다. 답 메시지가 없거나 전달이 불확실한 경우, 차단 질문·권한 확인과 만료 기록은 물은 위치에 남는다. 질문 앞뒤의 작업 단계는 각각 접을 수 있다. 사라지는 양식에 포커스가 있으면 입력창으로 옮긴다. 끝난 차단 RPC는 입력을 닫고 콜백을 복원하지 않는다. 렌더 확인은 카드가 mount된 창에서만 보내고 숨김 패널·기록 목록에서는 보내지 않는다([질문 계약](main-agent-v1.md#질문과-사용량)).

비서 기록은 PanelHeader의 기존 기록 버튼으로 열며 ‘대화 기록’ 제목 아래에 접근성 이름 ‘대화 기록 검색’을 가진 Input을 둔다. 제목 줄 오른쪽의 ‘보관됨’은 top-bar-toggle과 같은 pressed 면을 쓰는 독립 토글이다. 기존 ghost Button 행의 제목과 보조 정보 역할을 사용하고, 행 오른쪽 위의 ⋯ DropdownMenu와 행의 ContextMenu는 탐색기 폴더 행처럼 같은 action 목록(이름 변경·보관/되살리기, 비활성 이유는 Tooltip)을 쓴다. 대화 이름 변경은 Dialog에서 공용 Input과 취소·이름 변경 버튼을 쓴다. 보관·되살리기로 행이 목록에서 빠지면 focus는 다음 행, 없으면 이전 행, 그것도 없으면 검색 Input으로 옮긴다. 재개 실패는 해당 대화 조작에 붙는 말풍선으로 표시한다. 행 앞의 상태 칸은 plain Status(경고 사각형·진행 고리·오류 점·포인트 색 점)이며 표시가 없는 행도 칸을 비워 제목 시작선을 맞춘다. 상태가 있으면 제목 아래에 보조 글씨 한 줄 근황을 둔다([상태 목록 밝음 전](assets/assistant-conversation-status-2337/before-list-1440-light-ko.png) / [후](assets/assistant-conversation-status-2337/after-list-1440-light-ko.png), [어두움](assets/assistant-conversation-status-2337/after-list-1440-dark-ko.png)). [비서 기록과 복원 계약](main-agent-v1.md#대화와-표시), [한국어 1440px 밝음](assets/assistant-history-1810/list-1440-light.png), [어두움](assets/assistant-history-1810/list-1440-dark.png), [검색 결과](assets/assistant-history-1810/search-1440-light.png), [행 메뉴](assets/assistant-history-1810/row-menu-1440-light.png), [이름 변경](assets/assistant-history-1810/renaming-1440-light.png), [보관 목록 밝음](assets/assistant-history-1810/archived-1440-light.png) / [어두움](assets/assistant-history-1810/archived-1440-dark.png).

사이드바의 비서 명단 보기는 탐색기 머리와 같은 PanelHeader에 ‘비서’와 ghost icon-sm 새 대화 버튼을 둔다. 목록 행의 선택 면은 열린 파일 행과 같으며 상태 칸과 근황은 대화 기록 행과 공유한다. 묶음 제목 없이 한 목록이며 행은 Tab으로, 열기는 Enter·Space로 조작한다. 이름 변경 Dialog와 행의 ⋯·ContextMenu는 기록과 같은 동작을 제공한다. 보관 뒤 focus는 다음 행, 이전 행, 새 대화 버튼 순으로 옮긴다. 행이 보이면 실패 사유를 말풍선으로, 좁은 창에서 행이 가려지면 알림 센터로 알린다. 선택지 2~4개인 질문 하나(비밀 값·권한 승인 제외)를 기다리는 행은 근황 아래, 제목 시작선에서 outline sm Button 선택지를 한 줄로 두고 넘치면 줄바꿈한다. 단추는 행을 여는 단추의 형제이며 선택지 설명은 Tooltip, 접근 가능한 이름은 ‘선택지 (대화 이름에 답하기)’다. 포인터로 누르면 편집 focus를 그대로 두고, 키보드로 답하면 행(행이 빠지면 다음 행)으로 focus를 옮긴다. 기다리는 사이 사용자가 명단 밖으로 옮긴 focus는 그대로 둔다. 열린 대화의 선택 면은 단추 아래까지 이어진다. [명단 배치와 키보드](editor-ux-shell-v1.md#assistant-roster-2344--2351).

대화 탭(#2349)은 새 탭 엔진 없이 문서 탭 줄의 탭 하나다. 파일 아이콘 자리에 명단 행과 같은 plain Status 상태 표시를, 조용한 대화에는 Lucide MessageSquare를 두고, 상태는 접근 가능한 이름에 덧붙인다. 탭은 미저장이 없으므로 이름 뒤 미저장 점 자리는 비어 있어 상태 표시와 섞이지 않는다. 탭 안의 대화록과 입력창은 넓은 그룹에서 문서 열 폭 토큰(`--layout-content-width`)으로 가운데 모이고 좁은 그룹에서는 그룹 폭을 쓴다. 진입은 새 단추 없이 명단 행의 ⋯·우클릭 메뉴와 비서 패널의 ‘더 많은 작업’ ⋯ 메뉴에 ‘탭으로 열기’(Lucide AppWindow)·‘옆에 열기’(Lucide PanelRightOpen)를 구분선으로 묶어 둔다. 옆에 열기를 할 수 없는 폭·전체 화면에서는 탭 메뉴의 오른쪽에 열기처럼 비활성이다. [대화 탭 배치](editor-ux-shell-v1.md#assistant-conversation-tabs-2349).

질문 기록 다음에 작업이 이어지는 1440px 기준 화면은 [밝음](assets/answered-question-2121/after-continued-1440-light.png)과 [어두움](assets/answered-question-2121/after-continued-1440-dark.png)에서 확인할 수 있다.

질문 뒤에 비서 글이 이어진 경우의 한국어 화면은 1440px 밝음 [답하기 전](assets/answer-position-3000/after-waiting-1440-light.png)·[답한 뒤](assets/answer-position-3000/after-answered-1440-light.png), 어두움 [답하기 전](assets/answer-position-3000/after-waiting-1440-dark.png)·[답한 뒤](assets/answer-position-3000/after-answered-1440-dark.png), [640px](assets/answer-position-3000/after-answered-640-dark.png)·[1920px](assets/answer-position-3000/after-answered-1920-light.png)에서 확인한다.

### 비서 대화의 층

대화에서 가장 먼저 보이는 것은 지금 하는 일이나 답이고, 그다음이 중간 설명, 마지막이 작업 줄과 부가 정보다. 새 정보를 더할 때도 이 순서 가운데 한 층에 넣는다.

| 층 | 내용 | 모습 |
| --- | --- | --- |
| 1 | 답, 작업 중의 최근 설명 | 본문 14px과 `text` |
| 2 | 펼친 작업의 중간 설명, 파일 이름 | 12px과 `text` 또는 `text-muted` |
| 3 | 작업 줄, 단계, 답한 모델 | `type-helper` 크기와 `text-subtle` |

- **작업 중:** 가장 최근의 설명과 지금 하는 단계만 보이고, 새 것이 오면 같은 자리에서 바뀐다. 진행은 색으로만 보이며 깜빡이지 않는다. 화면 낭독기에는 이 내용을 읽어 주지 않고 기존 상태 문구만 알린다.
- **답을 기다리는 동안:** 질문이나 권한 확인에 답할 수 있게 최근 설명은 그대로 보이고 작업 줄은 요약을 보인다.
- **작업 줄:** 이어진 단계와 중간 설명을 native details/summary 한 줄로 접는다. 눈금은 도구 호출 하나에 하나이며 최근 24개까지 보인다. 파일 수정은 길고 진하게, 진행은 포인트 색, 실패·거절은 위험 색이다. 눈금은 장식이므로 화면 낭독기에서 숨기고, 명령·도구·수정한 파일 수와 실패·거절을 옆의 글자로 쓴다.
- **펼친 작업:** 설명과 단계를 일어난 순서로 잇는다. 단계 이름은 요약과 같은 말인 ‘명령’·‘편집’·‘도구’를 쓴다. 끝난 단계에는 상태를 쓰지 않고 실패·거절·중단·진행만 plain Status로 표시한다.
- **답:** 제목은 20/16/14px·600 세 단계다. 인라인 코드만 옅은 바탕을 쓴다. 바뀐 파일과 [변경 보기]·[되돌리기], 복사와 답한 모델은 답 아래에 둔다. 답에는 면이 없고 작업 줄과 같은 시작선에서 대화 바탕에 바로 놓인다. 코드 블록과 단계의 출력은 바탕 위의 옅은 `button` 바탕으로 구분한다.
- **바탕:** 대화는 한 색이며 놓인 자리를 따른다. 패널은 `surface`, 탭은 `canvas`로 각각 머리·입력창의 바탕과 이어진다. 대화와 대화는 바탕이 아니라 간격으로 구분한다.
- **내 메시지:** 말풍선은 `--id-color-assistant-bubble`이다. 바탕 위에 글자색을 12% 섞은 값이라 패널과 탭, 밝음과 어두움에서 모두 바탕보다 글자색 쪽으로 같은 정도만큼 구분된다. 복사·다시 사용 단추는 말풍선 왼쪽 아래에 있어 숨어 있을 때 높이를 차지하지 않는다.
- **바뀌는 순간:** 글의 크기와 위치는 작업 중과 같아서 턴이 끝나도 읽던 줄이 움직이지 않는다.

어느 글이 답인지는 [비서 계약](main-agent-v1.md#대화와-표시)이 정한다. 바탕·말풍선·간격은 `assistant.css`의 `.assistant-reading--conversation` 묶음 한 곳과 `--id-color-assistant-bubble` 역할 토큰이 소유한다.

한국어 1440px · 끝난 대화 [어두움](assets/assistant-ground-3061/done-1440-dark.png)·[밝음](assets/assistant-ground-3061/done-1440-light.png), [작업 중](assets/assistant-ground-3061/working-1440-dark.png), [펼침](assets/assistant-ground-3061/open-1440-dark.png), [실패](assets/assistant-ground-3061/failed-1440-dark.png), [답을 기다림](assets/assistant-ground-3061/waiting-1440-dark.png), [질문 카드](assets/assistant-ground-3061/question-1440-dark.png) · 패널 [340px](assets/assistant-ground-3061/done-340-dark.png) · 창 [640px](assets/assistant-ground-3061/done-640-dark.png) · 대화 탭 [어두움](assets/assistant-ground-3061/tab-1440-dark.png)·[밝음](assets/assistant-ground-3061/tab-1440-light.png)·[1920px](assets/assistant-ground-3061/tab-1920-dark.png) · [영어](assets/assistant-ground-3061/done-1440-dark-en.png)

### 비서 패널 시각 확인 (#1686)

fixture 공급자로 한국어의 1440px 밝음·어두움과 640px 밝음을 확인했다. 실제 AI 호출이나 소유자 시각 승인은 포함하지 않는다. 경로·실행 계정은 촬영 시 가렸다. 탐색기 접기/펼치기의 키보드 focus, 보이는 머리의 높이·여백·구분선 비교와 도구 상태 문구·tone은 브라우저 검사로 보호한다. 파일 트리와 좁은 창의 기존 overlay 수명은 유지한다.

| 화면 | 1440 밝음 전 / 후 | 1440 어두움 전 / 후 | 640 밝음 전 / 후 |
| --- | --- | --- | --- |
| 빈 비서 | [전](assets/empty-state-1898/before-assistant-1440-light.png) / [후](assets/empty-state-1898/after-assistant-1440-light.png) | [전](assets/panel-headers-assistant-1686/before-empty-1440-dark-ko.png) / [후](assets/empty-state-1898/after-assistant-1440-dark.png) | [전](assets/panel-headers-assistant-1686/before-empty-640-light-ko.png) / [후](assets/empty-state-1898/after-assistant-640-light.png) |
| 문서 패널 | [전](assets/panel-headers-assistant-1686/before-document-1440-light-ko.png) / [후](assets/panel-headers-assistant-1686/after-document-1440-light-ko.png) | [전](assets/panel-headers-assistant-1686/before-document-1440-dark-ko.png) / [후](assets/panel-headers-assistant-1686/after-document-1440-dark-ko.png) | [전](assets/panel-headers-assistant-1686/before-document-640-light-ko.png) / [후](assets/panel-headers-assistant-1686/after-document-640-light-ko.png) |
| 도구 상태 | [전](assets/panel-headers-assistant-1686/before-work-1440-light-ko.png) / [후](assets/panel-headers-assistant-1686/after-work-1440-light-ko.png) | [전](assets/panel-headers-assistant-1686/before-work-1440-dark-ko.png) / [후](assets/panel-headers-assistant-1686/after-work-1440-dark-ko.png) | [전](assets/panel-headers-assistant-1686/before-work-640-light-ko.png) / [후](assets/panel-headers-assistant-1686/after-work-640-light-ko.png) |
| 대화 기록 | [전](assets/panel-headers-assistant-1686/before-history-1440-light-ko.png) / [후](assets/panel-headers-assistant-1686/after-history-1440-light-ko.png) | [전](assets/panel-headers-assistant-1686/before-history-1440-dark-ko.png) / [후](assets/panel-headers-assistant-1686/after-history-1440-dark-ko.png) | [전](assets/panel-headers-assistant-1686/before-history-640-light-ko.png) / [후](assets/panel-headers-assistant-1686/after-history-640-light-ko.png) |

640px 탐색기: [전](assets/panel-headers-assistant-1686/before-explorer-640-light-ko.png) / [후](assets/panel-headers-assistant-1686/after-explorer-640-light-ko.png).


## 알려진 불일치

공통 표현의 남은 불일치는 [DESIGN.md의 알려진 불일치](../../DESIGN.md#알려진-불일치)에서 추적한다. 이 목록은 전 화면 실행·시각 승인을 뜻하지 않는다.

## 데이터 표 정렬·필터

현재 공용 [DataTable](../../apps/editor/src/components/DataTable.tsx)의 화면 조작이다. 갤러리의 Tables와 코드 화면 부품이 사용하며 모든 제품 표의 동작을 뜻하지 않는다.

### 정렬

별도 명세 설정 없이 기본 제공한다. 열 머리글의 정렬 버튼을 누르면 해당 열의 오름차순 → 내림차순 → 원래 순서로 순환한다. 다른 열을 선택하면 그 열의 오름차순으로 바뀌며 한 번에 한 열만 정렬한다. 원래 순서는 부품에 전달된 행 순서다. 동률은 이 순서를 보존한다.

숫자는 수치, 날짜는 유효한 날짜/시각 값, 문자열은 현재 UI 언어의 locale 비교, boolean은 false < true로 비교한다. null·빈 문자열은 두 방향 모두 끝에 두며 0·false는 빈 값이 아니다. 공백 문자열을 자동으로 빈 값으로 바꾸지 않는다. 원자료는 수정하지 않고 표시용 행 인덱스만 정렬한다. 정렬된 열에는 방향 표시와 `aria-sort`를 제공하며 미정렬은 none으로 표현한다. 버튼은 Enter/Space로 조작 가능하고 focus 표시를 유지한다. 별도 필터 버튼 조작이 정렬을 함께 바꾸지 않아야 한다.

### 열별 필터

표 위 전체 텍스트 검색 상자 대신 각 열 머리글의 필터 버튼에서 공통 popover를 연다. 필터 버튼에는 열 이름을 포함한 접근 가능한 이름, 열림 상태·적용 여부를 제공한다. 키보드로 열기·입력·선택·적용·닫기가 가능하며 Escape로 닫으면 해당 버튼에 focus를 돌려준다. 수정 초안은 적용/취소로 확정한다. 잘못된 범위는 적용하지 않고 필터 창의 입력에 말풍선으로 표시하며 두 범위 입력의 접근성 설명으로 연결한다. 가로로 스크롤해도 오류 전문은 화면 안에 표시한다. 필터 창의 초안과 기존 적용 조건, 본문 행과 쪽 번호를 유지한다. 범위를 고치거나 필터 창을 닫으면 오류가 사라진다.

| 값 타입 | 기본 조건 |
| --- | --- |
| 문자열 | 기본은 고유값 체크 목록(값 선택), 대소문자 구분 없는 포함 텍스트로 전환 가능. 목록이 길면 목록 안에서 검색하며 검색은 후보를 좁힐 뿐 행 조건을 별도로 추가하지 않음 |
| 숫자·날짜 | 이상·이하의 양끝 포함 범위. 한쪽만 입력 가능, 하한 > 상한은 오류. 날짜는 타입의 날짜/시각을 비교하고 원자료를 문자열 정렬하지 않음 |
| boolean | Any / Yes / No. Any는 모든 비어 있지 않은 값, Yes는 true, No는 false |
| 공통 빈 값 | 활성 필터에 `빈 값 포함` 선택 제공. 빈 값은 null 또는 빈 문자열이며 선택 여부로만 통과 결정 |

필터가 없으면 빈 값도 포함한 모든 행을 보여 준다. 값 선택 모드의 새 초안만 전체 고유값과 빈 값 포함으로 시작한다. 포함 텍스트·숫자·날짜 범위의 새 초안은 빈 값 포함을 기본 해제한다. 새 문자열 초안을 값 선택에서 포함 텍스트로 바꿀 때도 기본 해제하되 사용자가 직접 바꾼 빈 값 선택은 유지한다. 어느 모드든 조건 입력 없이 적용하면 필터 없음으로 유지하며, 값 선택에서 모든 값과 빈 값을 다시 포함하면 필터를 제거한다. 이미 적용된 필터는 다시 열 때 모드·조건·빈 값 선택을 보존한다. 빈 값만 보고 싶으면 값 목록의 비어 있지 않은 항목을 모두 해제하고 빈 값 포함을 선택한다. 범위·boolean 필터에서도 같은 효과를 선택할 수 있는 `빈 값만` 선택을 제공한다. 고유값 후보는 현재 불러온 원행에서 구하며 다른 열의 필터 때문에 후보를 없애지 않는다. 목록 선택은 typed 값으로 비교한다. 문자열 포함 텍스트만 대소문자를 구분하지 않고, 고유값 선택은 원값 그대로 구별한다.

여러 열은 AND로 결합한다. 적용된 열 머리글에는 필터 표시를 남기며 조건이 있을 때만 `모든 필터 지우기`를 제공한다. 이 버튼은 정렬을 바꾸지 않는다. 필터 후 정렬하고 그 뒤 화면 페이지를 나눈다. 결과 행 수는 표시 대상 수 / 불러온 원행 수로 표시하고 결과가 없으면 공통 빈 상태를 쓴다. 전체 텍스트 검색 상자는 이번 구현 요구에 넣지 않는다.

### 상태·페이지·저장 경계

정렬·필터 상태는 앱의 표 인스턴스가 소유하는 화면 보기 조작이다. 원자료·호출 입력를 변경하지 않으며 추가 Host 조회를 일으키지 않는다. AGENTS의 Editor 전용 interaction으로 CLI parity 대상이 아니다. 다시 mount할 때마다 원래 순서·필터 없음으로 시작한다. 행 또는 열이 바뀌면 상태를 초기화한다. UI locale 변경은 현재 문자열 정렬을 다시 비교한다.

### 예시: 갤러리와 검증

갤러리의 좁은 표·넓은 표·열별 정렬·필터 예제는 숫자·날짜·문자열·boolean, null/빈 문자열·동률·여러 열 조건을 포함한다. 열 개수는 부품 이름이나 상한이 아니다.

공통 부품·갤러리에서 동작을 확인한다. 실제 조작으로 정렬 순환·키보드·aria-sort, 열 필터 AND·빈 값·초기화·행 수·빈 상태·불러온 행 안내을 확인한다. 원자료·Core 결과 불변을 확인하며 화면 locale 비교를 Core 계산 규칙에 이식하지 않는다. 타입 조합 검사는 공통 부품 계층에 모으고 같은 경우를 모든 화면에서 반복하지 않는다.

[decision]: https://github.com/litzio/litzio/issues/777#issuecomment-6510554436
[inventory]: ../reviews/ui-pattern-inventory-777.md
[usage]: ../reviews/ui-pattern-inventory-777.md#사용처-지도
[figure-view]: ../../apps/editor/src/node-views/figure-view.tsx
[equation-view]: ../../apps/editor/src/node-views/equation-view.tsx
[footnote-view]: ../../apps/editor/src/node-views/footnote-definition-view.tsx
[figure]: ../../apps/editor/src/figure-properties.tsx
[forms]: ../../apps/editor/src/block-properties.tsx
[number]: ../../apps/editor/src/numbering-properties.tsx

## 공용 정보 표시

이름·값과 컨트롤 한 줄은 Row, 여러 줄의 묶음은 Section, 패널 머리는 PanelHeader, 점과 사람의 말로 된 상태는 Status를 쓴다. 본체와 플러그인은 같은 구현이며 [DESIGN 규칙](../../DESIGN.md#components)과 [화면 API](plugin-screens-v1.md#공용-정보-부품)를 따른다. 현재 본보기는 개발 갤러리 Shared parts다. 기존 SettingsRow 사용처는 Row 별칭으로 함께 바뀐다. 설정 사실 목록·묶음도 같은 Row·Section·Status를 사용하며, 패널 머리·비서 상태는 같은 PanelHeader·Status를 사용한다. 플러그인 제작 템플릿과 갤러리의 화면 예제는 Row·Section·Status plain을 쓴다. 대화상자는 구역 제목, 필드 이름은 항목 이름, 설명은 본문 크기의 흐린 글씨를 쓴다. 파일 선택 창의 묶음 이름·열 제목·선택 footer, 시작 화면, 메뉴·알림은 공용 글씨 역할에 연결한다. 사용법은 hover에 두고 저장·복사·손실 범위 안내는 상시 표시한다.

### 목록의 묶음과 항목

[글씨 역할](../../DESIGN.md#typography)에 따라 시작 화면과 플러그인 상세에서는 16px, 공용 항목 목록·탐색기의 최근 폴더·플러그인 목록·대화 기록·단축키 창에서는 14px로 묶음 이름을 강조한다. 줄 이름은 14px 보통 굵기다. 현재 항목의 선택 배경과 글씨 강조는 유지한다.

업무 흐름의 진행 단계와 흐름 지도는 같은 단계 이름을 `type-body`로 표시한다. 진행 단계 제목은 `type-section-title`, 펼친 단계의 입력과 단계 결과 표시는 `type-helper`다.

### 설정의 묶음과 줄

설정과 플러그인 상세의 입력은 Row·Status plain을 사용한다. item과 fact의 이름은 모두 14px·400 기본색이며 읽기 전용 값은 줄의 종류와 관계없이 흐린 글씨다. 상태·오류·버튼·링크는 자기 색을 쓴다. 이름은 왼쪽 선,
값과 컨트롤은 내용 폭(행 폭의 60% 이내)으로 오른쪽 끝 선에 맞추며 좁은 부모에서는 이름 아래로 내려간다. 선택·텍스트 입력 컨트롤은 기존 공용 폭을 유지한다.

Section은 밑줄 없는 16px·600 기본색 이름과 선택 설명 아래에 카드 하나를 둔다. 카드의 구분선은 줄 사이에만 둔다. 한 화면에 성격이 다른 줄이 섞이면 묶음으로 나눈다. 항목이 하나뿐인 화면에는 묶음을 만들지 않는다. 이미 묶음으로 나눈 화면에서는 줄이 하나이거나 없어도 묶음을 유지한다. 줄 수에 따라 같은 정보의 자리가 바뀌지 않고, 서버 이름처럼 줄 이름만으로 무엇인지 알 수 없는 값을 묶음 이름이 설명하기 때문이다.

줄 이름과 값에는 명령·필드·상태 값 같은 내부 이름을 쓰지 않는다. 내부 값으로만 구별되는 상태도 ‘연결됨’, ‘로그인 필요’처럼 사람의 말로 적고, 모르는 값은 ‘확인할 수 없음’이다. 경로·주소·버전·모델 이름과 확인 값(SHA-256)처럼 찾거나 복사할 값은 그대로 보이되 무엇인지 이름을 붙인다. 버전은 숫자만 보인다. 시각은 화면 언어로, 당일이면 시각만 보인다.

설정 안에서 한 단계 들어간 화면의 머리는 범주 제목 자리에 돌아가기 화살표(`ScreenBack`, 접근 가능한 이름은 ‘돌아가기: 비서’처럼 돌아갈 곳), 그 화면의 제목, 보조 글씨의 대상 정보, 오른쪽 동작을 한 줄에 둔다. 폭이 모자라면 동작이 다음 줄로 내려간다. 상위 범주의 제목은 함께 보이지 않는다.

비서 진단은 다음 묶음으로 나눈다. 장치 코드, 직접 설치 명령, 업데이트 출력은 CLI 줄 아래에 둔다. 실패의 이유와 MCP 서버의 인증 방식은 상태의 hover·keyboard focus 안내로 보인다. 연결하지 못해 읽지 않은 값은 ‘확인할 수 없음’이다.

| 묶음 | Codex | GitHub Copilot | Ollama |
| --- | --- | --- | --- |
| 설치와 연결 | Codex CLI, 위치, PowerShell 7(안내할 때), 연결 | Copilot CLI, 위치, 연결 | 주소, 연결, 실행 방식, Copilot CLI, 위치 |
| 계정과 사용량 | 로그인 계정, 사용량·한도 | 사용량·한도(표시할 수 있을 때) | 없음 |
| MCP 서버 | 서버마다 이름과 상태 한 줄, 없으면 안내 한 줄 | 없음 | 없음 |

계정 연결은 목록의 Jira 이름 옆과 하위 화면 제목 앞에 20px Jira 심볼을 둔다. 심볼은 장식용이며 목록의 서비스 이름 옆에 연결 상태를 두고 상세에서 계정명·서버·동작과 사용 중인 플러그인을 보여 준다. 상세의 계정 카드에는 계정(로그인 ID·이메일), 토큰 만료, 연결 방식, 마지막 확인을 fact 줄로 항상 둔다. 연결 확인으로 바뀔 수 있는 계정 값은 한 줄로 말줄임하고 hover·keyboard focus의 Tooltip에서 전체를 보여 준다([1440px](assets/account-connections-3100/truncated-1440.png), [640px Tooltip](assets/account-connections-3100/tooltip-640.png)). 남은 날은 현지 날짜의 차이다. 만료까지 14일 이하이면 상세의 만료일을 경고색으로, 목록의 상태를 ‘12일 뒤 만료’나 ‘오늘 만료’로 표시하고 상세의 상태는 ‘연결됨’을 유지한다. 만료일이 지나면 저장된 상태와 관계없이 ‘재인증 필요’와 재인증 동작을 보여 준다. 연결 확인 결과와 만료 안내는 동작 아래 자리를 유지하고 입력 오류는 FieldError로 표시한다.
표시·언어, 저장·복구, 업데이트는 범주마다 이름 없는 카드 하나를 쓴다. 업데이트는 설치 버전과 [변경 이력](editor-ux-shell-v1.md#installed-change-history-3096), 업데이트 상태와 동작·릴리스 노트, 릴리스 채널 순으로 세 줄에 나눈다. 업데이트 동작은 확인·다운로드·재시작 중 가장 긴 문구의 폭을 유지한다. `desktop-updates`에서 상태 전환과 두 언어의 줄 정렬을 확인한다.
강조 세트는 세트마다 이름과 관리 동작 아래에 단어 목록과 입력을 한 카드로 묶는다. 문서 설정과 플러그인 상세 입력은 기존 배치를 유지한다.
정보는 사용자(이름·부서·직책·이메일·시작 화면 인사말), 로컬 백그라운드 서비스(상태·주소·실행 계정·로그 폴더·상세 정보),
앱(연결된 Host의 플러그인 SDK 버전, Windows 시작, CLI) 순서다. 사용자 묶음의 표시 조건은
[로그인 사용자](editor-ux-shell-v1.md#로그인-사용자-2795)를 따른다. 채널은 선택 컨트롤 하나와
선택한 채널 설명만 표시한다. CLI의 PATH 안내는 버튼 hover와 켠 직후의 결과 안내로 보인다.
비서는 AI 공급자·기본값·공통 작업 환경으로 묶고 적용 시점은 기본값 묶음 설명,
대화 없는 작업 범위는 AI 기본 언어 줄 설명에 둔다. ‘다른 AI 연결’은 펼친 공급자와 같은 층의 줄이다.
서비스의 상세 정보는 통신 규격 버전, 프로세스 번호(PID), 시작 시각, 접근할 수 있는 폴더, 다른 기기에서 직접 접속, 데이터 폴더, 실행 파일, 로그 파일 줄이다. [전](assets/settings-3016/before-about-1440-light.png) / [후](assets/settings-3016/after-about-1440-light.png) / [어두움](assets/settings-3016/after-about-1440-dark.png) · 플러그인 상세 [전](assets/settings-3016/before-plugin-1440-light.png) / [후](assets/settings-3016/after-plugin-1440-light.png) / [어두움](assets/settings-3016/after-plugin-1440-dark.png)

저장·복구에는 복구 기록, 시계열 캐시, Desktop의 앱 초기화를 차례로 둔다. 복구 기록은 개수와 10일 보관을 항상 표시한다. 기록 위치, 만료와 삭제 조건, 제외 대상과 복구 한계는 복구 기록 옆 ⓘ에 포인터를 올리거나 키보드 초점을 두면 읽을 수 있다. [저장·복구](editing-session-save-v1.md#local-recovery-records)와 [앱 초기화](app-reset-v1.md)를 따른다.

`ui-gallery`가 묶음과 줄 이름의 위계, 같은 층의 글씨와 좁은 열 배치를, `desktop-updates`가 설정의 양 끝 정렬을, `recovery`가 키보드로 여는 안내를 검증한다.

플러그인 상세에서 출처는 버전 다음에 공식 배포처, 배포처 이름 또는 주소, `로컬 폴더`, `GitHub <저장소/폴더> · 릴리스|브랜치`로 보인다. 사이드바의 [더 보기] → [GitHub에서 추가…]는 주소 입력, 플러그인 체크 목록과 공통 추적을 담은 Dialog를 연다. 등록된 항목은 체크할 수 없고 설치됨 상태를 표시한다. [한국어 1440px 선택](assets/plugin-github-multi-2190/selected-1440-light.png), [진행 중](assets/plugin-github-multi-2190/progress-1440-light.png), [실패 결과](assets/plugin-github-multi-2190/failed-1440-light.png), [어두움](assets/plugin-github-multi-2190/selected-1440-dark.png). 원본 폴더로 등록한 플러그인의 매니페스트에 `repository`가 있으면 상세에서 업데이트 기준과 GitHub에서 추가하는 방법을 안내한다.

GitHub 요청 한도에 도달하면 추가 Dialog의 FieldError가 재시도 시각을 표시하고, 업데이트 확인의 Status는 기존 Tooltip에 시각을 표시한다. 비로그인 요청의 로그인 안내는 Info Tooltip에서 hover와 키보드 focus로 볼 수 있다.

[시작 화면](editor-ux-shell-v1.md#user-button-2797)의 복구 기록은 경고 배경과 테두리 안에 Row와 outline Button으로 표시한다.

표시·언어의 기기 저장 범위(표시 언어·포인트 색)와 새 문서 표 기본값 설명은 항목 이름의 title로 제공한다. 업데이트 idle 안내는 점 없는 보조 설명이며, 실제 업데이트 상태만 짧은 Status plain으로 표시하고 버전·진행률·실패 사유 등 기존 상세 설명은 별도로 유지한다.

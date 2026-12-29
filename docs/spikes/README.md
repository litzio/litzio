# 스파이크 기록

- Status: Historical (색인)
- Scope: 지금까지 진행한 스파이크의 목적·결과·결론과 코드 위치를 찾기 위한 기록이다. 제품 계약이나 채택 결정이 아니다.

## 정책

- 스파이크는 개념을 확인하기 위한 참고 자료다. 스파이크 코드는 main에 넣지 않고 PR로 올리지 않는다. 원격 `spike/*` 브랜치와 주석 태그(annotated tag)로만 보존한다.
- 채택된 스파이크도 코드를 병합하지 않는다. 이슈를 새로 등록하고 main 기준으로 다시 구현하며, 스파이크는 그 이슈의 참고 자료가 된다.
- 기록은 이 폴더에 스파이크마다 한 장씩 둔다. 문서만 담은 PR로 main에 병합한다.
- 새 작업을 계획할 때는 아래 색인에서 관련 스파이크가 있는지 먼저 확인한다.

## 이름 규칙

| 대상 | 규칙 | 예 |
| --- | --- | --- |
| 브랜치 | `spike/<slug>`. 관련 이슈가 있으면 `spike/<이슈번호>-<slug>` | `spike/guided-tour`, `spike/936-template-gallery` |
| 태그 | `spike/<YYYY-MM-DD>-<slug>`. 끝난 스파이크의 마지막 커밋에 붙인다 | `spike/2026-11-11-guided-tour` |
| 기록 | `docs/spikes/<YYYY-MM-DD>-<slug>.md`. 태그와 같은 이름 | `docs/spikes/2026-11-11-guided-tour.md` |

- slug는 영어 소문자, 숫자, 하이픈만 쓴다. 날짜는 마지막 커밋일(KST)이다.
- 새 브랜치 이름에는 날짜를 넣지 않는다. 날짜는 태그가 갖는다. 예전 브랜치 가운데 끝에 `-MMDD`가 붙은 것은 그대로 두고, 태그와 기록의 slug에서는 그 부분을 뗀다.
- 태그가 커밋을 잡고 있으므로 브랜치를 나중에 지워도 코드는 남는다.

## 기록 양식

각 기록은 아래 절을 이 순서로 둔다.

1. **목적:** 무엇을 확인하려 했는가.
2. **무엇을 만들었나.**
3. **결과·관찰:** 실제로 확인한 것만 적는다. 추정으로 채우지 않는다.
4. **현재 결정과 어긋나는 점:** main의 ADR·계약·이전 결정과 다르게 간 부분과 관련 문서·PR. 없으면 "없음"이라고 적는다. 2026-11-13 이후의 기록부터 둔다.
5. **결론/후속:** 채택·보류·폐기·미정 중 하나와 그 이유. 채택 뒤의 괄호는 채택된 범위다.
6. **코드 위치:** 태그, 브랜치, 마지막 커밋.
7. **스크린샷:** main에 이미 있는 파일만 연결한다. 이미지를 새로 추가하지 않는다.

결론이 "미정"이면 무엇이 정해져야 결론이 나는지를 한 줄로 함께 적는다. 근거 없이 채택이나 폐기로 적지 않는다.

## 스파이크를 진행하는 에이전트의 규칙

스파이크는 이 PC 밖의 환경에서 외부 에이전트(Grok Bot 등)가 진행할 수 있다. 진행하는 에이전트는 다음을 반드시 지킨다.

**시작하기 전에**

1. 최신 `origin/main`에서 새 브랜치를 만든다. 이름은 위 규칙을 따른다.
2. [AGENTS.md](../../AGENTS.md), [docs index](../README.md), 관련 ADR·계약, 그리고 이 색인의 이전 스파이크를 읽는다. 같은 주제의 스파이크가 이미 있으면 그 결론을 확인한다.
3. 확인하려는 질문을 한두 문장으로 정한다. 질문이 없는 스파이크는 시작하지 않는다.

**진행하는 동안**

4. `spike/*` 브랜치에만 push한다. main과 다른 브랜치에는 push하지 않고, 스파이크 코드로 PR을 만들지 않으며, 병합하지 않는다.
5. 다른 스파이크의 브랜치와 태그를 고치거나 지우거나 덮어쓰지 않는다. 끝난 스파이크는 그대로 두고, 이어서 할 일은 새 스파이크로 한다.
6. 비공개 정보를 저장소에 넣지 않는다. 회사·부서·고객·실제 제품과 프로젝트의 이름, 실제 업무 자료와 측정 데이터, 사람 이름, 로컬 경로와 사용자명, 비밀 값과 토큰이 여기에 해당한다. 파일 이름, 폴더 이름, 예시 데이터, 커밋 메시지, 문서, 캡처 모두에 적용한다. 예시 데이터는 합성해서 만들고 업무 영역이 드러나지 않는 일반적인 이름을 쓴다(예: "생산 라인 검사 데이터").
7. 저장소의 자료나 사용자 자료를 외부 서비스로 보내지 않는다.
8. 릴리스, 버전, 배포 설정, CI workflow, 저장소 설정은 건드리지 않는다. 릴리스나 Release를 만들지 않는다. 그것이 스파이크의 질문 자체일 때만 예외이며, 그 경우에도 실제 게시는 하지 않는다.
9. 스파이크를 정당화하려고 ADR이나 Implemented 계약 문서를 고치지 않는다. main의 결정과 다르게 가야 하면 그대로 진행하되 기록의 "현재 결정과 어긋나는 점"에 적는다.
10. 모든 커밋에 [AI 커밋 provenance](../../AGENTS.md#ai-commit-provenance) trailer를 실제 에이전트와 모델로 넣는다.

**끝낼 때**

11. 스파이크의 주 폴더에 `SPIKE.md`를 둔다. 확인하려던 질문, 만든 것, 실행 방법, 결과, 검증하지 않은 것과 한계, 현재 결정과 어긋나는 점, 추천 결론을 적는다.
12. 확인하지 않은 것을 확인했다고 쓰지 않는다. 합성 자료나 작은 예시로만 본 것은 그렇게 적는다.
13. 마지막 커밋에 주석 태그 `spike/<YYYY-MM-DD>-<slug>`를 붙여 push한다.
14. 기록 한 장과 색인 한 줄을 문서 전용 PR로 올린다. 이 PR은 `docs/spikes/`와 `docs/README.md`의 색인만 바꾼다. 스파이크 코드, 이미지, 다른 문서는 넣지 않는다. 병합은 오케스트레이터가 확인한 뒤 한다.
15. 결론은 소유자가 정한다. 에이전트는 추천만 적고, 소유자의 결정이 없으면 "미정"으로 둔다.

더 이른 시기(2026-09~10)의 Desktop shell·VS Code host·editor 실험은 [Desktop shell spike](../reviews/desktop-shell-spike-v1.md)와 [VS Code host spike](../reviews/vscode-host-spike-v1.md) 등 `docs/reviews`에 기록돼 있고 `archive/*` 태그로 보존돼 있다. 이 색인은 원격 `spike/*` 브랜치를 가진 스파이크를 다룬다.

## 색인

| 날짜 | 제목 | 목적 | 결론 | 태그 | 브랜치 | 관련 이슈·PR·문서 |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-29 | [Copilot CLI의 SDK 연결](2026-12-29-copilot-sdk.md) | 느린 복원·중지 실패 격리와 기존 대화 이어가기 검증 | 채택(Copilot SDK 연결, Ollama ACP 유지) | [`spike/2026-12-29-copilot-sdk`](https://github.com/litzio/litzio/tree/refs/tags/spike/2026-12-29-copilot-sdk) | [`spike/copilot-sdk`](https://github.com/litzio/litzio/tree/refs/heads/spike/copilot-sdk) | [#2971](https://github.com/litzio/litzio/issues/2971) |
| 2026-12-17 | [Activity Bar 알림 가독성 시안 비교 (#2621)](2026-12-17-activity-bar-notification-visibility.md) | 종 배지·업데이트 점·비서 상태 점을 버튼 활성화(A)·시그널 색(B)·결합(A+B)으로 네 테마에서 비교한다 | 채택(안 B 파랑 시그널 색·2px 컷아웃·비서 점 8px·배지 굵기 600, [#2621](https://github.com/litzio/litzio/issues/2621)) | [`spike/2026-12-17-activity-bar-notification-visibility`](https://github.com/litzio/litzio/tree/spike/2026-12-17-activity-bar-notification-visibility) | [`spike/activity-bar-notification-visibility`](https://github.com/litzio/litzio/tree/spike/activity-bar-notification-visibility) | [#2621](https://github.com/litzio/litzio/issues/2621) |
| 2026-12-12 | [Windows Desktop의 DuckDB 패키징](2026-12-12-timeseries-desktop-packaging.md) | NSIS 산출물의 네이티브 모듈 포함, 공유 daemon의 CSV 확대·측정, 크기 증가 확인 | 미정([#2439](https://github.com/litzio/litzio/issues/2439)) | [태그](https://github.com/litzio/litzio/tree/refs/tags/spike/2026-12-12-timeseries-desktop-packaging) | [브랜치](https://github.com/litzio/litzio/tree/refs/heads/spike/timeseries-desktop-packaging) | [뷰어 기록](2026-12-12-timeseries-viewer.md) |
| 2026-12-12 | [대용량 시계열 데이터 뷰어](2026-12-12-timeseries-viewer.md) | 내장 뷰어에서 대용량 CSV의 확대·이동·커서 측정과 화면 배치 확인 | 채택(범용 내장 뷰어 방향) | [태그](https://github.com/litzio/litzio/tree/refs/tags/spike/2026-12-12-timeseries-viewer) | [브랜치](https://github.com/litzio/litzio/tree/refs/heads/spike/timeseries-viewer) | [엔진 기록](2026-12-12-timeseries-engine.md) |
| 2026-12-12 | [대용량 시계열 데이터 엔진](2026-12-12-timeseries-engine.md) | 합성 CSV의 직접 조회·Parquet·다단계 요약 비교 | 미정 | [태그](https://github.com/litzio/litzio/tree/refs/tags/spike/2026-12-12-timeseries-engine) | [브랜치](https://github.com/litzio/litzio/tree/refs/heads/spike/timeseries-engine) | [공정 분석기 기록](2026-11-13-process-analyzer.md) |
| 2026-12-11 | [업무 흐름 실행기](2026-12-11-workflow-runner.md) | 공개 작업·사람 승인·비서 연결과 승인 대기 복원 | 채택(Host 순차 실행기·승인 대기 복원, [ADR-0025](../adr/0025-workflows.md), [#2377](https://github.com/litzio/litzio/pull/2377)·[#2385](https://github.com/litzio/litzio/pull/2385)) | [`spike/2026-12-11-workflow-runner`](https://github.com/litzio/litzio/tree/spike/2026-12-11-workflow-runner) | [`spike/workflow-runner`](https://github.com/litzio/litzio/tree/spike/workflow-runner) | [공용 작업 ADR](../adr/0015-shared-host-operations.md) |
| 2026-11-14 | [표 커서 도구 배치 (#1481)](2026-11-14-1481-table-cursor-tools.md) | caret 기반 도구 표시·공간 절약 배치 검토 | 채택(배치 방향) | `spike/2026-11-14-1481-table-cursor-tools` | `spike/1481-table-cursor-tools` | #1481 |
| 2026-10-28 | [Draw.io 편집 연동 (.drawio.svg 그림)](2026-10-28-drawio-embed.md) | Draw.io 다이어그램을 Litzio 그림(Figure)으로 첨부하고 문서 안에서 편집할 수 있는지 확인한다(#646) | 보류 | [`spike/2026-10-28-drawio-embed`](https://github.com/litzio/litzio/tree/spike/2026-10-28-drawio-embed) | [`spike/drawio-embed-1028`](https://github.com/litzio/litzio/tree/spike/drawio-embed-1028) | [#646](https://github.com/litzio/litzio/issues/646) |
| 2026-10-28 | [Codex app-server 기반 AI 질의응답과 변경 제안](2026-10-28-codex-ai.md) | Codex CLI(`codex app-server`)만으로 Litzio에 AI를 붙여, 열린 폴더 문서를 근거로 한 질의응답과 검토 후 반영하는 문서 수정 제… | 채택(일부) | [`spike/2026-10-28-codex-ai`](https://github.com/litzio/litzio/tree/spike/2026-10-28-codex-ai) | [`spike/codex-ai-1028`](https://github.com/litzio/litzio/tree/spike/codex-ai-1028) | [#657](https://github.com/litzio/litzio/issues/657) |
| 2026-10-30 | [Docling 변환 대조 보기](2026-10-30-docling-compare.md) | Docling이 변환한 결과가 원본 PDF의 어느 영역에서 왔는지 한 화면에서 대조할 수 있는지 확인한다 | 미정 | [`spike/2026-10-30-docling-compare`](https://github.com/litzio/litzio/tree/spike/2026-10-30-docling-compare) | [`spike/docling-compare-1030`](https://github.com/litzio/litzio/tree/spike/docling-compare-1030) | - |
| 2026-10-30 | [CLI 기반 AI 보고서 작성과 채팅 탭](2026-10-30-ai-report.md) | AI가 열린 폴더의 저장 문서를 읽고 문서 CLI를 거쳐 검증된 새 보고서를 만들 수 있는지, AI 진입점을 채팅 탭으로 둘 수 있는지 확인한다(#657) | 미정 | [`spike/2026-10-30-ai-report`](https://github.com/litzio/litzio/tree/spike/2026-10-30-ai-report) | [`spike/ai-report-1028`](https://github.com/litzio/litzio/tree/spike/ai-report-1028) | [#657](https://github.com/litzio/litzio/issues/657) |
| 2026-10-31 | [Docling 플러그인 런타임 (신뢰된 worker)](2026-10-31-docling-plugin-runtime.md) | 데몬 없이 기존 Desktop Host와 독립 HTTP Host가 첫 신뢰 모듈(Docling worker)을 등록·실행·장애 격리·비활성화할 수 있는지 확인한다 | 보류 | [`spike/2026-10-31-docling-plugin-runtime`](https://github.com/litzio/litzio/tree/spike/2026-10-31-docling-plugin-runtime) | [`spike/docling-plugin-runtime`](https://github.com/litzio/litzio/tree/spike/docling-plugin-runtime) | [Discussion](https://github.com/litzio/litzio/discussions/767), [Discussion](https://github.com/litzio/litzio/discussions/834) |
| 2026-10-31 | [Docling 플러그인 UI 기여](2026-10-31-docling-plugin-ui.md) | 설치된 플러그인이 Editor 실행 중에 명령 하나와 탭 종류 하나를 추가·제거할 수 있는지 확인한다 | 보류 | [`spike/2026-10-31-docling-plugin-ui`](https://github.com/litzio/litzio/tree/spike/2026-10-31-docling-plugin-ui) | [`spike/docling-plugin-ui`](https://github.com/litzio/litzio/tree/spike/docling-plugin-ui) | [Discussion](https://github.com/litzio/litzio/discussions/767) |
| 2026-11-01 | [AI 에이전트 블록 제안 워크플로 (플러그인)](2026-11-01-ai-agent-proposal.md) | 신뢰된 플러그인 하나와 Codex CLI로, 선택한 문단·제목의 수정 제안을 비교·적용·되돌리는 흐름이 성립하는지 확인한다 | 미정 | [`spike/2026-11-01-ai-agent-proposal`](https://github.com/litzio/litzio/tree/spike/2026-11-01-ai-agent-proposal) | [`spike/ai-agent-proposal`](https://github.com/litzio/litzio/tree/spike/ai-agent-proposal) | [Discussion](https://github.com/litzio/litzio/discussions/767) |
| 2026-11-03 | [문서 보고서와 문서형 앱 표 비교 (#1041)](2026-11-03-1041-document-style.md) | 앱 화면을 Litzio 문서 표현과 같은 계열로 보이게 하는 범위를 검토하기 위해, 문서 보고서 형태와 문서형 앱 표 스타일을 나란히 본다(#1041) | 미정 | [`spike/2026-11-03-1041-document-style`](https://github.com/litzio/litzio/tree/spike/2026-11-03-1041-document-style) | [`spike/1041-document-style`](https://github.com/litzio/litzio/tree/spike/1041-document-style) | [#1041](https://github.com/litzio/litzio/issues/1041) |
| 2026-11-03 | [편집 중인 블록 표시 세 시안 (#1022)](2026-11-03-1022-editing-block-indicator.md) | 텍스트를 편집하는 블록의 종류와 범위를 구분하기 어려운 문제(#1022)에 대해 세 가지 표시 방식을 실제 Editor에서 비교한다 | 채택(gutter 계열) | [`spike/2026-11-03-1022-editing-block-indicator`](https://github.com/litzio/litzio/tree/spike/2026-11-03-1022-editing-block-indicator) | [`spike/1022-editing-block-indicator`](https://github.com/litzio/litzio/tree/spike/1022-editing-block-indicator) | [#1022](https://github.com/litzio/litzio/issues/1022) |
| 2026-11-04 | [템플릿 갤러리 화면 대안 (#936)](2026-11-04-936-template-gallery.md) | 문서 템플릿 갤러리 화면의 구조를 비교한다(#936) | 채택 | [`spike/2026-11-04-936-template-gallery`](https://github.com/litzio/litzio/tree/spike/2026-11-04-936-template-gallery) | [`spike/936-template-gallery`](https://github.com/litzio/litzio/tree/spike/936-template-gallery) | [#936](https://github.com/litzio/litzio/issues/936) |
| 2026-11-04 | [S1: Desktop을 인증된 공유 daemon에 연결 (#834)](2026-11-04-834-s1-desktop-daemon.md) | 같은 PC에서 Desktop과 브라우저가 하나의 인증된 공유 HTTP Host(daemon)를 쓸 수 있는지 확인한다 | 채택(방향) | [`spike/2026-11-04-834-s1-desktop-daemon`](https://github.com/litzio/litzio/tree/spike/2026-11-04-834-s1-desktop-daemon) | [`spike/834-s1-desktop-daemon`](https://github.com/litzio/litzio/tree/spike/834-s1-desktop-daemon) | [Discussion](https://github.com/litzio/litzio/discussions/834) |
| 2026-11-05 | [동적 UI: 생성 UI와 저장 뷰를 같은 렌더러로](2026-11-05-dynamic-ui.md) | 비서가 만든 UI와 저장된 뷰가 같은 Core 명세와 같은 React 렌더러를 쓰는 경로가 성립하는지 확인한다 | 폐기 | [`spike/2026-11-05-dynamic-ui`](https://github.com/litzio/litzio/tree/spike/2026-11-05-dynamic-ui) | [`spike/dynamic-ui`](https://github.com/litzio/litzio/tree/spike/dynamic-ui) | [#1341](https://github.com/litzio/litzio/issues/1341), [PR](https://github.com/litzio/litzio/pull/1357) |
| 2026-11-06 | [동적 UI 인터뷰 → 흐름도 → 보고서](2026-11-06-dynamic-interview-flow.md) | 비서가 인터뷰 질문과 흐름도를 만들고, 사용자 의견과 승인을 거쳐 공식 문서 생성까지 이어지는 흐름이 성립하는지 확인한다 | 미정 | [`spike/2026-11-06-dynamic-interview-flow`](https://github.com/litzio/litzio/tree/spike/2026-11-06-dynamic-interview-flow) | [`spike/dynamic-interview-flow`](https://github.com/litzio/litzio/tree/spike/dynamic-interview-flow) | [#1341](https://github.com/litzio/litzio/issues/1341) |
| 2026-11-10 | [비서와 플러그인 만들기](2026-11-10-assistant-plugin-builder.md) | #1341로 비서 동적 UI를 제거한 뒤에도, 사용자가 플러그인 사양 인터뷰에서 결정을 바꾸면 다음 질문과 사양이 바뀌고 앞선 결정이 유지되는 협의형 흐름이 … | 미정 | [`spike/2026-11-10-assistant-plugin-builder`](https://github.com/litzio/litzio/tree/spike/2026-11-10-assistant-plugin-builder) | [`spike/assistant-plugin-builder`](https://github.com/litzio/litzio/tree/spike/assistant-plugin-builder) | [Discussion](https://github.com/litzio/litzio/discussions/767), [PR](https://github.com/litzio/litzio/pull/1357) |
| 2026-11-11 | [#1462 검증 실험 ②: 교정 후 원본 대응과 텍스트 블록 ID](2026-11-11-1462-block-identity.md) | Docling 검수에서 교정 후에도 블록과 원본 대응을 유지할 수 있는지(경로 갱신 A), 텍스트 블록 ID(MyST target)가 블록 정체성으로 쓰일 수… | 채택(방식 A) | [`spike/2026-11-11-1462-block-identity`](https://github.com/litzio/litzio/tree/spike/2026-11-11-1462-block-identity) | [`spike/1462-block-identity`](https://github.com/litzio/litzio/tree/spike/1462-block-identity) | [#1462](https://github.com/litzio/litzio/issues/1462) |
| 2026-11-11 | [#1462 검증 실험 ①: 독립 PDF 텍스트 증거와 문서 대응](2026-11-11-1462-evidence-match.md) | pdf.js로 뽑은 PDF 텍스트와 Litzio 문서를 양방향으로 맞춰 텍스트 누락·변조를 독립 증거로 탐지할 수 있는지 측정한다(#1462) | 채택(보조 후보 탐지만) | [`spike/2026-11-11-1462-evidence-match`](https://github.com/litzio/litzio/tree/spike/2026-11-11-1462-evidence-match) | [`spike/1462-evidence-match`](https://github.com/litzio/litzio/tree/spike/1462-evidence-match) | [#1462](https://github.com/litzio/litzio/issues/1462) |
| 2026-11-11 | [문서 작성 안내 투어](2026-11-11-guided-tour.md) | Litzio 화면 위에 영역을 강조하고 나머지를 막는 안내 레이어로 "문서 작성 첫걸음" 투어를 Command Center에서 시작할 수 있는지 확인한다 | 미정 | [`spike/2026-11-11-guided-tour`](https://github.com/litzio/litzio/tree/spike/2026-11-11-guided-tour) | [`spike/guided-tour`](https://github.com/litzio/litzio/tree/spike/guided-tour) | - |
| 2026-11-11 | [요구사항 추적과 ReqIF 내보내기](2026-11-11-requirements-traceability.md) | 표준 요구사항 문서(왼쪽)와 시스템 요구사항 문서(오른쪽)를 모두 평범한 Litzio 문서로 두고 문장 단위 추적이 성립하는지, ReqIF 1.2로 내보낼 수… | 미정 | [`spike/2026-11-11-requirements-traceability`](https://github.com/litzio/litzio/tree/spike/2026-11-11-requirements-traceability) | [`spike/requirements-traceability`](https://github.com/litzio/litzio/tree/spike/requirements-traceability) | - |
| 2026-11-12 | [검토 패널 배치 세 시안 (#1462)](2026-11-12-1462-review-panel.md) | Docling 검수에서 고정된 LSR 원본 쪽을 쓴 검토 패널의 배치 세 가지를 비교해 소유자가 고르게 한다(#1462) | 미정 | [`spike/2026-11-12-1462-review-panel`](https://github.com/litzio/litzio/tree/spike/2026-11-12-1462-review-panel) | [`spike/1462-review-panel`](https://github.com/litzio/litzio/tree/spike/1462-review-panel) | [#1462](https://github.com/litzio/litzio/issues/1462) |
| 2026-11-13 | [공정 분석기 (생산 라인 검사 데이터 그래프·공정 능력)](2026-11-13-process-analyzer.md) | 생산 라인 검사 데이터를 그래프로 보고 하루 또는 여러 날의 생산 결과를 통계로 분석하는 커뮤니티 플러그인이 현재 플러그인 구조에서 … | 미정 | [`spike/2026-11-13-process-analyzer`](https://github.com/litzio/litzio/tree/spike/2026-11-13-process-analyzer) | [`spike/process-analyzer`](https://github.com/litzio/litzio/tree/spike/process-analyzer) | [PR](https://github.com/litzio/litzio/pull/1357) |
| 2026-11-19 | [Activity Bar 최종 형태 세 시안 (#1812)](2026-11-19-activity-bar.md) | Activity Bar 세 시안을 비교해 플러그인이 8~12개일 때의 진입점 형태를 정한다(#1812) | 채택(시안 1 방향, 후속 1-L로 구체화) | [`spike/2026-11-19-activity-bar`](https://github.com/litzio/litzio/tree/spike/2026-11-19-activity-bar) | [`spike/1812-activity-bar`](https://github.com/litzio/litzio/tree/spike/1812-activity-bar) | [#671](https://github.com/litzio/litzio/issues/671), [#1812](https://github.com/litzio/litzio/issues/1812), [#1817](https://github.com/litzio/litzio/issues/1817) |
| 2026-11-19 | [Activity Bar 시안 1 후속: 이름 표시와 고유 아이콘 (#1812)](2026-11-19-activity-bar-labels.md) | 시안 1에서 아이콘 아래 이름(1-L)과 고유 아이콘·첫 글자 타일(1-T)로 플러그인을 알아볼 수 있는지 비교한다(#1812) | 채택(1-L) | [`spike/2026-11-19-activity-bar-labels`](https://github.com/litzio/litzio/tree/spike/2026-11-19-activity-bar-labels) | [`spike/1812-activity-bar-labels`](https://github.com/litzio/litzio/tree/spike/1812-activity-bar-labels) | [#671](https://github.com/litzio/litzio/issues/671), [#1812](https://github.com/litzio/litzio/issues/1812), [#1817](https://github.com/litzio/litzio/issues/1817) |
| 2026-11-23 | [비서의 두 연결 뒤 모델을 Ollama 로컬 모델로 바꾸기](2026-11-23-ollama-local-model.md) | Codex app-server·Copilot ACP 연결을 그대로 둔 채 모델만 같은 PC의 Ollama 로컬 모델로 바꿔 비서가 동작하는지, 정식 구현의 최소 변경은 무엇인지 확인한다 | 미정 | [`spike/2026-11-23-ollama-local-model`](https://github.com/litzio/litzio/tree/spike/2026-11-23-ollama-local-model) | [`spike/ollama-local-model`](https://github.com/litzio/litzio/tree/spike/ollama-local-model) | [ADR-0014](../adr/0014-main-agent-app-server.md) |
| 2026-11-23 | [공용 빈 화면 안내의 점선·바탕 비교](2026-11-23-empty-state-plain.md) | 공용 빈 화면 안내의 테두리와 바탕을 제거한 두 안을 비교한다 | 채택(안 A) | [`spike/2026-11-23-empty-state-plain`](https://github.com/litzio/litzio/tree/spike/2026-11-23-empty-state-plain) | [`spike/empty-state-plain`](https://github.com/litzio/litzio/tree/spike/empty-state-plain) | [#1898](https://github.com/litzio/litzio/issues/1898) |
| 2026-11-24 | [Ollama 공급자의 실행 엔진을 pi(ACP 어댑터)로 바꾸기](2026-11-24-ollama-pi-audio.md) | Ollama 공급자의 엔진을 Copilot CLI 대신 pi SDK 기반 ACP 어댑터로 바꿔 음성 전달·입력 분량·Host 도구 통로·유지비를 확인한다 | 폐기 | [`spike/2026-11-24-ollama-pi-audio`](https://github.com/litzio/litzio/tree/spike/2026-11-24-ollama-pi-audio), [`…-tasks`](https://github.com/litzio/litzio/tree/spike/2026-11-24-ollama-pi-audio-tasks) | [`spike/ollama-pi-audio`](https://github.com/litzio/litzio/tree/spike/ollama-pi-audio) | [2026-11-23 스파이크](2026-11-23-ollama-local-model.md) |
| 2026-11-24 | [Ollama 공급자의 Codex 엔진 연결과 음성 전달](2026-11-24-ollama-codex-audio.md) | Codex app-server의 로그인 없는 Ollama 연결, 음성, 요청 분량, Host 도구·권한을 확인한다 | 폐기 | [`spike/2026-11-24-ollama-codex-audio`](https://github.com/litzio/litzio/tree/spike/2026-11-24-ollama-codex-audio) | [`spike/ollama-codex-audio`](https://github.com/litzio/litzio/tree/spike/ollama-codex-audio) | [pi 스파이크](2026-11-24-ollama-pi-audio.md) |
| 2026-11-25 | [Ollama 비서의 PDF 수식 교체](2026-11-25-ollama-formula-mission.md) | 그림 전달, 모델의 수식 판독, 정답 제공 후 기존 문서 편집을 측정한다 | 미정 | `spike/2026-11-25-ollama-formula-mission` | `spike/2026-11-25-ollama-formula-mission` | [Ollama 엔진 비교](2026-11-24-ollama-pi-audio.md) |
| 2026-11-25 | [Ollama 비서의 소형 모델 과제 범위](2026-11-25-ollama-small-model-range.md) | 대화·읽기·그림부터 문서 편집·셸·후속 작업까지 25과제를 다섯 번씩 측정한다 | 미정 | `spike/2026-11-25-ollama-small-model-range` | `spike/2026-11-25-ollama-small-model-range` | [#1967](https://github.com/litzio/litzio/pull/1967) |
| 2026-11-25 | [플러그인 제작에서 화면 시안 먼저 보여 주기](2026-11-25-plugin-authoring-prototype-first.md) | 질문과 시안의 순서에 따른 왕복, 기능 충족, 위치 설명을 비교한다 | 미정 | `spike/2026-11-25-plugin-authoring-prototype-first` | `spike/2026-11-25-plugin-authoring-prototype-first` | [플러그인 실행·제작 계약](../design/plugin-stage1-v1.md) |
| 2026-11-25 | [비서의 변환 문서 검수와 반영](2026-11-25-assistant-review-converted-document.md) | 원본 대조, 오류 반영, 정상 요소 손상을 모델 세 개로 측정한다 | 미정 | `spike/2026-11-25-assistant-review-converted-document` | `spike/2026-11-25-assistant-review-converted-document` | [범용 비서 ADR](../adr/0021-general-agent-assistant.md) |
| 2026-11-25 | [비서의 변환 문서 검수와 낮은 추론 강도](2026-11-25-assistant-review-low-effort.md) | 세 모델의 low에서 지적, 수정 범위, 손상, 시간·토큰을 비교한다 | 미정 | `spike/2026-11-25-assistant-review-low-effort` | `spike/2026-11-25-assistant-review-low-effort` | [앞 스파이크](2026-11-25-assistant-review-converted-document.md) |
| 2026-11-25 | [정답을 제공한 비서의 변환 문서 수정](2026-11-25-assistant-review-with-answer.md) | 고칠 곳 목록과 원본 정답 JSON으로 수정하고 기존 정답의 보존을 비교한다 | 미정 | `spike/2026-11-25-assistant-review-with-answer` | `spike/2026-11-25-assistant-review-with-answer` | [앞 스파이크](2026-11-25-assistant-review-low-effort.md) |
| 2026-11-25 | [큰 문서의 국소 정규 쓰기 (#1983)](2026-11-25-local-canonical-write.md) | 변경 블록과 이웃 재검증을 전체 정규 쓰기와 대조한다 | 미정 | `spike/2026-11-25-local-canonical-write` | [`spike/2026-11-25-local-canonical-write`](https://github.com/litzio/litzio/tree/7d9d8c3487d676139b40e5c6717730bee2616dd2) | [#1983](https://github.com/litzio/litzio/issues/1983) |
| 2026-11-26 | [작업 탭 머리 영역 줄이기 세 시안 (#2016)](2026-11-26-compact-task-header.md) | 돌아가기·제목·상태·동작을 지키며 본문을 위로 올리는 머리 시안 셋을 비교한다 | 채택(A 한 줄) | [`spike/2026-11-26-compact-task-header`](https://github.com/litzio/litzio/tree/spike/2026-11-26-compact-task-header) | [`spike/2016-compact-task-header`](https://github.com/litzio/litzio/tree/spike/2016-compact-task-header) | [#2016](https://github.com/litzio/litzio/issues/2016) |
| 2026-11-26 | [강조 세트 화면 배치 두 시안 (#2020)](2026-11-26-highlight-sets.md) | 탭 줄 버튼(A)과 ⋯ 하위 메뉴(B)로 세트 고르기, 문서 안 추가·우클릭, 설정, 8색 팔레트 대비를 비교한다 | 미정 | [`spike/2026-11-26-highlight-sets`](https://github.com/litzio/litzio/tree/spike/2026-11-26-highlight-sets) | [`spike/2020-highlight-sets`](https://github.com/litzio/litzio/tree/spike/2020-highlight-sets) | [#2020](https://github.com/litzio/litzio/issues/2020) |
| 2026-11-27 | [Rust로 만든 얇은 CLI의 호출 비용 절감](2026-11-27-rust-cli-client.md) | 설치판 CLI 호출 비용을 나누고, 비서의 호출 수와 Host 전용 Rust 클라이언트의 절감을 잰다 | 미정 | [`spike/2026-11-27-rust-cli-client`](https://github.com/litzio/litzio/tree/spike/2026-11-27-rust-cli-client) | [`spike/rust-cli-client`](https://github.com/litzio/litzio/tree/spike/rust-cli-client) | [ADR-0015](../adr/0015-shared-host-operations.md) |
| 2026-11-27 | [MyST 없이 CommonMark·GFM과 리치오 확장으로 문서 의미 담기](2026-11-27-markdown-without-myst.md) | remark 계열로 Core 의미를 잃지 않고 읽고 쓰는지, 속도, markdown-rs 일치, Rust 부분 파이프라인을 잰다 | 미정 | [`spike/2026-11-27-markdown-without-myst`](https://github.com/litzio/litzio/tree/spike/2026-11-27-markdown-without-myst) | [`spike/markdown-without-myst`](https://github.com/litzio/litzio/tree/spike/markdown-without-myst) | [#1983](https://github.com/litzio/litzio/issues/1983), [ADR-0006](../adr/0006-native-document-boundary.md) |
| 2026-11-30 | [회의 음성 로컬 전사와 Windows 녹음](2026-11-30-meeting-transcription.md) | 한국어·영어·한영 혼용 전사와 Desktop의 마이크·시스템 소리 입력을 시험한다 | 미정 | [`spike/2026-11-30-meeting-transcription`](https://github.com/litzio/litzio/tree/spike/2026-11-30-meeting-transcription) | `spike/2026-11-30-meeting-transcription` | [화면 코드 계약](../design/plugin-screens-v1.md) |
| 2026-11-30 | [Whisper turbo 전사 속도와 VAD](2026-11-30-whisper-speed.md) | Python 없는 Windows CPU·GPU 전사와 VAD 누락 완화 가능성을 비교한다 | 미정 | `spike/2026-11-30-whisper-speed` | `spike/2026-11-30-whisper-speed` | [앞 스파이크](2026-11-30-meeting-transcription.md) |
| 2026-12-09 | [Cohere Transcribe 2 Nano Windows CPU 전사](2026-12-09-transcribe2-nano.md) | Nano와 회의록 플러그인의 turbo 전사 속도·오류율·시각 출력을 비교한다 | 미정 | `spike/2026-12-09-transcribe2-nano` | `spike/2026-12-09-transcribe2-nano` | [Whisper 비교](2026-11-30-whisper-speed.md) |
| 2026-11-30 | [긴 문서 보기의 스크롤 배치 비용](2026-11-30-document-view-layout-cost.md) | PDF 대조 스크롤에서 화면 밖 문서 블록의 배치를 줄이는 실험과 탐색·좌표 검증 | 미정 | [태그](https://github.com/litzio/litzio/tree/refs/tags/spike/2026-11-30-document-view-layout-cost) | [브랜치](https://github.com/litzio/litzio/tree/refs/heads/spike/2026-11-30-document-view-layout-cost) | [#2082](https://github.com/litzio/litzio/issues/2082), [플러그인 PR #105](https://github.com/litzio/plugins/pull/105) |
| 2026-12-10 | [여러 비서 대화를 오가는 전환 화면 두 시안 (#2339)](2026-12-10-assistant-switcher.md) | 비서 패널 안 짧은 목록(A)과 탭 줄(B)로 여러 대화의 상태·제목 구분과 한 번 클릭 전환을 비교한다 | A·B 폐기, 왼쪽 비서 명단·대화 탭·빠른 전환 채택 | [`spike/2026-12-10-assistant-switcher`](https://github.com/litzio/litzio/tree/spike/2026-12-10-assistant-switcher) | [`spike/assistant-switcher`](https://github.com/litzio/litzio/tree/spike/assistant-switcher) | [#2339](https://github.com/litzio/litzio/issues/2339) |

결론 표기는 각 기록의 근거를 따른다. 채택 뒤에 붙은 괄호는 채택된 범위다(예: 방향만 채택, 일부 채택). 스파이크 코드를 병합했다는 뜻이 아니다.

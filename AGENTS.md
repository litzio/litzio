# AGENTS.md

> Document first. Semantics in Core. Interfaces replaceable.

제품이 향하는 곳과 지금 하지 않는 것은 [리치오의 목적](docs/purpose.md)에 있다. 설계 판단은 이 목적에 비춰 하고, 목적 문서의 "지금 하지 않는 것"은 미리 설계하거나 대비하지 않는다.

## Working principles

- 지금은 컨셉 검증 단계이므로 당장 검증할 것만 구현하고, 보안·배포·운영의 세부는 실제로 필요해질 때로 미룬다([Discussion #767](https://github.com/litzio/litzio/discussions/767)). 공식 write path의 유효성, 데이터 보존, 테스트 기준 등 이미 적용되는 저장소 제약은 그대로 지킨다.
- 현재 요청을 해결하는 가장 작고 단순한 변경을 우선한다.
- [작업별 본보기](CONTRIBUTING.md#작업별-본보기)를 확인하고 기존 코드와 검증된 라이브러리를 재사용한다. 새 abstraction이나 infrastructure의 필요성은 지금 막힌 실제 사례로 설명한다.
- 정상 동작하는 주변 코드를 현재 작업과 무관하게 재설계하거나 리팩터링하지 않는다.
- 이번 변경이 파일·모듈에 섞인 책임이나 결합을 실제로 키울 때는, 이번 변경에 필요한 범위 안에서 먼저 떼어 낸 뒤 기능을 더한다. `App.tsx`처럼 이미 책임이 많은 조립 파일을 손댄다는 것만으로는 분리하지 않는다. 동작을 바꾸지 않는 분리와 기능 변경은 커밋을 나누고, 손대지 않는 곳까지 넓히지 않는다.
- 실제 공유 소비자와 보호할 계약이 있는 기반 영역(Core의 문서 의미, 공식 write path, Host 공용 작업, 플러그인 SDK의 공개 표면)에서는 가장 작은 변경보다 경계와 책임이 맞는 변경을 우선한다. 쓰일지 모르는 기능을 미리 만드는 것은 기반 영역에서도 하지 않는다.
- 저장소 종합 정리(얽힌 코드, 의존성과 경계, 계약 문서, 낡은 문구와 이슈)는 큰 작업 묶음을 마치고 필요할 때 진단부터 하는 별도 작업이다(참고 사례 [#1595](https://github.com/litzio/litzio/issues/1595)). 개별 작업의 후속 의무가 아니다.
- 기술적 제약이나 실패를 숨기기 위해 테스트 기준을 약화하거나 동작을 우회하지 않는다. [ADR-0016 ⑥](docs/adr/0016-shared-local-daemon-host.md#⑥-플러그인-기능-제거와-보관)의 테스트 기준 예외를 연장하지 않는다. 현재 플러그인 계약은 ADR-0019·0020과 아래 구현 계약을 따른다.
- 비서는 [ADR-0021](docs/adr/0021-general-agent-assistant.md)의 범용 에이전트 결정을 따른다. 새 제약은 구체적 위험, 정상 작업에 주는 영향, 대체 경로를 함께 설명하고, 되돌릴 수 있는 작업은 수행 방법을 먼저 찾는다.
- 새 상태는 수명과 소유자를 먼저 정한다. 병렬 PR은 상대 PR이 바꾼 timeout·취소·출력·수명 가정까지 합쳐 검토한다.
- 파일을 쓰기 전에 요청의 선택 항목까지 입력 타입을 검사하고 알 수 없는 값은 거부한다.
- 저장·설정 변경은 유효한 응답으로 성공을 확인하고, 결과가 불확실하면 미확정 상태와 마지막 복구 기준을 함께 보존한다.
- 삭제·종료 직전에 대상의 소유권과 최신 상태를 다시 확인하고, 조회에 실패하면 멈춘다.
- 복구와 재시도 여부는 오류 코드와 작업 결과로 판단하고 표시 문구는 설명에만 쓴다.
- 개발 단계이므로 소유자가 Migration을 명시적으로 지시하지 않는 한, 이미 저장된 Litzio 문서·복구 기록·설정 등 과거 데이터의 하위 호환성을 설계 판단이나 구현 범위에 포함하지 않는다. 사람·AI·CLI가 앞으로 작성하는 입력의 처리는 이 규칙과 별개다.

## Architectural constraints

- 사람이 읽을 수 있는 plain-text document를 SSOT로 유지한다.
- 문서의 핵심 처리 로직은 특정 UI에 종속되지 않아야 한다.
- 특정 플러그인만을 위한 Core·Host 기능은 만들지 않는다. 단, 여러 플러그인이 함께 쓸 수 있고 가치 있는 기능은 Core·Host에 넣을 수 있다. 판단은 PR 리뷰에서 사람과 오케스트레이터가 하며 자동 검사로 강제하지 않는다.
- Editor, CLI, AI 등 서로 다른 인터페이스가 문서 의미를 각각 별도로 구현하지 않도록 한다. Core가 공개 편집 좌표를 해석하고 치환 후 구조 보존을 검증하며, 호출자는 그 결과를 쓴다.
- 영속적인 문서 의미 변경은 Editor에만 구현하지 않으며, 먼저 또는 동시에 Core의 editor-neutral semantic operation으로 표현한다.
- [ADR-0015](docs/adr/0015-shared-host-operations.md)에 따라 새 사용자 기능은 Host 공용 작업(입력·결과·범위·receipt)으로 정의하고 CLI 명령을 반드시 함께 제공한다. 비서는 [ADR-0021](docs/adr/0021-general-agent-assistant.md)에 따라 CLI와 스킬을 기본으로 쓴다. 활성 문서의 저장 경로는 메시지에 직접 붙인다.
- CLI는 공용 작업과 Core operation을 호출하는 얇은 인터페이스로 유지하며, 문서 의미나 Markdown/AST를 별도로 구현하지 않는다.
- cursor, focus, selection, toolbar, hover 등 Editor 전용 interaction은 CLI parity 대상이 아니다.
- 공식 write path가 생성하는 문서는 valid하고 안정적으로 다시 처리할 수 있어야 한다.
- Visual Editor는 ADR-0001에 따라 Tiptap/ProseMirror 기반의 single-document editor state를 사용한다. Litzio가 selection, history, cursor, clipboard 등을 포함한 자체 rich-text editor engine을 재구현하지 않는다.
- Editor-engine-specific types and document models stay inside `apps/editor`. Core exposes editor-neutral document semantics.
- Editor는 ADR-0010에 따라 최소 640px의 데스크톱급 창과 키보드·포인터 입력을 지원 대상으로 한다. 휴대폰 폭·터치 전용 레이아웃이나 검증은 실제 사용자가 확인되어 별도 결정이 나기 전까지 계획하지 않는다.
- [ADR-0016](docs/adr/0016-shared-local-daemon-host.md)에 따라 Desktop은 같은 PC의 공유 daemon(HTTP Host)에 연결하고, `apps/editor/server`의 공용 파일 Host handler와 Core 의미·공식 write path를 재사용한다. 화면과 독립된 daemon 수명을 범용 persistence/backend나 공유 편집 세션의 근거로 확장하지 않는다. AI는 daemon 수명을 따른다. 인증·종료·다시 연결의 세부는 ADR을 따른다.

[ADR-0022](docs/adr/0022-plugin-screen-code.md)와 [ADR-0028](docs/adr/0028-timeseries-open-paths.md)에 따라 화면을 제공하는 플러그인은 자기 화면 코드를 제공한다. [플러그인 실행 계약](docs/design/plugin-stage1-v1.md)과 [화면 코드 계약](docs/design/plugin-screens-v1.md)을 따른다.

다른 PC의 Host 등록·접속 UI는 제공하지 않는다. 화면은 단일 연결을 쓰되 세션·작업에 고정된 client를 유지한다. 과거 기록을 자동 변환하거나 지우지 않는다.

## Internal naming

- 내부 코드 이름은 `litzio`, 패키지는 `@litzio/*`, 플러그인 공개 SDK는 `@litzio/plugin-sdk`다. 제품 표시 이름과 배포 식별자는 루트 `brand.ts`가 소유한다.
- 용어는 [제품 용어집](docs/contributing/terminology.md)을 따른다.

## Repository map

- [docs/README.md](docs/README.md) — 문서의 진입점. ADR·설계 계약·리뷰·기여 안내의 목록과 문서별 상태·권위를 둔다.
- `docs/spikes/` — 스파이크 코드는 `spike/*` 브랜치와 태그에만 두며 main에 병합하거나 PR로 올리지 않는다. 새 작업을 계획할 때 [색인](docs/spikes/README.md)에서 관련 스파이크를 먼저 확인하고, 스파이크를 진행할 때는 [스파이크 규칙](docs/spikes/README.md#스파이크를-진행하는-에이전트의-규칙)을 따른다.
- `patches/` — 고정한 의존성의 로컬 패치. 사유와 제거 조건은 [패치 등록부](docs/contributing/dependency-patches.md)에 둔다.
- `packages/core/` — Litzio의 headless document engine. 문서의 parse, semantic operations, structural validation, canonical serialization을 소유한다.
- `packages/core/src/myst/` — MyST 파싱·직렬화 구현의 경계. MyST 전용 파싱·직렬화 로직은 이 안에 둔다. Core의 다른 모듈은 이 경계의 타입과 함수를 참조할 수 있다.
- `packages/core/test/` — Core의 document semantics와 canonical round-trip 계약을 검증한다.
- `packages/cli/` — `@litzio/core`의 얇은 명령줄 인터페이스. 문서 의미나 AST 처리 로직을 구현하지 않는다.
- `packages/plugin-sdk/` — 플러그인의 공통 manifest·schema·Host SDK와 제작 계약.
- `apps/editor/` — Core-backed Visual Editor. 영속 문서 의미의 처리와 저장은 MyST AST를 직접 다루지 않고 Core read model과 Core operations만 사용한다. 저장하지 않는 표시 전용 렌더링은 이 제약의 대상이 아니다.
- `apps/editor/src/` — 창과 화면. `App.tsx`는 창의 탭·세션·복구·닫기 보호를 소유하고 화면을 조립한다. 창 배치·파일 작업 요청·비서 화면의 세부 상태는 `shell/`의 각 모듈이 소유한다.
- `apps/editor/src/views/` — 플러그인 화면의 수명과 공통 부품. [화면 코드 계약](docs/design/plugin-screens-v1.md)을 따른다.
- `apps/editor/src/workflows/` — 업무 흐름 화면. [업무 흐름 계약](docs/design/workflows-v1.md)을 따른다.
- `packages/file-commit/` — CLI와 Editor Host가 공유하는 Node 전용 파일 교체(revision 확인, temporary sibling, rename). 문서 의미를 알지 않는다.
- `apps/editor/server` — 공용 HTTP Host handler. [ADR-0017](docs/adr/0017-bundled-client-and-official-ai.md)에 따라 AI는 daemon 공식 기능이다. 비서 대화·제출·질문·권한 scope의 메모리 수명은 화면이 아니라 Host가 소유하며 [비서 계약](docs/design/main-agent-v1.md)을 따른다. `plugins/`는 대상 Host의 플러그인 실행·reload·secret·제작 작업을, `workflows/`는 업무 흐름의 정의 검증·보관·실행기·공용 작업을 소유한다. 자산·비서 등 하위 모듈은 HTTP 문서 라우터를 역참조해 순환 의존을 만들지 않는다.
- `apps/desktop/` — Electron Windows shell, NSIS 패키징과 Stable/Beta 업데이트. ADR-0016의 공유 로컬 daemon 수명을 따르고 ADR-0017에 따른 앱 번들 UI + 대상 Host를 아는 HTTP 클라이언트를 사용한다. 문서 의미를 구현하지 않는다.
- [DESIGN.md](DESIGN.md) — UI 작업의 진입점. 표면과 공통 구현은 [UI 결정표](docs/design/ui-decision-table-v1.md)에서 고른다. 기존 토큰·variant·아이콘 관례 안의 선택은 묻지 않고 정하고, 새 표면 구조·기존 계약 변경·새 공통 상호작용 변경만 소유자에게 올린다.
- [docs/test/](docs/test/README.md) — 자동 검증 실행 방법과 수동 확인 항목.
- `scripts/orchestration/` — PR 병합 확인·merge queue 감시·worktree 정리 도구.

## Documentation authority and lifecycle

- 적용 순서는 이 문서의 repository-wide 제약 → Accepted ADR → Implemented design contract → 코드·테스트의 실행 근거 → historical review/spike → README 개요다. 충돌 시 실제 동작과 Accepted decision을 대조해 버그인지 문서 drift인지 판정한다. 코드를 무조건 정답으로 삼지 않는다.
- 변경 전에 [docs index](docs/README.md)에서 관련 Accepted ADR과 Implemented design contract를 확인하고, current behavior를 변경하면 관련 design document도 같은 PR에서 갱신한다.
- current behavior를 삭제·대체하면 같은 PR에서 그 서술·캡처·색인 설명을 지운다. 현재 규칙 문서에 구현 경과·완료된 계획·삭제된 기능의 기록을 남기지 않으며 이력은 git·PR·보관 태그에 둔다.
- review/spike를 current contract처럼 사용하지 않는다. 당시 근거는 보존하고 현재 authority로 연결한다.
- 이번 변경 범위 안의 stale link와 conflicting contract는 숨기지 않고 수정한다. 범위 밖에서 발견한 것은 고치지 않고 보고한다.
- 모든 유지되는 `docs/**/*.md` 문서는 [docs index](docs/README.md)에 직접 연결되어야 한다.
- 상태·metadata·충돌 처리의 상세 규칙은 [Documentation governance](docs/contributing/documentation-governance.md)를 따른다.

## Issue 작성

- 이슈 생성·수정은 웹·CLI·Agent 모두 일반 작성 스킬보다 [이슈 작성 규칙](docs/contributing/issues.md)을 먼저 따른다.

## Verification

- 실행할 검사는 [CONTRIBUTING matrix](CONTRIBUTING.md#verification-matrix)에서 고르고, 테스트 작성·확대와 PR 확인은 [테스트 설계 지침](docs/contributing/test-design.md)을 따른다. PR의 필수 CI 검사는 모두 통과해야 한다.
- 기존 테스트 보완을 우선하고, 고유한 보호 가치가 없는 테스트는 추가하지 않는다. 같은 결함을 잡는 사례를 계층마다 반복하지 않는다.
- fixture 통과와 실제 제품 성공을 구분하고, 검증 범위와 미확인 조건을 기록한다.
- 실제 AI 호출로 응답을 확인할 때는 가장 저렴한 모델(현재 Codex `gpt-6-luna`, 추론 강도 `low`)을 쓴다. 특정 모델·추론 강도의 동작 자체를 확인해야 할 때만 예외로 하고 이유를 기록한다. 비서 플러그인 제작 검증은 소유자가 정한 기준 모델인 Codex `gpt-6.1-terra`, 추론 강도 `high`를 쓴다(#1421). 비서 수락 시험은 일상 점검을 Codex `gpt-6.1-terra` high, 핵심 업무 수락을 소유자 주력 모델인 Codex `gpt-6.2-sol` medium으로 한다(#1500, 주력 모델은 2026-11-18 소유자 결정).

## Browser automation

- 브라우저 검증은 `pnpm browser:test`를 사용한다.
- Windows에서는 재사용 persistent browser profile을 사용하고 디버깅은 기존 session을 재사용한다.
- 설치형 Chrome을 임시 profile, 임시 `--user-data-dir`, 반복 `launch()`로 짧은 간격에 새로 실행하지 않는다.
- 원인, 실행 간 storage 정리와 상세 규칙은 [Windows browser automation](docs/contributing/windows-browser-automation.md)을 따른다.

## Process cleanup

- 작업 완료를 보고하기 전에 이번 작업에서 직접 시작한 임시 프로세스와 세션을 종료하고, background process가 남아 있지 않은지 확인한다. dev server, browser automation session, watcher, 임시 local/test server 등 모든 검증용 프로세스가 대상이다.
- 가능하면 PID, session name 등으로 자신이 시작한 것인지 확인한다. 사용자가 원래 실행 중이던 프로세스는 종료하지 않으며, 이름이나 포트가 같다는 이유로 다른 프로세스를 광범위하게 종료하지 않는다.
- 정리에 실패하면 완료된 것처럼 보고하지 않고, 남아 있는 process/session/port와 이유를 명시한다. 브라우저 runner의 소유권·종료 절차는 [Process and session cleanup](docs/contributing/windows-browser-automation.md#process-and-session-cleanup)을 따른다.

## AI Commit Provenance

Every commit created primarily by an AI coding agent MUST include
machine-readable provenance trailers.

Exception: merge commits created by GitHub's merge queue are platform-generated
and carry no AI trailers. Provenance stays in the PR's own commits, which the
validator checks on `pull_request`. Manually authored merges by an AI agent
(for example, merging main into a PR branch) still require the trailers below.

Required:

```
AI-Agent: <agent>
AI-Model: <provider>/<model>
```

Example:

```
AI-Agent: Grok
AI-Model: xai/grok-4.6
```

Rules:

- Record the AI agent that performed the implementation.
- Record the actual model used for the implementation.
- Use a stable canonical model identifier.
- Keep AI attribution out of the commit subject.
- Do not use `Co-authored-by` as a substitute for AI provenance.
- Never invent the model name.
- Never copy model metadata from previous commits. Verify the actual
  model used for the current implementation.
- Do not add duplicate provenance trailers.
- Put both required trailers exactly once in the final contiguous trailer
  block, separated from the body by one blank line. Never put a blank line
  between trailers. Text that looks like metadata but is outside Git's parsed
  trailer block does not satisfy this policy.
- Write multi-line commit messages through a UTF-8 message file (`git commit
  --file <file>`); do not pass each trailer as a separate `-m` paragraph.
- Immediately after every commit and before push, inspect
  `git log -1 --format='%H%n%(trailers:only)'` and verify Git reads exactly
  one `AI-Agent` and one `AI-Model` with the actual implementation values.
  A visual inspection of the raw message or a successful optional hook is
  insufficient.
- Before approval, reviewers must inspect the final PR commit range with
  Git's parsed-trailer check in CONTRIBUTING, including authored merge commits,
  and confirm the provenance CI check passed for the reviewed head SHA.

`AI-Agent` / `AI-Model` name the agent and model that performed the
implementation. A model that only reviewed the work is not the
implementation model. Review provenance uses a separate, optional
`AI-Reviewed-By` trailer; it is not required by this policy.

Canonical model identifiers, review trailer examples and commit-msg hook
setup are in [CONTRIBUTING](CONTRIBUTING.md#ai-commit-provenance).

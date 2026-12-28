# Litzio 작업 안내

리치오는 사람이 읽을 수 있는 텍스트 문서를 원본으로 삼고, 사람과 비서와 플러그인이 같은 문서를 다룬다. 설계는 [리치오의 목적](docs/purpose.md)에 비춰 판단한다. 지금은 컨셉 검증 단계이므로 "지금 하지 않는 것"과 보안·배포·운영의 세부는 미리 설계하지 않는다. 문서 보호, 쓰기, 검증 기준은 지금도 지킨다.

## 먼저 읽을 문서

| 작업 | 문서 |
| --- | --- |
| 동작·계약·구조 변경 | [문서 색인](docs/README.md)에서 관련 Accepted ADR과 Implemented 계약 |
| 코드 작성 | [작업별 본보기](CONTRIBUTING.md#작업별-본보기) |
| 화면 | [DESIGN.md](DESIGN.md), [UI 결정표](docs/design/ui-decision-table-v1.md) |
| 용어와 이름 | [용어집](docs/contributing/terminology.md). 표시 이름과 배포 식별자는 루트 `brand.ts`가 소유한다 |
| 이슈 생성·수정 | [이슈 작성 규칙](docs/contributing/issues.md). 일반 작성 스킬보다 우선한다 |
| 테스트 추가·확대 | [테스트 설계 지침](docs/contributing/test-design.md) |
| 새 작업 계획, 스파이크 | [스파이크 색인](docs/spikes/README.md). 스파이크 코드는 `spike/*` 브랜치와 태그에만 두고 PR로 올리지 않는다 |

## Working principles

- 기존 코드와 검증된 라이브러리로 작게 해결한다. 새 추상화는 지금 막힌 실제 사례가 있을 때만 만든다. 무관한 코드는 고치지 않고 보고한다.
- Core의 문서 의미, 공식 write path, Host 공용 작업, 플러그인 SDK의 공개 표면은 여러 곳이 함께 쓴다. 여기서는 변경량보다 경계와 책임이 맞는지를 우선한다.
- 이번 변경으로 한 모듈에 책임이 더 섞이거나 결합이 커지면 필요한 만큼 먼저 분리한다. 동작을 유지하는 분리와 기능 변경은 커밋을 나눈다. `App.tsx`처럼 큰 파일을 손댄다는 이유만으로 나누지 않는다.
- 새 상태는 소유자와 수명을 먼저 정한다. 병렬 PR이 바꾼 timeout·취소·출력·수명 가정도 함께 검토한다.
- 화면은 기존 관례 안이면 묻지 않고 정한다. 새 표면 구조, 기존 계약 변경, 새 공통 상호작용은 소유자에게 올린다.
- 비서는 [범용 에이전트](docs/adr/0021-general-agent-assistant.md)다. 새 제약을 더하려면 구체적 위험, 정상 작업에 주는 영향, 대체 경로를 함께 밝힌다. 되돌릴 수 있는 일은 막기보다 수행 방법을 먼저 찾는다.
- 동작을 바꾸면 같은 PR에서 계약 문서를 고치고, 없앤 동작의 서술·캡처·색인 설명도 지운다. 현재 규칙 문서에 경과를 남기지 않는다. 문서와 코드가 다르면 어느 쪽도 자동으로 맞다고 보지 않고 [문서 거버넌스](docs/contributing/documentation-governance.md)의 순서로 판정한다.
- 공개 저장소다. 커밋, 문서, 캡처, 이슈, PR에 로컬 경로, 계정·PC 이름, 비공개 자료를 남기지 않는다.

## Architectural constraints

- 문서 의미는 UI와 무관한 `packages/core`가 소유한다. 편집 좌표 해석과 구조 보존 검증도 Core가 한다. Editor, CLI, 비서가 문서 의미를 따로 구현하지 않으며, 저장되는 의미를 바꾸는 기능은 Core operation으로 먼저 또는 동시에 만든다. Editor의 의미 처리와 저장은 Core의 read model과 operation만 쓰고(저장하지 않는 표시 전용 렌더링은 예외), CLI는 Markdown이나 AST를 따로 해석하지 않는다. MyST 전용 처리는 `packages/core/src/myst/` 안에 둔다.
- 공식 write path는 다시 처리할 수 있는 유효한 문서만 쓴다. 보존할 수 없으면 거부하고 원본을 그대로 둔다.
- 새 사용자 기능은 Host 공용 작업(입력·결과·범위·receipt)으로 정의하고 얇은 CLI 명령을 함께 낸다([ADR-0015](docs/adr/0015-shared-host-operations.md)). 커서, 선택, 도구 모음 같은 Editor 전용 조작은 제외한다. 비서는 CLI와 스킬을 기본으로 쓴다.
- Editor는 Tiptap/ProseMirror의 단일 문서 상태를 쓴다([ADR-0001](docs/adr/0001-single-document-editor-architecture.md)). 편집 엔진을 새로 만들지 않는다. 지원 범위는 최소 640px 데스크톱 창과 키보드·포인터이며 휴대폰·터치 전용은 계획하지 않는다([ADR-0010](docs/adr/0010-supported-viewport-and-input.md)).
- Desktop은 같은 PC의 공유 daemon에 붙고 비서도 daemon의 수명을 따른다([ADR-0016](docs/adr/0016-shared-local-daemon-host.md), [ADR-0017](docs/adr/0017-bundled-client-and-official-ai.md)). 이를 범용 backend나 공유 편집 세션으로 넓히지 않고, 다른 PC의 Host 접속 UI는 두지 않는다. Host의 하위 모듈은 HTTP 문서 라우터를 역참조하지 않는다.
- 플러그인 하나만을 위한 기능을 Core나 Host에 넣지 않는다. 여러 플러그인이 쓸 가치가 있으면 넣을 수 있고 PR 리뷰에서 판단한다([ADR-0020](docs/adr/0020-plugin-architecture.md)). 플러그인 작업은 [실행 계약](docs/design/plugin-stage1-v1.md)과 [화면 코드 계약](docs/design/plugin-screens-v1.md)을 따른다.

## 데이터를 잃지 않기

- 쓰기 전에 선택 항목까지 입력 타입을 검사하고 모르는 값은 거부한다.
- 저장·설정 변경은 유효한 응답을 받아야 성공이다. 불확실하면 미확정 상태와 마지막 복구 기준을 함께 남긴다. 재시도와 복구는 표시 문구가 아니라 오류 코드와 작업 결과로 정한다.
- 삭제·종료 직전에 소유권과 최신 상태를 다시 확인하고, 조회에 실패하면 멈춘다.
- 이미 저장된 문서·복구 기록·설정의 하위 호환과 이전은 소유자가 지시할 때만 다룬다. 앞으로 작성하는 입력의 처리는 이와 별개다. 과거 기록을 자동으로 변환하거나 지우지 않는다.

## Verification

- 검사는 [Verification matrix](CONTRIBUTING.md#verification-matrix)에서 고른다. PR의 필수 CI는 모두 통과해야 한다.
- 실패를 감추려고 단언을 약화하거나 동작을 우회하지 않는다. fixture 통과와 실제 제품에서 확인한 것을 구분하고 확인하지 못한 조건을 적는다.
- 브라우저 검증은 `pnpm browser:test <시나리오>`로 하고 디버깅은 기존 session을 재사용한다. 설치형 Chrome을 새 임시 profile로 반복 실행하면 Windows 계정이 잠길 수 있다([규칙](docs/contributing/windows-browser-automation.md)).
- 실제 AI 응답 확인은 가장 저렴한 모델(현재 Codex `gpt-6-luna` low)로 한다. 특정 모델·추론 강도의 동작을 확인할 때만 예외로 하고 이유를 남긴다. 비서의 플러그인 제작과 일상 수락 시험은 Codex `gpt-6.1-terra` high, 핵심 업무 수락은 Codex `gpt-6.2-sol` medium으로 한다.

## Process cleanup

완료를 보고하기 전에 직접 시작한 임시 프로세스와 세션을 PID나 세션 이름으로 확인해 끝내고, 남은 것이 없는지 본다. 이름이나 포트가 같다는 이유로 다른 프로세스를 끄지 않는다. 정리하지 못한 것은 이유와 함께 보고한다.

## AI Commit Provenance

AI가 작성한 커밋은 직접 만든 merge까지 마지막 trailer 블록에 실제로 구현한 도구와 모델을 한 번씩 적는다. 추측하거나 이전 커밋에서 베끼지 않는다. 제목에 쓰거나 `Co-authored-by`로 대신하지 않는다. 검사는 두 줄이 모두 없는 커밋을 사람의 커밋으로 보고 통과시키므로 직접 확인해야 한다.

```text
AI-Agent: <agent>
AI-Model: <provider>/<model>
```

메시지는 UTF-8 파일로 써서 `git commit --file <file>`로 커밋하고(`-m`을 나누면 trailer 사이가 벌어진다), 커밋할 때마다 바로 `git log -1 --format='%H%n%(trailers:only)'`로 확인한다. 모델 식별자와 승인 전 검토 절차는 [CONTRIBUTING](CONTRIBUTING.md#ai-commit-provenance)에 있다.

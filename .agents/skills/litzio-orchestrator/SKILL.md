---
name: litzio-orchestrator
description: Orchestrate several Litzio GitHub issues end to end by planning waves, launching Paseo worker agents in isolated worktrees, reviewing risky PRs, and merging through the merge queue. Use only when the user explicitly invokes litzio-orchestrator inside the litzio/litzio repository.
---

# Litzio Orchestrator

여러 저장소 공통 지휘 원칙·모델 정책·보고 형식·완료 전달·인계 절차는 상위 오케스트레이터 공통 지침을 따른다. 이 문서는 `litzio/litzio` 저장소 고유의 규칙과 절차만 둔다.

## 0. 적용 범위 확인

통합 담당자는 직접 제품 코드를 고치지 않고 판단, 배정, 확인, 병합, 정리를 맡는다. 스크립트 경로는 이 SKILL.md가 있는 폴더 기준이다.

- `git remote get-url origin`이 `github.com/litzio/litzio`이 아니면 즉시 멈추고 이 스킬은 이 저장소 전용이라고 알린다.
- 사용자가 이 스킬을 명시적으로 호출한 경우에만 쓴다. 단일 이슈를 직접 구현하는 일에는 쓰지 않는다.
- 저장소 규칙의 우선순위는 사용자 지시 → [AGENTS.md](../../../AGENTS.md) → [CONTRIBUTING.md](../../../CONTRIBUTING.md) → 이 스킬이다. 충돌하면 사용자에게 어떤 규칙에서 벗어나는지 밝힌다.

## 1. 시작 전에 사용자에게 확정받을 것

추천안을 함께 제시하고 한 번에 확정받는다. "추천안대로"라는 답도 승인으로 본다.

- **범위:** 대상 이슈 목록. 열린 이슈는 `gh issue list --state open --json number,title,labels`로 확인한다. 결정 이슈(`type:decision`), 규모가 큰 기능, 원인이 확정되지 않은 버그, `status:deferred`는 이번 범위에서 빼거나 결정만 받는 후보로 분류한다.
- 이슈를 만들 때는 [이슈 작성 규칙](../../../docs/contributing/issues.md)의 유형별 필수 항목(예: 개선 제안은 `## 문제`, `## 기대하는 사용 경험`)을 먼저 맞춘다.
- **결정 이슈의 결정:** 각 결정 이슈마다 추천안을 쓰고 승인받는다. 승인 전에는 구현을 맡기지 않는다.
- **리뷰 범위:** 기본은 CONTRIBUTING 2단계의 위험 기준이다. 위험 PR에만 독립 리뷰를 붙이고, 나머지는 오케스트레이터 확인 기록으로 승인한다. 사용자가 모든 PR 리뷰를 원하면 그대로 따른다.
- **병합 권한:** 조건을 만족한 PR을 오케스트레이터가 queue에 넣어도 되는지, 시각 변경은 승인을 기다릴지 확인한다.

## 2. 계획

1. 이슈 본문과 관련 Accepted ADR·Implemented 계약([docs index](../../../docs/README.md))을 읽는다. 주장하는 사실은 코드로 확인한다.
2. 이슈마다 고칠 파일을 예상하고, 같은 파일을 고치는 이슈는 순서를 정하거나 한 PR로 묶는다. 병렬로 진행하면 서로의 변경을 덮어쓰지 않도록 두 지시문에 각각 상대의 범위와 건드리지 말 파일·부분을 적는다. 해결이 다른 이슈에 포함되면(예: 구조 변경이 버그를 함께 고침) 한 작업으로 묶는다. 공용 부품이나 공용 규칙을 바꾸는 작업은 그 변경을 받는 서로 다른 대표 화면(짧은 값·긴 값·버튼이 있는 줄·좁은 부모처럼 차이를 드러내는 사례)에서 먼저 확인하고, 확인되기 전에는 화면별 작업을 병렬로 퍼뜨리지 않는다. 여러 PR이 같은 문서의 같은 절(예: `DESIGN.md`의 한 목록)을 고치게 되면 그 문장 변경은 마지막 PR 하나에 모은다.
3. 결정 없이 시작할 수 있고 서로 겹치지 않는 이슈를 1차로, 나머지를 선행 PR 병합 순서대로 배치한다. 동시에 실행하는 작업자와 리뷰어는 8명 이하로 둔다. 실제 제약은 같은 파일 충돌(위 2번)과 PC 자원(동시 브라우저·dev server 실행)이다. 계정 잠금 임계값이 켜진 PC에서는 3절의 카운터 규칙을 따르고 5명 이하로 둔다.
4. 계획을 표로 보고한다(이슈, 설정, 주로 고칠 파일, 선행 조건). 제외한 이슈와 이유도 쓴다.
5. 시각 방향을 사용자가 골라야 하는 제안은 바로 구현하지 않는다. 병합하지 않는 `spike/<번호>-…` 브랜치에서 개발 전용 스위치나 갤러리로 시안 2–3개를 만들고, 캡처를 이슈 댓글(blob `?raw=true` 이미지)로 올려 고르게 한다. 테스트는 추가하지 않는다.
6. 계획을 세우기 전에 [스파이크 색인](../../../docs/spikes/README.md)에서 관련 스파이크와 그 결론을 확인한다. 스파이크 코드는 병합하지 않는다. `spike/*` 브랜치로 PR을 만들거나 queue에 넣지 않고, 채택된 스파이크는 이슈를 등록해 master 기준으로 다시 구현하게 한다. 스파이크 기록 PR(`docs/spikes/`와 색인만 바꾸는 문서 PR)은 비공개 정보(회사·제품·업무 자료, 로컬 경로)가 없는지와 색인 일치를 확인한 뒤 병합한다.

## 3. 작업자 실행

- 이슈마다 새 Paseo worktree를 `baseBranch: "origin/master"`에서 branch-off로 만든다(로컬 master는 낡았을 수 있다). 병합 직후의 worktree를 재사용하지 않는다(workspace가 자동 archive되어 작업자가 사라질 수 있다). 선행 PR의 head에서 갈라 미리 시작시키는 것은 선행 PR이 승인돼 merge queue에 있을 때만 한다(수정 중인 PR 위에는 얹지 않는다). 그때는 지시문 첫 문단에 선행 PR 번호와 함께 "대기열 검사 중에는 state가 OPEN으로 보인다. 구현을 마친 뒤 병합을 몇 분 간격으로 확인하고, 병합되면 origin/master를 merge해 master를 base로 PR을 만든다. 30분이 지나도 병합되지 않으면 보고한다"를 넣는다.
- 지시문에 그 이슈의 **로컬 검사 명령**을 적는다. Core 의미만 바뀌면 `pnpm --filter @litzio/core test`와 `pnpm typecheck`를 기본으로 하고, `pnpm test:unit:foundation` 전체(약 3분 20초, 그중 CLI 검사가 약 82%)는 CLI·HTTP·저장·Desktop 경계에 닿을 때만 붙인다. 브라우저 시나리오는 고친 결함을 잡는 것만 이름으로 적는다. 경계가 불분명하면 범위를 넓힌다. 필수 CI는 그대로다(2026-11-18 실측: Core 검사 18.8초, typecheck 7.5초).
- 지시문에 적는 사실 전제(이미 되는 동작, 시험 Host를 띄우는 방법, 검사 실행기가 허용하는 경로)는 코드나 계약 문서로 확인한 뒤 쓴다. 확인하지 않은 전제는 "확인 필요"로 표시한다. 틀린 전제는 작업자를 멈추게 하거나 우회를 부른다.
- 작업자는 쓰기와 네트워크가 가능한 모드로 만든다. 지시문은 파일 쓰기 도구로 쓴다(긴 글은 셸 heredoc으로 만들지 않는다). 공통 규칙은 매번 [worker-prompt.md](references/worker-prompt.md)에서 읽어 그대로 붙이거나 머리말의 방법으로 가리킨다. 줄이거나 고친 세션 사본을 돌려쓰지 않는다. 이슈별 범위와 승인된 결정만 바꾸고 공통 규칙을 바꿀 때는 worker-prompt.md를 고치는 PR을 낸다.
- 비서가 쓸 Host 공용 작업이나 CLI 명령을 만들 때는 비서가 사용법을 알 수 있도록 지시문에 "비서 지시문(`apps/editor/server/assistant/`의 Markdown 파일)에 새 도구 안내를 더한다"를 넣는다.
- **작업자 한 명은 PR 하나만 맡는다.** PR이 병합되면 그 작업자의 일은 끝난다. 다음 일은 주제가 이어지더라도 새 worktree와 새 작업자에게 맡기고, 필요한 맥락은 지시문 파일에 적는다. 같은 작업자에게 이어서 맡기는 것은 불가피하거나 작업의 연속성이 결정적일 때만 한다: 같은 PR의 리뷰 지적 반영, 충돌 해결, queue 실패 수정, 그리고 한 이슈를 여러 PR로 나눈 경우의 바로 다음 조각(앞 조각에서 쌓은 이해가 없으면 다시 조사해야 하는 경우). 이어서 맡길 때는 먼저 그 작업자의 컨텍스트 사용량을 확인하고(`get_agent_status`의 `contextWindowUsedTokens`), 절반을 넘었으면 새 작업자로 바꾼다. 컨텍스트가 차면 앞의 지시를 잊고, 한 작업자에게 줄을 세우면 병렬로 할 수 있는 일이 순서를 기다린다.
- 만든 뒤 1–2분 지나서 상태가 `running`인지, worktree가 실제로 있는지 직접 확인한다. 알림이 없다는 이유로 "진행 중"이라고 보고하지 않는다.
- 실행 중인 작업자에게 범위를 더하는 것은 같은 파일을 고치고 같은 이슈의 완료 기준에 속할 때만 한다. 성격이 다른 동작 변경(focus·저장·취소·상태 전이)은 새 이슈와 새 작업자로 나눈다. 범위를 더했으면 대체되는 지시와 추가 검증을 함께 알리고, 5절의 리뷰 기준을 그 PR에 다시 적용하며, 더한 내용을 PR 본문에 적게 한다.

### 브라우저 규칙 (Windows)

브라우저는 `pnpm browser:test`로 실행하고 checkout마다 하나인 persistent profile만 쓴다. Edge 채널과 새 profile probe는 로컬에서 실행하지 않는다. 패키지된 Desktop 검사는 [Verification matrix](../../../CONTRIBUTING.md#verification-matrix)를 따른다. 상세 근거는 [Windows browser automation](../../../docs/contributing/windows-browser-automation.md)에 있다.

계정 잠금 카운터 대기는 그 PC에 계정 잠금 임계값이 켜져 있을 때만 적용한다. `net accounts`의 잠금 임계값이 `Never`(0)이면 이 대기와 카운터 보고를 생략한다. 켜져 있으면 새 profile의 첫 실행마다 Windows 로그온 실패가 1회 기록된다. 그때는 다음을 따른다.

- 카운터는 PowerShell `([ADSI]"WinNT://$env:COMPUTERNAME/$env:USERNAME,user").psbase.InvokeGet('BadPasswordAttempts')`로 읽는다.
- 새 worktree를 만들기 전에 카운터가 3 이상이면 0으로 돌아올 때까지 기다린다.
- 작업자는 실행 전 카운터가 5 이상이면 3 미만이 될 때까지 기다린다(최대 20분). 6 이상이면 중단하고 보고한다.

리뷰어는 구현자의 worktree를 같이 쓴다. 이때 구현자에게는 브라우저와 서버 실행을 멈추라고 먼저 알린다(같은 profile을 동시에 쓰면 Chrome 기동이 실패하고 fixture가 덮어써진다). 리뷰어가 도는 동안에는 구현자에게 수정·push를 맡기지 않는다. 리뷰 기준 파일이 바뀐다. 리뷰 중에 생긴 추가 요청은 리뷰가 끝난 뒤 리뷰 지적과 함께 넘긴다.

다른 checkout(격리 시험 Host 등)의 브라우저 실행기가 `apps/editor/test/`에서만 시나리오를 읽으면, 작업자가 그 소스 트리에 임시 시나리오 파일을 두게 된다. 지시문에 "그 파일 하나만 두고, 끝나면 그 파일만 지워 `git status`를 깨끗이 한다"를 적고, 보고에서 `git status` 결과를 확인한다.

## 4. PR이 올라왔을 때

1. `gh pr view <N> --json files`와 `gh pr diff <N>`로 diff를 직접 읽는다. 확인할 것: 범위 밖 변경, 테스트 단언 약화(삭제·완화·위치 고정·timeout 증가·재시도), 계약 문서 갱신, 승인된 결정과의 일치, 삭제·이름 변경 PR의 지운 이름 직접 검색과 PR 본문 결과 대조(diff 밖 문서·색인·자산의 잔재와 남긴 이유).
   - test-design 원칙 위반: 불필요한 보호 중복, 근거 없는 전수 조합, 실행 범위 확대, CI 성공 캡처, 새 검사의 입력 간격이 사람 속도인지를 확인한다.
   - `DESIGN.md`·`AGENTS.md`의 규칙 문장이 바뀌는 PR은 그 규칙을 구현한 화면의 캡처를 오케스트레이터가 먼저 본 뒤에 전후 문장과 캡처를 함께 소유자에게 보인다. 써 보면 바뀔 값(길이, 크기, 폭)은 문장에 숫자로 쓰지 않고 토큰을 가리키게 한다. 소유자 승인은 설계 가정이 실제 화면에서 맞는다는 검증이 아니다.
2. CI 실패는 다음 순서로 처리한다.
   1. 같은 시나리오·증상의 기존 이슈와 소유자 결정을 찾는다(`gh issue list --state all --search "<시나리오 이름>"`). 알려진 제한이면 그 결정대로 조치한다.
   2. artifact로 실패 시점의 조작 간격과 순서를 확인하고, 기존 계약과 대조해 제품 결함·검사 전제 오류·원인 미확정으로 가른다. 재실행은 그 뒤에만 한다. 반복 실행에서 재현되지 않았다는 것은 원인 확정이 아니다.
   3. 사람이 실제로 낼 수 있는 속도와 순서에서 생기면 제품 결함이다. 제품을 고친다.
   4. 기계 속도에서만 생기면 검사를 고친다. 실제 상태를 기다리게 하거나 입력 간격을 사람 속도로 둔다. 이것은 단언 약화가 아니다. 단언 삭제·완화, 재시도, timeout 증가는 하지 않는다. 그 결과 검사가 보장하는 범위가 계약 문서의 문장보다 좁아지면 문서를 실제 보장에 맞춘다.
   5. 이 PR과 무관하고 처음 나온 실패면 실패한 job만 재실행하고 증상을 기록 댓글에 남긴다. 다시 나오면 이슈로 등록하고, 같은 실패가 다른 PR의 CI를 막기 시작하면 예정 작업보다 먼저 배정한다.
3. 리뷰가 필요하면 5절대로 리뷰어를 붙인다. 필요 없으면 6절로 간다.

## 5. 독립 리뷰

- 붙이는 기준은 CONTRIBUTING 2단계의 위험 PR이다. editor schema·직렬화·저장 경로, 미저장 draft·복구, 셸 구조 변경, 성능·상태 경합, 문서 데이터가 바뀌는 연산, 보안·릴리스·CI workflow, 파일 접근 범위가 여기에 해당한다. CI 경로 정책(`ci-execution-policy.mjs`)의 전체 실행 경로 목록은 손으로 고르는 목록이라 누락이 반복됐으므로 항상 리뷰한다. 작은 UI·CSS·문구·테스트만·문서만의 수정은 오케스트레이터 확인으로 대신한다.
- 시각 변경은 캡처가 나오는 즉시 CI를 기다리지 않고 직접 본다. `git fetch origin pull/<N>/head:pr-<N>` 뒤 `git show pr-<N>:<캡처 경로> > <scratch>/x.png`로 꺼내 이미지로 확인한다. 캡처를 볼 때 계정 이름·PC 이름·로컬 경로가 보이는지도 함께 본다. 보이면 추가 push를 멈추게 하고, 지금 파일·PR 이력·조회 가능한 옛 커밋의 범위를 구분해 소유자에게 사실대로 보고한다. 가린 캡처로 바꾸게 한 뒤, 병합 전에 PR 브랜치를 master 위의 커밋으로 다시 만들게 해 노출된 파일이 master 이력에 들어가지 않게 한다(이력 정리가 서버의 옛 커밋 삭제를 뜻하지는 않는다. 외부 삭제 요청은 소유자가 정한다).
- 리뷰어는 구현에 참여하지 않은 새 agent이고, 프롬프트는 [reviewer-prompt.md](references/reviewer-prompt.md)를 쓴다. 과설계를 막기 위해 프롬프트의 "과설계 금지" 항목을 그대로 둔다. 이 PR에서 특히 위험한 지점을 중점 확인 항목으로 구체적으로 적는다.
- 리뷰 중 구현자가 head를 바꾸면 리뷰어에게 최종 head 기준으로 판정하라고 알린다.
- `REQUEST_CHANGES`면 차단 지적마다 오케스트레이터가 먼저 "사람이 실제로 낼 수 있는 순서에서 생기는가"를 따진다. 아니면(예: 전송하는 순간에 다른 창에서 설정을 바꾸는 경우) 비차단 메모로 내리고 그 판단을 기록 댓글에 쓴다. 남은 지적만 구현자에게 전달하고, 수정 후 같은 리뷰어 또는 새 리뷰어에게 재검토를 맡긴다. 걸러 내지 않은 지적을 소유자에게 결함으로 보고하지 않는다.
- 같은 종류의 우회 지적(예: 막은 경로 옆의 다른 경로)이 라운드마다 이어지면, 오케스트레이터가 보장 범위를 정해 계약 문장으로 고정한다. 예: "리치오가 정하는 쓰기 위치는 Host가 확인하고, 대상 폴더의 도구 설정이 바꾸는 위치는 작성자 책임이며 다음 불러오기 확인이 안전망이다." 재리뷰 지시에는 그 범위 밖 경로를 비차단 메모로 두라고 적는다. 범위를 정한 근거(남는 안전망, 사람이 실제로 낼 수 있는 순서인지)를 기록 댓글에 쓴다.

## 6. 병합

[pr-gate.mjs](scripts/pr-gate.mjs)로 확인하고 queue에 넣는다. queue 투입은 항상 `pr-gate.mjs --enqueue`로만 한다. `enqueuePullRequest` GraphQL을 직접 호출하지 않는다. `gh pr merge`는 이 저장소에서 거부된다(auto-merge 비활성).

```bash
node <skill>/scripts/pr-gate.mjs --pr <N>                                  # 검사만
node <skill>/scripts/pr-gate.mjs --pr <N> --enqueue --note-file <note.md>  # 기록 댓글 후 enqueue
```

- **대기열에서만 도는 검사를 먼저 대조한다.** PR CI는 Windows Desktop package·update·uninstall과 HTTP 일부를 건너뛰고, `pr-gate`는 건너뛴 job을 통과로 센다. `pr-gate`의 성공은 PR 검사의 성공이며 merge_group 전용 검사의 성공이 아니다. 화면의 문구·role·구조·test id나 CLI 출력을 바꾼 PR은 넣기 전에 오케스트레이터가 `apps/desktop/test/packaged/`와 `http-plugins`·`http-host` 시나리오에서 그 화면을 다루는 줄을 직접 읽고 PR head의 소스와 대조한다. 지운 이름을 검색하는 것만으로는 남아 있는 요소에 대한 기다림(role, 순서, 저장 대기)을 잡지 못한다. 작업자의 "검색해 보니 없음" 보고로 대신하지 않는다. 대조한 파일과 결과를 기록 댓글에 쓰고, 충돌 해결로 head가 바뀌면 다시 한다.
- `pr-gate`는 master 대기열에 있는 다른 PR과의 충돌을 확인하며, 충돌하거나 대기열을 확인할 수 없으면 enqueue하지 않는다. 충돌하면 앞 PR의 병합을 기다린 뒤 master를 병합해 풀게 한다. 같은 파일을 병렬로 고쳤다면 먼저 끝난 PR을 병합한 뒤 나머지 작업자에게 master 반영을 지시한다. 뒤 PR을 대기열에 넣기 전에 두 PR의 head SHA로 `git merge-tree --write-tree <먼저 PR> <나중 PR>`을 실행해 충돌을 미리 확인한다.
- 스크립트는 저장소, PR head와 원격 브랜치 일치, Draft 여부, 충돌, PR의 필수 CI 성공, 미해결 review thread 0, 저장소 validator의 AI trailer, 기록 양식과 현재 head SHA 일치 여부를 확인한다. 하나라도 실패하면 enqueue하지 않는다. Draft PR은 `gh pr ready <N>`로 바꾼 뒤 다시 확인한다.
- 기록 파일은 [CONTRIBUTING의 Enqueue](../../../CONTRIBUTING.md#enqueue)에 있는 독립 검토 또는 통합 담당자 확인 블록으로 시작한다. 블록 다음 줄에 `작업자: <모델> <추론 강도> / 리뷰어: <모델> <추론 강도 또는 없음>`을 쓰고(작업자는 모두 기재), 이어서 오케스트레이터가 확인한 사항을 쓴다.
- 승인 뒤 head가 바뀐 경우에는 CONTRIBUTING 5단계를 따른다.
  - 위험 PR에서 제품 코드나 테스트 단언이 바뀌었으면 새 APPROVE를 받는다.
  - 충돌 해결, 문서만의 변경, 단언을 바꾸지 않는 테스트 대기 보완은 리뷰어를 다시 부르지 않는다. `git show --remerge-diff <merge>`와 추가 diff를 직접 확인하고, 새 head SHA로 확인 기록을 남긴다.
- master가 움직였다는 이유만으로 PR에 master를 반영하지 않는다.
- merge queue가 없는 다른 저장소(예: 플러그인 저장소)에서 `gh pr merge`로 병합할 때는 `gh pr view <N> --json state`가 `MERGED`인 것을 확인한 뒤에만 원격 브랜치를 지운다. 병합과 삭제를 `;`로 잇지 않는다. 충돌로 병합이 실패한 채 브랜치를 지우면 PR이 닫힌다.

### queue 감시와 실패 처리

enqueue한 뒤에는 반드시 감시를 걸고 턴을 끝낸다.

- **Paseo MCP의 `subscribe_change_request`가 있으면(기본):** enqueue한 PR마다 URL로 구독한다. Paseo 데몬이 대기열 이탈·종료·CI 변화를 알려 주므로 사용자 메시지에 끊기지 않고 작업자 턴도 쓰지 않는다. 병합이나 종료를 확인한 뒤 남은 구독은 `unsubscribe_change_request`로 정리한다.
- **없으면 [queue-watch.mjs](scripts/queue-watch.mjs)의 `--wait`로 대신한다.** 상태가 바뀌면 출력하고 끝나므로, 여러 PR 중 하나의 사건으로 끝났으면 남은 PR의 감시를 다시 건다.
  - 백그라운드 셸이 사용자 메시지에도 유지되고 완료 알림이 오는 하네스(예: Claude Code): 오케스트레이터가 직접 백그라운드로 실행한다.
  - 그렇지 않은 하네스(예: Codex, 사용자 메시지에 백그라운드 셸이 취소되는 Antigravity CLI): 그 PR의 작업자에게 `queue-watch.mjs --wait <N>` 실행과 결과 보고를 맡긴다. 작업자가 이미 archive됐으면 감시만 하는 agent를 띄워 맡긴다.

```bash
node <skill>/scripts/queue-watch.mjs 560 561 562           # 현재 상태
node <skill>/scripts/queue-watch.mjs --wait 560 561 562    # 병합·이탈 시 출력 후 종료
```

알림이나 감시 종료만으로는 병합 여부를 알 수 없다. `gh pr view <N> --json state`로 직접 확인해 `MERGED`일 때만 7절의 보관과 폴더 정리를 시작하고, 병합 없이 빠졌으면 GraphQL `RemovedFromMergeQueueEvent.reason`으로 이탈 이유를 확인한다.

- **충돌(`CONFLICTING`):** 원래 작업자에게 `origin/master` merge와 충돌 해결을 맡긴다. 앞서 병합된 PR이 무엇을 바꿨는지 함께 알려 준다.
- **PR과 무관한 같은 실패가 여러 PR의 queue를 막으면:** 다른 예정 작업보다 먼저 고친다. 막힌 PR은 원인 기록 댓글과 함께 다시 enqueue한다.
- **merge_group CI 실패:** `gh run list --event merge_group`에서 실패 run을 찾고 `gh run view <id> --log-failed`로 시나리오를 확인한다. 이 PR의 테스트면 원래 작업자에게 4절 기준으로 판정·수정을 맡긴다. 앞서 병합된 다른 PR이 만든 master 결함이면 새 worktree에서 별도 수정 PR을 만들고, 원래 PR은 head가 그대로이므로 그 사실을 댓글에 남기고 다시 enqueue한다. 이 PR과 무관한 검사 실패는 artifact로 원인을 확인한 뒤 처음이면 대기열에 다시 넣기만 한다. 같은 실패가 재발하면 4절 기준으로 제품 결함인지 판정해 이슈로 등록한다(기존 이슈가 있으면 댓글).

## 7. 정리와 보고

- 대기열에서 빠진 PR을 고칠 수 있도록 6절에서 병합을 확인할 때까지 작업자와 리뷰어를 보관(archive)하지 않는다. 결과만 남기고 끝난 조사·스파이크 작업자는 결과를 확인한 뒤 archive한다.
- worktree를 archive하기 전에 그 폴더 안에 worktree 밖(특히 주 checkout)을 가리키는 junction·심볼릭 링크가 있는지 확인한다(PowerShell `Get-ChildItem <worktree> -Recurse -Force -Attributes ReparsePoint`에서 Target이 worktree 밖인 것). 있으면 링크 항목만 먼저 지운다(재귀 삭제 금지). archive가 링크를 따라가 주 checkout의 파일을 지울 수 있다.
- 작업자를 보관한 뒤 Paseo가 worktree 폴더를 지울 때까지 기다린다(몇 분 걸릴 수 있어 길어지면 백그라운드에서 기다린다). 삭제가 겹치면 경로를 찾지 못하거나 주 checkout 상태가 달라져 실패할 수 있으므로 그 뒤에 [remove-worktree.ps1](scripts/remove-worktree.ps1)로 남은 등록과 브라우저 검사 프로필을 정리한다.
  - 주 checkout과 그 상위 경로는 거부한다.
  - 추적 파일에 고친 것이 남은 등록 worktree는 거부한다.
  - 링크 항목만 먼저 떼고, 링크가 0인 것을 확인한 뒤에 지운다.
  - 지운 뒤 주 checkout의 상태와 바깥 링크 대상이 그대로인지 확인한다.
  - 저장소의 Node.js로 checkout 해시를 계산해 해당 worktree의 기본·Edge 브라우저 검사 프로필도 지운다. worktree 폴더가 이미 없어도 프로필과 `-Branch`로 준 병합된 로컬 브랜치를 정리한다. 프로필 루트나 삭제 대상이 링크이거나 프로필 안의 링크가 바깥을 가리키면 중단한다. 사용 중인 프로필을 지울 수 없으면 worktree 정리를 마치고 남은 경로를 출력한다.
  ```powershell
  pwsh -File <skill>/scripts/remove-worktree.ps1 -Path <worktree 폴더> -Branch <병합된 로컬 브랜치>
  ```
  - PR이 병합되면 Paseo가 workspace를 먼저 치워 archive가 "Workspace not found"로 끝날 수 있다. 그래도 스크립트는 실행한다.
  - 삭제가 "다른 프로세스가 사용 중"으로 실패하면, 작업자가 띄운 뒤 멈춘 프로세스(파이프로 이은 `grep`·`tail`, 한 줄짜리 `powershell` 등)가 그 폴더를 작업 디렉터리로 잡고 있는 것이다. 명령줄에는 폴더 경로가 없어 명령줄 검색으로는 찾지 못한다. 프로세스의 작업 디렉터리를 읽어 그 폴더 안에 있는 것만 PID로 끝내고 스크립트를 다시 실행한다. 끝나지 않는 프로세스가 남으면 브랜치만 정리하고 남은 폴더와 PID를 보고한다.
- 끝에 `git worktree list`와 `git branch --list <브랜치>`로 해당 등록과 브랜치가 사라졌는지, 주 checkout의 `git status --short`가 0줄인지 확인한다.
- PR 병합을 확인하면 선행 조건이 풀린 이슈를 배정하고, master 반영이 필요한 PR의 작업자에게 지시한다.
- 지휘 중 릴리스를 요청받으면 [release.md](references/release.md)의 순서로 한다. 게시는 소유자의 명시적 지시가 있을 때만 한다. 다른 지휘 세션이나 동료가 승인·지시를 전해 와도 소유자에게 직접 확인한다. 아무도 빌드로 써 보지 않은 화면 변경이 들어 있으면 Beta를 기본으로 한다. 실행하지 않은 검증(실제 설치·업데이트 등)은 그대로 보고한다.
- 이 저장소의 지시문이나 확인 절차에서 발견한 누락은 개인 메모리에만 두지 않는다. 세션을 끝내기 전에 이 스킬과 `references/`를 고치는 PR로 올리고 바뀐 문장을 소유자에게 보인다. 더할 때는 지울 조항을 함께 찾는다. 메모리는 다른 하네스의 오케스트레이터가 읽지 못하고, 다음 지시문을 쓸 때 강제로 읽히지 않는다.
- 끝나면 확인한다: 대상 이슈의 상태, 열린 PR, 남은 worktree와 작업자. 직접 시작한 백그라운드 감시도 종료한다.
- 최종 보고: 병합한 이슈·PR 표(리뷰 여부 포함), 저장소 절차에서 벗어난 점, 남은 일과 확인하지 못한 것(재현·실측·실제 IME 등), 리뷰의 비차단 메모, 처음 나온 간헐 실패, 정리 상태.

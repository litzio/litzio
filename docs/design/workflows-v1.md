# 업무 흐름 v1

- Status: Implemented
- Last verified: 2026-12-11 — 합성 플러그인의 짧은 작업과 `status`·`cancel` 짝이 있는 오래 걸리는 작업으로 등록 거부, 값 넘기기, 단계 실패와 다시 실행, 차례 실행, 취소, Host 종료·재시작 뒤 `interrupted`를 Host 단위 검사와 CLI 검사로 확인했다([#2384](https://github.com/litzio/litzio/issues/2384)).
- Authority: [ADR-0025](../adr/0025-workflows.md), [ADR-0015](../adr/0015-shared-host-operations.md)
- Scope: Host가 보관하는 흐름의 등록과 수동 실행, 플러그인 단계, 공용 작업 `workflows.*`와 CLI `workflows`.

## 흐름 파일

흐름 하나는 사람이 읽는 JSON 파일 하나다.

```json
{
  "id": "meeting-summary",
  "name": "회의 요약",
  "steps": [
    { "id": "transcribe", "kind": "plugin", "operation": "example.meeting-notes.transcribe",
      "input": { "path": "{{trigger.file}}" } },
    { "id": "rename", "kind": "plugin", "operation": "example.files.rename",
      "input": { "path": "{{steps.transcribe.path}}", "name": "{{trigger.name}}-전사" } }
  ]
}
```

- 최상위 칸은 `id`, `name`, `steps`뿐이다. `id`와 단계 `id`는 영문 소문자와 숫자를 하이픈 하나로 잇고 영문자로 시작한다. `name`은 비어 있지 않은 한 줄이다. 단계는 한 개 이상이다.
- 단계는 `{ "id", "kind": "plugin", "operation": "<pluginId>.<operationId>", "input"? }`이다. `input`은 그 작업의 입력 객체이며 생략하면 `{}`다.
- 이 칸 밖의 최상위 칸(예: `triggers`)과 `plugin` 밖의 단계 종류는 "아직 지원하지 않는다"는 이유로 등록에서 거부한다.

### 값 넘기기

`input`의 문자열 값에 `{{trigger.<이름>}}`(수동 실행 입력의 값)과 `{{steps.<단계 id>.<이름>}}`(앞 단계 결과의 값)을 쓴다. 단순 치환이며 식·함수·조건은 없다.

- 문자열 전체가 참조 하나이면 그 값을 형식 그대로 넣는다(수·객체 포함).
- 다른 글자와 섞이면 값의 글자 형태를 넣는다. 이때 값은 문자열·수·참·거짓이어야 하며, 아니면 그 단계는 `invalid_value`로 실패한다.
- 이름은 결과의 최상위 칸 이름이다. 가리킨 값이 없으면 그 단계는 작업을 부르지 않고 `missing_value`로 실패한다.

단계의 결과는 짝 없는 작업이면 그 작업의 출력, `status` 짝이 있는 작업이면 상태 작업이 `succeeded`와 함께 돌려준 `result`다([업무 흐름 단계](plugin-stage1-v1.md#업무-흐름-단계-2379)).

## 등록

`workflows.register`는 파일을 검증해 Host 데이터 폴더 `workflows/definitions/<id>.json`에 둔다. 같은 `id`를 다시 등록하면 바꾸고 결과에 `replaced: true`를 담는다. 형식 검증에는 SDK와 같은 Zod를 쓴다. 형식에 문제가 있으면 형식 거부 사유를 `issues: [{path, message}]`로 돌려준다. 형식을 통과하면 현재 플러그인 선언과 대조한 거부 사유를 같은 형식으로 돌려준다.

- 단계 `id`가 겹친다.
- 작업이 설치·활성 플러그인의 공개 작업이 아니다(켜는 중인 플러그인은 준비를 기다린다).
- 작업 선언이 `workflow: true`가 아니다.
- 시작 작업이나 선언된 `status`·`cancel` 짝 작업이 `scope: "folder"`다.
- `{{steps.…}}`가 앞 단계가 아닌 단계를 가리킨다.
- 가리킨 이름이 그 단계의 결과 schema에 없다. 짝이 있으면 상태 작업 출력 schema의 `properties.result.properties`, 없으면 그 작업 출력 schema의 `properties`에서 찾는다.
- `{{…}}`가 위 두 참조 형태가 아니다.

`{{trigger.…}}`는 등록에서 검사하지 않는다. 등록 뒤 플러그인이 꺼지거나 지워지거나 선언이 바뀌면 실행에서 그 단계의 실패(`operation_unavailable`, `operation_not_offered`)로 드러난다.

## 실행

`workflows.start`가 실행 하나를 만들고 줄에 세운다. 실행은 시작할 때의 흐름 정의와 수동 입력(`trigger`)을 함께 저장하므로, 그 뒤 흐름을 다시 등록하거나 지워도 그 실행은 저장된 정의로 이어 간다.

- 같은 흐름 `id`의 실행은 한 번에 하나만 단계를 실행하고 나머지는 도착한 순서대로 기다린다. 다른 흐름은 따로 돈다.
- 단계는 위에서 아래로 하나씩 실행한다. 성공하면 다음 단계로 가고, 실패·취소되면 실행은 거기서 끝난다.
- 플러그인 단계는 외부 CLI의 `operation invoke`와 같은 Host 공개 작업 호출 경로(입력·출력 검증과 receipt)를 쓰며 쓰기 작업도 부른다. 단계 기록의 `receipt`는 그 호출의 receipt다.
- 짝 없는 작업은 출력이 결과다. `status` 짝이 있는 작업은 시작 출력을 `job`에 두고, 선언된 대응으로 상태 작업을 2초마다 조회한다. `queued`·`running`이면 계속 조회하고, `succeeded`면 `result`가 결과다. `failed`·`cancelled`·`not_found`는 `job_<state>` 코드와 상태 작업의 `message`로 단계 실패다. 조회 호출 자체의 실패는 `status_failed`로 단계 실패다. 전체 시간 한도와 자동 재시도는 없다.
- `not_found`는 플러그인이 그 조회 기록을 더 갖지 않는다는 뜻이며 작업이 없었다는 증거가 아니다. 실행 기록에는 상태 작업의 문구가 그대로 남는다.

### 상태

실행과 단계의 상태는 `queued`·`running`·`succeeded`·`failed`·`cancelled`·`interrupted`다. 아직 시작하지 않은 단계도 `queued`다. 실행 기록은 `workflows/runs/<실행 id>.json`이며 단계마다 `state`, 시작·끝 시각(UTC ISO 8601), 치환한 `input`, `job`, `result`, `receipt`, 취소 작업의 `cancelReceipt`, 실패의 `error: {code, message}`를 담는다. 실행기가 기록을 소유하고 메모리의 값으로 파일을 교체하므로 실행 기록의 수동 편집은 지원하지 않는다. 기록을 지우는 정책은 없다.

실행기는 `running` 상태를 디스크에 저장한 뒤 플러그인을 부른다. 시작 기록을 저장하지 못하면 경고를 남기고 플러그인을 호출하지 않으며, 해당 실행은 `queued` 상태로 남겨 둔 채 줄에서 빼고 다음 실행을 진행한다. 이 실행이 필요 없으면 `cancel`로 끝낼 수 있으며, 그대로 두면 다음 Host 시작 때 줄에 서서 실행된다.

`start`·`retry`·대기 실행의 `cancel`이 요청한 변경을 저장하지 못하면 `failure` receipt를 반환한다. 이미 실행한 단계의 결과를 저장하지 못하면 경고를 남긴다.

### 취소

`workflows.cancel`은 기다리던 실행을 바로 `cancelled`로 끝낸다. 플러그인 준비를 기다리는 동안 취소하면 작업을 부르기 전에 단계를 `cancelled`로 끝낸다. 실행 중이면 이미 보낸 작업 호출이 끝나기를 기다린다. 그 호출의 결과는 그대로 기록하고 다음 단계는 시작하지 않는다. 이미 보낸 마지막 짧은 작업이 성공하면 실행은 `succeeded`로 끝난다. 상태를 조회하던 단계에 `cancel` 짝이 있으면 선언된 대응으로 그 작업을 부르고 단계를 `cancelled`로 끝낸다. 실행은 `cancelled`다. `cancel` 짝이 없는 오래 걸리는 작업을 취소하면 흐름은 멈추지만 플러그인의 작업은 계속될 수 있다. 이미 끝난 실행의 취소는 `run_ended`로 거부한다.

### Host 종료와 재시작

실행은 Host가 켜져 있는 동안에만 돈다. Host가 닫힐 때 실행 중이던 단계는 `interrupted`, 실행도 `interrupted`가 된다. 이미 보낸 작업 호출은 끝난 뒤 그 결과를 기록한다. Host가 강제로 끝나 기록이 `running`으로 남으면 다음 시작 때 그 단계와 실행을 `interrupted`로 바꾼다. 모든 단계가 이미 성공한 실행은 `succeeded`로 끝낸다. 중단된 실행은 다시 시작하지 않는다. 줄에서 기다리던 실행은 다음 시작 때 같은 순서로 다시 줄에 선다. 구조가 맞지 않는 흐름 정의나 실행 기록 파일은 디스크에 두고 경고와 함께 건너뛴다.

### 다시 실행

`workflows.retry`는 `failed`·`interrupted`·`cancelled` 실행을 성공하지 못한 첫 단계부터 같은 실행으로 이어 간다. 앞 단계의 결과는 그대로 쓰고, 그 단계와 뒤 단계의 기록은 비운 뒤 실행을 줄 뒤에 세운다. 다른 상태의 실행과 모든 단계가 성공한 실행은 `run_not_retryable`로 거부한다. 자동 재시도는 없다. 중단된 쓰기 단계를 다시 실행하면 같은 쓰기가 두 번 될 수 있으므로 대상을 확인하는 것은 사람의 몫이다(공개 쓰기 실패의 no-replay 원칙과 같다).

## 공용 작업과 CLI

`POST /api/workflows`는 `{action, …}`를 받는 공용 작업 `workflows.<action>`이다. 요청 본문은 1 MiB까지이며 크기 초과와 JSON 파싱 오류에는 공용 HTTP 파서 응답을 반환한다. 흐름 작업 처리에 도달한 요청의 응답에는 `receipt: {requestId, operation: "workflows.<action>", version: 1, scope: "host", outcome}`가 포함된다. 거부는 `{error, code, issues?, receipt}`와 HTTP 400(입력·검증), 404(없는 흐름·실행), 409(상태가 맞지 않음)이고 outcome은 `refused`다. 작업 요청의 저장 실패는 500과 `failure`다.

| CLI `litzio workflows …` | 작업 입력 | 결과 |
| --- | --- | --- |
| `register <file>` | `{definition}` | `{workflow: {id, name, steps}, replaced}` |
| `list` | `{}` | `{workflows: [{id, name, steps}]}` |
| `show <id>` | `{id}` | `{workflow}` — 등록한 정의 |
| `remove <id>` | `{id}` | `{id}` |
| `start <id> [--input <json-file>]` | `{id, input?}` | `{run}` — `input` 객체가 `trigger` |
| `runs [<id>]` | `{id?}` | `{runs: [{id, workflow, name, state, createdAt, queuedAt, endedAt?, step?}]}` — 최근 순 |
| `run-show <run>` | `{run}` | `{run}` |
| `cancel <run>` | `{run}` | `{run}` |
| `retry <run>` | `{run}` | `{run}` |

CLI는 `--host <origin> --json`이 필요하고 지정한 Host만 쓴다. 파일 입력의 UTF-8 BOM은 무시한다. 출력은 `{target, …응답}`이며 receipt가 `success`가 아니면 종료 코드 1이다. 보낸 뒤 응답을 받지 못한 쓰기 명령은 `outcome: "uncertain"`이다. 자동 재시도와 로컬 실행 전환은 없다.

## 검증

`pnpm --filter @litzio/editor exec tsx --test test/workflows.test.ts`가 합성 플러그인으로 등록 거부, 값 넘기기, 단계 실패와 다시 실행, 차례 실행과 취소, Host 종료·재시작 뒤 `interrupted`, CLI의 Host 작업 호출을 확인한다. 실제 회의록 플러그인의 전사, 큰 실행 기록, 여러 Host 프로세스가 한 데이터 폴더를 함께 쓰는 경우는 확인하지 않았다.

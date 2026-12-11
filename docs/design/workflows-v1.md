# 업무 흐름 v1

- Status: Implemented
- Last verified: 2026-12-11 — 합성 플러그인으로 수동 실행·취소·중단, 승인 대기의 줄 처리·복원과 CLI 승인·거절, 브라우저에서 시작 값 입력·승인·알림 카드의 탭 열기를 확인했다. 가짜 비서 공급자로 권한 요청·질문의 대기와 응답·취소를 확인했고, 격리 Host에서 실제 Codex로 승인 뒤 지정 파일을 생성했다.
- Authority: [ADR-0025](../adr/0025-workflows.md), [ADR-0015](../adr/0015-shared-host-operations.md)
- Scope: Host가 보관하는 흐름의 등록, 켜기·끄기, 수동 실행과 폴더 도착·일정, 플러그인·사람 승인·비서 단계, 공용 작업 `workflows.*`와 CLI `workflows`, Editor의 업무 흐름 화면과 승인 대기 알림.

## 흐름 파일

흐름 하나는 사람이 읽는 JSON 파일 하나다.

```json
{
  "id": "meeting-summary",
  "name": "회의 요약",
  "triggers": [{ "kind": "folder", "folder": "C:/Meetings/Incoming", "extensions": [".wav", ".m4a"] }],
  "steps": [
    { "id": "transcribe", "kind": "plugin", "operation": "example.meeting-notes.transcribe",
      "input": { "path": "{{trigger.file}}" } },
    { "id": "review", "kind": "approval", "title": "전사 확인",
      "message": "{{steps.transcribe.path}}를 확인하고 승인하세요." },
    { "id": "summary", "kind": "assistant", "permission": "opened-folders",
      "folders": ["C:/Meetings"], "references": ["{{steps.transcribe.path}}"],
      "prompt": "전사 문서에서 결정과 후속 작업을 정리하세요.",
      "output": "C:/Meetings/Reports/{{trigger.name}}-요약.md" }
  ]
}
```

- 최상위 칸은 `id`, `name`, `steps`와 선택 배열 `triggers`다. `id`와 단계 `id`는 영문 소문자와 숫자를 하이픈 하나로 잇고 영문자로 시작한다. `name`은 비어 있지 않은 한 줄이다. 단계는 한 개 이상이다.
- 폴더 도착 조건은 `{ "kind": "folder", "folder", "extensions" }` 형식이다. 폴더는 Host 절대 경로이며, 확장자는 점으로 시작하는 값이 하나 이상 있어야 한다. 한 흐름에 폴더 조건을 여러 개 둘 수 있다.
- 간격 조건은 `{ "kind": "interval", "minutes": 5 }` 형식이며 5분부터 1440분까지 정수를 받는다.
- 매일 조건은 `{ "kind": "daily", "time": "09:00", "days": ["mon", "wed"] }` 형식이다. `time`은 24시간제 `HH:MM`이며 `days`를 생략하면 매일이다. 요일은 `mon`·`tue`·`wed`·`thu`·`fri`·`sat`·`sun` 중에서 중복 없이 하나 이상 적는다. 한 흐름에 폴더 조건과 일정 조건을 함께 둘 수 있다.
- 플러그인 단계의 형식은 `{ "id", "kind": "plugin", "operation": "<pluginId>.<operationId>", "input"? }`이다. `input`은 그 작업의 입력 객체이며 생략하면 `{}`다.
- 사람 승인 단계의 형식은 `{ "id", "kind": "approval", "title", "message"? }`이다. `title`은 비어 있지 않은 한 줄이고 `message`는 선택 문자열이다.
- 비서 단계는 `{ "id", "kind": "assistant", "prompt", "output", "permission", "folders"?, "references"?, "provider"?, "model"?, "effort"? }` 형식이다. `permission`은 `read-only`·`opened-folders`·`full-access` 중 하나다. `folders`에는 비서에 붙일 Host 절대 폴더 경로, `references`에는 비서에 붙일 파일 경로를 배열로 적는다. `provider`는 `codex`·`copilot`·`ollama` 중 하나다. `provider`·`model`·`effort`를 각각 생략하면 그 단계가 시작할 때의 Host 비서 설정값을 쓴다.
- 정의에 없는 최상위 칸, `folder`·`interval`·`daily` 외의 시작 조건 종류와 `plugin`·`approval`·`assistant` 외의 단계 종류는 등록에서 거부한다.

### 값 넘기기

플러그인 `input`의 문자열 값, 승인 단계의 `title`·`message`, 비서 단계의 `prompt`·`output`·`references`에 `{{trigger.<이름>}}`(시작 조건이 넘긴 값)과 `{{steps.<단계 id>.<이름>}}`(앞 단계 결과의 값)을 쓴다. 단순 치환이며 식·함수·조건은 없다.

- 문자열 전체가 참조 하나이면 그 값을 형식 그대로 넣는다(수·객체 포함).
- 다른 글자와 섞이면 값의 글자 형태를 넣는다. 이때 값은 문자열·수·참·거짓이어야 하며, 아니면 그 단계는 `invalid_value`로 실패한다.
- 이름은 결과의 최상위 칸 이름이다. 가리킨 값이 없으면 그 단계는 작업을 부르지 않고 `missing_value`로 실패한다.

플러그인 단계의 결과는 짝 없는 작업이면 그 작업의 출력, `status` 짝이 있는 작업이면 상태 작업이 `succeeded`와 함께 돌려준 `result`다([업무 흐름 단계](plugin-stage1-v1.md#업무-흐름-단계-2379)). 승인 단계는 결과 값을 내지 않는다. 승인 문구는 해당 단계가 시작될 때 치환한다. 치환된 값이 제목·메시지의 형식에 맞지 않으면 `invalid_value`로 실패한다.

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

## 켜기·끄기

새로 등록하거나 같은 `id`를 다시 등록한 흐름은 꺼진 상태다. 켜짐 여부와 처리한 파일 경로, 일정 기준 시각과 마지막으로 처리한 회차 시각은 Host 데이터 폴더의 `workflows/states/`에 유지한다. 흐름을 지우면 해당 상태와 기억도 지운다. 흐름의 켜짐 여부와 상관없이 수동으로 실행할 수 있다.

`workflows.enable`은 지정한 폴더가 모두 Host에서 읽을 수 있는 실제 폴더인지 확인한다. 지정 폴더가 없거나 열 수 없으면 `folder_unavailable`로 거부한다. 같은 흐름의 조건 둘 이상이 실제로 같은 폴더를 가리키면 `duplicate_trigger_folder`로 거부한다. 서로 다른 흐름은 같은 폴더를 감시할 수 있다. 검사에 성공하면 지금 폴더에 있는 대상 파일을 처리한 것으로 저장한 뒤 흐름을 켠다. `workflows.disable`은 이후의 자동 시작을 멈춘다. 이미 켜진 흐름의 켜기와 이미 꺼진 흐름의 끄기는 성공하며 상태와 기억을 그대로 둔다. 저장 실패는 `failure`를 반환하고 켜짐 여부는 그대로다. 조건이 없는 흐름도 켜고 끌 수 있다.

### 폴더 도착

- Host는 켜진 흐름의 지정 폴더를 약 5초마다 조회한다. 폴더 바로 아래 파일의 확장자를 대소문자 구분 없이 비교한다. 폴더를 읽지 못하면 해당 장애 동안 경고를 한 번 남기고 다음 주기에 다시 시도한다. 감시는 Host가 닫힐 때 멈춘다.
- 기억에 없는 파일의 크기가 연속 두 번 같으면 실행을 만든다. 크기가 0인 파일도 같은 규칙을 따르며, Windows에서 읽기 열기가 실패한 파일은 다음 조회로 미룬다. `trigger.file`은 파일의 절대 경로, `trigger.name`은 확장자를 뺀 이름이다. 새 파일마다 실행 하나를 수동 실행과 같은 줄에 세운다.
- 처리 여부는 흐름별로 파일 경로를 기억한다. 같은 경로의 파일을 고쳐 써도 다시 시작하지 않는다. 조회에서 파일이 사라졌음을 확인하면 경로를 지우므로, 그 뒤 같은 이름으로 들어온 파일은 새로 시작한다.
- 실행 기록을 저장한 뒤 파일 경로를 기억한다. 실행을 저장하지 못하면 다음 조회에서 다시 시도한다. 경로 기억의 저장에 실패하면 메모리에 유지하고 경고한다. 그 흐름은 조회 주기마다 저장을 다시 시도하며, 저장이 성공한 다음 조회부터 새 파일의 자동 실행을 만든다. 이미 실행을 만든 파일의 경로를 저장하지 못한 채 Host가 꺼지면, 다음 시작 때 그 파일로 실행을 한 번 더 만들 수 있다.
- Host를 다시 켜면 저장된 켜짐 상태와 파일 경로를 읽어 같은 주기 조회를 시작한다. 꺼져 있는 동안 들어온 파일은 연속 두 번의 크기 확인을 거쳐 시작한다. 형식이 맞지 않는 상태 파일은 보존하고 경고와 함께 건너뛴다.

### 일정

- 간격은 흐름을 켠 시각부터 센다. 매일 조건은 Host PC 현지 시각을 쓰며, 켠 시각보다 뒤에 오는 첫 회차부터 적용한다. 일광 절약 시간 전환으로 지정 시각이 사라지면 시계가 건너뛴 시간만큼 뒤에, 같은 시각이 두 번 오면 첫 번째에 처리한다.
- Host는 시작할 때와 실행 중 약 5초마다 지난 회차를 확인한다. 꺼져 있거나 절전 중이어서 여러 회차를 놓쳤거나 시계가 앞으로 바뀌면 흐름마다 한 번만 처리하며, 모든 일정 조건 중 가장 최근 회차 시각을 기준으로 삼는다. 그 시각까지 생성됐고 그때까지 끝나지 않은 실행이 같은 흐름에 있으면 시작 종류에 관계없이 회차를 건너뛴다. 회차 시각 뒤 다음 확인 전에 그 흐름의 끝난 실행을 다시 실행하면 그 회차는 건너뛸 수 있다. 건너뛴 회차도 기억하며 실행 기록은 만들지 않는다. 일정 실행의 `trigger`는 빈 객체다. 시계를 되돌리면 이미 처리한 회차 시각을 지날 때까지 다음 회차가 오지 않는다.
- 실행을 저장한 뒤 회차 시각을 저장한다. 실행 저장이 실패하면 다음 조회에서 회차를 다시 확인한다. 회차 기억 저장이 실패하면 경고를 남기고 메모리에 유지한다. 그 흐름은 조회 주기마다 기억 저장을 다시 시도하며, 성공한 다음 조회부터 새 일정 실행을 만든다. 이미 실행을 만든 회차의 기억을 저장하지 못한 채 Host가 꺼지면 재시작 뒤 한 번 더 실행될 수 있다. 감시는 Host 종료 때 멈춘다.
- 켜진 일정의 `list`·`show`에는 아직 처리하지 않은 가장 이른 회차 시각인 `nextRunAt`이 UTC ISO 8601 문자열로 들어간다. 꺼져 있거나 일정 조건이 없는 흐름에서는 생략한다.

## 실행

`workflows.start`, 폴더 도착, 일정으로 시작한 실행은 같은 줄에 선다. 실행은 흐름 정의와 시작 값(`trigger`), 시작 종류(`triggerKind`, `manual`·`folder`·`schedule`)를 함께 저장하므로, 그 뒤 흐름을 다시 등록하거나 지워도 그 실행은 저장된 정의로 이어 간다.

- 같은 흐름 `id`의 실행은 한 번에 하나만 단계를 실행하고 나머지는 도착한 순서대로 기다린다. 다른 흐름은 따로 돈다.
- 한 번에 작업 하나만 받는 플러그인을 여러 흐름이 함께 쓰면, 다른 작업이 진행 중일 때 시작을 요청한 흐름의 단계는 플러그인이 반환한 작업 오류로 실패하며 다시 실행해야 한다.
- 단계는 위에서 아래로 하나씩 실행한다. 성공하면 다음 단계로 가고, 실패·취소되면 실행은 거기서 끝난다.
- 플러그인 단계는 외부 CLI의 `operation invoke`와 같은 Host 공개 작업 호출 경로(입력·출력 검증과 receipt)를 쓰며 쓰기 작업도 부른다. 단계 기록의 `receipt`는 그 호출의 receipt다.
- 짝 없는 작업은 출력이 결과다. `status` 짝이 있는 작업은 시작 출력을 `job`에 두고, 선언된 대응으로 상태 작업을 2초마다 조회한다. `queued`·`running`이면 계속 조회하고, `succeeded`면 `result`가 결과다. `failed`·`cancelled`·`not_found`는 `job_<state>` 코드와 상태 작업의 `message`로 단계 실패다. 조회 호출 자체의 실패는 `status_failed`로 단계 실패다. 전체 시간 한도와 자동 재시도는 없다.
- `not_found`는 플러그인이 그 조회 기록을 더 갖지 않는다는 뜻이며 작업이 없었다는 증거가 아니다. 실행 기록에는 상태 작업의 문구가 그대로 남는다.

### 상태

실행과 단계의 상태는 `queued`·`running`·`waiting`·`succeeded`·`failed`·`cancelled`·`interrupted`다. 아직 시작하지 않은 단계도 `queued`다. 실행 기록은 `workflows/runs/<실행 id>.json`이다. 단계 기록은 `state`, 시작·끝 시각(UTC ISO 8601), 플러그인 작업의 치환한 `input`·`job`·`result`·`receipt`·`cancelReceipt`, 승인 단계의 치환한 `title`·`message`, `error: {code, message}`를 해당하는 경우 담는다. 실행기가 기록을 소유하고 메모리의 값으로 파일을 교체하므로 실행 기록의 수동 편집은 지원하지 않는다. 기록을 지우는 정책은 없다.

실행기는 실행의 `running` 상태를 디스크에 저장한 뒤 첫 단계를 시작한다. 시작 기록을 저장하지 못하면 경고를 남기고 해당 실행을 `queued` 상태로 남겨 둔 채 줄에서 빼고 다음 실행을 진행한다. 이 실행이 필요 없으면 `cancel`로 끝낼 수 있으며, 그대로 두면 다음 Host 시작 때 줄에 서서 실행된다.

`start`·`retry`·`approve`·`reject`·대기 실행의 `cancel`은 요청한 변경을 저장한 뒤 조회에 반영한다. 저장하지 못하면 `failure` receipt를 반환한다. 실행 중 생긴 단계 결과나 대기 상태를 저장하지 못하면 현재 상태를 메모리에 유지하고 경고를 남긴다. 다음 공용 요청이 시작될 때와 Host가 종료될 때 저장에 실패한 실행의 최신 기록을 한 번씩 다시 저장한다.

### 사람 승인

승인 단계에 이르면 단계와 실행을 `waiting`으로 바꾸고 치환된 문구와 함께 저장을 시도한 뒤 같은 흐름의 줄에서 자리를 비운다. 저장에 실패해도 메모리의 대기는 승인·거절·취소를 받는다. `run-show`의 단계 기록과 `runs`의 요약에서 대기 단계의 ID, `title`, 선택적 `message`, 대기를 시작한 시각인 `startedAt`을 볼 수 있다. 대기 기한은 없다.

- `workflows.approve`는 지정한 대기 단계를 `succeeded`로 끝낸다. 실행을 같은 흐름의 줄 뒤에 세워 다음 단계부터 이어 간다. 마지막 단계의 승인이면 실행도 바로 `succeeded`가 된다.
- `workflows.reject`는 지정한 단계와 실행을 `cancelled`로 끝내고 단계에 `approval_rejected` 오류를 기록한다. `retry`하면 이 승인 단계부터 다시 시작한다.
- 두 작업은 실행 ID와 단계 ID를 함께 받는다. 실행이 없으면 `run_not_found`(404), 요청한 단계가 승인 대기 중이 아니면 `approval_not_waiting`(409)을 반환한다.

`retry`로 다시 열린 승인 대기는 같은 실행 ID와 단계 ID로 응답을 받는다. 다시 열리기 전에 준비한 승인·거절 요청도 새 대기에 적용된다.

### 비서

단계가 시작하면 기존 비서 제출에 새 `submissionId`를 써서 새 대화를 열고, 치환한 지시문과 절대 산출물 경로를 보낸다. 권한과 폴더는 평소 비서의 [권한 범위](main-agent-v1.md)를 사용한다. 턴이 끝나고 답을 기다리는 질문이나 권한 요청이 없을 때 마지막 턴이 `completed`인지 확인한다. 다른 상태로 끝나면 `assistant_turn_failed`와 턴 상태를 기록한다. 완료된 턴의 산출물은 단계 동안 쓰인 일반 파일이어야 한다. 파일 수정 시각이 단계의 `startedAt`보다 늦으면 결과는 `{output: "<경로>"}`다. 파일이 없거나 수정 시각이 단계 시작보다 늦지 않으면 `assistant_output_missing`으로 실패한다. 복사하거나 옮긴 산출물에 원본의 수정 시각이 남으면 이 검사에서 실패할 수 있으므로, 지시문은 비서에게 마지막에 산출물의 수정 시각을 현재 시각으로 갱신하도록 안내한다. 다시 실행하면 새 대화를 만든다.

비서가 질문이나 권한 응답을 기다리는 동안 실행과 단계는 `running`이며 같은 흐름의 줄에서 자리를 계속 차지한다. `runs`의 현재 단계 요약과 `run-show`의 단계별 기록에 `assistant: {conversationId, waitingFor?}`가 있다. `waitingFor`는 응답을 기다릴 때만 `question` 또는 `permission`이다. 기존 비서 알림의 대화 열기나 CLI의 `litzio assistant conversation <conversationId> --host <origin>`으로 질문을 확인하고 기존 비서 답하기로 응답한다. 후속 턴도 같은 흐름 단계에 속한다.

### 취소

`workflows.cancel`은 기다리던 실행을 바로 `cancelled`로 끝낸다. 플러그인 준비를 기다리는 동안 취소하면 작업을 부르기 전에 단계를 `cancelled`로 끝낸다. 실행 중이면 이미 보낸 작업 호출이 끝나기를 기다린다. 그 호출의 결과는 그대로 기록하고 다음 단계는 시작하지 않는다. 이미 보낸 마지막 짧은 작업이 성공하면 실행은 `succeeded`로 끝난다. 상태를 조회하던 단계에 `cancel` 짝이 있으면 선언된 대응으로 그 작업을 부르고 단계를 `cancelled`로 끝낸다. 실행은 `cancelled`다. `cancel` 짝이 없는 오래 걸리는 작업을 취소하면 흐름은 멈추지만 플러그인의 작업은 계속될 수 있다. 이미 끝난 실행의 취소는 `run_ended`로 거부한다.

비서 단계에서 취소하면 기존 대화 중단으로 턴을 멈추고 대기 중 질문과 권한 요청을 닫는다. 취소 요청은 실행이 끝나고 종료 기록이 저장된 경우에만 성공으로 응답한다. 종료 기록을 저장하지 못하면 `failure`를 반환한다.

### Host 종료와 재시작

단계 결과나 승인 대기를 저장하지 못한 채 Host가 꺼지면 다음 시작 때 디스크에 남은 기록을 기준으로 실행과 실행 중이던 단계를 `interrupted`로 복원한다. 다시 실행하면 결과가 저장되지 않은 단계의 작업이 다시 호출될 수 있다.

실행은 Host가 켜져 있는 동안에만 돈다. Host가 닫힐 때 실행 중이던 단계는 `interrupted`, 실행도 `interrupted`가 된다. 이미 보낸 작업 호출은 끝난 뒤 그 결과를 기록한다. Host가 강제로 끝나 기록이 `running`으로 남으면 다음 시작 때 그 단계와 실행을 `interrupted`로 바꾼다. 모든 단계가 이미 성공한 실행은 `succeeded`로 끝낸다. 중단된 실행은 다시 시작하지 않는다. 줄에서 기다리던 실행은 다음 시작 때 같은 순서로 다시 줄에 선다. 승인 대기 중이던 실행은 줄에 서지 않고 `waiting` 상태로 복원되며 승인·거절·취소를 받을 수 있다. 구조가 맞지 않는 흐름 정의나 실행 기록 파일은 디스크에 두고 경고와 함께 건너뛴다.

### 다시 실행

`workflows.retry`는 `failed`·`interrupted`·`cancelled` 실행을 성공하지 못한 첫 단계부터 같은 실행으로 이어 간다. 앞 단계의 결과는 그대로 쓰고, 그 단계와 뒤 단계의 기록은 비운 뒤 실행을 줄 뒤에 세운다. 다른 상태의 실행과 모든 단계가 성공한 실행은 `run_not_retryable`로 거부한다. 자동 재시도는 없다. 중단된 쓰기 단계를 다시 실행하면 같은 쓰기가 두 번 될 수 있으므로 대상을 확인하는 것은 사람의 몫이다(공개 쓰기 실패의 no-replay 원칙과 같다).

## 공용 작업과 CLI

`POST /api/workflows`는 `{action, …}`를 받는 공용 작업 `workflows.<action>`이다. 요청 본문은 1 MiB까지이며 크기 초과와 JSON 파싱 오류에는 공용 HTTP 파서 응답을 반환한다. 흐름 작업 처리에 도달한 요청의 응답에는 `receipt: {requestId, operation: "workflows.<action>", version: 1, scope: "host", outcome}`가 포함된다. 거부는 `{error, code, issues?, receipt}`와 HTTP 400(입력·검증), 404(없는 흐름·실행), 409(상태가 맞지 않음)이고 outcome은 `refused`다. 작업 요청의 저장 실패는 500과 `failure`다.

| CLI `litzio workflows …` | 작업 입력 | 결과 |
| --- | --- | --- |
| `register <file>` | `{definition}` | `{workflow: {id, name, steps}, replaced}` |
| `list` | `{}` | `{workflows: [{id, name, steps, enabled, triggers, nextRunAt?, triggerInputs}]}` |
| `show <id>` | `{id}` | `{workflow, enabled, nextRunAt?, triggerInputs}` — `workflow`는 시작 조건을 포함하며 그대로 다시 등록할 수 있는 정의 |
| `remove <id>` | `{id}` | `{id}` |
| `enable <id>` | `{id}` | `{id, enabled: true}` |
| `disable <id>` | `{id}` | `{id, enabled: false}` |
| `start <id> [--input <json-file>]` | `{id, input?}` | `{run}` — `input` 객체가 `trigger` |
| `runs [<id>]` | `{id?}` | `{runs: [{id, workflow, name, state, triggerKind, createdAt, queuedAt, endedAt?, step?, title?, message?, startedAt?, assistant?}]}` — 최근 순. 승인 대기 요약에 `title`과 `startedAt`, 메시지가 있으면 `message`를 담는다. 비서 단계 요약에 `assistant`를 담는다. |
| `run-show <run>` | `{run}` | `{run}` |
| `approve <run> <step>` | `{run, step}` | `{run}` |
| `reject <run> <step>` | `{run, step}` | `{run}` |
| `cancel <run>` | `{run}` | `{run}` |
| `retry <run>` | `{run}` | `{run}` |

CLI는 `--host <origin> --json`이 필요하고 지정한 Host만 쓴다. 파일 입력의 UTF-8 BOM은 무시한다. 출력은 `{target, …응답}`이며 receipt가 `success`가 아니면 종료 코드 1이다. 보낸 뒤 응답을 받지 못한 쓰기 명령은 `outcome: "uncertain"`이다. 자동 재시도와 로컬 실행 전환은 없다.

Host는 플러그인 입력, 승인 제목·메시지, 비서 지시문·산출물 경로·참조에 쓰인 시작 값 참조를 정의 검증과 같은 규칙으로 읽는다. `triggerInputs`에는 참조한 이름을 처음 나타난 순서대로 한 번씩 담는다.

비서는 `litzio-workflows` 스킬을 읽고 흐름에 쓸 플러그인 작업을 CLI로 찾는다. 요청에 맞는 흐름 파일을 작성하고 CLI로 검증·등록하며, 자동 시작과 수동 실행 확인을 안내한다.

## Editor의 업무 흐름

작업 막대 가운데 묶음에서 템플릿 갤러리 다음의 업무 흐름 항목이나 명령 센터의 **업무 흐름**으로 연다. 창에 하나인 작업 탭은 에디터 그룹 사이에서 이동할 수 있다. 닫은 탭 다시 열기는 작업 막대와 같은 진입점을 쓴다. 창 안에서 열린 동안 표시하며, 새로고침 뒤에는 작업 막대나 명령 센터에서 다시 연다.

**기다리는 것**에는 사람 승인, 비서 질문, 비서 권한 요청이 나타난다. 사람 승인은 승인 제목, 흐름 이름, 대기가 시작된 현지 시각과 메시지를 읽고 승인하거나 거절한다. 비서 요청에는 흐름 이름과 대기 종류를 표시하고 **대화 열기**로 기존 대화에 들어가 답한다. 이미 대화가 탭에 열려 있으면 그 탭으로 이동한다.

**흐름**은 등록된 이름과 단계 수를 보이고 각 흐름에서 실행한다. 시작 값이 있으면 먼저 대화상자에서 받는다. 입력할 시작 값은 플러그인 입력, 승인 문구, 비서 지시문·산출물 경로·참조에 쓰인 `{{trigger.…}}`에서 찾는다. `file`은 Host의 파일 선택 창으로 고르고, `name`도 요구하면 확장자를 뺀 파일 이름을 채운 뒤 고칠 수 있다. 나머지 값은 이름이 붙은 한 줄 입력으로 받는다. 파일 선택 창은 Host가 열람할 수 있는 폴더의 일반 파일을 보여 준다.

시작 조건이 있는 흐름은 행 끝의 스위치로 자동 시작을 켜고 끈다. 보조 줄은 폴더 이름과 확장자 또는 일정의 간격·매일의 시각과 요일을 표시한다. 조건이 여럿이면 첫 조건과 나머지 개수를 표시한다. 마우스를 올리거나 키보드로 초점을 맞추면 모든 조건과 폴더 전체 경로를 볼 수 있다. 켜진 일정의 다음 실행은 Host의 `nextRunAt`을 현지 시각으로 표시하며, 오늘이면 시각만 표시한다.

켜기·끄기를 요청하면 해당 스위치만 잠긴다. 요청을 마치면 흐름 목록을 바로 다시 읽는다. 거부되거나 실패하면 스위치를 기존 값으로 되돌리고 해당 행 아래에 이유를 표시한다. 흐름 목록은 탭이 보이는 동안 2초마다 다시 읽는다.

**실행**은 최근 순이며 흐름 이름, 상태, 단계 또는 실패 이유와 시작 시각을 보인다. 흐름 이름을 고르면 실행 상세에서 단계별 상태와 시작 시각, 끝난 단계의 걸린 시간, 승인 문구, 실패 이유와 플러그인 결과 값을 본다. 오늘의 시작 시각은 시각만 표시하고 이전 날짜에는 날짜와 시각을 함께 표시한다. 머리의 돌아가기 버튼은 실행 목록으로 돌아간다. 진행 중인 실행은 취소, 실패·중단·취소된 실행은 다시 실행을 제공한다. 승인·거절은 **기다리는 것**에서 한다. 다른 곳에서 먼저 승인하거나 거절했으면 목록을 갱신한다. 저장 실패는 공용 알림 센터에 표시한다.

주 창은 Host에 연결돼 있는 동안 업무 흐름 탭이 보이면 2초마다, 보이지 않으면 15초마다 실행 목록을 읽는다. 업무 흐름 화면과 알림 센터는 그 목록을 함께 쓰고 화면에서 한 작업 직후 목록을 다시 읽는다. 승인 대기는 탭을 닫은 동안에도 흐름 이름과 승인 제목을 담은 경고 카드로 나타난다. 카드의 **업무 흐름 열기**로 탭을 열어 승인·거절할 수 있다. 같은 대기는 한 항목으로 유지하고 승인이 처리되거나 실행이 취소되면 제거한다. 비서 대기는 비서 대화의 기존 알림으로 안내한다. 대기 알림은 주 창에 표시한다.

1440px 밝음 [목록](assets/workflows-2390/list-1440-light.png) · [실패 상세](assets/workflows-2390/detail-failed-1440-light.png) · [시작 값](assets/workflows-2390/inputs-1440-light.png) · [승인 대기 알림](assets/workflows-2390/notification-1440-light.png) · [빈 상태](assets/workflows-2390/empty-1440-light.png).
1440px 밝음 [비서 권한 대기와 대화 열기](assets/workflow-assistant-2401/waiting-1440-light.png).
[1440px 어두움](assets/workflows-2390/list-1440-dark.png) · [1920×1080 밝음](assets/workflows-2390/list-1920-light.png) · [640px 한국어 어두움](assets/workflows-2390/list-ko-640-dark.png).

시작 조건과 스위치 [1440px 한국어 밝음](assets/workflows-2411/list-ko-1440-light.png) · [1440px 한국어 어두움](assets/workflows-2411/list-ko-1440-dark.png) · [1920×1080 한국어 밝음](assets/workflows-2411/list-ko-1920-light.png) · [640px 한국어 어두움](assets/workflows-2411/list-ko-640-dark.png) · [1440px 한국어 켜기 거부](assets/workflows-2411/refusal-ko-1440-light.png).

## 검증

`pnpm browser:test workflows`는 브라우저에서 일정을 켜고 끌 때 다음 실행이 나타나고 사라지는지, 같은 폴더를 가리키는 시작 조건으로 켜기가 거부되면 스위치가 돌아가고 이유가 보이는지 검증한다. 수동 실행은 파일을 골라 시작 값을 입력하고 승인으로 실행을 끝내는 과정과, 닫힌 탭의 새 승인 대기를 알림 카드에서 여는 과정을 검증한다. 비서 단계가 참조한 시작 값이 실행 창에 나타나는지, 권한 대기 항목의 **대화 열기**가 해당 비서 요청을 여는지도 확인한다.

`pnpm --filter @litzio/editor exec tsx --test test/workflows.test.ts`가 합성 플러그인으로 등록 검증, 시작 값 목록과 내보낸 정의 재등록, 차례 실행·취소·다시 실행, 승인 대기와 복원, 폴더 도착의 크기 확인·흐름별 기억·Host 재시작, 저장 실패와 CLI의 Host 작업 호출을 확인한다. 주입한 시각으로 간격·요일, 진행 중인 실행이 있을 때의 회차 건너뛰기, 재시작 후 지난 회차 처리와 일정 기억 저장 실패를 확인한다. 실제 회의록 플러그인의 전사, 큰 실행 기록, 여러 Host 프로세스가 한 데이터 폴더를 함께 쓰는 경우는 확인하지 않았다.

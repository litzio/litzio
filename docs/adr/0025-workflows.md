# ADR-0025: 업무 흐름

- Status: Proposed
- Last verified: 2026-12-11. 플러그인 신분증 형식(`packages/plugin-sdk`), 비서 제출·질문 경로, 탐색기 폴더 감시, 공개 작업 계약과 정적으로 대조했다. 실행 근거는 [스파이크 기록](../spikes/2026-12-11-workflow-runner.md)이다.
- Authority: [#2375](https://github.com/litzio/litzio/issues/2375) (소유자 수락 대기).
- Related: [ADR-0015](0015-shared-host-operations.md), [ADR-0016](0016-shared-local-daemon-host.md), [ADR-0020](0020-plugin-architecture.md), [ADR-0021](0021-general-agent-assistant.md), [플러그인 실행 계약](../design/plugin-stage1-v1.md), [비서 계약](../design/main-agent-v1.md)

## 배경

회의 음성 → 전사 → 사람 확인 → 요약 보고서처럼 플러그인 작업, 비서 작업, 사람 승인을 이어 두고 수동이나 자동으로 돌리는 업무가 있다. 지금은 사람이 화면이나 채팅에서 단계를 하나씩 시작해야 하고, 흐름의 정의·시작 조건·멈췄다 이어 가는 실행 상태를 가진 곳이 없다. [스파이크](../spikes/2026-12-11-workflow-runner.md)는 Host 안의 순차 실행기와 흐름 파일로 플러그인 공개 작업 → 승인 → 비서 작업이 수동 시작과 폴더 도착으로 끝까지 이어지고, 승인 대기가 Host 재시작 뒤에 복원되는 것을 확인했다.

소유자가 정한 것: 시작은 수동과 자동(조건 충족·정기) 둘 다 있고 자동 흐름도 수동으로 실행해 확인할 수 있다. 사람 승인에서 멈췄다가 승인하면 이어 간다. 흐름이 시작한 비서의 권한은 흐름마다 미리 정하고, 그래도 비서가 묻는 것은 승인 대기와 같은 자리에 띄운다. 비서 없는 흐름도 있으므로 플러그인이 흐름에 내놓는 단계가 정의되어 있어야 한다. 비서가 요청을 받아 흐름을 설계할 수 있어야 한다.

## 용어

- **흐름(workflow)**: 시작 조건과 단계 목록을 담은 정의 하나.
- **단계(step)**: 흐름 안에서 차례로 하는 일 하나. 플러그인 작업, 비서 작업, 사람 승인 중 하나다.
- **시작 조건(trigger)**: 흐름의 실행을 만드는 것. 수동, 폴더 도착, 일정이 있다.
- **실행(run)**: 흐름을 한 번 돌린 기록. 단계별 상태, 입력과 결과, 기다리는 것을 담는다.
- **기다리는 것**: 사람의 답이 있어야 이어 가는 승인 단계와 비서의 권한 요청·질문.

용어집에 넣을지는 구현 PR이 정한다.

## 결정

### 1. 흐름의 모양

흐름은 시작 조건과 위에서 아래로 한 줄인 단계 목록이다. 한 단계가 성공하면 다음 단계로 가고, 실패·거절·취소되면 그 실행은 거기서 끝난다. 갈림, 반복, 동시에 도는 단계는 없다.

### 2. 흐름 정의의 형식과 주인

흐름 하나는 사람이 읽을 수 있는 JSON 파일 하나다. 플러그인 신분증과 같은 형식이며 SDK의 schema 검증 수단을 다시 쓴다. 주인은 Host이고 Host 데이터 폴더에 둔다. 폴더를 여는 것만으로 남이 넣어 둔 자동 흐름이 돌면 안 되고, 어느 폴더의 흐름이 켜져 있는지를 따지는 문제를 만들지 않기 위해서다. 다른 사람과는 내보낸 파일을 등록하는 것으로 나눈다.

흐름은 켜고 끌 수 있다. 꺼진 흐름은 자동으로 시작하지 않지만 수동 실행은 된다. 실행은 시작할 때의 흐름 정의를 함께 저장하므로, 기다리는 동안 흐름을 고치거나 지워도 그 실행은 시작한 정의대로 이어 간다.

```json
{
  "id": "meeting-summary",
  "name": "회의 요약",
  "triggers": [{ "kind": "folder", "folder": "D:/meetings/inbox", "extensions": [".wav", ".m4a"] }],
  "steps": [
    { "id": "transcribe", "kind": "plugin", "operation": "example.meeting-notes.transcribe",
      "input": { "path": "{{trigger.file}}" } },
    { "id": "review", "kind": "approval", "title": "전사 확인",
      "message": "{{steps.transcribe.path}}를 확인하고 승인하세요." },
    { "id": "summary", "kind": "assistant", "permissionMode": "opened-folders",
      "folders": ["D:/meetings"], "references": ["{{steps.transcribe.path}}"],
      "output": "D:/meetings/reports/{{trigger.name}}-요약.md",
      "message": "전사 문서에서 결정·기한·미정 항목을 요약해 {{output}}에 리치오 문서로 써 주세요." }
  ]
}
```

필드 이름은 이 결정의 예시이며 구현 PR이 SDK와 함께 확정한다.

### 3. 실행의 주인과 수명

Host 안의 실행기가 단계를 차례로 실행하고 실행 하나의 상태를 Host 데이터에 저장한다. 같은 흐름의 실행은 도착한 순서대로 한 번에 하나씩 돈다. 승인이나 비서의 답을 기다리는 실행도 진행 중으로 본다.

Host를 다시 시작하면 승인 단계의 대기는 그대로 복원한다. 꺼질 때 실행 중이던 단계는 `interrupted`로 표시하고 실행을 멈춘다. 비서 단계는 Host가 꺼지면 공급자 연결과 대기 중인 권한 요청이 사라지므로(재시작한 대화의 대기 중 권한 요청은 만료된다) 답을 기다리던 중이어도 `interrupted`다. 실패하거나 중단된 실행은 사람이 **그 단계부터 다시** 실행할 수 있고 앞 단계의 결과를 그대로 쓴다. 자동 재시도는 없다. 중단된 쓰기 단계를 다시 실행하면 같은 쓰기가 두 번 될 수 있으므로 대상을 확인하는 것은 사람의 몫이다(공개 쓰기 실패의 no-replay 원칙과 같다).

실행은 Host가 켜져 있는 동안에만 돈다. [ADR-0016](0016-shared-local-daemon-host.md)의 daemon 수명(창 닫기는 트레이 유지, 완전 종료 때 종료, 로그인 자동 시작 없음)은 바꾸지 않는다.

### 4. 시작 조건

- **수동**: 모든 흐름에 항상 있다. 자동 조건이 넘겨 주는 값은 수동 실행 때 사람이 준다.
- **폴더 도착**: 지정한 폴더에 지정한 확장자의 새 파일이 생기면 시작하고 `trigger.file`(경로)과 `trigger.name`(확장자를 뺀 파일 이름)을 넘긴다. 쓰는 중인 파일은 크기가 멈춘 뒤에 시작한다. 이미 처리한 파일은 Host가 기억해 다시 시작하지 않는다. 흐름을 켤 때 이미 있던 파일은 처리한 것으로 기억한다. Host가 꺼져 있던 동안 켜진 흐름의 폴더에 도착한 파일은 다음에 Host가 켜질 때 한 번 훑어 시작한다.
- **일정**: "일정한 간격"과 "매일 정해진 시각(요일 선택)" 두 가지다. cron 표현식은 쓰지 않는다. 시각은 PC의 현지 시간이다. Host가 꺼져 있어 놓친 일정은 다음에 켤 때 흐름마다 한 번만 실행한다. 일정은 값을 넘기지 않는다.

기존 `folder-watch.ts`는 탐색기 화면이 15초 임대로 쓰는 임시 감시라서 실행을 시작할 수 없다. 폴더 도착에는 Host 수명을 따르는 별도 감시가 필요하다.

### 5. 플러그인이 흐름에 내놓는 단계

새 종류를 만들지 않고 기존 공개 작업 선언에 칸을 더한다. 같은 작업을 CLI(`operation invoke`), 비서, 흐름이 함께 쓴다.

- **이름과 설명**: 작업 수준에 선택 칸 `title`과 `description`을 더한다. 지금 작업 선언에는 사람이 읽는 이름이 없다. 신분증의 다른 하위 항목(추가 화면, 비밀값)이 쓰는 `title`(한 줄)·`description` 표기를 따르고, 신분증처럼 언어별 값은 두지 않는다. 흐름에 내놓는 작업에는 `title`이 필수다.
- **흐름 표시**: 비서용 표시 `assistant`와 같은 층위에 `workflow`(기본 `false`)를 더한다.
- **오래 걸리는 작업의 짝**: 시작 작업은 `status`에 상태를 묻는 작업과, 시작 결과의 어느 값을 그 작업의 어느 입력으로 넘기는지를 선언한다. 취소 작업이 있으면 `cancel`로 같은 방식으로 선언할 수 있다. 끝남·실패·취소의 판정은 [플러그인 실행 계약](../design/plugin-stage1-v1.md#검증-경계)이 제작 안내로 제공하는 상태 조회 관례 `{id,state,message,result?}`와 state 값(`queued`·`running`·`succeeded`·`failed`·`cancelled`·`not_found`)을 그대로 쓰며, 플러그인마다 값을 따로 적게 하지 않는다. 지금은 관례지만 `status` 짝으로 선언된 상태 작업에는 이 형식이 필수이고 SDK가 출력 schema를 검사한다. `succeeded`의 `result`가 그 단계의 결과다.
- **결과 선언**: 흐름에 내놓는 작업은 다음 단계가 쓸 결과(예: 만든 파일의 경로)를 출력 schema에 선언해야 한다. 짝이 있으면 상태 작업 출력의 `result`, 짝이 없으면 시작 작업의 출력이다. 스파이크에서 회의록 플러그인의 `result.path`는 코드만 반환하고 공개 출력 schema에 없었다.
- **짧은 작업**: 일반 호출 RPC 한계(10초) 안에 끝나는 작업은 짝 없이 그 출력이 단계의 결과다.
- **끝남 확인**: 실행기는 짝으로 선언된 상태 작업을 주기적으로 조회한다. `PluginContext`에 완료 신호 같은 새 실행 기능을 더하지 않는다. 상태·취소·재시작 복구는 계속 플러그인 소유이며, 공용 상태 파일 형식이나 job 엔진을 만들지 않는다는 기존 계약을 유지한다. SDK 변경은 신분증 형식의 칸 추가(공개 표면의 minor 변경)뿐이다.
- **쓰기 작업**도 단계로 쓸 수 있다. 실행기는 Host가 공개 작업을 부르는 기존 경로(외부 CLI의 `operation invoke`와 같은 입력·출력 검증과 receipt)를 쓴다. Host에는 사용자 구분이 없으므로 이 PC 사용자의 권한이다. `scope: "folder"` 작업은 공개 작업 전체에서 아직 지원하지 않으므로 단계로도 쓰지 않는다.

```json
{
  "operations": [
    { "id": "transcribe", "title": "회의 음성 전사", "description": "음성 파일을 전사해 같은 폴더에 리치오 문서로 저장한다.",
      "effect": "write", "workflow": true,
      "inputSchema": { "type": "object", "required": ["path"], "properties": { "path": { "type": "string" } } },
      "outputSchema": { "type": "object", "required": ["id"], "properties": { "id": { "type": "string" } } },
      "status": { "operation": "transcription-status", "input": { "id": "id" } },
      "cancel": { "operation": "transcription-cancel", "input": { "id": "id" } } },
    { "id": "transcription-status", "title": "전사 상태",
      "inputSchema": { "type": "object", "required": ["id"], "properties": { "id": { "type": "string" } } },
      "outputSchema": { "type": "object", "required": ["id", "state"], "properties": {
        "id": { "type": "string" }, "state": { "type": "string" }, "message": { "type": "string" },
        "result": { "type": "object", "required": ["path"], "properties": { "path": { "type": "string" } } } } } }
  ]
}
```

`input`의 키는 상태 작업의 입력 이름, 값은 시작 결과의 값 이름이다. 위 예에서 다음 단계는 `{{steps.transcribe.path}}`로 전사 문서를 가리킨다.

### 6. 비서 단계

실행기가 기존 비서 제출 경로(`assistantConversation`의 `send`와 `submissionId`)로 공식 비서에 새 대화를 시작한다. 흐름 파일은 공급자·모델·추론 강도와 권한 모드(`read-only`·`opened-folders`·`full-access`), 붙일 폴더와 참조를 정한다. 공급자·모델·추론 강도를 생략하면 실행할 때 사용자의 현재 비서 설정을 쓴다.

턴이 끝나고 답을 기다리는 질문이 없으면 단계가 끝난다. 다음 단계로 넘길 산출물은 흐름이 정한 경로(`output`)를 지시문에 넣어 주고, 턴이 끝난 뒤 그 파일이 있는지로 확인한다. 파일이 없으면 단계는 실패다. 비서의 권한 요청(턴 진행 중)과 질문(턴을 끝내고 답을 기다림)은 그 실행의 기다리는 것에 승인 대기와 함께 보이며, 기존 대화의 답하기 경로로 답하면 이어 간다. 질문에 답해 이어진 턴도 같은 단계다. 흐름이 시작한 대화는 대화 목록에 보통 대화로 보이고 어느 흐름의 어느 실행이 시작했는지 표시한다.

### 7. 사람 승인 단계

실행이 멈추고 상태가 저장된다. 승인·거절은 화면과 CLI에서 한다. 기다리는 것은 실행 목록과 공용 알림 센터에 보인다. 기한과 기한 초과 처리는 없다. 승인하는 사람은 이 PC의 사용자다. 이미 처리한 승인 요청은 거부한다.

### 8. 값 넘기기

단계 입력, 승인 문구, 비서 지시문과 `output`·`references`에는 시작 조건이 준 값(`{{trigger.file}}`)과 앞 단계의 결과(`{{steps.<단계 id>.<값 이름>}}`)를 이름으로 가리켜 넣는다. 비서 단계의 결과는 `output` 경로다. 단순 치환이며 식·함수·조건 언어는 없다. 가리킨 값이 없으면 그 단계는 시작하지 않고 실패한다.

### 9. 인터페이스

[ADR-0015](0015-shared-host-operations.md)에 따라 Host 공용 작업과 CLI를 함께 둔다. 기존 관례대로 작업 이름은 `workflows.<동작>`, CLI는 `litzio workflows <동작> … --host <origin> --json`이다.

| 대상 | 동작 |
| --- | --- |
| 흐름 | `register <file>`, `list`, `show <id>`(등록한 파일 내용을 내보낸다), `remove <id>`, `enable <id>`, `disable <id>`, `start <id> [--input <json-file>]` |
| 실행 | `runs [<id>]`, `run-show <run>`, `approve <run>`, `reject <run>`, `cancel <run>`, `retry <run>`(실패·중단된 단계부터) |

비서는 [ADR-0021](0021-general-agent-assistant.md)에 따라 CLI와 스킬로 흐름을 만들고 등록한다. 비서 전용 도구를 따로 만들지 않는다. 비서가 만든 흐름과 사람이 만든 흐름은 같은 파일이다. 취소는 진행 중인 플러그인 단계에 `cancel` 짝이 있으면 그것을 부르고, 비서 단계는 기존 대화 중단을 쓴다.

Editor에는 흐름 목록, 실행 목록, 기다리는 것, 수동 실행, 켜기·끄기를 보는 화면을 둔다. **흐름을 만드는 화면(단계 목록인지, 블록을 선으로 잇는 그림인지)은 이 결정에 포함하지 않는다.**

## 지금 하지 않는 것

- 갈림·반복·동시 단계, 흐름 안의 흐름
- 승인 기한, 여러 사람의 승인과 승인자 지정
- 앱이 완전히 꺼져 있을 때의 실행과 로그인 자동 시작
- 다른 PC의 Host에서 도는 흐름
- 열린 폴더 안에 두는 흐름과 흐름 나눔터
- 공용 job 엔진, 플러그인의 완료 신호 API, 플러그인 사이의 직접 호출
- 흐름을 만드는 화면의 형태

## 구현 순서

| 순서 | 내용 |
| --- | --- |
| ① | 플러그인 신분증의 단계 정의(SDK minor)와 회의록 플러그인의 적용(플러그인 저장소) |
| ② | Host 실행기·흐름 등록·공용 작업·CLI. 수동 실행과 플러그인 단계 |
| ③ | 사람 승인과 Editor의 흐름·실행 목록 화면, 알림 센터의 기다리는 것 |
| ④ | 자동 시작: Host 수명의 폴더 감시와 일정 |
| ⑤ | 비서 단계와 권한, 비서의 기다리는 것 |
| ⑥ | 비서가 흐름을 만드는 스킬 |

두 번째 예시인 문서 가져오기 → 검수 → 승인 → 요구사항 도출은 문서 가져오기 플러그인이 화면 없이 도는 공개 작업을 먼저 내놓아야 하며, 그것은 플러그인 저장소의 일이다.

## 수락되면 바뀌는 문서

이 ADR은 Proposed이므로 아래 문서를 지금 고치지 않는다. 수락 뒤 해당 구현 PR이 고친다.

- [ADR-0020](0020-plugin-architecture.md) "보관 코드의 교훈과 하지 않는 것"의 "worker orchestration … 선제 구축하지 않는다": 업무 흐름 실행기는 실제 필요로 만드는 것이므로 `Amended by: ADR-0025`를 표시한다. 범용 ledger·sandbox 등 나머지는 그대로다.
- [플러그인 실행 계약](../design/plugin-stage1-v1.md): [신분증](../design/plugin-stage1-v1.md#신분증)의 공개 작업 선언 필드 목록에 `title`·`description`·`workflow`·`status`·`cancel`, 기능별 최소 SDK 표에 해당 버전, [검증 경계](../design/plugin-stage1-v1.md#검증-경계)의 상태 조회 관례가 `status` 짝에서는 필수라는 문장. "비서는 assistant:true 읽기와 healthCheck만 호출한다"는 비서에 대한 규칙으로 남고, 흐름 실행기가 쓰기 작업을 부르는 것은 별도 호출자로 적는다.
- [비서 계약](../design/main-agent-v1.md): 흐름이 시작한 대화의 표시와 화면 없는 제출.
- [HTTP Host 계약](../design/http-host-v1.md)과 CLI 도움말: `workflows.*` 작업.
- [제품 용어집](../contributing/terminology.md): 흐름·단계·실행·시작 조건.

[ADR-0015](0015-shared-host-operations.md)·[ADR-0016](0016-shared-local-daemon-host.md)·[ADR-0021](0021-general-agent-assistant.md)은 결정 문장을 바꾸지 않는다. 흐름의 실행 기록은 이 기능의 상태이며 ADR-0015가 만들지 않기로 한 범용 ledger나 AGENTS.md가 금지한 범용 persistence가 아니다.

## 검토한 대안

- **열린 폴더 안에 흐름을 둔다**: 폴더를 여는 것만으로 남이 넣은 자동 흐름이 돌 수 있고, 같은 폴더를 여러 창에서 열 때 어느 흐름이 켜졌는지가 모호하다.
- **흐름 파일에 상태 필드 이름과 진행·완료 값을 직접 적는다**(스파이크 방식): 흐름을 만드는 사람이 플러그인 코드를 읽어야 했다. 플러그인 신분증이 짝과 결과를 선언하면 비서와 사람이 같은 선언을 읽는다.
- **SDK에 완료 신호를 더한다**: 스파이크에서 조회만으로 이을 수 있었고, 상태 소유를 플러그인에 두는 기존 계약과 맞는다.

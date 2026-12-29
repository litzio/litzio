---
name: litzio-workflows
description: 새 파일이 폴더에 들어오거나 일정이 되면 시작하는 자동화와 수동 업무 흐름을 만들고 고친다. 셸에서 litzio workflows CLI로 등록하고 실행을 확인한다.
---
# 업무 흐름 만들기

업무 흐름은 셸에서 `litzio` CLI로 조회·등록·실행한다.

1. 사용자의 업무를 시작 조건(수동·폴더 도착·일정), 순서대로 할 단계, 사람이 승인할 시점, 산출물로 나눈다.
2. 플러그인 단계를 쓸 때만 `litzio plugins list`로 `plugins[].enabled`와 `plugins[].operations`를 확인한다. 켜진 플러그인에서 `workflow: true`인 작업의 `id`(전체 이름), `title`, `description`, `inputSchema`를 보고 고른다. `status` 짝이 있으면 뒷단계에 넘길 값은 상태 작업의 `result`에서, 없으면 작업 출력에서 가져온다. 참조할 값 이름은 플러그인 안내나 신분증의 출력 스키마에서 확인하고 등록 검증에 맡긴다.
3. 빠진 조건만 `request_litzio_user_input` 질문 카드로 묻는다(카드가 없는 연결은 메시지). 어느 폴더의 어떤 확장자인지, 누가 어느 단계에서 무엇을 확인할지, 산출물 위치와 이름이 필요한지 확인한다. 승인 요청은 업무 흐름 탭의 **기다리는 것**에 표시된다. 조건이 충분하면 바로 작성한다.
4. 비서 작업 폴더에 흐름 JSON을 쓴다. 수정할 때는 `litzio workflows show <id>`의 `workflow`를 바탕으로 고친다. `litzio workflows register <file>`로 검증하고 등록한다. `issues[].path`와 `issues[].message`대로 고친 뒤 등록하고 `receipt.outcome`이 `success`인지 확인한다. 응답이 불확실하면 `show`로 저장된 정의를 확인한다.
5. 새 등록과 재등록은 자동 시작이 꺼진 상태다. 사용자가 자동 시작을 원하면 `litzio workflows enable <id>`를 쓴다. 끄려면 `litzio workflows disable <id>`를 쓴다. 폴더 조건을 켜기 전에 이미 들어 있던 파일은 수동으로 실행할 때 고를 수 있다.
6. 수동으로 한 번 확인할지 제안한다. 실제 파일을 처리한다면 실행 전에 대상 파일과 작업을 말한다. `litzio workflows show <id>`의 `triggerInputs`에 나온 값을 JSON 객체에 담아 `litzio workflows start <id> --input <json-file>`로 시작한다. 시작 값이 없으면 `--input`을 생략한다. 폴더 도착 흐름의 `file`은 파일의 절대 경로, `name`은 확장자를 뺀 이름이다. `litzio workflows runs <id>`와 `litzio workflows run-show <run>`으로 실행 상태와 단계 결과를 확인한다. 시작 응답의 `run.id`로 실행을 찾는다.
7. 등록한 이름과 자동 시작 상태를 알린다. 작업 막대나 명령 센터에서 **업무 흐름**을 열면 **흐름**에서 실행하고 **실행**에서 결과를 볼 수 있다.

- 사용자가 흐름을 지우려면 `litzio workflows remove <id>`를 쓴다. 실행 기록은 남고 진행 중이거나 대기 중인 실행은 시작할 때의 정의로 이어진다.

Host 호출마다 `--host <LITZIO_HOST_ORIGIN 값> --json`을 붙인다. PowerShell 예시는 `litzio plugins list --host $env:LITZIO_HOST_ORIGIN --json`이다. 주소가 없으면 비서 지시문에 따른다. 필드와 명령은 `litzio workflows --help`에서 확인한다.

## 흐름 파일 예시

플러그인 작업 이름과 입력·결과 키는 실제 선언에 맞춘다. 일정으로 시작하려면 예를 들어 `triggers`에 `{"kind":"interval","minutes":30}` 또는 `{"kind":"daily","time":"09:00","days":["mon"]}`를 넣는다. 일정은 시작 값을 넘기지 않는다.

```json
{
  "id": "meeting-summary",
  "name": "회의 요약",
  "triggers": [{ "kind": "folder", "folder": "C:/Meetings/Incoming", "extensions": [".wav"] }],
  "steps": [
    { "id": "transcribe", "kind": "plugin", "operation": "example.meeting-notes.transcribe",
      "input": { "path": "{{trigger.file}}" } },
    { "id": "review", "kind": "approval", "title": "전사 확인",
      "message": "{{steps.transcribe.path}}의 전사 내용을 확인해 주세요." },
    { "id": "summary", "kind": "assistant", "permission": "opened-folders",
      "folders": ["C:/Meetings"], "references": ["{{steps.transcribe.path}}"],
      "prompt": "전사 문서에서 결정과 후속 작업을 정리해 지정된 경로에 저장하세요.",
      "output": "C:/Meetings/Reports/{{trigger.name}}-요약.md" }
  ]
}
```

비서 단계의 `opened-folders`는 화면에서 ‘지정 폴더만’이며 `folders`에 적은 폴더에만 쓰기를 자동 허용한다. 현재 창의 즐겨찾기나 `output` 폴더를 자동으로 더하지 않으므로 `output`은 `folders` 안에 둔다.
제한 권한 중 `opened-folders`일 때만 `references`에 지정한 Markdown 원본을 `folders` 밖에서도 읽을 수 있다. 이미지나 CSV 등 다른 형식은 원본 폴더도 `folders`에 넣는다.

비서 단계는 지정한 절대 경로에 단계 실행 중에 쓴 일반 파일을 남긴다. 복사하거나 옮겼다면 마지막에 산출물의 수정 시각을 현재 시각으로 갱신하라고 `prompt`에 적는다. 뒷단계는 예시의 요약 파일을 `{{steps.summary.output}}`으로 받는다.

# 업무 흐름 실행기 스파이크

- Status: Historical
- Scope: 합성 입력을 사용한 Host 업무 흐름 실행·승인·비서 연결 실험.

## 목적

사람이 읽는 흐름 파일과 Host 실행기로 플러그인 공개 작업 → 사람 승인 → 비서 작업을 연결한다. 수동과 폴더 입력, 승인 대기의 재시작 복구, 비서 대화와 산출물 귀속을 관찰한다.

## 무엇을 만들었나

JSON 하나에 수동·폴더 입력과 전사·승인·요약 세 단계를 선언했다. 기존 공개 플러그인 작업과 비서 제출 경로를 호출하는 격리 HTTP Host, 실행·승인·거절 요청, 단계 목록과 공용 알림 센터 카드를 붙였다. 합성 플러그인은 접수 뒤 32초를 기다리고 공식 CLI 쓰기로 전사 문서를 만들었다.

## 결과·관찰

- 여섯 실행을 접수했다. 전사 다섯 건이 35.7~37.9초에 끝났고 각각 35회 상태를 조회했다. 한 건은 전사 도중 Host 종료로 중단됐다. 흐름 파일에 시작·조회 작업 이름, 접수 ID와 조회 입력의 대응, 진행·완료 상태, 산출물의 `result.path`를 명시했다. 이 실험에서는 완료 이벤트 없이 조회로 이을 수 있었다.
- 승인 대기 실행은 새 Host 프로세스에서 같은 실행 ID와 전사 경로로 복원됐다. 수동 실행은 재시작 뒤 승인해 보고서를 완성했다. 실행 중 종료한 건은 중단으로 남았고 다시 실행되지 않았다. 중복 승인 요청은 HTTP 409, 거절한 한 건은 비서 미실행으로 확인했다.
- 실제 호출 모델은 Codex `gpt-6.1-terra`, 추론 강도 `high`로 실행했다. 예외 이유는 소유자 지정이다. 수동·폴더의 성공 턴은 각각 22.7초·12.3초였다. 폴더 실행은 브라우저에서 승인하고 비서 명단의 새 대화를 열었다. 해당 기록의 문서 읽기·만들기 도구가 성공했다. 비서는 격리 cwd와 지정 입력 폴더의 `opened-folders` 권한을 사용했다. 실행기는 턴 상태와 미리 정한 결과 경로를 확인했다.
- 첫 폴더 실행에서는 보고서를 쓴 뒤 `litzio open` 셸 권한을 기다렸고 약 150초에 관찰을 종료했다. 별도 실험에서 비서가 질문을 남기고 첫 턴을 끝내도 흐름은 대기했다. 기존 비서 응답 작업으로 답하자 후속 턴으로 이어졌고 비서 단계는 19.4초에 완료됐다.
- 합성 플러그인 설치에서 화면 파일과 `status` 함수가 각각 빠진 경우 검증이 거부됐다. 둘을 보완해 설치했다. 회의록 0.4.0은 [manifest](https://github.com/litzio/plugins/blob/643a3147671b5a3381112f2a0ff245ce9c05ca18/plugins/meeting-notes/litzio-plugin.json)와 [처리 코드](https://github.com/litzio/plugins/blob/643a3147671b5a3381112f2a0ff245ce9c05ca18/plugins/meeting-notes/host.mjs)를 읽었다. 조회 ID는 스키마상 선택이고 요청별 조회에 전달할 수 있다. `result.path`는 코드가 반환하고 공개 출력 스키마에는 빠져 있다. 실제 전사는 실행하지 않았다.
- `pnpm typecheck`, Editor production 빌드, `pnpm cli check`의 보고서 네 건, persistent browser runner의 승인 조작과 명단 열기를 확인했다. 큰 폴더, 파일 쓰기 중 감지, Host 정지 중 입력, 강제 종료, 권한 요청 응답 뒤 재개, Desktop 트레이·종료는 검증 범위 밖이었다.

## 현재 결정과 어긋나는 점

스파이크는 [ADR-0015](../adr/0015-shared-host-operations.md)의 CLI 공용 작업 대신 실험 HTTP 인터페이스를 붙였다. [플러그인 계약](../design/plugin-stage1-v1.md)의 개별 작업 소유권은 플러그인에 두고 흐름 진행만 Host가 저장했다. [ADR-0016](../adr/0016-shared-local-daemon-host.md)의 Host 수명에 맞춰 탐색기 감시와 별도의 폴더 조회를 실행했다. [ADR-0021](../adr/0021-general-agent-assistant.md)의 기존 비서 대화와 권한을 재사용하는 자동 제출 경로를 붙였다.

## 결론/후속

**미정.** Host 가동 중 실행과 명시적 사람 승인을 제품 범위로 받아들일지, 그리고 화면 없이 시작하는 비서의 권한·산출물 계약을 정하면 채택 여부를 결정할 수 있다.

좁은 범위의 채택을 검토한다. Host는 공용 작업과 CLI, 승인 대기 저장, Host 수명의 폴더 트리거가 필요하다. 현재 탐색기의 15초 갱신 감시로는 실행을 시작할 수 없었다. 플러그인은 조회 ID·종료 상태·산출물 위치를 공개 출력 계약에 제공해야 한다. 회의록의 경로는 처리 코드를 읽어야 알 수 있었다. 비서는 무인 제출의 작업 범위와 산출물 귀속을 명시해야 한다. 파일 생성 후 창을 열려던 턴은 권한 요청에서 멈췄다. SDK 완료 이벤트, 플러그인 사이의 직접 호출, 화면 없는 설치 방식은 별도 필요가 생길 때 검토한다.

## 코드 위치

- 태그 [`spike/2026-12-11-workflow-runner`](https://github.com/litzio/litzio/tree/spike/2026-12-11-workflow-runner)
- 브랜치 [`spike/workflow-runner`](https://github.com/litzio/litzio/tree/spike/workflow-runner)
- 마지막 커밋 [`b7e373dcc8c0f24270e8d50123e2d9010b5c65af`](https://github.com/litzio/litzio/commit/b7e373dcc8c0f24270e8d50123e2d9010b5c65af)
- [실행 방법과 상세 관찰](https://github.com/litzio/litzio/blob/spike/2026-12-11-workflow-runner/spikes/workflow-runner/SPIKE.md)

## 스크린샷

로컬 합성 Dialog 캡처를 확인했다. 이 기록에는 이미지가 없다.

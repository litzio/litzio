# 업무 흐름 실행기 스파이크

## 질문

흐름 파일과 Host 안의 작은 실행기로 공개 플러그인 작업, 사람 승인, 비서 작업을 이을 수 있는가? 수동 입력과 폴더 입력, 승인 대기의 Host 재시작, 대화 표시와 권한 요청을 관찰했다.

## 만든 것

- [흐름 파일](flow.json) 하나에 두 트리거와 전사 → 승인 → 요약을 선언한다. 입력 경로, 작업 ID, 완료 문서 경로를 이름으로 치환한다.
- 격리 HTTP Host가 기존 플러그인 작업 경로, 비서 제출·조회·질문 응답을 재사용한다. 실행별 단계 상태는 Host 데이터의 `workflow-spike-runs/<id>.json`에 임시 형제 파일과 rename으로 저장한다.
- 실행 목록은 기존 명령 센터에서 열리는 공용 Dialog다. Status plain과 기존 Button을 쓰고, 승인 대기마다 공용 알림 센터에 실행 목록을 여는 카드 하나를 등록한다. 명령과 알림은 스파이크 빌드에서만 나타난다. 이 화면에는 흐름 편집과 실행 시작 조작을 두지 않았다.
- [합성 플러그인](synthetic-plugin/litzio-plugin.json)은 32초를 기다린 뒤 공식 CLI `create` 경로로 합성 전사 문서를 저장한다. `.wav`는 트리거용 이름이고 내용은 합성 자리표시자다.

## 실행 방법

저장소 루트에서 아래를 실행한다. 비서는 이미 로그인된 Codex CLI를 사용한다. 실제 호출 모델은 Codex `gpt-6.1-terra`, 추론 강도 `high`로 고정했다. 예외 이유는 소유자 지정이다.

```powershell
pnpm install --frozen-lockfile
$env:VITE_LITZIO_WORKFLOW_SPIKE = '1'
pnpm --filter @litzio/editor build
Remove-Item Env:VITE_LITZIO_WORKFLOW_SPIKE
node --import tsx spikes/workflow-runner/run.ts demo
```

첫 터미널에 출력된 URL을 둘째 터미널에 지정한다. 실행 이름마다 전용 데이터와 입력 폴더가 생긴다. 같은 이름의 Host는 한 번에 하나만 띄운다. 새 Host는 첫 시작 때 만들어진 흐름 파일과 입력 파일을 재사용한다.

```powershell
$origin = Read-Host 'Host URL'
$headers = @{ Origin = $origin }
$root = 'tmp/workflow-spike/demo'
Copy-Item -LiteralPath 'spikes/workflow-runner/synthetic-plugin' -Destination "$root/synthetic-plugin" -Recurse
$install = @{ action = 'install'; directory = (Resolve-Path "$root/synthetic-plugin").Path }
Invoke-RestMethod "$origin/api/plugins" -Method Post -Headers $headers -ContentType 'application/json' -Body ($install | ConvertTo-Json)
$endpoint = "$origin/api/workflow-spike"
$start = @{ action = 'start'; source = 'manual.wav' }
Invoke-RestMethod $endpoint -Method Post -Headers $headers -ContentType 'application/json' -Body ($start | ConvertTo-Json)
Invoke-RestMethod $endpoint
```

브라우저에서 출력된 URL을 열고 명령 센터의 **업무 흐름 실행** 또는 알림의 **실행 목록 열기**를 누른다. **승인**과 **거절**은 각각 HTTP `approve`·`reject` 요청을 보낸다. HTTP로 직접 하려면 `POST /api/workflow-spike`에 같은 헤더와 `{"action":"approve","id":"<실행 ID>"}` 또는 `{"action":"reject","id":"<실행 ID>"}`를 보낸다.

- 폴더 실행은 Host가 시작된 뒤 `Set-Content -LiteralPath "$root/inbox/arrival.wav" -Value 'Synthetic placeholder'`로 추가한다. 같은 파일을 `start`로도 실행할 수 있다.
- 재시작은 승인 대기를 확인한 뒤 첫 터미널에서 Enter를 눌러 Host를 종료하고 같은 실행 이름으로 다시 실행한다. 새 주소가 출력되면 브라우저와 HTTP 요청에 새 URL을 쓴다. 플러그인은 첫 실행에서 한 번 설치한다.
- 승인하면 같은 입력 폴더에 `summary-<실행 ID>.md`가 생긴다. 비서 권한 요청과 질문에는 비서 대화에서 답한다.

## 결과

1. **공개 작업과 상태 조회.** 수동·폴더·질문·거절 시나리오로 여섯 실행을 접수했다. 전사 다섯 건이 35.7~37.9초에 끝났고 실행마다 상태 작업을 35회 호출했다. 한 건은 전사 중 Host를 정상 종료해 중단됐다. 흐름에 `start`와 `current`의 이름, `path`·`language`, 접수 `id`와 조회의 `id`, `state`의 진행·완료 값, `result.path`를 적었다. 이 범위에서는 조회로 충분했다. 공개 작업 receipt는 한 번의 호출 결과를, 상태 응답은 전사 작업의 종료와 문서 경로를 알려 줬다.
2. **승인과 재시작.** 새 Host 프로세스가 승인 대기였던 실행 ID와 전사 경로를 읽었다. 수동 실행 한 건은 재시작 뒤 승인해 보고서까지 끝냈다. 다른 수동 작업은 전사 중 종료하자 `interrupted`가 되었고 다시 시작하지 않았다. 이미 수락한 승인을 다시 보내면 HTTP 409였다. 거절한 실행 한 건은 비서 단계가 대기 상태에 머물렀다.
3. **비서와 산출물.** 수동과 폴더로 시작한 실행이 각각 보고서를 완성했다. 재시작 뒤 수동 Codex 턴은 22.7초, 최종 폴더 Codex 턴은 12.3초였다. 폴더 실행은 명단에서 대화를 열어 확인했다. 생성된 사용자 메시지 제목이 대화와 명단에 나타났고, 폴더 실행 기록에는 `read_document`와 `create_document` 성공이 남았다. 비서 cwd는 격리 폴더이며 `opened-folders` 권한에 입력 폴더를 명시했다. 종료는 대화·턴 상태를 조회하고 산출물은 미리 정한 보고서 경로에 파일이 생긴 것으로 확인했다.
   - 첫 폴더 실행은 요약 파일을 쓴 후 `litzio open` 셸 권한 요청에 멈췄다. 요청에 답하지 않은 관찰은 약 150초에 종료했다. 권한 확대 대신 예시 지시문에 실행기가 결과 경로를 확인한다고 명시해 새 폴더 실행에서 완료했다.
   - 별도 질문 실험에서는 첫 턴이 5.7초에 끝나도 질문이 남아 비서 단계가 대기했다. 기존 비서 HTTP `answer`로 답해 이어진 턴은 11.3초였다. 실행기는 질문 ID에 대응하는 후속 턴을 따라갔고 비서 단계는 19.4초에 완성됐다.
4. **플러그인 최소 조건.** 빠른 공개 접수, 그 요청을 식별할 ID로 읽을 수 있는 상태, 구분되는 종료 상태, 다음 단계에서 사용할 문서 경로가 필요했다. 현 검증기는 처리만 하는 합성 플러그인에서도 `screen`이 없으면 manifest를, `status` 함수가 없으면 소스를 거부했다. 최소 화면과 상태 함수를 추가해 설치했다.

Editor production 빌드와 `pnpm typecheck`가 통과했다. 합성 보고서에 `pnpm cli check`를 실행했다. `pnpm browser:test`의 기존 persistent profile runner로 알림 → 실행 목록 → 승인 → 비서 명단에서 대화 열기를 조작했다. 1440·1920px 밝은 화면과 640px 어두운 화면의 한국어 Dialog 캡처를 확인했다.

## 검증하지 않은 것과 한계

- 회의록 플러그인 0.4.0은 [manifest](https://github.com/litzio/plugins/blob/643a314/plugins/meeting-notes/litzio-plugin.json), [작업 코드](https://github.com/litzio/plugins/blob/643a314/plugins/meeting-notes/host.mjs), [문서 생성 코드](https://github.com/litzio/plugins/blob/643a314/plugins/meeting-notes/document.mjs)를 읽었다. 설치하거나 전사 모델을 내려받지 않았다. 공개 작업 네 개와 `start`의 필수 필드는 일치했다. `current`의 `id`는 스키마상 선택이고 지정한 작업을 확인할 때 넘긴다. 성공 결과의 `result.path`는 처리 코드가 채우지만 스키마에 선언되지 않았다. 녹음 옆에 공식 CLI로 회의록을 만들며 파일명 충돌 때 번호를 붙인다.
- 실제 음성, 큰 폴더, 쓰는 중인 입력, Host가 꺼진 동안 생성된 입력, 강제 종료·전원 손실, 회의록 플러그인의 동시 접수, Desktop 트레이·완전 종료는 검증하지 않았다. 트리거는 Host가 살아 있는 동안 파일명 목록을 1초마다 비교한다. 시작 시 이미 있던 파일은 수동 실행 대상이다.
- 권한 승인 요청에 실제로 답해 성공하는 경로는 검증하지 않았다. 질문 답변은 실제 호출로 확인했다. 비서에게 채팅하지 않고 시작할 수 있었지만 Host 관점에서는 사용자 메시지를 자동 제출한 일반 대화다. 이어진 턴과 보고서 경로는 스파이크가 추적하며 새 화면 창에 결과를 여는 동작은 제공하지 않는다.

## 현재 결정과 어긋나는 점

- [ADR-0015](../../docs/adr/0015-shared-host-operations.md)의 Host 공용 작업과 CLI 원칙에 대해 이 스파이크는 실험 HTTP 인터페이스만 추가했다. 공식 플러그인·Core·SDK는 그대로 사용했다.
- [플러그인 계약](../../docs/design/plugin-stage1-v1.md)의 플러그인별 장기 작업 상태 소유는 유지했다. 새 파일은 여러 단계의 흐름 진행을 저장한다. [ADR-0016](../../docs/adr/0016-shared-local-daemon-host.md)의 수명에 따라 프로세스가 꺼지면 트리거도 끝난다. 탐색기용 15초 알림 감시와 별도로 스파이크용 폴더 조회를 넣었다.
- [ADR-0021](../../docs/adr/0021-general-agent-assistant.md)의 일반 비서 권한과 대화는 유지했다. 제품의 작업 접수 진입점 대신 기존 내부 비서 제출 작업을 직접 사용했다. 예시를 실행하는 독립 Host에는 daemon health 프로토콜이 없어서 플러그인 설치는 기존 HTTP 작업으로 했다.

## 추천 결론

호스트를 켜 둔 동안 실행하는 좁은 범위에서 채택을 검토한다. 채택 여부는 소유자가 정한다.

| 소유 영역 | 정식 구현에 필요한 최소 변경 | 지금 막힌 사례 |
| --- | --- | --- |
| Host | 흐름 시작·조회·승인·거절을 공용 작업과 CLI로 제공하고 실행 상태와 폴더 트리거를 Host 수명에 연결 | 기존 탐색기 감시는 갱신용 15초 임대여서 Host가 브라우저 없이 파일 입력을 받아 흐름을 시작할 수 없었다. |
| 플러그인 | 흐름에 연결할 작업의 조회 ID·종료 값·산출물 필드를 공개 출력 계약에 선언 | 회의록 0.4.0의 완료 문서 경로는 스키마만으로 찾을 수 없어 처리 코드를 읽어야 했다. |
| 비서 | 화면 없는 제출의 작업 폴더·승인 정책·대화 및 산출물 귀속을 공식 계약으로 고정 | 첫 폴더 실행은 파일을 쓴 뒤 창을 대상으로 하는 `litzio open`에서 권한을 기다렸다. 실행기는 대화 턴과 미리 지정한 파일 경로를 직접 맞춰야 했다. |

SDK 완료 이벤트, 플러그인끼리의 호출, 공용 플러그인 job 저장소는 이번 경로에 필요 없었다. 화면 없이 설치할 수 있는 플러그인 형태는 후속 선택이다. 현재 필수 화면 파일은 자리표시자로 충족했고 흐름 실행 자체는 그 화면을 사용하지 않았다. daemon이 꺼진 시간의 입력 포착과 작업 재실행은 현재 증거로 채택할 근거가 없다.

# Copilot CLI를 공식 SDK로 연결하는 시험

**결정 보류.** 하나의 CLI를 여러 대화가 공유할 때 느린 대화나 중지 실패를 격리하면서 기존 작업을 이어갈 수 있는지 확인했다. Windows x64에서 SDK 2.0.16과 CLI 1.0.129를 사용했다. 아래 네 가지 재현은 통과했다. 다른 Windows PC에서 대기 시간과 중지 후 상태를 비교한 뒤 채택 여부를 정한다.

| 재현 | 시험판의 동작 | 근거 |
| --- | --- | --- |
| A의 복원이 늦어 B도 실패 | A의 RPC만 만료한다. B는 같은 프로세스에서 답변을 끝낸다. 늦은 A의 결과는 새 질문에 붙이지 않는다. | 가짜 CLI에서 A 복원 1.5초, 제한 1초 |
| 중지 무응답 뒤 다음 전송 거절 | 중지 후 최대 5초에 진행 상태를 해제한다. 확인되지 않은 세션은 분리하고 다음 질문은 새 세션에서 받는다. | 가짜 CLI에서 0.2초로 줄여 무응답과 늦은 본문을 주입했다. 실 CLI는 중지를 확인했다. |
| 사라진 세션에서 반복 실패 | 복원 때 세션이 없으면 새 ID를 대화 색인에 연결하고 이전 내용을 기억하지 못한다고 알린다. 전송 중 실패한 질문은 다시 보내지 않는다. | 삭제한 실 세션의 복원 오류와 가짜 CLI의 다음 전송 성공을 각각 확인했다. |
| 첫 준비 이후 느린 재시작 | SDK 시작과 진단용 버전 확인에 매번 180초를 허용한다. 같은 실행 파일의 준비가 끝났으면 시작 전 버전 조회는 생략한다. | 첫 준비 후 20초 걸리는 Windows cmd 버전 조회와 20초 걸리는 두 번째 연결을 따로 시험했다. |

## 구성과 실행

- `apps/editor/server/copilot-sdk.ts`가 설치된 CLI 한 개를 `RuntimeConnection.forSpawnedStdio`와 `--no-auto-update`로 실행한다. `copilot-sdk-events.ts`는 실제 응답과 다시 읽은 기록을 기존 대화 항목으로 바꾼다. 권한과 작업 폴더, 문서 접근, MCP 토큰, 변경 비교와 되돌리기는 기존 Host가 맡는다.
- 기본값은 SDK다. 같은 빌드의 daemon 시작 전에 `LITZIO_COPILOT_ENGINE=acp`를 주면 Copilot도 기존 ACP를 쓴다. Ollama는 계속 ACP를 쓴다. Codex 연결은 그대로다. ADR-0014와 `docs/design/main-agent-v1.md`의 Copilot ACP 결정과 달라지는 부분이다. 기존 화면의 ACP 표기는 남아 있다.
- Windows에서 exe는 직접 실행한다. npm 설치는 네이티브 실행 파일, Node와 npm-loader 순으로 찾고 일반 cmd와 bat은 명령 해석기로 연다. 기존 검색이 찾지 않는 ps1 단독 설치는 지원하지 않는다. ACP의 토큰 기반 인증을 유지한다. Electron 실행 모드, 공급자·모델 강제 설정과 자동 승인 환경 값은 제거한다. 기존 프록시 예외에 루프백을 더한다. 설정 자동 탐색을 추가로 켜지 않는다.
- 비교 ZIP은 쓰기 가능한 폴더에 전부 푼다. `SDK.cmd`와 `ACP.cmd` 중 하나로 시작하고 전환 전 트레이에서 종료한다. 두 방식은 `trial-data` 아래의 같은 시험용 데이터와 별도 포트를 사용한다. 설치된 앱의 등록과 자동 업데이트를 건너뛴다. CLI 로그인, 설정, 공급자 기록은 CLI가 계속 소유한다. 복사한 시험 파일을 쓴다.
- 빌드는 `pnpm install --frozen-lockfile` 후 `pnpm --filter @litzio/desktop package`로 한다. 일반 win-unpacked 자체는 격리되지 않는다. ZIP은 그 내용을 `app` 아래 놓고 업데이트 설정과 설치 도우미를 제외한다. `app/resources/copilot-trial` 표식과 함께 실행 파일에 `--user-data-dir=<압축을 푼 폴더>\trial-data\profile`을 넘겨야 한다. 설치 파일을 실행하지 않는다.
- 시험은 `pnpm --filter @litzio/editor exec tsx --test test/copilot-sdk.test.ts`로 실행한다. 기존 경로는 PowerShell에서 `$env:LITZIO_COPILOT_ENGINE='acp'` 설정 후 `pnpm --filter @litzio/editor exec tsx --test test/assistant-host.test.ts test/provider-connections.test.ts`로 확인한다. 둘 다 가짜 공급자를 쓴다.

## 수명과 복구

- 생성과 전송 전에 모델과 지원되는 추론 강도를 지정한다. Auto는 medium을 명시하면 실 CLI가 세션 생성을 거절해 추론 강도를 보내지 않는다. 기존 설정에 보이는 medium은 이 경우 호환용 값이다. Agent와 Plan을 제공하고, 수동 권한 콜백에서 기존 폴더 판정과 전체 허용을 적용한다. 사용자의 거절에는 짧은 사유를 보낸다.
- 전송은 immediate를 사용한다. 일반 제어 요청은 45초, 생성·복원 뒤 첫 전송은 MCP 초기화를 감안해 180초까지 기다린다. 중지는 별도 기한으로 처리한다. 차단 경고는 입력 수신 전에도 해당 전송의 오류로 표시한다. 오류 후 5초 내 작업이 이어지면 오류를 거두고, 그 전에 idle이 오면 오류로 끝낸다.
- `assistant.idle` 뒤에도 백그라운드 작업의 권한과 출력을 원래 턴에 귀속하려고 `session.idle`까지 기다린다. 화면에는 답변과 진행 표시가 함께 남고 다음 전송은 막힌다. 실 ACP에서 비동기 셸을 실행하니 14.868초에 첫 본문, 25.808초에 다음 도구, 27.663초에 추가 본문, 29.642초에 완료가 왔다. 무기한 서버는 직접 시험하지 않았다.
- 이벤트가 15분 없을 때 도구 실행 중이거나 승인·질문 대기 중이면 중지하지 않는다. 백그라운드 작업이 있거나 조회할 수 없어도 기다린다. 닫히지 않는 도구나 계속 실패하는 작업 조회는 사용자가 중지해야 할 수 있다.
- 중지하면 해당 세션에 abort를 보내고 실행·대기 중인 작업을 조회해 ID별로 취소한다. 입력 수신 전 중지라면 해당 user.message에서 중지를 다시 보낸다. 종료 확인을 못 하면 이전 명령이 계속될 수 있다. 결과를 먼저 확인해야 한다. 임의의 PID를 종료하지 않는다.
- 자식 종료와 표준 입출력 단절은 직접 감지한다. 끊어진 연결의 진행 중 턴은 실패시키고 다음 전송에서 재연결한다. 대체 세션으로 바뀐 경우 이전 기록은 새 세션으로 복사되지 않는다. 다시 열면 새 세션 기록만 복원된다. 대체 ID가 있는 대화는 기존 ACP에서 열거나 기존 공급자 로그 검증으로 연결하지 않는다.
- 진단은 daemon 로그에서 `assistant sdk stage=`의 단계, 결과, 경과 시간과 기존 턴 진단을 함께 본다. 자식 stderr는 전달하지 않는다. 기존 daemon 시작 IPC 오류 처리는 SDK의 임의 stderr 쓰기를 보호하지 않는다.

## 검증과 한계

- 실제 Auto 메시지 8회 중 SDK 7회, ACP 1회다. Host에서 스트리밍과 사용량, 본문 중지와 같은 대화 재전송, 승인 후 명령, Host MCP 질문과 응답, ACP 대화의 도구·답변 복원과 기억 확인, 파일 변경·비교·되돌리기를 확인했다. SDK 기록도 재시작 후 읽었다. 모의 프록시는 외부 접속까지 차단하면 모델 목록에서 실패했고 외부 서비스 통신을 허용한 뒤 루프백 프록시 유입은 0건이었다.
- 추가 변경은 모델 호출 없이 검사했다. 격리한 CLI 설정에 닿지 않는 HTTP MCP를 등록했다. 세션 생성 144ms, 권한 2ms, 모드 1ms, 모델 1477ms, MCP 목록 30133ms였다. 첫 전송이 45초를 넘는 상황은 가짜 CLI로만 확인했다. 실 CLI의 도구 RPC로 비동기 PowerShell과 Node 자식·손자를 실행하고 tasks.cancel 후 세 PID 모두 종료된 것을 확인했다. 다른 셸이나 분리된 프로세스까지 보장하지 않는다.
- 실제 SDK와 가짜 stdio CLI 13개, 기존 비서·공급자 102개, Desktop 단위 시험 151개 및 두 패키지 타입 검사를 통과했다. 기존 `Copilot late session load cannot trap explicit resume on an already loaded session`은 공유 ACP 종료 때문에 B도 실패한다고 단언한다. 그대로 유지하고 SDK의 반대 결과는 `SDK slow restore cannot stop the other conversation or reuse a late result`에서 확인한다. stderr를 닫은 별도 실행과 연 실행에서 모두 정상 종료했고 합성 stderr 내용은 전달되지 않았다.
- 첫 중지 무시, 중지 무응답, 재시도, 정책 차단, 사용자 거절, 백그라운드 승인과 중지 후 같은 세션 유지, 프로세스 강제 종료, 늦은 이벤트와 버전 불일치는 가짜 CLI로 확인했다. WebSocket 비활성 환경 값이 자식에게 전달되는 것도 확인했다. 실제 네트워크 전환, 유료 모델과 추론 선택, 이미지, 복잡한 하위 에이전트, 설치 방식별 정책, 장시간 절전과 다른 Windows PC는 미검증이다.
- 최종 ZIP을 새 폴더에 풀어 SDK와 ACP 순으로 실행했다. 두 창의 응답과 별도 daemon의 부모 PID, 데이터 경로, 업데이트 비활성화, 관련 사용자 레지스트리 표본 불변, 종료와 인스턴스 기록 제거를 확인했다. SDK에서 모델 목록 조회와 Copilot 자식 종료도 확인했다. ZIP에서 메시지를 보내거나 설치된 앱과의 동시 실행을 시험하지 않았다.
- ZIP 564개 항목과 내부 app.asar 파일 497개, npm.tar.gz 항목 2,437개를 검사했다. 플랫폼별 SDK, OneAuth, koffi 파일은 없었다. 재배포 권리 전체를 검토한 것은 아니다.
- SDK와 함께 lossless-json 4.3.3, vscode-jsonrpc 10.0.0을 추가했다. zod 4.6.7은 기존 버전을 공유한다. 세 패키지의 설치 파일 합은 6,111,576바이트다. CLI 번들의 모듈 경계 주석 기준으로 세 패키지 코드는 약 1.15MB다. 전체 빌드 전후 차이는 측정하지 않았다. 플랫폼 런타임과 koffi는 제외했다. 잠금 파일 재생성 때 기존에 해석되지 않던 ProseMirror 참조도 바뀌었다. 정식 구현 전에 분리해 검토한다.

## 출처와 추천

- [Microsoft Copilot SDK](https://github.com/microsoft/copilot-sdk) 2.0.16의 ESM 배포본을 패치했다. MIT, Copyright GitHub, Inc. 고지문은 `scripts/licenses/microsoft-copilot-sdk-2.0.16.txt`에 있다. 자식 관찰, stderr 전달 억제, 프로세스 내부 런타임 제외가 목적이다.
- T3 Code `packages/provider-copilot/src/server`의 adapter, sdk, requests 등과 해당 프로젝트 SDK 패치(MIT, T3 Tools Inc.), VS Code의 copilotAgent와 copilotAgentSession(MIT, Microsoft)을 동작 비교에 참고했다. 연결 소유, 이른 중지 재전달, 오류 유예와 작업 취소를 이 Host에 맞춰 구현했다.
- 다른 Windows PC에서 장시간 대기 후 시작, 동시 대화, 중지 후 남은 프로세스, 권한과 기존 대화 복원을 우선 비교한다. 채택 시 SDK 패치와 실험적 RPC 호환성, CLI 설치 후보, 대체 세션의 기록과 로그 연결, 백그라운드 작업 중 다음 전송 정책을 결정한다. 이 브랜치는 병합하지 않고 새 이슈에서 main 기준으로 다시 구현한다.

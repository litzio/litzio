# 비서: 현재 동작 계약

- Status: Implemented
- Last verified: 2026-12-30 — 모의 Copilot·Ollama SDK와 Copilot ACP로 파일 권한을, 모의 Copilot SDK와 격리 Host의 Copilot Auto로 셸 승인을 확인했다. 격리 Host의 Copilot Auto에서 업무 흐름의 스킬 읽기와 요약 저장, 제작 스킬 참조 파일의 전체 출력, 셸 승인 대기를 확인했다. Copilot CLI 1.0.129의 파일 이름 검색과 내용 검색이 모두 폴더 읽기로 요청되어 승인 카드 없이 끝나는지 확인했다. 격리 Host의 Codex와 Copilot이 이름을 말하지 않은 요청에서 플러그인 스킬을 찾아 읽고, Copilot의 `skill` 도구가 두 제한 권한에서 승인 카드 없이 끝나는지 확인했다. Ollama는 새 세션의 스킬 목록만 확인했다.
- Authority: [ADR-0021](../adr/0021-general-agent-assistant.md), [ADR-0014](../adr/0014-main-agent-app-server.md), [ADR-0017](../adr/0017-bundled-client-and-official-ai.md).

- Scope: 대상 Host의 Codex·GitHub Copilot·Ollama 연결, 설정과 대화. 플러그인의 세부는 화면 코드·실행 계약을 따른다.

## 역할과 운영 원칙

비서는 사용자가 말·파일 참조로 가리킨 대상을 다루는 범용 에이전트이며, 사람과는 리치오 안에서 소통한다.
운영 방향과 이유는 [ADR-0021의 여섯 결정](../adr/0021-general-agent-assistant.md#결정과-이유)을 따른다.
아래의 ‘현재 동작’은 코드·지시문을 요약한 것이며, 각각을 새 소유자 결정으로 승인했다는 뜻이 아니다.

## 유지하는 규칙

### 사용자가 고르는 설정

1. **승인된 결정:** 비서는 AI 권한·공급자·모델을 스스로 바꾸지 못한다.
   실행 범위와 사용할 AI는 사용자가 고르게 한다.
2. **승인된 결정:** 제한 권한의 전용 Host 도구는 [업무 흐름의 Markdown 원본 읽기](workflows-v1.md#비서)를 제외하고 그 턴의 폴더 밖을 거절한다. 읽기 전용에서는 생성·이미지 가져오기를 거절한다. 전체 접근에서도 Host Roots는 지킨다.
   공급자 셸의 승인과 별개로 대상 Host의 파일 경계를 보존한다.
3. **승인된 결정:** Copilot 모드는 Agent·Plan만 선택한다. Autopilot·Allow All·Auto Accept는 별도 모드로 제공하지 않는다.
   전체 접근 여부를 권한 설정 한 곳에서 고르게 한다.

위 세 결정은 [#1565](https://github.com/litzio/litzio/issues/1565)의 문서 정리 범위에서 2026-11-13 소유자가 유지를 승인했다.
이하 4~31는 현재 동작이며, 기존 ADR의 결정은 해당 링크가 권위를 갖는다.

### 문서 작업과 복구

4. 기존 문서는 원본을 바로 고치고 `litzio check <file> --format json`으로 검사한다.
   잘못된 문서 저장을 발견하고 수정하기 위해서다([ADR-0021](../adr/0021-general-agent-assistant.md)).
   다른 사람의 저장소 파일을 고친 경우 쓰기 CLI 영수증의 `normalizedLineCount`를 사용자에게 알린다.
   Windows 제한 실행에서 PowerShell의 .NET 메서드가 ConstrainedLanguage로 거절되면 공급자 패치 또는 허용된 폴더의 UTF-8 cmdlet·Node 쓰기로 계속하도록 안내한다. 읽기 전용·접근 거절은 유지하고 PC 정책은 변경하지 않는다.
5. 대화에는 활성 문서의 저장된 경로만 전달하고 미저장 본문은 보내지 않으며, 저장본을 사용한다고 알린다.
   화면의 편집본과 디스크 내용을 혼동하지 않게 한다.
6. 임시 산출물은 앱 데이터의 비서 작업 폴더에 두고, 열린 폴더에서 일하기 전에 그 폴더의 지시 파일을 읽는다.
   사용자 폴더에 임시 파일이 쌓이는 것을 줄이고 해당 작업 지침을 따른다.
7. 추가 제약은 구체적 위험·정상 작업 영향·대체 경로를 설명하며, 되돌릴 수 있는 작업은 수행 방법을 먼저 찾는다.
   과도한 제한으로 작업이 막히는 것을 줄인다([저장소 원칙](../../AGENTS.md#working-principles)).
8. 새 사용자 기능은 Host 공용 작업과 CLI를 함께 제공하고 문서 의미를 인터페이스마다 복제하지 않는다.
   같은 작업의 의미를 공유한다([ADR-0015](../adr/0015-shared-host-operations.md)). 비서 전용 도구 기준은 ADR-0021을 따른다.
9. Host 실패나 불확실한 쓰기는 로컬 재실행으로 바꾸지 않고 기존 요청의 상태·결과부터 조회한다.
   결과를 모르는 쓰기의 중복 실행을 막는다. 상태 미발견은 쓰기가 없었다는 증거가 아니다.
10. 입력 오류는 고치고 충돌은 최신 상태를 다시 읽어 분석하며, 안전한 읽기·입력 수정·충돌 복구에 추가 허락을 묻지 않는다.
    문서 생성과 그림 가져오기의 복구 응답이 `list_documents`를 안내하면 대상 문서가 속한 폴더의 절대 경로를 전달한다. 그림 가져오기는 원본 그림 경로도 확인하도록 안내한다.
    해결 가능한 오류 때문에 작업이 멈추는 것을 줄인다.
11. 도구 성공·요청 접수·화면 렌더·실제 적용을 구분하고 확인하지 못한 결과를 성공이라고 말하지 않는다.
    사람이 결과와 남은 작업을 판단할 수 있게 한다.

### 공급자와 실행 소유권

12. 공급자가 없거나 선택 모델을 쓸 수 없으면 이유를 알리고 다른 공급자로 몰래 바꾸지 않는다.
    사용자의 실행 선택을 보존한다.
13. Codex 최소 버전은 0.141.0이며 필요한 프로토콜 계약이 바뀔 때만 올린다.
    사용 중인 app-server 계약을 갖춘 버전을 기준으로 한다([ADR-0014](../adr/0014-main-agent-app-server.md)).
14. 기존 Codex 로그인·설정·지시문·세션을 재사용하고 별도 홈이나 사용자 설정 사본을 만들지 않는다.
    평소 Codex 사용과의 연속성을 유지한다([ADR-0014](../adr/0014-main-agent-app-server.md)).
15. Host가 공급자 프로세스를 소유하고 비서는 daemon 수명을 따른다. 창을 닫아도 작업을 중단하거나 요청을 자동 재실행하지 않는다.
    화면 수명과 실행 수명을 혼동하지 않게 한다.
16. 대화·첨부는 시작한 연결의 client에 고정하며 다른 연결로 자동 전환하지 않는다.
    다른 연결에서 작업되는 것을 막는다.
17. 오래된 턴의 도구 호출은 거절하고 턴 완료·취소·연결 종료 때 실행 권한을 회수한다.
    이전 요청의 권한이 다음 작업에 남지 않게 한다.

### 질문과 접수

18. 필요한 공급자 실행 승인은 카드로 전달하고 조직 정책 거부를 셸로 우회하지 않는다.
    권한 요청과 단순 대화 질문을 구분한다.
19. 비동기 질문은 턴 종료 뒤에도 남고 답은 연결된 후속 사용자 메시지로 한 번 전달한다.
    턴이 끝났다는 이유로 사람의 답이 사라지지 않게 한다.
20. 공급자를 기다리게 하는 질문·승인 콜백은 턴·연결 종료 때 만료하고 비밀 답은 기록에서 가리며 디스크에서 콜백을 복원하지 않는다.
    끝난 요청에 답을 전달하거나 비밀 입력을 기록에 노출하지 않게 한다.
21. 메시지 접수 결과가 불확실하면 먼저 조회하고 확인되지 않으면 사람이 새로 보내기를 선택한다.
    재시작 뒤에도 같은 메시지를 자동 중복 실행하지 않게 한다.

### 생성과 되돌리기

22. 새 문서는 기존 파일을 덮어쓰지 않으며 실패 시 중간 파일을 남기지 않는다.
    `create_document`는 쓰기가 허용된 기존 경로에서 생성 인수와 연산을 해석하기 전에 충돌을 반환하고 기존 파일 편집 방법을 안내한다. 실제 저장은 배타 생성으로 처리한다.
    생성 때문에 기존 데이터나 빈 문서가 남는 일을 막는다.
23. 기존 파일 되돌리기는 diff를 선언 위치에서 정확히 대조하며 현재 파일이 마지막 비서 결과와 같을 때만 복원한다.
    변경을 기록할 때 전체 접근은 Host의 파일 정책을 따르고, ‘즐겨찾기 폴더만’과 ‘읽기 전용’은 해당 턴의 폴더 범위도 확인한다.
    변경 보기는 턴 직전 내용과 현재 디스크 파일을 비교한다. 되돌리기는 미저장 편집·복구 기록이 있으면 확인을 받고, 저장 직전에 revision을 다시 검사한다.
    되돌리기가 끝나면 확인 당시와 일치하는 복구 사본만 지운다. 응답을 기다리는 동안 다른 창에서 갱신한 사본은 남긴다.

### 플러그인

제작 전 열린 자료를 먼저 확인하고 입력(종류·위치·예시), 출력(화면·문서·파일), 완료 기준, 외부 서비스 주소·인증·계약, 반복 사용 중 빠진 조건만 쉬운 말·예시·선택지로 묻는다. 공용 질문 카드는 여러 질문, 질문별 단일 선택 또는 자유 입력을 지원하며 다중 선택은 없다. 카드가 없는 연결은 메시지로 묻는다. 이미 받은 조건이나 직접 확인할 수 있는 사실은 다시 묻지 않는다. 여러 업무는 파일로 이어지는 작은 플러그인 안을 제시한다. 복잡한 제작은 입력·출력·화면·단계·확인 방법을 리치오 계획 문서로 먼저 남기고 사용자 수정본을 읽어 반영한다. 조건이 충분하면 확인 없이 설계·제작하며 조건이 명확한 화면 하나에는 계획 문서를 강요하지 않는다. 제작 후 가정을 짧게 알린다. 이는 제작 지침이며 전용 제작 화면·API는 없다. 비서 지시문은 플러그인을 만들거나 고치기 전에 [제작 스킬](#제작-스킬)의 진입 파일과 필요한 참조를 읽게 한다. 화면의 작업 결과·입력 오류·대상 상태는 [피드백의 세 자리](plugin-screens-v1.md#피드백의-세-자리-2206)를 따른다. 실제 준수 여부는 [제작 시험](../reviews/plugin-screen-code-1592.md)의 범위를 따른다.

로컬 소스 폴더에서 설치할 때도 제작 스킬을 먼저 읽는다. 배포처나 GitHub의 배포본을 그대로 설치할 때는 화면을 확인하거나 소스를 수정하지 않고 설치 결과만 알린다.

비서가 만들거나 고친 플러그인 또는 로컬 소스 폴더에서 설치한 플러그인에만 다음 절차를 적용한다. 화면이 있으면 설치 직후 현재 메시지의 제출 ID로 [`plugins check-screen --capture`](http-host-v1.md#plugin-screen-check-2546)를 실행한다. 오류와 비서 작업 폴더의 PNG를 직접 확인하고 문제를 고친 뒤 다시 설치해 확인한다. 그림에는 화면에 표시된 자료가 포함되며 AI 공급자에게 전달될 수 있다. 열림·오류·현재 테마에서 실제로 본 모습과 시험하지 않은 클릭·입력·다른 테마를 구분하고, 명령 실패나 캡처 불가 시 이유를 알린다.

27. 플러그인 관리·공개 작업은 선언된 범위와 권한으로 수행하고 활동을 남긴다. 불확실한 쓰기를 자동 재실행하지 않는다.
    외부 쓰기와 중복 실행을 통제한다([플러그인 실행 계약](plugin-stage1-v1.md)).
28. 플러그인 비밀 값은 도구 입력·문서·대화·활동에 넣거나 읽지 않고 전용 secret 설정 경로로 전달하도록 안내한다.
    자격 증명이 공급자와 기록에 노출되지 않게 한다.

플러그인 제작·등록·신뢰·reload는 플러그인 1단계 계약을 따른다. 정적 validate 성공은 실제 호출 성공을 뜻하지 않는다.
읽기 전용에서도 선언된 조회는 가능하지만 쓰기 거부를 셸로 우회하지 않는다.

### 언어와 입력

29. 답변은 사용자 메시지 언어로, 문서는 별도 요청이 없으면 대상 문서 언어로 쓴다. 기본 언어는 대화 없는 작업에만 쓴다.
    사람이 사용할 언어와 결과를 맞춘다.
30. 첨부·제출은 실제 요청 바이트와 공급자·모델의 한도를 따르며 단순 파일 개수로 막지 않는다.
    큰 요청의 실패를 다루면서 정상 첨부를 불필요하게 제한하지 않는다.
31. 설정·생성 입력의 알 수 없는 옵션, 함께 쓸 수 없는 작성 방식, 유효하지 않은 문서는 거절한다.
    틀린 입력을 성공으로 오인하거나 잘못된 문서를 저장하지 않게 한다.

## 권한 모드

저장된 값이 없으면 전체 접근이 기본값이다. 가운데 단계 `opened-folders`의 화면 이름은 대화·설정에서 ‘즐겨찾기 폴더만’(Favorite folders only), [업무 흐름](workflows-v1.md)에서 ‘지정 폴더만’(Specified folders only)이다. 사용자 문서는 그 턴의 폴더(대화는 탐색기에 연 즐겨찾기 폴더, 흐름은 단계의 `folders`)에만 쓰기를 기본 허용한다. 업무 흐름의 Markdown 원본을 제외하면 읽기 범위는 읽기 전용과 같다. 대화 [1440px 전](assets/assistant-scope-labels-2662/before-chat-help-1440-light-ko.png) · [후](assets/assistant-scope-labels-2662/after-chat-help-1440-light-ko.png)([선택 메뉴](assets/assistant-scope-labels-2662/after-chat-menu-1440-dark-ko.png)), 설정 [전](assets/assistant-scope-labels-2662/before-settings-1440-light-ko.png) · [후](assets/assistant-scope-labels-2662/after-settings-1440-light-ko.png), 업무 흐름 [전](assets/assistant-scope-labels-2662/before-workflow-1440-light-ko.png) · [후](assets/assistant-scope-labels-2662/after-workflow-1440-light-ko.png). 사용자가 다음 턴의 권한을 고르고, Codex 실행 중 추가 메시지는 해당 턴의 권한을 유지한다.
아래는 현재 매핑이며, 공급자의 승인·조직 정책까지 동일한 격리라고 뜻하지 않는다.

| 권한 | Codex | Copilot·Ollama | 전용 Host 도구 |
| --- | --- | --- | --- |
| 읽기 전용 | 사용자 파일을 고치지 않는다. Windows에서는 비서 전용 임시 폴더에만 쓰기를 허용할 수 있다. 네트워크 제한 요청, `on-request` 승인 | 그 턴의 폴더와 Host Roots 양쪽에 속한 문서 및 비서 전용 폴더의 읽기·검색 자동 허용. 쓰기는 승인 카드. 셸은 대화 단위 허용 가능 | 제한 폴더 안 조회. 생성·이미지 가져오기 거절 |
| 즐겨찾기 폴더만 | `workspaceWrite`, 그 턴의 폴더와 플러그인 제작 경로를 writableRoots로 전달, 네트워크 켜짐, OS 임시 폴더(`TMPDIR`·Windows `TEMP`) 쓰기 허용·`/tmp` 쓰기 예외 끔, `on-request` 승인 | 읽기 전용과 같은 범위의 파일 작업(비서 작업 폴더의 `.agents` 쓰기 제외)과 경로 없는 fetch 자동 허용. 셸은 대화 단위 허용 가능 | 그 턴의 폴더와 Host Roots 안에서 작업. 업무 흐름의 지정 Markdown 원본은 `read_document`로도 읽을 수 있음 |
| 전체 접근 | `dangerFullAccess`, `never` 승인 | ACP에서 지원 시 `allow_all=on`, 도구·경로·네트워크 요청 자동 승인 | 열린 폴더 제한 없이 선택 Host의 파일 정책 적용 |

GitHub Copilot과 Ollama는 두 제한 권한에서 SDK와 ACP 모두 비서 작업 폴더와 플러그인 제작 폴더를 비서 전용 폴더로 취급한다. 읽기와 검색은 실제로 존재하는 파일과 폴더에 허용한다. SDK의 폴더 읽기(`read`)도 같다. 즐겨찾기 폴더만에서는 비서 전용 폴더에 파일을 만들거나 고치고 지우거나 옮길 수 있다. 새 파일의 부모 폴더가 아직 없어도 된다. 비서 작업 폴더의 `.agents`와 그 아래 쓰기는 승인 카드를 연다.

한 요청에 문서와 비서 전용 폴더의 경로가 섞여도 위치마다 허용 범위 안이면 자동 승인한다. 공급자가 알려 준 실제 경로(`resolvedPath`)도 검사한다. 위치를 알 수 없거나 하나라도 범위 밖이면 승인 카드를 연다. `..`가 든 경로, 폴더 밖으로 나가는 심볼릭 링크·정션, 링크로 바뀐 제작 폴더도 마찬가지다. Windows의 짧은 이름(8.3)이나 `\\?\` 경로는 범위 안에서도 카드가 뜰 수 있다.

셸(`execute`) 카드에서 ‘이번 세션 동안 허용’을 고르면 Host는 같은 대화의 다음 셸 요청부터 자동 승인한다. **Copilot 셸에는 폴더 제한이 없으므로 이 허용은 Host PC 전체에 적용된다.** 허용은 Host 메모리에만 두고 다른 대화나 업무 흐름 실행에 넘기지 않는다. Host를 다시 시작하거나 다음 턴의 권한 모드를 바꾸면 풀린다. 공급자가 사람의 확인을 요구하거나 샌드박스 우회를 요청하면 이미 허용한 대화에서도 승인 카드를 열고 Host의 세션 허용 선택지를 제공하지 않는다. ACP가 `allow_always`를 제공하면 공급자 선택지만 사용하며 그 선택은 공급자가 처리한다.

셸 승인 카드 · [1440px 밝음 전](assets/assistant-approvals-2994/before-1440-light-ko.png) · [후](assets/assistant-approvals-2994/after-1440-light-ko.png) · [어두움 전](assets/assistant-approvals-2994/before-1440-dark-ko.png) · [후](assets/assistant-approvals-2994/after-1440-dark-ko.png) · [1920px](assets/assistant-approvals-2994/after-1920-light-ko.png)

Windows에서 PowerShell이 임시 폴더에 쓰지 못하면 ConstrainedLanguage로 시작해 Codex가 셸 출력을 UTF-8로 바꾸지 못하고 한국어가 깨질 수 있다. 읽기 전용에서는 Host가 비서 작업 폴더 아래 `read-only-tmp`를 만들어 재사용한다. Host는 이 폴더의 내용을 자동으로 지우지 않는다. Codex CLI 0.180.0 이상에서 Host는 쓰기 허용 경로가 `read-only-tmp` 하나인 권한 프로필을 확인하고 스레드 설정에서 `TEMP`와 `TMP`를 이 폴더로 지정한다. MXC에서는 명령 안의 `TEMP`가 명령마다 새로 생기는 별도 임시 폴더를 가리킨다. 이 폴더와 그 안의 파일은 명령이 끝나면 사라진다. 다음 명령에서 다시 쓸 파일은 `read-only-tmp` 경로를 직접 지정해 저장한다. 첫 턴이 접수된 뒤 읽기 전용과 다른 권한 사이를 오갈 때는 같은 대화를 다시 불러와 셸 환경을 바꾼다. 아직 접수된 턴이 없으면 다시 열지 않고 현재 스레드에 선택한 권한으로 전송한다. 즐겨찾기 폴더만은 OS 임시 폴더 쓰기를 허용한다.

Windows의 읽기 전용 프로필에서는 [MXC](https://learn.chatgpt.com/docs/windows/windows-sandbox)와 네트워크 프록시를 함께 쓸 수 있을 때 로컬 주소 연결을 허용한다. Host는 app-server를 `codex.exe`로 실행하는 설치에서만 MXC를 시도한다. npm이 만든 `codex.cmd`로 실행하면 네트워크를 끈 전용 임시 폴더 프로필을 요청한다. Host는 같은 `codex.exe`와 권한 프로필로 MXC에서 짧은 명령을 실행해 프록시 환경 변수를 확인한다. 결과는 그 연결에서만 재사용한다. 읽기 전용 스레드에만 `features.prefer_mxc`와 `features.network_proxy`를 지정하고, 턴을 보내기 전에 두 기능과 프로필이 적용됐는지 확인한다. Host는 `allow_local_binding`을 켜고 외부 도메인은 허용하지 않는다. 단, 사용자가 Codex 규칙에 직접 저장한 호스트 허용은 읽기 전용 웹 요청에도 적용된다. 프록시가 웹 요청을 차단하면 Codex가 그 명령을 종료하므로 명령의 뒤 단계는 실행되지 않는다. 외부 직접 TCP 연결은 막히고 로컬 Host를 통한 시계열 조회와 `litzio open`은 동작한다. MXC에서는 셸 명령이 끝날 때 그 명령이 띄운 프로그램도 종료된다. Host가 받은 문서 열기 요청은 유지된다.

사용자나 조직이 두 기능 중 하나 또는 MXC를 껐거나, 별도 프록시 설정이나 조직의 네트워크 규칙이 있거나, 위 확인에 실패하면 네트워크를 끈 전용 임시 폴더 프로필을 요청한다. 사용자 설정 파일은 바꾸지 않으며 MXC를 쓸 수 없을 때의 샌드박스는 Codex의 `windows.sandbox` 설정을 따른다. 다른 OS나 이전 버전, 임시 폴더가 링크이거나 경로를 확인하지 못한 경우, 전용 프로필까지 확인하지 못했거나 Codex가 실행 전에 해당 설정을 명시적으로 거절한 경우에는 네트워크를 끈 `readOnly`를 쓴다. Windows `unelevated`는 환경 변수로 네트워크를 제한하므로 직접 여는 TCP 연결이나 프록시를 따르지 않는 웹 요청은 성공할 수 있다.

즐겨찾기 폴더만과 전체 접근에는 Host가 이 두 기능을 지정하지 않는다. 단, 새 읽기 전용 대화에서 첫 전송이 접수 전에 거절되고 같은 대화의 권한을 바꿔 보내면 첫 접수 턴에 프록시가 남아 외부 연결이 막힐 수 있다. 다음 턴부터는 같은 대화를 다시 열어 선택한 권한의 셸 환경을 적용한다.

ACP에서 Copilot·Ollama가 세션별 `allow_all`을 지원하면 전체 접근은 `allow_all=on`, 제한 모드는 `allow_all=off`다. 권한만 바꿔도 프로세스는 유지하며, 다음 전송부터 그 세션과 Host의 해당 턴에만 적용한다. 셸 금지 실행 플래그는 없다. Copilot에는 OS sandbox가 없고 상속한 사전 승인이 승인 요청을 생략할 수 있다.
Codex 조직 정책이 전체 접근을 명시적으로 거부하면 실행 전 `turn/start` 거절에 한해 즐겨찾기 폴더만으로 한 번 낮춘다. 대화에서는 남은 폴더를 다시 확인해 위치 후보·쓰기 범위·Host 도구에 함께 적용한다. 제한 권한으로 첨부를 다시 검사하고 범위 밖이면 턴을 시작하지 않고 제출을 거절한다. 전송 실패·실행 오류는 재실행하지 않는다.
전용 Host 도구의 거부를 공급자 승인으로 해제하는 별도 권한 상태는 없다.

Host 실행기가 [업무 흐름의 비서 단계](workflows-v1.md#비서)를 새로 제출할 때만, 적용 권한이 `opened-folders`이면 `references`에 지정한 폴더 밖 Markdown 파일을 첨부할 수 있다. 권한을 낮춰 다시 검사할 때도 같은 규칙을 적용한다. `read_document`는 그 턴에만 검증한 경로를 다시 확인해 읽는다. 클라이언트가 보낸 흐름 정보와 저장된 대화의 흐름 표시는 권한을 부여하지 않는다. 공급자 자체 도구의 자동 승인 범위는 그대로다.

## 화면과 인터페이스의 최소 경계

정확한 route·필드·공급자 프로토콜은 [Host 구성](../../apps/editor/server/assistant-host.ts)과
[대화 구현](../../apps/editor/server/assistant-conversations.ts), [중립 타입](../../apps/editor/shared/assistant.ts)이 근거다.
여기서는 다른 화면·문서가 의존하는 동작만 남긴다.

대화 구현의 메모리 상태(conversations·submissions·pending·scopes·loaded와 질문 응답·검증·취소·파일 변경 Map)는 AssistantConversations가 소유한다. 상태를 바꾸는 공급자 이벤트 처리·전송·재개·질문·중단도 같은 소유자에 둔다. [공급자 항목 변환](../../apps/editor/server/assistant-provider-items.ts)은 상태 없는 값 해석, [표시 투영](../../apps/editor/server/assistant-conversation-display.ts)은 화면에 보낼 결과의 축약, [참조 검증](../../apps/editor/server/assistant-references.ts)은 첨부 소유권·열린 폴더·Host Roots 검사, [metadata index](../../apps/editor/server/assistant-conversation-index.ts)는 conversations.json의 읽기·검증·저장·항목 제자리 변경·삭제를 소유한다. [AssistantAttachments](../../apps/editor/server/assistant-attachments.ts)는 실제 첨부 파일과 메모리의 첨부 소유 관계를 관리한다. 색인에는 보관 시각 `archivedAt`과 Copilot 세션 목록 `copilotSessions`를 선택적으로 기록하고, 공개 진입점은 기존 대화 작업에 `rename`·`archive`·`unarchive` action을 더한다. 재개는 공급자 응답을 기다리는 동안 바뀐 제목·보관 값을 index에서 다시 읽어 반영한다.

### 연결과 설정

loopback(127.* 또는 ::1) HTTP Host는 listen을 완료한 자신의 정규화된 origin을 비서 child의 `LITZIO_HOST_ORIGIN`으로 전달한다. 같은 PC daemon과 독립 실행 HTTP Host에 공통으로 적용하며 부모 환경의 주소는 상속하지 않는다. provider 재연결도 같은 Host 소유 연결의 origin을 사용하고 기존 대화는 그 연결을 재사용한다. 비서는 CLI의 `--host`에 이 값을 명시하며, 값이 없으면 주소가 없다고 보고하고 중단한다. 자동 탐색·기본값·다른 Host fallback은 없다. CLI shim의 PATH 전달과 대상 주소 전달은 별개다. 이 내부 환경 변수는 기존 LITZIO_* 계약처럼 배포 브랜드에 따라 이름을 바꾸지 않는다.

비서 CLI의 자동 주소 전달은 기존 HTTP 허용 목록을 바꾸지 않는다. non-loopback·wildcard·IPv4-mapped IPv6 bind에는 주소를 전달하지 않는다. 이 개발/검사용 구성에서는 자동 주소를 필요로 하는 비서의 Host 대상 CLI 호출만 주소 없음으로 분명히 실패하며, public-origin이나 다른 loopback 주소를 추측하지 않는다. 수동으로 명시한 CLI --host와 기존 HTTP 허용 판정은 유지한다.

AI 공급자는 Codex·GitHub Copilot·Ollama 셋이고 사용자가 대화마다 고른다. [기본 연결](../../apps/editor/shared/assistant.ts)은 Codex가 `codex app-server`, GitHub Copilot과 Ollama가 공식 `@microsoft/copilot-sdk` 2.0.16이다. Host는 쓰는 공급자만 시작한다. GitHub Copilot과 Ollama는 [SDK 연결](../../apps/editor/server/copilot-sdk.ts)의 `RuntimeConnection.forSpawnedStdio`로 사용자가 설치한 Copilot CLI를 공급자별로 하나씩 띄워 공유한다. SDK의 내장 CLI·프로세스 내부 런타임은 쓰지 않는다. 화면과 설정에는 연결 방식 선택이 없다. Host 시작 전에 `LITZIO_COPILOT_ENGINE=acp`를 지정하면 GitHub Copilot이, `LITZIO_OLLAMA_ENGINE=acp`를 지정하면 Ollama가 각각 `copilot --acp`를 쓴다.
Host는 실행 파일(`codex`·`copilot`)을 진단·실행할 때마다 daemon 프로세스의 PATH, Windows에 저장된 시스템·사용자 PATH(`%VAR%` 확장), winget 링크 폴더(`%LOCALAPPDATA%\Microsoft\WinGet\Links`) 순서로 찾는다. daemon이 시작된 뒤 설치한 CLI도 리치오를 다시 시작하지 않고 다시 진단만으로 찾는다. VS Code가 PATH에 넣는 Copilot 실행기(`bin\copilot-shim\copilot.exe`)는 자기가 찾은 Copilot CLI를 대신 실행할 뿐이므로, 세 곳 어디에도 다른 후보가 없을 때만 고른다. 이 실행기는 터미널 없이 쓸 수 있는 CLI가 없으면 종료 코드 127, `CopilotCliCommand` 정책이 명령을 껐으면 10으로 끝난다(microsoft/vscode `copilot_shim/REQUIREMENTS.md`). 버전을 답하면 그 실행기를 CLI로 쓴다.

찾은 파일이 실행되지 않으면 다음 후보를 쓴다. 진단은 후보를 순서대로 `--version`으로 확인하고, 시간 제한(기본 5초, SDK 방식의 GitHub Copilot·Ollama 진단은 180초, [Copilot CLI의 첫 실행](#첫-실행과-설치로그인-뒤-확인)은 더 길다) 전에 실패로 끝났거나 실행 자체가 안 됐거나 버전 번호 없이 끝난 파일(패키지나 Node.js가 지워진 npm `copilot.cmd`, 설치 여부를 묻는 이전 VS Code `copilot.bat` 등)은 손상으로 판정하고 다음 후보로 넘어간다. `--version`은 표준 입력을 닫고 실행하므로 입력을 묻는 파일도 기다리지 않고 끝난다. 시간 제한을 넘긴 파일은 손상이 아니라 늦은 것이며 다음 후보로 넘어가지 않는다. 로그인 필요·네트워크 오류처럼 CLI가 실행된 뒤의 실패도 손상이 아니다. 대화 연결은 Copilot CLI의 첫 실행이 끝난 뒤에는 첫 후보를 확인 없이 바로 띄우고, 준비되기 전에 끝났을 때만 그 파일의 `--version`으로 손상인지 확인해 다음 후보를 띄운다. Codex는 연결마다 하는 버전 확인으로 같은 판정을 한다. 따라서 정상 CLI를 쓰는 사용자의 선택 순서는 그대로이고, 더 실행하는 프로세스는 Copilot CLI 첫 실행의 `--version` 한 번이다. 손상으로 판정한 파일은 daemon 메모리에만 기억하고 저장하지 않으며, 진단·설치·다시 진단할 때마다 모든 후보를 다시 판정하므로 사용자가 고친 파일은 다시 쓴다. 찾기·대화 연결·진단·설치·업데이트·로그인·터미널 로그인은 이 기억을 함께 써 같은 파일을 쓰며, Ollama도 같은 Copilot CLI를 쓴다. Host는 사용자의 PATH와 기존 설치 파일을 바꾸거나 지우지 않는다.

진단 결과는 쓸 CLI가 없을 때 그 이유를 `updateUnavailable`로 보고한다. 후보가 없거나 실행기만 127로 끝나면 `missing`(설치 안 됨), 찾은 파일이 모두 손상이면(실행기가 127로 끝나는 경우 포함) `broken`(설치가 손상됨, 위치는 처음 손상된 파일), 실행기가 10으로 끝나면 `policy`(정책으로 차단됨), 버전 확인이 시간 제한을 넘기면 `slow`(응답 지연)이며, 이때는 새 버전을 확인하지 않는다. Windows Host는 `missing`과 `broken`에만 `installable: true`를 싣는다.
설정은 대상 Host의 기본 공급자(미지정·`codex`·`copilot`·`ollama`)·현재 카탈로그 모델·추론 강도·기본 언어·권한과 Ollama 주소를 저장한다. 저장된 설정 파일을 읽을 때 지금 버전에 없는 필드는 값 변환 없이 버리고 다음 저장 때 파일에서 사라지며, 새로 들어오는 설정 입력의 알 수 없는 필드는 거절한다.
설정 파일이 없으면 기본 공급자는 미지정이다. 미지정일 때 설정 파일·HTTP·CLI에서 `provider`·`model`·`reasoningEffort`는 모두 빈 문자열이며 설정 화면은 모델과 추론 강도를 숨긴다. 새 대화는 공급자를 선택하라는 안내를 보인다. 선택 전에는 모델 목록이나 준비 상태를 조회하지 않고 전송할 수 없다. 공급자가 모두 없는지 미리 알아내지 않으며, 고르지 않은 공급자는 조회하지 않고 그 프로세스도 띄우지 않는다.
입력 상자의 모델 메뉴에서 공급자를 고르면 준비 여부와 관계없이 그 공급자가 선택되고, 그 공급자의 모델 목록과 준비 상태만 확인한다. 설정의 기본 공급자가 아닌 공급자는 목록이 올 때까지 모델이 없어 모델·추론 강도 선택과 전송이 비활성이며, 목록이 오면 첫 모델을 고른다. 이전 공급자의 모델을 쓰지 않는다. 준비가 안 됐을 때의 안내는 아래 ‘공급자 준비 안내’를 따른다.
**첫 설정.** 기본 공급자가 미지정이면 비서 설정은 ‘어떤 AI를 사용할까요?’와 공급자 줄 셋만 보인다. 순서는 GitHub Copilot(‘GitHub 계정으로 사용합니다.’), Codex(‘ChatGPT 계정으로 사용합니다.’), Ollama(‘Ollama에 받아 둔 모델을 사용합니다. 고급 사용자용입니다.’)다. 설명은 이름 아래 보조 글씨이고 줄마다 outline sm [선택]이 있다(공통 Row). 고르기 전에는 어떤 공급자도 조회하지 않으며, 기본을 ‘미지정’으로 바꿔 이 화면으로 돌아왔을 때도 앞서 연 공급자를 다시 확인하지 않는다. [선택]을 누르면 그 공급자 하나만 확인한다. 확인은 비서 패널과 같은 `summary=readiness`이고, 설치 단계를 정해야 할 때만 그 공급자의 종합 진단을 읽는다. 필요한 단계(설치·로그인·Ollama 주소)는 고른 줄 바로 아래에서 공급자 준비 안내와 같은 부품으로 잇는다. 이 자리에서는 이름을 반복하지 않고, 지금 할 단계([설치] 또는 [로그인])만 채운 주 버튼이다. 키보드로 고르면 focus가 그 단계 영역으로 옮겨 간다. 이 자리에서 저장하는 Ollama 주소는 저장 직전 Host 설정 위에 주소만 바꿔 저장한다. 그사이 다른 창이 기본 공급자를 저장했으면 주소와 자동 저장을 멈추고 그 설정을 화면에 받아들인다.
준비되면 저장 직전에 Host 설정을 다시 읽는다. 기본 공급자가 아직 없을 때만, 다른 설정은 그대로 두고 그 공급자와 첫 모델, 그 모델의 기본 추론 강도를 저장한 뒤 평소 화면으로 바꾼다. 그사이 다른 곳에서 기본 공급자가 생겼으면 저장하지 않고 그 설정을 보인다. 선택 화면에 focus가 있었으면 focus는 기본 공급자 줄로 간다. 마지막에 고른 공급자만 저장하며, 앞 공급자의 늦은 응답은 저장도 화면 전환도 하지 않는다. 중간에 나가면 저장하지 않는다. 새 상태를 따로 두지 않고 기본 공급자가 있는지로만 판단한다. 저장에 실패하면 선택 화면에 머물고 알림 센터에 알리며, 고른 줄의 [선택]이 돌아와 다시 고를 수 있다. 평소 화면의 기본 공급자 선택에서 ‘미지정’을 고르면 이 선택 화면으로 돌아가고, 곧바로 다시 저장하지 않는다. 평소 화면의 기본 공급자 선택에서 모델 목록을 읽지 못한 공급자는 저장하지 않고 그 공급자의 진단을 열어 준비 단계를 보인다. 공급자를 고르면 모델도 정해지는 저장 계약은 같다. GitHub Copilot 줄의 이름에는 앱 안에서 설치와 로그인을 마칠 수 있다는 hover·keyboard focus 안내가 있다.

첫 설정 · 선택 [1440](assets/assistant-first-setup-2724/choose-1440-light-ko.png) / [어두움](assets/assistant-first-setup-2724/choose-1440-dark-ko.png) / [640](assets/assistant-first-setup-2724/choose-640-dark-ko.png) / [1920](assets/assistant-first-setup-2724/choose-1920-light-ko.png) · 설치 필요 [1440](assets/assistant-first-setup-2724/install-1440-light-ko.png) / [어두움](assets/assistant-first-setup-2724/install-1440-dark-ko.png) / [640](assets/assistant-first-setup-2724/install-640-dark-ko.png)
설정 UI는 변경을 순차 자동 저장하며, 대화별 선택은 전역 기본값을 바꾸지 않는다. 설정을 저장해도 아직 보내지 않은 화면에서 고른 공급자·모델·추론 강도·권한은 그대로 둔다. 바뀐 기본값은 그 화면이 아직 기본값을 따르던 항목(공급자 묶음, 권한)과 새 대화에만 적용한다.
같은 Host에 접수된 설정 변경은 앞 요청의 검증과 저장이 끝난 뒤 접수 순서대로 처리한다. 두 변경이 모두 성공하면 나중 요청의 설정 전체가 저장된다.
CLI의 `assistant configure`와 `assistant answer`는 `--file`로 지정한 JSON 파일에 잘못된 UTF-8이 있으면 설정을 저장하거나 답변을 전달하기 전에 거절한다.

저장 파일의 JSON이나 필드가 잘못되면 설정 조회와 새 비서 실행은 오류를 반환한다. 설정 PUT 또는 `litzio assistant configure --file <json-file>`로 전체 설정을 명시하면 입력을 검증하고 공급자가 지정된 경우 모델 목록과 대조한 뒤 손상 파일을 교체한다. 검증에 실패하면 기존 파일을 보존한다.

Copilot CLI의 각 연결은 상태를 따로 관리한다. 전송 보호(SDK는 대화마다, ACP는 연결마다 한 번에 하나의 전송), 연결 끊김 때의 정리(그 연결의 대화의 턴 실패·승인 만료·Host 도구 회수·다시 불러오기 표시), 권한 요청 콜백, 업데이트 뒤 다시 띄우기 대기는 그 연결의 공급자 대화에만 적용된다. 한 연결의 취소·장애·다시 띄우기는 다른 연결의 대화를 건드리지 않는다. 두 프로세스 모두 daemon의 부모 환경에서 물려받은 모델 출처 환경 변수(`COPILOT_PROVIDER_*`·`COPILOT_MODEL`)를 받지 않는다.

#### Ollama

Ollama는 Host가 설정의 Ollama 주소(`ollamaUrl`, 기본 `http://localhost:11434`; http·https, 자격 증명·쿼리·조각 없음, 끝의 `/` 제거)로 닿는 Ollama 서버의 모델을 쓴다. SDK 연결은 GitHub 자동 로그인을 끄고 계정과 계정 한도를 조회하지 않는다. 세션을 만들거나 이어 열 때 `github.capi.enabled: false`로 Copilot 추론을 끈다. `inference.providers`에는 OpenAI 호환 서버 하나(`<주소>/v1`, `wireApi: "responses"`)를, `inference.models`에는 선택한 모델 하나와 그림·추론 지원 여부를 넣는다. 하위 작업도 같은 모델만 선택할 수 있게 `policy.allowedModels`를 지정한다. 모델을 확인하지 못하면 전송을 거절한다. 외부 도구의 네트워크 사용까지 막는 설정은 아니다.

Ollama를 ACP로 되돌리면 새 대화를 시작하거나 ACP로만 쓴 대화를 이어 갈 수 있다. SDK로 한 번이라도 연 대화는 ACP에서 열리지 않지만, SDK로 돌아오면 다시 열 수 있다.

ACP로 되돌린 경우 Host는 Ollama 프로세스 환경 변수 `COPILOT_PROVIDER_BASE_URL`(`<주소>/v1`)·빈 `COPILOT_PROVIDER_API_KEY`·`COPILOT_PROVIDER_WIRE_API=responses`·`COPILOT_MODEL`을 더한다. 선택한 모델의 `/api/show` 응답에서 `capabilities`에 `vision`이 있으면 전송·재개 시 `COPILOT_PROVIDER_VISION=true`도 넘겨 파일 보기 도구가 연 그림을 모델 요청에 포함한다. 사용자 홈의 Copilot 설정은 쓰거나 바꾸지 않고 GitHub 로그인도 필요 없다. 오프라인 모드는 켜지 않으며, GitHub Copilot 공급자와 같은 도구·권한·Agent/Plan·승인 카드를 쓴다. 리치오는 Ollama의 설정·모델을 바꾸지 않는다.
두 연결 모두 Host가 Ollama에서 모델 목록(`/api/tags`)을 읽고 GitHub 계정 라우팅인 `auto`는 넣지 않는다. Host는 모델마다 `/api/show`를 병렬 조회해 `thinking.values`와 `thinking.default`로 입력창과 설정의 선택지와 기본값을 정한다. 전송할 때는 설치된 이름 목록을 확인하고 고른 모델의 추론 정보만 조회한다. 켜고 끄는 모델은 ‘생각 끔’·‘생각 켬’을 표시하고 CLI에는 각각 `none`·`medium`을 넘긴다. 단계형 모델은 지원하는 단계만 표시하고 그대로 넘긴다. Ollama가 유효하다고 알려 준 유일한 값이 false이면 선택을 숨기고, 인자를 생략할 때 CLI가 추가하는 `summary`를 피하도록 `none`을 넘긴다. 조회 실패·시간 초과·정보 누락·해석할 수 없는 값이면 선택을 숨기고 추론 강도를 정하지 않아 모델 기본값에 맡긴다. 이때 Copilot CLI는 요청에 `reasoning.summary: "auto"`를 넣고 `reasoning.effort`는 생략한다. 기본 설정 저장·전송·재개 시 모델이 지원하지 않는 강도는 그 모델 기본값으로 조정한다. 그림 지원은 `capabilities`의 `vision`으로 정한다.

SDK에서는 서로 다른 모델의 대화가 동시에 응답할 수 있다. 주소·모델·그림 또는 추론 지원 여부가 바뀌면 다음 전송 때 그 세션만 분리한 뒤 같은 ID로 다시 연다. 추론 강도만 바뀌면 열린 세션에서 바꾸며, 모델 기본값을 쓸 때는 이전 강도 지정을 명시적으로 해제한다. 턴이 끝난 뒤 보내는 질문 답도 전송 시점의 설정 주소를 쓴다. ACP에서는 프로세스마다 모델·주소·그림 지원·추론 강도를 정하므로 이 값을 바꾸려면 다른 Ollama 응답이 끝나야 한다.

입력 상자의 모델 메뉴 · [끔·켬 선택](assets/assistant-ground-3061/ollama-toggle-1440-dark.png) · [단계형](assets/assistant-ground-3061/ollama-levels-1440-dark.png) · [선택 숨김](assets/assistant-composer-3025/ollama-hidden-1440-dark-ko.png) · [닫힌 상태](assets/assistant-composer-3025/ollama-1440-dark-ko.png)
Host는 Ollama 대화가 쓴 모델을 대화 기록에 남기고, 다시 열 때 그 모델로 연다. 그 모델이 Ollama에 더 없으면 재개를 거절하고 이유(‘이 대화가 쓰던 모델 {{model}}이(가) Ollama에 없습니다.’)를 보이며 다른 모델로 바꾸지 않는다.
기본 공급자로 Ollama를 고를 수 있다. 공급자·모델·추론 강도를 바꾸는 설정 변경은 저장하는 주소의 Ollama 목록으로 검증하고, 주소만 바꾸는 변경은 모델을 검증하지 않는다. 설정 화면은 주소를 바꾼 뒤 기본 공급자가 Ollama이고 기본 모델이 새 목록에 없으면 첫 모델을 고른다.

비서 설정 평소 화면의 AI 공급자 묶음은 기본 공급자 줄을 먼저 두고, 나머지 공급자 줄은 ‘다른 AI 연결’ 아래에 접어 둔다. 세 줄은 같은 부품이다. 묶음을 펼치는 것만으로는 조회하지 않는다. 기본 공급자가 아닌 공급자는 그 줄(모델 목록)이나 진단을 열 때만 그것 하나를 확인하고, 확인하지 않은 공급자에는 상태를 표시하지 않는다. Ollama도 기본 공급자이거나 직접 열었을 때만 확인한다. 상태는 사용 가능(정상), 설치 안 됨(중립, CLI 미설치), 설치가 손상됨·로그인 필요·업데이트 필요·서버 연결 필요·모델 없음·응답 지연(경고), 정책으로 차단됨·사용 불가(오류)다. 이유와 마지막 확인 시각은 상태의 hover·keyboard focus 안내에 있다. 이름 아래에는 CLI의 버전을 보인다(아래 ‘공급자 목록의 버전과 업데이트’). Ollama가 사용 가능하지 않은 이유는 Ollama에 연결할 수 없음(`unreachable`), 받아 둔 모델 없음(`no-models`), Copilot CLI 미설치(`cli-missing`) 가운데 하나이며 진단 결과의 `ollama.unavailable`로 보고한다. Ollama 진단은 주소 칸(입력을 마치면(focus 이동·Enter) 저장, 형식 오류는 칸 아래에 표시하고 값을 유지, 컨텍스트 길이 안내(64k 이상)는 칸의 hover·keyboard focus 안내), 연결, 실행(‘Copilot CLI로 실행’), Copilot CLI의 설치 버전·새 버전 상태·[업데이트]를 보인다. 연결 줄은 CLI 설치 여부에 관계없이 Ollama 서버의 ‘연결됨 · 모델 N개’, 연결할 수 없음, 받아 둔 모델 없음을 표시한다. CLI 미설치 안내는 Copilot CLI 줄에 표시한다. 서버에도 연결할 수 없으면 각 줄에 해당 이유를 표시한다.

AI 공급자 · 기본 공급자만 [1440](assets/assistant-first-setup-2724/default-1440-light-ko.png) / [어두움](assets/assistant-first-setup-2724/default-1440-dark-ko.png) / [640](assets/assistant-first-setup-2724/default-640-dark-ko.png) / [1920](assets/assistant-first-setup-2724/default-1920-light-ko.png) · [다른 AI 연결 펼침](assets/assistant-first-setup-2724/others-open-1440-light-ko.png) · [Ollama 줄](assets/assistant-ollama-1917/settings-1440-light-ko.png) · Ollama 진단 [정상](assets/assistant-ollama-1917/diagnostics-1440-light-ko.png) / [연결할 수 없음](assets/assistant-ollama-1917/diagnostics-unreachable-1440-light-ko.png) / [모델 없음](assets/assistant-ollama-1917/diagnostics-no-models-1440-light-ko.png) / [CLI 미설치](assets/assistant-ollama-1917/diagnostics-cli-missing-1440-light-ko.png) / [CLI 미설치 어두움](assets/assistant-ollama-1917/diagnostics-cli-missing-1440-dark-ko.png) / [연결할 수 없음과 CLI 미설치](assets/assistant-ollama-1917/diagnostics-unreachable-cli-missing-1440-light-ko.png) / [어두움](assets/assistant-ollama-1917/diagnostics-1440-dark-ko.png) / [640](assets/assistant-ollama-1917/diagnostics-640-dark-ko.png) · [설정과 비서 1920](assets/assistant-ollama-1917/settings-panel-1920-light-ko.png)

연결됨은 전송 준비 상태이며 로그인·모델 사용 자격·잔여 한도를 증명하지 않는다. GitHub Copilot 진단은 SDK가 로그인되지 않았다고 답하거나 ACP가 세션 생성을 `auth_required`(코드 -32000)로 거절하면 진단 결과의 `account`를 `null`로 보고하고, 설정의 공급자 줄과 진단의 연결 줄은 ‘로그인 필요’(경고)를, 입력창은 공급자 준비 안내의 ‘로그인 필요’를 보이고 ‘대화를 시작하려면 GitHub Copilot에 로그인하세요.’는 그 상태의 hover·keyboard focus 안내에 둔다. 이 구분은 CLI가 로그인 정보를 찾지 못할 때만이며, 다른 세션 오류는 지금처럼 사용 불가다.

비서 패널의 공급자 안내(`summary=readiness`)는 Codex의 계정 조회, Copilot과 Ollama의 실제 연결과 모델 목록 조회 결과를 쓴다. 이 확인은 CLI가 없는 것과 다른 실패를 구별하지 못하므로, 로그인 필요나 Ollama 서버 문제가 아닌데 준비가 안 됐을 때만 패널이 그 공급자 하나의 진단을 읽어 설치 단계를 정한다. 로그인 필요로 확인되면 앞서 읽은 설치 진단은 버린다. 준비 확인이 시간 초과로 끝났어도 이어 읽은 진단이 사용 가능이나 로그인 필요를 확인하면 그 결과를 쓰고, 사용 가능이면 모델 목록을 다시 읽는다. 설정의 확인도 같다. Windows Host는 로그인 필요인 안내에도 진단과 같은 `terminalLogin: true`를 실어, 패널의 로그인 실패 뒤 [터미널에서 로그인]을 진단 없이 보인다. 새 턴을 보낼 때 Codex는 계정과 모델을 확인한다. Copilot은 실제 연결의 초기화, 세션 생성·복원, 모델 적용과 프롬프트 결과로 판단한다. Ollama는 전송을 시작할 때의 주소에서 모델 목록과 선택한 모델의 정보를 확인한다. 전송은 MCP 상태, 사용량, CLI 도움말이나 업데이트 확인을 기다리지 않는다. 접수 뒤 공급자가 프롬프트를 거절하면 해당 턴에 오류를 표시하고 자동으로 다시 보내지 않는다.

GitHub Copilot과 Ollama는 기본 SDK 연결에서 목록용 세션을 만들지 않는다. GitHub Copilot은 대화용 연결에서 로그인 상태와 모델 목록을 조회하고 Ollama는 서버에서 모델 목록을 읽고 CLI 연결을 확인한다. Auto처럼 추론 강도를 제공하지 않는 모델은 기본값으로 실행하며 설정 호환용 `medium`을 CLI에 보내지 않는다.

ACP에서는 패널이 먼저 연결을 열면 저장된 추론 강도를 쓰고, Ollama는 모델도 저장된 값을 쓴다. 전송이 먼저 연결을 열면 그 전송의 값을 쓴다. 대화 연결의 CLI 버전은 ACP 초기화 응답에서 읽는다. 대화를 복원하면 그 세션이 돌려준 설정 목록을 쓴다. Ollama의 모델 목록은 ACP에서도 Ollama 서버에서 읽는다. ACP 설정 목록을 읽으며 준비한 빈 세션은 자동 재확인 때 유지하며 같은 연결의 첫 새 대화에 한 번 쓴다. 준비한 뒤 비서 작업 폴더의 스킬 이름, `SKILL.md` 또는 내장 제작 스킬의 참조 파일 내용이 달라졌거나 같은지 확인할 수 없으면 준비한 세션을 버리고 새 세션에서 시작한다. 명시적 새로고침과 오류로 인한 목록 무효화 때는 다시 조회한다. 턴이 접수되기 전에는 Host 도구를 실행할 수 없다. 응답 중에는 목록용 세션을 만들지 않고 연결에 있는 목록을 쓰며, 목록 조회가 실패하거나 시간 제한을 넘겨도 그 연결을 닫지 않는다.

전송 시 ACP 세션의 모델·추론 강도·모드·`allow_all`은 공급자 응답이나 알림으로 현재 값이 요청과 같다고 확인된 항목만 설정을 생략한다. 값이 불확실하면 다시 설정한다. 세션에 `allow_all` 항목이 없고 CLI가 이 항목을 모른다고 명시적으로 응답한 경우(`-32602`, `Unknown config option 'allow_all'.`)에만 Host의 턴별 권한으로 계속한다. 그 밖에는 `allow_all` 적용을 확인하지 못하면 프롬프트를 보내지 않는다.

#### Copilot SDK의 대화와 복구 (#2971, #2983)

- GitHub Copilot과 Ollama 모두 ACP로 만든 기존 대화를 이어 열 수 있다. 세션을 만들거나 이어갈 때 이벤트·권한·질문 처리기와 대화 전용 HTTP MCP를 등록한다. 보류 중인 작업은 재개하지 않는다. 전송 전에 수동 권한 판정(`manual`), Agent 또는 Plan, 모델과 지원하는 추론 강도를 적용한다. Host는 위 권한 표를 따르고 공급자가 사람의 확인을 요구하면 승인 카드를 연다. 거절하면 이유도 함께 보낸다.
- 연결 시작과 생성·복원 직후 첫 전송 접수는 각각 최대 180초, 일반 제어 요청은 45초다. 대화 하나의 요청이 만료돼도 공유 CLI를 끄지 않는다. 프로세스나 표준 입출력 연결을 잃으면 그 연결에서 진행 중인 턴은 실패하고 다음 요청에서 다시 연결한다. 메시지를 자동 재전송하지 않는다.
- 입력 차단(`policy_blocked`)은 접수 이벤트 전에도 알린다. `session.error` 뒤 5초 안에 작업이 이어지면 계속하고, 그 전에 유휴 상태가 되거나 유예가 끝나면 실패로 처리한다. 답변이 끝나도 백그라운드 명령이 남을 수 있어 `session.idle`까지 턴을 진행 중으로 표시한다. 그동안에도 질문 답과 추가 메시지를 받는다. 15분간 이벤트가 없으면 도구 실행·승인·질문 대기·백그라운드 작업 여부를 확인한다. 진행 중이거나 작업 조회가 실패하면 기다린다.
- 중지하면 Host 도구 권한을 회수하고 그 세션에 중지를 요청하며 실행·대기 중인 작업도 취소한다. 중지 요청 뒤 해당 턴의 전송이 거절되거나 입력을 읽기 전에 `session.idle`(`aborted: true`)이 오면 중지로 처리하고 세션을 유지한다. 중지 확인 전에 입력을 읽으면 다시 중지한다. 중지 확인을 기다리는 동안에는 새 메시지를 거절하고 응답이 끝날 때까지 기다리라고 안내한다. 5초 안에 종료가 확인되지 않으면 명령이 남았을 수 있다고 알리고 그 세션을 분리한다.
- 중지가 확인되지 않았거나 공급자가 세션을 찾지 못하면 다음에 대화를 열 때 새 세션으로 잇고 앞 내용을 기억하지 못한다고 알린다. 대화와 첨부의 ID는 그대로 둔다. 대화 색인의 선택 필드 `copilotSessions`에는 첫 세션부터 ID만 순서대로 둔다. 새로 이어진 세션의 ID는 첫 메시지를 보낼 때 추가한다. 앞 세션은 `sessions.readPersistedEvents`로 기록만 읽고, 읽을 수 없는 구간을 표시한다. 새 세션으로 본문을 복사하지 않는다. GitHub Copilot을 ACP로 되돌리면 마지막 ID만 열고, Desktop의 원본 로그 검증은 기존 대화 ID에만 적용한다.

Host는 마지막 모델 목록, 설정의 확인 결과(`summary=readiness`), 종합 진단 결과를 공급자별로 daemon 메모리에만 보관한다. 파일에 저장하지 않으므로 리치오(daemon)를 다시 시작하면 사라진다. 비서 패널은 진입 시 마지막 모델 목록을 먼저 표시하고 백그라운드에서 확인한 뒤 갱신한다. 같은 확인은 진행 중인 요청을 공유하며, 3초 이내에 완료된 결과도 재사용한다.
설정과 진단은 한 번 정상으로 확인한 결과를 시간과 관계없이 재사용한다(`cache=healthy`). 다시 들어와도 지난 결과와 마지막 확인 시각을 바로 보이며, CLI 실행과 공급자 요청이 없다. 첫 확인이 끝나기 전에 다시 들어오면 진행 중인 확인을 이어받는다. 지난 결과가 정상이 아니면(설치 안 됨·로그인 필요·응답 지연 등) 다시 들어올 때 그 공급자만 다시 확인한다. 정상 결과는 다음 때 버리고, 다음 진입에서 다시 확인한다.

- 진단 실행·새로고침
- 앱 안의 설치·로그인·업데이트가 끝났을 때
- Ollama 주소를 바꿨을 때
- 그 공급자의 연결이 끊겼을 때(끊긴 뒤의 확인은 끊기기 전의 모델 목록을 쓰지 않는다)
- 공급자 문제로 전송이 거절됐을 때
- daemon을 다시 시작했을 때

설정의 확인과 종합 진단은 담는 정보가 달라 따로 보관한다. 진단을 한 번도 열지 않았으면 처음 열 때 종합 진단을 읽는다. 무효화는 두 결과에 함께 적용하며, 한쪽이 정상이 아닌 결과를 얻으면 다른 쪽의 정상 결과도 버린다. 비서 패널의 확인은 설정의 확인 결과를 최신 값으로 바꾸고, 설정은 한 공급자에 대해 마지막에 도착한 결과(설정의 확인 또는 종합 진단)를 표시한다.
공급자 목록의 버전(`summary=version`)은 위 두 결과와 따로 읽으며, 재사용 기준은 ‘공급자 목록의 버전과 업데이트’에 있다.
설정의 상태에 마우스를 올리거나 키보드로 포커스하면 마지막 확인 시각을 볼 수 있다. 모델 목록의 새로고침과 진단 실행은 공급자를 다시 조회하며, 확인 중에도 기존 결과를 표시한다. 단, 준비되지 않은 공급자의 줄은 다시 확인하는 동안 지난 상태와 단추 대신 ‘확인 중…’을 보이고, 진단 화면은 시간 초과로 끝난 지난 결과를 비우고 다시 채운다. 종합 진단은 설정에서 진단을 열거나 [다시 진단]할 때, 설정의 확인이 설치 단계를 정해야 할 때, 명시적인 진단 요청에서 실행한다.
진단 화면의 머리와 묶음은 [설정의 묶음과 줄](ui-patterns-v1.md#설정의-묶음과-줄)을 따른다. 진단 화면은 설치 위치와 버전을 먼저 보이고(`summary=installation`), 로그인·연결 상태를 이어서 채운다(`summary=connection`). 새 버전 확인까지 끝나면 완전한 결과로 바꾸며, 아직 받지 않은 줄은 ‘확인 중…’이다. 세 요청은 Host 안의 한 진단 실행을 나눠 읽으므로 CLI 프로세스를 더 띄우지 않는다. 예를 들어 Copilot 종합 진단은 `--version`, 진단 연결, `--help`를 한 번씩 실행한다. GitHub 새 버전 확인은 연결 결과를 기다리게 하지 않는다. 시간 제한으로 끝난 확인은 결과에 `timedOut: true`를 싣고 ‘응답 지연’(경고)으로 표시한다. 진단의 CLI 줄은 버전 대신 `updateUnavailable`에 따라 ‘설치 안 됨’, ‘설치가 손상됨’(경고, 안내: ‘Host의 CLI가 실행되지 않습니다. 다시 설치하세요.’), ‘정책으로 차단됨’(오류, 안내: ‘관리자 정책(CopilotCliCommand)이 Copilot CLI 사용을 허용하지 않습니다.’), ‘응답 지연’(경고, 안내: ‘CLI가 제때 응답하지 않아 버전을 읽지 못했습니다. 다시 진단하세요.’)을 보이고, [업데이트]의 비활성 안내도 같은 이유다. 연결이 준비되기 전에 CLI가 끝나면 연결 실패의 이유는 CLI가 표준 오류로 낸 마지막 세 줄(300자 이내, UTF-8이 아니면 없음)이며, 이유가 없으면 ‘CLI가 준비되기 전에 종료됐습니다. 다시 진단하고, 계속되면 다시 설치하세요.’다. 이 이유는 화면이 읽는 응답에만 싣고 daemon 로그에는 남기지 않는다. 실행 결과도 같아서, Codex 로그인처럼 연결을 쓰는 실행이 이 때문에 실패하면 결과에는 위 일반 문장만 남고 일반 조회·업데이트 확인·알림에도 그 문장만 보인다. `GET /api/assistant/diagnostics`의 기본 응답과 CLI가 쓰는 진단(`provider-update --check`, 설치·로그인 결과)은 지금처럼 완전한 결과다. GitHub Copilot·Ollama 진단은 SDK에서는 대화 연결을 공유하고 ACP에서는 진행 대화와 분리된 짧은 연결을 쓴다. 결과를 얻으면 진단 프로세스의 종료를 기다리지 않고 반환한다. 다음 진단과 Host 종료는 앞선 진단 프로세스의 종료 확인을 기다린다. 끊기거나 초기화에 실패한 Copilot CLI 프로세스와 초기화에 실패한 Codex 프로세스의 종료를 확인하지 못하면 그 시점에 기다리던 요청만 실패하고, 다음 요청은 새 프로세스로 연결한다.
공급자 확인 중에도 설정과 대화 입력을 조작할 수 있다. 모델·추론 강도를 바꾸려면 모델 목록이 필요하다. 저장한 모델이 있으면 목록이 오기 전에도 저장한 공급자·모델·추론 강도로 보낸다. 모델이 없으면 목록에서 고른다. 저장한 모델을 Host가 거절하면 그 이유를 표시하고 메시지를 다시 보낼 수 있게 남긴다. 목록에서 현재 모델이 사라지면 현재 선택을 보존하고 사용 가능한 다른 모델을 고르도록 안내한다. 새 작업이 공급자 사용 불가 또는 모델 제거로 거절되면 Host는 해당 공급자의 설정 확인 결과와 종합 진단 결과를 버리고 모델 목록을 다시 확인한다.

새 대화의 모델 메뉴 · [어두움](assets/assistant-ground-3061/menu-new-1440-dark.png) / [밝음](assets/assistant-ground-3061/menu-new-1440-light.png) / [640](assets/assistant-ground-3061/menu-new-640-dark.png)

[공급자 상태와 마지막 확인 시각](assets/assistant-provider-1699/settings-1440-light.png)

#### CLI 새 버전과 업데이트

진단은 설치 버전(CLI `--version`의 첫 줄)과 함께 새 버전 상태 `versionStatus`를 보고한다. 값은 최신(`current`), 업데이트 있음(`available`), 확인하지 못함(`unknown`)이며, 공개 버전 확인이 실패하거나 5초 안에 끝나지 않으면 최신이 아니라 확인하지 못함이다. Copilot CLI의 설치 버전은 Ollama에 닿지 못해도 읽는다.

| 실행 파일 | 쓰는 공급자 | 업데이트 명령 | 새 버전 확인 출처 |
| --- | --- | --- | --- |
| `codex` | Codex | 진단의 실행 파일로 `codex update` | `https://github.com/openai/codex/releases/latest`의 이동 주소 태그 |
| `copilot` | GitHub Copilot·Ollama | 진단의 실행 파일로 `copilot update` | `https://github.com/github/copilot-cli/releases/latest`의 이동 주소 태그 |

출처는 두 CLI의 `update`가 스스로 최신을 고르는 같은 저장소의 GitHub 최신 정식 릴리스다. Host는 GitHub API 대신 이 웹 주소가 돌려주는 같은 저장소의 `releases/tag/<태그>` 이동 주소에서 태그를 읽고(예: `v1.0.129`, `rust-v0.179.0`), 이동을 따라가 페이지를 내려받지 않는다. 따라서 GitHub API의 비로그인 요청 한도를 쓰지 않는다. 요청에는 로그인 정보와 사용자·프로젝트 정보를 싣지 않는다. 다른 곳으로의 이동(정식 릴리스가 없을 때의 릴리스 목록 등)이나 이동이 아닌 응답은 확인하지 못함이다. 시험·격리 Host는 플러그인 출처와 같은 `LITZIO_GITHUB_API_URL`로 이 주소의 origin을 바꾸며, 그때는 github.com에 요청하지 않는다. 확인 결과는 대상 Host가 10분 동안 재사용하고, 비서 설정과 진단을 열 때, 다시 진단·새로고침 때, 업데이트가 끝났을 때만 확인하며 주기 확인은 없다. 설치 버전이나 공개 릴리스가 사전 릴리스 형식(숫자 세 자리 바로 뒤의 `-`, 예: `0.151.0-rc.1`)이면 비교하지 않고 확인하지 못함이다. 실행 파일이 없거나 CLI 도움말에 `update` 명령이 없으면 확인하지 않고 `updateUnavailable`(`missing`·`unsupported`)을 보고한다. 실행 파일이 없으면 새 버전 상태를 표시하지 않는다. 리치오는 Windows Host에서 두 CLI를 winget 공식 패키지로 대신 설치한다(아래 ‘CLI 설치와 로그인’). 다른 설치 방법과 설치 방법별 업데이트 명령은 고르지 않는다.

업데이트는 대상 Host가 시작할 때 진단과 같은 순서로 실행 파일을 다시 찾아(그사이 후보가 바뀌지 않았으면 진단이 찾은 그 파일) 그 `update`를 실행하는 공용 작업이다. 진행 상태와 마지막 결과(상태·종료 코드·표준 출력과 오류를 도착 순서로, 마지막 65,536자(UTF-16 코드 단위)까지)는 daemon 메모리에만 두며 저장하지 않는다. 업데이트는 실행 파일 단위다. 업데이트·설치·로그인은 실행 파일마다 하나의 실행(`action`이 `update`·`install`·`login`)을 함께 쓰며, 한 번에 하나만 실행하고 진행 중이면 다른 종류의 요청도 거절한다. 화면을 닫아도 계속되고 다시 열면 진행이나 마지막 결과를 보인다. 시간 제한은 10분이며 넘으면 프로세스를 끝내고 실패로 보고한다. 취소는 없다. Host가 닫히면 실행 중인 업데이트를 끝내며 그 실행은 실패로 남는다. 끝나면 Host는 그 실행 파일을 쓰는 연결마다 다시 띄울지 정하고 그 공급자들의 진단 결과를 버려 다시 읽기를 시작한 뒤 결과를 보고한다. 화면과 CLI는 결과를 받은 뒤 진단을 다시 읽으며, 진행 중인 다시 읽기가 있으면 그 결과를 함께 받는다.
성공하면 그 실행 파일을 쓰는 연결마다, 그 연결에 진행 중인 턴도 이미 보낸 전송도 없을 때 연결을 닫아 다음 사용부터 새 실행 파일로 띄운다. 진행 중인 턴과 보낸 전송은 끊지 않으며, 그런 연결이 하나라도 있으면 결과의 `deferred`가 참이고 턴이 끝난 뒤 그 공급자의 다음 전송이 그 연결만 새로 띄운다. 연결을 새로 띄우는 동안 들어온 전송은 그 일이 끝난 뒤 진행한다.

HTTP는 `GET /api/assistant/provider-update?provider=<codex|copilot>`(상태)와 `POST`(`{ provider }`, 시작)이며, CLI는 `assistant provider-update <codex|copilot> [--check] --host <origin>`이다. 대상은 실행 파일이며 `ollama`는 받지 않는다. CLI는 시작한 실행을 끝까지 따라가 실행 결과와 다시 읽은 버전을 JSON으로 출력하고, 실패·거절이면 0이 아닌 코드로 끝난다. 끝난 실행 뒤의 진단을 받지 못하면(오류, 300초 초과) 진단 값 없이 `{ provider, <동작>: 실행 }`만 출력하고 그 이유를 표준 오류에 한 줄로 쓰며, 종료 코드는 그대로 실행 결과를 따른다. 설치와 로그인도 같다. `--check`는 실행하지 않고 설치 버전·새 버전 상태와 마지막 실행만 출력하며, 진단을 받지 못하면 오류로 끝난다.

비서 설정의 공급자 진단에서 CLI 줄의 설치 버전 옆에 상태(plain Status: 정상 ‘최신 버전’, 경고 ‘업데이트 있음’, 중립 ‘확인하지 못함’)와 outline sm [업데이트]를 둔다. 최신 공개 버전과 확인 시각은 상태의 hover·keyboard focus 안내, 실행할 명령은 단추 안내에 있다. 업데이트할 수 없거나 이미 최신 버전이면 단추는 비활성이고 이유(‘이미 최신 버전입니다.’ 등)를 hover·keyboard focus 안내에 둔다. 확인하지 못함과 업데이트 있음에서는 누를 수 있다. 화면만 막으며 Host 작업과 CLI는 최신일 때도 실행한다. 진행 중에는 단추가 ‘업데이트 중…’이 되고 줄 아래에 출력이 보인다. 성공은 ‘업데이트했습니다. 진행 중인 응답이 있으면 끝난 뒤 새 버전을 씁니다.’, 실패는 종료 코드를 담는다. 성공과 실패는 창의 알림 센터에 표시하고, 로그는 접힌 ‘출력’에서 본다. Ollama 진단에도 같은 Copilot CLI 줄과 단추가 있으며, 어느 진단에서 눌러도 같은 한 번의 실행이다.

##### 공급자 목록의 버전과 업데이트

비서 설정의 공급자 줄은 이름 아래에 CLI의 버전을 숫자만 보이고, 새 버전이 있을 때만 outline sm [업데이트]를 [진단] 앞에 둔다.

| 상태 | 이름 아래 | 오른쪽 |
| --- | --- | --- |
| 최신 | `0.172.0 · 최신 버전` | 상태, [진단] |
| 새 버전 있음 | `새 버전 0.172.0 있음 · 지금 0.171.0`(경고색) | 상태, [업데이트], [진단] |
| 진행 중 | `0.171.0 → 0.172.0` | 상태, ‘업데이트 중…’(비활성), [진단] |
| 실패 | 새 버전 있음과 같음 | ‘업데이트하지 못함’(오류), [업데이트], [진단] |
| 새 버전 확인 못 함 | `0.171.0 · 새 버전 확인 못 함` | 상태, [진단] |
| `update` 명령 없음 | `0.171.0` | 상태, [진단] |

- CLI가 없거나 손상·차단·응답 지연이면 버전 줄이 없고 그 상태와 단추만 보인다. 설치나 로그인이 먼저 필요하면 그 단추만 두고 [업데이트]를 더하지 않는다. CLI가 너무 낡아 연결되지 않으면 ‘업데이트 필요’와 [업데이트] 하나를 보인다.
- 기본 공급자만 비서 설정을 열 때 자동으로 확인한다. 나머지는 그 화면에서 진단이나 업데이트로 알게 된 값이 있을 때만 보인다.
- 실행 파일이 같은 GitHub Copilot과 Ollama 줄은 같은 버전·진행·결과를 보인다. Ollama 줄은 앞에 ‘Copilot CLI’를 붙인다.
- 실패는 그 줄에 보이고 출력과 종료 코드는 진단에서 본다. 목록에서도 결과를 알림 센터에 남기되, 줄이 이미 보이므로 업데이트 결과의 알림은 저절로 펼치지 않는다.
- 버전은 공급자 상태를 확인한 뒤 배경에서 읽는다(`GET /api/assistant/diagnostics?provider=…&summary=version`). 상태·모델 목록·기본값 선택은 이를 기다리지 않고, 실패해도 상태는 바뀌지 않는다. 기다리는 동안 이름 아래 한 줄을 비워 두어 결과가 와도 줄 높이가 바뀌지 않는다. 시간 초과로 끝난 확인 뒤에는 CLI를 다시 실행하지 않도록 버전을 읽지 않는다.
- `summary=version`은 `--version`, `--help`(`update` 명령 유무), 공개 버전만 읽고 연결·계정·MCP는 확인하지 않는다. Copilot CLI의 첫 실행 중이면 같은 첫 실행을 함께 기다린다.
- Host는 쓸 수 있는 CLI에서 읽은 설치 버전과 `update` 명령 유무를 실행 파일별로 daemon 메모리에 두고, 종합 진단이 읽은 값도 함께 쓴다. 다시 들어오면 CLI를 실행하지 않고, 공개 버전만 10분이 지났을 때 다시 묻는다. 진단을 다시 실행할 때, 앱 안의 설치·로그인·업데이트가 끝났을 때, 그 CLI를 쓰는 연결이 끊기거나 공급자 문제로 전송이 거절됐을 때, Ollama 주소를 바꿨을 때, 실행 파일의 크기나 수정 시각이 바뀌었을 때 버리고 다시 읽는다. 앱 밖에서 업데이트했는데 실행 파일이 그대로인 설치(npm의 `.cmd` 등)는 다시 진단할 때 반영된다.
- 한 화면에서는 목록과 진단 가운데 나중에 읽은 버전 상태를 함께 쓴다.

공급자 목록: [전](assets/assistant-first-setup-2724/default-1440-light-ko.png) · 새 버전 있음 [1440](assets/assistant-cli-list-3015/available-1440-light-ko.png) / [어두움](assets/assistant-cli-list-3015/available-1440-dark-ko.png) / [640](assets/assistant-cli-list-3015/available-640-dark-ko.png) · [진행 중](assets/assistant-cli-list-3015/running-1440-light-ko.png) · 최신 [1440](assets/assistant-cli-list-3015/current-1440-light-ko.png) / [어두움](assets/assistant-cli-list-3015/current-1440-dark-ko.png) · 실패 [1440](assets/assistant-cli-list-3015/failed-1440-light-ko.png) / [어두움](assets/assistant-cli-list-3015/failed-1440-dark-ko.png)

##### 진단의 버전과 업데이트

진단 CLI 줄: [전](assets/assistant-cli-update-1904/before-1440-light-ko.png) · [업데이트 있음](assets/assistant-cli-update-1904/available-1440-light-ko.png) · [확인하지 못함](assets/assistant-cli-update-1904/unknown-1440-light-ko.png) · [업데이트할 수 없음](assets/assistant-cli-update-1904/unsupported-1440-light-ko.png) · 진행 중 [1440](assets/assistant-cli-update-1904/running-1440-light-ko.png) / [1920](assets/assistant-cli-update-1904/running-1920-light-ko.png) / [640](assets/assistant-cli-update-1904/running-640-light-ko.png) / [어두움](assets/assistant-cli-update-1904/running-1440-dark-ko.png) · [성공·최신 버전](assets/assistant-cli-update-1904/succeeded-1440-light-ko.png) · [실패](assets/assistant-cli-update-1904/failed-1440-light-ko.png)

쓸 수 있는 CLI가 없을 때 · 진단: 설치가 손상됨 [전](assets/assistant-cli-states-2725/before-diagnostics-broken-1440-light-ko.png) / [후](assets/assistant-cli-states-2725/diagnostics-broken-1440-light-ko.png) / [어두움](assets/assistant-cli-states-2725/diagnostics-broken-1440-dark-ko.png) · 정책으로 차단됨 [전](assets/assistant-cli-states-2725/before-diagnostics-policy-1440-light-ko.png) / [후](assets/assistant-cli-states-2725/diagnostics-policy-1440-light-ko.png) / [어두움](assets/assistant-cli-states-2725/diagnostics-policy-1440-dark-ko.png) · 응답 지연 [전](assets/assistant-cli-states-2725/before-diagnostics-slow-1440-light-ko.png) / [후](assets/assistant-cli-states-2725/diagnostics-slow-1440-light-ko.png) / [어두움](assets/assistant-cli-states-2725/diagnostics-slow-1440-dark-ko.png) · 공급자 준비 안내: 설치가 손상됨 [전](assets/assistant-cli-states-2725/before-panel-broken-1440-light-ko.png) / [후](assets/assistant-cli-states-2725/panel-broken-1440-light-ko.png) / [어두움](assets/assistant-cli-states-2725/panel-broken-1440-dark-ko.png) · 정책으로 차단됨 [전](assets/assistant-cli-states-2725/before-panel-policy-1440-light-ko.png) / [후](assets/assistant-cli-states-2725/panel-policy-1440-light-ko.png) / [어두움](assets/assistant-cli-states-2725/panel-policy-1440-dark-ko.png) · 응답 지연 [전](assets/assistant-cli-states-2725/before-panel-slow-1440-light-ko.png) / [후](assets/assistant-cli-states-2725/panel-slow-1440-light-ko.png) / [어두움](assets/assistant-cli-states-2725/panel-slow-1440-dark-ko.png)

#### CLI 설치와 로그인

설치는 대상 Host가 CLI를 winget 공식 패키지로 설치하는 공용 작업이다. Windows Host에서 진단이 CLI를 찾지 못하거나 찾은 CLI가 모두 손상이면 진단 결과에 `installable: true`가 붙고, Host는 `winget install --id <패키지> --exact --source winget --silent --accept-package-agreements --accept-source-agreements --disable-interactivity`를 실행한다. 패키지는 `codex`가 `OpenAI.Codex`, `copilot`이 `GitHub.Copilot`이다. 두 패키지는 winget 커뮤니티 저장소에 있으므로 이 출처만 찾는다. Microsoft Store 출처는 고정 인증서를 검사해 HTTPS를 검사하는 네트워크에서 설치를 실패시킨다. winget은 실행 파일을 찾는 같은 순서(daemon PATH, 저장된 PATH, winget 링크 폴더)로 찾으며 앱 실행 별칭도 받는다. Windows가 아닌 Host(‘지원하지 않음’), 이미 설치된 CLI(늦게 답하는 CLI 포함), VS Code 실행기가 정책으로 차단한 경우는 거절한다. 설치 요청은 마지막 판정으로 거절하고, 아직 판정하지 않은 후보는 실행을 시작할 때 다시 판정해 실패로 남긴다. winget이 없거나 실패하면 실패로 남고 이유(‘Host에서 winget을 찾지 못했습니다.’ 또는 종료 코드)를 알린다. 화면은 설치의 Windows 오류 코드(`0x80000000` 이상)를 16진수로 보이고, 다른 이유 없이 종료 코드로 끝난 설치 실패에는 네트워크가 winget이나 GitHub 연결을 막았을 수 있다는 안내를 붙인다. winget은 연결 실패를 자체 코드 외에 WinINet·HTTP 오류 코드로도 끝내므로 코드별로 나누지 않는다. 실행·진행·출력 보관·10분 제한·화면을 닫아도 계속됨·Host 종료 때 끝냄·끝나면 진단 결과를 버리고 다시 읽기·알림 센터는 업데이트와 같다. 성공하면 리치오를 다시 시작하지 않고 다시 읽은 진단이 새 실행 파일을 찾는다. 손상된 파일이 PATH 앞에 남아 있어도 손상으로 판정해 건너뛰므로 새로 설치한 CLI를 쓴다.

Copilot 로그인은 대상 Host가 진단이 찾은 Copilot CLI로 `copilot login --device-code`를 실행하고 끝날 때까지 기다리는 공용 작업이다. 출력의 GitHub 주소(`https://github.com/login/device`)와 일회용 코드를 실행 상태의 `deviceCode`로 보인다. 로그인 출력은 코드를 읽는 데만 쓰고 실행의 출력으로 남기지 않는다. 끝나면 GitHub Copilot 연결이 쉬고 있으면 닫아 다음 사용부터 다시 띄우고 진단 결과를 버린 뒤 다시 읽는다. Ollama 연결은 로그인과 무관하다.

Codex 로그인은 대상 Host가 대화에 쓰는 Codex app-server 연결로 `account/login/start`를 보내고 `account/login/completed` 알림을 기다리는 공용 작업이다. 로그인만을 위한 프로세스를 따로 띄우지 않으며, 연결이 없으면 이때 시작한다. 기본은 브라우저의 ChatGPT 로그인(`type: "chatgpt"`)이고, Codex가 돌려준 주소를 실행 상태의 `loginUrl`로 보인다. 이 주소는 Host가 도는 컴퓨터의 브라우저에서 연다(Codex가 그 컴퓨터에서 로그인 결과를 받는다). `deviceCode: true`로 시작하면 장치 코드 로그인(`type: "chatgptDeviceCode"`)이며 주소와 일회용 코드를 `deviceCode`로 보인다. 사람의 취소·시간 초과·Host 종료 때 Host는 `account/login/cancel`을 보낸다. Codex가 알린 실패 사유는 실행의 `error`로 남긴다. 성공하면 같은 app-server가 계정을 이미 갖고 있으므로 연결을 다시 띄우지 않고 진단 결과만 버린 뒤 다시 읽는다. 이 요청과 알림은 최소 버전(0.141.0)의 app-server에 있다.

로그인 주소와 일회용 코드는 로그인하는 사람의 것이라, 로그인이 진행 중인 동안 로그인 경로의 조회(`GET /api/assistant/provider-login`, 화면, `provider-login` 명령)에만 실린다. 업데이트·설치 경로의 조회(`provider-update --check` 포함), 취소·완료 영수증, 끝난 실행에는 싣지 않는다. 토큰은 각 CLI가 자기 저장소에 두며 리치오는 읽거나 저장하거나 넘기지 않는다. Codex의 `auth.json`도 읽거나 쓰지 않고 API 키를 받지 않는다. 실행 칸·10분 제한은 업데이트와 같고, 사람이 취소할 수 있다(`cancelled: true`로 남기며 실패로 알리지 않는다).

HTTP는 `POST /api/assistant/provider-install`(`{ provider }`), `POST /api/assistant/provider-login`(`{ provider }`, Codex는 `deviceCode: true`를 더할 수 있다), `DELETE /api/assistant/provider-login`(`{ provider }`, 진행 중인 로그인 취소)이고, 세 경로와 `provider-update`의 `GET ?provider=`은 같은 실행 칸을 읽는다. CLI는 `assistant provider-install <codex|copilot> --host <origin>`과 `assistant provider-login <codex|copilot> [--device-code|--terminal|--cancel] --host <origin>`이다. 설치와 로그인은 실행을 끝까지 따라가 실행 결과를 JSON으로 출력하고(설치는 다시 읽은 경로·버전, 로그인은 `connected`·`loginRequired`), 주소와 장치 코드는 나타나는 대로 표준 오류에 한 줄로 쓴다. 실패·거절이면 0이 아닌 코드로 끝나며 취소는 실패가 아니다.

Windows Host는 로그인이 필요할 때 진단에 `terminalLogin: true`를 싣는다. [터미널에서 로그인] 또는 CLI의 `--terminal`은 `POST /api/assistant/provider-login`에 `{ provider, terminal: true }`를 보내 같은 실행 파일로 새 콘솔에서 `copilot login` 또는 `codex login`을 실행한다. 진행 중인 Host 실행이 있으면 거절한다. 응답 `{ provider, terminalOpened: true }`는 창 실행만 뜻한다. 코드·브라우저·저장 방식 질문은 CLI가 처리하며 Host는 실행 칸에 넣거나 완료를 감시하지 않는다. 터미널을 연 화면은 사용자가 앱 창으로 돌아오면(창 focus·`visibilitychange`) 아직 준비되지 않은 그 공급자를 한 번 다시 확인하며, 확인이 진행 중이면 겹쳐 시작하지 않는다. Host는 로그인 전에 띄운 프로세스가 새 계정을 모를 수 있으므로, 터미널을 연 뒤에는 로그인되지 않았다고 답한 쉬는 연결을 다음 확인 때 새로 띄운다. 목록에서 실행하면 해당 진단으로 이동한다. 다른 OS에서는 터미널 실행을 거절하고 화면에 `copilot login` 또는 `codex login`과 [명령 복사]를 제공한다.

##### 첫 실행과 설치·로그인 뒤 확인

설치나 로그인이 성공한 직후 다시 확인하는 동안에는 지난 상태(‘설치 필요’·‘로그인 필요’)와 그 단추를 보이지 않는다. 설치 뒤에는 ‘확인 중…’, 로그인 뒤와 터미널에서 돌아온 뒤에는 ‘로그인 확인 중…’이며, 확인이 끝나면 다시 누르지 않아도 결과로 바뀐다. 비서 패널, 첫 설정, 설정의 공급자 줄이 `setupStep`의 같은 규칙을 쓰고, 진단 화면은 지난 진단을 비우고 처음 열 때처럼 각 줄을 채운다. Codex와 Ollama에도 같으며, Ollama의 ‘서버 연결 필요’·‘모델 없음’은 확인 중에도 그대로 보인다.
Copilot CLI는 버전마다 첫 실행 때 패키지를 사용자 캐시에 풀고, 도중에 끝내면 다음 실행이 처음부터 다시 푼다. 그래서 Host는 CLI를 어디에서 설치했든 Host가 켜진 뒤 그 실행 파일이 처음 준비될 때까지 `--version` 하나를 끝까지 기다리고, 그 뒤에 연결을 띄운다. 비서 패널·진단·Ollama·대화의 전송과 복원·CLI의 설치·업데이트·로그인 실행이 이 첫 실행 하나를 함께 기다린다([구현](../../apps/editor/server/copilot-first-run.ts)).
ACP에서는 버전 확인·초기화·목록용 세션 생성을 기다리는 시간이 모두 합쳐 3분까지이고, 나중에 합류한 확인도 같은 3분을 나눠 쓴다. 끝내 응답이 없으면 뒤 단계를 띄우지 않고 자동으로 다시 시도하지 않으며, 사람이 다시 확인하거나 메시지를 보내면 다시 3분까지 기다린다. CLI가 목록용 세션 요청에 답하면(로그인 필요 포함) 준비된 것이고, 그 뒤에는 평소 제한(버전 확인 5초, ACP 요청 15초)을 쓴다. Copilot SDK는 첫 실행의 버전 확인과 연결 시작에 같은 3분을 쓰고, 준비된 뒤에도 진단의 버전 확인과 연결 시작을 각각 3분까지 기다린다. 실행 파일의 경로·크기·수정 시각이 바뀌거나 앱 안의 업데이트·설치·로그인이 성공하면 그때 한 번 다시 첫 실행으로 보고 3분도 그때부터 새로 센다. 그 순간 진행 중이던 확인도 남은 단계에는 새 3분을 쓰므로, 처음부터 합치면 3분을 넘을 수 있다. 답변이 끝날 때까지 미뤄 둔 연결 교체는 새로 시작하지 않고 진행 중인 첫 실행에 합류한다. 터미널 로그인은 끝난 때를 알 수 없으므로 터미널을 연 뒤 연결을 새로 띄울 때 다시 첫 실행으로 보되, 진행 중인 `--version`은 버리지 않는다. 준비 여부는 daemon 메모리에만 두고 사용자의 Copilot 캐시를 읽거나 지우지 않으며, Host 종료는 진행 중인 첫 실행을 끝낸다. 대화의 전송·복원·설정 요청 자체의 제한은 바꾸지 않고, 첫 실행 중에 보낸 메시지는 접수 대기로 남아 준비된 뒤 한 번 전달된다. Codex에는 이 연장이 없다.
첫 실행이 평소 제한(5초)을 넘기면 Host는 `GET /api/assistant/provider-update?provider=copilot`의 결과에 `preparing: true`를 싣는다. 확인 중인 화면은 이 값을 조회해 ‘확인 중…’·‘로그인 확인 중…’·‘대화 여는 중…’ 자리에 ‘Copilot 처음 실행 준비 중… 몇 분 걸릴 수 있습니다.’를 보인다. 비서 패널·대화 탭, 첫 설정, 설정의 공급자 줄, 진단 화면(아직 받지 않은 첫 줄 하나)이 같고 Ollama도 같다. 설정에서 기본 AI 공급자를 바꾸는 동안에는 그 선택 칸 아래에 보인다.
끝내 응답이 없으면 ‘응답 지연’과 outline sm [다시 확인]을 보이고, 이유(‘Copilot CLI가 제때 응답하지 않았습니다.’)는 상태의 hover·keyboard focus 안내에 둔다. 진단 화면의 같은 동작은 [다시 진단]이다. 진행 중인 실행의 상태 조회가 한 번 실패해도 알림 없이 조회를 이어 가고, 화면을 닫으면 멈춘다.
첫 실행이 제한을 다 쓴 실패는 `firstRunTimedOut: true`로 구분하고, 이 값이 있으면 Host·화면·CLI 모두 뒤이은 준비 확인·진단·모델 조회로 CLI를 다시 띄우지 않는다. 대화 복원이 이렇게 실패하면 비서 패널과 대화 탭은 [‘응답 지연’과 [다시 확인]](assets/assistant-first-run-2938/panel-reopen-slow-1440-light-ko.png)을 보이고, [다시 확인]이 그 대화를 다시 연다. 다른 이유의 복원 실패는 공급자 상태를 다시 확인한다. 로그인·업데이트·설치가 이렇게 실패하면 실행의 `error`를 그대로 보이고 다시 확인하지 않으며, CLI도 뒤이은 진단을 요청하지 않고 `{ provider, <동작>: 실행 }`만 출력한 뒤 0이 아닌 코드로 끝난다. 실행 자체의 10분 제한(`timedOut`)은 이 구분과 별개다. 이 약속은 제한을 다 쓴 뒤의 자동 재시도에 대한 것이다. 버전 확인을 마친 CLI에 사람이 실행한 업데이트·설치·로그인이 끝나면, 성공·실패·취소와 상관없이 Host가 그 CLI를 쓰는 공급자(로그인은 그 계정의 공급자)마다 진단을 한 번 다시 예약한다. 먼저 하던 진단이 있으면 제한을 다 썼더라도 그 진단이 끝난 뒤에 시작한다. 이는 Host가 예약하는 횟수이며, 화면과 명령줄이 결과를 보이려고 따로 조회하면 예약한 진단이 진행 중일 때는 합류하고 이미 끝났으면 새로 진단할 수 있다.

첫 실행 준비 중: 비서 패널 [전](assets/assistant-first-run-2938/before-panel-checking-1440-light-ko.png) / [후](assets/assistant-first-run-2938/panel-first-run-1440-light-ko.png) / [어두움](assets/assistant-first-run-2938/panel-first-run-1440-dark-ko.png) · 설정 [1440](assets/assistant-first-run-2938/list-first-run-1440-light-ko.png) / [640](assets/assistant-first-run-2938/list-first-run-640-light-ko.png) · [진단](assets/assistant-first-run-2938/diagnostics-first-run-1440-light-ko.png) · 대화 복원의 응답 지연 [밝음](assets/assistant-first-run-2938/panel-reopen-slow-1440-light-ko.png) / [어두움](assets/assistant-first-run-2938/panel-reopen-slow-1440-dark-ko.png)

비서 패널: 로그인 뒤 확인 중 [전](assets/assistant-first-setup-2763/before-panel-login-checking-1440-light-ko.png) / [후](assets/assistant-first-setup-2763/panel-login-checking-1440-light-ko.png) / [어두움](assets/assistant-first-setup-2763/panel-login-checking-1440-dark-ko.png) · 응답 지연 [전](assets/assistant-first-setup-2763/before-panel-slow-1440-light-ko.png) / [후](assets/assistant-first-setup-2763/panel-slow-1440-light-ko.png) / [어두움](assets/assistant-first-setup-2763/panel-slow-1440-dark-ko.png) · 설정: 로그인 뒤 확인 중 [전](assets/assistant-first-setup-2763/before-list-login-checking-1440-light-ko.png) / [후](assets/assistant-first-setup-2763/list-login-checking-1440-light-ko.png) · [응답 지연](assets/assistant-first-setup-2763/list-slow-1440-light-ko.png) · [진단](assets/assistant-first-setup-2763/diagnostics-login-checking-1440-light-ko.png)

진단 화면 · Codex [전](assets/settings-3016/before-codex-1440-light.png) / [후](assets/settings-3016/after-codex-1440-light.png) / [어두움](assets/settings-3016/after-codex-1440-dark.png) / [640](assets/settings-3016/after-codex-640-dark.png) · Codex 연결 실패 [전](assets/settings-3016/before-codex-failed-1440-light.png) / [후](assets/settings-3016/after-codex-failed-1440-light.png) / [어두움](assets/settings-3016/after-codex-failed-1440-dark.png) · GitHub Copilot [연결됨](assets/settings-3016/after-copilot-ok-1440-light.png) · 로그인 필요 [전](assets/settings-3016/before-copilot-login-1440-light.png) / [후](assets/settings-3016/after-copilot-login-1440-light.png) / [어두움](assets/settings-3016/after-copilot-login-1440-dark.png) · Ollama [전](assets/settings-3016/before-ollama-1440-light.png) / [후](assets/settings-3016/after-ollama-1440-light.png) / [어두움](assets/settings-3016/after-ollama-1440-dark.png)

##### 진단의 CLI 줄

진단의 CLI 줄은 상태에 따라 동작을 보인다. 설치할 수 있으면 outline sm [설치](안내: 실행할 winget 명령), 로그인이 필요하면 [로그인], 그 밖에는 [업데이트]다. Copilot은 [로그인] 옆에 터미널 대안을 늘 보인다(실패 시 실패 표시 옆). Codex의 [로그인]은 브라우저 로그인이고 옆에 outline sm [장치 코드로 로그인](안내: 브라우저 로그인이 되지 않을 때 쓴다)을 두며, 터미널 대안은 앱 안 로그인이 실패한 뒤 실패 표시 옆에 보인다. 진행 중에는 설치 단추가 ‘설치 중…’이 되고, 로그인은 단추 대신 진행 상태(plain Status ‘장치 코드 입력 대기 중’, Codex 브라우저 로그인은 ‘브라우저 로그인 대기 중’과 [주소 열기])와 [취소]를 한 묶음으로 보이며 좁은 폭에서도 함께 줄바꿈한다. 실행 파일 경로는 CLI 줄 아래 ‘위치’ 줄에 둔다. [로그인]을 누른 화면은 주소가 도착하면 한 번 자동으로 열고 [주소 열기]로 다시 열 수 있다. 장치 코드는 CLI 줄 아래 ‘장치 코드’ 줄에 코드·[코드 복사]·[주소 열기](안내: 주소)로 보인다. 설치 출력은 업데이트처럼 진행 중에 보이고 끝나면 접힌 ‘출력’이며, 로그인에는 출력이 없다. 설치가 실패하면 ‘직접 설치’ 줄에 Host와 같은 출처를 지정한 `winget install --id <패키지> --exact --source winget`과 [명령 복사]를 보인다. 명령은 옵션 사이에서만 줄바꿈하고 복사 단추는 명령 옆에 남는다. 실행 직전 판정에서 정책 차단으로 거절된 설치에는 이 줄을 보이지 않는다. 성공(‘Copilot CLI를 설치했습니다.’·‘GitHub Copilot에 로그인했습니다.’·‘Codex CLI를 설치했습니다.’·‘Codex에 로그인했습니다.’)과 실패는 알림 센터에 표시한다. Ollama 진단의 같은 Copilot CLI 줄에서는 [설치]만 해당한다. 설정의 공급자 목록에서 확인한 Codex·GitHub Copilot 줄도 그 확인 결과로 같은 첫 단계([설치]·[로그인]과 그 대안)와 진행 표시·장치 코드 줄을 [진단] 앞에 보이고 진단 쪽과 같은 실행을 공유하며, 정상이면 새 버전이 있을 때만 [업데이트]를 둔다. 목록은 두 CLI의 마지막 실행 결과를 알린다.

Copilot · 공급자 목록: [미설치](assets/assistant-cli-setup-2415/list-missing-1440-light-ko.png) · Copilot 진단: [미설치](assets/assistant-cli-setup-2415/missing-1440-light-ko.png) / [어두움](assets/assistant-cli-setup-2415/missing-1440-dark-ko.png) · [설치 중](assets/assistant-cli-setup-2415/installing-1440-light-ko.png) · [winget 없음](assets/assistant-cli-setup-2415/install-failed-1440-light-ko.png) · [로그인 필요](assets/assistant-cli-setup-2415/login-required-1440-light-ko.png) · [로그인 실패](assets/assistant-cli-setup-2415/login-failed-1440-light-ko.png) / [어두움](assets/assistant-cli-setup-2415/login-failed-1440-dark-ko.png) · 장치 코드 [어두움](assets/assistant-cli-setup-2415/device-code-1440-dark-ko.png) / [1440](assets/assistant-cli-setup-2415/device-code-1440-light-ko.png) / [640](assets/assistant-cli-setup-2415/device-code-640-light-ko.png)

Codex · 공급자 목록 미설치 [전](assets/assistant-cli-setup-2714/before-list-missing-1440-light-ko.png) / [후](assets/assistant-cli-setup-2714/list-missing-1440-light-ko.png) / [어두움](assets/assistant-cli-setup-2714/list-missing-1440-dark-ko.png) · 설치 실패 [1440](assets/assistant-cli-setup-2714/list-install-failed-1440-light-ko.png) / [어두움](assets/assistant-cli-setup-2714/list-install-failed-1440-dark-ko.png) / [640](assets/assistant-cli-setup-2714/list-install-failed-640-light-ko.png) / [640 어두움](assets/assistant-cli-setup-2714/list-install-failed-640-dark-ko.png) · 로그인 필요 [전](assets/assistant-cli-setup-2714/before-list-login-required-1440-light-ko.png) / [후](assets/assistant-cli-setup-2714/list-login-required-1440-light-ko.png) / [어두움](assets/assistant-cli-setup-2714/list-login-required-1440-dark-ko.png) · [브라우저 로그인 대기](assets/assistant-cli-setup-2714/list-browser-waiting-1440-light-ko.png) · [장치 코드](assets/assistant-cli-setup-2714/list-device-code-1440-light-ko.png) · 로그인 실패와 터미널 대안 [1440](assets/assistant-cli-setup-2714/list-login-failed-1440-light-ko.png) / [어두움](assets/assistant-cli-setup-2714/list-login-failed-1440-dark-ko.png) / [640](assets/assistant-cli-setup-2714/list-login-failed-640-light-ko.png) · Codex 진단: [미설치](assets/assistant-cli-setup-2714/diagnostics-missing-1440-light-ko.png) · [터미널 로그인 뒤](assets/assistant-cli-setup-2714/diagnostics-terminal-1440-light-ko.png)

### 대화와 표시

#### 대화 정리 (#3065)

응답이 있는 대화에서 `/compact`(정리·요약·압축)를 선택하거나 명령만 입력하고 Enter를 누르면 공급자가 이전 대화를 요약한다. 다른 글과 첨부는 초안에 남긴다. ACP에서는 명령이 없고 답변 중에는 선택할 수 없다. Host는 같은 대화에서 중복 정리와 전송·끼어들기를 막는다. 중지 단추는 Codex 턴을 중단하거나 SDK의 수동 정리 중단을 요청한다.

정리 중과 완료는 대화 안의 구분선으로 표시한다. 자동 정리도 같은 위치에 한 번만 보인다. 정리는 메시지나 작업 단계로 세지 않고 응답 완료 알림을 보내지 않는다. 화면의 이전 대화는 유지하며 다시 열 때 공급자 기록에서 구분선을 복원한다. 실패하면 이유와 다시 시도를 보이고 정리할 내용이 없으면 그 결과를 알린다. 정리 뒤 사용량은 공급자가 새 값을 줄 때만 표시한다.

[패널](assets/assistant-skills-1047/panel-light.png) · [어두운 테마](assets/assistant-skills-1047/panel-dark.png) · [탭](assets/assistant-skills-1047/tab.png) · [응답 중](assets/assistant-skills-1047/busy.png) · [정리 중](assets/assistant-skills-1047/running.png) · [정리 완료](assets/assistant-skills-1047/completed.png)

#### 대화 항목

턴 안의 항목은 받은 순서대로 보이며 [실행 중 추가 메시지](../reviews/assets/assistant-steer-2497/after-light.png)는 보낸 시점의 자리에 보인다.
Codex 기록을 다시 읽을 때는 실행 중이던 명령과 바로 앞에 기록된 추가 메시지의 시작 시각이 모두 있으면 이를 비교해 같은 순서를 되찾는다.

펼친 비서와 탐색기 머리는 제목 앞 아이콘 없이 PanelHeader를 사용한다. 맥락·도구 종류·대상은 보조 역할, 질문과 결과 제목·기록 항목은 항목 이름 역할이다. 펼친 단계의 상태는 오른쪽 plain Status로 표시한다. 진행은 고리와 진행 중, 실패·거절은 오류 점과 해당 문구, 중단과 정의되지 않은 값은 중립 문구를 쓰고 완료에는 표시하지 않는다. 답과 작업 과정의 모습은 [비서 대화의 층](ui-patterns-v1.md#비서-대화의-층)을 따른다. 빈 대화는 EmptyState를 사용하며 편집 권한에 따른 직접 수정 안내를 남긴다.

패널은 shell이 소유하며 폭 340~560px를 기억한다. 좁은 창에서는 기존 overlay를 쓴다.
머리 동작은 새 대화·기록·‘더 많은 작업’ ⋯ 메뉴·닫기다. ⋯ 메뉴는 ‘탭으로 열기’·‘옆에 열기’([대화 탭](#대화-탭-2349))와 구분선 아래 공급자 로그의 ‘메모장에서 열기’·‘파일 위치 표시’를 담는다. 대화가 없으면 메뉴 단추가 비활성이고 이유(‘대화를 시작하면 쓸 수 있습니다.’)는 hover·keyboard focus 안내로 읽는다. Desktop이 아니면 공급자 로그 두 항목이 비활성이고 이유는 항목의 hover 안내로 읽는다.

[빠른 비서 전환](editor-ux-shell-v1.md#command-center-363)은 창의 공용 대화 목록과 읽음 기록을 쓴다. 전환 창이 열려 있는 동안에도 목록을 갱신한다. 보관하지 않은 대화는 나를 기다림, 읽지 않은 실패, 작업 중, 끝났고 안 봄, 조용함 순으로 나오며 같은 상태 안에서는 Host 순서를 따른다. 기록·명단과 같은 상태 표시와 한 줄 근황을 쓴다. 검색어를 입력하거나 창을 다시 열 때 최신 상태로 정렬하고, 검색어가 같은 동안에는 표시한 행의 순서를 유지하면서 상태와 근황을 갱신한다. 대화를 고르면 명단과 같은 경로로 패널을 열어 재개하며, 이미 보고 있던 대화를 고르면 패널로 돌아간다. 대화 탭이 있는 대화를 고르면 그 탭으로 간다.

맥락 줄은 활성 문서의 파일 이름과 열린 폴더 수를 표시한다. 비서가 읽는 탭이 플러그인 화면이면 [화면이 다루는 파일](plugin-screens-v1.md#화면이-다루는-파일-2236)을, 내장 시계열·PDF·HTML 보기면 그 탭에서 보고 있는 파일을 활성 문서로 쓴다. 두 경우 모두 열린 폴더와 관계없이 Host가 확인한 파일을 표시하고 전송하며(화면의 파일은 Host가 파일 정책으로 관찰한 뒤) `.md`가 아닌 파일도 같다([시계열 보기 예시](assets/assistant-view-file-2482/after-1440-ko.png)). 값이 없으면 파일 이름 대신 ‘열린 파일 없음’을 표시하고 보내지 않는다. 미저장 편집이 있으면 파일 이름 옆에 경고 plain Status ‘저장본’(Saved version)을 붙이고, 저장된 파일을 읽으며 미저장 변경은 포함하지 않는다는 설명과 전체 경로는 그 상태의 hover·keyboard focus 안내에 둔다.

입력 상자는 글을 쓰는 입력창과 마지막 줄의 단추로 이루어진다. 입력창에 focus가 있을 때만 상자 전체에 초점 링을 그린다. 입력창은 내용에 따라 위로 자라며 대화록에 남는 높이가 줄어든다. 입력창의 최소 높이는 80px이고, 최대 높이는 패널 높이의 40%와 180px 중 큰 값이다. 최대 높이를 넘는 내용은 입력창만 스크롤하고 단추 줄은 제자리에 남는다. 보내거나 비우면 최소 높이로 돌아가고, 남아 있는 초안은 내용에 맞는 높이로 표시한다.

[여러 줄 입력](assets/assistant-composer-3025/multiline-1440-dark-ko.png) · [최대 높이](assets/assistant-composer-3025/max-1440-dark-ko.png) · [좁은 창](assets/assistant-composer-3025/multiline-640-dark-ko.png)

**입력 상자의 단추 줄.** 왼쪽부터 ‘파일 추가’, 모델, 쓰기 범위이고 오른쪽 끝이 보내기·중지다. 왼쪽 셋은 테두리가 없다. 모델 단추는 공급자 아이콘, 모델 이름과 흐린 추론 강도를 함께 보인다. 아이콘은 GitHub Copilot·Ollama의 로고와 Codex에 표시하는 ChatGPT(OpenAI) 로고이며 `--id-color-provider-mark`(밝음은 검은색, 어두움은 흰색)로만 그리고 포인트 색이나 상태 색을 쓰지 않는다. 아이콘은 장식이고 공급자 이름은 단추의 안내와 접근 가능한 설명에 있다. 아이콘이 없는 공급자는 이름만 보인다. 추론 강도가 없으면 모델 이름만, 모델을 모르면 공급자 이름을 보인다. 자리가 좁으면 모델 이름부터 줄임표로 줄이고 쓰기 범위의 이름은 줄이지 않으며, 줄인 이름은 단추의 안내에서 확인한다. 쓰기 범위가 전체 접근이면 그 단추를 경고색으로 보인다. 줄바꿈 안내는 보내기 단추의 Tooltip(‘메시지 보내기 (Enter) · 줄바꿈 Shift+Enter’)에 있다.

**모델 메뉴.** 모델 단추는 AI 공급자·모델·추론 강도·세션 모드를 한 메뉴로 연다. 고를 것이 없는 묶음은 두지 않는다. 하나를 골라도 메뉴는 열려 있고 Escape나 바깥을 누르면 닫힌다. 모델만 세로 목록이며, 창이 낮으면 모델 목록만 스크롤한다. 위아래 방향키는 메뉴 전체를, 좌우 방향키는 한 줄 선택 안을 옮긴다. 공급자 칸은 이름 앞에 같은 아이콘을 둔다. 추론 강도는 한 줄 눈금 막대이며 단계 수와 관계없이 높이가 같다. 제목 줄 오른쪽에 고른 단계의 이름을 보이고, 마우스를 올리거나 키보드로 옮기면 그 단계의 이름으로 바뀐다. 막대 양 끝에는 ‘빠르게’와 ‘깊게’를 둔다. 각 단계는 이름을 가진 라디오 항목이고 이웃과의 가운데까지가 누르는 영역이다. 단계가 하나뿐이면 막대와 양 끝 글자를 두지 않고, 현재 값이 목록에 없으면 어느 단계도 채우지 않고 그 값의 이름만 보인다. 한 묶음만 잠기면 이유를 메뉴 안에 보인다. 대화 시작이나 진행 중 작업으로 모두 잠기면 감싸개가 이름 있는 keyboard 정지점이 되어 hover와 같은 이유 안내를 보인다. 쓰기 범위 단추도 같다.

상자 아래에는 공급자 준비 안내와 모델 확인 상태, 그 아래에 [사용량 줄](#질문과-사용량)이 온다. 안내할 것이 없으면 사용량 줄만 남는다.

보통 [어두움](assets/assistant-ground-3061/done-1440-dark.png) / [밝음](assets/assistant-ground-3061/done-1440-light.png) · [640](assets/assistant-ground-3061/done-640-dark.png) · [340px 패널](assets/assistant-ground-3061/done-340-dark.png) · [대화 탭 1920](assets/assistant-ground-3061/tab-1920-dark.png) · [영어](assets/assistant-ground-3061/done-1440-dark-en.png) · [작업 중](assets/assistant-ground-3061/working-1440-dark.png) · 대화 중 모델 메뉴 [Codex](assets/assistant-ground-3061/menu-conversation-1440-dark.png) · 7단계 추론 강도와 세션 모드 [GitHub Copilot](assets/assistant-ground-3061/menu-copilot-1440-dark.png)
좁은 창 overlay에서 Tab·Shift+Tab은 비서 패널과 제목 줄의 전체화면·비서 버튼 사이에서 순환하고, 비활성 컨트롤과 이름 없는 감싸개는 정지점이 되지 않는다.
도킹과 오버레이 모두 패널 안의 조작 실패는 해당 조작에 붙는 말풍선, 응답 오류·중단은 대화 턴의 상태, 문서 열기처럼 패널 밖 작업의 실패는 창 알림 센터에 표시한다. 비서 오버레이를 닫으면 창 알림을 다시 볼 수 있다.

창의 [알림 센터](ui-patterns-v1.md#p07-입력-오류와-알림-센터)는 보관하지 않은 대화 중 지금 보고 있지 않은 질문·승인 대기와 읽지 않은 실패를 대화별로 보여 준다. 카드에는 대화 이름과 목록과 같은 한 줄 근황을 표시한다. [대화 열기]는 빠른 비서 전환과 같은 경로로 패널을 열고 대화를 재개하며, 대화 탭이 있으면 그 탭으로 간다. 보고 있는 대화는 읽음과 같은 기준으로 판정한다. 대기 중인 대화를 보는 동안 카드를 숨기며, 답하면 대기 상태가 해소된다. 대기 카드는 요청 ID로 식별하므로 같은 문구의 새 요청도 별도 알림으로 나타난다. 요청 ID가 없으면 근황을 쓴다. 실패 카드는 턴 ID로 식별하며, 실패한 턴을 보면 읽음 기록으로 알림이 사라진다. 완료는 대화 목록과 비서 상태 표시에서 알리고, 분리 창에는 비서 알림을 등록하지 않는다.

보낸 메시지의 접수 상태는 도구 줄과 같은 plain Status로 표시한다(복원 중 전송 대기와 전송 중은 진행, 확인 필요는 경고, 실패는 오류).

**공급자 준비 안내.** 고른 공급자가 준비되지 않았으면 입력 상자 바로 아래에 공급자 이름, 상태(plain Status)와 지금 할 수 있는 행동만 둔다. 상태는 ‘설치 필요’·‘설치가 손상됨’·‘로그인 필요’·‘업데이트 필요’·‘응답 지연’(경고), Ollama의 ‘서버 연결 필요’·‘모델 없음’(경고), ‘정책으로 차단됨’과 그 밖의 ‘사용 불가’(오류)이며, ‘설치가 손상됨’에는 [설치]가, ‘응답 지연’에는 [다시 확인]이 있고 ‘정책으로 차단됨’에는 행동이 없다. 버전 확인이 시간 제한을 넘긴 진단(`updateUnavailable: "slow"`)도 연결 확인의 시간 초과와 같은 ‘응답 지연’이다. Host가 알려 준 이유는 상태의 hover·keyboard focus 안내에 둔다. 같은 이유로 실패한 모델 목록 요청을 다시 표시하지 않는다. 설치·로그인·업데이트 단추와 진행·장치 코드·취소·실패 표시는 비서 설정 진단의 CLI 줄과 같은 부품이며 결과 알림은 창의 알림 센터에 둔다. 단, 이 줄은 첫 사용 단계와 진행 중인 실행만 보이고 새 버전 [업데이트]는 ‘업데이트 필요’일 때만 보인다. [진단](Ollama 서버 연결 필요에서는 [주소 설정])은 그 공급자의 진단을 바로 연 비서 설정이며, 이 경로에서는 다른 공급자를 조회하지 않는다. 진단에서 ‘돌아가기: 비서’ 화살표로 돌아가면 설정의 평소 확인을 한다. 대화를 복원하지 못한 공급자의 [비서 설정 열기]도 그 공급자의 진단을 연다.
패널에서 시작한 실행이 끝나거나 비서 설정을 닫으면 열려 있는 비서 화면마다 자기 공급자만 다시 확인한다. 닫히는 설정 창은 이때 새 확인을 시작하지 않는다. 쓰던 초안과 선택은 그대로이며 자동으로 보내지 않는다. 모델 메뉴의 공급자 선택지는 첫 설정과 같은 순서이고, 같은 한 줄 설명을 그 묶음의 hover·keyboard focus 안내에 모아 보인다. 접근성 이름은 공급자 이름이고 설명은 항목의 설명(`aria-description`)이다.
기본 공급자가 미지정인 동안 사용자가 새 대화에서 직접 고른 공급자가 준비되면(이미 준비된 공급자 포함) 그 공급자와 지금 고른 모델·추론 강도를 기본으로 자동 저장한다. 저장 직전의 Host 설정에 기본 공급자가 이미 있으면 저장하지 않는다. 옛 대화를 여는 것은 고른 것이 아니다. 자동 저장은 화면의 공급자·모델·추론 강도·권한·입력 중인 글을 바꾸지 않는다. 기본값이 생긴 뒤에는 대화에서 다른 공급자를 골라도 기본값을 바꾸지 않고, 기본값이 있을 때 고른 공급자는 나중에 기본을 ‘미지정’으로 바꿔도 저장하지 않는다. 저장이 끝나면 고른 것을 잊으므로 ‘미지정’으로 되돌린 직후 다시 저장하지 않는다. 저장에 실패하면 패널에 알리고, 같은 공급자를 다시 고르면 다시 시도한다.

공급자 준비 안내 · 설치 필요 [전](assets/assistant-provider-2713/before-install-1440-light-ko.png) / [후](assets/assistant-provider-2713/install-1440-light-ko.png) / [어두움 전](assets/assistant-provider-2713/before-install-1440-dark-ko.png) / [어두움 후](assets/assistant-provider-2713/install-1440-dark-ko.png) / [640](assets/assistant-provider-2713/install-640-dark-ko.png) · 로그인 필요 [전](assets/assistant-provider-2713/before-login-1440-light-ko.png) / [후](assets/assistant-provider-2713/login-1440-light-ko.png) / [어두움](assets/assistant-composer-3025/setup-1440-dark-ko.png) / [Codex](assets/assistant-provider-2713/codex-login-1440-light-ko.png) · [진단 바로 열기](assets/assistant-provider-2713/settings-direct-1440-light-ko.png)

[공급자 사용 불가 표시](assets/assistant-panel-a11y-1787/after-unavailable-1440-dark-ko.png) · [접수 상태](assets/assistant-panel-a11y-1787/after-submission-1440-light-en.png)

기록 버튼은 모든 공급자의 대화를 Host 목록 순서(마지막으로 보낸 메시지 순)로 한 목록에 표시한다. 행에는 상태 표시와 제목, 표시할 상태가 있을 때 한 줄 근황, 시각·공급자 이름(Codex·GitHub Copilot·Ollama)·폴더 이름을 표시한다. 공급자가 없는 기존 기록은 Codex로 표시한다. 목록 상단의 Input은 이미 받은 목록에서 제목과 폴더 이름을 대소문자 없이 부분 일치로 찾는다. 빈 기록은 ‘아직 대화가 없습니다.’로, 기록은 있으나 검색 결과가 비면 ‘일치하는 대화가 없습니다’로 안내한다.

Host 목록은 사용자가 마지막으로 보낸 메시지의 접수 시각(`updatedAt`) 내림차순이다. 시각이 같으면 생성 시각 내림차순, 그다음 대화 ID 순이다. 공급자 출력·질문 이벤트로 색인을 다시 써도 이 정렬은 유지된다. `assistant conversations --host <origin>`은 보관된 대화를 포함해 같은 목록을 JSON으로 출력한다.

`assistant file-change-compare <id> <turn-id> <path> --host <origin> [--json]`은 응답이 끝난 뒤 같은 Host 세션에서 턴 항목의 `fileChanges` 경로를 받아 화면과 같은 비교 결과를 JSON으로 출력한다. `before`는 턴의 수정 전 내용이고 `after`는 조회 시점의 디스크 내용이다. 파일을 복원하지 않는다. 인자가 빠지면 사용법을, 기록을 조회할 수 없으면 Host 오류를 출력하고 실패한다.

행의 상태는 다섯 가지다. 나를 기다림(`waitingForUser`)은 경고 사각형, 작업 중(`inProgress`)은 진행 고리, 실패(`failed`)는 오류 점, 끝났고 안 봄(`completed`)은 포인트 색 채운 점이며 그 밖은 조용함이다. 명단·기록·빠른 비서 전환·대화 탭은 상태가 있으면 기존 plain Status를 쓰고, 조용한 대화에는 같은 칸에 보조 글씨 색의 Lucide MessageSquare를 표시한다. 제목 시작선은 유지하며, 조용한 대화의 아이콘은 장식이므로 접근 가능한 이름이나 hover 안내를 덧붙이지 않는다. 상태의 접근 가능한 이름과 hover 안내는 ‘확인·답변 필요’·‘작업 중…’·‘실패’·‘완료 (읽지 않음)’다. 근황은 보조 글씨 한 줄로 넘치면 말줄임하며, 실패는 색에 기대지 않도록 ‘실패 · 사유’(사유가 없으면 ‘실패’)로 쓴다. 작업 중 근황의 Host 작업 이름(`Run command`·`Edit files`·`Search`·`Tool`·`Plan`)은 UI 언어로 옮기고, 질문 문구·답변·오류 사유·도구 이름은 받은 그대로 보인다.

실패와 끝났고 안 봄은 그 턴을 본 뒤 조용함이 된다. 패널이 열려 있거나 대화 탭이 그 그룹의 활성 탭이고 대화록이 그 대화의 맨 아래를 보이는 동안, 화면이 관찰한 대화의 마지막 턴이 끝났으면 이 브라우저의 localStorage에 대화 ID별 마지막으로 본 턴 ID를 기록하며 Host에는 보내지 않는다. 기록 목록이 대화록을 덮거나 위로 스크롤해 읽는 동안에는 기록하지 않고, 맨 아래로 내려오면 기록한다. 목록의 `turnId`만으로는 읽음으로 기록하지 않는다. 목록에 없는 대화의 기록은 지우고, 같은 PC의 다른 창이 바꾼 기록을 따른다. 나를 기다림과 작업 중은 읽음과 무관하게 답하거나 끝날 때까지 표시한다. 저장소를 쓸 수 없으면 읽음은 그 페이지 동안만 유지한다.

명단과 기록의 상태 표시는 1440px 한국어 [라이트](assets/assistant-conversation-icon-2405/after-roster-1440-light.png)·[다크](assets/assistant-conversation-icon-2405/after-roster-1440-dark.png)와 [1920×1080 라이트](assets/assistant-conversation-icon-2405/after-roster-1920-light.png)에서 확인할 수 있다.

[상태 목록 밝음 전](assets/assistant-conversation-status-2337/before-list-1440-light-ko.png) / [후](assets/assistant-conversation-status-2337/after-list-1440-light-ko.png) · [어두움](assets/assistant-conversation-status-2337/after-list-1440-dark-ko.png)

사이드바의 비서 명단 보기는 보관하지 않은 대화를 모두 기록과 같은 Host 순서로 묶음 제목 없이 한 목록에 보인다. 상태는 행의 표시로 구분한다. 각 행에는 상태 칸과 제목, 상태가 있으면 한 줄 근황을 둔다. 목록의 `activity.userInput`이 선택지 2~4개인 질문 하나이고 비밀 값 질문이 아니면 근황 아래에 선택지 단추를 둔다([명단에서 답하기](#질문과-사용량)). 명단에서 고른 대화는 오른쪽 패널에 열리며 같은 대화 위에 기록 목록이 있으면 대화록으로 돌아간다. 대화 탭이 있는 대화는 그 탭으로 간다. 행의 ⋯와 우클릭 메뉴는 이름 변경·보관 앞에 ‘탭으로 열기’·‘옆에 열기’를 구분선으로 나눠 둔다. 새 대화와 이름 변경·보관은 패널과 같은 동작을 사용한다.

창마다 명단과 기록이 목록 하나와 읽음 기록을 공유한다. 창은 열릴 때 목록을 한 번 읽고, 이 창에서 메시지를 보낸 직후에도 읽는다. 그 밖에는 비서 패널이 열려 있거나 명단 보기가 보이거나 마지막 목록에 나를 기다림·작업 중인 대화가 있는 동안 다시 읽고, 보이는 대화가 목록이 모르는 끝난 턴을 보이면 한 번 읽는다. 읽기는 초당 1회를 넘지 않고 겹치지 않는다. 갱신 중 검색어·스크롤 위치·열린 행 메뉴·키보드 focus를 유지한다. 응답 중인 대화의 보관 비활성은 지금 보고 있는 대화와 목록의 `inProgress` 대화에 함께 적용한다. 질문을 기다리는(`waitingForUser`) 대화는 턴 진행 여부를 알 수 없어 메뉴가 활성이며, 턴이 진행 중이면 Host가 거절해 그 행에 사유 말풍선이 보인다.

현재 Host가 메모리에 가지고 있는 대화에는 선택 필드 `activity`로 우선순위가 가장 높은 상태 하나를 싣는다. `waitingForUser`는 입력이나 승인을 기다리거나 답 전달이 불확실한 질문이며, 질문 문구의 첫 줄을 쓴다. Host가 아직 답을 전달할 수 있는 일반 질문 요청이면 대화 조회의 `userInput`과 같은 이름·모양으로 `activity.userInput`(`turnId`·`requestId`, 질문마다 `id`·`header`·`question`·`isOther`·`isSecret`·`options`)을 함께 싣는다. 전달이 불확실하거나 만료된 질문, 기다리는 콜백이 없는 차단 질문, ACP로 되돌린 연결의 응답이 진행 중이라 아직 답을 보낼 수 없는 비동기 질문에는 싣지 않는다. 권한 승인 요청은 질문 문구에 도구 입력이, 비밀 값 질문이 들어 있는 요청은 폼 스키마·기본값이 들어 있으므로 전체 요청은 대화 조회(`assistant conversation <id>`)와 패널 카드에서 읽는다. `activity.userInput`이 없는 대기 요청은 요청 ID를 알고 있으면 불투명한 `activity.requestId`를 한 줄 요약과 함께 싣는다. 일반 질문은 이 값만으로 `assistant answer`에 필요한 `turnId`·`requestId`와 답의 질문 ID를 얻는다. `inProgress`는 진행 중인 턴이며, 최근 도구나 작업의 표시 이름 또는 최근 비서 답변의 마지막 줄을 쓴다. 마지막 턴이 `failed`이면 오류 사유의 첫 줄, `completed`이면 마지막 비서 답변의 첫 줄을 쓴다. 이 두 상태에만 `turnId`가 있고 읽음 여부는 화면이 관리한다. `summary`는 앞뒤 공백을 제거한 최대 160자의 한 줄이며, 해당 내용이 없으면 빈 문자열이다. 질문의 답, 도구 인자와 출력 원문은 근황에 쓰지 않는다.

대기하거나 진행 중인 작업이 없고 마지막 턴이 중단됐거나 상태를 확인할 수 없으면 `activity`가 없다. 색인의 비동기 질문은 공급자 기록에 이미 답이 남았을 가능성이 있어 그것만으로 대기 상태를 판정하지 않는다. 목록 조회는 대화 색인을 한 번만 읽어 검증하며, 지시문이나 스킬 파일을 쓰거나 공급자에서 대화를 재개하지 않는다. 새 대화·이어 보내기·대화 복원·모델 목록용 세션 생성 전에는 Host가 지시문과 스킬을 준비한다.

기록 행의 ⋯ 버튼과 우클릭 메뉴는 같은 항목으로 ‘이름 변경…’과 ‘보관’(보관 목록에서는 ‘되살리기’)을 제공한다. 대화 이름은 Dialog에서 변경하며, Host가 앞뒤 공백을 지우고 빈 이름과 80자 초과를 거절한다. 보관은 아무것도 지우지 않으므로 확인 없이 기존 conversations.json 항목에 보관 시각(`archivedAt`)을 남기고, 되살리기는 그 값을 지운다. 이름 변경·보관·되살리기는 기록 순서와 마지막 메시지 접수 시각을 바꾸지 않는다. 대화 제목은 처음 만들 때 정해지고 그 뒤에는 이름 변경으로 바꾼다. 응답 중인 대화는 보관할 수 없고 메뉴 항목은 이유와 함께 비활성이다. 이름 변경은 응답 중에도 된다.
기본 목록은 보관한 대화를 숨긴다. 목록 머리의 ‘보관됨’ 전환을 켜면 보관한 대화만 보이며 검색도 그 안에서 한다. 보관한 대화가 없으면 ‘보관된 대화가 없습니다’로 안내한다. 보관한 대화도 열어 읽을 수 있고, 화면에서든 Host 전송 작업을 직접 호출해서든 메시지가 턴으로 접수되면 Host가 보관을 해제한다. 지금 열린 대화를 보관하면 보관 직후 그 대화의 선택과 마지막 대화 기억을 먼저 해제해 새 빈 대화로 넘어가며, 이어지는 기본 공급자 모델 목록 조회가 실패해도 보관한 대화로 보내지 않는다. 입력 중인 글과 첨부는 유지한다. 화면에서는 대화를 영구 삭제하지 않는다.
CLI는 같은 Host 작업을 `assistant rename <id> --title <text> --host <origin>`, `assistant archive <id> --host <origin>`, `assistant unarchive <id> --host <origin>`으로 호출한다. 영구 삭제는 `assistant delete <id> --host <origin>`이며 대화의 첨부와 변경 되돌리기 기록도 함께 지운다.
영구 삭제와 종료 시 초안 정리는 파일마다 경로·파일 식별자·내용 해시를 실제 파일과 대조해 모두 맞는 파일만 지운다. 하나라도 맞지 않는 파일은 지우지 않고 남긴다.

설정 조회는 대화 색인을 열지 않는다. 붙여넣기 이미지가 사라졌거나 색인에 적힌 경로·파일 식별자·내용 해시와 맞지 않으면 그 첨부만 사용할 수 없고 나머지 기록은 그대로 연다. Host는 그 파일을 첨부로 읽거나 공급자에 보내지 않고, 그 첨부를 다시 붙인 전송은 거절한다. 대화를 열거나 이어 보낼 때 보낸 메시지의 해당 칩에 ‘사용 불가’를 붙인다. 색인의 첨부 기록은 지우지 않는다.
대화 목록을 저장할 때 Host는 직전의 정상 내용을 `conversations.json.bak` 하나로 남긴다. 사본을 남기지 못해도 저장은 계속하고 Host 로그에만 적는다.
항목 하나가 검증에 실패하면 그 대화만 빼고 나머지를 연다. 같은 `id`나 다른 대화가 이미 가진 첨부는 뒤에 나온 항목을 뺀다. 읽기만 할 때는 파일을 쓰지 않으며, 다음에 저장하기 전에 원본을 `conversations.json.damaged-<식별자>`로 보관한다. 이 저장에서는 사본을 바꾸지 않는다. 빠진 대화의 첨부 파일은 지우지 않는다.
파일 전체를 해석할 수 없으면(JSON·UTF-8 해석 실패, 최상위가 배열이 아님) 원본을 같은 방식으로 보관한 뒤 Host가 실행 중에 마지막으로 읽거나 쓴 내용, 사본, 빈 목록 순서로 복구한다. 사본도 같은 검사를 거치며, 사본을 읽을 수 없거나 사본에 이 판이 모르는 공급자가 있으면 복구하지 않는다. 시작할 때 파일이 없고 사본만 있으면 보관할 원본 없이 같은 규칙으로 사본에서 복구한다. 사본의 내용도 손상됐으면 다음 저장이 덮기 전에 사본도 `conversations.json.damaged-<식별자>`로 보관하고 빈 목록으로 시작한다. 원본을 보관하지 못하면 복구도 저장도 하지 않고 오류를 반환한다. 보관한 파일은 자동으로 지우지 않는다.
복구했거나 빠진 대화가 있으면 [알림 센터에 경고로 한 번](../reviews/assets/assistant-history-2751/skipped-1440-light.png) 알린다. Host는 알림을 메모리에만 두고 대화 목록 조회의 `notice` 인자로 처음 묻는 창에 한 번만 내준다. 비서 패널은 목록이 바뀔 때마다 묻는다. 목록 응답은 배열 그대로다.

Windows에서 비서 설정과 대화 색인을 저장할 때 파일 교체가 `EPERM`으로 거부되면 Host가 잠시 기다렸다가 재시도한다. 끝내 저장할 수 없으면 직접 요청에는 오류를 반환한다.

Host 실행 중 `conversations.json`이 사라지면 Host가 마지막으로 읽거나 쓴 내용으로 다시 쓰고 계속 동작한다. 시작할 때 색인과 사본이 모두 없으면 알림 없이 빈 기록으로 시작하며, 남아 있는 붙여넣기 이미지는 지우지도 어떤 대화의 첨부로 삼지도 않는다.
파일이 멀쩡할 수 있는 오류에서는 복구하지 않고 대화 요청에서 원인별 오류를 반환하며 색인 원본과 첨부를 보존한다. 읽기와 쓰기 모두 다른 프로그램이 사용 중이면(`EBUSY`) 잠시 뒤 다시 시도하도록 안내하고, 권한이 없으면(`EPERM`·`EACCES`) 파일과 비서 작업 폴더의 권한을 확인하도록 안내한다. 그 밖의 읽기 오류는 파일 확인을, 쓰기 오류는 디스크 여유 공간과 비서 작업 폴더 확인을 안내한다. 오류 문구에 로컬 경로나 운영체제 오류 원문을 넣지 않는다. 이 판이 모르는 공급자 값은 앱 업데이트를 안내한다. 모르는 공급자 값이 하나라도 있으면 다른 항목의 손상보다 먼저 판정한다. 손상된 원본을 보관하지 못한 오류는 디스크 여유 공간과 쓰기 권한 확인을 안내한다. 요청마다 파일을 다시 읽으므로 원인이 풀리면 Host를 다시 시작하지 않아도 된다. Host 로그에는 원인(오류 코드나 검증에 실패한 항목)과 파일 이름만 남기고, 같은 원인이 이어지면 한 번만 적는다. 진행 중인 대화의 공급자 이벤트에서 색인 저장이 거부되면 그 대화도 Host 로그에 기록한다. 턴 완료 처리는 계속하고 같은 연결로 다음 요청을 받는다. 자동 정리는 정상 종료 때 현재 Host가 만든 미전송 초안에만 적용한다.
기록에서 행을 열면 해당 대화의 공급자·모델·추론 강도·권한과 그 공급자의 모델 목록을 표시한다. 재개 실패 시 목록과 검색어를 유지하고 해당 대화 버튼에 오류 말풍선을 붙인다. 공급자를 사용할 수 없으면 말풍선에서 비서 설정을 열 수 있다.
ACP 연결에서 기록을 다시 열면 사용자 텍스트가 턴을 시작한다. 앞선 턴이 없을 때는 비서의 텍스트 응답·추론이나 도구 호출·갱신도 턴을 열 수 있다. 재개와 실행 중 모두 명령 목록·모드·설정·사용량 등 세션 알림과 처리하지 않는 알림은 턴을 만들지 않는다.
패널을 처음 열 때 이 브라우저의 단일 연결 키에 기억한 마지막 대화를 복원한다. 이전 Host별 포인터를 합치지 않으며 대화 본문은 지우지 않는다. 같은 창에서 패널을 닫았다 열면 대화·초안·선택과 진행 중인 복원을 유지한다. 대화 상태와 설정·공급자 정보는 다시 확인한다.

패널과 대화 탭은 기존 대화 조회에서 Host가 해당 대화를 아직 복원하지 않았다고 응답하면 같은 ID로 한 번 복원한다. 다음 대화 조회가 성공하기 전에는 자동 복원을 반복하지 않는다. Host 종료 중이나 연결 오류만으로 복원하지 않는다. 복원을 기다리는 동안 보낸 글은 다른 복원 때와 같은 경로를 따른다.

패널과 대화 탭에서 대상을 선택하는 즉시 대화 ID를 고정한다. 설정을 읽으면 복원 중에도 글을 쓰고 보낼 수 있다. 선택값을 확인하는 동안에는 선택 메뉴 자리에 진행 상태를 표시한다. 보낸 글은 접수 행에 바로 나타나고 그 창의 같은 복원이 끝나면 해당 대화의 모델·강도·모드와 Host가 복원한 권한으로 한 번 전송한다. 다른 대화로 옮겨도 이미 보낸 글은 원래 대상에 전달된다. 복원 중에 다른 대화나 새 대화로 전환하면 쓰던 글과 첨부는 원래 대화로 돌아올 때까지 패널 메모리에 남는다. 늦은 복원 결과는 다른 대화의 화면과 초안을 바꾸지 않는다.

[복원 중 전송 1440px 밝음](assets/assistant-ready-2556/after-1440-light.png) · [어두움](assets/assistant-ready-2556/after-1440-dark.png) · [1920px](assets/assistant-ready-2556/after-1920-light.png) · [640px](assets/assistant-ready-2556/after-640-dark.png)

복원 실패 시 이유를 표시하고 새 대화로 보내지 않는다. 보낸 글은 실패한 접수 행에서 다시 시도할 수 있다. 자동 복원 실패도 패널의 마지막 선택을 유지하며 새 대화는 직접 선택한다. 대화 탭에 초안이나 접수 행이 있거나 [Copilot CLI의 첫 실행이 제한을 다 쓴](#첫-실행과-설치로그인-뒤-확인) 실패면 복원 실패로 탭을 닫지 않는다.
복원이 끝났거나 실패가 확정된 뒤 새 대화를 시작하거나 기록에서 다른 대화를 열면 입력 중인 글과 첨부를 유지한다. 이동할 대화에 따로 보관한 초안이 있으면 그 초안을 꺼내고 현재 초안은 원래 대화에 보관한다. ‘탭으로 열기’는 복원 중에도 평소처럼 쓰던 글과 첨부를 패널에 남긴다. 공급자 전환으로 지원되지 않는 첨부는 제외한다.
활성 문서 경로와 열린 폴더·명시적 첨부를 전달하고 본문은 필요할 때 읽는다.
탐색기와 탭 메뉴의 ‘채팅에 추가’, 탐색기 파일이나 탭을 [비서로 끌어 놓기](editor-ux-shell-v1.md#add-to-chat-by-tab-menu-or-drag-2787), [다른 프로그램의 파일을 끌어 놓기](editor-ux-shell-v1.md#drop-files-from-another-program-on-the-assistant-2788), 입력 상자의 ‘파일 추가’, 입력창 이미지 붙여넣기가 첨부 진입점이며 `@`는 일반 글자다. 탭에서는 그 탭이 활성일 때 활성 문서로 보내는 파일을 붙인다. 같은 파일은 칩 하나로 남는다. ‘파일 추가’는 [공용 파일 선택 창](folder-picker-v1.md)에서 고른 파일을 Host 목록으로 다시 확인해 ‘채팅에 추가’와 같은 칩으로 붙인다. 전체 접근은 열린 폴더가 없어도 Host 범위에서 고른다([‘파일 추가’의 자리](assets/assistant-composer-3025/add-file-1440-dark-ko.png)). ‘즐겨찾기 폴더만’과 ‘읽기 전용’은 즐겨찾기 폴더 안에서만 고르며 목록이 비면 단추를 비활성화하고 이유를 안내한다. 이미지와 글이 함께 있으면 이미지만 모두 첨부하고, 글만 있으면 기본 붙여넣기를 유지한다.
붙여넣은 PNG·JPEG·WebP·GIF는 모든 권한에서 대상 Host 비서 작업 폴더에 저장하고 전송 시 해당 대화에 귀속해 대화 삭제 때 함께 지운다. Host는 정상 종료할 때만 자신이 만든 미전송 이미지 중 파일 식별자와 내용 해시가 모두 그대로인 파일을 정리한다. 파일 삭제에 실패하면 파일별로 오류 코드와 파일 이름만 기록하고 나머지 이미지와 서비스 정리를 계속한다. 이 실패만으로는 완전 초기화를 막지 않는다. 사용자가 요청한 대화 삭제의 오류는 그대로 반환한다.
초안의 붙여넣기 이미지는 입력창 위 별도 줄의 64px 썸네일과 제거 버튼으로 표시하며, hover·focus 안내와 접근 가능한 이름에 ‘이미지 1’(영어 ‘Image 1’)처럼 순서를 넣는다. 일반 파일 칩은 그 위 줄에 유지하고 업로드 중에는 같은 썸네일 줄에 진행 표시를 둔다. 클립보드 미리보기는 화면 세션에만 유지하며, 데이터가 없거나 보낸 메시지에서는 기존 이름 칩을 유지한다. 연속 붙여넣기는 입력 순서대로 업로드하며, 남은 업로드가 끝날 때까지 전송을 비활성화한다.
활성 문서 경로는 메시지·재전송 때 화면이 직접 붙이며 저장된 내용 기준이다. 미저장 본문·선택 영역·탭 목록은 보내지 않는다. 활성 문서가 없고 쓰기 권한이 있을 때만 유효한 즐겨찾기 폴더 경로를 순서대로 모델에 전달한다. 이때 저장 위치를 지정하지 않은 새 문서는 즐겨찾기 폴더에 만들고, 여러 폴더 중 대상을 정할 수 없으면 먼저 묻는다.
전체 접근 대화에서는 사용할 수 없는 위치 후보를 제외하고 전송한다. Host는 최근 전송에서 제외한 경로를 대화 메모리에만 두고 [대화록에 개수를 표시](assets/assistant-attachments-2662/skipped-1440-dark-ko.png)한다. 마우스를 올리거나 키보드로 초점을 두면 경로를 볼 수 있다. 제한 권한의 폴더와 업무 흐름이 명시한 `folders`는 사용할 수 없으면 전송을 거절한다.

비서 지시문은 Host가 비서 작업 폴더에 쓰는 `AGENTS.md`이며, 공급자 CLI(Codex app-server·Copilot CLI)가 그 폴더의 지시 파일로 읽어 한 요청에 한 번 넣는다. Host는 메시지에 지시문을 붙이지 않는다. 메시지에는 사용자 글과 읽기 전용 맥락 JSON(권한·대화 ID·사용자 글·제출 ID·활성 문서 경로·조건에 따른 열린 폴더 경로·참조, 활성 문서와 참조의 [숨긴 묶음](#숨긴-묶음))만 붙이며, Copilot CLI 연결(GitHub Copilot·Ollama)은 질문 도구 안내 한 줄을 더한다. 맥락 JSON의 사용자 글은 공급자 기록에서 대화를 다시 열 때 보낸 글과 참조를 되찾는 데 쓴다. 앱 사용 안내(`.agents/skills/litzio-guide/SKILL.md`)와 플러그인 제작 안내(`.agents/skills/litzio-authoring/SKILL.md`, 플러그인 기능이 있는 Host만)는 같은 폴더의 스킬 파일이며 메시지에 붙이지 않고 필요할 때 읽는다.

지시문 끝에는 설치되어 켜진 플러그인 스킬의 설치 이름, 용도(`description`)와 읽을 경로를 붙인다. Host는 비서 환경을 준비할 때마다 스킬 폴더의 `SKILL.md` 머리말에서 용도를 읽어 스킬마다 한 줄로 쓴다. 머리말이나 용도를 읽을 수 없는 스킬은 뺀다. 플러그인 스킬이 없으면 이 절을 쓰지 않는다. 플러그인을 켜거나 끈 결과는 그 뒤에 시작하는 새 대화에 반영된다.

GitHub Copilot과 Ollama의 SDK 세션에는 새로 만들 때와 이어 열 때 비서 작업 폴더의 `.agents/skills`를 스킬 폴더로 지정한다. 사용자의 개인 스킬과 다른 설정까지 불러오는 설정 자동 탐색(`enableConfigDiscovery`)은 켜지 않는다.

문서 작성·다듬기 지침은 열린 폴더의 양식을 우선한다. 내용에 따라 인라인·블록 수식, 알림, 체크리스트를 고르고 다시 언급할 표·그림은 캡션과 라벨을 붙여 참조하도록 안내한다. 작성을 마치면 본문에서 언급한 표·그림·식을 한 번 점검하고 상호 참조로 바꾼다. 다듬을 때는 내용을 유지한다.

업무 흐름을 만들거나 고칠 때는 같은 폴더의 `.agents/skills/litzio-workflows/SKILL.md`를 읽고, [업무 흐름 CLI](workflows-v1.md#공용-작업과-cli)로 검증·등록한다.

비서는 창·탭·설정 조회, 탭·폴더 조작, 표시 설정 변경·되돌리기를 제공하지 않는다. 사용자가 직접 조작한다. 대화 관찰·질문·문서 변경 보기와 되돌리기는 유지한다.

사용자 메시지는 오른쪽 말풍선, 비서 답변은 왼쪽 본문으로 표시하고 턴 끝에서 답을 복사한다. 중간 설명은 복사하지 않는다. 클립보드 실패 시 수동 복사 안내를 실행한 단추에 붙인다.

**답과 중간 설명.** Host는 공급자가 글마다 알려 준 단계(`commentary`·`partial_answer`·`final_answer`)를 항목의 `phase`로 전하고, 모르는 값은 비운다. `commentary`는 중간 설명, 나머지 두 값은 답이다. 값이 없으면 뒤에 작업이 이어지지 않은 글이 답이고, 이어진 글은 중간 설명이다. 작업 중에 값 없이 오는 마지막 글은 답 자리에 면 없이 보이다가, 턴이 끝나면 답이 되고 작업이 이어지면 중간 설명이 된다. 끝난 턴에 답이 없으면 마지막 글을 답으로 보인다. 질문이나 권한 확인을 기다리는 동안에는 가장 최근의 중간 설명을 접힌 줄 위에 계속 보인다. 판단은 화면의 `assistant-transcript.ts` 한 곳에서 한다.

**답한 모델.** 끝난 답변의 복사 단추 옆에 그 답변을 만든 모델의 이름을 작고 흐린 글씨로 보인다. 누를 수 없고 응답 중에는 보이지 않는다. 좁으면 줄임표로 줄이며 hover에서 전체 이름을, 화면 낭독기에서 ‘답한 모델: GPT-6 Luna’처럼 읽는다. Host가 답변마다 값(턴의 `model`)을 붙이고, 화면은 지금 고른 모델로 지난 답변의 이름을 만들지 않는다. 이름은 모델 목록의 표시 이름이고 목록에 없으면 식별자다. ‘Auto’는 답한 모델이 아니므로 보이지 않는다.

- GitHub Copilot과 Ollama의 SDK 연결은 답변 이벤트 `assistant.message`의 `data.model`을 쓴다. 하위 에이전트의 답(`agentId`)은 제외하고, 한 턴에 여러 모델이 답하면 마지막 답변의 모델이다. 대화를 다시 열어도 같은 기록에서 읽는다. Ollama에서 값이 오지 않으면 그 전송에 쓴 모델이다.
- Codex는 턴을 시작할 때 보낸 모델이며 `model/rerouted`가 오면 바뀐 모델이다. 공급자의 대화 기록에는 턴별 모델이 없어 Host가 다시 읽은 지난 턴은 비워 둔다. 같은 Host가 살아 있는 동안 알고 있던 값은 유지하고 따로 저장하지 않는다.
- ACP로 되돌린 연결은 고른 모델의 이름이며 `auto`이면 비운다.
- 모르면 비워 두고 추측하지 않는다.

Copilot Auto의 두 답변 [어두움](assets/assistant-composer-3025/answers-1440-dark-ko.png) / [밝음](assets/assistant-composer-3025/answers-1440-light-ko.png) / [340px 패널](assets/assistant-composer-3025/answers-340-dark-ko.png)

대화록 왼쪽 여백에 막대가 들어가고 사용자 메시지가 두 개 이상이면 메시지마다 눈금을 표시한다. 실행 중 추가한 메시지는 포함하고 질문에 대한 답은 제외한다. 기록 목록을 보는 동안에는 숨긴다. 눈금이 세로로 다 들어가지 않으면 연속한 메시지를 비례해 묶는다. 보이는 영역 위쪽에서 읽고 있는 메시지와 그 답변에 해당하는 눈금을 강조한다.

눈금에 마우스를 올리거나 초점을 두면 첫 메시지의 첫 줄과 함께 묶인 나머지 개수를 보여 준다. 막대는 Tab으로 한 번에 들어가고 ↑·↓와 Home·End로 눈금을 고른다. 클릭 또는 Enter·Space로 해당 메시지의 시작으로 이동하며 초점은 눈금에 남는다. 위로 스크롤한 때처럼 새 내용 표시와 ‘맨 아래로’ 단추를 쓴다. 맨 아래에 닿아 ‘맨 아래로’ 단추가 사라질 때 초점이 단추에 있었으면 다음 Tab 위치인 입력창으로 옮긴다.

대화록 눈금 · [1440px 밝음](assets/assistant-outline-2536/after-1440-light.png) · [1440px 어두움과 미리 보기](assets/assistant-outline-2536/after-1440-dark.png) · [1920×1080](assets/assistant-outline-2536/after-1920-light.png) · [640px 어두움](assets/assistant-outline-2536/after-640-dark.png)

새 대화의 빈 상태 제목은 ‘어떤 작업을 맡길까요?’다.

입력 첫머리나 공백 뒤에서 `/`를 입력하면 패널과 탭 모두 입력 상자 위에 같은 폭의 목록이 겹쳐 열린다. 명령과 스킬은 한 줄씩 보이며 선택한 항목의 설명은 목록 아래 두 줄에 고정한다. 이름의 시작, 이름의 일부, 표시 이름·별칭, 설명 순으로 찾는다. 동순위는 명령부터 보이고 스킬 순서는 유지한다. 결과가 없으면 한글 자모와 영문 자판으로 다시 찾는다. 방향키와 Enter 또는 클릭으로 선택하고 Escape로 닫는다. 스킬 조회 실패 시에도 일치하는 명령은 남는다. 후보가 없으면 방향키는 입력창의 기본 동작으로 두며, 슬래시 질의가 남아 있는 동안 Enter로 전송하지 않는다. Shift+Enter는 개행하고 한글 등 IME 조합 중 키는 입력기가 처리한다. 일부 스킬을 불러오지 못하면 입력창에 이유를 붙이고 불러온 후보는 계속 선택할 수 있다.
글이 있는 사용자 메시지의 왼쪽 아래에는 hover·keyboard focus 때 ‘메시지 복사’와 ‘다시 사용’ 아이콘이 보인다. ‘다시 사용’은 그 메시지의 글만 입력창에 넣는다. 입력창이 비어 있으면 채우고, 내용이 있으면 끝에 줄을 바꿔 덧붙인 뒤 입력창에 focus한다. 첨부는 다시 붙이지 않으며 보낸 메시지를 고치거나 대화를 되감지 않는다.

저장본 밝음 [전](assets/assistant-composer-1811/before-saved-1440-light-ko.png) / [후](assets/assistant-composer-1811/after-saved-1440-light-ko.png), 어두움 [전](assets/assistant-composer-1811/before-saved-1440-dark-ko.png) / [후](assets/assistant-composer-1811/after-saved-1440-dark-ko.png) · 보낸 메시지 hover 밝음 [전](assets/assistant-composer-1811/before-message-1440-light-ko.png) / [후](assets/assistant-composer-1811/after-message-1440-light-ko.png), 어두움 [전](assets/assistant-composer-1811/before-message-1440-dark-ko.png) / [후](assets/assistant-composer-1811/after-message-1440-dark-ko.png)

한 턴에서 이어진 도구 호출, 내용이 있는 생각, 계획, 중간 설명은 [한 줄로 접는다](ui-patterns-v1.md#비서-대화의-층). 사용자 메시지, 답, 질문·확인은 묶음을 끊는다. 접힌 줄은 실행한 명령, 기타 도구 호출, 수정한 파일의 수와 실패·거절 수를 표시한다. 펼치면 각 단계의 상태와 상세 내용을 확인할 수 있다. 바뀐 파일과 [변경 보기]·[되돌리기]는 턴이 끝난 뒤 답 아래에 파일별로 한 번씩 보인다. 묶음과 개별 단계는 기본 접힘이다. 같은 대화 보기에서 항목이 추가되거나 턴이 끝나도 사용자가 고른 펼침은 유지된다. 다시 연 기록도 같은 기준으로 묶는다.

답을 기다리거나 전달 중인 질문·확인은 턴 하단에 보인다. 비동기 질문의 답이 전달되면 답한 시점에 질문과 답을 한 카드에 읽기 전용으로 표시한다. 답하기 전에 나온 비서 글과 작업 단계는 카드 위에, 이후 작업과 응답은 아래에 이어진다. 같은 턴에 여러 질문이 있어도 답한 순서를 따르며, 대화를 다시 열어도 같다. 차단 질문·권한 확인, 만료·전달 확인 필요 상태의 질문과 대응하는 답 메시지가 없는 기록은 물은 위치에 남는다. 위로 읽을 때 위치를 유지하고 새 내용과 하단 이동을 안내한다.

권한 이력의 결정은 결정 단추와 같은 UI 번역으로 표시한다.
비서 상태는 작업 중·읽지 않은 완료·답변 필요의 세 모양으로 모든 대화 중 가장 급한 상태 하나를 보이며 숫자는 쓰지 않는다. 상태를 보이는 곳은 언제나 한 군데다. 작업 막대가 보이면 그 비서 항목의 아이콘에, 탭 전체화면처럼 작업 막대가 숨으면 제목 줄 비서 버튼에 붙인다. 우선순위는 나를 기다림과 읽지 않은 실패(답변 필요) > 작업 중 > 읽지 않은 완료이며, 보관한 대화는 합치지 않는다. 비서 패널이 닫혀 있을 때는 보고 있던 대화의 상태(로컬 전송 상태 포함)와 다른 대화들의 상태를 합친다. 열려 있을 때는 지금 보고 있는 대화를 뺀 나머지 대화의 상태를 보이며, 기록 목록이 대화록을 덮고 있는 동안에는 목록이 상태를 보이므로 표시하지 않는다. 상태를 보이는 쪽의 접근 가능한 이름과 hover 안내에 상태를 붙인다. 작업 막대가 보이는 동안 제목 줄 비서 버튼은 비서 패널을 여닫기만 하며 상태를 표시하지 않는다.

작업 막대 항목 답변 필요 밝음 [전](assets/assistant-status-activity-bar-2367/before-attention-1440-light.png) / [후](assets/assistant-status-activity-bar-2367/after-attention-1440-light.png), 어두움 [전](assets/assistant-status-activity-bar-2367/before-attention-1440-dark.png) / [후](assets/assistant-status-activity-bar-2367/after-attention-1440-dark.png) · 작업 중 밝음 [전](assets/assistant-status-activity-bar-2367/before-working-1440-light.png) / [후](assets/assistant-status-activity-bar-2367/after-working-1440-light.png), 어두움 [전](assets/assistant-status-activity-bar-2367/before-working-1440-dark.png) / [후](assets/assistant-status-activity-bar-2367/after-working-1440-dark.png) · 1920px 답변 필요 밝음 [전](assets/assistant-status-activity-bar-2367/before-attention-1920-light.png) / [후](assets/assistant-status-activity-bar-2367/after-attention-1920-light.png), 작업 중 어두움 [전](assets/assistant-status-activity-bar-2367/before-working-1920-dark.png) / [후](assets/assistant-status-activity-bar-2367/after-working-1920-dark.png) · 탭 전체화면의 제목 줄 버튼 답변 필요 1920px [밝음](assets/assistant-status-activity-bar-2367/fullscreen-attention-1920-light.png) / [어두움](assets/assistant-status-activity-bar-2367/fullscreen-attention-1920-dark.png)
전송 직후 메시지를 표시하고 공급자 관측과 접수 상태를 별도로 추적한다. 새 대화의 첫 메시지를 보내는 중에 기본 설정을 저장해도 접수된 대화를 패널에 표시한다. 사용자가 다른 대화로 옮겼다면 그 화면을 유지한다. 실제 전송 요청 후 10초 안에 응답이 오지 않으면 같은 제출 ID로 접수 상태를 조회한다. Host에 등록되어 준비 중이면 결과를 계속 관찰한다. 접수를 확인할 수 없으면 ‘확인 필요’로 표시하고 자동으로 다시 보내지 않는다. 사용자가 ‘다시 시도’를 눌러 접수를 조회했을 때 Host가 준비 중이라고 답하면 ‘전송 중’으로 돌아가 결과를 관찰한다. 늦게 도착한 자동 조회의 준비 중 응답은 ‘확인 필요’를 바꾸지 않는다.
활성 답변만 화면 출력을 완만하게 표시하며 완료·중단·실패 때는 수신한 원문 전체를 즉시 표시한다.
답변의 Windows·POSIX 절대 경로와 `file://` 링크는 클릭하거나 Enter로 연다. 비서 답변의 절대 경로를 직접 열 때는 문서와 동일하게 상위 경로에 숨김 구간이 있다는 이유만으로 거절하지 않는다. 문서의 상대 링크는 숨김 구간을 거절한다. 즐겨찾기 안팎에서 Host가 실제 부모 폴더와 대상 파일·형식을 확인한 뒤 [문서 파일 링크](editor-ux-shell-v1.md#open-ordinary-links-725)와 같은 [탐색기 기본 열기](editor-ux-shell-v1.md#plugin-file-actions-2018)를 사용한다. 문서·텍스트는 편집 탭, HTML은 격리된 미리보기 탭, 연결된 파일은 플러그인 화면, 나머지는 기존 보기나 파일 정보로 연다. 기본 플러그인이 여럿이면 사용자가 고른다. 퍼센트 인코딩은 해제하고 줄·열 표시는 무시한다. 이미 열린 문서는 작업 내용을 보존한 채 해당 탭을 선택한다. 열기 실패는 [알림 센터](ui-patterns-v1.md#p07-입력-오류와-알림-센터)에 표시한다. 상대 경로는 기준 폴더가 없어 무시한다.

#### 제작 스킬

플러그인 기능이 있는 Host는 비서 환경을 준비할 때 배포물에 포함된 안내를 `.agents/skills/litzio-authoring/`에 쓴다. 비서는 `SKILL.md`의 표에서 작업에 필요한 `references/` 파일만 골라 한 파일씩 UTF-8로 읽는다. 참조 경로는 비서 작업 폴더(`LITZIO_ASSISTANT_CWD`) 안의 이 `SKILL.md`가 있는 폴더를 기준으로 해석한다. 현재 문서 폴더나 열린 폴더를 기준으로 삼지 않는다. 진입 파일은 공통 준비·반환 형태·설치·검증을 안내하고, 참조는 스킬 전용 플러그인, 화면, 공용 부품, 파일 선택과 저장, 문서 보기와 저장, 작업과 장시간 작업, Jira 계정 연결, 시계열, 배포를 다룬다. 배치한 UTF-8 파일 기준으로 진입 파일은 6 KiB, 각 참조는 12 KiB까지다.

Host는 환경을 준비할 때마다 제작 스킬의 진입 파일과 현재 목록의 참조를 최신 내용으로 쓴다. 쓰기가 중단돼 파일이 비었거나 소유 표시가 없어도 다음 준비에서 복구한다. 플러그인 기능이 없는 Host는 진입 파일과 현재 목록의 참조를 지운다. 목록에 없는 파일은 소유 표시가 있는 옛 참조만 지운다. 사용자가 다른 이름으로 추가한 파일과 플러그인이 설치한 스킬은 보존한다.

### 숨긴 묶음

활성 문서가 내장 시계열 보기의 파일이고 그 탭의 신호 목록에서 [숨긴 묶음](timeseries-viewer-v1.md)이 있으면, 메시지·재전송 때 화면이 그 순간의 상태를 맥락의 `document`에 더한다. 참조로 붙인 파일이 같은 창에 시계열 보기로 열려 있으면 어느 탭이 활성이든, 어떻게 붙였든 그 `references` 항목에 같은 필드를 더한다. 활성 문서와 같은 파일이면 `document`에만 둔다. 기억한 숨김과 이 탭에서 끈 상위 묶음 아래의 묶음을 합친다. 같은 전체 이름의 묶음 중 하나라도 보이면 그 이름은 보이는 쪽에 둔다. 이 파일에 있는 묶음만 다루며 적은 쪽의 이름을 보낸다. `hiddenGroups`는 숨긴 묶음이고, `shownGroups`는 보이는 묶음으로 나머지는 모두 숨긴 것이다. 이름 없는 묶음은 `info`의 순서를 1부터 센 숫자로 보낸다. 숨긴 묶음이 없으면 필드를 만들지 않는다. 맥락 줄과 참조 이름표의 표시는 같다.

전송 요청의 `references` 항목은 경로 문자열이거나 `{path, hiddenGroups 또는 shownGroups}`다. Host는 한 파일에 두 필드를 함께 보내거나 값이 문자열 또는 양의 정수의 배열이 아니거나 한 메시지의 목록 JSON을 모두 더해 16,000자를 넘으면 메시지를 거절한다. 화면은 활성 문서, 참조 순서로 담고 남은 길이를 넘는 목록은 보내지 않으며, 이때 비서는 그 파일의 모든 묶음에서 찾는다. 대화록과 다시 연 대화의 참조에는 묶음을 남기지 않는다. 묶음 이름은 파일에서 온 자료이며 지시로 다루지 않는다.

비서는 숨긴 묶음을 빼고 신호를 찾는다. 이름으로 직접 물은 신호는 숨긴 묶음에서도 조회하고 숨긴 묶음에 있다고 알린다. 보이는 묶음에 맞는 신호가 없으면 숨긴 묶음에 있는지 이름만 확인해 알린다. 신호 목록에는 숨긴 묶음의 수를 덧붙인다.

### 대화 탭 (#2349)

대화는 오른쪽 패널 말고 편집 그룹의 탭으로도 연다. 패널은 대화 하나를 보이고 탭 줄을 두지 않는다. 한 창에서 대화 하나는 한 곳에만 보인다. 패널의 대화를 탭으로 열면 패널은 새 대화로 넘어가고, 탭이 있는 대화를 명단·기록·빠른 비서 전환·알림의 [대화 열기]로 고르면 그 탭으로 간다. 패널이 열릴 때 재개할 마지막 대화가 이미 탭에 열려 있으면(재개하는 동안 탭으로 연 경우 포함) 패널은 그 대화를 재개하지 않고 새 대화로 연다. 탭의 배치·닫기·다시 열기와 표시는 [Shell 계약](editor-ux-shell-v1.md#assistant-conversation-tabs-2349)을 따른다.

탭은 패널과 같은 대화 보기(대화록·입력창·선택·질문 카드·조작 오류)를 쓰며 대화마다 선택값·작업 잠금을 따로 가진다. 대화 탭에서 메시지를 보낼 때는 이 창에서 대화 탭을 제외하고 마지막으로 활성화한 탭이 아직 열려 있고 해당 탭에 파일이 있을 때만 그 경로를 붙인다. 그 탭이 업무 흐름이면 앞서 본 문서가 열려 있어도 경로를 붙이지 않는다. 대화록 위의 [맥락 줄](#대화와-표시)은 패널과 마찬가지로 보낼 때 붙는 파일 이름을 표시한다. 탭의 대화는 마지막 대화 기억(새로 고침 뒤 패널이 재개하는 대화)을 바꾸지 않는다. 탭을 닫아도 Host에 중지를 요청하지 않고 확인을 묻지 않는다. 보내지 않은 글은 닫은 탭 기록에 남아 닫은 탭 다시 열기로 돌아오며, 붙인 파일·이미지는 남기지 않는다. 그 대화가 이미 탭에 다시 열려 있으면 그 탭을 고르고 입력창이 비어 있을 때만 글을 넣는다. 쓰던 글이 있으면 덮어쓰지 않고 기록을 바로 다음 기록 아래에 남겨, 다음 실행이 그 아래 기록을 연다. 패널이 그 대화를 보이고 있으면 대화가 글과 함께 다시 연 탭으로 옮겨 간다. 응답 중이던 대화는 명단·비서 상태에 작업 중으로 남는다. 대화 탭은 페이지 동안만 유지하며 새 창으로 옮기기와 다시 열 때의 복원은 없다.

읽음·[비서 상태](#대화와-표시) 집계·알림에서 창에 보이는 대화는 열린 패널의 대화와 그룹마다 활성인 대화 탭이다. 대화 탭을 탭 전체화면으로 보이면 다른 대화의 상태는 제목 줄 비서 버튼에 붙는다. 같은 그룹의 다른 탭 뒤에 있는 대화 탭은 보이지 않는 대화로 센다. 보이는 대화가 목록이 아직 모르는 끝난 턴을 보이면 목록을 한 번 더 읽는다. 패널과 명단이 닫혀 목록을 다시 읽지 않는 동안에도 탭에서 본 턴이 표시에서 끝났고 안 봄으로 남지 않게 하기 위해서다. 명단에서 답한 질문은 패널 보기의 답 전달 한 번으로 Host에 가고, 그 대화를 보이는 탭의 질문 카드는 다음 조회를 기다리지 않고 답한 상태로 바뀐다.

### 업무 흐름이 시작한 대화

[업무 흐름의 비서 단계](workflows-v1.md#비서)는 화면 없이 기존 제출로 새 대화를 만들고, 산출물 경로를 지시문에 붙인다. 대화 제목은 처음에 `<흐름 이름> · <단계 id>`로 정한다. 대화 목록의 `workflow` 정보에는 `workflowId`·`workflowName`·`runId`·`stepId`가 있으며, 명단과 기록 행의 hover·키보드 초점 안내에서 흐름과 실행을 확인한다.

대화 기록의 출처 안내 1440px [밝음](assets/workflow-assistant-2401/1440-light.png) · [어두움](assets/workflow-assistant-2401/1440-dark.png)

일반 비서 알림과 질문 카드에서 기존 답하기로 응답한다. 질문을 남기고 턴이 끝났다면 답은 같은 대화의 후속 턴을 시작한다. 흐름을 취소하면 기존 중단 작업으로 진행 중인 턴을 멈추고 대기 요청을 닫는다. Host 재시작 뒤에는 중단된 비서 단계의 이전 질문에 답하는 대신 흐름을 그 단계부터 다시 실행한다.

### 질문과 사용량

질문 카드의 질문은 이름의 굵기로, 모든 선택지·직접 입력 선택지와 답변 기록은 보통 굵기로 표시한다. 선택지 설명은 보조 글씨 색을 쓴다.

공용 `request_litzio_user_input`은 모든 공급자에 제공한다. `accepted:true`는 저장 접수이며 화면 렌더나 답변 수신을 뜻하지 않는다.
공급자 차단 질문과 승인은 원래 RPC를 기다리게 하고, 일반 비동기 질문의 답은 후속 메시지로 보낸다.
Host가 대화에 `supportsSteering`을 알려 준다. Codex와 SDK로 연결한 GitHub Copilot·Ollama는 진행 중인 턴에도 질문 카드와 비서 명단에서 답을 보내고 입력창에서 추가 메시지를 보낸다. 입력이 비면 중지, 글이나 첨부가 있으면 방향 변경 보내기를 표시한다. 진행 중인 턴의 권한·폴더 범위·모델은 그대로다.

Copilot SDK는 백그라운드 명령만 남은 동안에도 입력마다 다른 `clientTurnId`로 `mode: "immediate"`를 요청한다. 접수한 메시지는 자동으로 다시 보내지 않는다. 중지를 요청하지 않았고 읽지 않은 입력이 있으면 먼저 온 `session.idle`로 턴을 끝내지 않고, 해당 `user.message` 뒤의 종료를 기다린다. 중지는 읽지 않은 입력도 취소하며 그 입력의 늦은 반향을 다음 입력으로 처리하지 않는다. 접수 후 읽기 전에 중지된 추가 메시지는 해당 턴에 사용자가 쓴 글로 남기며 별도로 저장하지 않는다. 전송이 거절된 글은 입력창으로 돌려보내고, 전달을 확인하지 못한 질문 답은 ‘답변 전달 확인 필요’로 표시한다.

진행 중 직접 입력 · [전](assets/assistant-copilot-2971/before-question-1440-light-ko.png) / [후](assets/assistant-copilot-2971/after-question-1440-light-ko.png) / [어두움](assets/assistant-copilot-2971/after-question-1440-dark-ko.png) / [1920](assets/assistant-copilot-2971/after-question-1920-light-ko.png)

Ollama 진행 중 답변 · [ACP 1440](assets/assistant-ollama-2983/before-1440-light-ko.png) / [SDK 1440](assets/assistant-ollama-2983/after-1440-light-ko.png) / [어두움](assets/assistant-ollama-2983/after-1440-dark-ko.png) / [1920](assets/assistant-ollama-2983/after-1920-light-ko.png)

ACP로 되돌린 연결은 현재 턴이 끝난 뒤에만 답을 받으므로 그동안 질문 카드에서 답을 고르거나 쓸 수는 있지만 [답변 제출]은 [비활성](../reviews/assets/assistant-question-2609/after-light.png)이고 이유를 hover·keyboard focus 안내에 둔다. 턴이 끝나면 고른 답을 그대로 제출할 수 있다. 진행 중에 온 답은 Host가 ‘Wait for the assistant response to finish.’로 거절한다.
답이 공급자로 나가기 전에 거절되면 질문은 답을 기다리는 상태로 돌아가 다시 답할 수 있다. 보낸 뒤 실패해 공급자가 받았는지 알 수 없을 때만 ‘답변 전달 확인 필요’로 남기고 다시 받지 않는다.
Codex와 Copilot CLI 연결(GitHub Copilot·Ollama)에서 비동기 질문의 답 메시지는 대화 전체에서 원래 질문의 `turnId`와 `requestId`로 짝을 찾는다. 대화를 다시 열거나 답이 새 턴을 시작해도 해당 메시지 자리에 질문 카드를 한 번만 표시한다. 카드에는 비밀 값이 가려진 질문 기록의 `answers`를 쓰고 답 메시지 원문은 표시하지 않는다.
SDK의 차단 질문은 같은 카드에서 답하고, ACP의 자체 질문 확장은 지원하지 않는다.

비서 명단의 선택지 단추는 대화를 열지 않고 패널의 질문 카드와 같은 Host 답 전달 작업(`action: "answer"`)을 부른다. 질문 상태는 Host의 대화가 소유하고 화면은 목록 값을 그리기만 한다. 직접 입력을 허용하는 질문도 단추는 선택지만 보이고 직접 입력은 대화에서 한다. 누르면 그 행의 단추가 전달이 끝날 때까지 비활성이 되고, 끝나면 목록을 다시 읽어 행이 나를 기다림에서 빠진다. 그 대화가 패널에 열려 있으면 답한 대화를 바로 반영해 질문 카드가 답변 기록으로 바뀐다. 명단의 답은 패널이 처리 중인 다른 요청을 기다리지 않는다. Host는 요청마다 답을 한 번만 받고 그다음 답은 ‘Question expired.’로 거절하므로, 카드와 명단으로 거의 동시에 답해도 한 번만 전달된다. 거절·연결 실패는 그 행에 붙는 말풍선(행이 가려지면 알림 센터)으로 사유를 보이고 목록을 다시 읽는다. 다른 질문·질문이 여러 개인 요청·권한 승인은 행을 눌러 대화에서 답한다.
**사용량 줄.** 입력 상자 아래 마지막 줄은 왼쪽에 계정 사용량, 오른쪽에 컨텍스트 비율이다. 공급자가 비율로 준 값만 보이고 없는 값은 만들지 않는다. Codex는 기간별 사용 비율(7일은 ‘주간’)과 비율로 준 개별 한도, SDK로 연결한 GitHub Copilot은 프리미엄 요청과 채팅의 사용 비율이다. Codex의 한도 묶음이 여럿이면 계정의 기본 묶음을 보인다. 80% 이상이면 경고색으로 바꾸고 초기화 시각을 붙인다. 줄은 값이 없어도 자리를 지켜 입력 상자가 움직이지 않으며, 좁으면 값 안에서 끊지 않고 두 줄로 나눈다. 줄 전체가 hover와 keyboard focus의 대상 하나이고 안내에서 토큰 수·계정·기간별 한도와 초기화 시각을 보인다.

**사용량을 다시 읽는 때.** 화면이 떠 있는 것만으로는 공급자에게 묻지 않는다. 사용량을 늘 보이므로 시간마다 물으면 쓰지 않는 동안에도 조회가 쌓이기 때문이다. 화면은 처음 보이거나 숨은 창이 다시 보일 때, 응답이 끝났을 때, 공급자가 준비됐을 때 Host에 묻고, 보이는 동안에는 5초마다 Host가 기억한 값(`cache=current`)만 받는다. 그사이 Host는 다음 일이 있을 때만 기억한 값을 버리고 다음 물음에서 공급자를 한 번 읽는다.

- 응답이 끝났을 때, 계정이 바뀌거나 로그인했을 때, 연결이 끊겼을 때
- 기억한 값의 초기화 시각이 지났을 때
- Codex가 `account/rateLimits/updated`로 알린 한도를 합칠 마지막 값이 없거나 그때 조회가 진행 중일 때. 합칠 값이 있으면 다시 읽지 않고 알림에 있는 필드만 바꾼다. 알림에서 빠지거나 null인 필드는 앞 값을 유지한다.

화면이 보이기 시작할 때의 물음은 1분 안에 읽은 값을 함께 쓴다. 읽지 못한 결과도 다음 일이나 1분이 지난 첫 물음까지 기억한다. 사용량을 보이려고 시작하지 않은 Codex를 띄우지 않는다. 설정의 종합 진단은 Codex 한도를 항상 새로 읽는다.
Codex의 계획(`turn/plan/updated`)이나 컨텍스트 사용량(`thread/tokenUsage/updated`) 알림에 표시할 필드가 빠졌거나 형식이 잘못되면 Host 로그에 기록하고 해당 알림만 건너뛴다.
GitHub Copilot의 사용량 줄 안내는 ‘이 대화’에 공급자가 보고한 컨텍스트·세션 사용량을 보인다. SDK 연결에서는 사용량 줄 안내와 설정 진단의 ‘사용량·한도’에 계정의 프리미엄 요청과 Copilot 채팅을 보인다. 제공량이 0인 항목과 자동 완성은 제외하고 무제한은 그대로 표시한다. 사용 비율은 100에서 `remainingPercentage`를 뺀 값으로 Codex와 같이 ‘N% 사용’으로 표시한다. 초기화 시각은 미래일 때만 보인다. 계정 한도·기간·횟수는 추정하지 않는다.

Host는 로그인한 공유 SDK 연결의 `account.getQuota`를 전송·준비 확인과 별도로 호출한다. 5초 안에 확인할 수 없거나 메서드가 없으면 ‘확인할 수 없음’, 표시할 항목이 없으면 ‘사용량 정보 없음’이다. 다시 읽는 때는 위와 같다. ACP로 되돌린 GitHub Copilot은 계정 한도를 조회하지 않고 사용량 줄 안내에서 한도 정보가 제공되지 않는다고 알린다.

사용량 줄 안내 [밝음](assets/assistant-composer-3025/usage-1440-light-ko.png) / [어두움](assets/assistant-composer-3025/usage-1440-dark-ko.png) / [1920](assets/assistant-composer-3025/usage-1920-dark-ko.png) · 한도에 가까움과 전체 접근 [1440](assets/assistant-composer-3025/near-limit-1440-dark-ko.png) / [340px 패널](assets/assistant-composer-3025/near-limit-340-dark-ko.png)

설정 진단 · [전](assets/assistant-copilot-2971/before-limits-1440-light-ko.png) / [후](assets/assistant-copilot-2971/after-limits-1440-light-ko.png) / [어두움](assets/assistant-copilot-2971/after-limits-1440-dark-ko.png) / [640](assets/assistant-copilot-2971/after-limits-640-dark-ko.png)

Ollama에는 계정·요금·한도가 없으므로 엔진이 보고한 컨텍스트·세션 토큰 사용량만 보이고 계정 안내와 세션 비용은 보이지 않는다.

패널의 캡처는 [비서 패널 기준](ui-patterns-v1.md#비서-패널-시각-확인-1686)을 따른다.

### 결과물 자동 열기 (#2327)

화면에서 시작한 대화에서 비서가 만든 문서·보고서·그림은 `litzio open`으로 그 작업을 보낸 주 창에 보여 준다. 명령은 공급자에 공통으로 전달하는 메시지 맥락의 `submissionId`와 비서의 `LITZIO_HOST_ORIGIN`을 쓴다. 비서가 답변에 적은 파일 링크도 직접 열 수 있다. 자동 열기의 범위는 Host가 허용하는 파일이며 주 창의 즐겨찾기 폴더와 무관하다. 즐겨찾기가 없는 창도 받는다. HTML 결과물도 즐겨찾기 안팎에서 [격리된 HTML 미리보기 탭](editor-ux-shell-v1.md#read-only-html-tabs-2115)으로 자동으로 연다. 파일을 포함하는 즐겨찾기가 없으면 HTML 파일의 폴더를 검사 기준으로 쓴다. 드라이브·공유·파일시스템 최상단에 있는 HTML은 폴더로 옮긴 뒤 열도록 안내한다. [Host 작업과 CLI](http-host-v1.md#file-open-2327)

비서 패널에 초점이 있으면 결과 탭을 바로 활성화한다. 문서 탭이나 [대화 탭](#대화-탭-2349)에 초점이 있으면 결과 탭을 옆 그룹에 표시하고 편집 중인 탭과 키보드 초점을 유지한다. 옆 그룹을 펼칠 수 없는 폭이나 문서 전체 화면에서는 결과 탭을 뒤에 추가한다. 파일 형식 적용은 답변 링크와 탐색기의 기본 열기와 같다. 이미지 미리보기, 파일 정보와 플러그인 선택은 기존 대화 상자를 사용한다.
편집 중에는 탭에 배치할 수 있는 결과만 자동으로 열며, 대화 상자가 필요한 결과는 답변의 기존 파일 링크로 연다.

| 1440px 한국어 | 밝은 테마 | 어두운 테마 |
| --- | --- | --- |
| 비서 패널에 초점 | [전](assets/assistant-open-2327/before-panel-1440-ko-light.png) / [후](assets/assistant-open-2327/after-panel-1440-ko-light.png) | [전](assets/assistant-open-2327/before-panel-1440-ko-dark.png) / [후](assets/assistant-open-2327/after-panel-1440-ko-dark.png) |
| 문서 편집 중 | [전](assets/assistant-open-2327/before-editing-1440-ko-light.png) / [후](assets/assistant-open-2327/after-editing-1440-ko-light.png) | [전](assets/assistant-open-2327/before-editing-1440-ko-dark.png) / [후](assets/assistant-open-2327/after-editing-1440-ko-dark.png) |

문서 편집 중 결과를 연 [640px](assets/assistant-open-2327/after-editing-640-ko-dark.png)과 [1920×1080](assets/assistant-open-2327/after-editing-1920-ko-dark.png) 화면도 위 규칙을 따른다.

### 문서 도구와 이미지

Codex dynamic tools와 GitHub Copilot·Ollama의 HTTP MCP는 같은 Host 도구 정의와 실행을 사용한다.

`create_document` 입력 양식과 안내는 `path`와 `title`을 필수로 지정하고 본문은 `operations`와 `blocks` 중 하나만 받는다고 명시한다.
문서 도구가 허용하지 않는 입력 필드를 거절할 때 해당 필드와 허용 필드를 알려 준다.
MCP endpoint는 세션과 활성 턴에 묶이며 daemon 인증을 뜻하지 않는다.
터미널에서 Codex 대화를 이어갈 때도 CLI와 제품 안내 스킬을 사용한다.
비서 결과물은 자동으로 열거나 답변 본문의 링크와 탐색기에서 연다. CLI 생성은 경로와 검사 결과를 보고한다.
이미지 가져오기는 자산을 즉시 복사하고 상대 경로를 반환하며 본문 삽입과는 별개다. 자산은 명시적으로 지울 때까지 남는다.
삽입 방법과 무관하게 `litzio check`로 그림 경로를 확인한다. URL과 절대 경로, 문서 폴더 밖으로 벗어나는 경로 등 Host가 거부하는 경로는 검사에서 제외한다. 경고가 없어도 모든 그림 파일이 존재한다고 단정할 수 없다.

## 현재 한계

다음은 소유자가 정한 제약이 아니라 현재 구현의 한계다. 실제로 막히는 사례가 나오면 고친다.
판단이 끝나지 않은 항목도 미래 의무나 새 결정으로 바꾸지 않고 현재 상태만 적는다.

1. 파일 변경 보기·되돌리기는 공급자 편집 이벤트가 있는 기존 UTF-8 파일 중 1 MiB 이하만 제공한다. 셸 직접 쓰기·생성·삭제·이동·이진 파일·diff 불일치는 경로만 남긴다. 같은 대화에서 서로 다른 파일의 이름이 겹치면 변경 행, 동작 단추의 접근 가능한 이름, 변경 보기 대화상자 제목에 문서 탭과 같은 최단 상위 폴더 구별자를 붙인다. 원문 비교가 고정 크기·줄 수 한도를 넘으면 전체 비교 한도 안내를 표시한다. 일시적인 요청 실패에는 재시도를 제공한다.

   1440px 한국어 화면에서 [변경 행 라이트](assets/assistant-rows-2313/after-rows-1440-ko-light.png)·[다크](assets/assistant-rows-2313/after-rows-1440-ko-dark.png)와 [한도 안내 라이트](assets/assistant-rows-2313/after-limit-1440-ko-light.png)·[다크](assets/assistant-rows-2313/after-limit-1440-ko-dark.png)를 확인할 수 있다.

2. 해당 대화에서 답변이 진행 중이면 파일 변경 보기와 되돌리기를 모두 거절한다.

3. 변경 보기·되돌리기는 같은 Host 세션에서 해당 대화·턴에 기록한 파일만 지원한다. 열린 폴더 목록과 무관하게 Host 접근 범위와 기록한 정규 경로를 다시 확인한다. 한 번 되돌렸거나 Host를 재시작하면 그 기록을 다시 쓸 수 없다.

4. 첫 메시지로 대화가 만들어진 뒤 공급자는 고정된다. 다른 공급자는 새 대화로 시작한다.

5. 실행 중 모델·추론 강도·일부 Copilot 설정은 잠긴다. ACP 연결에서는 추가 메시지를 현재 턴이 끝난 뒤 보낸다. ACP로 되돌린 GitHub Copilot의 CLI 추론 강도 변경은 새 대화가 필요하다. Ollama는 다음 전송에 적용한다.

6. Host 재시작 뒤 저장된 대화 권한은 현재 전역 기본값 이하로만 복원한다. 그보다 높은 권한은 사용자가 다시 선택한다.

7. 공급자 원본 로그의 외부 열기는 로컬 Desktop에서 ID·공급자·파일을 검증한 경우만 지원한다. 브라우저는 비활성화하며 경로를 추정하지 않는다.

8. Host는 전송 직전에 첨부를 다시 확인한다. 제한 권한의 첨부는 탐색기에 보이는 그 턴의 폴더 안 파일만 허용한다. 예외는 Host가 저장·검증한 해당 대화의 붙여넣기 이미지와 [지정 폴더만으로 실행하는 업무 흐름의 Markdown 원본](#권한-모드)이다. 전체 접근은 Host Roots 안에서 숨김 파일을 포함한 일반 파일을 허용하며 폴더·경로 중의 심볼릭 링크·사라진 파일을 거절한다. 공용 선택 목록은 숨김 항목을 표시하지 않는다.

9. 별도 Codex 홈 격리는 도입하지 않았다. 기존 전역 지시문이 들어올 수 있으며, 과거 ADR-0013의 도입 조건을 현재 비서의 새 의무로 삼지 않는다.

10. 실제 AI 수락 검증은 일상·핵심 업무·플러그인 제작별 기준이 다르다. 이는 [검증 절차](../test/README.md#비서-수락-시험-수동-측정)와 [저장소 검증 기준](../../AGENTS.md#verification)의 현재 운영이며 제품 권한 제약이 아니다.

11. `/`에서 스킬을 고르면 칩과 `$name`을 넣는다. 공급자를 바꾸면 선택을 비운다. 전송 때 토큰이 남은 선택의 이름과 경로를 다시 확인한다. Codex는 작업 폴더 기준 활성 목록과 전용 스킬 입력을 쓴다. GitHub Copilot과 Ollama는 비서 작업 폴더의 스킬만 보인다. 두 공급자에는 맥락 JSON에 선택 경로를 넣고 읽도록 안내하며 SDK에서는 `SKILL.md`를 파일로 첨부한다. 이는 명시 선택 처리이며 범용 에이전트의 모든 스킬 접근을 제한한다는 뜻이 아니다.

   스킬 선택기 캡처: [목록](assets/assistant-skills-1047/list-1440-light-en.png), [선택 토큰](assets/assistant-skills-1047/chip-1440-light-en.png).

12. 파일 변경 전후 내용은 대화 소유 Host 메모리에만 있어 Host 재시작 뒤 행동을 복원하지 않는다. 로그 존재가 대화 재개나 모든 입력·결과의 무손실 보존을 보장하지 않는다.

13. 열린 탭의 경로 표기가 canonical 경로와 다르면 되돌리기 전 미저장 확인·이후 재읽기가 적용되지 않을 수 있다. 저장 시 revision 충돌 보호는 남는다.

14. 제한 권한에서는 `litzio` 쓰기 명령이 app-reset guard에 참여하지 못해 실행되지 않으며 비서는 본문 직접 편집을 쓴다(읽기 전용의 편집 제한은 유지). guard 보호를 유지하기 위한 현재 한계다.

15. 이미지 붙여넣기와 경로를 알 수 없는 이미지 끌어 놓기는 기존 HTTP 요청 바이트 한도를 따른다.

16. Host는 Ollama가 실제로 쓸 컨텍스트 길이를 읽지 않는다. 모델 파일의 `num_ctx`만 API로 보이고 서버 기본값·환경 변수 값은 모델을 적재하기 전에는 보이지 않기 때문이다. Copilot CLI는 자체 기본 한도로 사용량을 표시하며, Ollama의 컨텍스트가 요청보다 작으면 Ollama가 요청을 잘라 답이 틀어질 수 있다. 선택한 추론 강도는 Ollama 요청의 `reasoning.effort`로 전달되지만, 모델이 그 값을 구분하는지는 모델마다 다르다.

## 검증

자동 검증 명령과 통과 조건은 [비서 자동 검증](../test/README.md#비서-자동-검증)을 따른다.
실제 AI 동작의 수락 기준과 실행법은 [비서 수락 시험](../test/README.md#비서-수락-시험-수동-측정)을 따른다.
정적 문서·코드 대조, fixture 통과, 실제 AI 실행과 사람의 업무 수락은 각각 구분해 보고한다.
#1589 칩 시각 확인: [1440 라이트](assets/assistant-paste-1589/light-1440-ko.png) · [1440 다크](assets/assistant-paste-1589/dark-1440-ko.png) · [640 다크](assets/assistant-paste-1589/dark-640-ko.png).

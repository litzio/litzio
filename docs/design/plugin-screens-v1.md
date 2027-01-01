# 플러그인 화면 코드 계약

- Status: Implemented
- Authority: [ADR-0022](../adr/0022-plugin-screen-code.md), [ADR-0028 §4](../adr/0028-timeseries-open-paths.md#4-모든-플러그인에서-화면은-선택-사항이다), [실행·제작 계약](plugin-stage1-v1.md).
- Last verified: 2026-12-29 — SDK의 디자인 안내가 작업별 참조에 들어가는지 대조하고, 격리 Host에서 화면 예제의 세 파일을 CLI로 검증했다. 화면 렌더링은 확인하지 않았다.

화면은 선택 사항이다. [신분증](plugin-stage1-v1.md#신분증)에 `screen`이 없으면 Host는 불러오는 중과 활성화 후 모두 화면 목록에 항목을 만들지 않는다. [플러그인 작업 탭](editor-ux-shell-v1.md#plugin-settings-2125)와 CLI의 플러그인 목록에는 표시되며 작업 막대·커맨드센터와 알림에는 해당 플러그인의 화면 열기 동작이 없다.

## 연결 수명

화면 목록과 진입 대상은 단일 연결이다. 화면을 열 때 client를 캡처하며 탭을 다시 그려도 다른 client를 선택하지 않는다. Desktop 화면은 검증한 daemon 인스턴스에 고정된다. 주소가 같아도 Host 교체를 확인한 뒤 이전 화면 client는 전송을 거절한다. 인스턴스 확인을 지원하는 daemon은 교체를 관측하기 전에 도착한 이전 인스턴스의 API 요청도 거절한다. 새 Host에 연결한 뒤에는 진입점에서 화면을 다시 열어 그 Host의 client를 선택한다. 화면/tab의 기존 id/key와 열린 폴더 범위는 유지한다.

인스턴스 검사를 지원하는 Desktop daemon(`screenInstanceGuard: true`)에서는 연결 확인이 실패해 상태가 끊김으로 표시되는 동안에도 이미 열린 화면과 진행 중 요청을 유지한다. 요청은 자신의 결과로 끝난다. 트레이나 바로 가기로 창을 다시 열어 연결을 시도할 때도 주 창과 떼어낸 창 모두 이 규칙을 따른다. 창을 다시 열어 시도한 연결이 거듭 실패해도 마지막으로 확인한 연결 정보와 화면 입력을 유지한다. 주기 확인에서 같은 인스턴스가 다시 응답하면 별도 조작 없이 연결 표시가 복구된다. 인스턴스 검사를 지원하지 않는 daemon에서는 연결 확인이 실패하면 화면을 내리고 화면의 진행 중 요청을 취소한다. daemon 종료나 교체가 확인되거나 사용자가 **다시 연결** 또는 **강제로 다시 시작**을 실행하면 화면을 내린다. 이때 화면에 저장하지 않은 입력은 사라진다. 사용자가 **다시 연결**을 눌러 같은 daemon에 연결해도 새로 화면 코드를 읽어 실행한다.

연결 확인 시간 초과 중 저장을 기다리는 1440px 합성 화면은 [밝은 테마](assets/plugin-screen-connection-1738/after-1440-light.png)와 [어두운 테마](assets/plugin-screen-connection-1738/after-1440-dark.png)에서 확인할 수 있다.

화면 목록은 창이 보이는 동안 2초마다, 창이 다시 보이거나 focus를 얻을 때도 다시 읽는다. 작업 막대와 파일 메뉴는 그 목록으로 다른 클라이언트의 설치·활성화·비활성화·제거·reload를 반영한다(#1490, #2018). 같은 창의 변경은 기존 plugins-changed 통로로 갱신한다. 같은 창의 비서 턴이 완료·실패·중지되거나 명령·도구 활동이 끝나면 이 통로로 작업 막대·열린 플러그인 화면·플러그인 작업 탭의 목록을 다시 읽으며, 짧은 간격의 활동 완료는 한 번으로 묶는다(#1937). 주 창과 떼어낸 창은 각각 탭 수와 관계없이 한 번에 목록 하나를 읽는다. 열린 탭은 같은 연결에서 성공한 창의 목록을 공유하고 비활성화·제거 시 Unavailable을 표시한다. 목록 요청 실패만으로 열린 화면을 내리지 않는다. 같은 연결에서 화면 목록·처리 코드 알림·새 버전 정보와 첫 응답 여부가 같으면 창을 다시 그리지 않는다. 이때도 화면 점검 요청은 전달하며, 코드 요청이 실패한 탭은 다음 목록을 성공적으로 읽을 때 다시 시도한다.

지금 하지 않는 것: Host push 통로와 focus 전환 없이 나란히 열린 모든 창의 즉시 동기화. 다시 볼 조건: 여러 클라이언트 동시 사용이 실제 불편으로 보고될 때.

## 화면 실행

SDK 0.67.0부터 주 창의 선택 prop `openAccountConnections?: (options?: { service?: "jira"; connect?: boolean }) => void`는 설정의 [계정 연결](plugin-stage1-v1.md#계정-연결)을 연다. `{service:"jira", connect:true}`이면 미연결 시 연결 입력으로, 이미 연결했으면 상세로 들어간다. 등록이 끝나면 설정을 닫고 호출한 화면으로 돌아간다. 떼어낸 창은 이 prop을 제공하지 않는다. 처리 코드에서 상태를 다시 조회하며 화면에서 PAT나 쿠키를 요구하지 않는다.

플러그인의 유일한 화면 형식은 React JS/JSX 코드다. manifest의 `screen`과 `screens[].entry`는 artifact 내부 진입 파일이다. default export 컴포넌트는 `React`, `ui`, `invoke`, `storage`, `saveDocument`, `pickPath`, `openDocument`, `confirm`, `openScreen`, `channel`, `setCurrentFile`, `setUnsaved`, `language`와 선택 prop `currentFileRevision`을 받는다. [파일 동작](#파일-동작으로-열기-2018)이나 [`openScreen`의 `file` 옵션](#화면을-파일별로-열기-2380)으로 화면을 열거나 활성화하면 선택 prop `fileOpen`으로 대상 파일을 받는다. 처리 코드 알림으로 열면 선택 prop `notificationOpen`을 받는다. React는 앱 인스턴스를 공유하고 CSS 토큰·글꼴은 같은 화면 트리에서 상속한다. 플러그인 화면에서 본체의 문서 본문 스타일은 `DocumentView`와 `LinkedDocumentView`의 문서 영역에만 적용한다. 화면의 다른 요소가 `list`, `heading`, `paragraph`, `table` 같은 클래스 이름을 써도 문서용 들여쓰기·여백·서체를 적용하지 않는다.

Host는 로컬 출처를 복사하고 설치본 안에서 필요한 esbuild 번들을 준비한다. 설치본 검증에서 컴파일한 화면 코드는 같은 작업의 활성화에 재사용한다. 실행 시 npm 설치나 원격 import 해석을 하지 않는다. 화면 번들은 압축하며 inline sourcemap을 붙이지 않고, 패키지 `exports`는 `module`·`production` 조건을 함께 해석한다. `.css` import는 CSS 본문을 기본 문자열 export로 번들하므로 화면이 `<style>`로 직접 넣으며, 별도 CSS·글꼴 자산 서빙 경로는 제공하지 않는다. 압축된 화면 번들은 최대 32 MiB까지 허용하며 한도를 넘으면 대상 파일과 크기를 오류로 알린다. 불러오는 중에도 검증한 manifest의 화면 이름과 아이콘을 목록에 제공한다. 이때 목록의 `activation`은 Host가 정한 `loading` 또는 `slow`이며, 작업 막대는 아이콘을 흐리게 표시하고 Tooltip에서 불러오는 중임을 알린다. 탭을 열면 불러오는 중을 표시하며, 준비되면 같은 탭에서 화면 코드와 설치본 digest revision을 읽어 연다. 플러그인이 맡은 [파일 탭](assets/boot-2970/file-after-1440.png)은 목록·활성화와 화면 코드 로딩을 기다릴 때 제자리 상태 안에 공용 Status의 progress 표시를 함께 둔다. 목록에서 화면이 사라지면 사용할 수 없음을 표시한다. 1440px 기준 화면은 [작업 막대](assets/plugin-startup-1918/activity-1440-light.png)와 [열린 탭](assets/plugin-startup-1918/screen-1440-light.png)이다. 원본을 편집해도 화면 revision은 유지되며, 다시 읽기가 성공하면 새 설치본의 revision을 제공한다. 대상 Host의 `/api/plugin-screens`의 screens 작업은 화면 목록과 선택적 코드를 반환한다. 파일 동작 조회도 같은 경로를 사용한다. 클라이언트는 CSP script-src의 blob 모듈로 실행한다. 샌드박스·iframe·권한 모델·서명·버전 협상은 만들지 않는다.

`invoke(localOperationId,input)`는 자기 plugin과 해당 화면의 HostClient에 고정한다. 공개 작업은 schema·effect·receipt를 공유하고 화면 전용 handler는 JSON을 전달한다. Core 문서 의미나 공식 저장을 화면에서 우회하지 않는다. disable·reload 및 위 연결 수명 조건에 따라 이전 화면을 내린다. 창은 화면 점검 요청도 함께 받는 코드 없는 목록을 기본 우선순위로 요청한다. 화면 진입점이 있는 탭은 목록의 codeRevision이나 activation이 바뀌면 코드를 다시 받는다. 창을 다시 표시하면 즉시 확인한다. 숨긴 동안에도 비서의 명시적인 화면 점검은 처리한다. 파일 감시·자동 reload는 아니다. import/render/cleanup 오류는 해당 화면에서 격리한다. async/event 오류는 작성자가 catch한다. 불러오는 중이거나 화면 코드를 실행할 수 없으면 화면 본문 자리를 상태로 바꾼다. 이미 열린 화면의 카탈로그 갱신 실패는 알림 센터에 표시한다. 화면 제작자는 [피드백의 세 자리](#피드백의-세-자리-2206)를 사용한다.

invoke 실패는 Error.message에 Host가 정리한 텍스트를 담고 code(명시적 PluginPublicError일 때), errorKind, inputIssues, receipt를 덧붙인다. 예: `invoke("lookup", input).catch(e => setError(e.code ? e.code + ": " + e.message : e.message))`. 일반 텍스트로 표시하고 innerHTML로 삽입하지 않는다. 입력 진단의 필드 경로·이유와 공개 오류의 code/message 제한은 [실행 계약](plugin-stage1-v1.md#호출자에게-전달하는-실패-1634)을 따른다. 성공 반환값은 계속 result이며 receipt를 씌우지 않는다. 실패 receipt가 uncertain이면 대상을 확인한 뒤 재시도 여부를 결정한다.

### 화면을 나란히 열기 (#2208)

화면을 제공할 때 기본은 한 화면이다. 사용자가 두 화면을 동시에 나란히 보며 따로 배치해야 할 때만 화면을 나눈다. 그 밖에는 한 화면 안에서 나눈다.

신분증의 `screen`은 대표 화면 `main`이다. 선택 `screens`에 `{id,title,icon?,entry}`를 더할 수 있다. `id`는 소문자 영문자로 시작하며 소문자 영숫자와 점·하이픈으로 연결한다. 중복 ID와 `main`은 거절한다. 아이콘은 [Lucide 아이콘 이름](plugin-stage1-v1.md#신분증-아이콘-2737)을 사용하고 생략하면 `LayoutDashboard`다. `entry`는 패키지 내부 파일이다. 각 진입점은 같은 번들 검증·32 MiB 상한·설치본 revision을 사용한다. 번들 출력 경로가 Host 진입 파일이나 화면 원본 또는 다른 진입점의 번들 출력과 같으면 manifest 검증과 번들이 `screen_bundle_collision` 공개 오류로 거절한다. 대소문자 차이도 충돌로 판정하며 첫 파일을 쓰기 전에 검사한다.

주 창은 `/api/plugin-screens`의 `{action:"screens",screenCode:false}` 응답에서 플러그인 ID별 `badges`를 화면 목록과 함께 관찰한다. SDK 0.60.0의 Node 처리 코드가 `context.setBadge`로 정한 배지는 대표 화면 진입점에만 표시한다. 화면 코드에서 바꿀 때는 처리 작업을 호출한다.

작업 막대에는 대표 화면을 선언한 플러그인마다 아이콘 하나를 표시한다. 커맨드센터에는 선언한 화면마다 열기 항목을 표시한다. 항목 이름은 대표 화면이 `LitzSim: 열기`(영어 `LitzSim: Open`), 추가 화면이 `LitzSim: 파형 열기`(영어 `LitzSim: Open 파형`)다. 플러그인 이름과 화면 제목은 신분증에 적힌 그대로 쓴다. 플러그인 ID는 표시하지 않고 검색어로만 쓴다([바꾸기 전](assets/plugin-command-labels-3057/before-1440-light.png), 바꾼 뒤 [밝은 테마](assets/plugin-command-labels-3057/after-1440-light.png)·[어두운 테마](assets/plugin-command-labels-3057/after-1440-dark.png)). 두 진입점과 파일을 지정하지 않은 `openScreen`은 화면마다 하나인 파일 없는 탭을 연다. 기본 동작은 이미 열린 탭을 기존 문서 그룹에서 활성화하는 것이다. 커맨드센터의 열린 탭 검색에는 파일로 연 탭도 따로 표시한다. `openScreen`은 같은 플러그인의 화면 열기 요청을 받아들이면 `true`를 반환한다. 새 화면은 호출한 화면의 문서 그룹에 열고, `beside: true`이고 분할할 수 있으면 다른 그룹에 연다. 다른 그룹이 없으면 오른쪽에 만든다. 분할할 수 없는 폭이나 전체화면에서는 호출한 그룹을 쓴다. 선언하지 않은 화면이나 현재 열 수 없는 화면은 `false`를 반환한다. 화면 열기는 창의 상호작용이다.

합성 회로 화면에서 파형을 여는 예는 [열기 전](assets/plugin-multi-screens-2208/1440-before.png), 1440px [밝은 테마](assets/plugin-multi-screens-2208/1440-light.png)·[어두운 테마](assets/plugin-multi-screens-2208/1440-dark.png), [1920×1080](assets/plugin-multi-screens-2208/1920-light.png), [640px의 한 그룹](assets/plugin-multi-screens-2208/640-dark.png)에서 확인할 수 있다.

### 화면 확인 (#2546)

[화면 확인 명령](http-host-v1.md#plugin-screen-check-2546)은 사용자의 주 창에 [결과물 자동 열기](main-agent-v1.md#결과물-자동-열기-2327)와 같은 배치와 초점으로 화면 탭을 연다. 열린 폴더가 없어도 파일 지정 여부와 관계없이 화면을 확인할 수 있다. `--file`을 주면 Host가 파일 접근 범위를 확인하고 창은 전달받은 경로를 `fileOpen.path`로 쓴다. 탭 식별은 아래 `openScreen(id, {file})`과 같되, 확인한 경로 문자열을 그대로 쓰므로 열린 탭과 ASCII 대소문자만 다른 드라이브·UNC 표기를 맞추지 않는다. 열린 탭은 재사용한다. 떼어 낸 창에 있는 화면이나 진행 중인 작업 때문에 열 수 없는 화면은 이유를 돌려준다.

창은 Host가 지정한 설치본 revision을 확인한다. 실행 중인 판이 다르면 즉시 화면 코드를 다시 읽는다. 해당 판의 코드가 불러와지거나 오류로 끝나고 진행 중인 `invoke`가 500ms 동안 없으면 `settled: true`다. 창에서 확인을 시작한 뒤 15초가 지나면 그때까지 모은 오류와 `settled: false`를 반환한다. 지정한 판을 확보하지 못하면 확인 실패로 처리한다.

`--capture`를 주면 준비 판정 뒤 그리기가 반영된 다음 프레임에서 주 창의 해당 화면 본문만 찍는다. 화면 제목과 내용은 포함하고 탭 막대와 주변 패널은 제외한다. 뒤에 열린 탭이나 대화상자에 가려진 화면은 찍지 않는다. Desktop에서만 지원하며 [캡처 실패 이유](http-host-v1.md#plugin-screen-check-2546)와 오류를 함께 받을 수 있다. 확인한 탭은 자동으로 닫지 않는다. 플러그인에 캡처 prop이나 SDK 기능을 제공하지 않는다.

오류는 탭에서 실행 중인 화면 코드 revision마다 최근 20개를 메모리에 두고 다시 확인할 때도 포함한다. 판이 바뀌거나 탭이 닫히면 비운다. 각 항목은 `{kind, message}`이며 문구는 2,000자 이내다. 불러오기 실패는 `load`, 그리기 실패는 `render`, 화면 모듈 주소가 파일명이나 스택에 있는 잡히지 않은 오류와 Promise 거절은 `uncaught`다. `invoke` 실패는 `kind: "invoke"`와 호출한 `operation`을 담는다. 문구에는 Host가 공개한 오류 코드와 메시지만 쓰며 입력과 결과는 담지 않는다. 공개 문구를 받지 못하면 일반 실패 문구를 쓴다. 화면을 내리거나 판을 바꿀 때 리치오가 취소한 호출은 오류에 포함하지 않는다.

### 화면을 파일별로 열기 (#2380)

SDK 0.44.0 이상에서 `openScreen("waveform", {beside: true, file: fileOpen.path})`처럼 대상 파일을 지정할 수 있다. `setCurrentFile`과 같은 Host 절대 경로 형식과 표기를 적용하며 SDK 0.62.0 이상에서는 열린 폴더 밖의 경로도 받는다. 형식에 맞지 않는 값은 `false`를 반환한다. 열기 요청을 받을 때 파일의 존재 여부와 Host 파일 정책은 검사하지 않으며, 탭이 파일을 관찰하거나 비서에게 전달할 때 Host가 확인한다.

`file`에는 `fileOpen.path`, `currentFileRevision.path`, `pickPath` 결과의 `path`처럼 리치오가 준 경로를 그대로 넘긴다. 구분자는 `setCurrentFile`과 같이 하나로 맞춘다. 탭은 Host 표기 문자열로 식별한다. 드라이브·UNC 경로가 같은 화면의 열린 탭(떼어낸 창 포함) 파일과 ASCII 영문자의 대소문자만 다르면 Windows에서 같은 파일이므로 그 탭의 표기를 써서 새 탭을 만들지 않으며, 탭의 `setCurrentFile`도 그 탭의 진입·현재 파일 표기를 따른다. 그 밖의 문자(예: `k`와 켈빈 기호 U+212A)는 Windows에서도 서로 다른 파일일 수 있으므로 그대로 비교한다. `/`로 시작하는 경로는 모든 차이를 구분한다. 다른 표기로 열면 별도 탭이 생기고 그 탭에는 원래 경로의 탐색기 이름 변경·삭제 추적이 적용되지 않는다.

플러그인 ID·화면 ID·진입 파일 경로가 같으면 기본 동작은 [파일 동작으로 연 탭](#파일-동작으로-열기-2018)과 같은 탭을 활성화하는 것이다. 새 탭의 배치는 `beside` 규칙을 따른다. 열거나 활성화한 화면은 `fileOpen` prop으로 진입 파일과 새 요청 번호를 받는다. `openScreen`으로 열면 `actionId`는 빈 문자열이며, 화면에 파일 동작 선언이 없어도 전달한다. 이 탭에도 기존 화면 탭의 미저장 보호, 숨김 상태 유지, 파일 이름 변경·이동·삭제 추적, 창 이동 및 다시 열기가 적용된다.

다른 화면에서 `openScreen("main", {file})`을 호출하면 해당 파일로 열려 있는 대표 화면 탭을 활성화하고, 해당 탭이 없으면 파일 이름을 제목으로 한 대표 화면 탭을 연다.

SDK 0.47.0 이상에서는 `openScreen("waveform", {beside: true, file: fileOpen.path, ifAbsent: true})`처럼 같은 탭이 없을 때만 열 수 있다. 이 창이나 떼어 낸 창에 같은 탭이 있으면 배치·그룹별 활성 탭·초점·`fileOpen`을 그대로 두고 `true`를 반환한다. `file`을 생략하면 같은 플러그인과 화면의 파일 없는 탭을 찾는다. 대상이 없으면 요청에 지정한 배치와 초점 규칙으로 열며, 유효하지 않은 경로 등 거절하는 요청은 `false`를 반환한다. SDK 0.47.0 미만의 Host는 이 옵션을 무시하고 일반 열기를 적용한다. 이 옵션이 필수라면 신분증 `description`과 배포 안내에 SDK 0.47.0 이상을 적고 `--min-sdk 0.47.0` 이상으로 게시한다.

SDK 0.48.0 이상에서 `openScreen("waveform", {file: fileOpen.path, preserveFocus: true})`를 쓰면 호출한 화면이 속한 그룹의 활성 탭과 키보드 초점을 유지한다. `beside`를 생략해도 새 탭은 다른 그룹에 열어 그 그룹에서 활성화한다. 다른 그룹이 없으면 분할할 수 있을 때 오른쪽에 만들며, 좁은 창이나 탭 전체화면처럼 새 탭을 다른 그룹에서 보여줄 수 없으면 `false`를 반환한다. 이미 열린 대상이 다른 그룹에 있으면 그곳에서 활성화하고, 같은 그룹이나 떼어 낸 창에 있으면 그대로 두고 `true`를 반환한다. `ifAbsent: true`를 함께 쓰면 기존 탭에 대한 `ifAbsent` 규칙이 우선한다. SDK 0.48.0 미만의 Host는 `preserveFocus`를 무시하고 지원하는 옵션으로 연다. 이 옵션이 필수라면 신분증 `description`과 배포 안내에 SDK 0.48.0 이상을 적고 `--min-sdk 0.48.0` 이상으로 게시한다.

SDK 0.34부터 0.43까지는 `file` 옵션을 무시하고 파일 없는 탭을 연다. 파일별 탭이 필수인 플러그인은 신분증 `description`과 배포 안내에 SDK 0.44.0 이상을 적고 `--min-sdk 0.44.0` 이상으로 게시한다.

합성 회로 두 개와 파일별 파형 탭을 연 예는 1440px [밝은 테마](assets/plugin-file-tabs-2380/1440-light.png)·[어두운 테마](assets/plugin-file-tabs-2380/1440-dark.png)와 [1920×1080](assets/plugin-file-tabs-2380/1920-light.png)에서 확인할 수 있다.

### 화면을 다른 창으로 옮기기 (#2221)

대표 화면과 추가 화면의 탭 메뉴에서 **새 창으로 옮기기**와 **주 창으로 돌려보내기**를 쓴다. 주 창에서 화면 탭을 창 밖으로 끌어 놓아도 새 창으로 옮기며, 저장하지 않은 변경이 있으면 옮기지 않고 메뉴와 같은 안내를 알림 센터에 보인다([탭 이동](editor-ux-shell-v1.md#move-a-document-to-another-window-2221)). 같은 브라우저의 다른 주 창에서도 탭을 추가하기 전에 떼어낸 창의 소유권을 조회하고, 이미 떼어낸 화면을 다시 열면 기존 창을 앞으로 가져온다. 화면은 양방향 이동 때 새로 마운트되며, 플러그인이 처리 코드·저장소·파일에서 필요한 상태를 다시 읽는다. 떼어낸 화면도 비활성화·제거·다시 읽기·Host 교체 시 [연결 수명](#연결-수명)을 따른다.

떼어낸 화면의 `openScreen`은 주 창의 현재 그룹을 기준으로 동작한다. `beside: true`이면 주 창에서 같은 분할 규칙을 적용하며, 일반 열기는 이미 열린 대상을 그 자리에서 활성화한다. `ifAbsent: true`이고 이미 열린 대상이 있으면 현재 창과 탭의 초점을 유지한다. `preserveFocus: true`이면 주 창의 현재 그룹을 기준으로 다른 그룹 규칙을 적용하고, 떼어 낸 창에 키보드 초점을 유지한다. `openDocument`와 저장 후 열기는 주 창의 문서 탭을 사용한다. 새 파일의 이름과 위치는 떼어 낸 창에서 고른다.

파일로 연 화면은 같은 화면 ID와 파일 경로를 함께 써서 떼어낸 창의 소유권을 확인한다. 일반 열기 요청의 대상 탭을 같은 브라우저의 다른 주 창이 떼어냈다면, 알림 센터에서 해당 주 창에서 파일을 열도록 안내한 뒤 떼어낸 창에 포커스를 요청한다. 떼어낸 화면의 진입 파일이나 화면이 `setCurrentFile`로 알린 현재 파일의 이름 변경·이동·삭제에는 문서 탭과 같은 주 창 복귀 안내를 사용한다. 떼어낸 탭의 시작 복원 기록에는 화면, 진입 파일 경로와 `actionId`를 기억한다. 시작 때 살아 있는 소유 창이 없고 화면과 파일을 사용할 수 있으면 주 창에 다시 연다. `actionId`가 있으면 일치하는 파일 동작도 사용할 수 있어야 한다. 복원한 화면은 기억한 `path`, `actionId`와 새 요청 번호를 `fileOpen`으로 받는다. 주 창에 복귀하거나 시작 복원이 성공하면 그 창이 기록을 지운다. 사용자가 떼어낸 창만 닫으면 자식 창을 소유한 주 창이 기록을 지운다.

1440px 한국어 화면에서 회로를 실행한 [주 창](assets/plugin-windows-2221/plugin-windows-main-1440-light.png)과 결과를 받은 [떼어낸 파형 창](assets/plugin-windows-2221/plugin-windows-detached-1440-light.png)을 확인할 수 있다. 어두운 테마는 [주 창](assets/plugin-windows-2221/plugin-windows-main-1440-dark.png)과 [파형 창](assets/plugin-windows-2221/plugin-windows-detached-1440-dark.png)이다.

다른 주 창에서 같은 파일을 열 때의 안내는 [밝은 테마](assets/plugin-windows-2221/plugin-file-actions-detached-refusal-1440-light.png)와 [어두운 테마](assets/plugin-windows-2221/plugin-file-actions-detached-refusal-1440-dark.png)에서 확인할 수 있다.

### 화면 사이 신호 (#2208)

`channel.post(message)`는 같은 연결에 열린 같은 플러그인의 다른 화면 구독자 중 화면 revision이 같은 곳에 창을 넘어 JSON 값을 보낸다. revision은 Host가 화면에 제공하는 설치본 digest다. Desktop에서는 검증한 daemon 인스턴스도 같아야 한다. `channel.subscribe(handler)`가 반환한 함수로 구독을 해제할 수 있다. React에서는 Effect의 정리 함수로 반환한다. 탭을 닫거나 reload에서 새 화면 revision을 읽거나 연결 교체로 화면이 내려가면 해당 구독도 해제된다. 발신 화면에는 전달하지 않고, 뒤늦게 구독한 화면에 지난 신호를 재생하지 않는다.

메시지는 직렬화된 JSON의 UTF-8 크기로 최대 4 KiB다. 상한을 넘으면 `post`가 `screen_channel_limit`, JSON 값이 아니면 `screen_channel_invalid_message` 공개 오류를 던진다. 데이터는 한 곳(Node 처리 코드·저장소·파일)에 두고 화면 사이 통로로는 바뀜 신호만 보낸 뒤 각 화면이 다시 읽는다. 늦게 열린 화면도 같은 곳에서 현재 상태를 읽는다.

Host SDK 0.42.0 이상에서는 처리 코드가 상태를 저장한 뒤 `await context.postScreenSignal?.({type:"view-changed"})`로 같은 신호를 보낼 수 있다. 기존 `channel.subscribe`가 같은 플러그인·설치본 digest의 열린 구독자에게 전달한다. 숨긴 화면 탭, 파일별 탭, 떼어낸 창도 구독을 유지하는 동안 받는다. 각 창은 기존 폴더·파일 변경 확인 때 신호를 함께 읽으며 비서 턴이 끝나면 즉시 한 번 확인한다. 창의 폴링이 멈추거나 지연되면 신호를 놓칠 수 있다. 구독을 시작할 때 저장된 현재 상태를 읽고 이후 신호를 받을 때 다시 읽는다.

Host 신호도 같은 4 KiB JSON 규칙과 공개 오류 코드를 적용한다. Host는 활성화별로 최근 8개를 순서대로 조회할 수 있게 두며 각 신호는 15초 후 조회에서 빠진다. 조회 위치는 창별로 관리하고 저장소나 화면 응답에 의존하지 않는다. 비밀값은 Host의 공개 출력 규칙대로 처리한다.

### 화면 저장소

`storage.get(key)`, `storage.set(key, value)`, `storage.delete(key)`는 비동기이며 고정 HostClient와 자기 플러그인 ID에 묶인다. 화면과 handler는 [같은 저장소](plugin-stage1-v1.md#플러그인-저장소)를 사용한다. 예를 들어 `await storage.set("view", {order: "latest"})`로 저장한 뒤 `await storage.get("view")`로 복원한다. 실패는 `Error`의 message와 code로 확인하고, Host 응답에는 기존 errorKind와 receipt도 따른다.

`get`은 탭 수명에 따라 취소될 수 있고, `set`·`delete`는 탭을 닫을 때 보낸 요청도 이어서 처리할 수 있도록 탭 수명 signal을 사용하지 않는다. 세 메서드 모두 고정 연결을 확인한다.

### 피드백의 세 자리 (#2206)

1. 작업 결과와 백그라운드 소식은 [ui.Notifications](#화면-알림-2056)로 보낸다. 작업 시작 시 그 작업의 이전 오류를 해제하고, 새 실패는 새 ID를 사용한다.
2. 입력 오류와 대화상자 안 실패는 본체의 `ui.FieldError`를 관련 입력이나 버튼에 붙인다. `React.useId()`로 얻은 `id`와 오류 문자열을 넘기고, 오류가 있는 동안 해당 컨트롤의 `aria-describedby`에 ID를 더한다. 잘못된 입력에는 `aria-invalid`도 설정한다. 선택 `side`는 `"bottom"`(기본) 또는 `"top"`이다. 자체 모달이 포털이나 네이티브 dialog를 사용하면 해당 컨테이너를 `portalContainer`로 넘긴다. 공용 배치와 충돌 보정을 사용하며 탭을 숨기면 말풍선도 숨긴다.
3. 읽기 실패·로딩·빈 결과·연결 끊김은 기존 영역의 내용 대신 `ui.InPlaceStatus`를 그린다. 해당 영역의 높이와 폭은 화면이 유지한다. `tone`은 `"info"`(기본) 또는 `"error"`이며 메시지와 필요한 재시도 동작을 자식으로 둘 수 있다.

`ui.FieldError`와 `ui.InPlaceStatus`에는 SDK 0.35.0 이상을 포함한 Litzio가 필요하다. 신분증 `description`과 배포 안내에 명시하고 배포처 꾸러미에는 `--min-sdk 0.35.0` 또는 더 높은 요구 버전을 표시한다.

합성 플러그인 화면의 입력 오류와 미리보기 자리 교체를 확인할 수 있다. [한국어 라이트 1440px](assets/sdk-feedback-2206/1440-light-ko.png) · [한국어 다크 1440px](assets/sdk-feedback-2206/1440-dark-ko.png)

### 화면 알림 (#2056)

`<ui.Notifications items={items} />`는 본문에 자리를 차지하지 않고 창의 공용 알림 센터에 등록한다. 각 항목은 `{id: string, message: string, severity: "info" | "warning" | "error"}`다. 메시지는 문자열만 일반 텍스트로 표시하며, `id`·`message`가 비었거나 공백뿐이거나 문자열이 아니거나 `severity`가 세 값 중 하나가 아닌 항목은 등록하지 않고 버린다. 카드 문맥에는 탭과 같은 화면 제목을 표시한다. 새 경고·오류의 자동 표시, 초점, 종 단추와 닫기는 [공용 알림 규칙](ui-patterns-v1.md#p07-입력-오류와-알림-센터)을 따른다.

한 소스 안에서 ID는 고유하다. 같은 ID는 같은 원인의 갱신이다. 문구가 바뀌어도 사용자가 닫은 ID는 목록에서 빠질 때까지 숨긴다. 알림을 지우려면 항목을 목록에서 뺀다. 같은 종류의 새 거절을 표시하려면 이전 항목을 빼고 새 ID(예를 들어 `reject:${kind}:${seq}`)를 등록한다. 실행 시작 경고와 실패 오류는 실행 ID별로 등록한다. 경고는 실행을 막지 않는다.

알림은 창 메모리에 있으며 소스 unmount 시 제거된다. 탭을 닫거나 코드가 바뀐 reload로 화면을 다시 마운트하면 정리된다. 화면이 유지되는 reload, 탭 전환과 전체화면 진입·해제에서는 화면 상태와 함께 유지된다.

`ui.Notifications`와 타입 `ScreenNotification`을 쓰려면 SDK 0.23.0 이상을 포함한 Litzio가 필요하다. `info`에는 SDK 0.33.0 이상이 필요하다. 새 ID의 정보 알림은 [공용 규칙](ui-patterns-v1.md#p07-입력-오류와-알림-센터)에 따라 창 중앙의 5초 카드에 출처와 최신 문구를 표시한다. 해당 플러그인의 화면을 보고 있으면 생략하며, 한 건과 같은 플러그인 묶음의 [열기](접근성 이름 [플러그인 화면 열기])는 최신 알림을 올린 탭으로 이동한다. 플러그인 신분증의 `description`과 배포 안내에 이 요구 사항을 표기한다.

### 처리 코드 알림으로 열기 (#2205)

[처리 코드 알림](plugin-stage1-v1.md#처리-코드-알림-2205) 카드는 주 창의 공용 알림 센터에만 표시한다. 화면을 열기 전에도 카드에 플러그인 이름을 표시한다. 새 정보 알림은 [화면 알림](#화면-알림-2056)과 함께 한 장에 모아 개수와 가장 최근 소식을 표시하며, 첫 연결·재연결 때 읽은 기존 정보 알림은 종과 목록에만 표시한다. 항목을 닫으면 같은 창에서 현재 알림이 지워질 때까지 숨긴다. 같은 ID를 갱신해도 숨김을 유지하고, 지웠다가 다시 등록하면 새 알림으로 표시한다.

[플러그인 화면 열기](한 플러그인의 정보 카드에서는 [열기])를 선택하면 해당 플러그인의 파일 없는 화면 탭을 열거나 활성화한다. 화면은 `notificationOpen?: {id: string, request: number}`를 받는다. `id`는 처리 코드의 알림 ID이고 `request`는 같은 알림을 다시 선택한 경우도 구분한다. 화면 선택에는 `notificationOpen?.request` 변경을 사용한다. 열 수 있는 화면이 없는 알림에는 열기 동작이 없다. 이 열기 인자는 재시작용 탭 기록에 쓰지 않는다.

처리 코드에서 보낸 정보·경고가 표시된 창의 한국어 1440px 기준 화면은 [밝음](assets/plugin-node-notifications-2205/1440-light.png)과 [어두움](assets/plugin-node-notifications-2205/1440-dark.png)이다.

합성 플러그인의 카드에 화면 제목이 표시된 예는 [1440px 밝은 테마 캡처](assets/screen-notifications-2056/1440-light.png)에서 확인할 수 있다.

## 파일 동작으로 열기 (#2018)

[Windows 파일 탐색기](desktop-distribution-v1.md#open-a-plugin-file-from-file-explorer-2940)에서 요청한 `openByDefault` 동작도 같은 `fileOpen`으로 전달한다. 코드 없는 화면 목록의 `fileActionsState`는 동작 목록을 판단할 수 있는지 나타낸다. 활성화·설정 재시작 중에는 `loading`, 플러그인 등록을 읽지 못했거나 종료 중이면 `unavailable`, 확인이 끝나면 `ready`다.

파일 동작은 신분증의 `screenId`가 가리키는 화면을 직접 연다. 기본값은 대표 화면 `main`이며 SDK 0.45.0 이상에서는 같은 신분증의 추가 화면도 지정할 수 있다. [추가 화면을 직접 연 예](assets/plugin-file-action-screen-2389/1440-light.png).

`/api/plugin-screens`에 보내는 `{action:"screens",screenCode:false}`의 `screens[]`에는 화면별 `fileActions`가 있다. 활성 설치본과 신뢰 후 켜는 중인 검증된 설치본의 선언을 제공한다. 준비 중에는 화면의 기존 `activation`을 쓴다. 끄거나 제거하면 동작을 목록에서 내리며, reload는 성공한 판을 반영한다. 같은 경로의 `{action:"file-actions",path}`는 CLI와 비서를 위한 Host 조회 작업이다. [실행 계약](plugin-stage1-v1.md#파일-동작-2018)을 따른다.

파일 동작으로 연 화면의 컴포넌트는 선택 prop `fileOpen?: ScreenFileOpen`을 받는다. 값은 `{request:number,actionId:string,path:string}`이며 `path`는 누른 파일의 Host 경로다. `request`는 같은 파일을 다시 골라도 매번 달라진다. 화면은 이 값으로 파일을 먼저 선택하고 다음 처리와 사용자 확인을 정한다. 기존 화면 API와 공개 작업의 범위는 각 작업에서 적용한다.

파일 동작은 플러그인 ID·화면 ID·진입 파일 경로로 탭을 찾는다. 경로는 Host 표기를 그대로 비교한다(#372). 다른 파일은 새 탭에 열며, 준비 중에도 파일별로 선택을 건넨다. 새 탭은 첫 렌더에 값을 받는다. 같은 화면·같은 파일의 기존 탭은 상태를 유지하며 새 `request`와 선택한 동작의 `actionId`를 받는다. [`openScreen`으로 연 파일별 탭](#화면을-파일별로-열기-2380)도 파일 동작의 대상으로 쓸 수 있다. 탭마다 열 때 선택한 client를 가지며, 숨긴 탭과 문서 그룹 사이로 옮긴 탭은 화면을 마운트한 상태로 유지한다.

파일로 연 대표 화면 탭에는 진입 파일 이름을 표시한다. 추가 화면 탭에는 `파형 · pfc.circuit`처럼 화면 제목과 진입 파일 이름을 함께 표시한다. 기존 화면 아이콘과 탭 말줄임 규칙을 쓰며 이름이 겹치는 서로 다른 파일에는 구분할 상위 폴더도 표시한다. 탐색기에서 진입 파일의 이름을 바꾸거나 옮기면 탭은 유지하면서 진입 경로·이름·남아 있는 `fileOpen.path`를 갱신한다. 진입 파일이 삭제되면 문서 탭과 같은 경로로 탭을 닫는다.

파일별 탭을 시작할 때 복원하거나 닫은 탭을 다시 열 때는 고정한 client로 파일의 부모 폴더를 조회한다. 응답 시 파일과 화면, 진입에 쓴 동작이 유효한지 확인한다. 탐색기에서 폴더를 빼도 진행 중인 조회와 복원은 계속한다.

준비 전에 화면이 사라지거나, 파일 동작으로 연 탭의 일치하는 동작이 사라지면 전달 값을 폐기한다. 같은 탭에 새 코드 revision을 읽을 때 화면과 요청에 필요한 동작을 사용할 수 있으면 동일한 `request`를 가진 선택 문맥을 전달한다. 값의 수명은 탭과 고정 client를 따르며 탭을 닫거나 연결을 교체하면 폐기한다.

## 화면 언어 (#2299)

SDK 0.38.0 이상에서 화면은 현재 창의 리치오 표시 언어를 `language` prop으로 받는다. SDK의 `ScreenLanguage` 타입은 `"ko" | "en"`이다. 언어 설정을 바꾸면 떼어낸 창을 포함해 각 창의 열린 화면이 해당 창의 새 값을 받는다. 언어 변경 시 화면 인스턴스와 입력 중인 값은 유지된다.

번역 문구는 플러그인이 관리한다. 이전 리치오에서 값이 없거나 이후 버전에서 모르는 값이 오면 영어로 표시한다. 예를 들어 한국어와 영어를 지원하는 화면은 `language === "ko" ? koreanText : englishText`를 쓴다.

## 화면의 미저장 변경 (#2316)

화면은 미저장 변경이 생기면 `setUnsaved(true)`, 저장을 마치거나 변경을 되돌리면 `setUnsaved(false)`를 호출한다. SDK 타입 `ScreenSetUnsaved`의 현재 서명은 `setUnsaved(unsaved: boolean, options?: { save?: () => boolean | Promise<boolean> }): void`다. SDK 0.40.0부터 미저장 값을 보고할 수 있고, SDK 0.46.0부터 `setUnsaved(true, { save })`로 탭을 닫을 때 실행할 저장 함수를 등록할 수 있다. 각 화면 인스턴스에는 가장 최근 호출이 적용된다. `setUnsaved(false)` 또는 `save` 없이 호출하면 저장 함수가 해제된다. 숨긴 탭과 같은 플러그인의 파일별 탭은 각자 값을 유지한다. 화면이 처음 열릴 때와 reload 뒤에는 미저장 변경과 함수가 없으며, 내려간 화면의 늦은 호출은 무시한다.

SDK 0.39 이하 Host와 호환하려면 `setUnsaved?.(dirty, { save })`처럼 선택 호출을 쓴다. SDK 0.40~0.45 Host는 둘째 인자를 무시해 **변경을 버리고 닫기**와 **취소**를 제공한다. 플러그인에 필요한 최소 SDK를 신분증 `description`과 배포 안내에 명시하고 그 버전 이상을 배포 꾸러미의 `--min-sdk`로 지정한다.

미저장 화면 탭은 문서 탭과 같은 점을 표시한다. 탭 닫기 버튼·단축키·명령은 문서 탭과 같은 [공용 확인](editing-session-save-v1.md#switching-and-recovery)을 연다. 확인할 탭이 하나면 그 탭 아래에, 여러 개면 마지막까지 창 가운데에 표시한다. 저장 함수가 있으면 문서 탭과 같은 **저장**, **저장 안 함**, **취소**를 제공하고, 함수가 없으면 제목에 **“{{name}}”의 변경 사항을 버릴까요?**를 표시하고 **버리고 닫기**와 **취소**를 제공한다. 여러 탭을 닫을 때는 문서와 화면을 탭 순서대로 확인한다. 취소한 탭은 열린 채로 두고 남은 탭의 확인으로 넘어간다.

**저장**을 선택하면 리치오가 `save()`를 한 번 호출한다. 저장 위치 선택, 쓰기, 오류 표시, 저장을 마친 뒤의 `setUnsaved(false)`는 화면이 맡는다. 저장이 끝날 때까지 닫기 확인의 동작을 다시 실행할 수 없으며 시간 제한은 없다. `true`를 반환하면 `setUnsaved(false)`를 호출했는지와 관계없이 탭을 닫는다. 저장 위치 선택을 취소했거나 화면에서 실패를 처리했으면 `false`를 반환한다. `false`, 예외, Promise 거절은 취소와 같은 방식으로 탭과 초점을 유지한다. 예외와 거절은 리치오의 알림 센터에 한 번 표시한다. 응답 전에 화면이 내려가면 확인을 정리하고 뒤늦은 응답은 무시한다.

Desktop의 **다시 시작하여 업데이트**에서 [모두 저장하고 업데이트](desktop-distribution-v1.md#save-before-updating-770)를 선택해도 같은 `save()`를 호출한다. 이때는 탭을 닫지 않으므로, `true`를 반환한 뒤에도 미저장 값이 남아 있으면 새 변경으로 보고 다시 시작하지 않는다. 저장 함수가 없는 화면은 탭 이름과 이유만 안내한다. 화면의 탭이 숨어 있어도 `pickPath`의 위치 선택 창은 설정 위에 열린다.

미저장 화면은 변경을 저장하거나 버린 뒤 다른 창으로 옮길 수 있다. 대상 파일을 탐색기에서 삭제하면 기존 변경 버리기 경고를 표시한다. 대상 파일을 담은 폴더는 변경을 저장하거나 버리기 전까지 휴지통으로 이동할 수 없다.

1440px 한국어 화면에서 미저장 탭과 닫기 확인을 볼 수 있다. [밝은 테마 탭](assets/plugin-screen-unsaved-2316/screen-unsaved-tab-1440-ko-light.png) · [저장 함수가 있는 탭의 확인](assets/plugin-screen-unsaved-2388/screen-save-dialog-1440-ko-light.png) · [저장 함수가 없는 탭의 밝은 테마 확인](assets/plugin-screen-unsaved-2316/screen-unsaved-after-1440-ko-light.png) · [어두운 테마 탭](assets/plugin-screen-unsaved-2316/screen-unsaved-tab-1440-ko-dark.png) · [저장 함수가 없는 탭의 어두운 테마 확인](assets/plugin-screen-unsaved-2316/screen-unsaved-after-1440-ko-dark.png)

탭 메뉴에서 이동 가능 조건을, 탐색기에서 파일 삭제 경고를 확인할 수 있다. [이동 안내](assets/plugin-screen-unsaved-2316/screen-unsaved-move-after-1440-ko-light.png) · [파일 삭제 경고](assets/plugin-screen-unsaved-2316/screen-unsaved-delete-after-1440-ko-dark.png)

떼어낸 창 닫기와 창·앱 종료는 미저장 화면을 기존 창 종료 확인에 포함한다. 창 종료, 화면 이동, 탐색기의 삭제 경고에서 저장 함수는 호출하지 않는다. 화면 이동은 [재마운트 규칙](#화면을-다른-창으로-옮기기-2221)을 따른다. 플러그인 비활성화·제거·reload·업데이트, Host 연결 끊김 및 강제 종료로 화면이 내려갈 때는 각 경로의 기존 확인을 적용한다. 초안 보존은 화면이 맡는다.

## 화면이 다루는 파일 (#2236)

화면 탭마다 지금 다루는 파일 하나를 둔다. 파일을 지정해 열거나 활성화한 화면은 `fileOpen.path`가 처음 값이다. 화면이 다루는 파일을 고르거나 바꾸면 `setCurrentFile(path)`, 비우면 `setCurrentFile(null)`을 호출한다. 이 호출은 탭을 찾는 진입 경로와 이름을 유지한다. 여러 화면 탭이 같은 파일을 비서 문맥으로 사용할 수 있다. 이 탭이 활성이면 비서 메시지의 활성 문서와 비서 패널 맥락 줄의 파일 이름이 이 값을 쓴다([비서 계약](main-agent-v1.md#대화와-표시)). `.md`가 아닌 파일도 같다. 문서 탭은 그 문서를, 내장 시계열·PDF·HTML 보기 탭은 보고 있는 파일을 쓴다.

`path`는 Host 절대 경로(드라이브·UNC·`/`로 시작)이며 열린 폴더 밖이어도 된다. 상대 경로, `.`·`..` 구간이나 제어 문자가 든 경로, 문자열이 아닌 값은 `Error`를 던지고 값을 바꾸지 않는다. 이 검사는 형식만 본다. 드라이브·UNC 경로는 `\`와 `/`를 모두 구분자로 읽어 `\`로 맞춘다. `/`로 시작하는 경로는 `/`만 구분자로 읽고 `\`는 이름의 일부로 둔다(POSIX Host에서는 `run\new`가 폴더 하나다). 어느 형식이든 두 구분자 중 하나로 나눈 `.`·`..` 구간이 있으면 Host의 구분자에 따라 다른 파일을 가리킬 수 있으므로 거절한다. 반복·끝 구분자는 지운다. 대소문자나 짧은 이름 같은 별칭은 바꾸지 않는다. 화면의 고정 client가 현재 연결이 아니면 호출을 무시한다. 값은 화면 탭이 소유하며 Host·디스크·복구 기록에 저장하지 않고 탭을 닫으면 사라진다. 화면 reload·연결 교체·창 이동으로 다시 마운트해도 탭의 값은 유지되며, 내려간 화면 인스턴스의 늦은 호출은 무시한다. 탐색기에서 이 파일의 이름을 바꾸거나 옮기면 값도 새 경로로 바뀌고, 이 파일이나 이를 담은 폴더를 삭제하면 값을 비운다. 비서에게는 Host가 이 경로를 [파일 변경 관찰](#화면-파일-변경-관찰-2326)에서 파일 정책(수동 Host의 `--root`·운영자 허용 Root, 링크의 실제 목적지)으로 확인해 읽을 수 있는 파일로 관찰한 뒤에만 표시·전달하며, 메시지를 보낼 때 Host가 다시 확인한다. Host가 거절했거나 읽을 수 없는 파일은 표시·전달하지 않는다. 열린 폴더를 닫아도 Host가 허용하는 파일은 계속 쓴다. 여러 파일, 화면의 선택 상태, 비서의 화면 조작은 전달하지 않는다.

파일 동작으로 연 합성 화면의 파일을 비서 패널 맥락 줄이 표시하는 예는 1440px [바꾸기 전](assets/screen-current-file-2236/1440-before-light.png)과 [바꾼 뒤](assets/screen-current-file-2236/1440-after-light.png)다.

**다른 이름으로 저장… (#775)**은 `currentFile`에 일치하고 이 화면을 여는
`fileActions` 선언이 있을 때 탭 메뉴와 활성 탭의 Command Center 명령에 표시한다.
hover와 키보드 포커스에서 “저장된 내용으로 사본을 만들어 새 탭으로 엽니다”를 안내한다.
고정 확장자는 이 화면과 일치하는 가장 구체적인 선언을 따른다.
[저장 창](folder-picker-v1.md#save-window-2728)은 원본 폴더에서 시작하고 열린 폴더를 즐겨찾기로 보여 주며, 다른 Host 폴더도 고를 수 있다. 원본·대상이 열린 폴더 안에 있지 않아도 된다.
고른 위치는 Host 경로 정책으로 확인하고, 저장본 바이트로 사본을 만든 뒤 기존 파일 동작으로 사본 파일의
새 화면 탭을 연다. 같은 창에서는 저장 대화상자가 닫힌 뒤 사본 탭을 열고 키보드 초점을 옮긴다.
떼어낸 화면에서 저장한 사본은 열린 폴더 소속과 관계없이 주 창에 연다.
원본 화면 탭과 원본 파일은 유지된다.
파일 내용의 상대 경로는 이어서 처리할 플러그인이 해석한다.

### 화면 파일 변경 관찰 (#2326)

SDK 0.41.0 이상 화면은 선택 prop `currentFileRevision`(타입 `ScreenFileRevision`)을 받는다. 값은 현재 파일의 `{ path, revision }`이다. `fileOpen.path`와 `setCurrentFile`이 정한 대상만 탭의 고정 client로 Host의 파일 정책에 따라 확인하며, Host가 거절한 경로는 관찰값을 받지 않는다. 값이 `undefined`면 관찰 대상이 없거나 아직 확인하지 않은 상태다. `revision: null`은 파일을 읽을 수 없음을 뜻한다. 일반 파일의 revision은 바이트의 SHA-256이며, HTML 보기 대상 확장자는 기존 HTML 보기와 같은 파일 상태 revision을 쓴다. Host는 2 MiB를 넘는 Markdown 외 일반 파일을 비동기로 나누어 읽고 같은 파일 상태의 동시 요청은 계산을 공유한다. Markdown과 2 MiB 이하 파일은 한 번에 읽는다. 저장과 이름 변경 같은 Host 쓰기는 파일을 한 번에 바꿔 넣는데, Windows는 같은 프로세스가 아직 읽는 중인 파일 위로 바꿔 넣기를 거절하기 때문이다. 크기·수정 시각·변경 시각·파일 식별자가 그대로이고 시각 해상도로 인한 혼동 우려가 없으면 메모리에 보관한 SHA-256을 재사용한다.

열린 폴더가 없어도 창이 보이는 동안 2초마다 확인하고 비서 턴이 끝나면 창과 그 창에서 떼어낸 창에 확인을 요청한다. 숨긴 탭, 떼어낸 창, 파일별 탭도 각자 현재 파일의 값을 받는다. 묶음 확인에서 Host의 파일 접근 정책이 경로를 거절하면 경로별로 다시 확인해 허용된 파일의 관찰값을 전달하고 화면 신호도 별도로 읽는다. 닫히거나 대상 파일 또는 연결이 바뀐 탭에는 이전 응답을 전달하지 않는다. 같은 경로와 revision이 이어지면 prop 값이 유지된다. 이 값은 최근에 관찰한 저장 상태이므로 첫 관찰과 화면 자신이 저장한 결과도 포함한다.

화면은 새 관찰값을 같은 경로에서 읽거나 저장한 revision과 비교해 다시 읽을지를 결정한다. 저장을 시작할 때 이미 읽었거나 자신이 저장한 revision을 비교 기준으로 남긴다. 저장 중에 관찰값이 바뀌면 성공 응답을 기다렸다가 저장 전 기준값과 이번 저장 결과를 각각 대조한다. 첫 관찰이 저장 중에 도착해도 이 기준값으로 자기 저장과 관련된 관찰을 구분할 수 있다. `setUnsaved(true)`를 보고한 화면에 외부 변경이 오면 초안을 덮어쓰지 말고 변경이 있음을 알리는 것을 권한다. 이전 클라이언트에서는 prop이 생략될 수 있으므로 `currentFileRevision?.revision`처럼 선택적으로 읽는다.

## 화면 부품

비서 제작의 조건 협의와 계획 문서는 [비서 계약](main-agent-v1.md#플러그인)을 따른다. 질문 카드나 계획을 위한 새 화면 기능은 추가하지 않는다.

기존 Button/Input/Select/DataTable/Chart/Slider/Toolbar/SummaryCard/ScreenLayout과 앱의 토큰을 재사용한다. 열어 보는 항목의 줄 목록은 [ui.ItemList](#공용-정보-부품)다. DataTable 행 타입은 DataTable 모듈이 소유하며 선언형 query 타입에 의존하지 않는다. 작업 탭의 틀은 업무 흐름과 같은 surface·바깥 여백(`--space-6`)·[머리](#머리-구역과-작업-흐름)를 공유하며 전체 폭과 스크롤을 소유한다. 화면 제목은 manifest에서 한 번만 그리고 ScreenLayout의 title은 표시하지 않는다. ScreenLayout은 대상 정보·설명·상태·동작을 머리에, 내용을 본문에 그린다. 본문은 기본 전체 폭이며 narrow를 선택하면 기존 읽기 폭으로 가운데 정렬한다.

ui.ContextMenu는 기존 공통 ContextMenu를 사용한다. trigger는 focus 가능한 ReactElement, actions는 `{id,label,icon,group?,visible?,disabled?,disabledReason?,danger?,children?,checked?,run?}` 배열이며 전체 메뉴의 disabled도 받는다. icon은 ReactNode이고 글자만 쓰면 null로 둔다. 비활성 이유는 기존 hover·keyboard focus tooltip을 쓴다. SDK 0.48.0 이상에서 선택 문자열 `group`을 지정하면, 보이는 항목 중 서로 인접한 두 항목의 `group` 값이 다를 때 공통 구분선을 표시한다. 모든 항목에서 `group`을 생략하면 구분선 없이 표시한다. 우클릭·Shift+F10·메뉴 키로 열고 Esc·바깥 클릭으로 닫는다. 일반 항목 실행 후 명시적으로 다른 곳으로 focus를 옮기지 않았으면 trigger로 복귀한다. 메뉴는 주 동작의 유일한 진입점이 아니며 같은 동작을 화면 버튼에도 둔다.

SDK 0.56.0 이상에서 `ScreenContextMenuAction`의 다음 두 필드를 쓸 수 있다. `group`과 마찬가지로 선언한 최소 SDK가 낮아도 지원하는 화면은 필드를 적용한다. 기능이 필수라면 `--min-sdk 0.56.0` 이상으로 게시한다.

- `children?: ScreenContextMenuAction[]`을 주면 부모는 `run`을 실행하지 않고 하위 메뉴를 연다. 두 단계(메뉴 → 하위 → 하위)까지 보장한다. 어느 깊이에서나 묶음·숨김·비활성 사유·위험 표시는 같다. 보이는 자식이 없으면 부모도 숨기고 비활성 부모는 열리지 않는다. 포인터나 →·Enter로 열고 ←·Esc로 한 단계 닫는다. 창 가장자리에서는 열리는 방향을 바꾸고 긴 메뉴는 안에서 스크롤한다.
- 자식이 없는 항목에는 `run`이 필요하다. `checked?: boolean`을 지정하면 참·거짓 모두 독립 체크 항목이다. 클릭·Enter·Space로 `run()`을 호출하고 메뉴를 열어 둔다. 같은 `id`를 유지해 `actions`를 다시 주면 열린 하위 메뉴에서도 새 `checked` 값에 따라서만 ✓를 표시한다.

ui.Button의 변형은 outline/default/ghost/destructive다. 생략하면 [보조 버튼](../../DESIGN.md#components)인 outline으로 표시하고 주된 동작 하나에만 default를 명시한다. 과거 secondary 입력은 오류 없이 outline으로 그린다. Toolbar는 이름표가 달린 입력칸과 버튼을 아래쪽에 맞춘다. 요약 카드는 조작용과 별도의 Toolbar에 묶으며 같은 높이를 쓴다. DataTable은 공용 기본 밀도를 쓰며 폭은 내용에 맞추되 부모 폭을 넘으면 내부 가로 스크롤을 사용한다. 표 전체의 최소 폭은 두지 않고 셀은 기존 이름표 폭과 space-6의 합을 최소 폭, reading-preview-width를 최대 폭으로 사용한다. 긴 값은 셀 안에서 줄바꿈하며 fields의 number 열은 머리와 셀 모두 오른쪽 정렬한다. 정렬·필터 동작은 유지한다. 브라우저 기본 radio·checkbox·range·progress는 앱 루트의 포인트 색을 상속한다.

DataTable의 열 이름은 읽기 전용 값 이름 역할이며 정렬·필터 단추가 있어도 값과 시작선(숫자는 끝선)이 같다. 선택한 행은 바탕과 첫 칸 왼쪽의 막대로 표시한다. 스크롤 상자 전체에는 focus 테두리를 그리지 않고, 행 선택 표는 현재 선택 행(없으면 첫 행), 그 밖의 표는 현재 칸에 표시한다. 링크·정렬·필터의 키보드 동작은 유지한다. 진행 문구·그래프 값은 본문, 축 이름·개수는 보조, 입력 이름표·그래프 제목·빈 상태 제목은 항목 이름 역할을 쓴다.

행이 없는 DataTable의 빈 안내는 표와 같은 폭을 쓰며, 한 열의 좁은 표에서도 안내 문구가 줄바꿈된다. 빈 안내의 문구와 status 역할은 유지한다.
플러그인 내용 영역(screen-layout)의 h2는 type-section-title, Row 이름 외의 h3·h4는 type-item-name과 기존 간격 토큰으로 소제목 위계를 표현한다. 화면 틀의 제목 규칙은 유지한다.

제작자·비서에게 전달하는 디자인 안내의 단일 출처는 SDK의 `SCREEN_UI_GUIDANCE`다. SDK가 `SCREEN_UI`의 부품 정보를 포함해 만든 안내를 제작 스킬의 `screens.md`, `controls.md`, `files.md`, `document-view.md`에 최상위 제목별로 나눠 싣는다. 제공 부품 사용을 강제하지 않으며 디자인 품질을 자동 보장하지 않는다. 저장된 문서를 보거나 블록 안의 내용을 고칠 때는 DocumentView를, 자료와 문서 블록을 대응해서 볼 때는 [LinkedDocumentView](#자료와-문서-블록의-연결-띠)를 사용한다.

플러그인 부품 갤러리 1440px 수동 비교: Select [밝음 전](assets/plugin-screen-controls-1717/before-select-light.png)·[후](assets/plugin-screen-controls-1717/after-select-light.png), [어두움 전](assets/plugin-screen-controls-1717/before-select-dark.png)·[후](assets/plugin-screen-controls-1717/after-select-dark.png). ContextMenu [밝음](assets/plugin-screen-controls-1717/menu-light.png)·[어두움](assets/plugin-screen-controls-1717/menu-dark.png)·[항목 묶음 구분선](assets/plugin-context-menu-2403/grouped-1440-light.png). 소유자 시각 승인은 포함하지 않는다.
하위 메뉴와 체크 항목 1440px 비교는 [밝음 전](assets/plugin-context-menu-2492/before-light.png)·[후](assets/plugin-context-menu-2492/after-light.png), [어두움 전](assets/plugin-context-menu-2492/before-dark.png)·[후](assets/plugin-context-menu-2492/after-dark.png), [오른쪽 가장자리](assets/plugin-context-menu-2492/after-edge.png)에서 확인한다.

### 대화상자와 팝오버

- `ui.Dialog`는 독립 입력에 쓰는 본체 모달이다. `open: boolean`, `onOpenChange(open: boolean)`, `title: string`, `description?: string`, `children: ReactNode`, `actions: ReactNode`, `size?: "default" | "wide"`를 받는다. `actions`는 하단 동작 줄에 놓인다. Esc·바깥 클릭·닫기 단추는 모두 `onOpenChange(false)`를 호출한다. 초기 초점과 닫은 뒤 연 요소로의 복귀는 본체 Dialog 동작을 따른다.
- `ui.Popover`는 대상 옆의 짧은 작업에 쓴다. `anchor: Element | null`, `open: boolean`, `onOpenChange(open: boolean, reason: ScreenPopoverCloseReason)`, `children: ReactNode`, `side?: "top" | "right" | "bottom" | "left"`, `label: string`을 받는다. SVG 요소도 기준으로 쓸 수 있으며 `anchor`가 `null`이면 표시를 기다린다. `label`은 접근성 이름이다. 기본 방향은 아래이며 배치와 충돌 보정은 본체 Popover가 맡는다.
- `align?: "start" | "center" | "end"`의 기본값은 `"center"`다. `compact?: boolean`을 켜면 폭을 내용에 맞추고 안쪽 여백과 내용 간격에 `--space-1`을 쓴다. 기본값은 폭 20rem, 안쪽 여백과 간격 1rem이다. 화면 폭 상한, 사용 가능 높이 상한과 스크롤은 두 경우에 적용된다.
- `ScreenPopoverCloseReason`은 Esc의 `"escape"`, 바깥 누름의 `"outside"`, 초점 이탈의 `"focus"`, 그 밖의 요청(열림 포함)의 `"other"`다. Tab이나 `focus()`로 초점이 팝오버 내용과 기준 요소를 모두 벗어나면 `onOpenChange(false, "focus")`를 한 번 호출한다. 닫기 요청을 받아도 `open`을 `true`로 유지하면 열린 채로 남는다. 바깥 클릭 중 초점 이탈이 먼저 보고될 수 있으므로, 바깥 누름에만 적용하려면 `"focus"` 요청에서 `open`을 유지한다.

두 부품의 열림 상태는 화면 코드가 관리한다. 내부의 `ui.FieldError`는 `portalContainer` 없이 표시되며, 대화상자의 키보드 초점 순서를 바꾸지 않는다. 화면 탭을 숨기면 열린 표면과 그 초점 경계가 함께 비활성화되고, 활성 문서에서 저장 단축키를 쓸 수 있다. 화면 탭으로 돌아오면 편집 중이던 입력값이 유지된다. 화면을 다시 불러오거나 마운트 해제하면 열린 층도 정리된다.

두 부품을 쓰려면 SDK 0.37.0 이상을 포함한 Litzio가 필요하다. 팝오버 `compact`·`align`·닫힘 사유와 촘촘한 입력에는 SDK 0.39.0 이상이 필요하다. 신분증 `description`과 배포 안내에 명시하고 배포처 꾸러미에는 필요한 `--min-sdk` 버전을 표시한다. 개발 갤러리의 Screen parts에서 예제를 확인할 수 있다.

갤러리 1440px 캡처는 [닫힌 화면 밝음](assets/plugin-screen-surfaces-2283/screen-surfaces-before-1440-light.png), [닫힌 화면 어두움](assets/plugin-screen-surfaces-2283/screen-surfaces-before-1440-dark.png), 대화상자 [밝음](assets/plugin-screen-surfaces-2283/screen-dialog-1440-light.png)·[어두움](assets/plugin-screen-surfaces-2283/screen-dialog-1440-dark.png), 팝오버 [밝음](assets/plugin-screen-surfaces-2283/screen-popover-1440-light.png)·[어두움](assets/plugin-screen-surfaces-2283/screen-popover-1440-dark.png)이다. 640px 한국어 어두움은 [대화상자](assets/plugin-screen-surfaces-2283/screen-dialog-640-dark.png)와 [팝오버](assets/plugin-screen-surfaces-2283/screen-popover-640-dark.png), 1920×1080 밝음은 [대화상자](assets/plugin-screen-surfaces-2283/screen-dialog-1920-light.png)와 [팝오버](assets/plugin-screen-surfaces-2283/screen-popover-1920-light.png)를 참고한다.

1440px 한국어 갤러리에서 기본 팝오버와 촘촘한 입력·선택·오류 말풍선을 비교할 수 있다. 밝은 테마 [기본](assets/plugin-compact-popover-2305/screen-default-popover-1440-ko-light.png)·[나란히 비교](assets/plugin-compact-popover-2305/screen-compact-popover-1440-light.png), 어두운 테마 [기본](assets/plugin-compact-popover-2305/screen-default-popover-1440-ko-dark.png)·[나란히 비교](assets/plugin-compact-popover-2305/screen-compact-popover-1440-dark.png).

대표 시각 비교(합성 플러그인, Windows persistent Chrome):

| 화면 | 변경 전 | 현재 |
| --- | --- | --- |
| DocumentView 1440 밝음 | [Before](assets/plugin-screen-consistency-1663/before-document-view-wide-1440-light.png) | [After](assets/plugin-screen-consistency-1663/after-document-view-wide-1440-light.png) |
| DocumentView 1440 어두움 | [Before](assets/plugin-screen-consistency-1663/before-document-view-wide-1440-dark.png) | [After](assets/plugin-screen-consistency-1663/after-document-view-wide-1440-dark.png) |
| DocumentView 640 밝음 | [Before](assets/plugin-screen-consistency-1663/before-document-view-wide-640-light.png) | [After](assets/plugin-screen-consistency-1663/after-document-view-wide-640-light.png) |
| 비서 질문 라디오 | [Before](assets/plugin-screen-consistency-1663/before-radio.png) | [After](assets/plugin-screen-consistency-1663/after-radio.png) |


`ui.Input`과 `ui.Select`의 `compact?: boolean`을 켜면 공용 `--size-control-compact` 높이와 촘촘한 단추의 글자 크기·가로 여백을 쓴다. `ui.Input`의 HTML `size` 속성은 그대로 쓸 수 있다.

ui.Select는 label/value/onValueChange/options({value,label}[])와 선택적인 disabled/placeholder를 받는 단일 선택이다. SettingsSelect와 같은 SelectControl·스타일을 쓰고 이름표는 기본적으로 입력칸처럼 위에 둔다. hideLabel?:boolean은 필수 label을 접근성 이름으로 유지하면서 시각적으로만 숨긴다. 버튼과 나란한 도구 줄(Toolbar·ScreenLayout actions)에서만 쓰며 설정·폼에서는 이름을 보인다. `compact`와 `hideLabel`을 함께 쓸 수 있다. 값이 없으면 placeholder로 무엇을 고르는지 알린다.

ui.DataTable의 rowKey는 행 식별 field다. onSelectRow(row)가 있을 때만 행을 클릭하거나 focus 후 Enter/Space로 선택한다. selectedKey(string|number)는 호출자가 소유하며 정렬·필터·페이지가 바꾸지 않는다. 선택 행은 aria-selected와 기존 선택 표면 토큰, hover는 hover 표면 토큰으로 표시한다. 셀 링크는 행 선택을 일으키지 않는다.

ui.Chart의 가로축 이름은 한 줄로 표시하며 긴 이름은 말줄임하고 표시 간격을 확보한다. 640px 같은 좁은 폭에서도 첫 이름과 마지막 이름은 항상 표시하고, 남는 폭에 따라 가운데 이름만 줄인다([640 전](assets/chart-ticks-1790/before-chart-640-light.png) / [후](assets/chart-ticks-1790/after-chart-640-light.png), [1440 전](assets/chart-ticks-1790/before-chart-1440-light.png) / [후](assets/chart-ticks-1790/after-chart-1440-light.png)). 전체 값은 기존 hover·키보드 tooltip으로 확인한다. 날짜 문자열의 형식은 바꾸지 않는다. tooltip은 그래프 컨테이너 안에 가두므로 숨겨진 tooltip의 이전 좌표가 창 축소 후 작업 화면의 가로 스크롤을 만들지 않는다.

`confirm({title:string,message?:string,confirmLabel:string}) -> Promise<boolean>`은 기존 DangerConfirmation을 연다. 취소에 초기 focus를 두며 취소·Esc는 false, 위험 확인 버튼은 true다. 화면 reload/unmount 시 대기 요청은 pickPath처럼 AbortError로 거절한다. 중복 확인 요청은 Error로 거절한다. 일반 확인 변형은 없다.

### 머리 구역과 작업 흐름

화면 틀은 TaskHeader를 사용한다. 머리는 한 줄이다. 왼쪽부터 돌아가기, 제목, 대상 정보, 설명 안내(ⓘ)를 두고 상태와 동작은 오른쪽 끝에 둔다. 제목은 구역 이름 역할(`type-section-title`)이며 시작선은 본문의 시작선과 같다. 대상 정보는 보조 역할의 크기(`--font-size-xs`)와 보조 글씨 색이다. 설명은 ⓘ(ghost icon-sm Button·Lucide `Info`)의 hover·keyboard focus 안내(Tooltip)로 보이며, 단추의 접근 가능한 이름은 “화면 안내”(영어 “About this screen”), 설명은 단추의 접근 가능한 설명이다. 설명이나 대상 정보가 없으면 그 자리를 그리지 않는다. 줄 높이는 기본 컨트롤 높이(`--size-control`)이고 위아래 여백은 `--space-3`이며, 머리와 본문 사이 간격(`--space-6`)은 그대로다. 긴 제목과 대상 정보는 한 줄로 말줄임하고 전체는 hover 안내(`title`)로 보인다. 제목 쪽에 문서 탭 이름 최대 폭(`--layout-document-tab-max-width`)이 남지 않을 때만 상태와 동작이 아래 줄로 내려가며, 640px에서는 늘 아래 줄이다. 머리는 sticky이며 본문과 구분선으로 나뉜다. 설정의 목록+상세 구조는 별도다.

`ui.ScreenLayout({details?,description?,status?,actions?,back?,width?,fillHeight?,children})`의 details(문자열)는 화면이 다루는 대상의 짧은 정보(예: 파일 이름·쪽 수)로 제목 뒤에, description(문자열)은 ⓘ 안내로 표시한다. details를 주지 않는 화면은 설명만 ⓘ로 옮겨지고 그 밖의 모양은 같다. status에는 ui.Status, actions에는 ui.Button을 넣으며 같은 조작 영역에서는 채운 주 동작 하나를 기본으로 한다. title은 받아도 그리지 않는다. width는 기본 full, narrow는 기존 settings-content-width 토큰으로 가운데 정렬한 읽기 폭이다. 표·그래프·분할 보기·대조·캔버스에는 full, 한 단계씩 진행하는 양식에는 narrow가 기본 선택이다.

목록에서 항목 하나를 열어 보이는 화면은 `back?: {label:string, onBack():void, disabled?:boolean}`으로 목록에 돌아가는 길을 알린다. 틀은 머리 줄의 맨 앞, 제목 앞에 왼쪽 화살표(Lucide `ArrowLeft`)만 있는 보조 글씨 색의 ghost icon-sm Button을 그린다. 화살표는 back이 없을 때 제목이 시작하는 선에서 시작하고 제목은 그 뒤에 온다. 단추는 머리의 다른 조작보다 Tab 순서가 앞이고, 돌아갈 곳의 이름(`label`)은 화면에 쓰지 않고 접근 가능한 이름과 hover·keyboard focus 안내 “돌아가기: 이름”(영어 “Back to name”)으로만 보인다. `disabled`는 기존 비활성 단추 모양이며 이유를 받는 입력은 없다. 누르면 `onBack`만 부르며, 돌아가서 무엇을 보일지와 그 상태는 플러그인이 정한다. 틀은 화면 이동 상태·이력·전용 단축키를 갖지 않는다. 같은 일을 하는 단추를 actions에 따로 두지 않는다. back을 주지 않은 화면의 머리는 변하지 않는다. width·fillHeight·sticky 머리에서도 같은 자리다.

합성 플러그인 화면(Windows persistent Chrome, 한국어)의 머리. 머리는 구분선을 포함한 높이, 본문은 ScreenLayout 위 끝, 내용은 도구 줄 아래 대조 칸·목록 위 끝의 y(px)이며 탭 표면은 73에서 시작한다.

| 화면 | 이전 머리 / 본문 / 내용 | 현재 머리 / 본문 / 내용 | 캡처 |
| --- | --- | --- | --- |
| 대조형 1440 밝음 | 150 / 247 / 295 | 57 / 154 / 202 | [전](assets/task-header-2016/before-compare-1440-light.png) · [후](assets/task-header-2016/after-compare-1440-light.png) · [ⓘ 안내](assets/task-header-2016/after-compare-1440-light-description.png) |
| 목록형 1440 밝음 | 114 / 211 / 259 | 57 / 154 / 202 | [전](assets/task-header-2016/before-list-1440-light.png) · [후](assets/task-header-2016/after-list-1440-light.png) |
| 대조형 1440 어두움 | 150 / 247 / 295 | 57 / 154 / 202 | [전](assets/task-header-2016/before-compare-1440-dark.png) · [후](assets/task-header-2016/after-compare-1440-dark.png) |
| 대조형 1920×1080 밝음 | 150 / 247 / 295 | 57 / 154 / 202 | [전](assets/task-header-2016/before-compare-1920-light.png) · [후](assets/task-header-2016/after-compare-1920-light.png) |
| 대조형 640 어두움 | 198 / 295 / 343 | 105 / 202 / 250 | [전](assets/task-header-2016/before-compare-640-dark.png) · [후](assets/task-header-2016/after-compare-640-dark.png) |

캡처는 수동 비교 근거이며 실제 문서 가져오기 플러그인 화면·packaged Desktop·소유자 시각 승인은 포함하지 않는다.

루트 ScreenLayout에서 `fillHeight={true}`를 지정하면 본문은 머리 아래의 높이가 정해진 flex 열(column)이 된다. 작업 칸은 `flex: 1; min-height: 0`으로 맞추고 각 칸에 스크롤을 둔다. 탭은 작업 영역의 최소 높이(12rem)도 확보할 수 없을 때만 콘텐츠에 접근하도록 스크롤된다. 기본값 false는 콘텐츠 높이에 따라 기존처럼 탭을 스크롤한다. [갤러리 채우기 예제](assets/screen-fill-height-1742/screen-fill-after-1440x1000-light.png)는 문서와 자료 칸을 같은 높이로 표시한다.

- `ui.Status({tone,label,variant?,hideIndicator?})`: tone은 ok/progress/warning/error/neutral. 표시와 사람의 말로 된 글자의 알약이다. 원래 상태 식별자는 label로 넘기지 않는다. variant는 기본 pill이며 tinted는 상태색을 옅게 채운 알약이다. plain은 바탕과 안쪽 여백 없이 같은 점·색·고리를 쓴다. HostStatus도 이 부품의 plain을 쓴다. progress는 작게 도는 열린 고리이며 움직임 줄이기 설정에서는 정지한다. 다른 tone은 채운 점을 쓴다. hideIndicator는 기본 false이며 반복되는 완료 줄은 neutral/plain과 true를 함께 써 점 없이 보조 글씨로 표시한다. ok는 정상 의미 색(`--id-color-success`), neutral은 보조 글씨 색, progress는 포인트, warning/error는 기존 의미 색으로 표시와 글씨를 그린다. 기본 pill의 바탕은 조용한 표면(`--id-color-surface-subtle`)이다. 본문에서도 쓸 수 있다.
- `ui.Steps({steps,current})`: 문자열 목록과 0부터 시작하는 현재 단계. 지난·현재·남은 단계를 구별하고 목록의 현재 항목은 aria-current="step"이다. 기본 위치는 머리 아래 내용 맨 위이며 클릭 이동은 없다.
- `ui.EmptyState({title,description?,action?})`: 화면 바탕 위에 제목, 필요한 설명과 다음 행동 하나를 테두리 없이 가운데 정렬한다. [공용 빈 화면 안내](ui-patterns-v1.md#p06-빈-상태와-작성-시작)를 따른다.
- `ui.Progress({value?,label?})`: 기존 native progress와 포인트 색을 사용한다. value는 0..1, 생략하면 진행 정도를 모르는 상태다. progressbar 역할과 값·접근성 이름을 제공한다. 오래 걸리는 작업은 진행과 상태 문구를 함께 표시한다.

직접 스타일과 자유로운 구성은 계속 허용하며 화면 종류·상단 탭·구성 검사나 경고는 제공하지 않는다.

## 문서 보기

`ui.DocumentView({path,target?,reloadKey?,scale?,height?,label?,onStateChange?,onVisibleBlockChange?,onBlockClick?,onVisibleBlockLayoutChange?,editContent?,onEditStateChange?,onSave?,apply?,onApplyStateChange?})`는 이 화면의 고정 HostClient에 묶인다. path는 그 Host의 절대 경로다. SDK 0.62.0 이상에서는 열린 폴더가 범위가 아니므로 열린 폴더 밖의 문서도 보여 주며, 읽기와 저장은 Host의 파일 접근 검사(수동 Host의 `--root`, 운영자 허용 Root, OS 권한)를 그대로 받는다. 상대 경로·점 경로 탈출은 오류이고 Host가 거부한 경로는 오류 상태로 보여 준다. 파일 읽기는 기존 document GET 및 bibliography 읽기 경로를 쓰며 다른 Host나 로컬 경로로 fallback하지 않는다. 일반 문서 탭과 동일한 DocumentEditor를 preview로 사용해 그림·수식·표·참조·테마를 표시한다. 기본은 읽기 전용이며 `editContent`를 켜면 [내용 편집](#내용-편집)을 한다. 화면 코드가 쓰는 고치기는 `apply`로 [먼저 보인다](#고친-결과-먼저-보이기). 문서 보기에 focus가 있을 때 Ctrl/Cmd+F는 문서 탭과 같은 [문서에서 찾기](editor-ux-shell-v1.md#find-in-document-1982) 막대를 보기 영역의 오른쪽 위에 연다. 블록 호버 테두리도 읽기 전용 문서 탭과 같이 유지하며, 문서 보기의 본문 여백을 기준으로 블록 영역을 감싼다. 문서가 없거나 지원하지 않는 형식이면 오류 상태를 보여 준다. 표는 번호·레이블 행을 유지하고 조작 도구용 여백을 예약하지 않는다([표 간격](table-interaction-v1.md#whole-table-tools-793), #1481). 화면 reload·언마운트·경로/다시 읽기 변경 시 이전 요청을 취소하고 늦은 응답은 표시하지 않는다.

[문서 안 링크](editor-ux-shell-v1.md#open-ordinary-links-725)를 누르면 보기 내부의 대상 블록으로 이동하여 잠시 윤곽을 표시한다. 클릭은 링크 동작으로 처리되며 `onBlockClick`을 호출하지 않는다. 문서 안 링크와 번호 참조에 마우스를 올리면 편집기와 같은 [대상 미리보기](editor-ux-shell-v1.md#in-document-target-previews-1958)가 뜬다.

- `target?: {revision:string,path:NodePath,highlight?:boolean,top?:number,request?:string|number}`: CLI `inspect --format json` 또는 Host 읽기 출력의 Core NodePath 배열을 그대로 받는다. 저장본 revision과 같을 때만 해당 블록 또는 표 셀에 이동·강조 규칙을 적용한다. 블록은 편집기의 블록 선택 윤곽을, 표 셀은 실제 렌더링 영역에 편집기의 현재 셀 윤곽을 사용한다. 미주 정의 경로는 뒤로 배치된 정의를, 호출이 들어 있는 문단 경로는 그 문단을 가리킨다. 인라인 호출 자체의 별도 경로·글자 범위·중첩 목록 항목 단위 탐색은 제공하지 않는다. 지원하지 않거나 없는 경로는 target-not-found로 알리고 강조하지 않는다.
- `target.highlight?: boolean`: 기본 true는 대상을 강조하고 보이는 영역을 벗어나면 이동한다. false는 강조 없이 대상 시작을 보기 위쪽에 맞춘다(문서 끝의 스크롤 한도 내에서). 이미 보이는 대상도 정렬하며 레이아웃 변화에도 사용자 스크롤 전까지 정렬을 유지한다.
- `target.top?: number`: 대상 윗선을 보이는 영역 위쪽 가장자리(테두리 안쪽)에서 이 CSS px만큼 아래에 둔다. 기준은 `onVisibleBlockLayoutChange`의 top과 같고 배율이 적용된 뒤의 보이는 px이므로, 자료 상자의 보이는 위치를 그대로 넘기면 문서 블록이 같은 높이에 온다. 지정하면 보이는 영역 안팎과 highlight 값에 관계없이 이 높이에 맞추며, 위 두 이동 규칙을 대신한다. highlight는 강조 표시만 바꾸며, highlight만 바꾼 target은 사용자 스크롤 전후와 관계없이 스크롤을 건드리지 않는다. 문서 처음·끝의 스크롤 한도에서는 갈 수 있는 데까지만 맞춘다. 맞출 위치와 현재 위치의 차이가 8px(`--space-2`) 이하이면 화면이 움찔하지 않도록 움직이지 않는다. 레이아웃 변화와 보이는 영역 크기 변화(창 높이·채우기 높이)에도 사용자 스크롤 전까지 이 높이를 다시 맞춘다.
- `target.request?: string|number`: top이 있는 target에서 revision·path·top·request 중 하나라도 값이 바뀌면 새 요청으로 보고 사용자 스크롤 뒤에도 다시 맞춘다. 모두 같으면 객체를 새로 만들어 넘겨도 움직이지 않으므로, 스크롤 알림으로 다시 렌더하는 화면도 사용자가 옮긴 위치를 유지한다. 같은 블록을 다시 누른 것을 나타내려면 누를 때마다 request를 바꾼다(예: 누른 횟수). 새 요청이라도 8px 규칙은 그대로다. top이 없는 target에서는 쓰지 않는다.
- `onVisibleBlockChange?({revision,path})`: 사용자가 wheel·세로 스크롤 키·스크롤바로 직접 움직여 맨 위에 보이는 최상위 블록이 바뀌면 알린다. 스크롤 중에는 100ms보다 자주 호출하지 않고 멈추면 마지막 값을 한 번 더 알린다. target 이동·다시 읽기·레이아웃 변화는 알리지 않는다.
- `onBlockClick?({revision,path})`: 기본 포인터의 단순 클릭을 즉시 보고하고 최상위 블록 경로를 알린다. 더블클릭은 첫 클릭이 한 번 보고되고 두 번째 클릭은 보고되지 않는다. 표 셀은 표, 중첩 목록 항목은 최상위 목록 경로다. 끌어서 고르기·Shift+클릭·링크·참조·각주 번호는 보고하지 않고 기존 동작을 유지한다. 두 알림은 저장본 revision과 target revision이 다른 stale 상태에서 발생하지 않는다. 화면 코드가 알림으로 바깥 자료를 이동하고 highlight:false target으로 문서 보기를 따라오게 할 수 있다. 양쪽을 연결할 때 현재 사용자가 조작하는 영역은 화면 코드가 소유하고, 반대쪽의 늦은 마지막 알림이 그 조작을 덮지 않게 한다. target 변경은 저장본을 다시 읽지 않는다. reloadKey 변경은 보기를 다시 생성해 글자 선택을 끊을 수 있으므로 누른 블록 알림에는 바깥 자료의 이동만 연결하는 편이 안전하다.
- `onVisibleBlockLayoutChange?(layout: ScreenDocumentViewLayout)`: `ScreenDocumentViewLayout = { revision?: string; height: number; blocks: { path: NodePath; top: number; bottom: number }[] }`. 보이는 영역과 교차하는 최상위 블록만 문서 순서로 알린다. top·bottom은 내부 보이는 영역의 위쪽 가장자리(테두리 안쪽)를 0으로 한 CSS px이며, 걸친 블록은 음수 또는 height보다 큰 값을 가진다. height는 보이는 영역의 clientHeight다. 사용자 스크롤·target 이동·그림/수식/글꼴 로딩·폭/높이 변경·재읽기의 배치 변경을 모두 반영한다. animation frame당 최대 한 번, 값이 바뀔 때만 알린다. 읽는 중·오류·stale에는 빈 blocks를 알리며 저장본을 읽기 전에는 revision을 생략하고 영역이 없으면 height는 0이다. 같은 빈 상태는 반복하지 않는다. target-not-found라도 유효한 저장본의 위치는 보고한다. 화면 전체 좌표·가로 좌표·표 칸·중첩 블록은 제공하지 않는다. 대응 항목의 띠는 [LinkedDocumentView](#자료와-문서-블록의-연결-띠)를 사용한다.
- `reloadKey?: string|number`: 값을 바꾸면 저장본을 다시 읽는다. target 변경이나 열린 폴더 목록 변경은 다시 읽지 않는다. 문서를 담은 폴더를 열린 폴더에서 빼도 진행 중인 읽기, 표시, 내용 편집(입력기 조합 포함), 진행 중인 저장, 적용 대기와 충돌 상태, LinkedDocumentView의 연결 띠를 그대로 유지한다. 떼어 낸 창의 화면도 같다. polling·자동 변경 추적·오래된 경로 자동 재대응은 없다. 새 저장본의 revision이 target과 다르면 stale-target으로 알리고 이동·강조하지 않는다.
- `scale?: number`: 기본 1, 0.4~1 범위로 맞춘다(NaN은 1). 문서 보기 안의 문서에만 CSS zoom을 적용해 글자·그림·표·수식을 함께 줄이고 본문은 폭에 맞춰 다시 흐른다. 그림(Mermaid 포함)과 표는 배율 1의 가용 폭을 기준으로 줄이므로 넓은 그림이 축소 뒤에도 보기 폭을 채우지 않는다. transform 축소는 빈 여백과 레이아웃 크기를 남기므로 쓰지 않고, 글꼴 변수만 줄이는 방식은 그림·수식을 함께 줄이지 못하므로 쓰지 않는다. 강조는 축소 영역 밖에서 실제 CSS px로 그린다. 배율 변경 시 보던 최상위 블록을 유지하고, 다음 target 변경부터 다시 대상 이동을 따른다. 편집기 본체·저장본에는 영향이 없다.
- `height?: number | "fill"`: 숫자는 내부 스크롤 영역 높이(px)이며 기본은 480이다. `"fill"`은 높이가 정해진 부모를 채우고 내부에서 스크롤한다. `ScreenLayout`의 채우기 모드에서 문서 보기 옆의 칸도 같은 높이로 둘 수 있다. 외부 폭·배치는 플러그인이 정한다. `label?:string`은 접근성 이름(기본 Document preview)이다.
- `onStateChange?({state,revision?,message?})`: loading/ready/error/stale-target/target-not-found를 전달한다. 저장본을 읽으면 revision을 제공한다. 기존 문서 탭의 미저장 내용이 아닌 저장본 revision이며, 이 보기가 내용 편집을 저장하면 그 새 revision이다.

대상 이동은 처음 측정한 좌표에 고정하지 않는다. 렌더러가 수식·그림·글꼴·셀 배치 및 폭 변화를 관측해 좌표를 다시 보고하면, 대상이 내부 뷰포트에서 벗어났을 때 다시 보이게 한다. 넓은 표의 셀은 기존 표 자체의 가로 스크롤 상자 안에서 이동하고 강조도 그 상자에 맞춰 잘린다. 문서 보기나 플러그인 화면 전체를 가로로 이동시키지 않는다. 대상을 새로 지정하거나 저장본을 읽은 직후에도 강조할 대상이 이미 보이면 현재 스크롤 위치에서 강조만 한다. 사용자가 보기 또는 표 안에서 wheel·가로/세로 스크롤 키·스크롤바로 직접 스크롤하면 같은 대상에 대한 자동 위치 맞춤은 중단하고 강조 좌표만 갱신한다. 경로·revision·reloadKey가 바뀌거나 대상을 해제한 뒤 다시 지정하면 자동 위치 맞춤을 재개한다. 뷰포트보다 큰 대상은 시작 부분을 보여 준다. 임의의 시간 대기나 문서 의미 변경은 없다.

SDK props에는 엔진·DOM 타입이 없다. 구조 편집·복구 기록·문서 탭의 편집 세션·검수 상태·대응 저장소·화면 전체 좌표·가로 좌표·셀/중첩 블록 좌표·연결선·PDF·탭 조작은 넣지 않는다. 화면 상호작용이므로 별도 CLI 명령은 만들지 않으며 읽기는 기존 inspect를 사용한다. 내용 편집의 저장은 기존 Core 연산과 공식 저장 경로이므로 CLI의 기존 문서 명령이 같은 의미를 갖는다. UI gallery의 Document view는 합성 snapshot을 사용하는 같은 부품의 예제다. 새 색/대화/일반 상호작용 없이 기존 paper·간격·accent와 공용 상태 표시를 사용한다. 로딩·읽기 실패는 스크롤 영역 자리를 사용하고 대상 이동 실패는 알림 센터에 표시한다.

넓은 그림·표 축소(합성 자료·1440px 밝음): [1 전](assets/document-view-scale-1728/before-1.png) · [1 후](assets/document-view-scale-1728/after-1.png) · [0.5 전](assets/document-view-scale-1728/before-0.5.png) · [0.5 후](assets/document-view-scale-1728/after-0.5.png).

배율 갤러리(합성 자료·1440px): [밝음 1](assets/document-view-scale-1720/light-1-before-1440.png) · [밝음 0.5](assets/document-view-scale-1720/light-0.5-before-1440.png) · [어두움 1](assets/document-view-scale-1720/dark-1-before-1440.png) · [어두움 0.5](assets/document-view-scale-1720/dark-0.5-before-1440.png). [640px 한국어 밝음](assets/document-view-scale-1720/ko-light-640.png) · [어두움](assets/document-view-scale-1720/ko-dark-640.png). 그림 아래까지 스크롤한 표본: [밝음 1](assets/document-view-scale-1720/light-1-after-1440.png) · [밝음 0.5](assets/document-view-scale-1720/light-0.5-after-1440.png) · [어두움 1](assets/document-view-scale-1720/dark-1-after-1440.png) · [어두움 0.5](assets/document-view-scale-1720/dark-0.5-after-1440.png).

양방향 이동 갤러리(합성 자료·persistent Chrome): [1440 밝음 전](assets/document-view-scroll-1709/before-1440-light.png) · [1440 밝음 후](assets/document-view-scroll-1709/after-1440-light.png) · [1440 어두움 후](assets/document-view-scroll-1709/after-1440-dark.png) · [640 밝음](assets/document-view-scroll-1709/after-640-light.png) · [640 어두움](assets/document-view-scroll-1709/after-640-dark.png). 좁은 폭에서는 목록과 문서 보기를 세로로 배치한다. 두 영역을 나란히 비교할 때는 넓은 창을 권장한다. 공통 Toolbar·Button·Status·DocumentView를 재사용하며 새 표면·토큰은 없다. 소유자 시각 승인이나 실제 PDF 대조 검증은 포함하지 않는다.

블록 호버의 합성 표본(1440px): [갤러리 변경 전](assets/document-view-hover-1712/before-1440-dark.png) · [갤러리](assets/document-view-hover-1712/after-1440-dark.png), [두 열 화면 변경 전](assets/document-view-hover-1712/before-plugin-1440-light.png) · [두 열 화면](assets/document-view-hover-1712/after-plugin-1440-light.png).

기본 문서 보기의 기존 합성 표본: [1440 밝음](assets/plugin-document-view-1592/1440-light.png), [1440 어두움](assets/plugin-document-view-1592/1440-dark.png), [640 밝음](assets/plugin-document-view-1592/640-light.png). 왼쪽 원본 영역은 플러그인이 만든 placeholder이며 PDF viewer가 아니다. 이는 2026-11-13 캡처의 연결 복구이고 이번 실행 검증이나 소유자 시각 승인이 아니다.

셀 강조의 시각 확인 표본: [1440 밝음](assets/plugin-document-view-targets-1592/1440-light.png), [1440 어두움](assets/plugin-document-view-targets-1592/1440-dark.png), [640 밝음](assets/plugin-document-view-targets-1592/640-light.png), [640 어두움](assets/plugin-document-view-targets-1592/640-dark.png). 1440에서는 플러그인 화면의 절반을 문서 보기에 사용한다.

12열 표 마지막 셀의 가로 이동·강조 표본: [1440 밝음](assets/plugin-document-view-targets-1592/wide-1440-light.png), [1440 어두움](assets/plugin-document-view-targets-1592/wide-1440-dark.png), [640 밝음](assets/plugin-document-view-targets-1592/wide-640-light.png), [640 어두움](assets/plugin-document-view-targets-1592/wide-640-dark.png). 표 안에서만 가로로 이동하고 바깥 문서 보기는 가로로 넘치지 않는다.

각 DocumentView는 저장본을 따로 읽고 자기 DocumentEditor/Tiptap 인스턴스를 만든다. 한 화면에 여러 개를 동시에 mount하면 읽기·렌더링·레이아웃과 메모리 비용도 각각 든다. 현재 필요한 보기만 mount하도록 구성하는 것을 권장한다. 407블록의 고정 합성 표본과 단일 보기에서 최초 강조 약 1.45초(화면 코드 변경 감지 포함), 캐시가 있는 일반 재읽기 후 이동 169ms를 관측했다. 이는 성능 보장이나 여러 문서의 비교 측정이 아니다. 메모리·여러 보기 동시 표시의 응답성과 packaged Desktop에서의 동시 표시 동작은 검증하지 않았다.

### 내용 편집

`editContent: true`이면 보기 안에서 블록 안의 내용을 바로 고친다. 따로 켜는 단추는 없고 화면 코드가 속성으로 켠다. 원본과 변환된 문서를 나란히 두고 블록끼리 잇는 화면에서, 변환이 놓친 표 칸의 수식이나 오타를 그 자리에서 채우는 용도다. 블록의 수·순서·종류가 그대로여서 원본과의 대응이 유지된다.

- 고칠 수 있는 것: 문단·제목·알림 상자·인용의 글자와 인라인 서식·링크·참조·인라인 수식, 표 칸·표 캡션·표 주석, 목록 항목(목록 안에서 더하기·빼기·들여쓰기 포함), 수식 원문(수식 편집 창), 코드 블록, 기존 미주 정의의 글자.
- 병합 칸·여러 머리글 행·칸 안 문단·목록이 있는 표([ADR-0024](../adr/0024-complex-tables.md))는 span·문단·목록·번호를 문서 탭과 같이 보여 준다. 칸 안 문단·목록 항목의 글자는 고칠 수 있고, 격자와 칸의 문단·목록 항목 구성(span, 문단·항목의 수와 종류)은 그대로 둔다. 칸 경로 `[표,행,열]`의 열은 칸이 시작하는 열이며 target과 강조도 그 경로를 쓴다.
- 바뀌지 않는 것: 최상위 블록의 수·순서·종류(제목 단계, 알림 상자 종류 포함)와 표의 행·열 수. 편집기의 구조 검사가 각 변경이 이전 구조를 그대로 두는지 확인하고, 아니면 받아들이지 않는다. Enter로 문단 가르기, Backspace·Delete로 앞뒤 블록 합치기, 두 블록에 걸친 입력, 여러 문단 붙여넣기, 블록 지우기, 목록 밖으로 빼기, 제목 단계 바꾸기가 여기에 해당한다. 미주 참조는 더하거나 지우거나 옮길 수 없다: 인라인을 담는 모든 자리(문단·제목·목록 항목·표 칸·캡션·알림 상자·미주 정의 등)마다 그 안의 미주 참조 라벨 나열이 열 때와 같아야 한다. 공식 저장은 참조에서 미주를 완성하므로(마지막 참조를 잃은 정의 지우기, 첫 참조 순서로 정의 배치) 참조가 바뀌면 미주 블록이 지워지거나 옮겨진다. 편집기 구조 검사와 보내기 전 검사가 이 비교를 따로 한다. 참조 둘레의 글자와 미주 정의 본문의 글자는 고칠 수 있다. 블록이 하나도 없는 문서는 입력을 받지 않는다. 막힌 동작은 문서를 바꾸지 않고 짧은 안내만 띄우며 보기는 오류 상태가 되지 않는다. 안내는 창의 공용 알림 센터에 경고 카드로 5초 동안 보인다(focus를 가져가지 않는다). 정보 알림은 카드가 저절로 열리지 않아 누른 키가 왜 무시됐는지 알 수 없기 때문이다. `# `·`- `·`1. ` 같은 블록 입력 규칙은 블록을 바꾸지 않고 입력한 글자로 남는다. 문서 끝으로 가는 동작은 빈 문단을 더하지 않고 마지막 블록 끝으로 간다.
- 보이지 않는 것: 블록 손잡이와 블록 메뉴, 슬래시 메뉴의 블록 항목과 미주 넣기, 선택 도구 줄의 미주 단추, 표 도구(행·열), 그림 속성, 표·수식·구역 라벨의 속성, 문서 설정. 문서 제목은 읽기 전용 보기처럼 있을 때만 보이며 고칠 수 없다.
- 저장 시점: 고친 최상위 블록을 벗어날 때(다른 블록으로 커서가 옮겨 갈 때), 보기 밖으로 focus가 나갈 때, 보기 안에서 Ctrl+S를 누를 때, 편집 창(수식·인라인 수식·링크)을 적용하거나 닫은 뒤. 입력이 클릭의 커서 이동보다 먼저 처리돼 커서가 새 블록으로 옮겨 간 경우는 블록을 벗어난 것으로 보지 않는다. 한국어 등 입력기 조합 중에는 조합이 끝난 뒤 저장한다. 문서 탭은 [Ctrl+S로 저장](../adr/0007-editing-session-lifetime.md)하지만 이 보기는 블록을 벗어날 때 저장한다. 탭이 아닌 화면에는 닫기 확인과 복구 기록이 없으므로 잃을 수 있는 범위를 블록 하나로 줄이기 위해서다. 저장은 문서 탭과 같은 공식 저장 경로(revision 확인, 이전에 받아들여진 편집의 재생, Core 연산, 파일 교체)를 쓴다. ADR-0007이 자동 저장에 둔 조건과 같이 별도 쓰기 경로를 만들지 않고, 저장할 수 없으면 미저장으로 남기며, 충돌하면 덮어쓰지 않는다. 보내기 전에 저장 요청에 구조 변경 항목(순서·나누기·합치기·넣기·지우기·제목 단계·표의 행·열·알림 상자 종류)이 있으면 보내지 않는다. Host 쪽 구조 검사는 없다.
- 차례: 저장은 한 번에 하나씩 차례로 보낸다. 저장 중에 생긴 저장 요청은 앞 저장이 끝난 뒤 한 번으로 묶어 보낸다. 자동 저장이 대기 중이거나 입력기 조합 중에 누른 Ctrl+S도 이 요청에 반영한다. 충돌 없이 저장이 실패하면 대기나 조합이 끝난 뒤 Ctrl+S 요청에 따라 한 번만 다시 보낸다. 추가 편집이나 Ctrl+S 없이 자동 저장만으로는 실패한 저장을 반복하지 않는다.
- `onEditStateChange?({state,revision,message?})`: `clean`(저장할 것이 없음)·`unsaved`·`saving`·`failed`·`conflict`. revision은 이 보기가 읽었거나 마지막으로 저장한 revision이고 message는 실패·충돌의 설명이다. 화면 머리의 상태 표시는 화면 코드가 이 알림으로 그린다.
- `onSave?({previousRevision,revision,blocks?})`: 이 보기의 저장을 Host가 받아들일 때마다 알린다. `blocks`는 그 저장이 바꾼 최상위 블록을 문서 순서로 담은 `{path,nodes}[]`이며, `nodes`는 Host가 받아들인 문서에서 만든 CLI `inspect --format json`과 같은 노드다. 대응을 가진 화면 코드는 저장본을 다시 읽지 않고 이것으로 대응을 옮길 수 있다. Host가 저장을 설명하지 못하면(이 기능 이전의 Host 등) 생략되며, 그때는 저장본을 읽는다.
- revision: 구조가 잠겨 있으므로 저장 뒤에도 NodePath가 같다. 저장할 때 편집기를 다시 만들지 않고 받아들여진 revision만 바꾼다. 이 보기가 읽은 revision과 이 보기의 저장으로 이어진 revision은 모두 `target.revision`과 LinkedDocumentView의 `revision`으로 유효하다. 다시 읽은 파일이 이 보기가 저장한 revision 그대로이면 `editContent`를 끈 읽기 전용 보기에서도 이어진 revision들을 계속 받아들이고, 다른 프로그램이 바꾼 revision을 읽으면 그 revision부터 다시 시작한다. 저장 순간에도 강조·연결 띠·보던 자리·클릭 알림이 끊기지 않는다. 알림(`onStateChange`, `onVisibleBlockChange`, `onBlockClick`, `onVisibleBlockLayoutChange`)은 최신 revision을 싣는다.
- 보장: 내용 편집 저장은 최상위 구조를 바꾸지 않는다. 대응을 가진 화면 코드는 이를 믿지 말고 `blocks`의 노드나 저장본으로 블록 종류를 확인한다.
- 충돌: 밖에서 파일이 바뀌어 Host가 저장을 거절(409)하면 고친 내용을 보기에 남긴 채 `conflict`로 바꾸고, 보기 아래의 고정된 편집 상태 자리에 충돌과 [다시 읽기(고친 내용 버림)]를 보인다. 자세한 사유는 버튼에 마우스를 올리거나 키보드로 초점을 두면 보인다. 덮어쓰지 않으며 그 뒤의 저장도 보내지 않는다. 다시 읽기를 누르면 고친 내용을 버리고 저장본을 다시 읽는다. 다른 저장 실패는 알림 센터에 이유를 보인다.
- [빠른 저장](editing-session-save-v1.md#빠른-저장-1983) 뒤 전체 쓰기가 거부하면, 후보 revision의 수용을 취소하고 직전 revision에서 `failed`로 돌아간다. 거부된 편집과 후속 입력은 열린 보기에 남고, 알림 센터는 블록 위치와 이유를 표시한다. 전체 쓰기가 승인한 바이트로 교정하면 깨끗한 보기는 다시 읽고 이후 입력이 있으면 기존 충돌 처리를 따른다. 이 두 경우 앞서 `onSave`로 넘긴 `blocks`는 디스크와 다를 수 있다. 화면 코드는 새 알림 없이 기존 경로로 알게 된다: 교정은 다시 읽은 새 revision, 거부는 직전 revision을 `onStateChange`가 알리므로, 대응의 revision과 다르면 기존처럼 저장본을 읽어 따라간다. 교정 확인 전에 입력이 있어 보기가 `conflict`로 바뀌면, 그 전에 `onSave`로 받은 `blocks`를 대응에 쓰지 말고 다시 읽기 뒤 `onStateChange`가 알리는 revision부터 다시 맞춘다.
- 다시 읽기: 미저장 상태(저장 중 포함)에서 `reloadKey`·`path`·`editContent`가 바뀌면 먼저 저장한 뒤 다시 읽는다. 저장이 실패하면 다시 읽지 않고 실패 상태를 유지한다. 저장할 것이 없으면 바로 다시 읽는다.
- 소유: 편집 중 상태의 소유자는 그 문서 보기 하나이며 수명은 마운트(한 번의 읽기)와 같다. 앱의 탭 목록·Host·플러그인에 새 상태를 두지 않는다. 미저장 보기를 닫을 때의 확인과 복구 기록은 없다. 같은 문서가 문서 탭에도 열려 있으면 탭의 기존 외부 변경 감지를 따른다. 문서 탭이나 비서가 같은 문서를 고친 뒤 대응을 이어 붙이는 일은 화면 코드의 몫이다.


약 2,000블록 합성 문서(문단과 20블록마다 작은 표)를 같은 PC에서 두 번 실행해 잰 값이다(`pnpm browser:test document-view-editing --screenshots`의 수동 측정, CI 판정 없음). 보장이 아니다.

| 항목 | 읽기 전용 | 내용 편집 |
| --- | --- | --- |
| 열기(화면 진입부터 마지막 블록 표시까지) | 약 1.6~2.3초 | 약 1.8~2.3초 |
| 글자 하나 입력이 화면에 반영(다음 frame까지, 10회 중앙값·최대) | — | 약 24ms · 42~43ms |
| 블록을 벗어난 뒤 저장 승인까지 | — | 약 0.43초 |

### 고친 결과 먼저 보이기

`ui.DocumentView`는 문서의 [미주 표시 모드](footnotes-v1.md#display-numbering-2090)를 읽기·내용 편집·재조회에 적용한다. `documentViewChange`의 `document.endnoteNumbering`은 `"label"` 또는 자동을 뜻하는 `null`이며, 해당 필드 생략은 현재 표시 모드를 유지한다.

화면 코드가 Node 처리 코드에서 문서를 고치고(SDK Core 연산 뒤 `writeDocument`) 그 결과를 보기에 먼저 보이게 하는 속성이다(#1995). 쓰기는 화면 코드의 공식 쓰기 경로(revision 확인, Core 연산, 파일 교체)가 그대로 맡고, 보기는 결과를 먼저 보이고 쓰기 결과에 따라 확정하거나 되돌리기만 한다. 별도 쓰기 경로나 Core 문서 의미의 재구현은 없다.

- `apply?: {request,revision,change,saved?,failed?}`: `change`는 SDK의 `documentViewChange(before, after)`가 두 Core 문서의 읽기 모델을 비교해 만든 `{from,removed,blocks,document}`다. 처음과 끝에서 내용이 같은 최상위 블록을 빼고 남은 범위 `[from, from+removed)`를 바뀐 문서의 블록 `blocks`로 바꾸고, 문서 제목·검토 상태·제목 번호·미주 표시 모드·참조 문구는 `document` 값으로 둔다. `revision`은 고치기 시작한 저장본, 곧 보기의 최신 revision이다. `request`가 새 값이면 새 고치기다. 쓰기가 끝나면 같은 `request`에 `saved`(쓴 revision) 또는 `failed`(이유)를 넣는다.
- `onApplyStateChange?({request,state,revision,message?})`: `pending`(보이고 쓰기를 기다림, 직전 revision), `saved`(쓴 파일을 이어받음, 그 revision), `failed`(직전 저장본으로 돌아감, 직전 revision과 이유), `refused`(아무것도 바꾸지 않음과 이유).
- 보이기: 바뀐 블록만 편집기에 갈아 끼우며 편집기와 나머지 블록은 그대로다. 되돌리기 기록에 넣지 않는다. 내용 편집의 구조 잠금과 읽기 전용 보기의 입력 경계는 이 고치기만 통과시키며, 그 표식은 보기가 만든 트랜잭션 객체 자체여서 입력·붙여 넣기·비서 편집이 흉내 낼 수 없다.
- 기다리는 동안: 입력을 막되 편집 가능 상태는 바꾸지 않는다(바꾸면 모든 블록을 다시 그린다). `onEditStateChange`는 `saving`이다. 경로가 아직 저장본과 맞지 않으므로 target 이동·강조·클릭과 스크롤 알림을 멈추고, `onVisibleBlockLayoutChange`는 빈 blocks를 알리며 LinkedDocumentView의 연결 띠는 보이지 않는다. 쓰기가 끝나 화면 코드가 새 revision의 대응을 넘길 때까지(큰 PDF에서 약 1~3초) 띠가 멈추는 것을 감수한다. 쓰기 전에 대응의 revision을 미리 계산하면 피할 수 있지만 그만큼 직렬화 비용이 앞으로 오므로 제공하지 않는다.
- `saved`: 보기는 그 파일을 뒤에서 읽어(기존 document GET) 편집기를 다시 만들지 않고 이어받는다. 이미 같은 내용을 보이는 블록은 경로만 새 저장본의 것으로 바꾸고, 다른 블록이 있으면 그 블록만 읽은 내용으로 바꾼다. 그 뒤 받아들이는 revision은 그 저장본부터 다시 시작하고(`onStateChange`가 그 revision을 알린다) 내용 편집 저장은 그 파일을 기준으로 한다. 읽지 못하면 오류 상태가 된다.
- `failed`: 보기는 바꿨던 블록을 직전 저장본의 것으로 되돌리고 알림 센터에 이유를 보인다. 파일이 밖에서 바뀌어 쓰기가 충돌한 경우도 이유와 함께 이렇게 알리고, 화면 코드는 필요하면 `reloadKey`로 다시 읽는다. 결과를 알리기 전에 `apply`를 지우면 같은 방식으로 되돌린다. 다른 `request`로 바꾸면 그 고치기는 `refused`이고, 보이던 고치기는 그대로 자기 `request`의 결과를 기다린다. 마지막 블록까지 빼는 고치기는 형식이 요구하는 빈 문단 하나를 보이며, 되돌리면 그 빈 문단도 없어져 직전 모습과 같아진다.
- `refused`: 아직 읽는 중이거나 블록이 없을 때, `revision`이 보기의 최신과 다를 때, 미저장·저장 중인 내용 편집이 있을 때, 앞 고치기를 기다리는 중일 때다. 화면 코드는 쓰기를 마친 뒤 기존처럼 `reloadKey`로 다시 읽는다. 입력기 조합 중에 온 고치기는 조합을 깨지 않도록 조합이 끝난 뒤에 판단한다(조합한 글자는 미저장이므로 보통 `refused`가 된다).
- 소유: 기다리는 고치기와 되돌릴 블록은 그 문서 보기 하나가 한 번의 읽기 동안 가진다. 다시 읽기·경로 변경·언마운트는 기다리던 고치기를 버린다. 쓰기는 화면 코드의 Node 처리 코드가 하므로 CLI의 기존 문서 명령이 같은 의미를 가진다.


약 2,000블록 합성 문서(위 표와 같은 파일)에서 앞쪽 두 문단을 합쳐 뒤의 모든 블록 경로가 바뀌는 고치기를 같은 PC에서 두 번 실행해(실행마다 두 번) 잰 값이다(`pnpm browser:test document-view-editing --screenshots`의 수동 측정, CI 판정 없음). 둘째 실행은 PC가 바빠 같은 문서의 열기도 2배 남짓 느렸다. 보장이 아니며 실제 PDF 표본은 플러그인 적용 뒤에 잰다.

| 항목 | 값 |
| --- | --- |
| `apply`를 넘긴 뒤 합친 블록이 화면에 보일 때까지 | 약 57~102ms |
| 쓰기(`writeDocument`, 화면 밖 Node) | 약 0.24~1.39초 |
| `saved`를 넘긴 뒤 이어받기(뒤에서 읽기와 경로 바꾸기)까지 | 약 0.43~1.35초 |

## 자료와 문서 블록의 연결 띠

`ui.LinkedDocumentView({document,revision,source,sourceLabel,sourceRef?,sourceScale?,items,selectedId?,onSelect})`는 화면 코드가 그리는 자료 영역과 기존 DocumentView를 같은 너비로 나란히 배치한다. `document`는 위 DocumentView props 전체를 받는다. `source`는 React 내용이며 이 부품이 스크롤 영역과 높이를 제공한다. `sourceLabel`은 자료 영역의 접근성 이름이고, `sourceRef`에는 그 스크롤 영역 요소(해제 시 null)가 전달된다. 필요하면 화면 코드가 ref로 자료의 스크롤을 읽거나 옮긴다.

`document.height: "fill"`을 넘기고 부모가 높이를 정하면 두 영역이 그 높이를 채운다. `<ui.ScreenLayout fillHeight>`의 본문에 바로 두면 도구 줄 아래 남은 높이를 사용한다. 좁은 영역의 세로 배치에서는 남은 높이를 두 스크롤 영역이 나눈다. 부모 높이 변경으로 보이는 끝점이 바뀌면 띠도 다시 그린다.

- `items`는 `{id,label,path,boxes,colorToken}` 배열이다. 각 항목에 고유한 문자열 `id`, 이름 `label`, 저장본의 최상위 Core NodePath와 한 개 이상의 상자를 전달한다. 상자 `{left,top,width,height}`는 테두리 안쪽의 스크롤 원점을 기준으로 배율이 이미 적용된 내용 CSS px다. 스크롤 위치는 빼지 않는다. `sourceScale`은 자료 쪽 윤곽의 확대 여백·선 두께·모서리 배율이며 기본값은 1이다. `colorToken`은 기본 띠에 쓸 `--id-color-*` 토큰 이름이다.
- 화면은 자료의 이름 있는 선택 버튼에 `data-linked-item={id}`와 `aria-pressed={selectedId === id}`를 지정한다. 이 버튼의 클릭과 Enter/Space, 대응하는 문서 블록 클릭과 이름 있는 키보드 선택 버튼, 보이는 띠를 누르는 동작이 `onSelect(id)`를 호출한다. Tab은 문서 보기에서 현재 보이는 연결 블록의 버튼을 방문하고, 버튼이 포커스되면 블록 위에 표시한다. 다른 블록은 보기를 스크롤한 뒤 방문할 수 있다. 문서 블록에 여러 항목이 연결되면 그중 선택된 항목을, 없으면 배열의 첫 항목을 사용한다. 띠 자체는 접근성 트리에서 제외한다.
- 선택 상태와 스크롤은 호출자가 제어한다. `selectedId`만 바꾸면 윤곽과 띠가 바뀐다. `document.target`, `sourceRef`, 기존 클릭·스크롤·배치 알림을 조합해 양쪽을 이동할 수 있다. 자료 상자를 고를 때 그 상자의 보이는 위치(상자 top − 자료 영역 scrollTop)를 `document.target.top`으로 넘기고 누를 때마다 `document.target.request`를 바꾸면 문서 쪽 짝이 같은 높이에 온다. 연결 상태는 저장본 `revision`과 일치할 때 활성화되며, 읽는 중·오류·stale target에서는 연결 띠와 선택 동작을 비운다.
- 보이는 양쪽 상자 사이에 채움 띠를 그린다. 띠는 상자 윤곽에서 각 스크롤 영역의 보이는 가장자리까지 수평으로 연결되고, 두 칸 사이에서만 휜다. 세로 스크롤바 위로는 띠를 이어 그리고, 가로 스크롤바 위에는 그리지 않는다. 띠는 스크롤바 조작을 가로채지 않는다. 올림과 키보드 focus는 [블록 윤곽](editor-visual-language-v1.md#블록-윤곽과-연결-띠)을 양쪽에 표시한다. 나란히 보이는 짝을 선택하면 해당 문서 블록에 연결된 보이는 자료 상자와 띠를 한 번 채우고 바깥을 하나의 윤곽으로 감싼다. 한쪽만 보이는 활성 짝은 띠가 보이지 않는 쪽의 위·아래 가장자리를 가리킨다. 띠와 윤곽의 끝은 각 스크롤 영역의 보이는 높이에 맞춰 잘린다. 자료의 분류 표시는 화면 코드가 그리고 윤곽은 그 위에 그린다. 좁은 영역에서는 자료와 문서 보기를 세로로 놓고 각 영역에 선택 윤곽을 표시한다.

띠 위의 휠은 포인터 아래 칸을 스크롤하고 두 칸 사이에서는 가까운 칸(정중앙은 자료 칸)을 사용하며, Ctrl+휠은 화면에 전달한다.

[개발 갤러리의 Linked document view](../../apps/editor/src/dev/document-view-example.tsx)는 합성 자료의 공개 props와 앱의 Button·Toolbar를 사용한다.

| 합성 갤러리 | 밝음 | 어두움 |
| --- | --- | --- |
| 1440px 선택 | [캡처](assets/linked-document-view-1749/after-1440-light-selected.png) | [캡처](assets/linked-document-view-1749/after-1440-dark-selected.png) |
| 1440px 자료 상자를 눌러 같은 높이에 맞춘 짝 | [캡처](assets/linked-document-view-1760/after-1440-light-level.png) | — |
| 1440px 여러 자료 상자 선택 | [캡처](assets/linked-document-view-1749/after-1440-light-branches.png) | [캡처](assets/linked-document-view-1749/after-1440-dark-branches.png) |
| 1440px 자료 상자가 일부 잘린 선택 | [캡처](assets/linked-document-view-1749/after-1440-light-clipped.png) | [캡처](assets/linked-document-view-1749/after-1440-dark-clipped.png) |
| 1440px 올림 | [캡처](assets/linked-document-view-1709/after-1440-light-hover.png) | [캡처](assets/linked-document-view-1709/after-1440-dark-hover.png) |
| 1440px 화면 밖 짝 | [캡처](assets/linked-document-view-1709/after-1440-light-offscreen.png) | [캡처](assets/linked-document-view-1709/after-1440-dark-offscreen.png) |
| 640px 한국어 | [캡처](assets/linked-document-view-1749/after-640-ko-light.png) | [캡처](assets/linked-document-view-1749/after-640-ko-dark.png) |

## 파일·폴더 선택과 문서 열기

화면은 `pickPath({kind:"pdf"|"folder"|"document"|"file",scope?:"opened"|"host",initialPath?,extensions?})`와 `openDocument({path})`를 받는다. Host/창 식별자는 없다. kind:"file"의 extensions는 선택적인 점 포함 확장자 배열(예: [".csv",".json"])이며 대소문자 구분 없이 목록을 거른다. 생략하면 확장자 없는 파일을 포함한 모든 파일을 보여 준다. 화면 상호작용이므로 별도 CLI 명령은 추가하지 않는다.

- 기존 파일·폴더 선택은 화면의 고정 client와 공용 FolderDialog를 쓴다. `initialPath`는 시작 폴더의 Host 절대 경로이며 `scope`보다 우선한다. 생략하면 기본값 `scope:"opened"`는 첫 즐겨찾기에서 시작한다. 즐겨찾기가 없거나 `scope:"host"`이면 Host 시작 위치 목록을 보여 준다.
- 시작 위치와 무관하게 목록·경로 입력·상위 이동·경로 조각으로 Host가 허용하는 곳까지 탐색할 수 있다. 탐색과 확정은 `/api/folder-browse`를 사용하며 일반 파일은 `files=all`로 조회한다. Host가 실제 경로를 검사하고 화면은 확정 직전에 종류와 확장자 조건을 다시 확인한다. 파일 내용은 브라우저로 전달하지 않는다. 플러그인은 받은 절대 경로를 Node invoke에 넘기거나 문서를 openDocument에, 폴더를 saveDocument의 folder에 쓸 수 있다. 파일은 `setCurrentFile`과 `openScreen`의 `file`에도 즐겨찾기와 관계없이 쓸 수 있다([화면이 다루는 파일](#화면이-다루는-파일-2236)).
- 성공은 `{path,kind}`, 사용자 취소는 `null`이다. 알 수 없는 scope, 문자열이 아닌 초기 경로와 중복 호출은 Error로 거부한다. 기본값과 `opened`에 지정하는 초기 경로는 빈 문자열, 상대 경로, `.`·`..` 경로 조각을 허용하지 않는다. 초기 탐색·목록 조회·확정 오류는 창에 표시하며 선택을 계속할 수 있다. 화면 reload/unmount·client 교체 시에는 읽기를 취소하고 AbortError로 거부한다.
- 즐겨찾기를 추가하거나 제거하거나 상위 폴더로 합쳐도 탐색 중인 위치와 선택을 유지한다. 선택만으로 폴더를 열거나 만들지 않고 즐겨찾기와 최근 폴더를 바꾸지 않는다.
- `scope` 지정은 SDK 0.59.0 이상이 필요하다. 기본값이나 `opened`에서 즐겨찾기와 무관한 탐색 또는 즐겨찾기 변경 중 선택 유지가 필요하면 SDK 0.61.0 이상을 요구한다. 선택한 경로가 열린 폴더 밖일 때 openDocument와 saveDocument의 folder는 SDK 0.61.0 이상, `setCurrentFile`·`openScreen`의 `file`·DocumentView는 SDK 0.62.0 이상에서 받는다. 필요한 최소 버전을 신분증 description과 배포 안내에 명시하고 게시할 때 `--min-sdk`로 지정한다.
- openDocument는 .md 문서만 같은 Host의 기존 탭 열기 경로로 연다. 열린 폴더와 무관하게 Host 절대 경로를 받는다. 기존 탭이 없으면 고정 client로 읽고 응답의 대상 경로와 client·화면 수명을 확인한 뒤 탭을 연다. `{status:"opened",path}` 또는 `{status:"refused",path,message}`로 응답한다. reload/unmount의 취소는 AbortError다. 기존 미저장 탭은 그대로 활성화하고 저장본으로 교체하지 않는다. 대상 위치 이동은 제공하지 않는다.
- saveDocument의 open:true도 이 경로를 쓴다. 생성 성공 뒤에는 항상 생성 receipt를 유지하며 `opening:{status:"opened"|"refused",path,message?}`를 추가한다. 열기 거부·오류·화면 취소가 생성 실패로 바뀌지 않는다. opening이 refused여도 생성은 완료됐으므로 재시도하지 말고 receipt.path를 표시한다. open이 없거나 false면 opening도 없다. 생성 자체의 오류·통신 중단은 기존대로 reject하며 자동 재시도하지 않는다.

UI 갤러리 Screen parts의 Screen path selection은 합성 Host에서 선택 도중 즐겨찾기를 바꿔 보는 예제다. 기존 FolderDialog·Dialog·Button·경로 필드·스크롤을 재사용하며 새 공통 표면이나 토큰은 추가하지 않는다.

선택 창의 배치·선택·탐색·정렬·키보드는 [공통 선택 창 계약](folder-picker-v1.md#behavior)을 따른다. 합성 예제의 [파일 선택 1440px](assets/screen-picker-2662/after-picker-1440light.png)과 [갤러리 1440px 밝음](assets/screen-picker-2662/after-gallery-1440light.png)·[어두움](assets/screen-picker-2662/after-gallery-1440dark.png)·[640px](assets/screen-picker-2662/after-gallery-640dark.png)·[1920px](assets/screen-picker-2662/after-gallery-1920light.png)에서 확인할 수 있다.

열린 폴더를 조건으로 쓰는 작업에서 경로 문자열만으로는 폴더 안의 링크가 가리키는 실제 위치를 보장하지 않는다. 예를 들어 Host가 A·B를 허용하고 A 안의 junction이 B를 가리키면 A 안의 주소로 B에 도달할 수 있다. Host가 A만 허용하면 실제 경로 검사에서 거부한다.

### 새 파일 위치와 이름 (#2098)

`pickPath({kind:"newFile", scope?:"opened"|"host", extension:string, defaultName?:string, initialPath?:string, title?:string}): Promise<{path:string, kind:"newFile"} | null>`의 기본 호출은 SDK 0.30.0 이상에서 쓴다. 플러그인 신분증의 `description`과 배포 안내에 필요한 버전을 표기한다.

- 위치와 이름은 새 문서와 같은 [저장 창](folder-picker-v1.md#save-window-2728)에서 고른다. `initialPath`는 Host 폴더의 절대 경로이며 두 scope에서 모두 우선한다. 빈 문자열, 상대 경로, `.`·`..` 경로 조각은 거부한다. 기본값인 `opened`는 보이는 문서가 즐겨찾기 안에 있으면 그 문서의 폴더를, 아니면 첫 즐겨찾기를 제안한다.
- 명시한 경로나 제안이 없거나 `scope:"host"`이면 Host 시작 위치에서 시작한다. 어느 경우든 Host 허용 범위를 탐색할 수 있으며, 고른 폴더를 즐겨찾기나 최근 폴더에 추가하지 않는다. 같은 확장자의 파일을 누르면 이름 칸에 그 이름이 들어가고, 다른 파일은 이름을 바꾸지 않는다. 창을 취소하면 `null`을 반환한다.
- `scope:"host"`, 즐겨찾기 밖의 위치 지정, 즐겨찾기 변경 중 선택 유지에 의존하면 신분증과 배포 안내에 SDK 0.62.0 이상을 명시하고 `--min-sdk 0.62.0` 이상으로 게시한다.
- `title`은 플러그인이 현지화한 한 줄 제목이다. 생략하면 ‘새 파일’을 쓴다. `defaultName`은 처음 표시할 이름이다. `extension`은 점 하나로 시작하고 영문자·숫자·밑줄·하이픈으로 이루어진 접미사다. 이름에 같은 접미사가 있으면 대소문자와 관계없이 한 번만 붙인다. 새 문서 양식과 같은 이름 규칙을 적용한다. `.md`는 `saveDocument`로 만든다.
- 확인할 때 고정 client로 Host에 경로를 조회한다. 새 문서와 같은 Host 이름 검사로 최종 파일명과 게시용 임시 형제 이름을 확인한다. 이름 오류가 있거나, 이미 파일이나 폴더가 있거나, 위치를 확인할 수 없으면 입력을 유지하고 이름 아래에 오류를 표시한다. 즐겨찾기가 바뀌어도 입력과 선택은 유지한다. 화면을 다시 읽거나 닫거나 client를 교체하면 대기 요청은 `AbortError`로 거부한다.
- 양식은 경로만 반환하며 파일을 만들거나 예약하지 않는다. 플러그인은 그 경로를 Node 처리 코드에 넘겨 배타적으로 파일을 생성한다. 생성 순간에 이름이 이미 점유됐으면 오류를 알리고 `initialPath`와 `defaultName`을 넣어 다시 호출할 수 있다.

| 저장 창 | 1440 밝음 | 1440 한국어 어두움 | 640 한국어 어두움 |
| --- | --- | --- | --- |
| 새 문서 | [밝음](assets/new-file-picker-2098/document-1440-light.png) | [어두움](assets/new-file-picker-2098/document-1440-dark.png) | [좁은 창](assets/new-file-picker-2098/document-640-dark.png) |
| 합성 회로 | [밝음](assets/new-file-picker-2098/plugin-1440-light.png) | [어두움](assets/new-file-picker-2098/plugin-1440-dark.png) | [좁은 창](assets/new-file-picker-2098/plugin-640-dark.png) |

## 새 문서 저장

`saveDocument({name,authoring,images?,folder?,open?})`는 [공식 문서 작성 입력](document-support-v1.md#공식-문서-작성-입력)의 Core DocumentAuthoringInput으로 새 `.md`를 만든다. images는 SDK AuthoredDocumentRequest의 기존 `{key,mime,base64}[]` 입력을 그대로 사용하고 figure의 imageAsset key에 연결한다. 누락하면 빈 배열이다. key 대응·base64·이미지 검증과 기존 제한(그림당 10 MiB, 최대 256개, 전체 작성 요청 32 MiB)은 공통 작성 경로가 적용한다. 문서 게시 실패 뒤 완성된 공유 가능 asset은 남을 수 있다. folder를 지정하면 열린 폴더와 무관하게 화면 Host에서 해당 절대 경로를 검사한다. 생략했을 때만 첫 열린 폴더를 사용한다. 두 위치가 모두 없으면 폴더를 선택하라는 오류를 반환한다. 허용 범위를 확인한 뒤 없는 하위 폴더를 만든다. 실패하면 이번 요청이 만든 빈 폴더만 지우고 다른 내용이나 완성된 공유 asset이 있으면 보존한다. 그림 이름은 아래 공식 문서 작성 입력의 key 규칙을 따른다. 경로는 대상 Host에서 해석한다. 다른 Host나 클라이언트 PC로 fallback하지 않는다.

공용 `PUT /api/document`와 CLI `create <path.md> --input <json-file> --format json`은 같은 createAuthoredDocumentFile을 사용한다. Core authorDocument의 의미·canonical round-trip과 file-commit의 임시 형제 파일 쓰기·fsync·배타적 hard-link 게시를 유지한다. 부분 쓰기/flush 실패는 최종 파일을 게시하지 않으며 기존 이름은 덮어쓰지 않는다. hard link 미지원 파일시스템은 우회하지 않고 실패한다. Core 작성 계산은 [Host 작업 스레드](http-host-v1.md#shared-local-daemon)에서 실행하고 주 스레드는 순서·커밋·health를 맡는다. 기존 파일 수정·overwrite·별도 문서 형식·생성 문서 연결은 추가하지 않는다.

정상 의미 색 확인(#1678, 1440px):

| 화면 | 밝음 | 어두움 |
| --- | --- | --- |
| 다섯 상태 · Plum | [보기](assets/status-success-1678/status-gallery-plum-light.png) | [보기](assets/status-success-1678/status-gallery-plum-dark.png) |
| Green의 ok 점·progress 고리 비교 | [보기](assets/status-success-1678/status-gallery-green-light.png) | [보기](assets/status-success-1678/status-gallery-green-dark.png) |
| 플러그인 화면 머리 | [보기](assets/status-success-1678/plugin-header-light.png) | [보기](assets/status-success-1678/plugin-header-dark.png) |
| Host 연결됨 · Plum | [보기](assets/status-success-1678/status-host-light.png) | [보기](assets/status-success-1678/status-host-dark.png) |

Green에서는 ok와 progress의 색조 차이가 작아 색만으로 구별하기 어렵다. label도 함께 읽어야 하며 이 비교를 소유자가 확인해야 한다. 캡처는 합성 화면의 비교 근거이고 소유자 시각 승인을 뜻하지 않는다.

## 공용 정보 부품

상태색 배지(`ui.Status`의 `variant="tinted"`), `ui.ItemList`의 `currentId`, `ui.Checkbox`, `ui.Textarea`를 쓰려면 SDK 0.58.0 이상을 포함한 Litzio가 필요하다. 신분증 description과 배포 안내에 명시하고 `--min-sdk 0.58.0` 이상으로 게시한다.

- `ui.Checkbox({label,checked,onCheckedChange,disabled?,hideLabel?,id?})`는 독립적인 포함 여부를 표시한다. 라벨 클릭이나 Space로 바꾸면 다음 boolean 값을 전달한다. 밀집 행에서 hideLabel로 글자를 숨겨도 접근성 이름은 유지된다. id와 aria-invalid·aria-describedby로 오류를 연결한다.
- `ui.Textarea`는 rows·value·onChange·disabled 등 표준 textarea 속성을 전달하며 세로 크기를 조절할 수 있다. 보이는 label로 감싸거나 htmlFor와 id를 맞춘다. `onChange`에서 `event.currentTarget.value`를 읽는다. 오류는 Input과 같이 `aria-invalid`와 `aria-describedby`로 FieldError에 연결한다.

`ui.Row({label,description?,children,kind?})`는 본체 SettingsRow와 동일한 Row 구현이다. 기본 item과 읽기 전용 fact의 이름은 모두 type-body(14px·400·기본색)다. 줄의 종류와 관계없이 읽기 전용 값은 type-value-name(14px·400·보조색)으로 표시한다. fact의 값에는 Row가 이 역할을 적용한다. item에서는 플러그인이 값 자리를 구성하며 Row는 자식의 글자색을 지정하지 않는다. Status·오류·버튼·링크는 각자의 색을 유지한다. 이름은 왼쪽, 값·컨트롤은 오른쪽 끝에 놓이고 여러 컨트롤은 가로로 놓인다. 값 자리는 내용 폭이며 행 폭의 60% 안에서 줄바꿈한다. 이름은 나머지 폭을 사용한다. select와 텍스트 입력칸만 기존 `--layout-settings-control-width` 토큰을 자신의 폭으로 사용한다. 부모 폭이 좁으면 아래 왼쪽으로 내려가므로 narrow 열에서도 동작한다. fact는 각 줄마다 dl/dt/dd 한 쌍으로 만든다. 혼합 Section과 단독 줄에도 유효한 정의 목록 의미를 보존하기 위해서다. 숫자·날짜·버전은 tabular-nums, 경로·식별자는 code로 감싸 mono 보조 크기를 쓴다. Row가 code 안의 문자열을 `/`, `\`, `.`, `-`, `_` 뒤의 wbr 요소로 나눠 먼저 그 위치에서 줄바꿈하고, 구분자 없는 긴 조각만 글자 단위로 접는다. 보이지 않는 문자를 넣지 않아 복사한 원문은 그대로다. 행 자체를 focus 대상으로 만들지 않으며 내부 컨트롤의 label·Tab 순서를 보존한다.

`ui.Section({title,description?,children})`은 여러 줄의 묶음이다. 이름은 밑줄 없는 type-section-title(16px·600·기본색)이며 묶음 간 간격은 space-6이다. 이름과 카드 사이에 description을 두고, 줄은 카드 하나에 담아 줄 사이에만 구분선을 둔다. 항목 하나에는 묶음을 만들지 않고 항목 이름을 제목으로 반복하지 않는다. description은 결과를 바꾸는 설명만 준다.

`ui.ItemList({items,groups?,onOpen,currentId?,hideStatusLabel?})`는 문서·작업처럼 사람이 열어 보는 항목의 줄 목록이다. 값을 비교하는 데이터는 DataTable을 쓴다. 항목은 `{id,label,status?:{tone,label},details?,group?}`이며 tone은 ui.Status와 같은 다섯 가지다. 줄은 앞의 고정 칸에 Status와 같은 상태 표시, 이름(type-body), 오른쪽의 세부 정보(type-helper) 순이다. details의 같은 위치는 모든 줄에서 같은 열에 맞고 null은 그 칸을 비운다. 목록 전체가 한 grid이고 묶음·목록·줄이 subgrid라 빈 칸이 다음 열을 당기지 않는다. 상태 글자는 세부 정보 앞의 열에 ui.Status plain(점 없음)으로 보이며, 묶음 제목이 상태를 말할 때 `hideStatusLabel`로 숨겨도 줄의 접근성 이름에는 남는다. 접근성 이름은 이름·상태·세부 정보 순이다. 열 머리글·필터·건수 표시는 없다.

화면이 보고 있는 항목의 고유 id를 `currentId`로 넘기면 일치하는 줄에만 `aria-current="true"`를 붙이고 선택 배경과 앞쪽 막대를 표시하며 이름을 굵게 쓴다. hover에서도 선택 배경의 hover 색과 막대가 남고 방향키는 초점만 옮긴다. 생략하거나 일치하는 항목이 없으면 표시하지 않는다.

줄 전체가 공용 Button(ghost) 하나이며 줄 안에 다른 조작은 없다. 클릭·Enter·Space가 `onOpen(item)`을 부른다. 일반 줄 hover는 surface-hover, 키보드 초점이 있는 줄에는 다른 목록과 같은 안쪽 고리(focus-ring-inset)를 그린다. 각 줄과 묶음 제목은 Tab 정지점이며 위·아래·Home·End는 보이는 줄과 묶음 제목 사이를 옮긴다(문서 개요 목록과 같은 관례). groups는 배열 순서로 보이고 항목이 없는 묶음은 그리지 않는다. 알려진 묶음이 없는 항목은 제목 없이 맨 앞에 둔다. 묶음 제목은 알림 묶음·문서 설정과 같은 ghost sm Button·Lucide chevron·aria-expanded/aria-controls이며 type-item-name과 아래 구분선을 쓴다. 클릭·Enter·Space로 접고 펴며 접힌 묶음은 제목 옆에 항목 수를 보인다. `collapsed`는 처음 상태만 정하고 이후 접힘은 그 부품 인스턴스가 기억한다. 탭을 닫으면 사라지며 Host·저장소에 남기지 않는다. 접히는 묶음 안의 줄에 focus가 있으면 묶음 제목으로 옮긴다. 항목이 없으면 아무것도 그리지 않으므로 빈 안내는 호출자가 ui.EmptyState로 한다. 폭은 놓인 자리를 채우며 ScreenLayout width로 정한다. 부품 폭이 40rem 미만이면 세부 정보가 이름 아래 같은 시작선으로 내려가 줄바꿈한다. 가상 스크롤 없이 모든 항목을 그린다.

[현재 항목과 묶음 이름](assets/list-hierarchy-3005/after-items-light.png)은 [어두운 테마](assets/list-hierarchy-3005/after-items-dark.png)에서도 선택 배경과 앞쪽 막대로 구별한다.

| UI gallery 합성 목록 | 1440 밝음 | 1440 어두움 | 640 밝음 |
| --- | --- | --- | --- |
| 묶음 5개 항목 | [보기](assets/item-list-1894/grouped-5-1440-light.png) | [보기](assets/item-list-1894/grouped-5-1440-dark.png) | [보기](assets/item-list-1894/grouped-5-640-light.png) |
| 묶음 30개 항목 | [보기](assets/item-list-1894/grouped-30-1440-light.png) | | |
| 묶음 하나 접음 | [보기](assets/item-list-1894/collapsed-1440-light.png) | | |
| 묶음 없음(상태 글자 표시) | [보기](assets/item-list-1894/ungrouped-5-1440-light.png) | | |
| 마우스를 올린 줄 · 키보드 focus | [hover](assets/item-list-1894/hover-1440-light.png) · [focus](assets/item-list-1894/focus-1440-light.png) | | |

캡처는 합성 자료의 비교 근거이며 소유자 시각 승인을 뜻하지 않는다.

플러그인 h2는 type-section-title, h3·h4는 type-item-name의 역할 정의를 공유한다. 문서 보기 안 제목과 ui.Row의 이름은 제외한다. SummaryCard의 이름·설명은 item-name·helper이며 값은 범주 제목과 같은 글씨(type-category-title)를 쓴다.

PanelHeader는 본체 패널의 구역 제목·아이콘·오른쪽 동작과 heading level을 제공한다. PanelHeader의 높이는 문서 탭 줄의 기존 토큰을 쓰며 제목·동작은 세로 가운데다. 작업 탭 제목은 TaskHeader가 계속 소유한다. 좌우 여백·구분선은 shared-parts.css에서 공유하되 TaskHeader의 높이·세로 여백은 별도이며 패널 머리에 적용하지 않는다. 본체의 패널별 좌우 여백은 내용의 시작선에 맞춘다. 문서 패널의 탐색 탭은 구조를 유지하고 PanelHeader와 높이·구분선을 맞춘다.

### 공용 부품 비교 캡처 (#1690)

한국어 합성 화면을 persistent Chrome으로 확인했다. 실제 AI 호출·실제 변환 업무·packaged Desktop·소유자 시각 승인은 포함하지 않는다. 설정의 작업 폴더는 로컬 식별자 노출을 피하려고 가렸다. Before는 변경 전 소스, After는 같은 시나리오의 공용 부품 적용 결과다.

| 대상 | 1440 밝음 | 1440 어두움 | 640 밝음 |
| --- | --- | --- | --- |
| 갤러리 | [전](assets/settings-parts-1685/before-gallery-1440-light.png) / [후](assets/settings-parts-1685/gallery-1440-light.png) | [전](assets/settings-parts-1685/before-gallery-1440-dark.png) / [후](assets/settings-parts-1685/gallery-1440-dark.png) | [전](assets/settings-parts-1685/before-gallery-640-light.png) / [후](assets/settings-parts-1685/gallery-640-light.png) |
| 플러그인 full | [전](assets/settings-parts-1685/before-plugin-full-1440-light.png) / [후](assets/settings-parts-1685/plugin-full-1440-light.png) | [전](assets/settings-parts-1685/before-plugin-full-1440-dark.png) / [후](assets/settings-parts-1685/plugin-full-1440-dark.png) | [전](assets/settings-parts-1685/before-plugin-full-640-light.png) / [후](assets/settings-parts-1685/plugin-full-640-light.png) |
| 플러그인 narrow | [전](assets/settings-parts-1685/before-plugin-narrow-1440-light.png) / [후](assets/settings-parts-1685/plugin-narrow-1440-light.png) | [전](assets/settings-parts-1685/before-plugin-narrow-1440-dark.png) / [후](assets/settings-parts-1685/plugin-narrow-1440-dark.png) | [전](assets/settings-parts-1685/before-plugin-narrow-640-light.png) / [후](assets/settings-parts-1685/plugin-narrow-640-light.png) |

갤러리의 좁은 열은 창 폭과 무관한 부모 폭 검증이다. 이름 시작선·값 끝선·select 폭·버튼 두 개·긴 경로 줄바꿈은 자동 geometry 비교와 캡처를 함께 확인한다. 각 줄은 focus를 가로채지 않고 내부 컨트롤만 Tab으로 방문한다. Status 진행 고리는 공통 motion-safe 전환 규칙과 reduced motion을 따른다.

설정과 플러그인 상세의 입력은 [설정 패턴](ui-patterns-v1.md#설정의-묶음과-줄)을 따른다.

## 화면 글씨 역할 검토

Windows persistent Chrome에서 한국어 앱으로 공용 부품·합성 플러그인 예제와 앱 화면을 비교했다. 실제 AI 호출·설치형 Desktop·소유자 시각 승인은 포함하지 않는다. 갤러리 자체의 예제 문구는 영어를 유지한다. 캡처에서 로컬 계정·경로 영역은 가렸다.

| 화면 | 1440 밝음 전 / 후 | 1440 어두움 전 / 후 | 640 밝음 전 / 후 |
| --- | --- | --- | --- |
| 화면 흐름 | [전](assets/empty-state-1898/before-gallery-1440-light.png) / [후](assets/empty-state-1898/after-gallery-1440-light.png) | [전](assets/empty-state-1898/before-gallery-1440-dark.png) / [후](assets/empty-state-1898/after-gallery-1440-dark.png) | [전](assets/plugin-parts-rest-1687/before-Screen-parts-640-light.png) / [후](assets/empty-state-1898/after-gallery-640-light.png) |
| 그래프 | [전](assets/plugin-parts-rest-1687/before-chart-1440-light.png) / [후](assets/plugin-parts-rest-1687/after-chart-1440-light.png) | [전](assets/plugin-parts-rest-1687/before-chart-1440-dark.png) / [후](assets/plugin-parts-rest-1687/after-chart-1440-dark.png) | [전](assets/plugin-parts-rest-1687/before-chart-640-light.png) / [후](assets/plugin-parts-rest-1687/after-chart-640-light.png) |
| 표 | [전](assets/plugin-parts-rest-1687/before-table-1440-light.png) / [후](assets/plugin-parts-rest-1687/after-table-1440-light.png) | [전](assets/plugin-parts-rest-1687/before-table-1440-dark.png) / [후](assets/plugin-parts-rest-1687/after-table-1440-dark.png) | [전](assets/plugin-parts-rest-1687/before-table-640-light.png) / [후](assets/plugin-parts-rest-1687/after-table-640-light.png) |
| 파일 선택 | [전](assets/plugin-parts-rest-1687/before-picker-1440-light.png) / [후](assets/plugin-parts-rest-1687/after-picker-1440-light.png) | [전](assets/plugin-parts-rest-1687/before-picker-1440-dark.png) / [후](assets/plugin-parts-rest-1687/after-picker-1440-dark.png) | [전](assets/plugin-parts-rest-1687/before-picker-640-light.png) / [후](assets/plugin-parts-rest-1687/after-picker-640-light.png) |
| 대화상자 | [전](assets/plugin-parts-rest-1687/before-dialog-1440-light.png) / [후](assets/plugin-parts-rest-1687/after-dialog-1440-light.png) | [전](assets/plugin-parts-rest-1687/before-dialog-1440-dark.png) / [후](assets/plugin-parts-rest-1687/after-dialog-1440-dark.png) | [전](assets/plugin-parts-rest-1687/before-dialog-640-light.png) / [후](assets/plugin-parts-rest-1687/after-dialog-640-light.png) |
| 위험 확인 | [전](assets/plugin-parts-rest-1687/before-danger-1440-light.png) / [후](assets/plugin-parts-rest-1687/after-danger-1440-light.png) | [전](assets/plugin-parts-rest-1687/before-danger-1440-dark.png) / [후](assets/plugin-parts-rest-1687/after-danger-1440-dark.png) | [전](assets/plugin-parts-rest-1687/before-danger-640-light.png) / [후](assets/plugin-parts-rest-1687/after-danger-640-light.png) |
| 메뉴 | [전](assets/plugin-parts-rest-1687/before-menu-1440-light.png) / [후](assets/plugin-parts-rest-1687/after-menu-1440-light.png) | [전](assets/plugin-parts-rest-1687/before-menu-1440-dark.png) / [후](assets/plugin-parts-rest-1687/after-menu-1440-dark.png) | [전](assets/plugin-parts-rest-1687/before-menu-640-light.png) / [후](assets/plugin-parts-rest-1687/after-menu-640-light.png) |
| 오류 알림 | [전](assets/plugin-parts-rest-1687/before-notifications-1440-light.png) / [후](assets/plugin-parts-rest-1687/after-notifications-1440-light.png) | [전](assets/plugin-parts-rest-1687/before-notifications-1440-dark.png) / [후](assets/plugin-parts-rest-1687/after-notifications-1440-dark.png) | [전](assets/plugin-parts-rest-1687/before-notifications-640-light.png) / [후](assets/plugin-parts-rest-1687/after-notifications-640-light.png) |
| 시작 | [전](assets/plugin-parts-rest-1687/before-start-1440-light.png) / [후](assets/plugin-parts-rest-1687/after-start-1440-light.png) | [전](assets/plugin-parts-rest-1687/before-start-1440-dark.png) / [후](assets/plugin-parts-rest-1687/after-start-1440-dark.png) | [전](assets/plugin-parts-rest-1687/before-start-640-light.png) / [후](assets/plugin-parts-rest-1687/after-start-640-light.png) |
| 새 문서 | [전](assets/plugin-parts-rest-1687/before-new-1440-light.png) / [후](assets/plugin-parts-rest-1687/after-new-1440-light.png) | [전](assets/plugin-parts-rest-1687/before-new-1440-dark.png) / [후](assets/plugin-parts-rest-1687/after-new-1440-dark.png) | [전](assets/plugin-parts-rest-1687/before-new-640-light.png) / [후](assets/plugin-parts-rest-1687/after-new-640-light.png) |
| 명령 센터 | [전](assets/plugin-parts-rest-1687/before-commands-1440-light.png) / [후](assets/plugin-parts-rest-1687/after-commands-1440-light.png) | [전](assets/plugin-parts-rest-1687/before-commands-1440-dark.png) / [후](assets/plugin-parts-rest-1687/after-commands-1440-dark.png) | [전](assets/plugin-parts-rest-1687/before-commands-640-light.png) / [후](assets/plugin-parts-rest-1687/after-commands-640-light.png) |
| 단축키 | [전](assets/plugin-parts-rest-1687/before-shortcuts-1440-light.png) / [후](assets/plugin-parts-rest-1687/after-shortcuts-1440-light.png) | [전](assets/plugin-parts-rest-1687/before-shortcuts-1440-dark.png) / [후](assets/plugin-parts-rest-1687/after-shortcuts-1440-dark.png) | [전](assets/plugin-parts-rest-1687/before-shortcuts-640-light.png) / [후](assets/plugin-parts-rest-1687/after-shortcuts-640-light.png) |
| 문서 주변 도구 | [전](assets/plugin-parts-rest-1687/before-editor-tools-1440-light.png) / [후](assets/plugin-parts-rest-1687/after-editor-tools-1440-light.png) | [전](assets/plugin-parts-rest-1687/before-editor-tools-1440-dark.png) / [후](assets/plugin-parts-rest-1687/after-editor-tools-1440-dark.png) | [전](assets/plugin-parts-rest-1687/before-editor-tools-640-light.png) / [후](assets/plugin-parts-rest-1687/after-editor-tools-640-light.png) |

종이 안 글씨는 역할 계측에서 제외한다.

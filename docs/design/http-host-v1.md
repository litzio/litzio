# HTTP Host v1

#1285: [앱 초기화](app-reset-v1.md)의 local apply는 실행 중인 Host를 강제 종료하거나 원격 삭제 API로 노출하지 않는다. HTTP/Vite Host와 CLI가 계정 공용 process gate에 참여해 데이터 삭제와 새 writer 시작을 배타 제어한다. `GET /api/app-reset/paths`는 runtime이 고정한 절대 plugins·assistant cwd·설정 파일 경로만 반환하며 Desktop은 자신의 해석과 대조한다. Host close는 listener/socket 종료뿐 아니라 이미 수락한 비동기 request handler의 완료도 기다린 뒤 writer lease를 해제하고, 반복 close는 같은 종료 promise를 반환한다. Vite는 문서·asset middleware의 SSR module loading부터 promise를 추적하며 종료 중 새 Host 서비스 생성을 거부한다. `server.close()`는 그 정리도 기다리고 내부 restart의 listener 종료 이벤트 역시 같은 drain 후에만 lease를 해제한다. 파일 커밋이 시작된 뒤에는 socket 종료와 별개로 커밋이 처리된다. 종료 실패는 marker로 남아 확인 없이 초기화하지 못하게 한다. 일반 클라이언트 단절이 Host/AI 수명을 끝내는 것으로 취급하지 않는다.

AI는 daemon 공식 기능이며 현재 계약은 [비서 계약](main-agent-v1.md)을 따른다.

- Status: Implemented
- Last verified: 2026-12-29 — Windows에서 가상 시계로 Desktop의 느린 시작과 준비 중 종료를 확인했다. 실제 CLI 자식이 준비 신호를 보낼 때 IPC를 끊어 정상 종료와 두 파일 정리를 확인했다.
- Daemon verification: 2026-11-04 (#1142 PR2: Windows CLI concurrent start/stop, Host/Origin boundaries and production browser Save/Reload/conflict; Linux remains required CI).
- CI artifact policy verification: 2026-10-30 (#808; tarball upload removed, screen evidence retained on failure; workflow policy regressions and docs check, no local HTTP/browser execution).
- Documentation verification: 2026-10-26 (pathless Host response versus Editor startup/restoration compared with document-api.ts, App.tsx and the session contract; no new HTTP/browser execution).
- Authority: [ADR-0005](../adr/0005-http-host.md), [Filesystem Host boundary](filesystem-host-boundary-v1.md), [Editing session and Save](editing-session-save-v1.md).
- Scope: local daemon and manual remote single-operator HTTP Editor with optional Root limits ([#186](https://github.com/litzio/litzio/issues/186)).

## Assistant conversation list (#2336)

`GET /api/assistant/conversations` returns a JSON array of conversation history entries, including archived entries, in descending `updatedAt` order (last admitted user message). The existing `provider` query filter is available on HTTP. `assistant conversations --host <origin>` prints the same unfiltered array as JSON and exits nonzero on request failure.

For the optional list entry field `activity`, including when it carries `userInput` or `requestId`, see [Conversation display](main-agent-v1.md#대화와-표시).

## Assistant provider CLI runs (#1904, #2415, #2714)

`/api/assistant/provider-update`, `/api/assistant/provider-install` and `/api/assistant/provider-login` share one daemon-memory run per executable (`codex` or `copilot`); `GET ?provider=` on any of them returns it with its `action` (`update`, `install` or `login`). `POST` starts the route's action (`{ provider }`) and is refused while any run of that executable is in progress. Installation runs winget on a Windows Host (`OpenAI.Codex` or `GitHub.Copilot`, from the `winget` source only) and is refused elsewhere or when the CLI is already installed. `DELETE /api/assistant/provider-login` (`{ provider }`) ends a running sign-in. Managed Copilot sign-in runs `copilot login --device-code`. Managed Codex sign-in sends `account/login/start` over the Codex app-server connection: the ChatGPT browser sign-in, or its device code with `{ provider: "codex", deviceCode: true }` (CLI `--device-code`). On Windows, POST with `{ provider, terminal: true }` instead opens an independent console running the CLI's own `login` and returns `{ provider, terminalOpened: true }` immediately (CLI `--terminal`). This does not replace the last run or report authentication success. A sign-in keeps no output, and its one-time `deviceCode` and Codex's browser `loginUrl` are returned only by `GET /api/assistant/provider-login` while that sign-in runs; the other routes, the cancel receipt and a finished run omit them. A failed run carries `firstRunTimedOut: true` when the Copilot CLI's first run used up its limit; the Host then reads no diagnostics after it. A refused `resume` on `/api/assistant/conversations` carries the same field beside `error` in its 400 body. The matching CLI commands are `assistant provider-update|provider-install|provider-login <cli> … --host <origin>`. Behavior and screens follow the [Assistant contract](main-agent-v1.md#cli-설치와-로그인).

## Assistant provider approvals (#1536)

`assistant compact <id> --host <origin>` posts `{ action: "compact", id }` to `/api/assistant/conversations`. The returned conversation snapshot acknowledges the request. Follow the compaction item on that conversation for the outcome. Codex and Copilot SDK connections support this action after a response. A running turn or pending send prevents admission. No message is sent.

The existing assistant conversations answer operation (HTTP and CLI) also responds
to blocking Codex command/file approvals, MCP elicitation and Copilot permission
requests. It returns the provider decision/option ID once, using the existing
conversation question records. Permission records expose approval:true for direct
allow/session-allow/reject buttons; the answer operation and duplicate prevention
are unchanged. General question forms keep their existing submit flow. Restricted Codex modes use on-request; Full access
uses never. Copilot restricted out-of-scope and shell requests wait for the same
cards instead of automatic rejection. The inbound RPC owns the wait; turn end,
request resolution, interruption and disconnect expire it without a new timeout.
The shared Host question tool also supports Copilot over its HTTP MCP connection;
The conversation reports `supportsSteering` for the composer and asynchronous answers. Codex and Copilot SDK accept both while the turn is running. ACP waits for turn end.
For SDK connections the conversation's Copilot options advertise `accountUsage` and the diagnostics connection reports `copilotAccountUsage`. While visible, the usage line and diagnostics read `summary=account-usage` with the provider (`copilot` or `codex`) independently. The usage line repeats the read with `cache=current`, which the Host answers from the value it remembers until [an event ends it](main-agent-v1.md#질문과-사용량). The Host returns the check time and `copilotLimits` (kind, remaining percentage or `unlimited`, optional future reset in epoch seconds) or a generic `rateLimitsError`. No provider account identifier or raw quota data is returned.

Copilot SDK input requests use blocking question cards. ACP has no native interactive-question extension.

Full access document Host tools can address paths outside opened folders
but still obey this Host's fixed --root policy. Restricted Host tools retain their
folder boundary and explain how the user can open the folder or select Full access.
File revision checks, plugin secret/private-write restrictions and explicit
Host selection are unchanged. See [Main agent](main-agent-v1.md#권한-모드).

## Copilot MCP transport (#1500)

The existing HTTP listener routes `/api/assistant/mcp/<random-session-token>` to the
official assistant's SDK Streamable HTTP transport (JSON responses, no persistent
MCP session store or second listener). The Copilot CLI receives the Host socket's local address,
not a client-supplied origin. The Copilot CLI receives an explicit Origin header for that endpoint; MCP POSTs pass the existing Host/Origin gate with no policy exception. A regression uses real startHttpHost, an active fake-ACP turn and the official SDK client with those supplied headers to discover tools and read a document; missing/foreign Origins remain refused. Each token selects only one Host-owned conversation and its current turn
state; tool inputs cannot grant folders or permissions. Tool discovery is available
during session setup, while execution requires the matching active turn. Completion, failure and cancellation clear turn authority; the endpoint remains idle until another admitted turn supplies its own scope. Tokens are revoked on session creation/load failure, deletion, disconnect and shutdown. A session loads once per CLI process and gets a new endpoint after restart (#1521). Existing HTTP Host/Origin checks remain;
this capability is not daemon authentication. See [Main agent](main-agent-v1.md#문서-도구와-이미지)
for tool transport; shared question cards are supported, native ACP question extensions are not.

## 연결에 고정된 클라이언트 경계

운영 연결은 로컬 하나다. per-ID registry·목록·라벨·추가/제거와 다중 monitor는 없다. `hostConnection`은 현재 연결의 capability·상태·실행 계정을 한 곳에서 관측하며 늦은 응답은 attempt token으로 거절한다. 저장·복구에 남은 알 수 없는 식별자를 로컬로 대체하지 않는다. 세션·receipt가 캡처한 client는 유지한다. origin이 바뀌면 기존 저장·rollback·비서 요청을 전송 전에 거부하며 새 작업만 새 client를 얻는다. 같은 origin 재연결은 기존 세션을 유지하고 이미 전송한 쓰기는 재전송하지 않는다. 늦은 capability 관측의 세대 보호와 취소도 유지한다.

## 단일 연결과 고정된 작업 대상

`host-transport.ts`는 불변 HTTP client를, `host-client.ts`는 단일 연결 관측과 Desktop 주소 gate를 소유한다. 화면 context는 ID를 선택하지 않고 mount 시 client를 캡처한다. 문서 탭·PDF·플러그인 화면·비서·파일 작업 확인창은 시작할 때의 client를 유지한다. 주소가 바뀌면 `HostConnectionChangedError`로 기존 작업의 후속 Save·rollback·요청을 전송 전에 거절하고 새 작업만 새 client를 얻는다. 같은 주소 재연결과 진행 중 쓰기의 원래 주소는 유지하며 쓰기를 자동 재전송하지 않는다.

탭 id/key를 바꾸지 않는다. 탭·기억·복구의 Host ID는 제거하고 새 namespace에서 path를 사용한다. 옛 복구 DB/키를 읽거나 지우지 않으며 기록을 로컬로 재해석하지 않는다. barrier·session nonce·clean acknowledgement와 트랜잭션 보호는 유지한다. 탐색기 폴더와 화면 목록은 한 연결만 사용하지만 요청 취소·최신 응답 확인과 파일 identity 검사는 유지한다.

## Editor Host client (#1150 ④)

Editor의 API 요청(문서·폴더·복구·공식 AI와 폴링)과 Figure·일반 Markdown 이미지·파일 미리보기의 Host URL은 `src/host-client.ts`를 거친다. 브라우저 대상은 `/`로 같은 serving origin이며 Desktop은 main이 확인한 로컬 daemon URL을 대상 주소로 설정한다. UI bundle의 `BASE_URL`을 Host 주소로 사용하지 않는다. `createHostClient(base)`가 요청과 렌더링 URL에 같은 Host 기준 주소를 적용한다. 문서 상대 URI는 렌더링 때만 해석하며 Core·디스크·직렬화에는 Host 절대 주소를 저장하지 않는다. 외부 HTTP(S) 이미지 URI는 그대로 유지한다.

Desktop bridge의 daemon 수명·연결 정보·OS shell 호출은 HTTP로 옮기지 않는다. Desktop 번들 UI와 daemon origin 전환은 아래 ⑤ 계약을 따른다.

## Desktop local daemon CSP

Desktop CSP의 connect/img는 확인된 로컬 daemon의 정확한 origin만 추가한다. 제품 앱 script는 앱 번들이며 신뢰·활성 플러그인 화면은 [화면 코드 계약](plugin-screens-v1.md)에 따른다. 로컬 번들 UI의 한정 health GET/protocol OPTIONS와 API/media의 Origin·JSON·sandbox 경계는 유지한다.

## Desktop bundled origin (#1150 ⑤)

Desktop은 `litzio://app/index.html`에서 앱에 들어 있는 정적 UI만 제공한다. custom
scheme은 Core/문서/API handler가 아니다. 최초 Host 요청은 main의 daemon identity·protocol
확인이 성공할 때까지 기다리며 화면·theme·연결 알림은 기다리지 않는다. 이 대기 자체는 종료를 막는 작업에 포함하지 않는다. 연결 실패 시
NotificationCenter에 원인과 CLI 안내, 수동 Reconnect가 남는다. 트레이·바로 가기로 창을 다시 열면 끊긴 경우 한 번 재연결한다(명시적 종료 제외). 재연결은 같은 편집
세션을 유지한다. CORS 미지원·구 비서 API daemon을 연결 완료로 오인하지 않도록 현재 프로토콜은 4다(#1168). 제품 버전 차이는 경고하며 호환 계층·capability 협상은 없다.

TCP Host authority 목록은 그대로다. UI Origin은 **정확히 `litzio://app` 하나**만 추가한다.
API/media의 cross-site 거부 예외와 `Access-Control-Allow-Origin`은 그 Origin에만 적용한다.
OPTIONS는 API/media의 GET/HEAD/POST/PUT/PATCH/DELETE와 Content-Type/X-Litzio-Protocol을
허용한다. daemon API의 Desktop 플러그인 화면 요청에는 `X-Litzio-Host-Instance`도 허용한다. daemon health의 `screenInstanceGuard: true`를 확인한 Desktop이 이 헤더를 보낸다. 값은 daemon의 인스턴스 ID와 같아야 하며, 다르면 작업을 실행하기 전에 409로 거절한다. daemon health의 한정 GET/protocol preflight는 위 Desktop local daemon CSP 절을 따른다. 허용한 OPTIONS 응답에만 `Access-Control-Max-Age: 7200`을 보내 브라우저가 7200초 동안 사전 확인 결과를 재사용할 수 있게 한다. credentials·wildcard·사용자 지정 Origin은 없다. 쓰기 Origin·JSON 검사는 유지한다.
Figure·일반 Markdown·파일/읽기 미리보기의 Host 이미지는 UI와 Host origin이 다른 경우에만 anonymous CORS를 사용한다. 같은-origin 브라우저 이미지는 기존 로딩 방식을 유지한다.
허용 Origin의 CORS 응답만 CORP cross-origin이며 나머지는 same-origin이다. Origin 없는
cross-site API/media, lookalike/foreign/null origin과 잘못된 TCP Host는 계속 거부한다.

제품 UI의 script/style/font는 앱 번들에서 제공하고 connect/img에 정확한 로컬 daemon origin을
추가 허용한다. CSP script-src의 blob 허용은 신뢰·활성 플러그인 화면 코드 실행에 사용한다.
이는 daemon의 JavaScript/HTML을 제품 앱 UI로 로드하는 것과 구별한다. 현재 실행 경계는
[화면 코드 계약](plugin-screens-v1.md)을 따른다. 문서
SVG/HTML과 파일 미리보기의 sandbox·script-src none, frame 금지는 그대로다. Vite 개발 서버의 API·문서 미디어도 같은 Origin·쓰기 메서드·본문 형식 검사를 사용한다. Vite는 로컬 UI Origin만 허용하며 Desktop CORS는 운영 HTTP Host에서만 제공한다. 로컬 HTML 미리 보기는 같은 listener의 별도 Host authority에서 정적 파일을 제공한다. 미리 보기 authority는 앱 라우터를 사용하지 않고, 앱 API·미디어의 Origin 허용 목록에도 포함하지 않는다. [HTML 공개 범위](filesystem-host-boundary-v1.md#active-html-preview-2115).
브라우저 UI·같은 origin 요청·기존 Core write path는 유지한다. 인증은 #1145에 보류한다.

검증은 HTTP 경계 단위 검사, production HTTP browser Save/Reload/충돌·재연결,
Desktop main-frame IPC 검사와 실제 dev Electron의 새 origin 복구를 구별한다.
패키지의 origin·복구·daemon 미가동 시작 검사는 기존 Desktop CI가 실행한다.

## Shared local daemon

[ADR-0016](../adr/0016-shared-local-daemon-host.md) governs the daemon; the owner-approved 2026-11-04 authentication decision below supersedes earlier token requirements.
`daemon start` starts a background local-mode daemon for this PC; Desktop discovers it.
`daemon run` runs in this terminal in the foreground. `--root`, `--host`, `--port` and
`--public-origin` allow server/deployment settings; without those options it is local mode. `daemon status` verifies its identity and prints a table; `--json` returns structured status including its URL.
`daemon stop --confirm` stops that exact instance; confirmation acknowledges that other
clients/jobs can be interrupted. Restart is explicit: stop, then start. Product changes never
replace a running daemon. Desktop uses this daemon through the connection/owner-pipe path;
plugin/AI lifetime follows [the plugin contract](plugin-stage1-v1.md) and [assistant contract](main-agent-v1.md).

공용 문서 작성 경로(`createAuthoredDocumentFile`, 재생성 포함)의 SDK 요청 검증·그림 디코딩과 Core 작성 계산은 Host 프로세스가 소유하는 Node `worker_threads` 작업 스레드 하나에서 실행한다. 주 스레드는 요청 받기·같은 실제 대상 경로에 대한 쓰기의 접수 순서·그림 경로 결정과 순차 게시(임시 파일 쓰기와 동기화는 비동기 I/O)·파일 커밋(배타 생성, revision 확인)·health를 맡아, 큰 문서를 저장하는 동안에도 다른 요청과 `/daemon/health`에 응답한다. 다른 프로세스와의 경쟁은 계속 파일 게시 경계에서 검사한다. 작업 스레드는 호출이 대기하는 동안만 프로세스를 붙잡고 Host 프로세스와 함께 끝난다. 스레드가 실패하거나 종료되면 대기 중 호출은 오류로 끝나 문서를 게시하지 않으며(이미 게시한 공유 그림은 남을 수 있다), 다음 호출이 새 스레드를 띄운다. 계산하는 동안 같은 Host의 다른 요청이 그림을 바꿀 수 있으므로, 문서를 게시하기 직전에 이 저장이 참조하는 그림이 모두 같은 자리에 같은 내용(크기·SHA-256)으로 있는지 다시 확인하고 아니면 충돌 오류로 끝낸다. 같은 대상의 순서는 실제 경로(없는 파일은 가장 가까운 기존 상위 폴더의 실제 경로와 나머지 이름)로 판단해 junction 등 별칭도 같은 대상으로 본다. 작성 접수 시 존재한 가장 가까운 부모 폴더의 실제 경로와 식별자를 검증 후 폴더 생성 전과 문서 게시 직전에 다시 확인한다. 그 폴더가 이동되거나 교체되면 저장을 거부한다. 입력·결과·receipt와 Core 문서 의미는 같다.

Editor의 Save와 Open(참고문헌 선언 읽기 포함)은 Host 서비스 인스턴스당 Node 작업 스레드 하나를 첫 계산에 시작해 재사용한다. 독립 HTTP Host, Desktop daemon, Vite가 이 서비스를 공유한다. 파일 접근·디스크 revision·파일 교체·승인은 주 스레드에 있다. 같은 실제 파일의 Save는 순서대로 읽고 교체한다. Open·참고문헌 선언·복구 미리보기의 파일 읽기는 비동기이며 같은 순서를 따른다. 파일 이름 바꾸기·이동과 다른 이름으로 저장도 원본 파일의 같은 순서를 따른다. Windows는 열려 있는 파일의 교체를 거부하므로, 읽기가 끝난 뒤에 Save가 교체한다. 계산은 한 번에 하나씩 보내며, 다음 계산을 고르는 대기는 Host에 둔다. 접근과 교체 및 [승인 기억](editing-session-save-v1.md)의 조건은 Save 계약을 따른다.

그림 이름을 바꿀 때는 그림과 [참조 검사](filesystem-host-boundary-v1.md#file-deletion-and-rename-505--504-pr-a)에서 수정 대상으로 찾은 문서의 실제 경로를 중복 없이 한꺼번에 예약해 Open·Save와 순서를 공유한다. 확인 목록이 없는 요청도 같은 순서를 따른다. 차례가 오면 참조 범위와 검사 완료 여부, 수정할 문서 목록과 각 revision을 다시 확인한다. 달라졌으면 새 그림 이름을 게시하기 전에 거절한다.

작업 스레드의 오류·종료 또는 계산 시작 후 60초 동안 무응답이면 현재 요청은 HTTP 503으로 끝나며 파일은 교체되지 않는다. 다음 요청은 새 스레드에서 계산한다. 커밋 전에 클라이언트 단절이 관찰되면 대기 중 계산을 취소하고, 실행 중이면 스레드를 종료한다. Host 종료는 대기·실행 중 계산을 거부하고 스레드 종료를 기다린 뒤 writer lease를 해제한다. daemon 로그는 `document worker started`, `document worker restarted`, `document worker failed`를 기록한다.

### Host and daemon terminology (#1139)

Host is the role providing document capabilities; HTTP Host provides that role over HTTP.
A daemon is the shared Host process running separately from UI. CLI `daemon` alone and help
exit without a listener; unknown subcommands fail. There is no `serve` alias.
No shared editing state or conversion of existing file CLI commands to live daemon RPC is implied.

### Discovery, identity and versions

Local mode has no `--host`, `--root`, `--port` or `--public-origin`. Only this loopback,
unrestricted instance is registered for Desktop discovery. Manual modes
are never published as Desktop candidates. `start/stop` manage only the local instance. `status` also inspects endpoint-specific manual locks and prints their verified URLs. JSON keeps the local status at the top level and includes `manualInstances` (each running or unreachable). Desktop discovery remains local-only.
`--channel stable|beta|development` selects the user/channel namespace: default is development
for source, beta for prerelease builds, otherwise stable. The fixed origin is derived from the OS
user identity (Windows SID via `%WINDIR%\System32\whoami.exe /user /fo csv /nh`, POSIX numeric UID) and channel:
SHA-256 of `brand.appId`, NUL and `sid:<SID>`/`uid:<UID>`, first unsigned big-endian 32 bits modulo
8192 gives a user slot; port is `20000 + slot * 3 + channelOffset` (stable 0, beta 1, development 2).
This stays in 20000–44575, below the dynamic-port range and away from usual development defaults.
The same OS identity/channel retains its origin across restarts and builds; different users are
no longer assigned the same three machine-wide ports. Finite hash slots can collide: a busy port
(including such a collision) fails explicitly, with no alternate port or automatic replacement.
`daemon status` reports the verified URL; do not assume one machine-wide port.

State is `<home>/<brand.folders.shared>/daemon/<channel>/` (official `.litzio`).
`LITZIO_DAEMON_DIR` overrides the parent directory; all automated tests use isolated temporary
state, except the NSIS update fixture: shell relaunch uses a clean disposable Windows account's
default shared directory, refusing existing data and cleaning only its own directory (see
[installation verification](desktop-distribution-v1.md#update-and-removal-daemon-gate-1164)). The directory is user-only (POSIX 0700, Windows inheritance removed and current user
full access). `daemon.lock` is published before startup by exclusively linking a fully written sibling and contains PID, start
time and instance UUID. Ready `instance.json` is published by sibling rename and contains those
identity fields plus the fixed URL and the diagnostic fields below. Shutdown removes only its matching record/lock.
Manual foreground listeners use an endpoint-specific lock in the same directory, containing the identity, URL and diagnostic fields for read-only status inspection. Status preserves unreachable manual records and distinguishes exited/reused owners from live unresponsive owners.

`GET /daemon/health` returns PID, start time, instance ID, **productVersion**
and **protocolVersion** separately. Clients must verify all identity fields against discovery.
Daemon health/stop requests require `X-Litzio-Protocol: 4`; mismatch returns 409 before operations. Other requests may omit this header, but an explicit mismatching value is refused. A product
version difference warns and retains the connection. On a protocol mismatch, use the CLI version
matching the running daemon to stop it (with that channel), or Ctrl+C in its foreground terminal,
then start the desired version. The incompatible CLI does not bypass protocol checks to stop it;
never kill a PID alone. `POST /daemon/stop` requires
allowed-origin JSON, all three identity fields and `confirm:true`. No OS kill based on a PID.

CLI/Desktop daemon control RPCs use a fresh connection per request, with a 10-second
deadline and no automatic retry. They do not reuse idle pooled connections, including
after synchronous installation checks delay socket-close processing. A lost stop response
remains a failure; the client never replays the stop request. Identity/version checks are unchanged.

On CLI `start` and Desktop startup or reconnect, matching lock and discovery identities for the compatible, unrestricted fixed local origin allow a health check first. A matching response (including OS creation identity) skips the OS lookup. On failure, normal ownership checks still apply. If the same generation remains, the first failure is reported without spending a second health deadline.

`start` and Desktop's explicit reconnect reclaim records/locks only after OS creation identity proves the owner exited or its PID was reused. A lone discovery record is eligible for cleanup. If the lock and discovery identify different owners, both must be confirmed gone. Startup rechecks both files after the process queries and preserves changed records, including a newly acquired lock. The [Windows installer gate](desktop-distribution-v1.md#update-and-removal-daemon-gate-1164) applies separate cleanup rules after confirming that the installed executable's processes have exited. At start/reconnect only, malformed local JSON or invalid record structure requires unchanged regular files (identity, modification time and content) across a one-second observation, no live owner in either readable record (a live PID blocks cleanup unless a complete identity shows a different OS creation time) and an exclusive bind of the fixed loopback port during cleanup. File access failures, a busy port and changed records block cleanup. The Desktop-only [confirmed recovery](desktop-distribution-v1.md#shared-daemon-desktop) rechecks live ownership before termination. A timeout alone never permits stale cleanup. `status` distinguishes running, not running and recorded-but-unreachable; it never deletes state. There is no periodic restart or termination by PID alone. Repeated `start` reports the existing PID, URL and launcher.

Discovery and health also carry launcher (`desktop`, `cli-start`, `cli-run`), OS creation identity, unrestricted/Root scope and non-loopback flag, daemon home, executable path and log path when present. Status offers a table and `--json`; Desktop shows the same information in its existing settings surface. `LITZIO_DATA_DIR` isolates the shared Host data base for tests; public `.litzio` is not used by these tests.

On Windows, the process creation identity uses UTC ticks truncated to microsecond precision so `Get-Process` and CIM yield the same identity for a live process. When `Get-Process` cannot read the creation time, the lookup uses CIM. For inspection, even after `EPERM`, a PID missing from both lookups counts as exited only when the CIM result includes the querying PowerShell process. A failed command, inconsistent result or unparseable output leaves ownership unconfirmed. An `EPERM` probe still blocks forced termination.

Desktop invokes the same local `run`/lock path with a private IPC pipe (`LITZIO_DESKTOP_DAEMON=1`, requiring an IPC parent). Connection requests share one pending launch. Desktop waits for the child's ready message, exit or error without a startup deadline. A child that fails while starting the HTTP Host reports the cause through the private pipe before cleanup. This diagnostic alone does not complete the handshake. Discovery reports record inspection and cleanup failures separately for [Desktop recovery](desktop-distribution-v1.md#connection-and-sample-messages-1156-1157). CLI `start` limits its wait for that signal to 15 seconds. A CLI daemon runs independently of its parent even if the parent stops waiting.

Desktop exit cancels the pending launch and disconnects its own pipe. Pipe loss, including a failed ready send or a parent crash, requests shutdown and cleanup of the child's matching discovery record and lock. A stalled event loop may prevent shutdown. Desktop waits up to 10 seconds for child exit and checks that its records are gone. Before ready, a record with the child's PID blocks shutdown confirmation, and Desktop cannot force termination without a verified identity. Update/removal gates and CLI-daemon refusal follow the [Desktop installation contract](desktop-distribution-v1.md#update-and-removal-daemon-gate-1164). Explicit Desktop Stop uses the existing confirmed identity-checked stop RPC regardless of launcher. See [Desktop contract](desktop-distribution-v1.md#shared-daemon-desktop).

### Daemon log (#1915)

The daemon writes `<UTC ISO time> <message>` lines to its own output through [`daemon-log.ts`](../../apps/editor/server/daemon-log.ts). Desktop and `daemon start` redirect that output to `daemon.log` in the daemon home (`daemon status` shows the path); a foreground `daemon run` prints the same lines, banner and non-loopback warning included, to its terminal. Node's own crash output keeps its format. The daemon records these events.

- For a background launch, the parent logs its PID and the candidate PID at spawn and when the startup handshake receives ready or exit. The candidate logs its PID at directory preparation, process creation time lookup (begin and result), lock attempt and result, and local discovery publication. These timestamped lines in `daemon.log` also appear in the lifecycle test's failure snapshot.
- Before directory preparation, a background candidate logs one best-effort `candidate pid=<pid> startup` line. Compare `timeOriginMs` (Node's time origin in Unix milliseconds) with the parent’s `spawned` timestamp. `bootstrapMs` covers Node initialization and `afterBootstrapMs` covers the interval from bootstrap completion to daemon entry, including module loading. `cpuMs` sums process user and system CPU time through entry. `uptimeSec` is system uptime in whole seconds.
- `daemon starting:` product version, build commit (as `--version`), PID, instance ID, launcher and protocol; the existing banner lines then mark readiness.
- `daemon stopping: reason=` `SIGINT`/`SIGTERM`, `HTTP stop request`, `Desktop disconnected` or `startup failed: <error>`, then `daemon stopped`. A forced kill leaves no stop line.
- `daemon uncaught exception:` / `daemon unhandled rejection:` through `uncaughtExceptionMonitor`; existing exit behavior is unchanged.
- `request failed` (5xx, or 4xx on a method other than GET/HEAD; a thrown handler error adds its cause), `request slow` (2 s or longer) and `request aborted` (connection closed before the response finished), with method, path, status and duration. A request refused before reaching a known route, or matching none (static 405, API 404, unknown daemon operation), records `(unmatched)` instead of its path. `/api/assistant/mcp/*` is not reported as slow: an agent's Host tool call lasts as long as its plugin or document work.
- `event loop stalled for <n>s` when a timer is late by more than 1 s; system sleep also appears as a stall.
- `plugin <register|install|reload|update|enable|disable|remove> <ok|failed>` for each admitted management operation, with the plugin ID when known, source kind (`local` or `github`) when known, and elapsed milliseconds. Failures include the activation kind (`processExit` or `other`), stage, and error name and Host-owned diagnostic. GitHub diagnostics report the failure reason and HTTP status when available, and the `dependencies` stage reports npm network, registry or timeout diagnostics when recognized. Diagnostics omit raw error text that could quote private input. Source paths, URLs, settings, secrets and child output are excluded.
- `plugin artifact changed` records the ID and the first 12 characters of the registered and observed digests when the Host loads a changed copy. The Host remembers the last reported digest per plugin in memory and logs again when it observes a different mismatch or when a replacement has cleared that entry. Repeated list and status reads do not add operation records or rehash cached copies.
- `plugin activation slow` records an activation still pending at 30 seconds. `plugin activation ended` is recorded only for those slow activations and includes the total elapsed milliseconds. `plugin startup activation retry` records the one retry after a child exits before startup activation completes. These records include the plugin ID and omit child output.
- `plugin process exited` records an unexpected exit of the current instance with its plugin ID and the exit code or signal if known. `plugin process failed` records a runtime failure without an observed exit. `Plugin startup activation failed:` and plugin cleanup warnings keep their existing messages on stderr, with a UTC timestamp.
- `provider process started` or `provider process failed` for each assistant provider process the Host launches, through [`provider-daemon-log.ts`](../../apps/editor/server/provider-daemon-log.ts): `provider` (`codex`, `copilot`, `ollama`), `engine` (`codex`, `sdk` or `acp`), `role` (`main` serves conversations and catalogs, `probe` is a diagnostic process), the CLI version number the launch already read, and elapsed milliseconds. An Ollama ACP process adds its `model` and `address` as `loopback` or `remote` with the port. Every `model` field keeps only the part after the last `/` (the model name and tag), never a registry host or account namespace. A failure adds `stage` (`executable`, `spawn`, `initialize`) and `error`: `missing`, `not-runnable`, `unsupported-version`, `exited` with `exitCode` or `signal`, a Node error code, `provider` with the JSON-RPC `code`, `timeout`, `disconnected` or `host`.
- `provider process exited` records an exit the Host did not request after the process was ready, with the exit code or signal and `activeTurn` (whether a turn of that provider was in progress or a send was on its way to it).
- `assistant turn started` records each admitted turn with `provider`, `conversation` (the Host's conversation key, the initial provider session UUID), `session` (`new`, `resumed` when the send reloaded the conversation from the provider, `continued`), `model`, `effort` (`default` when the CLI's own default is used), `permission` and, for Copilot and Ollama, `mode` (`agent` or `plan`). `assistant turn completed`, `interrupted` or `failed` records its end with elapsed milliseconds since the send began. A failure adds `stage=response` with Codex's error category (`codexErrorInfo`) and HTTP `status`, the ACP JSON-RPC `code` or stop reason, or `stage=process error=disconnected` when the provider process ended. A send that starts no turn writes `assistant turn failed` with the stage it reached (`check`: the provider check before sending, with `unavailable`, `signed-out` or the Ollama reason; `prepare`, `resume`, `session`, `configure` or `turn`) and the kind above. Steering an active turn and input rejected before the provider is reached write no line.

Daemon lifecycle and HTTP request errors keep the name, message and first 8 stack frames on one line with directories removed. Plugin errors use the diagnostics above and omit stack frames. Provider and turn lines carry only Host-classified kinds, numbers and model names: provider error text and output, user messages and answers, conversation titles, opened folders, document paths and the Ollama host name are excluded, and no tool call or token usage is recorded. Paths under `/document/` and the MCP lease token become `*`, and queries, headers, request/response bodies, document text and assistant conversations are never written. `daemon.log` also receives the daemon process's raw output, which these rules do not filter and which can contain full paths: the CLI's error text when startup fails, Node's own crash output and the `Allowed folders` banner of a `--root` run. Consecutive identical events of one path, the stall watcher, Desktop's health check, or one provider and role's process starts or exits print once, then `repeated N more times: <event>` when another event or a normal result ends the run; at most 64 runs stay open and the oldest ends first. A failed log write (for example a closed output pipe) loses the line, never the request or shutdown. Before launching a daemon, `startDaemonChild()` moves a `daemon.log` over 1 MB to `daemon.log.old` (one generation); a running daemon never rotates. There are no log levels, settings, remote transport or trace IDs.

### Authentication deferred (#1145)

**Owner-approved final decision, 2026-11-04:** this phase has **no authentication**.
The method and adoption timing are deferred to [#1145](https://github.com/litzio/litzio/issues/1145).
Browsers open the ordinary daemon URL directly. Instance identity and protocol checks are
compatibility/ownership guards, not proof of an authorized caller.

Anyone on the same PC, including other Windows users, can reach a local daemon. Desktop's
daemon remains loopback-only. A manual non-loopback bind admits anyone on the same network who
can reach its port; without `--root`, this exposes the entire disk and assistant (AI) execution
under the Host OS user's permissions. Host/Origin checks remain and reject cross-origin browser
requests, but a direct client can construct accepted headers. They do not authenticate people.

Bibliography reads reuse the shared stateless Host and existing Root checks through the dedicated
`/api/bibliography` endpoint. Only declarations of an admitted, revision-matched document are read;
resource errors do not block Markdown Save. The document read rule shared with relative media,
limits and snapshot policy are specified in [Citations v1](citations-v1.md#bibliography-snapshots-and-limited-formatting-unit-b).

Enabled plugins run in Host-owned Node children. Code screens are served by the target Host; registration, trust, settings, secrets and reload follow [the plugin runtime contract](plugin-stage1-v1.md) and [screen code contract](plugin-screens-v1.md).

Brand defaults and packager overrides follow [the branding guide](../guides/branding.md) (#859). Product identity is separate from the fixed internal Host API; earlier verification records do not establish a migration from old Beta builds.

## Build and run

Build from the selected checkout using the repository's Node.js and pnpm versions:

```bash
pnpm install --frozen-lockfile
pnpm --filter @litzio/cli package
```

`packages/cli/dist/litzio-cli-0.0.0.tgz` contains the CLI ESM bundles, production Editor, manifest and dependency license notices. It has no runtime npm dependencies. `THIRD_PARTY_LICENSES.txt` accompanies the CLI; the Editor serves its own dependency-closure notices at `/licenses/THIRD_PARTY_LICENSES.txt` and an index at `/licenses/index.html`, inside the existing static root. The inventory can include build/type dependencies reached by production/peer declarations; listing them does not mean their code runs in the browser. Copy the archive to the target machine; install it in an otherwise empty folder with `npm install --offline --ignore-scripts <archive-path>`. Then run the installed binary:

```powershell
# Windows; these folders must already exist on the server.
.\node_modules\.bin\litzio.cmd daemon run --port 5180 --root "C:\project" --root "C:\document"
```

```bash
# Linux
./node_modules/.bin/litzio daemon run --root /srv/project --root /srv/document
```

An extracted package can instead run with `node cli.mjs daemon run --root <folder>`. For local development after `pnpm --filter @litzio/cli build`, use `node packages/cli/dist/cli.mjs daemon run --root <folder>`. Runtime requires Node.js `>=24.22.3 <25`; no pnpm, tsx, source checkout, Vite server or Electron is needed. Initial platforms are Windows x64 and Linux x64. macOS and individual NAS/filesystem combinations are not verified. The archive is generated by CI/local builds but is not retained as a CI artifact, published to npm or used as an automatic updater.

Source development can use `pnpm cli daemon run --root <folder>`. Source execution
uses checkout-local `.litzio-dev/` for plugins, settings and agent cwd. In contrast,
`node packages/cli/dist/cli.mjs daemon run` is a distributed build and uses the same
user defaults as installed Desktop. To intentionally share a source HTTP Host with
Desktop, explicitly set `LITZIO_DATA_DIR` to the same base directory and, if needed,
`LITZIO_ASSISTANT_CWD` to the same assistant working directory in both processes.
Plugins are stored in `<LITZIO_DATA_DIR>/plugins`; default settings files
also use that base. `LITZIO_PLUGINS_DIR` is not read by `hostPaths`. These overrides
take precedence in both execution forms; see [current runtime contract](plugin-stage1-v1.md). No existing store is
migrated or cleaned automatically.

`litzio --version` alone prints `litzio <CLI package version> (<build commit>)` and exits 0. The build injects the version and 12-character Git commit; a Git-free build reports `unknown`. Combining `--version` with any other argument is an argument error. This reads no manifest at runtime. Desktop-specific identity is documented in the [Desktop contract](desktop-distribution-v1.md#optional-command-line-tools-604).

| Option | Contract |
| --- | --- |
| `--root <directory>` | Optional, repeatable; omit for full server-disk access; relative paths use launch cwd. All must exist and be directories. The same real directory (filesystem identity) given twice is deduplicated. Nested roots are allowed. |
| `--port <number>` | Default channel port above; integer 1–65535. Port conflicts fail without starting a replacement listener. |
| `--host <IP>` | Default `127.0.0.1`; IP literal only. A non-loopback bind requires `--public-origin`. Root limits remain optional; no authentication is provided. |
| `--public-origin <origin>` | Explicit `http(s)://host[:port]`, without path, credentials, query or fragment. Adds that exact origin and Host authority; required for non-loopback binding. |

Unknown options, positional arguments and repeated single-value options fail. Invalid configuration is rejected before listening. SIGINT/SIGTERM closes the listener, allows active connections up to five seconds, then closes remaining owned connections. New CLI builds replace the complete package, including Editor assets; do not mix versions.

## Allowed roots and Open Folder

When configured, Roots are the server's access boundary, fixed until restart. Without roots, the daemon uses the same full server-file policy as Desktop; per-document media and mutation guards still apply. They are neither initial folder selections nor a merged Workspace. Paths refer to the server filesystem, even when a browser runs on another PC.

HTTP supplies no default document or development sample. The Editor can still open an explicit path or restore tabs under the [session startup contract](editing-session-save-v1.md#tab-navigation-memory-383). Open Folder offers each allowed root and its descendants. The picker reuses `allowedRoots` from the Host startup response: typing a root without a trailing separator lists that root rather than its parent (#1159). Breadcrumbs start at the most specific containing root; Up cannot leave it. The path field still accepts another allowed root. Recent folders are browser preferences: locations outside current roots are hidden without deleting stored preferences, and every actual request is revalidated by the Host. A root name is compact in breadcrumbs; starting places and the path field retain the full locator.

Choose a folder, then a Markdown file in the sidebar. Several opened folders may be kept, each within an allowed root ([ADR-0009](../adr/0009-multiple-opened-folders.md)); remembered ones the roots no longer allow are left out on start. Open, New file/folder, Save, relative images, image paste/drop, image choice and receipt-based rollback use existing shared handlers. Image choice lists only server images within the allowed roots. Open/New keeps existing sessions; operation guards and work-loss confirmation follow the [session protection contract](editing-session-save-v1.md#switching-and-recovery). Stale disk revisions still return 409; unsupported canonical writes fail closed. Markdown semantics and relative image source strings do not change.

## Filesystem boundary

Explorer file deletion uses the daemon OS trash adapter: Windows Shell IFileOperation recycle-bin API, Linux freedesktop home trash (`$XDG_DATA_HOME/Trash`, or `~/.local/share/Trash` when XDG_DATA_HOME is absent or relative), without external commands. Linux writes paired `files/` and `info/*.trashinfo` entries with a percent-encoded absolute Path and local DeletionDate, reserving collision-free names. It only renames on the same filesystem: cross-device (EXDEV) moves are refused; per-device `.Trash-$uid` is outside this contract. Unsupported/unavailable trash fails without unlink fallback. The validated `deleteFile` handler still checks folder/file identity and expected revision. Tests use scratch-only adapters/data homes and never touch the user trash. Failures expose the trash failure reason/error code; restricted Root filesystem errors expose their code without leaking resolved paths outside the roots. Asset receipt rollback and other internal cleanup retain their existing narrow deletion contracts.

Every document read/create/save/preview, folder list/browse/create, media read, image choice source and asset upload/rollback passes the same root policy. Figure validation performs no filesystem access. Static Editor assets are a separate fixed build directory, never a requested document directory.

- Both the normalized locator and resolved target must lie in the allowed union. Component-aware comparisons reject sibling prefixes and other drives. Windows case/separator behavior follows filesystem path handling: the matching prefix of both the locator and the resolved target must be the pinned root directory itself, so names that JavaScript case folding equates but the filesystem keeps distinct (for example KELVIN SIGN and `k` on NTFS) are rejected.
- Windows Root pinning, target and existing-parent checks use native canonical paths so an approved 8.3 Root locator and its actual long path identify the same boundary, including creation and pre-publication checks. `RootAccess` still returns the approved locator and exposes each Root using its configured spelling. Canonical spelling does not admit an outside root, an escaping junction or a replacement directory; path and filesystem identity checks still apply. POSIX resolution is unchanged.
- Existing targets must resolve to regular files/directories. New leaves require an existing allowed real parent; dangling links cannot be replaced. Exclusive file/folder creation and overwrite refusal remain in force.
- Symlink/junction targets outside all roots are rejected. A missing name behind such a link is rejected the same way, so responses do not reveal what exists outside. A link into another allowed root does not relax narrower per-document media, folder or asset rules.
- Startup pins each root's real path and filesystem identity. A missing, moved or replaced root fails closed until the operator checks configuration and restarts.
- NUL, device paths, drive-relative locators and Windows alternate streams are rejected. Responses suppress raw filesystem errors that could reveal out-of-bound resolved paths.
- Asset receipts are bound to the process signing key and uploaded file identity/content. Restart invalidates receipts; there is no asset/session registry or automatic orphan cleanup.

The operator's OS account and filesystem administrators are trusted. `realpath` checks cannot promise an atomic OS sandbox against a local process replacing directories between a check and I/O; the existing [File commit limitation](filesystem-host-boundary-v1.md#file-commit-v1) remains. Common traversal, link escape and root replacement cases are covered by real filesystem tests.

## HTTP and remote access

Default local access uses the fixed user/channel origin above. There is no authentication;
Host/Origin checks protect browser request boundaries.

**Owner-approved final decision, 2026-11-04 ([ADR-0016 ③](../adr/0016-shared-local-daemon-host.md#③-로컬-접근-범위)):**
Root-unrestricted non-loopback mode is allowed with explicit `--host` and `--public-origin`,
without authentication in this phase. Manual remote daemons are not published for Desktop
discovery. Local user/channel fixed ports and discovery rules remain unchanged.

Every non-loopback startup warns in the terminal that anyone on the same network who can reach
the port can access the daemon, and omitting `--root` exposes the entire disk and assistant (AI)
execution. This warning does not block startup. Authentication, including HTTPS and accounts,
will be selected later in #1145. For example, using the operator's actual LAN address:

```bash
litzio daemon run --host 0.0.0.0 --port 5180 --public-origin http://192.168.1.10:5180
```

Root-specified mode and Host/Origin checks retain their existing behavior. Operators may still
provide their own proxy/network controls; these are not daemon authentication or a requirement
implemented by this phase.

For an existing access-controlled reverse proxy on the same server, keep the upstream on loopback and configure its browser origin explicitly:

```bash
litzio daemon run --port 5180 --root /srv/project --root /srv/document --public-origin https://docs.example.internal
```

If choosing an authenticated proxy, configure it to authenticate **every path** on that dedicated origin, forward `/` unchanged to `http://127.0.0.1:5180`, preserve the browser's Origin, and set Host to `docs.example.internal` or the loopback upstream authority. Do not mount under a URL subpath. Use HTTPS at the proxy and restrict direct upstream access. A proxy on another machine additionally requires an explicit bind such as `--host 0.0.0.0` and firewall/private-network controls; specifying a public origin alone provides no access control. Never expose this service as an unauthenticated public Internet editor. Proxy identity, credentials and TLS provisioning remain the operator's responsibility.

The listener accepts only configured Host authorities and exact origins. Writes require Origin; cross-site API/media requests are rejected except for the exact bundled Desktop origin above. It emits no wildcard CORS headers and does not infer trust from `Forwarded`/`X-Forwarded-*`. JSON routes require `application/json`. Malformed/duplicated query parameters and malformed encoded paths are rejected. GET/HEAD with bodies are rejected; unknown routes fail without SPA fallback.

For HTTP POST requests and file moves made with `--host`, the CLI sends the target Host's exact origin in the `Origin` header. This covers file operations, Assistant conversation and provider operations, highlight sets, plugins and workflows.

| Limit | Value |
| --- | --- |
| Document/source/folder/Figure validation JSON bodies | 32 MiB |
| Image upload | 10 MiB, existing supported MIME types |
| Asset rollback JSON | 8 KiB |
| Headers | 16 KiB; 15-second header timeout |
| Request / keep-alive timeout | 60 seconds / 5 seconds |

Body limits count bytes for Content-Length and chunked input. Oversized/interrupted requests do not reach a file operation. Failed bodies are discarded without accumulating further buffers. Production assets use the shared CSP and MIME checks; HTTP adds no-store, same-origin resource policy, no-referrer and frame denial. Document media uses a sandbox CSP with scripts disabled, including direct navigation to user-supplied SVG.

## Verification

```bash
pnpm --filter @litzio/editor exec tsx --test test/http-host.test.ts
pnpm --filter @litzio/cli package
pnpm --filter @litzio/cli test:packaged
pnpm browser:test http-host
```

The package test installs the archive offline outside the checkout and runs existing CLI commands plus daemon run using Node alone. HTTP tests exercise both roots, outside sentinels, links/root replacement, request boundaries, body limits and an access-controlled test reverse proxy covering HTML, API and media. The production browser scenario verifies two-root navigation, actual Save → Reload, New file/folder, image persistence, draft/dirty protection, 409 preservation and SVG script blocking. It is separate from Vite scenarios because startup differs. `--screenshots` adds wide/narrow captures for manual layout review, not a substitute for assertions.

PR CI and full main fallback run the selected HTTP package and production browser checks on Windows and Linux. Windows splits host (`http-host http-plugins`) and plugins (see the [CI matrix](../../.github/workflows/ci.yml)) onto independent runners with separate checkout, daemon, port and fixtures. Both build the package and check crash recovery. Only host runs the Windows archive test. Linux keeps the full group. The two Windows Desktop unit partitions (foundation and editor, together the full `pnpm test`) run the filesystem/HTTP suite in the merge queue and full main fallback. Linux unit jobs cover it on PRs as well. PRs select Desktop packaging whenever HTTP is selected. HTTP jobs do not repeat unit/integration tests. CI does not upload the generated `.tgz`. Optional `tmp/http-host-capture/` screen evidence belongs to manual `--screenshots` runs. CI retains failed jobs' `tmp/browser-results/` diagnostics for 7 days in artifacts named by OS and group. Existing Vite browser and Windows packaged Desktop regressions remain required. This does not establish arbitrary NAS compatibility, measured startup speed improvements, public Internet hardening or OS-native clipboard/IME correctness.

`pnpm browser:test http-host` also runs `http-recovery.spec.ts` against its own production CLI daemon.
It kills its launched browser PID, waits for it and the Windows children captured through CDP to exit,
and reopens the same persistent profile and exact origin with a new PID. See the
[browser automation rules](../contributing/windows-browser-automation.md#process-and-session-cleanup)
for exit diagnostics. Browser crash recovery keeps the daemon alive.
The recovery scenario additionally stops/restarts that owned daemon via a native bridge stand-in and asserts
unsaved edits, Undo/Redo and Save without renderer reload. Committed
records survive; the actual list/prompt/Restore, dirty state, explicit Save/Reload and external
file conflict are asserted. This was executed on Windows Chrome; the same HTTP CI command runs
it on Linux Chromium. The latter is not a local Windows verification result.
Recovery is client-local: a server restart alone proves nothing about browser persistence, and
a changed scheme/host/port/profile has a different IndexedDB store. See the
[recovery contract](editing-session-save-v1.md#recovery-durability-boundary) for durability limits.

The 2026-10-13 dependency audit still reports 16 existing transitive advisories (5 high, 10 moderate, 1 low). This change reuses the already locked esbuild build tool and changes no resolved dependency versions; it does not remediate those advisories. Core parser configuration and the local markdown-it patch remain unchanged, and build-only tooling is not a Host runtime. MyST remediation remains tracked in [#11](https://github.com/litzio/litzio/issues/11); the historical [dependency review](../reviews/myst-security-alignment-v1.md) is context, not current security assurance.

### Host 실행 계정 (#1199)

`GET /api/host-capabilities`는 이 Host의 플러그인 실행 환경이 제공하는 SDK 버전을 문자열 `pluginSdkVersion`으로 반환한다. 클라이언트는 이전 Host에서 이 필드가 생략된 응답도 처리한다.

`GET /api/host-capabilities`와 `GET /daemon/health`는 확인한 OS 실행 계정을 선택 필드 `identity: { runAs: string }`으로 반환한다. 값은 대상 Host 프로세스의 계정이며 Windows는 `DOMAIN\user`, Linux는 사용자 이름이다. Desktop 로그인 이름이나 접속자 인증 정보가 아니다. Desktop이 자기 창에만 보이는 [로그인 사용자](desktop-distribution-v1.md#signed-in-user-2795)도 이 응답에 넣지 않는다. 파일 작업과 비서 실행은 이 계정 권한으로 수행된다. `identity.viewer`는 인증 결정 #1145 이후의 확장 자리이며 현재 제공하지 않는다.

이 변경은 기존 필드를 바꾸지 않는 추가 정보다. 새 클라이언트도 이 필드의 존재를 연결 조건으로 요구하지 않으므로 프로토콜 4를 유지한다. 값을 제공하지 않거나 연결되지 않은 Host의 계정은 추측하지 않는다. 구버전 호환 계층이나 데이터 migration은 추가하지 않는다.

Host capability의 OS 계산은 프로세스 수명을 따른다(#1487). Windows 휴지통 지원 검사(프로세스 세션의 interactive 여부·OS 버전)는 동시 요청에서 같은 진행 중 계산을 공유하고, 성공한 `true`/`false` 결과를 재사용한다. 조회에만 3초 제한을 두며 실제 이동에는 적용하지 않는다. PowerShell 실행 실패·시간 초과·잘못된 응답은 해당 요청에서 unavailable로 처리하지만 캐시하지 않아 다음 요청에서 다시 계산한다. `identity.runAs`는 HTTP Host 시작 시 비동기로 조회한다. health는 기다리지 않고 캐시된 계정만 반환한다. capability는 진행 중인 계정 조회를 공유하고, 조회가 실패하면 계정을 생략한 채 파일 삭제 capability를 반환한다. 성공한 계정은 프로세스 수명 동안 재사용하며 실패 후 다음 capability 요청이 재시도한다. handler에 주입한 삭제 adapter의 선택은 요청에 적용된 adapter를 따르며, 이 값싼 선택에는 OS 조회가 없다. fileDeletion은 휴지통을 사용할 수 있으면 `trash`, 휴지통 전용 Host에서 지원하지 않거나 조회에 실패하면 `unavailable`, 영구 삭제를 제공하는 Vite에서만 `permanent`다. 실제 휴지통 이동은 매 작업의 경로·revision·OS 결과를 계속 확인하며 capability 캐시가 작업 성공을 보증하지 않는다.

CLI `litzio daemon status` 표는 실행 중인 각 daemon의 `Run as (실행 계정)`을 표시하며 `--json`은 같은 `identity.runAs`를 보존한다. health에 계정이 없으면 같은 daemon 인스턴스의 capability를 확인하고, 그래도 계정을 확인할 수 없으면 계정만 생략한다. 이 읽기 작업의 범위는 기존 로컬/수동 daemon 상태 조회이고 쓰기 receipt는 없다. health 응답을 확인하지 못한 daemon은 기존 unreachable 상태를 유지한다.

## File open (#2327)

`litzio open <path> [--beside] [--host <origin>]` resolves a relative path against the CLI's working directory and sends `POST /api/open-file` with an absolute `path`, optional `beside`, and the current assistant `submissionId` when present. Terminal calls use the discovered local daemon for this CLI's channel unless an origin is specified. Unscoped terminal requests go to the live main window with the most recent visible poll. In the assistant, the CLI uses its owning Host origin and the existing prompt envelope's submission ID. The submission identifies the window that dispatched that message, including when two windows send messages in the same conversation. Detached tabs do not register as receivers.

The requested file must be an existing regular file that the Host's file policy allows: OS permissions on a local Host, and `--root` or operator roots, including link targets, on a manual Host. The receiving window's opened folders do not bound it. A dot-prefixed file name, a link as the file itself and a directory are refused. Accepted paths, including case aliases and paths through a junction, are delivered as the file's canonical path. The window spells a delivered path under an opened folder whose path differs from its prefix only by ASCII letter case on a drive or UNC path, so the file keeps that folder's context. Host rejection returns an error and leaves the window queue untouched. HTTP `202` and CLI stdout carry `{ status: "queued", id, path, beside }`. This is a receipt for admission to the in-memory queue. A request expires after 30 seconds and can be delivered once. The operation has no window acknowledgement or response. The CLI reports HTTP rejection with a nonzero exit code.

Each main window polls `GET /api/open-file` every 2 seconds with its window ID (`openWindow`) and `openTake=1` when visible, with or without opened folders. The poll registers the window as a receiver. Hidden windows refresh the registration without taking requests. A registration expires after 90 seconds without a poll. A visible poll takes the window's requests as `openFiles`, each `{ path, beside, kind }` with the Explorer kind (`document`, `image` or `file`). Before delivery the Host checks each request again under the same rules and drops one whose file is missing or now resolves to a different canonical path, such as a folder replaced by a link. Changing the window's opened folders leaves queued requests in place. Screen catalog queries share the window registration and leave the file queue and file selection order unchanged. Receiver registration, submission-to-window association and pending requests live only in the running Host. See [Assistant presentation](main-agent-v1.md#결과물-자동-열기-2327) for tab placement.

While a window has subscribed plugin screens, it can request `screenSignals` in its Explorer `GET /api/folder-version` check, including with an empty Explorer. Each entry identifies a subscribed plugin and the window's last observed cursor. The response is uncached and reading it does not consume the signals. See [plugin screen channels](plugin-screens-v1.md#화면-사이-신호-2208).

## Plugin screen check (#2546)

`litzio plugins check-screen <plugin> [--screen <screen>] [--file <path>] [--capture <path.png>] --host <origin> --json` calls `plugins.check-screen` v1 through `POST /api/plugin-screens`. The JSON fields are `action: "check-screen"`, `plugin`, optional `screen` (default `main`), optional `file`, optional boolean `capture` (default false) and the assistant's `submissionId` when applicable. The assistant uses its owning `LITZIO_HOST_ORIGIN` and supplies the message's `LITZIO_ASSISTANT_SUBMISSION_ID` as for file open, targeting the sending window. Terminal requests use the most recently visible main window. Before queuing a check with `file`, the Host requires an absolute path to an existing regular file without `.` or `..` segments. It applies its file access policy, including link targets under configured roots, and returns `invalid_request` on rejection. The window uses the checked Host path even when its opened folder list is empty. [Tab placement](main-agent-v1.md#결과물-자동-열기-2327) and [screen file identity](plugin-screens-v1.md#화면을-파일별로-열기-2380) apply, except that the window identifies the file tab by the checked path string as given: the ASCII case matching that `openScreen`'s `file` option applies to drive and UNC paths does not apply.

The main window's existing `screens` catalog poll with `screenCode: false` carries `openWindow` and boolean `openTake`, even without an opened folder. The Host keeps one in-memory window registry with a 90-second lease. Only a visible poll takes a pending `check` with the request ID, plugin, screen, optional file and installed code revision, plus `capture: true` when requested. The Host accepts one `POST /api/screen-check-result` with matching `windowId`, `id`, `revision` and `reply` after delivery. Unknown, expired, duplicate or mismatched replies receive HTTP 400. The Host waits up to 25 seconds including delivery. A second check for the same window is refused.

A completed check returns HTTP 200 and CLI exit 0 with `{plugin, screen, revision, settled, errors, receipt}`, including when [screen errors](plugin-screens-v1.md#화면-확인-2546) were observed. The v1 receipt identifies `plugins.check-screen`, the request ID, Host scope and outcome. HTTP 400 and a nonzero CLI exit carry `{code, error, receipt}` on refusal (`invalid_request`, `no_window`, `window_busy`, `screen_unavailable`, `window_refused` or `screen_detached`) or failure (`window_timeout` for an unanswered request, including a hidden or minimized window, or `host_closing` for pending and incoming checks during Host shutdown). A hidden window with no opened folder can return `no_window` after 90 seconds without a poll.

Only with `--capture`, the reply and HTTP result include `capture`. The window supplies `{png, width, height, theme}` (base64 PNG, physical pixels, `light` or `dark`). The Host forwards it without storing a file. Only the result POST permits 8 MiB of base64 in addition to its 512 KiB diagnostics budget. The window omits oversized images and sends the observation without image bytes on HTTP 413.

The CLI alone resolves the .png path against its working directory, creates parent directories and overwrites the destination. Its JSON contains `{path, width, height, theme}` with an absolute path and no image data. Unavailable captures return `{unavailable, message}` with `not_desktop` (including missing bridge support), `obscured`, `capture_failed`, `too_large` or CLI-local `write_failed`. These preserve the observation and exit 0. Invalid arguments fail before dispatch.

## Workflows (#2384)

`POST /api/workflows` accepts a JSON body up to 1 MiB. Invalid JSON (400) and oversized bodies (413) return only `{error}`, without a receipt. Responses carry a Host-scope receipt once the request reaches the workflow service. Folder triggers observe the Host's operator roots when configured. See [Host operations and CLI](workflows-v1.md#공용-작업과-cli) for inputs and results and the [workflow contract](workflows-v1.md) for triggers, run states and storage.

`runs` and the step records in `run-show` expose an assistant step's `assistant.conversationId` and, while it awaits a question or permission response, `assistant.waitingFor`. The run stays `running`. Read and answer the request through the existing Assistant conversation operations. Workflow-originated conversations appear in Assistant history with their `workflow` metadata.

## Read-only document comparison (#1201)

`POST /api/document-compare` accepts `{ before: string, after: string }` native source
snapshots and invokes the shared `executeCompareOperation` executor. It does not read
file paths, call Save, write recovery records or share client editing state. Results
include Core block changes, document metadata change status, two editable projections
and source revision receipts. Invalid/oversize/unsupported input returns the existing
JSON error response; methods other than POST return 405. See the
[Core and CLI comparison contract](document-support-v1.md#block-semantic-comparison-1201)
for bounds, pairing and receipt semantics. CLI `compare <before> <after> --json` calls
the same executor in its own process, rather than contacting the running daemon.
## Plugin stage 1 (ADR-0020)

현재 플러그인의 등록·등록 단위 신뢰·활성·Node 하위 프로세스·reload·Windows DPAPI secret·비서 제작은 [실행·제작 계약](plugin-stage1-v1.md), React 코드 화면·공통 부품·공식 저장은 [화면 코드 계약](plugin-screens-v1.md)을 따른다.

## Node runtime security baseline (2026-11-11)

Node.js `>=24.22.3 <25` is required: 24.22.1 is the first 24.x release fixing
[CVE-2026-111497](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases), and
[24.22.3](https://nodejs.org/en/blog/release/v24.22.3) adds the November 2026 security fixes.
CI uses 24.22.3; Desktop pins [Electron 45.4.1](https://releases.electronjs.org/release/v45.4.1)
with Node 24.22.3. Updating Desktop does not update a separately installed system Node
or an already running shared daemon. Operators must update system Node and restart those daemons.

Node `fetch()` decodes Brotli HTTP responses through `node:zlib` (see
[Undici fetch](https://github.com/nodejs/undici/blob/v7.30.1/lib/web/fetch/index.js)).
No direct application Brotli decode was found. Exposure requires a consumed Brotli response
from a malicious/compromised selected server, or an attacker able to modify a plain HTTP
connection. HTTPS normally requires control of the server or trusted TLS interception.
A successful attack can crash, disclose memory or execute code with the receiving process's
OS user permissions; plugin subprocesses are not an OS security sandbox.

| Execution path and source evidence | Runtime / response control / affected process |
| --- | --- |
| Desktop daemon launch: `apps/desktop/src/main.ts:620`, `daemon-client.ts:26`, `apps/editor/server/daemon-state.ts:27` | Newly launched daemon uses the Desktop executable with RunAsNode. An existing shared daemon retains its original runtime. |
| Desktop main daemon probes: `apps/desktop/src/daemon-client.ts:35`, `apps/editor/server/daemon-state.ts:149` | Electron's Node fetch in the main process; response control requires replacing/compromising the selected local loopback service (not an ordinary remote network peer). |
| CLI daemon / commands: `packages/cli/src/daemon.ts:91`, `cli.ts:1963`, `plugins.ts:83`; Desktop shim: `apps/desktop/src/cli-integration.ts:19` | Standalone CLI/development use system Node; Desktop shim and assistant CLI use Electron RunAsNode when launched from Desktop. Selected local/development Host responses affect the CLI process; daemon responses are handled by its own runtime. |
| Plugin process: `apps/editor/server/plugins/plugin-process.ts` | Child inherits the daemon runtime. Trusted external plugin code owns any service requests it makes; no conversion service is bundled. |
| Updater: `apps/desktop/src/main.ts:637`; renderer: `main.ts:481` | electron-updater 6.8.9 uses ElectronHttpExecutor → electron.net.request (upstream `out/AppUpdater.js:206`, `out/electronHttpExecutor.js:54`). Electron net and sandboxed renderer fetch use Chromium networking, not this Node zlib decode path. |
| Incoming daemon request body: `apps/editor/server/request-body.ts:8`, `document-api.ts:233`, `asset-api.ts:297` | Raw bounded bytes are collected and decoded/parsed; no Content-Encoding decompression. Sending a compressed request alone does not reach a Brotli decoder. |

External provider executables such as Codex app-server and Copilot CLI own their runtimes
and are outside this update. Arbitrary trusted third-party plugin code may add further network
paths; the shared runtime update protects its Node decoder too.

The direct `undici` dependency stays at 7.30.1, matching the
[Node 24.22.1 security release](https://nodejs.org/en/blog/release/v24.22.1).
A package-only update cannot replace Node's native Brotli decoder. Electron release notes
44.8.0–44.11.1 and the [45.0 breaking changes](https://www.electronjs.org/docs/latest/breaking-changes#breaking-api-changes-450) were reviewed. The owner selected stable 45.3.0; application migration was not required for the paths below.
45.3.4 is a patch release on the same 45.3 line that bundles Node 24.22.3.
45.4.1 keeps Node 24.22.3 and Chromium 156.0.8078.100 and adds upstream ANGLE, Chromium, Dawn,
FFmpeg, PDFium and V8 backports. Its other v45.3.4...v45.4.1 changes need no application migration:
the Windows tray tooltip is restored after Explorer restarts (`main.ts` sets it), and the remaining
fixes cover macOS menus, extensions, service-worker preloads, `WebContentsView` drag regions,
proxy/webRequest sessions and folder uploads. Desktop uses `WebContentsView` and a dedicated
`webRequest` session for [web tabs](desktop-distribution-v1.md#web-tab-isolation-3032).
It does not configure a proxy or use web content as a window drag region.

Of the Node 24.22.3 changes, the llhttp 9.4.4 update applies to the Host's plain HTTP/1
parser path (`node:http`), and the bundled undici 7.30.2 and Brotli 1.2.1 updates apply to
Node's built-in `fetch`, which outgoing requests such as plugin GitHub downloads use.
CVE-2026-123877 is limited to `https.Agent` session reuse across different CA policies.
The HTTPS-server nested parser flaw (CVE-2026-123864), TLS-server fixes including the
client-certificate policy bypass (CVE-2026-123872), HTTP/2 and Node permission model fixes
were not found on the default Host's direct paths: it serves plain HTTP/1 without TLS.

The existing packaged CLI verification (`apps/desktop/test/packaged/cli-check.ts`) reads
`process.versions.node` from the actual packaged executable using `ELECTRON_RUN_AS_NODE`
and checks the security floor independently of generated CLI engines. It is already called by
Desktop packaged/update checks. Windows packaging runs on selected PRs, full main fallback
and releases. Install/update regressions run only in the release workflow.

### Windows outbound TLS trust

The shared daemon, CLI daemon and standalone HTTP Host add certificates trusted by
the Windows certificate store to Node's existing default CA list before Host services
start. The Host sets `NODE_USE_SYSTEM_CA=1` in its process environment so Node children,
including plugin workers and bundled npm, load the same system trust at startup. This
applies to both standalone Node and the Desktop executable in RunAsNode mode.
Standard TLS certificate and hostname verification still apply. Other platforms keep
their runtime defaults. See [Node's CA API](https://github.com/nodejs/node/blob/v24.22.3/doc/api/tls.md#tlssetdefaultcacertificatescerts)
and [startup flag](https://github.com/nodejs/node/blob/v24.22.3/doc/api/cli.md#node_use_system_ca1).

### Electron 45 compatibility evidence (2026-11-11)

| 공식 변경 | Litzio 대조·검증 |
| --- | --- |
| sandbox preload Node shim/Buffer 제거 | `preload.ts:3`은 electron만 import. 제거된 전역/모듈 사용 없음. 실제 packaged renderer의 info/daemon/update IPC 통과. |
| native EventEmitter | `preload.ts:8,55`의 on/send/invoke/removeListener만 사용. 실제 update-state 구독·checking→available→downloading→downloaded·구독 해제 통과. static events helper 사용 없음. |
| display-capture 권한명 | `main.ts:615`의 모든 권한 거부 정책 유지. 캡처 허용 기능 없음. 실제 OS 화면 캡처 권한 수락은 검증 대상 아님. |
| ASAR descriptor | `package.ts:44`의 ASAR 유지. raw fd를 native addon/stdio/socket으로 전달하는 경로 없음. packaged ASAR의 main/preload/renderer 로딩·NSIS 자산 검증 통과. CLI/플러그인은 resources/cli의 외부 파일로 실행. |
| 비 sandbox 부모 window.open | `main.ts:481`은 sandbox=true, `main.ts:572`는 child 생성을 deny하고 외부 열기로 전달. 해당 비 sandbox 부모 경로 없음. |
| worker/subframe Node·DevTools extension preload·legacy desktop capture | Node integration과 캡처/extension 기능을 사용하지 않음. 앞의 세 변경은 44.3에도 backport되어 이번 44.7→45 차이 아님. |
| contentTracing heap/format·requestStorageAccessFor·safeStorage deprecation | 현재 Desktop에서 해당 API 사용 없음. |

Electron 45.3.0 / Node 24.22.2 / Chromium 156.0.8078.96을 실제 packaged main에서 확인했다.
같은 probe에서 daemon 실행 파일과 plugin child의 실행 파일·부모 PID를 대조했고 plugin child의
`ELECTRON_RUN_AS_NODE=1`, Electron 45.3.0, Node 24.22.2를 확인했다.
업데이트 probe는 임시 로컬 GitHub 형태 feed와 실제 빌드 installer를 사용해 production preload→IPC→
electron-updater 6.8.9→Electron net의 확인·다운로드·체크섬 및 이벤트 전달을 검증했다.
로컬 사본의 feed 설정은 finally에서 복원했고 설치·재시작·공개 서비스·서명 수락은 수행하지 않았다.
실제 install/update lifecycle은 격리된 Windows 릴리스 검증에 남는다.
기존 electron-builder 26.15.3으로 Windows x64 NSIS 패키징과 자산 검증이 통과해 builder 갱신은 하지 않았다.

로컬 45.3.0 packaged 전체 실행은 13건 중 11건 통과했다. 두 실패 중 하나는 Chromium 156에서
CSS custom-property `#fff`와 Electron 배경색 `#ffffff`를 문자열로 비교하던 검사였다.
CSS 파서로 기대 색상을 정규화하도록 검사만 수정했으며 같은 색상 일치·timeout을 유지했다.
수정된 파일 열기/저장·테마·재시작 검사의 대상 실행 1건은 통과했다. 나머지 caption 검사는
44.11.1에서도 실패했던 foreground guard이며, 추가 진단상 Win32 `GetForegroundWindow()`가 0을
반환해 화면 샘플링 전에 거부됐다. 픽셀 단언은 바꾸지 않았다. 이는 로컬 foreground 환경 부재의
근거지만 44.7.0 기준 실행을 하지 않았으므로 이 PR 전체와 무관함을 완전히 증명한 것은 아니다.
실제 native caption 픽셀 검증은 Windows CI에 남는다. 새 진단은 실패 시 HWND·owner만 추가한다.
업데이트 probe의 differential download는 이전 설치본 cache 부재로 full download에 fallback해
성공했다. 실제 차등 적용·설치·재시작 성공으로 확대 해석하지 않는다.

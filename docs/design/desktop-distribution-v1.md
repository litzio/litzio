# Desktop distribution and updates v1

#1285: 설정 → 저장 및 복구에서 [완전 초기화](app-reset-v1.md)를 제공한다. 현재 제거기의 사용자 데이터 보존 정책과 별개로 Desktop profile·로컬 Host 사용자 데이터·secret·sample·cache를 전부 비우며, 빈 대상 폴더 자체의 제거만 선택한다. 기존 pending-work/restart 보호 후 앱을 닫고 별도 helper가 정확한 부모 종료와 계정 공용 writer gate를 확인해 삭제·receipt·재실행한다. 다른 채널/CLI-owned daemon을 강제 종료하지 않는다. 외부 브라우저 profile·원격 서비스·별도 문서·계정은 유지하며 실행 전 표시한다. 로컬 fixture/main/helper 및 Chrome stand-in UI 검증과 실제 packaged CI의 경계는 연결한 계약을 따른다.

AI는 daemon 공식 기능이며 [비서 계약](main-agent-v1.md)을 따른다. Host 클라이언트와 Desktop 번들 UI는 [HTTP 계약](http-host-v1.md#desktop-bundled-origin-1150-⑤)을 따른다.

- Status: Implemented
- Last verified: 2027-01-01 — verified the public Beta 0.0.7-beta.1 tag, workflow, asset hashes and Korean Release body. Desktop main tests with Electron doubles covered a failed restart request and an immediate second attempt. #2957 was checked on 2026-12-30 with isolated Explorer tests and instrumented NSIS removals on disposable Windows runners. No local installation, removal or release update run.
- Log-folder access: 2026-10-29 (#712; [Host-only diagnostics](#log-folder-and-process-diagnostics-712)).
- Authority: [ADR-0004](../adr/0004-desktop-host-distribution.md); document semantics and Save remain owned by [ADR-0002](../adr/0002-document-persistence-semantic-ownership.md), [Filesystem Host](filesystem-host-boundary-v1.md) and [Editing session](editing-session-save-v1.md).
- Scope: Windows x64 per-user Electron/NSIS app, Stable/Beta updates and local/CI packaging. Publication requires an owner-authorized release and manual workflow dispatch from main; no separate environment approval is required after validation succeeds.

Desktop은 [ADR-0017](../adr/0017-bundled-client-and-official-ai.md)에 따라 앱에 들어 있는
UI를 `litzio://app/index.html`로 연다. custom scheme은 static UI 전용이며 문서 처리는
[공유 HTTP daemon](http-host-v1.md#desktop-bundled-origin-1150-⑤)에서만 수행한다.
브라우저는 계속 daemon HTTP UI를 쓴다. Electron storage의 현재 origin은 `litzio://app`이며
과거 origin 데이터의 migration/하위 호환은 제공하지 않는다. 인증은 #1145에 보류한다.

검증 이력은 [별도 기록](../reviews/desktop-distribution-history-2026-11.md)에 보존한다.

Desktop 번들 UI의 응답은 CSP `frame-ancestors 'none'`으로 다른 프레임 안에서 열리지 않도록 한다. HTML 탭의 프레임은 로컬 daemon 포트의 미리 보기 origin에만 연결된다. 서브프레임에는 앱 preload와 Node를 제공하지 않으며, HTTP(S) 새 창은 기존 시스템 브라우저 경로를 사용한다. [HTML 탭](editor-ux-shell-v1.md#read-only-html-tabs-2115).

## Shared daemon Desktop

Desktop discovers only unrestricted local-mode records at the fixed loopback origin. Without a live record it starts the shipped CLI's `daemon run` through a private IPC pipe, using the shared lock/HTTP/asset path. A ready identity proves which generation it spawned. Actual Desktop exit disconnects that pipe and waits for matching record removal and child-process exit; parent death also disconnects the pipe. Other clients/jobs are not counted. A CLI-started daemon survives Desktop exit. Startup and reconnect use [shared discovery and damaged record checks](http-host-v1.md#discovery-identity-and-versions). Waiting for the first verified address alone does not block Windows shutdown, installation or tray exit. Unsaved changes still count. The first document read deadline and restoration of the launch document or remembered tabs start after that address is verified. Reconnect never replays a submitted operation.

Windows recovery (#2570) offers **Force restart** only after two health probes of the same live, compatible local generation start at least 10 seconds apart and each times out before response headers or encounters TCP connection refusal. Periodic checks and the restart probe share the same 10-second interval for matching instance identity and OS process creation time, even after reading discovery again. A response withdraws the offer immediately. A late timeout from an earlier check cannot reinstate it. An HTTP error, invalid response, explicit stop in progress or single slow check does not qualify. The recovery dialog initially focuses Close. Its destructive Button opens DangerConfirmation with initial Cancel focus. It warns that document edits remain, unsaved input in plugin screens is lost and ongoing assistant and plugin tasks stop. After confirmation main checks that same instance again for nonresponse, then terminates and reconnects. This explicit action can target a CLI launcher too.

After ready, only a confirmed tray exit enables forced shutdown after a 10-second grace period for a Desktop-owned child. Update, removal, reset, Windows session end and other shutdown paths retain their existing refusal or failure handling. Installation requires confirmed process exit and cleanup. Tray force stop and confirmed restart both match the fixed channel, discovery, lock, PID, instance ID, start time and OS creation time. A Windows process handle stays open while checking creation time and executable, re-reading both identities, terminating that process alone and awaiting exit. Failure stops recovery. Desktop logs target, reason and result. No descendant tree kill is performed.

A document read that exceeds 15 seconds explains the delay in the UI language and suggests trying again. The existing [notification center](assets/daemon-recovery/read-open-after-light.png) and plugin [document view](assets/daemon-recovery/read-view-after-light.png) keep their usual actions. This deadline is independent of connection monitoring.

The shipped CLI bundle includes `authoring-worker.mjs` beside its chunks. Under RunAsNode the daemon runs shared document-authoring computation on that Host-owned worker thread while its main thread keeps request ordering, file commit and health, as in [HTTP Host](http-host-v1.md#shared-local-daemon). The thread ends with the daemon process.

The Desktop-launched daemon uses the [shared Windows TLS policy](http-host-v1.md#windows-outbound-tls-trust) for its HTTPS requests and Node children.

### Boot window (#2970)

Desktop starts the bundled Editor hidden and connects to the local service in parallel. If the
connection is still pending after 300 ms, a separate centered 400 × 304 panel shows the current
step. The transparent margin contains its outline and shadow. The sandboxed preload reads the
same origin's theme and interface language, falling back to Windows settings. It uses the brand
assets, system fonts and Editor tokens without loading the Editor bundle. The page has no
Desktop bridge. Only its own main frame can request startup cancellation.

| Event | Visible step |
| --- | --- |
| Discovery begins | 백그라운드 서비스를 확인하는 중 |
| Desktop launches a child | 백그라운드 서비스를 시작하는 중 |
| The child sends its ready identity | 서비스에 연결하는 중 |
| Service connected, first paint or appearance still pending | 화면을 여는 중 |

Elapsed seconds appear at five seconds. At twenty seconds the window explains the delay and
offers **시작 취소**. That button, Alt+F4 and taskbar close dismiss the boot window and exit
through the owned-child shutdown path. A separately launched service survives. Installer
close and Windows session end keep the primary window's exit guards.

Only startup cancellation allows Desktop to stop its own unresponsive child before ready.
After disconnecting IPC, Desktop allows two seconds for voluntary exit. If the child still
has not responded and has not published discovery, Desktop uses the original ChildProcess
handle to stop it. A PID or file alone never authorizes termination. Desktop confirms exit
within the existing ten-second wait and checks for leftover records. If the child held a
startup lock, stale cleanup after exit rechecks the captured generation and OS creation time.
A ready signal or published discovery keeps the normal service shutdown path.

Boot paint has no deadline. If the service and Editor are ready before the boot window is
visible, Desktop discards it and opens the Editor immediately. A boot window creation, load,
preload or renderer failure is logged only in `desktop.log`. Desktop dismisses that window and
opens the Editor as soon as its own screen is ready, even while the service is connecting.

On success an already visible boot window stays visible for at least 700 ms. Desktop shows
the ready Editor first, fading it in over about 200 ms, then closes the boot window. A background handoff
preserves focus. Reduced motion uses a stationary dot and an immediate switch. Plugin activation
never gates the switch. On connection failure the primary window opens with the
[recovery dialog](#connection-and-sample-messages-1156-1157). The initial nonresponse check
is shared with that dialog and keeps the boot window visible until the result is known.
Desktop logs elapsed time at boot display and Editor handoff, plus cancellation and failures.

A second launch during startup brings the boot window forward and keeps Explorer requests queued.
Tray-only sign-in skips the boot window until the user opens Desktop while connection is pending.
After startup, ordinary tray and second-instance handling resumes.

| Development Electron | Light | Dark |
| --- | --- | --- |
| First step shown | [Light](assets/boot-2970/light-ko-1-0.png) | [Dark](assets/boot-2970/dark-ko-1-0.png) |
| Eight seconds | [Light](assets/boot-2970/light-ko-1-8.png) | [Dark](assets/boot-2970/dark-ko-1-8.png) |
| Twenty-four seconds | [Light](assets/boot-2970/light-ko-1-24.png) | [Dark](assets/boot-2970/dark-ko-1-24.png) |
| Desktop background, 1440px | [Light](assets/boot-2970/light-boot.png) | [Dark](assets/boot-2970/dark-boot.png) |

[English at 150%](assets/boot-2970/light-en-1.5-0.png) · [Reduced motion](assets/boot-2970/light-en-1.5-reduce.png)

### Windows startup (#2515)

[Settings → About](assets/settings-about-updates-2795/about-none-1440-light.png) offers **Windows 시작 시 자동 실행** only in packaged Windows Desktop.
Each time the section opens, Desktop reads the current user's login item for its executable.
The sole positional argument determines the mode.

- **끔** (default) removes the item. Missing, disabled or unrecognized entries also read as off.
- **트레이로만** (`litzio-launch-at-login`) keeps the initial window hidden through paint and startup timeouts.
- **창도 열기** (`litzio-open-at-login`) uses the normal interactive launch, including the first paint
  and appearance checks, startup deadline and failure reporting.

Changing modes replaces the same named item. Desktop reads it back to verify each change.
There is no preferences copy, installer choice, elevation or CLI command. The entry name uses the brand app ID
and a hash of the case-folded executable path. Stable and Beta share the same installation identity
at the same path. Updates and in-place reinstalls preserve the item, separate paths use separate
names, and normal NSIS removal asks the installed app to unregister its own item before deletion.

In tray-only mode the live Editor, daemon connection and updater start normally. Until first open, the tray reports
a failed daemon connection and announces each update version once per run when its download completes.
Opening and quitting use the same window and protections as close to tray.

### Close to tray (#1448)

Ordinary close hides the existing BrowserWindow without unloading its renderer or disconnecting
its daemon pipe. Unsaved edits, unapplied drafts and Undo remain in the same session; opening
from the native tray (열기 or double-click) or launching a second instance reveals that same
window. The tray uses the existing packaged brand icon and a native menu (열기 / 종료).
The first close displays a Windows balloon explaining background execution and the exit menu;
`backgroundNoticeShown` in the app profile's `preferences.json` records that it was shown.
The tooltip reports 백그라운드 실행 중 or 연결 끊김 from the existing local connection checks.
There is no task count, keep-daemon preference or idle exit.

Tray 종료 first warns that Desktop-owned local daemon work stops, while CLI-owned Hosts continue; cancelling preserves the app. Accepted exit uses the existing native unsaved-work
guard and window-all-closed daemon cleanup. A refused unload restores ordinary close-to-tray.
Update install, protected Host restart and reset also close for real after their existing guards.
A downloaded update never installs merely because the window is hidden; failure to confirm owned
daemon exit still cancels installation. Reopening a disconnected window from the tray or a second launch requests one reconnect, except after an explicit Stop. Exit prompts and session restoration never trigger this. No writes are replayed.

The installation helper enumerates top-level Electron windows by process identity, including
hidden windows. It sends the private installation-exit intent (WM_APP 0x8148), then WM_CLOSE;
main lets that close through and reveals the window for any unsaved-work question. Pre-tray
builds ignore the new intent and still handle WM_CLOSE normally. A cancelled close blocks
removal without forcing a process exit. Windows query-session-end synchronously prevents the
OS query when the existing all-tab guard reports unsaved edits, unapplied drafts or pending
operations. Main then restores/focuses the hidden window and runs the native unsaved-work
confirmation. Keep editing preserves both the window and daemon and clears exit intent.
Close without saving can exit Desktop, but the already-cancelled OS query is not automatically
replayed; Windows may require the user to request logout again. Clean work does not defer the
query and closes through existing cleanup. Windows may show its blocking-app screen and users
may force termination. Actual session-end never prevents OS termination; it only attempts the
same owned-daemon cleanup even if Windows omits normal quit events. Parent IPC loss remains
the crash/forced-session fallback. No remote stop is sent.

Each renderer reports pending work for its own tabs and operations through trusted main-frame
IPC when the boolean changes, before returning from its layout commit. Main combines the primary
and detached window reports for the OS query. When a document returns to the primary window,
the primary renderer commits the handoff before the detached window closes. Restart checks and
the primary beforeunload guard also query detached windows directly. Main stores only the boolean
for each window. It defaults to
protected until the renderer is ready, and resets to protected during main-frame navigation or
renderer loss. Comparison writes also publish their pending transitions. Main can therefore
answer the native OS query synchronously without waiting for a renderer round trip. The real
beforeunload guard remains the second check; no document meaning or save behavior changes.

Verification: the existing in-memory main lifecycle tests cover hide/restore, one-time notice,
tray cancellation/exit, installation intent + close, session end, update failure and protected
Host restart/reset. Existing CLI subprocess coverage verifies Desktop-owned cleanup and CLI
survival. Windows unit partitions are run locally; packaged hide/Undo and tray-hidden uninstall
cases run on selected PRs and full main fallback. Native tray visuals, actual Electron/NSIS removal and OS
logout acceptance are not established by unit ports; no packaged Desktop, Edge or fresh profile
is launched locally.

The existing single Desktop instance, native exit protection, folder picker and Explorer integration remain. Folder selection has no Root-registration step. Main validates each [Explorer target](#open-folders-in-file-explorer-487) independently of favorites. IPC accepts the exact bundled `litzio://app` origin in the primary window's main frame and in detached windows' main frames for their permitted methods. Browser links leave through the system browser. The bridge exposes startup file/sample paths. For [plugin screen checks](plugin-screens-v1.md#화면-확인-2546), only the trusted primary main frame may request a capture of its own tab body. Main validates a finite, positive-area rectangle inside the content bounds, converts CSS pixels to device-independent coordinates using page zoom, and lets Electron apply display scaling. The PNG is reduced proportionally to at most 2,000 pixels on its longer side. Document writes use the Host.

### Detached document windows (#2221)

After reconnecting to the same Host address, an open document can still move between windows with unsaved edits. A different address blocks the move. File tabs at the same address retain their applicable plugin actions, follow Explorer renames, moves and deletion, and reuse the open time series tab when reopening its file.

Moving a document or plugin screen to a new window opens the bundled Editor in its own sandboxed BrowserWindow. Main accepts the detached-tab popup route from the primary window. The detached main frame can connect to the same daemon and report pending work. The primary window handles Desktop settings and update queries. Detached plugin screens follow the primary window's confirmed daemon shutdown and reconnect, and remain pinned to their daemon instance until reopened for a replacement Host. Screen navigation uses the primary window and screen signals can cross windows on the same connection. Native close asks each detached window to resolve its unload guard before the primary window hides to the tray or exits. Cancelling leaves the primary window available. Update and reset checks include pending work in detached windows. On restart the Editor restores remembered tabs in the primary window. Main still owns daemon lifetime and the existing instance and tray entry.

The card of the Activity bar's [service button](editor-ux-shell-v1.md#background-service-2869) offers **Open in browser** and **Stop background service**. Stop always confirms that connected tabs and ongoing work will be interrupted, regardless of launcher. The [recovery dialog](#connection-and-sample-messages-1156-1157) and service card repeat discovery/spawn on request without discarding document edits. The window checks health and capabilities (five seconds each) five seconds after the previous observation finishes. Main checks health on five-second ticks, skipping ticks during a pending check (ten-second deadline). Settings reads the tray's latest observation. Each observer independently keeps a connected state through one timeout and reports loss on two consecutive timeouts. A success clears its count. Other failures, including refusal and identity or protocol mismatch, take effect immediately. Startup and explicit reconnect get no grace period. A timeout alone never proves process exit. When an OS identity check is needed after another failure, Desktop queries creation time asynchronously. After a check reports loss, open plugin screens and pending requests continue only when the daemon supports `screenInstanceGuard`. For an older daemon, the Editor closes the screen and cancels its pending requests on the first failed check, including a single timeout while the connection still appears connected. A failed retry triggered by reopening the window keeps the last verified connection details and five-second checks. When the same instance responds again, the connection recovers automatically. Guarded screens and their input stay mounted in both primary and detached windows throughout these retries. A confirmed shutdown, a changed instance, or explicit Reconnect ends the current [plugin screen lifetime](plugin-screens-v1.md#연결-수명). About settings reuse SettingsRow and a details disclosure for daemon state, URL, launcher and versions plus process/access/path diagnostics. Launcher labels are localized (Desktop / CLI (start) / CLI (run)); CLI status JSON retains `desktop` / `cli-start` / `cli-run`. The window mounts independently of daemon discovery/startup, including failure. Initial Host work waits for successful connection. A product mismatch retains the connection and shows a nonblocking CLI restart notice. A protocol mismatch refuses the connection. A version difference alone never offers Force restart.

Brand defaults and packager overrides follow [the branding guide](../guides/branding.md). The update/removal gate is defined below.

### Update and removal daemon gate (#1164)

Before an approved update closes the window, Desktop checks for CLI daemons using the same
installed executable, across all channel namespaces. Such a daemon blocks installation with
matching-CLI stop / foreground Ctrl+C guidance; it is never automatically stopped. This preserves
ADR-0016 ownership without adding another confirmation/force-stop policy. A CLI daemon from
another installation can stay running. The final owned-daemon close waits for process exit as
well as record removal; a shutdown failure prevents `quitAndInstall`.

NSIS setup and removal replace electron-builder's image-name process termination with a quick
check followed, when needed, by a shared installation helper. The quick check opens the installed
executable for reading and writing without changing it. Windows refuses this while any process
runs that file, including a CLI daemon and a process started through the CLI shim's junction. It
retries every 100ms for at most 3 seconds, because the app may still be exiting. If the file opens
and no daemon discovery record exists in any channel, the operation continues. Otherwise,
including when another program such as antivirus software holds the file, the helper decides.
App startup keeps discovery when it cannot confirm the owner has exited, so any discovery record goes to the helper.
A removal checks once, right before deletion and after the registered location is known. This
includes silent removal and the removal of the previous version during an update. If an
interactive removal is refused, its dialog is shown.

Both binaries embed their own built helper, extract it to their temporary
`$PLUGINSDIR`, and run it with the installed exe as RunAsNode. They never depend on an installed
copy of the helper. The original public `v0.0.2-beta.6` regression covered a first update from an
in-process-Host version without a helper or Desktop-owned daemon. Its installer is no longer
available; the current public-baseline test below does not establish that historical path.
The installed helper remains available for diagnostics/tests. It compares canonical installed executable paths (including the CLI shim's junction), checks CLI ownership and OS
creation identity, then requests installation exit intent and `WM_CLOSE` only from windows (including hidden ones) of that installation (rechecking
path and creation identity before the request). The existing unsaved-work confirmation remains.
It queries processes by executable name and compiles its window lookup only to close windows.
With no same-name process other than itself it does not query again.
The helper excludes itself and waits for all other processes using that executable to exit.
A failed process query blocks immediately. A supplied executable path is checked regardless
of Windows session. For this per-user installation, a same-name process with an empty path
is ignored only when its session ID and the caller's own PID row in the same CIM result
identify different sessions. This can miss an elevated instance of this installation run by
the same account in another session if Windows hides its path.

Windows can briefly hide an exiting process's path. In the same or an unknown session, the
initial helper and in-app update checks requery for up to two seconds from the first missing
path. After requesting window closure, the helper uses the remaining time in the existing
ten-second exit deadline. An unresolved path at the deadline blocks with the PID.
An execution failure, unknown CLI listener or window that stays open also blocks it.
The installer reports the reason, PID when available
and recovery steps that work without launching the app. It never forcibly stops a process.

After confirmed exit, setup, update and removal use the following rules
([#2961](https://github.com/litzio/litzio/issues/2961), [#2959](https://github.com/litzio/litzio/issues/2959)).

- Only discovery observed for this executable identifies a generation to clean up. Matching
  PID and OS creation time prove a live owner and block the operation. With a dead or reused
  PID, the helper removes matching records, including a single remaining file. If the PID
  cannot be inspected, removal requires both discovery and lock with matching ownership.
- Recheck ownership after the PID probe and before retrying transient file errors (three waits
  of 150 ms per channel). Leave malformed, changed, conflicting or inaccessible records alone.
  Record errors do not prevent work on another channel or block file replacement or removal.
  Reasons for refusal and record failures go to the existing user `logs/desktop.log` on a
  best-effort basis. Uninstall preserves this folder.
- Only when the helper reports `records-retained` after confirming exit does setup point
  `LITZIO_DAEMON_DIR` at a new empty directory under `$PLUGINSDIR` for the registered
  uninstaller. Otherwise its embedded helper could reject the same records and prevent
  recovery by installing over the old version. In public 0.0.5 and 0.0.6-beta.9 this affects
  record lookup only during `--updated`. The executable and unregistered CLI checks still
  apply. The real records stay in place. The x64 file hook restores and verifies the original
  value or absence before app relaunch. Standalone removal never changes the variable.
  Startup still applies its own checks and may refuse conflicting or persistently locked state.

Optional CLI/PATH cleanup remains a separate best-effort operation.
The mandatory OS-query child uses SystemRoot matching its Windows executable; the parent and optional CLI cleanup keep their original environment and failures. There is no image-name kill, automatic restart or remote Host handling.
A live CLI daemon using the same installed executable blocks the operation in any channel and
keeps running. Records for a different installation are preserved in every channel.
A CLI daemon started concurrently after a check can still block file replacement.
There is no cross-process installation lock in this phase.

The existing Windows Stable/Beta update scenarios now assert old Desktop daemon process exit,
new generation/version, and preservation of a live opposite-channel daemon from another tree.
Beta also checks update refusal with a same-installation CLI daemon. The existing uninstall
scenario adds one representative live Desktop case plus CLI refusal and opposite-channel
survival, without multiplying startup across optional-CLI fault cases. That live uninstall case
removes the installed helper before removal, proving that the uninstaller uses its own payload. These exercise real
Electron/NSIS file locks and cannot be replaced with unit ports. The additional subprocess
lifetimes are logged in CI. NSIS shell relaunch does not inherit process-only state overrides,
so the update fixture uses the disposable account's default shared data directory, refuses an
existing directory and removes only the directory it created (the same ownership boundary as
its userData/PATH installation fixture). Other automated daemon tests use temporary overrides.
Local installation/package tests are explicitly prohibited for this
work. PR CI measures packaging and release verification measures updates. The removal fixture checks a malformed record and restoration of a custom daemon directory during its existing update. Unit tests cover ownership/refusal, record cleanup and
updater failure ordering; the existing CLI lifecycle test also checks actual process exit. One owned Node child verifies actual Windows junction identity (about 2.4s locally), which in-memory ports cannot establish. The existing packaged CLI-refusal probes launch through the real integration junction.

Release verification runs one independent public-0.0.5-Stable starting case before the unit suite. It downloads the actual
GitHub Release installer and metadata, verifies each download's API size/SHA-256 plus the
metadata's installer SHA-512 and a pinned 0.0.5 Stable installer SHA-256, and installs/launches that
unmodified binary. It builds only the candidate (the old version is never rebuilt), then
executes the same NSIS `--updated /S --force-run` transaction as electron-updater and checks
preservation of conflicting development-channel records, restoration of an unset daemon directory variable,
new app/daemon startup, file version, document/user-data/preferences/PATH preservation and cleanup. It does not duplicate updater UI/dirty guards already covered by the existing cases.
The same-source Stable/Beta cases remain the proof for subsequent daemon-to-daemon updates.
The public-baseline case is release-CI-only (including installer download). The existing
same-source Stable/Beta commands remain unchanged.
On 2026-11-12 the baseline first changed to beta.10 because beta.9 and earlier installer assets were
withdrawn for CVE-2026-111497. It starts from the pinned public 0.0.5 Stable installer. Its pinned SHA-256 is
`086415f67f04fcfeb5c7f36c34358f8ecabc912069055c9766aae73b7412f7c1`, matching the
[Stable release record](../releases/v0.0.5.md) and GitHub asset digest.
This case runs only in the release workflow. The [beta.10 release record](../releases/v0.0.4-beta.10.md#검증과-게시-판단)
records its successful use with the 0.0.3 starting point.
Stable includes the lifecycle helper and Desktop-owned daemon. The test checks its default
Stable selection, selects Beta through Settings and verifies that choice is persisted before
the candidate installation. A local candidate feed remains available for its automatic checks.
The candidate uses the Beta daemon namespace determined by its build version, independently
of the saved updater channel. For the `0.0.7-beta.1` release this case builds the candidate locally
to exercise the Beta daemon and `beta.yml`.
Both daemon namespaces must be absent after cleanup. This case proves public-installer-to-candidate
updates and preservation, not the original helperless first update.
The existing live uninstall case removes the installed helper and checks the embedded payload;
it does not replace helperless update coverage. A separate controlled helperless update fixture
would be needed to restore that specific coverage without redistributing a withdrawn installer.

### Installer file placement (#2757)

The installer extracts the application archive into `.litzio-incoming` inside the installation folder and moves
its top-level entries into place by rename, so the application files are written once. The previous version is
still removed first. A [dependency patch](../contributing/dependency-patches.md) to electron-builder's NSIS
template owns this behavior and defines the folder name once, as `.` + electron-builder's installation folder
name + `-incoming`. Stable and Beta share it.

- The name belongs to this installer: a `.litzio-incoming` folder left by an interrupted run is removed with its
  contents when the next installation starts. The placement removes nothing else that is already in the
  destination. Removal and the next update delete the folder with the rest of the installation folder.
- The archive extractor reports no failure. When the executable or `resources\app.asar` is missing after
  extraction, the installer shows the decompression error (a silent run shows nothing), exits with code 2 and
  neither registers nor starts the app. A failure that leaves both files in place is not detected.
- An entry that cannot be renamed, because its target exists or a file is in use, is copied over the target.
  When that also fails the installer tries again each second. After five attempts an interactive run asks
  Retry or Cancel; a silent run, including an update, takes Retry. Retry extracts the archive over the
  destination, as the unpatched template does: a file still in use keeps its previous content and the
  installation completes. The check above then applies to the destination. Cancel exits with code 2.
- An update keeps its downloaded installer for the next differential download as a hard link in the updater
  cache. Every other installation, and an update whose link cannot be created, copies it.

## Paths of dropped files (#2788)

The Desktop preload exposes `pathForFile`, which returns Electron's `webUtils.getPathForFile` for a `File` the user
dropped, or an empty string when it is not on disk. It gives the path only: no content, listing or IPC. The Editor uses it
for [files dropped on the Assistant](editor-ux-shell-v1.md#drop-files-from-another-program-on-the-assistant-2788), where
the Host checks the path like any other. Browsers have no bridge and no path.

## Open folders in File Explorer (#487)

The Desktop preload exposes `openFolderInExplorer` for roots and child folders and
`showFileInExplorer` for file rows and the active Markdown or text document in a group.
Both use **Open in File Explorer** / **파일 탐색기에서 열기** in the primary window.
Vite and HTTP omit these commands.

Main accepts only the primary window's bundled main frame. Each request requires
an absolute local path. Windows rejects UNC/device paths and alternate data streams.
PowerShell checks only the drive type. Main uses Node to reject junctions and symbolic
links before descending and refuses a real path that differs from the requested path.
A Cloud Files placeholder such as a OneDrive folder can carry the reparse attribute
and still resolve to the same local path. Main checks the type and physical
identity of the target and its ancestors before and after the connected
daemon lists the directory (the parent for a file). The requested directory and its
physical ID must match the reply. A newer request, navigation, renderer loss or
connection change invalidates pending work. No favorite membership is required.

Main rechecks directory type and identity immediately before passing the canonical
path to `shell.openPath`. The OS consumes the path separately from this check.
For a regular file it passes the canonical path to `shell.showItemInFolder` to
select the file in its containing folder without executing it. Rejected calls
and folder-open error strings produce localized, target-specific Editor notices.
The file call returns no OS success status.

Automated checks inject the OS actions. Manual Windows acceptance covers opening
a root and child folder, selecting a file and handling targets deleted after listing.

## File context actions (#505 / #504 PR A)

Desktop uses the same web context menu and dialogs as Vite/HTTP; Electron `Menu.popup` is not
used. `GET /api/host-capabilities` declares `fileDeletion: "trash"` or `"unavailable"` for daemon clients and `"permanent"` for Vite. Paths and file
content continue through the shared Host transport, not a second IPC filesystem API. The daemon routes `/api/file` to the shared handler and uses its OS trash adapter after the same root/symlink/regular-file checks. Trash failures never trigger permanent deletion. Windows moves can fail partially. Rename reuses the
same exclusive Host operation. Folder operations and reference rewriting remain out of scope.
See [filesystem operations](filesystem-host-boundary-v1.md#file-deletion-and-rename-505--504-pr-a)
and [session/focus behavior](editor-ux-shell-v1.md#file-context-menu-505--504-pr-a).

Shared HTTP tests cover injected trash success/failure and shared path validation. Packaged
Windows behavior remains a required CI check; no local package/install/update run is required
because packaging and update boundaries are unchanged.

## Optional command-line tools (#604)

The #1128 assistant launcher is separate from this optional integration. Before
Codex launch, the Host prepends an assistant-cwd private bin to that child PATH,
using the bundled CLI and Electron RunAsNode. It works while this setting is off;
no user/system PATH or registry is changed. Source Desktop instead uses the source
CLI with tsx. Packaged CLI CI runs `create --help` through the private launcher
before enabling the optional integration.

Settings exposes **Command-line tools (CLI)** only when the Desktop bridge exists. The initial
state is Off; neither setup nor update adds anything to PATH. Enabled reports On, while
missing or mismatched owned files, application target or PATH registration report Broken path.
Broken registrations offer Repair and Turn off. A conflicting external `litzio` command or an
unowned file is reported without overwriting it. Operations report failures and allow another try.
A failed status read shows Check failed and offers Refresh status ([light](assets/settings-about-updates-2795/cli-failed-1440-light.png), [dark](assets/settings-about-updates-2795/cli-failed-1440-dark.png)). Settings reports the failure
without the IPC wrapper, encoded command or CLIXML. Desktop logs PowerShell failure timing,
timeout, exit code, signal and sanitized stderr without command or PATH values. Other failed CLI status queries log only the error code and
system call, never the error message or path. Actionable
PATH and ownership errors remain visible.
The UI uses a standalone Row with Status plain and the existing controls, in Korean and English. PATH guidance appears on action hover and immediately after enabling.

The per-user `%LOCALAPPDATA%\litzio\bin` directory contains a marked `litzio.cmd`, ownership
record and an owned `app` junction to the fixed installation folder. The ASCII shim uses relative
paths, disables delayed expansion, forwards `%*` directly, preserves standard streams and returns
the CLI exit code. It runs `app\Litzio.exe` with `ELECTRON_RUN_AS_NODE=1` and the existing
`resources\cli\cli.mjs` bundle. It neither invokes a second command interpreter with `call` nor
changes the console code page. Core/CLI document semantics remain unchanged.

Like the [Paseo reference shim](https://github.com/getpaseo/paseo/blob/main/packages/desktop/bin/paseo.cmd),
it passes `--disable-warning=DEP0040`: the existing markdown-it dependency loads built-in punycode,
whose deprecation Node suppresses in npm's `node_modules` context but reports under `resources/cli`.
Other warnings and errors remain visible. Remove this targeted option when the shared bundle no
longer loads built-in punycode. This changes neither the dependency nor document parsing behavior.

The common CLI's standalone `--version` prints `litzio <CLI package version> (<commit>)`;
Desktop's bundle prints `litzio <Desktop package version> (desktop, <commit>)`. Both are one
stdout line with exit code 0. Combining it with any other argument fails through the existing
argument-error path. Build metadata is injected as literals, never read from files at runtime.
The commit is the actual checkout's `git rev-parse --short=12 HEAD`; a build without Git uses
`unknown`. Unbuilt source/tsx execution explicitly reports `litzio development (unknown)`.

The existing CLI build and all its chunks/notices/assets are packaged outside ASAR as
`resources/cli`. Desktop and CLI `daemon run` both use its `editor/` production files: one build and one
copy, so their contents cannot drift. The standalone Node CLI/HTTP package is unchanged.

Only explicit enable/disable changes HKCU Environment PATH. The raw registry value and its
REG_SZ/REG_EXPAND_SZ kind are preserved, along with unrelated entries and ordering. Comparisons
expand environment variables and normalize Windows paths; edits do not rewrite unrelated text.
WM_SETTINGCHANGE notifies Explorer. The Settings hint tells users to open a new terminal.
Conflict checks include fresh user/machine PATH and the app's inherited PATH. No administrator
rights or machine PATH writes are used.
Fixed PowerShell code receives base64 UTF-8 JSON on stdin, never in argv. Long values, Unicode,
quotes and literal `%VAR%` expressions are preserved. The pre-write value/kind comparison detects
a stale snapshot; another process can still write between comparison and SetValue (not atomic).

Updates preserve the external integration and fixed installation target. NSIS actual uninstall
runs the same cleanup before removing application files; update's internal uninstall skips it.
Cleanup removes owned files/junctions and the integration's PATH entry, then removes the bin
directory with a nonrecursive `rmdir` if it is empty. A nonempty bin is preserved without error,
including user files and subdirectories. The parent `%LOCALAPPDATA%\litzio` stays: its creation
is not ownership-tracked and it also holds uninstall diagnostics. User data remains at
`%APPDATA%\litzio`, the updater cache at `%LOCALAPPDATA%\litzio-updater`, and the default
installation at `%LOCALAPPDATA%\Programs\litzio`; none is part of CLI directory cleanup. An uninstall
from another installation cannot remove a registration owned by the current one. Damaged ownership
or conflicting files do not prevent removing our bin's PATH entries; unverifiable files stay and
Settings reports Off with the remaining conflict after successful PATH removal. Registry failures
remain errors. Optional cleanup failure never aborts app removal, including `/S`: NSIS writes a
unique diagnostic under `%LOCALAPPDATA%\litzio\uninstall-logs` (TEMP fallback), with the bin path,
helper error and manual Environment Variables cleanup instructions. Interactive removal displays
a warning; silent removal logs it without waiting for input. This does not claim CLI cleanup
succeeded.

Actual removal explicitly deletes the app executable after the lifecycle and optional CLI helpers
finish, before electron-builder removes the tree and uninstall registration. A failed deletion
retries at 200ms intervals for at most 3 seconds (16 attempts including the first). A successful
DeleteFile whose image is still present is also retried. Continued failure exits with code 1 and
retains the installation tree and uninstall registration so removal can be retried; optional CLI
cleanup may already have completed. It does not schedule deletion at reboot or report success.
Every failed attempt records its attempt number, Win32 error and executable path in the NSIS
details and a UTF-16LE diagnostic in the same uninstall-logs directory (TEMP fallback), reusing
the optional CLI warning log when present. The final success-after-retries or failure is appended.
The original intermittent lock holder remains unknown (#1231); retries are product handling of
deletion failures, not a relaxation of the CI executable-removal assertion. Disposable Windows CI
holds a delete-denying handle after the helper warning, releasing it after the first logged failure
or retaining it through the retry limit, to check both outcomes without launching the app.

Moving an installation leaves a broken target;
Repair from the new app rebinds it after the same ownership/conflict checks.

Verification scope: scratch files and an injected environment boundary test state, conflict, repair,
failure and raw PATH preservation without changing the developer's registry. Persistent-browser
bridge mocks exercise the actual Settings UI at 1440px and 640px. Disposable Windows CI checks
the packaged Electron Node engines range, Desktop version identity, shim help/check JSON and exit-code parity with Node,
argument/pipe forwarding, `daemon run`, real enable/disable, update preservation and uninstall cleanup.
All selected Desktop package CI runs silent normal removal, user-file preservation and foreign-command failure, including long raw registry PATH preservation. Installation-sensitive, shared build input and unclassified changes run the full ten interactive/silent combinations, including damaged ownership, missing helper and environment failures. Isolated CLI integration and Windows environment tests retain state/conflict/raw PATH coverage on every product quality run.
Empty-bin removal and nonempty-bin preservation are checked for disable and uninstall. Only release verification runs install/update regressions. Every mode requires the published 0.0.5 Stable upgrade, same-source Stable and Beta upgrades and full removal. Stable and Beta run on the same Windows runner and require that no CLI bin directory exists before each run. Beta reports CLI ownership, IPC timeout and renderer callback faults as separate subtests sharing the installed fixture, followed by the dirty-document/Save/install preservation subtest. Full execution paths and conservative fallback are defined in the [CI path policy](../../CONTRIBUTING.md#verification-matrix) and `scripts/ci-execution-policy.mjs`; direct invocation defaults to full removal.
Manual acceptance still includes enabling in an installed app, running from a new terminal,
disabling, running after update and checking cleanup after removal. Local tests must not modify
the real user's PATH or registry; packaged Desktop/install tests run in CI for this work.
Long-running `daemon run`, actual console Ctrl+C and all `%`/`^`/`!` argument combinations remain manual.

Real Settings captures with a Desktop bridge mock: [1440px](../reviews/assets/desktop-cli-604/settings-1440.png)
and [640px](../reviews/assets/desktop-cli-604/settings-640.png). These show the Korean initial Off
state and existing Settings layout; the mock does not establish native registry/install behavior.

## Native sample

The bundled [converter control design notes](../../apps/editor/samples/en/converter-control.md)
ship as Korean and English folders, each containing a canonical native `.md`, `assets/` and
`references.bib`. The current UI language selects the sample when the user chooses **Open sample
document** on the start screen or in Command center, including when an argument document is open.
Changing UI language does not translate or replace an already open document.

Desktop copies samples once into `userData/samples-<encoded-app-version>`. Same-version restarts preserve edits, extra files and directory identity. A different app version uses a new folder and leaves earlier versions untouched. Missing/corrupt files in an existing folder report unavailable; they are never silently replaced. Destination/ancestor/nested junctions remain refused.

Copying finishes in a generated sibling directory before rename installs it. An existing sample
is moved aside only after staging succeeds; a failed installation rename restores it. Recursive
cleanup checks paths and contents for links first. Actual preparation failures are logged and
carried to the Editor as a standing sample-unavailable warning, while an argument document or
empty startup remains usable. Both start screen and Command center omit unavailable sample paths.
Runtime copies use explicit `copyFileSync` reads for the document, bibliography and image in each
language folder. Electron 44.7's ASAR wrapper extracts a file for `cpSync`, so it cannot copy the
bundled language directories as directories. The first PR CI hit an installed-start timeout on that
path; the correction keeps the existing archive-safe file-copy behavior. The unit test compares
all bundled files against the copied folder, so a new sidecar also requires updating the copy list.
The older unrelated `sample` directory is untouched. The development Editor uses the same copier
with a worktree-local `tmp/sample-native-v1` destination; HTTP Host offers no sample.

The samples use only [Native document support](document-support-v1.md). There is no new semantic
operation or CLI command: CLI `check` and `format` use the existing Core contract. The original
`apps/editor/document/technical-document.md` remains a regression fixture, not the distributed sample.
Core read-model feature coverage and canonical round-trip live in the existing Editor browser-fixture
tests. Desktop first-document unit tests use OS temporary folders outside the repository for
preservation of same-version edits and added files, new-version copies, destination/ancestor/nested junction safety, copy failure
and rename rollback; Host/client tests check that sample problems do not block startup.
Existing browser Command center checks
cover the UI entry and live language selection. See [sample capture evidence](editor-ux-shell-v1.md#localized-feature-samples-528).

For #528, packaged Desktop, install/update/uninstall, Edge and fresh-profile probes are intentionally
not run locally by owner decision. The packaged regression expectations are updated for CI.

## Open a folder from File Explorer (#2789)

The installer adds **Litzio로 열기** (Korean Windows) or **Open with Litzio** (any other language) to the
File Explorer menu of a folder and of the empty area inside a folder. On Windows 11 it is under Show more
options. The folder menu is always installed. [Plugin file actions](#open-a-plugin-file-from-file-explorer-2940) have their own entries.

- **Registration.** NSIS writes the label, the icon and the command to
  `HKCU\Software\Classes\Directory\shell\<appId>` and `…\Directory\Background\shell\<appId>`, for the current
  user only. The label comes from `productName` and the key from `appId` in [brand.ts](../../brand.ts), so
  separately branded builds keep their own entries. Every installation and update writes them, which also adds
  the menu when updating from a version without it. Removal deletes only these two keys, after the app files are
  gone, so a refused removal keeps a working menu. A registry failure stops neither installation nor removal.
- **Command.** `"<app>.exe" "--open-folder=%V\."`. The trailing `\.` keeps the closing quote intact for a drive
  root (`C:\`) and disappears when the path is resolved. The explicit form separates a folder named `x.md` from a
  document argument. `explorerArguments()` resolves each value against the launching process's working directory
  and skips a lone UTF-16 surrogate with a logged reason.
- **Running app.** The second launch passes its resolved folders in the `additionalData` of Electron's
  single-instance lock, because Chromium may reorder argv. The running app follows the [startup gate](#boot-window-2970) or reveals its ready primary window and keeps
  its tabs and edits.
- **Once and in order.** Main keeps the requests in memory. The primary window's Editor takes them one at a time
  once its tabs and favorite folders are restored and the daemon is connected. A request made earlier waits,
  and a reload repeats none. A hidden sign-in start becomes visible. Main drops requests during exit, update
  installation and app reset.
- **Opening.** The Editor uses the same Open folder path as the [folder dialog](folder-picker-v1.md#behavior), so
  the Host decides access and the messages are the same. Main checks only that the path is absolute and never
  reads the folder. Success leaves tab full screen, shows the Explorer and focuses the folder. A folder that is
  already open, or inside an open one, is focused without being added. An open modal keeps its focus.
- **Working directory.** File Explorer can start the app inside the chosen folder. A launch with a folder
  argument moves to the app's own folder, so neither the app nor its daemon keeps the user's folder in use.

![Litzio after opening a folder argument, at 1440px](assets/explorer-open-folder-2789/after-1440.png)

Desktop unit tests cover argument parsing, queue order and the exit guards. The `reveal-folder` browser scenario
covers the Editor side with a Desktop bridge stand-in. The packaged regression opens folders at first and second
launch. The disposable removal regression checks the registered values, runs the registered command, and checks
reinstallation and removal; the release update regression checks them across an update. They run on English
Windows, so the Korean label is not checked automatically.

## Open a plugin file from File Explorer (#2940)

Installed Windows Desktop registers the enabled local daemon's `openByDefault` [file actions](plugin-stage1-v1.md#파일-동작-2018)
for the current Windows user. The menu is under **Show more options** on Windows 11. It uses the declared label,
including literal ampersands and leading @ signs. There is no separate setting. Development runs, unpacked builds
and standalone Hosts do not register anything.

- **When.** Main reads the local daemon's instance-bound screen list on connection, plugin changes and periodic
  health checks (including CLI changes while hidden). Only a successful, complete observation replaces the last
  registration. Starting, reloading, disconnection and failed reads leave it alone. Turning off or removing
  a plugin retires its entries. An enabled plugin that fails to start or exits unexpectedly also loses its
  entries once the list settles. They return when the plugin recovers. After a full reset the relaunched
  Desktop reconciles with the new empty plugin list.
- **Failures.** Desktop makes at most three registration attempts for the same action list and daemon instance
  during one app run. A changed list or a different daemon instance starts a fresh count. Success stops further
  writes for that list and instance. Failed reads do not consume attempts. Consecutive read errors share one
  log entry and a summary when reads resume.
- **Scope.** Verbs under `HKCU\Software\Classes\SystemFileAssociations\<extension>\shell` and ProgIDs include
  the build's app ID, plugin ID, action ID and final extension. A compound suffix filters the verb by filename
  with [AppliesTo](https://learn.microsoft.com/en-us/windows/win32/shell/context-menu-handlers).
  Only an unambiguous single extension can get a double-click association. Desktop excludes
  [common formats](../../apps/desktop/src/explorer-files.ts) including PDF, Word, Markdown and text even on a
  clean account. It checks both user and machine defaults, UserChoice and OpenWithProgids for other applications.
  Explorer history naming this app's ProgID for the extension does not block re-enabling a plugin, even
  when the ProgID key is gone. Desktop never writes UserChoice or removes an extension key. It removes
  the default value only while it still names the owned ProgID.
- **Opening.** The command is `"<app>.exe" "--open-plugin-file=<plugin>:<action>:%1"`. Each file travels with
  its action through the [folder queue](#open-a-folder-from-file-explorer-2789), with the same working directory,
  single-instance, tray, startup, modal, exit, update and reset rules. A file waits for the screen catalog and
  editing operations. The primary window checks the exact file on its bound Host and matches the current
  plugin, action, default flag and suffix before the [screen handoff](plugin-screens-v1.md#파일-동작으로-열기-2018).
  It can open a file outside the Explorer roots without adding a folder. Missing files and unavailable actions
  use the notification center.
- **Icons and cleanup.** For a double-click association Desktop renders the action's Lucide glyph into a
  content-named ICO in `%LOCALAPPDATA%\<appId>\FileIcons`. The [light and dark comparison](assets/explorer-plugin-files-2940/icons-1440.png)
  shows 16, 20, 24, 32, 48 and 256 px. The smallest three use a plain backing. The application icon is the
  fallback on failure. Changes retire unused icons and notify the shell. Updates preserve the registration.
  Only after successful executable deletion does the uninstaller run its embedded cleanup. A refused removal
  leaves the menu working. Registration and cleanup share a per-app mutex. Registration checks that the
  executable still exists while holding it. Cleanup removes only verbs and ProgIDs whose `Owner` matches
  the app ID. The uninstaller uses the same 64-bit Windows PowerShell as Desktop. It retries once only
  if nsExec times out (15 seconds per attempt) or the mutex wait expires (10 seconds). It logs each
  result and any script error to `desktop.log` on a best-effort basis. Failure does not block removal.

The Desktop unit tests use injected registry roots. The [browser scenario](../../apps/editor/test/reveal-folder.browser.js)
uses a stand-in bridge. Disposable Windows removal tests exercise the real registration, launch arguments and
cleanup. The silent empty-bin case saves the removal's new `desktop.log` entries in the existing
`*-cleanup.txt` failure diagnostics and checks the PowerShell architecture. Same-source release tests cover updates.
The comparison shows the generated artwork. Windows Explorer's
menu placement, icon cache and actual double-click behavior require a separate manual check.

## Start-up document path Unicode (#287)

`firstDocument()`는 시작 `.md`·`.txt` 인자의 단독 UTF-16 surrogate를 `assertUnicode()`로 파일 접근·경로 정규화 전에 거부한다. 원본 경로 없이 거부 사유만 `userData/logs/desktop.log`에 기록하고 해당 인자를 건너뛰며, 다른 유효한 문서 인자가 없으면 문서 없이 시작하고 기존 sample 사본을 제공한다. 정상 한글·emoji·리터럴 U+FFFD 파일명은 허용한다([경로 계약](filesystem-host-boundary-v1.md#path-unicode)).

## Scope and completion

The [bundled window recovery fixture](assets/desktop-bundled-1150/recovery-proof.json) records crash recovery, explicit save and a conflict on the app origin.

The Desktop shell lives in `apps/desktop` and loads its bundled production Editor at `litzio://app`, using the shared daemon only for HTTP Host APIs/media. The shipped CLI owns the document/asset Host handlers; Desktop has no in-process document Host. Core, File commit and CLI document operations do not change. There is no portable release, remote service, original-file autosave, cloud account or second editor state.

Completion requires the Windows installer, channel/state tests, packaged app and actual install/update regressions, the existing Core/CLI/Editor/browser checks, CI configuration and this documentation. Per the owner decision on 2026-11-12, unsigned publication accepts exact `vX.Y.Z` Stable and `vX.Y.Z-beta.N` Beta releases after these checks, with its signature status and possible Windows warnings disclosed. Authenticode credentials are prerequisites for `signed` mode only; unsigned Stable publication does not require them. All publication requires owner authorization and actual main-only environment protection configured in GitHub; it does not require a second approval of the publish job. Real GitHub update delivery is distinct from the local feed checks.

The native window enforces a minimum width of **640px** (minimum height 480px), following [ADR-0010](../adr/0010-supported-viewport-and-input.md). Keyboard and pointer input are the supported interaction model. The packaged regression checks the native minimum size.

## App and Host

- App/product name: `Litzio`; App ID: `io.github.litzio.litzio`; updater cache: `%LOCALAPPDATA%\litzio-updater`; preferences/sample/logs: `%APPDATA%\litzio`. These official defaults come from [brand.ts](../../brand.ts); #859 intentionally starts new identities without migrating previous Beta data.
- Windows EXE, NSIS installer/uninstaller, shortcuts and runtime window use the [Litzio wing/document icon](app-icon-v1.md). Its SVG source and generated ICO are tracked together; this does not replace previously published Beta assets.
- The per-user one-click NSIS installer requires no separate Node.js/pnpm/browser installation. Uninstall keeps user data. The Host supplies the first valid existing `.md` or `.txt` command-line file (case-insensitive extensions), or start information with writable samples prepared under the [Native sample lifetime](#native-sample). Without an accepted argument it supplies no default document; the Editor may still restore tabs. Startup priority and session protection follow [Editing session and Save](editing-session-save-v1.md#tab-navigation-memory-383); if no tabs open, the Editor shows its [start](editor-ux-shell-v1.md#start-without-a-document-174). The sample opens only when chosen, through the same Open path as any file. A running instance ignores ordinary document arguments of another launch and handles its File Explorer requests for [folders](#open-a-folder-from-file-explorer-2789) and [plugin files](#open-a-plugin-file-from-file-explorer-2940).
- Electron main owns window lifecycle, protocol, preferences and updater. The sandboxed, isolated renderer has no Node integration; its typed preload exposes the scoped Desktop calls described here. Host/Markdown/file writes never pass through this bridge.
- IPC accepts the bundled app windows' main frames for their respective bridge methods. Window creation permits the detached tab route described above. Untrusted navigation is denied and http(s) links open in the system browser: a new-window request or a refused navigation hands its http(s) address over, while a refused redirect only stops. Static paths are confined to the production build, including symlinks. CSP permits own scripts, own/inline styles needed by the editor/KaTeX, and local/data/blob plus registered exact-origin images. Frames are limited to the local HTML preview origin described above.
- Electron grants `clipboard-sanitized-write` to the primary and detached windows' main frames at the bundled `litzio://app` origin. This includes trusted plugin screen code in either window's main frame. Clipboard read and all other web permission requests and checks are denied.

## Web tab isolation (#3032)

Main owns one `WebContentsView` per [web tab](editor-ux-shell-v1.md#web-tabs-3032) in the
primary window. Only its trusted bundled main frame may use the web bridge. Main validates
addresses and inward-rounded bounds at the window zoom. Closing a tab disposes its contents.
Committed main-frame navigation (including reload), renderer loss and window close dispose all
child views. A cancelled navigation leaves them intact. Hidden tabs retain their page.
Overlay images live only in memory and are discarded on resume. The app does not log page
addresses, titles or cookies.

Web tabs share the dedicated `persist:web-tabs` session so persistent login cookies survive
restart. Session cookies expire on exit. Clearing web tab sign-in data works even without an
open tab. Main waits for the pages and popups to be destroyed, then stops running service
workers in this partition. It uses a temporary blank target in the same session and detaches
the debugger after sending the stop command. If the command fails or the running list does
not empty within five seconds, clearing fails before storage removal. Main then closes
connections, clears browsing data (including cookies, local storage, IndexedDB, service
worker registrations and caches) and clears the HTTP authentication cache. Only completion
of all steps confirms removal. Surviving tabs get new views at their current addresses,
including after a failure.
Other partitions, including the Editor's own storage and recovery, are untouched.
The Editor stores favorites and recent visits separately from the web partition. Main reports a
visit only after successful main-frame completion, loading has stopped and the native view is
visible. Recreating a view for sign-out does not add a visit to the same address. Popups never
report visits. Site icons come from the existing decoded PNGs, without Editor network requests.
If a page's `keepalive` fetch or `sendBeacon` request is in flight during clearing and no service worker handles it, a late response can restore a cookie.

This partition has no app protocol handler. Pages have sandbox, context isolation and
web security enabled, with no preload, Node or Desktop bridge. Permission checks and requests
are denied. Certificate failures cannot be bypassed. Only HTTP(S) navigation and redirects are
allowed. For downloads, the user chooses a destination in the operating system's Save dialog.

Only the first new-window request within 5 seconds of a mouse or keyboard press in the visible page
is accepted, for an allowed HTTP(S) URL or an empty window that its opener fills in. Presses in
cross-origin frames count. Modifier keys alone and keys the shell takes do not. Other requests are
discarded, including any that arrive while the main window is hidden or minimized. Main hands the
`WebContents` that Chromium created to a `WebContentsView` (tab) or
`BrowserWindow` (popup), so `window.opener` and `postMessage` work and `noopener` still severs them.
It sets the preferences above again, as adoption otherwise resets them. A tab or popup that only
starts a download closes once the Save dialog is answered.

A popup uses the same session, limits and rules, including for windows it opens itself, and belongs
to the web tab it came from. Main takes only its size and position from the page and keeps both
inside the screen, also when the page moves or resizes it. The title comes from the committed page's
URL, or the origin that filled an empty window, and is `about:blank` when there is neither. The page
controls only the text after it.
A long host keeps its end. A `beforeunload` handler cannot keep a popup open.

Before sending a request, the partition cancels it by **port** for this user's stable, beta
and development daemon ports and the currently connected daemon. This includes subresources,
workers and WebSockets, regardless of hostname. External sites on these ports are also blocked.
Other local development servers remain accessible. A Host started on a manually chosen port
outside this set is **not protected** by this rule. The browser Editor's HTTP policy is independent.

## Integrated Windows title bar (#605)

`BrowserWindow` uses `titleBarStyle: "hidden"` and a 39px `titleBarOverlay`, retaining native
minimize/maximize/close controls. Editor CSS reserves their actual Window Controls Overlay
geometry without a fixed button width; browser Hosts have no reservation. Header empty areas
use `app-region: drag`, interactive controls and shared portal popup/positioner/backdrop
boundaries `no-drag`. Menus preserve pointer input to other triggers; while
a menu is open, underlying shell headers temporarily use no-drag for outside dismissal.
For Settings, see [Settings modal](editor-ux-shell-v1.md#settings-modal-2410). Native move/double-click maximize and
maximized inset behavior require Windows manual checks. Document tabs remain below TopBar.
The full-width title strip introduced by #647 keeps its 40px total
height, including the 1px bottom separator. The native height is the content height:
`--layout-header-row` (2.5rem = 40px at the UI root size) minus `--border-width` (1px), not a
separate adjustable metric (#694). Changing either token requires updating the main-process
height; packaged CI compares it with the resolved CSS values. Native button widths, symbols,
commands and theme colors retain Electron behavior; the native painted/hit region ends one
pixel earlier, before the web border. CSS drag/no-drag and env-based width reservation stay
unchanged. Outline is below this strip after #647, including when docked.

Document scrolling stays below the header and the body viewport stays locked. The workbench
title strip spans the viewport, and opening Settings adds the shared Dialog above it.
Windows packaged CI checks the separator at the native edge and verifies the modal fits the viewport.

The cause is established from Electron's [overlay height/color API](https://www.electronjs.org/docs/latest/api/base-window#winsettitlebaroverlayoptions-windows-linux)
and its pinned [WinFrameView layout](https://github.com/electron/electron/blob/v44.7.0/shell/browser/ui/views/win_frame_view.cc)
and [opaque caption background](https://github.com/electron/electron/blob/v44.7.0/shell/browser/ui/views/win_caption_button_container.cc):
the old height 40 covers y=39, where the web separator is painted. A DOM border reaching the
right edge (#636) does not establish that the line survives native composition.
The renderer title is the active filename followed by ` — Litzio`, or `Litzio` without a
document, for native taskbar/Alt+Tab identification as well as browser tabs. The existing
beforeunload/unsaved-work protection remains authoritative for native Close.

Layout test scope (#1009 F08) uses `LITZIO_TEST_LAYOUT_SCOPE`: only `representative` reduces combinations; local/unset and release retain all combinations below. Ordinary PRs retain light document/Settings pixels at 1440px Outline closed and 640px, actual maximize/restore with Settings open, and the old-overlay-height negative control (7 OS samples instead of 19). The native minimum size, Window Controls Overlay geometry, title/drag exclusion, theme propagation and saved-theme restart checks remain unconditional. Shell/global CSS/titlebar/window controls/Desktop/Electron inputs and unclassified paths select the full matrix through the separate `fullLayout` CI output; removal selection is independent. The pixel sampler and its tolerances are unchanged.

Packaged CI checks actual Window Controls Overlay visibility/geometry at 1440px and 640px,
control exclusion from drag and BrowserWindow title. It also uses Win32 `ClientToScreen` and
`System.Drawing.Graphics.CopyFromScreen` to sample the OS-composed separator below all three
caption buttons, in document/Settings, light/dark, 1440px with docked Outline open/closed,
640px, and maximized states, plus maximize/restore while Settings remains open. It checks
that Settings wheel input does not scroll the document behind it, and records the document
viewport/scroll and root/body geometry with every capture. A reference pixel outside the buttons checks screen-coordinate
alignment; a negative control restores the old 40px height on light Settings and must cover
the line before the fix is restored. Captures/measurements are uploaded as `desktop-caption-pixels`,
including failures. A missing foreground window, unavailable screen, or wrong reference color
fails the test rather than substituting renderer screenshots or skipping the assertion.
Both Settings and document captures must pass through the full caption edge, with no gutter
exclusion. JSON summaries record the root client gap and title-strip edge gap alongside all
pixel mismatches, so a future reserved gutter cannot silently become an allowed exception.
Local checks use persistent Chrome with
the bridge and representative caption-width geometry, including long filenames in Settings
and portal overlays over the wrapped header at 640×480; they do not launch packaged Desktop.
Manual checks still cover drag, native minimize/maximize/close hit targets (including hover
and press at the bottom edge), double-click maximize, non-default Windows display scaling,
rendered light/dark symbols and taskbar/Alt+Tab presentation. CI screen pixels do not establish
real-user Windows acceptance or all display-scale behavior.

## Tab full screen

Tab full screen hides the brand and command search in the Editor title strip. The window keeps its size, position and maximized state, and the Windows taskbar follows its usual visibility rules. The native minimize, maximize and close buttons remain visible. The draggable strip retains the Full screen toggle and Assistant controls to their left, in the same position in both modes, with [Update](#update-lifecycle-and-work-protection) before them while an update is ready or its download failed. The active tab and Assistant start below the caption controls.

In the same non-maximized Windows window with Assistant open: [normal](assets/tab-fullscreen/desktop-windowed-light-normal.png) and [tab full screen](assets/tab-fullscreen/desktop-windowed-light.png).

## Plugin source folder (#1928)

The Plugins sidebar’s More menu offers **Open plugin folder** / **플러그인 폴더 열기** when the Desktop bridge provides the action.
Its tooltip explains on hover and keyboard focus that removed plugins' sources stay in this folder.
The item is disabled while opening and offers retry through the same menu after a localized error.

Main asks the connected local daemon for its source directory, resolved by the same
Host path rules as plugin authoring (`LITZIO_PLUGINS` in the assistant environment).
The no-argument IPC uses the trusted main-frame check, and Main checks that the response
belongs to the connected instance, creates the source directory if absent, and opens
it through the OS file explorer. The browser has no menu item for this action.

## Signed-in user (#2795)

The start greeting uses only the name and chosen initials. Its user card and [Settings → About](editor-ux-shell-v1.md#로그인-사용자-2795) show the name, department,
title and email of the Windows user running Desktop. Main answers `desktop:signed-in-user` for the primary window only. The values stay
between main and that window: they are absent from Host responses, health, capabilities, CLI output and the
Assistant, and are never written to a file. The Host's own [run-as account](http-host-v1.md#host-실행-계정-1199) is
a separate value.

- The primary window asks once after it and its remembered tabs are ready. Startup never waits for the answer. On Windows with a domain account, main runs one Windows PowerShell
  process with a 15-second limit. It finds the entry by the process token's SID and reads only the standard Active
  Directory attributes `sn`, `givenName`, `displayName`, `department`, `title` and `mail`. No domain, server or
  organization rule is configured. An empty `mail` stays empty; `userPrincipalName` can belong to another domain.
- A name with Hangul in `sn` or `givenName` joins family and given name. Other names are `givenName sn`. With one of
  them, that value is the name. `displayName` is used only without both, because some directories put the title and
  department in it.
- Main also derives the letters of the user button. The name shows the first two letters of a Hangul given name, or the
  initials of the given and family name; the surname shows its first letter. A whole Hangul name in one field shows its last two letters and its first
  letter. `displayName` counts only when it is Hangul alone. What cannot be told apart is absent, and the button shows a person.
- A local account (`USERDOMAIN` equals `COMPUTERNAME`) and other operating systems have no user and start no process.
  A PC outside a domain has none either. Constrained PowerShell language mode skips the lookup.
- Concurrent requests share one lookup. A found user and “not joined to a domain” last until the app exits. Any other
  failure is looked up again the next time About opens, never periodically.
- `desktop.log` records only the kind of failure (not joined, unreachable, access denied, not found, restricted or
  other) and its HRESULT. It never holds the values, account, SID, distinguished name or PowerShell's stderr.

Unit tests inject the PowerShell runner. A lookup against a real domain has not been verified.

## Log folder and process diagnostics (#712)

Settings → About offers **Open log folder** / **로그 폴더 열기** only with
the Desktop bridge. It uses the existing small outline Settings button, disables
while opening, and shows a localized failure notice with retry available. HTTP Host
and Vite have no such control. The no-argument `desktop:open-log-folder` IPC uses the
existing trusted main-frame check. Main creates `app.getPath("userData")/logs` recursively
if absent, then opens it through `shell.openPath`; renderer arguments never select a path.
Filesystem failures and nonempty OS error results reject the action. No Core/CLI changes.

The existing rotating `logs/desktop.log` writer records main `uncaughtException` and
default-mode `unhandledRejection` origins through Node's `uncaughtExceptionMonitor`.
It installs neither an `uncaughtException` nor an `unhandledRejection` handler, preventing
logging from swallowing a failure or changing Electron/Node's existing disposition.
The monitor also runs before existing exception handlers. This relies on the runtime's
default `throw` rejection mode; explicitly overriding it to `warn`/`none` is outside
this diagnostic guarantee. Only the origin is recorded, never the error/rejection
message, stack or value, which may contain document content or full paths.
See [Node's monitor contract](https://nodejs.org/api/process.html#event-uncaughtexceptionmonitor).

`desktop.log` also records daemon connection changes with the daemon's PID and instance ID,
which match the daemon's `daemon starting` line in [`daemon.log`](http-host-v1.md#daemon-log-1915):
`window health delayed` or `daemon health delayed` on an isolated timeout,
`daemon connection lost` when main reports loss (repeats print once as
`repeated N more times`), `daemon connection restored: same instance` when the same daemon
answers again, `daemon reconnected: same|new instance` after a reconnect (with the
previous daemon for a new one), `daemon connection failed` at launch, `daemon restart check failed` and `daemon reconnect failed`. Error text keeps file names only.

`child-process-gone` records only type, reason and exitCode. `render-process-gone`
records reason and exitCode after normal startup as well as during the existing startup
failure path; startup dialogs and recovery behavior are unchanged. These are minimal
process-event records, not complete crash diagnosis. CrashReporter/minidumps, native
fatal signals and forced process termination are outside this change.

Verification: existing main-wiring tests cover trusted sender checks, fixed-path creation,
OS/filesystem failures, private-field exclusion and renderer exits after startup. A real
Node child-process check runs the registered monitor for both exception origins, proving
that default failures still reach stderr and exit with code 1. The existing `desktop-updates`
persistent-Chrome scenario covers bridge absence, no-argument calls, pending state and
failure/retry. Same-state English/Korean 1440×900 and 640×900 captures are retained locally
under `tmp/712/before` and `tmp/712/after`; these mock-bridge screenshots do not establish
Windows Explorer opening or native Desktop crash behavior. Packaged Windows checks run in CI.

## Appearance (#595)

Settings uses the same Light / Dark preference as the browser Editor, stored in the app
profile's localStorage. The OS theme supplies the initial choice when there is no saved value.
The trusted main-frame bridge sets Electron's process-wide
[`nativeTheme.themeSource`](https://www.electronjs.org/docs/latest/api/native-theme), which
drives the detached windows' native title bars.
The renderer passes resolved `canvas`, `surface-subtle` and `text` CSS roles to
`setWindowBackground`. Main validates all three colors as strict `#rrggbb`, applies the canvas
to the calling window, and applies the overlay background and symbol colors to the primary window.
The renderer uses a one-pixel browser canvas to interpret each opaque CSS role and read its
sRGB bytes as six-digit hex. This handles production minification (`#ffffff` → `#fff`)
without a second CSS color parser or changing tokens/design. Both bridge calls
use the existing sender check, and carry no document data.

The Editor's part of the [startup gate](#boot-window-2970) requires `ready-to-show` and the
first themed background. The cosmetic wait ends five seconds after first paint or 15 seconds
after window creation, whichever comes first. A visible boot window keeps waiting for actual
Editor paint beyond 15 seconds, including when the service has connected and the step reads
**화면을 여는 중**. A painted Editor still waits for a pending connection. Startup cancellation
remains available from 20 seconds.

If the Editor has not painted and no boot window is visible, the 15-second deadline reveals
the Editor and logs the cause. If the boot window fails after that deadline, the Editor opens
immediately. Tray-only sign-in stays hidden and keeps startup pending across the deadline.
Opening from the tray starts the boot window if the connection is still pending. Editor
main-frame load failure or renderer exit continues to reveal the window and report the reason
immediately on interactive startup.
Late paint and appearance changes never reopen a hidden window. After startup a second launch
restores and focuses the existing window. Initialization exceptions after `whenReady` are
logged and reported in an error dialog before exit with code 1.

The small external `theme-init.js` sets the renderer's initial theme and native
color scheme before the application bundle, without weakening the self-only script CSP.
Styles then own `color-scheme`. No window-background color literal is duplicated in main.
The packaged argument/Save/restart regression also checks explicit/System native source,
effective renderer/native agreement, background and profile restoration. This packaged
verification runs in CI; local checks use Desktop unit/type checks and the browser bridge
regression. Native OS theme-change automation is not claimed.

Main writes `starting <version>` to `userData/logs/desktop.log` before initialization and
retains the detailed `started` entry before window creation. A secondary process that loses
the single-instance lock exits before these entries. Failures before main/ready handling can
also precede file logging. Directory creation, rotation or append failure can prevent a log
file; these errors now go to stderr with the intended message instead of being silently
discarded. The #643 problem PC's missing folder was not attributable to a specific one of
these paths from available evidence; an appearance rejection itself happens after startup
logging. No alternate userData location or speculative filesystem repair is introduced.

## Channels and versions

The current source and latest public Beta are [`0.0.7-beta.1`](../releases/v0.0.7-beta.1.md). The latest public Stable/Latest is [`0.0.6`](../releases/v0.0.6.md), and the previous Stable is [`0.0.5`](../releases/v0.0.5.md). Actual GitHub installation/update and SmartScreen behavior remain unverified.

Earlier evidence is preserved in the [0.0.2-beta.10 record](../releases/v0.0.2-beta.10.md), [beta.9 record](../releases/v0.0.2-beta.9.md), [beta.8 record](../releases/v0.0.2-beta.8.md), [beta.7 record](../releases/v0.0.2-beta.7.md), [beta.6 record](../releases/v0.0.2-beta.6.md) and [beta.5 record](../releases/v0.0.2-beta.5.md). The public beta.4 was shipped as IeumDoc. The IeumDoc → Litzio rename changes app ID, installation and data paths: IeumDoc beta.4 cannot automatically update to Litzio. A fresh installation is required; old data, settings and recovery records are not migrated, per the [branding guide](../guides/branding.md).

The opt-in real GitHub harness starts on public Stable `0.0.6` and selects Beta to update to public `0.0.7-beta.1`. It checks `latest.yml` for the starting release and `beta.yml` for the target. Actual GitHub installation/update remains **unverified**. CI local-feed results cover the fixture updates.

An earlier public distribution was `0.0.2-beta.4`; Stable publication was deferred at that time. The 2026-11-12 owner decision permits unsigned Stable publication; version preparation, tagging and publication are separate work. See the [#758 release record](../releases/v0.0.2-beta.4.md) for the successful first release-workflow attempt, public assets and Korean Release body. Actual GitHub `0.0.2-beta.3 → 0.0.2-beta.4` installation/update is **not run and unverified** because this PC’s installed state must remain unchanged. Local-feed CI is separate evidence.

The preceding public distribution was `0.0.2-beta.3`. See the [#690 release record](../releases/v0.0.2-beta.3.md) for the successful first release-workflow attempt, public assets and Korean Release body. Actual GitHub `0.0.2-beta.2 → 0.0.2-beta.3` installation/update is **not run and unverified** because this PC’s installed state must remain unchanged. Local-feed CI is separate evidence.

An earlier public distribution was `0.0.2-beta.2`. See the [#659 release record](../releases/v0.0.2-beta.2.md) for the successful first release-workflow attempt, public assets and CI results. Actual GitHub `0.0.2-beta.1 → 0.0.2-beta.2` installation/update was not run by owner decision and remains unverified.

For the preceding #632 correction, the owner confirmed there were no existing users and approved correcting only the version. After verifying the new public assets, the two `0.1.0` Beta Releases/assets/remote tags were withdrawn; source commits and historical verification records remain. Downgrade protection and migration policy remain unchanged: an installed `0.1.0-beta.*` cannot automatically update down to `0.0.2-beta.1` and requires manual replacement. See the [#632 release record](../releases/v0.0.2-beta.1.md) for publication, withdrawal and the unverified actual GitHub installation/update boundary.

On first launch, an installed `X.Y.Z-beta.N` defaults to Beta and a Stable version defaults to Stable. A valid saved Stable/Beta choice always wins, including after installing a different version. Missing/damaged preferences or an invalid/missing channel fall back to the installed version's default. Preferences are persisted by temporary sibling/rename. Settings → Updates shows installed version, channel, update status/actions and a Release notes link.

The withdrawn [0.1.0-beta.2 release record](../releases/v0.1.0-beta.2.md) preserves its publication, public asset hashes, CI and unverified actual GitHub beta.1→beta.2 delivery. The withdrawn [0.1.0-beta.1 release record](../releases/v0.1.0-beta.1.md) preserves its earlier actual GitHub 0.0.1-beta.4→0.1.0-beta.1 update evidence. These historical results do not verify the current release; earlier verification below also remains historical.

| Channel | Feed and offer | Release assets |
| --- | --- | --- |
| Stable | GitHub's latest full release; only a greater stable semver is offered | `latest.yml` |
| Beta | Newest Beta or Stable; only a greater semver is offered | Beta publishes `beta.yml`; a Stable release's `latest.yml` is the provider fallback |

Tags are exactly `vX.Y.Z` or `vX.Y.Z-beta.N`; tag, app/package version and update metadata must agree. Beta Releases have `prerelease=true`; Stable Releases have `prerelease=false`. Other prerelease channels are rejected. Setting the updater channel is followed by explicit `allowPrerelease` and `allowDowngrade=false`, because the library's channel setter enables downgrades. A Beta → Stable switch keeps an installed newer Beta until a newer Stable exists.

Before the first public release, local development versions can be reset. A previously installed `0.1.0` development build cannot update down to `0.0.1-beta.1`; replace that development installation manually without weakening downgrade protection. Beta and Stable publication may use `unsigned` mode (owner decision 2026-11-12); `signed` mode still requires signing. Both require matching tag/version/channel, verified assets and passing CI.

`generateUpdatesFilesForAllChannels=false` and explicit publish channels prevent a Beta from generating Stable metadata. Artifact validation refuses the other channel file. Channel changes during download/install are refused; late check results from a previous channel are ignored. A downloaded update stays ready until installation or a channel change makes it ineligible.

## Window close

Ordinary close preserves the live window in the [tray](#close-to-tray-1448). Actual exit retains
Electron's native **Close without saving / Keep editing** dialog for pending work in
document tabs and [plugin screen tabs](plugin-screens-v1.md#화면의-미저장-변경-2316).
Document recovery retention follows the [session protection contract](editing-session-save-v1.md#switching-and-recovery).

Client recovery uses IndexedDB at the bundled `litzio://app` origin in Electron's persistent
default session, under the app profile. The packaged regression checks identical `userData` and
`sessionData` paths across new app PIDs, actual forced termination and explicit app quit, and
record/Restore/Save/Reload/conflict preservation. It keeps its test profile and resets recovery
only at the beginning of each test, never between that test's restarts. The close-dialog response
is stubbed through the existing harness; native window lifecycle, protocol, storage and files are
real. See [Host recovery boundaries](../reviews/editing-session-save-history-2026-11.md#host-persistence-verification-296-pr3)
for the last-successful-record and platform limits.

## Update lifecycle and work protection

- Check 15 seconds after launch, then every 6 hours; retry a failed check after 30 minutes. Manual Check for updates is immediate. Only one check is in flight; errors never block editing. A failed download also checks again after 30 minutes and then downloads the version offered at that time.
- An offered version downloads in the background without asking (owner decision 2026-12-24, #2810). The updater library's own `autoDownload` stays off, so only a version that passes the [channel rules](#channels-and-versions) is downloaded. Finding and downloading show nothing outside Settings → Updates, which shows progress. A verified download does not restart or install on ordinary quit (`autoInstallOnAppQuit=false`), and a newer version does not replace it.
- When the download is ready, a filled **Update** button appears first in the title strip's right group and stays until the update is installed; opening Updates does not remove it. Its Tooltip and accessible name give the version and the effect (`New version <version> · Restarts to install` / `새 버전 <version> · 다시 시작하여 설치합니다`). Pressing it runs the same flow as **Restart to update** in Settings. It cannot be pressed again while that request is pending or after installation begins. A refusal adds one error to the notification center; a refusal of the Settings button is shown in Updates.
- When the download fails, an outline **Update** button takes the same place. Pressing it opens Settings → Updates with the reason and highlights the update actions, where the download can be retried. The button stays unchanged during the automatic retry. A failed check that offers no version is shown only in Updates.
- Both buttons belong to the main window, including [tab full screen](#tab-full-screen). Detached windows and the browser Editor do not show them. Settings always opens Appearance & language.
- If the Assistant is working or waiting for an answer in any conversation the Activity bar counts, both update buttons first ask whether to update now, because restarting stops that work and it does not continue by itself. This question comes before the save confirmation. Cancel has the initial focus, changes nothing and returns focus to the pressed button; the question stays open if the work finishes meanwhile. If the window knows of no such work, the press reads the Host's conversation list once and goes by that answer, because work started from another window or browser is not followed while the window is quiet. Without an answer within 3 seconds, the last known state decides, so an unresponsive Host does not block the update. A second press while a request is pending joins it. A request that is refused, such as during a Save or while a file is being deleted, is refused without the question, and the refusals are checked again after the read.
- When tabs have unsaved work, updating opens a [save confirmation](#save-before-updating-770), above Settings when it was started there. The Editor completes it before calling the Desktop bridge. Without unsaved work the restart check starts immediately.
- The restart check disables window input and asks the live Editor whether all tabs are safe, using the [session work-protection contract](editing-session-save-v1.md#save-shortcut-and-work-loss-protection-56). No user-input dialog is added inside the timed handshake.
- Missing/malformed answers, renderer failure or a 5-second timeout refuse and re-enable the window. If sending the restart question fails, Desktop clears the pending question immediately, re-enables the open window and propagates the error to the caller. The existing `beforeunload` remains a second check. `quitAndInstall(false, true)` runs only after the agreed window close. A close veto returns to the downloaded state. Updates never discard or save user work implicitly.
- The downloaded state tells the user that restarting closes the window, installs the update and reopens the app. The installer shows its own installing window without a wizard. The new version starts through `autoRunAppAfterInstall` (`--force-run`).
- If the running-app check fails, its error dialog is shown and the previous version stays. Once an update passes that check, `cli.nsh` sets the installer silent before the previous version is removed. The installing window stays, and later prompts take their silent default. A failed file placement therefore retries by itself ([Installer file placement](#installer-file-placement-2757)); its Cancel would leave no installed app. The previous version's uninstaller always runs with `/S`.
- Each completed installation overwrites `userData/logs/install-timing.txt` with the version, `new install` or `update`, and the milliseconds of each installer stage. It contains no path or user name, and a write failure does not stop the installation.

1440px Korean examples: ready ([light](assets/update-button-2810/ready-1440-light.png) / [dark](assets/update-button-2810/ready-1440-dark.png)), Tooltip ([light](assets/update-button-2810/tooltip-1440-light.png) / [dark](assets/update-button-2810/tooltip-1440-dark.png)), failed download ([light](assets/update-button-2810/failed-1440-light.png) / [dark](assets/update-button-2810/failed-1440-dark.png)), [tab full screen](assets/update-button-2810/fullscreen-1440-light.png) and the Assistant question ([light](assets/update-button-2810/assistant-1440-light.png) / [dark](assets/update-button-2810/assistant-1440-dark.png)). Ready at [1920px](assets/update-button-2810/ready-1920-light.png) and 640px ([light](assets/update-button-2810/ready-640-light.png) / [dark](assets/update-button-2810/ready-640-dark.png)).

### Installed version changes (#3096)

Desktop bundles the [prepared Korean Release section](../../CONTRIBUTING.md#windows-desktop-builds-and-releases)
for its own version. The installed app reads it without a network request. Synthetic installer test
versions that override the source version have no release body. They never stand in for a release build.

The primary window receives the installed version, Markdown and exact branded GitHub tag URL at startup.
NSIS passes `--updated` on update relaunch, including from releases with no version record. An ordinary
first install records its version without opening a tab. A newer version also qualifies on a later
manual launch if there is an earlier version on record. Manually installing over an untracked release
without `--updated` is indistinguishable from a first install. The user can still open
[Change history](editor-ux-shell-v1.md#installed-change-history-3096) in Settings → Updates.
The profile's `last-version` records the highest handled version separately from channel
preferences. When only the one-time NSIS argument identifies an upgrade, Desktop writes `pending`
there after acquiring the single-instance lock so cancelling boot preserves the next opportunity.
The same or an older version never opens automatically. Desktop acknowledges an update
only after [startup navigation](editing-session-save-v1.md#tab-navigation-memory-383) has settled
and the primary window has been shown. Launch documents and recovery take priority and count as
handled at that point even when they suppress automatic display. A failed initial document request
or a hidden login session that ends without ever showing the window leaves the update pending;
tray **Quit** shows the primary window with its confirmation dialog, so it counts as handled once
startup has settled.
Record failures are logged and do not block opening documents.

### Save before updating (#770)

The confirmation lists every tab with unsaved work in tab order, then the tabs in other windows. It offers **Save all and update** and **Cancel**. Cancel changes nothing and returns focus to the button that started the update.

- Save all calls each document's Save and each plugin screen's [registered save function](plugin-screens-v1.md#화면의-미저장-변경-2316) one at a time in tab order. Saved tabs stay open. After the last save the restart check above runs as usual. If a screen still reports unsaved work or a tab changed during the save, that check refuses and the confirmation stays open with the reason.
- The first failure stops the run. Tabs already saved stay saved. The confirmation then lists the tabs that remain unsaved, anchors the error to the failed tab name (or **Save all and update** if absent from the list) and selects that tab behind the confirmation. **Save all and update** retries. A screen that returns `false`, including a cancelled location picker, counts as not saved.
- If any listed tab cannot be saved here, nothing is saved. The confirmation shows the reason under each such tab and offers only **Close**. This applies to unapplied property drafts, documents with unsaved work in Read view, screens without a save function and tabs in other windows.
- A Save, Source view or image addition in progress refuses without the confirmation and names the tab.
- The confirmation and a hidden screen's location picker open above Settings when it is open. Escape closes only the topmost one, and the confirmation cannot be dismissed or run again while saving.

1440px Korean examples: confirmation ([light](assets/save-before-update-770/confirm-1440-ko-light.png) / [dark](assets/save-before-update-770/confirm-1440-ko-dark.png)), tabs that cannot be saved here ([light](assets/save-before-update-770/blocked-1440-ko-light.png) / [dark](assets/save-before-update-770/blocked-1440-ko-dark.png)) and a failed save ([light](assets/save-before-update-770/failed-1440-ko-light.png) / [dark](assets/save-before-update-770/failed-1440-ko-dark.png)).

The [client recovery contract](editing-session-save-v1.md#local-recovery-records) owns recording/deletion. Windows Desktop crash/profile persistence checks and remaining limits are recorded in [Host persistence verification](../reviews/editing-session-save-history-2026-11.md#host-persistence-verification-296-pr3).

## Verification and signing

The direct-start packaged check identifies its root through the live launched ChildProcess and executable, then follows parent PID edges with consistent creation times. If a first-observed process's recorded parent PID now names a younger owned process, processes older than the root are excluded; processes created at or after the root are owned only with an executable under the launched app's directory, otherwise measurement fails with an ambiguous-ownership diagnostic. Confirmed live child identities (PID plus creation time) persist across the initial and final samples and each sample's enumerations, even if their parent exits or its PID is reused. Collection is asynchronous so the original process handle's exit remains observable. Root and sampled listener identities are confirmed after TCP enumeration; missing/reused identities fail measurement. Both samples assert the expected loopback daemon listener, with ownership identity checked. The process/TCP/process sequence is not atomic, cannot reconstruct all unobserved ancestry, and does not assert updater/installer leftovers after exit. CI can encounter ambiguous ownership if an external/unknown image meets these conditions; it must fail rather than omit that process. See [Windows Desktop regression](../test/README.md#windows-desktop-regression) for the #491 ownership regression and diagnostic fields.

The updater uses its own SHA-512 download verification. A signed release build additionally uses the public `NsisUpdater.verifyUpdateCodeSignature` hook for strict Windows Authenticode verification: status must be Valid and the publisher must match `app-update.yml`; missing tools/errors refuse the update. It repeats that check before marking the download installable, including cache reuse (6.x skips the fresh-download signature hook for a cached file). Unsigned Stable and Beta packages use the same build configuration and do not enable this publisher-signature check (`LITZIO_RELEASE` and `LITZIO_REQUIRE_SIGNED_UPDATES` are unset). Without signing credentials, electron-builder writes no `publisherName`; electron-updater 6.8.12 skips publisher verification when that field is absent, independently of the selected channel. Signed installations continue to reject unsigned updates. Existing real-library local-feed tests cover unsigned Stable download and checksum validation; this is not actual GitHub/NSIS delivery evidence. Code-signing secrets are supplied only by the release environment, never source/logs.

electron-updater 6.8.12 does not use a detached signature for `latest.yml`/`beta.yml`. Unsigned Stable and Beta rely on GitHub HTTPS/release access control and version/channel/hash validation; a checksum alone does not authenticate a publisher. Signed releases additionally validate the installer publisher signature. Local test feeds do not establish real GitHub delivery or SmartScreen reputation.

The updater's own HTTP client follows at most its redirect limit, refuses redirects to a protocol other than HTTP(S), and drops credential headers on a cross-origin redirect. Desktop adds no credentials to update requests (public GitHub, no token). A pending-update record whose file name is not a plain base name is treated as corrupt: its cache folder is cleaned and the update is downloaded again. A cached old-version blockmap that does not describe the cached installer is ignored and refetched from the release, so differential download plans against matching data; any differential failure still falls back to a full download checked by SHA-512.

## Build and release procedure

Development and package/test commands, the CI jobs, signing setup and the publication boundary are documented in [Contributing](../../CONTRIBUTING.md) and [Verification](../test/README.md). Packaging removes its generated output first so test feeds, versions and old channel files cannot survive into a normal build. No build command publishes.

Selected PRs and full main fallback require unsigned package creation, release-asset verification, packaged regressions and uninstall checks. The merge queue runs quality and unit checks. CI cannot publish and does not upload development installers. Failure artifacts retain only packaged `profiles/*/logs/desktop.log*`, `recovery-proof.json`, `reset-proof.json`, update test `v*/latest.yml` and `v*/beta.yml`, uninstall `*-dialogs.txt`/`*-cleanup.txt` and durable `%LOCALAPPDATA%\litzio\uninstall-logs\*.tmp` diagnostics for 7 days. The latter use a separate `desktop-uninstall-logs` artifact with a path selected from `brand.ts`, because Windows runner user logs and the checkout can be on different drives. Execution logs and direct-start measurements remain in Actions logs. Diagnostic uploads exclude executables, blockmaps and whole installation, browser-profile or cache trees. Small native caption evidence remains available on success or failure for 7 days.

The manual workflow runs only from main and defaults to `verify`. Its `desktop-release` artifact retains the installer, blockmap, channel manifests and `win-unpacked/` for 14 days because publication downloads and revalidates them. Release assets, global retention, queue concurrency and CI execution/success policy are unchanged by the ordinary-CI upload policy. `unsigned` replaces `unsigned-beta` and publishes exact Stable or Beta tags, with a first-line warning about Windows publisher/SmartScreen warnings and SHA-512 providing integrity only; `signed` retains mandatory credentials, forceCodeSigning and strict publisher verification for Stable or Beta.

Every release mode reruns the full Editor browser regressions on the validated tag commit in eight Linux shards (`pnpm browser:test --shard=N/8`), without reusing PR/push CI results. The browser job matches CI's Playwright container, pinned Chromium installation, browser cache and Korean font check, with a 35-minute timeout per shard. `fail-fast: false` lets the remaining shards finish; failed shards retain Vite server logs and browser diagnostics in separate artifacts. The Windows job runs the workspace tests, actual Electron packaged regressions and both Stable/Beta NSIS install/update tests before producing a clean package. Publication uses `needs: [preflight, browser, build]` and the default success condition: all browser shards and the Windows build must succeed; a failure or cancellation prevents publication. This avoids the observed Windows Vite browser-runner `ERR_NO_BUFFER_SPACE` failure without omitting browser scenarios or accepting network errors.

Preflight executes the controller from the dispatch main SHA before installing dependencies or running tag code. It validates the mode and canonical tag, requires an existing local/remote tag and matching Desktop package version, proves the peeled tag commit is an ancestor of that trusted SHA, then builds that immutable commit. Publication reruns preflight from the trusted controller and checks the remote tag immediately before activation. Tag, package, installer/app PE FileVersion and metadata agree. The pinned builder recomputes the installer blockmap; metadata names one installer with its exact size/SHA-512. Other-channel metadata and test-host configurations are refused.

Only the publication job has `contents: write`; it uses `desktop-release`. On 2026-10-28 the owner requested removing the separate manual publish approval. The required reviewer was removed through the GitHub API; read-back confirmed no reviewer or wait timer and exactly one custom deployment branch policy allowing branch `master`. Owner authorization and manual dispatch from main remain required; successful preflight, browser and build jobs lead directly to publication. This setting change does not alter PR review, app download/install consent or signed-release requirements. Maintainers must recheck the actual environment rules before subsequent publication. Signed mode additionally needs signing secrets, which remain unconfigured.

Historically, the environment required reviewer `<owner>` with self-review and administrator bypass allowed from 2026-10-12. The 0.1.0-beta.2 publication used the owner's explicit request for agent approval before that reviewer rule was removed. The [release record](../releases/v0.1.0-beta.2.md) preserves that sequence.

The authenticated, paginated release list includes Drafts; any existing same-tag Release is refused. A new Draft is created with the correct prerelease/latest policy, and its returned ID is used for uploads and reads. Only installer, blockmap and the correct channel manifest are uploaded. The exact asset set, uploaded state, size and server SHA-256 must match before the final activation request. Beta always has `prerelease=true` and `latest=false`, with `beta.yml` only. Stable has `prerelease=false` and `make_latest=true`, with `latest.yml` only, in either publication mode. Assets are never clobbered. Pre-activation failures leave a Draft for operator review. A lost response to the final activation request cannot establish whether GitHub applied it; the script reports the Release ID and requires confirmation, without automatic retry/delete.

The first beta.1 was published by the earlier CI-artifact procedure. Subsequent releases use this workflow. See [Contributing](../../CONTRIBUTING.md#windows-desktop-builds-and-releases) for the approval/tag/verification/publication sequence and [beta.2 notes](../releases/v0.0.1-beta.2.md) for publication and verification evidence.

## Stable not yet published

`IeumGitHubProvider` is a small adapter over pinned electron-updater 6.8.12's GitHubProvider. The provider wraps the structured HTTP error from latest-full lookup twice and loses its status; matching every 404 or parsing the wrapped error text is unsafe. The adapter observes the existing requests, without extra API polling. A valid empty Atom feed, or a valid Beta-only repository feed together with 404 at the exact latest-full endpoint, establishes absence. Public github.com returned 406 for this JSON endpoint when only beta.1 was public (confirmed during preparation on 2026-10-12); that status is accepted only at github.com with the same Beta-only evidence. Feed/asset 404s, a latest failure with Stable in the feed, malformed feeds, missing/corrupt metadata and other network failures remain errors.

GitHub's Atom feed also lists non-release tags: the feed inspected during preparation included `archive/*` spikes in addition to public beta.1. Like the library's Beta selector, the adapter ignores non-semver tags, but requires at least one canonical Beta version and no Stable version for the latest-endpoint absence classification. Malformed links, another repository or unrecognized version channels remain errors.

Stable absence yields `no-stable-release`, displayed as **No Stable release has been published yet.** It uses the normal 6-hour interval, keeps the Editor/Settings usable, and permits Beta selection/manual checks. The adapter resets evidence on each check so the first Stable publication resumes normal selection. The existing generation guard discards late results after channel changes. The library still owns selection, metadata parsing, checksum/download and signature handling; downgrade policy is unchanged.

## References

- [Electron security](https://www.electronjs.org/docs/latest/tutorial/security)
- [electron-builder v26 updates](https://www.electron.build/v26/docs/features/auto-update/) (the current default site documents unreleased v27 APIs; this app uses 26.18.1 / updater 6.8.12)
- [v26 release channels](https://www.electron.build/v26/docs/tutorials/release-using-channels/)
- [Paseo updates UX](https://paseo.sh/docs/updates) (reference only; staged rollouts are excluded)

## Brand-independent release checks (#859 review)

Alternate-brand builds and simultaneous installation are no longer checked in CI (#1000, owner decision 2026-11-03). Official Litzio packaging, Stable/Beta install/update and uninstall checks remain unchanged.

The release verifier emits its validated installer, blockmap, current configured channel manifest and unpacked application as the workflow artifact paths, after executable/signature/blockmap verification. The publish job downloads that same layout and revalidates it. Custom channel names are retained without collecting unverified YAML files.

## Third-party notices (#1076)

The main esbuild input graph supplies `build/app/THIRD_PARTY_LICENSES.txt`, packaged inside `resources/app.asar`. The existing shared CLI copy carries `resources/cli/THIRD_PARTY_LICENSES.txt` and `editor/licenses/` (including the notice index). Electron/Chromium and existing font/component notices remain separate. The existing packaged startup/sample smoke checks the main archive's electron-updater version and Loopline copyright and the CLI's Tiptap notice. HTTP package tests separately check the Editor-served notices. Editor public notices remain transitive Desktop build inputs in the existing CI scope policy (alone they retain `update=false`; mixed with an update target they select full lifecycle coverage). No new installation or update behavior is introduced.

## Connection and sample messages (#1156, #1157)

The primary Desktop window keeps **Connecting** while the child prepares or the first restart eligibility check is pending.
If it has never connected, the first failure opens **Cannot open or save documents** once (#2965).
Closing with Escape or Close leaves a **Troubleshoot…** notification. After a successful connection,
a loss shows only that notification and explains that editing can continue. A failed **Reconnect**
from the service card opens the dialog directly, even if the notice was dismissed.
The dialog suppresses duplicate connection notices and closes on success. Detached windows have no
Activity bar or recovery dialog. The browser has a read-only service card.

The dialog focuses **Retry** for failed cleanup, **Check again** when the previous owner cannot be
ruled out, and **Close** for [confirmed nonresponse](#shared-daemon-desktop).
These three states show the previous session, temporary file cleanup and restart steps.
Other failures show a localized explanation and **Retry** without claiming step results.
Cleanup, ownership, port, startup and general connection failures suggest restarting the PC if retrying
does not work. A protocol mismatch advises restarting the PC before opening the app again.
Any message that recommends restarting the PC also advises copying important content if the existing
unsaved tab list has entries. A confirmed stall or a service that responded again gives no such advice.
Both retry buttons use the existing manual reconnect path. The dialog stays mounted and keeps its size
while waiting. **Details** contains the diagnostic without the Electron wrapper or user directory
and the same **Open log folder** action as About.

Start-screen and opened-sample guidance in Desktop describes same-version restart
preservation and new folders only on app-version changes. Browser Host reset guidance
is unchanged. No sample preparation or document write behavior changes.

Browser Editor with a Desktop bridge stand-in, 1440px Korean:

| State | Light | Dark |
| --- | --- | --- |
| Cleanup blocked | [Light](assets/daemon-recovery/blocked-light.png) | [Dark](assets/daemon-recovery/blocked-dark.png) |
| Retrying cleanup | [Light](assets/daemon-recovery/retry-light.png) | [Dark](assets/daemon-recovery/retry-dark.png) |
| Unknown owner | [Light](assets/daemon-recovery/unconfirmed-light.png) | [Dark](assets/daemon-recovery/unconfirmed-dark.png) |
| Unresponsive | [Light](assets/daemon-recovery/stalled-light.png) | [Dark](assets/daemon-recovery/stalled-dark.png) |
| Confirmation | [Light](assets/daemon-recovery/confirm-light.png) | [Dark](assets/daemon-recovery/confirm-dark.png) |
| Other startup failure | [Light](assets/daemon-recovery/other-light.png) | [Dark](assets/daemon-recovery/other-dark.png) |
| Disconnected while editing | [Light](assets/daemon-recovery/failure-light.png) | [Dark](assets/daemon-recovery/failure-dark.png) |
| Unsaved work | [Light](assets/daemon-recovery/copy-light.png) | [Dark](assets/daemon-recovery/copy-dark.png) |

[Other failure with unsaved work](assets/daemon-recovery/other-copy.png) ·
[Details](assets/daemon-recovery/details-light.png) · [After closing](assets/daemon-recovery/dismissed-light.png) ·
[640px Korean](assets/daemon-recovery/narrow-dark.png) · [1440px English](assets/daemon-recovery/english.png) ·
[1920px English](assets/daemon-recovery/wide.png).

## Desktop local connection

다른 PC의 Host 등록·접속은 지원하지 않는다. 로컬 daemon bootstrap·프로토콜/제품 버전 검사·수명과 native close/update/reset의 pending-work 보호를 따른다. 로컬 연결 관측은 5초 간격 읽기이며 단절 후에도 회복한다.
